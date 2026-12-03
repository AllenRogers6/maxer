<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import { goto, invalidateAll } from '$app/navigation';
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import { APPLICATION_PLATFORM_CATALOG } from '#lib/application-platforms.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  export let data: PageData;
  type HealthEvent = PageData['sources'][number]['healthHistory']['events'][number];
  type HistoryState = { events: HealthEvent[]; hasMore: boolean; loading: boolean; error: string };
  type AccessPolicy = NonNullable<PageData['sources'][number]['accessPolicy']>;
  type PolicyDraft = {
    status: AccessPolicy['status'];
    evidenceUrl: string;
    termsUrl: string;
    attributionText: string;
    retentionDays: number | null;
    requestsPerMinute: number;
    maxPages: number;
    reviewNotes: string;
    approvalExpiryDate: string;
    capabilities: AccessPolicy['capabilities'];
  };
  let errorMessage = '';
  let policyDialogSourceId = '';
  let pendingDelete: { id: string; kind: 'board' | 'feed'; name: string } | null = null;
  let deleteDialogOpen = false;
  let publicSearchBusyId = '';
  let publicSearchAllBusy = false;
  let publicSearchNotice = '';

  let savingId = '';
  let bulkSaving = false;
  let bulkNotice = '';
  let boardName = '';
  let boardUrl = '';
  let boardBusy = false;
  let boardNotice = '';
  let atsKind: 'ashby' | 'smartrecruiters' | 'workday' | 'workable' | 'personio' | 'bamboohr' | 'jazzhr' | 'rippling' | 'paylocity' | 'ukg' | 'oracle_recruiting' | 'successfactors' | 'icims' | 'neogov' = 'ashby';
  let remotiveName = 'Remotive Remote Jobs';
  let remotiveBusy = false;
  let remotiveNotice = '';
  const atsUrlKinds = new Set(['bamboohr', 'jazzhr', 'rippling', 'paylocity', 'ukg', 'oracle_recruiting', 'successfactors', 'icims', 'neogov']);
  let atsName = '';
  let atsIdentifier = '';
  let atsBusy = false;
  let atsNotice = '';
  let atsUrlName = '';
  let atsUrl = '';
  let atsUrlBusy = false;
  let atsUrlNotice = '';
  let importPostingUrl = '';
  let importPostingEmployer = '';
  let importPostingBusy = false;
  let importPostingNotice = '';
  let feedName = '';
  let feedUrl = '';
  let feedFormat: 'auto' | 'rss' | 'atom' | 'json' = 'auto';
  let feedTermsUrl = '';
  let feedPermissionBasis: 'api_documentation' | 'terms_of_service' | 'partner_agreement' | 'written_authorization' = 'terms_of_service';
  let feedAccessConfirmed = false;
  let feedBusy = false;
  let feedNotice = '';
  let feedTested: { feedUrl: string; detectedFormat: string; count: number; preview: Array<{ title: string; employerName: string; locationText: string | null; postedAt: string | null; sourceUrl: string | null }> } | null = null;
  let savedFeedPreview: { id: string; detectedFormat: string; count: number; preview: Array<{ title: string; employerName: string; locationText: string | null; postedAt: string | null; sourceUrl: string | null }> } | null = null;
  type FeedPermission = PageData['customFeeds'][number]['permissions'][number];
  let feedPermissionDrafts = Object.fromEntries(data.customFeeds.map((feed) => [
    feed.id, feed.permissions.map((item) => ({ ...item }))
  ])) as Record<string, FeedPermission[]>;
  type FeedHealthEvent = PageData['customFeeds'][number]['healthHistory']['events'][number];
  type FeedHistoryState = { events: FeedHealthEvent[]; hasMore: boolean; loading: boolean; error: string };
  let feedHistories: Record<string, FeedHistoryState> = {};
  $: feedHistories = Object.fromEntries(data.customFeeds.map((feed) => [
    feed.id, { ...feed.healthHistory, loading: false, error: '' }
  ])) as Record<string, FeedHistoryState>;
  let feedPermissionSavingId = '';
  let feedPermissionNotice = '';

  let previewingFeedId = '';
  type PublicPagePreviewItem = { title: string; employerName: string; locationText: string | null; employmentType: string | null; workArrangement: string | null; postedAt: string | null; sourceUrl: string | null };
  type PublicPageTestResult = { count: number; pagesFetched: number; requestLimitReached: boolean; pageLimitReached: boolean; timeLimitReached: boolean; preview: PublicPagePreviewItem[] };
  let publicPageName = '';
  let publicPageUrl = '';
  let publicPageBusy = false;
  let publicPageNotice = '';
  let testingPublicPageId = '';
  let publicPageTestResults: Record<string, PublicPageTestResult> = {};
  let policyNotice = '';
  let policySavingId = '';
  let confirmedPolicySourceIds: string[] = [];
  let policyDrafts: Record<string, PolicyDraft> = {};
  $: policyDrafts = Object.fromEntries(data.sources.flatMap((source) => {
    const policy = source.accessPolicy;
    if (!policy) return [];
    return [[source.id, {
      status: policy.status,
      evidenceUrl: policy.evidenceUrl ?? '',
      termsUrl: policy.termsUrl ?? '',
      attributionText: policy.attributionText ?? '',
      retentionDays: policy.retentionDays,
      requestsPerMinute: policy.requestsPerMinute,
      maxPages: policy.maxPages,
      reviewNotes: policy.reviewNotes ?? '',
      approvalExpiryDate: policy.approvalExpiresAt?.slice(0, 10) ?? '',
      capabilities: policy.capabilities.map((item) => ({ ...item }))
    }] as const];
  })) as Record<string, PolicyDraft>;
  let histories: Record<string, HistoryState> = {};
  $: histories = Object.fromEntries(data.sources.map((source) => [
    source.id,
    { ...source.healthHistory, loading: false, error: '' }
  ])) as Record<string, HistoryState>;

  let employerBoardBusy = '';
  let employerBoardNotice = '';
  let employerBoardQuery = '';
  let employerBoardProvider: 'all' | 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'breezy' | 'recruitee' | 'teamtailor' | 'workday' | 'workable' | 'personio' | 'bamboohr' | 'jazzhr' | 'rippling' | 'paylocity' | 'ukg' | 'oracle_recruiting' | 'successfactors' | 'icims' | 'neogov' | 'career_page' = 'all';
  let employerBoardVerification: 'all' | 'live' | 'empty' | 'unreachable' | 'unverified' | 'configured' | 'not_configured' = 'all';

  function employerBoardProviderLabel(kind: string): string {
    const labels: Record<string, string> = {
      greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby',
      smartrecruiters: 'SmartRecruiters', breezy: 'Breezy', recruitee: 'Recruitee',
      teamtailor: 'Teamtailor', workday: 'Workday', workable: 'Workable', personio: 'Personio',
      bamboohr: 'BambooHR', jazzhr: 'JazzHR', rippling: 'Rippling', paylocity: 'Paylocity',
      ukg: 'UKG', oracle_recruiting: 'Oracle Recruiting', successfactors: 'SAP SuccessFactors',
      icims: 'iCIMS', neogov: 'NEOGOV', career_page: 'Official career page'
    };
    return labels[kind] ?? 'Career page';
  }
  let employerBoardResults = data.employerBoards;
  let employerBoardTotal = data.employerBoardTotal;
  let employerBoardPage = 1;
  let employerBoardPageCount = data.employerBoardPageCount;
  let employerBoardSearchBusy = false;
  let employerBoardSearchError = '';
  let employerDiscoveryBusy = false;
  let employerDiscoveryNotice = '';
  let selectedBulkPolicySourceIds: string[] = [];
  let bulkPolicyEvidence: Record<string, string> = {};
  let bulkPolicyBasis: 'api_documentation' | 'terms_of_service' | 'partner_agreement' | 'written_authorization' = 'written_authorization';
  let bulkPolicyApprovalDays = 90;
  let bulkPolicyBusy = false;
  let bulkPolicyNotice = '';
  $: bulkPolicyCandidates = data.bulkPolicyCandidates;

  async function importEmployerDiscoveries(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    employerDiscoveryBusy = true;
    employerDiscoveryNotice = '';
    let imported = 0;
    try {
      if (file.size > 24 * 1024 * 1024) throw new Error('Discovery JSON exceeds the 24 MiB upload limit.');
      const payload = JSON.parse(await file.text()) as { candidates?: unknown; sourceRelease?: string };
      if (!Array.isArray(payload.candidates) || payload.candidates.length < 1 || payload.candidates.length > 5000) {
        throw new Error('Choose a WDC discovery JSON file containing 1–5,000 candidate domains. Run the scanner with --limit 5000.');
      }
      const sourceRelease = typeof payload.sourceRelease === 'string' ? payload.sourceRelease.slice(0, 100) : 'wdc-jobposting';
      const batchSize = 50;
      for (let offset = 0; offset < payload.candidates.length; offset += batchSize) {
        const candidates = payload.candidates.slice(offset, offset + batchSize);
        const response = await fetch('/api/employer-boards/discoveries', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sourceRelease, candidates })
        });
        const result = await response.json() as { imported?: number; error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Employer discoveries could not be imported.');
        imported += result.imported ?? candidates.length;
        employerDiscoveryNotice = 'Imported ' + imported.toLocaleString() + ' of ' + payload.candidates.length.toLocaleString() + ' candidate domains…';
      }
      await loadEmployerBoards(1);
      employerDiscoveryNotice = 'Imported ' + imported.toLocaleString() + ' candidate domains. They remain unverified and disabled until reviewed.';
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Employer discoveries could not be imported.';
      employerDiscoveryNotice = imported
        ? 'Imported ' + imported.toLocaleString() + ' candidates before the import stopped: ' + message
        : message;
    } finally {
      input.value = '';
      employerDiscoveryBusy = false;
    }
  }

  async function approveSelectedSourcePolicies() {
    bulkPolicyNotice = '';
    const selected = bulkPolicyCandidates.filter((source) => selectedBulkPolicySourceIds.includes(source.id));
    if (!selected.length) {
      bulkPolicyNotice = 'Select at least one source for review.';
      return;
    }
    if (selected.length > 25) {
      bulkPolicyNotice = 'Bulk review is limited to 25 sources per batch.';
      return;
    }
    const entries = selected.map((source) => ({
      sourceId: source.id,
      evidenceUrl: (bulkPolicyEvidence[source.id] ?? '').trim(),
      termsUrl: (bulkPolicyEvidence[source.id] ?? '').trim(),
      permissionBasis: bulkPolicyBasis,
      approvalDays: bulkPolicyApprovalDays,
      reviewNotes: 'Owner-confirmed bulk review. Evidence supplied individually for this source.'
    }));
    if (entries.some((entry) => {
      try { return new URL(entry.evidenceUrl).protocol !== 'https:'; } catch { return true; }
    })) {
      bulkPolicyNotice = 'Provide an individual HTTPS permission-evidence URL for every selected source.';
      return;
    }
    bulkPolicyBusy = true;
    try {
      const response = await fetch('/api/sources/policies/bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirmOwnerReview: true, entries })
      });
      const result = await response.json() as { approved?: number; failed?: Array<{ sourceId: string; error: string }>; error?: string };
      if (!response.ok && !result.approved) throw new Error(result.error ?? 'Batch source review failed.');
      const failures = result.failed ?? [];
      bulkPolicyNotice = (result.approved ?? 0) + ' source policies approved. ' +
        (failures.length ? failures.length + ' require attention: ' + failures.map((item) => item.error).join('; ') : 'All selected sources were approved.');
      selectedBulkPolicySourceIds = failures.map((item) => item.sourceId);
      if ((result.approved ?? 0) > 0) await refreshSourceData();
    } catch (error) {
      bulkPolicyNotice = error instanceof Error ? error.message : 'Batch source review failed.';
    } finally {
      bulkPolicyBusy = false;
    }
  }

  async function loadEmployerBoards(page: number) {
    employerBoardSearchBusy = true;
    employerBoardSearchError = '';
    const params = new URLSearchParams({
      provider: employerBoardProvider,
      verification: employerBoardVerification,
      page: String(page),
      pageSize: String(data.employerBoardPageSize)
    });
    if (employerBoardQuery.trim()) params.set('q', employerBoardQuery.trim());
    try {
      const response = await fetch('/api/employer-boards?' + params.toString());
      const result = await response.json() as {
        boards?: PageData['employerBoards'];
        total?: number;
        page?: number;
        pageCount?: number;
        error?: string;
      };
      if (!response.ok || !result.boards) throw new Error(result.error ?? 'Employer boards could not be loaded.');
      employerBoardResults = result.boards;
      employerBoardTotal = result.total ?? 0;
      employerBoardPage = result.page ?? page;
      employerBoardPageCount = result.pageCount ?? 0;
    } catch (error) {
      employerBoardSearchError = error instanceof Error ? error.message : 'Employer boards could not be loaded.';
    } finally {
      employerBoardSearchBusy = false;
    }
  }

  async function refreshSourceData() {
    await invalidateAll();
    await loadEmployerBoards(employerBoardPage);
    const currentFeeds = new Set(data.customFeeds.map((feed) => feed.id));
    const nextDrafts = { ...feedPermissionDrafts };
    for (const feed of data.customFeeds) {
      if (!(feed.id in nextDrafts)) nextDrafts[feed.id] = feed.permissions.map((item) => ({ ...item }));
    }
    for (const id of Object.keys(nextDrafts)) {
      if (!currentFeeds.has(id)) delete nextDrafts[id];
    }
    feedPermissionDrafts = nextDrafts;
  }

  async function searchEmployerBoards(event: SubmitEvent) {
    event.preventDefault();
    await loadEmployerBoards(1);
  }

  async function changeEmployerBoardPage(page: number) {
    if (page < 1 || page > employerBoardPageCount || employerBoardSearchBusy) return;
    await loadEmployerBoards(page);
  }

  async function setEmployerBoardEnabled(id: string, enabled: boolean) {
    const selectedBoard = employerBoardResults.find((board) => board.id === id);
    employerBoardBusy = id;
    employerBoardNotice = '';
    try {
      const response = await fetch('/api/employer-boards/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const result = await response.json() as { error?: string; board?: { sourceId?: string | null } };
      if (!response.ok) throw new Error(result.error ?? 'Employer board could not be updated.');
      if (enabled && selectedBoard?.kind === 'career_page') {
        if (result.board?.sourceId) location.hash = 'source-' + result.board.sourceId;
        await refreshSourceData();
        return;
      }
      await loadEmployerBoards(employerBoardPage);
    } catch (error) {
      employerBoardNotice = error instanceof Error ? error.message : 'Employer board could not be updated.';
    } finally { employerBoardBusy = ''; }
  }

  function getHistory(id: string): HistoryState {
    return histories[id] ?? { events: [], hasMore: false, loading: false, error: '' };
  }

  function formatDuration(milliseconds: number): string {
    if (milliseconds < 1000) return milliseconds + ' ms';
    return (milliseconds / 1000).toFixed(milliseconds < 10000 ? 1 : 0) + ' s';
  }

  async function loadMoreHistory(id: string) {
    const current = histories[id];
    const before = current?.events.at(-1)?.id;
    if (!current || !current.hasMore || before === undefined || current.loading) return;
    histories = { ...histories, [id]: { ...current, loading: true, error: '' } };
    try {
      const response = await fetch('/api/sources/' + id + '/history?before=' + before);
      const result = await response.json() as { events?: HealthEvent[]; hasMore?: boolean; error?: string };
      if (!response.ok || !result.events) throw new Error(result.error ?? 'History could not be loaded.');
      histories = {
        ...histories,
        [id]: {
          events: [...current.events, ...result.events],
          hasMore: Boolean(result.hasMore),
          loading: false,
          error: ''
        }
      };
    } catch (error) {
      histories = {
        ...histories,
        [id]: { ...current, loading: false, error: error instanceof Error ? error.message : 'History could not be loaded.' }
      };
    }
  }

  function sourcePageUrl(page: number): string {
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(data.sourcePageSize),
      status: data.sourceStatus
    });
    if (data.sourceQuery) params.set('q', data.sourceQuery);
    return '?' + params.toString();
  }

  async function setEnabled(id: string, enabled: boolean) {
    savingId = id;
    errorMessage = '';
    try {
      const response = await fetch('/api/sources/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Source update failed.');
      await refreshSourceData();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Source update failed.';
    } finally { savingId = ''; }
  }

  let pendingBulkEnabled: boolean | null = null;
  let bulkConfirmationOpen = false;

  function setAllSourcesEnabled(enabled: boolean) {
    if (bulkSaving) return;
    pendingBulkEnabled = enabled;
    bulkConfirmationOpen = true;
  }

  async function confirmSetAllSourcesEnabled() {
    const enabled = pendingBulkEnabled;
    if (enabled === null || bulkSaving) return;
    bulkConfirmationOpen = false;
    pendingBulkEnabled = null;
    bulkSaving = true;
    bulkNotice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/sources/bulk', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const result = await response.json() as { updated?: number; unchanged?: number; total?: number; skippedCount?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Bulk source update failed.');
      bulkNotice = (result.updated ?? 0).toLocaleString() + ' sources ' + (enabled ? 'enabled' : 'disabled') +
        (result.unchanged ? '; ' + result.unchanged.toLocaleString() + ' already in that state' : '') +
        (result.skippedCount ? '; ' + result.skippedCount.toLocaleString() + ' could not be changed because permissions, approvals, or source tests are required' : '') + '.';

      await refreshSourceData();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Bulk source update failed.';
    } finally { bulkSaving = false; }
  }

  function invalidatePolicyConfirmation(id: string, event: Event) {
    const target = event.target;
    if (target instanceof Element && target.closest('[data-policy-confirmation]')) return;
    confirmedPolicySourceIds = confirmedPolicySourceIds.filter((sourceId) => sourceId !== id);
  }

  async function saveAccessPolicy(id: string, event: SubmitEvent) {
    event.preventDefault();
    if (!confirmedPolicySourceIds.includes(id)) {
      policyNotice = 'Confirm that you reviewed the evidence and are authorized to grant the selected operations.';
      return;
    }
    const draft = policyDrafts[id];
    if (!draft) return;
    policySavingId = id;
    policyNotice = '';
    try {
      const response = await fetch('/api/sources/' + id + '/policy', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          evidenceUrl: draft.evidenceUrl.trim() || null,
          termsUrl: draft.termsUrl.trim() || null,
          attributionText: draft.attributionText.trim() || null,
          reviewNotes: draft.reviewNotes.trim() || null,
          approvalExpiresAt: draft.approvalExpiryDate ? new Date(draft.approvalExpiryDate + 'T23:59:59.999Z').toISOString() : null,
          capabilities: draft.capabilities.map((item) => ({
            ...item,
            evidenceUrl: item.evidenceUrl?.trim() || null,
            permissionBasis: item.permissionBasis || null
          }))
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Source policy could not be saved.');
      policyNotice = 'Access policy saved. Reopen the source to verify its current approval state.';
      confirmedPolicySourceIds = confirmedPolicySourceIds.filter((sourceId) => sourceId !== id);
      await refreshSourceData();
    } catch (error) {
      policyNotice = error instanceof Error ? error.message : 'Source policy could not be saved.';
    } finally {
      policySavingId = '';
    }
  }


  async function saveSourcePermissions(id: string, event: SubmitEvent) {
    event.preventDefault();
    const draft = policyDrafts[id];
    if (!draft) return;
    policySavingId = id;
    policyNotice = '';
    try {
      const response = await fetch('/api/sources/' + id + '/permissions', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          capabilities: draft.capabilities.map((item) => ({
            capability: item.capability,
            usesDefault: item.usesDefault,
            allowed: item.allowed
          }))
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Source permissions could not be saved.');
      policyNotice = 'Source permissions saved.';
      await refreshSourceData();
    } catch (error) {
      policyNotice = error instanceof Error ? error.message : 'Source permissions could not be saved.';
    } finally {
      policySavingId = '';
    }
  }

  async function addRemotiveSource(event: SubmitEvent) {
    event.preventDefault();
    remotiveBusy = true;
    remotiveNotice = '';
    try {
      const response = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'remotive', displayName: remotiveName, identifier: 'global' })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Remotive source could not be added.');
      remotiveNotice = 'Remotive source added. Its six-hour cache respects the provider’s request guidance.';
      await refreshSourceData();
    } catch (error) {
      remotiveNotice = error instanceof Error ? error.message : 'Remotive source could not be added.';
    } finally {
      remotiveBusy = false;
    }
  }

  async function addAtsSource(event: SubmitEvent) {
    event.preventDefault();
    atsBusy = true;
    atsNotice = '';
    try {
      const response = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: atsKind, displayName: atsName, identifier: atsIdentifier })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Public ATS source could not be added.');
      atsName = '';
      atsIdentifier = '';
      atsNotice = 'Public ATS source added disabled for review.';
      await refreshSourceData();
    } catch (error) {
      atsNotice = error instanceof Error ? error.message : 'Public ATS source could not be added.';
    } finally {
      atsBusy = false;
    }
  }

  async function importPosting(event: SubmitEvent) {
    event.preventDefault();
    importPostingBusy = true;
    importPostingNotice = '';
    try {
      const response = await fetch('/api/jobs/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url: importPostingUrl, employerName: importPostingEmployer })
      });
      const result = await response.json() as { error?: string; job?: { title?: string }; discoveredBoard?: { kind: string; identifier: string } | null };
      if (!response.ok) throw new Error(result.error ?? 'Job posting could not be imported.');
      importPostingNotice = 'Imported ' + (result.job?.title ?? 'job posting') + '.';
      location.assign('/');
    } catch (error) {
      importPostingNotice = error instanceof Error ? error.message : 'Job posting could not be imported.';
    } finally {
      importPostingBusy = false;
    }
  }

  async function addAtsUrl(event: SubmitEvent) {
    event.preventDefault();
    atsUrlBusy = true;
    atsUrlNotice = '';
    try {
      const response = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'detect_url', displayName: atsUrlName, url: atsUrl })
      });
      const result = await response.json() as { error?: string; kind?: string; identifier?: string };
      if (!response.ok) throw new Error(result.error ?? 'Employer board could not be detected.');
      atsUrlNotice = 'Detected ' + result.kind + ' board ' + result.identifier + '. Added disabled for review.';
      atsUrlName = '';
      atsUrl = '';
      await refreshSourceData();
    } catch (error) {
      atsUrlNotice = error instanceof Error ? error.message : 'Employer board could not be detected.';
    } finally {
      atsUrlBusy = false;
    }
  }

  async function addBoard(event: SubmitEvent) {
    event.preventDefault();
    boardBusy = true;
    boardNotice = '';
    try {
      const response = await fetch('/api/custom-boards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: boardName, url: boardUrl })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save this board.');
      boardName = '';
      boardUrl = '';
      boardNotice = 'Board added disabled. Review its details before enabling it.';
      await refreshSourceData();
    } catch (error) {
      boardNotice = error instanceof Error ? error.message : 'Unable to save this board.';
    } finally {
      boardBusy = false;
    }
  }

  async function setBoardEnabled(id: string, enabled: boolean) {
    boardBusy = true;
    try {
      const response = await fetch('/api/custom-boards/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to update this board.');
      boardNotice = enabled ? 'Board enabled.' : 'Board disabled.';
      await refreshSourceData();
    } catch (error) {
      boardNotice = error instanceof Error ? error.message : 'Unable to update this board.';
    } finally {
      boardBusy = false;
    }
  }

  async function testNewFeed() {
    feedBusy = true;
    feedNotice = '';
    feedTested = null;
    try {
      const response = await fetch('/api/custom-feeds/test', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: feedName, feedUrl, feedFormat })
      });
      const result = await response.json() as {
        error?: string;
        detectedFormat?: string;
        count?: number;
        preview?: Array<{ title: string; employerName: string; locationText: string | null; postedAt: string | null; sourceUrl: string | null }>;
      };
      if (!response.ok || !result.detectedFormat || !result.preview) throw new Error(result.error ?? 'Feed test failed.');
      feedTested = { feedUrl, detectedFormat: result.detectedFormat, count: result.count ?? result.preview.length, preview: result.preview };
      feedNotice = 'Connection successful. ' + feedTested.count + ' jobs detected.';
    } catch (error) {
      feedNotice = error instanceof Error ? error.message : 'Feed test failed.';
    } finally {
      feedBusy = false;
    }
  }

  async function addFeed(event: SubmitEvent) {
    event.preventDefault();
    if (!feedTested || feedTested.feedUrl !== feedUrl) {
      feedNotice = 'Test the feed successfully before saving it.';
      return;
    }
    feedBusy = true;
    feedNotice = '';
    try {
      const response = await fetch('/api/custom-feeds', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          displayName: feedName,
          feedUrl,
          feedFormat,
          termsUrl: feedTermsUrl,
          permissionBasis: feedPermissionBasis,
          accessConfirmed: feedAccessConfirmed
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save this feed.');
      feedName = '';
      feedUrl = '';
      feedTested = null;
      feedAccessConfirmed = false;
      feedNotice = 'Feed saved. Review its permissions before enabling it.';
      await refreshSourceData();
    } catch (error) {
      feedNotice = error instanceof Error ? error.message : 'Unable to save this feed.';
    } finally {
      feedBusy = false;
    }
  }

  async function saveFeedPermissions(id: string, event: SubmitEvent) {
    event.preventDefault();
    const permissions = feedPermissionDrafts[id];
    if (!permissions) return;
    feedPermissionSavingId = id;
    feedPermissionNotice = '';
    try {
      const response = await fetch('/api/custom-feeds/' + id + '/permissions', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ permissions })
      });
      const result = await response.json() as { error?: string; permissions?: FeedPermission[] };
      if (!response.ok || !result.permissions) throw new Error(result.error ?? 'Custom feed permissions could not be saved.');
      feedPermissionDrafts[id] = result.permissions.map((item) => ({ ...item }));
      feedPermissionNotice = 'Permissions saved for this feed.';
    } catch (error) {
      feedPermissionNotice = error instanceof Error ? error.message : 'Custom feed permissions could not be saved.';
    } finally {
      feedPermissionSavingId = '';
    }
  }

  async function previewSavedFeed(id: string) {
    previewingFeedId = id;
    feedNotice = '';
    try {
      const response = await fetch('/api/custom-feeds/' + id + '/preview');
      const result = await response.json() as {
        error?: string;
        detectedFormat?: string;
        count?: number;
        preview?: Array<{ title: string; employerName: string; locationText: string | null; postedAt: string | null; sourceUrl: string | null }>;
      };
      if (!response.ok || !result.detectedFormat || !result.preview) throw new Error(result.error ?? 'Feed preview failed.');
      savedFeedPreview = { id, detectedFormat: result.detectedFormat, count: result.count ?? result.preview.length, preview: result.preview };
    } catch (error) {
      feedNotice = error instanceof Error ? error.message : 'Feed preview failed.';
      savedFeedPreview = null;
    } finally {
      await refreshFeedHistory(id);
      previewingFeedId = '';
    }
  }

  async function refreshFeedHistory(id: string) {
    const current = feedHistories[id] ?? { events: [], hasMore: false, loading: false, error: '' };
    feedHistories = { ...feedHistories, [id]: { ...current, loading: true, error: '' } };
    try {
      const response = await fetch('/api/custom-feeds/' + encodeURIComponent(id) + '/history?limit=5');
      const result = await response.json() as { events?: FeedHealthEvent[]; hasMore?: boolean; error?: string };
      if (!response.ok || !result.events) throw new Error(result.error ?? 'Feed history could not be loaded.');
      feedHistories = {
        ...feedHistories,
        [id]: { events: result.events, hasMore: Boolean(result.hasMore), loading: false, error: '' }
      };
    } catch (error) {
      feedHistories = {
        ...feedHistories,
        [id]: { ...current, loading: false, error: error instanceof Error ? error.message : 'Feed history could not be loaded.' }
      };
    }
  }

  async function loadMoreFeedHistory(id: string) {
    const current = feedHistories[id];
    const before = current?.events.at(-1)?.id;
    if (!current || !current.hasMore || before === undefined || current.loading) return;
    feedHistories = { ...feedHistories, [id]: { ...current, loading: true, error: '' } };
    try {
      const response = await fetch('/api/custom-feeds/' + encodeURIComponent(id) + '/history?before=' + before);
      const result = await response.json() as { events?: FeedHealthEvent[]; hasMore?: boolean; error?: string };
      if (!response.ok || !result.events) throw new Error(result.error ?? 'Older feed history could not be loaded.');
      feedHistories = {
        ...feedHistories,
        [id]: {
          events: [...current.events, ...result.events],
          hasMore: Boolean(result.hasMore),
          loading: false,
          error: ''
        }
      };
    } catch (error) {
      feedHistories = {
        ...feedHistories,
        [id]: { ...current, loading: false, error: error instanceof Error ? error.message : 'Older feed history could not be loaded.' }
      };
    }
  }

  async function setFeedEnabled(id: string, enabled: boolean) {
    feedBusy = true;
    feedNotice = '';
    try {
      const response = await fetch('/api/custom-feeds/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to update this feed.');
      feedNotice = enabled ? 'Feed enabled.' : 'Feed disabled.';
      await refreshSourceData();
    } catch (error) {
      feedNotice = error instanceof Error ? error.message : 'Unable to update this feed.';
    } finally {
      feedBusy = false;
    }
  }

  async function addPublicPage(event: SubmitEvent) {
    event.preventDefault();
    publicPageBusy = true;
    publicPageNotice = '';
    try {
      const response = await fetch('/api/sources', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'public_page', displayName: publicPageName, identifier: publicPageUrl })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save this career page.');
      publicPageName = '';
      publicPageUrl = '';
      publicPageNotice = 'Career page added disabled. Review permission evidence and capabilities before enabling it.';
      await refreshSourceData();
    } catch (error) {
      publicPageNotice = error instanceof Error ? error.message : 'Unable to save this career page.';
    } finally {
      publicPageBusy = false;
    }
  }

  async function testPublicPage(id: string) {
    testingPublicPageId = id;
    publicPageNotice = '';
    try {
      const response = await fetch('/api/sources/' + id + '/test', { method: 'POST' });
      const result = await response.json() as {
        error?: string;
        count?: number;
        pagesFetched?: number;
        requestLimitReached?: boolean;
        pageLimitReached?: boolean;
        timeLimitReached?: boolean;
        preview?: PublicPagePreviewItem[];
      };
      if (!response.ok || !result.preview) throw new Error(result.error ?? 'Career page test failed.');
      publicPageTestResults = {
        ...publicPageTestResults,
        [id]: {
          count: result.count ?? result.preview.length,
          pagesFetched: result.pagesFetched ?? 0,
          requestLimitReached: Boolean(result.requestLimitReached),
          pageLimitReached: Boolean(result.pageLimitReached),
          timeLimitReached: Boolean(result.timeLimitReached),
          preview: result.preview
        }
      };
    } catch (error) {
      publicPageNotice = error instanceof Error ? error.message : 'Career page test failed.';
      const next = { ...publicPageTestResults };
      delete next[id];
      publicPageTestResults = next;
    } finally {
      testingPublicPageId = '';
    }
  }

  function requestDelete(kind: 'board' | 'feed', id: string, name: string) {
    pendingDelete = { kind, id, name };
    deleteDialogOpen = true;
  }

  async function confirmDelete() {
    const pending = pendingDelete;
    if (!pending) return;
    deleteDialogOpen = false;
    if (pending.kind === 'feed') await removeFeed(pending.id);
    else await removeBoard(pending.id);
    pendingDelete = null;
  }

  async function searchAllPublicPages() {
    const sourceIds = data.enabledPublicPageSourceIds;
    if (!sourceIds.length || publicSearchAllBusy) return;
    publicSearchAllBusy = true;
    publicSearchNotice = '';
    let searched = 0;
    let failed = 0;
    let retrieved = 0;
    try {
      for (let offset = 0; offset < sourceIds.length; offset += 50) {
        const batch = sourceIds.slice(offset, offset + 50);
        publicSearchNotice = 'Searching career pages ' + (offset + 1) + '–' + (offset + batch.length) + ' of ' + sourceIds.length + '…';
        const response = await fetch('/api/searches', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sourceIds: batch })
        });
        const result = await response.json() as {
          error?: string;
          sourceCount?: number;
          successfulSourceCount?: number;
          failedSourceCount?: number;
          resultCount?: number;
          status?: string;
        };
        if (!response.ok) throw new Error(result.error ?? 'Career-page sources could not be searched.');
        searched += result.successfulSourceCount ?? 0;
        failed += result.failedSourceCount ?? 0;
        retrieved += result.resultCount ?? 0;
      }
      if (!searched) {
        throw new Error('No career-page sources returned results. Review permissions and source health history.');
      }
      publicSearchNotice = 'Searched ' + searched + ' of ' + sourceIds.length
        + ' career pages and retrieved ' + retrieved + ' postings.'
        + (failed ? ' ' + failed + ' sources need attention; see their source health history.' : '');
      location.assign('/?sort=newest');
    } catch (error) {
      publicSearchNotice = error instanceof Error ? error.message : 'Career-page sources could not be searched.';
    } finally {
      publicSearchAllBusy = false;
    }
  }

  async function searchPublicPage(id: string) {
    publicSearchBusyId = id;
    publicSearchNotice = '';
    try {
      const response = await fetch('/api/searches', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sourceIds: [id] })
      });
      const result = await response.json() as { error?: string; sourceCount?: number; failedSourceCount?: number; status?: string };
      if (!response.ok) throw new Error(result.error ?? 'This source could not be searched.');
      if (!result.sourceCount || result.status === 'failed' || result.failedSourceCount) throw new Error('No results were retrieved. Review source permissions and health history.');
      location.assign('/?source=' + encodeURIComponent(id));
    } catch (error) {
      publicSearchNotice = error instanceof Error ? error.message : 'This source could not be searched.';
    } finally {
      publicSearchBusyId = '';
    }
  }

  async function removeFeed(id: string) {
    feedBusy = true;
    feedNotice = '';
    try {
      const response = await fetch('/api/custom-feeds/' + id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to remove this feed.');
      feedNotice = 'Feed removed.';
      await refreshSourceData();
    } catch (error) {
      feedNotice = error instanceof Error ? error.message : 'Unable to remove this feed.';
    } finally {
      feedBusy = false;
    }
  }

  async function removeBoard(id: string) {
    boardBusy = true;
    try {
      const response = await fetch('/api/custom-boards/' + id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to remove this board.');
      boardNotice = 'Board removed.';
      await refreshSourceData();
    } catch (error) {
      boardNotice = error instanceof Error ? error.message : 'Unable to remove this board.';
    } finally {
      boardBusy = false;
    }
  }
</script>

<svelte:head>
  <title>Sources · Maxer</title>
  <meta name="description" content="Manage connected job boards, employer ATS integrations, and permission-reviewed career-page sources." />
</svelte:head>
<main class="content standalone source-page source-workspace">
  <PageHeader
    title="Job sources"
    description="Find employer job boards, connect approved sources, and monitor what each source contributes to your search."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="#directory">Explore directory</a>
    <a  class="quiet-button" href="#sources-add-ats">Add source options</a>
    <a  class="quiet-button" href="#your-sources">Your sources</a>
    </svelte:fragment>
  </PageHeader>

  <section class="source-summary" aria-label="Source overview">
    <article class="source-metric"><span>Employer boards</span><strong>{employerBoardTotal.toLocaleString()}</strong><small>Available in the directory</small></article>
    <article class="source-metric"><span>Connected sources</span><strong>{data.sourceConfiguredTotal.toLocaleString()}</strong><small>Added to this workspace</small></article>
    <article class="source-metric"><span>Enabled sources</span><strong>{data.sourceEnabledTotal.toLocaleString()}</strong><small>Included when searched</small></article>
    <article class="source-metric"><span>Verified with jobs</span><strong>{data.employerBoardLiveCount.toLocaleString()}</strong><small>In the latest directory snapshot</small></article>
  </section>


  <nav class="source-section-nav" aria-label="Source management sections">
    <a href="#directory"><span>01</span><strong>Explore directory</strong><small>{employerBoardTotal.toLocaleString()} employer boards</small></a>
    <a href="#your-sources"><span>02</span><strong>Connected sources</strong><small>{data.sourceConfiguredTotal.toLocaleString()} in this workspace</small></a>
    <a href="#source-setup"><span>03</span><strong>More ways to connect</strong><small>ATS, feeds and career pages</small></a>
  </nav>
  <div class="source-section-heading source-directory-heading">
    <div><p class="eyebrow">01 · DISCOVER</p><h2>Find where you want to search</h2><p>Choose a public employer board or review an official career page. New entries remain disabled until the required review and testing steps are complete.</p></div>
    <span class="source-section-count">{employerBoardTotal.toLocaleString()} listed boards</span>
  </div>
  <section class="panel" id="directory">
    <div class="section-heading">
      <div>
        <h2>Explore employer boards</h2>
        <p class="fine-print">Search supported ATS boards and official employer career pages. Adding a directory entry never enables collection by itself.</p>
      </div>
    </div>
    <div class="job-actions source-directory-callout">
      <button class="primary" type="button" disabled={!data.enabledPublicPageSourceIds.length || publicSearchAllBusy || employerBoardSearchBusy} onclick={searchAllPublicPages}>
        {publicSearchAllBusy ? 'Searching career pages…' : 'Search all enabled career pages (' + data.enabledPublicPageSourceIds.length + ')'}
      </button>
      <span class="fine-print">Search all enabled, permission-approved career pages together and review the returned postings in your job list.</span>
    </div>
<details class="source-directory-import">
      <summary>Import employer discovery data <span>Optional · JSON</span><span class="source-disclosure-chevron" aria-hidden="true"><Icon name="expand_more" size={18} /></span></summary>
            <div class="compact-form">
            <label for="employer-discovery-file">Import Web Data Commons discoveries
              <input id="employer-discovery-file" type="file" accept=".json,application/json" onchange={importEmployerDiscoveries} disabled={employerDiscoveryBusy || employerBoardSearchBusy} />
            </label>
            <p class="fine-print">Upload the JSON created by <code>scripts/discover-employers-wdc.mjs --out employers.json --limit 1000</code>. Imported domains are searchable candidates only; they are not enabled or permission-approved automatically.</p>
            {#if employerDiscoveryBusy}<p class="fine-print" aria-live="polite">Importing employer discoveries…</p>{/if}
            {#if employerDiscoveryNotice}<p class="fine-print" role="status" aria-live="polite">{employerDiscoveryNotice}</p>{/if}
          </div>
    </details>
    <form class="compact-form source-directory-filters" onsubmit={searchEmployerBoards}>
      <label for="employer-board-search">Search employer or board identifier
        <input id="employer-board-search" type="search" bind:value={employerBoardQuery} maxlength="100" placeholder="Company name, e.g. Stripe" />
      </label>
      <label for="employer-board-provider">ATS / career portal
        <select id="employer-board-provider" bind:value={employerBoardProvider}>
          <option value="all">All providers</option>
          <option value="greenhouse">Greenhouse</option>
          <option value="lever">Lever</option>
          <option value="ashby">Ashby</option>
          <option value="smartrecruiters">SmartRecruiters</option>
          <option value="breezy">Breezy</option>
          <option value="recruitee">Recruitee</option>
          <option value="teamtailor">Teamtailor</option>
          <option value="workday">Workday</option>
          <option value="workable">Workable</option>
          <option value="personio">Personio</option>
          <option value="bamboohr">BambooHR</option>
          <option value="jazzhr">JazzHR</option>
          <option value="rippling">Rippling</option>
          <option value="paylocity">Paylocity</option>
          <option value="ukg">UKG</option>
          <option value="oracle_recruiting">Oracle Recruiting</option>
          <option value="successfactors">SAP SuccessFactors</option>
          <option value="icims">iCIMS</option>
          <option value="neogov">NEOGOV</option>
          <option value="career_page">Official career pages</option>
        </select>
      </label>
      <label for="employer-board-verification">Verification / connection
        <select id="employer-board-verification" bind:value={employerBoardVerification}>
          <option value="all">All states</option>
          <option value="live">Verified with jobs</option>
          <option value="empty">Verified empty</option>
          <option value="unreachable">Verification failed</option>
          <option value="unverified">Not yet verified</option>
          <option value="configured">Already connected</option>
          <option value="not_configured">Not connected</option>
        </select>
      </label>
      <button class="secondary" type="submit" disabled={employerBoardSearchBusy}>{employerBoardSearchBusy ? 'Searching…' : 'Search boards'}</button>
    </form>
    {#if employerBoardNotice}<p class="error" role="alert">{employerBoardNotice}</p>{/if}
    {#if employerBoardSearchError}<p class="error" role="alert">{employerBoardSearchError}</p>{/if}
    <p class="fine-print" aria-live="polite">{employerBoardTotal.toLocaleString()} matching boards · Page {employerBoardPage} of {Math.max(1, employerBoardPageCount)}</p>
    {#if employerBoardResults.length}
      <div class="check-grid source-directory-results">
        {#each employerBoardResults as board (board.id)}
          {#if board.kind === 'career_page'}
            <div class="check-option employer-board-directory-entry">
              <span>
                <strong>{board.name}</strong>
                <small>Official career page · structured job-posting import where permitted</small>
                {#if board.configured}
                  <small>{board.permissionStatus === 'approved' ? 'Added · access approved; test and enable below' : 'Added · access review required (' + (board.permissionStatus ?? 'unreviewed') + ')'}</small>
                  {#if board.sourceId}<a href={'#source-' + board.sourceId}>Manage import source</a>{/if}
                {:else}
                  <small>Not connected · source review and test required before importing</small>
                {/if}
                <a href={board.careersUrl} target="_blank" rel="noopener noreferrer">Open {board.name} careers</a>
              </span>
              {#if !board.configured}
                <button class="secondary employer-board-review-action" type="button" disabled={employerBoardBusy === board.id || employerBoardSearchBusy} onclick={() => setEmployerBoardEnabled(board.id, true)}>{employerBoardBusy === board.id ? 'Adding…' : 'Add for import review'}</button>
              {/if}
            </div>
          {:else}
            <label class="check-option">
              <input type="checkbox" checked={board.enabled} disabled={employerBoardBusy === board.id || employerBoardSearchBusy} onchange={(event) => setEmployerBoardEnabled(board.id, event.currentTarget.checked)} />
              <span>
                <strong>{board.name}</strong>
                <small>{employerBoardProviderLabel(board.kind)} · {board.verificationStatus === 'live' ? (board.openJobs ?? 0).toLocaleString() + ' jobs in latest verification' : board.verificationStatus === 'empty' ? 'No jobs in latest verification' : board.verificationStatus === 'unreachable' ? 'Latest verification failed' : board.status === 'empty' ? 'No postings in source snapshot' : board.status === 'curated' ? 'Curated board' : (board.openJobs ?? 0).toLocaleString() + ' postings in source snapshot'} · Board: {board.identifier}</small>
                <small>{board.nameFromSlug ? 'Name inferred from board identifier' : 'Employer name from directory'} · {board.verificationStatus ? 'Latest verification: ' + board.verificationStatus : board.lastVerifiedAt ? 'Snapshot verified ' + board.lastVerifiedAt : 'Not yet verified by Maxer'}</small>
                {#if board.verificationError}<small class="error">Latest check: {board.verificationError}</small>{/if}
              </span>
            </label>
          {/if}
        {/each}
      </div>
    {:else}
      <p class="fine-print">No employer boards match this search.</p>
    {/if}
    <div class="job-actions source-directory-pagination">
      <button class="secondary" type="button" disabled={employerBoardSearchBusy || employerBoardPage <= 1} onclick={() => changeEmployerBoardPage(employerBoardPage - 1)}>Previous</button>
      <button class="secondary" type="button" disabled={employerBoardSearchBusy || employerBoardPage >= employerBoardPageCount} onclick={() => changeEmployerBoardPage(employerBoardPage + 1)}>Next</button>
    </div>
    <details class="source-directory-notes">
      <summary>Directory coverage, verification and usage notes <span class="source-disclosure-chevron" aria-hidden="true"><Icon name="expand_more" size={18} /></span></summary>
      <p class="fine-print">Directory snapshot: {data.employerBoardDirectoryAsOf}. The catalog contains all live and empty boards in the <a href={data.employerBoardSourceUrl} target="_blank" rel="noopener noreferrer">Open ATS Feed</a> snapshot; 80 unverified Lever candidates are excluded. Workday entries use employer-specific public job endpoints. Company names for Greenhouse, Lever, and Ashby are attributed to <a href={data.employerBoardNamesUrl} target="_blank" rel="noopener noreferrer">LastRound AI's ATS directory</a> and its <a href={data.employerBoardAttributionUrl} target="_blank" rel="noopener noreferrer">salary transparency study</a>, reused under the <a href={data.employerBoardLicenseUrl} target="_blank" rel="noopener noreferrer">CC BY 4.0 license</a>. Where no company name was provided for Breezy, Recruitee, Teamtailor, or an unmatched board, the label is derived from its board identifier. Snapshot availability can change.</p>
      <p class="fine-print">Importable ATS boards connect their public job-postings endpoints. Official career pages can be added for permission-reviewed extraction of structured JobPosting data; many portals do not publish this data or may restrict collection. They must be tested, explicitly approved, enabled, and searched manually. These job-feed permissions do not authorize application automation.</p>
    </details>

  </section>

  <div class="source-results-column" id="your-sources">
    <div class="source-results-heading source-results-toolbar">
      <div><p class="eyebrow">CONNECTED SOURCES</p><h2>Your sources</h2><p class="fine-print">{data.sourceTotal.toLocaleString()} matching · {data.sourceConfiguredTotal.toLocaleString()} configured sources</p></div>
      <form class="source-list-filters source-connected-filters" method="GET">
        <label for="source-search">Find a source<input id="source-search" name="q" value={data.sourceQuery} placeholder="Search name or type…" /></label>
        <label for="source-status-filter">Status
          <select id="source-status-filter" name="status" value={data.sourceStatus}><option value="all">All sources</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option></select>
        </label>
        <label for="source-page-size">Per page
          <select id="source-page-size" name="pageSize" value={data.sourcePageSize}><option value="10">10</option><option value="20">20</option><option value="50">50</option></select>
        </label>
        <button class="secondary" type="submit">Apply</button>
      </form>
    </div>
    <details class="source-bulk-controls">
      <summary>Bulk source actions <span>Applies to connected sources and feeds only</span><span class="source-disclosure-chevron" aria-hidden="true"><Icon name="expand_more" size={18} /></span></summary>
      <div class="bulk-source-actions">
      <button class="secondary" type="button" onclick={() => setAllSourcesEnabled(true)} disabled={bulkSaving || data.sourceEnabledTotal === data.sourceConfiguredTotal && data.customFeeds.every((feed) => feed.enabled)}>{bulkSaving ? 'Updating…' : 'Enable all added sources'}</button>
      <button class="secondary" type="button" onclick={() => setAllSourcesEnabled(false)} disabled={bulkSaving || data.sourceEnabledTotal === 0 && data.customFeeds.every((feed) => !feed.enabled)}>{bulkSaving ? 'Updating…' : 'Disable all added sources'}</button>
      </div>
      <p class="fine-print">These actions affect sources and feeds already added to your workspace, not the unconfigured employer directory.</p>
    </details>
    {#if bulkNotice}<p class="fine-print" role="status">{bulkNotice}</p>{/if}
  <section class="panel source-review-queue">
    <div class="section-heading">
      <div>
        <h2>Batch source-policy review</h2>
        <p class="fine-print">Review up to 25 tenant-specific sources at once. Every source requires its own HTTPS evidence URL and your explicit confirmation. Discovery alone is not permission.</p>
      </div>
    </div>
    {#if bulkPolicyCandidates.length}
      <form class="compact-form" onsubmit={(event) => { event.preventDefault(); approveSelectedSourcePolicies(); }}>
        <fieldset class="compact-form">
          <legend>Sources awaiting approval ({bulkPolicyCandidates.length})</legend>
          {#each bulkPolicyCandidates as source}
            <label class="check-option">
              <input type="checkbox" bind:group={selectedBulkPolicySourceIds} value={source.id} />
              <span><strong>{source.displayName}</strong><small>{source.kind} · {source.identifier} · {source.status}</small></span>
            </label>
            {#if selectedBulkPolicySourceIds.includes(source.id)}
              <label for={'bulk-policy-evidence-' + source.id}>Permission evidence for {source.displayName}
                <input id={'bulk-policy-evidence-' + source.id} type="url" bind:value={bulkPolicyEvidence[source.id]} placeholder="https://employer.example/terms-or-authorization" required />
              </label>
            {/if}
          {/each}
        </fieldset>
        <label for="bulk-policy-basis">Permission basis</label>
        <select id="bulk-policy-basis" bind:value={bulkPolicyBasis}>
          <option value="written_authorization">Written employer authorization</option>
          <option value="partner_agreement">Partner agreement</option>
          <option value="terms_of_service">Terms of service</option>
          <option value="api_documentation">Official API documentation</option>
        </select>
        <label for="bulk-policy-expiry">Approval duration (days)</label>
        <input id="bulk-policy-expiry" type="number" min="1" max="730" bind:value={bulkPolicyApprovalDays} />
        <button class="secondary" type="submit" disabled={bulkPolicyBusy || selectedBulkPolicySourceIds.length === 0}>{bulkPolicyBusy ? 'Reviewing…' : 'Approve selected job-feed permissions'}</button>
        <p class="fine-print">Only supported job discovery, detail retrieval, storage, and display capabilities are granted. Application submission and form automation remain separate.</p>
      </form>
    {:else}
      <p class="fine-print">No configured sources are awaiting access-policy approval.</p>
    {/if}
    {#if bulkPolicyNotice}<p class="fine-print" role="status" aria-live="polite">{bulkPolicyNotice}</p>{/if}
  </section>


  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if publicSearchNotice}<p class="error" role="alert">{publicSearchNotice}</p>{/if}
  {#if policyNotice}<p class="error" role="alert">{policyNotice}</p>{/if}
  {#if data.sourceTotal > 0}
    <div class="source-card-grid">
      {#each data.sources as source (source.id)}
        {@const draft = policyDrafts[source.id]}
        <article class="job-card source-card" id={'source-' + source.id}>
          <div class="source-card-heading">
            <div>
              <span class="status-dot source-card-status" class:status-on={source.enabled}>{source.enabled ? 'Enabled' : 'Disabled'}</span>
              <h3>{source.displayName}</h3>
              <p>{source.kind} · {source.identifier}</p>
              <small>{source.lastSuccessAt ? 'Last successful retrieval: ' + new Date(source.lastSuccessAt).toLocaleString() : 'Not searched yet'}</small>
              {#if source.lastErrorAt}<small class="error">Most recent failure: {source.lastErrorCode ?? 'Unknown error'}</small>{/if}
              <details class="source-ingestion-details">
                <summary>Ingestion activity · Last {source.ingestionStats.periodDays} days <span class="source-disclosure-chevron" aria-hidden="true"><Icon name="expand_more" size={18} /></span></summary>
                <div class="source-ingestion-funnel">
                <small>{source.ingestionStats.fetchAttempts} attempts · {source.ingestionStats.successfulFetches} successful · {source.ingestionStats.failedFetches} failed</small>
                <small>{source.ingestionStats.jobsDiscovered.toLocaleString()} discovered · {source.ingestionStats.jobsFetched.toLocaleString()} fetched · {source.ingestionStats.jobsParsed.toLocaleString()} parsed · {source.ingestionStats.jobsInserted.toLocaleString()} inserted · {source.ingestionStats.jobsMerged.toLocaleString()} merged</small>
                <small>{source.ingestionStats.rejectedJobs.toLocaleString()} rejected · {source.ingestionStats.jobsExcluded.toLocaleString()} excluded · {source.ingestionStats.jobsShown.toLocaleString()} currently visible</small>
                {#if source.ingestionStats.exclusionReasons.length}
                  <small>Exclusions: {source.ingestionStats.exclusionReasons.slice(0, 3).map((item) => item.reason + ' (' + item.count + ')').join(' · ')}</small>
                {/if}
                </div>
              </details>
            </div>
            <div class="job-actions source-card-actions">
              {#if source.kind === 'public_page'}
                <button class="secondary" type="button" disabled={testingPublicPageId === source.id} onclick={() => testPublicPage(source.id)}>{testingPublicPageId === source.id ? 'Testing…' : 'Test & preview'}</button>
                {#if source.enabled}
                  <button class="primary" type="button" disabled={publicSearchBusyId === source.id} onclick={() => searchPublicPage(source.id)}>{publicSearchBusyId === source.id ? 'Searching…' : 'Search this source'}</button>
                {/if}
              {/if}
              <button class="secondary" type="button" onclick={() => policyDialogSourceId = source.id}>Edit source permissions</button>
              <button type="button" class="secondary" disabled={savingId === source.id} onclick={() => setEnabled(source.id, !source.enabled)}>{source.enabled ? 'Disable' : 'Enable'}</button>
            </div>
          </div>
          {#if source.kind === 'public_page'}
            {@const test = publicPageTestResults[source.id]}
            {#if test}
              <div class="source-feed-preview">
                <strong>{test.count} structured job postings · {test.pagesFetched} pages checked</strong>
                {#if test.requestLimitReached}<small>Stopped at this source's per-minute request limit.</small>{/if}
                {#if test.pageLimitReached}<small>Stopped at this source's approved page limit.</small>{/if}
                {#if test.timeLimitReached}<small>Stopped at the 60-second collection time limit.</small>{/if}
                {#each test.preview as item}
                  <div>
                    <strong>{item.title}</strong>
                    <small>{item.employerName} · {item.locationText ?? 'Location not disclosed'} · {item.employmentType ?? 'Type not listed'}</small>
                    {#if item.sourceUrl}<a class="text-link" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Open posting</a>{/if}
                  </div>
                {/each}
              </div>
            {/if}
          {/if}
          <Dialog open={policyDialogSourceId === source.id} title={'Source permissions · ' + source.displayName} description="Choose whether this source inherits global permission defaults or uses source-specific settings." onclose={() => policyDialogSourceId = ''}>
            {#if source.accessPolicy && draft && source.requiresAccessReview}
              <div class="source-policy-dialog">
                <h3>Access policy · {source.accessPolicy.status}</h3>
              <p class="fine-print">{source.accessPolicy.accessType} · {source.accessPolicy.host}. Global defaults preselect operations, but this source still requires its own approval, permission basis, and HTTPS evidence before access is allowed.</p>
              <div class="source-board-permissions">
                            <form class="compact-form" onsubmit={(event) => saveAccessPolicy(source.id, event)} oninput={(event) => invalidatePolicyConfirmation(source.id, event)} onchange={(event) => invalidatePolicyConfirmation(source.id, event)}>
                <label for={'policy-status-' + source.id}>Review status</label>
                <select id={'policy-status-' + source.id} bind:value={draft.status}>
                  <option value="unreviewed">Unreviewed</option>
                  <option value="approved">Approved</option>
                  <option value="restricted">Restricted</option>
                  <option value="revoked">Revoked</option>
                  <option value="expired">Expired</option>
                </select>
                <label for={'policy-expiry-' + source.id}>Approval expiration date</label>
                <input id={'policy-expiry-' + source.id} type="date" min={new Date().toISOString().slice(0, 10)} bind:value={draft.approvalExpiryDate} />
                <p class="fine-print">Approvals default to 90 days when blank. Expiration can be no more than two years away.</p>
                <label for={'policy-evidence-' + source.id}>Permission documentation URL</label>
                <input id={'policy-evidence-' + source.id} type="url" bind:value={draft.evidenceUrl} placeholder="https://…" />
                <label for={'policy-terms-' + source.id}>Terms / permission URL</label>
                <input id={'policy-terms-' + source.id} type="url" bind:value={draft.termsUrl} placeholder="https://…" />
                <label for={'policy-attribution-' + source.id}>Required attribution</label>
                <input id={'policy-attribution-' + source.id} bind:value={draft.attributionText} maxlength="1000" />
                <label for={'policy-retention-' + source.id}>Maximum retention (days; blank if not specified)</label>
                <input id={'policy-retention-' + source.id} type="number" min="1" max="3650" bind:value={draft.retentionDays} />
                <label for={'policy-rate-' + source.id}>Request budget per minute</label>
                <input id={'policy-rate-' + source.id} type="number" min="1" max="120" bind:value={draft.requestsPerMinute} required />
                <label for={'policy-pages-' + source.id}>Maximum pages per fetch</label>
                <input id={'policy-pages-' + source.id} type="number" min="1" max="100" bind:value={draft.maxPages} required />
                <h4>Operation permissions</h4>
                {#each draft.capabilities as capability}
                  <div class="compact-form">
                    <label class="check-option"><input type="checkbox" bind:checked={capability.usesDefault} /> Use global default · {capability.capability}</label>
                    {#if capability.usesDefault}
                      <p class="fine-print">Global default: {data.sourceAccessDefaults[capability.capability] ? 'Allowed' : 'Denied'}. Source approval and evidence still apply.</p>
                    {:else}
                      <label class="check-option"><input type="checkbox" bind:checked={capability.allowed} /> Allow this operation for this source</label>
                    {/if}
                    <label for={'policy-permission-' + source.id + '-' + capability.capability}>Permission basis</label>
                    <select id={'policy-permission-' + source.id + '-' + capability.capability} bind:value={capability.permissionBasis}>
                      <option value={null}>Not granted</option>
                      <option value="api_documentation">API documentation</option>
                      <option value="terms_of_service">Terms of service</option>
                      <option value="partner_agreement">Partner agreement</option>
                      <option value="written_authorization">Written authorization</option>
                    </select>
                    <label for={'policy-capability-evidence-' + source.id + '-' + capability.capability}>Operation-specific evidence URL (optional)</label>
                    <input id={'policy-capability-evidence-' + source.id + '-' + capability.capability} type="url" bind:value={capability.evidenceUrl} placeholder="Uses policy evidence URL when blank" />
                  </div>
                {/each}
                <label for={'policy-notes-' + source.id}>Review notes</label>
                <textarea id={'policy-notes-' + source.id} rows="3" bind:value={draft.reviewNotes} maxlength="4000"></textarea>
                <label class="check-option" data-policy-confirmation><input type="checkbox" bind:group={confirmedPolicySourceIds} value={source.id} /> I reviewed the source evidence and confirm the selected operations are authorized.</label>
                <button class="secondary" type="submit" disabled={policySavingId === source.id || !confirmedPolicySourceIds.includes(source.id)}>{policySavingId === source.id ? 'Saving…' : 'Save access policy'}</button>
                <p class="fine-print">Approval requires HTTPS evidence and a permission basis for every granted operation. Restricted or revoked policies disable all grants. Application-form permissions are separate from job-feed permissions.</p>
              </form>
              </div>
              </div>
            {:else if source.accessPolicy && draft}
              <div class="source-policy-dialog">
                <h3>Source permission defaults</h3>
                <p class="fine-print">This adapter does not require a separate access-policy review. Operations inherit global defaults unless you create a source-specific override. These settings do not grant consent to submit an application.</p>
                <form class="compact-form" onsubmit={(event) => saveSourcePermissions(source.id, event)}>
                  {#each draft.capabilities as capability}
                    <div class="compact-form">
                      <label class="check-option"><input type="checkbox" bind:checked={capability.usesDefault} /> Use global default · {capability.capability}</label>
                      {#if capability.usesDefault}
                        <p class="fine-print">Current global default: {data.sourceAccessDefaults[capability.capability] ? 'Allowed' : 'Denied'}.</p>
                      {:else}
                        <label class="check-option"><input type="checkbox" bind:checked={capability.allowed} /> Allow this operation for this source</label>
                      {/if}
                    </div>
                  {/each}
                  <button class="secondary" type="submit" disabled={policySavingId === source.id}>{policySavingId === source.id ? 'Saving…' : 'Save source overrides'}</button>
                </form>
              </div>
            {:else}
              <p class="fine-print">No source permission policy is available for this adapter.</p>
            {/if}
              <section class="source-history" aria-label={'Health history for ' + source.displayName}>
            <div class="section-heading"><h4>Health history</h4><span class="fine-print">Newest first</span></div>
            {#if getHistory(source.id).events.length}
              <ol class="health-events">
                {#each getHistory(source.id).events as event (event.id)}
                  <li class:health-failure={event.status === 'failure'}>
                    <div class="health-event-heading">
                      <strong>{event.status === 'success' ? 'Successful fetch' : 'Failed fetch'}</strong>
                      <time datetime={event.completedAt}>{new Date(event.completedAt).toLocaleString()}</time>
                    </div>
                    <p>{event.jobsDiscovered} discovered · {event.jobsFetched} fetched · {event.jobsParsed} parsed · {event.jobsStored} inserted · {event.jobsDeduplicated} merged · {event.jobsExcluded} excluded · {formatDuration(event.durationMs)}</p>
                    {#if event.rejectedJobs > 0}<small>{event.rejectedJobs} malformed records rejected.</small>{/if}
                    {#if event.exclusionReasons.length}
                      <small>{event.exclusionReasons.slice(0, 3).map((item) => item.reason + ' (' + item.count + ')').join(' · ')}</small>
                    {/if}
                    {#if event.errorMessage}<small class="error">{event.errorCode}: {event.errorMessage}</small>{/if}
                  </li>
                {/each}
              </ol>
            {:else}
              <p class="fine-print">No search attempts have been recorded for this board yet.</p>
            {/if}
            {#if getHistory(source.id).error}<p class="error" role="alert">{getHistory(source.id).error}</p>{/if}
            {#if getHistory(source.id).hasMore}
              <button type="button" class="secondary history-more" disabled={getHistory(source.id).loading} onclick={() => loadMoreHistory(source.id)}>{getHistory(source.id).loading ? 'Loading…' : 'Load older attempts'}</button>
            {/if}
              </section>
          </Dialog>
        </article>
      {/each}
    </div>
    <nav class="source-pagination job-actions" aria-label="Configured source pages" aria-live="polite">
      <span class="fine-print">Showing {((data.sourcePage - 1) * data.sourcePageSize + 1).toLocaleString()}–{Math.min(data.sourcePage * data.sourcePageSize, data.sourceTotal).toLocaleString()} of {data.sourceTotal.toLocaleString()}</span>
      <div class="job-actions">
        <button class="secondary" type="button" disabled={data.sourcePage <= 1} onclick={() => goto(sourcePageUrl(data.sourcePage - 1))}>Previous</button>
        <span class="fine-print">Page {data.sourcePage} of {data.sourcePageCount}</span>
        <button class="secondary" type="button" disabled={data.sourcePage >= data.sourcePageCount} onclick={() => goto(sourcePageUrl(data.sourcePage + 1))}>Next</button>
      </div>
    </nav>
  {:else}
    <div class="empty-state"><h2>{data.sourceConfiguredTotal ? 'No sources match' : 'No sources configured'}</h2><p>{data.sourceConfiguredTotal ? 'Try another source name or status filter.' : 'Add an employer board from the tools panel.'}</p></div>
  {/if}
  </div>

  <section class="source-setup-section" id="source-setup" aria-labelledby="source-setup-title">
    <div class="source-section-heading">
      <div><p class="eyebrow">03 · EXPAND COVERAGE</p><h2 id="source-setup-title">More ways to connect</h2><p>Use a documented ATS connector, a manually saved employer link, or an authorized job feed. Advanced collection options stay separate from ordinary source activation.</p></div>
    </div>
    <div class="source-setup-grid">
      <DisclosureSection id="sources-add-ats" title="Connect a supported ATS" summary="Add an employer board through a documented public job-postings API" tier="more">
      <section class="panel">
          <div class="section-heading">
            <div>
              <h2>Add another public ATS</h2>
              <p class="fine-print">Connect company boards through their documented public job-postings APIs. This fetches published listings and does not automate applications.</p>
            </div>
          </div>
          <form class="compact-form" onsubmit={importPosting}>
            <label for="import-posting-url">Job posting URL</label>
            <input id="import-posting-url" type="url" bind:value={importPostingUrl} maxlength="2048" required placeholder="https://careers.example.com/jobs/123" />
            <label for="import-posting-employer">Employer fallback <span class="fine-print">(optional)</span></label>
            <input id="import-posting-employer" bind:value={importPostingEmployer} maxlength="200" placeholder="Company name" />
            <p class="fine-print">Imports one public job page when it publishes Schema.org JobPosting data. Maxer checks robots.txt, verifies the public host, refuses redirects and access challenges, and does not crawl the employer site. Sites that restrict automated collection are not fetched.</p>
            <button class="secondary" type="submit" disabled={importPostingBusy || !importPostingUrl.trim()}>{importPostingBusy ? 'Importing…' : 'Import this job posting'}</button>
          </form>
          {#if importPostingNotice}<p class="error" role="alert">{importPostingNotice}</p>{/if}
          <form class="compact-form" onsubmit={addAtsUrl}>
            <label for="ats-url-name">Employer name</label>
            <input id="ats-url-name" bind:value={atsUrlName} maxlength="100" required placeholder="Company name" />
            <label for="ats-url">Job or employer careers URL</label>
            <input id="ats-url" type="url" bind:value={atsUrl} maxlength="2048" required placeholder="https://jobs.lever.co/company/…" />
            <p class="fine-print">Paste a supported ATS job link or employer board URL. Maxer detects the provider and adds its board disabled for review. This does not import or apply to the individual posting.</p>
            <button class="secondary" type="submit" disabled={atsUrlBusy || !atsUrlName.trim() || !atsUrl.trim()}>{atsUrlBusy ? 'Detecting…' : 'Detect and add employer board'}</button>
          </form>
          {#if atsUrlNotice}<p class="error" role="alert">{atsUrlNotice}</p>{/if}
          <form class="compact-form" onsubmit={addAtsSource}>
            <label for="ats-provider">Provider
              <select id="ats-provider" bind:value={atsKind}>
                <option value="ashby">Ashby</option>
                <option value="smartrecruiters">SmartRecruiters</option>
                <option value="workday">Workday</option>
                <option value="workable">Workable</option>
                <option value="personio">Personio</option>
                <option value="bamboohr">BambooHR</option>
                <option value="jazzhr">JazzHR</option>
                <option value="rippling">Rippling</option>
                <option value="paylocity">Paylocity</option>
                <option value="ukg">UKG Pro Recruiting</option>
                <option value="oracle_recruiting">Oracle Recruiting</option>
                <option value="successfactors">SAP SuccessFactors</option>
                <option value="icims">iCIMS</option>
                <option value="neogov">NEOGOV / GovernmentJobs</option>
              </select>
            </label>
            <label for="ats-name">Employer / board display name
              <input id="ats-name" bind:value={atsName} maxlength="100" required placeholder="Company name" />
            </label>
            <label for="ats-identifier">{atsUrlKinds.has(atsKind) ? 'Employer board HTTPS URL' : atsKind === 'ashby' ? 'Ashby job board name' : atsKind === 'smartrecruiters' ? 'SmartRecruiters company identifier' : atsKind === 'workable' ? 'Workable account slug' : atsKind === 'personio' ? 'Personio account slug' : 'Workday host and site'}
              <input id="ats-identifier" bind:value={atsIdentifier} maxlength="2048" required placeholder={atsUrlKinds.has(atsKind) ? (atsKind === 'bamboohr' ? 'https://company.bamboohr.com/careers/list' : atsKind === 'jazzhr' ? 'https://company.applytojob.com/apply' : atsKind === 'rippling' ? 'https://ats.rippling.com/company/jobs' : atsKind === 'paylocity' ? 'https://recruiting.paylocity.com/recruiting/jobs/All/{guid}' : atsKind === 'ukg' ? 'https://recruiting.ultipro.com/Company/JobBoard/{id}/Opportunity' : atsKind === 'oracle_recruiting' ? 'https://company.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/jobs' : atsKind === 'successfactors' ? 'https://career4.successfactors.com/career?company=company' : atsKind === 'icims' ? 'https://company.icims.com/jobs/search' : 'https://www.governmentjobs.com/careers/agency') : atsKind === 'ashby' ? 'company-name' : atsKind === 'smartrecruiters' ? 'company-name' : atsKind === 'workday' ? 'company.wd5.myworkdayjobs.com/Site' : 'company-slug'} />
            </label>
            <p class="fine-print">{atsUrlKinds.has(atsKind) ? 'Paste the exact public employer board URL. Maxer detects the tenant and adds it disabled; source permissions, terms, robots.txt and request limits must be reviewed before enabling collection.' : atsKind === 'ashby' ? 'Enter the board name after jobs.ashbyhq.com/.' : atsKind === 'smartrecruiters' ? 'Enter the company identifier after careers.smartrecruiters.com/.' : atsKind === 'workday' ? 'Enter the exact tenant host and case-sensitive site from the employer Workday URL.' : atsKind === 'workable' ? 'Enter the account name from apply.workable.com/{account}/. Public job descriptions are included when available.' : 'Enter the account name from {account}.jobs.personio.de. The employer must have enabled its public XML job feed.'}</p>
            <button class="secondary" type="submit" disabled={atsBusy || !atsName.trim() || !atsIdentifier.trim()}>{atsBusy ? 'Adding…' : 'Add public ATS source'}</button>
          </form>
          {#if atsNotice}<p class="error" role="alert">{atsNotice}</p>{/if}
        </section>
      </DisclosureSection>
      <DisclosureSection id="sources-add-remotive" title="Connect a remote job feed" summary="Add a public remote-job feed with provider attribution and a conservative refresh schedule" tier="more">
        <section class="panel">
          <div class="section-heading">
            <div>
              <h2>Remotive remote jobs</h2>
              <p class="fine-print">Remotive publishes a public API for displaying remote listings. Results are delayed by approximately 24 hours. Maxer keeps each Remotive listing link and source attribution, caches the feed for six hours, excludes it from plugins and multi-node federation, and does not syndicate its postings to any third-party job board.</p>
            </div>
          </div>
          <form class="compact-form" onsubmit={addRemotiveSource}>
            <label for="remotive-source-name">Source display name</label>
            <input id="remotive-source-name" bind:value={remotiveName} maxlength="100" required />
            <p class="fine-print">One shared remote feed, with no API key required. The original Remotive listing remains the source and application link.</p>
            <button class="secondary" type="submit" disabled={remotiveBusy || !remotiveName.trim()}>{remotiveBusy ? 'Adding…' : 'Add Remotive feed'}</button>
          </form>
          {#if remotiveNotice}<p class="fine-print" role="status">{remotiveNotice}</p>{/if}
        </section>
      </DisclosureSection>
        <DisclosureSection id="sources-custom-boards" title="Custom employer boards" summary="Manage employer boards you added manually" tier="more">
      <section class="panel">
          <div class="section-heading"><div><h2>Your custom boards</h2><p class="fine-print">Add company career pages, recruiting portals, niche boards, or any other public HTTPS destination.</p></div></div>
          <form class="compact-form" onsubmit={addBoard}>
            <label for="custom-board-name">Board name</label>
            <input id="custom-board-name" bind:value={boardName} maxlength="120" required placeholder="Company careers, local trade jobs, university portal…" />
            <label for="custom-board-url">Board URL</label>
            <input id="custom-board-url" type="url" bind:value={boardUrl} maxlength="2048" required placeholder="https://careers.example.com/jobs" />
            <button class="secondary" type="submit" disabled={boardBusy}>{boardBusy ? 'Saving…' : 'Add custom board'}</button>
          </form>
          {#if boardNotice}<p class="error" role="alert">{boardNotice}</p>{/if}
          {#if data.customBoards.length}
            <div class="job-list">
              {#each data.customBoards as board}
                <article class="job-card">
                  <div class="source-card-heading">
                    <div>
                      <h3>{board.displayName}</h3>
                      <p>{board.platformName} · {board.enabled ? 'Available' : 'Disabled'}</p>
                      <a class="text-link" href={board.url} target="_blank" rel="noopener noreferrer">Open board</a>
                    </div>
                    <div class="job-actions">
                      <button class="secondary" type="button" disabled={boardBusy} onclick={() => setBoardEnabled(board.id, !board.enabled)}>{board.enabled ? 'Disable' : 'Enable'}</button>
                      <DisclosureSection id={'custom-board-remove-' + board.id} title="Advanced" summary="Remove this employer board" tier="advanced" description="Removing the board disconnects future searches from this source. Jobs already collected in Maxer remain available.">
                        <button class="quiet-button" type="button" disabled={boardBusy} onclick={() => requestDelete('board', board.id, board.displayName)}>Remove</button>
                      </DisclosureSection>
                    </div>
                  </div>
                </article>
              {/each}
            </div>
          {:else}
            <p class="fine-print">No custom boards saved yet.</p>
          {/if}
        </section>
      </DisclosureSection>
        <DisclosureSection id="sources-custom-feeds" title="Advanced feed setup" summary="Configure RSS, Atom, or JSON job feeds" tier="advanced" description="External feed access is subject to source terms, request budgets, and permission evidence. Stop if a source blocks or restricts access.">
      <section class="panel">
          <div class="section-heading">
            <div>
              <h2>Custom job feeds</h2>
              <p class="fine-print">Connect public RSS, Atom, or JSON Feed endpoints. New feeds are saved disabled and are only searched after you enable them.</p>
            </div>
          </div>
          <form class="compact-form" onsubmit={addFeed}>
            <label for="custom-feed-name">Feed name</label>
            <input id="custom-feed-name" bind:value={feedName} maxlength="120" required placeholder="Company job feed" />
            <label for="custom-feed-url">Feed URL</label>
            <input id="custom-feed-url" type="url" bind:value={feedUrl} maxlength="2048" required placeholder="https://example.com/jobs/feed.xml" />
            <label for="custom-feed-format">Feed format</label>
            <select id="custom-feed-format" bind:value={feedFormat}>
              <option value="auto">Detect automatically</option>
              <option value="rss">RSS</option>
              <option value="atom">Atom</option>
              <option value="json">JSON Feed</option>
            </select>
            <div class="job-actions">
              <button class="secondary" type="button" onclick={testNewFeed} disabled={feedBusy || !feedUrl.trim()}>{feedBusy ? 'Testing…' : 'Test connection and preview'}</button>
            </div>
            {#if feedTested && feedTested.feedUrl === feedUrl}
              <div class="notice" role="status">
                Detected {feedTested.detectedFormat.toUpperCase()} · {feedTested.count} jobs found
                {#each feedTested.preview as item}
                  <div class="source-feed-preview">
                    <strong>{item.title}</strong>
                    <small>{item.employerName} · {item.locationText ?? 'Location not disclosed'}</small>
                    {#if item.sourceUrl}<a class="text-link" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Open sample posting</a>{/if}
                  </div>
                {/each}
              </div>
            {/if}
            <label for="custom-feed-terms">Terms, API documentation, or permission evidence URL</label>
            <input id="custom-feed-terms" type="url" bind:value={feedTermsUrl} maxlength="2048" required placeholder="https://example.com/terms" />
            <label for="custom-feed-permission">Permission basis</label>
            <select id="custom-feed-permission" bind:value={feedPermissionBasis}>
              <option value="terms_of_service">Terms of service</option>
              <option value="api_documentation">API documentation</option>
              <option value="partner_agreement">Partner agreement</option>
              <option value="written_authorization">Written authorization</option>
            </select>
            <label class="check-option"><input type="checkbox" bind:checked={feedAccessConfirmed} /> I reviewed the cited terms and confirm I am authorized to use this feed for job discovery.</label>
            <button class="primary" type="submit" disabled={feedBusy || !feedTested || feedTested.feedUrl !== feedUrl || !feedAccessConfirmed}>{feedBusy ? 'Saving…' : 'Save feed disabled'}</button>
          </form>
          {#if feedNotice}<p class:error={feedNotice.toLowerCase().includes('fail') || feedNotice.toLowerCase().includes('unable') || feedNotice.toLowerCase().includes('could not')} class="notice" role="status">{feedNotice}</p>{/if}
          {#if data.customFeeds.length}
            <div class="job-list">
              {#each data.customFeeds as feed}
                <article class="job-card source-card">
                  <div class="source-card-heading">
                    <div>
                      <h3>{feed.displayName}</h3>
                      <p>{feed.feedFormat.toUpperCase()} · {feed.enabled ? 'Enabled for search' : 'Disabled'} · {feed.lastJobCount} last checked</p>
                      <small>{feed.feedUrl}</small>
                      <small>{feed.lastCheckedAt ? 'Last checked ' + new Date(feed.lastCheckedAt).toLocaleString() : 'Not tested yet'}</small>
                      {#if feed.lastError}<small class="error">{feed.lastError}</small>{/if}
                      <small>Permission basis: {feed.permissionBasis.replaceAll('_', ' ')} · Access confirmed</small>
                    </div>
                    <div class="job-actions">
                      <button class="secondary" type="button" disabled={feedBusy || previewingFeedId === feed.id} onclick={() => previewSavedFeed(feed.id)}>{previewingFeedId === feed.id ? 'Testing…' : 'Preview'}</button>
                      <button class="secondary" type="button" disabled={feedBusy} onclick={() => setFeedEnabled(feed.id, !feed.enabled)}>{feed.enabled ? 'Disable' : 'Enable'}</button>
                      <button class="quiet-button" type="button" disabled={feedBusy} onclick={() => requestDelete('feed', feed.id, feed.displayName)}>Remove</button>
                    </div>
                  </div>
                  <details class="source-permission-details">
                    <summary>Check history ({feedHistories[feed.id]?.events.length ?? 0} recent)</summary>
                    {#if (feedHistories[feed.id]?.events.length ?? 0) > 0}
                      {#each feedHistories[feed.id]?.events ?? [] as event}
                        <div>
                          <p class="fine-print"><strong>{event.status === 'success' ? 'Successful check' : 'Failed check'}</strong> · {new Date(event.checkedAt).toLocaleString()} · {event.jobCount} jobs · {formatDuration(event.durationMs)}</p>
                          {#if event.detectedFormat}<small>Detected format: {event.detectedFormat.toUpperCase()}</small>{/if}
                          {#if event.errorMessage}<small class="error">{event.errorMessage}</small>{/if}
                        </div>
                      {/each}
                    {:else}
                      <p class="fine-print">No check history yet. Use Preview to test this feed.</p>
                    {/if}
                    {#if feedHistories[feed.id]?.error}<p class="error" role="alert">{feedHistories[feed.id]?.error}</p>{/if}
                    {#if feedHistories[feed.id]?.hasMore}
                      <button class="secondary" type="button" disabled={feedHistories[feed.id]?.loading} onclick={() => loadMoreFeedHistory(feed.id)}>{feedHistories[feed.id]?.loading ? 'Loading…' : 'Load older checks'}</button>
                    {/if}
                  </details>
                  <details class="source-permission-details">
                    <summary>Source permissions</summary>
                    <p class="fine-print">Each operation inherits the workspace default from Settings unless you set a custom choice for this feed. Feed terms and access confirmation remain required.</p>
                    <form class="compact-form" onsubmit={(event) => saveFeedPermissions(feed.id, event)}>
                      {#each feedPermissionDrafts[feed.id] ?? [] as permission}
                        <div class="compact-form">
                          <label class="check-option"><input type="checkbox" bind:checked={permission.usesDefault} /> Use global default · {permission.capability}</label>
                          {#if permission.usesDefault}
                            <p class="fine-print">Current default: {data.sourceAccessDefaults[permission.capability] ? 'Allowed' : 'Denied'}.</p>
                          {:else}
                            <label class="check-option"><input type="checkbox" bind:checked={permission.allowed} /> Allow this operation for this feed</label>
                          {/if}
                        </div>
                      {/each}
                      <button class="secondary" type="submit" disabled={feedPermissionSavingId === feed.id}>{feedPermissionSavingId === feed.id ? 'Saving…' : 'Save feed permissions'}</button>
                    </form>
                    {#if feedPermissionNotice}<p class="fine-print" role="status">{feedPermissionNotice}</p>{/if}
                  </details>
                  {#if savedFeedPreview?.id === feed.id}
                    <div class="source-feed-preview">
                      <strong>{savedFeedPreview.detectedFormat.toUpperCase()} · {savedFeedPreview.count} available jobs</strong>
                      {#each savedFeedPreview.preview as item}
                        <div>
                          <strong>{item.title}</strong>
                          <small>{item.employerName} · {item.locationText ?? 'Location not disclosed'}</small>
                          {#if item.sourceUrl}<a class="text-link" href={item.sourceUrl} target="_blank" rel="noopener noreferrer">Open posting</a>{/if}
                        </div>
                      {/each}
                    </div>
                  {/if}
                </article>
              {/each}
            </div>
          {:else}
            <p class="fine-print">No custom feeds configured.</p>
          {/if}
        </section>
      </DisclosureSection>
        <DisclosureSection id="sources-career-pages" title="Advanced collection" summary="Add and test a public career page" tier="advanced" description="A public page is not automatically authorized for collection. Review terms, robots directives, attribution, retention, and request limits first.">
      <section class="panel">
          <div class="section-heading">
            <div>
              <h2>Public career-page collection</h2>
              <p class="fine-print">Add an unauthenticated employer career page. Maxer discovers only same-site career and job URLs, checks robots.txt, prefers structured JobPosting data, and applies the approved page and request budgets.</p>
            </div>
          </div>
          <form class="compact-form" onsubmit={addPublicPage}>
            <label for="public-page-name">Employer / source name</label>
            <input id="public-page-name" bind:value={publicPageName} maxlength="100" required placeholder="Example employer" />
            <label for="public-page-url">Public HTTPS career-page URL</label>
            <input id="public-page-url" type="url" bind:value={publicPageUrl} maxlength="2048" required placeholder="https://careers.example.com/jobs" />
            <button class="secondary" type="submit" disabled={publicPageBusy || !publicPageName.trim() || !publicPageUrl.trim()}>{publicPageBusy ? 'Saving…' : 'Add disabled career page'}</button>
          </form>
          <p class="fine-print">Adding a URL does not authorize collection. Open the source's access policy, record its terms/permission evidence, and explicitly grant discovery, detail fetch, storage, and display permissions. Preview must pass before enabling.</p>
          {#if publicPageNotice}<p class="error" role="alert">{publicPageNotice}</p>{/if}
        </section>
      </DisclosureSection>
        <DisclosureSection id="supported-platform-directory" title="Supported platform directory" summary="Browse common and specialist ATS connectors" tier="more">
          <p class="fine-print">Detection is informational. It does not imply an API integration or permission to automate that site. Manual access is available for all public HTTPS destinations.</p>
          <h3>Common platforms</h3>
          <div class="source-platform-grid">
            {#each APPLICATION_PLATFORM_CATALOG.filter((platform) => platform.group === 'common') as platform}
              <div><strong>{platform.label}</strong><small>{platform.category}</small></div>
            {/each}
          </div>
          <h3>Additional and specialist platforms</h3>
          <div class="source-platform-grid">
            {#each APPLICATION_PLATFORM_CATALOG.filter((platform) => platform.group === 'additional') as platform}
              <div><strong>{platform.label}</strong><small>{platform.category}</small></div>
            {/each}
          </div>
        </DisclosureSection>
        <DisclosureSection id="sources-board-identifier-guide" title="ATS identifier guide" summary="Find identifiers for supported public ATS boards" tier="more">
      <section class="panel">
          <h2>Find an employer board identifier</h2>
          <p>Use the employer's public career page and enter its board or site identifier on the dashboard. For every other provider, add the complete public URL under Your custom boards.</p>
          <h3>Greenhouse</h3>
          <p>For a hosted board URL such as <code>https://boards.greenhouse.io/acme</code>, enter <code>acme</code>. This final URL segment is the Greenhouse board token.</p>
          <p><a href="https://support.greenhouse.io/hc/en-us/articles/5888210160155-Find-your-job-board-URL" target="_blank" rel="noopener noreferrer">How to find a Greenhouse board URL</a> · <a href="https://docs.greenhouse.io/job-board" target="_blank" rel="noopener noreferrer">Greenhouse Job Board API</a></p>
          <h3>Lever</h3>
          <p>For a Lever career page such as <code>https://jobs.lever.co/acme</code>, enter <code>acme</code>. Lever uses a site name to namespace an employer's postings; it is often the company name without spaces.</p>
          <p><a href="https://github.com/lever/postings-api" target="_blank" rel="noopener noreferrer">Lever Postings API guide</a></p>
          <h3>Ashby and SmartRecruiters</h3>
          <p>Use the final board name in <code>jobs.ashbyhq.com/BoardName</code> or the company identifier in <code>careers.smartrecruiters.com/CompanyName</code>. Maxer fetches only published public postings from their official APIs.</p>
          <p><a href="https://developers.ashbyhq.com/docs/public-job-posting-api" target="_blank" rel="noopener noreferrer">Ashby public job postings API</a> · <a href="https://developers.smartrecruiters.com/docs/endpoints" target="_blank" rel="noopener noreferrer">SmartRecruiters Posting API</a></p>
          <p class="fine-print">Each API connector retrieves postings only for the configured employer board. Custom boards are saved as manual links and are not fetched, scraped, or included in automatic searches.</p>
          <a class="text-link" href="/">Go to dashboard to add a board</a>
        </section>
      </DisclosureSection>
    </div>
  </section>
  <Dialog bind:open={bulkConfirmationOpen} title={pendingBulkEnabled ? 'Enable all eligible sources?' : 'Disable all configured sources?'} description={pendingBulkEnabled ? 'This enables sources and feeds already added to your workspace. Sources requiring permission review, capability approval, or a successful test remain disabled.' : 'This stops new listings from all configured sources and feeds until you enable them again.'}>
    <p>{pendingBulkEnabled ? 'Only sources that already meet their permission and test requirements can be enabled. Directory entries are not automatically added.' : 'Existing jobs and applications are not removed. You can enable individual sources again later.'}</p>
    <div class="job-actions">
      <button class={pendingBulkEnabled ? 'primary' : 'danger-button'} type="button" onclick={confirmSetAllSourcesEnabled} disabled={bulkSaving}>
        {bulkSaving ? 'Applying…' : pendingBulkEnabled ? 'Enable eligible sources' : 'Disable all sources'}
      </button>
      <button class="secondary" type="button" onclick={() => { bulkConfirmationOpen = false; pendingBulkEnabled = null; }} disabled={bulkSaving}>Cancel</button>
    </div>
  </Dialog>
  <Dialog bind:open={deleteDialogOpen} title={'Remove ' + (pendingDelete?.kind === 'feed' ? 'job feed' : 'custom board') + '?'} description="This removes the source configuration from Maxer. Already collected job records will remain in your workspace.">
    {#if pendingDelete}
      <p>Remove <strong>{pendingDelete.name}</strong>?</p>
      <div class="job-actions">
        <button class="danger-button" type="button" onclick={confirmDelete} disabled={boardBusy || feedBusy}>Remove source</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingDelete = null; }}>Cancel</button>
      </div>
    {/if}
  </Dialog>
<style>
  .source-page.source-workspace { display:grid; gap:22px; width:min(1480px,calc(100% - 48px)); max-width:none; padding-top:clamp(22px,3vw,38px); }
  .source-workspace :global(.ui-page-header) { align-items:center; margin:0; padding:clamp(20px,3vw,30px); border:1px solid var(--mx-border); border-radius:20px; background:var(--mx-surface-muted); box-shadow:none; }
  .source-workspace :global(.ui-page-header h1) { font-size:clamp(30px,4vw,42px); letter-spacing:-.055em; }
  .source-workspace :global(.ui-page-description) { max-width:720px; font-size:13px; line-height:1.65; }
  .source-workspace :global(.ui-page-eyebrow) { margin-bottom:9px; }
  .source-workspace :global(.ui-page-actions) { flex:0 0 auto; }
  .source-summary { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:11px; margin:0; }
  .source-metric { position:relative; display:grid; align-content:space-between; gap:8px; min-width:0; min-height:118px; overflow:hidden; padding:16px 17px; border:1px solid var(--mx-border); border-radius:15px; background:var(--mx-surface); color:var(--mx-text); box-shadow:none; }
  .source-metric::before { position:absolute; inset:0 auto 0 0; width:3px; background:var(--mx-accent); content:""; opacity:.72; }
  .source-metric span { color:var(--mx-muted); font-size: 11px; font-weight:760; letter-spacing:.02em; }
  .source-metric strong { color:var(--mx-text); font-size:clamp(24px,2.5vw,31px); font-weight:830; letter-spacing:-.05em; line-height:1.05; font-variant-numeric:tabular-nums; }
  .source-metric small { color:var(--mx-muted); font-size: 11px; line-height:1.45; }
  .source-section-nav { position:sticky; top:76px; z-index:12; display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; min-width:0; padding:7px; border:1px solid var(--mx-border); border-radius:15px; background:var(--mx-surface); box-shadow:none; backdrop-filter:none; }
  .source-section-nav a { display:grid; grid-template-columns:26px minmax(0,1fr); align-items:center; gap:2px 9px; min-width:0; padding:9px 11px; border:1px solid transparent; border-radius:10px; color:var(--mx-text); text-decoration:none; transition:background var(--mx-motion-fast),border-color var(--mx-motion-fast),color var(--mx-motion-fast); }
  .source-section-nav a>span { grid-row:span 2; display:grid; place-items:center; width:26px; height:26px; border-radius:8px; background:var(--mx-accent-soft); color:var(--mx-accent-strong); font-size:10px; font-weight:850; }
  .source-section-nav a strong { min-width:0; font-size: 12px; font-weight:790; }
  .source-section-nav a small { min-width:0; overflow:hidden; color:var(--mx-muted); font-size: 11px; text-overflow:ellipsis; white-space:nowrap; }
  .source-section-nav a:hover,.source-section-nav a:focus-visible { border-color:color-mix(in srgb,var(--mx-accent) 28%,var(--mx-border)); background:var(--mx-accent-soft); outline:none; }
  .source-section-heading { display:flex; align-items:flex-end; justify-content:space-between; gap:18px; min-width:0; }
  .source-section-heading>div { display:grid; gap:5px; min-width:0; }
  .source-section-heading .eyebrow { margin:0; color:var(--mx-accent-strong); font-size: 10px; font-weight:850; letter-spacing:.1em; }
  .source-section-heading h2 { margin:0; color:var(--mx-text); font-size:clamp(19px,2.2vw,25px); font-weight:830; letter-spacing:-.04em; }
  .source-section-heading p:not(.eyebrow) { max-width:850px; margin:0; color:var(--mx-muted); font-size: 12px; line-height:1.6; }
  .source-section-count { flex:0 0 auto; padding:7px 10px; border:1px solid var(--mx-border); border-radius:999px; background:var(--mx-surface); color:var(--mx-muted); font-size: 10px; font-weight:750; }
  .source-workspace #directory,.source-results-column,.source-setup-section { scroll-margin-top:136px; }
  .source-workspace #directory.panel { display:grid; gap:16px; min-width:0; margin:0; padding:clamp(16px,2.2vw,24px); border:1px solid var(--mx-border); border-radius:17px; background:var(--mx-surface); box-shadow:none; }
  .source-workspace #directory .section-heading { margin:0; }
  .source-workspace #directory .section-heading h2 { margin:0; color:var(--mx-text); font-size:16px; font-weight:820; letter-spacing:-.025em; }
  .source-workspace #directory .section-heading p { max-width:800px; margin:5px 0 0; font-size: 12px; line-height:1.55; }
  .source-directory-callout { display:flex; align-items:center; gap:13px; padding:13px 14px; border:1px solid color-mix(in srgb,var(--mx-accent) 24%,var(--mx-border)); border-radius:12px; background:var(--mx-accent-soft); }
  .source-directory-callout button { flex:0 0 auto; min-height:44px; }
  .source-directory-callout .fine-print { margin:0; color:var(--mx-muted); font-size: 12px; line-height:1.5; }
  .source-directory-import,.source-directory-notes,.source-bulk-controls,.source-ingestion-details { min-width:0; border:1px solid var(--mx-border); border-radius:11px; background:var(--mx-surface-muted); }
  .source-directory-import>summary,.source-directory-notes>summary,.source-bulk-controls>summary,.source-ingestion-details>summary { display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:44px; padding:10px 13px; color:var(--mx-text); cursor:pointer; font-size: 11px; font-weight:780; list-style:none; }
  .source-directory-import>summary::-webkit-details-marker,.source-directory-notes>summary::-webkit-details-marker,.source-bulk-controls>summary::-webkit-details-marker,.source-ingestion-details>summary::-webkit-details-marker { display:none; }
  .source-disclosure-chevron { display:inline-flex; flex:0 0 auto; color:var(--mx-muted); transition:transform var(--mx-motion-standard) var(--mx-ease-standard); }
  .source-directory-import[open] .source-disclosure-chevron,.source-directory-notes[open] .source-disclosure-chevron,.source-bulk-controls[open] .source-disclosure-chevron,.source-ingestion-details[open] .source-disclosure-chevron { transform:rotate(180deg); }
  .source-directory-import>summary span,.source-bulk-controls>summary span { color:var(--mx-muted); font-size: 11px; font-weight:600; }
  .source-directory-import>.compact-form { margin:0; padding:0 13px 13px; }
  .source-directory-import .fine-print { margin-bottom:0; }
  .source-directory-filters { display:grid; grid-template-columns:minmax(220px,1.6fr) minmax(160px,.9fr) minmax(170px,.9fr) auto; align-items:end; gap:10px; min-width:0; margin:0; padding:13px; border:1px solid var(--mx-border); border-radius:12px; background:var(--mx-surface-muted); }
  .source-directory-filters label { min-width:0; margin:0; color:var(--mx-muted); font-size: 12px; font-weight:720; }
  .source-directory-filters input,.source-directory-filters select { min-width:0; min-height:44px; margin-top:6px; }
  .source-directory-filters button { align-self:end; min-width:105px; min-height:44px; margin:0; }
  .source-directory-results { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:stretch; gap:11px; min-width:0; }
  .source-directory-results>.check-option { display:grid; grid-template-columns:18px minmax(0,1fr); align-items:start; gap:10px; min-width:0; margin:0; padding:13px; border:1px solid var(--mx-border); border-radius:12px; background:var(--mx-surface); transition:border-color var(--mx-motion-fast),background var(--mx-motion-fast),transform var(--mx-motion-fast); }
  .source-directory-results>.check-option:hover { border-color:color-mix(in srgb,var(--mx-accent) 40%,var(--mx-border)); background:var(--mx-surface-raised); }
  .source-directory-results>.check-option>input { margin:2px 0 0; }
  .source-directory-results>.check-option>span { display:grid; gap:5px; min-width:0; color:var(--mx-text); }
  .source-directory-results>.check-option strong { min-width:0; overflow-wrap:anywhere; font-size: 12px; font-weight:790; line-height:1.4; }
  .source-directory-results>.check-option small,.source-directory-results>.check-option a { min-width:0; overflow-wrap:anywhere; color:var(--mx-muted); font-size: 11px; line-height:1.5; }
  .source-directory-results>.employer-board-directory-entry { grid-column:auto; grid-template-columns:minmax(0,1fr); align-content:space-between; align-items:start; gap:13px; min-height:164px; padding:14px 15px; }
  .employer-board-directory-entry>span { display:grid; gap:5px; min-width:0; width:100%; white-space:normal; overflow-wrap:normal; word-break:normal; line-height:1.45; }
  .employer-board-directory-entry>span>strong { display:block; min-width:0; color:var(--mx-text); font-size:12px; line-height:1.35; overflow-wrap:anywhere; }
  .employer-board-directory-entry>span>small,.employer-board-directory-entry>span>a { display:block; min-width:0; white-space:normal; word-break:normal; overflow-wrap:anywhere; line-height:1.5; }
  .employer-board-review-action { display:inline-flex; align-items:center; justify-content:center; justify-self:start; width:176px; min-width:0; max-width:100%; min-height:44px; height:auto; padding:8px 10px; white-space:normal; line-height:1.25; text-align:center; font-size: 11px; }
  .source-directory-pagination { align-items:center; justify-content:flex-end; gap:8px; margin:0; }
  .source-directory-notes { padding:0 13px; }
  .source-directory-notes>summary { margin:0 -13px; }
  .source-directory-notes p { color:var(--mx-muted); font-size: 12px; line-height:1.6; }
  .source-directory-notes p:last-child { margin-bottom:13px; }
  .source-results-column { position:static; top:auto; display:grid; align-content:start; gap:14px; width:100%; max-width:none; max-height:none; height:auto; min-width:0; overflow:visible; padding-right:0; scrollbar-gutter:auto; }
  .source-results-heading { display:grid; grid-template-columns:minmax(210px,.8fr) minmax(0,1.5fr); align-items:end; gap:16px; padding:0 2px; }
  .source-results-heading>div:first-child { display:grid; gap:4px; min-width:0; }
  .source-results-heading .eyebrow { margin:0; color:var(--mx-accent-strong); font-size: 10px; font-weight:850; letter-spacing:.1em; }
  .source-results-heading h2 { margin:0; color:var(--mx-text); font-size:clamp(19px,2.2vw,24px); font-weight:830; letter-spacing:-.04em; }
  .source-results-heading .fine-print { margin:0; font-size: 12px; }
  .source-connected-filters { display:grid; grid-template-columns:minmax(150px,1.4fr) minmax(110px,.8fr) minmax(84px,.55fr) auto; align-items:end; gap:8px; min-width:0; padding:11px; border:1px solid var(--mx-border); border-radius:12px; background:var(--mx-surface); }
  .source-connected-filters label { min-width:0; margin:0; color:var(--mx-muted); font-size: 11px; font-weight:720; }
  .source-connected-filters input,.source-connected-filters select { min-width:0; min-height:44px; margin-top:5px; padding-inline:9px; font-size: 12px; }
  .source-connected-filters button { align-self:end; min-width:62px; min-height:44px; height:44px; margin:0; padding:7px 10px; font-size: 12px; }
  .source-bulk-controls { background:var(--mx-surface); }
  .source-bulk-controls>div { padding:0 12px 10px; }
  .source-bulk-controls>p { margin:0; padding:0 12px 12px; color:var(--mx-muted); font-size: 12px; line-height:1.5; }
  .source-bulk-controls .bulk-source-actions { display:flex; flex-wrap:wrap; gap:8px; }
  .source-bulk-controls .bulk-source-actions button { min-height:44px; font-size: 12px; }
  .source-review-queue { display:grid; gap:12px; margin:0; padding:15px; border:1px solid var(--mx-border); border-radius:14px; background:var(--mx-surface-muted); }
  .source-review-queue .section-heading { margin:0; }
  .source-review-queue .section-heading h2 { font-size:13px; }
  .source-review-queue .section-heading p { margin-top:3px; font-size: 12px; }
  .source-review-queue .compact-form { gap:9px; }
  .source-review-queue fieldset { padding:12px; border:1px solid var(--mx-border); border-radius:10px; }
  .source-review-queue legend { padding-inline:5px; color:var(--mx-text); font-size: 12px; font-weight:780; }
  .source-review-queue .fine-print { margin:0; font-size: 12px; }
  .source-card-grid { display:grid; grid-template-columns:repeat(4,max-content); justify-content:space-between; align-items:stretch; gap:12px; width:100%; max-width:100%; min-width:0; }
  .source-card { display:grid; align-content:start; justify-self:start; gap:12px; min-width:0; width:fit-content; max-width:100%; padding:16px; border:1px solid var(--mx-border); border-radius:15px; background:var(--mx-surface); box-shadow:none; }
  .source-card-heading { display:grid; grid-template-columns:minmax(0,1fr); align-items:start; gap:12px; width:100%; max-width:303px; min-width:0; }
  .source-card-heading>:first-child { display:grid; gap:5px; width:100%; min-width:0; overflow-wrap:anywhere; }
  .source-card-heading h3 { margin:0; color:var(--mx-text); font-size:13px; font-weight:810; letter-spacing:-.02em; line-height:1.4; overflow-wrap:anywhere; }
  .source-card-heading p,.source-card-heading small,.source-card-heading a { max-width:100%; min-width:0; margin:0; color:var(--mx-muted); font-size: 12px; line-height:1.5; overflow-wrap:anywhere; word-break:normal; }
  .source-card-heading .error { color:var(--mx-danger); }
  .source-card-actions { display:grid; grid-template-columns:repeat(2,minmax(0,148px)); align-items:center; gap:7px; width:fit-content; max-width:100%; min-width:0; margin:0; }
  .source-card-status { display:inline-flex; align-items:center; justify-content:center; justify-self:start; width:max-content; min-height:27px; margin-bottom:3px; padding:0 10px; border:1px solid var(--mx-border); border-radius:999px; color:var(--mx-muted); font-size: 11px; font-weight:760; white-space:nowrap; }
  .source-card-status.status-on { border-color:color-mix(in srgb,var(--mx-success) 36%,var(--mx-border)); background:var(--mx-success-soft); color:var(--mx-success); }
  .source-card-actions button { width:100%; min-width:0; min-height:44px; height:auto; padding:8px 9px; white-space:normal; line-height:1.3; font-size:11px; }
  .source-ingestion-details { padding:0; }
  .source-ingestion-details>summary { justify-content:flex-start; min-height:44px; padding:8px 10px; font-size: 11px; }
  .source-ingestion-funnel { display:grid; gap:6px; padding:0 11px 11px; }
  .source-ingestion-funnel small { color:var(--mx-muted); font-size: 11px; line-height:1.5; }
  .source-feed-preview { display:grid; gap:8px; min-width:0; padding:12px; border:1px solid var(--mx-border); border-radius:11px; background:var(--mx-surface-muted); }
  .source-feed-preview>div { display:grid; gap:4px; min-width:0; padding-top:8px; border-top:1px solid var(--mx-border); }
  .source-feed-preview strong { color:var(--mx-text); font-size: 12px; line-height:1.4; overflow-wrap:anywhere; }
  .source-feed-preview small,.source-feed-preview a { color:var(--mx-muted); font-size: 11px; line-height:1.5; overflow-wrap:anywhere; }
  .source-setup-section { display:grid; gap:14px; width:100%; max-width:none; min-width:0; scroll-margin-top:136px; }
  .source-setup-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:start; gap:18px; width:100%; min-width:0; }
  .source-setup-grid :global(.mx-disclosure) { min-width:0; width:100%; border:1px solid var(--mx-border); border-radius:13px; background:var(--mx-surface); box-shadow:none; }
  .source-setup-grid :global(.mx-disclosure>summary) { min-width:0; padding:13px 14px; }
  .source-setup-grid :global(.mx-disclosure>:not(summary)) { min-width:0; }
  .source-setup-grid :global(.mx-disclosure .panel) { padding:14px; border:0; box-shadow:none; }
  .source-setup-grid :global(.mx-disclosure h2) { color:var(--mx-text); font-size:13px; }
  .source-directory-heading { margin:0 2px -7px; }
  .source-directory-heading>div { max-width:900px; }
  .source-setup-section .source-section-heading { padding-top:4px; }
  .source-workspace .fine-print { line-height:1.55; }
  .source-workspace :is(button,a,input,select,textarea,summary):focus-visible { outline:2px solid var(--mx-accent); outline-offset:3px; }
  .source-workspace .empty-state { padding:24px; border:1px dashed var(--mx-border); border-radius:14px; background:var(--mx-surface-muted); }
  .source-workspace .source-pagination { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; padding:8px 2px; }
  .source-workspace .health-events { max-height:340px; overflow:auto; }
  .source-workspace .source-history { min-width:0; margin-top:12px; padding-top:12px; border-top:1px solid var(--mx-border); }
  .source-workspace .source-policy-dialog { display:grid; gap:12px; min-width:0; }
  .source-workspace .source-policy-dialog h3,.source-workspace .source-policy-dialog h4 { color:var(--mx-text); font-size:12px; }
  .source-workspace .source-board-permissions { min-width:0; }
  .source-workspace .source-board-permissions .compact-form { gap:10px; }
  .source-workspace .source-platform-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(160px,1fr)); gap:8px; }
  .source-workspace .source-platform-grid>div { display:grid; gap:3px; min-width:0; padding:10px; border:1px solid var(--mx-border); border-radius:9px; background:var(--mx-surface-muted); }
  .source-workspace .source-platform-grid strong { font-size: 12px; }
  .source-workspace .source-platform-grid small { color:var(--mx-muted); font-size: 11px; }
  .source-workspace .source-pagination button,.source-workspace .source-directory-pagination button { min-height:44px; }
  @media (max-width:1080px) {
    .source-results-heading { grid-template-columns:minmax(0,1fr); align-items:stretch; }
    .source-connected-filters { grid-template-columns:minmax(140px,1fr) minmax(110px,.7fr) minmax(85px,.5fr) auto; }
    .source-setup-grid { grid-template-columns:minmax(0,1fr); }
    .source-directory-results { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .source-card-grid { grid-template-columns:repeat(2,max-content); justify-content:space-between; }
  }
  @media (max-width:820px) {
    .source-summary { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .source-directory-filters { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .source-directory-filters label:first-child { grid-column:1/-1; }
    .source-directory-filters button { justify-self:start; }
    .source-results-heading { gap:10px; }
    .source-connected-filters { grid-template-columns:minmax(0,1fr) minmax(120px,.8fr); }
    .source-connected-filters label:first-child { grid-column:1/-1; }
  }
  @media (max-width:620px) {
    .source-workspace { width:calc(100% - 28px); gap:18px; padding-top:20px; }
    .source-workspace :global(.ui-page-header) { align-items:flex-start; flex-direction:column; }
    .source-workspace :global(.ui-page-actions) { width:100%; flex-wrap:wrap; }
    .source-workspace :global(.ui-page-actions a) { flex:1 1 130px; justify-content:center; }
    .source-summary { gap:8px; }
    .source-metric { min-height:102px; padding:12px; }
    .source-metric strong { font-size:22px; }
    .source-section-nav { top:64px; grid-template-columns:repeat(3,minmax(150px,1fr)); overflow-x:auto; scrollbar-width:none; }
    .source-section-nav::-webkit-scrollbar { display:none; }
    .source-section-nav a { padding:8px; }
    .source-section-heading { align-items:flex-start; flex-direction:column; }
    .source-section-count { align-self:flex-start; }
    .source-workspace #directory.panel { padding:13px; }
    .source-directory-filters,.source-connected-filters { grid-template-columns:minmax(0,1fr); padding:11px; }
    .source-directory-filters label:first-child,.source-connected-filters label:first-child { grid-column:auto; }
    .source-directory-filters button,.source-connected-filters button { width:auto; justify-self:start; }
    .source-directory-callout { align-items:flex-start; flex-direction:column; }
    .source-directory-results>.employer-board-directory-entry { grid-template-columns:minmax(0,1fr); }
    .employer-board-review-action { width:176px; max-width:100%; min-width:0; justify-self:start; }
    .source-card { padding:13px; }
    .source-card-heading { max-width:100%; }
    .source-directory-results { grid-template-columns:minmax(0,1fr); }
    .source-card-grid { grid-template-columns:max-content; justify-content:start; }
    .source-card-actions { grid-template-columns:repeat(2,minmax(0,1fr)); }
    .source-setup-grid { grid-template-columns:minmax(0,1fr); }
    .source-workspace .source-pagination { align-items:flex-start; flex-direction:column; }
  }
  @media (prefers-reduced-motion:reduce) {
    .source-workspace *,.source-workspace *::before,.source-workspace *::after { scroll-behavior:auto!important; transition-duration:.01ms!important; animation-duration:.01ms!important; animation-iteration-count:1!important; }
  }
</style>

</main>
