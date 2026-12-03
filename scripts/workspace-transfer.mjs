import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scrypt as scryptCallback } from 'node:crypto';
import Database from 'better-sqlite3';
import {
  chmodSync, closeSync, existsSync, lstatSync, mkdirSync,
  createReadStream, createWriteStream, openSync, readFileSync, readSync, readdirSync,
  renameSync, rmSync, statSync, writeFileSync
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { stdin, stdout } from 'node:process';
import { pipeline } from 'node:stream/promises';
import { configureDatabase } from './database-key.mjs';
import { dataDirectory, exists, assertRegularFile } from './backup-restore-utils.mjs';

process.umask(0o077);

const FORMAT = 'maxer-portable-workspace';
const VERSION = 1;
const KDF = { algorithm: 'scrypt', N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const AAD_PREFIX = 'maxer-portable-workspace-v1:';
const MAX_PASSPHRASE = 1024;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_FILE_BYTES = 1024 * 1024 * 1024;
const MAX_FILE_COUNT = 5000;
const SQL_HEADER = Buffer.from('SQLite format 3\0', 'binary');
const WORKSPACE_ROOTS = ['resumes', 'plugins'];
const WORKSPACE_FILES = ['desktop-settings.json'];

function writeSecureFile(path, content) {
  const descriptor = openSync(path, 'wx', 0o600);
  try {
    writeFileSync(descriptor, content);
  } finally {
    closeSync(descriptor);
  }
  try { chmodSync(path, 0o600); } catch {}
}

function writeSecureJson(path, value) {
  writeSecureFile(path, JSON.stringify(value, null, 2) + '\n');
}

function hasPlaintextSqliteHeader(path) {
  const descriptor = openSync(path, 'r');
  try {
    const header = Buffer.alloc(SQL_HEADER.length);
    const count = readSync(descriptor, header, 0, header.length, 0);
    return count === header.length && header.equals(SQL_HEADER);
  } finally {
    closeSync(descriptor);
  }
}


function validatePassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.trim().length < 12 || passphrase.length > MAX_PASSPHRASE) {
    throw new Error('Use a transfer passphrase with at least 12 non-whitespace characters.');
  }
}

