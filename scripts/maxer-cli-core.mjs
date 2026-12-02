// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
import { randomUUID } from 'node:crypto';
import {
  chmodSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync,
  renameSync, unlinkSync, writeFileSync
} from 'node:fs';
import { basename, dirname, join, resolve as resolvePath } from 'node:path';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const RESOURCE_PATHS = Object.freeze({
  jobs: '/api/jobs',
  applications: '/api/applications',
  profile: '/api/profile',
  sources: '/api/sources',
  searches: '/api/searches',
  resumes: '/api/resumes',
  documents: '/api/resumes',
  'resume-builder': '/api/resumes',
  'cv-studio': '/api/resumes',
  'resume-tailorings': '/api/resume-tailorings',
  tailorings: '/api/resume-tailorings',
  'cover-letters': '/api/cover-letters',
  accounts: '/api/accounts',
  'career-workspace': '/api/career-workspace',
  'career-workspaces': '/api/career-workspace',
  'career-assessments': '/api/career-assessments',
  'career-learning-resources': '/api/career-learning-resources',
  'local-ai': '/api/local-ai',
  ai: '/api/local-ai',
  plugins: '/api/plugins',
  vault: '/api/vault',
  analytics: '/api/analytics',
  notifications: '/api/notifications',
  'coming-up': '/api/coming-up',
  preferences: '/api/preferences',
  diagnostics: '/api/diagnostics/client',
  data: '/api/data/export'
});

export const HELP = [
  'Maxer CLI',
  '',
  'Usage:',
  '  maxer [global options] <command>',
  '',
  'Core commands:',
  '  help [topic]                         Show help',
  '  version                              Show the application version',
  '  status                               Show server and owner-session status',
  '  server status|start                  Inspect or run the headless server',
  '  auth setup|login|logout|status       Manage the local owner session',
  '  config show|set-url URL              Inspect or set a loopback server URL',
  '  resources                            List all API resource groups',
  '  routes [search]                      List every discovered API endpoint',
  '  api routes [search]                  List every discovered API endpoint',
  '  api METHOD /api/path                 Call any registered local API endpoint',
  '  RESOURCE list|create|get|update|delete',
  '  backup create|restore FILE           Encrypted database backup and restore',
  '  database encryption status|enable|disable',
  '  install-shell                        Install a user-level maxer launcher',
  '  completion bash|zsh|fish             Print shell completions',
  '',
  'Common resources:',
  '  jobs applications profile sources searches resumes accounts',
  '  resume-builder cv-studio resume-tailorings cover-letters',
  '  career-workspace career-assessments career-learning-resources',
  '  local-ai plugins vault notifications coming-up analytics preferences',
  '',
  'Useful workflows:',
  '  maxer auth login',
  '  maxer jobs list',
  '  maxer jobs search --data @search.json',
  '  maxer jobs tailor JOB_ID --data \'{"intensity":"standard","template":"modern"}\'',
  '  maxer jobs cover-letter JOB_ID --data \'{"tone":"formal","targetWords":300}\'',
  '  maxer applications create --data \'{"jobId":"JOB_UUID"}\'',
  '  maxer applications update APPLICATION_ID --data @application.json',
  '  maxer profile update --data @profile.json --confirm',
  '  maxer resume-builder list',
  '  maxer resume-builder preview DOCUMENT_ID --output resume-preview.pdf',
  '  maxer cv-studio designs list',
  '  maxer resume-tailorings list',
  '  maxer cover-letters list',
  '  maxer api GET /api/diagnostics/client',
  '  maxer api POST /api/resumes --file ./resume.pdf',
  '  maxer api GET /api/data/export --output workspace-export.json',
  '  maxer backup create ./maxer-backup.sqlite',
  '  maxer database encryption status',
  '  maxer backup restore ./maxer-backup.sqlite --yes',
  '',
  'Global options:',
  '  --json                               Emit compact JSON',
  '  --raw                                Print text responses without JSON formatting',
  '  --url URL                            Override the local loopback URL',
  '  --data JSON|@FILE|-                  JSON body, file, or standard input',
  '  --file PATH                          Multipart upload; repeatable',
  '  --field NAME=VALUE                   Multipart text field; repeatable',
  '  --file-field NAME                    Multipart file field; repeatable',
  '  --header NAME=VALUE                  Authorization or X-* header; repeatable',
  '  --output PATH                        Save response bytes to a file',
  '  --timeout MS                         Request timeout from 100 to 300000 ms',
  '  --yes                                Confirm destructive or sensitive actions',
  '  --confirm                            Confirm reviewed profile/document updates',
  '  --password-stdin                     Read a password without a command-line argument',
  '',
  'Security:',
  '  The CLI only connects to loopback HTTP(S) servers. It uses the same owner',
  '  session, server validation, database encryption, worker, and approval',
  '  controls as the desktop application. It does not bypass application review.',
  ''
].join('\n');

function write(stream, value) {
  stream.write(String(value));
}

