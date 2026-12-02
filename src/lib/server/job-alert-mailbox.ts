// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import tls, { type TLSSocket } from 'node:tls';
import { getDatabase } from './db/index.js';
import { importJobAlertPayload, JobAlertSenderDeniedError } from './job-alert-ingestion.js';
import { normalizeEmailSender, parseRawEmailMessage } from './job-alert-import.js';
import { recordApplicationReplyFromEmail, safeApplicationEmailUrlFromMessage } from './application-workflow.js';
import { fetchPinnedPublic } from './secure-public-fetch.js';

const MAX_EMAIL_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGES = 50;
const SOCKET_TIMEOUT_MS = 15000;

type MessageStatus = 'imported' | 'ignored' | 'rejected' | 'failed';
interface MailboxResult { checked: number; imported: number; failed: number }
type MailboxAuth = { mode: 'password'; secret: string } | { mode: 'oauth2'; accessToken: string };
type OAuthTokenCache = { accessToken: string; expiresAt: number };
const oauthTokenCache = new Map<'IMAP' | 'POP3', OAuthTokenCache>();
type MailboxSocketFactory = (host: string, port: number) => Promise<TLSSocket>;
let testSocketFactory: MailboxSocketFactory | null = null;

export function setMailboxSocketFactoryForTests(factory: MailboxSocketFactory | null): void {
  testSocketFactory = factory;
}

export function clearMailboxOAuthTokenCacheForTests(): void {
  oauthTokenCache.clear();
}

export function buildXOAuth2Payload(user: string, accessToken: string): string {
  if (!user || user.length > 320 || /[\r\n\0]/.test(user) ||
      !accessToken || accessToken.length > 8192 || /[\r\n\0]/.test(accessToken)) {
    throw new Error('Mailbox OAuth credentials are invalid.');
  }
  return Buffer.from('user=' + user + '\x01auth=Bearer ' + accessToken + '\x01\x01', 'utf8').toString('base64');
}

class BufferedTlsReader {
  private buffer = Buffer.alloc(0);
  private error: Error | null = null;
  private ended = false;
  private waiters: Array<() => void> = [];

  constructor(private readonly socket: TLSSocket) {
    socket.on('data', (chunk: Buffer) => { this.buffer = Buffer.concat([this.buffer, chunk]); this.wake(); });
    socket.on('error', (error) => { this.error = error; this.wake(); });
    socket.on('end', () => { this.ended = true; this.wake(); });
  }
  private wake(): void { for (const resolve of this.waiters.splice(0)) resolve(); }
  private async waitForData(): Promise<void> {
    if (this.error) throw this.error;
    if (this.ended) throw new Error('Mailbox connection closed unexpectedly.');
    await new Promise<void>((resolve) => this.waiters.push(resolve));
    if (this.error) throw this.error;
    if (this.ended && !this.buffer.length) throw new Error('Mailbox connection closed unexpectedly.');
  }
  async readLine(limit = 128 * 1024): Promise<string> {
    while (true) {
      const newline = this.buffer.indexOf(0x0a);
      if (newline >= 0) {
        const line = this.buffer.subarray(0, newline + 1);
        this.buffer = this.buffer.subarray(newline + 1);
        return line.toString('utf8').replace(/\r?\n$/, '');
      }
      if (this.buffer.length > limit) throw new Error('Mailbox server returned an oversized protocol line.');
      await this.waitForData();
    }
  }
  async readExactly(length: number): Promise<Buffer> {
    if (!Number.isSafeInteger(length) || length < 0 || length > MAX_EMAIL_BYTES) throw new Error('Mailbox message exceeded the 2 MiB limit.');
    while (this.buffer.length < length) await this.waitForData();
    const result = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return result;
  }
}

function envValue(name: string): string | null {
  const value = process.env[name];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}
