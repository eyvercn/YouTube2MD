// Popup figures, cleanup of the imported history and per-author indexes (chrome.storage.local -> exportedVideos). Pure: tested by test.mjs.
const Stats = (() => {
  const WEEK_GOAL = 30;
  const PLATS = ['youtube', 'instagram', 'tiktok', 'facebook'];
  const ROOT = { youtube: 'YouTube2MD', instagram: 'YouTube2MD', tiktok: 'YouTube2MD', facebook: 'YouTube2MD' };
  const day = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  // Week starts on Monday; streak = consecutive days with an export up to today (if there is none today yet, it counts from yesterday).
  function compute(history, now = new Date(), goal = WEEK_GOAL) {
    const list = Object.values(history || {}), days = new Set(), by = { youtube: 0, instagram: 0, tiktok: 0, facebook: 0 };
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    let week = 0, outliers = 0;
    for (const v of list) {
      const d = new Date(v.date);
      if (!isNaN(d)) { days.add(day(d)); if (d >= monday) week++; }
      by[v.platform in by ? v.platform : 'youtube']++; // no platform = YouTube (older history entries did not store it)
      if (v.outlier >= 2) outliers++; // entries without an outlier do not count
    }
    const c = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (!days.has(day(c))) c.setDate(c.getDate() - 1);
    let streak = 0;
    while (days.has(day(c))) { streak++; c.setDate(c.getDate() - 1); }
    return { goal, week, streak, total: list.length, outliers, by };
  }

  // History from an imported .json: only known fields, https URLs and valid dates; everything else is dropped.
  const str = (v, n = 500) => (typeof v === 'string' ? v.slice(0, n) : '');
  function clean(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if (!v || typeof v !== 'object' || isNaN(new Date(v.date))) continue;
      out[k.slice(0, 200)] = {
        title: str(v.title) || k.slice(0, 200), channel: str(v.channel), platform: PLATS.includes(v.platform) ? v.platform : 'youtube',
        url: /^https:\/\//.test(v.url) ? str(v.url, 2000) : '', outlier: Number.isFinite(v.outlier) ? v.outlier : null,
        date: new Date(v.date).toISOString(), filePath: str(v.filePath, 1000),
      };
    }
    return out;
  }
  // The most recent entry wins per key.
  const merge = (a, b) => { const o = { ...a }; for (const [k, v] of Object.entries(b)) if (!o[k] || o[k].date < v.date) o[k] = v; return o; };

  // One _index.md per author folder (the one in each .md's filePath): [{ root, folder, content }].
  const link = (f) => encodeURI(f).replace(/\(/g, '%28').replace(/\)/g, '%29');
  function indexes(history) {
    const groups = new Map();
    for (const v of Object.values(history || {})) {
      const segs = str(v.filePath, 1000).split(/[\\/]/);
      if (segs.length < 2 || !segs.at(-1).endsWith('.md')) continue;
      const platform = PLATS.includes(v.platform) ? v.platform : 'youtube', key = `${platform}|${segs.at(-2)}`;
      if (!groups.has(key)) groups.set(key, { root: ROOT[platform], folder: segs.at(-2), list: [] });
      groups.get(key).list.push({ ...v, file: segs.at(-1) });
    }
    return [...groups.values()].map(({ root, folder, list }) => {
      list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
      const name = list.find((v) => v.channel)?.channel || folder;
      const lines = list.map((v) => `- [${String(v.title || v.file).replace(/[[\]]/g, '')}](${link(v.file)}) · ${String(v.date).slice(0, 10)}${v.outlier ? ` · outlier ${Number(v.outlier).toFixed(1)}×` : ''}${v.url ? ` · [source](${v.url})` : ''}`);
      const content = ['---', `title: ${JSON.stringify(`Index · ${name}`)}`, 'type: "index"', `note_count: ${list.length}`, '---', '', `# Index · ${name}`, '', ...lines, ''].join('\n');
      return { root, folder, content };
    });
  }

  return { WEEK_GOAL, compute, clean, merge, indexes };
})();

if (typeof module !== 'undefined') module.exports = Stats;
