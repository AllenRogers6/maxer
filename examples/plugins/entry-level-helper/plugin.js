Maxer.registerPage({
  id: 'entry-level-helper',
  title: 'Entry-level helper',
  description: 'A small example tool installed from a .maxer-plugin package.',
  render({ root, data, storage, ui }) {
    const stylesheet = Maxer.assets.get('assets/plugin.css');
    if (stylesheet && !document.querySelector('link[data-entry-helper-style]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = stylesheet;
      link.dataset.entryHelperStyle = 'true';
      document.head.append(link);
    }

    const logoUrl = Maxer.assets.get('assets/helper.svg');
    if (logoUrl) {
      const logo = document.createElement('img');
      logo.src = logoUrl;
      logo.alt = 'Entry-level helper';
      logo.width = 42;
      logo.height = 42;
      root.append(logo);
    }

    const heading = document.createElement('h2');
    heading.textContent = 'Entry-level job helper';
    root.append(heading);

    const status = document.createElement('p');
    status.textContent = 'Load your current job results to count junior and entry-level roles.';
    root.append(status);

    const button = document.createElement('button');
    button.className = 'entry-helper-button';
    button.textContent = 'Count entry-level jobs';
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        const jobs = await data.jobs();
        const matches = jobs.filter((job) => /junior|entry.level|trainee/i.test(job.title));
        await storage.set('lastEntryLevelCount', matches.length);
        status.textContent = 'Found ' + matches.length + ' entry-level roles in the current results.';
        await ui.toast('Entry-level count updated.', 'success');
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'Job results could not be loaded.';
      } finally {
        button.disabled = false;
      }
    });
    root.append(button);
  }
});

Maxer.on('jobs.decorate', (job) => ({
  badges: /junior|entry.level|trainee/i.test(job.title) ? ['Entry-level'] : []
}));
