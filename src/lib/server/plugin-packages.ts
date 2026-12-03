import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { z } from 'zod';
import { getDataDirectory } from './db/index.js';
import type { PluginPermission } from '#lib/plugins/types.js';
import { pluginPermissionsSchema, pluginRulesSchema } from '#lib/plugins/validation.js';

const MAX_ARCHIVE_BYTES = 4 * 1024 * 1024;
const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const MAX_ASSET_BYTES = 512 * 1024;
const MAX_ASSET_TOTAL_BYTES = 2 * 1024 * 1024;
const MAX_FILE_COUNT = 64;
const MAX_MANIFEST_BYTES = 32 * 1024;
const MAX_SOURCE_BYTES = 32 * 1024;
const CURRENT_MAXER_VERSION = '0.1.0';
const EMPTY_RULES = { matchTerms: [], excludeTerms: [], scoreAdjustment: 0, badge: '', categorySlugs: [] };

const versionSchema = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const manifestSchema = z.object({
  manifestVersion: z.literal(1),
  id: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/).optional(),
  name: z.string().trim().min(1).max(80),
  version: versionSchema,
  author: z.string().trim().max(100).optional(),
  description: z.string().trim().max(500),
  entryPoint: z.literal('plugin.js'),
  homepage: z.string().max(2048).url().refine((value) => new URL(value).protocol === 'https:').optional(),
  repository: z.string().max(2048).url().refine((value) => new URL(value).protocol === 'https:').optional(),
  compatibility: z.object({
    maxerApiVersion: z.number().int().min(1).max(1000).optional(),
    minVersion: versionSchema.optional(),
    maxVersion: versionSchema.optional()
  }).strict().optional(),
  permissions: pluginPermissionsSchema.default([]),
  rules: pluginRulesSchema.default(EMPTY_RULES)
}).strict();

export type PluginPackageManifest = z.infer<typeof manifestSchema>;
const inspectionTickets = new Map<string, { ownerId: string; sha256: string; expiresAt: number }>();

export function createPluginPackageInspectionTicket(ownerId: string | number, sha256: string): string {
  const now = Date.now();
  for (const [token, ticket] of inspectionTickets) {
    if (ticket.expiresAt <= now) inspectionTickets.delete(token);
  }
  while (inspectionTickets.size >= 100) {
    const oldest = inspectionTickets.keys().next().value;
    if (!oldest) break;
    inspectionTickets.delete(oldest);
  }
  const token = randomUUID();
  inspectionTickets.set(token, { ownerId: String(ownerId), sha256, expiresAt: now + 5 * 60_000 });
  return token;
}

export function consumePluginPackageInspectionTicket(
  token: string,
  ownerId: string | number,
  sha256: string
): boolean {
  const ticket = inspectionTickets.get(token);
  inspectionTickets.delete(token);
  return Boolean(ticket && ticket.expiresAt > Date.now() &&
    ticket.ownerId === String(ownerId) && ticket.sha256 === sha256);
}

export interface InspectedPluginPackage {
  manifest: PluginPackageManifest;
  sourceCode: string;
  assets: Map<string, Buffer>;
  assetNames: string[];
  sha256: string;
  compatibility: { compatible: boolean; message: string };
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  crcTable[n] = value >>> 0;
}

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    const tableValue = crcTable[(crc ^ byte) & 0xff];
    if (tableValue === undefined) throw new Error('The ZIP checksum table is incomplete.');
    crc = tableValue ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function compareVersions(left: string, right: string): number {
  const a = left.split('.').map(Number);
  const b = right.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) {
    const leftPart = a[index] ?? 0;
    const rightPart = b[index] ?? 0;
    if (leftPart !== rightPart) return leftPart < rightPart ? -1 : 1;
  }
  return 0;
}