function parseOptions(args) {
  const options = { json: false, raw: false, yes: false, confirm: false, passwordStdin: false, fields: [], files: [], fileFields: [], headers: [] };
  const positional = [];
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    const next = args[index + 1];
    if (value === '--json') options.json = true;
    else if (value === '--raw') options.raw = true;
    else if (value === '--yes' || value === '-y') options.yes = true;
    else if (value === '--confirm') options.confirm = true;
    else if (value === '--password-stdin') options.passwordStdin = true;
    else if (['--url', '--data', '--file', '--field', '--file-field', '--header', '--output', '--timeout'].includes(value)) {
      if (next === undefined || next.startsWith('--')) throw new Error(value + ' requires a value.');
      index++;
      if (value === '--field') options.fields.push(next);
      else if (value === '--file') { options.files.push(next); options.file ??= next; }
      else if (value === '--file-field') { options.fileFields.push(next); options.fileField ??= next; }
      else if (value === '--header') options.headers.push(next);
      else if (value === '--timeout') {
        const timeout = Number(next);
        if (!Number.isInteger(timeout) || timeout < 100 || timeout > 300000) throw new Error('--timeout must be between 100 and 300000 milliseconds.');
        options.timeout = timeout;
      } else {
        const key = value.slice(2).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
        options[key] = next;
      }
    } else if (value.startsWith('--url=')) options.url = value.slice(6);
    else if (value.startsWith('--data=')) options.data = value.slice(7);
    else if (value.startsWith('--file=')) { options.files.push(value.slice(7)); options.file ??= value.slice(7); }
    else if (value.startsWith('--field=')) options.fields.push(value.slice(8));
    else if (value.startsWith('--header=')) options.headers.push(value.slice(9));
    else if (value.startsWith('--output=')) options.output = value.slice(9);
    else if (value.startsWith('--file-field=')) { options.fileFields.push(value.slice(13)); options.fileField ??= value.slice(13); }
    else if (value.startsWith('--timeout=')) {
      const timeout = Number(value.slice(10));
      if (!Number.isInteger(timeout) || timeout < 100 || timeout > 300000) throw new Error('--timeout must be between 100 and 300000 milliseconds.');
      options.timeout = timeout;
    } else positional.push(value);
  }
  return { options, positional };
}

export function isLocalMaxerUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) &&
      LOCAL_HOSTS.has(url.hostname.toLowerCase()) &&
      !url.username && !url.password && !url.search && !url.hash;
  } catch {
    return false;
  }
}

export function assertApiPath(path) {
  if (typeof path !== 'string' || !path.startsWith('/api/') || path.startsWith('//') ||
      path.includes('\\') || path.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('API paths must be absolute local paths beginning with /api/.');
  }
  const url = new URL(path, 'http://127.0.0.1');
  if (url.origin !== 'http://127.0.0.1') throw new Error('External API URLs are not allowed.');
  return url.pathname + url.search;
}

function readConfig(dataDirectory) {
  const path = join(dataDirectory, 'cli-config.json');
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > 16384) return {};
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writePrivateFile(path, contents) {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = path + '.' + randomUUID() + '.tmp';
  const descriptor = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(descriptor, contents, 'utf8');
    try { chmodSync(temporary, 0o600); } catch {}
  } finally {
    closeSync(descriptor);
  }
  try {
    renameSync(temporary, path);
    try { chmodSync(path, 0o600); } catch {}
  } catch (error) {
    try { unlinkSync(temporary); } catch {}
    throw error;
  }
}

function safeReadFile(path, maximumBytes = 8192) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > maximumBytes) {
    throw new Error('Refusing to read an unsafe or oversized CLI state file.');
  }
  return readFileSync(path, 'utf8');
}

async function readSession(context) {
  const path = join(context.dataDirectory, 'cli-session.enc');
  if (!existsSync(path)) return null;
  if (!await context.safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('The OS keychain is unavailable; the CLI session cannot be decrypted.');
  }
  try {
    const encrypted = Buffer.from(safeReadFile(path).trim(), 'base64');
    if (!encrypted.length) return null;
    const result = await context.safeStorage.decryptStringAsync(encrypted);
    const token = result.result;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid stored session token.');
    return token;
  } catch (error) {
    throw new Error('Could not unlock the saved CLI session. Run "maxer auth login" again.', { cause: error });
  }
}

async function writeSession(context, token) {
  if (!await context.safeStorage.isAsyncEncryptionAvailable()) {
    throw new Error('An OS-protected keychain is required to save a CLI session.');
  }
  const encrypted = await context.safeStorage.encryptStringAsync(token);
  writePrivateFile(join(context.dataDirectory, 'cli-session.enc'), encrypted.toString('base64') + '\n');
}

function clearSession(context) {
  const path = join(context.dataDirectory, 'cli-session.enc');
  try {
    const info = lstatSync(path);
    if (info.isFile() && !info.isSymbolicLink()) unlinkSync(path);
  } catch {}
}

function baseUrl(context, options) {
  const config = readConfig(context.dataDirectory);
  const value = options.url ?? config.baseURL ?? context.origin;
  if (!isLocalMaxerUrl(value)) throw new Error('Maxer URL must use HTTP(S) on localhost, 127.0.0.1, or ::1. Remote hosts are not supported.');
  return new URL(value).origin;
}

