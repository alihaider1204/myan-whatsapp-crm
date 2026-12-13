import { BadRequestException } from '@nestjs/common'
import { createHash } from 'crypto'
import * as ExcelJS from 'exceljs'
import * as csvtojson from 'csvtojson'

export const MAX_PRODUCT_IMPORT_BYTES = 10 * 1024 * 1024
export const MAX_PRODUCT_IMPORT_ROWS = 5000

export interface NormalizedImportProduct {
  rowNumber: number
  sku: string
  name: string
  category: string | null
  description: string | null
  sellingPrice: number
  currency: string
}

export interface ProductImportParseResult {
  items: NormalizedImportProduct[]
  invalid: number
  errors: string[]
  totalRows: number
}

const NAME_HEADERS = [
  'name', 'productname', 'itemname', 'equipmentname', 'machinename',
  'itemdescription', 'productdescription', 'itemdesc', 'productdesc',
  'materialdescription', 'goodsdescription', 'stockitem', 'stockname',
  'particulars', 'title', 'modelname', 'equipment', 'machine', 'product', 'item',
]
const PRICE_HEADERS = [
  'sellingprice', 'saleprice', 'salesprice', 'price', 'unitprice', 'rate',
  'sellingrate', 'salerate', 'listprice', 'mrp', 'amount', 'retailprice', 'selling',
]
const SKU_HEADERS = [
  'sku', 'code', 'itemcode', 'productcode', 'partno', 'partnumber', 'model', 'modelno', 'ref', 'barcode',
]
const CATEGORY_HEADERS = [
  'category', 'itemcategory', 'productcategory', 'group', 'itemgroup', 'productgroup',
  'type', 'brand', 'department', 'class', 'make',
]
const DESC_HEADERS = ['description', 'details', 'specs', 'specification', 'specifications', 'remarks', 'notes']
const CURRENCY_HEADERS = ['currency', 'curr']

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function cellToString(val: unknown): string {
  if (val == null) return ''
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number' || typeof val === 'boolean') return String(val)
  if (val instanceof Date) return val.toISOString().slice(0, 10)
  if (typeof val === 'object') {
    const obj = val as Record<string, any>
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((r: any) => String(r?.text ?? '')).join('').trim()
    }
    if (obj.result !== undefined && obj.result !== null) return cellToString(obj.result)
    if (typeof obj.text === 'string') return obj.text.trim()
  }
  return String(val).trim()
}

export function parsePrice(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  const str = cellToString(raw)
  if (!str) return null
  // Strip currency codes/symbols (AED, PKR, OMR, SAR, Rs., $, €, £, ₹, Arabic GCC symbols) and thousands commas
  const cleaned = str
    .replace(/(?:AED|PKR|OMR|SAR|USD|EUR|GBP|QAR|KWD|BHD|RS\.?|DHS\.?|د\.إ|ر\.ع\.?|ر\.س\.?)/gi, '')
    .replace(/[€£₹¥$,\s]/g, '')
    .trim()
  if (!cleaned) return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  return Number(num.toFixed(2))
}

export function generateDeterministicSku(name: string): string {
  const prefix = name
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 6) || 'ITEM'
  const hash = createHash('sha1').update(name.trim().toLowerCase()).digest('hex').slice(0, 6).toUpperCase()
  return `${prefix}-${hash}`
}

function findExactColumnKey(keys: string[], candidates: string[], excluded: Set<string>): string | null {
  const normalized = keys.map(k => ({ raw: k, norm: normalizeHeader(k) })).filter(k => !excluded.has(k.raw))
  for (const cand of candidates) {
    const exact = normalized.find(k => k.norm === cand)
    if (exact) return exact.raw
  }
  return null
}

function findPartialColumnKey(keys: string[], candidates: string[], excluded: Set<string>): string | null {
  const normalized = keys.map(k => ({ raw: k, norm: normalizeHeader(k) })).filter(k => !excluded.has(k.raw))
  const NON_NAME_SUFFIX = /(code|sku|group|category|qty|quantity|stock|price|rate|cost|amount|id|type|brand)$/
  const isNameSearch = candidates === NAME_HEADERS
  for (const cand of candidates) {
    if (cand.length < 4) continue
    const partial = normalized.find(k => {
      if (isNameSearch && (cand === 'product' || cand === 'item') && NON_NAME_SUFFIX.test(k.norm)) return false
      return k.norm.includes(cand)
    })
    if (partial) return partial.raw
  }
  return null
}

function isZipBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05)
}

function isLegacyXlsBuffer(buf: Buffer): boolean {
  return buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0
}

