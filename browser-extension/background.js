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

async function extractCareerPage() {
  const MAX_JOBS_PER_PAGE = 50;
  const clean = (value, limit = 40000) => String(value || '').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ').trim().slice(0, limit);
  let previousSnapshot = null;
  let stableReadings = 0;
  for (let attempt = 0; attempt < 10 && stableReadings < 2; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 350));
    const snapshot = (document.body?.innerText || '').slice(0, 12000);
    if (snapshot === previousSnapshot) stableReadings++;
    else stableReadings = 0;
    previousSnapshot = snapshot;
  }
  const origin = location.origin;
  const employer = clean(document.querySelector('meta[property="og:site_name"]')?.content || location.hostname, 200);
  const pageText = (document.body?.innerText || '').slice(0, 12000);
  const passwordForm = Boolean(document.querySelector('input[type="password"]'));
  const blocked = /captcha|verify (?:that )?you are human|access denied|unusual traffic|temporarily blocked|security check|robot check|request blocked/i.test(document.title + ' ' + pageText)
    || (passwordForm && /login|log in|sign in|authenticate/i.test(location.pathname + ' ' + document.title));
  if (blocked) return { blocked: true, jobs: [], nextUrl: null, pageUrl: location.href };

  const asArray = value => Array.isArray(value) ? value : value ? [value] : [];
  const safeJobUrl = value => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const url = new URL(value, location.href);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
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
    const href = anchor.getAttribute('href');
    if (!href || !href.trim()) continue;
    const url = safeJobUrl(anchor.href);
    if (!url || url === location.href) continue;
    const parsed = new URL(url);
    const card = anchor.closest('article,li,[data-job-id],[data-testid*="job" i],[data-qa*="job" i],[class*="job" i],[class*="posting" i],[class*="opening" i]') || anchor.parentElement;
    const hrefLooksLikeJob = /(?:^|\/)(?:jobs?|job-details?|job-openings?|requisitions?|positions?|openings?|opportunities|careers?)(?:\/|$|-)/i.test(parsed.pathname)
      || /(?:gh_jid|jobid|job_id|requisitionid|reqid)=/i.test(parsed.search);
    const cardLooksLikeJob = Boolean(anchor.closest('[data-job-id],[data-testid*="job" i],[data-qa*="job" i],[class*="job" i],[class*="posting" i],[class*="opening" i]'));
    if (!hrefLooksLikeJob && !cardLooksLikeJob) continue;
    const titleNode = card?.querySelector('h1,h2,h3,h4,[data-testid*="title" i],[class*="title" i]');
    const heading = clean(titleNode?.innerText || titleNode?.textContent, 500);
    const anchorLabel = clean(anchor.getAttribute('aria-label') || anchor.getAttribute('title'), 500);
    const genericTitle = /^(apply|apply now|view all|learn more|read more|search jobs|view job|view details|job details|details)$/i;
    const title = heading && !genericTitle.test(heading)
      ? heading
      : !genericTitle.test(anchorLabel) && anchorLabel
        ? anchorLabel
        : clean(anchor.innerText || anchor.textContent, 500);
    if (title.length < 4 || title.length > 160 || title.split(/\s+/).length > 18 || /^(apply|apply now|view all|learn more|read more|search jobs)$/i.test(title)) continue;
    const descriptionText = clean(card?.innerText || '', 20000);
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
    if (url.origin !== origin || /login|logout|signin|signout|register|apply/i.test(url.pathname)) continue;
    nextUrl = candidate;
    break;
  }
  const loadMore = !nextUrl && [...document.querySelectorAll('button,[role="button"]')]
    .some(button => {
      if (button.disabled || button.closest('form') || button.getClientRects().length === 0) return false;
      const label = clean(button.getAttribute('aria-label') || button.innerText || button.textContent, 100);
      return /^(load more(?: jobs)?|show more(?: jobs)?|more jobs|view more jobs)$/i.test(label);
    });
  return { blocked: false, jobs, nextUrl, loadMore, pageUrl: location.href };
}

