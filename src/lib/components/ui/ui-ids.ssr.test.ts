// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Dialog from './Dialog.svelte';
import Select from './Select.svelte';

describe('SSR-safe component IDs', () => {
  it('renders Dialog title and description references on the server', () => {
    const { body } = render(Dialog, {
      props: {
        title: 'Delete saved search',
        description: 'This action cannot be undone.'
      }
    });
    const titleId = body.match(/aria-labelledby="([^"]+)"/)?.[1];
    const descriptionId = body.match(/aria-describedby="([^"]+)"/)?.[1];

    expect(titleId).toBeTruthy();
    expect(descriptionId).toBeTruthy();
    expect(body).toContain(`id="${titleId}"`);
    expect(body).toContain(`id="${descriptionId}"`);
  });

  it('renders Select controls with a connected listbox on the server', () => {
    const { body } = render(Select, {
      props: {
        label: 'Work arrangement',
        options: [{ value: 'remote', label: 'Remote' }]
      }
    });
    const listboxId = body.match(/aria-controls="([^"]+)"/)?.[1];

    expect(listboxId).toBeTruthy();
    expect(body).toContain(`id="${listboxId}" role="listbox"`);
  });
});