export async function parseSpreadsheetBuffer(buffer: Buffer, originalName = '', mimeType = ''): Promise<Array<Record<string, unknown>>> {
  if (!buffer?.length) throw new BadRequestException('Uploaded file is empty')
  if (buffer.length > MAX_PRODUCT_IMPORT_BYTES) {
    throw new BadRequestException('File is too large (maximum 10 MB)')
  }

  const ext = originalName.toLowerCase().split('.').pop() || ''
  if (isLegacyXlsBuffer(buffer) && !isZipBuffer(buffer)) {
    throw new BadRequestException('Legacy .xls binary format is not supported directly. Please open the file in Excel and Save As .xlsx or .csv, then upload again.')
  }

  const treatAsXlsx =
    isZipBuffer(buffer) ||
    ext === 'xlsx' ||
    mimeType.includes('spreadsheetml')

  if (treatAsXlsx) {
    const workbook = new ExcelJS.Workbook()
    try {
      await workbook.xlsx.load(buffer as any)
    } catch {
      throw new BadRequestException('Could not read Excel (.xlsx) file. Please verify the file is not password-protected or corrupted.')
    }
    const sheet = workbook.worksheets[0]
    if (!sheet || sheet.rowCount < 2) {
      throw new BadRequestException('Excel sheet has no data rows')
    }

    // Scan top 10 rows to locate the actual header row (handles ERP sheets with company title rows at top)
    let headerRowIdx = 1
    let headers: string[] = []
    const scanLimit = Math.min(10, sheet.rowCount)
    for (let r = 1; r <= scanLimit; r++) {
      const row = sheet.getRow(r)
      const vals: string[] = []
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        vals[colNumber - 1] = cellToString(cell.value)
      })
      const nonEmpty = vals.filter(Boolean)
      if (!nonEmpty.length) continue
      const norms = nonEmpty.map(normalizeHeader)
      const looksLikeHeader =
        norms.some(n => NAME_HEADERS.includes(n) || n === 'description') &&
        norms.some(n => PRICE_HEADERS.includes(n) || SKU_HEADERS.includes(n))
      if (looksLikeHeader) {
        headerRowIdx = r
        headers = vals
        break
      }
      if (!headers.length && nonEmpty.length >= 2) {
        headerRowIdx = r
        headers = vals
      }
    }

    if (!headers.filter(Boolean).length) {
      throw new BadRequestException('Could not detect header columns in Excel file')
    }

    const rows: Array<Record<string, unknown>> = []
    for (let r = headerRowIdx + 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r)
      const record: Record<string, unknown> = {}
      let hasAnyValue = false
      for (let c = 0; c < headers.length; c++) {
        const key = headers[c]
        if (!key) continue
        const val = cellToString(row.getCell(c + 1).value)
        if (val !== '') hasAnyValue = true
        record[key] = val
      }
      if (hasAnyValue) rows.push(record)
      if (rows.length >= MAX_PRODUCT_IMPORT_ROWS) break
    }
    return rows
  }

  // CSV / TSV / semicolon-CSV fallback
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim()
  if (!text) throw new BadRequestException('CSV file is empty')
  try {
    const parsed = await csvtojson({ trim: true, ignoreEmpty: true, delimiter: 'auto' }).fromString(text)
    return parsed.slice(0, MAX_PRODUCT_IMPORT_ROWS)
  } catch {
    throw new BadRequestException('Could not parse CSV file. Please export as UTF-8 CSV or Excel (.xlsx).')
  }
}

