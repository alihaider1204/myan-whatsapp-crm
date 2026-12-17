import * as QRCode from 'qrcode'

/** Central Bank of UAE (CBUAE) reference FX rates -> AED */
export const UAE_CBUAE_RATES: Record<string, number> = {
  AED: 1,
  USD: 3.6725,
  EUR: 3.98,
  GBP: 4.66,
  SAR: 0.9793,
  OMR: 9.539,
  QAR: 1.0089,
  KWD: 11.98,
  BHD: 9.741,
  PKR: 0.0132,
  CNY: 0.506,
  INR: 0.0435,
}

export const SUPPORTED_COMMERCIAL_CURRENCIES = Object.keys(UAE_CBUAE_RATES)

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 100) / 100
}

export function round4(n: number): number {
  if (!Number.isFinite(n)) return 0
  return Math.round((n + Number.EPSILON) * 10000) / 10000
}

export function normalizeCurrency(raw?: string | null, fallback = 'AED'): string {
  const c = String(raw || '').trim().toUpperCase()
  if (/^[A-Z]{3}$/.test(c)) return c
  return fallback
}

export function getDefaultFxRateToAed(currency: string): number {
  const code = normalizeCurrency(currency)
  return UAE_CBUAE_RATES[code] ?? 1
}

export function resolveExchangeRateToAed(
  currency: string,
  explicitRate?: number | string | null,
  orgFallbackRate?: number | null,
): number {
  const code = normalizeCurrency(currency)
  if (code === 'AED') return 1
  const parsed = Number(explicitRate)
  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1000) return round4(parsed)
  if (UAE_CBUAE_RATES[code]) return UAE_CBUAE_RATES[code]
  const fb = Number(orgFallbackRate)
  if (Number.isFinite(fb) && fb > 0 && fb <= 1000) return round4(fb)
  return 1
}

export function convertToAed(amount: number, exchangeRateToAed: number): number {
  const a = Number(amount || 0)
  const r = Number(exchangeRateToAed || 1)
  if (!Number.isFinite(a) || !Number.isFinite(r) || r <= 0) return 0
  return round2(a * r)
}

// ── 1. UAE 15-Digit TRN Validator ────────────────────────────────────────────

export interface UaeTrnValidationResult {
  valid: boolean
  normalized: string
  error?: string
  warning?: string
  ftaVerificationUrl: string
}

export function validateUaeTrn(raw?: string | null): UaeTrnValidationResult {
  const ftaVerificationUrl = 'https://tax.gov.ae/en/trn.verification.aspx'
  const normalized = String(raw || '').replace(/[\s-]/g, '')
  if (!normalized) {
    return { valid: false, normalized: '', error: 'TRN is empty', ftaVerificationUrl }
  }
  if (!/^\d+$/.test(normalized)) {
    return { valid: false, normalized, error: 'UAE TRN must contain digits only (no letters or symbols)', ftaVerificationUrl }
  }
  if (normalized.length !== 15) {
    return {
      valid: false,
      normalized,
      error: `UAE TRN must be exactly 15 digits (got ${normalized.length})`,
      ftaVerificationUrl,
    }
  }
  if (!normalized.startsWith('100')) {
    return {
      valid: false,
      normalized,
      error: 'UAE FTA Tax Registration Numbers must start with 100',
      ftaVerificationUrl,
    }
  }
  if (/^100(0{12}|1{12}|9{12})$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'TRN appears to be a placeholder sequence',
      ftaVerificationUrl,
    }
  }
  return { valid: true, normalized, ftaVerificationUrl }
}

// ── 2. FTA / ZATCA TLV Base64 QR Encoder & Decoder ───────────────────────────

export interface FtaQrInput {
  sellerName: string
  sellerTrn: string
  timestampIso: string
  totalWithVat: number
  vatAmount: number
}

function encodeTlvTag(tag: number, value: string): Buffer {
  const valBuf = Buffer.from(String(value || '').trim(), 'utf8')
  if (valBuf.length > 255) {
    const clipped = valBuf.subarray(0, 255)
    return Buffer.concat([Buffer.from([tag, clipped.length]), clipped])
  }
  return Buffer.concat([Buffer.from([tag, valBuf.length]), valBuf])
}

