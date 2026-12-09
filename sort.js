// Pure functions: common post model, filter, sort, outlier, CSV and social-network .md.
// Loaded by the content scripts (after parser.js) and by test.mjs (in Node).
const Sorter = (() => {
  const R = typeof RagMd !== 'undefined' ? RagMd : require('./parser.js');
  const ROOT = { youtube: 'YouTube2MD', instagram: 'YouTube2MD', tiktok: 'YouTube2MD', facebook: 'YouTube2MD' };
  const PLAT = { youtube: 'YouTube', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' };
  const TIPO = { video: 'Video', photo: 'Photo', carousel: 'Carousel' };
  const KEYS = [
    { key: 'recent', label: 'Newest' }, { key: 'oldest', label: 'Oldest' }, { key: 'views', label: 'Most views' },
    { key: 'likes', label: 'Most likes' }, { key: 'comments', label: 'Most comments' }, { key: 'shares', label: 'Most shares' },
    { key: 'saves', label: 'Most saves' }, { key: 'outlier', label: 'Outlier' }, { key: 'duration', label: 'Longest' },
  ];

  // Post with every field (null = the site does not provide it). Undefined values do not override the defaults.
  const item = (o) => ({
    platform: '', id: '', url: '', title: '', caption: '', author: '', authorName: '', published: '', ts: null,
    views: null, likes: null, comments: null, shares: null, saves: null, type: 'video', duration: null, thumb: '', media: [], subtitles: [],
    ...Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)),
  });

  const val = (i, key) => (key === 'recent' || key === 'oldest' ? i.ts : i[key]);
  const available = (items) => KEYS.filter((k) => items.some((i) => val(i, k.key) != null)).map((k) => k.key);

  const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  // How many times it beats its author's median (views, or likes when there are no views).
  function outlier(items) {
    const by = new Map(), metric = (i) => i.views ?? i.likes;
    for (const i of items) if (metric(i) != null) by.set(i.author, [...(by.get(i.author) || []), metric(i)]);
    for (const i of items) {
      const med = metric(i) != null ? median(by.get(i.author)) : 0;
      i.outlier = med > 0 ? Math.round((metric(i) / med) * 10) / 10 : null;
    }
    return items;
  }

  // Panel cards: best outlier, median (views, or likes when none has views), how many pass 2x and how many are not exported yet.
  function summary(items, done = () => false) {
    const kind = items.some((i) => i.views != null) ? 'views' : 'likes';
    const v = items.map((i) => i[kind]).filter((x) => x != null), o = items.map((i) => i.outlier).filter((x) => x != null);
    return { best: o.length ? Math.max(...o) : null, kind, med: v.length ? median(v) : null, hot: o.filter((x) => x >= 2).length, total: items.length, fresh: items.filter((i) => !done(i)).length };
  }

  const plain = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  // Posts without a known date are kept: only those with ts are filtered by period.
  function filter(items, { type = 'all', days = null, search = '' } = {}, now = Date.now()) {
    const q = plain(search).trim();
    return items.filter((i) => (type === 'all' || i.type === type) && (!days || i.ts == null || i.ts >= now - days * 864e5) && (!q || plain(`${i.title} ${i.caption}`).includes(q)));
  }

  // Stable, with nulls always last.
  function sort(items, key) {
    const dir = key === 'oldest' ? 1 : -1;
    return items.map((it, k) => [it, k]).sort(([a, i], [b, j]) => {
      const x = val(a, key), y = val(b, key);
      if (x == null || y == null) return (x == null) - (y == null) || i - j;
      return dir * (x - y) || i - j;
    }).map(([it]) => it);
  }

  // Is what was asked for loaded? count = number of posts, days = period. The first 3 are ignored: pinned posts are old.
  function enough(items, { count = Infinity, days = null } = {}, now = Date.now()) {
    if (items.length >= count) return true;
    const t = items.slice(3).map((i) => i.ts).filter((x) => x != null);
    return !!days && t.length > 0 && Math.min(...t) < now - days * 864e5;
  }

  const one = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const guard = (s) => (/^[=+\-@\t\r]/.test(s) ? `'${s}` : s); // prevents formulas when opened in Excel
  const COLS = ['Platform', 'Author', 'Date', 'Type', 'Text', 'Views', 'Likes', 'Comments', 'Shares', 'Saves', 'Outlier', 'Duration (s)', 'URL'];
  const rows = (items) => items.map((i) => Object.fromEntries(COLS.map((c, k) => [c, [
    PLAT[i.platform] || i.platform, guard(i.author || i.authorName), i.published || i.publishedText, TIPO[i.type] || i.type, guard(one(i.caption || i.title)),
    i.views, i.likes, i.comments, i.shares, i.saves, i.outlier, i.duration, i.url,
  ][k] ?? ''])));

  const cell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = (items) => '﻿' + [COLS, ...rows(items).map((r) => COLS.map((c) => r[c]))].map((l) => l.map(cell).join(',')).join('\r\n');

  function body(i, opts, level) {
    const h = '#'.repeat(level), paras = R.paragraphs(i.segments || []).map((p, k) => (opts.timestamps ? `[${R.ts(p.start)}] ` : '') + p.text + R.frag(i.id, k));
    const who = i.authorName && i.author && i.authorName !== i.author ? `${i.authorName} (@${i.author})` : i.authorName || i.author;
    const metrics = [['Views', i.views], ['Likes', i.likes], ['Comments', i.comments], ['Shares', i.shares], ['Saves', i.saves]]
      .filter(([, v]) => v != null).map(([k, v]) => `- **${k}:** ${v}`);
    return [
      `${h} ${i.title || i.id}`, '',
      `${h}# Source context`,
      `- **Platform:** ${PLAT[i.platform]}`,
      ...(who ? [`- **Author:** ${who}`] : []),
      `- **Link:** ${i.url}`,
      ...(i.published ? [`- **Published:** ${i.published}`] : []),
      `- **Type:** ${TIPO[i.type] || i.type}`,
      ...metrics,
      ...(i.outlier != null ? [`- **Outlier:** ${i.outlier}×`] : []),
      ...(i.duration ? [`- **Duration:** ${R.ts(i.duration * 1000)}`] : []),
      '', `${h}# Text`, '', i.caption || '(no text)',
      ...(paras.length ? ['', `${h}# Transcript`, '', paras.join('\n\n')] : []), '',
    ].join('\n');
  }

  const mdSocial = (i, opts = {}) => R.yaml({
    title: i.title || i.id, platform: i.platform, author: i.author || i.authorName, post_id: i.id, url: i.url, published: i.published, post_type: i.type,
    views: i.views, likes: i.likes, comments: i.comments, shares: i.shares, saves: i.saves, outlier: i.outlier, duration: i.duration,
    type: `${i.platform}_post`, exported_at: R.isoLocal(), has_timestamps: !!opts.timestamps,
  }) + '\n\n' + body(i, opts, 1);

  const mdSocialBatch = (items, source, opts = {}) => R.yaml({ title: source, type: 'social_post_collection', post_count: items.length, exported_at: R.isoLocal(), has_timestamps: !!opts.timestamps })
    + `\n\n# ${source}\n\n` + items.map((i) => body(i, opts, 2)).join('\n');

  return { ROOT, PLAT, KEYS, item, val, available, outlier, summary, filter, sort, enough, rows, csv, mdSocial, mdSocialBatch };
})();

if (typeof module !== 'undefined') module.exports = Sorter;
