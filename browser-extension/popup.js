const baseUrlInput = document.querySelector('#baseUrl');
const tokenInput = document.querySelector('#token');
const statusNode = document.querySelector('#status');
const errorNode = document.querySelector('#error');
const activityNode = document.querySelector('#activity');
const connectButton = document.querySelector('#connect');
const actionButtons = {
  save: document.querySelector('#saveJob'),
  autofill: document.querySelector('#autofill'),
  tailor: document.querySelector('#tailor'),
  applied: document.querySelector('#applied'),
  crawl: document.querySelector('#startCrawl'),
  resume: document.querySelector('#resumeCrawl'),
  refresh: document.querySelector('#refresh')
};
let connectionStatus = null;

function setMessage(message, isError = false) {
  statusNode.textContent = isError ? '' : message || '';
  errorNode.textContent = isError ? message || '' : '';
}

function setBusy(busy) {
  connectButton.disabled = busy;
  for (const button of Object.values(actionButtons)) button.disabled = busy || !connectionStatus;
}

function normalizedBaseUrl() {
  const base = new URL(baseUrlInput.value.trim());
  const localHost = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  if (!localHost || !['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('This Maxer build accepts local workspace URLs only (localhost, 127.0.0.1, or ::1).');
  }
  return base;
}

async function requestMaxer(path, options = {}) {
  const base = normalizedBaseUrl();
  const token = tokenInput.value.trim();
  if (!token) throw new Error('Create a connection token in Maxer → Browser extension and paste it here.');
  let response;
  try {
    response = await fetch(new URL(path, base.origin), {
      ...options,
      mode: 'cors',
      credentials: 'omit',
      targetAddressSpace: 'loopback',
      headers: {
        authorization: 'Bearer ' + token,
        ...(options.body ? { 'content-type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    });
  } catch {
    throw new Error('Could not reach Maxer. Allow Loopback Network Access for the extension in Chrome site settings, then reconnect.');
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || 'Maxer request failed (' + response.status + ').');
  return payload;
}

async function requestHostPermission(base, prompt = false) {
  const origins = [base.origin + '/*'];
  if (prompt) {
    const granted = await chrome.permissions.request({ origins });
    if (!granted) throw new Error('Permission to contact this Maxer origin was not granted.');
    return;
  }
  const alreadyGranted = await chrome.permissions.contains({ origins });
  if (!alreadyGranted) throw new Error('Reconnect to Maxer to grant access to its local workspace URL.');
}

async function hasLoopbackAccess() {
  if (!navigator.permissions?.query) return false;
  try {
    const permission = await navigator.permissions.query({ name: 'loopback-network' });
    return permission.state === 'granted';
  } catch {
    return false;
  }
}

function renderActivity(data) {
  activityNode.replaceChildren();
  const entries = [
    ...(Array.isArray(data.jobs) ? data.jobs.slice(0, 10).map(job => ({
      title: job.title,
      subtitle: [job.employerName, job.disposition || 'not saved'].filter(Boolean).join(' · ')
    })) : []),
    ...(Array.isArray(data.applications) ? data.applications.slice(0, 8).map(application => ({
      title: application.title,
      subtitle: application.employerName + ' · ' + application.status
    })) : [])
  ];
  if (!entries.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No recent jobs or applications in Maxer.';
    activityNode.append(empty);
    return;
  }
  for (const entry of entries) {
    const item = document.createElement('div');
    item.className = 'activity-item';
    const title = document.createElement('strong');
    title.textContent = entry.title || 'Untitled job';
    const subtitle = document.createElement('small');
    subtitle.textContent = entry.subtitle;
    item.append(title, subtitle);
    activityNode.append(item);
  }
}

function applyPermissionState(status) {
  connectionStatus = status;
  actionButtons.save.disabled = !status.actions.saveJobs;
  actionButtons.crawl.disabled = !status.actions.saveJobs;
  actionButtons.resume.disabled = !status.actions.saveJobs;
  actionButtons.autofill.disabled = !status.actions.autofill;
  actionButtons.tailor.disabled = !status.actions.saveJobs || !status.actions.tailor;
  actionButtons.applied.disabled = !status.actions.saveJobs || !status.actions.markApplied;
  actionButtons.refresh.disabled = !status.actions.readJobs;
}

async function refreshDashboard() {
  if (!connectionStatus?.actions.readJobs) {
    activityNode.replaceChildren();
    const message = document.createElement('p');
    message.className = 'muted';
    message.textContent = 'This connection does not have permission to read jobs. Add “Read saved jobs and applications” in Maxer connection settings.';
    activityNode.append(message);
    return;
  }
  const dashboard = await requestMaxer('/api/extension/dashboard');
  renderActivity(dashboard);
}

async function connect(requestPermission = false) {
  const base = normalizedBaseUrl();
  await requestHostPermission(base, requestPermission);
  const status = await requestMaxer('/api/extension/status');
  await chrome.storage.local.set({
    maxerBaseUrl: base.origin,
    maxerConnectionToken: tokenInput.value.trim()
  });
  await chrome.storage.local.remove('maxerImportToken');
  connectionStatus = status;
  applyPermissionState(status);
  document.querySelector('#openMaxer').href = base.origin;
  await refreshDashboard().catch(error => {
    if (!connectionStatus?.actions.readJobs) return;
    throw error;
  });
  setMessage('Connected to ' + status.connection.name + '.');
}

async function runAction(action) {
  setBusy(true);
  setMessage('');
  try {
    const result = await action();
    setMessage(result.message || 'Maxer updated.');
    await refreshDashboard().catch(() => {});
  } catch (error) {
    setMessage(error instanceof Error ? error.message : 'The action could not be completed.', true);
  } finally {
    setBusy(false);
    if (connectionStatus) applyPermissionState(connectionStatus);
  }
}

function sendBackgroundMessage(type, payload = {}) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type, ...payload }, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message || 'The extension background worker is unavailable.'));
        return;
      }
      if (response?.error || response?.ok === false) {
        reject(new Error(response.error || 'The extension action failed.'));
        return;
      }
      resolve(response || {});
    });
  });
}