export function encodeFtaZatcaTlvBase64(input: FtaQrInput): string {
  const totalStr = round2(Number(input.totalWithVat || 0)).toFixed(2)
  const vatStr = round2(Number(input.vatAmount || 0)).toFixed(2)
  const ts = String(input.timestampIso || new Date().toISOString())
  const buf = Buffer.concat([
    encodeTlvTag(1, input.sellerName || 'Seller'),
    encodeTlvTag(2, String(input.sellerTrn || '').replace(/[\s-]/g, '') || '000000000000000'),
    encodeTlvTag(3, ts),
    encodeTlvTag(4, totalStr),
    encodeTlvTag(5, vatStr),
  ])
  return buf.toString('base64')
}

export function decodeFtaZatcaTlvBase64(b64: string): Record<number, string> {
  const buf = Buffer.from(String(b64 || ''), 'base64')
  const out: Record<number, string> = {}
  let i = 0
  while (i + 2 <= buf.length) {
    const tag = buf[i]
    const len = buf[i + 1]
    i += 2
    if (i + len > buf.length) break
    out[tag] = buf.subarray(i, i + len).toString('utf8')
    i += len
  }
  return out
}

export async function generateQrPngBuffer(payload: string, width = 132): Promise<Buffer> {
  return QRCode.toBuffer(payload, {
    type: 'png',
    errorCorrectionLevel: 'M',
    margin: 1,
    width,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  })
}

// ── 3. UAE MoF Peppol PINT-AE (UBL 2.1) XML Generator ───────────────────────

export interface PintAeLineItem {
  sku?: string | null
  name: string
  quantity: number
  unitPrice: number
  vatRate: number
  vatAmount: number
  netAmount: number
}

export interface PintAeDocumentInput {
  kind: 'INVOICE' | 'CREDIT_NOTE'
  documentNumber: string
  issueDate: Date | string
  dueDate?: Date | string | null
  currency: string
  exchangeRateToAed: number
  poNumber?: string | null
  billingReferenceNumber?: string | null
  note?: string | null
  subtotal: number
  discountAmount: number
  totalExclVat: number
  vatAmount: number
  total: number
  seller: {
    name: string
    trn?: string | null
    tradeLicenseNumber?: string | null
    address?: string | null
    city?: string | null
    countryCode?: string | null
    email?: string | null
    phone?: string | null
  }
  buyer: {
    name: string
    trn?: string | null
    address?: string | null
    city?: string | null
    countryCode?: string | null
    email?: string | null
    phone?: string | null
  }
  items: PintAeLineItem[]
}

export function escapeXml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function isoDateOnly(d: Date | string | null | undefined): string {
  const dt = d ? new Date(d) : new Date()
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10)
  return dt.toISOString().slice(0, 10)
}

