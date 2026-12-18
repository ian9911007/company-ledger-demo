// Taiwan MOF, 電子發票證明聯一維及二維條碼規格 v1.9, §貳二–三.
// https://www.einvoice.nat.gov.tw/static/ptl/ein_upload/download/20.pdf#page=6
const JSQR_URL = './vendor/jsqr.mjs';
const TESS_BASE = new URL('./vendor/ocr/', import.meta.url).href;
const empty = (warning = '') => ({
  invoice: '',
  date: '',
  total: null,
  sellerId: '',
  merchant: '',
  items: [],
  warning,
  source: 'manual',
});
function dateISO(y, m, d) {
  y = Number(y);
  m = Number(m);
  d = Number(d);
  if (
    !Number.isInteger(y) ||
    !Number.isInteger(m) ||
    !Number.isInteger(d) ||
    y < 1912 ||
    y > 2200 ||
    m < 1 ||
    m > 12 ||
    d < 1 ||
    d > 31
  )
    return '';
  const u = new Date(Date.UTC(y, m - 1, d));
  if (u.getUTCMonth() !== m - 1 || u.getUTCDate() !== d) return '';
  return [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
}
const numeric = /^-?\d+(?:\.\d{1,2})?$/;
const round = (n) => Math.round(n * 100) / 100;
function decodeEncoded(text) {
  const bytes = Uint8Array.from(atob(text), (x) => x.charCodeAt(0));
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('big5', { fatal: true }).decode(bytes);
  }
}
export function parseTaiwanInvoiceQR(left, right = '') {
  if (typeof left !== 'string') return null;
  const s = left.replace(/^\uFEFF/, '');
  if (!/^[A-Z]{2}\d{15}(?:\d{4}| {4})[0-9A-Fa-f]{16}\d{16}[A-Za-z0-9+/=]{24}(?::|$)/.test(s)) return null;
  const date = dateISO(+s.slice(10, 13) + 1911, s.slice(13, 15), s.slice(15, 17));
  if (!date) return null;
  const r = {
    ...empty(),
    invoice: s.slice(0, 2) + '-' + s.slice(2, 10),
    date,
    total: parseInt(s.slice(29, 37), 16),
    sellerId: s.slice(45, 53),
    source: 'qr',
  };
  const parts = s.slice(77).split(':');
  const encoded = /^\d+$/.test(parts[2] || '') ? +parts[2] : null;
  const printed = /^\d+$/.test(parts[3] || '') ? +parts[3] : null;
  const enc = parts[4];
  const warnings = ['QR 讀到的是開立日期與發票總額，請確認實際付款日期、金額和店家。'];
  let suffix = s.slice(77).split(':').slice(5).join(':');
  const continuation =
    typeof right === 'string' && right.startsWith('**') && encoded != null && encoded <= 500
      ? right.slice(2)
      : '';
  if (enc === '2') {
    try {
      suffix = decodeEncoded(suffix) + (continuation ? decodeEncoded(continuation) : '');
    } catch {
      suffix = '';
    }
  } else suffix += continuation;
  const chunks = suffix.split(':');
  if (enc === '3') {
    // Overseas spec has zeroes in the domestic header and may use another currency.
    r.total = null;
    warnings.push('境外發票請手動確認幣別與實付金額，不使用本國 QR 金額欄位。');
  } else if (
    ['0', '1', '2'].includes(enc) &&
    encoded != null &&
    encoded <= 500 &&
    (printed == null || encoded <= printed)
  ) {
    for (let i = 0; i < encoded && i * 3 + 2 < chunks.length; i++) {
      const [raw, q, p] = chunks.slice(i * 3, i * 3 + 3);
      if (!numeric.test(q) || !numeric.test(p)) break;
      const name = raw.trim();
      const amount = round(Number(q) * Number(p));
      if (!name || name.includes('\uFFFD') || !Number.isSafeInteger(Math.round(amount * 100))) break;
      r.items.push({ name, amount });
    }
  }
  r.itemsIncomplete = !r.items.length || printed === null || r.items.length < printed;
  if (r.itemsIncomplete) warnings.push('QR 品項不完整，請核對或手動補齊。');
  r.warning = warnings.join(' ');
  return r;
}
export function parseReceiptText(raw) {
  const s = String(raw || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D]/g, '')
    .replace(/\r/g, '');
  const lines = s
    .split('\n')
    .map((x) =>
      x
        .trim()
        .replace(/[“”‘’](?=\d|NT)/gu, ' ')
        .replace(/(?<=\p{Script=Han})[ \t]+(?=\p{Script=Han})/gu, ''),
    )
    .filter(Boolean);
  const r = { ...empty('OCR 初稿可能有誤，請對照原照確認；未辨識欄位保留空白。'), source: 'ocr' };
  const no = s.match(/\b([A-Z]{2})\s*[-‐–—]?\s*(\d{8})\b/i);
  if (no) r.invoice = no[1].toUpperCase() + '-' + no[2];
  const dt = s.match(/(?:民國\s*)?\b(\d{2,4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})(?:日|\b)/);
  if (dt) r.date = dateISO(dt[1].length < 4 ? +dt[1] + 1911 : +dt[1], dt[2], dt[3]);
  const seller = lines.join('\n').match(/(?:賣方統編|賣方統一編號|賣方|商家統編)\s*[:：]?\s*(\d{8})\b/);
  if (seller) r.sellerId = seller[1];
  const amountPattern = String.raw`(?:NT(?:\$|S\$?)|TWD|\$)?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)(?![\d.,])`;
  const amountLabels = [
    /^(?:實收金額|實收|實付金額|實付|付款金額|應收金額|應收|AMOUNT\s+DUE)/i,
    /^(?:發票總額|總金額|總計|合計|TOTAL)\s*/i,
  ];
  for (const label of amountLabels) {
    const candidates = lines.flatMap((line) => {
      const m = line.match(label);
      if (!m) return [];
      const amount = line.slice(m[0].length).match(new RegExp('^\\s*[:：]?\\s*' + amountPattern, 'i'));
      return amount ? [Number(amount[1].replaceAll(',', ''))] : [];
    });
    if (candidates.length) {
      if (new Set(candidates).size === 1 && Number.isSafeInteger(Math.round(candidates[0] * 100)))
        r.total = candidates[0];
      else r.warning += ' 辨識到不同合計，未自動填入金額。';
      break;
    }
  }
  for (const [i, line] of lines.entries()) {
    const m = line.match(/^(?:店家|商家名稱|店名|賣方名稱|開立人)\s*[:：]\s*(.+)/);
    if (m) {
      r.merchant = m[1].slice(0, 100);
      break;
    }
    if (
      i < 3 &&
      /^[\p{L}][\p{L}\p{N}・.（）()&\s-]{0,60}(?:有限公司|股份有限公司|汽車保修|保修廠|商行|工作室|門市|加油站|有限公司\S*店)$/u.test(
        line,
      ) &&
      !line.includes('發票')
    ) {
      r.merchant = line;
      break;
    }
  }
  for (const line of lines) {
    if (
      /實收|實付|合計|總額|總計|total|税|稅|小計|找零|折扣|交易|統編|發票|地址|電話|現金|信用卡|應收|應付|民國|日期|店名|店家|商家|賣方/i.test(
        line,
      )
    )
      continue;
    const item = line.match(new RegExp('^(.*?)\\s+' + amountPattern + '\\s*(?:元)?$', 'i'));
    if (!item || !/[\p{L}]/u.test(item[1]) || item[1].length > 120 || r.items.length >= 30) continue;
    const amount = Number(item[2].replaceAll(',', ''));
    if (Number.isSafeInteger(Math.round(amount * 100))) r.items.push({ name: item[1].trim(), amount });
  }
  if (!r.invoice && !r.date && r.total === null && !r.merchant && !r.items.length) {
    return empty('無法辨識這張照片。可重拍、換圖，或手動補上日期、金額、發票號碼與品項。');
  }
  return r;
}
async function bitmapFromFile(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file);
    } catch {
      /* browser fallback */
    }
  }
  return await new Promise((resolve, reject) => {
    const u = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(u);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(u);
      reject(new Error('unsupported image'));
    };
    img.src = u;
  });
}
const timeout = (promise, ms) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('scan timeout')), ms);
    Promise.resolve(promise).then(
      (x) => {
        clearTimeout(t);
        resolve(x);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
async function qrCodes(bitmap) {
  let values = [];
  if (typeof globalThis.BarcodeDetector === 'function') {
    try {
      const detector = new globalThis.BarcodeDetector({ formats: ['qr_code'] });
      values = (await timeout(detector.detect(bitmap), 3000)).map((x) => x.rawValue).filter(Boolean);
    } catch {
      /* fallback */
    }
  }
  if (values.some((x) => parseTaiwanInvoiceQR(x)) && values.some((x) => x.startsWith('**')))
    return [...new Set(values)];
  try {
    const lib = await timeout(import(JSQR_URL), 8000);
    const jsQR = lib.default;
    if (typeof jsQR !== 'function') return [...new Set(values)];
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    for (const rot of [0, 1]) {
      const w = c.width,
        h = c.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, w, h);
      if (rot) ctx.setTransform(-1, 0, 0, -1, w, h);
      ctx.drawImage(bitmap, 0, 0, w, h);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const add = (qr) => {
        let data = qr.data;
        if ((!data || data.includes('\uFFFD')) && qr.binaryData?.length) {
          try {
            data = new TextDecoder('big5', { fatal: true }).decode(Uint8Array.from(qr.binaryData));
          } catch {
            /* keep usable header */
          }
        }
        if (data && !values.includes(data)) values.push(data);
      };
      const decode = (x, y, bw, bh) => {
        if (bw < 32 || bh < 32) return null;
        const im = ctx.getImageData(x, y, bw, bh);
        return jsQR(im.data, bw, bh, { inversionAttempts: 'attemptBoth' });
      };
      for (let i = 0; i < 3; i++) {
        const qr = decode(0, 0, w, h);
        if (!qr) break;
        add(qr);
        const pts = [
          qr.location.topLeftCorner,
          qr.location.topRightCorner,
          qr.location.bottomRightCorner,
          qr.location.bottomLeftCorner,
        ];
        if (pts.some((p) => !p)) break;
        const xs = pts.map((x) => x.x),
          ys = pts.map((x) => x.y);
        const lo = Math.floor(Math.min(...xs)) - 4,
          top = Math.floor(Math.min(...ys)) - 4;
        ctx.fillStyle = 'white';
        ctx.fillRect(lo, top, Math.ceil(Math.max(...xs)) - lo + 4, Math.ceil(Math.max(...ys)) - top + 4);
      }
      // Side-by-side printed codes can confuse jsQR's full-frame finder:
      // search overlapping horizontal and vertical halves of a fresh frame.
      if (!values.some((x) => parseTaiwanInvoiceQR(x)) || !values.some((x) => x.startsWith('**'))) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, w, h);
        if (rot) ctx.setTransform(-1, 0, 0, -1, w, h);
        ctx.drawImage(bitmap, 0, 0, w, h);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const sw = Math.ceil(w * 0.56),
          sh = Math.ceil(h * 0.56);
        for (const region of [
          [0, 0, sw, h],
          [w - sw, 0, sw, h],
          [0, 0, w, sh],
          [0, h - sh, w, sh],
        ]) {
          const q = decode(...region);
          if (q) add(q);
        }
      }
      if (values.some((x) => parseTaiwanInvoiceQR(x)) && values.some((x) => x.startsWith('**'))) break;
    }
  } catch {
    /* OCR/manual remains available */
  }
  return [...new Set(values)];
}
const failure = (e) =>
  e?.message === 'scan timeout'
    ? 'OCR 等候逾時，請重試或手動補填。'
    : e?.message === 'recognize'
      ? 'OCR 無法處理票面，請換圖或手動補填。'
      : 'OCR 引擎或字庫載入失敗，請檢查連線後重試，或手動補填。';