function clickPublicJobLoadMore() {
  const buttons = [...document.querySelectorAll('button,[role="button"]')];
  const button = buttons.find(item => {
    if (item.disabled || item.closest('form') || item.getClientRects().length === 0) return false;
    const label = String(item.getAttribute('aria-label') || item.innerText || item.textContent || '').replace(/\s+/g, ' ').trim();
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
function isSafeCrawlJobUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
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
      if (!job || !isSafeCrawlJobUrl(job.url) || knownJobs.has(job.url)) return false;
      knownJobs.add(job.url);
      return true;
    });
    let imported = 0;
    let rejected = 0;
    if (jobs.length) {
      const settings = await new Promise(resolve => chrome.storage.local.get(['maxerBaseUrl', 'maxerConnectionToken'], resolve));
      const baseUrl = settings.maxerBaseUrl;
      const token = settings.maxerConnectionToken;
      if (!baseUrl || !token) throw new Error('Configure the Maxer URL and import token before crawling.');
      for (let start = 0; start < jobs.length; start += MAX_JOBS_PER_PAGE) {
        let response;
        try {
          response = await fetch(new URL('/api/extension/jobs/import/bulk', baseUrl), {
            method: 'POST',
            credentials: 'omit',
            targetAddressSpace: 'loopback',
            headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
            body: JSON.stringify({ jobs: jobs.slice(start, start + MAX_JOBS_PER_PAGE) })
          });
        } catch {
          throw new Error('Could not send crawled jobs to Maxer. Check that the workspace is running and Loopback Network Access is allowed.');
        }
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'Maxer rejected the job batch (' + response.status + ').');
        imported += Number(payload.imported) || 0;
        rejected += Number(payload.rejected) || 0;
      }
    }
    state = {
      ...state,
      pagesCrawled: state.pagesCrawled + 1,
      importedCount: state.importedCount + imported,
      rejectedCount: (state.rejectedCount || 0) + rejected,
      discoveredCount: state.discoveredCount + jobs.length,
      jobUrls: [...knownJobs].slice(-MAX_TOTAL_JOBS),
      visitedUrls: [...new Set([...(state.visitedUrls || []), tab.url])].slice(-MAX_PAGES),
      awaitingNavigation: false
    };
    const nextUrl = result.nextUrl;
    if (!nextUrl || state.pagesCrawled >= state.maxPages || state.discoveredCount >= MAX_TOTAL_JOBS ||
      state.visitedUrls.includes(nextUrl) || !sameCrawlOrigin(nextUrl, state.origin)) {
      state = {
        ...state,
        running: false,
        status: 'completed',
        message: state.discoveredCount
          ? 'Crawl completed: scanned ' + state.pagesCrawled + ' pages, found ' + state.discoveredCount + ' jobs, and saved ' + state.importedCount + ' to Maxer.' + (state.rejectedCount ? ' ' + state.rejectedCount + ' could not be imported.' : '')
          : 'Crawl completed: scanned ' + state.pagesCrawled + ' pages but found no recognizable job listings. Try the employer’s dedicated jobs or openings page.'
      };
      await saveState(state); notify(state); return;
    }
    state = {
      ...state,
      status: 'running',
      awaitingNavigation: true,
      currentUrl: nextUrl,
      message: 'Scanned page ' + state.pagesCrawled + ': found ' + jobs.length + ' new jobs and saved ' + imported + ' to Maxer. Loading page ' + (state.pagesCrawled + 1) + '…'
    };
    await saveState(state);
    notify(state);
    return { nextUrl };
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

async function scanAndContinue(tabId) {
  const result = await processCurrentPage(tabId);
  if (result?.nextUrl) await chrome.tabs.update(tabId, { url: result.nextUrl });
  return result;
}

async function startCrawl(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS career page first.');
  const url = new URL(tab.url);
  const state = {
    running: true, status: 'running', tabId, origin: url.origin, currentUrl: tab.url,
    visitedUrls: [], jobUrls: [], pagesCrawled: 0, importedCount: 0, discoveredCount: 0,
    maxPages: MAX_PAGES, awaitingNavigation: false, startedAt: new Date().toISOString(),
    rejectedCount: 0,
    message: 'Scanning the current career page…'
  };
  await saveState(state);
  notify(state);
  await scanAndContinue(tabId);
  const result = await loadState();
  return {
    ok: result?.status !== 'failed',
    message: result?.message || 'Career-page crawl started.',
    pagesCrawled: result?.pagesCrawled || 0,
    discoveredCount: result?.discoveredCount || 0,
    importedCount: result?.importedCount || 0
  };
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
  await scanAndContinue(state.tabId);
  const resumedState = await loadState();
  return {
    ok: resumedState?.status !== 'failed',
    message: resumedState?.message || 'Career-page crawl resumed.',
    pagesCrawled: resumedState?.pagesCrawled || 0,
    discoveredCount: resumedState?.discoveredCount || 0,
    importedCount: resumedState?.importedCount || 0
  };
}

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== 'complete' || !tab.url) return;
  try {
    const state = await loadState();
    if (!state || !state.running || !state.awaitingNavigation || state.tabId !== tabId) return;
    if (state.currentUrl !== tab.url) return;
    const ready = { ...state, awaitingNavigation: false };
    await saveState(ready);
    await scanAndContinue(tabId);
  } catch {}
});

