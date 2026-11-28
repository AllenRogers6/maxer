import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import ResumePdfThumbnail from './ResumePdfThumbnail.svelte';

describe('resume PDF thumbnail component', () => {
  it('renders an accessible preview canvas and a loading state before the document loads', () => {
    const { body } = render(ResumePdfThumbnail, { props: { src: '/api/resume-builder/documents/test/preview' } });
    expect(body).toContain('aria-label="First page resume preview"');
    expect(body).toContain('Loading preview…');
  });
});