function checkCompatibility(manifest: PluginPackageManifest): { compatible: boolean; message: string } {
  const compatibility = manifest.compatibility ?? { maxerApiVersion: 1 as const };
  if (compatibility.maxerApiVersion !== undefined && compatibility.maxerApiVersion !== 1) {
    return { compatible: false, message: 'This plugin requires an unsupported Maxer plugin API version.' };
  }
  if (compatibility.minVersion && compareVersions(CURRENT_MAXER_VERSION, compatibility.minVersion) < 0) {
    return { compatible: false, message: 'This plugin requires Maxer ' + compatibility.minVersion + ' or newer.' };
  }
  if (compatibility.maxVersion && compareVersions(CURRENT_MAXER_VERSION, compatibility.maxVersion) > 0) {
    return { compatible: false, message: 'This plugin supports Maxer only through version ' + compatibility.maxVersion + '.' };
  }
  if (compatibility.minVersion && compatibility.maxVersion && compareVersions(compatibility.minVersion, compatibility.maxVersion) > 0) {
    return { compatible: false, message: 'The plugin manifest has an invalid compatibility range.' };
  }
  return { compatible: true, message: 'Compatible with Maxer ' + CURRENT_MAXER_VERSION + ' and plugin API v1.' };
}

function decodeZipName(value: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(value);
  } catch {
    throw new Error('The plugin package contains an invalid UTF-8 file path.');
  }
}

function validatePackagePath(name: string, directory = false): string {
  if (!name || name.length > 180 || !/^[A-Za-z0-9._/-]+$/.test(name) || name.includes('\\') || name.startsWith('/') || /^[A-Za-z]:/.test(name) || name.includes('//')) {
    throw new Error('The plugin package contains an unsafe file path.');
  }
  const clean = directory && name.endsWith('/') ? name.slice(0, -1) : name;
  const segments = clean.split('/');
  if (!clean || segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.startsWith('.'))) {
    throw new Error('The plugin package contains an unsafe file path.');
  }
  if (clean !== 'manifest.json' && clean !== 'plugin.js' && !(directory && clean === 'assets') && !clean.startsWith('assets/')) {
    throw new Error('Plugin packages may contain only manifest.json, plugin.js, and assets/.');
  }
  if (!directory && clean.startsWith('assets/') && !/\.(?:css|gif|ico|jpe?g|otf|png|svg|ttf|webp|woff2?)$/i.test(clean)) {
    throw new Error('Plugin assets must be styles, images, or font files.');
  }
  return clean;
}

