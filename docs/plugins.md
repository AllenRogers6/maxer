# Plugin development and security

Maxer supports two plugin forms:

- **Rule plugins** use a validated JSON manifest to adjust job matching, add labels, and assign existing categories in the search pipeline.
- **Code plugins** are user-authored JavaScript programs that can add custom pages, react to app events, decorate job cards, read allowlisted data, save/hide jobs through existing controls, show notifications, and store small JSON settings.

A plugin is local to the current Maxer workspace. There is no marketplace or remote code auto-update. Every new plugin starts disabled. Code plugins must declare at least one permission before they can be saved.

## Downloadable packages

A downloadable plugin is a ZIP archive with the \`.maxer-plugin\` extension. The archive root contains:

\`\`\`text
entry-level-helper.maxer-plugin
├── manifest.json
├── plugin.js
└── assets/
    ├── helper.svg
    └── plugin.css
\`\`\`

The manifest identifies the publisher, version, entry point, compatibility range, requested permissions, and optional declarative rules:

\`\`\`json
{
  "manifestVersion": 1,
  "id": "entry-level-helper",
  "name": "Entry-level Helper",
  "version": "1.0.0",
  "author": "Example publisher",
  "description": "Highlights entry-level opportunities.",
  "entryPoint": "plugin.js",
  "homepage": "https://example.com/plugins/entry-level-helper",
  "repository": "https://github.com/example/entry-level-helper",
  "compatibility": {
    "maxerApiVersion": 1,
    "minVersion": "0.1.0"
  },
  "permissions": ["jobs.read", "jobs.decorate", "ui.pages", "ui.navigation"],
  "rules": {
    "matchTerms": [],
    "excludeTerms": [],
    "scoreAdjustment": 0,
    "badge": "",
    "categorySlugs": []
  }
}
\`\`\`

The entry point must be `plugin.js` at the archive root. Additional files must be under \`assets/\`. Supported assets are CSS, SVG/raster images, icons, and font files. JavaScript modules and executable files are not accepted as assets; bundle executable code into \`plugin.js\`.

### Install and authorize

1. Download a \`.maxer-plugin\` file from a publisher, repository, or another user.
2. Open **More → Plugins → Install from file**.
3. Maxer inspects the archive without installing it and displays the author, version, description, homepage/repository, compatibility, requested permissions, asset list, SHA-256 digest, and JavaScript source.
4. Grant only the requested capabilities the plugin needs. Unselected permissions are not saved.
5. Install the package. It remains disabled until you explicitly enable it from the plugin's Advanced controls.

The author field and repository links are self-reported metadata, not verified identities. The SHA-256 digest identifies the exact archive reviewed; it is not a publisher signature. The installer revalidates the archive and permission selection. It rejects ZIP path traversal, symbolic links, unsupported ZIP features, duplicate paths, corrupt checksums, unrecognized files, incompatible API versions, and oversized archives. Limits are 4 MB compressed and expanded, 32 KB for JavaScript and the manifest, 512 KB per asset, 2 MB total assets, and 64 archive entries.

Plugins are local to the current Maxer workspace. There is no marketplace or remote code auto-update. Existing JSON plugin manifests remain importable for backward compatibility; new downloads should use the package format.

### Create a package

See [the entry-level helper example](../examples/plugins/entry-level-helper/). On systems with the \`zip\` utility, build its package with:

\`\`\`sh
cd examples/plugins/entry-level-helper
zip -r ~/entry-level-helper.maxer-plugin manifest.json plugin.js assets/
\`\`\`

### Package storage

Installed packages live in the user's Maxer application data directory. Maxer stores the manifest, entry point, and assets separately from the SQLite workspace database.

| OS | Directory |
|---|---|
| Linux | \`~/.local/share/maxer/plugins/<plugin-id>/\` |
| Windows | \`%LOCALAPPDATA%\\Maxer\\plugins\\<plugin-id>\\\` |
| macOS | \`~/Library/Application Support/Maxer/plugins/<plugin-id>/\` |

When \`MAXER_DATA_DIR\` is set, packages are stored under \`$MAXER_DATA_DIR/plugins/\`. Removing a plugin deletes its package directory and plugin-specific settings.

### Create and import legacy plugins

Open **More → Plugins → Create plugin** to author a rule plugin or edit JavaScript directly. Legacy JSON manifests can still be imported from **Import legacy JSON**. New packages should use the \`.maxer-plugin\` archive so users can inspect the publisher metadata, compatibility, entry point, assets, and permissions before installation.

A legacy JSON manifest has this shape:

\`\`\`json
{
  "manifestVersion": 1,
  "name": "Junior role helper",
  "version": "1.0.0",
  "description": "Highlights entry-level job postings.",
  "rules": {
    "matchTerms": [],
    "excludeTerms": [],
    "scoreAdjustment": 0,
    "badge": "",
    "categorySlugs": []
  },
  "permissions": ["jobs.read", "jobs.decorate", "ui.pages", "ui.navigation"],
  "sourceCode": "Maxer.on('jobs.decorate', job => ({ badges: job.title.toLowerCase().includes('junior') ? ['Junior role'] : [] }));"
}
\`\`\`

## JavaScript SDK

The runtime exposes a versioned global named `Maxer` inside the plugin iframe. The first version exposes:

```js
Maxer.version
Maxer.info
Maxer.currentPage
Maxer.registerPage({ id, title, description, render })
Maxer.assets.get('assets/helper.svg') // data URL for a packaged asset
Maxer.assets.list() // packaged asset paths
Maxer.on(eventName, handler)

