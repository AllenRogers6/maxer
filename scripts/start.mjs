process.env.BODY_SIZE_LIMIT ??= '110M';

const localHosts = new Set(['127.0.0.1', 'localhost', '::1']);
const host = (process.env.HOST ?? '127.0.0.1').trim();
const proxyHeaders = ['PROTOCOL_HEADER', 'HOST_HEADER', 'PORT_HEADER'];
const origin = process.env.ORIGIN?.trim();

let originIsLocal = true;
if (origin) {
  try {
    const parsedOrigin = new URL(origin);
    originIsLocal =
      ['http:', 'https:'].includes(parsedOrigin.protocol) &&
      !parsedOrigin.username &&
      !parsedOrigin.password &&
      localHosts.has(parsedOrigin.hostname);
  } catch {
    originIsLocal = false;
  }
}

if (
  !localHosts.has(host) ||
  process.env.SOCKET_PATH?.trim() ||
  proxyHeaders.some((name) => process.env[name]?.trim()) ||
  !originIsLocal
) {
  process.stderr.write('Maxer only supports a loopback production server.\n');
  process.exitCode = 1;
} else {
  process.env.HOST = host;
  await import('../build/index.js');
}
