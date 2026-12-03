// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { getApplicationAdapterSubmissionSpec } from '../application-adapters.js';
import type { BrowserFinalApplicationReview } from './browser-assistance-review.js';
import type { BrowserSubmissionPayloadGateResult } from './browser-driver.js';
import { assessAdapterSubmissionResponse } from './application-adapter-contracts.js';
import { isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
import { BrowserAssistanceError, BrowserSubmissionPayloadRejectedError } from './browser-assistance-errors.js';
import type { BrowserSubmissionRuntime } from './browser-assistance-runtime.js';

export async function captureBrowserApiSubmissionPayloadForSession(applicationId: string, runtime: BrowserSubmissionRuntime): Promise<{
  method: string;
  encoding: string;
  fieldCount: number;
  fingerprint: string;
}> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId ||
      (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before capturing its API payload.', 409);
  }
  try { runtime.requireApplicationCapability(applicationId, 'submit'); }
  catch (error) {
    throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Submission permission is not enabled.', 403);
  }
  await runtime.requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The active browser is not on the exact permitted employer host.', 403);
  }
  const submissionSpec = getApplicationAdapterSubmissionSpec(session.details.provider);
  if (!submissionSpec.apiCapture.enabled || !submissionSpec.apiCapture.sameOriginOnly ||
      !submissionSpec.apiCapture.exactRawBody || !submissionSpec.apiCapture.requiresSeparateUserAttestation) {
    throw new BrowserAssistanceError('The selected adapter does not permit the generic single-request API capture path. Submit manually.', 409);
  }
  const review = await runtime.getBrowserFinalApplicationReview(applicationId);
  if (review.submitControlCount !== 1 || review.submitControlIndex === null) {
    throw new BrowserAssistanceError('A single enabled employer Submit application control is required before API payload capture.', 409);
  }
  if (!review.submissionPayloadGate.captureAvailable) {
    throw new BrowserAssistanceError(review.submissionPayloadGate.reason ?? 'API payload capture is not available for this employer page.', 409);
  }

  await session.page.armSubmissionPayloadCapture(session.submissionPayloadKey);
  try {
    await session.page.locator('form button[type="submit"], form input[type="submit"]')
      .nth(review.submitControlIndex)
      .click({ timeout: 2500 });
  } catch {
    throw new BrowserAssistanceError('The employer Submit control could not be activated for blocked API payload capture. No request was approved for transmission.', 409);
  }
  const result: BrowserSubmissionPayloadGateResult = await session.page.waitForSubmissionPayloadGate(7000);
  const snapshot = session.page.getCapturedSubmissionPayloadSnapshot();
  if (result.status !== 'captured' || !snapshot) {
    throw new BrowserAssistanceError(result.reason ?? 'Maxer could not capture exactly one supported API request. The request was blocked; finish manually.', 409);
  }
  session.submissionPayloadSnapshot = snapshot;
  return {
    method: snapshot.method,
    encoding: snapshot.enctype,
    fieldCount: snapshot.entries.length,
    fingerprint: snapshot.fingerprint
  };
}

