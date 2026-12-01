import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET as listDocuments, POST as saveDocument } from './+server.js';
import { GET as getDocument } from './[id]/+server.js';
import { GET as previewDocument } from './[id]/preview/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const design = {
  accentColor: '#0A6164',
  titleColor: '#102A43',
  bodyColor: '#243B53',
  bodySize: 10,
  titleSize: 24,
  subtitleSize: 10,
  headingSize: 11,
  margin: 48,
  spacing: 'normal',
  lineSpacing: 1.35,
  paragraphSpacing: 4,
  pageSize: 'letter',
  headerStyle: 'rule',
  headingCase: 'uppercase',
  titleAlignment: 'left',
  headingRule: true,
  showPageNumbers: true
};

const content = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.test',
  phone: '612-555-0144',
  location: 'Bloomington, MN',
  targetTitle: 'Customer Support Specialist',
  targetEmployer: 'Example Employer',
  summary: 'Customer support specialist with documented experience resolving customer issues.',
  skills: 'Customer service\\nTroubleshooting\\nWritten communication',
  experience: 'Retail Associate | Example Store | 2022-2025\\nResolved customer questions and processed transactions.',
  education: 'High School Diploma',
  certifications: ''
};

const sections = [
  { id: 'summary', title: 'Professional Summary', visible: true },
  { id: 'skills', title: 'Core Skills', visible: true },
  { id: 'experience', title: 'Experience', visible: true },
  { id: 'custom-highlights', title: 'Selected Highlights', visible: true, content: 'Handled customer escalations and documented solutions.' }
];

function event(ownerId: number | null, body?: unknown, id = '', path?: string): never {
  const request = new Request('http://127.0.0.1' + (path ?? ('/api/resume-builder/documents' + (id ? '/' + id + '/preview' : ''))), {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    });
  return {
    locals: { ownerId },
    params: { id },
    request,
    url: new URL(request.url)
  } as never;
}

