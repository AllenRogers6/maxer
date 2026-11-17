const STATE_KEY = 'maxerCareerCrawlState';
const MAX_PAGES = 20;
const MAX_JOBS_PER_PAGE = 50;
const MAX_TOTAL_JOBS = 500;
const processingTabs = new Set();

function cleanText(value, limit = 40000) {
  return String(value || '').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ').trim().slice(0, limit);
}

function extractCareerPage() {
  const MAX_JOBS_PER_PAGE = 50;
  const clean = (value, limit = 40000) => String(value || '').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ').trim().slice(0, limit);
  const origin = location.origin;
  const employer = clean(document.querySelector('meta[property="og:site_name"]')?.content || location.hostname, 200);
  const pageText = (document.body?.innerText || '').slice(0, 12000);
  const passwordForm = Boolean(document.querySelector('input[type="password"]'));
  const blocked = /captcha|verify (?:that )?you are human|access denied|unusual traffic|temporarily blocked|security check|robot check|request blocked/i.test(document.title + ' ' + pageText)
    || (passwordForm && /login|log in|sign in|authenticate/i.test(location.pathname + ' ' + document.title));
  if (blocked) return { blocked: true, jobs: [], nextUrl: null, pageUrl: location.href };

  const asArray = value => Array.isArray(value) ? value : value ? [value] : [];
  const safeJobUrl = value => {
    try {
      const url = new URL(value || location.href, location.href);
      return url.protocol === 'https:' && url.origin === origin ? url.href : '';
    } catch { return ''; }
  };
  const jobs = [];
  const addJob = job => {
    if (!job?.url || !job.title || jobs.length >= MAX_JOBS_PER_PAGE) return;
    if (!jobs.some(item => item.url.toLowerCase() === job.url.toLowerCase())) jobs.push(job);
  };
  const parseJsonLd = value => {
    if (Array.isArray(value)) { value.forEach(parseJsonLd); return; }
    if (!value || typeof value !== 'object') return;
    if (value['@graph']) parseJsonLd(value['@graph']);
    const types = asArray(value['@type']).map(type => String(type).toLowerCase().split('/').pop());
    if (!types.includes('jobposting')) return;
    const org = value.hiringOrganization;
    const locations = asArray(value.jobLocation);
    const locationNode = locations[0] || {};
    const address = locationNode.address || {};
    const url = safeJobUrl(value.url || value.mainEntityOfPage?.['@id'] || value.mainEntityOfPage);
    addJob({
      url, title: clean(value.title, 500),
      employerName: clean(typeof org === 'string' ? org : org?.name || employer, 200),
      locationText: clean([address.addressLocality, address.addressRegion, address.addressCountry].filter(Boolean).join(', '), 500),
      descriptionText: clean(value.description, 20000)
    });
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { parseJsonLd(JSON.parse(script.textContent || 'null')); } catch {}
  }

  const propertyValue = (root, name) => {
    const node = root?.matches?.('[itemprop~="' + name + '"]') ? root : root?.querySelector?.('[itemprop~="' + name + '"]');
    return node?.getAttribute('content') || node?.getAttribute('datetime') || node?.getAttribute('href') || node?.textContent || '';
  };
  for (const root of document.querySelectorAll('[itemscope][itemtype*="JobPosting" i]')) {
    const title = clean(propertyValue(root, 'title'), 500);
    const url = safeJobUrl(propertyValue(root, 'url') || root.getAttribute('itemid'));
    const org = root.querySelector('[itemprop~="hiringOrganization"]');
    const locationNode = root.querySelector('[itemprop~="jobLocation"]');
    const address = locationNode?.querySelector('[itemprop~="address"]') || locationNode;
    addJob({
      url, title, employerName: clean(propertyValue(org || root, 'name') || employer, 200),
      locationText: clean([propertyValue(address, 'addressLocality'), propertyValue(address, 'addressRegion'), propertyValue(address, 'addressCountry')].filter(Boolean).join(', '), 500),
      descriptionText: clean(propertyValue(root, 'description'), 20000)
    });
  }

  for (const anchor of document.querySelectorAll('a[href]')) {
    if (jobs.length >= MAX_JOBS_PER_PAGE || anchor.getClientRects().length === 0) continue;
    const url = safeJobUrl(anchor.href);
    if (!url) continue;
    const parsed = new URL(url);
    const card = anchor.closest('article,li,[data-job-id],[data-testid*="job" i],[data-qa*="job" i],[class*="job" i],[class*="posting" i],[class*="opening" i]') || anchor.parentElement;
    const hrefLooksLikeJob = /(?:^|\/)(?:jobs?|requisitions?|positions?|openings?|opportunities|careers)(?:\/|$)/i.test(parsed.pathname)
      || /(?:gh_jid|jobid|job_id|requisitionid|reqid)=/i.test(parsed.search);
    const cardLooksLikeJob = Boolean(anchor.closest('[data-job-id],[data-testid*="job" i],[data-qa*="job" i],[class*="job" i],[class*="posting" i],[class*="opening" i]'));
    if (!hrefLooksLikeJob && !cardLooksLikeJob) continue;
    const title = clean(anchor.getAttribute('aria-label') || anchor.getAttribute('title') || anchor.innerText || anchor.textContent, 500);
    if (title.length < 4 || title.length > 160 || title.split(/\s+/).length > 18 || /^(apply|apply now|view all|learn more|read more|search jobs)$/i.test(title)) continue;
    const descriptionText = clean(card?.innerText || '', 20000);
    if (descriptionText.length < title.length) continue;
    addJob({ url, title, employerName: employer, locationText: '', descriptionText });
  }

  let nextUrl = null;
  const nextLinks = [
    ...document.querySelectorAll('a[rel~="next"],a[aria-label*="next" i],a[title*="next" i],[data-testid*="next" i] a,[data-qa*="next" i] a')
  ];
  if (!nextLinks.length) {
    nextLinks.push(...[...document.querySelectorAll('a[href]')].filter(anchor =>
      /^(next|next page|older|more jobs|load more)$/i.test(clean(anchor.innerText || anchor.textContent, 100))
    ));
  }
  for (const anchor of nextLinks) {
    const candidate = safeJobUrl(anchor.href);
    if (!candidate || candidate === location.href) continue;
    const url = new URL(candidate);
    if (/login|logout|signin|signout|register|apply/i.test(url.pathname)) continue;
    nextUrl = candidate;
    break;
  }
  const loadMore = !nextUrl && [...document.querySelectorAll('button[type="button"],[role="button"]')]
    .some(button => {
      if (button.disabled || button.closest('form') || button.getClientRects().length === 0) return false;
      const label = clean(button.getAttribute('aria-label') || button.innerText || button.textContent, 100);
      return /^(load more(?: jobs)?|show more(?: jobs)?|more jobs|view more jobs)$/i.test(label);
    });
  return { blocked: false, jobs, nextUrl, loadMore, pageUrl: location.href };
}

