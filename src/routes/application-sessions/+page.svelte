<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { invalidateAll } from '$app/navigation';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import GlobalQueueControl from '#lib/components/ui/GlobalQueueControl.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { APPLICATION_ADAPTER_IDS, APPLICATION_ADAPTER_REGISTRY, isApplicationAdapterCapabilitySupported } from '#lib/application-adapters.js';
  import { DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG } from '#lib/application-adapter-config.js';
  import { page } from '$app/state';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  export let data: PageData;
  const requestedApplicationIds = new Set((page.url.searchParams.get('applicationIds') ?? '').split(',').filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 25));
  let selected = new Set(data.applications.filter((application) => requestedApplicationIds.has(application.id)).map((application) => application.id));
  let dailyQuota = data.workflowPreferences.queueDailyQuota;
  let maxConcurrency = data.workflowPreferences.queueMaxConcurrency;
  let adapterDailyQuota = 3;
  let adapterMaxConcurrency = 1;
  const tailoringFailures = Number(page.url.searchParams.get('tailoringFailures') ?? 0);
  let notice = Number(page.url.searchParams.get('sessionCreated')) > 0
    ? page.url.searchParams.get('sessionCreated') + ' application(s) added to the preparation queue.'
    : '';
  if (tailoringFailures > 0 && Number.isSafeInteger(tailoringFailures)) {
    notice = (notice ? notice + ' ' : '') + tailoringFailures + ' tailored resume(s) could not be created automatically. Review each application and select or create its resume manually.';
  }
  let errorMessage = '';
  let sessionSearch = '';
  let sessionStatusFilter = 'all';
  $: filteredSessions = data.sessions.filter((session) => {
    const query = sessionSearch.trim().toLowerCase();
    const text = [session.status, ...session.items.flatMap((item) => [item.title, item.employerName, item.status])].join(' ').toLowerCase();
    const matchesQuery = !query || text.includes(query);
    return matchesQuery && (sessionStatusFilter === 'all' || session.status === sessionStatusFilter);
  });
  $: sessionMetrics = [
    { label: 'Confirmed', count: data.submissionStatistics.confirmed, detail: 'Verified submissions', tone: 'success' as const },
    { label: 'Uncertain', count: data.submissionStatistics.uncertain, detail: 'Verify before retrying', tone: 'danger' as const },
    { label: 'Failed', count: data.submissionStatistics.failed, detail: 'Preparation or submission failures', tone: 'warning' as const },
    { label: 'Needs attention', count: data.sessions.reduce((total, session) => total + session.items.filter((item) => ['needs_user', 'awaiting_approval', 'failed'].includes(item.status)).length, 0), detail: 'Items awaiting review', tone: 'info' as const }
  ];
  $: activeSessionCount = data.sessions.filter((session) => ['queued', 'running', 'paused'].includes(session.status)).length;
  let busy = false;
  const requestedPlatform = page.url.searchParams.get('platform');
  let adapterPlatform = APPLICATION_ADAPTER_IDS.includes(requestedPlatform as (typeof APPLICATION_ADAPTER_IDS)[number])
    ? requestedPlatform as (typeof APPLICATION_ADAPTER_IDS)[number]
    : 'greenhouse';
  function defaultAdapterHost(platform: string): string {
    if (platform === 'greenhouse') return 'job-boards.greenhouse.io';
    if (platform === 'lever') return 'jobs.lever.co';
    if (platform === 'ashby') return 'jobs.ashbyhq.com';
    if (platform === 'smartrecruiters') return 'jobs.smartrecruiters.com';
    return '';
  }
  function adapterHostPlaceholder(platform: string): string {
    if (platform === 'custom') return 'careers.company.com';
    return APPLICATION_ADAPTER_REGISTRY[platform as (typeof APPLICATION_ADAPTER_IDS)[number]]?.allowedDomains[0] ?? 'careers.company.com';
  }
  let employerName = page.url.searchParams.get('employer') ?? '';
  let host = page.url.searchParams.get('host') ?? defaultAdapterHost(adapterPlatform);
  let evidenceUrl = '';
  let permissionNotes = '';
  let mappingConfigText = JSON.stringify(DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG, null, 2);
  let editingAdapter = false;
  let editingAdapterId: string | null = null;
  let inheritPermissionDefaults = true;
  type ApplicationPermissionCapability = PageData['applicationPermissionDefaults'][number];
  let capabilities: ApplicationPermissionCapability[] = [...data.applicationPermissionDefaults];
  const applicationPermissionOptions = [
    { id: 'open', label: 'Open employer page' },
    { id: 'autofill', label: 'Autofill confirmed contact fields' },
    { id: 'attach_documents', label: 'Attach selected resume and documents' },
    { id: 'screening', label: 'Screening assistance' },
    { id: 'submit', label: 'Allow automatic submission' }
  ] as const;
  interface SubmissionPreview {
    employerName: string; title: string; host: string | null; canSubmit: boolean; reasons: string[];
    blockers: Array<{ code: string; severity: 'blocking' | 'warning'; fieldId: string | null; message: string }>;
    recovery: { state: 'ready' | 'blocked' | 'uncertain'; nextAction: 'review_and_approve' | 'resolve_blockers' | 'verify_with_employer'; retryAllowed: boolean; mustVerifyBeforeRetry: boolean };
    reviewHash: string;
    approvalToken: string | null; approvalExpiresAt: string | null;
    permission: { host: string; platformId: string; maxDailySubmissions: number; maxConcurrency: number } | null;
    platformLimits: { maxDailySubmissions: number; maxConcurrency: number };
    requiresManualReview: boolean; manualReviewFields: string[];
    requiresApiSubmissionConfirmation: boolean;
    confirmationEmailEvidence: Array<{ senderDomain: string; subject: string; messageDate: string; matchedSignals: string[] }>;
    reviewSnapshot: { version: 1; fingerprint: string; pageUrl: string; fields: Array<{ label: string; type: string; required: boolean; status: string; invalid: boolean; valueFingerprint: string | null }>; payload: { method: string | null; encoding: string | null; fieldCount: number; fingerprint: string | null } } | null;
    review: { pageUrl: string; formModel: { scannedAt: string; fields: Array<{ id: string; label: string; classification: string | null; state: string; required: boolean; confidence: number }> } | null; fillPlan: { actions: Array<{ fieldId: string; profileField: string; confidence: number }>; blockers: Array<{ code: string; severity: string; fieldId: string | null; message: string }> } | null; additionalFieldCount: number; submitControlLabel: string | null; submissionPayloadGate: { supported: boolean; available: boolean; method: string | null; encoding: string | null; fieldCount: number; fingerprint: string | null; reason: string | null; captureAvailable: boolean; transport: 'native_form' | 'api' | null; actionPath: string | null }; fields: Array<{ label: string; type: string; required: boolean; status: string; value?: string }>; evidence: Array<{ fieldId: string; label: string; valueSource: string; mappingRule: string; verifyResult: string; signals: Array<{ kind: string; value: string }> }>; attachments: Array<{ label: string; required: boolean; files: Array<{ name: string; sizeBytes: number; contentType: string }> }> } | null;
    selectedDocuments: { resume: { filename: string } | null; tailoring: { status: string; version: number } | null; coverLetter: { status: string; version: number } | null; attachments: Array<{ filename: string }> };
  }
  let submissionPreviews: Record<string, SubmissionPreview> = {};
  let submissionAttested: Record<string, boolean> = {};
  let submissionApiAttested: Record<string, boolean> = {};
  let submissionBusyId = '';
  type PendingSubmissionAction = { kind: 'manual_submitted' | 'automatic_submit' | 'not_submitted'; sessionId: string; itemId: string; employer: string; title: string };
  let pendingSubmissionAction: PendingSubmissionAction | null = null;
  let submissionActionDialogOpen = false;
  let accountByApplication: Record<string, string> = Object.fromEntries(data.applications.map((app) => [
    app.id,
    data.accounts.find((account) => account.platformId === app.provider)?.id ?? ''
  ]));

  function pauseReasonLabel(code: string | null): string | null {
    if (code === 'verification_required') return 'Complete the employer verification step';
    if (code === 'browser_interrupted') return 'Restore the employer browser session';
    if (code === 'uncertain_submission' || code === 'manual_review_required') return 'Verify the application outcome with the employer before retrying';
    if (code === 'user_input_required') return 'Complete the missing answer or correct the form';
    if (code === 'daily_quota_reached') return 'Daily application limit reached';
    if (code === 'user_paused') return 'Paused by you';
    if (code === 'stopped_by_user') return 'Stopped by you';
    return null;
  }

  function itemAttentionLabel(item: { status: string; lastError: string | null }, pauseCode: string | null): string | null {
    const message = item.lastError?.toLowerCase() ?? '';
    if (item.status === 'needs_user' || pauseCode === 'uncertain_submission' || pauseCode === 'manual_review_required') {
      return 'Verify with employer';
    }
    if (pauseCode === 'verification_required') return 'Complete employer verification';
    if (pauseCode === 'browser_interrupted') return 'Restore browser session';
    if (/unlock.{0,30}vault|vault.{0,30}unlock/.test(message)) return 'Unlock credential vault';
    if (/autofill|could not fill|field.*retained/.test(message) || item.status === 'failed') return 'Autofill or preparation failed';
    if (pauseCode === 'user_input_required' || item.status === 'paused') return 'Needs your answer';
    return null;
  }

  function toggleApplication(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id); else next.delete(id);
    selected = next;
  }

  async function createSession(event: SubmitEvent) {
    event.preventDefault();
    busy = true; notice = ''; errorMessage = '';
    if ([...selected].some((id) => {
      const application = data.applications.find((item) => item.id === id);
      return Boolean(application?.browserAssistanceSupported && !accountByApplication[id]);
    })) {
      errorMessage = 'Choose a connected account for every supported ATS application.';
      busy = false;
      return;
    }
    try {
      const preferencesResponse = await fetch('/api/application-workflow/preferences', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ queueDailyQuota: Number(dailyQuota), queueMaxConcurrency: Number(maxConcurrency) })
      });
      const preferencesResult = await preferencesResponse.json() as { preferences?: unknown; error?: string };
      if (!preferencesResponse.ok || !preferencesResult.preferences) throw new Error(preferencesResult.error ?? 'Queue defaults could not be saved.');
      const response = await fetch('/api/application-sessions', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          applicationIds: [...selected],
          mode: 'prepare',
          dailyQuota,
          maxConcurrency,
          accountByApplication: Object.fromEntries([...selected]
            .filter((id) => Boolean(accountByApplication[id]))
            .map((id) => [id, accountByApplication[id]]))
        })
      });
      const result = await response.json() as { session?: { id: string }; error?: string };
      if (!response.ok || !result.session) throw new Error(result.error ?? 'Session could not be created.');
      const statusQuery = '?sessionCreated=' + selected.size + (tailoringFailures > 0 ? '&tailoringFailures=' + tailoringFailures : '');
      location.assign('/application-sessions' + statusQuery);
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Session could not be created.'; }
    finally { busy = false; }
  }

  async function saveAdapter(event: SubmitEvent) {
    event.preventDefault();
    busy = true; notice = ''; errorMessage = '';
    try {
      const response = await fetch(editingAdapterId ? '/api/application-adapters/' + encodeURIComponent(editingAdapterId) : '/api/application-adapters', {
        method: editingAdapterId ? 'PATCH' : 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          platformId: adapterPlatform, employerName, host, evidenceUrl: evidenceUrl || null,
          permissionNotes: permissionNotes || null, mappingConfig: JSON.parse(mappingConfigText), capabilities, inheritPermissionDefaults, permissionConfirmed: false,
          maxDailySubmissions: adapterDailyQuota, maxConcurrency: adapterMaxConcurrency
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? (editingAdapterId ? 'Permission record could not be updated.' : 'Permission record could not be saved.'));
      await invalidateAll();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Permission record could not be saved.'; }
    finally { busy = false; }
  }

  function editAdapter(adapter: PageData['adapters'][number]) {
    editingAdapter = true;
    editingAdapterId = adapter.id;
    adapterPlatform = adapter.platformId as (typeof APPLICATION_ADAPTER_IDS)[number];
    employerName = adapter.employerName;
    host = adapter.host;
    evidenceUrl = adapter.evidenceUrl ?? '';
    permissionNotes = adapter.permissionNotes ?? '';
    mappingConfigText = JSON.stringify(adapter.mappingConfig ?? DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG, null, 2);
    inheritPermissionDefaults = adapter.inheritsPermissionDefaults;
    capabilities = [...adapter.allowedCapabilities];
    adapterDailyQuota = adapter.maxDailySubmissions;
    adapterMaxConcurrency = adapter.maxConcurrency;
    notice = 'Review the existing permission evidence and re-confirm the exact operations before saving changes.';
    errorMessage = '';
    document.getElementById('employer-adapter-permissions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function sessionAction(id: string, action: 'pause' | 'resume' | 'stop') {
    busy = true; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + id, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Session update failed.');
      await invalidateAll();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Session update failed.'; }
    finally { busy = false; }
  }


  async function updateItem(sessionId: string, itemId: string, action: 'mark_ready' | 'needs_user' | 'blocked' | 'cancel' | 'retry') {
    busy = true; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Queue item update failed.');
      await invalidateAll();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Queue item update failed.'; }
    finally { busy = false; }
  }

  async function performRecordManualSubmission(sessionId: string, itemId: string, employer: string, title: string) {
    busy = true; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'record_submitted', confirmed: true })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Manual submission could not be recorded.');
      notice = 'Your manual submission confirmation was recorded.';
      await invalidateAll();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Manual submission could not be recorded.'; }
    finally { busy = false; }
  }


  async function loadSubmissionPreview(sessionId: string, itemId: string) {
    submissionBusyId = itemId;
    errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId + '/submission');
      const result = await response.json() as { preview?: SubmissionPreview; error?: string };
      if (!response.ok || !result.preview) throw new Error(result.error ?? 'Submission review could not be loaded.');
      submissionPreviews = { ...submissionPreviews, [itemId]: result.preview };
      submissionAttested = { ...submissionAttested, [itemId]: false };
      submissionApiAttested = { ...submissionApiAttested, [itemId]: false };
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Submission review could not be loaded.';
    } finally {
      submissionBusyId = '';
    }
  }

  async function performCaptureApiPayload(sessionId: string, itemId: string) {
    submissionBusyId = itemId; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId + '/submission', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'capture_api_payload' })
      });
      const result = await response.json() as { capture?: { method: string; encoding: string; fieldCount: number; fingerprint: string }; error?: string };
      if (!response.ok || !result.capture) throw new Error(result.error ?? 'The employer API payload could not be captured.');
      notice = 'The employer API request was intercepted and blocked before transmission. Review the refreshed form and payload fingerprint before approving a fresh submission.';
      await loadSubmissionPreview(sessionId, itemId);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The employer API payload could not be captured.';
    } finally { submissionBusyId = ''; }
  }

  async function performApproveAndSubmit(sessionId: string, itemId: string, employer: string, title: string) {
    const preview = submissionPreviews[itemId];
    if (!preview?.canSubmit || !submissionAttested[itemId] ||
        (preview.requiresApiSubmissionConfirmation && !submissionApiAttested[itemId])) return;
    submissionBusyId = itemId; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId + '/submission', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'approve_and_submit',
          reviewHash: preview.reviewHash,
          approvalToken: preview.approvalToken,
          confirmed: true,
          manualReviewConfirmed: true,
          ...(preview.requiresApiSubmissionConfirmation ? { apiSubmissionConfirmed: submissionApiAttested[itemId] === true } : {})
        })
      });
      const result = await response.json() as { result?: { status: string; error?: string; result?: string }; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Application submission was rejected.');
      notice = result.result?.status === 'submitted'
        ? 'Employer confirmation detected and saved to application history.'
        : result.result?.status === 'blocked'
          ? 'Maxer blocked the outgoing request before it was sent. Reload the employer form before retrying or submitting manually.'
          : 'Submission outcome is uncertain. Verify directly with the employer; Maxer will not retry.';
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Application submission failed.';
    } finally { submissionBusyId = ''; }
  }


  async function performRecordNotSubmitted(sessionId: string, itemId: string, employer: string, title: string) {
    busy = true; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'record_not_submitted', confirmed: true })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'The submission outcome could not be resolved.');
      await invalidateAll();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'The submission outcome could not be resolved.'; }
    finally { busy = false; }
  }


  function recordManualSubmission(sessionId: string, itemId: string, employer: string, title: string) {
    pendingSubmissionAction = { kind: 'manual_submitted', sessionId, itemId, employer, title };
    submissionActionDialogOpen = true;
  }

  function approveAndSubmit(sessionId: string, itemId: string, employer: string, title: string) {
    const preview = submissionPreviews[itemId];
    if (!preview?.canSubmit || !submissionAttested[itemId] ||
        (preview.requiresApiSubmissionConfirmation && !submissionApiAttested[itemId])) return;
    pendingSubmissionAction = { kind: 'automatic_submit', sessionId, itemId, employer, title };
    submissionActionDialogOpen = true;
  }

  function recordNotSubmitted(sessionId: string, itemId: string, employer: string, title: string) {
    pendingSubmissionAction = { kind: 'not_submitted', sessionId, itemId, employer, title };
    submissionActionDialogOpen = true;
  }

  async function confirmSubmissionAction() {
    const action = pendingSubmissionAction;
    if (!action) return;
    submissionActionDialogOpen = false;
    pendingSubmissionAction = null;
    if (action.kind === 'manual_submitted') await performRecordManualSubmission(action.sessionId, action.itemId, action.employer, action.title);
    else if (action.kind === 'automatic_submit') await performApproveAndSubmit(action.sessionId, action.itemId, action.employer, action.title);
    else await performRecordNotSubmitted(action.sessionId, action.itemId, action.employer, action.title);
  }


  async function claimNext(id: string) {
    busy = true; notice = ''; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + id + '/next', { method: 'POST' });
      const result = await response.json() as { item?: { title: string; employerName: string; status: string } | null; session?: unknown; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'No queue item could be claimed.');
      notice = result.item ? 'Prepared queue item: ' + result.item.employerName + ' — ' + result.item.title + '. Open Applications to continue the visible browser workflow and final review.' : 'No queue item is currently ready.';
      await invalidateAll();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Queue operation failed.'; }
    finally { busy = false; }
  }
