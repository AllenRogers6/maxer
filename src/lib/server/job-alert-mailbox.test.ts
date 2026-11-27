import assert from 'node:assert/strict';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Duplex } from 'node:stream';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TLSSocket } from 'node:tls';
import { buildXOAuth2Payload, clearMailboxOAuthTokenCacheForTests, matchApplicationConfirmationEmail, shouldMarkApplicationConfirmationEmailScanned, parseImapSearchUids, parsePop3UidList, resolveMailboxAuth, setMailboxSocketFactoryForTests, syncImapMailbox, syncPop3Mailbox } from './job-alert-mailbox.js';

const mailboxSource = readFileSync(new URL('./job-alert-mailbox.ts', import.meta.url), 'utf8');
const migrationRegistry = readFileSync(new URL('./db/index.ts', import.meta.url), 'utf8');
const scanMigration = readFileSync(new URL('../../../drizzle/0096_mailbox_confirmation_scan_state.sql', import.meta.url), 'utf8');

describe('employer submission confirmation email matching', () => {
  it('registers and persists a one-time confirmation scan marker', () => {
    expect(migrationRegistry).toContain("'0096_mailbox_confirmation_scan_state.sql'");
    expect(scanMigration).toContain('ADD COLUMN confirmation_scanned_at TEXT');
    expect(mailboxSource).toContain('function messageConfirmationScanned(');
    expect(mailboxSource).toContain('function markMessageConfirmationScanned(');
    expect(mailboxSource).toContain('markMessageConfirmationScanned(mailboxKey, uid)');
    expect(mailboxSource).toContain('messageConfirmationScanned(key, uid)');
    expect(mailboxSource).toContain('Supplemental email matching must not block normal mailbox ingestion.');
    const scan = mailboxSource.slice(
      mailboxSource.indexOf('if (!messageConfirmationScanned(mailboxKey, uid))'),
      mailboxSource.indexOf('if (priorUidProcessed)', mailboxSource.indexOf('if (!messageConfirmationScanned(mailboxKey, uid))'))
    );
    expect(scan).toContain('captureApplicationConfirmationEmail({ mailboxKey, uid, contentHash: hash, parsed, raw })');
    expect(scan).toContain('markMessageConfirmationScanned(mailboxKey, uid)');
    expect(scan).toContain('if (captureApplicationConfirmationEmail');
  });

  it('keeps delayed confirmation matching enabled after a run is marked submitted', () => {
    expect(mailboxSource).toContain("r.status IN ('uncertain','approved','submitting','submitted')");
    expect(mailboxSource).toContain("run.status === 'approved' || run.status === 'submitting'");
  });

  it('defers scans briefly when no submission run is visible yet', () => {
    const messageDate = '2026-11-21T12:00:00.000Z';
    const now = Date.parse(messageDate);
    expect(shouldMarkApplicationConfirmationEmailScanned({ messageDate, matchingRunCount: 0, pendingMatchingRunCount: 0, now: now + 119_000 })).toBe(false);
    expect(shouldMarkApplicationConfirmationEmailScanned({ messageDate, matchingRunCount: 0, pendingMatchingRunCount: 0, now: now + 120_000 })).toBe(true);
  });

  it('defers ambiguous matches while a submission is still in flight', () => {
    const messageDate = '2026-11-21T12:00:00.000Z';
    expect(shouldMarkApplicationConfirmationEmailScanned({ messageDate, matchingRunCount: 2, pendingMatchingRunCount: 1 })).toBe(false);
    expect(shouldMarkApplicationConfirmationEmailScanned({ messageDate, matchingRunCount: 2, pendingMatchingRunCount: 0 })).toBe(true);
  });

  it('writes the scan marker only in the successful reconciliation branch', () => {
    const importFlow = mailboxSource.slice(
      mailboxSource.indexOf('async function importRawMessage'),
      mailboxSource.indexOf('function popWrite', mailboxSource.indexOf('async function importRawMessage'))
    );
    expect(importFlow.match(/markMessageConfirmationScanned\(mailboxKey, uid\)/g)).toHaveLength(1);
    expect(importFlow).toContain('if (captureApplicationConfirmationEmail');
  });

  it('matches only a post-attempt confirmation that names both the employer and role', () => {
    const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
    const messageDate = new Date().toISOString();
    expect(matchApplicationConfirmationEmail({
      subject: 'Application received — Senior Software Engineer at Example Systems',
      text: 'Thank you for applying. We received your application for Senior Software Engineer at Example Systems.',
      html: '',
      employerName: 'Example Systems, Inc.',
      jobTitle: 'Senior Software Engineer',
      startedAt,
      messageDate
    })).toEqual(['confirmation_language', 'employer_name_match', 'job_title_match', 'message_after_submission_attempt']);
  });

  it('rejects generic receipts, unmatched employers, unmatched roles, and out-of-window mail', () => {
    const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
    const messageDate = new Date().toISOString();
    const base = {
      subject: 'Application received',
      text: 'We received your application for Senior Software Engineer at Example Systems.',
      html: '',
      employerName: 'Example Systems',
      jobTitle: 'Senior Software Engineer',
      startedAt,
      messageDate
    };
    expect(matchApplicationConfirmationEmail({ ...base, text: 'Thanks for your message.' })).toBeNull();
    expect(matchApplicationConfirmationEmail({ ...base, employerName: 'Other Employer' })).toBeNull();
    expect(matchApplicationConfirmationEmail({ ...base, jobTitle: 'Product Designer' })).toBeNull();
    expect(matchApplicationConfirmationEmail({
      ...base,
      messageDate: new Date(Date.now() - 16 * 24 * 60 * 60_000).toISOString()
    })).toBeNull();
  });
});