function clickPublicJobLoadMore() {
  const buttons = [...document.querySelectorAll('button[type="button"],[role="button"]')];
  const button = buttons.find(item => {
    if (item.disabled || item.closest('form') || item.getClientRects().length === 0) return false;
    const label = String(item.getAttribute('aria-label') || item.innerText || item.textContent || '').replace(/\\s+/g, ' ').trim();
    return /^(load more(?: jobs)?|show more(?: jobs)?|more jobs|view more jobs)$/i.test(label);
  });
  if (!button) return false;
  button.click();
  return true;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function loadState() {
  return new Promise(resolve => chrome.storage.local.get(STATE_KEY, values => resolve(values[STATE_KEY] || null)));
}
function saveState(state) {
  return new Promise(resolve => chrome.storage.local.set({ [STATE_KEY]: state }, resolve));
}
function notify(state) {
  const message = {
    type: 'MAXER_CRAWL_STATUS',
    message: state.message || ('Crawl ' + state.status + ': ' + state.pagesCrawled + ' pages, ' + state.importedCount + ' jobs imported.')
  };
  try { chrome.runtime.sendMessage(message, () => void chrome.runtime.lastError); } catch {}
}
function sameCrawlOrigin(url, origin) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.origin === origin && !parsed.username && !parsed.password;
  } catch { return false; }
}

