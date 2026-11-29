// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import Select from './Select.svelte';

const mounted: Array<ReturnType<typeof mount>> = [];

afterEach(async () => {
  await Promise.all(mounted.splice(0).map((component) => unmount(component)));
  document.body.replaceChildren();
});

describe('Select accessible relationships', () => {
  it('keeps aria-controls connected while the listbox is closed', async () => {
    const component = mount(Select, {
      target: document.body,
      props: {
        label: 'Work arrangement',
        value: 'remote',
        options: [{ value: 'remote', label: 'Remote' }, { value: 'hybrid', label: 'Hybrid' }]
      }
    });
    mounted.push(component);
    await tick();

    const combobox = document.querySelector('[role="combobox"]');
    const listboxId = combobox?.getAttribute('aria-controls');
    const listbox = listboxId ? document.getElementById(listboxId) : null;

    expect(listbox).not.toBeNull();
    expect(listbox?.getAttribute('role')).toBe('listbox');
    expect(listbox?.hasAttribute('hidden')).toBe(true);
    expect(document.getElementById(combobox?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Work arrangement');
  });

  it('creates unique ids when several Select controls use generated ids', async () => {
    const first = mount(Select, {
      target: document.body,
      props: { label: 'Country', options: [{ value: 'us', label: 'United States' }] }
    });
    const second = mount(Select, {
      target: document.body,
      props: { label: 'Region', options: [{ value: 'mn', label: 'Minnesota' }] }
    });
    mounted.push(first, second);
    await tick();

    const controls = [...document.querySelectorAll('[role="combobox"]')];
    const ids = controls.map((control) => control.getAttribute('aria-controls'));
    expect(new Set(ids).size).toBe(2);
    expect(ids.every((id) => Boolean(id && document.getElementById(id)?.getAttribute('role') === 'listbox'))).toBe(true);
  });
});