async function performOCR(bitmap, onProgress, hasQR = false) {
  let w;
  try {
    onProgress?.('loading', 0);
    const mod = await timeout(import(TESS_BASE + 'tesseract.esm.min.js'), 12000);
    const createWorker = mod.createWorker ?? mod.default?.createWorker;
    if (typeof createWorker !== 'function') throw new Error('OCR worker unavailable');
    let stop = false;
    let rejectLoad;
    const loadError = new Promise((_, reject) => {
      rejectLoad = reject;
    });
    const setup = createWorker('chi_tra+eng', 1, {
      workerPath: TESS_BASE + 'worker.min.js',
      corePath: TESS_BASE,
      langPath: TESS_BASE,
      cacheMethod: 'none',
      errorHandler: () => rejectLoad(Error('worker')),
      workerBlobURL: false,
      logger: (m) => {
        if (typeof onProgress === 'function') onProgress(m.status, m.progress);
      },
    }).then((x) => {
      if (stop) x.terminate().catch(() => {});
      else w = x;
      return x;
    });
    try {
      await timeout(Promise.race([setup, loadError]), 65000);
    } catch (e) {
      stop = true;
      throw e;
    }
    const scale = Math.min(2, 900 / Math.max(1, bitmap.width), 2400 / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bitmap.width * scale));
    c.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    // Auto layout separates QR blocks. A single text column keeps wide item/price pairs together.
    await timeout(w.setParameters({ tessedit_pageseg_mode: hasQR ? '3' : '4', preserve_interword_spaces: '1' }), 5000);
    const result = await timeout(
      w.recognize(c).catch(() => {
        throw Error('recognize');
      }),
      45000,
    );
    const data = result?.data;
    if (!data?.text?.trim() || data.confidence < 25)
      return empty('OCR 找不到清楚的票面文字，請對焦、避開反光後重拍，或手動補填。');
    return parseReceiptText(data.text);
  } finally {
    if (w) await timeout(w.terminate(), 2000).catch(() => {});
  }
}
export async function scanReceipt(file, { onProgress, allowOcr = true, supplementQr = true, paddle = false } = {}) {
  if (!file?.size) return empty('未選擇照片，可手動輸入。');
  if (file.size > 25 * 1024 * 1024) return empty('照片超過 25 MB，請縮小照片後再試，或手動輸入。');
  if (typeof document === 'undefined') return empty('照片辨識須在瀏覽器執行；可先手動輸入。');
  let bitmap;
  try {
    bitmap = await bitmapFromFile(file);
  } catch {
    return empty('無法開啟這張照片，請重拍或改用 JPG、PNG，再不行可手動輸入。');
  }
  try {
    onProgress?.('qr', 0);
    const codes = await qrCodes(bitmap);
    const headers = codes.filter((x) => parseTaiwanInvoiceQR(x));
    const rights = codes.filter((x) => x.startsWith('**'));
    if (headers.length > 1) return empty('這張照片辨識到不只一張發票，請一次拍一張。');
    if (headers.length === 1) {
      const qr = parseTaiwanInvoiceQR(headers[0], rights.length === 1 ? rights[0] : '');
      if (qr.sellerId === '00000000') qr.sellerId = '';
      if (rights.length > 1) qr.warning += ' 照片內有多個右側 QR，未合併其品項。';
      if (allowOcr && supplementQr) {
        try {
          const ocr = await performOCR(bitmap, onProgress, true);
          if (ocr.source === 'manual') qr.warning += ' ' + ocr.warning;
          else qr.source = 'both';
          if (ocr.merchant) qr.merchant = ocr.merchant;
          if (!qr.sellerId) qr.sellerId = ocr.sellerId;
          if (qr.total === 0 && ocr.total > 0) qr.total = ocr.total;
          if (qr.itemsIncomplete && ocr.items.length) {
            const known = new Set(qr.items.map((i) => i.name.replace(/\s/g, '')));
            const extra = ocr.items.filter((i) => !known.has(i.name.replace(/\s/g, '')));
            qr.items.push(...extra);
            if (extra.length) qr.warning += ' 品項由照片 OCR 補讀，請對照原照。';
          }
          if (ocr.total !== null && qr.total !== null && ocr.total !== qr.total)
            qr.warning += ' OCR 金額與 QR 不同，請核對實付金額。';
          if (ocr.date && ocr.date !== qr.date) qr.warning += ' OCR 日期與 QR 不同，請核對付款日期。';
          if (ocr.invoice && ocr.invoice !== qr.invoice)
            qr.warning += ' OCR 發票號碼與 QR 不同，請核對原件。';
        } catch (e) {
          qr.warning += ' ' + failure(e);
        }
      }
      return qr;
    }
    if (!allowOcr) return empty('沒有辨識到發票 QR，請補填，或啟用照片文字辨識。');
    if (paddle) {
      try {
        const { readPaddle } = await import('./paddle-receipt.mjs');
        const rows = await timeout(readPaddle(file, onProgress), 100000);
        const parsed = parseReceiptText(rows.text);
        if (!rows.text) return empty('PaddleOCR 未讀到票面，請重拍或改用原辨識。');
        if (rows.triplicate) {
          parsed.total = rows.checkedTotal;
          parsed.items = parsed.items.filter((i) => !/^(?:銷售額|銷售金額|未稅金額|營業稅|稅額|總計)/.test(i.name.replace(/\s/g, '')));
          parsed.warning += rows.checkedTotal === null
            ? ' 三聯式金額未能交叉驗算，請從原照補入總計。'
            : ' 銷售額加稅額與總計相符，仍請核對原照。';
        }
        return { ...parsed, source: 'paddle' };
      } catch (e) {
        console.warn('PaddleOCR unavailable:', e?.name, e?.message);
        return empty('本機 PaddleOCR 無法載入或辨識逾時，可改用原辨識或手動補填。');
      }
    }
    try {
      return await performOCR(bitmap, onProgress);
    } catch (e) {
      return empty(failure(e));
    }
  } finally {
    bitmap.close?.();
  }
}