async function processCurrentPage(tabId) {
  if (processingTabs.has(tabId)) return;
  processingTabs.add(tabId);
  try {
    let state = await loadState();
    if (!state || !state.running || state.tabId !== tabId) return;
    const tab = await chrome.tabs.get(tabId);
    if (!tab.url || !sameCrawlOrigin(tab.url, state.origin)) {
      state = { ...state, running: false, status: 'stopped', message: 'Crawl stopped because the page left its original HTTPS origin.' };
      await saveState(state); notify(state); return;
    }
    const [{ result: initialResult }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: extractCareerPage
    });
    if (!initialResult || initialResult.blocked) {
      state = { ...state, running: false, awaitingNavigation: false, status: 'blocked', message: 'Crawl stopped: the page presented an access challenge or login wall.' };
      await saveState(state); notify(state); return;
    }
    let result = initialResult;
    const accumulatedJobs = [...(Array.isArray(result.jobs) ? result.jobs : [])];
    for (let click = 0; click < 3 && result.loadMore; click++) {
      const [{ result: clicked }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: clickPublicJobLoadMore
      });
      if (!clicked) break;
      await delay(900);
      const [{ result: nextBatch }] = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractCareerPage
      });
      if (!nextBatch || nextBatch.blocked) {
        state = { ...state, running: false, awaitingNavigation: false, status: 'blocked', message: 'Crawl stopped because the page presented an access challenge or login wall.' };
        await saveState(state);
        notify(state);
        return;
      }
      accumulatedJobs.push(...(Array.isArray(nextBatch.jobs) ? nextBatch.jobs : []));
      result = nextBatch;
    }
    result = { ...result, jobs: accumulatedJobs };
    const knownJobs = new Set(state.jobUrls || []);
    const jobs = (Array.isArray(result.jobs) ? result.jobs : []).filter(job => {
      if (!job || !sameCrawlOrigin(job.url, state.origin) || knownJobs.has(job.url)) return false;
      knownJobs.add(job.url);
      return true;
    });
    let imported = 0;
    if (jobs.length) {
      const settings = await new Promise(resolve => chrome.storage.local.get(['maxerBaseUrl', 'maxerImportToken'], resolve));
      const baseUrl = settings.maxerBaseUrl;
      const token = settings.maxerImportToken;
      if (!baseUrl || !token) throw new Error('Configure the Maxer URL and import token before crawling.');
      for (let start = 0; start < jobs.length; start += MAX_JOBS_PER_PAGE) {
        const response = await fetch(new URL('/api/external/jobs/import/bulk', baseUrl), {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
          body: JSON.stringify({ jobs: jobs.slice(start, start + MAX_JOBS_PER_PAGE) })
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'Maxer rejected the job batch (' + response.status + ').');
        imported += Number(payload.imported) || 0;
      }
    }
    state = {
      ...state,
      pagesCrawled: state.pagesCrawled + 1,
      importedCount: state.importedCount + imported,
      discoveredCount: state.discoveredCount + jobs.length,
      jobUrls: [...knownJobs].slice(-MAX_TOTAL_JOBS),
      visitedUrls: [...new Set([...(state.visitedUrls || []), tab.url])].slice(-MAX_PAGES),
      awaitingNavigation: false
    };
    const nextUrl = result.nextUrl;
    if (!nextUrl || state.pagesCrawled >= state.maxPages || state.discoveredCount >= MAX_TOTAL_JOBS ||
      state.visitedUrls.includes(nextUrl) || !sameCrawlOrigin(nextUrl, state.origin)) {
      state = { ...state, running: false, status: 'completed', message: 'Crawl completed: ' + state.pagesCrawled + ' pages, ' + state.importedCount + ' jobs imported.' };
      await saveState(state); notify(state); return;
    }
    state = {
      ...state,
      status: 'running',
      awaitingNavigation: true,
      currentUrl: nextUrl,
      message: 'Captured ' + state.discoveredCount + ' jobs. Loading page ' + (state.pagesCrawled + 1) + '…'
    };
    await saveState(state);
    notify(state);
    await delay(250);
    await chrome.tabs.update(tabId, { url: nextUrl });
  } catch (error) {
    const state = await loadState();
    if (state) {
      const failed = { ...state, running: false, awaitingNavigation: false, status: 'failed', message: error instanceof Error ? error.message : 'Career-page crawl failed.' };
      await saveState(failed); notify(failed);
    }
  } finally {
    processingTabs.delete(tabId);
  }
}

