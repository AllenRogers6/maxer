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
4. Maxer stores its database on this device. The portable production build requires a separately generated 256-bit MAXER_DATABASE_KEY; keep it in a secure secret store and set it in the launch environment before starting Maxer. Electron desktop builds provision and protect this key through the OS keychain.

LOCAL DATA
Windows: %LOCALAPPDATA%\Maxer
Linux: ~/.local/share/maxer (or $XDG_DATA_HOME/maxer)
macOS: ~/Library/Application Support/Maxer

IMPORTANT
- Keep the launcher window open while using Maxer. The web app and scheduled-search worker start together.
- To stop Maxer, close the launcher window (or press Ctrl+C in the terminal).
- Maxer is a local application. The bundled launcher binds only to 127.0.0.1 and does not expose the server to your network. The archive includes its matching Chromium browser runtime.
- Use Settings to export your workspace and keep backups of important data.
- Do not delete the local data directory unless you intend to remove your workspace.
- Do not share your owner password, credential vault master password, or recovery key.

TROUBLESHOOTING
- Linux desktop distributions must provide Chromium's shared system libraries. If a browser session reports a missing shared library, install the runtime libraries required by Playwright Chromium for your distribution; the Maxer server and job-search pages can still run independently.
- If port 4173 is already in use, close the other local Maxer process and start again.
- Extract the full archive before launching; do not run the launcher from inside the ZIP preview.
- Keep the app folder intact because it contains the bundled runtime and production dependencies.
- The release archive includes its own Node runtime, Chromium, production dependencies, encrypted database backup/restore scripts, and scheduled-search worker. You do not need to install Node.js or run npm commands.
