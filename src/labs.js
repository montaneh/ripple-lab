// Each instrument owns its document, audio graph and draft. Keep the first one
// in place and mount the others on demand in the same browser tab.
(() => {
  if (!/^https?:$/.test(location.protocol) || window.frameElement?.hasAttribute('data-lab')) return;
  const revision = new URL(document.currentScript.src).searchParams.get('v');
  const nav = document.querySelector('nav[data-labs]');
  if (!nav) return;
  const theme = (doc) => doc.querySelector('meta[name="theme-color"]');
  const panel = (url, label) => ({ url, label, scroll: 0 });
  const home = panel(location.href, nav.querySelector('[aria-current]').textContent);
  // Switching projects leaves a live room. Never restore a departed room's
  // invitation in the address bar when coming back through the tabs.
  if (location.hash.startsWith('#room=')) home.url = location.href.split('#')[0];
  Object.assign(home, {
    doc: document,
    title: document.title,
    color: theme(document).content,
    state: history.state,
  });
  // Direct /index.html links and directory URLs identify the same instrument.
  const key = (url) => url.pathname.replace(/\/index\.html$/, '/');
  const panels = new Map([[key(location), home]]);
  for (const a of nav.querySelectorAll('a')) panels.set(key(a), panel(a.href, a.textContent));

  // Relative links, imports and offline exports must still resolve against
  // this instrument after pushState changes the URL in the address bar.
  const base = document.createElement('base');
  base.href = new URL('.', location.href);
  const style = document.createElement('style');
  style.textContent = `
    html[data-lab-away] { overflow: hidden; }
    html[data-lab-away] body > :not(iframe[data-lab]) { display: none !important; }
    iframe[data-lab] { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; z-index: 1000; }
    [data-labs] [aria-busy] { cursor: progress; opacity: .7; }
  `;
  document.head.append(base, style);
  let current = home,
    requested = home;

  function mount(view) {
    const frame = document.createElement('iframe');
    frame.title = view.label;
    frame.setAttribute('data-lab', '');
    // Let the canvas engines measure their real viewport during setup.
    frame.style.visibility = 'hidden';
    // The host and its panels must use the same set of links even when an
    // older deployment is still cached. Public URLs stay clean in history.
    const url = new URL(view.url);
    if (revision) url.searchParams.set('labs', revision);
    frame.src = url.href;
    view.frame = frame;
    return new Promise((resolve, reject) => {
      frame.onload = () => {
        const doc = frame.contentDocument;
        if (!doc?.querySelector('nav[data-labs]')) return reject();
        view.doc = doc;
        view.title = doc.title;
        view.color = theme(doc).content;
        doc.documentElement.setAttribute('data-lab-away', '');
        frame.hidden = true;
        frame.style.visibility = '';
        doc.addEventListener('click', navigate);
        resolve();
      };
      frame.onerror = reject;
      document.body.append(frame);
    });
  }
  async function show(view, push, keyboard = false) {
    requested = view;
    if (view === current) return;
    if (!view.doc) {
      try {
        await (view.ready ??= mount(view));
      } catch {
        view.frame.remove();
        view.ready = null;
        if (requested === view) location.assign(view.url);
        return;
      }
    }
    if (requested !== view || current === view) return;
    const from = current.doc,
      to = view.doc;
    from.defaultView.dispatchEvent(new Event('ripple:leave'));
    from.querySelectorAll('dialog[open]').forEach((d) => d.close());
    current.scroll = from.defaultView.scrollY;
    if (push) history.pushState(view.state ?? null, '', view.url);
    from.documentElement.setAttribute('data-lab-away', '');
    if (current.frame) current.frame.hidden = true;
    current = view;
    if (view.frame) view.frame.hidden = false;
    to.documentElement.removeAttribute('data-lab-away');
    document.title = view.title;
    theme(document).content = view.color;
    to.defaultView.scrollTo(0, view.scroll);
    to.defaultView.focus();
    if (keyboard) {
      const heading = to.querySelector('nav[data-labs] [aria-current]');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  function navigate(e) {
    const a = e.target.closest('nav[data-labs] a, header a.logo');
    if (
      !a ||
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey
    )
      return;
    const view = panels.get(key(a));
    if (!view || a.origin !== location.origin) return;
    e.preventDefault();
    a.setAttribute('aria-busy', 'true');
    show(view, true, e.detail === 0).finally(() => a.removeAttribute('aria-busy'));
  }
  document.addEventListener('click', navigate);
  // Keyboard events on the host must never play its hidden instrument.
  window.addEventListener(
    'keydown',
    (e) => {
      if (current !== home) e.stopImmediatePropagation();
    },
    true,
  );
  window.addEventListener('popstate', () => {
    const view = panels.get(key(location));
    if (view) show(view, false);
  });
})();
