# Plugin development and security

Maxer supports two plugin forms:

- **Rule plugins** use a validated JSON manifest to adjust job matching, add labels, and assign existing categories in the search pipeline.
- **Code plugins** are user-authored JavaScript programs that can add custom pages, react to app events, decorate job cards, read allowlisted data, save or hide jobs through existing controls, show notifications, and store small JSON settings.

Plugins are local to the current Maxer workspace. There is no marketplace or remote code auto-update. Every new plugin starts disabled. Code plugins must declare at least one permission before they can be saved.

## Built-in starter gallery

Open **More → Plugins → Starter gallery** to install one of the local starter projects:

| Starter | Form | What it demonstrates |
|---|---|---|
| Entry-level Role Finder | Rule pack | Match and exclusion terms, a bounded score adjustment, and a result badge |
| Apprenticeship and Training Finder | Rule pack | Training-pathway and apprenticeship matching |
| Work Arrangement Badges | JavaScript | A read-only job decoration hook |
| Application Pipeline Overview | JavaScript | A custom page using the limited application summary API |

Starters are shipped with Maxer; installing one does not download executable code. Every installed starter is disabled by default. Review its rules or source code and permissions in Plugin Manager before enabling it. JavaScript starters require explicit capability grants and remain subject to the same iframe restrictions as user-authored plugins.

The gallery is a set of examples, not a remote marketplace. It does not install external packages, run dependency installers, or silently update plugin code. Export a reviewed package to share it with another Maxer workspace.


## Downloadable packages

A downloadable plugin is a ZIP archive with the `.maxer-plugin` extension. The archive root contains:

```text
entry-level-helper.maxer-plugin
├── manifest.json
├── plugin.js
└── assets/
    ├── helper.svg
    └── plugin.css
```

The manifest identifies the publisher, version, entry point, compatibility range, requested permissions, and optional declarative rules:

```json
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
```

The entry point must be `plugin.js` at the archive root. Additional files must be under `assets/`. Supported assets are CSS, SVG/raster images, icons, and font files. JavaScript modules and executable files are not accepted as assets; bundle executable code into `plugin.js`.

### Install and authorize

1. Download a `.maxer-plugin` package from a publisher, repository, or another user. Previously exported `.json` rule manifests are also accepted for backward compatibility.
2. Open **More → Plugins → Install from file** and choose the package or JSON manifest.
3. For a `.maxer-plugin` package, Maxer inspects the archive without installing it and displays the author, version, description, homepage/repository, compatibility, requested permissions, asset list, SHA-256 digest, and JavaScript source.
4. For a legacy JSON manifest, Maxer validates the existing manifest and installs the plugin disabled. Review its rules, source code, and requested permissions in Plugin Manager before enabling it.
5. For packages, grant only the requested capabilities the plugin needs. Unselected permissions are not saved. Install the package; it remains disabled until you explicitly enable it from the plugin's Advanced controls.

The author field and repository links are self-reported metadata, not verified identities. The SHA-256 digest identifies the exact archive reviewed; it is not a publisher signature. The installer revalidates the archive and permission selection. It rejects ZIP path traversal, symbolic links, unsupported ZIP features, duplicate paths, corrupt checksums, unrecognized files, incompatible API versions, and oversized archives. Limits are 4 MB compressed and expanded, 32 KB for JavaScript and the manifest, 512 KB per asset, 2 MB total assets, and 64 archive entries.

Plugins are local to the current Maxer workspace. There is no marketplace or remote code auto-update. Existing JSON plugin manifests remain importable for backward compatibility; new plugins should be authored and shared as `.maxer-plugin` packages.

### Create a package

See [the entry-level helper example](../examples/plugins/entry-level-helper/). On systems with the `zip` utility, build its package with:

```sh
cd examples/plugins/entry-level-helper
zip -r ~/entry-level-helper.maxer-plugin manifest.json plugin.js assets/
```

### Package storage

Installed packages live in the user's Maxer application data directory. Maxer stores the manifest, entry point, and assets separately from the SQLite workspace database.

