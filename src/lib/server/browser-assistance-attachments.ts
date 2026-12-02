// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getApplicationAdapterSubmissionSpec, getApplicationAdapterUploadSpec, isApplicationAdapterUploadFileAllowed, isApplicationAdapterUploadContentAllowed } from '../application-adapters.js';
import type { BrowserLocator, BrowserPage, BrowserProvider, BrowserDriverSession, BrowserUploadNetworkDiagnostic } from './browser-driver.js';
import { BrowserAssistanceError } from './browser-assistance-errors.js';
import { resolveApplicationFormFieldSelector } from './browser-assistance-questions.js';
import { isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
import { getSearchPreferences } from './jobs.js';
import { recordBrowserDebug } from './browser-debug.js';
import { getResumeDocument } from './resumes.js';
import { getResumeTailoring } from './resume-tailorings.js';
import { getCoverLetter } from './cover-letters.js';
import { getApplicationPreparationReview } from './application-preparation.js';
import { recordApplicationDocumentExport, type ApplicationDocumentFormat, type ApplicationDocumentType } from './application-document-exports.js';
import { buildCoverLetterDocumentBlocks, buildResumeDocumentBlocks, renderDocumentPdf } from './document-rendering.js';

export function shouldClearUnconfirmedEmployerFileSelection(input: {
  hadExistingSelection: boolean;
  fileInputRetained: boolean;
  uploadPending: boolean;
  pageLevelPending: boolean;
  hasRemoveAction: boolean;
  filenameVisible: boolean;
  networkEventCount: number;
  uploadFailed: boolean;
}): boolean {
  return !input.hadExistingSelection && input.fileInputRetained &&
    !input.uploadPending && !input.pageLevelPending &&
    !input.hasRemoveAction && !input.filenameVisible &&
    input.uploadFailed;
}

export interface PendingEmployerAttachment {
  controlIdentity: string;
  files: Array<{ name: string; sizeBytes: number; contentType: string; sha256: string }>;
}

export interface VerifiedEmployerAttachmentFile {
  name: string;
  sizeBytes: number;
  contentType: string;
  sha256: string;
  documentExportId: string | null;
  documentType: ApplicationDocumentType;
  documentId: string;
  documentVersion: number;
  format: ApplicationDocumentFormat | null;
  evidenceSource: 'maxer_upload_verified';
}
export interface VerifiedEmployerAttachment {
  controlIdentity: string;
  label: string;
  files: VerifiedEmployerAttachmentFile[];
}
export interface BrowserAttachmentSession {
  details: { applicationId: string; provider: BrowserProvider; host: string };
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
  verifiedAttachments: VerifiedEmployerAttachment[];
  pendingAttachments: PendingEmployerAttachment[];
}
export interface BrowserAttachmentRuntime {
  getSession(applicationId: string): BrowserAttachmentSession | null;
  requireApplicationCapability(applicationId: string, capability: 'attach_documents'): { host: string };
  requireRunningBrowserSession(session: BrowserAttachmentSession): Promise<void>;
}

export interface ApplicationUploadDocument {
  role: 'resume' | 'coverLetter' | 'attachment';
  filename: string;
  contentType: string;
  bytes: Buffer;
  documentType: ApplicationDocumentType;
  documentId: string;
  documentVersion: number;
  format: ApplicationDocumentFormat | null;
}

function applicationDocumentFormat(filename: string, contentType: string): ApplicationDocumentFormat | null {
  const extension = filename.toLowerCase().split('.').at(-1);
  if (extension === 'pdf' || contentType.toLowerCase() === 'application/pdf') return 'pdf';
  if (extension === 'docx' || contentType.toLowerCase() === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (extension === 'txt' || contentType.toLowerCase() === 'text/plain') return 'txt';
  return null;
}

export interface EmployerFileInput {
  index: number;
  id: string;
  name: string;
  testId: string;
  automationId: string;
  label: string;
  accessibleLabel: string;
  contextText: string;
  hasRemoveAction: boolean;
  uploadPending: boolean;
  uploadError: string;
  uploadErrorCategory: string;
  accept: string;
  advertisedFormats: string[];
  multiple: boolean;
  hasFiles: boolean;
  files: Array<{ name: string; size: number; contentType: string; sha256?: string | null }>;
  disabled: boolean;
  required: boolean;
  visible: boolean;
  triggerVisible: boolean;
  helpPresent: boolean;
  advertisedMaxBytes: number | null;
  advertisedMaxCount: number | null;
  describedByCount: number;
  ariaInvalid: boolean;
  nativeValid: boolean;
  hasProgressIndicator: boolean;
  progressPercent: number | null;
}

export function employerFileInputIdentity(input: Pick<EmployerFileInput, 'id' | 'name' | 'testId' | 'automationId' | 'accessibleLabel'>): string {
  const stableAttribute = [
    ['id', input.id],
    ['automationId', input.automationId],
    ['testId', input.testId],
    ['name', input.name]
  ].find(([, value]) => Boolean(value?.trim()));
  const stableValue = stableAttribute?.[1]?.trim();
  if (stableAttribute && stableValue) {
    return stableAttribute[0] + ':' + stableValue.toLowerCase();
  }
  return 'accessibleLabel:' + input.accessibleLabel.trim().toLowerCase();
}

export function isEmployerPendingFileSelectionMatch(
  inputFiles: readonly { name: string; size: number; contentType: string }[],
  pendingFiles: readonly { name: string; sizeBytes: number; contentType: string }[]
): boolean {
  return pendingFiles.length > 0 && inputFiles.length === pendingFiles.length &&
    pendingFiles.every((pending, index) =>
      inputFiles[index]?.name === pending.name &&
      inputFiles[index]?.size === pending.sizeBytes &&
      inputFiles[index]?.contentType.toLowerCase() === pending.contentType.toLowerCase()
    );
}

export function canReplaceEmployerFileInputSelection(
  currentFiles: readonly { name: string; size: number; contentType: string; sha256?: string }[],
  pendingFiles?: readonly { name: string; sizeBytes: number; contentType: string; sha256: string }[]
): boolean {
  if (!pendingFiles) return currentFiles.length === 0;
  return isEmployerPendingFileSelectionMatch(currentFiles, pendingFiles) &&
    currentFiles.every((file, index) => Boolean(file.sha256) && file.sha256 === pendingFiles[index]?.sha256);
}

export function isEmployerFileInputAvailable(
  input: Pick<EmployerFileInput, 'disabled' | 'hasFiles' | 'hasRemoveAction' | 'contextText'>,
  knownFilenames: readonly string[],
  alreadyVerified = false,
  matchingPendingSelection = false
): boolean {
  const context = input.contextText.toLowerCase();
  const filenameVisible = knownFilenames.some((filename) => filename.trim() && context.includes(filename.toLowerCase()));
  return !input.disabled && !alreadyVerified && (
    matchingPendingSelection ||
    (!input.hasFiles && !input.hasRemoveAction && !filenameVisible)
  );
}

export function resolveEmployerAttachmentReviewFiles(
  inputFiles: readonly { name: string; size: number; contentType: string; sha256?: string | null }[],
  verifiedFiles: readonly VerifiedEmployerAttachmentFile[],
  verifiedAttachmentStillVisible: boolean
): Array<{ name: string; sizeBytes: number; contentType: string; sha256?: string | null; documentExportId?: string | null; documentType?: ApplicationDocumentType; documentId?: string; documentVersion?: number; format?: ApplicationDocumentFormat | null; evidenceSource?: 'maxer_upload_verified' }> {
  if (inputFiles.length) return inputFiles.map((file) => {
    const verified = verifiedFiles.find((candidate) =>
      candidate.name === safeEmployerFilename(file.name) && candidate.sizeBytes === file.size &&
      candidate.contentType.toLowerCase() === file.contentType.toLowerCase()
    );
    return verified ? { ...verified, name: file.name } : {
      name: file.name, sizeBytes: file.size, contentType: file.contentType, sha256: file.sha256 ?? null
    };
  });
  return verifiedAttachmentStillVisible ? [...verifiedFiles] : [];
}

function formatUploadSizeMiB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
}

export async function inspectEmployerFileInputs(page: BrowserPage): Promise<EmployerFileInput[]> {
  return page.locator('input[type="file"]').evaluateAll((elements) =>
    elements.map((element, index) => {
      const input = element as HTMLInputElement;
      const explicitLabels = Array.from(document.querySelectorAll('label'))
        .filter((label) => label.htmlFor === input.id && Boolean(input.id))
        .map((label) => label.textContent ?? '');
      const labelledBy = (input.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '');
      const describedByIds = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      const helpText = describedByIds.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const fieldContainer = input.closest('label, fieldset, [role="group"], [data-automation-id="formField"], [data-testid="field"], [data-test="field"], [data-field]');
      const context = fieldContainer?.textContent ?? [
        input.parentElement?.textContent,
        input.parentElement?.parentElement?.textContent,
        input.parentElement?.parentElement?.parentElement?.textContent
      ].filter((value): value is string => typeof value === 'string' && value.length <= 1200)
        .find((value) => /\b(resume|cv|cover letter|supporting document|additional document|portfolio|transcript|certification|upload|attach)\b/i.test(value)) ?? '';
      const files = Array.from(input.files ?? []).slice(0, 10).map((file) => ({
        name: file.name.slice(0, 200),
        size: file.size,
        contentType: file.type.slice(0, 120)
      }));
      const accessibleLabel = [
        input.name, input.id, input.getAttribute('data-testid'), input.getAttribute('data-automation-id'),
        input.getAttribute('aria-label'), ...explicitLabels, ...labelledBy
      ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      let uploadContainer: HTMLElement | null = input.parentElement;
      let hasRemoveAction = false;
      for (let ancestor = input.parentElement, depth = 0; ancestor && depth < 7; ancestor = ancestor.parentElement, depth += 1) {
        const removeControl = Array.from(ancestor.querySelectorAll('button, [role="button"], a')).find((control) => {
          const label = [
            control.textContent,
            control.getAttribute('aria-label'),
            control.getAttribute('title')
          ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
          const style = getComputedStyle(control);
          return /\b(remove|delete)\b/i.test(label) &&
            control.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
        });
        if (removeControl) {
          uploadContainer = ancestor;
          hasRemoveAction = true;
          break;
        }
      }
      const contextText = ((hasRemoveAction ? uploadContainer?.innerText : context) ?? context).replace(/\s+/g, ' ').trim().slice(0, 1600);
      const globalAlerts = Array.from(document.querySelectorAll('[role="alert"], [aria-live="assertive"], [data-testid*="error"], [class*="error"]'))
        .filter((node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' &&
          getComputedStyle(node).display !== 'none')
        .map((node) => node.textContent ?? '')
        .filter((text) => /\b(uploadFile|upload|file|resume|document|attachment)\b/i.test(text))
        .slice(0, 5);
      const constraintText = [helpText, context, contextText, ...globalAlerts].filter(Boolean).join(' ');
      const advertisedFormats = [...new Set([
        ...Array.from((input.accept ?? '').matchAll(/\.([a-z0-9]{2,8})\b/gi)).flatMap((match) => match[1] ? [match[1].toLowerCase()] : []),
        ...Array.from(constraintText.matchAll(/\b(pdf|docx?|rtf|txt|odt|pages|jpe?g|png|gif)\b/gi)).flatMap((match) => match[1] ? [match[1].toLowerCase()] : [])
      ])].slice(0, 12);
      const uploadPending = /\b(uploading|processing upload|scanning file|upload pending|please wait)\b/i.test(contextText);
      const uploadError = constraintText.match(/(?:upload failed|could not upload|unable to upload|unsupported file type|file type not allowed|file is too large|file exceeds the maximum|maximum file size|invalid file type|file is required|only (?:pdf|docx?|rtf|txt) files?[^.!\n]{0,100}|cannot read properties of (?:undefined|null) \(reading ['"]uploadFile['"]\))[^.!\n]{0,180}/i)?.[0] ?? '';
      const uploadErrorCategory = !uploadError ? '' :
        /cannot read properties of (?:undefined|null) \(reading ['"]uploadFile['"]\)/i.test(uploadError) ? 'employer_script_error' :
        /unsupported|invalid file type|type not allowed|only (?:pdf|docx?|rtf|txt)/i.test(uploadError) ? 'unsupported_type' :
        /too large|exceeds|maximum file size/i.test(uploadError) ? 'size_limit' :
        /required/i.test(uploadError) ? 'required' :
        /network|connection|timeout/i.test(uploadError) ? 'network' : 'employer_validation';
      const maxSizeMatch = /(?:max(?:imum)?(?: file)? size|file size limit|up to|limit of|no larger than|less than|per[- ]file limit)(?:\s*(?:is|of|to|:))?\s*(\d+(?:[.,]\d+)?)\s*(bytes?|b|kb|mb|gb|kib|mib|gib)\b/i.exec(constraintText);
      const maxSizeUnit = (maxSizeMatch?.[2] ?? '').toLowerCase();
      const maxSizeMultiplier = maxSizeUnit.endsWith('ib') ? 1024 ** (maxSizeUnit.startsWith('g') ? 3 : maxSizeUnit.startsWith('m') ? 2 : maxSizeUnit.startsWith('k') ? 1 : 0) :
        maxSizeUnit.startsWith('g') ? 1000 ** 3 :
        maxSizeUnit.startsWith('m') ? 1000 ** 2 :
        maxSizeUnit.startsWith('k') ? 1000 : 1;
      const maxSizeValue = maxSizeMatch?.[1];
      const advertisedMaxBytes = maxSizeMatch && maxSizeValue !== undefined
        ? Math.round(Number(maxSizeValue.replace(',', '.')) * maxSizeMultiplier)
        : null;
      const maxCountMatch = /(?:max(?:imum)?(?: of)?|up to|limit of)\s*(\d+)\s*(?:files?|documents?)\b/i.exec(constraintText);
      const controlStyle = getComputedStyle(input);
      const triggerTargets = new Set<Element>();
      const wrappingLabel = input.closest('label');
      if (wrappingLabel) triggerTargets.add(wrappingLabel);
      for (const label of Array.from(document.querySelectorAll('label')).filter((candidate) => candidate.htmlFor === input.id && Boolean(input.id))) {
        triggerTargets.add(label);
      }
      for (let ancestor = input.parentElement, depth = 0; ancestor && depth < 6; ancestor = ancestor.parentElement, depth += 1) {
        for (const target of Array.from(ancestor.querySelectorAll('button, [role="button"], label'))) triggerTargets.add(target);
      }
      const triggerVisible = Array.from(triggerTargets).some((target) => {
        const label = [target.textContent, target.getAttribute('aria-label'), target.getAttribute('title')].filter(Boolean).join(' ');
        const style = getComputedStyle(target);
        return /\b(upload|attach|choose|browse|select)\b/i.test(label) &&
          target.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      });
      const progressElement = Array.from((uploadContainer ?? input.parentElement ?? document.body).querySelectorAll('progress, [role="progressbar"], [aria-busy="true"]'))
        .find((node) => node.getClientRects().length > 0);
      const rawProgressValue = progressElement instanceof HTMLProgressElement ? progressElement.value :
        Number(progressElement?.getAttribute('aria-valuenow') ?? NaN);
      const progressPercent = Number.isFinite(rawProgressValue) && rawProgressValue >= 0 && rawProgressValue <= 100
        ? Math.round(rawProgressValue) : null;
      return {
        index,
        id: input.id,
        name: input.name,
        testId: input.getAttribute('data-testid') ?? '',
        automationId: input.getAttribute('data-automation-id') ?? '',
        label: [accessibleLabel, context].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 500),
        accessibleLabel,
        contextText,
        hasRemoveAction,
        uploadPending,
        uploadError,
        uploadErrorCategory,
        accept: input.accept ?? '',
        advertisedFormats,
        multiple: input.multiple,
        hasFiles: files.length > 0,
        files,
        disabled: input.disabled,
        required: input.required || input.getAttribute('aria-required') === 'true',
        visible: input.getClientRects().length > 0 && controlStyle.visibility !== 'hidden' && controlStyle.display !== 'none',
        triggerVisible,
        helpPresent: Boolean(helpText.trim()),
        advertisedMaxBytes,
        advertisedMaxCount: maxCountMatch ? Number(maxCountMatch[1]) : null,
        describedByCount: describedByIds.length,
        ariaInvalid: input.getAttribute('aria-invalid') === 'true',
        nativeValid: input.checkValidity(),
        hasProgressIndicator: Boolean(progressElement),
        progressPercent
      };
    })
  );
}

export function hasSuccessfulGreenhouseUploadStorageResponse(
  events: readonly BrowserUploadNetworkDiagnostic[]
): boolean {
  return events.some((event) =>
    /^grnhse-prod-[a-z0-9-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/i.test(event.host) &&
    event.phase === 'response' &&
    event.routeClass === 'multipart' &&
    event.method.toUpperCase() === 'POST' &&
    ['xhr', 'fetch'].includes(event.resourceType.toLowerCase()) &&
    event.status === 201 &&
    event.requestMime.toLowerCase().split(';', 1)[0] === 'multipart/form-data' &&
    event.responseMime.toLowerCase().split(';', 1)[0] === 'application/xml' &&
    event.responseErrorCategory === null &&
    event.failureCode === null
  );
}

export function isConfirmedGreenhouseUploadAttachment(
  filenameVisible: boolean,
  uploadPending: boolean,
  uploadErrorCategory: string,
  events: readonly BrowserUploadNetworkDiagnostic[]
): boolean {
  return filenameVisible && !uploadPending && uploadErrorCategory === 'none' &&
    hasSuccessfulGreenhouseUploadStorageResponse(events);
}

export function isEmployerUploadConfirmationSatisfied(input: {
  confirmation: 'retained-input-or-rendered-item' | 'rendered-item-and-storage-evidence';
  retainedFilesConfirmed: boolean;
  renderedItemConfirmed: boolean;
  filenameVisible: boolean;
  uploadPending: boolean;
  uploadErrorCategory: string;
  networkEvents: readonly BrowserUploadNetworkDiagnostic[];
}): boolean {
  if (input.confirmation === 'rendered-item-and-storage-evidence') {
    return isConfirmedGreenhouseUploadAttachment(
      input.filenameVisible,
      input.uploadPending,
      input.uploadErrorCategory,
      input.networkEvents
    );
  }
  return input.retainedFilesConfirmed || input.renderedItemConfirmed;
}

function recordEmployerUploadNetworkDiagnostics(
  enabled: boolean,
  provider: BrowserProvider,
  events: BrowserUploadNetworkDiagnostic[]
): void {
  for (const [index, event] of events.entries()) {
    recordBrowserDebug(enabled, 'browser', 'employer upload network activity', {
      provider,
      eventIndex: index + 1,
      host: event.host,
      routeClass: event.routeClass,
      method: event.method,
      resourceType: event.resourceType,
      phase: event.phase,
      status: event.status,
      responseErrorCategory: event.responseErrorCategory,
      failureCode: event.failureCode,
      requestBytes: event.requestBytes,
      responseBytes: event.responseBytes,
      requestMime: event.requestMime || 'unknown',
      responseMime: event.responseMime || 'unknown'
    }, event.phase === 'failed' || (event.status !== null && event.status >= 400) ? 'warn' : 'info');
  }
}

function employerFileIdentityAttributes(input: EmployerFileInput) {
  return [
    ['id', input.id],
    ['name', input.name],
    ['data-testid', input.testId],
    ['data-automation-id', input.automationId]
  ] as const;
}

function findUniqueEmployerFileInputIdentities(
  liveInputs: EmployerFileInput[],
  expected: EmployerFileInput
): Array<{ attribute: string; value: string; input: EmployerFileInput }> {
  const readValue = (input: EmployerFileInput, attribute: string): string => {
    if (attribute === 'id') return input.id;
    if (attribute === 'name') return input.name;
    if (attribute === 'data-testid') return input.testId;
    return input.automationId;
  };
  const matches: Array<{ attribute: string; value: string; input: EmployerFileInput }> = [];
  for (const [attribute, value] of employerFileIdentityAttributes(expected)) {
    if (!value) continue;
    const candidates = liveInputs.filter((input) => readValue(input, attribute) === value);
    const [candidate] = candidates;
    if (candidates.length === 1 && candidate) matches.push({ attribute, value, input: candidate });
  }
  return matches;
}

function findEmployerFileInput(liveInputs: EmployerFileInput[], expected: EmployerFileInput): EmployerFileInput | undefined {
  const identityMatch = findUniqueEmployerFileInputIdentities(liveInputs, expected)[0];
  if (identityMatch) return identityMatch.input;
  const accessibleMatches = liveInputs.filter((input) =>
    input.accessibleLabel === expected.accessibleLabel && input.accept === expected.accept && input.multiple === expected.multiple
  );
  if (accessibleMatches.length === 1) return accessibleMatches[0];
  const contextMatches = liveInputs.filter((input) =>
    input.label === expected.label && input.accept === expected.accept && input.multiple === expected.multiple
  );
  return contextMatches.length === 1 ? contextMatches[0] : undefined;
}

async function resolveCurrentEmployerFileInput(
  page: BrowserPage,
  expected: EmployerFileInput,
  allowPendingSelection = false
): Promise<BrowserLocator> {
  const liveInputs = await inspectEmployerFileInputs(page);
  const match = findEmployerFileInput(liveInputs, expected);
  if (!match) {
    throw new BrowserAssistanceError(
      'The employer upload form changed after an earlier document was attached. Maxer could not safely identify the remaining upload field; review the visible form and continue again.',
      409
    );
  }
  if (match.disabled || (!allowPendingSelection && (match.hasFiles || match.hasRemoveAction))) {
    throw new BrowserAssistanceError(
      'The employer upload field is no longer empty and enabled. Review the visible form before attaching another document.',
      409
    );
  }
  for (const { attribute, value } of findUniqueEmployerFileInputIdentities(liveInputs, match)) {
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      .replace(/\n/g, '\\a ').replace(/\r/g, '\\d ').replace(/\f/g, '\\c ');
    const selector = 'input[type="file"][' + attribute + '="' + escaped + '"]';
    if (selector.length <= 512) return page.locator(selector).first();
  }
  return page.locator('input[type="file"]').nth(match.index);
}

export async function inspectEmployerFileInputsForReview(page: BrowserPage): Promise<EmployerFileInput[]> {
  const inputs = await inspectEmployerFileInputs(page);
  let digestBudget = 30 * 1000 * 1000;
  const reviewed: EmployerFileInput[] = [];
  for (const input of inputs) {
    const totalBytes = input.files.reduce((sum, file) => sum + file.size, 0);
    const digestAllowed = input.files.length <= 10 && input.files.every((file) => file.size <= 10 * 1024 * 1024) && totalBytes <= digestBudget;
    const digests = digestAllowed ? await inspectEmployerFileInputSelection(page, input, true) : null;
    if (digestAllowed) digestBudget -= totalBytes;
    reviewed.push({
      ...input,
      files: input.files.map((file) => {
        const match = digests?.find((candidate) => candidate.name === file.name && candidate.size === file.size && candidate.contentType.toLowerCase() === file.contentType.toLowerCase());
        return { ...file, sha256: match?.sha256 ?? null };
      })
    });
  }
  return reviewed;
}

async function inspectEmployerFileInputSelection(
  page: BrowserPage,
  expected: EmployerFileInput,
  includeDigest = true
): Promise<Array<{ name: string; size: number; contentType: string; sha256: string }> | null> {
  return await page.locator('input[type="file"]').evaluateAll(async (elements, identity = { id: '', name: '', testId: '', automationId: '', accessibleLabel: '', label: '', accept: '', multiple: false, includeDigest: true }) => {
    const inputs = elements.filter((element): element is HTMLInputElement => element instanceof HTMLInputElement);
    let target: HTMLInputElement | undefined;
    for (const [attribute, value] of [
      ['id', identity.id],
      ['name', identity.name],
      ['data-testid', identity.testId],
      ['data-automation-id', identity.automationId]
    ] as const) {
      if (!value) continue;
      const matches = inputs.filter((input) => {
        if (attribute === 'id') return input.id === value;
        if (attribute === 'name') return input.name === value;
        if (attribute === 'data-testid') return input.getAttribute('data-testid') === value;
        return input.getAttribute('data-automation-id') === value;
      });
      if (matches.length === 1) {
        target = matches[0];
        break;
      }
    }

    const accessibleLabel = (input: HTMLInputElement) => {
      const explicitLabels = Array.from(document.querySelectorAll('label'))
        .filter((label) => label.htmlFor === input.id && Boolean(input.id))
        .map((label) => label.textContent ?? '');
      const labelledBy = (input.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '');
      return [
        input.name, input.id, input.getAttribute('data-testid'), input.getAttribute('data-automation-id'),
        input.getAttribute('aria-label'), ...explicitLabels, ...labelledBy
      ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    };
    const contextText = (input: HTMLInputElement) => {
      const fieldContainer = input.closest('label, fieldset, [role="group"], [data-automation-id="formField"], [data-testid="field"], [data-test="field"], [data-field]');
      return fieldContainer?.textContent ?? [
        input.parentElement?.textContent,
        input.parentElement?.parentElement?.textContent,
        input.parentElement?.parentElement?.parentElement?.textContent
      ].filter((value): value is string => typeof value === 'string' && value.length <= 1200)
        .find((value) => /\b(resume|cv|cover letter|supporting document|additional document|portfolio|transcript|certification|upload|attach)\b/i.test(value)) ?? '';
    };

    if (!target) {
      const accessibleMatches = inputs.filter((input) =>
        accessibleLabel(input) === identity.accessibleLabel &&
        input.accept === identity.accept &&
        input.multiple === identity.multiple
      );
      if (accessibleMatches.length === 1) target = accessibleMatches[0];
    }
    if (!target) {
      const contextMatches = inputs.filter((input) => {
        const label = [accessibleLabel(input), contextText(input)].filter(Boolean).join(' ')
          .replace(/\s+/g, ' ').trim().slice(0, 500);
        return label === identity.label && input.accept === identity.accept && input.multiple === identity.multiple;
      });
      if (contextMatches.length === 1) target = contextMatches[0];
    }
    if (!target) return null;

    return Promise.all(Array.from(target.files ?? []).slice(0, 10).map(async (file) => {
      let sha256 = '';
      if (identity.includeDigest) {
        const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
        sha256 = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
      }
      return { name: file.name, size: file.size, contentType: file.type, sha256 };
    }));
  }, {
    id: expected.id,
    name: expected.name,
    testId: expected.testId,
    automationId: expected.automationId,
    accessibleLabel: expected.accessibleLabel,
    label: expected.label,
    accept: expected.accept,
    multiple: expected.multiple,
    includeDigest
  });
}

function safeEmployerFilename(value: string): string {
  const safe = value.normalize('NFKD').replace(/[^a-zA-Z0-9._ -]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100);
  return safe || 'document.pdf';
}

function employerAcceptsFile(accept: string, document: ApplicationUploadDocument): boolean {
  if (!accept.trim()) return true;
  const extension = document.filename.toLowerCase().split('.').at(-1) ?? '';
  return accept.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean).some((item) => {
    if (item.startsWith('.')) return item.slice(1) === extension;
    if (item.endsWith('/*')) return document.contentType.startsWith(item.slice(0, -1));
    return item === document.contentType.toLowerCase();
  });
}

export interface EmployerDocumentAssignmentPlan {
  assignments: Map<number, ApplicationUploadDocument[]>;
  assigned: Set<ApplicationUploadDocument>;
  availableInputIndices: Set<number>;
  stalePendingControlIdentities: string[];
}

/**
 * Maps user-selected documents to employer upload fields without taking over
 * populated, disabled, already-verified, or ambiguously identified controls.
 * The caller remains responsible for applying stale-pending cleanup and for
 * rechecking file hashes immediately before replacing a pending selection.
 */
export function planEmployerDocumentAssignments(input: {
  provider: BrowserProvider;
  fileInputs: readonly EmployerFileInput[];
  documents: readonly ApplicationUploadDocument[];
  verifiedAttachments: readonly VerifiedEmployerAttachment[];
  pendingAttachments: readonly PendingEmployerAttachment[];
}): EmployerDocumentAssignmentPlan {
  const assignments = new Map<number, ApplicationUploadDocument[]>();
  const assigned = new Set<ApplicationUploadDocument>();
  const stalePendingControlIdentities = new Set<string>();
  const knownFilenames = input.documents.flatMap((document) => [
    document.filename,
    safeEmployerFilename(document.filename)
  ]);

  const available = (fileInput: EmployerFileInput): boolean => {
    const controlIdentity = employerFileInputIdentity(fileInput);
    const pending = input.pendingAttachments.find((item) => item.controlIdentity === controlIdentity);
    const matchingPendingSelection = Boolean(
      pending && isEmployerPendingFileSelectionMatch(fileInput.files, pending.files)
    );
    if (pending && !matchingPendingSelection) stalePendingControlIdentities.add(controlIdentity);

    return isEmployerFileInputAvailable(
      fileInput,
      knownFilenames,
      input.verifiedAttachments.some((item) => item.controlIdentity === controlIdentity),
      matchingPendingSelection
    );
  };

  const assign = (fileInput: EmployerFileInput | undefined, document: ApplicationUploadDocument): boolean => {
    if (!fileInput || !available(fileInput) ||
        !isApplicationAdapterUploadFileAllowed(input.provider, document.filename, document.contentType) ||
        !employerAcceptsFile(fileInput.accept, document)) return false;
    const currentDocuments = assignments.get(fileInput.index) ?? [];
    if (currentDocuments.length && !fileInput.multiple) return false;
    assignments.set(fileInput.index, [...currentDocuments, document]);
    assigned.add(document);
    return true;
  };

  const resumeInput = input.fileInputs.find((fileInput) =>
    available(fileInput) && /\b(resume|cv|curriculum vitae)\b/i.test(fileInput.label)
  );
  const genericSingle = input.fileInputs.length === 1 ? input.fileInputs[0] : undefined;
  const selectedResume = input.documents.find((document) => document.role === 'resume');
  const genericResumeInput = genericSingle && (
    /\b(resume|cv|curriculum vitae|application document)\b/i.test(genericSingle.label) ||
    !/\b(cover letter|covering letter|additional documents?|supporting documents?|portfolio|transcript|certifications?|references?|work samples?)\b/i.test(genericSingle.label)
  ) ? genericSingle : undefined;
  if (selectedResume) assign(resumeInput ?? genericResumeInput, selectedResume);

  const coverInput = input.fileInputs.find((fileInput) =>
    available(fileInput) && !assignments.has(fileInput.index) &&
    /\b(cover letter|covering letter)\b/i.test(fileInput.label)
  );
  const selectedCover = input.documents.find((document) => document.role === 'coverLetter');
  if (selectedCover) assign(coverInput, selectedCover);

  const extraInputs = input.fileInputs.filter((fileInput) =>
    available(fileInput) && !assignments.has(fileInput.index) &&
    /\b(attachments?|additional documents?|supporting documents?|other documents?|portfolio|transcript|certifications?)\b/i.test(fileInput.label)
  );
  const extraDocuments = input.documents.filter((document) => document.role === 'attachment');
  for (const document of extraDocuments) {
    const target = extraInputs.find((fileInput) =>
      fileInput.multiple || !(assignments.get(fileInput.index)?.length)
    );
    if (target) assign(target, document);
  }

  const genericInputs = input.fileInputs.filter((fileInput) =>
    available(fileInput) && !assignments.has(fileInput.index) &&
    /\b(upload|attach|document|file)\b/i.test(fileInput.label) &&
    !/\b(resume|curriculum vitae|cover letter|supporting|additional|portfolio|transcript|certifications?|references?|work samples?)\b/i.test(fileInput.label)
  );
  const remainingDocuments = input.documents.filter((document) => !assigned.has(document));
  if (genericInputs.length > 0 && genericInputs.length === remainingDocuments.length) {
    for (const [index, document] of remainingDocuments.entries()) assign(genericInputs[index], document);
  }

  if (genericSingle?.multiple && assignments.has(genericSingle.index)) {
    for (const document of input.documents.filter((item) => !assigned.has(item))) {
      if (employerAcceptsFile(genericSingle.accept, document)) {
        assignments.set(genericSingle.index, [
          ...(assignments.get(genericSingle.index) ?? []),
          document
        ]);
        assigned.add(document);
      }
    }
  }

  return {
    assignments,
    assigned,
    availableInputIndices: new Set(input.fileInputs.filter(available).map((fileInput) => fileInput.index)),
    stalePendingControlIdentities: [...stalePendingControlIdentities]
  };
}

function buildSelectedUploadDocuments(applicationId: string): ApplicationUploadDocument[] {
  const preparation = getApplicationPreparationReview(applicationId);
  const selection = preparation.selection;
  if (selection.resumeId && selection.tailoringId) throw new BrowserAssistanceError('Select either an original or tailored resume, not both.', 409);
  const documents: ApplicationUploadDocument[] = [];
  if (selection.tailoringId) {
    const tailoring = getResumeTailoring(selection.tailoringId);
    if (tailoring.status !== 'confirmed') throw new BrowserAssistanceError('Confirm the selected tailored resume before attaching it.', 409);
    documents.push({
      role: 'resume',
      filename: (tailoring.content.targetTitle || tailoring.jobTitle) + '-resume.pdf',
      contentType: 'application/pdf',
      bytes: renderDocumentPdf(buildResumeDocumentBlocks(tailoring.content), tailoring.content.targetTitle || tailoring.jobTitle),
      documentType: 'resume_tailoring', documentId: tailoring.id, documentVersion: tailoring.version, format: 'pdf'
    });
  } else if (selection.resumeId) {
    const resume = getResumeDocument(selection.resumeId);
    if (!resume) throw new BrowserAssistanceError('The selected resume file is no longer available.', 404);
    documents.push({
      role: 'resume', filename: resume.document.filename, contentType: resume.document.contentType, bytes: resume.bytes,
      documentType: 'uploaded_resume', documentId: selection.resumeId, documentVersion: 1,
      format: applicationDocumentFormat(resume.document.filename, resume.document.contentType)
    });
  }
  if (selection.coverLetterId) {
    const letter = getCoverLetter(selection.coverLetterId);
    if (letter.status !== 'confirmed') throw new BrowserAssistanceError('Confirm the selected cover letter before attaching it.', 409);
    documents.push({
      role: 'coverLetter',
      filename: (preparation.jobTitle || 'application') + '-cover-letter.pdf',
      contentType: 'application/pdf',
      bytes: renderDocumentPdf(buildCoverLetterDocumentBlocks(letter.content), preparation.jobTitle + ' cover letter'),
      documentType: 'cover_letter', documentId: letter.id, documentVersion: letter.version, format: 'pdf'
    });
  }
  for (const id of selection.attachmentIds) {
    const attachment = getResumeDocument(id);
    if (!attachment) throw new BrowserAssistanceError('One of the selected supporting files is no longer available.', 404);
    documents.push({
      role: 'attachment', filename: attachment.document.filename, contentType: attachment.document.contentType, bytes: attachment.bytes,
      documentType: 'uploaded_resume', documentId: id, documentVersion: 1,
      format: applicationDocumentFormat(attachment.document.filename, attachment.document.contentType)
    });
  }
  if (documents.length > 10) {
    for (const document of documents) document.bytes.fill(0);
    throw new BrowserAssistanceError('Select no more than ten total documents for one employer form.', 400);
  }
  return documents;
}

async function waitForEmployerResumeParsing(session: BrowserAttachmentSession, runtime: BrowserAttachmentRuntime): Promise<{ settled: boolean; elapsedMs: number; sampleCount: number }> {
  const startedAt = Date.now();
  const deadline = startedAt + 10_000;
  const selector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  let previousFingerprint = '';
  let stableSamples = 0;
  let sampleCount = 0;

  while (Date.now() < deadline) {
    await runtime.requireRunningBrowserSession(session);
    const values = await session.page.locator(selector).evaluateAll((elements) =>
      elements.flatMap((element) => {
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(control.tagName) ||
            control.disabled || control.getAttribute('aria-hidden') === 'true' ||
            control.closest('[aria-hidden="true"]') ||
            (control instanceof HTMLInputElement && ['password', 'file'].includes(control.type))) return [];
        return [{
          tag: control.tagName,
          type: control instanceof HTMLInputElement ? control.type : control.tagName,
          name: control.getAttribute('name') ?? '',
          id: control.id,
          value: control.value,
          selected: control instanceof HTMLSelectElement
            ? Array.from(control.selectedOptions).map((option) => option.value)
            : []
        }];
      })
    );
    const fingerprint = createHash('sha256').update(JSON.stringify(values)).digest('hex');
    const inspection = await session.page.inspect();
    const parsingVisible = /\b(?:parsing|extracting|importing|processing)\b.{0,40}\b(?:resume|cv|curriculum vitae|profile)\b|\b(?:resume|cv|curriculum vitae|profile)\b.{0,40}\b(?:parsing|extracting|importing|processing)\b/i.test(inspection.text);
    sampleCount += 1;
    if (fingerprint === previousFingerprint && !parsingVisible) stableSamples += 1;
    else stableSamples = 0;
    previousFingerprint = fingerprint;
    if (Date.now() - startedAt >= 2_500 && stableSamples >= 4) {
      return { settled: true, elapsedMs: Date.now() - startedAt, sampleCount };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { settled: false, elapsedMs: Date.now() - startedAt, sampleCount };
}

export async function attachSelectedApplicationDocumentsForSession(applicationId: string, runtime: BrowserAttachmentRuntime): Promise<{
  attachedCount: number;
  attachedFiles: string[];
  notAttached: string[];
}> {
  let adapter: ReturnType<BrowserAttachmentRuntime['requireApplicationCapability']>;
  try {
    adapter = runtime.requireApplicationCapability(applicationId, 'attach_documents');
  } catch (error) {
    throw new BrowserAssistanceError(error instanceof Error ? error.message : 'The workspace grant for document attachments is not enabled.', 403);
  }
  const current = runtime.getSession(applicationId);
  if (!current || current.details.applicationId !== applicationId) {
    throw new BrowserAssistanceError('Open the assisted employer browser for this application before attaching documents.', 409);
  }
  await runtime.requireRunningBrowserSession(current);
  const currentUrl = await current.page.url();
  if (!isPermittedBrowserRequestUrl(currentUrl, current.details.provider, adapter.host)) {
    throw new BrowserAssistanceError('The active browser is not on the exact employer host for this application.', 403);
  }

  const uploadSpec = getApplicationAdapterUploadSpec(current.details.provider);
  const submissionSpec = getApplicationAdapterSubmissionSpec(current.details.provider);
  if (!submissionSpec.nativeForm.enabled) {
    throw new BrowserAssistanceError('This employer adapter does not have a verified document-upload transport. Attach documents manually.', 409);
  }
  const documents = buildSelectedUploadDocuments(applicationId);
  let tempDirectory: string | null = null;
  try {
    const fileInputs = await inspectEmployerFileInputs(current.page);
    const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
    if (!fileInputs.length) {
      recordBrowserDebug(debugEnabled, 'browser', 'employer upload control scan found no inputs', {
        provider: current.details.provider,
        applicationFormVisible: (await current.page.inspect()).applicationFormVisible ?? false
      }, 'warn');
      throw new BrowserAssistanceError('No file upload controls were found on the current employer page. Continue manually in the visible browser.', 409, 'UPLOAD_CONTROLS_MISSING');
    }
    recordBrowserDebug(debugEnabled, 'browser', 'employer upload controls inspected', {
      provider: current.details.provider,
      controlCount: fileInputs.length,
      visibleControlCount: fileInputs.filter((input) => input.visible).length,
      visibleTriggerCount: fileInputs.filter((input) => input.triggerVisible).length,
      requiredControlCount: fileInputs.filter((input) => input.required).length,
      disabledControlCount: fileInputs.filter((input) => input.disabled).length,
      multiSelectControlCount: fileInputs.filter((input) => input.multiple).length,
      helpHintCount: fileInputs.filter((input) => input.helpPresent).length,
      acceptSpecs: fileInputs.map((input) => input.accept || 'not_declared').join(' | ').slice(0, 240)
    });
    for (const input of fileInputs) {
      const labelSignal = input.accessibleLabel.toLowerCase();
      const fieldRole = /resume|curriculum|\bcv\b/.test(labelSignal) ? 'resume' :
        /cover letter/.test(labelSignal) ? 'cover_letter' :
        /supporting|additional|attachment|portfolio|transcript|certification/.test(labelSignal) ? 'supporting_document' : 'generic';
      recordBrowserDebug(debugEnabled, 'browser', 'employer upload control requirements', {
        controlIndex: input.index,
        controlId: /^[a-z][a-z0-9_-]{0,40}$/i.test(input.id) ? input.id : 'custom',
        fieldRole,
        acceptSpec: input.accept || 'not_declared',
        advertisedFormats: input.advertisedFormats.join(',') || 'not_declared',
        hasAcceptAttribute: Boolean(input.accept.trim()),
        required: input.required,
        disabled: input.disabled,
        visible: input.visible,
        triggerVisible: input.triggerVisible,
        multiple: input.multiple,
        existingSelection: input.hasFiles,
        helpHintPresent: input.helpPresent,
        advertisedMaxBytes: input.advertisedMaxBytes,
        advertisedMaxCount: input.advertisedMaxCount,
        uploadErrorCategory: input.uploadErrorCategory || 'none'
      }, input.disabled ? 'warn' : 'info');
    }

    const assignmentPlan = planEmployerDocumentAssignments({
      provider: current.details.provider,
      fileInputs,
      documents,
      verifiedAttachments: current.verifiedAttachments,
      pendingAttachments: current.pendingAttachments
    });
    const assignments = assignmentPlan.assignments;
    const assigned = assignmentPlan.assigned;
    for (const controlIdentity of assignmentPlan.stalePendingControlIdentities) {
      const staleInput = fileInputs.find((input) => employerFileInputIdentity(input) === controlIdentity);
      current.pendingAttachments = current.pendingAttachments.filter((item) => item.controlIdentity !== controlIdentity);
      if (staleInput) {
        recordBrowserDebug(debugEnabled, 'browser', 'pending employer upload selection no longer matches; treating it as user-owned', {
          provider: current.details.provider,
          controlIndex: staleInput.index
        }, 'warn');
      }
    }

    for (const document of documents) {
      const candidates = fileInputs.filter((input) => assignmentPlan.availableInputIndices.has(input.index));
      const compatible = candidates.filter((input) => employerAcceptsFile(input.accept, document));
      const assignedInputIndex = [...assignments.entries()].find(([, items]) => items.includes(document))?.[0] ?? null;
      const extension = document.filename.toLowerCase().split('.').at(-1) ?? 'unknown';
      recordBrowserDebug(debugEnabled, 'browser', 'employer document compatibility checked', {
        provider: current.details.provider,
        documentRole: document.role,
        extension,
        mediaType: document.contentType.toLowerCase(),
        sizeBytes: document.bytes.length,
        compatibleControlCount: compatible.length,
        assigned: assignedInputIndex !== null,
        assignedControlIndex: assignedInputIndex
      }, assignedInputIndex === null ? 'warn' : 'info');
    }
    recordBrowserDebug(debugEnabled, 'browser', 'employer upload assignment completed', {
      provider: current.details.provider,
      selectedDocumentCount: documents.length,
      assignedDocumentCount: assigned.size,
      unmatchedDocumentCount: documents.length - assigned.size,
      assignmentCount: assignments.size
    }, assigned.size === documents.length ? 'info' : 'warn');

    const uploadDocuments = [...assigned];
    const total = uploadDocuments.reduce((sum, document) => sum + document.bytes.length, 0);
    const maxFileBytes = uploadSpec.maxFileBytes;
    const maxTotalBytes = uploadSpec.maxTotalBytes;
    const tooManyFiles = uploadDocuments.length > uploadSpec.maxFileCount;
    const oversized = uploadDocuments.filter((document) => document.bytes.length > maxFileBytes);
    const invalidContent = uploadDocuments.filter((document) =>
      !isApplicationAdapterUploadContentAllowed(current.details.provider, document.filename, document.contentType, document.bytes)
    );
    const advertisedLimitViolations = [...assignments.entries()].flatMap(([inputIndex, assignedDocuments]) => {
      const input = fileInputs.find((candidate) => candidate.index === inputIndex);
      if (!input) return assignedDocuments.map((document) => ({
        filename: document.filename, field: 'Unresolved employer upload field', limit: 'field_changed'
      }));
      const sizeViolations = assignedDocuments.flatMap((document) =>
        input.advertisedMaxBytes !== null && document.bytes.length > input.advertisedMaxBytes
          ? [{ filename: document.filename, field: input.label || input.accessibleLabel || 'Employer upload field', limit: 'max_file_size' }]
          : []
      );
      const countViolations = input.advertisedMaxCount !== null && assignedDocuments.length > input.advertisedMaxCount
        ? assignedDocuments.map((document) => ({
            filename: document.filename, field: input.label || input.accessibleLabel || 'Employer upload field', limit: 'max_file_count'
          }))
        : [];
      return [...sizeViolations, ...countViolations];
    });
    const advertisedLimits = fileInputs.map((input) => input.advertisedMaxBytes).filter((value): value is number => value !== null);
    recordBrowserDebug(debugEnabled, 'browser', 'employer upload size requirements compared', {
      provider: current.details.provider,
      selectedDocumentCount: documents.length,
      assignedDocumentCount: uploadDocuments.length,
      selectedBytes: total,
      configuredPerDocumentBytes: maxFileBytes,
      configuredCombinedBytes: maxTotalBytes,
      smallestAdvertisedLimitBytes: advertisedLimits.length ? Math.min(...advertisedLimits) : null,
      oversizedDocumentCount: oversized.length,
      invalidContentDocumentCount: invalidContent.length,
      advertisedLimitViolationCount: advertisedLimitViolations.length,
      combinedLimitExceeded: total > maxTotalBytes,
      fileCountLimitExceeded: tooManyFiles,
      uploadConfirmationMode: uploadSpec.confirmation
    }, oversized.length || invalidContent.length || advertisedLimitViolations.length || total > maxTotalBytes || tooManyFiles ? 'warn' : 'info');
    if (oversized.length || invalidContent.length || advertisedLimitViolations.length || total > maxTotalBytes || tooManyFiles) {
      const reasons = [
        ...(oversized.length
          ? ['Files over the ' + formatUploadSizeMiB(maxFileBytes) + ' per-file limit: ' + oversized.map((document) => document.filename + ' (' + formatUploadSizeMiB(document.bytes.length) + ')').join(', ')]
          : []),
        ...(invalidContent.length
          ? ['Files whose content does not match the allowed document type: ' + invalidContent.map((document) => document.filename).join(', ')]
          : []),
        ...(advertisedLimitViolations.length
          ? ['Files exceeding employer-advertised upload limits: ' + advertisedLimitViolations.map((item) => item.filename + ' (' + item.limit + ' on ' + item.field + ')').join(', ')]
          : []),
        ...(total > maxTotalBytes
          ? ['Combined upload size: ' + formatUploadSizeMiB(total) + ' (' + formatUploadSizeMiB(maxTotalBytes) + ' maximum)']
          : []),
        ...(tooManyFiles ? ['Selected document count: ' + uploadDocuments.length + ' (' + uploadSpec.maxFileCount + ' maximum)'] : [])
      ];
      throw new BrowserAssistanceError(
        'Documents matched to employer upload fields exceed the upload limits. ' + reasons.join('. ') +
        '. Reduce or remove the listed files in More options → Documents and attachments, then continue Auto Apply.',
        413
      );
    }

    const applicationFilesDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-files-'));
    tempDirectory = applicationFilesDirectory;
    try { chmodSync(tempDirectory, 0o700); } catch { /* POSIX permissions may be unavailable on Windows. */ }
    const attachedFiles: string[] = [];
    let uploadDiagnosticsStarted = false;
    let uploadNetworkEvents: BrowserUploadNetworkDiagnostic[] = [];
    try {
      for (const [inputIndex, assignedDocuments] of assignments) {
        const expectedInput = fileInputs.find((input) => input.index === inputIndex);
        if (!expectedInput) throw new BrowserAssistanceError('The selected employer upload field is no longer available.', 409);
        const paths = assignedDocuments.map((item) => {
          const documentDirectory = mkdtempSync(join(applicationFilesDirectory, 'document-'));
          try { chmodSync(documentDirectory, 0o700); } catch { /* POSIX permissions may be unavailable on Windows. */ }
          const path = join(documentDirectory, safeEmployerFilename(item.filename));
          writeFileSync(path, item.bytes, { mode: 0o600, flag: 'wx' });
          return path;
        });
        const controlIdentity = employerFileInputIdentity(expectedInput);
        const pendingSelection = current.pendingAttachments.find((item) => item.controlIdentity === controlIdentity);
        const resumingPendingSelection = Boolean(
          pendingSelection && isEmployerPendingFileSelectionMatch(expectedInput.files, pendingSelection.files)
        );
        const uploadInput = await resolveCurrentEmployerFileInput(
          current.page, expectedInput, resumingPendingSelection
        );
        const liveFiles = await inspectEmployerFileInputSelection(current.page, expectedInput);
        if (!liveFiles || !canReplaceEmployerFileInputSelection(liveFiles, resumingPendingSelection ? pendingSelection?.files : undefined)) {
          if (resumingPendingSelection) {
            current.pendingAttachments = current.pendingAttachments.filter((item) => item.controlIdentity !== controlIdentity);
          }
          throw new BrowserAssistanceError(
            'The employer file input changed after Maxer inspected it. No selected document was replaced; review the field and retry.',
            409
          );
        }
        const expectedMetadata = assignedDocuments.map((item) => ({
          name: safeEmployerFilename(item.filename),
          size: item.bytes.length
        }));
        const selectedBytes = assignedDocuments.reduce((sum, item) => sum + item.bytes.length, 0);
        const selectedExtensions = [...new Set(assignedDocuments.map((item) => item.filename.toLowerCase().split('.').at(-1) ?? 'unknown'))];
        const selectedMediaTypes = [...new Set(assignedDocuments.map((item) => item.contentType.toLowerCase()))];
        if (resumingPendingSelection) {
          recordBrowserDebug(debugEnabled, 'browser', 'resuming matching Maxer-owned employer file selection', {
            provider: current.details.provider,
            controlIndex: inputIndex,
            fileCount: expectedMetadata.length
          });
        }
        recordBrowserDebug(debugEnabled, 'browser', 'employer upload transfer starting', {
          provider: current.details.provider,
          controlIndex: inputIndex,
          fieldRole: expectedInput.accessibleLabel.toLowerCase().includes('resume') ? 'resume' :
            expectedInput.accessibleLabel.toLowerCase().includes('cover') ? 'cover_letter' : 'generic',
          acceptSpec: expectedInput.accept || 'not_declared',
          required: expectedInput.required,
          visible: expectedInput.visible,
          triggerVisible: expectedInput.triggerVisible,
          multiple: expectedInput.multiple,
          selectedDocumentCount: assignedDocuments.length,
          selectedBytes,
          selectedExtensions: selectedExtensions.join(','),
          selectedMediaTypes: selectedMediaTypes.join(','),
          networkCaptureSupported: typeof current.page.startUploadDiagnostics === 'function' && typeof current.page.stopUploadDiagnostics === 'function'
        });
        current.page.startUploadDiagnostics?.();
        uploadDiagnosticsStarted = typeof current.page.startUploadDiagnostics === 'function' && typeof current.page.stopUploadDiagnostics === 'function';
        await uploadInput.setInputFiles(paths);
        const pendingFiles = assignedDocuments.map((item) => ({
          name: safeEmployerFilename(item.filename),
          sizeBytes: item.bytes.length,
          contentType: item.contentType,
          sha256: createHash('sha256').update(item.bytes).digest('hex')
        }));
        current.pendingAttachments = [
          ...current.pendingAttachments.filter((item) => item.controlIdentity !== controlIdentity),
          { controlIdentity, files: pendingFiles }
        ];
        const uploadDeadline = Date.now() + (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' ? 30_000 : 20_000);
        let confirmedUpload: EmployerFileInput | undefined;
        let retainedFilesConfirmed = false;
        let uploadFailure = '';
        let lastObservedInput: EmployerFileInput | undefined;
        let verificationPolls = 0;
        let pageLevelUploadConfirmed = false;
        let pageLevelFilenameVisible = false;
        let visibleItemMatchCount = 0;
        let nearbyRemoveSignalCount = 0;
        let pageLevelPending = false;
        let pageLevelErrorCategory = 'none';
        while (Date.now() < uploadDeadline) {
          const liveInputs = await inspectEmployerFileInputs(current.page);
          const liveInput = findEmployerFileInput(liveInputs, expectedInput);
          lastObservedInput = liveInput;
          verificationPolls += 1;
          if (liveInput?.uploadError) {
            uploadFailure = liveInput.uploadError;
            break;
          }
          const filesRetained = Boolean(liveInput &&
            liveInput.files.length === expectedMetadata.length &&
            expectedMetadata.every((expected, index) =>
              liveInput.files[index]?.name === expected.name && liveInput.files[index]?.size === expected.size
            ));
          const renderedUploadConfirmed = Boolean(liveInput?.hasRemoveAction &&
            !liveInput.uploadPending &&
            expectedMetadata.every((expected) => liveInput.contextText.includes(expected.name)));
          if (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' ? renderedUploadConfirmed : filesRetained || renderedUploadConfirmed) {
            confirmedUpload = liveInput;
            retainedFilesConfirmed = filesRetained;
            break;
          }
          if (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' && verificationPolls % 4 === 0) {
            const pageInspection = await current.page.inspect().catch(() => null);
            const pageText = pageInspection?.text ?? '';
            const lowerPageText = pageText.toLowerCase();
            const nearbySignals = expectedMetadata.map((expected) => {
              const index = lowerPageText.indexOf(expected.name.toLowerCase());
              if (index < 0) return { visible: false, remove: false, pending: false };
              const nearby = lowerPageText.slice(Math.max(0, index - 100), Math.min(lowerPageText.length, index + expected.name.length + 180));
              return {
                visible: true,
                remove: /\b(remove|delete)\b/i.test(nearby),
                pending: /\b(uploading|processing|scanning|pending)\b/i.test(nearby)
              };
            });
            visibleItemMatchCount = nearbySignals.filter((signal) => signal.visible).length;
            pageLevelFilenameVisible = nearbySignals.length === expectedMetadata.length &&
              nearbySignals.every((signal) => signal.visible);
            nearbyRemoveSignalCount = nearbySignals.filter((signal) => signal.remove).length;
            pageLevelPending = nearbySignals.some((signal) => signal.pending) ||
              /\b(uploading|processing upload|scanning file|upload pending)\b/i.test(pageText);
            const pageError = pageText.match(/(?:upload failed|could not upload|unable to upload|unsupported file type|file type not allowed|file is too large|maximum file size|invalid file type|cannot read properties of (?:undefined|null) \(reading ['"]uploadFile['"]\))[^.!\n]{0,180}/i)?.[0] ?? '';
            pageLevelErrorCategory = !pageError ? 'none' :
              /cannot read properties of (?:undefined|null) \(reading ['"]uploadFile['"]\)/i.test(pageError) ? 'employer_script_error' :
              /unsupported|invalid file type|type not allowed/i.test(pageError) ? 'unsupported_type' :
              /too large|maximum file size/i.test(pageError) ? 'size_limit' : 'employer_validation';
            pageLevelUploadConfirmed = nearbySignals.length === expectedMetadata.length &&
              nearbySignals.every((signal) => signal.visible && signal.remove && !signal.pending);
            if (pageLevelUploadConfirmed) break;
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
        }
        if (uploadDiagnosticsStarted) {
          uploadNetworkEvents = current.page.stopUploadDiagnostics?.() ?? [];
          uploadDiagnosticsStarted = false;
        }
        recordEmployerUploadNetworkDiagnostics(debugEnabled, current.details.provider, uploadNetworkEvents);
        const greenhouseStorageResponseConfirmed = uploadSpec.confirmation === 'rendered-item-and-storage-evidence' &&
          hasSuccessfulGreenhouseUploadStorageResponse(uploadNetworkEvents);
        const inputFilenameVisible = Boolean(lastObservedInput &&
          expectedMetadata.every((expected) => lastObservedInput.contextText.includes(expected.name)));
        const observedFilenameVisible = pageLevelFilenameVisible || inputFilenameVisible;
        const observedUploadPending = pageLevelPending || Boolean(lastObservedInput?.uploadPending);
        const observedUploadErrorCategory = lastObservedInput?.uploadErrorCategory &&
          lastObservedInput.uploadErrorCategory !== 'none'
          ? lastObservedInput.uploadErrorCategory
          : uploadFailure ? 'employer_validation' : pageLevelErrorCategory;
        const uploadConfirmed = isEmployerUploadConfirmationSatisfied({
          confirmation: uploadSpec.confirmation,
          retainedFilesConfirmed,
          renderedItemConfirmed: Boolean(confirmedUpload) || pageLevelUploadConfirmed,
          filenameVisible: observedFilenameVisible,
          uploadPending: observedUploadPending,
          uploadErrorCategory: observedUploadErrorCategory,
          networkEvents: uploadNetworkEvents
        });
        const pageLevelStorageConfirmed = uploadSpec.confirmation === 'rendered-item-and-storage-evidence' &&
          uploadConfirmed;
        pageLevelUploadConfirmed = pageLevelUploadConfirmed || pageLevelStorageConfirmed;
        recordBrowserDebug(debugEnabled, 'browser', 'employer upload page state inspected', {
          provider: current.details.provider,
          visibleItemMatchCount,
          pageLevelFilenameVisible: observedFilenameVisible,
          nearbyRemoveSignalCount,
          greenhouseStorageResponseConfirmed,
          pageLevelStorageConfirmed,
          pageLevelConfirmed: uploadConfirmed,
          pageLevelPending: observedUploadPending,
          pageLevelErrorCategory: observedUploadErrorCategory
        }, observedUploadErrorCategory !== 'none' ? 'warn' : 'info');
        recordBrowserDebug(debugEnabled, 'browser', 'employer document upload verification', {
          provider: current.details.provider,
          confirmed: uploadConfirmed,
          confirmationMethod: pageLevelStorageConfirmed ? 'page_filename_and_storage_response' :
            pageLevelUploadConfirmed ? 'page_label_and_remove_action' :
            confirmedUpload ? 'file_input_and_remove_action' : 'none',
          selectedDocumentCount: expectedMetadata.length,
          inputPresent: Boolean(lastObservedInput),
          selectedItemCount: lastObservedInput?.files.length ?? 0,
          inputRetainedSelection: Boolean(lastObservedInput?.hasFiles),
          renderedRemoveAction: Boolean(lastObservedInput?.hasRemoveAction),
          uploadPending: Boolean(lastObservedInput?.uploadPending),
          uploadErrorCategory: lastObservedInput?.uploadErrorCategory || (uploadFailure ? 'employer_validation' : 'none'),
          inputVisible: Boolean(lastObservedInput?.visible),
          triggerVisible: Boolean(lastObservedInput?.triggerVisible),
          required: Boolean(lastObservedInput?.required),
          disabled: Boolean(lastObservedInput?.disabled),
          advertisedMaxBytes: lastObservedInput?.advertisedMaxBytes ?? null,
          advertisedMaxCount: lastObservedInput?.advertisedMaxCount ?? null,
          acceptSpec: lastObservedInput?.accept || 'not_available',
          verificationPolls,
          networkEventCount: uploadNetworkEvents.length
        }, uploadConfirmed ? 'info' : 'warn');
        if (!uploadConfirmed) {
          const clearUnconfirmedSelection = shouldClearUnconfirmedEmployerFileSelection({
            hadExistingSelection: expectedInput.hasFiles,
            fileInputRetained: Boolean(lastObservedInput?.hasFiles),
            uploadPending: Boolean(lastObservedInput?.uploadPending),
            pageLevelPending,
            hasRemoveAction: Boolean(lastObservedInput?.hasRemoveAction),
            filenameVisible: observedFilenameVisible,
            networkEventCount: uploadNetworkEvents.length,
            uploadFailed: Boolean(uploadFailure) || pageLevelErrorCategory !== 'none'
          });
          if (clearUnconfirmedSelection) {
            try {
              const cleanupInput = await resolveCurrentEmployerFileInput(current.page, expectedInput);
              const retainedFiles = await inspectEmployerFileInputSelection(current.page, expectedInput, false);
              const matchesAttempt = Boolean(retainedFiles &&
                retainedFiles.length === expectedMetadata.length &&
                expectedMetadata.every((expected, index) =>
                  retainedFiles[index]?.name === expected.name && retainedFiles[index]?.size === expected.size
                ));
              if (matchesAttempt && retainedFiles) {
                await cleanupInput.setInputFiles([]);
                current.pendingAttachments = current.pendingAttachments.filter((item) => item.controlIdentity !== controlIdentity);
                recordBrowserDebug(debugEnabled, 'browser', 'unconfirmed employer file selection cleared after explicit employer rejection', {
                  provider: current.details.provider,
                  controlIndex: inputIndex,
                  fileCount: retainedFiles.length
                }, 'warn');
              }
            } catch {
              recordBrowserDebug(debugEnabled, 'browser', 'unconfirmed employer file selection cleanup failed', {
                provider: current.details.provider,
                controlIndex: inputIndex
              }, 'warn');
            }
          }
          recordBrowserDebug(debugEnabled, 'browser', 'employer upload confirmation missing', {
            provider: current.details.provider,
            expectedDocumentCount: expectedMetadata.length,
            inputPresent: Boolean(lastObservedInput),
            hasSelection: Boolean(lastObservedInput?.hasFiles),
            hasRemoveAction: Boolean(lastObservedInput?.hasRemoveAction),
            expectedItemVisible: Boolean(lastObservedInput && expectedMetadata.every((expected) => lastObservedInput.contextText.includes(expected.name))),
            uploadPending: Boolean(lastObservedInput?.uploadPending),
            uploadErrorCategory: lastObservedInput?.uploadErrorCategory || 'none',
            acceptedSpec: lastObservedInput?.accept || 'unknown',
            advertisedMaxBytes: lastObservedInput?.advertisedMaxBytes ?? null,
            advertisedMaxCount: lastObservedInput?.advertisedMaxCount ?? null,
            networkEventCount: uploadNetworkEvents.length,
            visibleItemMatchCount,
            pageLevelFilenameVisible,
            nearbyRemoveSignalCount,
            greenhouseStorageResponseConfirmed,
            pageLevelPending,
            pageLevelErrorCategory,
            elapsedMs: verificationPolls * 400
          }, 'warn');
          const employerScriptUploadError = lastObservedInput?.uploadErrorCategory === 'employer_script_error' || pageLevelErrorCategory === 'employer_script_error';
          const blockedUploadRequest = uploadNetworkEvents.find((event) => event.failureCode === 'HOST_NOT_ALLOWLISTED');
          const failedUploadRequest = uploadNetworkEvents.find((event) => event.phase === 'failed');
          throw new BrowserAssistanceError(
            blockedUploadRequest
              ? 'The employer upload workflow requested a host that Maxer’s restricted browser policy blocked (' + blockedUploadRequest.host + '). Maxer did not mark the document as uploaded. The host must be verified as an employer-owned upload endpoint before it can be allowlisted.'
              : failedUploadRequest
                ? 'The employer upload request failed on ' + failedUploadRequest.host + ' (' + (failedUploadRequest.failureCode || 'network failure') + '). Check network or VPN access to the employer upload service, then retry. Maxer did not mark the document as uploaded.'
                : employerScriptUploadError
                  ? 'The employer upload widget encountered a JavaScript error while processing the selected file. Maxer did not mark the document as uploaded. Refresh the employer form and retry, or attach it manually if the error persists.'
                  : uploadFailure
                    ? 'The employer rejected the document upload: ' + uploadFailure + '. Review the upload diagnostics for the field requirements and network response.'
                    : 'The employer has not confirmed that the selected document finished uploading. Review the upload diagnostics for its accepted format, size hints, UI state, and network response; continue manually only after the employer shows the attachment.',
            409
          );
        }
        attachedFiles.push(...assignedDocuments.map((item) => item.filename));
        current.pendingAttachments = current.pendingAttachments.filter((item) => item.controlIdentity !== controlIdentity);
        const verifiedFiles: VerifiedEmployerAttachmentFile[] = assignedDocuments.map((item) => {
          const sha256 = createHash('sha256').update(item.bytes).digest('hex');
          const documentExportId = item.format ? recordApplicationDocumentExport({
            applicationId,
            documentType: item.documentType,
            documentId: item.documentId,
            documentVersion: item.documentVersion,
            format: item.format,
            fileSha256: sha256,
            byteLength: item.bytes.length
          }) : null;
          return {
            name: safeEmployerFilename(item.filename), sizeBytes: item.bytes.length,
            contentType: item.contentType, sha256, documentExportId,
            documentType: item.documentType, documentId: item.documentId,
            documentVersion: item.documentVersion, format: item.format,
            evidenceSource: 'maxer_upload_verified'
          };
        });
        current.verifiedAttachments = [
          ...current.verifiedAttachments.filter((item) => item.controlIdentity !== controlIdentity),
          { controlIdentity, label: expectedInput.label || expectedInput.accessibleLabel || 'File attachment', files: verifiedFiles }
        ];
      }
    } catch (error) {
      if (uploadDiagnosticsStarted) {
        uploadNetworkEvents = current.page.stopUploadDiagnostics?.() ?? [];
        uploadDiagnosticsStarted = false;
      }
      recordEmployerUploadNetworkDiagnostics(debugEnabled, current.details.provider, uploadNetworkEvents);
      recordBrowserDebug(debugEnabled, 'browser', 'employer upload attempt failed', {
        provider: current.details.provider,
        errorType: error instanceof Error ? error.name : 'UnknownError',
        networkEventCount: uploadNetworkEvents.length,
        failureCode: error instanceof Error && /timeout/i.test(error.message) ? 'LOCATOR_TIMEOUT' : 'UPLOAD_OPERATION_FAILED'
      }, 'error');
      throw new BrowserAssistanceError(
        'The employer upload field rejected the selected documents: ' + (error instanceof Error ? error.message : 'upload failed') +
        '. Review the upload diagnostics for the field requirements and network response; continue manually in the visible browser.',
        409
      );
    }

    if (attachedFiles.length) {
      const parsing = await waitForEmployerResumeParsing(current, runtime);
      recordBrowserDebug(debugEnabled, 'browser', 'employer resume parsing settle check completed', {
        settled: parsing.settled,
        elapsedMs: parsing.elapsedMs,
        sampleCount: parsing.sampleCount
      }, parsing.settled ? 'info' : 'warn');
      if (!parsing.settled) {
        throw new BrowserAssistanceError(
          'The employer has not finished processing the uploaded resume. Maxer paused before filling profile fields so parsed values are not overwritten. Wait for the employer form to finish, then continue Auto Apply.',
          409
        );
      }
    }
    const notAttached = documents.filter((document) => !assigned.has(document)).map((document) => document.filename);
    return { attachedCount: attachedFiles.length, attachedFiles, notAttached };
  } finally {
    for (const document of documents) document.bytes.fill(0);
    if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
  }
}

