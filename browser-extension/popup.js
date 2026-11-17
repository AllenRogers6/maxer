const baseUrlInput = document.querySelector('#baseUrl');
const tokenInput = document.querySelector('#token');
const statusNode = document.querySelector('#status');
const saveButton = document.querySelector('#save');
const resumeButton = document.querySelector('#resume');

chrome.storage.local.get(['maxerBaseUrl', 'maxerImportToken', 'maxerCareerCrawlState'], (values) => {
  baseUrlInput.value = values.maxerBaseUrl || 'http://127.0.0.1:5173';
  tokenInput.value = values.maxerImportToken || '';
  const state = values.maxerCareerCrawlState;
  if (state) statusNode.textContent = state.message || ('Crawl: ' + state.status + ', ' + state.pagesCrawled + ' pages, ' + state.importedCount + ' jobs imported.');
});

function setBusy(busy) {
  saveButton.disabled = busy;
  resumeButton.disabled = busy;
}

async function sendCrawlMessage(type) {
  const base = new URL(baseUrlInput.value.trim());
  const localHttp = base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
  if ((base.protocol !== 'https:' && !localHttp) || base.username || base.password || base.search || base.hash) {
    throw new Error('Use HTTPS for remote Maxer servers; HTTP is allowed only for localhost.');
  }
  const token = tokenInput.value.trim();
  if (!token) throw new Error('Enter the server import token.');
  const granted = await chrome.permissions.request({ origins: [base.origin + '/*'] });
  if (!granted) throw new Error('Permission to contact this Maxer origin was not granted.');
  chrome.storage.local.set({ maxerBaseUrl: base.origin, maxerImportToken: token });
  let tabId;
  if (type === 'MAXER_START_CRAWL') {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS career page first.');
    tabId = tab.id;
  }
  const response = await chrome.runtime.sendMessage({ type, tabId });
  if (!response?.ok) throw new Error(response?.error || 'Unable to start the career-page crawl.');
  statusNode.textContent = response.message || 'Career-page crawl started.';
}

async function run(type) {
  setBusy(true);
  try {
    await sendCrawlMessage(type);
  } catch (error) {
    statusNode.textContent = error instanceof Error ? error.message : 'Unable to start the crawl.';
  } finally {
    setBusy(false);
  }
}

saveButton.addEventListener('click', () => void run('MAXER_START_CRAWL'));
resumeButton.addEventListener('click', () => void run('MAXER_RESUME_CRAWL'));

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'MAXER_CRAWL_STATUS' && typeof message.message === 'string') {
    statusNode.textContent = message.message;
  }
});