Maxer.data.jobs()
Maxer.data.applications()

Maxer.actions.saveJob(jobId)
Maxer.actions.hideJob(jobId)

Maxer.storage.get(key)
Maxer.storage.set(key, jsonValue)
Maxer.storage.remove(key)

Maxer.ui.toast(message, tone)
Maxer.ui.navigate('/internal/maxer/path')
```

Example custom page and job-card hook:

```js
Maxer.registerPage({
  id: 'overview',
  title: 'My plugin',
  description: 'A small tool added to Maxer.',
  render({ root, info, data, storage, ui }) {
    const heading = document.createElement('h2');
    heading.textContent = 'Hello from ' + info.name;
    root.append(heading);

    const button = document.createElement('button');
    button.textContent = 'Load jobs';
    button.addEventListener('click', async () => {
      const jobs = await data.jobs();
      heading.textContent = 'Loaded ' + jobs.length + ' jobs';
      await storage.set('lastJobCount', jobs.length);
      await ui.toast('Job list loaded', 'success');
    });
    root.append(button);
  }
});

Maxer.on('jobs.decorate', (job) => ({
  badges: job.title.toLowerCase().includes('junior') ? ['Junior role'] : [],
  scoreAdjustment: job.title.toLowerCase().includes('junior') ? 5 : 0
}));

Maxer.on('job.selected', (job) => {
  console.log('Selected job:', job.title);
});

Maxer.on('applications.decorate', (application) => ({
  badges: application.status === 'interview_scheduled' ? ['Interview scheduled'] : []
}));
```

The `jobs.decorate` hook is invoked for each visible search result. It may return `badges` (up to five short labels) and `scoreAdjustment` (bounded to ±20). The `applications.decorate` hook can add up to five short labels to each application card. JavaScript score adjustments are visual only: they do not change the server's ranking, filters, persisted match score, or recommendations.

A plugin page is registered with `ui.pages`. It appears in Maxer's More menu only when the plugin also has `ui.navigation`. Page IDs must be lowercase slugs; page titles are limited to 60 characters and descriptions to 200 characters.

## Events

| Event | Payload | Permission |
|---|---|---|
| `jobs.loaded` | Current visible job list, reduced to allowlisted fields | `jobs.read` |
| `job.selected` | Selected job, reduced to allowlisted fields | `jobs.read` |
| `applications.loaded` | Application status/employer summary fields | `applications.read` |
| `application.status.changed` | Updated application status and basic identifiers | `applications.read` |
| `jobs.disposition.changed` | Job ID and new saved/hidden state after an approved plugin action | `jobs.read` |
| `applications.decorate` | One application card; hook result can add short labels | `applications.read` |
| `jobs.decorate` | One job card; hook result can add badges/display score | `jobs.decorate` |
| `page:change` | The current plugin page ID | `ui.pages` |

Job fields include identifiers, title, employer, location, employment/work arrangement, posted date, score, pay range, and a truncated description. Application fields include IDs, title, employer, location, status, applied/follow-up dates, and last-update time. They exclude application notes, resumes, cover letters, profile/contact fields, screening answers, and credentials.

## Permissions

| Permission | Capability |
|---|---|
| `ui.pages` | Register custom plugin pages and receive page-change events |
| `ui.navigation` | Add registered plugin pages to the More menu and navigate within Maxer |
| `ui.notifications` | Show bounded in-app toast notifications |
| `jobs.read` | Read allowlisted job fields and receive job events |
| `jobs.modify` | Save or hide jobs through Maxer's existing disposition API |
| `jobs.decorate` | Receive the per-job decoration hook and add labels/display-only score changes |
| `applications.read` | Read allowlisted application fields and receive application events |
| `storage` | Read/write plugin-namespaced JSON settings |

A capability not selected in Plugin Manager is rejected by the host, even if the plugin calls the SDK method directly. The bridge also limits message size, RPC frequency, hook duration, registered pages and handlers, returned records, source code, and plugin storage.

## Runtime and security limits

Code plugins execute in a sandboxed browser iframe with an opaque origin and a restrictive Content Security Policy. They do not run in Node.js, the SvelteKit server, or the background worker. The host does not expose filesystem, shell, credential vault, browser session/profile, resume/document, screening-answer, or application-submission APIs. Direct fetch-style network connections and external resource loads are blocked by the iframe policy. However, the iframe can navigate its own browsing context; plugin code can encode data it can read into a navigation URL and send it to that destination. There is no dependable cross-browser CSP directive that closes this navigation channel. Therefore, this runtime is not a hard network-egress sandbox: only enable code you wrote or carefully reviewed and trust.

The host bridge exposes permission-gated, bounded operations. Current write APIs are saving/hiding jobs through Maxer's existing authenticated endpoint and per-plugin namespaced settings stored in SQLite. Plugin settings are limited to 16 KB per value and 64 KB per plugin, included in workspace exports, and removed when the plugin is deleted. The bridge limits source size, message size, request rate, hook duration, registered pages/handlers, and returned records.

Plugins cannot use external JavaScript imports or fetch remote dependencies. Bundle the code into the plugin source file. They may manipulate only their own iframe DOM. Custom pages run in that frame rather than being inserted into Maxer's main DOM.

This is defense in depth, not a formal security boundary. Malicious code may navigate the frame to exfiltrate plugin-visible data, consume browser resources, exploit a browser vulnerability, or mislead the user in its own UI. Review every source file and update before enabling it. Disable or delete a plugin to revoke its Maxer permissions, but do not treat that as recall of data already sent elsewhere.
