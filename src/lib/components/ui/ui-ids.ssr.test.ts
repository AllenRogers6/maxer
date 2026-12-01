// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Dialog from './Dialog.svelte';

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


});
