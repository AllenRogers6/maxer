import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Maxer browser extension', () => {
  it('uses a valid Manifest V3 definition', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'browser-extension/manifest.json'), 'utf8')) as {
      manifest_version: number;
      permissions: string[];
      optional_host_permissions: string[];
      background: { service_worker: string };
    };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toContain('activeTab');
    expect(manifest.permissions).toContain('scripting');
    expect(manifest.background?.service_worker).toBe('background.js');
    const background = readFileSync(join(process.cwd(), 'browser-extension/background.js'), 'utf8');
    expect(background).toContain('awaitingNavigation');
    expect(background).toContain('clickPublicJobLoadMore');
    expect(background).toContain('MAXER_SAVE_CURRENT_JOB');
    expect(background).toContain('MAXER_AUTOFILL_PAGE');
    expect(background).toContain('/api/extension/jobs/import/bulk');
    expect(background).toContain('fillBlankFormFields');
    expect(background).toContain("targetAddressSpace: 'loopback'");
    expect(background).toContain("credentials: 'omit'");
    expect(background).toContain('await processCurrentPage(tabId);');
    expect(background).toContain('await scanAndContinue(tabId);');
    expect(background).toContain("if (typeof value !== 'string' || !value.trim()) return '';");
    expect(background).toContain('async function scanAndContinue(tabId)');
    expect(background).toContain('if (result?.nextUrl) await chrome.tabs.update(tabId, { url: result.nextUrl });');
    expect(background).toContain("message: 'Scanned page '");
    expect(background).toContain('stableReadings < 2');
    expect(background).toContain('job-details?');
    expect(background).toContain('function isSafeCrawlJobUrl(value)');
    expect(background).toContain("parsed.protocol === 'https:' && !parsed.username && !parsed.password");
    expect(background).toContain('if (url.origin !== origin || /login|logout|signin|signout|register|apply/i.test(url.pathname)) continue;');
    expect(manifest.optional_host_permissions).toContain('https://*/*');
    const popup = readFileSync(join(process.cwd(), 'browser-extension/popup.html'), 'utf8');
    expect(popup).toContain('Save current job');
    expect(popup).toContain('Fill blank fields');
    expect(popup).toContain('Create tailored resume');
    expect(popup).toContain('Mark as applied');
    const popupScript = readFileSync(join(process.cwd(), 'browser-extension/popup.js'), 'utf8');
    expect(popupScript).not.toContain('hasLoopbackAccess');
    expect(popupScript).toContain("chrome.permissions.contains({ origins: [base.origin + '/*'] })");
    expect(popupScript).toContain('await connect();');
    expect(popupScript).toContain("targetAddressSpace: 'loopback'");
  });

  it('passes the Node JavaScript parser', () => {
    for (const file of ['popup.js', 'background.js']) {
      expect(() => execFileSync(process.execPath, [
        '--check', join(process.cwd(), 'browser-extension', file)
      ], { stdio: 'pipe' })).not.toThrow();
    }
  });
});
