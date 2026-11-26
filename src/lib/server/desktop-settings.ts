import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, closeSync, writeFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { getDataDirectory } from './db/index.js';

export interface DesktopSettings {
  autoUpdatesEnabled: boolean;
}

const defaults: DesktopSettings = { autoUpdatesEnabled: false };

function settingsPath(): string {
  return join(getDataDirectory(), 'desktop-settings.json');
}

export function getDesktopSettings(): DesktopSettings {
  const path = settingsPath();
  try {
    const value = JSON.parse(readFileSync(path, 'utf8')) as Partial<DesktopSettings>;
    return { autoUpdatesEnabled: value.autoUpdatesEnabled === true };
  } catch {
    return { ...defaults };
  }
}

export function updateDesktopSettings(patch: Partial<DesktopSettings>): DesktopSettings {
  const directory = getDataDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch {}
  const next = { ...getDesktopSettings(), ...patch };
  const target = settingsPath();
  const temporary = target + '.' + randomUUID() + '.tmp';
  const descriptor = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(descriptor, JSON.stringify(next) + '\n', 'utf8');
  } finally { closeSync(descriptor); }
  try {
    renameSync(temporary, target);
    try { chmodSync(target, 0o600); } catch {}
  } catch (error) {
    try { unlinkSync(temporary); } catch {}
    throw error;
  }
  return next;
}

export function automaticUpdatesAvailability(): { supported: boolean; reason: string } {
  if (process.platform === 'linux') {
    return { supported: false, reason: 'Linux updates are delivered by the package manager used to install Maxer.' };
  }
  const feed = process.env.MAXER_UPDATE_FEED_URL?.trim();
  if (!feed) {
    return { supported: false, reason: 'The desktop build has no update feed configured by its distributor.' };
  }
  try {
    const url = new URL(feed);
    if (url.protocol !== 'https:') {
      return { supported: false, reason: 'The desktop update feed must use HTTPS.' };
    }
  } catch {
    return { supported: false, reason: 'The configured desktop update feed URL is invalid.' };
  }
  return { supported: true, reason: 'The packaged desktop updater can check the configured HTTPS update feed.' };
}