async function readJsonInput(value, context) {
  if (value === undefined) return undefined;
  let source = value;
  if (source === '-') {
    let collected = '';
    for await (const chunk of context.input) collected += chunk;
    source = collected;
  } else if (source.startsWith('@')) {
    source = readFileSync(resolvePath(source.slice(1)), 'utf8');
  }
  try {
    return JSON.parse(source);
  } catch (error) {
    throw new Error('Request data must be valid JSON or a readable @file. ' + (error instanceof Error ? error.message : String(error)), { cause: error });
  }
}

export function routePathMatches(template, path) {
  const segments = template.split('/').filter(Boolean);
  const candidate = path.split('/').filter(Boolean);
  const catchAllIndex = segments.findIndex((segment) => /^\{\.\.\.[^}]+\}$/.test(segment));
  if (catchAllIndex >= 0) {
    if (candidate.length < segments.length) return false;
    return segments.every((segment, index) =>
      index === catchAllIndex || /^\{[^}]+\}$/.test(segment) || segment === candidate[index]
    );
  }
  if (segments.length !== candidate.length) return false;
  return segments.every((segment, index) => /^\{[^}]+\}$/.test(segment) || segment === candidate[index]);
}

function readRouteManifest(context) {
  const file = join(context.appRoot, 'scripts', 'maxer-cli-routes.json');
  try {
    const parsed = JSON.parse(safeReadFile(file, 2 * 1024 * 1024));
    return Array.isArray(parsed.routes) ? parsed.routes : [];
  } catch {
    return [];
  }
}

function renderValue(value, options) {
  if (options.raw && typeof value === 'string') return value;
  return JSON.stringify(value, null, options.json ? 0 : 2);
}

async function readPassword(context, label, passwordStdin) {
  if (passwordStdin) {
    let value = '';
    for await (const chunk of context.input) value += chunk;
    return value.replace(/[\r\n]+$/, '');
  }
  if (!context.input.isTTY || typeof context.input.setRawMode !== 'function') {
    throw new Error('Password input requires a terminal. Use --password-stdin for scripted authentication.');
  }
  return new Promise((resolve, reject) => {
    const input = context.input;
    let password = '';
    write(context.output, label);
    input.setEncoding('utf8');
    input.setRawMode(true);
    input.resume();
    const finish = (error) => {
      input.setRawMode(false);
      input.pause();
      input.removeListener('data', onData);
      write(context.output, '\n');
      if (error) reject(error);
      else resolve(password);
    };
    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === '\u0003') return finish(new Error('Authentication cancelled.'));
        if (character === '\r' || character === '\n') return finish();
        if (character === '\u007f' || character === '\b') {
          password = password.slice(0, -1);
          continue;
        }
        if (character >= ' ') password += character;
      }
    };
    input.on('data', onData);
  });
}

function cookieFromResponse(response) {
  const values = typeof response.headers.getSetCookie === 'function'
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie') ?? ''];
  const cookie = values.find((value) => value.startsWith('maxer_session='));
  const match = cookie?.match(/^maxer_session=([^;]+)/);
  return match?.[1] ?? null;
}

