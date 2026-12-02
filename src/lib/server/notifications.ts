import { randomUUID } from 'node:crypto';
import tls from 'node:tls';
import { getDatabase } from './db/index.js';

export interface NotificationSettings {
  browserEnabled: boolean;
  emailEnabled: boolean;
  emailAddress: string;
  notifyNewJobs: boolean;
  notifyActionRequired: boolean;
}
export interface UserNotification {
  id: string;
  kind: 'new_jobs' | 'action_required' | 'system';
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}
const now = () => new Date().toISOString();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmailDeliveryConfigured(): boolean {
  return Boolean(process.env.MAXER_SMTP_HOST?.trim() &&
    process.env.MAXER_SMTP_USER?.trim() &&
    process.env.MAXER_SMTP_PASSWORD &&
    (process.env.MAXER_SMTP_FROM?.trim() || process.env.MAXER_SMTP_USER?.trim()));
}

export function getNotificationSettings(): NotificationSettings {
  const row = getDatabase().sqlite.prepare(
    'SELECT browser_notifications_enabled AS browserEnabled, email_notifications_enabled AS emailEnabled, notification_email AS emailAddress, notify_new_jobs AS notifyNewJobs, notify_action_required AS notifyActionRequired FROM preferences WHERE id = 1'
  ).get() as { browserEnabled: number; emailEnabled: number; emailAddress: string | null; notifyNewJobs: number; notifyActionRequired: number } | undefined;
  return {
    browserEnabled: row?.browserEnabled === 1,
    emailEnabled: row?.emailEnabled === 1,
    emailAddress: row?.emailAddress ?? '',
    notifyNewJobs: row?.notifyNewJobs !== 0,
    notifyActionRequired: row?.notifyActionRequired !== 0
  };
}

export function updateNotificationSettings(input: NotificationSettings): NotificationSettings {
  const emailAddress = input.emailAddress.trim().toLowerCase();
  if (input.emailEnabled && (!isEmailDeliveryConfigured() || !emailPattern.test(emailAddress))) {
    throw new Error(!isEmailDeliveryConfigured()
      ? 'Configure MAXER_SMTP_HOST, MAXER_SMTP_USER, MAXER_SMTP_PASSWORD, and MAXER_SMTP_FROM in .env before enabling email alerts.'
      : 'Enter a valid email address for notifications.');
  }
  if (emailAddress && !emailPattern.test(emailAddress)) throw new Error('Enter a valid email address or leave it blank.');
  getDatabase().sqlite.prepare(
    'UPDATE preferences SET browser_notifications_enabled = ?, email_notifications_enabled = ?, notification_email = ?, notify_new_jobs = ?, notify_action_required = ?, updated_at = ? WHERE id = 1'
  ).run(input.browserEnabled ? 1 : 0, input.emailEnabled ? 1 : 0, emailAddress || null, input.notifyNewJobs ? 1 : 0, input.notifyActionRequired ? 1 : 0, now());
  return getNotificationSettings();
}

