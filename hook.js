// Runs in the page world (world MAIN, document_start) on Instagram, TikTok and Facebook.
// Copies the responses of their internal APIs to social.js with postMessage; the page always gets the original response.
(() => {
  const API = /graphql|\/api\/v1\/|item_list|\/api\/search\//;
  const send = (url, text) => { try { if (text && API.test(url)) window.postMessage({ ymr: 'net', url, text }, location.origin); } catch { /* the page carries on unchanged */ } };

  const realFetch = window.fetch;
  window.fetch = function (...args) {
    const p = realFetch.apply(this, args);
    p.then((r) => { try { if (API.test(r.url)) r.clone().text().then((t) => send(r.url, t), () => {}); } catch { /* same */ } }, () => {});
    return p;
  };

  const realOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (...args) {
    // once: if the page reuses the object with another open(), each response is not copied twice
    this.addEventListener('load', () => { if (this.responseType === '' || this.responseType === 'text') send(this.responseURL || String(args[1]), this.responseText); }, { once: true });
    return realOpen.apply(this, args);
  };
})();
