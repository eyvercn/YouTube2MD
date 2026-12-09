// Home: actions for the active tab, figures, history (search, show file, indexes, backup) and settings. The same file is the popup and the options page.
import { idbGet, idbSet } from './idb.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PLAT = { youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' };
const HOME = { youtube: 'https://www.youtube.com/', instagram: 'https://www.instagram.com/', tiktok: 'https://www.tiktok.com/', facebook: 'https://www.facebook.com/' };
const inPopup = !(await chrome.tabs.getCurrent()); // the folder picker closes the popup: that is done in the options tab
const get = async () => ({ dest: 'downloads', timestamps: false, goal: Stats.WEEK_GOAL, ...(await chrome.storage.local.get('settings')).settings });
const put = async (patch) => chrome.storage.local.set({ settings: { ...(await get()), ...patch } });

let dir = null; // in memory: asking for permission after an IndexedDB await can lose the click gesture
let all = false; // full history or only the last 5
const say = (t) => { $('#msg').textContent = t; $('#msg').hidden = !t; };
// The folder picker and the permission prompt do not work inside the popup: they run in a tab.
const inTab = (hash) => { chrome.tabs.create({ url: chrome.runtime.getURL(`popup.html#${hash}`) }); window.close(); };
const history = async () => (await chrome.storage.local.get('exportedVideos')).exportedVideos || {};

// ---------- this tab ----------
// The URL only arrives on sites with permission (the 4 networks); anywhere else it is empty.
function classify(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const h = u.hostname, p = u.pathname, q = u.searchParams;
  if (/(^|\.)youtube\.com$/.test(h)) {
    if (p === '/watch' && q.get('v')) return { plat: 'youtube', what: q.get('list') ? 'Video inside a playlist' : 'YouTube video', acts: [['one', 'Export this video'], ...(q.get('list') ? [['panel', 'Open playlist panel']] : [])] };
    if ((p === '/playlist' && q.get('list')) || /^\/(@|channel\/|c\/|user\/)/.test(p)) return { plat: 'youtube', what: p === '/playlist' ? 'YouTube playlist' : 'YouTube channel', acts: [['panel', 'Open batch panel']] };
    return { plat: 'youtube', what: 'Open a video, channel or playlist to export.', acts: [] };
  }
  const plat = /instagram\.com$/.test(h) ? 'instagram' : /tiktok\.com$/.test(h) ? 'tiktok' : /facebook\.com$/.test(h) ? 'facebook' : null;
  return plat && { plat, what: `${PLAT[plat]}: profile, reels or saved`, acts: [['panel', 'Open panel to sort and export']] };
}

async function here() {
  if (!inPopup) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const c = tab?.url && classify(tab.url);
  $('#here').hidden = false;
  $('#hereTitle').textContent = c ? (c.acts.length && tab.title ? tab.title : c.what) : 'Open a network to export';
  const acts = c ? c.acts.map(([a, t], k) => `<button class="${k ? 'btn' : 'cta'}" data-act="${a}" type="button">${esc(t)}</button>`)
    : Object.entries(PLAT).map(([p, t]) => `<button class="btn" data-go="${p}" type="button"><i class="dot c-${p}"></i>${t}</button>`);
  $('#hereActions').innerHTML = acts.join('');
  $('#hereActions').onclick = async (e) => {
    const go = e.target.closest('[data-go]')?.dataset.go;
    if (go) { chrome.tabs.create({ url: HOME[go] }); return window.close(); }
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    b.disabled = true;
    say(b.dataset.act === 'one' ? 'Exporting… (may take a few seconds)' : '');
    const r = await chrome.tabs.sendMessage(tab.id, { type: 'ymr-cmd', action: b.dataset.act })
      .catch(() => ({ ok: false, error: 'The page was opened before the extension was installed or updated: reload it (F5) and try again.' }));
    b.disabled = false;
    if (r?.ok && b.dataset.act === 'panel') return window.close();
    say(r?.ok ? r.text : `Failed: ${r?.error || 'no response from the page'}`);
    paint();
  };
}

