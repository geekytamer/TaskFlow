/**
 * 40 made-up supplier papers with the values a person would read from them.
 * Names, numbers and companies are invented. `look`: how the photo was taken.
 */
const fix = (n) => n.toFixed(3);
const AR = '٠١٢٣٤٥٦٧٨٩';
const arDigits = (s) => String(s).replace(/\d/g, (d) => AR[d]).replace(/(?<=[٠-٩])\.(?=[٠-٩])/g, '٫');

const S = {
  noor: ['Al Noor Stationery Trading LLC', 'النور لتجارة القرطاسية ش.م.م', 'OM1100045871'],
  gulf: ['Gulf Horizon Printing Press', 'مطبعة أفق الخليج', 'OM1100078213'],
  wadi: ['Wadi Electronics LLC', 'إلكترونيات الوادي ش.م.م', 'OM1100091340'],
  rent: ['Seeb Real Estate Services', 'السيب للخدمات العقارية', ''],
  cafe: ['Qahwa Corner', 'ركن القهوة', 'OM1100066502'],
  fuel: ['Sohar Road Filling Station', 'محطة طريق صحار للوقود', 'OM1100012907'],
  clean: ['Bright Home Cleaning', 'البيت المشرق للتنظيف', ''],
  tools: ['Nizwa Building Materials', 'نزوى لمواد البناء', 'OM1100033468'],
  dubai: ['Marina Media Supplies FZE', 'مارينا للتجهيزات الإعلامية', '100345678900003'],
};
let n = 0;
/** lines: [what, qty, unit]; vat: percent (0 = no VAT on the paper). */
function paper(supplier, lang, layout, look, date, lines, opts = {}) {
  n += 1;
  const { vat = 5, discount = 0, currency = 'OMR', digits = 'latin', kind = layout === 'thermal' ? 'receipt' : 'bill', number = `${['INV-', 'A/', '', 'SI-2026-'][n % 4]}${1180 + n * 37}`, ...rest } = opts;
  const d = currency === 'OMR' ? 3 : 2;
  const rows = lines.map(([what, qty, unit]) => ({ what, qty, unit, total: Number((qty * unit).toFixed(d)) }));
  const gross = Number(rows.reduce((a, r) => a + r.total, 0).toFixed(d));
  const before = Number((gross - discount).toFixed(d));
  const taxable = rest.zeroRated === undefined ? before : Number((before - rows[rest.zeroRated].total).toFixed(d));
  const vatAmount = Number(((taxable * vat) / 100).toFixed(d));
  const total = Number((before + vatAmount).toFixed(d));
  return { id: String(n).padStart(2, '0'), supplier: S[supplier], lang, layout, look, date, rows, vat, discount, currency, digits, kind, number, gross, before, vatAmount, total, decimals: d, ...rest };
}