export function normalizeImportedProducts(
  rawRows: Array<Record<string, unknown>>,
  defaultCurrency = 'AED',
): ProductImportParseResult {
  if (!rawRows.length) {
    throw new BadRequestException('No product rows found in the uploaded file')
  }

  const keys = [...new Set(rawRows.flatMap(r => Object.keys(r || {})))]
  const claimed = new Set<string>()
  const claim = (k: string | null) => {
    if (k) claimed.add(k)
    return k
  }
  // Pass 1: exact matches across all column roles so generic names ("Product", "Item")
  // never collide with specific columns ("Product Group", "Item Code", "Selling Rate").
  let nameKey = claim(findExactColumnKey(keys, NAME_HEADERS, claimed))
  let priceKey = claim(findExactColumnKey(keys, PRICE_HEADERS, claimed))
  let skuKey = claim(findExactColumnKey(keys, SKU_HEADERS, claimed))
  let categoryKey = claim(findExactColumnKey(keys, CATEGORY_HEADERS, claimed))
  let currencyKey = claim(findExactColumnKey(keys, CURRENCY_HEADERS, claimed))
  let descKey = claim(findExactColumnKey(keys, DESC_HEADERS, claimed))

  // Pass 2: partial matches on remaining unclaimed columns only
  if (!priceKey) priceKey = claim(findPartialColumnKey(keys, PRICE_HEADERS, claimed))
  if (!skuKey) skuKey = claim(findPartialColumnKey(keys, SKU_HEADERS, claimed))
  if (!categoryKey) categoryKey = claim(findPartialColumnKey(keys, CATEGORY_HEADERS, claimed))
  if (!currencyKey) currencyKey = claim(findPartialColumnKey(keys, CURRENCY_HEADERS, claimed))
  if (!nameKey) nameKey = claim(findPartialColumnKey(keys, NAME_HEADERS, claimed))
  if (!nameKey && descKey) {
    nameKey = descKey
    descKey = null
  }
  if (!descKey) descKey = claim(findPartialColumnKey(keys, DESC_HEADERS, claimed))

  if (!nameKey) {
    throw new BadRequestException(
      `Could not find a Product Name column. Found headers: ${keys.slice(0, 8).join(', ')}. Include a column named "Name" or "Product Name" or "Item".`,
    )
  }
  if (!priceKey) {
    throw new BadRequestException(
      `Could not find a Selling Price column. Found headers: ${keys.slice(0, 8).join(', ')}. Include a column named "Selling Price", "Price", or "Rate".`,
    )
  }

  const bySku = new Map<string, NormalizedImportProduct>()
  const errors: string[] = []
  let invalid = 0

  for (let idx = 0; idx < rawRows.length; idx++) {
    const row = rawRows[idx]
    const rowNumber = idx + 2
    const name = cellToString(row[nameKey]).slice(0, 160)
    const price = parsePrice(row[priceKey])
    if (!name) {
      invalid++
      if (errors.length < 10) errors.push(`Row ${rowNumber}: Missing product name`)
      continue
    }
    if (price == null || price <= 0) {
      invalid++
      if (errors.length < 10) errors.push(`Row ${rowNumber} (${name}): Invalid or zero price`)
      continue
    }
    const rawSku = skuKey ? cellToString(row[skuKey]) : ''
    const sku = (rawSku || generateDeterministicSku(name)).toUpperCase().slice(0, 64)
    const category = categoryKey ? cellToString(row[categoryKey]).slice(0, 80) || null : null
    const description = descKey && descKey !== nameKey ? cellToString(row[descKey]).slice(0, 2000) || null : null
    const rawCur = currencyKey ? cellToString(row[currencyKey]).toUpperCase() : ''
    const currency = /^[A-Z]{3}$/.test(rawCur) ? rawCur : defaultCurrency

    // Last row wins if duplicate SKU appears inside the same spreadsheet
    bySku.set(sku, {
      rowNumber,
      sku,
      name,
      category,
      description,
      sellingPrice: price,
      currency,
    })
  }

  return {
    items: [...bySku.values()],
    invalid,
    errors,
    totalRows: rawRows.length,
  }
}

export async function buildSampleProductsWorkbook(currency = 'AED', companyName = 'Company'): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Price List')
  ws.columns = [
    { header: 'SKU', key: 'sku', width: 16 },
    { header: 'Product Name', key: 'name', width: 36 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Selling Price', key: 'sellingPrice', width: 16 },
    { header: 'Description', key: 'description', width: 42 },
  ]
  const headerRow = ws.getRow(1)
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F172A' } }

  const samples =
    currency === 'PKR'
      ? [
          { sku: 'EXC-210D', name: '21-Ton Hydraulic Excavator', category: 'Earthmoving', sellingPrice: 24500000, description: `${companyName} stock unit — standard bucket` },
          { sku: 'FLT-050', name: '5-Ton Diesel Forklift', category: 'Material Handling', sellingPrice: 5800000, description: '3-stage mast, pneumatic tyres' },
          { sku: 'GEN-100K', name: '100 kVA Silent Diesel Generator', category: 'Power', sellingPrice: 3650000, description: 'Soundproof canopy, ATS ready' },
        ]
      : currency === 'OMR'
        ? [
            { sku: 'EXC-210D', name: '21-Ton Hydraulic Excavator', category: 'Earthmoving', sellingPrice: 28500, description: `${companyName} stock unit — standard bucket` },
            { sku: 'FLT-050', name: '5-Ton Diesel Forklift', category: 'Material Handling', sellingPrice: 7200, description: '3-stage mast, pneumatic tyres' },
            { sku: 'GEN-100K', name: '100 kVA Silent Diesel Generator', category: 'Power', sellingPrice: 4600, description: 'Soundproof canopy, ATS ready' },
          ]
        : [
            { sku: 'EXC-210D', name: '21-Ton Hydraulic Excavator', category: 'Earthmoving', sellingPrice: 275000, description: `${companyName} stock unit — standard bucket` },
            { sku: 'FLT-050', name: '5-Ton Diesel Forklift', category: 'Material Handling', sellingPrice: 68500, description: '3-stage mast, pneumatic tyres' },
            { sku: 'GEN-100K', name: '100 kVA Silent Diesel Generator', category: 'Power', sellingPrice: 44000, description: 'Soundproof canopy, ATS ready' },
          ]

  for (const s of samples) ws.addRow(s)
  const buf = await wb.xlsx.writeBuffer()
  return Buffer.from(buf)
}