function readZipEntries(archive: Buffer): Map<string, Buffer> {
  if (archive.length < 22 || archive.length > MAX_ARCHIVE_BYTES) throw new Error('Plugin packages must be between 22 bytes and 4 MB.');
  const minimum = Math.max(0, archive.length - 65557);
  let eocd = -1;
  for (let offset = archive.length - 22; offset >= minimum; offset -= 1) {
    if (archive.readUInt32LE(offset) === 0x06054b50) {
      const commentLength = archive.readUInt16LE(offset + 20);
      if (offset + 22 + commentLength === archive.length) { eocd = offset; break; }
    }
  }
  if (eocd < 0) throw new Error('The selected file is not a supported ZIP-based .maxer-plugin package.');
  const disk = archive.readUInt16LE(eocd + 4);
  const centralDisk = archive.readUInt16LE(eocd + 6);
  const diskEntries = archive.readUInt16LE(eocd + 8);
  const entryCount = archive.readUInt16LE(eocd + 10);
  const centralSize = archive.readUInt32LE(eocd + 12);
  const centralOffset = archive.readUInt32LE(eocd + 16);
  if (disk !== 0 || centralDisk !== 0 || diskEntries !== entryCount || entryCount > MAX_FILE_COUNT || entryCount === 0 ||
      centralOffset + centralSize > eocd || centralOffset + centralSize !== eocd) {
    throw new Error('The plugin package has an unsupported or invalid ZIP directory.');
  }

  const files = new Map<string, Buffer>();
  const seenPaths = new Set<string>();
  const seenLocalOffsets = new Set<number>();
  const localRanges: Array<{ start: number; end: number }> = [];
  let cursor = centralOffset;
  let totalBytes = 0;
  let assetBytes = 0;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > centralOffset + centralSize || archive.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('The plugin package ZIP directory is malformed.');
    }
    const madeBy = archive.readUInt16LE(cursor + 4) >>> 8;
    const flags = archive.readUInt16LE(cursor + 8);
    const method = archive.readUInt16LE(cursor + 10);
    const expectedCrc = archive.readUInt32LE(cursor + 16);
    const compressedSize = archive.readUInt32LE(cursor + 20);
    const uncompressedSize = archive.readUInt32LE(cursor + 24);
    const nameLength = archive.readUInt16LE(cursor + 28);
    const extraLength = archive.readUInt16LE(cursor + 30);
    const commentLength = archive.readUInt16LE(cursor + 32);
    const startDisk = archive.readUInt16LE(cursor + 34);
    const externalAttributes = archive.readUInt32LE(cursor + 38);
    const localOffset = archive.readUInt32LE(cursor + 42);
    const recordEnd = cursor + 46 + nameLength + extraLength + commentLength;
    if (recordEnd > centralOffset + centralSize || startDisk !== 0 || compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff || localOffset === 0xffffffff || (flags & ~0x800) !== 0 ||
        (method !== 0 && method !== 8)) {
      throw new Error('The plugin package uses unsupported ZIP features.');
    }
    const name = decodeZipName(archive.subarray(cursor + 46, cursor + 46 + nameLength));
    const unixMode = madeBy === 3 ? (externalAttributes >>> 16) & 0xffff : 0;
    const fileType = unixMode & 0xf000;
    if (fileType === 0xa000 || (fileType !== 0 && fileType !== 0x8000 && fileType !== 0x4000)) {
      throw new Error('Plugin packages cannot contain symbolic links or special files.');
    }
    const isDirectory = name.endsWith('/') || fileType === 0x4000;
    const safeName = validatePackagePath(name, isDirectory);
    const pathKey = safeName.toLowerCase();
    if (seenPaths.has(pathKey)) throw new Error('The plugin package contains duplicate file paths.');
    seenPaths.add(pathKey);
    if (uncompressedSize > MAX_TOTAL_BYTES || (isDirectory && (compressedSize !== 0 || uncompressedSize !== 0))) {
      throw new Error('The plugin package contains an oversized or invalid file.');
    }
    if (!isDirectory) {
      totalBytes += uncompressedSize;
      if (totalBytes > MAX_TOTAL_BYTES) throw new Error('The plugin package expands beyond the 4 MB limit.');
      if (safeName.startsWith('assets/')) {
        assetBytes += uncompressedSize;
        if (uncompressedSize > MAX_ASSET_BYTES || assetBytes > MAX_ASSET_TOTAL_BYTES) {
          throw new Error('Plugin assets exceed the supported size limits.');
        }
      } else if (safeName === 'manifest.json' && uncompressedSize > MAX_MANIFEST_BYTES) {
        throw new Error('The plugin manifest is too large.');
      } else if (safeName === 'plugin.js' && uncompressedSize > MAX_SOURCE_BYTES) {
        throw new Error('Plugin JavaScript must be 32 KB or smaller.');
      }
      if (seenLocalOffsets.has(localOffset) || localOffset + 30 > centralOffset || archive.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new Error('The plugin package contains an invalid local ZIP record.');
      }
      seenLocalOffsets.add(localOffset);
      const localFlags = archive.readUInt16LE(localOffset + 6);
      const localMethod = archive.readUInt16LE(localOffset + 8);
      const localCrc = archive.readUInt32LE(localOffset + 14);
      const localCompressedSize = archive.readUInt32LE(localOffset + 18);
      const localUncompressedSize = archive.readUInt32LE(localOffset + 22);
      const localNameLength = archive.readUInt16LE(localOffset + 26);
      const localExtraLength = archive.readUInt16LE(localOffset + 28);
      if (localFlags !== flags || localMethod !== method || localCrc !== expectedCrc ||
          localCompressedSize !== compressedSize || localUncompressedSize !== uncompressedSize ||
          localOffset + 30 + localNameLength + localExtraLength > centralOffset) {
        throw new Error('The plugin package contains inconsistent local ZIP headers.');
      }
      const localName = decodeZipName(archive.subarray(localOffset + 30, localOffset + 30 + localNameLength));
      const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
      const dataEnd = dataOffset + compressedSize;
      if (localName !== name || dataOffset > centralOffset || dataEnd > centralOffset ||
          localRanges.some((range) => localOffset < range.end && dataEnd > range.start)) {
        throw new Error('The plugin package contains inconsistent or overlapping ZIP records.');
      }
      localRanges.push({ start: localOffset, end: dataEnd });
      const compressed = archive.subarray(dataOffset, dataEnd);
      let contents: Buffer;
      try {
        contents = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: Math.max(1, uncompressedSize) });
      } catch {
        throw new Error('A plugin package file could not be safely decompressed.');
      }
      if (contents.length !== uncompressedSize || crc32(contents) !== expectedCrc) {
        throw new Error('A plugin package file failed its integrity check.');
      }
      files.set(safeName, contents);
    }
    cursor = recordEnd;
  }
  if (cursor !== centralOffset + centralSize || !files.has('manifest.json') || !files.has('plugin.js')) {
    throw new Error('Plugin packages must contain manifest.json and plugin.js at the package root.');
  }
  return files;
}

