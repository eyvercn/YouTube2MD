// Hidden document: it has Blob URLs, local folder access (File System Access) and SheetJS for Excel.
import { idbGet } from './idb.js';

const TYPES = { md: 'text/markdown;charset=utf-8', csv: 'text/csv;charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

// Text as is, or the Excel workbook (XLSX comes from lib/xlsx.full.min.js, loaded before this module).
function bytes({ content, rows }) {
  if (!rows) return content;
  const sheet = XLSX.utils.json_to_sheet(rows), book = XLSX.utils.book_new();
  const cols = Object.keys(rows[0] || {});
  sheet['!cols'] = cols.map((c) => ({ wch: Math.min(60, Math.max(c.length, ...rows.slice(0, 50).map((r) => String(r[c] ?? '').length)) + 2) }));
  XLSX.utils.book_append_sheet(book, sheet, 'Posts');
  return XLSX.write(book, { type: 'array', bookType: 'xlsx' });
}

async function write({ root: rootName, folder, name, content, rows }) {
  const root = await idbGet('dir');
  if (!root) return { ok: false, reason: 'sin-carpeta' };
  if ((await root.queryPermission({ mode: 'readwrite' })) !== 'granted') return { ok: false, reason: 'permiso' };
  // Always inside <chosen>/YouTube2MD (created if missing), unless the chosen folder is already that one.
  const base = root.name === rootName ? root : await root.getDirectoryHandle(rootName, { create: true });
  const dir = await base.getDirectoryHandle(folder, { create: true });
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(bytes({ content, rows }));
  await w.close();
  return { ok: true, path: `${root.name}${base === root ? '' : `/${rootName}`}/${folder}/${name}` };
}

function blob({ name, content, rows }) {
  const url = URL.createObjectURL(new Blob([bytes({ content, rows })], { type: TYPES[name.split('.').pop()] || 'application/octet-stream' }));
  setTimeout(() => URL.revokeObjectURL(url), 120000);
  return { url };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.target !== 'offscreen') return;
  Promise.resolve().then(() => (msg.type === 'blob' ? blob(msg) : write(msg)))
    .then(reply, (e) => reply({ ok: false, reason: 'error', error: e.message }));
  return true;
});