export function createUserNotification(input: {
  kind: UserNotification['kind']; title: string; body: string; href?: string | null; dedupeKey: string;
}): string | null {
  const settings = getNotificationSettings();
  if (input.kind === 'new_jobs' && !settings.notifyNewJobs) return null;
  if (input.kind === 'action_required' && !settings.notifyActionRequired) return null;
  const title = input.title.trim().slice(0, 160);
  const body = input.body.trim().slice(0, 1000);
  if (!title || !body) return null;
  const id = randomUUID();
  const client = getDatabase().sqlite;
  client.prepare("DELETE FROM notifications WHERE created_at < datetime('now','-90 days')").run();
  const result = client.prepare(
    'INSERT OR IGNORE INTO notifications (id, kind, title, body, href, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.kind, title, body, input.href ?? null, input.dedupeKey.slice(0, 240), now());
  return result.changes ? id : null;
}

export function listUserNotifications(input: { after?: string; unreadOnly?: boolean; kind?: UserNotification['kind']; limit?: number } = {}): UserNotification[] {
  const limit = Math.max(1, Math.min(50, Math.floor(input.limit ?? 25)));
  const clauses: string[] = [];
  const values: Array<string | number> = [];
  if (input.after) {
    const timestamp = Date.parse(input.after);
    if (Number.isFinite(timestamp)) {
      clauses.push('created_at > ?');
      values.push(new Date(timestamp).toISOString());
    }
  }
  if (input.unreadOnly) clauses.push('read_at IS NULL');
  if (input.kind) { clauses.push('kind = ?'); values.push(input.kind); }
  const where = clauses.length ? ' WHERE ' + clauses.join(' AND ') : '';
  return getDatabase().sqlite.prepare(
    'SELECT id, kind, title, body, href, read_at AS readAt, created_at AS createdAt FROM notifications' + where + ' ORDER BY created_at DESC LIMIT ?'
  ).all(...values, limit) as UserNotification[];
}

export function markUserNotificationRead(id: string): boolean {
  return getDatabase().sqlite.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ?').run(now(), id).changes > 0;
}

function smtpResponseReader(socket: tls.TLSSocket): () => Promise<{ code: number; text: string }> {
  let buffer = '';
  let lines: string[] = [];
  const queue: Array<{ code: number; text: string }> = [];
  const waiters: Array<(value: { code: number; text: string }) => void> = [];
  const drain = () => {
    while (true) {
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      const line = buffer.slice(0, newline).replace(/\r$/, '');
      buffer = buffer.slice(newline + 1);
      lines.push(line);
      if (/^\d{3} /.test(line)) {
        const response = { code: Number(line.slice(0, 3)), text: lines.join('\n') };
        lines = [];
        const waiter = waiters.shift();
        if (waiter) waiter(response); else queue.push(response);
      }
    }
  };
  socket.on('data', (chunk: Buffer) => { buffer += chunk.toString('utf8'); drain(); });
  socket.on('error', () => {
    const response = { code: 599, text: 'SMTP connection error.' };
    for (const waiter of waiters.splice(0)) waiter(response);
  });
  return () => new Promise((resolve) => {
    const response = queue.shift();
    if (response) resolve(response); else waiters.push(resolve);
  });
}

async function sendSmtpMail(to: string, subject: string, body: string): Promise<void> {
  const host = process.env.MAXER_SMTP_HOST?.trim();
  const port = Number(process.env.MAXER_SMTP_PORT ?? '465');
  const username = process.env.MAXER_SMTP_USER?.trim();
  const password = process.env.MAXER_SMTP_PASSWORD;
  const from = (process.env.MAXER_SMTP_FROM?.trim() || username || '').trim();
  if (!host || !username || !password || !from || !Number.isInteger(port) || port !== 465) {
    throw new Error('SMTP is not configured. Maxer currently supports implicit TLS SMTP on port 465.');
  }
  if (!emailPattern.test(to) || !emailPattern.test(from) || /[\r\n<>]/.test(to + from)) {
    throw new Error('SMTP sender or recipient address is invalid.');
  }
  const socket = tls.connect({ host, port, servername: host, rejectUnauthorized: true });
  const read = smtpResponseReader(socket);
  socket.setTimeout(15000, () => socket.destroy(new Error('SMTP connection timed out.')));
  await new Promise<void>((resolve, reject) => {
    socket.once('secureConnect', resolve);
    socket.once('error', reject);
  });
  const expect = async (command: string | null, accepted: number[]) => {
    if (command !== null) socket.write(command + '\r\n');
    const response = await read();
    if (!accepted.includes(response.code)) throw new Error('SMTP rejected a message step (' + response.code + ').');
    return response;
  };
  try {
    await expect(null, [220]);
    await expect('EHLO maxer.local', [250]);
    const auth = Buffer.from('\0' + username + '\0' + password).toString('base64');
    await expect('AUTH PLAIN ' + auth, [235, 503]);
    await expect('MAIL FROM:<' + from + '>', [250]);
    await expect('RCPT TO:<' + to + '>', [250, 251]);
    await expect('DATA', [354]);
    const encodedSubject = '=?UTF-8?B?' + Buffer.from(subject).toString('base64') + '?=';
    const safeBody = body.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    socket.write(
      'From: ' + from + '\r\nTo: ' + to + '\r\nSubject: ' + encodedSubject +
      '\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n' +
      'Content-Transfer-Encoding: 8bit\r\n\r\n' + safeBody + '\r\n.\r\n'
    );
    const sent = await read();
    if (sent.code !== 250) throw new Error('SMTP could not queue the notification email (' + sent.code + ').');
    await expect('QUIT', [221]);
  } finally {
    socket.end();
  }
}

export async function sendPendingEmailNotifications(): Promise<{ sent: number; configured: boolean }> {
  const settings = getNotificationSettings();
  if (!settings.emailEnabled || !settings.emailAddress || !isEmailDeliveryConfigured()) return { sent: 0, configured: isEmailDeliveryConfigured() };
  const client = getDatabase().sqlite;
  const timestamp = now();
  const rows = client.transaction(() => {
    const pending = client.prepare(
      "SELECT id, kind, title, body, href FROM notifications WHERE email_sent_at IS NULL AND email_attempts < 3 AND julianday(created_at) >= julianday('now','-7 days') AND (email_attempted_at IS NULL OR julianday(email_attempted_at) <= julianday('now','-2 minutes')) ORDER BY created_at LIMIT 20"
    ).all() as Array<{ id: string; kind: string; title: string; body: string; href: string | null }>;
    const reserved: typeof pending = [];
    const reserve = client.prepare("UPDATE notifications SET email_attempted_at = ?, email_attempts = email_attempts + 1, email_error = NULL WHERE id = ? AND email_sent_at IS NULL AND email_attempts < 3 AND (email_attempted_at IS NULL OR julianday(email_attempted_at) <= julianday('now','-2 minutes'))");
    for (const row of pending) {
      if (reserve.run(timestamp, row.id).changes === 1) reserved.push(row);
    }
    return reserved;
  }).immediate();
  if (!rows.length) return { sent: 0, configured: true };
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const content = rows.map((row) =>
    '[' + row.kind.replaceAll('_', ' ').toUpperCase() + '] ' + row.title + '\n' + row.body +
    (row.href ? '\nOpen Maxer: ' + row.href : '')
  ).join('\n\n---\n\n');
  try {
    await sendSmtpMail(settings.emailAddress, 'Maxer updates (' + rows.length + ')', content);
    client.prepare('UPDATE notifications SET email_sent_at = ?, email_error = NULL WHERE id IN (' + placeholders + ')').run(now(), ...ids);
    return { sent: rows.length, configured: true };
  } catch (error) {
    const message = (error instanceof Error ? error.message : 'SMTP delivery failed.').slice(0, 250);
    client.prepare('UPDATE notifications SET email_error = ? WHERE id IN (' + placeholders + ')').run(message, ...ids);
    return { sent: 0, configured: true };
  }
}
