import type { Page } from 'playwright';

interface BrowserPageHelpers {
  isVisible(element: Element, minWidth?: number, minHeight?: number): boolean;
  hasApplicationForm(): boolean;
  textSnapshot(limit: number): string;
}

declare global {
  interface Window {
    __maxerBrowserPageHelpers?: BrowserPageHelpers;
  }
}

function installPageHelpers(): void {
  if (window.__maxerBrowserPageHelpers) return;
  const isVisible = (element: Element, minWidth = 0, minHeight = 0): boolean => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return rect.width >= minWidth && rect.height >= minHeight &&
      element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
      style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
      !element.closest('[aria-hidden="true"]');
  };
  const hasApplicationForm = (): boolean => Array.from(document.querySelectorAll('form')).some((form) =>
    Array.from(form.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="combobox"]'
    )).filter((element) => isVisible(element)).length >= 2
  );
  const helpers = Object.freeze({
    isVisible,
    hasApplicationForm,
    textSnapshot: (limit: number) => (document.body?.innerText ?? '').slice(0, Math.max(0, Math.min(20_000, limit)))
  });
  Object.defineProperty(window, '__maxerBrowserPageHelpers', {
    value: helpers,
    configurable: false,
    enumerable: false,
    writable: false
  });
}

export async function installBrowserPageHelpers(page: Page): Promise<void> {
  await page.addInitScript(installPageHelpers);
  await page.evaluate(installPageHelpers);
}