function normalizeManifest(value: unknown): PluginPackageManifest {
  const parsed = manifestSchema.safeParse(value);
  if (!parsed.success) throw new Error('The plugin manifest is invalid or uses unsupported fields.');
  if (parsed.data.compatibility?.minVersion && parsed.data.compatibility?.maxVersion &&
      compareVersions(parsed.data.compatibility.minVersion, parsed.data.compatibility.maxVersion) > 0) {
    throw new Error('The plugin manifest has an invalid compatibility range.');
  }
  return {
    ...parsed.data,
    compatibility: {
      ...parsed.data.compatibility,
      maxerApiVersion: parsed.data.compatibility?.maxerApiVersion ?? 1
    },
    permissions: parsed.data.permissions ?? [],
    rules: parsed.data.rules ?? EMPTY_RULES
  };
}

export function inspectPluginPackage(archive: Buffer): InspectedPluginPackage {
  const files = readZipEntries(archive);
  const manifestBytes = files.get('manifest.json');
  if (!manifestBytes) throw new Error('The plugin package is missing its manifest.');
  let manifestValue: unknown;
  try {
    const manifestText = new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes);
    manifestValue = JSON.parse(manifestText);
  } catch {
    throw new Error('The plugin manifest must contain valid UTF-8 JSON.');
  }
  const manifest = normalizeManifest(manifestValue);
  if (manifest.entryPoint !== 'plugin.js') throw new Error('The plugin entry point must be plugin.js at the package root.');
  const sourceBytes = files.get(manifest.entryPoint);
  if (!sourceBytes) throw new Error('The plugin package is missing its JavaScript entry point.');
  if (sourceBytes.length > MAX_SOURCE_BYTES) throw new Error('Plugin JavaScript must be 32 KB or smaller.');
  let sourceCode: string;
  try {
    sourceCode = new TextDecoder('utf-8', { fatal: true }).decode(sourceBytes);
  } catch {
    throw new Error('The plugin entry point must be valid UTF-8 JavaScript.');
  }
  const assets = new Map([...files.entries()].filter(([name]) => name.startsWith('assets/')));
  return {
    manifest,
    sourceCode,
    assets,
    assetNames: [...assets.keys()].toSorted(),
    sha256: createHash('sha256').update(archive).digest('hex'),
    compatibility: checkCompatibility(manifest)
  };
}

function validateAssetName(name: string): string {
  const safe = validatePackagePath(name);
  if (!safe.startsWith('assets/')) throw new Error('Plugin assets must be stored under assets/.');
  return safe;
}

export function createPluginPackage(input: {
  manifest: PluginPackageManifest;
  sourceCode: string;
  assets?: Map<string, Buffer>;
}): Buffer {
  const manifest = normalizeManifest(input.manifest);
  const source = Buffer.from(input.sourceCode, 'utf8');
  if (source.length > MAX_SOURCE_BYTES) throw new Error('Plugin JavaScript must be 32 KB or smaller.');
  const files = new Map<string, Buffer>([
    ['manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n')],
    ['plugin.js', source]
  ]);
  let totalAssetBytes = 0;
  for (const [rawName, value] of input.assets ?? []) {
    const name = validateAssetName(rawName);
    const bytes = Buffer.from(value);
    totalAssetBytes += bytes.length;
    if (bytes.length > MAX_ASSET_BYTES || totalAssetBytes > MAX_ASSET_TOTAL_BYTES) {
      throw new Error('Plugin assets exceed the supported size limits.');
    }
    if (files.has(name)) throw new Error('The plugin package contains duplicate file paths.');
    files.set(name, bytes);
  }
  if (files.size > MAX_FILE_COUNT) throw new Error('A plugin package may contain up to 64 files.');
  return writeZipEntries(files);
}

