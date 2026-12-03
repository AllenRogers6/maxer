#!/usr/bin/env node
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

function option(name) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : null;
}
function fail(message) {
  process.stderr.write(message + '\n');
  process.exitCode = 1;
}
function safeEqual(left, right) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
function updateEnvFile(values) {
  const path = resolve(process.cwd(), process.env.MAXER_ENV_FILE?.trim() || '.env');
  let source = '';
  try { if (existsSync(path)) source = readFileSync(path, 'utf8'); }
  catch { throw new Error('Could not read the configured environment file.'); }
  if (source.length > 1024 * 1024) throw new Error('Environment file exceeds the 1 MiB safety limit.');
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  for (const [key, value] of Object.entries(values)) {
    const line = key + '=' + JSON.stringify(value);
    const expression = new RegExp('^(?:export\\s+)?' + key + '\\s*=');
    const index = lines.findIndex((item) => expression.test(item));
    if (index >= 0) lines[index] = line;
    else lines.push(line);
  }
  const temporary = path + '.maxer-tmp';
  try {
    writeFileSync(temporary, lines.join('\n').replace(/\n*$/, '\n'), { encoding: 'utf8', mode: 0o600 });
    chmodSync(temporary, 0o600);
    renameSync(temporary, path);
    chmodSync(path, 0o600);
  } catch {
    throw new Error('Could not write OAuth credentials securely. Check the environment-file permissions and disk space.');
  }
}
function openBrowser(url) {
  const command = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['rundll32.exe', ['url.dll,FileProtocolHandler', url]]
    : ['xdg-open', [url]];
  try {
    const child = spawn(command[0], command[1], { detached: true, stdio: 'ignore' });
    child.once('error', () => {});
    child.unref();
  } catch {}
}

const protocolArg = option('--protocol')?.toUpperCase();
const provider = option('--provider')?.toLowerCase();
const email = option('--email')?.trim();
if (!['IMAP', 'POP3'].includes(protocolArg ?? '') || !['google', 'microsoft'].includes(provider ?? '') || !email || email.length > 320 || /[\r\n\0]/.test(email)) {
  fail('Usage: npm run authorize:mailbox -- --protocol imap|pop3 --provider google|microsoft --email you@example.com');
  process.exit(2);
}
const protocol = protocolArg;
const prefix = 'MAXER_EMAIL_' + protocol;
const clientId = process.env[prefix + '_OAUTH_CLIENT_ID']?.trim();
const clientSecret = process.env[prefix + '_OAUTH_CLIENT_SECRET']?.trim();
if (!clientId || clientId.length > 512 || /[\r\n\0]/.test(clientId)) {
  fail('Set ' + prefix + '_OAUTH_CLIENT_ID in .env before starting authorization.');
  process.exit(2);
}
if (clientSecret && /[\r\n\0]/.test(clientSecret)) {
  fail('The OAuth client secret contains invalid characters.');
  process.exit(2);
}

const port = Number(process.env.MAXER_MAILBOX_OAUTH_REDIRECT_PORT ?? 8765);
if (!Number.isInteger(port) || port < 1024 || port > 65535) {
  fail('MAXER_MAILBOX_OAUTH_REDIRECT_PORT must be a valid unprivileged TCP port.');
  process.exit(2);
}
const authorizationUrl = provider === 'google'
  ? 'https://accounts.google.com/o/oauth2/v2/auth'
  : 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const tokenUrl = provider === 'google'
  ? 'https://oauth2.googleapis.com/token'
  : 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const host = provider === 'google'
  ? (protocol === 'IMAP' ? 'imap.gmail.com' : 'pop.gmail.com')
  : 'outlook.office365.com';
const mailboxPort = protocol === 'IMAP' ? 993 : 995;
const scope = provider === 'google'
  ? 'https://mail.google.com/'
  : 'offline_access https://outlook.office.com/' + (protocol === 'IMAP' ? 'IMAP.AccessAsUser.All' : 'POP.AccessAsUser.All');
