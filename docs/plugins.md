# Plugin development and security

Maxer supports two plugin forms:

- **Rule plugins** use a validated JSON manifest to adjust job matching, add labels, and assign existing categories in the search pipeline.
- **Code plugins** are user-authored JavaScript programs that can add custom pages, react to app events, decorate job cards, read allowlisted data, save/hide jobs through existing controls, show notifications, and store small JSON settings.

A plugin is local to the current Maxer workspace. There is no marketplace or remote code auto-update. Every new plugin starts disabled. Code plugins must declare at least one permission before they can be saved.

## Create and install

Open **More → Plugins → Create plugin**. Enter a name/version, write or import JavaScript, and grant only the permissions the code needs. Review the source. Enable it from the plugin's Advanced controls to run it. Import the ready-to-use [entry-level helper example](../examples/plugins/entry-level-helper.json) to try custom pages, job decorations, application labels, and plugin storage. Plugins can be exported as JSON manifests and imported by another Maxer workspace.

A manifest has this shape:

```json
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
```

The source limit is 32 KB. Plugins are disabled after import. Review the actual source code before granting permissions or enabling execution.

## JavaScript SDK

The runtime exposes a versioned global named `Maxer` inside the plugin iframe. The first version exposes:

```js
Maxer.version
Maxer.info
Maxer.currentPage
Maxer.registerPage({ id, title, description, render })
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
