import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scrypt as scryptCallback } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { z } from 'zod';
import {
  getWorkspaceProfileSyncSnapshot,
  importWorkspaceProfileSyncItems,
  WorkspacePersonalizationError,
  workspaceProfilePreferencesSchema,
  type WorkspaceProfileSyncDeletion,
  type WorkspaceProfileSyncItem
} from './workspace-personalization.js';

const SCRYPT = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 } as const;
const AAD = Buffer.from('maxer-personalization-sync-v1', 'utf8');
const MAX_ENVELOPE_BYTES = 8 * 1024 * 1024;
const MAX_PLAINTEXT_BYTES = 4 * 1024 * 1024;

const envelopeSchema = z.object({
  format: z.literal('maxer-encrypted-sync'),
  version: z.literal(1),
  kdf: z.object({
    algorithm: z.literal('scrypt'),
    N: z.literal(SCRYPT.N),
    r: z.literal(SCRYPT.r),
    p: z.literal(SCRYPT.p)
  }).strict(),
  salt: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16}$/),
  tag: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  ciphertext: z.string().min(1).max(MAX_ENVELOPE_BYTES)
}).strict();

const profileSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(300),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  preferences: workspaceProfilePreferencesSchema
}).strict();

const payloadSchema = z.object({
  format: z.literal('maxer-personalization-sync'),
  version: z.literal(1),
  bundleId: z.string().uuid(),
  createdAt: z.string().datetime(),
  profiles: z.array(profileSchema).max(30),
  deletions: z.array(z.object({
    id: z.string().uuid(),
    deletedAt: z.string().datetime()
  }).strict()).max(10000)
}).strict();

export type EncryptedWorkspaceSyncBundle = z.infer<typeof envelopeSchema>;

export class WorkspaceSyncError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'WorkspaceSyncError';
  }
}

function validatePassphrase(passphrase: unknown): asserts passphrase is string {
  if (typeof passphrase !== 'string' || passphrase.length < 12 || passphrase.length > 1024 ||
      passphrase.trim().length < 12) {
    throw new WorkspaceSyncError('Use a sync passphrase with at least 12 non-whitespace characters.');
  }
}

function deriveKey(passphrase: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(passphrase, salt, 32, SCRYPT, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey as Buffer);
    });
  });
}

function decodeBase64url(value: string, expectedBytes: number): Buffer {
  const decoded = Buffer.from(value, 'base64url');
  if (decoded.byteLength !== expectedBytes || decoded.toString('base64url') !== value) {
    throw new WorkspaceSyncError('The encrypted sync bundle is malformed.');
  }
  return decoded;
}

function parsePayload(value: Buffer): z.infer<typeof payloadSchema> {
  if (value.byteLength > MAX_PLAINTEXT_BYTES) throw new WorkspaceSyncError('The decrypted sync bundle is too large.');
  let parsed: unknown;
  try { parsed = JSON.parse(value.toString('utf8')); } catch {
    throw new WorkspaceSyncError('The sync bundle does not contain valid data.');
  }
  const result = payloadSchema.safeParse(parsed);
  if (!result.success) throw new WorkspaceSyncError('The sync bundle contains unsupported or invalid data.');
  if (new Set(result.data.profiles.map((profile) => profile.id)).size !== result.data.profiles.length) {
    throw new WorkspaceSyncError('The sync bundle contains duplicate profile identifiers.');
  }
  if (new Set(result.data.profiles.map((profile) => profile.name.toLocaleLowerCase('en-US'))).size !== result.data.profiles.length) {
    throw new WorkspaceSyncError('The sync bundle contains duplicate profile names.');
  }
  if (new Set(result.data.deletions.map((item) => item.id)).size !== result.data.deletions.length) {
    throw new WorkspaceSyncError('The sync bundle contains duplicate profile deletion records.');
  }
  const profileIds = new Set(result.data.profiles.map((profile) => profile.id));
  if (result.data.deletions.some((deletion) => profileIds.has(deletion.id))) {
    throw new WorkspaceSyncError('A sync bundle cannot contain the same profile as both active and deleted.');
  }
  return result.data;
}