export async function submitReviewedBrowserApplicationForSession(
  applicationId: string,
  expectedHost: string,
  expectedPageUrl: string,
  expectedControlIndex: number,
  expectedReview: Pick<BrowserFinalApplicationReview, 'fields' | 'evidence' | 'attachments' | 'additionalFieldCount' | 'submitControlCount' | 'submitControlIndex' | 'submitControlLabel' | 'submissionPayloadGate'>,
  runtime: BrowserSubmissionRuntime
): Promise<{ clicked: true; confirmed: boolean; result: 'possible_success_requires_manual_verification' | 'outcome_uncertain'; pageUrl: string; pageTitle?: string; evidenceExcerpt?: string; httpStatus?: number | null }> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before submitting.', 409);
  }
  const adapter = runtime.requireApplicationCapability(applicationId, 'submit');
  if (adapter.host !== expectedHost || adapter.platformId !== session.details.provider) {
    throw new BrowserAssistanceError('The workspace submission grant is no longer enabled or the employer host no longer matches this application.', 403);
  }
  await runtime.requireRunningBrowserSession(session);
  const currentUrl = new URL(await session.page.url());
  if (currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      session.details.host !== expectedHost || !isPermittedBrowserRequestUrl(currentUrl.toString(), session.details.provider, expectedHost)) {
    throw new BrowserAssistanceError('Submission was blocked because the browser no longer matches the exact employer host.', 403);
  }
  if (currentUrl.origin + currentUrl.pathname !== expectedPageUrl) {
    throw new BrowserAssistanceError('The employer application page changed after approval. Review it again before submitting.', 409);
  }
  const review = await runtime.getBrowserFinalApplicationReview(applicationId);
  if (review.submitControlCount !== 1 || review.submitControlIndex !== expectedControlIndex ||
      JSON.stringify(review.fields) !== JSON.stringify(expectedReview.fields) ||
      JSON.stringify(review.evidence) !== JSON.stringify(expectedReview.evidence) ||
      JSON.stringify(review.attachments) !== JSON.stringify(expectedReview.attachments) ||
      review.additionalFieldCount !== expectedReview.additionalFieldCount ||
      review.submitControlLabel !== expectedReview.submitControlLabel) {
    throw new BrowserAssistanceError('The employer form or selected attachments changed after approval. Review the current page again.', 409);
  }
  const payloadSnapshot = session.submissionPayloadSnapshot;
  if (!review.submissionPayloadGate.supported || !review.submissionPayloadGate.available ||
      !expectedReview.submissionPayloadGate.supported || !expectedReview.submissionPayloadGate.available ||
      !payloadSnapshot ||
      review.submissionPayloadGate.fingerprint !== expectedReview.submissionPayloadGate.fingerprint ||
      payloadSnapshot.fingerprint !== expectedReview.submissionPayloadGate.fingerprint) {
    throw new BrowserSubmissionPayloadRejectedError(
      'The outgoing form payload no longer matches the reviewed application or cannot be inspected. No submission request was sent. Reload the employer form, review it again, or submit manually.'
    );
  }
  const selector = 'form button[type="submit"], form input[type="submit"]';
  const control = session.page.locator(selector).nth(expectedControlIndex);
  const submitReady = await control.evaluate((element) => {
    const button = element as HTMLButtonElement | HTMLInputElement;
    const label = (button instanceof HTMLInputElement ? button.value : button.innerText).replaceAll('\n', ' ').replaceAll('\r', ' ').trim();
    return /^submit (?:my |your )?application$/i.test(label) &&
      !button.disabled && button.getClientRects().length > 0;
  });
  if (!submitReady) throw new BrowserAssistanceError('The expected employer submit control is no longer available.', 409);
  const beforeSubmitInspection = await session.page.inspect();
  await session.page.armSubmissionPayloadGate(payloadSnapshot, session.submissionPayloadKey);
  const payloadGatePromise = session.page.waitForSubmissionPayloadGate(8000);
  try {
    await control.click({ timeout: 2000 });
  } catch {
    // A matching intercepted request is authoritative even if the click action subsequently reports an error.
  }
  const payloadGate = await payloadGatePromise;
  if (payloadGate.status === 'rejected') {
    throw new BrowserSubmissionPayloadRejectedError(
      payloadGate.reason ?? 'Maxer blocked the outgoing request because it did not match the reviewed form. No submission request was sent.'
    );
  }
  if (payloadGate.status !== 'matched') {
    throw new BrowserAssistanceError(
      payloadGate.reason ?? 'The browser could not confirm whether the employer received the application. Verify directly with the employer.',
      503
    );
  }
  const confirmationStartedAt = Date.now();
  const confirmationDeadline = confirmationStartedAt + 10_000;
  let confirmationAttempts = 0;
  let submissionResponseStatus: number | null = null;
  let lastPageUrl = expectedPageUrl;
  let lastPageTitle = '';
  let lastEvidenceExcerpt = '';
  let lastHttpStatus: number | null = null;
  let responseAssessment: ReturnType<typeof assessAdapterSubmissionResponse> | null = null;
  while (Date.now() < confirmationDeadline) {
    confirmationAttempts += 1;
    try {
      const inspection = await session.page.inspect();
      const finalUrl = new URL(inspection.url);
      lastPageUrl = finalUrl.origin + finalUrl.pathname;
      lastPageTitle = inspection.title.replace(/[\r\n\0]/g, ' ').slice(0, 160);
      submissionResponseStatus = inspection.submissionResponseStatus ?? inspection.httpStatus;
      lastHttpStatus = submissionResponseStatus;
      const confirmationPhrase = /\b(?:thank you for (?:applying|submitting)|application (?:has been )?(?:received|submitted)|successfully submitted|we have received your application|submission complete)\b/i.exec(inspection.text);
      lastEvidenceExcerpt = confirmationPhrase?.[0]?.slice(0, 240) ?? '';
      const receiptReferencePresent =
        /\b(?:application|submission|receipt)\s+(?:reference|number|id)\s*[:#]\s*[a-z0-9-]{5,}\b/i.test(inspection.text);
      responseAssessment = assessAdapterSubmissionResponse({
        adapterId: session.details.provider,
        requestUrl: payloadSnapshot.action,
        finalUrl: inspection.url,
        httpStatus: submissionResponseStatus ?? 0,
        pageText: inspection.text,
        receiptReferencePresent
      });
      if (responseAssessment.state !== 'unknown') break;
    } catch {
      if (await session.page.isClosed().catch(() => true)) break;
    }
    const remainingMs = confirmationDeadline - Date.now();
    if (remainingMs > 0) {
      await session.page.waitForSubmissionUiChange(
        beforeSubmitInspection.url,
        beforeSubmitInspection.text,
        Math.min(2500, remainingMs)
      );
    }
  }
  const finalPayloadGate: BrowserSubmissionPayloadGateResult = await session.page.waitForSubmissionPayloadGate(1000);
  if (finalPayloadGate.status !== 'matched') {
    throw new BrowserAssistanceError(
      finalPayloadGate.reason ?? 'The browser could not confirm that only the reviewed application request was released. Verify directly with the employer.',
      503
    );
  }
  runtime.recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'employer submission response assessed', {
    automaticConfirmationAllowed: false,
    responseState: responseAssessment?.state ?? 'unknown',
    attempts: confirmationAttempts,
    elapsedMs: Date.now() - confirmationStartedAt,
    pageChanged: lastPageUrl !== expectedPageUrl,
    submissionResponseStatus,
    sameOrigin: responseAssessment?.evidence.sameOrigin ?? false,
    confirmationRoute: responseAssessment?.evidence.confirmationRoute ?? false,
    receiptReferencePresent: responseAssessment?.evidence.receiptReferencePresent ?? false
  }, responseAssessment?.state === 'possible-success' ? 'info' : 'warn');
  return {
    clicked: true,
    confirmed: false,
    result: responseAssessment?.state === 'possible-success'
      ? 'possible_success_requires_manual_verification'
      : 'outcome_uncertain',
    pageUrl: lastPageUrl,
    pageTitle: lastPageTitle,
    evidenceExcerpt: lastEvidenceExcerpt,
    httpStatus: lastHttpStatus
  };
}
