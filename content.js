// Injects "Export .MD" (video) and "Export batch .MD" (channel or playlist) into YouTube, which is a SPA.
// Reads YouTube from here (same origin, with the user's session); saving is done by background.js.
(() => {
  const { jsonAfter, text, collectVideos, nextToken, sortChips, ts, toMs, note, consolidated, safe, fileName, isoLocal } = RagMd;
  const { settings, save, where, toast, open: openPanel, quick } = Panel;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const CHANNEL = /^\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)(?:\/([^/]+))?/;
  const ICON = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm7 1.5V9h5.5L13 3.5zM7 18h2v-3.2l1.5 2 1.5-2V18h2v-6h-2l-1.5 2-1.5-2H7v6zm10-6h-2v3h-1.5l2.5 3 2.5-3H17v-3z"/></svg>';

  // ---------- YouTube ----------
  async function getPage(url) {
    const res = await fetch(url, { credentials: 'include' });
    if (!res.ok) throw new Error(`YouTube responded ${res.status}`);
    const html = await res.text();
    return {
      context: jsonAfter(html, '"INNERTUBE_CONTEXT":'),
      data: jsonAfter(html, 'var ytInitialData = ') || jsonAfter(html, 'window["ytInitialData"] = '),
      player: jsonAfter(html, 'var ytInitialPlayerResponse = '),
    };
  }

  async function api(endpoint, context, body) {
    for (let a = 0; ; a++) {
      const res = await fetch(`/youtubei/v1/${endpoint}?prettyPrint=false`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Youtube-Client-Name': '1', 'X-Youtube-Client-Version': context?.client?.clientVersion || '' },
        body: JSON.stringify({ context, ...body }),
      }).catch(() => null);
      if (res?.ok) return res.json();
      // rate limit (429), server error or network down: wait and retry twice
      if (a < 2 && (!res || res.status === 429 || res.status >= 500)) { await sleep(1500 * (a + 1)); continue; }
      throw new Error(!res ? 'no connection to YouTube' : res.status === 429 ? 'YouTube rate-limited the requests: wait a minute and retry' : `${endpoint} responded ${res.status}`);
    }
  }

  // The transcript API already requires the page token, so YouTube's "Show transcript" panel is read
  // inside a hidden same-origin iframe: same as opening it by hand.
  const SEG = 'transcript-segment-view-model, ytd-transcript-segment-renderer';
  async function until(fn, ms) {
    for (let t = 0; t < ms; t += 250) { const v = fn(); if (v) return v; await sleep(250); }
    return null;
  }

  // Fallback if YouTube renames the component: any description button whose text matches "transcript" (also "transcripción")
  const TRANSCRIPT_BTN = /transcrip/i;
  const findTranscriptButton = (doc) => doc.querySelector('ytd-video-description-transcript-section-renderer button')
    || [...doc.querySelectorAll('ytd-watch-metadata button, #description button, ytd-structured-description-content-renderer button')]
      .find((b) => TRANSCRIPT_BTN.test(`${b.textContent} ${b.getAttribute('aria-label') || ''}`));

  async function readPanel(doc) {
    const btn = await until(() => findTranscriptButton(doc), 15000);
    if (!btn) return [];
    btn.click();
    if (!(await until(() => doc.querySelector(SEG), 15000))) return [];
    let n = 0; // wait until the list stops growing
    await until(() => { const m = doc.querySelectorAll(SEG).length; const same = m === n; n = m; return same; }, 3000);
    return [...doc.querySelectorAll(SEG)].map((s) => ({
      start: toMs(s.querySelector('.ytwTranscriptSegmentViewModelTimestamp, .segment-timestamp')?.textContent),
      text: s.querySelector('.ytAttributedStringHost, .segment-text')?.textContent || '',
    }));
  }

  // Fallback if the panel does not open: the player's caption track (json3). If YouTube requires its token, it comes back empty and nothing is lost.
  async function trackSegments(player) {
    const tracks = player.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    const tr = tracks.find((t) => t.kind !== 'asr') || tracks[0];
    if (!tr?.baseUrl) return [];
    const res = await fetch(`${tr.baseUrl}&fmt=json3`, { credentials: 'include' }).catch(() => null);
    const j = res?.ok ? await res.json().catch(() => null) : null;
    return (j?.events || []).filter((e) => e.segs).map((e) => ({ start: e.tStartMs || 0, text: e.segs.map((s) => s.utf8 || '').join('') }));
  }
  async function transcript(doc, player) {
    const segs = await readPanel(doc);
    return segs.some((s) => s.text.trim()) ? segs : trackSegments(player);
  }

  async function getVideo(id) {
    const f = Object.assign(document.createElement('iframe'), { className: 'ymr-frame', tabIndex: -1, src: `/watch?v=${encodeURIComponent(id)}` });
    f.setAttribute('allow', "autoplay 'none'");
    f.setAttribute('aria-hidden', 'true');
    try {
      const loaded = new Promise((ok) => (f.onload = ok));
      document.body.append(f);
      if (!(await Promise.race([loaded.then(() => true), sleep(45000)]))) throw new Error('YouTube took too long');
      const doc = f.contentDocument;
      doc.addEventListener('play', (e) => { e.target.muted = true; e.target.pause(); }, true);
      doc.querySelectorAll('video').forEach((v) => { v.muted = true; v.pause(); });
      const html = [...doc.scripts].map((s) => s.textContent).find((t) => t.includes('var ytInitialPlayerResponse = ')) || '';
      const player = jsonAfter(html, 'var ytInitialPlayerResponse = ') || {};
      const d = player.videoDetails || {}, mf = player.microformat?.playerMicroformatRenderer || {};
      return {
        id, title: d.title || text(mf.title) || id, channel: d.author || mf.ownerChannelName || '',
        handle: decodeURIComponent((mf.ownerProfileUrl || '').match(/@[^/?#]+/)?.[0] || ''),
        published: (mf.publishDate || mf.uploadDate || '').slice(0, 10),
        duration: d.lengthSeconds ? ts(d.lengthSeconds * 1000) : '',
        segments: player.captions ? await transcript(doc, player) : [], // no caption track means no panel
        hasCaptions: !!player.captions,
      };
    } finally {
      f.remove();
    }
  }

  const pick = (v) => ({ key: v.id, title: v.title, channel: v.channel, platform: 'youtube', url: `https://www.youtube.com/watch?v=${v.id}` });

  // ---------- button ----------
  function mode() {
    const p = location.pathname, q = new URLSearchParams(location.search);
    if (p === '/watch' && q.get('v')) return 'watch';
    if ((p === '/playlist' && q.get('list')) || CHANNEL.test(p)) return 'batch';
    return null;
  }

  const SPOTS = {
    // action bar (next to "Like"); if not visible, next to "Subscribe"
    watch: ['ytd-watch-metadata #actions #top-level-buttons-computed', '#above-the-fold #top-level-buttons-computed', 'ytd-watch-metadata #owner', '#above-the-fold #owner', '#above-the-fold #actions'],
    batch: ['yt-page-header-renderer yt-flexible-actions-view-model', '#page-header yt-flexible-actions-view-model', 'ytd-c4-tabbed-header-renderer #buttons', 'ytd-playlist-header-renderer .metadata-action-bar', 'ytd-playlist-header-renderer #top-level-buttons-computed', 'ytd-playlist-header-renderer .metadata-wrapper'],
  };
  // YouTube keeps previous pages hidden: only visible containers count.
  const spots = (m) => SPOTS[m].flatMap((s) => [...document.querySelectorAll(s)]).filter((el) => el.offsetParent !== null);

  // Really visible: has a size and no overflowing container clips it.
  function visible(el) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const q = p.getBoundingClientRect();
        if (r.left < q.left - 1 || r.right > q.right + 1 || r.top < q.top - 1 || r.bottom > q.bottom + 1) return false;
      }
    }
    return true;
  }

  function makeButton(m) {
    const wrap = Object.assign(document.createElement('div'), { id: 'ymr-btn' });
    wrap.dataset.mode = m;
    wrap.dataset.url = location.href;
    // Video inside a playlist (/watch?v=…&list=…): also gets the batch button
    const one = m === 'watch', batch = !one || new URLSearchParams(location.search).has('list');
    wrap.innerHTML = (one ? `<button type="button" class="ymr-button" data-ymr="one">${ICON}<span>Export .MD</span></button>` : '')
      + (batch ? `<button type="button" class="ymr-button" data-ymr="batch">${ICON}<span>Export batch .MD</span></button>` : '');
    wrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ymr]');
      if (!b) return;
      e.stopPropagation();
      b.dataset.ymr === 'one' ? exportOne(b) : openPanel(youtubeSource());
    });
    return wrap;
  }

  function ensureButton() {
    const m = mode(), btn = document.getElementById('ymr-btn');
    if (!m) return btn?.remove();
    const places = spots(m);
    const same = btn?.isConnected && btn.dataset.mode === m && btn.dataset.url === location.href;
    const floating = same && btn.classList.contains('ymr-float');
    if (same && !floating && visible(btn)) return;
    if (floating && (!places.length || Date.now() - btn.dataset.t < 2000)) return; // floating: retries every 2 s without flicker
    const b = makeButton(m);
    b.classList.toggle('ymr-on-dark', location.pathname === '/playlist'); // playlist header over the darkened cover
    for (const el of places) {
      el.id === 'top-level-buttons-computed' ? el.prepend(b) : el.append(b);
      if (visible(b)) { if (btn !== b) btn?.remove(); return; }
      b.remove();
    }
    if (floating) { btn.dataset.t = Date.now(); return; }
    btn?.remove();
    b.classList.add('ymr-float'); // no spot shows it: floating at the bottom left
    b.dataset.t = Date.now();
    document.body.append(b);
  }

  let timer = 0;
  // At most once every 300 ms: while a video plays YouTube changes the DOM constantly,
  // so a debounce would never run.
  const schedule = () => { if (!timer) timer = setTimeout(() => { timer = 0; ensureButton(); tiles(); }, 300); };

  // Rounded ".md" button in the top-right corner of each thumbnail (videos and Shorts).
  function tiles() {
    for (const a of document.querySelectorAll('a[href*="/watch?v="], a[href^="/shorts/"]')) {
      if (a.closest('.ymr-modal, .ymr-wall') || !a.querySelector('img')) continue;
      const id = new URL(a.href).searchParams.get('v') || a.getAttribute('href').split('/')[2]?.split('?')[0];
      const r = a.getBoundingClientRect();
      if (id && r.width >= 120 && r.height >= 68) quick(a, [{ label: 'Transcribe to .md', icon: 'cc', run: () => exportId(id) }]);
    }
  }
  // Commands from the popup, shortcut and context menu (background.js): one = one video, panel = batch, auto = whatever fits here.
  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (msg?.type !== 'ymr-cmd') return;
    const m = mode(), q = new URLSearchParams(location.search);
    const id = msg.id || (m === 'watch' && msg.action !== 'panel' ? q.get('v') : null);
    if (!id) {
      if (m === 'batch' || q.has('list')) { openPanel(youtubeSource()); reply({ ok: true, text: 'Panel opened' }); }
      else { toast('Open a video, channel or playlist to export.'); reply({ ok: false, error: 'open a video, channel or playlist' }); }
      return;
    }
    toast('Exporting to .md…');
    exportId(id).then((t) => { toast(t); reply({ ok: true, text: t }); }, (e) => {
      const t = e.message === NOSUBS ? 'This video has no captions available.' : `Could not export: ${e.message}`;
      toast(t); reply({ ok: false, error: e.message });
    });
    return true;
  });
  window.addEventListener('yt-navigate-finish', schedule);
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  schedule();

  // ---------- one video ----------
  const NOSUBS = 'the video has no captions';
  // Has captions but the panel did not open (slow load or YouTube changed its page): not the same as "no captions"
  const PANEL_FAIL = 'could not open YouTube\'s transcript; retry in a few seconds';
  async function exportId(id) {
    const v = await getVideo(id);
    if (!v.segments.length) throw new Error(v.hasCaptions ? PANEL_FAIL : NOSUBS);
    return where(await save({ folder: safe(v.channel), name: fileName(v), content: note(v, await settings()), videos: [pick(v)] }));
  }
  async function exportOne(button) {
    if (button.dataset.busy) return;
    const label = (t) => (button.querySelector('span').textContent = t);
    button.dataset.busy = '1';
    label('Exporting…');
    try {
      toast(await exportId(new URLSearchParams(location.search).get('v')));
      label('✓ Saved');
    } catch (e) {
      label(e.message === NOSUBS ? 'No transcript' : 'Error');
      toast(e.message === NOSUBS ? 'This video has no captions available.' : `Could not export: ${e.message}`);
    } finally {
      delete button.dataset.busy;
      setTimeout(() => label('Export .MD'), 2500);
    }
  }

  // ---------- batch: the YouTube source for the shared panel (panel.js) ----------
  function youtubeSource() {
    const st = { token: null, context: null, stopped: false };
    const add = (list) => {
      const seen = new Set(src.items.map((i) => i.id));
      for (const v of list) if (!seen.has(v.id)) { seen.add(v.id); src.items.push(Sorter.item({ ...v, platform: 'youtube', url: `https://www.youtube.com/watch?v=${v.id}`, author: src.name, duration: v.durationSec })); }
    };
    const more = async () => {
      const r = await api('browse', st.context, { continuation: st.token });
      st.token = nextToken(r);
      add(collectVideos(r));
    };
    const src = {
      name: 'YouTube', platform: 'youtube', items: [], pace: 600, empty: 'No videos found on this page.', noText: 'No transcript', extraTools: null,
      get more() { return !!st.token; },
      async init() {
        const path = location.pathname, list = new URLSearchParams(location.search).get('list');
        let url = location.href;
        if (path === '/watch' && list) url = `${location.origin}/playlist?list=${encodeURIComponent(list)}`;
        else if (path !== '/playlist') { const [, base, tab] = path.match(CHANNEL); url = `${location.origin}/${base}/${tab === 'streams' ? 'streams' : 'videos'}`; }
        const pg = await getPage(url);
        const meta = pg.data?.metadata?.channelMetadataRenderer || pg.data?.metadata?.playlistMetadataRenderer || {};
        const chips = sortChips(pg.data); // playlists have no sort order: no select
        Object.assign(st, { context: pg.context, token: nextToken(pg.data) });
        src.name = meta.title || document.title.replace(/ - YouTube$/, '') || 'YouTube';
        if (chips.length) {
          src.extraTools = {
            label: 'YouTube order', options: chips.map((c) => ({ value: c.token, text: c.text, selected: c.selected })),
            async onChange(token) {
              const r = await api('browse', st.context, { continuation: token });
              src.items.length = 0;
              st.token = nextToken(r);
              add(collectVideos(r));
            },
          };
        }
        add(collectVideos(pg.data));
      },
      // Until there are `count` videos or the period is reached (approximate dates: "2 years ago").
      async loadMore(target, progress) {
        st.stopped = false;
        while (st.token && !st.stopped && !Sorter.enough(src.items, target)) { await more(); progress(src.items.length); await sleep(300); }
      },
      stop() { st.stopped = true; },
      async exportMd(it, opts) {
        const v = await getVideo(it.id);
        if (!v.segments.length && v.hasCaptions) throw new Error(PANEL_FAIL); // counts as failed and "Retry failed" repeats it
        return v.segments.length ? { root: Sorter.ROOT.youtube, folder: safe(v.channel), name: fileName(v), content: note(v, opts), rec: v } : null;
      },
      batchMd: (vids, opts) => ({ root: Sorter.ROOT.youtube, folder: safe(src.name), name: `${isoLocal().slice(0, 10)} - ${safe(src.name)} (${vids.length} videos).md`, content: consolidated(vids, { ...opts, source: src.name }) }),
    };
    return src;
  }
})();
