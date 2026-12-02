// @vitest-environment happy-dom
import { existsSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachSelectedApplicationDocumentsForSession } from './browser-assistance-attachments.js';
import type {
  BrowserAttachmentRuntime,
  BrowserAttachmentSession
} from './browser-assistance-attachments.js';
import type { BrowserLocator, BrowserPage } from './browser-driver.js';

const dependencies = vi.hoisted(() => ({
  getApplicationPreparationReview: vi.fn<typeof import('./application-preparation.js').getApplicationPreparationReview>(),
  getResumeDocument: vi.fn<typeof import('./resumes.js').getResumeDocument>(),
  getSearchPreferences: vi.fn<typeof import('./jobs.js').getSearchPreferences>(),
  recordApplicationDocumentExport: vi.fn<typeof import('./application-document-exports.js').recordApplicationDocumentExport>(),
  recordBrowserDebug: vi.fn<typeof import('./browser-debug.js').recordBrowserDebug>()
}));

vi.mock('./application-preparation.js', () => ({
  getApplicationPreparationReview: dependencies.getApplicationPreparationReview
}));
vi.mock('./resumes.js', () => ({
  getResumeDocument: dependencies.getResumeDocument
}));
vi.mock('./jobs.js', () => ({
  getSearchPreferences: dependencies.getSearchPreferences
}));
vi.mock('./application-document-exports.js', () => ({
  recordApplicationDocumentExport: dependencies.recordApplicationDocumentExport
}));
vi.mock('./browser-debug.js', () => ({
  recordBrowserDebug: dependencies.recordBrowserDebug
}));

const applicationId = 'application-1';
const sourcePdf = Buffer.from('%PDF-1.7 synthetic Maxer resume fixture');