function documentInput(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Jordan Taylor - Customer Support',
    content,
    sections,
    template: 'custom',
    design,
    sourceKind: 'profile',
    sourceId: null,
    ...overrides
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-builder-documents-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('saved resume document API and preview', () => {
  it('requires an owner session and validates section identifiers and custom content', async () => {
    expect((await saveDocument(event(null, documentInput()))).status).toBe(401);
    expect((await previewDocument(event(null, undefined, '00000000-0000-4000-8000-000000000099'))).status).toBe(401);

    const duplicate = await saveDocument(event(1, documentInput({
      sections: [
        { id: 'summary', title: 'Summary', visible: true },
        { id: 'summary', title: 'Duplicated summary', visible: true }
      ]
    })));
    expect(duplicate.status).toBe(400);

    const builtInContent = await saveDocument(event(1, documentInput({
      sections: [{ id: 'summary', title: 'Summary', visible: true, content: 'Override built-in data' }]
    })));
    expect(builtInContent.status).toBe(400);

    const tooManySections = await saveDocument(event(1, documentInput({
      sections: Array.from({ length: 41 }, (_, index) => ({
        id: 'custom-section-' + index,
        title: 'Section ' + index,
        visible: true,
        content: 'Section content'
      }))
    })));
    expect(tooManySections.status).toBe(400);

    const resumeTemplateOnCv = await saveDocument(event(1, documentInput({
      title: 'CV · Incorrect template',
      template: 'custom'
    })));
    expect(resumeTemplateOnCv.status).toBe(400);

    const cvTemplateOnResume = await saveDocument(event(1, documentInput({
      title: 'Jordan Taylor - Resume',
      template: 'academic'
    })));
    expect(cvTemplateOnResume.status).toBe(400);

    const missingVersion = await saveDocument(event(1, documentInput({
      id: '00000000-0000-4000-8000-000000000099'
    })));
    expect(missingVersion.status).toBe(400);
  });

  it('saves a custom design, rejects stale revisions, and preserves the latest version', async () => {
    const created = await saveDocument(event(1, documentInput()));
    expect(created.status).toBe(201);
    const document = (await created.json()).document as {
      id: string;
      version: number;
      sections: Array<{ id: string; content?: string }>;
    };
    expect(document.id).toMatch(/^[0-9a-f-]{36}$/i);
    expect(document.version).toBe(1);
    expect(document.sections).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'custom-highlights', content: 'Handled customer escalations and documented solutions.' })
    ]));

    const stale = await saveDocument(event(1, documentInput({
      id: document.id,
      expectedVersion: 4,
      title: 'Stale overwrite attempt'
    })));
    expect(stale.status).toBe(409);
    expect((await stale.json()).error).toMatch(/changed in another editor/i);

    const updated = await saveDocument(event(1, documentInput({
      id: document.id,
      expectedVersion: 1,
      title: 'Jordan Taylor - Revised Resume',
      content: { ...content, summary: 'Updated, evidence-backed customer support summary.' },
      sections: sections.map((section) => section.id === 'custom-highlights'
        ? Object.assign({}, section, { content: 'Documented customer issues and verified resolutions.' })
        : section)
    })));
    expect(updated.status).toBe(200);
    expect((await updated.json()).document).toMatchObject({
      id: document.id,
      version: 2,
      title: 'Jordan Taylor - Revised Resume',
      content: { summary: 'Updated, evidence-backed customer support summary.' }
    });

    const missing = await previewDocument(event(1, undefined, '00000000-0000-4000-8000-000000000099'));
    expect(missing.status).toBe(404);
  });

  it('saves a CV with academic sections as a separate versioned document', async () => {
    const cvSections = [
      { id: 'summary', title: 'Professional Profile', visible: true },
      { id: 'education', title: 'Education and Academic Qualifications', visible: true },
      { id: 'experience', title: 'Academic and Professional Appointments', visible: true },
      { id: 'custom-publications', title: 'Publications', visible: true, content: 'Taylor, J. (2025). A documented research contribution.' },
      { id: 'custom-teaching', title: 'Teaching and Mentoring', visible: true, content: 'Peer tutoring and introductory workshop facilitation.' },
      { id: 'custom-grants', title: 'Grants and Fellowships', visible: true, content: 'Departmental research fellowship.' }
    ];
    const created = await saveDocument(event(1, documentInput({
      title: 'CV · Jordan Taylor',
      template: 'academic',
      content: {
        ...content,
        targetTitle: '',
        targetEmployer: '',
        summary: 'Research and academic profile.',
        experience: 'Research Assistant | Example University | 2023-2025\\nSupported literature review and data collection.'
      },
      sections: cvSections
    })));
    expect(created.status).toBe(201);
    const document = (await created.json()).document as {
      id: string;
      title: string;
      template: string;
      version: number;
      sections: Array<{ id: string; content?: string }>;
    };
    expect(document).toMatchObject({
      title: 'CV · Jordan Taylor',
      template: 'academic',
      version: 1,
      sections: expect.arrayContaining([
        expect.objectContaining({ id: 'custom-publications', content: 'Taylor, J. (2025). A documented research contribution.' }),
        expect.objectContaining({ id: 'custom-teaching' }),
        expect.objectContaining({ id: 'custom-grants' })
      ])
    });
    const deniedList = await listDocuments(event(null));
    expect(deniedList.status).toBe(401);
    const resumeList = await listDocuments(event(1));
    expect(resumeList.status).toBe(200);
    expect((await resumeList.json()).documents).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'Jordan Taylor - Revised Resume' })
    ]));
    const cvList = await listDocuments(event(1, undefined, '', '/api/resume-builder/documents?studioKind=cv'));
    expect(cvList.status).toBe(200);
    expect((await cvList.json()).documents).toEqual(expect.arrayContaining([
      expect.objectContaining({ title: 'CV · Jordan Taylor', template: 'academic' })
    ]));
    const cvDocument = await getDocument(event(1, undefined, document.id, '/api/resume-builder/documents/' + document.id + '?studioKind=cv'));
    expect(cvDocument.status).toBe(200);
    expect((await cvDocument.json()).document).toMatchObject({
      id: document.id,
      title: 'CV · Jordan Taylor',
      template: 'academic'
    });
    const wrongStudio = await getDocument(event(1, undefined, document.id, '/api/resume-builder/documents/' + document.id + '?studioKind=resume'));
    expect(wrongStudio.status).toBe(404);
    const preview = await previewDocument(event(1, undefined, document.id));
    expect(preview.status).toBe(200);
    expect(Buffer.from(await preview.arrayBuffer()).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('renders a private PDF preview and returns a safe error for a corrupted saved snapshot', async () => {
    const created = await saveDocument(event(1, documentInput()));
    expect(created.status).toBe(201);
    const document = (await created.json()).document as { id: string };

    const preview = await previewDocument(event(1, undefined, document.id));
    expect(preview.status).toBe(200);
    expect(preview.headers.get('content-type')).toBe('application/pdf');
    expect(preview.headers.get('cache-control')).toBe('private, no-store');
    expect(Buffer.from(await preview.arrayBuffer()).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    getDatabase().sqlite.prepare(
      "UPDATE resume_builder_documents SET content_json='{' WHERE id=?"
    ).run(document.id);
    const corrupted = await previewDocument(event(1, undefined, document.id));
    expect(corrupted.status).toBe(422);
    expect(await corrupted.text()).toMatch(/preview could not be generated/i);
  });
});