function promptPassphrase(label) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('An interactive terminal is required for the hidden passphrase prompt. Set MAXER_WORKSPACE_TRANSFER_PASSPHRASE for a non-interactive transfer.');
  }
  stdout.write(label);
  return new Promise((resolvePromise, reject) => {
    let value = '';
    const finish = (error) => {
      stdin.removeListener('data', onData);
      try { stdin.setRawMode(false); } catch {}
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolvePromise(value);
    };
    const onData = (chunk) => {
      for (const character of String(chunk)) {
        if (character === '\u0003') return finish(new Error('Workspace transfer cancelled.'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
        } else if (character >= ' ' && character !== '\u007f') {
          if (value.length < MAX_PASSPHRASE) value += character;
        }
      }
    };
    stdin.setEncoding('utf8');
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function getPassphrase(label) {
  const supplied = process.env.MAXER_WORKSPACE_TRANSFER_PASSPHRASE;
  delete process.env.MAXER_WORKSPACE_TRANSFER_PASSPHRASE;
  const passphrase = supplied ?? await promptPassphrase(label);
  validatePassphrase(passphrase);
  return passphrase;
}

function deriveKey(passphrase, salt) {
  return new Promise((resolvePromise, reject) => {
    scryptCallback(passphrase, salt, 32, KDF, (error, key) => {
      if (error) reject(error);
      else resolvePromise(key);
    });
  });
}

function encryptBuffer(value, key, aad) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
  return { ciphertext, nonce: nonce.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') };
}

function decryptBuffer(value, key, aad, nonceText, tagText) {
  const nonce = Buffer.from(nonceText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  if (nonce.length !== 12 || tag.length !== 16 ||
      nonce.toString('base64url') !== nonceText || tag.toString('base64url') !== tagText) {
    throw new Error('The encrypted workspace manifest is malformed.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(value), decipher.final()]);
}

async function encryptFile(source, destination, key, aad) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(aad));
  await pipeline(createReadStream(source), cipher, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  try { chmodSync(destination, 0o600); } catch {}
  return {
    nonce: nonce.toString('base64url'),
    tag: cipher.getAuthTag().toString('base64url')
  };
}

async function decryptFile(source, destination, key, aad, nonceText, tagText) {
  const nonce = Buffer.from(nonceText, 'base64url');
  const tag = Buffer.from(tagText, 'base64url');
  if (nonce.length !== 12 || tag.length !== 16 ||
      nonce.toString('base64url') !== nonceText || tag.toString('base64url') !== tagText) {
    throw new Error('The encrypted workspace entry is malformed.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  try {
    await pipeline(createReadStream(source), decipher, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
    try { chmodSync(destination, 0o600); } catch {}
  } catch (error) {
    if (existsSync(destination)) rmSync(destination, { force: true });
    throw error;
  }
}

function hashFile(path) {
  return new Promise((resolvePromise, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.once('error', reject);
    stream.once('end', () => resolvePromise(hash.digest('hex')));
  });
}

const WINDOWS_RESERVED_NAMES = new Set([
  'CON', 'PRN', 'AUX', 'NUL',
  'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9',
  'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'
]);

function isSafeWorkspaceSegment(segment) {
  const baseName = segment.split('.')[0]?.toLocaleUpperCase('en-US') ?? '';
  const forbidden = ['\\', '/', ':', '*', '?', '"', '<', '>', '|'];
  const hasControlCharacter = Array.from(segment).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });
  return Boolean(segment) && segment !== '.' && segment !== '..' && !segment.startsWith('.') &&
    !forbidden.some((character) => segment.includes(character)) && !hasControlCharacter &&
    !segment.endsWith('.') && !segment.endsWith(' ') && !WINDOWS_RESERVED_NAMES.has(baseName);
}

function relativeWorkspacePath(fullPath, root) {
  const rel = relative(root, fullPath).split(sep).join('/');
  const segments = rel.split('/');
  if (!rel || rel.length > 512 || rel.startsWith('/') || rel.includes('\\') ||
      segments.some((part) => !isSafeWorkspaceSegment(part)) ||
      !(WORKSPACE_ROOTS.includes(segments[0]) ||
        (WORKSPACE_FILES.includes(segments[0]) && segments.length === 1))) {
    throw new Error('A workspace file has an unsafe relative path.');
  }
  return rel;
}

function collectWorkspaceFiles(root) {
  const found = [];
  let totalBytes = 0;

  function addFile(fullPath) {
    const info = lstatSync(fullPath);
    if (!info.isFile() || info.isSymbolicLink()) {
      throw new Error('Workspace transfers accept only regular files: ' + fullPath);
    }
    const path = relativeWorkspacePath(fullPath, root);
    if (info.size > MAX_FILE_BYTES) throw new Error('A workspace file exceeds the 100 MB transfer limit: ' + path);
    totalBytes += info.size;
    if (totalBytes > MAX_TOTAL_FILE_BYTES) throw new Error('Workspace files exceed the 1 GB transfer limit.');
    if (found.length >= MAX_FILE_COUNT) throw new Error('A workspace can transfer at most 5,000 files.');
    found.push({ path, fullPath, size: info.size });
  }

  function walk(directory) {
    const entries = readdirSync(directory, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === '.' || entry.name === '..' || entry.name.includes('\\') || entry.name.includes('\u0000')) {
        throw new Error('A workspace file has an unsafe name.');
      }
      const fullPath = join(directory, entry.name);
      const info = lstatSync(fullPath);
      if (info.isSymbolicLink()) throw new Error('Workspace transfers refuse symbolic links: ' + fullPath);
      if (info.isDirectory()) walk(fullPath);
      else if (info.isFile()) addFile(fullPath);
      else throw new Error('Workspace transfers accept only regular files and directories: ' + fullPath);
    }
  }

  for (const name of WORKSPACE_ROOTS) {
    const directory = join(root, name);
    if (!existsSync(directory)) continue;
    const info = lstatSync(directory);
    if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Workspace transfer directory must be a regular directory: ' + name);
    walk(directory);
  }
  for (const name of WORKSPACE_FILES) {
    const file = join(root, name);
    if (!existsSync(file)) continue;
    addFile(file);
  }
  return found;
}

function validateDatabase(path, key) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    configureDatabase(database, key);
    const integrity = database.pragma('integrity_check');
    if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== 'ok') {
      throw new Error('SQLite integrity_check failed for the workspace snapshot.');
    }
    const foreignKeyViolations = database.pragma('foreign_key_check');
    if (foreignKeyViolations.length) {
      throw new Error('The workspace snapshot contains foreign-key integrity violations.');
    }
    const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    for (const name of ['schema_migrations', 'owners', 'preferences']) {
      if (!tables.has(name)) throw new Error('The workspace database is missing required table: ' + name);
    }
  } finally {
    database.close();
  }
}

function validateRelativeImportPath(value) {
  if (typeof value !== 'string' || !value || value.length > 512 || value.includes('\\') ||
      value.startsWith('/') || /^[A-Za-z]:/.test(value)) {
    throw new Error('The workspace manifest contains an unsafe file path.');
  }
  const segments = value.split('/');
  const allowedRoot = WORKSPACE_ROOTS.includes(segments[0]);
  const allowedFile = WORKSPACE_FILES.includes(segments[0]) && segments.length === 1;
  if ((!allowedRoot && !allowedFile) ||
      segments.some((segment) => !isSafeWorkspaceSegment(segment))) {
    throw new Error('The workspace manifest contains an unsafe file path.');
  }
  return segments;
}

function safeBundleFile(bundleDirectory, relativePath) {
  const segments = relativePath.split('/');
  const resolved = resolve(bundleDirectory, ...segments);
  const rel = relative(bundleDirectory, resolved);
  if (rel.startsWith('..' + sep) || rel === '..' || isAbsolute(rel)) throw new Error('The workspace bundle path escapes its root.');
  let parent = bundleDirectory;
  for (const segment of segments.slice(0, -1)) {
    parent = join(parent, segment);
    const info = lstatSync(parent);
    if (!info.isDirectory() || info.isSymbolicLink()) {
      throw new Error('Workspace bundle entries cannot pass through symbolic links or non-directories.');
    }
  }
  assertRegularFile(resolved, 'Workspace bundle entry');
  return resolved;
}

function writeEncryptionMode(directory) {
  const path = join(directory, 'database-encryption.json');
  const temporary = path + '.' + randomUUID() + '.tmp';
  writeSecureJson(temporary, { enabled: true, updatedAt: new Date().toISOString() });
  if (exists(path)) rmSync(path, { force: true });
  renameSync(temporary, path);
  try { chmodSync(path, 0o600); } catch {}
}

function validateTargetDirectory(directory) {
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch {}
  const allowed = new Set(['database-key.enc', 'database-encryption.json']);
  for (const name of readdirSync(directory)) {
    if (!allowed.has(name)) throw new Error('Workspace import requires an empty destination data directory. Found: ' + name);
    const path = join(directory, name);
    const info = lstatSync(path);
    if (info.isSymbolicLink() || !info.isFile()) throw new Error('Existing destination metadata must be a regular file.');
  }
}

function parsePublicManifest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The selected folder is not a Maxer workspace transfer.');
  const item = value;
  if (item.format !== FORMAT || item.version !== VERSION ||
      !item.kdf || item.kdf.algorithm !== KDF.algorithm || item.kdf.N !== KDF.N ||
      item.kdf.r !== KDF.r || item.kdf.p !== KDF.p ||
      typeof item.kdf.salt !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(item.kdf.salt) ||
      !item.database || item.database.file !== 'database.bin' || !Number.isSafeInteger(item.database.size) || item.database.size < 1 ||
      !/^[A-Za-z0-9_-]{16}$/.test(item.database.nonce ?? '') ||
      !/^[A-Za-z0-9_-]{22}$/.test(item.database.tag ?? '') ||
      !item.index || item.index.file !== 'index.bin' ||
      !/^[A-Za-z0-9_-]{16}$/.test(item.index.nonce ?? '') ||
      !/^[A-Za-z0-9_-]{22}$/.test(item.index.tag ?? '')) {
    throw new Error('The selected folder contains an unsupported or malformed Maxer workspace transfer.');
  }
  if (item.fileCount !== undefined && (!Number.isSafeInteger(item.fileCount) || item.fileCount < 0 || item.fileCount > MAX_FILE_COUNT)) {
    throw new Error('The workspace transfer file count is invalid.');
  }
  return item;
}