function mailboxPort(name: string, fallback: number): number {
  const value = envValue(name);
  if (!value) return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Mailbox port is invalid.');
  return port;
}
function validateMailboxCredentials(host: string, user: string, password: string): void {
  if (!host || host.length > 253 || /[\s/\\]/.test(host) || /[\r\n\0]/.test(user) || /[\r\n\0]/.test(password)) {
    throw new Error('Mailbox connection settings are invalid.');
  }
  if (user.length > 320 || password.length > 8192) throw new Error('Mailbox credentials exceed supported limits.');
}
async function tlsConnect(host: string, port: number): Promise<{ socket: TLSSocket; reader: BufferedTlsReader }> {
  if (testSocketFactory) {
    const socket = await testSocketFactory(host, port);
    return { socket, reader: new BufferedTlsReader(socket) };
  }
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true });
    socket.setTimeout(SOCKET_TIMEOUT_MS, () => socket.destroy(new Error('Mailbox connection timed out.')));
    socket.once('secureConnect', () => resolve({ socket, reader: new BufferedTlsReader(socket) }));
    socket.once('error', reject);
  });
}
function imapQuote(value: string): string {
  if (/[\r\n\0]/.test(value)) throw new Error('Mailbox credentials contain invalid characters.');
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}
let imapTag = 0;

function persistRotatedRefreshToken(protocol: 'IMAP' | 'POP3', refreshToken: string): void {
  const key = 'MAXER_EMAIL_' + protocol + '_OAUTH_REFRESH_TOKEN';
  const target = resolvePath(process.cwd(), process.env.MAXER_ENV_FILE?.trim() || '.env');
  let existing = '';
  try { if (existsSync(target)) existing = readFileSync(target, 'utf8'); } catch {
    throw new Error(protocol + ' OAuth refresh token rotated but the environment file could not be read.');
  }
  const lines = existing.replace(/\r\n/g, '\n').split('\n');
  const replacement = key + '=' + JSON.stringify(refreshToken);
  const index = lines.findIndex((line) => new RegExp('^(?:export\\s+)?' + key + '\\s*=').test(line));
  if (index >= 0) lines[index] = replacement;
  else lines.push(replacement);
  const temporary = target + '.maxer-tmp';
  try {
    writeFileSync(temporary, lines.filter((line, lineIndex) => lineIndex !== lines.length - 1 || line).join('\n').replace(/\n*$/, '\n'), { encoding: 'utf8', mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, target);
    chmodSync(target, 0o600);
    process.env[key] = refreshToken;
  } catch {
    try { if (existsSync(temporary)) writeFileSync(temporary, '', { mode: 0o600 }); } catch {}
    throw new Error(protocol + ' OAuth refresh token rotated but could not be saved securely; reauthorize the mailbox before the next refresh.');
  }
}

export async function resolveMailboxAuth(protocol: 'IMAP' | 'POP3'): Promise<MailboxAuth | null> {
  const prefix = 'MAXER_EMAIL_' + protocol;
  const refreshToken = envValue(prefix + '_OAUTH_REFRESH_TOKEN');
  const clientId = envValue(prefix + '_OAUTH_CLIENT_ID');
  const clientSecret = envValue(prefix + '_OAUTH_CLIENT_SECRET');
  if (refreshToken || clientId || clientSecret) {
    if (!refreshToken || !clientId) throw new Error(protocol + ' OAuth refresh configuration is incomplete.');
    const cached = oauthTokenCache.get(protocol);
    if (cached && cached.expiresAt > Date.now() + 60_000) return { mode: 'oauth2', accessToken: cached.accessToken };
    const tokenUrl = envValue(prefix + '_OAUTH_TOKEN_URL') ?? 'https://oauth2.googleapis.com/token';
    let endpoint: URL;
    try { endpoint = new URL(tokenUrl); } catch { throw new Error(protocol + ' OAuth token endpoint is invalid.'); }
    if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.port) {
      throw new Error(protocol + ' OAuth token endpoint must be HTTPS without embedded credentials or custom ports.');
    }
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      ...(clientSecret ? { client_secret: clientSecret } : {})
    });
    const response = await fetchPinnedPublic(endpoint, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(SOCKET_TIMEOUT_MS)
    });
    if (!response.ok) throw new Error(protocol + ' OAuth token refresh failed with HTTP ' + response.status + '.');
    const data: unknown = await response.json();
    const record = data && typeof data === 'object' && !Array.isArray(data) ? data as Record<string, unknown> : null;
    const token = record?.access_token;
    if (typeof token !== 'string' || !token || token.length > 8192 || /[\r\n\0]/.test(token)) {
      throw new Error(protocol + ' OAuth response did not contain a valid access token.');
    }
    if (typeof record?.refresh_token === 'string' && record.refresh_token &&
        record.refresh_token !== refreshToken) {
      persistRotatedRefreshToken(protocol, record.refresh_token);
    }
    const expiresIn = typeof record?.expires_in === 'number' && Number.isFinite(record.expires_in)
      ? Math.max(60, Math.min(86400, record.expires_in)) : 300;
    oauthTokenCache.set(protocol, { accessToken: token, expiresAt: Date.now() + expiresIn * 1000 });
    return { mode: 'oauth2', accessToken: token };
  }

  const accessToken = envValue(prefix + '_ACCESS_TOKEN');
  if (accessToken) return { mode: 'oauth2', accessToken };
  const password = process.env[prefix + '_PASSWORD'];
  return password ? { mode: 'password', secret: password } : null;
}

