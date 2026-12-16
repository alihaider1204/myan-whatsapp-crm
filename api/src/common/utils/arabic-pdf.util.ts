import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * Arabic Contextual Shaping + Visual RTL Ordering for PDFKit.
 * Maps Unicode Arabic letters (U+0621–U+064A) to Arabic Presentation Forms-B
 * (Isolated / Final / Initial / Medial) including Lam-Alef ligatures, then
 * reverses visual order so LTR PDF engines render crisp, connected Arabic text.
 */

// [isolated, final, initial, medial] — null when letter does not connect to the left
const FORMS: Record<number, [number, number, number | null, number | null]> = {
  0x0621: [0xfe80, 0xfe80, null, null], // ء
  0x0622: [0xfe81, 0xfe82, null, null], // آ
  0x0623: [0xfe83, 0xfe84, null, null], // أ
  0x0624: [0xfe85, 0xfe86, null, null], // ؤ
  0x0625: [0xfe87, 0xfe88, null, null], // إ
  0x0626: [0xfe89, 0xfe8a, 0xfe8b, 0xfe8c], // ئ
  0x0627: [0xfe8d, 0xfe8e, null, null], // ا
  0x0628: [0xfe8f, 0xfe90, 0xfe91, 0xfe92], // ب
  0x0629: [0xfe93, 0xfe94, null, null], // ة
  0x062a: [0xfe95, 0xfe96, 0xfe97, 0xfe98], // ت
  0x062b: [0xfe99, 0xfe9a, 0xfe9b, 0xfe9c], // ث
  0x062c: [0xfe9d, 0xfe9e, 0xfe9f, 0xfea0], // ج
  0x062d: [0xfea1, 0xfea2, 0xfea3, 0xfea4], // ح
  0x062e: [0xfea5, 0xfea6, 0xfea7, 0xfea8], // خ
  0x062f: [0xfea9, 0xfeaa, null, null], // د
  0x0630: [0xfeab, 0xfeac, null, null], // ذ
  0x0631: [0xfead, 0xfeae, null, null], // ر
  0x0632: [0xfeaf, 0xfeb0, null, null], // ز
  0x0633: [0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4], // س
  0x0634: [0xfeb5, 0xfeb6, 0xfeb7, 0xfeb8], // ش
  0x0635: [0xfeb9, 0xfeba, 0xfebb, 0xfebc], // ص
  0x0636: [0xfebd, 0xfebe, 0xfebf, 0xfec0], // ض
  0x0637: [0xfec1, 0xfec2, 0xfec3, 0xfec4], // ط
  0x0638: [0xfec5, 0xfec6, 0xfec7, 0xfec8], // ظ
  0x0639: [0xfec9, 0xfeca, 0xfecb, 0xfecc], // ع
  0x063a: [0xfecd, 0xfece, 0xfecf, 0xfed0], // غ
  0x0640: [0x0640, 0x0640, 0x0640, 0x0640], // ـ tatweel
  0x0641: [0xfed1, 0xfed2, 0xfed3, 0xfed4], // ف
  0x0642: [0xfed5, 0xfed6, 0xfed7, 0xfed8], // ق
  0x0643: [0xfed9, 0xfeda, 0xfedb, 0xfedc], // ك
  0x0644: [0xfedd, 0xfede, 0xfedf, 0xfee0], // ل
  0x0645: [0xfee1, 0xfee2, 0xfee3, 0xfee4], // م
  0x0646: [0xfee5, 0xfee6, 0xfee7, 0xfee8], // ن
  0x0647: [0xfee9, 0xfeea, 0xfeeb, 0xfeec], // ه
  0x0648: [0xfeed, 0xfeee, null, null], // و
  0x0649: [0xfeef, 0xfef0, null, null], // ى
  0x064a: [0xfef1, 0xfef2, 0xfef3, 0xfef4], // ي
}

// Lam + Alef ligatures: [isolated, final]
const LAM_ALEF: Record<number, [number, number]> = {
  0x0622: [0xfef5, 0xfef6], // لآ
  0x0623: [0xfef7, 0xfef8], // لأ
  0x0625: [0xfef9, 0xfefa], // لإ
  0x0627: [0xfefb, 0xfefc], // لا
}

function connectsLeft(code: number | undefined): boolean {
  if (code === undefined) return false
  const f = FORMS[code]
  return Boolean(f && f[2] !== null)
}

function isArabicLetter(code: number | undefined): boolean {
  return code !== undefined && FORMS[code] !== undefined
}