async function startCrawl(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS career page first.');
  const url = new URL(tab.url);
  const state = {
    running: true, status: 'running', tabId, origin: url.origin, currentUrl: tab.url,
    visitedUrls: [], jobUrls: [], pagesCrawled: 0, importedCount: 0, discoveredCount: 0,
    maxPages: MAX_PAGES, awaitingNavigation: false, startedAt: new Date().toISOString(),
    message: 'Starting career-page crawl…'
  };
  await saveState(state);
  notify(state);
  void processCurrentPage(tabId);
  return { ok: true, message: 'Career-page crawl started. Keep the tab open to continue pagination.' };
}

async function resumeCrawl() {
  const state = await loadState();
  if (!state) throw new Error('There is no saved crawl to resume.');
  if (!state.tabId) throw new Error('The saved crawl has no browser tab.');
  const tab = await chrome.tabs.get(state.tabId);
  if (!tab.url || !sameCrawlOrigin(tab.url, state.origin)) throw new Error('The original career-page tab is no longer on the crawl origin.');
  if (state.awaitingNavigation && state.currentUrl !== tab.url) {
    await chrome.tabs.update(state.tabId, { url: state.currentUrl });
    return { ok: true, message: 'Resuming the saved crawl at its next page.' };
  }
  const resumed = { ...state, running: true, status: 'running', awaitingNavigation: false, message: 'Resuming saved crawl…' };
  await saveState(resumed);
  notify(resumed);
  void processCurrentPage(state.tabId);
  return { ok: true, message: 'Resuming saved crawl.' };
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  void loadState().then(async state => {
    if (!state || !state.running || !state.awaitingNavigation || state.tabId !== tabId) return;
    if (state.currentUrl !== tab.url) return;
    const ready = { ...state, awaitingNavigation: false };
    await saveState(ready);
    void processCurrentPage(tabId);
  }).catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => {
  void loadState().then(async state => {
    if (!state || state.tabId !== tabId || !state.running) return;
    const stopped = { ...state, running: false, status: 'paused', awaitingNavigation: false, message: 'Crawl paused because its tab was closed. Reopen the career page and start a new crawl.' };
    await saveState(stopped); notify(stopped);
  }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'MAXER_START_CRAWL' && Number.isInteger(message.tabId)) {
    startCrawl(message.tabId).then(sendResponse).catch(error => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Unable to start crawl.' }));
    return true;
  }
  if (message?.type === 'MAXER_RESUME_CRAWL') {
    resumeCrawl().then(sendResponse).catch(error => sendResponse({ ok: false, error: error instanceof Error ? error.message : 'Unable to resume crawl.' }));
    return true;
  }
  if (message?.type === 'MAXER_GET_CRAWL_STATE') {
    loadState().then(state => sendResponse({ ok: true, state })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});