async function imapAuthenticateXOAuth2(socket: TLSSocket, reader: BufferedTlsReader, user: string, accessToken: string): Promise<void> {
  const tag = 'M' + String(++imapTag).padStart(4, '0');
  const payload = buildXOAuth2Payload(user, accessToken);
  socket.write(tag + ' AUTHENTICATE XOAUTH2\r\n');
  let responseSent = false;
  while (true) {
    const line = await reader.readLine();
    if (line.startsWith('+')) {
      socket.write((responseSent ? '' : payload) + '\r\n');
      responseSent = true;
      continue;
    }
    if (line.startsWith(tag + ' OK')) return;
    if (line.startsWith(tag + ' NO') || line.startsWith(tag + ' BAD')) {
      throw new Error('IMAP server rejected XOAUTH2 authentication.');
    }
  }
}

async function imapCommand(socket: TLSSocket, reader: BufferedTlsReader, command: string): Promise<{ lines: string[]; literal: Buffer | null }> {
  const tag = 'M' + String(++imapTag).padStart(4, '0');
  socket.write(tag + ' ' + command + '\r\n');
  const lines: string[] = [];
  let literal: Buffer | null = null;
  while (true) {
    const line = await reader.readLine();
    lines.push(line);
    const size = /\{(\d+)\+?\}$/.exec(line);
    if (size) literal = await reader.readExactly(Number(size[1]));
    if (line.startsWith(tag + ' OK')) return { lines, literal };
    if (line.startsWith(tag + ' NO') || line.startsWith(tag + ' BAD')) throw new Error('IMAP server rejected a mailbox command.');
  }
}
export function parseImapSearchUids(lines: string[]): string[] {
  const values = lines.flatMap(line => {
    const match = /^\*\s+SEARCH(?:\s+(.*))?$/i.exec(line);
    return match?.[1] ? match[1].trim().split(/\s+/) : [];
  });
  return [...new Set(values.filter(uid => /^\d{1,20}$/.test(uid)))];
}
export function parsePop3UidList(lines: string[]): Array<{ messageNumber: number; uid: string }> {
  return lines.flatMap(line => {
    const match = /^(\d{1,10})\s+([^\s]{1,512})$/.exec(line.trim());
    const messageNumber = match?.[1];
    const uid = match?.[2];
    return messageNumber && uid ? [{ messageNumber: Number(messageNumber), uid }] : [];
  });
}
function messageStatus(mailboxKey: string, field: 'message_uid' | 'content_hash', value: string): MessageStatus | null {
  const row = getDatabase().sqlite.prepare(
    'SELECT status FROM job_alert_mailbox_messages WHERE mailbox_key = ? AND ' + field + ' = ?'
  ).get(mailboxKey, value) as { status: MessageStatus } | undefined;
  return row?.status ?? null;
}