const redirectUri = 'http://127.0.0.1:' + port + '/oauth/callback';
const state = randomBytes(32).toString('base64url');
const verifier = randomBytes(48).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const authorization = new URL(authorizationUrl);
authorization.search = new URLSearchParams({
  client_id: clientId,
  response_type: 'code',
  redirect_uri: redirectUri,
  response_mode: 'query',
  scope,
  state,
  code_challenge: challenge,
  code_challenge_method: 'S256',
  login_hint: email,
  prompt: 'consent',
  ...(provider === 'google' ? { access_type: 'offline', include_granted_scopes: 'true' } : {})
}).toString();

let timeout;
let server;
try {
  const authorizationResult = new Promise((resolveResult, rejectResult) => {
    server = createServer((request, response) => {
      const callback = new URL(request.url ?? '/', redirectUri);
      if (request.method !== 'GET' || callback.pathname !== '/oauth/callback') {
        response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('Not found');
        return;
      }
      const returnedState = callback.searchParams.get('state') ?? '';
      if (!safeEqual(returnedState, state)) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('OAuth state validation failed. You can close this tab.');
        rejectResult(new Error('OAuth state validation failed.'));
        return;
      }
      const providerError = callback.searchParams.get('error');
      if (providerError) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('Mailbox authorization was denied. You can close this tab.');
        rejectResult(new Error('The provider denied mailbox authorization: ' + providerError.slice(0, 100)));
        return;
      }
      const code = callback.searchParams.get('code');
      if (!code || code.length > 4096 || /[\r\n\0]/.test(code)) {
        response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
        response.end('The authorization code was missing or invalid. You can close this tab.');
        rejectResult(new Error('The OAuth callback did not contain a valid authorization code.'));
        return;
      }
      response.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'"
      });
      response.end('<!doctype html><meta charset="utf-8"><title>Maxer mailbox connected</title><p>Mailbox authorization completed. Return to the Maxer terminal.</p>');
      resolveResult(code);
    });
    server.on('error', rejectResult);
    server.listen(port, '127.0.0.1', () => {
      process.stdout.write('Opening the provider sign-in page. Complete consent in your browser.\n');
      process.stdout.write('Authorization URL: ' + authorization.toString() + '\n');
      openBrowser(authorization.toString());
    });
    timeout = setTimeout(() => rejectResult(new Error('Mailbox authorization timed out after five minutes.')), 5 * 60 * 1000);
  });
  const code = await authorizationResult;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: verifier,
    ...(clientSecret ? { client_secret: clientSecret } : {})
  });
  const response = await fetch(tokenUrl, {
    method: 'POST',
    redirect: 'error',
    cache: 'no-store',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body,
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error('OAuth code exchange failed with HTTP ' + response.status + '.');
  const payload = await response.json();
  if (!payload || typeof payload !== 'object' || typeof payload.refresh_token !== 'string' ||
      !payload.refresh_token || payload.refresh_token.length > 8192 ||
      /[\r\n\0]/.test(payload.refresh_token)) {
    throw new Error('The provider did not issue a usable refresh token. Check offline access and mailbox scopes.');
  }
  const values = {
    [prefix + '_HOST']: host,
    [prefix + '_PORT']: String(mailboxPort),
    [prefix + '_USER']: email,
    [prefix + '_OAUTH_CLIENT_ID']: clientId,
    [prefix + '_OAUTH_REFRESH_TOKEN']: payload.refresh_token,
    [prefix + '_OAUTH_TOKEN_URL']: tokenUrl,
    ...(clientSecret ? { [prefix + '_OAUTH_CLIENT_SECRET']: clientSecret } : {})
  };
  updateEnvFile(values);
  process.stdout.write('Mailbox OAuth authorization saved to ' + (process.env.MAXER_ENV_FILE?.trim() || '.env') + ' with file mode 0600.\n');
  process.stdout.write('Protocol: ' + protocol + '; provider: ' + provider + '; mailbox: ' + email + '.\n');
  process.stdout.write('Restart Maxer completely to reload the saved mailbox configuration and begin synchronization. Ensure the exact sender allowlist is configured.\n');
} catch (error) {
  fail(error instanceof Error ? error.message : 'Mailbox authorization failed.');
} finally {
  if (timeout) clearTimeout(timeout);
  if (server?.listening) await new Promise((resolveClose) => server.close(resolveClose));
}
