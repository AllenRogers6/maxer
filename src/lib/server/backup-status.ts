import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { getDataDirectory } from './db/index.js';

export interface DatabaseBackupStatus {
  state: 'healthy' | 'warning' | 'inactive';
  detail: string;
  lastSuccessfulAt: string | null;
  fileName: string | null;
  sizeBytes: number | null;
}

const inactiveStatus: DatabaseBackupStatus = {
  state: 'inactive',
  detail: 'No successful encrypted database backup has been recorded by this Maxer installation.',
  lastSuccessfulAt: null,
  fileName: null,
  sizeBytes: null
};

export function getLatestDatabaseBackupStatus(): DatabaseBackupStatus {
  const metadataPath = join(getDataDirectory(), 'last-successful-backup.json');
  try {
    const info = lstatSync(metadataPath);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 16 * 1024) {
      return { ...inactiveStatus, state: 'warning', detail: 'The local backup record is not a valid regular file.' };
    }
    const value = JSON.parse(readFileSync(metadataPath, 'utf8')) as {
      version?: unknown;
      lastSuccessfulAt?: unknown;
      backupPath?: unknown;
      fileName?: unknown;
      sizeBytes?: unknown;
      includesKeySidecar?: unknown;
    };
    if (
      value.version !== 1 ||
      typeof value.lastSuccessfulAt !== 'string' ||
      !Number.isFinite(Date.parse(value.lastSuccessfulAt)) ||
      typeof value.backupPath !== 'string' ||
      typeof value.fileName !== 'string' ||
      typeof value.sizeBytes !== 'number' ||
      !Number.isSafeInteger(value.sizeBytes) ||
      value.sizeBytes < 1 ||
      typeof value.includesKeySidecar !== 'boolean'
    ) {
      return { ...inactiveStatus, state: 'warning', detail: 'The recorded backup metadata is incomplete or invalid.' };
    }

    const backupPath = value.backupPath;
    const backupName = basename(backupPath);
    if (!backupName || backupName !== value.fileName) {
      return {
        state: 'warning',
        detail: 'A backup was recorded, but its saved destination metadata is inconsistent.',
        lastSuccessfulAt: value.lastSuccessfulAt,
        fileName: value.fileName,
        sizeBytes: value.sizeBytes
      };
    }

    if (!existsSync(backupPath)) {
      return {
        state: 'warning',
        detail: 'The last backup succeeded, but its external file is no longer present at the recorded destination.',
        lastSuccessfulAt: value.lastSuccessfulAt,
        fileName: value.fileName,
        sizeBytes: value.sizeBytes
      };
    }

    const backupInfo = lstatSync(backupPath);
    if (!backupInfo.isFile() || backupInfo.isSymbolicLink() || backupInfo.size !== value.sizeBytes) {
      return {
        state: 'warning',
        detail: 'A backup was recorded, but the external file type or size no longer matches the recorded backup.',
        lastSuccessfulAt: value.lastSuccessfulAt,
        fileName: value.fileName,
        sizeBytes: value.sizeBytes
      };
    }

    if (value.includesKeySidecar) {
      const keyPath = backupPath + '.key.enc';
      let keyInfo;
      try {
        keyInfo = lstatSync(keyPath);
      } catch {
        return {
          state: 'warning',
          detail: 'The backup database is present, but its required OS-wrapped key sidecar is missing or unavailable.',
          lastSuccessfulAt: value.lastSuccessfulAt,
          fileName: value.fileName,
          sizeBytes: value.sizeBytes
        };
      }
      if (!keyInfo.isFile() || keyInfo.isSymbolicLink() || keyInfo.size === 0) {
        return {
          state: 'warning',
          detail: 'The backup database is present, but its required OS-wrapped key sidecar is not a non-empty regular file.',
          lastSuccessfulAt: value.lastSuccessfulAt,
          fileName: value.fileName,
          sizeBytes: value.sizeBytes
        };
      }
    }

    return {
      state: 'healthy',
      detail: 'The last encrypted backup succeeded and its external file is still present with the recorded size. Maxer does not continuously verify its contents or restorability.',
      lastSuccessfulAt: value.lastSuccessfulAt,
      fileName: value.fileName,
      sizeBytes: value.sizeBytes
    };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
      return inactiveStatus;
    }
    return {
      ...inactiveStatus,
      state: 'warning',
      detail: 'The latest backup record or its external destination could not be checked.'
    };
  }
}