function messageConfirmationScanned(mailboxKey: string, uid: string): boolean {
  const row = getDatabase().sqlite.prepare(
    'SELECT confirmation_scanned_at AS scannedAt FROM job_alert_mailbox_messages WHERE mailbox_key = ? AND message_uid = ?'
  ).get(mailboxKey, uid) as { scannedAt: string | null } | undefined;
  return Boolean(row?.scannedAt);
}

function markMessageConfirmationScanned(mailboxKey: string, uid: string): void {
  getDatabase().sqlite.prepare(
    'UPDATE job_alert_mailbox_messages SET confirmation_scanned_at = ? WHERE mailbox_key = ? AND message_uid = ?'
  ).run(new Date().toISOString(), mailboxKey, uid);
}
function recordMessage(input: {
  mailboxKey: string; uid: string; messageId: string | null; hash: string;
  status: MessageStatus; importedCount: number; error: string | null; receivedAt: string;
}): void {
  getDatabase().sqlite.prepare(`
    INSERT INTO job_alert_mailbox_messages
      (mailbox_key, message_uid, message_id, content_hash, status, imported_count, attempts, last_error, received_at, processed_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT(mailbox_key, message_uid) DO UPDATE SET
      message_id = excluded.message_id, content_hash = excluded.content_hash,
      status = excluded.status, imported_count = excluded.imported_count,
      attempts = job_alert_mailbox_messages.attempts + 1,
      last_error = excluded.last_error, received_at = excluded.received_at,
      processed_at = excluded.processed_at
  `).run(input.mailboxKey, input.uid, input.messageId, input.hash, input.status, input.importedCount,
    input.error, input.receivedAt, new Date().toISOString());
}
function normalizeConfirmationText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

export function shouldMarkApplicationConfirmationEmailScanned(input: {
  messageDate: string;
  matchingRunCount: number;
  pendingMatchingRunCount: number;
  now?: number;
}): boolean {
  const messageAt = Date.parse(input.messageDate);
  if (!Number.isFinite(messageAt)) return true;
  if (input.matchingRunCount === 1) return true;
  if (input.pendingMatchingRunCount > 0) return false;
  if (input.matchingRunCount > 1) return true;
  return (input.now ?? Date.now()) - messageAt >= 2 * 60_000;
}

