export const CATS = ['器材', '五金', '車輛', '保險', '油漆', '其他'];
export const TYPES = ['維修', '定期保養', '油料', '通行', '驗車', '空壓機', '其他'];
export const FLEET = ['貨車 01', '貨車 02', '貨車 03', '貨車 04', '貨車 05', '休旅車'].map((name, i) => ({
  id: 'v' + (i + 1),
  name,
  plate: '',
  compressor: i < 5 ? '空壓機 A0' + (i + 1) : '',
  nextInspection: i === 0 ? '2027-06-09' : '',
}));
export const DEMO_MONTH = '2026-12';
const row = (
  id,
  date,
  name,
  amount,
  category,
  vehicle = '',
  kind = '',
  items = [],
  invoice = '',
  merchant = '',
) => ({
  id,
  date,
  name,
  amount,
  category,
  vehicle,
  kind,
  items,
  invoice,
  merchant,
  purpose: '',
  sellerId: '',
  note: '',
  photo: '',
  status: 'paid',
});
export function initial() {
  return {
    version: 1,
    vehicles: structuredClone(FLEET),
    entries: [
      row(
        'demo1',
        '2026-12-16',
        '更換電瓶、檢查充電系統',
        6400,
        '車輛',
        'v1',
        '維修',
        [
          { name: '更換電瓶', amount: 5900 },
          { name: '檢查充電系統', amount: 500 },
        ],
        'AB-12345678',
        '示範汽車保修',
      ),
      row('demo2', '2026-12-15', '年度車險', 8400, '保險', 'v2'),
      row('demo3', '2026-12-14', '車用工具組', 4200, '器材'),
      row('demo4', '2026-12-13', '五金耗材補貨', 3800, '五金'),
      row('demo5', '2026-12-12', '柴油加油', 2100, '車輛', 'v1', '油料'),
      row('demo6', '2026-12-10', '空壓機換油', 1100, '車輛', 'v1', '空壓機', [
        { name: '更換潤滑油', amount: 1100 },
      ]),
      row('demo7', '2026-12-09', '定期驗車', 300, '車輛', 'v1', '驗車'),
      row('demo8', '2026-12-06', '日常雜支', 2160, '其他'),
    ],
  };
}
export const total = (rows) => rows.reduce((s, r) => s + (r.status === 'paid' ? r.amount : 0), 0);
export const inPeriod = (r, p) => !p || r.date.startsWith(p);
export const normalizeInvoice = (s = '') =>
  s
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s\-－]/g, '');
export function duplicate(rows, item) {
  let key = normalizeInvoice(item.invoice);
  return (
    key && rows.find((r) => r.id !== item.id && r.status === 'paid' && normalizeInvoice(r.invoice) === key)
  );
}
export function query(
  rows,
  { month = '', q = '', category = '', vehicle = '', start = '', end = '', status = 'paid' } = {},
) {
  const t = q.trim().toLocaleLowerCase();
  return rows.filter(
    (r) =>
      (!status || r.status === status) &&
      inPeriod(r, month) &&
      (!category || r.category === category) &&
      (!vehicle || r.vehicle === vehicle) &&
      (!start || r.date >= start) &&
      (!end || r.date <= end) &&
      (!t ||
        [
          r.name,
          r.merchant,
          r.purpose,
          r.invoice,
          r.note,
          r.date,
          r.date.replaceAll('-', '/'),
          ...r.items.map((i) => i.name),
        ].some((v) =>
          String(v ?? '')
            .toLocaleLowerCase()
            .includes(t),
        ) ||
        (/^[a-z]{2}[\s\-\d]+$/i.test(t) && normalizeInvoice(r.invoice).includes(normalizeInvoice(t)))),
  );
}
export const singleVehicle = (rows, id) => rows.filter((r) => r.vehicle === id);
const aliases = {
  換電瓶: '更換電瓶',
  換電池: '更換電瓶',
  換機油: '更換潤滑油',
  換油: '更換潤滑油',
  空壓機換油: '更換潤滑油',
  更換煞車來令片: '煞車來令片',
};
export function repeats(rows, kind) {
  let a = new Map();
  for (const r of rows)
    if (r.status === 'paid' && r.kind === kind)
      for (const n of new Set(
        (r.items.length ? r.items.map((i) => i.name) : [r.name])
          .map((x) => x.trim())
          .map((x) => aliases[x] ?? x)
          .filter(Boolean),
      ))
        a.set(n, (a.get(n) ?? 0) + 1);
  return [...a].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0], 'zh-Hant'));
}
export function cleanEntry(a) {
  if (
    !a ||
    typeof a !== 'object' ||
    !['paid', 'draft'].includes(a.status) ||
    typeof a.id !== 'string' ||
    !/^[a-z0-9_-]{1,100}$/i.test(a.id) ||
    !Array.isArray(a.items) ||
    a.items.length > 100
  )
    throw Error('支出格式不符');
  let key = [
    'id',
    'date',
    'name',
    'category',
    'vehicle',
    'kind',
    'invoice',
    'merchant',
    'sellerId',
    'purpose',
    'note',
    'photo',
  ];
  let b = {
    status: a.status,
    amount: Number(a.amount),
    items: a.items
      .map((i) => ({
        name: String(i.name ?? '').slice(0, 200),
        amount: i.amount === '' || i.amount == null ? null : Number(i.amount),
      }))
      .filter((i) => i.name),
  };
  for (const k of key) {
    b[k] = String(a[k] ?? '');
    if (b[k].length > (k === 'photo' ? (MAX_PHOTO * 4) / 3 + 32 : 1500)) throw Error('欄位或照片過大');
  }
  if (!CATS.includes(b.category)) b.category = '其他';
  if (!TYPES.includes(b.kind)) b.kind = '';
  if (b.photo && !/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(b.photo))
    throw Error('不支援的附件格式');
  if (
    b.items.some((i) => i.amount !== null && (!Number.isFinite(i.amount) || i.amount < 0 || i.amount > 1e9))
  )
    throw Error('品項金額不正確');
  if (
    b.status === 'paid' &&
    (!b.name.trim() ||
      !validDate(b.date) ||
      b.invoice.includes('?') ||
      !Number.isInteger(b.amount) ||
      b.amount < 1 ||
      b.amount > 1e9)
  )
    throw Error('請填品名、日期及大於零的實付金額');
  if (!Number.isFinite(b.amount)) b.amount = 0;
  if (b.status === 'draft' && a.amount === '') b.amount = '';
  return b;
}
export const MAX_PHOTO = 18 * 1024 * 1024;
export const MAX_BACKUP = 128 * 1024 * 1024;
const validDate = (s) =>
  /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
