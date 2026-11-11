import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { chromium } from 'playwright';

async function main(): Promise<void> {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error('Run this check from an interactive terminal in your graphical desktop session.');
  }

  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    browser = await chromium.launch({ headless: false });
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: 'block'
    });
    const cookies = await context.cookies();
    if (cookies.length !== 0) {
      throw new Error('The fresh browser context unexpectedly contains cookies.');
    }

    const page = await context.newPage();
    await page.setContent(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Maxer Phase 3 browser check</title>
  <style>
    body { font: 16px/1.5 system-ui, sans-serif; margin: 0; padding: 3rem; color: #17212b; background: #f4f7f8; }
    main { max-width: 42rem; margin: 0 auto; padding: 2rem; border: 1px solid #ccd5da; border-radius: 1rem; background: white; }
    h1 { margin-top: 0; } p { margin-bottom: 0; }
  </style>
</head>
<body>
  <main>
    <h1>Maxer Phase 3 browser check</h1>
    <p>This is a local-only test page. No employer website was opened, no network request was made, and no application data was loaded.</p>
    <p>Keep this window visible while confirming it in the terminal.</p>
  </main>
</body>
</html>`);

    if (await page.title() !== 'Maxer Phase 3 browser check') {
      throw new Error('The local browser test page did not render as expected.');
    }

    stdout.write(`Chromium ${browser.version()} launched in headed mode. A fresh isolated context has no cookies.\n`);
    const terminal = createInterface({ input: stdin, output: stdout });
    const answer = await terminal.question('Did the Chromium window open and show the Maxer Phase 3 browser check page? [y/N] ');
    terminal.close();
    if (!/^y(es)?$/i.test(answer.trim())) {
      throw new Error('Visual confirmation was not recorded. Check your desktop session and Playwright browser installation.');
    }

    stdout.write('PASS: headed Chromium opened, rendered the local test page, and used an empty isolated context.\n');
  } finally {
    await browser?.close().catch(() => undefined);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
});