</script>

<svelte:head>
  <title>Application sessions · Maxer</title>
  <meta name="description" content="Manage resumable application preparation, employer permissions, and individual submission reviews." />
</svelte:head>
<main class="content standalone sessions-page">
  <PageHeader
    title="Application sessions"
    description="Prepare applications in a resumable queue, inspect the live employer form, and review each permitted submission individually."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="#queue">Create session</a>
    <a  class="quiet-button" href="/applications">Application tracker</a>
    <a  class="quiet-button" href="/needs-you">Needs you</a>
    </svelte:fragment>
  </PageHeader>

  <section class="session-overview" aria-label="Session and submission overview">
    {#each sessionMetrics as metric}
      <article>
        <span>{metric.label}</span>
        <strong>{metric.count}</strong>
        <small>{metric.detail}</small>
      </article>
    {/each}
  </section>
  {#if data.sessions.length}
    <GlobalQueueControl sessions={data.sessions} />
  {/if}

  <div class="session-safety-note">
    <span><Icon name="verified_user" size={19} /></span>
    <p><strong>A queue is not submission consent.</strong> Preparing a session does not submit an application. Each submission still requires an exact-host permission, live form checks, your final review, and separate approval for that application. Uncertain outcomes must be verified with the employer before retrying.</p>
    <a href="#employer-adapter-permissions">Review permissions</a>
  </div>

  <nav class="session-jump-links" aria-label="Application session sections">
    <a href="#session-outcomes"><Icon name="monitoring" size={16} />Outcomes</a>
    <a href="#employer-adapter-permissions"><Icon name="admin_panel_settings" size={16} />Employer permissions</a>
    <a href="#queue"><Icon name="add_to_queue" size={16} />Create a session</a>
    <a href="#saved-sessions"><Icon name="history" size={16} />Saved sessions <Badge>{activeSessionCount} active</Badge></a>
  </nav>
  <DisclosureSection id="sessions-explainer" title="More options" summary="See how preparation and review work" tier="more">
<section class="panel application-preparation" aria-label="Application session instructions">
    <h2>What happens in a session</h2>
    <ol class="preparation-list">
      <li><strong>Queued / Preparing:</strong> Maxer is opening the supported destination and preparing the application. No application has been submitted.</li>
      <li><strong>Awaiting approval:</strong> Open <strong>Review submission eligibility</strong>. Maxer checks the exact host permission, required fields, attachments, submission limits, and the visible Submit control.</li>
      <li><strong>Reasons shown:</strong> Any item under <strong>Automatic submission unavailable</strong> explains why Maxer cannot submit. Follow the suggested correction or use the employer's website manually.</li>
      <li><strong>Manual queue approval:</strong> Queue items created here require a live review and per-application approval. Auto Apply is different: it submits in the same run when Submit is enabled and all validations pass.</li>
      <li><strong>Failed / Needs user:</strong> Read the exact error shown under the application. Correct the cause before retrying. If the submission result is uncertain, verify with the employer first; do not retry blindly.</li>
    </ol>
  </section>
</DisclosureSection>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel application-preparation session-outcomes" id="session-outcomes" aria-label="Submission outcome statistics">
    <h2>Submission outcomes</h2>
    <p class="fine-print">Only recorded outcomes are counted. An uncertain attempt is not a success and must be verified with the employer before any retry.</p>
    <div class="form-grid">
      <p><strong>{data.submissionStatistics.confirmed.toLocaleString()}</strong><br /><span class="fine-print">Confirmed submissions</span></p>
      <p><strong>{data.submissionStatistics.uncertain.toLocaleString()}</strong><br /><span class="fine-print">Uncertain outcomes</span></p>
      <p><strong>{data.submissionStatistics.failed.toLocaleString()}</strong><br /><span class="fine-print">Failed attempts</span></p>
      <p><strong>{data.submissionStatistics.successRate === null ? '—' : (data.submissionStatistics.successRate * 100).toFixed(1) + '%'}</strong><br /><span class="fine-print">Confirmed share of resolved outcomes</span></p>
    </div>
    {#if data.submissionStatistics.byAdapter.length}
      <h3>By employer platform</h3>
      <ul class="preparation-list">
        {#each data.submissionStatistics.byAdapter as row}
          <li>{row.employerName} · {row.platformId} · {row.confirmed} confirmed · {row.uncertain} uncertain · {row.failed} failed</li>
        {/each}
      </ul>
    {/if}
  </section>

  <div id="employer-adapter-permissions">
<section class="panel account-panel">
    <h2>{editingAdapter ? 'Edit employer board permissions' : 'Employer board permissions'}</h2>
    <p class="fine-print">Workspace-wide grants in Settings → Preferences control which actions Maxer may perform across every existing employer record. This record identifies the exact employer, application platform, and host; it is not an employer-issued authorization. Use automation only where the destination permits it. Maxer will pause on access restrictions or challenges. Screening, eligibility, and legal declarations remain under your direct control.</p>
    <form class="account-form" onsubmit={saveAdapter}>
      <label>Platform
        <select bind:value={adapterPlatform} disabled={busy || editingAdapter} onchange={() => host = defaultAdapterHost(adapterPlatform)}>
          {#each APPLICATION_ADAPTER_IDS as platformId}
            <option value={platformId}>{APPLICATION_ADAPTER_REGISTRY[platformId].displayName}</option>
          {/each}
        </select>
      </label>
      <label>Employer name<input bind:value={employerName} maxlength="160" required disabled={editingAdapter} /></label>
      <label>Exact application host<input bind:value={host} maxlength="253" required placeholder={adapterHostPlaceholder(adapterPlatform)} disabled={editingAdapter} /></label>
      <p class="fine-print">Use only the hostname from the actual application URL. Example: for https://job-boards.greenhouse.io/company/jobs/123, enter job-boards.greenhouse.io — not boards.greenhouse.io.</p>
      <label>Optional employer reference URL<input type="url" bind:value={evidenceUrl} placeholder="https://employer.example/terms" /></label>
      <label>Optional employer reference notes<textarea bind:value={permissionNotes} rows="3" maxlength="2000" placeholder="Notes about this employer or application host."></textarea></label>
      <label>Employer-specific ATS mapping (JSON)<textarea bind:value={mappingConfigText} rows="10" maxlength="32000" spellcheck="false"></textarea></label>
      <p class="fine-print">Mappings use exact control attributes and the confirmed profile allowlist. Landing-page rules are scoped to an exact HTTPS source host and exact ATS target host. Only simple selectors and relative path templates are accepted. Screening, eligibility, demographic, legal, compensation, reference, and credential fields cannot be mapped automatically.</p>
      <fieldset>
        <legend>Employer board permissions</legend>
        <label class="check-option"><input type="checkbox" bind:checked={inheritPermissionDefaults} /><span>Use workspace permission defaults</span></label>
        <p class="fine-print">{#if inheritPermissionDefaults}This board inherits the current Settings → Preferences defaults. Changes to those defaults will apply to this board.{:else}This board uses its own capability selections. Changes to workspace defaults will not affect it.{/if}</p>
        {#each applicationPermissionOptions as capability}
          <label class="check-option"><input type="checkbox" value={capability.id} bind:group={capabilities} disabled={inheritPermissionDefaults || !isApplicationAdapterCapabilitySupported(adapterPlatform, capability.id)} /><span>{capability.label}{#if !isApplicationAdapterCapabilitySupported(adapterPlatform, capability.id)} (not supported by this adapter){/if}</span></label>
        {/each}
      </fieldset>
      <div class="form-grid">
        <label>Employer daily submission limit<input type="number" min="1" max="25" bind:value={adapterDailyQuota} /></label>
        <label>Employer concurrent submissions<input type="number" min="1" max="2" bind:value={adapterMaxConcurrency} /></label>
      </div>
      <p class="fine-print">Permissions apply only to this exact employer and host. Workspace defaults are inherited unless you choose a board-specific override. These are your permissions for Maxer, not employer-issued authorization; destination terms and restrictions still apply. Auto Apply treats your one-click action as per-application consent only when the workspace and exact employer both permit Submit; every live-form validation must still pass.</p>
      <div class="account-card-actions">
        <button class="primary" type="submit" disabled={busy || !employerName.trim() || !host.trim()}>{editingAdapter ? 'Update employer permission' : 'Save employer permission'}</button>
        {#if editingAdapter}<button class="quiet-button" type="button" disabled={busy} onclick={() => { void invalidateAll(); }}>Cancel edit</button>{/if}
      </div>
    </form>
    {#if data.adapters.length}
      <div class="account-list">
        {#each data.adapters as adapter (adapter.id)}
          <article class="account-card">
            <h3>{adapter.employerName}</h3>
            <p>{adapter.platformId} · {adapter.host} · {adapter.maturity.replaceAll('-', ' ')} · Record: {adapter.permissionStatus}</p>
            <p class="fine-print">{adapter.inheritsPermissionDefaults ? 'Inherited workspace defaults' : 'Board-specific override'} · Permissions: {adapter.allowedCapabilities.join(', ') || 'none'} · Daily limit: {adapter.maxDailySubmissions}</p>
            {#if adapter.evidenceUrl}<a class="text-link" href={adapter.evidenceUrl} target="_blank" rel="noopener noreferrer">Employer reference</a>{/if}
            <div class="account-card-actions"><button class="secondary" type="button" disabled={busy} onclick={() => editAdapter(adapter)}>Edit permissions</button></div>
          </article>
        {/each}
      </div>
    {/if}
  </section>
</div>

  <section class="panel account-panel" id="queue">
    <h2>Create a session</h2>
    <form class="account-form" onsubmit={createSession}>
      <p class="fine-print">Each employer submission requires a fresh review and explicit per-application approval. Manual-only employers stay in user-controlled mode.</p>
      <label>Daily application limit<input type="number" min="1" max="25" bind:value={dailyQuota} /></label>
      <label>Concurrent preparation items<input type="number" min="1" max="2" bind:value={maxConcurrency} /></label>
      <fieldset>
        <legend>Select applications ({selected.size} selected)</legend>
        {#each data.applications as application (application.id)}
          <label class="check-option">
            <input type="checkbox" checked={selected.has(application.id)} onchange={(event) => toggleApplication(application.id, event.currentTarget.checked)} />
            <span>{application.employerName} — {application.title} · {application.status}</span>
          </label>
          {#if selected.has(application.id) && data.accounts.some((account) => account.platformId === application.provider)}
            <label>Destination account
              <select bind:value={accountByApplication[application.id]}>
                {#each data.accounts.filter((account) => account.platformId === application.provider) as account}
                  <option value={account.id}>{account.displayName}</option>
                {/each}
              </select>
            </label>
          {/if}
        {/each}
      </fieldset>
      <button class="primary" type="submit" disabled={busy || selected.size === 0}>Create preparation session</button>
    </form>
  </section>

  <section class="panel account-panel" id="saved-sessions">
    <div class="section-heading"><div><p class="eyebrow">RESUMABLE WORK</p><h2>Saved sessions</h2><p class="fine-print">{filteredSessions.length} of {data.sessions.length} sessions</p></div></div>
    <div class="collection-filter-grid">
      <label for="session-search">Find a session<input id="session-search" bind:value={sessionSearch} placeholder="Search role, employer, or status…" /></label>
      <label for="session-status-filter">Session status
        <select id="session-status-filter" bind:value={sessionStatusFilter}>
          <option value="all">All statuses</option><option value="queued">Queued</option><option value="running">Running</option><option value="paused">Paused</option><option value="completed">Completed</option><option value="failed">Failed</option><option value="stopped">Stopped</option>
        </select>
      </label>
    </div>
    {#if filteredSessions.length}
      <div class="account-list session-card-grid">
        {#each filteredSessions as session (session.id)}
          <article class="account-card">
            <div class="section-heading"><div><h3>Prepare/review session</h3><p>{session.status} · {session.items.length} application(s)</p></div></div>
            {#if session.pauseReasonCode}<p class="fine-print">{pauseReasonLabel(session.pauseReasonCode) ?? 'Session paused'}</p>{/if}
            {#if session.pauseReason}<p class="fine-print">{session.pauseReason}</p>{/if}
            <ul class="preparation-list">
              {#each session.items as item (item.id)}
                <li id={'item-' + item.id}>
                  {item.employerName} — {item.title}: {item.status === 'blocked' && item.lastError?.includes('Cancelled') ? 'cancelled' : item.status}{#if item.submissionResult} · {item.submissionResult}{/if}{#if itemAttentionLabel(item, session.pauseReasonCode)}<p class="fine-print">Next step: {itemAttentionLabel(item, session.pauseReasonCode)}</p>{/if}{#if item.lastError}<section class="application-preparation" role="alert" aria-label="Why application preparation stopped"><h4>Why Maxer stopped</h4><p class="error">{item.lastError}</p><p class="fine-print">Read the reason above and correct the issue before retrying. For an outgoing payload block, reload the employer form and review it again before another submission attempt. For an uncertain submission, verify directly with the employer before taking another action.</p></section>{/if}
                  {#if item.submissionHistory.length}
                    <ul class="preparation-list">
                      {#each item.submissionHistory as entry}
                        <li>
                          Submission history: {entry.status} · {new Date(entry.approvedAt).toLocaleString()}{#if entry.completedAt} · Completed {new Date(entry.completedAt).toLocaleString()}{/if}{#if entry.error} · {entry.error}{/if}
                          {#if entry.documents.length}
                            <ul class="preparation-list" aria-label="Documents recorded for this submission">
                              {#each entry.documents as document}
                                <li>{document.filename} · {document.fieldLabel} · {document.byteLength.toLocaleString()} bytes · {document.format ?? document.contentType}{#if document.documentVersion} · v{document.documentVersion}{/if} · {document.evidenceSource.replaceAll('_', ' ')}{#if document.fileSha256} · SHA-256 <code>{document.fileSha256}</code>{:else} · hash unavailable{/if}</li>
                              {/each}
                            </ul>
                            <p class="fine-print">These records show files present on the employer form or Maxer-verified uploads at review time. They do not prove the employer retained or received the attachments.</p>
                          {/if}
                        </li>
                      {/each}
                    </ul>
                  {/if}
                  <div class="account-card-actions">
                    {#if item.status === 'preparing'}
                      <button class="secondary" type="button" disabled={busy} onclick={() => updateItem(session.id,item.id,'mark_ready')}>Mark review-ready</button>
                    {/if}
                    {#if item.status === 'awaiting_approval'}
                      <button class="secondary" type="button" disabled={busy || submissionBusyId === item.id} onclick={() => loadSubmissionPreview(session.id,item.id)}>{submissionBusyId === item.id ? 'Checking…' : 'Review submission eligibility'}</button>
                      {#if submissionPreviews[item.id]}
                        <section class="application-preparation" aria-label="Submission approval review">
                          <h4>Approval review · {submissionPreviews[item.id]!.employerName} — {submissionPreviews[item.id]!.title}</h4>
                          <p class="fine-print">Destination: {submissionPreviews[item.id]!.host ?? 'Not verified'} · Permission: {submissionPreviews[item.id]!.permission ? 'Approved for this exact host' : 'Manual submission only'}</p>
                          {#if submissionPreviews[item.id]!.approvalExpiresAt}<p class="fine-print">This review approval expires at {new Date(submissionPreviews[item.id]!.approvalExpiresAt!).toLocaleTimeString()} and can be used once.</p>{/if}
                          <p class="fine-print">Maxer ATS-wide limit: {submissionPreviews[item.id]!.platformLimits.maxDailySubmissions} submissions per rolling 24 hours; {submissionPreviews[item.id]!.platformLimits.maxConcurrency} concurrent · Employer limit: {submissionPreviews[item.id]!.permission?.maxDailySubmissions ?? 'n/a'} per 24 hours; {submissionPreviews[item.id]!.permission?.maxConcurrency ?? 'n/a'} concurrent.</p>
                          {#if submissionPreviews[item.id]!.review}
                            <p class="fine-print">Live employer form: {submissionPreviews[item.id]!.review!.pageUrl} · Submit control: {submissionPreviews[item.id]!.review!.submitControlLabel ?? 'Not detected'}</p>
                            <p class="fine-print">Outgoing payload verification: {submissionPreviews[item.id]!.review!.submissionPayloadGate.available ? 'Ready · ' + submissionPreviews[item.id]!.review!.submissionPayloadGate.method + ' · ' + submissionPreviews[item.id]!.review!.submissionPayloadGate.encoding + ' · ' + submissionPreviews[item.id]!.review!.submissionPayloadGate.fieldCount + ' fields' : submissionPreviews[item.id]!.review!.submissionPayloadGate.reason ?? 'Unavailable'}</p>
                            {#if submissionPreviews[item.id]!.review!.submissionPayloadGate.captureAvailable}
                              <p class="fine-print">Optional fallback for React/API forms: use this only when clicking Submit normally sends an API request instead of the captured native form. The first capture attempt is blocked before transmission. If the employer uses a native form submit, capture will fail safely and the page may need to be reloaded.</p>
                              <button class="secondary" type="button" disabled={submissionBusyId === item.id} onclick={() => performCaptureApiPayload(session.id,item.id)}>{submissionBusyId === item.id ? 'Capturing and blocking…' : 'Capture & block API request (does not submit)'}</button>
                            {/if}
                            {#if submissionPreviews[item.id]!.review!.formModel && submissionPreviews[item.id]!.review!.fillPlan}
                              <section class="application-preparation" aria-label="Application autofill dry run">
                                <h5>Form dry run</h5>
                                <p class="fine-print">Value-free snapshot from the last profile-fill pass. The live fields and outgoing-payload checks below remain authoritative.</p>
                                <p class="fine-print">{submissionPreviews[item.id]!.review!.formModel!.fields.length} controls · {submissionPreviews[item.id]!.review!.fillPlan!.actions.length} planned mappings · {submissionPreviews[item.id]!.review!.fillPlan!.blockers.length} plan blockers</p>
                                {#if submissionPreviews[item.id]!.review!.fillPlan!.actions.length}
                                  <ul class="preparation-list">
                                    {#each submissionPreviews[item.id]!.review!.fillPlan!.actions as action}
                                      <li>{submissionPreviews[item.id]!.review!.formModel!.fields.find((field) => field.id === action.fieldId)?.label ?? action.fieldId} → {action.profileField.replaceAll(/([A-Z])/g, ' $1').toLowerCase()} · {action.confidence}% confidence</li>
                                    {/each}
                                  </ul>
                                {/if}
                                {#if submissionPreviews[item.id]!.review!.fillPlan!.blockers.length}
                                  <ul class="preparation-list">
                                    {#each submissionPreviews[item.id]!.review!.fillPlan!.blockers as blocker}
                                      <li class="error">{blocker.code.replaceAll('_', ' ')} · {blocker.message}</li>
                                    {/each}
                                  </ul>
                                {/if}
                              </section>
                            {/if}
                            <h5>Visible fields</h5>
                            <ul class="preparation-list">
                              {#each submissionPreviews[item.id]!.review!.fields as field}
                                <li><strong>{field.label}</strong> · {field.status === 'populated' ? field.value ?? 'Populated' : field.status === 'empty' ? 'Empty' : 'Manual review required'}{#if field.required} · Required{/if}</li>
                              {/each}
                            </ul>
                            {#if submissionPreviews[item.id]!.review!.evidence.length}
                              <h5>Autofill evidence</h5>
                              <ul class="preparation-list">
                                {#each submissionPreviews[item.id]!.review!.evidence as evidence}
                                  <li><strong>{evidence.label}</strong> · {evidence.valueSource.replaceAll('_', ' ')} · {evidence.mappingRule.replaceAll('_', ' ')} · {evidence.verifyResult === 'passed' ? 'Verified' : 'Verification failed — manual correction required'} · {evidence.signals.map((signal) => signal.kind.replaceAll('_', ' ') + ': ' + signal.value).join('; ')}</li>
                                {/each}
                              </ul>
                            {/if}
                            <h5>Attachments</h5>
                            <ul class="preparation-list">
                              {#each submissionPreviews[item.id]!.review!.attachments as attachment}
                                <li>{attachment.label}{#if attachment.required} · Required{/if}: {attachment.files.map((file) => file.name).join(', ') || 'No file selected'}</li>
                              {/each}
                            </ul>
                          {/if}
                          <p class="fine-print">Selected documents: Resume {submissionPreviews[item.id]!.selectedDocuments.resume?.filename ?? 'Missing'}{#if submissionPreviews[item.id]!.selectedDocuments.tailoring} (Tailored v{submissionPreviews[item.id]!.selectedDocuments.tailoring!.version}){:else} (Original){/if} · Cover letter {submissionPreviews[item.id]!.selectedDocuments.coverLetter ? 'v' + submissionPreviews[item.id]!.selectedDocuments.coverLetter!.version + ' (' + submissionPreviews[item.id]!.selectedDocuments.coverLetter!.status + ')' : 'None'} · Attachments {submissionPreviews[item.id]!.selectedDocuments.attachments.length}</p>
                          {#if submissionPreviews[item.id]!.confirmationEmailEvidence.length}
                            <section class="application-preparation" aria-label="Previously matched employer confirmation emails">
                              <h5>Employer confirmation email evidence</h5>
                              {#each submissionPreviews[item.id]!.confirmationEmailEvidence as evidence}
                                <p class="fine-print">From {evidence.senderDomain} · {new Date(evidence.messageDate).toLocaleString()} · {evidence.subject || 'No subject'} · {evidence.matchedSignals.map((signal) => signal.replaceAll('_', ' ')).join(', ')}</p>
                              {/each}
                              <p class="fine-print">Email evidence is supporting evidence only. Maxer does not mark an application submitted from email alone; verify the employer account before resolving an uncertain result.</p>
                            </section>
                          {/if}
                          {#if submissionPreviews[item.id]!.requiresManualReview}
                            <p class="fine-print">Review these required employer fields on the live page. Maxer may reuse a previously reviewed answer only when you enabled that preference and the current question exactly matches. Confirm that every screening, eligibility, and legal response is accurate:</p>
                            <ul class="preparation-list">{#each submissionPreviews[item.id]!.manualReviewFields as field}<li>{field}</li>{/each}</ul>
                          {/if}
                          {#if submissionPreviews[item.id]!.reasons.length}
                            <div role="alert"><h5>Preflight blockers</h5><p class="fine-print">Each blocker explains why the live form cannot proceed through automatic submission. Resolve only items that can be safely corrected; complete employer-controlled steps directly on the employer site.</p></div>
                            <ul class="preparation-list">{#each submissionPreviews[item.id]!.blockers as blocker}<li class="error"><strong>{blocker.code.replaceAll('_', ' ')}</strong> · {blocker.message}</li>{/each}</ul>
                            {#if submissionPreviews[item.id]!.recovery.mustVerifyBeforeRetry}<p class="error">Recovery is paused: verify the outcome directly with the employer. Automatic retry is disabled.</p>{/if}
                          {:else}
                            <p class="fine-print">This destination permits submission. The next action will click the employer submit control once after your explicit approval.</p>
                            <label class="check-option"><input type="checkbox" bind:checked={submissionAttested[item.id]} /><span>I personally reviewed the live employer page, all screening answers, eligibility responses, legal declarations, and required attachments—including any previously reviewed answers Maxer reused—and confirm they are accurate.</span></label>
                            {#if submissionPreviews[item.id]!.requiresApiSubmissionConfirmation}
                              <p class="fine-print">Captured API endpoint: POST {submissionPreviews[item.id]!.review!.submissionPayloadGate.actionPath ?? 'Not available'} · {submissionPreviews[item.id]!.review!.submissionPayloadGate.encoding ?? 'unknown encoding'} · {submissionPreviews[item.id]!.review!.submissionPayloadGate.fieldCount} fields · payload fingerprint {submissionPreviews[item.id]!.review!.submissionPayloadGate.fingerprint ?? 'unavailable'}</p>
                              <label class="check-option"><input type="checkbox" bind:checked={submissionApiAttested[item.id]} /><span>I separately authorize one POST to this captured same-origin employer application endpoint. I reviewed it as the final application submission—not an upload, draft, analytics, or auxiliary request—and authorize Maxer to send only the exact fingerprinted payload after this approval.</span></label>
                            {/if}
                            <button class="primary" type="button" disabled={!submissionAttested[item.id] || (submissionPreviews[item.id]!.requiresApiSubmissionConfirmation && !submissionApiAttested[item.id]) || submissionBusyId === item.id} onclick={() => approveAndSubmit(session.id,item.id,item.employerName,item.title)}>{submissionBusyId === item.id ? 'Submitting…' : 'Approve & submit this application'}</button>
                          {/if}
                        </section>
                      {/if}
                      <button class="secondary" type="button" disabled={busy} onclick={() => recordManualSubmission(session.id,item.id,item.employerName,item.title)}>I submitted manually</button>
                    {/if}
                    {#if item.status === 'needs_user'}
                      {#if item.emailEvidence.length}
                        <section class="application-preparation" aria-label="Possible employer confirmation email">
                          <h4>Possible confirmation email found</h4>
                          {#each item.emailEvidence as evidence}
                            <p class="fine-print">From {evidence.senderDomain} · {new Date(evidence.messageDate).toLocaleString()} · {evidence.subject || 'No subject'}</p>
                            <p class="fine-print">Matched signals: {evidence.matchedSignals.map((signal) => signal.replaceAll('_', ' ')).join(', ')}</p>
                          {/each}
                          <p class="fine-print">This is supporting evidence only. Maxer has not marked the application submitted. Check the employer account or application portal, then confirm below only when you have verified the result. Do not retry while the outcome is uncertain.</p>
                        </section>
                      {/if}
                      <span class="fine-print">Manual verification required. Maxer will not retry this submission automatically.</span>
                      <button class="primary" type="button" disabled={busy} onclick={() => recordManualSubmission(session.id,item.id,item.employerName,item.title)}>I verified this was submitted</button>
                      <button class="quiet-button" type="button" disabled={busy} onclick={() => recordNotSubmitted(session.id,item.id,item.employerName,item.title)}>I verified it was not submitted</button>
                    {/if}
                    {#if item.status === 'failed'}
                      <button class="secondary" type="button" disabled={busy || item.attempts >= 10} onclick={() => updateItem(session.id,item.id,'retry')}>Retry preparation</button>
                    {/if}
                    {#if ['queued','preparing','ready','awaiting_approval','paused'].includes(item.status)}
                      <button class="quiet-button" type="button" disabled={busy} onclick={() => updateItem(session.id,item.id,'cancel')}>Cancel queue item</button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
            <div class="account-card-actions">
              {#if ['queued','running'].includes(session.status)}<button class="secondary" type="button" disabled={busy} onclick={() => sessionAction(session.id,'pause')}>Pause</button>{/if}
              {#if session.status === 'paused'}<button class="secondary" type="button" disabled={busy} onclick={() => sessionAction(session.id,'resume')}>Resume</button>{/if}
              {#if !['stopped','completed','failed'].includes(session.status)}<button class="quiet-button" type="button" disabled={busy} onclick={() => sessionAction(session.id,'stop')}>Stop</button>{/if}
              {#if ['queued','running'].includes(session.status)}<button class="secondary" type="button" disabled={busy} onclick={() => claimNext(session.id)}>Prepare next</button>{/if}
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <div class="empty-state"><h3>{data.sessions.length ? 'No sessions match' : 'No application sessions created yet'}</h3><p>{data.sessions.length ? 'Try another search or status.' : 'Create a session after reviewing and preparing an application.'}</p></div>
    {/if}
  </section>
  <Dialog bind:open={submissionActionDialogOpen} title={pendingSubmissionAction?.kind === 'automatic_submit' ? 'Approve one employer submission?' : pendingSubmissionAction?.kind === 'manual_submitted' ? 'Confirm manual submission?' : 'Confirm submission was not sent?'} description="This confirmation applies to one application only. Maxer records the outcome and never retries an uncertain submission.">
    {#if pendingSubmissionAction}
      {#if pendingSubmissionAction.kind === 'automatic_submit'}
        <p>You are approving one submission for <strong>{pendingSubmissionAction.title}</strong> at {pendingSubmissionAction.employer}.</p>
        <p class="fine-print">The reviewed employer page and your attestation are already on record. Confirming will activate the employer's final Submit control once. Do not continue unless the destination, documents, and every required response are correct.</p>
        <div class="job-actions"><button class="danger-button" type="button" onclick={confirmSubmissionAction} disabled={submissionBusyId === pendingSubmissionAction.itemId}>Approve one submission</button><button class="secondary" type="button" onclick={() => { submissionActionDialogOpen=false; pendingSubmissionAction=null; }}>Go back</button></div>
      {:else if pendingSubmissionAction.kind === 'manual_submitted'}
        <p>Have you already submitted <strong>{pendingSubmissionAction.title}</strong> to {pendingSubmissionAction.employer} directly on the employer website?</p>
        <p class="fine-print">This only records your confirmation in Maxer. It will not submit anything or interact with the employer page.</p>
        <div class="job-actions"><button class="primary" type="button" onclick={confirmSubmissionAction}>Yes, I submitted it</button><button class="secondary" type="button" onclick={() => { submissionActionDialogOpen=false; pendingSubmissionAction=null; }}>Cancel</button></div>
      {:else}
        <p>Have you checked directly with {pendingSubmissionAction.employer} and verified that <strong>{pendingSubmissionAction.title}</strong> was not submitted?</p>
        <p class="fine-print">Only confirm after checking the employer account. This resolves the uncertain result and permits the tracker to continue; it does not submit the application.</p>
        <div class="job-actions"><button class="danger-button" type="button" onclick={confirmSubmissionAction}>Yes, verified not submitted</button><button class="secondary" type="button" onclick={() => { submissionActionDialogOpen=false; pendingSubmissionAction=null; }}>Cancel</button></div>
      {/if}
    {/if}
  </Dialog>
<style>
  .sessions-page :global(.ui-page-header) { margin-bottom: 19px; }
  .sessions-page :global(.ui-page-description) { max-width: 780px; }
  .session-overview { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 11px; margin-bottom: 15px; }
  .session-overview article { display: grid; gap: 5px; min-width: 0; padding: 15px 16px; border: 1px solid var(--mx-border); border-radius: 15px; background: var(--mx-surface); }
  .session-overview span { color: var(--mx-muted); font-size: 11px; font-weight: 750; }
  .session-overview strong { color: var(--mx-text); font-size: 25px; font-weight: 820; letter-spacing: -.05em; font-variant-numeric: tabular-nums; }
  .session-overview small { color: var(--mx-muted); font-size: 11px; }
  .session-safety-note { display: grid; grid-template-columns: 30px minmax(0,1fr) auto; align-items: center; gap: 10px; margin-bottom: 17px; padding: 13px 15px; border: 1px solid color-mix(in srgb,var(--mx-info) 25%,var(--mx-border)); border-radius: 14px; background: var(--mx-info-soft); }
  .session-safety-note > span { display: grid; width: 29px; height: 29px; place-items: center; border-radius: 9px; background: color-mix(in srgb,var(--mx-info) 12%,var(--mx-surface)); color: var(--mx-info); }
  .session-safety-note p { margin: 0; color: var(--mx-text); font-size: 12px; line-height: 1.55; }
  .session-safety-note p strong { color: var(--mx-info); }
  .session-safety-note a { color: var(--mx-info); font-size: 12px; font-weight: 800; white-space: nowrap; }
  .session-jump-links { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin: 0 0 20px; }
  .session-jump-links > a { display: inline-flex; min-height: 44px; align-items: center; gap: 6px; padding: 7px 10px; border: 1px solid var(--mx-border); border-radius: 10px; background: var(--mx-surface); color: var(--mx-text); font-size: 11px; font-weight: 750; text-decoration: none; }
  .session-jump-links > a:hover { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); }
  .session-jump-links > a > :global(.material-symbols-outlined) { color: var(--mx-accent-strong); font-size: 11px; }
  .session-jump-links :global(.ui-badge) { margin-left: 2px; }
  .session-overview,.session-safety-note,.session-jump-links,.sessions-page #session-outcomes,.sessions-page #employer-adapter-permissions,.sessions-page #queue,.sessions-page #saved-sessions { scroll-margin-top: 24px; }
  .sessions-page .session-outcomes .form-grid { grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; }
  .sessions-page .session-outcomes .form-grid > p { margin: 0; padding: 12px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .sessions-page .session-outcomes .form-grid > p strong { color: var(--mx-text); font-size: 22px; font-variant-numeric: tabular-nums; }
  .sessions-page .session-outcomes h2 { margin: 0 0 5px; }
  .sessions-page .saved-sessions > .section-heading { align-items: center; }
  .sessions-page .saved-sessions .eyebrow { margin: 0 0 4px; }
  .sessions-page .saved-sessions h2 { margin: 0; }
  @media (max-width: 900px) {
    .session-overview { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .sessions-page .session-outcomes .form-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
  }
  @media (max-width: 640px) {
    .sessions-page :global(.ui-page-actions) { width: 100%; }
    .sessions-page :global(.ui-page-actions a) { flex: 1 1 auto; }
    .session-safety-note { grid-template-columns: 28px minmax(0,1fr); }
    .session-safety-note a { grid-column: 2; justify-self: start; }
    .session-jump-links { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
    .session-jump-links > a { justify-content: flex-start; }
    .session-overview { gap: 8px; }
    .session-overview article { padding: 12px; }
    .session-overview strong { font-size: 22px; }
  }
  @media (max-width: 420px) {
    .session-jump-links { grid-template-columns: 1fr; }
    .sessions-page .session-outcomes .form-grid { grid-template-columns: 1fr; }
  }
</style>

</main>
