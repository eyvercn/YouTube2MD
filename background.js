// Receives the files (.md, .csv, .xlsx) and media downloads from content.js and social.js: writes them to the chosen folder (offscreen.js)
// or to Downloads/YouTube2MD, and records each post in the history to avoid duplicates.
let creating = null;
async function offscreen(msg) {
  if (!(await chrome.offscreen.hasDocument())) {
    await (creating ||= chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['BLOBS'], justification: 'Create the files (.md, .csv, .xlsx) and write them to the chosen local folder' }).finally(() => (creating = null)));
  }
  const send = () => chrome.runtime.sendMessage({ target: 'offscreen', ...msg });
  try { return await send(); }
  catch { await new Promise((r) => setTimeout(r, 400)); return send(); } // the document was just created and is not listening yet
}

// If another extension listens to onDeterminingFilename (e.g. Imageye), Chrome ignores `filename` and saves
// the file with the blob UUID in the Downloads root: here the requested name is proposed again.
// Chrome accepts the proposal of the most recently installed extension, even an empty one (from a listener that never calls suggest),
// so the listener only exists while our downloads are running: otherwise it does not override anyone's names.
const wanted = new Map(); // url -> relative path
const onName = (item, suggest) => {
  const filename = item.byExtensionId === chrome.runtime.id && wanted.get(item.url);
  if (!filename) return;
  suggest({ filename, conflictAction: 'overwrite' });
};
const ev = chrome.downloads.onDeterminingFilename;

// Downloads `url` (local Blob or remote file) to Downloads/<filename>; null if Chrome takes more than 30 s to finish.
async function fetchToDisk(url, filename) {
  wanted.set(url, filename);
  if (!ev.hasListener(onName)) ev.addListener(onName);
  try {
    const id = await chrome.downloads.download({ url, filename, conflictAction: 'overwrite', saveAs: false });
    const item = await finished(id);
    if (item?.state === 'interrupted') throw new Error(`download failed (${item.error})`);
    return item;
  } finally {
    wanted.delete(url);
    if (!wanted.size) ev.removeListener(onName);
  }
}

async function download(root, folder, name, payload) {
  const { url } = await offscreen({ type: 'blob', name, ...payload });
  const item = await fetchToDisk(url, `${root}/${folder}/${name}`);
  if (!item) return { ok: true, path: `${root}/${folder}/${name}` };
  // The user's real Downloads folder, without the YouTube2MD root: the popup and the panel append it
  await chrome.storage.local.set({ downloadsBase: item.filename.slice(0, item.filename.lastIndexOf(root)).replace(/[\\/]$/, '') });
  return { ok: true, path: item.filename };
}

// Waits for the download to finish; null if it takes more than 30 s.
function finished(id) {
  return new Promise((ok) => {
    const end = (d) => { chrome.downloads.onChanged.removeListener(on); clearTimeout(t); ok(d); };
    const check = async () => { const [d] = await chrome.downloads.search({ id }); if (d && d.state !== 'in_progress') end(d); };
    const on = (delta) => delta.id === id && check();
    const t = setTimeout(() => end(null), 30000);
    chrome.downloads.onChanged.addListener(on);
    check();
  });
}

// `content` (text) or `rows` (Excel) -> chosen folder or Downloads, at <root>/<folder>/<name>. `videos` = history entries.
async function save({ root = 'YouTube2MD', folder, name, content, rows, videos = [] }) {
  const { settings = {} } = await chrome.storage.local.get('settings');
  const payload = { content, rows };
  let r = settings.dest === 'folder' ? await offscreen({ type: 'write', root, folder, name, ...payload }) : null;
  if (!r?.ok) r = { ...(await download(root, folder, name, payload)), fallback: r?.reason }; // a file is never lost
  await record(videos, r.path);
  return r;
}

// Read-modify-write of the history, queued: two saves at once (quick buttons) would overwrite each other and lose entries.
let history = Promise.resolve();
function record(videos, filePath) {
  const run = history.then(async () => {
    const { exportedVideos = {} } = await chrome.storage.local.get('exportedVideos');
    const date = new Date().toISOString();
    for (const v of videos) exportedVideos[v.key] = { title: v.title, channel: v.channel, platform: v.platform, url: v.url, outlier: v.outlier, date, filePath };
    await chrome.storage.local.set({ exportedVideos });
  });
  history = run.catch(() => {});
  return run;
}

// Standalone photos and videos: always to Downloads, one at a time with a pause so the CDN does not cut us off.
async function media({ root, folder, files }) {
  const failed = [];
  for (const f of files) {
    try { await fetchToDisk(f.url, `${root}/${folder}/${f.name}`); } catch { failed.push(f.name); }
    await new Promise((r) => setTimeout(r, 300 + Math.random() * 300));
  }
  return { ok: true, done: files.length - failed.length, failed };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.target === 'offscreen') return; // meant for offscreen.js
  if (msg.type === 'save') {
    save(msg).then(reply, (e) => reply({ ok: false, error: e.message }));
    return true;
  }
  if (msg.type === 'media') {
    media(msg).then(reply, (e) => reply({ ok: false, error: e.message }));
    return true;
  }
  if (msg.type === 'options') chrome.runtime.openOptionsPage().catch(() => {});
});

// Shortcut, context menu and popup buttons: run by the tab's content script (it already has the session and the panel).
const toTab = (tabId, msg) => chrome.tabs.sendMessage(tabId, { type: 'ymr-cmd', ...msg }).catch(() => null);
chrome.commands.onCommand.addListener(async (name, tab) => {
  if (name !== 'exportar') return;
  tab ||= (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (tab?.id) toTab(tab.id, { action: 'auto' });
});
const ytId = (u) => { try { const x = new URL(u); return x.searchParams.get('v') || x.pathname.match(/^\/shorts\/([\w-]{6,})/)?.[1] || null; } catch { return null; } };
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (info.menuItemId === 'ymr-link') { const id = ytId(info.linkUrl); if (id) toTab(tab.id, { action: 'one', id }); }
  if (info.menuItemId === 'ymr-page') toTab(tab.id, { action: 'auto' });
});

// On install or reload, the destination goes back to Downloads (Downloads/YouTube2MD/<channel>, created automatically).
chrome.runtime.onInstalled.addListener(async () => {
  const { settings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { timestamps: false, ...settings, dest: 'downloads' } });
  await chrome.contextMenus.removeAll();
  const yt = ['*://www.youtube.com/*'], social = ['*://www.instagram.com/*', '*://www.tiktok.com/*', '*://www.facebook.com/*'];
  chrome.contextMenus.create({ id: 'ymr-link', title: 'Transcribe to .md', contexts: ['link'], documentUrlPatterns: yt, targetUrlPatterns: ['*://www.youtube.com/watch*', '*://www.youtube.com/shorts/*'] });
  chrome.contextMenus.create({ id: 'ymr-page', title: 'Export this page to .md', contexts: ['page'], documentUrlPatterns: [...yt, ...social] });
});