function writeZipEntries(files: Map<string, Buffer>): Buffer {
  const localRecords: Buffer[] = [];
  const centralRecords: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const filename = Buffer.from(name, 'utf8');
    const compressed = deflateRawSync(data, { level: 6 });
    const checksum = crc32(data);
    const local = Buffer.alloc(30 + filename.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(filename.length, 26);
    filename.copy(local, 30);
    localRecords.push(local, compressed);

    const central = Buffer.alloc(46 + filename.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE(0x81a40000, 38);
    central.writeUInt32LE(offset, 42);
    filename.copy(central, 46);
    centralRecords.push(central);
    offset += local.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralRecords);
  const localData = Buffer.concat(localRecords);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.size, 8);
  end.writeUInt16LE(files.size, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localData.length, 16);
  return Buffer.concat([localData, centralDirectory, end]);
}

function pluginRoot(pluginId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(pluginId)) throw new Error('Invalid plugin identifier.');
  return resolve(getDataDirectory(), 'plugins', pluginId);
}

function writePrivateFile(path: string, contents: Buffer): void {
  writeFileSync(path, contents, { mode: 0o600, flag: 'wx' });
  try { chmodSync(path, 0o600); } catch { /* Windows does not support POSIX file modes. */ }
}

function isRealDirectory(path: string): boolean {
  try {
    const info = lstatSync(path);
    return info.isDirectory() && !info.isSymbolicLink();
  } catch {
    return false;
  }
}

function writePluginDirectory(
  root: string,
  manifest: PluginPackageManifest,
  sourceCode: string,
  assets: Map<string, Buffer>,
  replace: boolean
): void {
  const parent = resolve(getDataDirectory(), 'plugins');
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  try { chmodSync(parent, 0o700); } catch { /* Windows does not support POSIX directory modes. */ }
  if (!replace && lstatSafe(root)) throw new Error('A package is already installed for this plugin.');

  const temporary = mkdtempSync(join(parent, '.plugin-' + randomUUID()));
  let backup = '';
  try {
    writePrivateFile(join(temporary, 'manifest.json'), Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
    writePrivateFile(join(temporary, 'plugin.js'), Buffer.from(sourceCode, 'utf8'));
    for (const [name, contents] of assets) {
      const safeName = validateAssetName(name);
      const destination = resolve(temporary, ...safeName.split('/'));
      const relativePath = relative(temporary, destination);
      if (relativePath.startsWith('..' + sep) || relativePath === '..') throw new Error('Invalid plugin asset path.');
      mkdirSync(resolve(destination, '..'), { recursive: true, mode: 0o700 });
      writePrivateFile(destination, contents);
    }

    if (replace) {
      if (!isRealDirectory(root)) throw new Error('The installed plugin directory is missing or unsafe.');
      backup = join(parent, '.plugin-backup-' + randomUUID());
      renameSync(root, backup);
    }
    try {
      renameSync(temporary, root);
    } catch (error) {
      if (backup && !lstatSafe(root)) renameSync(backup, root);
      throw error;
    }
    if (backup) {
      try { rmSync(backup, { recursive: true, force: true }); } catch { /* The replacement is installed; stale backup cleanup is best effort. */ }
    }
  } catch (error) {
    rmSync(temporary, { recursive: true, force: true });
    throw error;
  }
}

export function saveInstalledPluginPackage(pluginId: string, inspected: InspectedPluginPackage): void {
  writePluginDirectory(pluginRoot(pluginId), inspected.manifest, inspected.sourceCode, inspected.assets, false);
}

function lstatSafe(path: string): boolean {
  try { lstatSync(path); return true; } catch { return false; }
}

function readInstalledAssets(pluginId: string): Map<string, Buffer> {
  const root = pluginRoot(pluginId);
  if (!isRealDirectory(root)) return new Map();
  const assetRoot = join(root, 'assets');
  if (!lstatSafe(assetRoot) || lstatSync(assetRoot).isSymbolicLink() || !lstatSync(assetRoot).isDirectory()) return new Map();
  const assets = new Map<string, Buffer>();
  let total = 0;
  const visit = (directory: string): void => {
    if (assets.size >= MAX_FILE_COUNT - 2) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (assets.size >= MAX_FILE_COUNT - 2) return;
      if (entry.name.startsWith('.')) continue;
      const fullPath = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { visit(fullPath); continue; }
      if (!entry.isFile()) continue;
      const key = 'assets/' + relative(assetRoot, fullPath).split(sep).join('/');
      try { validateAssetName(key); } catch { continue; }
      const info = lstatSync(fullPath);
      if (info.size > MAX_ASSET_BYTES || total + info.size > MAX_ASSET_TOTAL_BYTES) continue;
      const bytes = readFileSync(fullPath);
      total += bytes.length;
      assets.set(key, bytes);
      if (assets.size >= MAX_FILE_COUNT - 2) return;
    }
  };
  visit(assetRoot);
  return assets;
}

