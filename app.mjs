import {
  CATS,
  TYPES,
  DEMO_MONTH,
  initial,
  total,
  query,
  duplicate,
  singleVehicle,
  repeats,
  cleanEntry,
  importBackup,
  csv,
  cleanVehicle,
  vehicleLabel,
  MAX_PHOTO,
  MAX_BACKUP,
} from './model.mjs';
const shared = document.documentElement.hasAttribute('data-shared');
const storage = shared ? await import('./shared.mjs') : await import('./preview.mjs');
const $ = (s) => document.querySelector(s),
  view = $('#view'),
  money = (n) => 'NT$ ' + Number(n).toLocaleString('zh-TW');
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const id = () =>
  globalThis.crypto?.randomUUID?.() ?? String(Date.now()) + '-' + Math.random().toString(36).slice(2);
const localDate = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
let state,
  writing = false;
try {
  state = await storage.load();
} catch (e) {
  view.textContent = '帳本無法開啟，已保留原資料。' + e.message;
  throw e;
}
const freshFilter = () => ({ q: '', start: '', end: '', category: '', vehicle: '', status: 'paid' });
let page = 'home',
  month = shared ? localDate().slice(0, 7) : DEMO_MONTH,
  filter = freshFilter(),
  searchOpen = false,
  vehicle = '',
  detail = '',
  draft = null,
  scanInfo = '',
  suspicious = [],
  scanBusy = false,
  toastTimer;
async function save(next, group, id) {
  if (writing) return false;
  writing = true;
  try {
    state = await storage.save(next, state, group, id);
    return true;
  } catch (e) {
    say(e.message);
    if ($('#entryerror')) $('#entryerror').textContent = e.message;
    return false;
  } finally {
    writing = false;
  }
}
function say(s) {
  $('#toast').textContent = s;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('#toast').textContent = ''), 5500);
}
const btn = (name, act, cl = '') =>
  '<button type="button" class="btn ' + cl + '" data-act="' + act + '">' + name + '</button>';
const panel = (x, cl = '') => '<section class="panel ' + cl + '">' + x + '</section>';
const heading = (a, b = '', c = '') =>
  '<div class="lead"><div><h1>' + a + '</h1><p>' + b + '</p></div><div class="actions">' + c + '</div></div>';
const allRows = () => query(state.entries, { month });
const van = (id) => vehicleLabel(state.vehicles.find((v) => v.id === id));
const svgIcon = (c) => '<span class="icon" aria-hidden="true">' + c + '</span>';
function row(title, sub, end, act = '', glyph = '≡') {
  const inside =
    svgIcon(glyph) +
    '<span><strong>' +
    esc(title) +
    '</strong><small>' +
    esc(sub) +
    '</small></span><b>' +
    esc(end) +
    '</b>';
  return act
    ? '<button type="button" class="row" data-act="' + act + '">' + inside + '</button>'
    : '<div class="row">' + inside + '</div>';
}
const listing = (rows) =>
  rows.length
    ? '<div class="rows">' +
      [...rows]
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((r) =>
          row(
            r.name || '未命名草稿',
            [r.date, r.category, r.merchant, r.purpose, van(r.vehicle), r.invoice]
              .filter(Boolean)
              .join(' · '),
            r.status === 'draft' ? '草稿' : money(r.amount),
            'entry:' + esc(r.id),
            r.status === 'draft' ? '✎' : '›',
          ),
        )
        .join('') +
      '</div>'
    : '<p class="empty">沒有符合的紀錄。</p>';
const grand = (rows, label = '總支出') =>
  '<div class="total"><span><small>只計已付款項</small><br><strong>' +
  label +
  '</strong></span><b>' +
  money(total(rows)) +
  '</b></div>';
const kpis = (arr) =>
  '<div class="kpis">' +
  arr.map(([t, v]) => '<div class="kpi"><small>' + t + '</small><strong>' + v + '</strong></div>').join('') +
  '</div>';
