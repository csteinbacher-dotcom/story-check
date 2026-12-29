// Small CSV reader: quotes, doubled quotes, commas and line breaks inside quotes.
exports.parse = text => {
  const rows = []; let row = [], cell = '', q = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (q) throw new Error('The file ends in the middle of a quoted value. Download it again.');
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const full = rows.filter(r => r.some(x => x.trim()));
  const head = (full.shift() || []).map(h => h.trim().toLowerCase());
  return { head, rows: full.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]))) };
};
