// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import Dialog from './Dialog.svelte';

const mounted: Array<ReturnType<typeof mount>> = [];

afterEach(async () => {
  await Promise.all(mounted.splice(0).map((component) => unmount(component)));
  document.body.replaceChildren();
});

describe('Dialog accessible naming', () => {
  it('connects the dialog to its visible title and description', async () => {
    const component = mount(Dialog, {
      target: document.body,
      props: { title: 'Delete saved search', description: 'This action cannot be undone.' }
    });
    mounted.push(component);
    await tick();

    const dialog = document.querySelector('dialog');
    const titleId = dialog?.getAttribute('aria-labelledby');
    const descriptionId = dialog?.getAttribute('aria-describedby');

    expect(titleId).toBeTruthy();
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(titleId!)?.textContent).toBe('Delete saved search');
    expect(document.getElementById(descriptionId!)?.textContent).toBe('This action cannot be undone.');
    expect(dialog?.hasAttribute('aria-label')).toBe(false);
  });

  it('generates unique title and description references for multiple dialogs', async () => {
    const first = mount(Dialog, {
      target: document.body,
      props: { title: 'First dialog', description: 'First description' }
    });
    const second = mount(Dialog, {
      target: document.body,
      props: { title: 'Second dialog', description: 'Second description' }
    });
    mounted.push(first, second);
    await tick();

    const dialogs = [...document.querySelectorAll('dialog')];
    expect(dialogs).toHaveLength(2);
    expect(new Set(dialogs.map((dialog) => dialog.getAttribute('aria-labelledby'))).size).toBe(2);
    expect(new Set(dialogs.map((dialog) => dialog.getAttribute('aria-describedby'))).size).toBe(2);
  });

  it('omits the description relationship when no description is supplied', async () => {
    const component = mount(Dialog, { target: document.body, props: { title: 'No description' } });
    mounted.push(component);
    await tick();

    expect(document.querySelector('dialog')?.hasAttribute('aria-describedby')).toBe(false);
  });
});