async function startCrawl(type) {
  const base = normalizedBaseUrl();
  await requestHostPermission(base, false);
  if (!tokenInput.value.trim()) throw new Error('Enter your Maxer connection token.');
  await chrome.storage.local.set({ maxerBaseUrl: base.origin, maxerConnectionToken: tokenInput.value.trim() });
  if (type === 'MAXER_START_CRAWL') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS career page first.');
    return sendBackgroundMessage(type, { tabId: tab.id });
  }
  return sendBackgroundMessage(type);
}

chrome.storage.local.get(['maxerBaseUrl', 'maxerConnectionToken', 'maxerCareerCrawlState'], async values => {
  baseUrlInput.value = values.maxerBaseUrl || 'http://127.0.0.1:5173';
  tokenInput.value = values.maxerConnectionToken || '';
  const crawl = values.maxerCareerCrawlState;
  if (crawl) document.querySelector('#crawlStatus').textContent =
    crawl.message || ('Crawl: ' + crawl.status + ', ' + crawl.pagesCrawled + ' pages, ' + crawl.importedCount + ' jobs saved.');
  if (!values.maxerBaseUrl || !values.maxerConnectionToken) return;
  try {
    const base = normalizedBaseUrl();
    const [hostPermission, loopbackAccess] = await Promise.all([
      chrome.permissions.contains({ origins: [base.origin + '/*'] }),
      hasLoopbackAccess()
    ]);
    if (!hostPermission || !loopbackAccess) {
      setMessage('Click Connect to Maxer to grant local workspace access.');
      return;
    }
    await connect();
  } catch (error) {
    setMessage(error instanceof Error ? error.message : 'Unable to reconnect to Maxer.', true);
  }
});

connectButton.addEventListener('click', () => void runAction(async () => {
  await connect(true);
  return { message: 'Connected to Maxer.' };
}));
actionButtons.save.addEventListener('click', () => void runAction(async () => {
  const result = await sendBackgroundMessage('MAXER_SAVE_CURRENT_JOB');
  return { message: 'Saved “' + (result.job?.title || 'job') + '” to Maxer.' };
}));
actionButtons.autofill.addEventListener('click', () => void runAction(async () => {
  const result = await requestMaxer('/api/extension/profile');
  const filled = await sendBackgroundMessage('MAXER_AUTOFILL_PAGE', { profile: result.profile });
  return { message: filled.filled ? 'Filled ' + filled.filled + ' blank field(s). Review every value before continuing.' : 'No blank matching fields were found.' };
}));
actionButtons.tailor.addEventListener('click', () => void runAction(async () => {
  const result = await sendBackgroundMessage('MAXER_CREATE_TAILORED_JOB');
  return { message: 'Tailored resume draft created in Maxer (version ' + (result.tailoring?.version || 1) + '). Review it in Resumes.' };
}));
actionButtons.applied.addEventListener('click', () => void runAction(async () => {
  if (!confirm('Mark this job as applied in Maxer? This only updates your Maxer tracker; it does not submit the employer form.')) return { message: 'No changes made.' };
  const result = await sendBackgroundMessage('MAXER_MARK_JOB_APPLIED');
  return { message: result.existing ? 'Existing Maxer application updated to Applied.' : 'Application added to Maxer and marked Applied.' };
}));
actionButtons.crawl.addEventListener('click', () => void runAction(() => startCrawl('MAXER_START_CRAWL')));
actionButtons.resume.addEventListener('click', () => void runAction(() => startCrawl('MAXER_RESUME_CRAWL')));
actionButtons.refresh.addEventListener('click', () => void runAction(async () => {
  await refreshDashboard();
  return { message: 'Maxer activity refreshed.' };
}));

chrome.runtime.onMessage.addListener(message => {
  if (message?.type === 'MAXER_CRAWL_STATUS' && typeof message.message === 'string') {
    document.querySelector('#crawlStatus').textContent = message.message;
    if (message.message) void refreshDashboard().catch(() => {});
  }
});
