const baseUrlInput = document.querySelector('#baseUrl');
const tokenInput = document.querySelector('#token');
const statusNode = document.querySelector('#status');
const saveButton = document.querySelector('#save');

chrome.storage.local.get(['maxerBaseUrl', 'maxerImportToken'], (values) => {
  baseUrlInput.value = values.maxerBaseUrl || 'http://127.0.0.1:5173';
  tokenInput.value = values.maxerImportToken || '';
});

function extractPosting() {
  const candidates = [...document.querySelectorAll('script[type="application/ld+json"]')];
  const stack = [];
  for (const script of candidates) {
    try {
      const parsed = JSON.parse(script.textContent || 'null');
      stack.push(parsed);
    } catch {}
  }
  while (stack.length) {
    const value = stack.pop();
    if (Array.isArray(value)) { stack.push(...value); continue; }
    if (!value || typeof value !== 'object') continue;
    if (value['@graph']) stack.push(value['@graph']);
    const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
    if (types.some((type) => String(type).toLowerCase() === 'jobposting')) {
      const org = value.hiringOrganization;
      const location = value.jobLocation;
      const address = Array.isArray(location) ? location[0]?.address : location?.address;
      const locationText = address && typeof address === 'object'
        ? [address.addressLocality, address.addressRegion, address.addressCountry].filter(Boolean).join(', ')
        : '';
      return {
        url: location?.url || document.location.href,
        title: value.title || document.title,
        employerName: org?.name || document.querySelector('meta[property="og:site_name"]')?.content || 'Unknown employer',
        locationText,
        descriptionText: String(value.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 40000)
      };
    }
  }
  return {
    url: document.location.href,
    title: document.querySelector('meta[property="og:title"]')?.content || document.title,
    employerName: document.querySelector('meta[property="og:site_name"]')?.content || 'Unknown employer',
    locationText: '',
    descriptionText: document.querySelector('meta[name="description"]')?.content || ''
  };
}

saveButton.addEventListener('click', async () => {
  saveButton.disabled = true;
  statusNode.textContent = 'Reading active tab…';
  try {
    const base = new URL(baseUrlInput.value.trim());
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password) throw new Error('Use a valid Maxer HTTP(S) origin.');
    const token = tokenInput.value.trim();
    if (!token) throw new Error('Enter the server import token.');
    const originPattern = base.origin + '/*';
    const granted = await chrome.permissions.request({ origins: [originPattern] });
    if (!granted) throw new Error('Permission to contact this Maxer origin was not granted.');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS job page first.');
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPosting });
    if (!result?.title || !result?.url) throw new Error('No job title or posting URL was found.');
    const response = await fetch(new URL('/api/external/jobs/import', base), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify(result)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Maxer rejected the import (' + response.status + ').');
    chrome.storage.local.set({ maxerBaseUrl: base.origin, maxerImportToken: token });
    statusNode.textContent = 'Saved: ' + result.title;
  } catch (error) {
    statusNode.textContent = error instanceof Error ? error.message : 'Unable to save this job.';
  } finally {
    saveButton.disabled = false;
  }
});
