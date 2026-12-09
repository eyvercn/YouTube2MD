// node test.mjs — comprueba el parser sin navegador.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const M = createRequire(import.meta.url)('./parser.js');

assert.deepEqual(M.jsonAfter('x var ytInitialData = {"a":"}{\\"","b":{"c":[1]}};</script>', 'var ytInitialData = '), { a: '}{"', b: { c: [1] } });
assert.equal(M.jsonAfter('nada', 'var ytInitialData = '), null);

const data = { contents: [
  { richItemRenderer: { content: { videoRenderer: { videoId: 'aaa', title: { runs: [{ text: 'Uno' }] }, lengthText: { simpleText: '1:02' } } } } },
  { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: 'bbb', metadata: { lockupMetadataViewModel: { title: { content: 'Dos' } } }, x: { thumbnailBadgeViewModel: { text: '10:00' } } } },
  { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', contentId: 'PL1' } },
  { chip: { continuationCommand: { token: 'ORDEN' } } },
  { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'SIGUIENTE' } } } },
] };
const found = M.collectVideos(data);
assert.deepEqual(found.map((x) => [x.id, x.title, x.duration, x.durationSec]), [['aaa', 'Uno', '1:02', 62], ['bbb', 'Dos', '10:00', 600]]);
assert.equal(found[0].thumb, 'https://i.ytimg.com/vi/aaa/mqdefault.jpg');
assert.equal(M.nextToken(data), 'SIGUIENTE');
const page = { header: { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'CABECERA' } } } }, tab: { richGridRenderer: data } };
assert.equal(M.nextToken(page), 'SIGUIENTE');
assert.equal(M.collectVideos(page).length, 2);
const withChips = { richGridRenderer: { header: { chipBarViewModel: { chips: [
  { chipViewModel: { text: 'Más recientes', selected: true, tapCommand: { innertubeCommand: { continuationCommand: { token: 'T1' } } } } },
  { chipViewModel: { text: 'Popular', selected: false, tapCommand: { innertubeCommand: { continuationCommand: { token: 'T2' } } } } },
] } }, contents: [] } };
assert.deepEqual(M.sortChips(withChips), [{ text: 'Más recientes', token: 'T1', selected: true }, { text: 'Popular', token: 'T2', selected: false }]);

assert.equal(M.clean('[Música]  hola >> mundo ♪♪'), 'hola mundo');
assert.equal(M.ts(65000), '01:05');
assert.equal(M.ts(3725000), '1:02:05');
assert.equal(M.toMs('1:02:05'), 3725000);
assert.equal(M.toMs('0:18'), 18000);

const segs = Array.from({ length: 80 }, (_, i) => ({ start: i * 4000, text: i % 20 === 19 ? 'fin de idea con cinco palabras.' : 'palabra '.repeat(5).trim() }));
const paras = M.paragraphs(segs);
assert.ok(paras.length >= 2 && paras.every((p) => p.text.split(' ').length <= 305), 'bloques de 150-300 palabras');
assert.ok(paras[0].text.endsWith('.'), 'corta en fin de frase');