export function buildPeppolPintAeXml(input: PintAeDocumentInput): string {
  const isCredit = input.kind === 'CREDIT_NOTE'
  const rootTag = isCredit ? 'CreditNote' : 'Invoice'
  const rootNs = isCredit
    ? 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2'
    : 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'
  const typeCodeTag = isCredit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode'
  const typeCode = isCredit ? '381' : '380'
  const lineTag = isCredit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine'
  const qtyTag = isCredit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity'

  const cur = normalizeCurrency(input.currency)
  const fx = resolveExchangeRateToAed(cur, input.exchangeRateToAed)
  const sellerTrn = String(input.seller.trn || '').replace(/[\s-]/g, '')
  const buyerTrn = String(input.buyer.trn || '').replace(/[\s-]/g, '')
  const sellerCountry = String(input.seller.countryCode || 'AE').toUpperCase().slice(0, 2) || 'AE'
  const buyerCountry = String(input.buyer.countryCode || 'AE').toUpperCase().slice(0, 2) || 'AE'

  const items = input.items?.length
    ? input.items
    : [
        {
          sku: 'ITEM-1',
          name: isCredit ? 'Credit Adjustment' : 'Commercial Supply',
          quantity: 1,
          unitPrice: round2(input.totalExclVat),
          vatRate: input.totalExclVat > 0 ? round2((input.vatAmount / input.totalExclVat) * 100) : 5,
          vatAmount: round2(input.vatAmount),
          netAmount: round2(input.totalExclVat),
        },
      ]

  const vatRateGroups = new Map<number, { taxable: number; tax: number }>()
  for (const it of items) {
    const rate = round2(Number(it.vatRate ?? 5))
    const lineNet = round2(Number(it.netAmount ?? Number(it.quantity || 1) * Number(it.unitPrice || 0)))
    const lineVat = round2(Number(it.vatAmount ?? (lineNet * rate) / 100))
    const prev = vatRateGroups.get(rate) || { taxable: 0, tax: 0 }
    prev.taxable = round2(prev.taxable + lineNet)
    prev.tax = round2(prev.tax + lineVat)
    vatRateGroups.set(rate, prev)
  }

  const taxSubtotalsXml = Array.from(vatRateGroups.entries())
    .map(([rate, g]) => {
      const catId = rate > 0 ? 'S' : 'Z'
      return `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${escapeXml(cur)}">${g.taxable.toFixed(2)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${escapeXml(cur)}">${g.tax.toFixed(2)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${catId}</cbc:ID>
        <cbc:Percent>${rate.toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`
    })
    .join('\n')

  // UAE FTA Article 59: when document currency !== AED, include AED TaxTotal alongside Document Currency TaxTotal
  const aedTaxTotalXml =
    cur !== 'AED'
      ? `\n  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="AED">${convertToAed(input.vatAmount, fx).toFixed(2)}</cbc:TaxAmount>
  </cac:TaxTotal>`
      : ''

  const linesXml = items
    .map((it, idx) => {
      const qty = Number(it.quantity || 1)
      const rate = round2(Number(it.vatRate ?? 5))
      const unitPrice = round2(Number(it.unitPrice || 0))
      const lineNet = round2(Number(it.netAmount ?? qty * unitPrice))
      const catId = rate > 0 ? 'S' : 'Z'
      return `  <${lineTag}>
    <cbc:ID>${idx + 1}</cbc:ID>
    <${qtyTag} unitCode="EA">${qty}</${qtyTag}>
    <cbc:LineExtensionAmount currencyID="${escapeXml(cur)}">${lineNet.toFixed(2)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${escapeXml(it.name || 'Equipment')}</cbc:Name>${
        it.sku
          ? `\n      <cac:SellersItemIdentification><cbc:ID>${escapeXml(it.sku)}</cbc:ID></cac:SellersItemIdentification>`
          : ''
      }
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${catId}</cbc:ID>
        <cbc:Percent>${rate.toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${escapeXml(cur)}">${unitPrice.toFixed(2)}</cbc:PriceAmount>
    </cac:Price>
  </${lineTag}>`
    })
    .join('\n')

  const issueStr = isoDateOnly(input.issueDate)
  const dueXml = !isCredit && input.dueDate ? `\n  <cbc:DueDate>${isoDateOnly(input.dueDate)}</cbc:DueDate>` : ''
  const orderRefXml = input.poNumber ? `\n  <cac:OrderReference><cbc:ID>${escapeXml(input.poNumber)}</cbc:ID></cac:OrderReference>` : ''
  const billingRefXml =
    isCredit && input.billingReferenceNumber
      ? `\n  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${escapeXml(input.billingReferenceNumber)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>`
      : ''
  const noteXml = input.note ? `\n  <cbc:Note>${escapeXml(input.note)}</cbc:Note>` : ''
  const discountXml =
    input.discountAmount > 0
      ? `\n  <cac:AllowanceCharge>
    <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
    <cbc:AllowanceChargeReason>Agreed commercial discount</cbc:AllowanceChargeReason>
    <cbc:Amount currencyID="${escapeXml(cur)}">${round2(input.discountAmount).toFixed(2)}</cbc:Amount>
    <cac:TaxCategory>
      <cbc:ID>S</cbc:ID>
      <cbc:Percent>5.00</cbc:Percent>
      <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
    </cac:TaxCategory>
  </cac:AllowanceCharge>`
      : ''

  return `<?xml version="1.0" encoding="UTF-8"?>
<${rootTag} xmlns="${rootNs}"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:peppol:pint:billing-1@ae-1</cbc:CustomizationID>
  <cbc:ProfileID>urn:peppol:bis:billing</cbc:ProfileID>
  <cbc:ID>${escapeXml(input.documentNumber)}</cbc:ID>
  <cbc:IssueDate>${issueStr}</cbc:IssueDate>${dueXml}
  <${typeCodeTag}>${typeCode}</${typeCodeTag}>${noteXml}
  <cbc:DocumentCurrencyCode>${escapeXml(cur)}</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>AED</cbc:TaxCurrencyCode>${orderRefXml}${billingRefXml}
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="0235">${escapeXml(sellerTrn || input.seller.tradeLicenseNumber || 'AE-TRN-PENDING')}</cbc:EndpointID>
      <cac:PartyName><cbc:Name>${escapeXml(input.seller.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${escapeXml(input.seller.address || 'Dubai, UAE')}</cbc:StreetName>
        <cbc:CityName>${escapeXml(input.seller.city || 'Dubai')}</cbc:CityName>
        <cac:Country><cbc:IdentificationCode>${escapeXml(sellerCountry)}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${escapeXml(sellerTrn || 'PENDING')}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(input.seller.name)}</cbc:RegistrationName>${
          input.seller.tradeLicenseNumber
            ? `\n        <cbc:CompanyID>${escapeXml(input.seller.tradeLicenseNumber)}</cbc:CompanyID>`
            : ''
        }
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cbc:EndpointID schemeID="0235">${escapeXml(buyerTrn || 'BUYER-NON-VAT')}</cbc:EndpointID>
      <cac:PartyName><cbc:Name>${escapeXml(input.buyer.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${escapeXml(input.buyer.address || 'United Arab Emirates')}</cbc:StreetName>
        <cbc:CityName>${escapeXml(input.buyer.city || 'Dubai')}</cbc:CityName>
        <cac:Country><cbc:IdentificationCode>${escapeXml(buyerCountry)}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>${
        buyerTrn
          ? `\n      <cac:PartyTaxScheme>
        <cbc:CompanyID>${escapeXml(buyerTrn)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>`
          : ''
      }
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${escapeXml(input.buyer.name)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>${discountXml}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${escapeXml(cur)}">${round2(input.vatAmount).toFixed(2)}</cbc:TaxAmount>
${taxSubtotalsXml}
  </cac:TaxTotal>${aedTaxTotalXml}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${escapeXml(cur)}">${round2(input.subtotal).toFixed(2)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${escapeXml(cur)}">${round2(input.totalExclVat).toFixed(2)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${escapeXml(cur)}">${round2(input.total).toFixed(2)}</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount currencyID="${escapeXml(cur)}">${round2(input.discountAmount).toFixed(2)}</cbc:AllowanceTotalAmount>
    <cbc:PayableAmount currencyID="${escapeXml(cur)}">${round2(input.total).toFixed(2)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${linesXml}
</${rootTag}>
`
}

// ── 4. e-Invoice Readiness Audit ─────────────────────────────────────────────

export interface EinvoiceCheckItem {
  key: string
  label: string
  ok: boolean
  severity: 'error' | 'warning'
  detail: string
}

export function validateEinvoiceReadiness(input: PintAeDocumentInput) {
  const sellerTrnCheck = validateUaeTrn(input.seller.trn)
  const buyerTrnCheck = input.buyer.trn ? validateUaeTrn(input.buyer.trn) : null
  const aedTotal = convertToAed(input.total, resolveExchangeRateToAed(input.currency, input.exchangeRateToAed))
  const needsBuyerTrn = aedTotal > 10_000

  const checks: EinvoiceCheckItem[] = [
    {
      key: 'seller_trn',
      label: 'Seller UAE 15-Digit TRN',
      ok: sellerTrnCheck.valid,
      severity: 'error',
      detail: sellerTrnCheck.valid ? `Valid TRN ${sellerTrnCheck.normalized}` : sellerTrnCheck.error || 'Missing seller TRN',
    },
    {
      key: 'seller_license',
      label: 'Seller Trade License / Address',
      ok: Boolean(input.seller.tradeLicenseNumber || input.seller.address),
      severity: 'warning',
      detail: input.seller.tradeLicenseNumber ? `License ${input.seller.tradeLicenseNumber}` : 'Add Trade License in Settings → Organization',
    },
    {
      key: 'buyer_trn',
      label: 'Buyer TRN (Mandatory for UAE B2B > AED 10,000)',
      ok: buyerTrnCheck ? buyerTrnCheck.valid : !needsBuyerTrn,
      severity: needsBuyerTrn ? 'error' : 'warning',
      detail: buyerTrnCheck
        ? buyerTrnCheck.valid
          ? `Valid Buyer TRN ${buyerTrnCheck.normalized}`
          : buyerTrnCheck.error || 'Invalid Buyer TRN'
        : needsBuyerTrn
          ? `Invoice exceeds AED 10,000 (${aedTotal.toFixed(2)} AED) — add Buyer 15-digit TRN`
          : 'Optional for supplies under AED 10,000',
    },
    {
      key: 'currency_fx',
      label: 'Currency & AED VAT Equivalent (FTA Article 59)',
      ok: normalizeCurrency(input.currency) === 'AED' || Number(input.exchangeRateToAed) > 0,
      severity: 'error',
      detail:
        normalizeCurrency(input.currency) === 'AED'
          ? 'Invoiced in AED'
          : `1 ${normalizeCurrency(input.currency)} = ${resolveExchangeRateToAed(input.currency, input.exchangeRateToAed)} AED (AED VAT: ${convertToAed(input.vatAmount, resolveExchangeRateToAed(input.currency, input.exchangeRateToAed)).toFixed(2)})`,
    },
    {
      key: 'line_items',
      label: 'Valid Line Items & Totals',
      ok: Array.isArray(input.items) && input.items.length > 0 && Number(input.total) >= 0,
      severity: 'error',
      detail: `${input.items?.length || 0} line item(s), Total ${normalizeCurrency(input.currency)} ${round2(input.total).toFixed(2)}`,
    },
  ]

  const blockingErrors = checks.filter(c => !c.ok && c.severity === 'error').length
  const passedCount = checks.filter(c => c.ok).length
  const score = Math.round((passedCount / checks.length) * 100)

  return {
    ready: blockingErrors === 0,
    score,
    blockingErrors,
    aedTotal,
    checks,
  }
}

// ── 5. UAE 9% Corporate Tax Calculator (Federal Decree-Law No. 47 of 2022) ───

export const UAE_CORPORATE_TAX_THRESHOLD_AED = 375_000
export const UAE_CORPORATE_TAX_RATE = 0.09

export interface UaeCorporateTaxInput {
  revenueAed: number
  creditNotesAed: number
  cogsAed: number
  payrollAed: number
  approvedExpensesAed: number
}

export interface UaeCorporateTaxResult {
  grossRevenueAed: number
  creditNotesAed: number
  netRevenueAed: number
  cogsAed: number
  grossProfitAed: number
  payrollAed: number
  approvedExpensesAed: number
  totalOperatingCostsAed: number
  netTaxableIncomeAed: number
  thresholdAed: number
  zeroRateBandAed: number
  taxableAboveThresholdAed: number
  corporateTaxRatePercent: number
  estimatedCorporateTaxAed: number
  effectiveTaxRatePercent: number
  smallBusinessReliefEligible: boolean
}

export function computeUaeCorporateTax(input: UaeCorporateTaxInput): UaeCorporateTaxResult {
  const grossRevenueAed = round2(Math.max(0, Number(input.revenueAed || 0)))
  const creditNotesAed = round2(Math.max(0, Number(input.creditNotesAed || 0)))
  const netRevenueAed = round2(Math.max(0, grossRevenueAed - creditNotesAed))
  const cogsAed = round2(Math.max(0, Number(input.cogsAed || 0)))
  const grossProfitAed = round2(netRevenueAed - cogsAed)
  const payrollAed = round2(Math.max(0, Number(input.payrollAed || 0)))
  const approvedExpensesAed = round2(Math.max(0, Number(input.approvedExpensesAed || 0)))
  const totalOperatingCostsAed = round2(payrollAed + approvedExpensesAed)
  const netTaxableIncomeAed = round2(grossProfitAed - totalOperatingCostsAed)

  const positiveIncome = Math.max(0, netTaxableIncomeAed)
  const zeroRateBandAed = round2(Math.min(positiveIncome, UAE_CORPORATE_TAX_THRESHOLD_AED))
  const taxableAboveThresholdAed = round2(Math.max(0, positiveIncome - UAE_CORPORATE_TAX_THRESHOLD_AED))
  const estimatedCorporateTaxAed = round2(taxableAboveThresholdAed * UAE_CORPORATE_TAX_RATE)
  const effectiveTaxRatePercent = positiveIncome > 0 ? round2((estimatedCorporateTaxAed / positiveIncome) * 100) : 0
  // UAE Small Business Relief (Ministerial Decision No. 73 of 2023): revenue <= AED 3,000,000
  const smallBusinessReliefEligible = netRevenueAed <= 3_000_000

  return {
    grossRevenueAed,
    creditNotesAed,
    netRevenueAed,
    cogsAed,
    grossProfitAed,
    payrollAed,
    approvedExpensesAed,
    totalOperatingCostsAed,
    netTaxableIncomeAed,
    thresholdAed: UAE_CORPORATE_TAX_THRESHOLD_AED,
    zeroRateBandAed,
    taxableAboveThresholdAed,
    corporateTaxRatePercent: 9,
    estimatedCorporateTaxAed,
    effectiveTaxRatePercent,
    smallBusinessReliefEligible,
  }
}