async function requestApi(context, options, path, method = 'GET', body, extra = {}) {
  const origin = baseUrl(context, options);
  const safeMethod = SAFE_METHODS.has(method);
  const headers = new Headers({ accept: 'application/json, application/octet-stream;q=0.9, */*;q=0.8' });
  const token = extra.token === undefined ? await readSession(context) : extra.token;
  if (token) headers.set('cookie', 'maxer_session=' + token);
  if (!safeMethod) headers.set('origin', origin);

  let requestBody;
  const uploadPaths = options.files.length ? options.files : options.file ? [options.file] : [];
  if (SAFE_METHODS.has(method) && (body !== undefined || options.data !== undefined || options.file || options.files.length)) {
    throw new Error('GET, HEAD, and OPTIONS requests cannot include a body or file upload. Put filters in the query string.');
  }
  if (options.fields.length && !uploadPaths.length) throw new Error('--field requires at least one --file upload.');
  if (options.fileFields.length > uploadPaths.length) throw new Error('Each --file-field must correspond to an uploaded --file.');
  if (uploadPaths.length) {
    const form = new FormData();
    if (body && typeof body === 'object' && !Array.isArray(body)) {
      for (const [key, value] of Object.entries(body)) {
        form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    }
    for (const field of options.fields) {
      const separator = field.indexOf('=');
      if (separator < 1) throw new Error('--field must use NAME=VALUE.');
      form.append(field.slice(0, separator), field.slice(separator + 1));
    }
    let totalBytes = 0;
    for (let index = 0; index < uploadPaths.length; index++) {
      const filePath = resolvePath(uploadPaths[index]);
      const bytes = readFileSync(filePath);
      totalBytes += bytes.byteLength;
      if (totalBytes > 110 * 1024 * 1024) throw new Error('Combined uploads exceed Maxer request size limit.');
      const fileName = basename(filePath);
      const type = fileName.toLowerCase().endsWith('.pdf') ? 'application/pdf' :
        fileName.toLowerCase().endsWith('.docx') ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' :
        'application/octet-stream';
      const fieldName = options.fileFields[index] ?? options.fileField ?? 'file';
      form.append(fieldName, new Blob([bytes], { type }), fileName);
    }
    requestBody = form;
  } else if (body !== undefined) {
    requestBody = JSON.stringify(body);
    headers.set('content-type', 'application/json');
  }
  for (const value of options.headers) {
    const separator = value.indexOf('=');
    if (separator < 1) throw new Error('--header must use NAME=VALUE.');
    const name = value.slice(0, separator).trim().toLowerCase();
    if (name !== 'authorization' && !name.startsWith('x-')) {
      throw new Error('Custom headers are limited to Authorization and X-* headers; Host, Origin, Cookie, and transport headers are protected.');
    }
    if (/^x-(?:forwarded-|real-ip$|original-|host$|http-)/.test(name)) {
      throw new Error('Forwarding and host-identity headers are reserved by the local server.');
    }
    headers.set(name, value.slice(separator + 1));
  }

  if (!path.startsWith('/api/')) throw new Error('Only local /api routes can be called.');
  const timeout = AbortSignal.timeout(options.timeout ?? 30000);
  const response = await (context.fetchImpl ?? fetch)(new URL(path, origin), {
    method, headers, body: requestBody, signal: timeout, redirect: 'error'
  });
  if (response.ok && method === 'POST' && new URL(path, origin).pathname === '/api/data/delete') clearSession(context);
  const contentType = response.headers.get('content-type') ?? '';
  const bytes = Buffer.from(await response.arrayBuffer());

  if (response.status === 401 && !extra.allowUnauthorized) {
    clearSession(context);
  }
  if (extra.silent) return { ok: response.ok, status: response.status, response };

  if (options.output) {
    const outputPath = resolvePath(options.output);
    writePrivateFile(outputPath, bytes);
    if (!response.ok) {
      write(context.error, 'HTTP ' + response.status + ': response saved to ' + outputPath + '\n');
      return { ok: false, status: response.status, response };
    }
    write(context.output, 'Saved response to ' + outputPath + '\n');
    return { ok: true, status: response.status, response };
  }

  let value = bytes;
  if (contentType.includes('application/json') || contentType.includes('+json')) {
    const text = bytes.toString('utf8');
    try { value = JSON.parse(text); } catch { value = text; }
  } else if (contentType.startsWith('text/') || contentType.includes('xml')) {
    value = bytes.toString('utf8');
  }

  if (!response.ok) {
    if (response.status === 401 && extra.quietUnauthorized) return { ok: false, status: response.status, value, response };
    const message = value && typeof value === 'object'
      ? value.error ?? value.message ?? JSON.stringify(value)
      : String(value);
    if (options.json) write(context.output, JSON.stringify({ status: response.status, error: message }) + '\n');
    else write(context.error, 'HTTP ' + response.status + ': ' + message + '\n');
    if (response.status === 401) write(context.error, 'Authenticate with "maxer auth login".\n');
    return { ok: false, status: response.status, value, response };
  }

  if (Buffer.isBuffer(value)) {
    context.output.write(value);
    return { ok: true, status: response.status, value, response };
  }
  write(context.output, renderValue(value, options) + '\n');
  return { ok: true, status: response.status, value, response };
}

async function authenticate(context, options, setup) {
  const password = await readPassword(context, setup ? 'Create Maxer password: ' : 'Maxer password: ', options.passwordStdin);
  if (password.length < (setup ? 12 : 1) || password.length > 1024) throw new Error(setup ? 'Use a password between 12 and 1024 characters.' : 'Password length is invalid.');
  let confirmPassword;
  if (setup) {
    confirmPassword = options.passwordStdin ? password : await readPassword(context, 'Confirm password: ', false);
    if (password !== confirmPassword) throw new Error('Passwords do not match.');
  }
  const path = setup ? '/api/auth/setup' : '/api/auth/login';
  const body = setup ? { password, confirmPassword } : { password };
  const result = await requestApi(context, options, path, 'POST', body, {
    ...(setup ? { token: null } : {}),
    allowUnauthorized: true
  });
  if (!result.ok) return false;
  const token = cookieFromResponse(result.response);
  if (!token) throw new Error('Maxer did not return an authenticated session cookie.');
  await writeSession(context, token);
  write(context.output, setup ? 'Maxer owner account created and CLI authenticated.\n' : 'CLI authenticated.\n');
  return true;
}

async function apiRequest(context, options, positional) {
  const args = [...positional];
  let method = 'GET';
  let path;
  if (args[0] && SAFE_METHODS.has(args[0].toUpperCase()) || ['POST', 'PUT', 'PATCH', 'DELETE'].includes(args[0]?.toUpperCase())) {
    method = args.shift().toUpperCase();
    path = args.shift();
  } else {
    path = args.shift();
  }
  if (!path) throw new Error('Usage: maxer api [GET|POST|PUT|PATCH|DELETE] /api/path [--data JSON].');
  if (!['GET', 'HEAD', 'OPTIONS', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) throw new Error('Unsupported HTTP method.');
  path = assertApiPath(path);
  if (args.length) throw new Error('Unexpected API arguments: ' + args.join(' '));
  let body = await readJsonInput(options.data, context);
  const normalizedPath = path.split('?')[0].toLowerCase();
  const destructivePath = /(?:^|\/)(?:submit|submission|apply|auto-apply|approve|approval|review|final-review|delete|remove|restore|wipe|reset|revoke|uninstall|install|cancel|withdraw|purge|clear|import|send|handoff|autofill|attachments|fill|rotate-key|finalize|execute)(?:\/|$)/.test(normalizedPath);
  if ((method === 'DELETE' || (!SAFE_METHODS.has(method) && destructivePath)) && !options.yes) {
    throw new Error('This operation can change or remove workspace state. Review it and pass --yes to confirm.');
  }
  if ((options.file || options.files.length) && !['POST', 'PUT', 'PATCH'].includes(method)) {
    throw new Error('Multipart file uploads require POST, PUT, or PATCH.');
  }
  if (method === 'PUT' && normalizedPath === '/api/profile') {
    if (!options.confirm && !options.yes) throw new Error('Profile updates require --confirm after reviewing the complete profile.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Profile updates require a JSON object.');
    body.reviewed = true;
  }
  if (method === 'PATCH' && /^\/api\/applications\/[^/]+$/.test(normalizedPath) &&
      body && typeof body === 'object' && !Array.isArray(body) && body.finalReview === true &&
      !options.confirm && !options.yes) {
    throw new Error('Final application review requires --confirm after reviewing the checklist.');
  }
  if (['PUT', 'PATCH'].includes(method) &&
      /^\/api\/(?:cover-letters|resume-tailorings)\//.test(normalizedPath) &&
      body && typeof body === 'object' && !Array.isArray(body) && body.status === 'confirmed') {
    if (!options.confirm && !options.yes) throw new Error('Confirming a cover letter or tailored resume requires --confirm after reviewing the complete document.');
    body.reviewed = true;
  }
  const result = await requestApi(context, options, path, method, body);
  result.response = result.response ?? null;
  return result;
}

async function listRoutes(context, options, search) {
  const routes = readRouteManifest(context);
  if (!routes.length) throw new Error('API route catalog is missing. Rebuild Maxer or run scripts/generate-maxer-cli-routes.mjs.');
  const filtered = search
    ? routes.filter((route) => route.path.toLowerCase().includes(search.toLowerCase()) ||
      route.methods.some((method) => method.toLowerCase() === search.toLowerCase()))
    : routes;
  const value = filtered.map((route) => ({ methods: route.methods.join(', '), path: route.path }));
  if (options.json) write(context.output, JSON.stringify(value) + '\n');
  else {
    write(context.output, value.map((route) => route.methods.padEnd(22) + route.path).join('\n') + '\n');
    write(context.output, filtered.length + ' route(s)\n');
  }
  return { ok: true };
}

async function resourceCommand(context, options, resource, action, id, nestedAction, nestedId) {
  const routes = readRouteManifest(context);
  const collection = RESOURCE_PATHS[resource] ?? '/api/' + resource;
  if (!routes.some((route) => route.path === collection)) {
    throw new Error('Unknown API resource "' + resource + '". Use "maxer resources" or "maxer api routes".');
  }
  let body = await readJsonInput(options.data, context);
  const studioKind = resource === 'cv-studio' || resource === 'cv-designs' ? 'cv' : 'resume';
  let method;
  let path = collection;

  if (resource === 'jobs' && action === 'search') {
    method = 'POST';
    path = '/api/searches';
  } else if (resource === 'jobs' && ['tailor', 'cover-letter'].includes(action)) {
    if (!id) throw new Error('jobs ' + action + ' requires a job ID.');
    method = 'POST';
    path = '/api/jobs/' + encodeURIComponent(id) + (action === 'tailor' ? '/tailor' : '/cover-letter');
  } else if (resource === 'data') {
    if (action === 'export') {
      method = 'GET';
      path = '/api/data/export';
    } else if (action === 'delete') {
      if (!options.yes) throw new Error('Deleting all workspace data requires --yes.');
      method = 'POST';
      path = '/api/data/delete';
    } else {
      throw new Error('Use "maxer data export --output workspace.json" or "maxer data delete --yes --data @confirmation.json".');
    }
  } else if (resource === 'cover-letters' || resource === 'resume-tailorings') {
    if (['list', 'ls'].includes(action)) {
      method = 'GET';
    } else if (['get', 'show', 'read'].includes(action)) {
      if (!id) throw new Error(resource + ' get requires an ID.');
      method = 'GET';
      path = collection + '/' + encodeURIComponent(id);
    } else if (action === 'export' || action === 'preview') {
      if (!id) throw new Error(resource + ' ' + action + ' requires an ID.');
      method = 'GET';
      path = collection + '/' + encodeURIComponent(id) +
        (action === 'preview' && resource === 'cover-letters' ? '/export?format=pdf' :
          action === 'preview' ? '/preview' : '/export');
    } else if (resource === 'resume-tailorings' && ['create', 'add', 'new'].includes(action)) {
      method = 'POST';
    } else if (['update', 'edit', 'set'].includes(action)) {
      if (!id) throw new Error(resource + ' update requires an ID.');
      method = 'PUT';
      path = collection + '/' + encodeURIComponent(id);
    } else {
      throw new Error('Use "' + resource + ' list|get|update|export|preview". Create via "jobs cover-letter JOB_ID" or "jobs tailor JOB_ID".');
    }
  } else if (resource === 'resume-builder' || resource === 'cv-studio') {
    if (action === 'designs') {
      path = '/api/resume-builder/designs';
      if (nestedAction === 'list' || nestedAction === undefined) {
        method = 'GET';
        path += '?studioKind=' + studioKind;
      } else if (nestedAction === 'create') {
        method = 'POST';
        if (body && typeof body === 'object' && !Array.isArray(body)) body.studioKind = studioKind;
      } else if (nestedAction === 'update') {
        method = 'POST';
        if (body && typeof body === 'object' && !Array.isArray(body)) {
          body.studioKind = studioKind;
          if (nestedId && body.id === undefined) body.id = nestedId;
        }
      } else if (nestedAction === 'delete') {
        if (!nestedId) throw new Error(resource + ' designs delete requires an ID.');
        if (!options.yes) throw new Error('Delete requires --yes.');
        method = 'DELETE';
        path += '/' + encodeURIComponent(nestedId) + '?studioKind=' + studioKind;
      } else {
        throw new Error('Use "' + resource + ' designs list|create|update|delete".');
      }
    } else if (action === 'export') {
      method = 'POST';
      path = '/api/resume-builder';
    } else if (action === 'preview') {
      if (!id) throw new Error(resource + ' preview requires a saved document ID.');
      method = 'GET';
      path = '/api/resume-builder/documents/' + encodeURIComponent(id) + '/preview';
    } else if (['list', 'ls'].includes(action)) {
      method = 'GET';
      path = '/api/resume-builder/documents?studioKind=' + studioKind;
    } else if (['get', 'show', 'read'].includes(action)) {
      if (!id) throw new Error(resource + ' get requires a document ID.');
      method = 'GET';
      path = '/api/resume-builder/documents/' + encodeURIComponent(id) + '?studioKind=' + studioKind;
    } else if (['create', 'add', 'new', 'update', 'edit', 'set'].includes(action)) {
      method = 'POST';
      path = '/api/resume-builder/documents';
      if (['update', 'edit', 'set'].includes(action) && id && body && typeof body === 'object' && !Array.isArray(body) && body.id === undefined) body.id = id;
    } else {
      throw new Error('Use "' + resource + ' list|get|create|update|export|designs".');
    }
    if ((resource === 'cv-studio') && ['create', 'add', 'new', 'update', 'edit', 'set'].includes(action)) {
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.title !== 'string' || !body.title.startsWith('CV · ')) {
        throw new Error('CV Studio saves must include an academic template and a title beginning with "CV · ".');
      }
    }
  } else if (['list', 'ls'].includes(action)) {
    method = 'GET';
  } else if (['create', 'add', 'new'].includes(action)) {
    method = 'POST';
  } else if (['get', 'show', 'read'].includes(action)) {
    method = 'GET';
    if (id) path = collection + '/' + encodeURIComponent(id);
  } else if (['update', 'edit', 'set'].includes(action)) {
    const targetPath = id ? collection + '/' + encodeURIComponent(id) : collection;
    method = ['PUT', 'PATCH'].find((candidate) => routes.some((route) =>
      route.methods.includes(candidate) && (route.path === targetPath || routePathMatches(route.path, targetPath))));
    if (!method) throw new Error('No update endpoint is registered for ' + resource + (id ? ' item ' + id : ' at the collection path') + '. Use "maxer api routes ' + resource + '".');
    path = targetPath;
  } else if (['delete', 'remove', 'rm'].includes(action)) {
    if (!id) throw new Error(resource + ' delete requires an ID.');
    if (!options.yes) throw new Error('Delete requires --yes.');
    method = 'DELETE';
    path += '/' + encodeURIComponent(id);
  } else {
    throw new Error('Unknown action "' + action + '". Use list, create, get, update, or delete.');
  }

  const routePath = path.split('?')[0];
  const route = routes.find((entry) => entry.methods.includes(method) &&
    (entry.path === routePath || routePathMatches(entry.path, routePath)));
  if (!route) throw new Error(method + ' ' + path + ' is not a registered endpoint. Run "maxer api routes ' + resource + '".');
  if (resource === 'profile' && method === 'PUT') {
    if (!options.confirm && !options.yes) throw new Error('Profile updates require --confirm after reviewing the full profile.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Profile update requires --data with a JSON object.');
    body.reviewed = true;
  }
  if (['cover-letters', 'resume-tailorings'].includes(resource) && method === 'PUT' &&
      body && typeof body === 'object' && !Array.isArray(body) && body.status === 'confirmed') {
    if (!options.confirm && !options.yes) throw new Error('Confirming this document requires --confirm after reviewing it.');
    body.reviewed = true;
  }
  if (resource === 'applications' && method === 'PATCH' &&
      body && typeof body === 'object' && !Array.isArray(body) && body.finalReview === true &&
      !options.confirm && !options.yes) {
    throw new Error('Final application review requires --confirm after reviewing the checklist.');
  }
  if (resource === 'jobs' && ['search', 'tailor', 'cover-letter'].includes(action) && body === undefined) body = {};
  if (resource === 'data' && action === 'delete' && body === undefined) throw new Error('Workspace deletion requires --data with your current password and confirmation: DELETE.');
  if ((options.file || options.files.length) && !['POST', 'PUT', 'PATCH'].includes(method)) throw new Error('File uploads require POST, PUT, or PATCH.');
  return requestApi(context, options, path, method, body);
}

function routeGroups(context) {
  const routes = readRouteManifest(context);
  const groups = new Set();
  for (const route of routes) {
    const first = route.path.split('/').filter(Boolean)[1];
    if (first) groups.add(first);
  }
  return [...groups].toSorted();
}

function completion(shell, context) {
  const commands = [...new Set(['help', 'status', 'server', 'auth', 'config', 'resources', 'routes', 'api', 'backup', 'install-shell', 'completion', ...Object.keys(RESOURCE_PATHS), ...routeGroups(context)])].toSorted();
  if (shell === 'bash') return 'complete -W "' + commands.join(' ') + '" maxer\n';
  if (shell === 'zsh') return '#compdef maxer\n_arguments "1:command:(' + commands.join(' ') + ')"\n';
  if (shell === 'fish') return commands.map((command) => 'complete -c maxer -f -a ' + command).join('\n') + '\n';
  throw new Error('Choose bash, zsh, or fish.');
}

function shellQuote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'";
}