export function shapeArabicWord(word: string): string {
  const codes = Array.from(word).map(ch => ch.charCodeAt(0))
  const shaped: number[] = []
  for (let i = 0; i < codes.length; i++) {
    const cur = codes[i]
    const prev = i > 0 ? codes[i - 1] : undefined
    const next = i + 1 < codes.length ? codes[i + 1] : undefined

    // Handle Lam + Alef ligature
    if (cur === 0x0644 && next !== undefined && LAM_ALEF[next]) {
      const lig = LAM_ALEF[next]
      const joinedPrev = connectsLeft(prev)
      shaped.push(joinedPrev ? lig[1] : lig[0])
      i++ // consume alef
      continue
    }

    const f = FORMS[cur]
    if (!f) {
      shaped.push(cur)
      continue
    }

    const joinedPrev = connectsLeft(prev)
    const joinedNext = isArabicLetter(next) && f[2] !== null
    if (joinedPrev && joinedNext && f[3] !== null) shaped.push(f[3]) // medial
    else if (joinedPrev) shaped.push(f[1]) // final
    else if (joinedNext && f[2] !== null) shaped.push(f[2]) // initial
    else shaped.push(f[0]) // isolated
  }
  return String.fromCharCode(...shaped.reverse())
}

/**
 * Shapes an Arabic phrase (preserving embedded ASCII numbers/codes in LTR order)
 * for direct rendering inside PDFKit with an Arabic TTF font.
 */
export function shapeArabicForPdf(text: string): string {
  const raw = String(text || '').trim()
  if (!raw) return ''
  // Split into tokens preserving spaces; reverse token order for RTL visual flow
  const tokens = raw.split(/\s+/)
  const visual = tokens.reverse().map(tok => {
    if (/[\u0600-\u06FF]/.test(tok)) return shapeArabicWord(tok)
    return tok
  })
  return visual.join(' ')
}

export const AR_LABELS = {
  TAX_INVOICE: 'فاتورة ضريبية',
  PROFORMA_INVOICE: 'فاتورة أولية',
  DELIVERY_NOTE: 'إذن تسليم',
  QUOTATION: 'عرض سعر',
  BILL_TO: 'فاتورة إلى',
  PREPARED_FOR: 'مقدم إلى',
  DELIVER_TO: 'تسليم إلى',
  TRN: 'الرقم الضريبي',
  ISSUE_DATE: 'تاريخ الإصدار',
  DUE_DATE: 'تاريخ الاستحقاق',
  VALID_UNTIL: 'صالح حتى',
  DESCRIPTION: 'الوصف',
  QTY: 'الكمية',
  UNIT_PRICE: 'سعر الوحدة',
  VAT: 'الضريبة',
  TOTAL: 'المجموع',
  SUBTOTAL: 'المجموع الفرعي',
  DISCOUNT: 'الخصم',
  TOTAL_EXCL_VAT: 'الإجمالي قبل الضريبة',
  VAT_TOTAL: 'ضريبة القيمة المضافة',
  GRAND_TOTAL: 'الإجمالي الكلي',
  AMOUNT_PAID: 'المبلغ المدفوع',
  BALANCE_DUE: 'الرصيد المستحق',
  BANK_DETAILS: 'البيانات البنكية',
  TERMS: 'الشروط والأحكام',
} as const

let cachedFontPaths: { regular: string; bold: string } | null | undefined
let cachedFontBuffers: { regular: Buffer; bold: Buffer } | null | undefined

export function resolveArabicFontPaths(): { regular: string; bold: string } | null {
  if (cachedFontPaths !== undefined) return cachedFontPaths
  const candidates = [
    path.resolve(process.cwd(), 'assets/fonts'),
    path.resolve(__dirname, '../../../assets/fonts'),
    path.resolve(__dirname, '../../../../assets/fonts'),
  ]
  for (const dir of candidates) {
    const regular = path.join(dir, 'NotoSansArabic-Regular.ttf')
    const bold = path.join(dir, 'NotoSansArabic-Bold.ttf')
    if (fs.existsSync(regular) && fs.existsSync(bold)) {
      cachedFontPaths = { regular, bold }
      return cachedFontPaths
    }
  }
  cachedFontPaths = null
  return null
}

function getArabicFontBuffers(): { regular: Buffer; bold: Buffer } | null {
  if (cachedFontBuffers !== undefined) return cachedFontBuffers
  const paths = resolveArabicFontPaths()
  if (!paths) {
    cachedFontBuffers = null
    return null
  }
  try {
    cachedFontBuffers = {
      regular: fs.readFileSync(paths.regular),
      bold: fs.readFileSync(paths.bold),
    }
    return cachedFontBuffers
  } catch {
    cachedFontBuffers = null
    return null
  }
}

/** Registers in-memory cached Arabic Regular & Bold fonts on a PDFKit doc (zero disk I/O after first load). */
export function registerArabicFonts(doc: any): boolean {
  const buffers = getArabicFontBuffers()
  if (!buffers) return false
  try {
    doc.registerFont('Arabic', buffers.regular)
    doc.registerFont('Arabic-Bold', buffers.bold)
    return true
  } catch {
    return false
  }
}