// ---------- render ----------
async function paint() {
  const s = await get();
  dir = await idbGet('dir');
  const perm = dir ? await dir.queryPermission({ mode: 'readwrite' }) : null;
  $(`[name=dest][value=${s.dest}]`).checked = true;
  $('#ts').checked = s.timestamps;
  $('#goalIn').value = s.goal;
  $('#dirState').textContent = dir ? `${dir.name}/YouTube2MD/<author>` : 'Not chosen · YouTube2MD is created inside';
  $('#pick').textContent = dir ? 'Change' : 'Choose';
  $('#authRow').hidden = !dir || perm === 'granted';
  const { exportedVideos = {}, downloadsBase } = await chrome.storage.local.get(['exportedVideos', 'downloadsBase']);
  const base = s.dest === 'folder' && dir ? dir.name : downloadsBase || 'Downloads';
  $('#dlPath').textContent = `${downloadsBase || 'Downloads'}/YouTube2MD/<author> · no permissions needed, created automatically`;
  $('#startPath').textContent = `${base}/YouTube2MD`;
  $('#sumDest').textContent = `${base}/YouTube2MD${perm && perm !== 'granted' && s.dest === 'folder' ? ' · permission needed' : ''} · ${s.timestamps ? 'with' : 'without'} timestamps · goal ${s.goal}`;
  if (perm && perm !== 'granted' && s.dest === 'folder') $('#ajustes').open = true;
  const empty = !Object.keys(exportedVideos).length;
  $('#start').hidden = !empty;
  $('#grid').hidden = $('#histBox').hidden = empty;
  stats(exportedVideos, s.goal);
  list(exportedVideos);
}

