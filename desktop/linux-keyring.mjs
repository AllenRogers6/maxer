const SUPPORTED_BACKENDS = new Set([
  'gnome-libsecret',
  'kwallet',
  'kwallet5',
  'kwallet6'
]);

export function getLinuxKeyringBackend(env = process.env, platform = process.platform) {
  if (platform !== 'linux') return null;

  const configured = env.MAXER_LINUX_KEYRING_BACKEND?.trim().toLowerCase();
  if (configured) {
    if (!SUPPORTED_BACKENDS.has(configured)) {
      throw new Error('MAXER_LINUX_KEYRING_BACKEND must be gnome-libsecret, kwallet, kwallet5, or kwallet6.');
    }
    return configured;
  }

  const desktopSession = [env.XDG_CURRENT_DESKTOP, env.DESKTOP_SESSION]
    .filter(Boolean)
    .join(':')
    .toLowerCase();

  if (env.KDE_FULL_SESSION?.toLowerCase() === 'true' ||
      env.KDE_SESSION_VERSION ||
      /(^|[:;_-])(kde|plasma)(?=$|[:;_-])/i.test(desktopSession)) {
    return null;
  }

  return 'gnome-libsecret';
}
