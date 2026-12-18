const amount = /^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/;
const saleLabel = /^(?:銷售額(?:合計)?|銷售金額|未稅金額)$/;
const taxLabel = /^(?:營業稅|稅額)$/;
const totalLabel = /^(?:總計|總金額|含稅總額|總額)$/;

export function paddleRows(items) {
  const lines = [];
  for (const item of items ?? []) {
    if (!item?.text || !Number.isFinite(item.score) || item.score < 0.55 || !Array.isArray(item.poly)) continue;
    const p = item.poly;
    if (p.length < 4 || p.some((v) => !Array.isArray(v) || v.length < 2 || !v.slice(0, 2).every(Number.isFinite))) continue;
    const xs = p.map((v) => v[0]), ys = p.map((v) => v[1]);
    const top = Math.min(...ys), bottom = Math.max(...ys);
    lines.push({ text: item.text.trim().normalize('NFKC'), x: Math.min(...xs), right: Math.max(...xs),
      y: (top + bottom) / 2, h: bottom - top });
  }
  const rows = [];
  for (const l of lines.sort((a, b) => a.y - b.y)) {
    const row = rows.find((r) => Math.abs(r.y - l.y) <= Math.min(r.h, l.h) * 0.57);
    if (row) row.cells.push(l);
    else rows.push({ y: l.y, h: l.h, cells: [l] });
  }
  const amounts = [new Set(), new Set(), new Set()];
  const keys = lines.flatMap((cell) => {
    let label = cell.text.replace(/[\s:：]/g, '');
    const inline = label.match(/^(.+?)(\d[\d,.]*)$/);
    if (inline) label = inline[1];
    const field = [saleLabel, taxLabel, totalLabel].findIndex((re) => re.test(label));
    return field < 0 ? [] : [{ cell, inline, field }];
  });
  for (const { cell, inline, field } of keys) {
    const neighbour = Math.min(...keys.filter((k) => k.cell !== cell).map((k) => Math.abs(k.cell.y - cell.y)));
    const matched = lines.filter((v) => v.x >= cell.right &&
      Math.abs(v.y - cell.y) <= Math.min(Math.max(v.h, cell.h) * 0.95, neighbour * 0.47));
    const readings = inline ? [inline[2]] : matched.map((v) => v.text.replace(/^NT\s*\$|^\$/gi, '').trim());
    for (const value of readings) if (amount.test(value)) amounts[field].add(Number(value.replaceAll(',', '')));
  }
  const text = rows.map(({ cells }) => cells.sort((a, b) => a.x - b.x).map((c) => c.text).join(' ')).join('\n');
  const triplicate = /三\s*聯\s*式/.test(text) || amounts[0].size > 0 || amounts[1].size > 0;
  const [sale, tax, total] = amounts.map((xs) => xs.size === 1 ? [...xs][0] : null);
  const checkedTotal = sale !== null && tax !== null && total > 0 && Math.round((sale + tax - total) * 100) === 0 ? total : null;
  return { text, triplicate, checkedTotal };
}
