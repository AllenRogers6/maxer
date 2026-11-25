import { describe, expect, it } from 'vitest';
import { getLinuxKeyringBackend } from './linux-keyring.mjs';

describe('Linux keyring selection', () => {
  it('does not override the native keychain on non-Linux platforms', () => {
    expect(getLinuxKeyringBackend({}, 'darwin')).toBeNull();
    expect(getLinuxKeyringBackend({}, 'win32')).toBeNull();
  });

  it('selects GNOME Secret Service for unrecognized Wayland sessions', () => {
    expect(getLinuxKeyringBackend({ XDG_CURRENT_DESKTOP: 'Hyprland' }, 'linux'))
      .toBe('gnome-libsecret');
  });

  it('selects GNOME Secret Service when no desktop identifier is provided', () => {
    expect(getLinuxKeyringBackend({}, 'linux')).toBe('gnome-libsecret');
  });

  it('leaves recognized KDE sessions to Electron KWallet detection', () => {
    expect(getLinuxKeyringBackend({ XDG_CURRENT_DESKTOP: 'KDE' }, 'linux')).toBeNull();
    expect(getLinuxKeyringBackend({ KDE_SESSION_VERSION: '6' }, 'linux')).toBeNull();
    expect(getLinuxKeyringBackend({ DESKTOP_SESSION: 'plasma' }, 'linux')).toBeNull();
  });

  it('allows supported explicit backend overrides', () => {
    expect(getLinuxKeyringBackend({ MAXER_LINUX_KEYRING_BACKEND: 'kwallet6' }, 'linux'))
      .toBe('kwallet6');
    expect(getLinuxKeyringBackend({ MAXER_LINUX_KEYRING_BACKEND: 'GNOME-LIBSECRET' }, 'linux'))
      .toBe('gnome-libsecret');
  });

  it('rejects unsupported backend overrides', () => {
    expect(() => getLinuxKeyringBackend({ MAXER_LINUX_KEYRING_BACKEND: 'basic_text' }, 'linux'))
      .toThrow('MAXER_LINUX_KEYRING_BACKEND');
  });
});
