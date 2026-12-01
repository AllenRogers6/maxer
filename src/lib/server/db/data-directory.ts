import { homedir, platform } from 'node:os';
import { join, resolve } from 'node:path';

export function getDataDirectory(): string {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  if (configured) return resolve(configured);
  if (platform() === 'win32') return resolve(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Maxer');
  if (platform() === 'darwin') return resolve(homedir(), 'Library', 'Application Support', 'Maxer');
  return resolve(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
}