function field(label, n, val = '', opts = {}) {
  let k = esc(n),
    v = esc(val),
    a = ' name="' + k + '" id="' + k + '"';
  let node = opts.list
    ? '<select' +
      a +
      '>' +
      opts.list
        .map((x) => {
          let [key, title] = Array.isArray(x) ? x : [x, x];
          return (
            '<option value="' +
            esc(key) +
            '"' +
            (String(key) === String(val) ? ' selected' : '') +
            '>' +
            esc(title) +
            '</option>'
          );
        })
        .join('') +
      '</select>'
    : opts.multiline
      ? '<textarea' + a + ' rows="2" maxlength="1500">' + v + '</textarea>'
      : '<input' +
        a +
        ' type="' +
        (opts.type ?? 'text') +
        '" value="' +
        v +
        '" ' +
        (opts.type === 'number'
          ? 'min="0" max="1000000000" step="1" inputmode="numeric"'
          : 'maxlength="200"') +
        '>';
  return (
    '<div class="formrow ' +
    (opts.wide ? 'wide ' : '') +
    (opts.warn ? 'warn' : '') +
    '"><label for="' +
    k +
    '">' +
    label +
    '</label>' +
    node +
    '</div>'
  );
}
function monthControl() {
  return field('統計月份（清空可看全部）', 'month', month, { type: 'month' });
}
function categories(rows, linked = false) {
  return CATS.map((c, i) => {
    let x = rows.filter((r) => r.category === c);
    return row(
      c,
      x.length + ' 筆',
      money(total(x)),
      linked ? 'cat:' + c : '',
      ['▣', '◇', '▰', '◈', '◒', '≡'][i],
    );
  }).join('');
}
function bars(rows) {
  let t = total(rows);
  return CATS.map((c) => {
    let n = total(rows.filter((r) => r.category === c));
    return (
      '<div class="bar"><div><strong>' +
      c +
      '</strong><span>' +
      money(n) +
      '</span></div><div class="line"><i style="width:' +
      (t ? (100 * n) / t : 0) +
      '%"></i></div></div>'
    );
  }).join('');
}
function home() {
  let r = allRows();
  return (
    heading('支出總覽', '記一筆，查得到。所有數字只計入已付款項。', btn('＋ 新增支出', 'new', 'primary')) +
    '<div class="split"><div class="stack">' +
    panel(
      '<div class="sectionhead"><h2>支出分類</h2><small>' +
        r.length +
        ' 筆</small></div>' +
        categories(r, true) +
        grand(r),
    ) +
    '</div><div class="stack">' +
    panel(monthControl()) +
    panel(
      '<div class="sectionhead"><h2>最近支出</h2>' +
        btn('查看全部', 'expenses', 'link') +
        '</div>' +
        listing(r.slice(0, 4)),
    ) +
    '</div></div>'
  );
}
function filtered() {
  return query(state.entries, {
    ...filter,
    month: filter.start || filter.end || filter.status === 'draft' ? '' : month,
  });
}
function results() {
  const r = filtered(),
    period =
      filter.start || filter.end
        ? [filter.start || '不限', filter.end || '不限'].join(' ～ ')
        : filter.status === 'draft' || !month
          ? '全部月份'
          : month;
  return (
    '<small>' +
    esc(period) +
    ' · ' +
    (filter.status === 'draft' ? '草稿未入帳' : '已入帳') +
    '</small><div class="sectionhead"><h2>' +
    esc(filter.category || '全部分類') +
    ' · ' +
    r.length +
    ' 筆</h2><b>小計 ' +
    money(total(r)) +
    '</b></div>' +
    listing(r)
  );
}
function expenses() {
  const form =
    '<form id="filters" class="filter">' +
    field('搜尋名稱、日期、店家、用途、備註或發票號碼', 'q', filter.q, { wide: true }) +
    field('起日', 'start', filter.start, { type: 'date' }) +
    field('迄日', 'end', filter.end, { type: 'date' }) +
    field('分類', 'category', filter.category, { list: [['', '全部分類'], ...CATS] }) +
    field('車輛', 'vehicle', filter.vehicle, {
      list: [['', '全部車輛'], ...state.vehicles.map((v) => [v.id, vehicleLabel(v)])],
    }) +
    field('狀態', 'status', filter.status, {
      list: [
        ['paid', '已入帳'],
        ['draft', '待確認草稿'],
      ],
    }) +
    '<div class="actions">' +
    btn('清除篩選', 'clear') +
    '</div></form>';
  return (
    heading(
      '支出明細',
      '',
      btn(searchOpen ? '收起搜尋' : '搜尋與篩選', 'search') + btn('＋ 新增', 'new', 'primary'),
    ) +
    (searchOpen
      ? panel(form + monthControl() + '<p class="hint">指定起迄日或查詢草稿時不限統計月份。</p>', 'searchbox')
      : '') +
    '<div class="split">' +
    panel('<div id="results">' + results() + '</div>') +
    grand(allRows(), '統計期間總支出') +
    '</div>'
  );
}
const blank = (v = '', k = '') => ({
  id: id(),
  name: '',
  date: !shared && month === DEMO_MONTH ? '2026-12-16' : localDate(),
  amount: '',
  category: v ? '車輛' : '其他',
  vehicle: v,
  kind: k,
  merchant: '',
  purpose: '',
  invoice: '',
  sellerId: '',
  note: '',
  photo: '',
  items: [],
  status: 'draft',
});
const fileControls = () =>
  '<input id="camera" class="hideinput" type="file" accept="image/*" capture="environment" tabindex="-1" aria-label="拍攝發票"><input id="choose" class="hideinput" type="file" accept="image/*" tabindex="-1" aria-label="選取發票">';
