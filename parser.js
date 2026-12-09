// Pure functions: read YouTube's JSON, clean captions and build the .md.
// Loaded by content.js (before it) and by test.mjs (in Node).
const RagMd = (() => {
  // Extracts the JSON object that starts right after `marker` in the HTML (ytInitialData, INNERTUBE_CONTEXT...).
  function jsonAfter(html, marker) {
    let i = html.indexOf(marker);
    if (i < 0) return null;
    i = html.indexOf('{', i + marker.length);
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < html.length; j++) {
      const c = html[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(html.slice(i, j + 1)); } catch { return null; }
      }
    }
    return null;
  }

  function walk(o, fn) {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { for (const x of o) walk(x, fn); return; }
    fn(o);
    for (const k in o) walk(o[k], fn);
  }

  // First value of `key` at any depth.
  function find(o, key) {
    let hit;
    walk(o, (x) => { if (hit === undefined && x[key] !== undefined) hit = x[key]; });
    return hit;
  }

  const text = (t) => (t == null ? '' : typeof t === 'string' ? t : t.simpleText ?? t.content ?? (t.runs || []).map((r) => r.text).join(''));

  // The list of the open tab; "load more" responses do not have it, so the whole JSON is used.
  const scope = (root) => find(root, 'richGridRenderer') || find(root, 'playlistVideoListRenderer') || root;

  // "1,2 M de visualizaciones", "12 k vistas", "1.2M views", "3 mill.", "1.234.567 visualizaciones" -> number (YouTube text, Spanish and English).
  const MULT = { k: 1e3, mil: 1e3, m: 1e6, mill: 1e6, 'millón': 1e6, millones: 1e6, b: 1e9, 'mil millones': 1e9 };
  function views(t) {
    t = String(t || '').toLowerCase();
    if (/\b(sin|no)\s+(visualizaciones|vistas|views)/.test(t)) return 0;
    const m = t.match(/(\d[\d.,]*)\s*(mil millones|millones|millón|mill\.?|mil|[kmb])?(?![a-zñ])/);
    if (!m) return null;
    const suffix = (m[2] || '').replace(/\.$/, '');
    // with a suffix the comma is a decimal; without one, separators are thousands
    return suffix ? Math.round(parseFloat(m[1].replace(',', '.')) * MULT[suffix]) : parseInt(m[1].replace(/[.,]/g, ''), 10);
  }

  // "hace 2 años", "2 years ago", "Streamed 5 days ago", "Emitido hace 1 mes" -> approximate epoch ms (month = 30 days); null if not a relative date.
  const UNIT = { seg: 1e3, sec: 1e3, min: 6e4, hor: 36e5, hou: 36e5, 'día': 864e5, dia: 864e5, day: 864e5, sem: 6048e5, wee: 6048e5, mes: 2592e6, mon: 2592e6, 'año': 31536e6, ano: 31536e6, yea: 31536e6 };
  function relDate(t, now = Date.now()) {
    const m = String(t || '').toLowerCase().match(/(\d+)\s*(segundo|minuto|hora|d[ií]a|semana|mes|a[ñn]o|second|minute|hour|day|week|month|year)(?:e?s)?(?![a-zñ])/);
    return m ? now - +m[1] * UNIT[m[2].slice(0, 3)] : null;
  }

  // Videos of a channel page, tab or playlist (both YouTube formats).
  // `info` = loose card texts ("1,2 M de visualizaciones", "hace 2 años").
  function collectVideos(root) {
    root = scope(root);
    const out = [], seen = new Set();
    const add = (id, title, duration, info = []) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      const v = info.find((t) => /visualiz|vistas|views?\b/i.test(t)), d = info.find((t) => relDate(t) != null);
      out.push({
        id, title: title || id, duration: duration || '', durationSec: toMs(duration) / 1000 || null,
        views: v ? views(v) : null, publishedText: d || '', ts: d ? relDate(d) : null, thumb: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
      });
    };
    walk(root, (o) => {
      const r = o.videoRenderer || o.playlistVideoRenderer || o.gridVideoRenderer;
      if (r) add(r.videoId, text(r.title), text(r.lengthText), [text(r.viewCountText), text(r.publishedTimeText), ...text(r.videoInfo).split('•')].map((x) => x.trim()));
      const l = o.lockupViewModel;
      if (l && l.contentType === 'LOCKUP_CONTENT_TYPE_VIDEO') {
        const info = [];
        walk(l.metadata, (x) => { if (x.metadataParts) for (const p of x.metadataParts) info.push(p.accessibilityLabel || text(p.text)); }); // the label carries "44 mil vistas"; the text only "44 k" with an icon
        add(l.contentId, text(l.metadata?.lockupMetadataViewModel?.title), text(find(l, 'thumbnailBadgeViewModel')?.text), info);
      }
    });
    return out;
  }

  // Next-page token: the one from the last continuationItemRenderer in the list
  // (the channel header and the sort chips carry tokens too).
  function nextToken(root) {
    let token = null;
    walk(scope(root), (o) => { if (o.continuationItemRenderer) token = find(o.continuationItemRenderer, 'continuationCommand')?.token || token; });
    return token;
  }

  // Sort chips of the tab (Latest / Popular / Oldest) with their token.
  function sortChips(root) {
    const out = [];
    walk(find(root, 'richGridRenderer')?.header, (o) => {
      const c = o.chipViewModel || o.chipCloudChipRenderer, token = c && find(c, 'continuationCommand')?.token;
      if (token) out.push({ text: text(c.text), token, selected: !!(c.selected ?? c.isSelected) });
    });
    return out;
  }

  const NOISE = /\[[^\]]{0,40}\]|\([^)]{0,20}(?:música|musica|music|aplausos|applause|risas|laughter)[^)]{0,20}\)|♪+|>>+/gi;
  const clean = (t) => String(t).replace(NOISE, ' ').replace(/\s+/g, ' ').trim();

  const ts = (ms) => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), p = (n) => String(n).padStart(2, '0');
    return (h ? `${h}:` : '') + `${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
  };

  // "1:02:03" or "0:18" -> milliseconds
  const toMs = (t) => String(t || '').trim().split(':').reduce((acc, x) => acc * 60 + (parseInt(x, 10) || 0), 0) * 1000;

  // [{start ms, text}] -> blocks of ~150-300 words, cut at a sentence end when there is one.
  function paragraphs(segments, min = 150, max = 300) {
    const out = [];
    let cur = [], words = 0, start = 0;
    for (const seg of segments) {
      const t = clean(seg.text);
      if (!t) continue;
      if (!cur.length) start = seg.start || 0;
      cur.push(t);
      words += t.split(' ').length;
      if (words >= max || (words >= min && /[.!?…]["»”')]?$/.test(t))) { out.push({ start, text: cur.join(' ') }); cur = []; words = 0; }
    }
    if (cur.length) out.push({ start, text: cur.join(' ') });
    return out;
  }

  // WebVTT -> [{start ms, text}] (same format as YouTube segments, so paragraphs() can be reused).
  function vtt(t) {
    const out = [];
    for (const block of String(t).replace(/\r/g, '').split(/\n\n+/)) {
      const lines = block.split('\n'), i = lines.findIndex((l) => l.includes('-->'));
      const m = i >= 0 && lines[i].match(/(?:(\d+):)?(\d+):(\d+)[.,](\d+)/);
      if (m) out.push({ start: ((+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3]) * 1000 + parseInt(m[4].padEnd(3, '0').slice(0, 3), 10), text: lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '') });
    }
    return out;
  }

  const url = (id) => `https://www.youtube.com/watch?v=${id}`;

  function isoLocal(d = new Date()) {
    const off = -d.getTimezoneOffset(), p = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
    return new Date(d.getTime() + off * 60000).toISOString().slice(0, 19) + (off >= 0 ? '+' : '-') + p(off / 60) + ':' + p(off % 60);
  }

  // JSON quotes = valid YAML scalar; empty values are dropped.
  const yaml = (obj) => ['---', ...Object.entries(obj).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}: ${typeof v === 'string' ? JSON.stringify(v) : v}`), '---'].join('\n');

  // Block id at the end of each paragraph (Obsidian ^id format): the RAG can cite the exact passage. Unique in batches too.
  const frag = (id, k) => ` ^${String(id || 'p').replace(/[^A-Za-z0-9-]/g, '-')}-${k + 1}`;

  function body(v, timestamps, level) {
    const h = '#'.repeat(level);
    const paras = paragraphs(v.segments).map((p, k) => (timestamps ? `[${ts(p.start)}] ` : '') + p.text + frag(v.id, k));
    return [
      `${h} ${v.title}`, '',
      `${h}# Source context`,
      `- **Channel:** ${v.channel}${v.handle ? ` (${v.handle})` : ''}`,
      `- **Link:** ${url(v.id)}`,
      ...(v.published ? [`- **Published:** ${v.published}`] : []),
      ...(v.duration ? [`- **Duration:** ${v.duration}`] : []),
      '', `${h}# Transcript`, '',
      paras.join('\n\n'), '',
    ].join('\n');
  }

  function note(v, { timestamps = false } = {}) {
    return yaml({
      title: v.title, channel: v.channel, channel_handle: v.handle, video_id: v.id, url: url(v.id),
      published: v.published, duration: v.duration, type: 'youtube_transcript', exported_at: isoLocal(), has_timestamps: !!timestamps,
    }) + '\n\n' + body(v, timestamps, 1);
  }

  function consolidated(videos, { timestamps = false, source = 'YouTube' } = {}) {
    return yaml({ title: source, type: 'youtube_transcript_collection', video_count: videos.length, exported_at: isoLocal(), has_timestamps: !!timestamps })
      + `\n\n# ${source}\n\n` + videos.map((v) => body(v, timestamps, 2)).join('\n');
  }

  const safe = (s, fallback = 'YouTube') => String(s || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120).replace(/[. ]+$/, '') || fallback;

  const fileName = (v) => `${v.published || isoLocal().slice(0, 10)} - ${safe(v.title, v.id)} [${v.id}].md`;

  return { frag, jsonAfter, walk, find, text, collectVideos, nextToken, sortChips, clean, ts, toMs, paragraphs, note, consolidated, safe, fileName, isoLocal, yaml, views, relDate, vtt };
})();

if (typeof module !== 'undefined') module.exports = RagMd;
