const BOOTSTRAP = String.raw`(() => {
  const allowedEvents = new Set([
    'jobs.loaded',
    'job.selected',
    'applications.loaded',
    'application.status.changed',
    'jobs.disposition.changed',
    'jobs.decorate',
    'applications.decorate',
    'page:change'
  ]);
  const handlers = new Map();
  const pages = new Map();
  const pending = new Map();
  let registeredHandlerCount = 0;
  const outbound = [];
  let pluginId = null;
  let pluginInfo = Object.freeze({});
  let pluginAssets = Object.freeze({});
  let currentPageId = null;
  let initialized = false;
  let sequence = 0;

  function send(message) {
    if (!initialized) {
      outbound.push(message);
      return;
    }
    parent.postMessage({ scope: 'maxer-plugin', pluginId, ...message }, '*');
  }

  function notify(name, payload) {
    for (const handler of handlers.get(name) || []) {
      Promise.resolve().then(() => handler(payload)).catch((error) => {
        reportPluginError('event.handler', error);
      });
    }
  }

  function reportPluginError(source, error) {
    const exception = error instanceof Error ? error : null;
    send({
      type: 'diagnostic',
      event: 'plugin.error',
      source,
      exceptionType: exception?.name || 'PluginError',
      message: exception?.message || 'A plugin callback failed.',
      stack: exception?.stack || ''
    });
  }

  window.addEventListener('error', (event) => {
    if (event.error || event.message) reportPluginError('window.error', event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    reportPluginError('window.unhandledrejection', event.reason);
  });

  function request(method, args = {}) {
    if (pending.size >= 30) return Promise.reject(new Error('Maxer plugin request limit reached.'));
    return new Promise((resolve, reject) => {
      const id = 'rpc-' + (++sequence);
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Maxer plugin request timed out.'));
      }, 5000);
      pending.set(id, { resolve, reject, timer });
      send({ type: 'rpc', requestId: id, method, args });
    });
  }

  async function renderPage(id) {
    const page = pages.get(id);
    const root = document.getElementById('maxer-plugin-root');
    if (!page || !root) return;
    currentPageId = id;
    root.replaceChildren();
    notify('page:change', { pageId: id });
    try {
      await page.render({
        root,
        pageId: id,
        info: pluginInfo,
        data: api.data,
        storage: api.storage,
        ui: api.ui
      });
    } catch (error) {
      reportPluginError('page.render', error);
      root.textContent = 'Plugin page error. Open System diagnostics for details.';
    }
  }

  function registerPage(definition) {
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) throw new Error('A page definition is required.');
    const id = typeof definition.id === 'string' ? definition.id.trim() : '';
    const title = typeof definition.title === 'string' ? definition.title.trim() : '';
    const description = typeof definition.description === 'string' ? definition.description.trim() : '';
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error('Page IDs must use lowercase letters, numbers, and hyphens.');
    if (!title || title.length > 60) throw new Error('Page titles must be 1–60 characters.');
    if (description.length > 200) throw new Error('Page descriptions must be 200 characters or fewer.');
    if (typeof definition.render !== 'function') throw new Error('A page render function is required.');
    if (!pages.has(id) && pages.size >= 20) throw new Error('A plugin may register up to 20 pages.');
    pages.set(id, { render: definition.render });
    send({ type: 'register-page', page: { id, title, description } });
    return id;
  }

  const api = Object.freeze({
    get version() { return 1; },
    get info() { return pluginInfo; },
    get currentPage() { return currentPageId; },
    registerPage,
    on(name, handler) {
      if (!allowedEvents.has(name) || typeof handler !== 'function') throw new Error('Unsupported plugin event or handler.');
      const entries = handlers.get(name) || [];
      if (entries.length >= 20 || registeredHandlerCount >= 100) throw new Error('Plugin event handler limit reached.');
      entries.push(handler);
      registeredHandlerCount += 1;
      handlers.set(name, entries);
      return () => {
        const current = handlers.get(name) || [];
        if (current.includes(handler)) registeredHandlerCount = Math.max(0, registeredHandlerCount - 1);
        handlers.set(name, current.filter((entry) => entry !== handler));
      };
    },
    data: Object.freeze({
      jobs: () => request('data.jobs'),
      applications: () => request('data.applications'),
      planner: () => request('data.planner'),
      networking: () => request('data.networking')
    }),
    actions: Object.freeze({
      saveJob: (jobId) => request('jobs.save', { jobId }),
      hideJob: (jobId) => request('jobs.hide', { jobId })
    }),
    assets: Object.freeze({
      get: (path) => typeof path === 'string' && Object.prototype.hasOwnProperty.call(pluginAssets, path) ? pluginAssets[path] : null,
      list: () => Object.keys(pluginAssets)
    }),
    storage: Object.freeze({
      get: (key) => request('storage.get', { key }),
      set: (key, value) => request('storage.set', { key, value }),
      remove: (key) => request('storage.remove', { key })
    }),
    ui: Object.freeze({
      toast: (message, tone = 'neutral') => request('ui.toast', { message, tone }),
      navigate: (path) => request('ui.navigate', { path })
    })
  });
  Object.defineProperty(window, 'Maxer', { value: api, configurable: false, writable: false });

  window.addEventListener('message', async (event) => {
    if (event.source !== parent) return;
    const message = event.data;
    if (!message || typeof message !== 'object' || message.scope !== 'maxer-plugin-host') return;
    if (message.type === 'init') {
      if (initialized) return;
      pluginId = String(message.pluginId || '');
      if (!pluginId) return;
      pluginInfo = Object.freeze(message.info && typeof message.info === 'object' ? message.info : {});
      const suppliedAssets = message.assets && typeof message.assets === 'object' && !Array.isArray(message.assets) ? message.assets : {};
      pluginAssets = Object.freeze(Object.fromEntries(Object.entries(suppliedAssets).filter(([key, value]) => /^assets\/[A-Za-z0-9._/-]{1,180}$/.test(key) && typeof value === 'string' && value.startsWith('data:')).slice(0, 62)));
      currentPageId = typeof message.pageId === 'string' ? message.pageId : null;
      initialized = true;
      while (outbound.length) parent.postMessage({ scope: 'maxer-plugin', pluginId, ...outbound.shift() }, '*');
      if (currentPageId && pages.has(currentPageId)) void renderPage(currentPageId);
      return;
    }
    if (!initialized || message.pluginId !== pluginId) return;
    if (message.type === 'page-change') {
      const nextPageId = typeof message.pageId === 'string' ? message.pageId : null;
      if (nextPageId && pages.has(nextPageId)) void renderPage(nextPageId);
      else if (!nextPageId && pages.size) void renderPage(pages.keys().next().value);
      return;
    }
    if (message.type === 'event') {
      if (allowedEvents.has(message.name)) notify(message.name, message.payload);
      return;
    }
    if (message.type === 'rpc-result') {
      const item = pending.get(message.requestId);
      if (!item) return;
      clearTimeout(item.timer);
      pending.delete(message.requestId);
      if (message.ok) item.resolve(message.result);
      else item.reject(new Error(String(message.error || 'Plugin request was rejected.')));
      return;
    }
    if (message.type === 'invoke-hook') {
      const callbacks = handlers.get(message.hook) || [];
      const results = [];
      for (const callback of callbacks) {
        try { results.push(await callback(message.payload)); }
        catch (error) { results.push({ error: error instanceof Error ? error.message.slice(0, 160) : 'Hook failed.' }); }
      }
      send({ type: 'hook-result', requestId: message.requestId, result: results });
    }
  });
})();
`;

export function createPluginSandboxDocument(sourceCode: string): string {
  const sourceUrl = sourceCode.trim()
    ? 'data:text/javascript;charset=utf-8,' + encodeURIComponent(sourceCode)
    : '';
  return '<!doctype html><html><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' data:; style-src \'unsafe-inline\' data:; img-src data: blob:; font-src data:; connect-src \'none\'; form-action \'none\'; frame-src \'none\'; object-src \'none\'; base-uri \'none\'; worker-src \'none\'; media-src data: blob:">' +
    '<meta name="referrer" content="no-referrer">' +
    '<style>html{color-scheme:light dark;font:14px system-ui,sans-serif}body{margin:0;padding:20px;color:CanvasText;background:Canvas}button,input,textarea,select{font:inherit}#maxer-plugin-root{min-height:40px}</style>' +
    '</head><body><main id="maxer-plugin-root"></main><script>' + BOOTSTRAP + '</script>' +
    (sourceUrl ? '<script src="' + sourceUrl + '"></script>' : '') +
    '</body></html>';
}