function add() {
  if (draft) return review();
  return (
    heading('新增支出', '拍完先核對，再正式入帳。') +
    '<div class="split">' +
    panel(
      btn(
        '<span>▣　拍照掃發票／收據<small>辨識日期、金額與發票號碼</small></span>',
        'camera',
        'primary full receiptbtn',
      ) +
        '<div class="actions" style="margin-top:10px">' +
        btn('從相簿選取', 'choose') +
        btn('手動輸入', 'manual') +
        '</div>' +
        fileControls(),
    ) +
    panel(
      '<h2>掃描之後</h2><p>原始照片和辨識結果會一起顯示。你可以改任何欄位、不確定就先存草稿。</p><div class="actions" style="margin-top:10px">' +
        (shared ? '' : btn('試跑示範發票', 'example', 'subtle')) +
        btn('查看草稿', 'drafts', 'link') +
        '</div>',
    ) +
    '</div>'
  );
}
const itemrow = (r, i) =>
  '<div class="item">' +
  field('品項 ' + (i + 1), 'item-name-' + i, r.name) +
  field('金額', 'item-cost-' + i, r.amount ?? '', { type: 'number' }) +
  btn('移除', 'remove-item:' + i) +
  '</div>';
function thumb(r) {
  return r.photo
    ? '<div class="photoarea"><a href="' +
        esc(r.photo) +
        '" download="receipt.' +
        r.photo.split(';')[0].split('/')[1] +
        '" aria-label="下載發票照片"><img src="' +
        esc(r.photo) +
        '" alt="發票照片"></a></div>'
    : '<div class="photoarea"><p>沒有附上發票照片。</p></div>';
}
function review() {
  let r = draft,
    w = (n) => suspicious.includes(n);
  return (
    heading(
      r.status === 'paid' ? '編輯支出' : '確認發票',
      r.status === 'paid' ? '已入帳，儲存修正後會重新加總。' : '先核對、修正，再確認入帳。',
      btn('返回', 'back-new'),
    ) +
    '<div class="split equal">' +
    panel(
      '<h2>原始照片</h2>' +
        thumb(r) +
        '<div class="actions" style="margin-top:10px">' +
        btn('重拍', 'camera') +
        btn('換圖', 'choose') +
        (r.photo && !scanBusy ? btn(shared ? '重新辨識' : '手寫票辨識（PaddleOCR）', 'retry') : '') +
        (r.photo && !scanBusy && !shared ? btn('改用原辨識', 'retry-legacy') : '') +
        '</div>' +
        fileControls() +
        '<p id="scan" role="status" class="notice ' +
        (suspicious.length ? 'warn' : '') +
        '">' +
        esc(scanInfo) +
        '</p>',
    ) +
    panel(
      '<h2>可修改欄位</h2><form id="entryform"><div class="fields">' +
        field('支出名稱', 'name', r.name, { wide: true, warn: w('name') }) +
        field('付款日期', 'date', r.date, { type: 'date', warn: w('date') }) +
        field('實付金額（TWD）', 'amount', r.amount, { type: 'number', warn: w('amount') }) +
        field('店家／油漆廠商', 'merchant', r.merchant, { warn: w('merchant') }) +
        field('用途', 'purpose', r.purpose) +
        field('發票號碼', 'invoice', r.invoice, { warn: w('invoice') }) +
        field('分類', 'category', r.category, { list: CATS }) +
        field('車輛（選填）', 'vehicle', r.vehicle, {
          list: [['', '不關聯車輛'], ...state.vehicles.map((v) => [v.id, vehicleLabel(v)])],
        }) +
        field('車輛支出項目（選填）', 'kind', r.kind, { list: [['', '不指定'], ...TYPES] }) +
        field('賣方統編（選填）', 'sellerId', r.sellerId) +
        field('備註', 'note', r.note, { wide: true, multiline: true }) +
        '</div><div class="sectionhead" style="margin-top:14px"><h3>發票品項／維修工項</h3>' +
        btn('＋ 新增品項', 'add-item', 'link') +
        '</div>' +
        r.items.map(itemrow).join('') +
        '<div id="entryerror" aria-live="polite"></div><div class="actions" style="margin-top:14px">' +
        btn(r.status === 'paid' ? '儲存修正' : '確認入帳', 'post', 'primary') +
        (r.status === 'paid' ? '' : btn('先存草稿', 'save-draft')) +
        '</div></form>',
    ) +
    '</div>'
  );
}
function entry() {
  let r = state.entries.find((v) => v.id === detail);
  if (!r) return expenses();
  return (
    heading(
      esc(r.name || '未命名草稿'),
      esc([r.date, r.category, van(r.vehicle)].filter(Boolean).join(' · ')),
      btn('返回支出', 'expenses') + btn('編輯', 'edit:' + esc(r.id), 'primary'),
    ) +
    '<div class="split">' +
    panel(
      '<h2>支出資料</h2>' +
        grand([r], r.status === 'paid' ? '實付金額' : '草稿未入帳') +
        row('發票號碼', r.invoice || '未填', '') +
        row(r.category === '油漆' ? '油漆廠商' : '店家', r.merchant || '未填', '') +
        (r.purpose || r.category === '油漆' ? row('用途', r.purpose || '未填', '') : '') +
        (r.note ? row('備註', r.note, '') : '') +
        r.items.map((i) => row(i.name, '品項', i.amount == null ? '' : money(i.amount))).join(''),
    ) +
    panel('<h2>發票附件</h2>' + thumb(r)) +
    '</div>'
  );
}
function fleet() {
  return (
    heading(
      '車輛',
      state.vehicles.length + ' 台車。各車支出包含關聯保險，公司支出只加一次。',
      btn('＋ 新增車輛', 'add-vehicle', 'primary'),
    ) +
    '<div class="split">' +
    panel(
      '<h2>車隊清單</h2>' +
        state.vehicles
          .map((v) => {
            let r = singleVehicle(allRows(), v.id);
            return row(
              vehicleLabel(v),
              '進廠維修 ' + r.filter((e) => e.kind === '維修').length + ' 次',
              money(total(r)),
              'vehicle:' + v.id,
              '▰',
            );
          })
          .join(''),
    ) +
    panel(
      monthControl() +
        '<p class="notice" style="margin-top:12px">車輛履歷內可查油料、保險、驗車和空壓機保養。</p>',
    ) +
    '</div>'
  );
}
function vehicleForm() {
  const v = state.vehicles.find((v) => v.id === vehicle);
  return (
    heading(v ? '編輯車輛' : '新增車輛', '車牌可留空，改名後會保留原有履歷。') +
    panel(
      '<form id="vehicleform" class="fields">' +
        field('車名', 'vehicleName', v?.name) +
        field('車牌（選填）', 'plate', v?.plate) +
        '<div class="actions wide">' +
        btn('儲存車輛', 'save-vehicle', 'primary') +
        btn('取消', v ? 'vehicle:' + vehicle : 'fleet') +
        '</div></form>',
    )
  );
}
async function saveVehicle() {
  try {
    const old = state.vehicles.find((v) => v.id === vehicle);
    const v = cleanVehicle({
      ...old,
      id: old?.id || id(),
      name: $('#vehicleName').value,
      plate: $('#plate').value,
    });
    const vehicles = old ? state.vehicles.map((x) => (x === old ? v : x)) : [...state.vehicles, v];
    if (await save({ ...state, vehicles }, 'vehicles', v.id)) {
      vehicle = v.id;
      go('vehicle');
      say('車輛已儲存。');
    }
  } catch (e) {
    say(e.message);
  }
}
function vehiclePage(compressor = false) {
  let v = state.vehicles.find((v) => v.id === vehicle);
  if (!v) return fleet();
  let r = singleVehicle(allRows(), v.id),
    cr = r.filter((x) => x.kind === '空壓機');
  let last = query(state.entries)
    .filter((r) => r.vehicle === v.id && r.kind === '驗車')
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  if (compressor) {
    return (
      heading(
        esc(v.compressor),
        esc(vehicleLabel(v)) + ' · 獨立設備保養履歷',
        btn('返回車輛', 'vehicle:' + v.id),
      ) +
      '<div class="split">' +
      panel(
        '<h2>空壓機支出</h2>' +
          kpis([
            ['保養次數', cr.length + ' 次'],
            ['費用', money(total(cr))],
          ]) +
          listing(cr) +
          btn('＋ 新增空壓機保養', 'prefill:' + v.id + ':空壓機', 'primary'),
      ) +
      panel(
        '<h2>重複工項</h2>' +
          repeatList(singleVehicle(query(state.entries), v.id), '空壓機') +
          '<p class="notice">空壓機的保養次數不列入車輛進廠維修。這些費用已包含在車輛與公司總支出，不另外加一次。</p>',
      ) +
      '</div>'
    );
  }
  return (
    heading(
      esc(vehicleLabel(v)),
      '各項支出、進廠維修、驗車與隨車設備。',
      btn('車輛清單', 'fleet') + btn('編輯車輛', 'edit-vehicle', 'primary'),
    ) +
    '<div class="split"><div class="stack">' +
    panel(
      kpis([
        ['進廠維修', r.filter((e) => e.kind === '維修').length + ' 次'],
        ['車輛相關支出', money(total(r))],
      ]) +
        '<div class="actions" style="margin-top:10px">' +
        btn('＋ 記維修', 'prefill:' + v.id + ':維修', 'primary') +
        btn('＋ 記油料', 'prefill:' + v.id + ':油料') +
        btn('＋ 記保險', 'prefill:' + v.id + ':保險') +
        btn('＋ 記驗車費', 'prefill:' + v.id + ':驗車') +
        '</div>',
    ) +
    panel('<h2>車輛明細</h2>' + listing(r)) +
    '</div><div class="stack">' +
    panel(
      '<h2>驗車紀錄</h2>' +
        row('上次已記錄驗車', last?.date || '尚無紀錄', last ? money(last.amount) : '') +
        field('下次驗車日期（提醒，不計支出）', 'inspection-next', v.nextInspection, { type: 'date' }) +
        btn('儲存驗車日期', 'save-inspection', 'subtle'),
    ) +
    (v.compressor
      ? panel(
          '<h2>隨車設備</h2>' + row(v.compressor, '查看獨立保養履歷', money(total(cr)), 'compressor', '▣'),
        )
      : '') +
    panel('<h2>維修重複工項</h2>' + repeatList(singleVehicle(query(state.entries), v.id), '維修')) +
    '</div></div>'
  );
}
const repeatList = (r, k) => {
  let x = repeats(r, k);
  return x.length
    ? x.map(([n, c]) => row(n, '相同工項每次進廠最多計一次', c + ' 次')).join('')
    : '<p class="empty">目前沒有工項。</p>';
};
function analytics() {
  let r = allRows();
  return (
    heading('支出分析', '查分類、各車花費，以及維修的重複工項。') +
    '<div class="split"><div class="stack">' +
    panel(monthControl()) +
    panel('<h2>分類支出</h2>' + bars(r) + grand(r)) +
    '</div><div class="stack">' +
    panel(
      '<h2>各車維修頻率</h2>' +
        state.vehicles
          .map((v) => {
            let x = singleVehicle(r, v.id);
            return row(
              vehicleLabel(v),
              x.filter((e) => e.kind === '維修').length +
                ' 次維修 · ' +
                x.filter((e) => e.kind === '定期保養').length +
                ' 次定期保養',
              money(total(x)),
              'vehicle:' + v.id,
              '▰',
            );
          })
          .join(''),
    ) +
    panel('<h2>重複維修工項</h2>' + repeatList(r, '維修')) +
    '</div></div>'
  );
}
function backup() {
  return (
    heading(
      '資料與備份',
      shared ? '共用帳本 · 還原將替換所有人的資料。' : '單裝置預覽 · 資料只存在這個瀏覽器。',
    ) +
    '<div class="split">' +
    panel(
      '<h2>下載與還原</h2><p>JSON 備份同時保留帳目、草稿、設備資料與發票照片；CSV 只匯出已入帳明細。</p><div class="actions" style="margin-top:10px">' +
        btn('下載 JSON 備份', 'export-json', 'primary') +
        btn('下載 CSV', 'export-csv') +
        btn('還原 JSON', 'import') +
        '</div><input class="hideinput" id="importfile" type="file" accept=".json,application/json" tabindex="-1" aria-label="選擇 JSON 帳本備份">',
    ) +
    (shared
      ? panel('<h2>共用帳本</h2><p>請將備份存放在安全位置。</p>' + btn('登出', 'logout'))
      : panel(
          '<h2>示範資料</h2><p>重設只會清除這個瀏覽器的帳本資料。若要保留請先下載備份。</p><div class="actions" style="margin-top:10px">' +
            btn('重設示範資料', 'reset') +
            '</div>',
        )) +
    '</div>'
  );
}
function render(focus = true) {
  let views = {
    home,
    vehicleForm,
    expenses,
    new: add,
    entry,
    fleet,
    vehicle: () => vehiclePage(false),
    compressor: () => vehiclePage(true),
    analytics,
    backup,
  };
  view.innerHTML = '<div class="body">' + views[page]() + '</div>';
  for (const b of document.querySelectorAll('[data-view]')) {
    let active =
      { vehicleForm: 'fleet', entry: 'expenses', vehicle: 'fleet', compressor: 'fleet' }[page] ?? page;
    b.setAttribute('aria-current', active === b.dataset.view ? 'page' : 'false');
  }
  if (focus) view.focus({ preventScroll: true });
}
function go(p) {
  page = p;
  render();
  window.scrollTo(0, 0);
}
function route(p) {
  searchOpen = false;
  draft = null;
  if (p === 'new') {
    scanInfo = '';
    suspicious = [];
  }
  go(p);
}
function capture() {
  let f = $('#entryform');
  if (!f || !draft) return;
  let d = new FormData(f);
  for (const key of [
    'name',
    'date',
    'amount',
    'merchant',
    'invoice',
    'category',
    'vehicle',
    'kind',
    'sellerId',
    'purpose',
    'note',
  ])
    draft[key] = String(d.get(key) ?? '');
  draft.items = draft.items.map((_, i) => ({
    name: String(d.get('item-name-' + i) ?? ''),
    amount: String(d.get('item-cost-' + i) ?? ''),
  }));
}
async function persist(status) {
  if (scanBusy) {
    say('辨識中，請完成核對後再儲存。');
    return;
  }
  capture();
  let r;
  try {
    r = cleanEntry({ ...draft, status });
    let prev = duplicate(state.entries, r);
    if (status === 'paid' && prev)
      throw Error('發票號碼與「' + prev.name + '」重複，尚未入帳。可先存草稿核對。');
    if (status === 'paid' && r.category === '保險') r.kind = '';
    if (status === 'paid' && r.category === '車輛' && r.kind && !r.vehicle)
      throw Error('這筆車輛支出請先選車輛。');
  } catch (e) {
    $('#entryerror').innerHTML = '<p class="notice warn">' + esc(e.message) + '</p>';
    return;
  }
  if (
    await save({ ...state, entries: [...state.entries.filter((v) => v.id !== r.id), r] }, 'entries', r.id)
  ) {
    if (status === 'paid' && month && r.date.slice(0, 7) !== month) month = r.date.slice(0, 7);
    draft = null;
    detail = r.id;
    go('entry');
    say(status === 'paid' ? '已確認入帳。' : '已存草稿，未計入支出。');
  }
}
function exportFile(name, text, type) {
  let url = URL.createObjectURL(new Blob([text], { type }));
  let a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const labels = {
  invoice: '發票號碼',
  date: '日期',
  amount: '金額',
  merchant: '店家',
  items: '品項',
  sellerId: '賣方統編',
};
let touched = new Set(),
  auto = {};
function readPhoto(file) {
  if (!/^image\/(png|jpeg|webp)$/i.test(file.type) || file.size > MAX_PHOTO)
    throw Error('請選 JPG、PNG 或 WebP，原始檔上限 18 MB。');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('檔案讀取失敗，請重新選取。'));
    reader.readAsDataURL(file);
  });
}
async function photo(file, retry = false, paddle = !shared) {
  if (!file || scanBusy) return;
  capture();
  if (!draft) {
    draft = { ...blank(), date: '' };
    touched.clear();
    auto = {};
  }
  const r = draft;
  scanBusy = true;
  scanInfo = '讀取原照…';
  suspicious = [];
  go('new');
  const update = (stage, n) => {
    if (draft !== r || !scanBusy || page !== 'new') return;
    scanInfo =
      stage === 'paddle-loading'
        ? '載入手機端辨識模型…首次需下載模型與引擎。'
        : stage === 'paddle-running'
          ? 'PaddleOCR 正在本機辨識…'
          : stage === 'qr'
        ? '掃描發票 QR…'
        : stage === 'recognizing text'
          ? '票面 OCR 辨識中 ' + Math.round(n * 100) + '%'
          : '載入 OCR 引擎與字庫…';
    if ($('#scan')) $('#scan').textContent = scanInfo;
  };
  try {
    const data = retry ? r.photo : await readPhoto(file);
    if (retry) file = await (await fetch(data)).blob();
    if (draft !== r) return;
    capture();
    if (!retry) {
      for (const k of Object.keys(auto)) if (!touched.has(k)) r[k] = k === 'items' ? [] : '';
      auto = {};
      r.photo = data;
    }
    render(false);
    const { scanReceipt } = await import('./receipt.mjs');
    const scan = await scanReceipt(file, { onProgress: update, paddle, supplementQr: !paddle });
    if (draft !== r) return;
    capture();
    // Clear earlier automatic suggestions on re-scan, never the user's edits.
    if (retry) {
      for (const k of Object.keys(auto)) if (!touched.has(k)) r[k] = k === 'items' ? [] : '';
      auto = {};
    }
    const values = { ...scan, name: scan.items[0]?.name, amount: scan.total };
    const missing = [];
    for (const k of [...Object.keys(labels), 'name']) {
      const value = values[k];
      if (value == null || value === '' || (k === 'items' && !value.length)) {
        if (labels[k]) missing.push(k);
        continue;
      }
      if (!touched.has(k) && (k in auto || (k === 'items' ? !r.items.length : !r[k])))
        auto[k] = r[k] = k === 'items' ? structuredClone(value) : value;
    }
    suspicious = [...new Set(['amount', ...missing])];
    scanInfo =
      { both: 'QR ＋ 票面 OCR', qr: 'QR', ocr: '票面 OCR', paddle: 'PaddleOCR（本機）', manual: '未辨識成功' }[scan.source] +
      '。' +
      scan.warning +
      (missing.length ? ' 未讀到：' + missing.map((k) => labels[k]).join('、') + '。' : '') +
      ' 請核對後再入帳。';
  } catch (e) {
    capture();
    scanInfo = '辨識失敗，' + e.message + ' 可重試或手動補填。';
    suspicious = ['invoice', 'date', 'amount'];
  } finally {
    scanBusy = false;
    if (draft === r && page === 'new') {
      const el = document.activeElement,
        active = el.closest('#entryform') && el.id;
      const pos = active && el.selectionStart;
      render(false);
      if (active) {
        const next = document.getElementById(active);
        next?.focus({ preventScroll: true });
        if (typeof pos === 'number') next?.setSelectionRange(pos, pos);
      }
    }
  }
}
document.addEventListener('click', async (e) => {
  if (writing) return;
  if (
    scanBusy &&
    e.target.closest('[data-view],[data-act]') &&
    !e.target.closest('[data-act="add-item"],[data-act^="remove-item"]')
  ) {
    say('正在辨識，可先修改欄位。');
    return;
  }
  if (
    e.target.closest(
      '[data-view="new"],[data-act="manual"],[data-act^="prefill:"],[data-act^="edit:"],[data-act="example"]',
    )
  ) {
    auto = {};
    touched.clear();
  }
  let v = e.target.closest('[data-view]');
  if (v) {
    route(v.dataset.view);
    return;
  }
  let b = e.target.closest('[data-act]');
  if (!b) return;
  let [a, x, y] = b.dataset.act.split(':');
  if (['home', 'expenses', 'new', 'fleet', 'analytics', 'backup'].includes(a)) {
    route(a);
    return;
  }
  switch (a) {
    case 'logout':
      await storage.logout();
      break;
    case 'add-vehicle':
      vehicle = '';
      go('vehicleForm');
      break;
    case 'edit-vehicle':
      go('vehicleForm');
      break;
    case 'save-vehicle':
      await saveVehicle();
      break;
    case 'search':
      searchOpen = !searchOpen;
      render(false);
      break;
    case 'retry':
      await photo(draft.photo, true);
      break;
    case 'retry-legacy':
      await photo(draft.photo, true, false);
      break;
    case 'cat':
      searchOpen = false;
      filter = { ...freshFilter(), category: x };
      go('expenses');
      break;
    case 'clear':
      filter = freshFilter();
      render();
      break;
    case 'drafts':
      searchOpen = false;
      filter = { ...freshFilter(), status: 'draft' };
      go('expenses');
      break;
    case 'camera':
    case 'choose':
      if (scanBusy) {
        say('上一張仍在辨識，請稍等。');
        break;
      }
      $('#' + a).click();
      break;
    case 'manual':
      draft = blank();
      auto.date = draft.date;
      scanInfo = '';
      suspicious = [];
      go('new');
      break;
    case 'example': {
      try {
        const sample = await fetch('./sample-receipt.png');
        if (!sample.ok) throw Error();
        const file = await sample.blob();
        if (page === 'new' && !draft) await photo(file, false, false);
      } catch {
        say('無法讀取示範發票，請重試。');
      }
      break;
    }
    case 'entry':
      detail = x;
      go('entry');
      break;
    case 'edit':
      draft = structuredClone(state.entries.find((r) => r.id === x));
      scanInfo = '';
      suspicious = [];
      go('new');
      break;
    case 'back-new':
      if (scanBusy) {
        say('照片辨識中。');
        break;
      }
      draft = null;
      go('new');
      break;
    case 'add-item':
      touched.add('items');
      capture();
      draft.items.push({ name: '', amount: '' });
      render(false);
      $('#item-name-' + (draft.items.length - 1))?.focus();
      break;
    case 'remove-item':
      touched.add('items');
      capture();
      draft.items.splice(Number(x), 1);
      render(false);
      break;
    case 'post':
      capture();
      if (draft.invoice.includes('?')) {
        $('#entryerror').innerHTML =
          '<p class="notice warn">請先修正發票號碼中的問號，或在確認沒有發票號碼時留空。</p>';
        break;
      }
      persist('paid');
      break;
    case 'save-draft':
      persist('draft');
      break;
    case 'vehicle':
      vehicle = x;
      go('vehicle');
      break;
    case 'compressor':
      go('compressor');
      break;
    case 'prefill':
      draft = blank(x, y === '保險' ? '' : y);
      auto.date = draft.date;
      if (y === '保險') draft.category = '保險';
      scanInfo = '';
      suspicious = [];
      go('new');
      break;
    case 'save-inspection':
      if (
        await save(
          {
            ...state,
            vehicles: state.vehicles.map((v) =>
              v.id === vehicle ? { ...v, nextInspection: $('#inspection-next').value } : v,
            ),
          },
          'vehicles',
          vehicle,
        )
      ) {
        render(false);
        say('驗車日期已儲存，未新增支出。');
      }
      break;
    case 'export-json':
      exportFile('Company Ledger.json', JSON.stringify(state), 'application/json');
      break;
    case 'export-csv':
      exportFile('Company Ledger.csv', csv(state.entries, state.vehicles), 'text/csv;charset=utf-8');
      break;
    case 'import':
      $('#importfile').click();
      break;
    case 'reset':
      if (window.confirm('要清除本機示範資料，恢復初始帳本嗎？')) {
        if (!shared && (await save(initial()))) {
          month = DEMO_MONTH;
          go('home');
          say('已恢復示範資料。');
        }
      }
      break;
  }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'inspection-next') e.target.dataset.dirty = '1';
  if (e.target.closest('#entryform'))
    touched.add(e.target.name.startsWith('item-') ? 'items' : e.target.name);
  if (e.target.closest('#filters')) {
    filter[e.target.name] = e.target.value;
    $('#results').innerHTML = results();
  }
});
document.addEventListener('change', async (e) => {
  let el = e.target;
  if (el.id === 'month') {
    month = el.value;
    render(false);
  } else if (el.id === 'camera' || el.id === 'choose') {
    let f = el.files[0];
    el.value = '';
    await photo(f);
  } else if (el.id === 'importfile') {
    let f = el.files[0];
    el.value = '';
    if (!f) return;
    try {
      if (f.size > MAX_BACKUP) throw Error('備份檔過大。');
      let next = importBackup(JSON.parse(await f.text()));
      if (
        window.confirm(
          '以備份內 ' +
            next.entries.length +
            ' 筆紀錄替換' +
            (shared ? '所有人的共用帳本' : '這個瀏覽器的帳本') +
            '？',
        )
      )
        if (await save(next)) {
          go('home');
          say('帳本與附件已還原。');
        }
    } catch (err) {
      say('無法還原：' + err.message);
    }
  }
});
document.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'vehicleform' && !writing) saveVehicle();
});
render(false);
if (shared)
  storage.watch(
    () =>
      !writing &&
      !draft &&
      !['new', 'vehicleForm'].includes(page) &&
      !view.querySelector('input:focus,select:focus') &&
      !view.querySelector('[data-dirty]'),
    (next) => {
      state = next;
      render(false);
    },
    say,
  );