describe('job-alert mailbox protocol parsing', () => {
  it('extracts unique numeric IMAP UIDs from untagged search responses', () => {
    expect(parseImapSearchUids([
      '* SEARCH 12 14 14 100',
      'A0003 OK SEARCH completed',
      '* SEARCH 101'
    ])).toEqual(['12', '14', '100', '101']);
  });

  it('parses POP3 UIDL entries and rejects malformed lines', () => {
    expect(parsePop3UidList([
      '1 <first@example.com>',
      '2 stable-uid-2',
      'bad uid',
      '3 has spaces here'
    ])).toEqual([
      { messageNumber: 1, uid: '<first@example.com>' },
      { messageNumber: 2, uid: 'stable-uid-2' }
    ]);
  });
  
  it('builds a valid XOAUTH2 SASL payload', () => {
    const decoded = Buffer.from(buildXOAuth2Payload('user@example.com', 'access-token'), 'base64').toString('utf8');
    expect(decoded).toBe('user=user@example.com\x01auth=Bearer access-token\x01\x01');
  });

  it('rejects control characters and oversized OAuth credentials', () => {
    expect(() => buildXOAuth2Payload('user\r\nAUTH', 'token')).toThrow('invalid');
    expect(() => buildXOAuth2Payload('user@example.com', 'x'.repeat(8193))).toThrow('invalid');
  });
});


const originalEnvFile = process.env.MAXER_ENV_FILE;
const originalMailboxEnv = new Map<string, string | undefined>();
const mailboxEnvKeys = [
  'MAXER_EMAIL_IMAP_HOST', 'MAXER_EMAIL_IMAP_PORT', 'MAXER_EMAIL_IMAP_USER',
  'MAXER_EMAIL_IMAP_PASSWORD', 'MAXER_EMAIL_IMAP_ACCESS_TOKEN',
  'MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN', 'MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID',
  'MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET', 'MAXER_EMAIL_IMAP_OAUTH_TOKEN_URL',
  'MAXER_EMAIL_POP3_HOST', 'MAXER_EMAIL_POP3_PORT', 'MAXER_EMAIL_POP3_USER',
  'MAXER_EMAIL_POP3_PASSWORD', 'MAXER_EMAIL_POP3_ACCESS_TOKEN',
  'MAXER_EMAIL_POP3_OAUTH_REFRESH_TOKEN', 'MAXER_EMAIL_POP3_OAUTH_CLIENT_ID',
  'MAXER_EMAIL_POP3_OAUTH_CLIENT_SECRET', 'MAXER_EMAIL_POP3_OAUTH_TOKEN_URL'
];
for (const key of mailboxEnvKeys) originalMailboxEnv.set(key, process.env[key]);