function createBrowserPage(employerUrl = 'https://jobs.lever.co/acme/software-engineer') {
  document.body.innerHTML = [
    '<form class="application-form">',
    '  <div data-testid="field">',
    '    <label for="resume-file">Resume</label>',
    '    <input id="resume-file" name="resume" type="file" accept=".pdf" required>',
    '    <span id="resume-filename"></span>',
    '  </div>',
    '  <label for="first-name">First name</label>',
    '  <input id="first-name" name="firstName" type="text" value="Synthetic Applicant">',
    '</form>'
  ].join('');
  const fileInput = document.querySelector<HTMLInputElement>('#resume-file');
  const filename = document.querySelector<HTMLElement>('#resume-filename');
  if (!fileInput || !filename) throw new Error('The synthetic upload form did not mount.');

  fileInput.addEventListener('change', () => {
    filename.textContent = Array.from(fileInput.files ?? []).map((file) => file.name).join(', ');
  });

  let temporaryFilePath = '';
  let transferredBytes = Buffer.alloc(0);
  const makeLocator = (elements: Element[]): BrowserLocator => ({
    count: async () => elements.length,
    first: () => makeLocator(elements.slice(0, 1)),
    nth: (index) => makeLocator(elements.slice(index, index + 1)),
    evaluate: async <R>(callback: (element: Element) => R): Promise<R> => {
      const element = elements[0];
      if (!element) throw new Error('The requested synthetic browser element was not found.');
      return await callback(element) as R;
    },
    evaluateAll: async <R, A = undefined>(
      callback: (items: Element[], argument?: A) => R,
      argument?: A
    ): Promise<R> => await callback(elements, argument) as R,
    setInputFiles: async (paths: string[]) => {
      const input = elements[0];
      if (!(input instanceof HTMLInputElement)) throw new Error('The target is not a file input.');
      temporaryFilePath = paths[0] ?? '';
      const files = paths.map((path) => {
        const bytes = readFileSync(path);
        transferredBytes = Buffer.from(bytes);
        return new File([new Uint8Array(bytes)], basename(path), { type: 'application/pdf' });
      });
      Object.defineProperty(input, 'files', { configurable: true, value: files });
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }) as BrowserLocator;

  const page = {
    url: async () => employerUrl,
    locator: (selector: string) => makeLocator(Array.from(document.querySelectorAll(selector))),
    inspect: async () => ({
      url: employerUrl,
      title: 'Synthetic employer application',
      text: document.body.textContent ?? '',
      httpStatus: 200,
      applicationFormVisible: true
    }),
    startUploadDiagnostics: vi.fn<() => void>(),
    stopUploadDiagnostics: vi.fn<() => unknown[]>(() => [])
  } as unknown as BrowserPage;

  return {
    page,
    get temporaryFilePath() { return temporaryFilePath; },
    get transferredBytes() { return transferredBytes; }
  };
}

function createRuntime(
  page: BrowserPage,
  provider: BrowserAttachmentSession['details']['provider'],
  host: string
) {
  const session: BrowserAttachmentSession = {
    details: { applicationId, provider, host },
    page,
    driverSession: { isConnected: async () => true },
    verifiedAttachments: [],
    pendingAttachments: []
  };
  const runtime: BrowserAttachmentRuntime = {
    getSession: (requestedApplicationId) => requestedApplicationId === applicationId ? session : null,
    requireApplicationCapability: () => ({ host }),
    requireRunningBrowserSession: async () => undefined
  };
  return { runtime, session };
}

describe('browser attachment-service transfer integration', () => {
  let loadedDocumentBytes: Buffer | null = null;

  beforeEach(() => {
    vi.clearAllMocks();
    loadedDocumentBytes = null;
    dependencies.getApplicationPreparationReview.mockReturnValue({
      jobTitle: 'Software Engineer',
      selection: {
        resumeId: 'resume-1',
        tailoringId: null,
        coverLetterId: null,
        attachmentIds: []
      }
    });
    dependencies.getResumeDocument.mockImplementation(() => {
      loadedDocumentBytes = Buffer.from(sourcePdf);
      return {
        document: { filename: 'candidate-resume.pdf', contentType: 'application/pdf' },
        bytes: loadedDocumentBytes
      };
    });
    dependencies.getSearchPreferences.mockReturnValue({ browserDebugEnabled: false });
    dependencies.recordApplicationDocumentExport.mockReturnValue('document-export-1');
  });

  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });

  it('transfers the selected resume through the employer file input and records verified upload evidence', async () => {
    vi.useFakeTimers();
    const browser = createBrowserPage();
    const { runtime, session } = createRuntime(browser.page, 'lever', 'jobs.lever.co');

    const uploadPromise = attachSelectedApplicationDocumentsForSession(applicationId, runtime);
    await vi.advanceTimersByTimeAsync(3_000);
    const result = await uploadPromise;

    expect(result).toEqual({
      attachedCount: 1,
      attachedFiles: ['candidate-resume.pdf'],
      notAttached: []
    });
    expect(browser.transferredBytes.equals(sourcePdf)).toBe(true);
    expect(browser.temporaryFilePath).not.toBe('');
    expect(existsSync(browser.temporaryFilePath)).toBe(false);
    expect(browser.page.startUploadDiagnostics).toHaveBeenCalledOnce();
    expect(browser.page.stopUploadDiagnostics).toHaveBeenCalledOnce();
    expect(session.pendingAttachments).toEqual([]);
    expect(session.verifiedAttachments).toHaveLength(1);
    expect(session.verifiedAttachments[0]).toMatchObject({
      label: expect.stringContaining('Resume'),
      files: [{
        name: 'candidate-resume.pdf',
        sizeBytes: sourcePdf.length,
        contentType: 'application/pdf',
        sha256: expect.any(String),
        documentExportId: 'document-export-1',
        documentType: 'uploaded_resume',
        documentId: 'resume-1',
        documentVersion: 1,
        format: 'pdf',
        evidenceSource: 'maxer_upload_verified'
      }]
    });
    expect(dependencies.recordApplicationDocumentExport).toHaveBeenCalledWith(expect.objectContaining({
      applicationId,
      documentType: 'uploaded_resume',
      documentId: 'resume-1',
      fileSha256: expect.any(String),
      byteLength: sourcePdf.length
    }));
    expect(loadedDocumentBytes?.every((byte) => byte === 0)).toBe(true);
  });

  it('rejects manual-only adapters before loading selected document bytes', async () => {
    const browser = createBrowserPage('https://apply.workable.com/acme/software-engineer');
    const { runtime } = createRuntime(browser.page, 'workable', 'apply.workable.com');

    await expect(attachSelectedApplicationDocumentsForSession(applicationId, runtime))
      .rejects.toThrow(/does not have a verified document-upload transport/i);

    expect(dependencies.getApplicationPreparationReview).not.toHaveBeenCalled();
    expect(dependencies.getResumeDocument).not.toHaveBeenCalled();
    expect(browser.page.startUploadDiagnostics).not.toHaveBeenCalled();
  });
});
