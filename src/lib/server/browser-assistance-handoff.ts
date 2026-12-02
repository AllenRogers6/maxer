// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { BrowserAssistanceError } from './browser-assistance-errors.js';
import { isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
import { classifyConfirmedProfileField } from './browser-assistance-profile.js';
import type { BrowserPage, BrowserProvider } from './browser-driver.js';

export interface BrowserHandoffField {
  index: number;
  tagName: string;
  type: string;
  id: string;
  name: string;
  autocomplete: string;
  label: string;
  value: string;
}

export interface BrowserHandoffState {
  url: string;
  scrollX: number;
  scrollY: number;
  fields: BrowserHandoffField[];
}

interface BrowserHandoffSession {
  details: { provider: BrowserProvider; host: string };
  page: BrowserPage;
}

const MAX_BROWSER_HANDOFF_FIELDS = 150;
const MAX_BROWSER_HANDOFF_BYTES = 256 * 1024;
const MAX_BROWSER_HANDOFF_FIELD_LENGTH = 8192;

export async function captureBrowserHandoffState(session: BrowserHandoffSession): Promise<BrowserHandoffState> {
  const url = await session.page.url();
  if (!isPermittedBrowserRequestUrl(url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The active employer page is outside the permitted host; its page state cannot be transferred.', 403);
  }
  const scroll = await session.page.locator('body').evaluate((element) => {
    const view = element.ownerDocument.defaultView;
    return {
      x: Math.max(0, Math.min(200_000, Math.round(view?.scrollX ?? 0))),
      y: Math.max(0, Math.min(200_000, Math.round(view?.scrollY ?? 0)))
    };
  });
  const controls = await session.page.locator('input, textarea, select').evaluateAll((elements) =>
    elements.slice(0, 150).flatMap((element, index) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const autocomplete = control.getAttribute('autocomplete') ?? '';
      const label = Array.from(control.labels ?? []).map((item) => item.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      const name = control.getAttribute('name') ?? '';
      const identity = [control.id, name, autocomplete, label, control.getAttribute('aria-label') ?? '', control.getAttribute('placeholder') ?? '']
        .join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._[\]-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const autocompleteTokens = autocomplete.toLowerCase().split(/\s+/);
      const excluded = /\b(work authorization|authorized to work|eligible to work|eligibility|work permit|sponsorship|visa|citizenship|immigration|race|ethnicity|gender|sex|pronoun|disability|veteran|military|date of birth|birth date|age|social security|ssn|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency|reference|current employer|previous employer|employer|company|organization|school|password|resume|cover letter|upload|legal|attestation|consent|privacy|demographic|accommodation|screening|question|preferred|desired|relocation|commute|work email|business email|employer email|work phone|office phone|alternate email|secondary email|alternate phone|secondary phone|street address|work location|manager|supervisor|recruiter|hiring manager|credit card|cc name|billing name|shipping name)\b/i.test(identity);
      const emailField = type === 'email' || autocompleteTokens.includes('email') || /\b(e mail|email)\b/i.test(identity);
      const phoneField = type === 'tel' || autocompleteTokens.includes('tel') || /\b(phone|telephone|mobile)\b/i.test(identity);
      const nameField = ['name', 'given-name', 'family-name'].some((token) => autocompleteTokens.includes(token)) ||
        /\b(full name|first name|given name|last name|family name|surname|applicant name|candidate name|name)\b/i.test(identity);
      const locationField = ['address-level2', 'address-level1', 'postal-code', 'country-name'].some((token) => autocompleteTokens.includes(token)) ||
        /\b(city|town|state|province|postal code|zip|country|current location)\b/i.test(identity);
      const countrySelect = tagName === 'select' &&
        (autocompleteTokens.includes('country-name') || /\bcountry\b/i.test(identity));
      if (excluded || control.disabled || control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' || control.value.length > 8192 ||
          (control instanceof HTMLInputElement && control.readOnly) ||
          (control instanceof HTMLSelectElement && control.multiple) ||
          autocompleteTokens.includes('off') ||
          !(emailField || phoneField || nameField || locationField) ||
          (tagName === 'select' && !countrySelect) ||
          (tagName === 'input' && !['text', 'email', 'tel'].includes(type)) ||
          !['input', 'select'].includes(tagName)) return [];
      return [{
        index,
        tagName,
        type,
        id: control.id,
        name,
        autocomplete,
        label,
        value: control.value
      }];
    })
  ) as BrowserHandoffField[];
  const state: BrowserHandoffState = {
    url,
    scrollX: scroll.x,
    scrollY: scroll.y,
    fields: controls.filter((field) => {
      const profileField = classifyConfirmedProfileField({
        tagName: field.tagName, type: field.type, id: field.id, name: field.name,
        autocomplete: field.autocomplete, label: field.label
      });
      return profileField !== null && profileField !== 'applicationSource' && field.value.length <= MAX_BROWSER_HANDOFF_FIELD_LENGTH;
    }).slice(0, MAX_BROWSER_HANDOFF_FIELDS)
  };
  while (state.fields.length && Buffer.byteLength(JSON.stringify(state), 'utf8') > MAX_BROWSER_HANDOFF_BYTES) {
    state.fields.pop();
  }
  return state;
}

export async function restoreBrowserHandoffState(session: BrowserHandoffSession, state: BrowserHandoffState): Promise<number> {
  if (!isPermittedBrowserRequestUrl(state.url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The saved employer page URL is outside the permitted host.', 403);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));
  const controls = session.page.locator('input, textarea, select');
  const count = await controls.count();
  let restored = 0;
  for (const field of state.fields) {
    if (field.index >= count) continue;
    const locator = controls.nth(field.index);
    try {
      const identity = await locator.evaluate((element) => {
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const tagName = control.tagName.toLowerCase();
        const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
        const autocomplete = control.getAttribute('autocomplete') ?? '';
        const label = Array.from(control.labels ?? []).map((item) => item.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        return {
          tagName,
          type,
          id: control.id,
          name: control.getAttribute('name') ?? '',
          autocomplete,
          label,
          disabled: control.disabled
        };
      });
      if (identity.disabled || identity.tagName !== field.tagName || identity.type !== field.type ||
          identity.id !== field.id || identity.name !== field.name || identity.autocomplete !== field.autocomplete ||
          (field.label && identity.label !== field.label) ||
          classifyConfirmedProfileField(identity) === null) continue;

      if (field.tagName === 'select') {
        const selected = await locator.inputValue();
        if (selected.trim() || !field.value) continue;
        await locator.selectOption(field.value);
        restored += 1;
        continue;
      }
      if (!field.value || (await locator.inputValue()).trim()) continue;
      await locator.fill(field.value);
      restored += 1;
    } catch {
      continue;
    }
  }
  await session.page.scrollTo(state.scrollX, state.scrollY).catch(() => undefined);
  return restored;
}

