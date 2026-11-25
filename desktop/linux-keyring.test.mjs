import assert from 'node:assert/strict';
import test from 'node:test';
import { getLinuxKeyringBackend } from './linux-keyring.mjs';

test('does not override the native keychain on non-Linux platforms', () => {
  assert.equal(getLinuxKeyringBackend({}, 'darwin'), null);
  assert.equal(getLinuxKeyringBackend({}, 'win32'), null);
});

test('selects GNOME Secret Service for unrecognized Wayland sessions', () => {
  assert.equal(getLinuxKeyringBackend({ XDG_CURRENT_DESKTOP: 'Hyprland' }, 'linux'), 'gnome-libsecret');
});

test('selects GNOME Secret Service when no desktop identifier is provided', () => {
  assert.equal(getLinuxKeyringBackend({}, 'linux'), 'gnome-libsecret');
});

test('leaves recognized KDE sessions to Electron KWallet detection', () => {
  assert.equal(getLinuxKeyringBackend({ XDG_CURRENT_DESKTOP: 'KDE' }, 'linux'), null);
  assert.equal(getLinuxKeyringBackend({ KDE_SESSION_VERSION: '6' }, 'linux'), null);
  assert.equal(getLinuxKeyringBackend({ DESKTOP_SESSION: 'plasma' }, 'linux'), null);
});

test('allows supported explicit backend overrides', () => {
  assert.equal(getLinuxKeyringBackend({ MAXER_LINUX_KEYRING_BACKEND: 'kwallet6' }, 'linux'), 'kwallet6');
  assert.equal(getLinuxKeyringBackend({ MAXER_LINUX_KEYRING_BACKEND: 'GNOME-LIBSECRET' }, 'linux'), 'gnome-libsecret');
});

test('rejects unsupported backend overrides', () => {
  assert.throws(
    () => getLinuxKeyringBackend({ MAXER_LINUX_KEYRING_BACKEND: 'basic_text' }, 'linux'),
    /MAXER_LINUX_KEYRING_BACKEND/
  );
});