| OS | Directory |
|---|---|
| Linux | `~/.local/share/maxer/plugins/<plugin-id>/` |
| Windows | `%LOCALAPPDATA%\Maxer\plugins\<plugin-id>\` |
| macOS | `~/Library/Application Support/Maxer/plugins/<plugin-id>/` |

When `MAXER_DATA_DIR` is set, packages are stored under `$MAXER_DATA_DIR/plugins/`. Removing a plugin deletes its package directory and plugin-specific settings.

## JavaScript SDK

The runtime exposes a versioned global named `Maxer` inside the plugin iframe. The first version exposes:

```js
Maxer.version
Maxer.info
Maxer.currentPage
Maxer.registerPage({ id, title, description, render })
Maxer.assets.get('assets/helper.svg')
Maxer.assets.list()
Maxer.on(eventName, handler)

Maxer.data.jobs()
Maxer.data.applications()
Maxer.data.planner()
Maxer.data.networking()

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
```

The `jobs.decorate` hook is invoked for each visible search result. It may return `badges` (up to five short labels) and `scoreAdjustment` (bounded to ±20). The `applications.decorate` hook can add up to five short labels to each application card. JavaScript score adjustments are visual only: they do not change server ranking, filters, persisted match scores, or recommendations.

A plugin page is registered with `ui.pages`. It appears in Maxer's More menu only when the plugin also has `ui.navigation`. Page IDs must be lowercase slugs; page titles are limited to 60 characters and descriptions to 200 characters.

## Events

| Event | Payload | Permission |
|---|---|---|
| `jobs.loaded` | Current visible eligible job list, reduced to allowlisted fields | `jobs.read` |
| `job.selected` | Selected eligible job, reduced to allowlisted fields | `jobs.read` |
| `applications.loaded` | Application status/employer summary fields | `applications.read` |
| `application.status.changed` | Updated application status and basic identifiers | `applications.read` |
| `jobs.disposition.changed` | Job ID and new saved/hidden state after an approved plugin action | `jobs.read` |
| `applications.decorate` | One application card; hook result can add short labels | `applications.read` |
| `jobs.decorate` | One job card; hook result can add badges/display-only score changes | `jobs.decorate` |
| `page:change` | Current plugin page ID | `ui.pages` |

Job fields include identifiers, title, employer, location, employment/work arrangement, posted date, score, pay range, and a truncated description. Some provider feeds have additional reuse restrictions; Remotive and Himalayas listings are omitted from plugin events and the `Maxer.data.jobs()` API. Application fields include IDs, title, employer, location, status, applied/follow-up dates, and last-update time. They exclude application notes, resumes, cover letters, profile/contact fields, screening answers, and credentials. The optional planner API returns only a bounded list of upcoming item IDs, types, titles, dates, and completion state; internal links, descriptions, and application IDs are not exposed. The optional networking API returns only names, organizations, roles, relationship types, status, and follow-up/last-contacted dates. Email addresses, phone numbers, LinkedIn URLs, source labels, and private notes are not exposed. These two data domains require separate explicit capabilities.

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
| `planner.read` | Read up to 100 upcoming planner summaries (title, type, dates, completion only) |
| `networking.read` | Read up to 100 contact summaries (name, company, role, relationship, status, follow-up/last-contacted dates); email, phone, LinkedIn URL, and private notes are excluded |
| `storage` | Read/write plugin-namespaced JSON settings |

A capability not selected in Plugin Manager is rejected by the host, even if the plugin calls the SDK method directly. The bridge also limits message size, RPC frequency, hook duration, registered pages and handlers, and returned records.

## Runtime and security limits

Code plugins execute in a sandboxed browser iframe with an opaque origin and restrictive Content Security Policy. They do not run in Node.js, the SvelteKit server, or the background worker. The host does not expose filesystem, shell, credential vault, browser session/profile, resume/document, screening-answer, or application-submission APIs.

Direct fetch-style network connections and external resource loads are blocked by the iframe policy. However, the iframe can navigate its own browsing context; plugin code can encode data it can read into a navigation URL and send it to that destination. This runtime is not a hard network-egress sandbox. Only enable code you wrote or carefully reviewed and trust.

Plugins cannot use external JavaScript imports or fetch remote dependencies. Bundle code into the plugin source file. Plugin code may manipulate only its own iframe DOM. Disabling or deleting a plugin revokes its Maxer permissions but cannot recall data already sent elsewhere.