function installShellCommand(context) {
  if (!context.appRoot) throw new Error('The current runtime cannot install a shell launcher.');
  const executable = context.packaged ? context.electronExecutable : context.nodeExecutable;
  if (!executable) throw new Error('A stable Node.js executable is required to install a source-checkout launcher.');
  const args = context.packaged
    ? ['--maxer-cli']
    : [join(context.appRoot, 'scripts', 'maxer-cli.mjs')];
  if (process.platform === 'win32') {
    const directory = join(process.env.LOCALAPPDATA || context.dataDirectory, 'Maxer', 'bin');
    const path = join(directory, 'maxer.cmd');
    const command = '"' + executable.replace(/"/g, '""') + '" ' +
      args.map((value) => '"' + value.replace(/"/g, '""') + '"').join(' ');
    writePrivateFile(path, '@echo off\\r\\n' + command + ' %*\\r\\n');
    write(context.output, 'Installed ' + path + '\\nAdd this directory to your user PATH: ' + directory + '\\n');
    return;
  }
  const directory = join(process.env.HOME || context.dataDirectory, '.local', 'bin');
  const path = join(directory, 'maxer');
  const command = [shellQuote(executable), ...args.map(shellQuote)].join(' ');
  writePrivateFile(path, '#!/bin/sh\\nexec ' + command + ' "$@"\\n');
  chmodSync(path, 0o700);
  write(context.output, 'Installed ' + path + '\\nEnsure ~/.local/bin is on your PATH.\\n');
}

async function confirm(context, message, options) {
  if (options.yes) return true;
  if (!context.input.isTTY) throw new Error(message + ' Use --yes to confirm in non-interactive mode.');
  write(context.output, message + ' [y/N] ');
  const chunks = [];
  for await (const chunk of context.input) {
    chunks.push(String(chunk));
    if (String(chunk).includes('\n')) break;
  }
  return chunks.join('').trim().toLowerCase() === 'y';
}

export async function runMaxerCli(argv, context) {
  const { options, positional } = parseOptions(argv);
  const args = [...positional];
  const command = args.shift();

  try {
    if (!command || command === 'help') {
      write(context.output, HELP);
      return 0;
    }
    if (command === 'version') {
      write(context.output, 'Maxer ' + context.version + '\n');
      return 0;
    }
    if (command === 'install-shell') {
      installShellCommand(context);
      return 0;
    }
    if (command === 'config') {
      const action = args.shift() ?? 'show';
      const configPath = join(context.dataDirectory, 'cli-config.json');
      const config = readConfig(context.dataDirectory);
      if (action === 'show') {
        write(context.output, JSON.stringify({ baseURL: config.baseURL ?? context.origin }, null, 2) + '\n');
        return 0;
      }
      if (action === 'set-url') {
        const value = args[0];
        if (!isLocalMaxerUrl(value)) throw new Error('Only loopback HTTP(S) URLs can be configured.');
        writePrivateFile(configPath, JSON.stringify({ ...config, baseURL: new URL(value).origin }, null, 2) + '\n');
        write(context.output, 'Saved local Maxer URL.\n');
        return 0;
      }
      throw new Error('Usage: maxer config show | maxer config set-url http://127.0.0.1:4173');
    }
    if (command === 'completion') {
      write(context.output, completion(args[0], context));
      return 0;
    }
    if (command === 'routes' || command === 'resources' || command === 'api' && args[0] === 'routes') {
      const search = command === 'api' ? args[1] : args[0];
      if (command === 'resources') {
        write(context.output, routeGroups(context).join('\n') + '\n');
        return 0;
      }
      await listRoutes(context, options, search);
      return 0;
    }
    if (command === 'database') {
      const area = args.shift();
      const action = args.shift() ?? 'status';
      if (args.length) throw new Error('Unexpected database command arguments.');
      if (area !== 'encryption') throw new Error('Usage: maxer database encryption status|enable|disable');
      if (action === 'status') {
        const path = join(context.dataDirectory, 'database-encryption.json');
        let configured = false;
        let enabled = true;
        let updatedAt = null;
        try {
          const value = JSON.parse(safeReadFile(path, 16384));
          if (typeof value.enabled === 'boolean') { configured = true; enabled = value.enabled; }
          updatedAt = typeof value.updatedAt === 'string' ? value.updatedAt : null;
        } catch {}
        const status = { enabled, configured, updatedAt };
        write(context.output, JSON.stringify(status, null, options.json ? 0 : 2) + '\n');
        return 0;
      }
      if (!['enable', 'disable'].includes(action)) throw new Error('Use maxer database encryption status|enable|disable.');
      if (context.runtimeActive) throw new Error('Close the Maxer desktop app and stop its server before changing database encryption.');
      if (!options.yes) throw new Error('Changing database encryption requires --yes.');
      if (!context.configureDatabaseEncryption) throw new Error('Database encryption controls are unavailable in this runtime.');
      await context.configureDatabaseEncryption(action === 'enable');
      write(context.output, 'Database encryption ' + action + ' completed. Restart Maxer to apply the setting.\n');
      return 0;
    }
    if (command === 'backup') {
      const action = args.shift();
      const target = args.shift();
      if (!['create', 'restore'].includes(action) || !target || args.length) {
        throw new Error('Usage: maxer backup create FILE | maxer backup restore FILE --yes');
      }
      if (action === 'restore' && context.restoreBlocked) {
        throw new Error('Close the Maxer desktop app and stop any running Maxer server before restoring a workspace backup.');
      }
      if (action === 'restore' && !(await confirm(context, 'This replaces the current workspace database. Continue?', options))) return 1;
      if (!context.runMaintenance) throw new Error('Database maintenance is unavailable in this runtime.');
      await context.runMaintenance(action === 'create' ? 'backup' : 'restore', resolvePath(target));
      write(context.output, 'Database ' + action + ' completed.\n');
      return 0;
    }
    if (command === 'server') {
      const action = args.shift() ?? 'status';
      if (action === 'start') {
        if (!context.startServer || !context.waitForShutdown) throw new Error('Persistent server mode is unavailable in this runtime.');
        const origin = await context.startServer();
        write(context.output, 'Maxer server and scheduler running at ' + origin + '. Press Ctrl+C to stop.\n');
        await context.waitForShutdown();
        return 0;
      }
      if (action !== 'status') throw new Error('Usage: maxer server status|start');
      const origin = baseUrl(context, options);
      let response = null;
      try {
        response = await (context.fetchImpl ?? fetch)(new URL('/desktop-ready.txt', origin), {
          signal: AbortSignal.timeout(options.timeout ?? 3000)
        });
      } catch {}
      const value = { running: Boolean(response?.ok), url: origin, status: response?.status ?? null };
      write(context.output, JSON.stringify(value, null, options.json ? 0 : 2) + '\n');
      return response?.ok ? 0 : 1;
    }
    if (command === 'status') {
      const origin = baseUrl(context, options);
      let response = null;
      try {
        response = await (context.fetchImpl ?? fetch)(new URL('/desktop-ready.txt', origin), {
          signal: AbortSignal.timeout(options.timeout ?? 3000)
        });
      } catch {}
      let authenticated = false;
      if (response?.ok) {
        const profile = await requestApi(context, options, '/api/profile', 'GET', undefined, { quietUnauthorized: true, silent: true });
        authenticated = profile.ok;
      }
      const value = { running: Boolean(response?.ok), authenticated, url: origin };
      write(context.output, JSON.stringify(value, null, options.json ? 0 : 2) + '\n');
      return response?.ok ? 0 : 1;
    }
    if (command === 'auth') {
      const action = args.shift() ?? 'status';
      if (action === 'setup' || action === 'login') {
        await authenticate(context, options, action === 'setup');
        return 0;
      }
      if (action === 'logout') {
        const result = await requestApi(context, options, '/api/auth/logout', 'POST', {});
        if (result.ok) {
          clearSession(context);
          write(context.output, 'CLI session revoked and local token removed.\n');
          return 0;
        }
        return 1;
      }
      if (action === 'status') {
        const result = await requestApi(context, options, '/api/profile', 'GET', undefined, { quietUnauthorized: true, silent: true });
        const value = { authenticated: result.ok, status: result.status ?? null };
        write(context.output, JSON.stringify(value, null, options.json ? 0 : 2) + '\n');
        return result.ok ? 0 : 1;
      }
      throw new Error('Usage: maxer auth setup|login|logout|status');
    }
    if (command === 'api') {
      const result = await apiRequest(context, options, args);
      return result.ok ? 0 : 1;
    }

    if (RESOURCE_PATHS[command] || readRouteManifest(context).some((route) => route.path === '/api/' + command)) {
      const action = args.shift() ?? 'list';
      const id = args.shift();
      const nestedAction = action === 'designs' ? id : undefined;
      const nestedId = action === 'designs' ? args.shift() : undefined;
      if (args.length) throw new Error('Unexpected arguments: ' + args.join(' '));
      const result = await resourceCommand(context, options, command, action, id, nestedAction, nestedId);
      return result.ok ? 0 : 1;
    }

    throw new Error('Unknown command "' + command + '". Run "maxer help" for available commands.');
  } catch (error) {
    write(context.error, (error instanceof Error ? error.message : String(error)) + '\n');
    return 1;
  }
}