export function matchApplicationConfirmationEmail(input: {
  subject: string;
  text: string;
  html: string;
  employerName: string;
  jobTitle: string;
  startedAt: string;
  messageDate: string;
}): string[] | null {
  const attemptAt = Date.parse(input.startedAt);
  const messageAt = Date.parse(input.messageDate);
  if (!Number.isFinite(attemptAt) || !Number.isFinite(messageAt) ||
      messageAt < attemptAt - 2 * 60_000 || messageAt > attemptAt + 14 * 24 * 60 * 60_000 ||
      messageAt > Date.now() + 5 * 60_000) return null;

  const content = normalizeConfirmationText(
    input.subject.slice(0, 1000) + ' ' + input.text.slice(0, 500_000) + ' ' + input.html.slice(0, 1_000_000)
  );
  if (!/\b(?:thank you for (?:applying|your application)|application (?:has been |was |is )?(?:successfully )?(?:received|submitted)|we (?:have |'ve )?received your application|successfully submitted your application)\b/.test(content)) {
    return null;
  }

  const employerTerms = normalizeConfirmationText(input.employerName)
    .split(' ').filter((term) => term.length > 1 && !['the', 'inc', 'llc', 'ltd', 'corp', 'corporation', 'company', 'co', 'plc'].includes(term));
  const titleTerms = normalizeConfirmationText(input.jobTitle).split(' ').filter((term) => term.length > 1);
  const contentTerms = new Set(content.split(' '));
  if (!employerTerms.length || !titleTerms.length ||
      !employerTerms.every((term) => contentTerms.has(term)) ||
      !titleTerms.every((term) => contentTerms.has(term))) return null;

  return ['confirmation_language', 'employer_name_match', 'job_title_match', 'message_after_submission_attempt'];
}

function parseMessageDate(raw: string): string | null {
  const headerBlock = raw.slice(0, Math.min(raw.length, 32_768)).split(/\r?\n\r?\n/, 1)[0] ?? '';
  const dateHeader = /^date:\s*(.+)$/im.exec(headerBlock)?.[1]?.trim();
  if (!dateHeader || dateHeader.length > 200) return null;
  const timestamp = Date.parse(dateHeader);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function captureApplicationConfirmationEmail(input: {
  mailboxKey: string;
  uid: string;
  contentHash: string;
  parsed: ReturnType<typeof parseRawEmailMessage>;
  raw: string;
}): boolean {
  const sender = normalizeEmailSender(input.parsed.sender);
  const messageDate = parseMessageDate(input.raw);
  if (!sender || !messageDate) return true;
  const senderDomain = sender.slice(sender.lastIndexOf('@') + 1).toLowerCase();
  if (!/^[a-z0-9.-]{1,253}$/.test(senderDomain) || senderDomain.startsWith('.') || senderDomain.endsWith('.')) return true;

  const client = getDatabase().sqlite;
  const candidates = client.prepare(
    "SELECT r.id AS runId, r.application_id AS applicationId, r.started_at AS startedAt, r.status, j.employer_name AS employerName, j.title " +
    "FROM application_submission_runs r JOIN applications a ON a.id = r.application_id JOIN job_postings j ON j.id = a.job_posting_id " +
    "WHERE r.status IN ('uncertain','approved','submitting','submitted') AND r.started_at IS NOT NULL " +
    "AND julianday(r.started_at) >= julianday(?) - 14 " +
    "AND julianday(r.started_at) <= julianday(?) + (2.0 / 1440.0) " +
    "ORDER BY r.started_at DESC LIMIT 100"
  ).all(messageDate, messageDate) as Array<{
    runId: string;
    applicationId: string;
    startedAt: string;
    status: string;
    employerName: string;
    title: string;
  }>;
  const matches = candidates.flatMap((run) => {
    const matchedSignals = matchApplicationConfirmationEmail({
      subject: input.parsed.subject,
      text: input.parsed.text,
      html: input.parsed.html,
      employerName: run.employerName,
      jobTitle: run.title,
      startedAt: run.startedAt,
      messageDate
    });
    return matchedSignals ? [{ ...run, matchedSignals }] : [];
  });
  const pendingMatchingRunCount = candidates.filter((run) =>
    run.status === 'approved' || run.status === 'submitting'
  ).length;
  if (matches.length !== 1) {
    return shouldMarkApplicationConfirmationEmailScanned({
      messageDate,
      matchingRunCount: matches.length,
      pendingMatchingRunCount
    });
  }

  const [match] = matches;
  if (!match) return false;
  const messageUrl = safeApplicationEmailUrlFromMessage({ text: input.parsed.text, html: input.parsed.html }, senderDomain);
  client.prepare(
    'INSERT OR IGNORE INTO application_submission_email_evidence (id, submission_run_id, application_id, mailbox_key, message_uid, message_id, content_hash, sender_domain, subject, message_date, matched_signals_json, message_url, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    randomUUID(), match.runId, match.applicationId, input.mailboxKey, input.uid, input.parsed.messageId,
    input.contentHash, senderDomain, input.parsed.subject.replace(/[\r\n\0]/g, ' ').slice(0, 240),
    messageDate, JSON.stringify(match.matchedSignals), messageUrl, new Date().toISOString()
  );
  return shouldMarkApplicationConfirmationEmailScanned({
    messageDate,
    matchingRunCount: matches.length,
    pendingMatchingRunCount
  });
}


async function importRawMessage(mailboxKey: string, uid: string, raw: string): Promise<MailboxResult> {
  const hash = createHash('sha256').update(raw).digest('hex');
  const priorUid = messageStatus(mailboxKey, 'message_uid', uid);
  const priorUidProcessed = priorUid === 'imported' || priorUid === 'ignored' || priorUid === 'rejected';
  if (priorUidProcessed && messageConfirmationScanned(mailboxKey, uid)) return { checked: 0, imported: 0, failed: 0 };
  const priorHash = messageStatus(mailboxKey, 'content_hash', hash);
  let parsed: ReturnType<typeof parseRawEmailMessage> | null = null;
  try {
    parsed = parseRawEmailMessage(raw);
    try { recordApplicationReplyFromEmail({ mailboxKey, uid, contentHash: hash, parsed }); }
    catch { /* Reply classification must not interrupt mailbox ingestion. */ }
    if (!messageConfirmationScanned(mailboxKey, uid)) {
      try {
        if (captureApplicationConfirmationEmail({ mailboxKey, uid, contentHash: hash, parsed, raw })) {
          markMessageConfirmationScanned(mailboxKey, uid);
        }
      } catch {
        // Supplemental email matching must not block normal mailbox ingestion.
      }
    }
    if (priorUidProcessed) return { checked: 0, imported: 0, failed: 0 };
    if ((priorHash === 'imported' || priorHash === 'ignored' || priorHash === 'rejected') && !priorUid) {
      recordMessage({
        mailboxKey, uid, messageId: parsed.messageId, hash, status: 'ignored', importedCount: 0,
        error: 'Duplicate message content.', receivedAt: new Date().toISOString()
      });
      return { checked: 0, imported: 0, failed: 0 };
    }
    const result = await importJobAlertPayload({
      From: parsed.sender, Subject: parsed.subject, TextBody: parsed.text, HtmlBody: parsed.html
    });
    const status: MessageStatus = result.urlCount === 0 ? 'ignored' : result.imported > 0 ? 'imported' : 'failed';
    const error = result.results.filter(item => !item.imported).map(item => item.error).filter(Boolean).join('; ').slice(0, 500) || null;
    recordMessage({ mailboxKey, uid, messageId: parsed.messageId, hash, status, importedCount: result.imported, error, receivedAt: new Date().toISOString() });
    return { checked: 1, imported: result.imported, failed: status === 'failed' ? 1 : 0 };
  } catch (error) {
    const denied = error instanceof JobAlertSenderDeniedError;
    recordMessage({
      mailboxKey, uid, messageId: parsed?.messageId ?? null, hash,
      status: denied ? 'rejected' : 'failed', importedCount: 0,
      error: error instanceof Error ? error.message.slice(0, 500) : 'Mailbox message import failed.',
      receivedAt: new Date().toISOString()
    });
    return { checked: 1, imported: 0, failed: denied ? 0 : 1 };
  }
}
function popWrite(socket: TLSSocket, command: string): void {
  if (/[\r\n]/.test(command)) throw new Error('Invalid POP3 protocol command.');
  socket.write(command + '\r\n');
}
async function expectPopOk(reader: BufferedTlsReader): Promise<string> {
  const line = await reader.readLine();
  if (!line.startsWith('+OK')) throw new Error('POP3 server rejected a mailbox command.');
  return line;
}
async function popMultiline(socket: TLSSocket, reader: BufferedTlsReader, command: string): Promise<string[]> {
  popWrite(socket, command);
  await expectPopOk(reader);
  const lines: string[] = [];
  let size = 0;
  while (true) {
    const line = await reader.readLine(MAX_EMAIL_BYTES);
    if (line === '.') break;
    const value = line.startsWith('..') ? line.slice(1) : line;
    size += Buffer.byteLength(value, 'utf8') + 2;
    if (size > MAX_EMAIL_BYTES) throw new Error('POP3 message exceeded the 2 MiB limit.');
    lines.push(value);
  }
  return lines;
}
async function popAuthenticateXOAuth2(socket: TLSSocket, reader: BufferedTlsReader, user: string, accessToken: string): Promise<void> {
  popWrite(socket, 'AUTH XOAUTH2');
  const challenge = await reader.readLine();
  if (!challenge.startsWith('+')) throw new Error('POP3 server rejected XOAUTH2 authentication.');
  popWrite(socket, buildXOAuth2Payload(user, accessToken));
  const result = await reader.readLine();
  if (!result.startsWith('+OK')) throw new Error('POP3 server rejected XOAUTH2 authentication.');
}

export async function syncPop3Mailbox(host: string, port: number, user: string, auth: MailboxAuth, maxMessages: number): Promise<MailboxResult> {
  validateMailboxCredentials(host, user, auth.mode === 'password' ? auth.secret : auth.accessToken);
  const { socket, reader } = await tlsConnect(host, port);
  const key = 'pop3:' + host.toLowerCase() + ':' + port + ':' + user;
  const totals: MailboxResult = { checked: 0, imported: 0, failed: 0 };
  try {
    await expectPopOk(reader);
    if (auth.mode === 'oauth2') await popAuthenticateXOAuth2(socket, reader, user, auth.accessToken);
    else {
      popWrite(socket, 'USER ' + user); await expectPopOk(reader);
      popWrite(socket, 'PASS ' + auth.secret); await expectPopOk(reader);
    }
    const messages = parsePop3UidList(await popMultiline(socket, reader, 'UIDL')).toReversed()
      .filter((message) => {
        const status = messageStatus(key, 'message_uid', message.uid);
        return !['imported', 'ignored', 'rejected'].includes(status ?? '') || !messageConfirmationScanned(key, message.uid);
      })
      .slice(0, maxMessages);
    for (const message of messages) {
      const prior = messageStatus(key, 'message_uid', message.uid);
      if (prior === 'imported' || prior === 'ignored' || prior === 'rejected') continue;
      const raw = (await popMultiline(socket, reader, 'RETR ' + message.messageNumber)).join('\r\n');
      const result = await importRawMessage(key, message.uid, raw);
      totals.checked += result.checked; totals.imported += result.imported; totals.failed += result.failed;
    }
    try { popWrite(socket, 'QUIT'); } catch {}
  } finally { socket.end(); }
  return totals;
}
export async function syncImapMailbox(host: string, port: number, user: string, auth: MailboxAuth, folder: string, maxMessages: number): Promise<MailboxResult> {
  validateMailboxCredentials(host, user, auth.mode === 'password' ? auth.secret : auth.accessToken);
  if (!folder || folder.length > 200 || /[\r\n\0]/.test(folder)) throw new Error('IMAP folder is invalid.');
  const { socket, reader } = await tlsConnect(host, port);
  const totals: MailboxResult = { checked: 0, imported: 0, failed: 0 };
  try {
    const greeting = await reader.readLine();
    if (!/^\*\s+OK\b/i.test(greeting)) throw new Error('IMAP server did not provide an OK greeting.');
    if (auth.mode === 'oauth2') await imapAuthenticateXOAuth2(socket, reader, user, auth.accessToken);
    else await imapCommand(socket, reader, 'LOGIN ' + imapQuote(user) + ' ' + imapQuote(auth.secret));
    const selected = await imapCommand(socket, reader, 'SELECT ' + imapQuote(folder));
    const uidValidity = selected.lines.map(line => /\[UIDVALIDITY\s+(\d+)\]/i.exec(line)?.[1]).find(Boolean) || 'default';
    const key = 'imap:' + host.toLowerCase() + ':' + port + ':' + user + ':' + folder + ':' + uidValidity;
    const uids = parseImapSearchUids((await imapCommand(socket, reader, 'UID SEARCH ALL')).lines).toReversed()
      .filter((uid) => {
        const status = messageStatus(key, 'message_uid', uid);
        return !['imported', 'ignored', 'rejected'].includes(status ?? '') || !messageConfirmationScanned(key, uid);
      })
      .slice(0, maxMessages);
    for (const uid of uids) {
      const prior = messageStatus(key, 'message_uid', uid);
      if (prior === 'imported' || prior === 'ignored' || prior === 'rejected') continue;
      const fetched = await imapCommand(socket, reader, 'UID FETCH ' + uid + ' (UID BODY.PEEK[])');
      if (!fetched.literal) throw new Error('IMAP server omitted the requested message body.');
      const result = await importRawMessage(key, uid, fetched.literal.toString('utf8'));
      totals.checked += result.checked; totals.imported += result.imported; totals.failed += result.failed;
    }
    try { await imapCommand(socket, reader, 'LOGOUT'); } catch {}
  } finally { socket.end(); }
  return totals;
}

export async function syncConfiguredJobAlertMailboxes(maxMessages = 20): Promise<{
  configured: number; checked: number; imported: number; failed: number;
}> {
  const limit = Math.max(1, Math.min(MAX_MESSAGES, Math.floor(maxMessages)));
  const totals = { configured: 0, checked: 0, imported: 0, failed: 0 };
  const imapHost = envValue('MAXER_EMAIL_IMAP_HOST');
  const imapUser = envValue('MAXER_EMAIL_IMAP_USER');
  const imapAuthConfigured = Boolean(process.env.MAXER_EMAIL_IMAP_PASSWORD || envValue('MAXER_EMAIL_IMAP_ACCESS_TOKEN') ||
    envValue('MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN') || envValue('MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID') || process.env.MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET);
  if (imapHost && imapUser && imapAuthConfigured) {
    totals.configured++;
    try {
      const auth = await resolveMailboxAuth('IMAP');
      if (!auth) throw new Error('IMAP authentication is not configured.');
      const result = await syncImapMailbox(imapHost, mailboxPort('MAXER_EMAIL_IMAP_PORT', 993), imapUser, auth,
        envValue('MAXER_EMAIL_IMAP_FOLDER') ?? 'INBOX', limit);
      totals.checked += result.checked; totals.imported += result.imported; totals.failed += result.failed;
    } catch { totals.failed++; }
  }
  const popHost = envValue('MAXER_EMAIL_POP3_HOST');
  const popUser = envValue('MAXER_EMAIL_POP3_USER');
  const popAuthConfigured = Boolean(process.env.MAXER_EMAIL_POP3_PASSWORD || envValue('MAXER_EMAIL_POP3_ACCESS_TOKEN') ||
    envValue('MAXER_EMAIL_POP3_OAUTH_REFRESH_TOKEN') || envValue('MAXER_EMAIL_POP3_OAUTH_CLIENT_ID') || process.env.MAXER_EMAIL_POP3_OAUTH_CLIENT_SECRET);
  if (popHost && popUser && popAuthConfigured) {
    totals.configured++;
    try {
      const auth = await resolveMailboxAuth('POP3');
      if (!auth) throw new Error('POP3 authentication is not configured.');
      const result = await syncPop3Mailbox(popHost, mailboxPort('MAXER_EMAIL_POP3_PORT', 995), popUser, auth, limit);
      totals.checked += result.checked; totals.imported += result.imported; totals.failed += result.failed;
    } catch { totals.failed++; }
  }
  return totals;
}
