import { describe, expect, it } from 'vitest';
import { extensionJobImportItemSchema } from './extension-job-import-schema.js';

describe('browser extension job import item schema', () => {
  it('accepts the common single and bulk job item contract', () => {
    expect(extensionJobImportItemSchema.safeParse({
      url: 'https://jobs.example/1',
      title: 'Software Engineer',
      employerName: 'Example',
      locationText: null,
      descriptionText: 'Build software'
    }).success).toBe(true);
  });

  it('rejects missing employer/title and unknown fields', () => {
    expect(extensionJobImportItemSchema.safeParse({
      url: 'https://jobs.example/1',
      title: 'Software Engineer'
    }).success).toBe(false);
    expect(extensionJobImportItemSchema.safeParse({
      url: 'https://jobs.example/1',
      title: 'Software Engineer',
      employerName: 'Example',
      extra: true
    }).success).toBe(false);
  });
});
