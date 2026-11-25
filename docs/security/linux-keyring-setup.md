# Linux OS keyring setup

Maxer requires an OS-backed key provider for its SQLCipher database key. Electron's Linux `safeStorage` falls back to `basic_text` when it cannot identify a supported keyring; Maxer deliberately rejects that backend because it does not protect the key.

## Hyprland and other non-KDE Wayland sessions

On Arch Linux:

```bash
sudo pacman -S --needed gnome-keyring libsecret
systemctl --user enable --now gnome-keyring-daemon.socket
systemctl --user start gnome-keyring-daemon.service
dbus-update-activation-environment --all
```

Check that the Secret Service is available:

```bash
systemctl --user status gnome-keyring-daemon.service
secret-tool store --label='Maxer keyring check' app maxer-keyring-check
secret-tool lookup app maxer-keyring-check
secret-tool clear app maxer-keyring-check
```

The `secret-tool store` command prompts for a value. Enter a temporary value for the check. Do not use the Maxer database key as the test value. If the keyring is locked, unlock it through your session's keyring prompt before starting Maxer. On window managers that do not import the graphical session into D-Bus, run `dbus-update-activation-environment --all` when the graphical session starts; the keyring needs the current session bus and Wayland/display environment for prompts.

Maxer explicitly selects Electron's `gnome-libsecret` provider on non-KDE Linux sessions so desktop environments such as Hyprland do not silently select `basic_text`.

## KDE sessions

Electron's native KWallet selection is retained for detected KDE sessions. To override provider selection:

```bash
MAXER_LINUX_KEYRING_BACKEND=kwallet6 npm run desktop:dev
```

Supported values are `gnome-libsecret`, `kwallet`, `kwallet5`, and `kwallet6`.

## Start Maxer

After the Secret Service is available, run:

```bash
npm run desktop:dev
```

Do not delete `maxer.sqlite` or `database-key.enc`, regenerate the database key, enable Electron's `basic_text` backend, or use a different keyring provider than the one that originally wrapped the key. The existing database and wrapped key must remain paired.