afterEach(() => {
  setMailboxSocketFactoryForTests(null);
  clearMailboxOAuthTokenCacheForTests();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  if (originalEnvFile === undefined) delete process.env.MAXER_ENV_FILE;
  else process.env.MAXER_ENV_FILE = originalEnvFile;
  for (const [key, value] of originalMailboxEnv) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function createMockMailboxSocket(
  greeting: string,
  onCommand: (command: string, send: (value: string) => void) => void
): TLSSocket {
  let pending = '';
  let socket: Duplex;
  socket = new Duplex({
    read() {},
    write(chunk, _encoding, callback) {
      pending += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      while (true) {
        const end = pending.indexOf('\r\n');
        if (end < 0) break;
        const command = pending.slice(0, end);
        pending = pending.slice(end + 2);
        onCommand(command, (value) => socket.push(value));
      }
      callback();
    }
  });
  socket.push(greeting);
  return socket as unknown as TLSSocket;
}

describe('mailbox OAuth refresh and IMAP/POP3 XOAUTH2 exchanges', () => {
  it('refreshes an OAuth access token without requiring a client secret for a public client', async () => {
    process.env.MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN = 'refresh-token';
    process.env.MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID = 'public-client';
    delete process.env.MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET;
    const fetchMock = vi.fn(async (_input: URL | RequestInfo, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      assert.ok(body.includes('grant_type=refresh_token'));
      assert.ok(body.includes('client_id=public-client'));
      assert.ok(body.includes('refresh_token=refresh-token'));
      return new Response(JSON.stringify({ access_token: 'fresh-access-token', expires_in: 3600 }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    await expect(resolveMailboxAuth('IMAP')).resolves.toEqual({
      mode: 'oauth2',
      accessToken: 'fresh-access-token'
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await resolveMailboxAuth('IMAP');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });


  it('persists provider-rotated refresh tokens with restrictive file permissions', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-mailbox-oauth-rotation-'));
    try {
      const envFile = join(directory, '.env');
      process.env.MAXER_ENV_FILE = envFile;
      process.env.MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN = 'previous-refresh-token';
      process.env.MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID = 'native-client';
      delete process.env.MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET;
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
        access_token: 'rotated-access-token',
        refresh_token: 'rotated-refresh-token',
        expires_in: 3600
      }), { status: 200, headers: { 'content-type': 'application/json' } })));
      await expect(resolveMailboxAuth('IMAP')).resolves.toEqual({
        mode: 'oauth2',
        accessToken: 'rotated-access-token'
      });
      expect(readFileSync(envFile, 'utf8')).toContain(
        'MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN="rotated-refresh-token"'
      );
      expect(statSync(envFile).mode & 0o777).toBe(0o600);
      expect(process.env.MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN).toBe('rotated-refresh-token');
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });


  it('refreshes an access token after its cached expiration window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-16T12:00:00.000Z'));
    process.env.MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN = 'refresh-token';
    process.env.MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID = 'native-client';
    let refreshCount = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      refreshCount++;
      return new Response(JSON.stringify({
        access_token: 'access-token-' + refreshCount,
        expires_in: 120
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }));
    await expect(resolveMailboxAuth('IMAP')).resolves.toEqual({ mode: 'oauth2', accessToken: 'access-token-1' });
    await vi.advanceTimersByTimeAsync(61000);
    await expect(resolveMailboxAuth('IMAP')).resolves.toEqual({ mode: 'oauth2', accessToken: 'access-token-2' });
    expect(refreshCount).toBe(2);
  });

  it('reports refresh-token expiry without leaking the provider response body', async () => {
    process.env.MAXER_EMAIL_POP3_OAUTH_REFRESH_TOKEN = 'expired-refresh-token';
    process.env.MAXER_EMAIL_POP3_OAUTH_CLIENT_ID = 'mailbox-client';
    process.env.MAXER_EMAIL_POP3_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"invalid_grant","error_description":"secret details"}', {
      status: 400,
      headers: { 'content-type': 'application/json' }
    })));
    await expect(resolveMailboxAuth('POP3')).rejects.toThrow('HTTP 400');
    await expect(resolveMailboxAuth('POP3')).rejects.not.toThrow('secret details');
  });

  it('completes an IMAP XOAUTH2 authentication, mailbox selection, UID search, and logout exchange', async () => {
    const commands: string[] = [];
    let awaitingPayload = false;
    setMailboxSocketFactoryForTests(async (host, port) => {
      assert.equal(host, 'imap.mock.test');
      assert.equal(port, 993);
      return createMockMailboxSocket('* OK mock IMAP ready\r\n', (command, send) => {
        commands.push(command);
        if (command === 'M0001 AUTHENTICATE XOAUTH2') { awaitingPayload = true; send('+ \r\n'); }
        else if (awaitingPayload) {
          awaitingPayload = false;
          assert.equal(Buffer.from(command, 'base64').toString('utf8'), 'user=mailbox@example.com\x01auth=Bearer mock-imap-token\x01\x01');
          send('M0001 OK authenticated\r\n');
        } else if (command === 'M0002 SELECT "INBOX"') {
          send('* 0 EXISTS\r\n* OK [UIDVALIDITY 77] UIDs valid\r\nM0002 OK selected\r\n');
        } else if (command === 'M0003 UID SEARCH ALL') send('* SEARCH\r\nM0003 OK search complete\r\n');
        else if (command === 'M0004 LOGOUT') send('* BYE logging out\r\nM0004 OK logout complete\r\n');
        else throw new Error('Unexpected IMAP command: ' + command);
      });
    });
    await expect(syncImapMailbox(
      'imap.mock.test', 993, 'mailbox@example.com',
      { mode: 'oauth2', accessToken: 'mock-imap-token' }, 'INBOX', 10
    )).resolves.toEqual({ checked: 0, imported: 0, failed: 0 });
    expect(commands).toContain('M0001 AUTHENTICATE XOAUTH2');
    expect(commands).toContain('M0002 SELECT "INBOX"');
    expect(commands).toContain('M0003 UID SEARCH ALL');
    expect(commands).toContain('M0004 LOGOUT');
  });

  it('completes a POP3 XOAUTH2 authentication, UIDL listing, and quit exchange', async () => {
    const commands: string[] = [];
    let awaitingPayload = false;
    setMailboxSocketFactoryForTests(async (host, port) => {
      assert.equal(host, 'pop.mock.test');
      assert.equal(port, 995);
      return createMockMailboxSocket('+OK mock POP3 ready\r\n', (command, send) => {
        commands.push(command);
        if (command === 'AUTH XOAUTH2') { awaitingPayload = true; send('+ \r\n'); }
        else if (awaitingPayload) {
          awaitingPayload = false;
          assert.equal(Buffer.from(command, 'base64').toString('utf8'), 'user=mailbox@example.com\x01auth=Bearer mock-pop3-token\x01\x01');
          send('+OK authenticated\r\n');
        } else if (command === 'UIDL') send('+OK UID list follows\r\n.\r\n');
        else if (command === 'QUIT') send('+OK goodbye\r\n');
        else throw new Error('Unexpected POP3 command: ' + command);
      });
    });
    await expect(syncPop3Mailbox(
      'pop.mock.test', 995, 'mailbox@example.com',
      { mode: 'oauth2', accessToken: 'mock-pop3-token' }, 10
    )).resolves.toEqual({ checked: 0, imported: 0, failed: 0 });
    expect(commands).toContain('AUTH XOAUTH2');
    expect(commands).toContain('UIDL');
    expect(commands).toContain('QUIT');
  });
});