function parseIndex(value) {
  let parsed;
  try { parsed = JSON.parse(value.toString('utf8')); } catch {
    throw new Error('The decrypted workspace index is invalid.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      parsed.format !== FORMAT || parsed.version !== VERSION ||
      typeof parsed.databaseKey !== 'string' || !/^[a-f0-9]{64}$/i.test(parsed.databaseKey) ||
      !Array.isArray(parsed.files) || parsed.files.length > MAX_FILE_COUNT) {
    throw new Error('The decrypted workspace index is malformed.');
  }
  const seenPaths = new Set();
  let totalBytes = 0;
  for (const [index, entry] of parsed.files.entries()) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) ||
        typeof entry.path !== 'string' || typeof entry.file !== 'string' ||
        !/^files\/\d{6}\.bin$/.test(entry.file) ||
        !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > MAX_FILE_BYTES ||
        !/^[a-f0-9]{64}$/.test(entry.sha256 ?? '') ||
        !/^[A-Za-z0-9_-]{16}$/.test(entry.nonce ?? '') ||
        !/^[A-Za-z0-9_-]{22}$/.test(entry.tag ?? '')) {
      throw new Error('The decrypted workspace index contains an invalid file entry.');
    }
    validateRelativeImportPath(entry.path);
    if (seenPaths.has(entry.path)) throw new Error('The workspace contains duplicate file paths.');
    seenPaths.add(entry.path);
    totalBytes += entry.size;
    if (totalBytes > MAX_TOTAL_FILE_BYTES) throw new Error('The workspace contains more than 1 GB of files.');
    if (entry.file !== 'files/' + String(index).padStart(6, '0') + '.bin') {
      throw new Error('The workspace index file sequence is invalid.');
    }
  }
  return parsed;
}