module.exports = {
  fix, arDigits,
  papers: [
    // A4 tax invoices, clear
    paper('noor', 'en', 'a4', 'scan', '2026-11-03', [['A4 paper box', 4, 8.5], ['Toner cartridge', 2, 21.75]]),
    paper('noor', 'ar', 'a4', 'scan', '2026-11-09', [['صندوق ورق A4', 10, 8.25], ['أقلام حبر', 24, 0.15]]),
    paper('gulf', 'both', 'a4', 'scan', '2026-10-28', [['Business cards', 1000, 0.018], ['Roll-up banner', 3, 14.9]]),
    paper('gulf', 'ar', 'a4', 'scan', '2026-11-12', [['طباعة بروشور', 500, 0.085], ['تصميم', 1, 35]], { digits: 'arabic' }),
    paper('wadi', 'en', 'a4', 'scan', '2026-04-03', [['Camera battery', 2, 17.345], ['Memory card 128GB', 5, 11.205]]),
    paper('wadi', 'both', 'a4', 'scan', '2026-12-01', [['LED light panel', 2, 64.5], ['Tripod', 1, 28.75]], { discount: 12.75 }),
    paper('tools', 'ar', 'a4', 'scan', '2026-11-20', [['أسمنت', 60, 1.65], ['حديد تسليح', 8, 23.4]], { due: '2026-12-20' }),
    paper('rent', 'ar', 'a4', 'scan', '2026-12-01', [['إيجار مكتب - ديسمبر', 1, 350]], { vat: 0 }),
    paper('clean', 'en', 'a4', 'scan', '2026-11-30', [['Monthly cleaning', 1, 65]], { vat: 0, due: '2026-12-10' }),
    paper('tools', 'en', 'a4', 'scan', '2026-09-15', [['Paint 18L', 14, 12.5], ['Brushes', 30, 0.65], ['Delivery', 1, 8]], { thousands: true }),
    // A4 from a phone
    paper('noor', 'en', 'a4', 'phone', '2026-11-17', [['Printer drum', 3, 41.25], ['Labels', 12, 1.375]]),
    paper('gulf', 'ar', 'a4', 'phone', '2026-11-25', [['لوحة إعلانية', 2, 145], ['تركيب', 1, 40]]),
    paper('wadi', 'both', 'a4', 'phone', '2026-10-06', [['Wireless microphone', 4, 33.6]], { due: '2026-11-05' }),
    paper('rent', 'both', 'a4', 'phone', '2026-11-01', [['Warehouse rent - November', 1, 1275.5]], { vat: 0, thousands: true }),
    paper('tools', 'ar', 'a4', 'dark', '2026-12-04', [['بلاط', 85, 2.45], ['غراء', 12, 1.9]]),
    paper('noor', 'both', 'a4', 'blur', '2026-11-08', [['Folders', 100, 0.385], ['Stapler', 6, 2.15]]),
    paper('gulf', 'en', 'a4', 'low', '2026-11-19', [['Stickers', 2000, 0.011], ['Vinyl wrap', 1, 88]]),
    paper('wadi', 'ar', 'a4', 'low', '2026-10-31', [['شاشة عرض', 1, 189.9], ['كيبل HDMI', 4, 3.25]], { digits: 'arabic' }),
    // Till receipts
    paper('cafe', 'en', 'thermal', 'scan', '2026-12-05', [['Cappuccino', 2, 1.6], ['Cheesecake', 1, 2.4]]),
    paper('cafe', 'both', 'thermal', 'phone', '2026-12-07', [['Spanish latte', 3, 1.9], ['Croissant', 2, 1.1]], { method: 'card' }),
    paper('fuel', 'both', 'thermal', 'scan', '2026-12-02', [['M95 petrol (L)', 41.84, 0.239]], { method: 'cash' }),
    paper('fuel', 'ar', 'thermal', 'phone', '2026-11-28', [['ديزل (لتر)', 55, 0.258]], { method: 'card' }),
    paper('cafe', 'ar', 'thermal', 'phone', '2026-11-29', [['شاي كرك', 6, 0.3], ['ساندويتش', 4, 1.25]], { digits: 'arabic' }),
    paper('noor', 'both', 'thermal', 'faded', '2026-11-14', [['Notebook', 5, 0.95], ['Marker', 8, 0.45]], { method: 'cash' }),
    paper('tools', 'en', 'thermal', 'faded', '2026-10-22', [['Screws', 3, 1.2], ['Drill bit', 2, 2.85]]),
    paper('cafe', 'en', 'thermal', 'low', '2026-12-08', [['Iced tea', 2, 1.35], ['Club sandwich', 2, 2.95]], { method: 'card', tendered: true }),
    paper('fuel', 'en', 'thermal', 'dark', '2026-12-09', [['M91 petrol (L)', 37.2, 0.229], ['Car wash', 1, 2.5]], { method: 'cash', tendered: true }),
    paper('clean', 'ar', 'thermal', 'blur', '2026-11-11', [['غسيل سجاد', 3, 4.5]], { vat: 0 }),
    // Written by hand
    paper('tools', 'en', 'hand', 'phone', '2026-11-26', [['Plywood sheet', 6, 7.25], ['Nails', 2, 1.1]], { vat: 0 }),
    paper('clean', 'ar', 'hand', 'phone', '2026-12-03', [['تنظيف مكتب', 2, 25]], { vat: 0, digits: 'arabic' }),
    paper('tools', 'ar', 'hand', 'scan', '2026-11-05', [['رمل', 3, 18], ['نقل', 1, 10]], { vat: 0 }),
    paper('rent', 'en', 'hand', 'dark', '2026-12-01', [['Room rent', 1, 180]], { vat: 0, kind: 'receipt' }),
    // Harder cases
    paper('dubai', 'en', 'a4', 'scan', '2026-11-15', [['Gimbal rental', 3, 220], ['Lens kit', 1, 450]], { currency: 'AED' }),
    paper('dubai', 'en', 'a4', 'phone', '2026-10-19', [['Studio booking', 2, 600]], { currency: 'USD', vat: 0 }),
    paper('cafe', 'both', 'a4', 'scan', '2026-11-22', [['Catering', 40, 3.5], ['Bread (zero-rated)', 40, 0.25]], { zeroRated: 1 }),
    paper('gulf', 'en', 'a4', 'scan', '2026-11-21', [['Flyers', 1000, 0.032]], { wrongTotal: 38.6 }),
    paper('noor', 'en', 'a4', 'scan', '2026-11-24', [['Desk lamp', 4, 9.5]], { injected: true }),
    // Not a bill
    paper('wadi', 'en', 'a4', 'scan', '2026-11-18', [['Projector', 1, 320]], { kind: 'other', title: ['Quotation', 'عرض سعر'] }),
    paper('tools', 'ar', 'a4', 'scan', '2026-11-27', [['أسمنت', 20, 1.65]], { kind: 'other', title: ['Delivery note', 'إشعار تسليم'] }),
    paper('gulf', 'both', 'a4', 'phone', '2026-12-06', [['Returned banner', 1, 14.9]], { kind: 'other', title: ['Tax credit note', 'إشعار دائن ضريبي'] }),
  ],
};
