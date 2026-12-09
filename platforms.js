// Pure functions: convert Instagram, TikTok and Facebook network responses to the common post model (see Sorter.item).
// They walk the JSON instead of using fixed paths: those APIs change often.
// Loaded by social.js (after parser.js and sort.js) and by test.mjs (in Node).
const Social = (() => {
  const R = typeof RagMd !== 'undefined' ? RagMd : require('./parser.js');
  const S = typeof Sorter !== 'undefined' ? Sorter : require('./sort.js');
  const n = (v) => { const x = v == null || v === '' ? NaN : Number(v); return Number.isFinite(x) ? x : null; };
  const secs = (v) => (n(v) != null ? n(v) * 1000 : null); // epoch seconds -> ms
  const make = (o) => S.item({ ...o, caption: o.caption || '', title: String(o.caption || '').replace(/\s+/g, ' ').trim().slice(0, 80), published: o.ts ? new Date(o.ts).toISOString().slice(0, 10) : '' });

  // One item per id: `build` returns the post if the object is one.
  function collect(json, build) {
    const seen = new Map();
    R.walk(json, (o) => { const it = build(o); if (it && !seen.has(it.id)) seen.set(it.id, it); });
    return [...seen.values()];
  }

  // Responses with several JSON lines (NDJSON) or with the `for (;;);` prefix.
  function docs(text) {
    text = String(text || '').replace(/^for \(;;\);/, '');
    try { return [JSON.parse(text)]; } catch { /* not a single JSON */ }
    return text.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  }

  // ---------- Instagram (shape verified live) ----------
  const igMedia = (m) => (m.video_versions?.[0]?.url ? { url: m.video_versions[0].url, kind: 'video' } : m.image_versions2?.candidates?.[0]?.url ? { url: m.image_versions2.candidates[0].url, kind: 'photo' } : null);
  // A post has `code` + `taken_at`; carousel children have no `code` and do not count.
  const igItems = (json) => collect(json, (o) => {
    if (typeof o.code !== 'string' || o.taken_at == null || o.media_type == null) return;
    const kids = o.carousel_media || [];
    return make({
      platform: 'instagram', id: o.code, url: `https://www.instagram.com/${o.product_type === 'clips' ? 'reel' : 'p'}/${o.code}/`,
      caption: o.caption?.text, author: o.user?.username || o.owner?.username, authorName: o.user?.full_name, ts: secs(o.taken_at),
      views: n(o.play_count ?? o.ig_play_count ?? o.view_count), likes: o.like_and_view_counts_disabled ? null : n(o.like_count),
      comments: n(o.comment_count), shares: n(o.reshare_count), type: o.media_type === 8 ? 'carousel' : o.media_type === 2 ? 'video' : 'photo',
      duration: n(o.video_duration) || null, thumb: (kids[0] || o).image_versions2?.candidates?.[0]?.url,
      media: (kids.length ? kids : [o]).map(igMedia).filter(Boolean),
      subtitles: typeof o.video_subtitles_uri === 'string' ? [{ url: o.video_subtitles_uri, lang: '' }] : [], // automatic captions of reels, when available
    });
  });

  // ---------- TikTok (known shape, not verified live) ----------
  const tiktokItems = (json) => collect(json, (o) => {
    if (typeof o.id !== 'string' || o.createTime == null || !(o.stats || o.statsV2 || o.video)) return;
    const s = { ...o.stats, ...o.statsV2 }, v = o.video || {}, a = typeof o.author === 'string' ? { uniqueId: o.author } : o.author || {};
    const imgs = (o.imagePost?.images || []).map((i) => i.imageURL?.urlList?.[0]).filter(Boolean);
    return make({
      platform: 'tiktok', id: o.id, url: `https://www.tiktok.com/@${a.uniqueId}/${imgs.length ? 'photo' : 'video'}/${o.id}`,
      caption: o.desc, author: a.uniqueId, authorName: a.nickname, ts: secs(o.createTime),
      views: n(s.playCount), likes: n(s.diggCount), comments: n(s.commentCount), shares: n(s.shareCount), saves: n(s.collectCount),
      type: imgs.length > 1 ? 'carousel' : imgs.length ? 'photo' : 'video', duration: imgs.length ? null : n(v.duration) || null, thumb: v.cover || v.originCover || imgs[0],
      media: imgs.length ? imgs.map((url) => ({ url, kind: 'photo' })) : [v.playAddr, v.downloadAddr].filter((u) => typeof u === 'string' && u).slice(0, 1).map((url) => ({ url, kind: 'video' })),
      subtitles: (v.subtitleInfos || []).filter((x) => x.Url && (!x.Format || /vtt/i.test(x.Format))).map((x) => ({ url: x.Url, lang: x.LanguageCodeName || '' })),
    });
  });

  // ---------- Facebook ----------
  // shortcut: the FB shape is inferred without a session (GraphQL changes often); verify with a real profile and adjust the fields.
  const txt = (v) => (typeof v === 'string' ? v : v?.text);
  const fbItems = (text) => collect(docs(text), (o) => {
    const video = o.play_count != null || o.video_view_count != null || o.__typename === 'Video';
    if (o.id == null || !(video || o.creation_time || o.publish_time || o.feedback)) return;
    const url = [o.permalink_url, o.url].find((u) => typeof u === 'string' && /^https:\/\/([\w-]+\.)?facebook\.com\//.test(u)) || (video ? `https://www.facebook.com/reel/${o.id}` : null);
    const f = o.feedback || {};
    if (!url) return;
    return make({
      platform: 'facebook', id: String(o.id), url, caption: txt(o.message) || txt(o.title) || txt(o.name),
      author: o.owner?.name || o.owner?.username, authorName: o.owner?.name, ts: secs(o.creation_time ?? o.publish_time),
      views: n(o.play_count ?? o.video_view_count), likes: n(f.reaction_count?.count ?? f.unified_reactors?.count ?? o.reaction_count?.count),
      comments: n(f.comment_count?.total_count ?? f.comments?.total_count ?? o.comment_count?.total_count), shares: n(f.share_count?.count),
      type: video ? 'video' : 'photo', duration: n(o.length_in_second) || (n(o.playable_duration_in_ms) ? n(o.playable_duration_in_ms) / 1000 : null),
      thumb: o.preferred_thumbnail?.image?.uri || o.thumbnailImage?.uri || o.image?.uri,
      media: [o.playable_url_quality_hd || o.playable_url ? { url: o.playable_url_quality_hd || o.playable_url, kind: 'video' } : o.image?.uri ? { url: o.image.uri, kind: 'photo' } : null].filter(Boolean),
    });
  });

  // Text of a network response -> posts, depending on the site.
  const parse = (platform, text) => (platform === 'facebook' ? fbItems(text) : (platform === 'instagram' ? igItems : tiktokItems)(docs(text)));

  // Merges two reads of the same post: a new value with data overrides the old one; an empty one does not.
  function merge(a, b) {
    if (!a) return b;
    const out = { ...a };
    for (const k in b) if (b[k] != null && b[k] !== '' && !(Array.isArray(b[k]) && !b[k].length)) out[k] = b[k];
    return out;
  }

  return { igItems, tiktokItems, fbItems, parse, merge };
})();

if (typeof module !== 'undefined') module.exports = Social;