function list(hist) {
  const q = $('#q').value.trim().toLowerCase();
  const rows = Object.entries(hist).sort((a, b) => b[1].date.localeCompare(a[1].date))
    .filter(([, v]) => !q || `${v.title} ${v.channel}`.toLowerCase().includes(q));
  $('#count').textContent = rows.length;
  $('#more').hidden = rows.length <= 5;
  $('#more').textContent = all ? 'View less' : `View all (${rows.length})`;
  $('#more').setAttribute('aria-expanded', all);
  const href = (id, v) => (/^https:\/\//.test(v.url) ? v.url : `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`);
  $('#hist').innerHTML = rows.slice(0, all ? 300 : 5).map(([id, v]) => `<li><span class="grow"><a href="${esc(href(id, v))}" target="_blank" rel="noopener" title="${esc(v.title)}">${esc(v.title)}</a><small><i class="dot c-${esc(v.platform in PLAT ? v.platform : 'youtube')}"></i>${esc(v.channel)} · ${esc(v.date.slice(0, 10))}</small></span>${v.filePath ? `<button class="btn sm" type="button" data-path="${esc(v.filePath)}" title="${esc(v.filePath)}">Show</button>` : ''}</li>`).join('')
    || `<li class="empty">${q ? 'Nothing matches your search.' : 'You have not exported any posts yet.'}</li>`;
}

// Widgets: weekly goal, streak, library, outliers and per-platform bar (figures in stats.js).
function stats(history, goal) {
  const t = Stats.compute(history, new Date(), goal);
  $('#week').textContent = t.week;
  $('#goal').textContent = t.goal;
  $('#ring').setAttribute('aria-label', `Weekly goal: ${t.week} of ${t.goal}`);
  $('.rp').setAttribute('stroke-dashoffset', 188.5 * (1 - Math.min(1, t.week / t.goal)));
  $('#streak').textContent = t.streak ? `${t.streak} ${t.streak === 1 ? 'day in a row' : 'days in a row'}` : 'No streak';
  $('#total').textContent = t.total;
  $('#outliers').textContent = t.outliers;
  const used = Object.entries(t.by).filter(([, c]) => c);
  $('#stack').replaceChildren(...used.map(([p, c]) => Object.assign(document.createElement('i'), { className: `c-${p}`, style: `flex:${c}` })));
  $('#legend').innerHTML = used.map(([p, c]) => `<span><i class="dot c-${p}"></i>${PLAT[p]} ${c}</span>`).join('');
}

// ---------- folder ----------
async function pickFolder() {
  if (inPopup) return inTab('elegir');
  try {
    const picked = await showDirectoryPicker({ id: 'youtube2md', mode: 'readwrite', startIn: dir || 'documents' });
    await idbSet('dir', picked);
    await put({ dest: 'folder' });
    say(`Done: files will go to "${picked.name}" (inside, a YouTube2MD folder is created). If Chrome asks, choose "Allow on every visit".`);
  } catch (e) { if (e.name !== 'AbortError') say(`Could not use that folder: ${e.message}`); }
  paint();
}

async function authorize() {
  if (inPopup) return inTab('autorizar');
  if (!dir) return pickFolder();
  try {
    const state = await dir.requestPermission({ mode: 'readwrite' });
    if (state === 'granted') say(`Permission granted for "${dir.name}".`);
    else return pickFolder(); // Chrome did not ask again: pick the folder again
  } catch (e) {
    say(`Chrome did not allow the permission request (${e.message}). Choose the folder again.`);
    return pickFolder();
  }
  paint();
}

// ---------- history: show, indexes, backup ----------
async function show(path) {
  const [d] = await chrome.downloads.search({ filename: path }).catch(() => []);
  if (d?.exists) return chrome.downloads.show(d.id);
  say(`It is at: ${path}`);
}

async function exportHistory() {
  const blob = new Blob([JSON.stringify(await history(), null, 1)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `youtube2md-history-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function importHistory(file) {
  try {
    const add = Stats.clean(JSON.parse(await file.text()));
    const n = Object.keys(add).length;
    if (!n) return say('That file has no valid history.');
    await chrome.storage.local.set({ exportedVideos: Stats.merge(await history(), add) });
    say(`Imported ${n} entries.`);
  } catch (e) { say(`Could not read the file: ${e.message}`); }
  paint();
}

async function makeIndexes() {
  const docs = Stats.indexes(await history());
  if (!docs.length) return say('There are no .md notes in the history to index.');
  say(`Creating ${docs.length} ${docs.length === 1 ? 'index' : 'indexes'}…`);
  let ok = 0;
  for (const d of docs) {
    const r = await chrome.runtime.sendMessage({ type: 'save', root: d.root, folder: d.folder, name: '_index.md', content: d.content }).catch(() => null);
    if (r?.ok) ok++;
  }
  say(`${ok} of ${docs.length} indexes saved (_index.md in each author's folder).`);
}

// ---------- events ----------
$('#pick').addEventListener('click', (e) => { e.preventDefault(); pickFolder(); });
$('#auth').addEventListener('click', authorize);
if (location.hash === '#autorizar') { $('#ajustes').open = true; say('Click "Authorize" so the extension can write to your folder.'); }
if (location.hash === '#elegir') { $('#ajustes').open = true; say('Click "Choose" to pick your RAG folder.'); }
if (location.hash === '#ajustes' || !inPopup) $('#ajustes').open = true;
document.querySelectorAll('[name=dest]').forEach((r) => r.addEventListener('change', async () => {
  if (r.value === 'folder' && !(await idbGet('dir'))) return pickFolder();
  await put({ dest: r.value });
  paint();
}));
$('#ts').addEventListener('change', (e) => put({ timestamps: e.target.checked }).then(paint));
$('#goalIn').addEventListener('change', (e) => { const g = Math.round(+e.target.value); if (g >= 1 && g <= 999) put({ goal: g }).then(paint); else paint(); });
$('#q').addEventListener('input', async () => list(await history()));
$('#more').addEventListener('click', async () => { all = !all; list(await history()); });
$('#hist').addEventListener('click', (e) => { const p = e.target.closest('[data-path]')?.dataset.path; if (p) show(p); });
$('#exp').addEventListener('click', exportHistory);
$('#imp').addEventListener('click', () => $('#file').click());
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) importHistory(f); });
$('#index').addEventListener('click', makeIndexes);
$('#clear').addEventListener('click', async () => {
  if (confirm('Clear the history? Posts will show as "New" again. Export a backup first if you want one.')) { await chrome.storage.local.remove('exportedVideos'); paint(); }
});
chrome.commands.getAll().then((cs) => { const k = cs.find((c) => c.name === 'exportar')?.shortcut; if (k) { $('#shortcut').textContent = k; $('#shortcut').hidden = false; } });
paint();
here();
