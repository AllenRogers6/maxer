const baseUrlInput = document.querySelector('#baseUrl');
const tokenInput = document.querySelector('#token');
const statusNode = document.querySelector('#status');
const saveButton = document.querySelector('#save');

chrome.storage.local.get(['maxerBaseUrl', 'maxerImportToken'], (values) => {
  baseUrlInput.value = values.maxerBaseUrl || 'http://127.0.0.1:5173';
  tokenInput.value = values.maxerImportToken || '';
});

function extractPostings() {
  const clean = (value, limit = 40000) => String(value || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
  const asArray = (value) => Array.isArray(value) ? value : value ? [value] : [];
  const resolveUrl = (value) => {
    try {
      const url = new URL(value || location.href, location.href);
      return url.protocol === 'https:' ? url.href : '';
    } catch { return ''; }
  };
  const postingFromJsonLd = (value, output) => {
    if (Array.isArray(value)) { for (const item of value) postingFromJsonLd(item, output); return; }
    if (!value || typeof value !== 'object') return;
    if (value['@graph']) postingFromJsonLd(value['@graph'], output);
    const types = asArray(value['@type']).map((type) => String(type).toLowerCase());
    if (!types.includes('jobposting')) return;
    const organization = value.hiringOrganization;
    const location = asArray(value.jobLocation)[0] || value.jobLocation;
    const address = location?.address || {};
    const jobUrl = resolveUrl(value.url || value.mainEntityOfPage?.['@id'] || location?.url);
    if (!jobUrl || !value.title) return;
    output.push({
      url: jobUrl,
      title: clean(value.title, 500),
      employerName: clean(typeof organization === 'string' ? organization : organization?.name || document.querySelector('meta[property="og:site_name"]')?.content || 'Unknown employer', 200),
      locationText: clean([address.addressLocality, address.addressRegion, address.addressCountry].filter(Boolean).join(', '), 500),
      descriptionText: clean(value.description)
    });
  };

  const jobs = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { postingFromJsonLd(JSON.parse(script.textContent || 'null'), jobs); } catch {}
  }

  const propertyValue = (root, name) => {
    const node = root.querySelector('[itemprop~="' + name + '"]');
    if (!node) return '';
    return node.getAttribute('content') || node.getAttribute('datetime') || node.getAttribute('href') || node.textContent || '';
  };
  for (const root of document.querySelectorAll('[itemscope][itemtype*="JobPosting" i]')) {
    const title = propertyValue(root, 'title');
    const url = resolveUrl(propertyValue(root, 'url') || root.getAttribute('itemid'));
    if (!title || !url) continue;
    const organization = root.querySelector('[itemprop~="hiringOrganization"]');
    const location = root.querySelector('[itemprop~="jobLocation"]');
    const address = location?.querySelector('[itemprop~="address"]') || location;
    jobs.push({
      url,
      title: clean(title, 500),
      employerName: clean(propertyValue(organization || root, 'name') || document.querySelector('meta[property="og:site_name"]')?.content || 'Unknown employer', 200),
      locationText: clean([
        propertyValue(address || root, 'addressLocality'),
        propertyValue(address || root, 'addressRegion'),
        propertyValue(address || root, 'addressCountry')
      ].filter(Boolean).join(', '), 500),
      descriptionText: clean(propertyValue(root, 'description'))
    });
  }

  const unique = new Map();
  for (const job of jobs) {
    const key = job.url.toLowerCase();
    if (!unique.has(key) && job.title) unique.set(key, job);
  }
  if (!unique.size) {
    const title = document.querySelector('meta[property="og:title"]')?.content || document.title;
    const description = document.querySelector('meta[name="description"]')?.content || '';
    const url = resolveUrl(document.querySelector('link[rel="canonical"]')?.href || location.href);
    if (title && url) unique.set(url.toLowerCase(), {
      url,
      title: clean(title, 500),
      employerName: clean(document.querySelector('meta[property="og:site_name"]')?.content || location.hostname, 200),
      locationText: '',
      descriptionText: clean(description)
    });
  }
  return [...unique.values()].slice(0, 50);
}

saveButton.addEventListener('click', async () => {
  saveButton.disabled = true;
  statusNode.textContent = 'Reading rendered page…';
  try {
    const base = new URL(baseUrlInput.value.trim());
    const localHttp = base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
    if (base.protocol !== 'https:' && !localHttp || base.username || base.password || base.search || base.hash) {
      throw new Error('Use HTTPS for remote Maxer servers; HTTP is allowed only for localhost.');
    }
    const token = tokenInput.value.trim();
    if (!token) throw new Error('Enter the server import token.');
    const granted = await chrome.permissions.request({ origins: [base.origin + '/*'] });
    if (!granted) throw new Error('Permission to contact this Maxer origin was not granted.');
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !/^https:\/\//i.test(tab.url)) throw new Error('Open a public HTTPS job page first.');
    const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: extractPostings });
    if (!Array.isArray(result) || !result.length) throw new Error('No job posting metadata was found on this page.');
    const response = await fetch(new URL('/api/external/jobs/import/bulk', base), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
      body: JSON.stringify({ jobs: result })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || 'Maxer rejected the import (' + response.status + ').');
    chrome.storage.local.set({ maxerBaseUrl: base.origin, maxerImportToken: token });
    statusNode.textContent = 'Saved ' + (payload.imported ?? 0) + ' of ' + result.length + ' jobs.';
  } catch (error) {
    statusNode.textContent = error instanceof Error ? error.message : 'Unable to save jobs.';
  } finally {
    saveButton.disabled = false;
  }
});