const v = { id: 'dQw4w9WgXcQ', title: 'Título: "raro" / con barra', channel: 'Canal', handle: '@canal', published: '2024-05-01', duration: '3:33', segments: segs };
const md = M.note(v, { timestamps: true });
assert.match(md, /^---\ntitle: "Título: \\"raro\\" \/ con barra"\nchannel: "Canal"\nchannel_handle: "@canal"\nvideo_id: "dQw4w9WgXcQ"/);
assert.match(md, /type: "youtube_transcript"\nexported_at: "\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d"\nhas_timestamps: true\n---/);
assert.match(md, /## Transcript\n\n\[00:00\] palabra/);
assert.equal(M.fileName(v), '2024-05-01 - Título raro con barra [dQw4w9WgXcQ].md');
assert.match(M.consolidated([v, v], { source: 'Lote' }), /video_count: 2[\s\S]*# Lote[\s\S]*## Título[\s\S]*### Transcript/);
assert.equal(M.safe('...'), 'YouTube');

console.log('parser OK');

// ---------- vistas y fechas relativas de YouTube (es/en) ----------
for (const [t, n] of [['1,2 M de visualizaciones', 1200000], ['12 k vistas', 12000], ['1.2M views', 1200000], ['1,5 mil visualizaciones', 1500], ['3 mill. de visualizaciones', 3000000],
  ['1.234.567 visualizaciones', 1234567], ['1,234,567 views', 1234567], ['1 view', 1], ['Sin visualizaciones', 0], ['No views', 0], ['2,5 mil millones de visualizaciones', 2500000000]]) assert.equal(M.views(t), n, t);
const NOW = Date.UTC(2026, 10, 22), D = 864e5;
for (const [t, ms] of [['hace 2 años', 730 * D], ['2 years ago', 730 * D], ['hace 3 semanas', 21 * D], ['Streamed 5 days ago', 5 * D], ['Emitido hace 1 mes', 30 * D], ['hace 4 horas', 4 * 36e5], ['2 minutes ago', 12e4], ['hace 5 días', 5 * D]]) assert.equal(M.relDate(t, NOW), NOW - ms, t);
assert.equal(M.relDate('1,2 M de visualizaciones', NOW), null);
const card = { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', contentId: 'ccc', metadata: { lockupMetadataViewModel: { title: { content: 'Tres' }, metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '12 k vistas' } }, { text: { content: 'hace 2 años' } }] }] } } } } } };
const c3 = M.collectVideos({ contents: [card] })[0];
assert.deepEqual([c3.views, c3.publishedText, c3.ts != null], [12000, 'hace 2 años', true]);
const c4 = M.collectVideos({ contents: [{ playlistVideoRenderer: { videoId: 'ddd', title: { simpleText: 'Cuatro' }, lengthText: { simpleText: '0:30' }, videoInfo: { runs: [{ text: '1,2 M de visualizaciones' }, { text: ' • ' }, { text: 'hace 3 semanas' }] } } }] })[0];
assert.deepEqual([c4.views, c4.publishedText, c4.durationSec], [1200000, 'hace 3 semanas', 30]);
const c5 = M.collectVideos({ contents: [{ videoRenderer: { videoId: 'eee', title: { runs: [{ text: 'Cinco' }] }, viewCountText: { simpleText: '15 views' }, publishedTimeText: { simpleText: '2 days ago' } } }] })[0];
assert.deepEqual([c5.views, c5.publishedText], [15, '2 days ago']);

// ---------- WebVTT ----------
const vttText = 'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nHola <c>mundo</c>\n\n00:01:02.000 --> 00:01:04.000\nlínea uno\nlínea dos\n\nNOTE nada\n\n01:00:00.250 --> 01:00:02.000\nfin';
assert.deepEqual(M.vtt(vttText), [{ start: 1500, text: 'Hola mundo' }, { start: 62000, text: 'línea uno línea dos' }, { start: 3600250, text: 'fin' }]);

// ---------- plataformas ----------
const req = createRequire(import.meta.url);
const S = req('./sort.js'), P = req('./platforms.js');
const fx = (f) => readFileSync(new URL(`./test/fixtures/${f}`, import.meta.url), 'utf8');

const ig = P.igItems(JSON.parse(fx('instagram.json')));
assert.deepEqual(ig.map((i) => [i.id, i.type, i.url]), [['AAA', 'photo', 'https://www.instagram.com/p/AAA/'], ['CCC', 'carousel', 'https://www.instagram.com/p/CCC/'], ['RRR', 'video', 'https://www.instagram.com/reel/RRR/']]);
assert.deepEqual([ig[0].views, ig[0].likes, ig[0].comments, ig[0].saves, ig[0].title, ig[0].published, ig[0].author], [null, 10, 2, null, 'Una foto con salto', '2023-11-14', 'eyver']);
assert.deepEqual(ig[1].media.map((m) => m.kind), ['photo', 'video']); // hijos del carrusel sin `code`: son medios, no posts
assert.deepEqual([ig[2].views, ig[2].shares, ig[2].duration, ig[2].media[0].url], [12345, 7, 23.4, 'https://cdn/r.mp4']);
assert.equal(P.parse('instagram', 'for (;;);' + fx('instagram.json')).length, 3);

const tk = P.tiktokItems(JSON.parse(fx('tiktok.json')));
assert.deepEqual(tk.map((i) => [i.id, i.type, i.url]), [['111', 'video', 'https://www.tiktok.com/@user1/video/111'], ['222', 'carousel', 'https://www.tiktok.com/@user1/photo/222']]);
assert.deepEqual([tk[0].views, tk[0].likes, tk[0].saves, tk[0].duration, tk[0].subtitles], [1500, 120, 7, 30, [{ url: 'https://v16.tiktokcdn.com/s.vtt', lang: 'spa-ES' }]]);
assert.deepEqual([tk[1].media.length, tk[1].media[0].kind, tk[1].duration], [3, 'photo', null]);
assert.equal(P.parse('tiktok', JSON.stringify({ data: [{ item: JSON.parse(fx('tiktok.json')).itemList[0] }] })).length, 1); // búsqueda: data[].item

const fb = P.fbItems(fx('facebook.txt'));
assert.deepEqual(fb.map((i) => [i.id, i.type, i.views, i.likes, i.comments, i.shares, i.url]), [
  ['1001', 'video', 5000, 120, 8, 3, 'https://www.facebook.com/reel/1001'], ['2002', 'photo', null, 40, 2, null, 'https://www.facebook.com/pagina/posts/2002']]);
assert.equal(fb[0].duration, 15);
assert.deepEqual(P.fbItems('basura\n{"x":1}'), []);

const merged = P.merge({ ...ig[2], views: null, likes: 5 }, { ...ig[2], likes: null });
assert.deepEqual([merged.views, merged.likes], [12345, 5]);

// ---------- ordenar, filtrar, outlier, CSV ----------
const mk = (o) => S.item({ platform: 'instagram', author: 'a', ...o });
const items = [mk({ id: '1', ts: 3, views: 10, title: 'Árbol' }), mk({ id: '2', ts: 1, views: 1000 }), mk({ id: '3', ts: null, views: null, likes: 5 }), mk({ id: '4', ts: 2, views: 100, type: 'photo', caption: 'cañón' }), mk({ id: 'z', author: 'b', views: 7 })];
const ids = (l) => l.map((i) => i.id);
assert.deepEqual(ids(S.sort(items, 'views')), ['2', '4', '1', 'z', '3']); // null al final
assert.deepEqual(ids(S.sort(items, 'recent')), ['1', '4', '2', '3', 'z']); // sin fecha: al final y en su orden
assert.deepEqual(ids(S.sort(items, 'oldest')), ['2', '4', '1', '3', 'z']);
assert.deepEqual(ids(S.sort(items, 'comments')), ids(items), 'sin datos: estable');
assert.deepEqual(S.available(items), ['recent', 'oldest', 'views', 'likes']);
assert.deepEqual(ids(S.filter(items, { type: 'photo' })), ['4']);
assert.deepEqual(ids(S.filter(items, { search: 'ARBOL' })), ['1']); // sin acentos ni mayúsculas
assert.deepEqual(ids(S.filter(items, { search: 'canon' })), ['4']);
const now = 10 * D;
const dated = [mk({ id: 'n', ts: now - 2 * D }), mk({ id: 'o', ts: now - 40 * D }), mk({ id: 'u', ts: null })];
assert.deepEqual(ids(S.filter(dated, { days: 7 }, now)), ['n', 'u']);
S.outlier(items); // mediana de «a» = (10+100)/2 = 55; la de «b» = 7
assert.deepEqual(items.map((i) => i.outlier), [0.2, 18.2, 0.1, 1.8, 1]);
assert.ok(S.available(items).includes('outlier'));

const sm = S.summary(items, (i) => i.id === '2'); // vistas: 10, 1000, 100, 7 -> mediana 55; el mejor outlier es 18,2
assert.deepEqual([sm.best, sm.kind, sm.med, sm.hot, sm.total, sm.fresh], [18.2, 'views', 55, 1, 5, 4]);
assert.deepEqual(S.summary([mk({ likes: 4 }), mk({ likes: 8 })]).kind, 'likes');
assert.deepEqual([S.summary([]).best, S.summary([]).med], [null, null]);

const fresh = mk({ ts: now }), old = mk({ ts: now - 40 * D });
assert.equal(S.enough([old, old, old, fresh], { days: 30 }, now), false); // los 3 primeros (fijados) no cuentan
assert.equal(S.enough([fresh, fresh, fresh, old], { days: 30 }, now), true);
assert.equal(S.enough(items, { count: 5 }), true);
assert.equal(S.enough(items, { count: 6 }), false);

const csv = S.csv([mk({ id: '1', author: 'x', title: 'Hola, "mundo"\nlínea', caption: 'Hola, "mundo"\nlínea', views: 5, url: 'https://u', type: 'carousel', published: '2024-01-02' }), mk({ id: '2', caption: '=SUMA(1)' })]);
const lines = csv.split('\r\n');
assert.ok(csv.startsWith('﻿Platform,Author,Date,Type,Text,Views,'));
assert.equal(lines[1], 'Instagram,x,2024-01-02,Carousel,"Hola, ""mundo"" línea",5,,,,,,,https://u');
assert.match(lines[2], /,"?'=SUMA\(1\)"?,/);
assert.equal(S.rows([mk({ views: 3 })])[0].Views, 3);

// ---------- .md de redes ----------
const post = { ...ig[2], segments: M.vtt(vttText), outlier: 3.2 };
const smd = S.mdSocial(post, { timestamps: true });
assert.match(smd, /^---\ntitle: "Un reel"\nplatform: "instagram"\nauthor: "eyver"\npost_id: "RRR"\nurl: "https:\/\/www\.instagram\.com\/reel\/RRR\/"\npublished: "2023-11-17"\npost_type: "video"\nviews: 12345\nlikes: 900/);
assert.match(smd, /type: "instagram_post"\nexported_at: "[^"]+"\nhas_timestamps: true\n---\n\n# Un reel\n\n## Source context\n- \*\*Platform:\*\* Instagram\n- \*\*Author:\*\* Eyver \(@eyver\)/);
assert.match(smd, /- \*\*Outlier:\*\* 3\.2×[\s\S]*## Text\n\nUn reel\n\n## Transcript\n\n\[00:01\] Hola mundo/);
assert.doesNotMatch(S.mdSocial(ig[0]), /Transcript/);
assert.match(S.mdSocial(ig[1]), /\(no text\)/);
assert.equal(M.fileName(ig[0]), '2023-11-14 - Una foto con salto [AAA].md');
assert.match(S.mdSocialBatch(ig, 'eyver'), /post_count: 3[\s\S]*# eyver\n\n## Una foto con salto[\s\S]*### Text/);
console.log('sort + platforms OK');

// ---------- cifras del popup ----------
const St = req('./stats.js');
const at = (d, h = 10) => new Date(2026, 10, d, h).toISOString(); // noviembre de 2026: el 22 es domingo, la semana empieza el 16
const hist = {
  a: { date: at(22), platform: 'instagram', outlier: 3.1 }, b: { date: at(21) }, c: { date: at(20), platform: 'tiktok', outlier: 1.2 },
  d: { date: at(16, 1), platform: 'facebook', outlier: 2 }, e: { date: at(15, 23), platform: 'youtube', outlier: null }, f: { date: at(10), platform: 'youtube' },
};
const t = St.compute(hist, new Date(2026, 10, 22, 12));
assert.deepEqual([t.goal, t.week, t.streak, t.total, t.outliers], [30, 4, 3, 6, 2]); // 22, 21, 20 seguidos; el 19 falta
assert.deepEqual(t.by, { youtube: 3, instagram: 1, tiktok: 1, facebook: 1 }); // sin plataforma cuenta como YouTube
assert.equal(St.compute({ x: { date: at(21) }, y: { date: at(20) } }, new Date(2026, 10, 22, 8)).streak, 2); // hoy aún sin exportar: sigue viva
assert.equal(St.compute({ x: { date: at(19) } }, new Date(2026, 10, 22, 8)).streak, 0);
assert.deepEqual([St.compute({}).week, St.compute(undefined).streak, St.compute({}).total], [0, 0, 0]);
console.log('stats OK');

// ---------- importar historial, índices y fragmentos ----------
const bad = { x: { title: 'X', date: 'no-fecha' }, y: { title: 'Y', date: at(20), url: 'javascript:alert(1)', platform: 'myspace', outlier: '9' }, z: 'texto' };
assert.deepEqual(Object.keys(St.clean(bad)), ['y']);
assert.deepEqual([St.clean(bad).y.url, St.clean(bad).y.platform, St.clean(bad).y.outlier], ['', 'youtube', null]);
assert.deepEqual(St.clean([1, 2]), {});
assert.equal(St.compute({}, new Date(), 12).goal, 12);
const hOld = { k: { date: at(10), title: 'viejo' } }, nu = { k: { date: at(20), title: 'nuevo' }, j: { date: at(1), title: 'otro' } };
assert.deepEqual(Object.values(St.merge(hOld, nu)).map((v) => v.title), ['nuevo', 'otro']);
assert.equal(St.merge(nu, hOld).k.title, 'nuevo');
const idx = St.indexes({
  a: { title: 'Uno [x]', channel: 'Canal', platform: 'youtube', date: at(20), outlier: 2.5, url: 'https://y/a', filePath: String.raw`C:\Users\u\Downloads\YouTube2MD\Canal\2026-11-20 - Uno (1).md` },
  b: { title: 'Dos', channel: 'Canal', platform: 'youtube', date: at(21), filePath: 'Mi/YouTube2MD/Canal/2026-11-21 - Dos.md' },
  c: { title: 'Tabla', platform: 'tiktok', date: at(21), filePath: 'YouTube2MD/yo/tabla.csv' },
});
assert.equal(idx.length, 1);
assert.deepEqual([idx[0].root, idx[0].folder], ['YouTube2MD', 'Canal']);
assert.match(idx[0].content, /note_count: 2[\s\S]*# Index · Canal\n\n- \[Dos\]\(2026-11-21%20-%20Dos\.md\)[\s\S]*- \[Uno x\]\(2026-11-20%20-%20Uno%20%281%29\.md\) · 2026-11-20 · outlier 2\.5× · \[source\]/);
assert.equal(M.frag('ab_c.d', 0), ' ^ab-c-d-1');
assert.match(M.note({ id: 'v1', title: 'T', channel: 'C', segments: [{ start: 0, text: 'Hola.' }] }), /Hola\. \^v1-1/);
console.log('history + indexes OK');