export function loadPluginRuntimeAssets(pluginId: string): Record<string, string> {
  const assets = readInstalledAssets(pluginId);
  const result: Record<string, string> = {};
  for (const [name, bytes] of assets) {
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    const mime: Record<string, string> = {
      css: 'text/css', gif: 'image/gif', ico: 'image/x-icon', jpg: 'image/jpeg', jpeg: 'image/jpeg',
      otf: 'font/otf', png: 'image/png', svg: 'image/svg+xml', ttf: 'font/ttf',
      webp: 'image/webp', woff: 'font/woff', woff2: 'font/woff2'
    };
    result[name] = 'data:' + (mime[extension] ?? 'application/octet-stream') + ';base64,' + bytes.toString('base64');
  }
  return result;
}

export function readInstalledPluginPackage(pluginId: string): {
  manifest: Record<string, unknown> | null;
  assets: Map<string, Buffer>;
} {
  const root = pluginRoot(pluginId);
  let manifest: Record<string, unknown> | null = null;
  if (!isRealDirectory(root)) return { manifest, assets: new Map() };
  const manifestPath = join(root, 'manifest.json');
  try {
    if (lstatSync(manifestPath).isFile() && !lstatSync(manifestPath).isSymbolicLink()) {
      const value: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
      if (value && typeof value === 'object' && !Array.isArray(value)) manifest = value as Record<string, unknown>;
    }
  } catch { /* Older plugins have no package metadata. */ }
  return { manifest, assets: readInstalledAssets(pluginId) };
}

export function syncInstalledPluginPackage(
  pluginId: string,
  plugin: {
    name: string;
    version: string;
    description: string;
    rules: { matchTerms: string[]; excludeTerms: string[]; scoreAdjustment: number; badge: string; categorySlugs: string[] };
    sourceCode: string;
    permissions: PluginPermission[];
  }
): void {
  const root = pluginRoot(pluginId);
  if (!isRealDirectory(root)) return;
  const stored = readInstalledPluginPackage(pluginId);
  const extras = stored.manifest ?? {};
  const compatibility = extras.compatibility && typeof extras.compatibility === 'object'
    ? extras.compatibility as Record<string, unknown> : {};
  const minVersion = versionSchema.safeParse(compatibility.minVersion).success ? compatibility.minVersion as string : undefined;
  const maxVersion = versionSchema.safeParse(compatibility.maxVersion).success ? compatibility.maxVersion as string : undefined;
  const author = typeof extras.author === 'string' && extras.author.trim() ? extras.author.trim().slice(0, 100) : undefined;
  const homepage = typeof extras.homepage === 'string' && safeHttps(extras.homepage) ? extras.homepage : undefined;
  const repository = typeof extras.repository === 'string' && safeHttps(extras.repository) ? extras.repository : undefined;
  const id = typeof extras.id === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$/.test(extras.id) ? extras.id : undefined;
  const manifest = normalizeManifest({
    manifestVersion: 1,
    ...(id ? { id } : {}),
    name: plugin.name,
    version: plugin.version,
    ...(author ? { author } : {}),
    description: plugin.description,
    entryPoint: 'plugin.js',
    ...(homepage ? { homepage } : {}),
    ...(repository ? { repository } : {}),
    compatibility: { maxerApiVersion: 1, ...(minVersion ? { minVersion } : {}), ...(maxVersion ? { maxVersion } : {}) },
    permissions: plugin.permissions,
    rules: plugin.rules
  });
  writePluginDirectory(root, manifest, plugin.sourceCode, stored.assets, true);
}

function safeHttps(value: string): boolean {
  try { return new URL(value).protocol === 'https:'; }
  catch { return false; }
}

export function removeAllInstalledPluginPackages(): void {
  const parent = resolve(getDataDirectory(), 'plugins');
  let info;
  try {
    info = lstatSync(parent);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error('Plugin storage is not a regular directory; refusing recursive deletion.');
  }
  rmSync(parent, { recursive: true, force: true });
}

export function removeInstalledPluginPackage(pluginId: string): void {
  if (!/^[0-9a-f-]{36}$/i.test(pluginId)) return;
  rmSync(pluginRoot(pluginId), { recursive: true, force: true });
}