export async function createWorkspaceSyncBundle(passphrase: string): Promise<EncryptedWorkspaceSyncBundle> {
  validatePassphrase(passphrase);
  let snapshot: ReturnType<typeof getWorkspaceProfileSyncSnapshot>;
  try {
    snapshot = getWorkspaceProfileSyncSnapshot();
  } catch (error) {
    if (error instanceof WorkspacePersonalizationError) {
      throw new WorkspaceSyncError(error.message, error.status);
    }
    throw error;
  }
  const { profiles, deletions } = snapshot;
  const payload = {
    format: 'maxer-personalization-sync' as const,
    version: 1 as const,
    bundleId: randomUUID(),
    createdAt: new Date().toISOString(),
    profiles,
    deletions
  };
  const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  if (payloadBytes.byteLength > MAX_PLAINTEXT_BYTES) {
    payloadBytes.fill(0);
    throw new WorkspaceSyncError('The personalization profiles are too large to sync in one bundle.', 413);
  }
  let compressed: Buffer;
  try {
    compressed = gzipSync(payloadBytes, { level: 6 });
  } finally {
    payloadBytes.fill(0);
  }
  if (compressed.byteLength > MAX_PLAINTEXT_BYTES) {
    compressed.fill(0);
    throw new WorkspaceSyncError('The personalization profiles are too large to sync in one bundle.', 413);
  }

  const salt = randomBytes(16);
  const nonce = randomBytes(12);
  let key: Buffer | undefined;
  try {
    key = await deriveKey(passphrase, salt);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(AAD);
    const ciphertext = Buffer.concat([cipher.update(compressed), cipher.final()]);
    return {
      format: 'maxer-encrypted-sync',
      version: 1,
      kdf: { algorithm: 'scrypt', N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p },
      salt: salt.toString('base64url'),
      nonce: nonce.toString('base64url'),
      tag: cipher.getAuthTag().toString('base64url'),
      ciphertext: ciphertext.toString('base64url')
    };
  } finally {
    key?.fill(0);
    salt.fill(0);
    nonce.fill(0);
    compressed.fill(0);
  }
}

export async function importWorkspaceSyncBundle(
  passphrase: string,
  value: unknown
): Promise<{ created: number; updated: number; deleted: number; ignored: number; alreadyImported: boolean }> {
  validatePassphrase(passphrase);
  const parsed = envelopeSchema.safeParse(value);
  if (!parsed.success || Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_ENVELOPE_BYTES) {
    throw new WorkspaceSyncError('Choose a valid Maxer encrypted sync bundle.');
  }
  const envelope = parsed.data;
  const salt = decodeBase64url(envelope.salt, 16);
  const nonce = decodeBase64url(envelope.nonce, 12);
  const tag = decodeBase64url(envelope.tag, 16);
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64url');
  if (!ciphertext.byteLength || ciphertext.byteLength > MAX_PLAINTEXT_BYTES ||
      ciphertext.toString('base64url') !== envelope.ciphertext) {
    throw new WorkspaceSyncError('The encrypted sync bundle is malformed.');
  }

  let key: Buffer | undefined;
  let compressed: Buffer;
  try {
    key = await deriveKey(passphrase, salt);
    const decipher = createDecipheriv('aes-256-gcm', key, nonce);
    decipher.setAAD(AAD);
    decipher.setAuthTag(tag);
    compressed = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new WorkspaceSyncError('The sync passphrase is incorrect or the bundle has been modified.', 401);
  } finally {
    key?.fill(0);
    salt.fill(0);
    nonce.fill(0);
    tag.fill(0);
    ciphertext.fill(0);
  }

  let plaintext: Buffer;
  try {
    plaintext = gunzipSync(compressed, { maxOutputLength: MAX_PLAINTEXT_BYTES });
  } catch {
    throw new WorkspaceSyncError('The decrypted sync bundle is corrupt or exceeds the size limit.');
  } finally {
    compressed.fill(0);
  }

  try {
    const payload = parsePayload(plaintext);
    const canonicalEnvelope = JSON.stringify([
      envelope.format,
      envelope.version,
      envelope.kdf.algorithm,
      envelope.kdf.N,
      envelope.kdf.r,
      envelope.kdf.p,
      envelope.salt,
      envelope.nonce,
      envelope.tag,
      envelope.ciphertext
    ]);
    const fingerprint = createHash('sha256').update(canonicalEnvelope).digest('hex');
    const items = payload.profiles as WorkspaceProfileSyncItem[];
    const deletions = payload.deletions as WorkspaceProfileSyncDeletion[];
    try {
      return importWorkspaceProfileSyncItems(payload.bundleId, fingerprint, items, deletions);
    } catch (error) {
      if (error instanceof WorkspacePersonalizationError) {
        throw new WorkspaceSyncError(error.message, error.status);
      }
      throw error;
    }
  } finally {
    plaintext.fill(0);
  }
}
