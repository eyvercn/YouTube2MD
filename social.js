// Instagram, TikTok and Facebook: collects the posts the page itself requests from its API (hook.js copies them),
// adds the "Sort · N" button and hands the list to the shared panel (panel.js). Needs the user to be logged in.
(() => {
  const platform = /instagram/.test(location.hostname) ? 'instagram' : /tiktok/.test(location.hostname) ? 'tiktok' : 'facebook';
  const { safe, fileName, vtt } = RagMd;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const posts = new Map(); // platform:id -> post
  let path = location.pathname, stopped = false;

  // Opening a single post (Instagram modal, TikTok video) must not clear the profile list; changing profile or section must.
  const PERMALINK = /\/(p|reel|tv|video|photo)\/[^/]/;
  function stale() {
    if (location.pathname === path || PERMALINK.test(location.pathname)) return;
    path = location.pathname;
    posts.clear();
  }

  function ingest(text) {
    stale();
    let list;
    try { list = Social.parse(platform, text); } catch { return; }
    for (const it of list) posts.set(`${it.platform}:${it.id}`, Social.merge(posts.get(`${it.platform}:${it.id}`), it));
    schedule();
  }
  window.addEventListener('message', (e) => { if (e.source === window && e.data?.ymr === 'net') ingest(e.data.text); });

  // ---------- source for the panel ----------
  const author = () => { const a = [...new Set([...posts.values()].map((p) => p.author).filter(Boolean))]; return a.length === 1 ? a[0] : ''; };
  const source = {
    platform,
    get name() { return author() || Sorter.PLAT[platform]; },
    get items() { return [...posts.values()]; },
    empty: 'No posts yet: scroll the page or use "Load".',
    noText: 'No text',
    // Scrolls down until what was asked for is loaded; stops after 4 rounds with nothing new or on "Stop". The loader at the top shows meanwhile.
    async loadMore(target, progress) {
      stopped = false;
      let idle = 0;
      const h = hud(target);
      try {
        while (!stopped && !Sorter.enough(source.items, target) && idle < 4) {
          const n = posts.size;
          scrollDown();
          await sleep(1200 + Math.random() * 800);
          progress(posts.size);
          h.update();
          idle = posts.size === n ? idle + 1 : 0;
        }
      } finally { h.box.remove(); }
    },
    stop() { stopped = true; },
    async exportMd(it, opts) {
      let rec = it;
      // TikTok captions (WebVTT); if they cannot be downloaded, only the post text remains.
      if (it.subtitles[0]) {
        try {
          const res = await fetch(it.subtitles[0].url, { credentials: 'include' });
          if (res.ok) rec = { ...it, segments: vtt(await res.text()) }; // an error page is not a WebVTT
        } catch { /* no transcript */ }
      }
      if (!rec.caption && !rec.segments?.length) return null;
      return { root: Sorter.ROOT[platform], folder: safe(it.author || it.authorName, Sorter.PLAT[platform]), name: fileName(it), content: Sorter.mdSocial(rec, opts), rec };
    },
    batchMd: (recs, opts) => ({
      root: Sorter.ROOT[platform], folder: safe(source.name), name: `${new Date().toISOString().slice(0, 10)} - ${safe(source.name)} (${recs.length} posts).md`,
      content: Sorter.mdSocialBatch(recs, source.name, opts),
    }),
  };

  function scrollDown() {
    const y = scrollY;
    scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    if (scrollY !== y) return;
    // The feed lives in a container with its own scroll (reels, viewer): the largest scrollable one.
    const box = [...document.querySelectorAll('div, main, section')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY))
      .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
    box?.scrollTo({ top: box.scrollHeight, behavior: 'instant' });
  }

  // ---------- floating button, card and loader ----------
  const ago = (t) => {
    const d = Math.floor((Date.now() - t) / 864e5), m = Math.floor(d / 30), y = Math.floor(d / 365);
    return d < 1 ? 'today' : d < 30 ? `${d} ${d === 1 ? 'day' : 'days'} ago` : d < 365 ? `${m} ${m === 1 ? 'month' : 'months'} ago` : `${y} ${y === 1 ? 'year' : 'years'} ago`;
  };
  const kind = platform === 'tiktok' ? 'videos' : 'posts';

  // Loader at the top center: progress ring, how many are loaded and "Stop".
  function hud(target) {
    const box = Object.assign(document.createElement('div'), { className: 'ymr-hud ymr-glass', role: 'status' });
    box.innerHTML = '<svg class="ymr-ring" width="26" height="26" viewBox="0 0 36 36" aria-hidden="true"><circle class="ymr-rt" cx="18" cy="18" r="14"/><circle class="ymr-rp" cx="18" cy="18" r="14" stroke-dasharray="88" stroke-dashoffset="88"/></svg>'
      + '<div class="ymr-hud-t"><strong></strong><span></span></div><button type="button" class="ymr-pill">Stop</button>';
    box.querySelector('button').addEventListener('click', () => source.stop());
    const ring = box.querySelector('.ymr-ring'), arc = box.querySelector('.ymr-rp');
    const update = () => {
      const n = posts.size, t = [...posts.values()].map((p) => p.ts).filter((x) => x != null), old = t.length ? ` · oldest: ${ago(Math.min(...t))}` : '';
      box.querySelector('strong').textContent = target.count ? `Loading ${kind} · ${n} of ${target.count}` : `Loading ${kind} · ${n} loaded`;
      box.querySelector('span').textContent = `auto-scroll${old}`;
      ring.classList.toggle('ymr-spin', !target.count); // no known total (period): spinning ring
      arc.setAttribute('stroke-dashoffset', target.count ? 88 * (1 - Math.min(1, n / target.count)) : 60);
    };
    document.body.append(box);
    update();
    return { box, update };
  }

  // ---------- quick buttons on each thumbnail and on the open video ----------
  const ID = { instagram: /\/(?:p|reels?|tv)\/([\w-]+)/, tiktok: /\/(?:video|photo)\/(\d+)/, facebook: /\/(?:reel|videos)\/(\d+)|[?&]v=(\d+)/ }[platform];
  const idOf = (href) => { const m = ID.exec(href || ''); return m && (m[1] || m[2]); };
  // Download · Save (.md with text and metrics) · Transcribe (.md with the transcript, if the network provides captions)
  const acts = (it) => [
    ...(it.media?.length ? [{ label: `Download ${it.type === 'video' ? 'video' : it.media.length > 1 ? 'photos' : 'photo'}`, icon: 'dl',
      run: async () => { const r = await Panel.saveMedia(it, source.name); return r.failed.length ? `${r.done} of ${r.total} files downloaded; the rest failed.` : `${r.total === 1 ? 'File downloaded' : `${r.total} files downloaded`} to Downloads/${Sorter.ROOT[platform]}.`; } }] : []),
    { label: 'Save text and metrics to .md', icon: 'save', run: () => Panel.saveOne(source, { ...it, subtitles: [] }) },
    ...(it.type === 'video' ? [it.subtitles?.length
      ? { label: 'Transcribe to .md', icon: 'cc', run: () => Panel.saveOne(source, it, { transcript: true }) }
      : { label: `No transcript: ${Sorter.PLAT[platform]} does not provide captions for this video`, icon: 'cc', off: true }] : []),
  ];
  function tiles() {
    for (const a of document.querySelectorAll('a[href]')) {
      if (a.closest('.ymr-modal, .ymr-wall, .ymr-dock')) continue;
      const it = posts.get(`${platform}:${idOf(a.getAttribute('href'))}`);
      if (!it || !a.querySelector('img, video')) continue;
      const r = a.getBoundingClientRect();
      if (r.width >= 100 && r.height >= 100) Panel.quick(a, acts(it));
    }
    // Open post (viewer, reel, TikTok video): the video most centered on screen.
    const it = posts.get(`${platform}:${idOf(location.pathname + location.search)}`);
    if (!it) return;
    const mid = innerHeight / 2, v = [...document.querySelectorAll('video')].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 150 && r.bottom > 0 && r.top < innerHeight)
      .sort(([, a], [, b]) => Math.abs(a.top + a.height / 2 - mid) - Math.abs(b.top + b.height / 2 - mid))[0];
    if (v) Panel.quick(v[0].parentElement, acts(it), true);
  }

  let miniOff = false; // the "While you browse" card stays hidden until the page reloads
  const SVG_SORT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h10M4 18h6"/></svg>';
  function refresh() {
    stale();
    const btn = document.getElementById('ymr-btn');
    // Theme: dark if the page's effective background is dark (luminance < 0.5).
    const bg = [document.body, document.documentElement].map((e) => getComputedStyle(e).backgroundColor.match(/[\d.]+/g)?.map(Number)).find((c) => c && !(c.length > 3 && c[3] === 0));
    document.documentElement.classList.toggle('ymr-dark', !!bg && (0.2126 * bg[0] + 0.7152 * bg[1] + 0.0722 * bg[2]) / 255 < 0.5);
    if (!posts.size) return btn?.remove();
    tiles();
    const items = Sorter.outlier([...posts.values()]), os = items.map((i) => i.outlier).filter((o) => o != null);
    const hot = os.filter((o) => o >= 2).length, c = [os.filter((o) => o >= 2.5).length, os.filter((o) => o >= 1.5 && o < 2.5).length, os.filter((o) => o < 1.5).length, items.length - os.length];
    const sig = `${items.length}|${hot}|${c}|${miniOff}`; // avoid extra DOM changes: the observer would call us again
    if (btn?.dataset.sig === sig) return;
    const b = btn || Object.assign(document.createElement('div'), { id: 'ymr-btn', className: 'ymr-dock' });
    b.dataset.sig = sig;
    b.innerHTML = (miniOff ? '' : `<div class="ymr-mini ymr-glass"><button type="button" class="ymr-mini-x" aria-label="Hide summary"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>`
      + `<p>While you browse</p><div class="ymr-mini-n"><strong>${items.length}</strong><span>${kind} read · ${hot} outlier${hot === 1 ? '' : 's'}</span></div>`
      + `<div class="ymr-meter" aria-hidden="true">${c.map((n, k) => (n ? `<i class="ymr-m${k}" data-flex="${n}"></i>` : '')).join('')}</div></div>`)
      + `<button type="button" class="ymr-fab ymr-glass" data-open><span class="ymr-fab-i">${SVG_SORT}</span><span>Sort · ${items.length}</span>${hot ? `<span class="ymr-fab-hot">${hot} viral</span>` : ''}</button>`;
    Panel.fit(b);
    if (!btn) {
      b.addEventListener('click', (e) => {
        if (e.target.closest('.ymr-mini-x')) { miniOff = true; schedule(); } else if (e.target.closest('[data-open]')) Panel.open(source);
      });
      document.body.append(b);
    }
  }

  // Popup, shortcut and context menu: here everything opens the panel.
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'ymr-cmd') return;
    Panel.open(source);
    reply({ ok: true, text: 'Panel abierto' });
  });

  let timer = 0;
  // At most once every 300 ms (the networks change the DOM constantly).
  const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; refresh(); }, 300); };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();
  // The page's first batch (direct load, no request) is embedded in the HTML.
  for (const s of document.querySelectorAll('script[type="application/json"]')) if (/taken_at|createTime|creation_time/.test(s.textContent)) ingest(s.textContent);
})();