async function exportWorkspace(target) {
  const sourceDirectory = dataDirectory();
  const databasePath = join(sourceDirectory, 'maxer.sqlite');
  assertRegularFile(databasePath, 'Maxer database');
  const destination = resolve(target);
  const sourceRelative = relative(sourceDirectory, destination);
  if (sourceRelative === '' || (sourceRelative !== '..' && !sourceRelative.startsWith('..' + sep) && !isAbsolute(sourceRelative))) {
    throw new Error('Store the transfer folder outside the live Maxer data directory.');
  }
  if (exists(destination)) throw new Error('The transfer destination already exists. Choose a new folder name.');
  if (!exists(dirname(destination))) throw new Error('The transfer destination parent directory must already exist.');

  const sourceHasPlaintext = hasPlaintextSqliteHeader(databasePath);
  const suppliedKey = process.env.MAXER_DATABASE_KEY?.trim();
  if (!sourceHasPlaintext && (!suppliedKey || !/^[a-f0-9]{64}$/i.test(suppliedKey))) {
    throw new Error('The source database is encrypted. Run export through Maxer desktop or provide its matching MAXER_DATABASE_KEY.');
  }
  delete process.env.MAXER_DATABASE_KEY;

  const passphrase = await getPassphrase('Enter a new workspace transfer passphrase (12+ characters): ');
  const salt = randomBytes(16);
  let transferKey;
  try {
    transferKey = await deriveKey(passphrase, salt);
  } catch (error) {
    salt.fill(0);
    throw error;
  }

  const temporaryRoot = join(sourceDirectory, '.workspace-transfer-' + randomUUID());
  const bundleStage = destination + '.tmp-' + randomUUID();
  const snapshotPath = join(temporaryRoot, 'snapshot.sqlite');
  const indexItems = [];
  let sourceKey = null;
  let source;
  let snapshotKey;

  try {
    if (!sourceHasPlaintext && suppliedKey) {
      sourceKey = Buffer.from(suppliedKey, 'hex');
    }
    source = new Database(databasePath, { fileMustExist: true });
    snapshotKey = randomBytes(32);
    mkdirSync(temporaryRoot, { mode: 0o700 });
    if (sourceKey) configureDatabase(source, sourceKey);
    source.pragma('busy_timeout = 10000');
    source.pragma('foreign_keys = ON');
    const checkpoint = source.pragma('wal_checkpoint(TRUNCATE)');
    if (Array.isArray(checkpoint) && checkpoint.some((result) => result.busy !== 0)) {
      throw new Error('The source workspace database is busy. Close other Maxer processes and retry.');
    }
    const integrity = source.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error('The source workspace database failed its integrity check.');
    const escaped = snapshotPath.replaceAll("'", "''");
    source.exec("VACUUM INTO '" + escaped + "'");
    const snapshotIsPlaintext = hasPlaintextSqliteHeader(snapshotPath);
    if (!snapshotIsPlaintext && !sourceKey) {
      throw new Error('The workspace snapshot uses an unexpected encryption format.');
    }

    const snapshot = new Database(snapshotPath);
    try {
      if (snapshotIsPlaintext) {
        snapshot.pragma("cipher = 'sqlcipher'");
        snapshot.pragma('legacy = 4');
      } else if (sourceKey) {
        configureDatabase(snapshot, sourceKey);
      } else {
        throw new Error('The workspace snapshot has an unknown or unexpected database encryption format.');
      }
      snapshot.rekey(snapshotKey);
      snapshot.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
      if (snapshot.pragma('integrity_check', { simple: true }) !== 'ok') {
        throw new Error('The encrypted workspace snapshot failed integrity verification.');
      }
    } finally { snapshot.close(); }
    validateDatabase(snapshotPath, snapshotKey);

    mkdirSync(bundleStage, { mode: 0o700 });
    mkdirSync(join(bundleStage, 'files'), { mode: 0o700 });
    const snapshotSize = statSync(snapshotPath).size;
    const databaseMetadata = await encryptFile(
      snapshotPath, join(bundleStage, 'database.bin'), transferKey, AAD_PREFIX + 'database'
    );

    const files = collectWorkspaceFiles(sourceDirectory);
    for (let index = 0; index < files.length; index += 1) {
      const item = files[index];
      if (!item) continue;
      const plaintext = readFileSync(item.fullPath);
      const actualHash = createHash('sha256').update(plaintext).digest('hex');
      if (plaintext.byteLength !== item.size) {
        plaintext.fill(0);
        throw new Error('A workspace file changed while the transfer was being created: ' + item.path);
      }
      const encrypted = encryptBuffer(plaintext, transferKey, AAD_PREFIX + 'file:' + item.path);
      plaintext.fill(0);
      const fileName = 'files/' + String(index).padStart(6, '0') + '.bin';
      writeSecureFile(join(bundleStage, fileName), encrypted.ciphertext);
      indexItems.push({
        path: item.path,
        file: fileName,
        size: item.size,
        sha256: actualHash,
        nonce: encrypted.nonce,
        tag: encrypted.tag
      });
    }

    const indexPayload = Buffer.from(JSON.stringify({
      format: FORMAT,
      version: VERSION,
      databaseKey: snapshotKey.toString('hex'),
      files: indexItems
    }), 'utf8');
    const encryptedIndex = encryptBuffer(indexPayload, transferKey, AAD_PREFIX + 'index');
    indexPayload.fill(0);
    writeSecureFile(join(bundleStage, 'index.bin'), encryptedIndex.ciphertext);
    writeSecureJson(join(bundleStage, 'manifest.json'), {
      format: FORMAT,
      version: VERSION,
      createdAt: new Date().toISOString(),
      kdf: {
        algorithm: KDF.algorithm,
        N: KDF.N,
        r: KDF.r,
        p: KDF.p,
        salt: salt.toString('base64url')
      },
      database: { file: 'database.bin', size: snapshotSize, ...databaseMetadata },
      index: { file: 'index.bin', nonce: encryptedIndex.nonce, tag: encryptedIndex.tag },
      fileCount: indexItems.length
    });
    renameSync(bundleStage, destination);
    try { chmodSync(destination, 0o700); } catch {}
    process.stdout.write(
      'Encrypted workspace transfer created: ' + destination + '\n' +
      'Included the SQLCipher database, resume files, plugin packages, and desktop settings (' + indexItems.length + ' files).\n' +
      'Transfer passphrase is required to import on another device. Store it separately from this folder.\n'
    );
  } catch (error) {
    if (exists(bundleStage)) rmSync(bundleStage, { recursive: true, force: true });
    throw error;
  } finally {
    if (source) source.close();
    if (snapshotKey) snapshotKey.fill(0);
    if (sourceKey) sourceKey.fill(0);
    transferKey.fill(0);
    salt.fill(0);
    if (exists(temporaryRoot)) rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

async function importWorkspace(bundlePath) {
  const directory = dataDirectory();
  const bundleDirectory = resolve(bundlePath);
  const bundleRelative = relative(directory, bundleDirectory);
  if (bundleRelative === '' || (bundleRelative !== '..' && !bundleRelative.startsWith('..' + sep) && !isAbsolute(bundleRelative))) {
    throw new Error('Choose a transfer folder outside the destination Maxer data directory.');
  }
  const bundleInfo = lstatSync(bundleDirectory);
  if (!bundleInfo.isDirectory() || bundleInfo.isSymbolicLink()) throw new Error('The workspace transfer must be a regular directory.');
  const manifestPath = join(bundleDirectory, 'manifest.json');
  assertRegularFile(manifestPath, 'Workspace transfer manifest');
  if (statSync(manifestPath).size > 64 * 1024) throw new Error('The workspace transfer manifest exceeds the 64 KB limit.');
  const publicManifest = parsePublicManifest(JSON.parse(readFileSync(manifestPath, 'utf8')));
  validateTargetDirectory(directory);

  const passphrase = await getPassphrase('Enter the workspace transfer passphrase: ');
  const targetKeyText = process.env.MAXER_DATABASE_KEY?.trim();
  if (!targetKeyText || !/^[a-f0-9]{64}$/i.test(targetKeyText)) {
    throw new Error('Workspace import requires a new destination MAXER_DATABASE_KEY from Electron OS-backed storage or a deployment secret manager.');
  }
  const targetKey = Buffer.from(targetKeyText, 'hex');
  delete process.env.MAXER_DATABASE_KEY;
  const salt = Buffer.from(publicManifest.kdf.salt, 'base64url');
  if (salt.length !== 16 || salt.toString('base64url') !== publicManifest.kdf.salt) {
    targetKey.fill(0);
    salt.fill(0);
    throw new Error('The transfer salt is malformed.');
  }
  let transferKey;
  try {
    transferKey = await deriveKey(passphrase, salt);
  } catch (error) {
    targetKey.fill(0);
    salt.fill(0);
    throw error;
  }
  const stage = join(directory, '.workspace-import-' + randomUUID());
  const published = [];

  try {
    mkdirSync(stage, { mode: 0o700 });
    const indexPath = safeBundleFile(bundleDirectory, 'index.bin');
    if (statSync(indexPath).size > 8 * 1024 * 1024) throw new Error('The encrypted workspace index exceeds the 8 MB limit.');
    const encryptedIndex = readFileSync(indexPath);
    const indexPlaintext = decryptBuffer(
      encryptedIndex, transferKey, AAD_PREFIX + 'index', publicManifest.index.nonce, publicManifest.index.tag
    );
    let index;
    try {
      index = parseIndex(indexPlaintext);
    } finally {
      indexPlaintext.fill(0);
    }
    if (publicManifest.fileCount !== undefined && publicManifest.fileCount !== index.files.length) {
      throw new Error('The workspace transfer file count does not match its encrypted index.');
    }
    const snapshotKey = Buffer.from(index.databaseKey, 'hex');

    const encryptedDatabase = safeBundleFile(bundleDirectory, 'database.bin');
    if (statSync(encryptedDatabase).size !== publicManifest.database.size) throw new Error('The encrypted database snapshot size does not match the manifest.');
    const stagedDatabase = join(stage, 'maxer.sqlite');
    await decryptFile(
      encryptedDatabase, stagedDatabase, transferKey,
      AAD_PREFIX + 'database', publicManifest.database.nonce, publicManifest.database.tag
    );
    const restored = new Database(stagedDatabase);
    try {
      configureDatabase(restored, snapshotKey);
      const tables = new Set(restored.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
      for (const name of ['schema_migrations', 'owners', 'preferences']) {
        if (!tables.has(name)) throw new Error('The transfer database is missing required table: ' + name);
      }
      const integrity = restored.pragma('integrity_check');
      if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== 'ok') {
        throw new Error('The transferred workspace database failed its integrity check.');
      }
      if (restored.pragma('foreign_key_check').length) {
        throw new Error('The transferred workspace database contains foreign-key integrity violations.');
      }
      // A transferred session token belongs to the source device. Require a fresh sign-in on the destination.
      restored.prepare('DELETE FROM sessions').run();
      restored.prepare('DELETE FROM login_attempts').run();
      restored.rekey(targetKey);
      restored.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
      if (restored.pragma('integrity_check', { simple: true }) !== 'ok') {
        throw new Error('The destination-encrypted workspace database failed verification.');
      }
      restored.pragma('wal_checkpoint(TRUNCATE)');
    } finally {
      restored.close();
      snapshotKey.fill(0);
    }

    for (const entry of index.files) {
      const segments = validateRelativeImportPath(entry.path);
      const source = safeBundleFile(bundleDirectory, entry.file);
      const destination = join(stage, ...segments);
      mkdirSync(dirname(destination), { recursive: true, mode: 0o700 });
      if (statSync(source).size !== entry.size) throw new Error('A transferred workspace file has an unexpected encrypted size: ' + entry.path);
      // Keep import sequential to bound concurrent streams and disk pressure.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await decryptFile(
        source, destination, transferKey, AAD_PREFIX + 'file:' + entry.path, entry.nonce, entry.tag
      );
      const details = statSync(destination);
      // oxlint-disable-next-line eslint/no-await-in-loop
      const digest = await hashFile(destination);
      if (details.size !== entry.size || digest !== entry.sha256) {
        throw new Error('A transferred workspace file failed its integrity check: ' + entry.path);
      }
    }

    // Publish filesystem assets first and the database last, so an interrupted
    // transfer never exposes a database that references files not yet restored.
    for (const root of WORKSPACE_ROOTS) {
      const stagedRoot = join(stage, root);
      if (existsSync(stagedRoot)) {
        renameSync(stagedRoot, join(directory, root));
        published.push(join(directory, root));
      }
    }
    for (const name of WORKSPACE_FILES) {
      const stagedFile = join(stage, name);
      if (existsSync(stagedFile)) {
        renameSync(stagedFile, join(directory, name));
        published.push(join(directory, name));
      }
    }
    renameSync(stagedDatabase, join(directory, 'maxer.sqlite'));
    published.push(join(directory, 'maxer.sqlite'));
    writeEncryptionMode(directory);
    process.stdout.write(
      'Imported and verified the encrypted Maxer workspace: ' + join(directory, 'maxer.sqlite') + '\n' +
      'Restored ' + index.files.length + ' encrypted workspace files and desktop settings.\n' +
      'The database now uses the destination device key. The transfer passphrase is not stored.\n'
    );
  } catch (error) {
    for (const path of published.toReversed()) {
      try { rmSync(path, { recursive: true, force: true }); } catch {}
    }
    throw error;
  } finally {
    targetKey.fill(0);
    salt.fill(0);
    transferKey.fill(0);
    if (exists(stage)) rmSync(stage, { recursive: true, force: true });
  }
}

async function main() {
  const command = process.argv[2];
  const target = process.argv[3];
  if (!['export', 'import'].includes(command) || !target || target.startsWith('--') || process.argv.length !== 4) {
    throw new Error('Usage: node scripts/workspace-transfer.mjs export /path/to/new-transfer-folder OR import /path/to/transfer-folder');
  }
  if (command === 'export') await exportWorkspace(target);
  else await importWorkspace(target);
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : 'Workspace transfer failed.') + '\n');
  process.exitCode = 1;
});
