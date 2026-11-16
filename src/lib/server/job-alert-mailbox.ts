import { createHash } from 'node:crypto';
import tls, { type TLSSocket } from 'node:tls';
import { getDatabase } from './db/index.js';
import { importJobAlertPayload, JobAlertSenderDeniedError } from './job-alert-ingestion.js';
import { parseRawEmailMessage } from './job-alert-import.js';

const MAX_EMAIL_BYTES = 2 * 1024 * 1024;
const MAX_MESSAGES = 50;
const SOCKET_TIMEOUT_MS = 15000;

type MessageStatus = 'imported' | 'ignored' | 'rejected' | 'failed';
interface MailboxResult { checked: number; imported: number; failed: number }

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
  if (user.length > 320 || password.length > 4096) throw new Error('Mailbox credentials exceed supported limits.');
}
function tlsConnect(host: string, port: number): Promise<{ socket: TLSSocket; reader: BufferedTlsReader }> {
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
    return match ? [{ messageNumber: Number(match[1]), uid: match[2]! }] : [];
  });
}
function messageStatus(mailboxKey: string, field: 'message_uid' | 'content_hash', value: string): MessageStatus | null {
  const row = getDatabase().sqlite.prepare(
    'SELECT status FROM job_alert_mailbox_messages WHERE mailbox_key = ? AND ' + field + ' = ?'
  ).get(mailboxKey, value) as { status: MessageStatus } | undefined;
  return row?.status ?? null;
}
function recordMessage(input: {
  mailboxKey: string; uid: string; messageId: string | null; hash: string;
  status: MessageStatus; importedCount: number; error: string | null; receivedAt: string;
}): void {
  getDatabase().sqlite.prepare(\`
    INSERT INTO job_alert_mailbox_messages
      (mailbox_key, message_uid, message_id, content_hash, status, imported_count, attempts, last_error, received_at, processed_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
    ON CONFLICT(mailbox_key, message_uid) DO UPDATE SET
      message_id = excluded.message_id, content_hash = excluded.content_hash,
      status = excluded.status, imported_count = excluded.imported_count,
      attempts = job_alert_mailbox_messages.attempts + 1,
      last_error = excluded.last_error, received_at = excluded.received_at,
      processed_at = excluded.processed_at
  \`).run(input.mailboxKey, input.uid, input.messageId, input.hash, input.status, input.importedCount,
    input.error, input.receivedAt, new Date().toISOString());
}
async function importRawMessage(mailboxKey: string, uid: string, raw: string): Promise<MailboxResult> {
  const hash = createHash('sha256').update(raw).digest('hex');
  const priorUid = messageStatus(mailboxKey, 'message_uid', uid);
  if (priorUid === 'imported' || priorUid === 'ignored' || priorUid === 'rejected') return { checked: 0, imported: 0, failed: 0 };
  const priorHash = messageStatus(mailboxKey, 'content_hash', hash);
  if (priorHash && !priorUid) {
    recordMessage({
      mailboxKey, uid, messageId: null, hash, status: 'ignored', importedCount: 0,
      error: 'Duplicate message content.', receivedAt: new Date().toISOString()
    });
    return { checked: 0, imported: 0, failed: 0 };
  }
  if (priorHash === 'imported' || priorHash === 'ignored' || priorHash === 'rejected') return { checked: 0, imported: 0, failed: 0 };
  let parsed: ReturnType<typeof parseRawEmailMessage> | null = null;
  try {
    parsed = parseRawEmailMessage(raw);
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
async function syncPop3Mailbox(host: string, port: number, user: string, password: string, maxMessages: number): Promise<MailboxResult> {
  validateMailboxCredentials(host, user, password);
  const { socket, reader } = await tlsConnect(host, port);
  const key = 'pop3:' + host.toLowerCase() + ':' + port + ':' + user;
  const totals: MailboxResult = { checked: 0, imported: 0, failed: 0 };
  try {
    await expectPopOk(reader);
    popWrite(socket, 'USER ' + user); await expectPopOk(reader);
    popWrite(socket, 'PASS ' + password); await expectPopOk(reader);
    const messages = parsePop3UidList(await popMultiline(socket, reader, 'UIDL')).reverse()
      .filter(message => !['imported', 'ignored', 'rejected'].includes(messageStatus(key, 'message_uid', message.uid) ?? ''))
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
async function syncImapMailbox(host: string, port: number, user: string, password: string, folder: string, maxMessages: number): Promise<MailboxResult> {
  validateMailboxCredentials(host, user, password);
  if (!folder || folder.length > 200 || /[\r\n\0]/.test(folder)) throw new Error('IMAP folder is invalid.');
  const { socket, reader } = await tlsConnect(host, port);
  const totals: MailboxResult = { checked: 0, imported: 0, failed: 0 };
  try {
    const greeting = await reader.readLine();
    if (!/^\*\s+OK\b/i.test(greeting)) throw new Error('IMAP server did not provide an OK greeting.');
    await imapCommand(socket, reader, 'LOGIN ' + imapQuote(user) + ' ' + imapQuote(password));
    const selected = await imapCommand(socket, reader, 'SELECT ' + imapQuote(folder));
    const uidValidity = selected.lines.map(line => /\[UIDVALIDITY\s+(\d+)\]/i.exec(line)?.[1]).find(Boolean) || 'default';
    const key = 'imap:' + host.toLowerCase() + ':' + port + ':' + user + ':' + folder + ':' + uidValidity;
    const uids = parseImapSearchUids((await imapCommand(socket, reader, 'UID SEARCH ALL')).lines).reverse()
      .filter(uid => !['imported', 'ignored', 'rejected'].includes(messageStatus(key, 'message_uid', uid) ?? ''))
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
  const imapPassword = process.env.MAXER_EMAIL_IMAP_PASSWORD;
  if (imapHost && imapUser && imapPassword) {
    totals.configured++;
    try {
      const result = await syncImapMailbox(imapHost, mailboxPort('MAXER_EMAIL_IMAP_PORT', 993), imapUser, imapPassword,
        envValue('MAXER_EMAIL_IMAP_FOLDER') ?? 'INBOX', limit);
      totals.checked += result.checked; totals.imported += result.imported; totals.failed += result.failed;
    } catch { totals.failed++; }
  }
  const popHost = envValue('MAXER_EMAIL_POP3_HOST');
  const popUser = envValue('MAXER_EMAIL_POP3_USER');
  const popPassword = process.env.MAXER_EMAIL_POP3_PASSWORD;
  if (popHost && popUser && popPassword) {
    totals.configured++;
    try {
      const result = await syncPop3Mailbox(popHost, mailboxPort('MAXER_EMAIL_POP3_PORT', 995), popUser, popPassword, limit);
      totals.checked += result.checked; totals.imported += result.imported; totals.failed += result.failed;
    } catch { totals.failed++; }
  }
  return totals;
}