export const plateKey = (s) => normalizeInvoice(s).replace(/[‐‑‒–—]/g, '');
export const vehicleLabel = (v) => [v?.name, v?.plate].filter(Boolean).join(' · ');
export function cleanVehicle(v) {
  if (
    !v ||
    typeof v.id !== 'string' ||
    !/^[a-z0-9_-]{1,100}$/i.test(v.id) ||
    typeof v.name !== 'string' ||
    !v.name.trim()
  )
    throw Error('請填寫車名。');
  const name = v.name.trim(),
    plate = String(v.plate ?? '')
      .normalize('NFKC')
      .trim()
      .toUpperCase(),
    compressor = String(v.compressor ?? ''),
    nextInspection = v.nextInspection || '';
  if (
    name.length > 200 ||
    plate.length > 30 ||
    compressor.length > 200 ||
    (plate && !/^[A-Z0-9]+$/.test(plateKey(plate))) ||
    (nextInspection && !validDate(nextInspection))
  )
    throw Error('請檢查車名、車牌或驗車日期。');
  return { id: v.id, name, plate, compressor, nextInspection };
}
export function importBackup(o, { legacy = false } = {}) {
  if (!o || o.version !== 1 || !Array.isArray(o.entries) || !Array.isArray(o.vehicles))
    throw Error('不是 Company Ledger 的備份');
  const vehicles = o.vehicles.map(cleanVehicle),
    entries = o.entries.map(cleanEntry);
  const ids = new Set(),
    plates = new Set(),
    invoices = new Set();
  for (const v of vehicles) {
    const key = plateKey(v.plate);
    if (ids.has(v.id)) throw Error('車輛識別碼重複');
    if (key && plates.has(key)) throw Error('車牌重複，請確認車隊清單。');
    ids.add(v.id);
    plates.add(key);
  }
  if (new Set(entries.map((r) => r.id)).size !== entries.length) throw Error('備份包含重複紀錄');
  for (const r of entries) {
    if (r.vehicle && !ids.has(r.vehicle)) throw Error('找不到關聯車輛，請重新選擇。');
    if (r.status !== 'paid') continue;
    const key = normalizeInvoice(r.invoice);
    if (!legacy && key && invoices.has(key)) throw Error('發票號碼重複，尚未入帳。');
    invoices.add(key);
  }
  return { version: 1, entries, vehicles };
}
export function csv(rows, vehicles = FLEET) {
  const c = (s) => {
    s = String(s ?? '');
    if (/^\s*[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return (
    '\ufeff' +
    [
      [
        '付款日期',
        '名稱',
        '分類',
        '車輛',
        '車牌',
        '項目',
        '店家／廠商',
        '用途',
        '發票號碼',
        '實付金額',
        '備註',
      ],
      ...rows
        .filter((r) => r.status === 'paid')
        .map((r) => {
          const v = vehicles.find((v) => v.id === r.vehicle);
          return [
            r.date,
            r.name,
            r.category,
            v?.name,
            v?.plate,
            r.kind,
            r.merchant,
            r.purpose,
            r.invoice,
            r.amount,
            r.note,
          ];
        }),
    ]
      .map((row) => row.map(c).join(','))
      .join('\r\n')
  );
}