chrome.tabs.onRemoved.addListener(async tabId => {
  try {
    const state = await loadState();
    if (!state || state.tabId !== tabId || !state.running) return;
    const stopped = { ...state, running: false, status: 'paused', awaitingNavigation: false, message: 'Crawl paused because its tab was closed. Reopen the career page and start a new crawl.' };
    await saveState(stopped);
    notify(stopped);
  } catch {}
});


async function extensionApi(path, options = {}) {
  const settings = await new Promise(resolve =>
    chrome.storage.local.get(['maxerBaseUrl', 'maxerConnectionToken'], resolve)
  );
  if (!settings.maxerBaseUrl || !settings.maxerConnectionToken) {
    throw new Error('Connect the extension to Maxer before using this action.');
  }
  let response;
  try {
    response = await fetch(new URL(path, settings.maxerBaseUrl), {
      ...options,
      credentials: 'omit',
      targetAddressSpace: 'loopback',
      headers: {
        authorization: 'Bearer ' + settings.maxerConnectionToken,
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
  } catch {
    throw new Error('Could not reach the local Maxer workspace. Reconnect from the extension popup and allow Loopback Network Access.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Maxer request failed (' + response.status + ').');
  return payload;
}

function extractSingleJobFromPage() {
  const clean = (value, limit = 40000) => String(value || '').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'").replace(/\s+/g, ' ').trim().slice(0, limit);
  if (location.protocol !== 'https:' || location.username || location.password) {
    return { error: 'Open a public HTTPS job posting first.' };
  }
  const pageText = (document.body?.innerText || '').slice(0, 12000);
  if (document.querySelector('input[type="password"]') ||
    /captcha|verify (?:that )?you are human|access denied|unusual traffic|temporarily blocked|security check|request blocked/i.test(document.title + ' ' + pageText)) {
    return { error: 'Maxer cannot capture a page that presents a login wall or access challenge.' };
  }
  const asArray = value => Array.isArray(value) ? value : value ? [value] : [];
  const structured = [];
  const visit = value => {
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (!value || typeof value !== 'object') return;
    if (value['@graph']) visit(value['@graph']);
    const types = asArray(value['@type']).map(type => String(type).toLowerCase().split('/').pop());
    if (types.includes('jobposting')) structured.push(value);
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { visit(JSON.parse(script.textContent || 'null')); } catch {}
  }
  const posting = structured[0] || null;
  const organization = posting?.hiringOrganization;
  const address = asArray(posting?.jobLocation)[0]?.address || {};
  const employer = clean(typeof organization === 'string' ? organization : organization?.name ||
    document.querySelector('meta[property="og:site_name"]')?.content ||
    location.hostname.replace(/^www\./i, ''), 200);
  const title = clean(posting?.title ||
    document.querySelector('h1')?.innerText ||
    document.querySelector('meta[property="og:title"]')?.content ||
    document.title, 500);
  const description = clean(posting?.description ||
    document.querySelector('meta[property="og:description"]')?.content ||
    document.querySelector('meta[name="description"]')?.content ||
    document.querySelector('main')?.innerText ||
    document.body?.innerText, 40000);
  const locationText = clean([
    address.addressLocality, address.addressRegion, address.addressCountry
  ].filter(Boolean).join(', ') ||
    document.querySelector('[data-testid*="location" i],[class*="location" i]')?.textContent, 500);
  if (title.length < 3 || !employer || !description) {
    return { error: 'Could not identify a job title, employer, and description on this page.' };
  }
  return {
    job: {
      url: location.href,
      title,
      employerName: employer,
      locationText,
      descriptionText: description
    }
  };
}

function fillBlankFormFields(profile) {
  const clean = value => String(value || '').trim();
  const valueFor = field => {
    const labels = field.labels ? [...field.labels].map(label => label.innerText || label.textContent || '') : [];
    const hints = [
      field.getAttribute('autocomplete'), field.getAttribute('aria-label'), field.getAttribute('placeholder'),
      field.getAttribute('name'), field.id, ...labels
    ].filter(Boolean).join(' ').toLowerCase();
    if (/password|passcode|one.?time|otp|verification|security|ssn|social.?security|birth|dob|captcha|cover.?letter|screening|why.?do.?you|salary.?expectation|compensation.?expectation/.test(hints)) return null;
    if (field.disabled || field.readOnly || field.getClientRects().length === 0) return null;
    if (field instanceof HTMLInputElement) {
      if (['hidden', 'password', 'file', 'checkbox', 'radio', 'submit', 'button', 'reset', 'image'].includes(field.type)) return null;
      if (clean(field.value)) return null;
    } else if (field instanceof HTMLTextAreaElement) {
      if (clean(field.value)) return null;
    } else {
      return null;
    }
    const type = field instanceof HTMLInputElement ? field.type : 'textarea';
    if (type === 'email' || /e.?mail/.test(hints)) return clean(profile.email);
    if (type === 'tel' || /phone|mobile|telephone/.test(hints)) return clean(profile.phone);
    if (/first.?name|given.?name/.test(hints)) return clean(profile.fullName).split(/\s+/)[0];
    if (/last.?name|family.?name|surname/.test(hints)) return clean(profile.fullName).split(/\s+/).slice(1).join(' ');
    if (/full.?name|your.?name|^name$|name.*candidate/.test(hints)) return clean(profile.fullName);
    if (/linkedin/.test(hints)) return clean(profile.linkedinUrl);
    if (/github/.test(hints)) return clean(profile.githubUrl);
    if (/portfolio|personal.?website|website|web.?site/.test(hints)) return clean(profile.portfolioUrl);
    if (/postal|zip.?code/.test(hints)) return clean(profile.postalCode);
    if (/city|town/.test(hints)) return clean(profile.city || profile.location);
    if (/state|province|region/.test(hints)) return clean(profile.state);
    if (/country/.test(hints)) return clean(profile.country);
    if (field instanceof HTMLTextAreaElement) {
      if (/certification|license/.test(hints)) return clean(profile.certifications);
      if (/education|degree|school/.test(hints)) return clean(profile.education);
      if (/work.?history|employment.?history|experience/.test(hints)) return clean(profile.experience);
      if (/skills|technical.?skills/.test(hints)) return clean(profile.skills);
      if (/professional.?summary|summary|professional.?profile/.test(hints)) return clean(profile.summary);
      if (/project/.test(hints)) return clean(profile.projects);
      if (/language/.test(hints)) return clean(profile.languages);
    }
    return null;
  };
  let filled = 0;
  const changed = [];
  for (const field of document.querySelectorAll('input,textarea')) {
    const value = valueFor(field);
    if (!value) continue;
    const setter = field instanceof HTMLInputElement
      ? Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      : Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
    if (setter) setter.call(field, value);
    else field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    filled += 1;
    changed.push(field.getAttribute('aria-label') || field.getAttribute('name') || field.id || field.tagName.toLowerCase());
  }
  return { filled, fields: changed.slice(0, 30) };
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS job or application page first.');
  return tab;
}

async function saveActiveJob() {
  const tab = await activeTab();
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: extractSingleJobFromPage
  });
  if (!result?.job) throw new Error(result?.error || 'Unable to capture this job page.');
  return extensionApi('/api/extension/jobs', {
    method: 'POST',
    body: JSON.stringify({ job: result.job })
  });
}

async function createTailoredCurrentJob() {
  const saved = await saveActiveJob();
  return extensionApi('/api/extension/jobs/' + encodeURIComponent(saved.job.id) + '/tailor', {
    method: 'POST',
    body: JSON.stringify({ intensity: 'standard' })
  });
}

async function markCurrentJobApplied() {
  const saved = await saveActiveJob();
  return extensionApi('/api/extension/jobs/' + encodeURIComponent(saved.job.id) + '/applied', {
    method: 'POST',
    body: JSON.stringify({})
  });
}

async function autofillActivePage(profile) {
  const tab = await activeTab();
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: fillBlankFormFields,
    args: [profile]
  });
  return result || { filled: 0, fields: [] };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === 'MAXER_SAVE_CURRENT_JOB') {
    saveActiveJob().then(sendResponse).catch(error => sendResponse({ error: error instanceof Error ? error.message : 'Unable to save the current job.' }));
    return true;
  }
  if (message?.type === 'MAXER_CREATE_TAILORED_JOB') {
    createTailoredCurrentJob().then(sendResponse).catch(error => sendResponse({ error: error instanceof Error ? error.message : 'Unable to create a tailored resume.' }));
    return true;
  }
  if (message?.type === 'MAXER_MARK_JOB_APPLIED') {
    markCurrentJobApplied().then(sendResponse).catch(error => sendResponse({ error: error instanceof Error ? error.message : 'Unable to record this application.' }));
    return true;
  }
  if (message?.type === 'MAXER_AUTOFILL_PAGE' && message.profile && typeof message.profile === 'object') {
    autofillActivePage(message.profile).then(sendResponse).catch(error => sendResponse({ error: error instanceof Error ? error.message : 'Unable to autofill this page.' }));
    return true;
  }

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
