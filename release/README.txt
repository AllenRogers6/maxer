MAXER — DESKTOP-STYLE LOCAL RELEASE

START
Windows: double-click Start-Maxer.cmd.
macOS: double-click Start-Maxer.command.
Linux: open a terminal in the extracted folder and run ./start-maxer.sh. On some desktops you may need to right-click the file, open Properties, and allow it to run as a program.

Maxer opens in your browser at:
http://127.0.0.1:4173

FIRST RUN
1. Create a local owner password.
2. Sign in.
3. Add job sources and configure your search preferences.
4. Maxer stores its database on this device. The portable production build requires a stable 256-bit MAXER_DATABASE_KEY (64 hexadecimal characters). Generate it once, store it in a password manager or secret manager, and supply the same value on every launch. Never generate a new key for an existing database; losing the key makes that database unrecoverable. Electron desktop builds provision and protect this key through the OS keychain.

LOCAL DATA
Windows: %LOCALAPPDATA%\Maxer
Linux: ~/.local/share/maxer (or $XDG_DATA_HOME/maxer)
macOS: ~/Library/Application Support/Maxer

IMPORTANT
- Keep the launcher window open while using Maxer. The web app and scheduled-search worker start together.
- To stop Maxer, close the launcher window (or press Ctrl+C in the terminal).
- Maxer is a local application. The bundled launcher binds only to 127.0.0.1 and does not expose the server to your network. The archive includes its matching Chromium browser runtime.
- Use Settings to export your workspace and keep backups of important data.
- Portable archive key setup (Linux/macOS): generate a key once with `openssl rand -hex 32`, store it securely, then launch with `MAXER_DATABASE_KEY="your-saved-64-hex-character-key" ./start-maxer.sh` (Linux) or `MAXER_DATABASE_KEY="your-saved-64-hex-character-key" ./Start-Maxer.command` (macOS). On Windows, set `$env:MAXER_DATABASE_KEY = "your-saved-64-hex-character-key"` in PowerShell before running `Start-Maxer.cmd`. Keep using the same key for every launch and backup.
- On Windows, generate the initial key in PowerShell with `$b = [byte[]]::new(32); [Security.Cryptography.RandomNumberGenerator]::Fill($b); $key = [Convert]::ToHexString($b).ToLowerInvariant()`, save `$key` in your password manager, set `$env:MAXER_DATABASE_KEY = $key`, then run `Start-Maxer.cmd`.
- Encrypted database backup/restore scripts are included. Set `MAXER_DATABASE_KEY` and use the same `MAXER_DATA_DIR` as the running app; restore only into a new, empty data directory. See `docs/backup-restore.md` in the source repository for platform-specific commands.
- Do not delete the local data directory unless you intend to remove your workspace.
- Do not share your owner password, credential vault master password, or recovery key.

TROUBLESHOOTING
- Linux desktop distributions must provide Chromium's shared system libraries. If a browser session reports a missing shared library, install the runtime libraries required by Playwright Chromium for your distribution; the Maxer server and job-search pages can still run independently.
- If port 4173 is already in use, close the other local Maxer process and start again.
- Extract the full archive before launching; do not run the launcher from inside the ZIP preview.
- Keep the app folder intact because it contains the bundled runtime and production dependencies.
- The release archive includes its own Node runtime, Chromium, production dependencies, encrypted database backup/restore scripts, and scheduled-search worker. You do not need to install Node.js or run npm commands.
