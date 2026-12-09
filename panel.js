// Sort, filter and export panel shared by YouTube, Instagram, TikTok and Facebook (loaded by content.js and social.js).
// Each site passes it a `source`:
//   { name, platform, items /*live array*/, pace? /*ms between items*/, empty? /*empty list text*/, noText? /*no-text status*/, more? /*more pages left*/, extraTools?: { label, options: [{value, text, selected}], onChange(value) },
//     init?(), loadMore({count, days}, onProgress), stop(), exportMd(item, opts) -> {root, folder, name, content, rec} | null, batchMd(recs, opts) }
// Saving is done by background.js; this file is DOM only.
const Panel = (() => {
  const { safe, isoLocal, ts: clock } = RagMd;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const compact = new Intl.NumberFormat('en-US', { notation: 'compact' });
  const num = (n) => (n == null ? '—' : compact.format(n));
  const times = (x) => `${x.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×`;
  const key = (i) => `${i.platform}:${i.id}`;
  const histKey = (i) => (i.platform === 'youtube' ? i.id : key(i)); // the YouTube history already used just the id
  const date = (i) => i.published || i.publishedText || '—';
  // Value shown for each sort criterion (column and badge of the on-page view)
  const show = (i, k) => (k === 'recent' || k === 'oldest' ? date(i) : k === 'outlier' ? (i.outlier == null ? '—' : times(i.outlier)) : k === 'duration' ? (i.duration == null ? '—' : clock(i.duration * 1000)) : num(i[k]));
  const SHORT = { recent: 'Newest', oldest: 'Oldest', views: 'Views', likes: 'Likes', comments: 'Comments', shares: 'Shares', saves: 'Saves', outlier: 'Outlier', duration: 'Duration' };
  const UNIT = { views: 'views', likes: 'likes', comments: 'comments', shares: 'shares', saves: 'saves' };
  const SORT_MAX = 6; // further criteria go in the "More" dropdown
  const tone = (o) => (o == null ? 'ymr-cool' : o >= 2.5 ? 'ymr-hot' : o >= 1.5 ? 'ymr-warm' : 'ymr-cool');
  const svg = (d, w = 16, sw = 2) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = { sort: '<path d="M4 6h16M4 12h10M4 18h6"/><path d="M18 14v6M15.5 17.5 18 20l2.5-2.5"/>', grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>', find: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    save: '<path d="M7 3h10a1 1 0 0 1 1 1v17l-6-4-6 4V4a1 1 0 0 1 1-1z"/>',
    cc: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h4M14 10h3M7 14h7M16 14h1"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>' };
  // Widths and ratios via JS (CSSOM): an inline style="" in the HTML can be blocked by the page's CSP.
  const fit = (root) => { for (const e of root.querySelectorAll('[data-w]')) e.style.width = `${e.dataset.w}%`; for (const e of root.querySelectorAll('[data-flex]')) e.style.flex = e.dataset.flex; };

  // ---------- settings, saving and notices (content.js also uses them for "Export .MD") ----------
  const settings = async () => ({ dest: 'downloads', timestamps: false, ...(await chrome.storage.local.get('settings')).settings });
  // After the extension reloads, open tabs keep a dead context: sendMessage throws a cryptic error
  const send = (msg) => chrome.runtime.sendMessage(msg).catch((e) => { throw new Error(/context invalidated|Receiving end/i.test(e.message) ? 'the extension was updated: reload this page (F5)' : e.message); });
  async function save(msg) {
    const r = await send({ type: 'save', ...msg });
    if (!r?.ok) throw new Error(r?.error || 'could not save');
    return r;
  }
  const where = (r) => `Saved to ${r.path}` + (r.fallback === 'permiso' ? '. The folder asked for permission again: authorize it in Settings.' : r.fallback ? '. The folder could not be used; saved to your downloads.' : '');
  function toast(msg) {
    document.querySelector('.ymr-toast')?.remove();
    const t = Object.assign(document.createElement('div'), { className: 'ymr-toast', role: 'status', textContent: msg });
    document.body.append(t);
    setTimeout(() => t.remove(), 6000);
  }
  const entry = (i, rec) => ({ key: histKey(i), title: i.title || i.id, channel: rec?.channel || rec?.author || i.author, platform: i.platform, url: i.url, outlier: i.outlier });

  // One .md for a post (used by the panel and the quick buttons): returns the notice; throws if there is no text.
  // transcript = only if there is a transcript ("Transcribe" button).
  async function saveOne(source, it, { opts, transcript } = {}) {
    const r = await source.exportMd(it, opts || { timestamps: (await settings()).timestamps });
    if (!r) throw new Error(source.noText || 'No text');
    if (transcript && !r.rec.segments?.length) throw new Error('could not read the transcript');
    const { rec, ...file } = r;
    return where(await save({ ...file, videos: [entry(it, rec)] }));
  }
  // Photos and videos of a post to Downloads/YouTube2MD/<author>/media.
  async function saveMedia(it, owner) {
    const files = (it.media || []).map((m, k) => ({ url: m.url, name: `${it.published || isoLocal().slice(0, 10)} - ${it.id}${it.media.length > 1 ? `-${k + 1}` : ''}.${m.kind === 'video' ? 'mp4' : 'jpg'}` }));
    if (!files.length) throw new Error('no media');
    const r = await send({ type: 'media', root: Sorter.ROOT[it.platform], folder: `${safe(it.author || it.authorName, owner)}/media`, files });
    if (!r?.ok) throw new Error(r?.error || 'could not download');
    return { ...r, total: files.length };
  }

  // Rounded quick buttons in the top-right corner of a thumbnail or video.
  // acts: [{ label, icon, off?, run: async () => notice }]; off = dimmed, clicking explains why it is unavailable; `always` = visible without hover (open video).
  function quick(host, acts, always) {
    if (host.querySelector(':scope > .ymr-qk')) return;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    const box = Object.assign(document.createElement('div'), { className: `ymr-qk${always ? ' ymr-qk-on' : ''}` });
    box.innerHTML = acts.map((a, k) => `<button type="button" data-k="${k}" aria-label="${esc(a.label)}" title="${esc(a.label)}" ${a.off ? 'aria-disabled="true"' : ''}>${svg(IC[a.icon], 16, 2.1)}</button>`).join('');
    // The button lives inside the thumbnail link: keep the page from navigating or opening the viewer.
    for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart']) box.addEventListener(t, (e) => e.stopPropagation());
    box.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      if (b.getAttribute('aria-disabled')) return toast(acts[b.dataset.k].label);
      b.disabled = true;
      b.classList.add('ymr-busy');
      try { toast(await acts[b.dataset.k].run()); b.classList.add('ymr-ok'); } catch (err) { toast(`Failed: ${err.message}`); }
      finally { b.disabled = false; b.classList.remove('ymr-busy'); setTimeout(() => b.classList.remove('ymr-ok'), 2500); }
    });
    host.append(box);
  }

  const PERIODS = '<option value="">Period</option><option value="d:7">1 week</option><option value="d:30">1 month</option><option value="d:90">3 months</option><option value="d:180">6 months</option><option value="d:365">1 year</option><option value="n:custom">Custom…</option>';
  const seg = (label, g, body) => `<div class="ymr-seg" role="group" aria-label="${label}" data-g="${g}">${body}</div>`;

  let current = null;
  async function open(source) {
    if (current) return;
    const s = await settings();
    const { exportedVideos: hist = {}, downloadsBase } = await chrome.storage.local.get(['exportedVideos', 'downloadsBase']);
    const root = Sorter.ROOT[source.platform], social = source.platform !== 'youtube';
    const st = { running: false, paused: false, closed: false, loading: false, failed: [], again: null, error: '', sort: 'recent', type: 'all', out: 'each', loadSel: '', sig: '', q: '', cap: Infinity, days: null };
    const ui = new Map(); // per-post state (checked, already exported, status): survives list reloads
    const U = (i) => { let u = ui.get(key(i)); if (!u) ui.set(key(i), (u = { checked: true, done: !!hist[histKey(i)] })); return u; };
    let wallEl = null;

    const el = document.createElement('div');
    el.className = 'ymr-overlay';
    el.innerHTML = `
<div class="ymr-modal ymr-glass" role="dialog" aria-modal="true" aria-labelledby="ymr-h">
  <header class="ymr-top">
    <span class="ymr-tile">${svg(IC.sort, 22)}</span>
    <div class="ymr-ttl"><h2 id="ymr-h">${esc(source.name)}</h2><p class="ymr-src">Loading…</p></div>
    <button type="button" class="ymr-pill" data-a="wall">${svg(IC.grid, 15)}View on page</button>
    <button type="button" class="ymr-x" data-a="close" aria-label="Close">${svg(IC.x, 14, 2.4)}</button>
  </header>
  <div class="ymr-stats">
    <div class="ymr-stat ymr-stat--hot"><p class="ymr-lab">Best</p><p class="ymr-big"><b data-s="best"></b> <span>its median</span></p></div>
    <div class="ymr-stat"><p class="ymr-lab" data-s="medl">Median</p><p class="ymr-big"><b data-s="med"></b></p></div>
    <div class="ymr-stat"><p class="ymr-lab">Outliers (≥ 2×)</p><p class="ymr-big"><b data-s="hot"></b> <span data-s="of"></span></p></div>
    <div class="ymr-stat ymr-stat--new"><p class="ymr-lab">Not exported</p><p class="ymr-big"><b data-s="new"></b> <span>new</span></p></div>
  </div>
  <div class="ymr-tools">
    <div class="ymr-sortbox">${seg('Sort by', 'sort', '')}<select class="ymr-pill" name="more" aria-label="More sort criteria" hidden></select></div>
    <select class="ymr-pill" name="load" aria-label="Load by period">${PERIODS}</select>
    ${seg('Load posts', 'load', ['n:25|25', 'n:50|50', 'n:100|100', 'd:0|All'].map((x) => `<button type="button" data-load="${x.split('|')[0]}">${x.split('|')[1]}</button>`).join(''))}
    ${social ? seg('Type', 'type', [['all', 'All'], ['video', 'Video'], ['photo', 'Photo'], ['carousel', 'Carousel']].map(([v, t]) => `<button type="button" data-set="type" data-v="${v}">${t}</button>`).join('')) : ''}
    <label hidden class="ymr-order"><span></span> <select class="ymr-pill" name="order"></select></label>
    <button type="button" class="ymr-pill" data-a="stop" hidden>Stop</button>
    <span class="ymr-grow"></span>
    <label class="ymr-search">${svg(IC.find, 15)}<input type="search" name="q" placeholder="Search titles" aria-label="Search titles"></label>
  </div>
  <div class="ymr-bulk">
    <button type="button" class="ymr-link" data-a="all">Select all</button><button type="button" class="ymr-link" data-a="none">Deselect</button>
    <label class="ymr-chk"><input type="checkbox" name="onlyNew" checked> New only (no duplicates)</label>
  </div>
  <ul class="ymr-list" aria-label="Posts"></ul>
  <div class="ymr-progress" hidden><progress max="1" value="0"></progress><span></span></div>
  <pre class="ymr-log" hidden></pre>
  <footer class="ymr-foot">
    ${seg('Output', 'out', `<button type="button" data-set="out" data-v="each">One .md per ${social ? 'post' : 'video'}</button><button type="button" data-set="out" data-v="one">One for the batch</button>`)}
    <label class="ymr-opt"><input type="checkbox" name="ts" ${s.timestamps ? 'checked' : ''}> Timestamps</label>
    <span class="ymr-dest">→ ${s.dest === 'folder' ? 'your local folder' : esc(`${downloadsBase || 'Downloads'}/${root}`)} · <button type="button" class="ymr-link" data-a="settings">Change</button></span>
    <span class="ymr-grow"></span>
    <button type="button" class="ymr-pill" data-a="links">Copy links</button><button type="button" class="ymr-pill" data-a="csv">CSV</button><button type="button" class="ymr-pill" data-a="xlsx">Excel</button>
    <button type="button" class="ymr-pill" data-a="media" ${social ? '' : 'hidden'}>Download media</button>
    <button type="button" class="ymr-pill" data-a="pause" hidden>Pause</button><button type="button" class="ymr-pill" data-a="cancel" hidden>Cancel</button><button type="button" class="ymr-pill" data-a="retry" hidden>Retry failed</button>
    <button type="button" class="ymr-primary" data-a="go" disabled>${svg(IC.dl, 18, 2.2)}<span>Export 0 to Markdown</span></button>
  </footer>
</div>`;
    document.body.append(el);
    current = el;
    const q = (sel) => el.querySelector(sel);
    const onlyNew = () => q('[name=onlyNew]').checked;
    const busy = () => st.running || st.loading;

    // ---------- view: filter + sort over what is loaded ----------
    const all = () => Sorter.outlier(source.items);
    const view = () => Sorter.sort(Sorter.filter(all().slice(0, st.cap), { type: st.type, days: st.days, search: st.q }), st.sort);
    const picked = () => view().filter((i) => U(i).checked);
    const selected = () => picked().filter((i) => !(onlyNew() && U(i).done));
    const statusOf = (i) => U(i).status || (U(i).done ? '✓ Exported' : 'New');
    // The metric column follows the sort; with date or outlier it shows views (or likes if there are no views).
    const metricOf = (a) => (['recent', 'oldest', 'outlier'].includes(st.sort) ? (a.some((i) => i.views != null) ? 'views' : 'likes') : st.sort);
    const row = (i, n, mk, max) => {
      const u = U(i), off = busy() || (onlyNew() && u.done), k = esc(key(i)), w = i[mk] != null && max ? Math.round((i[mk] / max) * 100) : 0;
      return `<li data-k="${k}"><label class="ymr-r"><input type="checkbox" data-k="${k}" aria-label="Select ${esc(i.title || i.id)}" ${u.checked && !(onlyNew() && u.done) ? 'checked' : ''} ${off ? 'disabled' : ''}>`
        + `<span class="ymr-rank${n < 3 ? ' ymr-top3' : ''}">${n + 1}</span>`
        + `<span class="ymr-th">${i.thumb ? `<img loading="lazy" alt="" src="${esc(i.thumb)}">` : ''}${i.duration ? `<span class="ymr-dur">${clock(i.duration * 1000)}</span>` : ''}</span>`
        + `<span class="ymr-tt"><span class="ymr-t" title="${esc(i.caption || i.title)}">${esc(i.title || i.id)}</span><span class="ymr-d">${esc(date(i))}</span></span>`
        + `<span class="ymr-mc"><span class="ymr-mv">${show(i, mk)}</span><span class="ymr-bar"><i data-w="${w}"></i></span></span>`
        + `<span class="ymr-ol ${tone(i.outlier)}">${i.outlier == null ? '—' : times(i.outlier)}</span>`
        + `<span class="ymr-st ${u.cls || (u.done ? 'done' : 'new')}">${esc(statusOf(i))}</span></label></li>`;
    };

    // Sort buttons: only criteria with data; those beyond SORT_MAX go in the "More" dropdown.
    const sortBtns = (keys, attr = 'data-set="sort"') => keys.map((k) => `<button type="button" ${attr} data-v="${k}">${SHORT[k]}</button>`).join('');
    function paintSort(avail) {
      const keys = avail.length ? avail : ['recent'], rest = keys.slice(SORT_MAX), more = q('[name=more]');
      if (!keys.includes(st.sort)) st.sort = keys[0];
      if (keys.join() !== st.sig) {
        st.sig = keys.join();
        q('[data-g=sort]').innerHTML = sortBtns(keys.slice(0, SORT_MAX));
        more.innerHTML = '<option value="">More</option>' + rest.map((k) => `<option value="${k}">${SHORT[k]}</option>`).join('');
        more.hidden = !rest.length;
      }
      more.value = rest.includes(st.sort) ? st.sort : '';
      more.classList.toggle('ymr-on', !!more.value);
      for (const b of el.querySelectorAll('[data-set],[data-load]')) {
        const on = b.dataset.set ? st[b.dataset.set] === b.dataset.v : st.loadSel === b.dataset.load;
        b.classList.toggle('ymr-on', on);
        b.setAttribute('aria-pressed', on);
        if (b.dataset.load) b.disabled = busy();
      }
    }

    function render() {
      const a = all(), v = view();
      paintSort(Sorter.available(a));
      const sm = Sorter.summary(a, (i) => U(i).done), mk = metricOf(a), max = Math.max(0, ...v.map((i) => i[mk]).filter((x) => x != null));
      const set = (k, t) => (q(`[data-s=${k}]`).textContent = t);
      set('best', sm.best == null ? '—' : times(sm.best));
      set('medl', `Median ${UNIT[sm.kind]}`);
      set('med', num(sm.med));
      set('hot', sm.hot);
      set('of', `of ${sm.total}`);
      set('new', sm.fresh);
      q('.ymr-list').innerHTML = `<li class="ymr-head"><span></span><span>#</span><span></span><span>Title</span><span>${SHORT[mk]}</span><span>Outlier</span><span>Status</span></li>` + v.map((i, n) => row(i, n, mk, max)).join('');
      fit(q('.ymr-list'));
      const n = selected().length;
      q('[data-a=go] span').textContent = `Export ${n} to Markdown`;
      for (const b of el.querySelectorAll('.ymr-foot [data-a], [data-a=wall]')) if (['go', 'csv', 'xlsx', 'media', 'links', 'wall'].includes(b.dataset.a)) b.disabled = busy() || !(b.dataset.a === 'go' ? n : picked().length);
      q('[data-a=stop]').hidden = !st.loading;
      q('h2').textContent = source.name;
      q('.ymr-src').textContent = st.error || (a.length ? `${Sorter.PLAT[source.platform]} · ${a.length}${source.more ? '+' : ''} loaded · sorted by ${Sorter.KEYS.find((k) => k.key === st.sort).label.toLowerCase()}` : source.empty || 'No posts yet: scroll the page or use "Load".');
    }
    function setStatus(i, status, cls) {
      Object.assign(U(i), { status, cls });
      const li = [...q('.ymr-list').children].find((l) => l.dataset.k === key(i));
      const tag = li?.querySelector('.ymr-st');
      if (tag) { tag.textContent = status; tag.className = `ymr-st ${cls}`; li.scrollIntoView({ block: 'nearest' }); }
    }

    async function load(target) {
      st.loading = true;
      render();
      try { await source.loadMore(target, (n) => (q('.ymr-src').textContent = `Loading… ${n} posts`)); } catch (err) { toast(err.message); }
      st.loading = false;
      render();
    }
    // Load = "n:25", "d:30", "d:0" (everything) or "n:custom" (asks how many).
    async function doLoad(value) {
      const [kind, v] = value.split(':');
      let n = +v;
      if (v === 'custom') n = parseInt(prompt('How many posts should I load?', '300'), 10);
      if (!(n >= 0) || (kind === 'n' && !n)) return;
      if (kind === 'n') { Object.assign(st, { cap: n, days: null }); await load({ count: n }); }
      else { Object.assign(st, { cap: Infinity, days: n || null }); await load({ days: n || null }); } // 0 = everything: loads until there is no more
    }

    // ---------- batch work with progress, pause and retry ----------
    // step(it) -> [status text, class]; finish() -> last save result (for the final notice).
    async function job(list, step, finish, pace = 0) {
      Object.assign(st, { running: true, paused: false, cancelled: false, failed: [] });
      const bar = q('progress'), msg = q('.ymr-progress span'), log = [];
      q('.ymr-progress').hidden = false;
      q('.ymr-log').hidden = true;
      q('[data-a=pause]').hidden = false;
      q('[data-a=pause]').textContent = 'Pause';
      q('[data-a=cancel]').hidden = false;
      q('[data-a=retry]').hidden = true;
      render();
      let ok = 0;
      bar.max = list.length;
      bar.value = 0;
      for (let k = 0; k < list.length && !st.closed; k++) {
        while (st.paused && !st.closed && !st.cancelled) await sleep(250);
        if (st.cancelled) break;
        const it = list[k], name = it.title || it.id;
        msg.textContent = `${k + 1} of ${list.length}: ${name}`;
        setStatus(it, 'Processing…', 'run');
        try {
          const [label, cls] = await step(it);
          setStatus(it, label, cls);
          if (cls === 'bad') { st.failed.push(it); log.push(`[${label}] ${name} (${it.id})`); } else ok++;
        } catch (e) {
          setStatus(it, 'Error', 'bad');
          st.failed.push(it);
          log.push(`[Error] ${name} (${it.id}): ${e.message}`);
        }
        bar.value = k + 1;
        if (pace && k < list.length - 1) await sleep(pace + Math.random() * pace * 1.5); // pacing so the site does not cut us off
      }
      let last;
      try { last = await finish?.(); } catch (e) { log.push(`[Error] Batch file: ${e.message}`); }
      st.running = false;
      if (st.closed) return;
      msg.textContent = `${st.cancelled ? 'Cancelled' : 'Done'}: ${ok} processed, ${st.failed.length} failed.` + (last ? ` ${where(last)}` : '');
      q('[data-a=pause]').hidden = true;
      q('[data-a=cancel]').hidden = true;
      q('[data-a=retry]').hidden = !st.failed.length;
      if (log.length) { q('.ymr-log').hidden = false; q('.ymr-log').textContent = log.join('\n'); }
      render();
    }

    function exportMd(list) {
      const opts = { timestamps: q('[name=ts]').checked }, each = st.out === 'each', got = [];
      let last;
      st.again = exportMd;
      return job(list, async (it) => {
        const r = await source.exportMd(it, opts);
        if (!r) return [source.noText || 'No text', 'bad'];
        if (!each) { got.push({ it, rec: r.rec }); return ['✓ Read', 'ok']; }
        const { rec, ...file } = r;
        last = await save({ ...file, videos: [entry(it, rec)] });
        U(it).done = true;
        return ['✓ Exported', 'ok'];
      }, async () => {
        if (each || !got.length) return last;
        const r = await save({ ...source.batchMd(got.map((g) => g.rec), opts), videos: got.map((g) => entry(g.it, g.rec)) });
        for (const g of got) { U(g.it).done = true; setStatus(g.it, '✓ Exported', 'ok'); }
        return r;
      }, source.pace);
    }

    function media(list) {
      st.again = media;
      return job(list, async (it) => {
        if (!it.media?.length) return ['No media', 'bad'];
        const r = await saveMedia(it, source.name);
        return r.failed.length ? [`${r.done}/${r.total} media`, 'bad'] : [`✓ ${r.total} media`, 'ok'];
      });
    }

    async function table(kind) {
      const name = `${isoLocal().slice(0, 10)} - ${safe(source.name)}.${kind}`;
      try { toast(where(await save({ root, folder: safe(source.name), name, ...(kind === 'csv' ? { content: Sorter.csv(picked()) } : { rows: Sorter.rows(picked()) }) }))); }
      catch (e) { toast(`Could not save: ${e.message}`); }
    }

    // ---------- on-page view: podium with the top 3 and a grid with the rest, in the current sort and filter ----------
    const card = (i, n) => `<a class="ymr-wc${n === 0 ? ' ymr-first' : ''}" href="${esc(i.url)}"${social ? ' target="_blank" rel="noopener"' : ''} title="${esc(i.caption || i.title)}">`
      + `<span class="ymr-wc-img${social ? ' ymr-v' : ''}">${i.thumb ? `<img loading="lazy" alt="" src="${esc(i.thumb)}">` : ''}<span class="ymr-rb${n < 3 ? ' ymr-gold' : ''}">${n + 1}</span>`
      + `${i.outlier != null ? `<span class="ymr-ob ${tone(i.outlier)}">${times(i.outlier)}</span>` : ''}${i.duration ? `<span class="ymr-db">${clock(i.duration * 1000)}</span>` : ''}</span>`
      + `<span class="ymr-wc-t">${esc(i.title || i.id)}</span><span class="ymr-wc-m"><b>${show(i, st.sort)}</b> ${UNIT[st.sort] || ''}${st.sort === 'recent' || st.sort === 'oldest' ? '' : ` · ${esc(date(i))}`}</span></a>`;
    function wallHtml() {
      const v = view(), label = Sorter.KEYS.find((k) => k.key === st.sort).label.toLowerCase(), keys = Sorter.available(all()).slice(0, SORT_MAX), n = selected().length;
      return `<header class="ymr-wbar ymr-glass"><span class="ymr-wt"><strong>${esc(source.name)} · sorted</strong><span>${v.length} posts · ${label}</span></span>`
        + `<div class="ymr-seg" role="group" aria-label="Sort by">${sortBtns(keys, 'data-set="sort"')}</div>`
        + `<button type="button" class="ymr-pill" data-a="back">Back to list</button><button type="button" class="ymr-primary" data-a="go" ${n ? '' : 'disabled'}>Export ${n}</button>`
        + `<button type="button" class="ymr-x" data-a="end" aria-label="Close view">${svg(IC.x, 14, 2.4)}</button></header>`
        + `<main class="ymr-wmain"><section class="ymr-podium" aria-label="Top 3">${v.slice(0, 3).map((i, n) => card(i, n)).join('')}</section>`
        + `<section class="ymr-grid" aria-label="Rest">${v.slice(3).map((i, n) => card(i, n + 3)).join('')}</section></main>`;
    }
    function paintWall() {
      wallEl.innerHTML = wallHtml();
      for (const b of wallEl.querySelectorAll('[data-set]')) { const on = st.sort === b.dataset.v; b.classList.toggle('ymr-on', on); b.setAttribute('aria-pressed', on); }
    }
    function wall() {
      wallEl = document.createElement('div');
      wallEl.className = 'ymr-wall';
      wallEl.setAttribute('role', 'dialog');
      wallEl.setAttribute('aria-label', 'Sorted view');
      paintWall();
      wallEl.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a],[data-set]');
        if (!b) return;
        if (b.dataset.set) { st.sort = b.dataset.v; paintWall(); render(); wallEl.querySelector(`[data-v="${st.sort}"]`)?.focus(); return; }
        if (b.dataset.a === 'go') { closeWall(false); exportMd(selected()); } else closeWall(b.dataset.a === 'end');
      });
      el.style.display = 'none';
      document.body.append(wallEl);
    }
    function closeWall(andPanel) {
      wallEl?.remove();
      wallEl = null;
      el.style.display = '';
      if (andPanel) close();
    }

    function close() {
      st.closed = true;
      source.stop?.();
      wallEl?.remove();
      el.remove();
      current = null;
      document.removeEventListener('keydown', onKey);
    }
    const onKey = (e) => { if (e.key === 'Escape') wallEl ? closeWall(false) : close(); };
    document.addEventListener('keydown', onKey);

    el.addEventListener('click', async (e) => {
      if (e.target === el) return close();
      const g = e.target.closest('[data-set],[data-load]');
      if (g) {
        if (g.disabled) return;
        if (g.dataset.load) { st.loadSel = g.dataset.load; render(); await doLoad(g.dataset.load); }
        else { st[g.dataset.set] = g.dataset.v; render(); }
        return;
      }
      const b = e.target.closest('[data-a]'), a = b?.dataset.a;
      if (!a) return;
      e.preventDefault();
      if (a === 'close') close();
      else if (a === 'all' || a === 'none') { view().forEach((i) => (U(i).checked = a === 'all')); render(); }
      else if (a === 'stop') source.stop?.();
      else if (a === 'go') exportMd(selected());
      else if (a === 'retry') st.again(st.failed.slice());
      else if (a === 'cancel') { st.cancelled = true; b.disabled = true; }
      else if (a === 'pause') { st.paused = !st.paused; b.textContent = st.paused ? 'Resume' : 'Pause'; }
      else if (a === 'csv' || a === 'xlsx') table(a);
      else if (a === 'media') media(picked());
      else if (a === 'wall') wall();
      else if (a === 'links') navigator.clipboard.writeText(picked().map((i) => i.url).join('\n')).then(() => toast(`${picked().length} links copied.`), () => toast('Could not copy the links.'));
      else if (a === 'settings') chrome.runtime.sendMessage({ type: 'options' });
    });
    el.addEventListener('input', (e) => { if (e.target.name === 'q') { st.q = e.target.value; render(); } });
    el.addEventListener('change', async (e) => {
      const t = e.target;
      if (t.dataset.k) { ui.get(t.dataset.k).checked = t.checked; render(); }
      else if (t.name === 'onlyNew') render();
      else if (t.name === 'more') { if (t.value) { st.sort = t.value; render(); } }
      else if (t.name === 'order') {
        t.disabled = true;
        st.loading = true;
        q('.ymr-src').textContent = 'Loading…';
        try { await source.extraTools.onChange(t.value); } catch (err) { toast(err.message); }
        t.disabled = false;
        st.loading = false;
        render();
      } else if (t.name === 'load' && t.value) {
        const v = t.value;
        t.value = '';
        st.loadSel = '';
        await doLoad(v);
      }
    });

    try { await source.init?.(); } catch (e) { st.error = `Could not read the list: ${e.message}`; }
    if (source.extraTools?.options.length) {
      q('.ymr-order span').textContent = source.extraTools.label;
      q('[name=order]').innerHTML = source.extraTools.options.map((o) => `<option value="${esc(o.value)}" ${o.selected ? 'selected' : ''}>${esc(o.text)}</option>`).join('');
      q('.ymr-order').hidden = false;
    }
    render();
    q('[data-a=go]').focus();
  }

  return { open, toast, save, where, settings, fit, quick, saveOne, saveMedia };
})();
