<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { BrowserChannel } from '#lib/browser-channel.js';
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { onDestroy, onMount } from 'svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { applyMatchScoringPreset, MATCH_SCORING_PRESETS, type MatchPresetId } from '#lib/match-scoring-presets.js';
  import { ICON_KEYS, ICON_LABELS, ICON_OPTIONS, ICON_STYLES, loadIconPreferences, saveIconPreferences, type IconPreferences } from '#lib/ui/icons.js';
  import { applyThemePreferences, defaultThemePreferences, loadThemePreferences, saveThemePreferences, THEME_PRESETS, type ThemePreset, type ThemePreferences } from '#lib/ui/theme.js';
  import { applyMotionPreference, applyMotionStyle, defaultInterfacePreferences, loadInterfacePreferences, MOTION_STYLES, saveInterfacePreferences, type InterfacePreferences } from '#lib/ui/preferences.js';
  export let data: PageData;

  function animateMotionPreview(node: HTMLElement) {
    const onPreview = (event: Event) => {
      node.classList.remove('is-playing');
      if (
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.dataset.motion === 'off'
      ) return;

      const selectedStyle = (event as CustomEvent<string>).detail;
      const option = node.closest<HTMLElement>('.motion-style-option');
      if (option?.dataset.motionStyle !== selectedStyle) return;

      void node.offsetWidth;
      node.classList.add('is-playing');
    };

    window.addEventListener('maxer-motion-preview', onPreview);
    return {
      destroy() {
        window.removeEventListener('maxer-motion-preview', onPreview);
        node.classList.remove('is-playing');
      }
    };
  }

  function playMotionStylePreview(style: string) {
    window.dispatchEvent(new CustomEvent<string>('maxer-motion-preview', { detail: style }));
  }

  type PendingPreferenceConfirmation =
    | { kind: 'reset-signals'; scope: 'behavior' | 'feedback' | 'all'; title: string; description: string; buttonLabel: string; variant: 'danger' }
    | { kind: 'purge-snapshots'; retentionDays: 30 | 90 | 365; title: string; description: string; buttonLabel: string; variant: 'danger' }
    | { kind: 'remove-managed-ai'; title: string; description: string; buttonLabel: string; variant: 'danger' }
    | { kind: 'database-encryption'; enabled: boolean; title: string; description: string; buttonLabel: string; variant: 'primary' };
  let pendingPreferenceConfirmation: PendingPreferenceConfirmation | null = null;
  let preferenceConfirmationOpen = false;
  let preferenceConfirmationBusy = false;

  function requestPreferenceConfirmation(action: PendingPreferenceConfirmation) {
    pendingPreferenceConfirmation = action;
    preferenceConfirmationOpen = true;
  }

  async function confirmPreferenceAction() {
    const action = pendingPreferenceConfirmation;
    if (!action || preferenceConfirmationBusy) return;
    preferenceConfirmationBusy = true;
    preferenceConfirmationOpen = false;
    try {
      if (action.kind === 'reset-signals') await performResetRecommendationSignals(action.scope);
      else if (action.kind === 'purge-snapshots') await performPurgeOldProfileSnapshots(action.retentionDays);
      else if (action.kind === 'remove-managed-ai') await performRemoveManagedLocalAi();
      else await performDatabaseEncryption(action.enabled);
    } finally {
      preferenceConfirmationBusy = false;
      pendingPreferenceConfirmation = null;
    }
  }

  let themePreferences: ThemePreferences = defaultThemePreferences();
  let interfacePreferences: InterfacePreferences = defaultInterfacePreferences();
  let visualPreferencesReady = false;
  let prefersReducedMotion = false;
  let iconPreferences: IconPreferences = loadIconPreferences();

  onMount(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    prefersReducedMotion = reducedMotion.matches;
    themePreferences = loadThemePreferences(window.localStorage);
    interfacePreferences = loadInterfacePreferences(window.localStorage, reducedMotion.matches);
    iconPreferences = loadIconPreferences(window.localStorage);
    applyThemePreferences(themePreferences, window.matchMedia('(prefers-color-scheme: dark)').matches);
    applyMotionPreference(interfacePreferences.animations && !reducedMotion.matches);
    applyMotionStyle(interfacePreferences.motionStyle);
    visualPreferencesReady = true;
    const syncReducedMotion = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches;
      interfacePreferences = loadInterfacePreferences(window.localStorage, event.matches);
      applyMotionPreference(interfacePreferences.animations && !event.matches);
    };
    reducedMotion.addEventListener('change', syncReducedMotion);
    void loadApplicationPreparationPreferences();
    return () => reducedMotion.removeEventListener('change', syncReducedMotion);
  });

  async function loadBrowserDebugLogs() {
    try {
      const response = await fetch('/api/debug/browser', { cache: 'no-store' });
      const result = await response.json() as { entries?: typeof browserDebugEntries; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Debug logs could not be loaded.');
      browserDebugEntries = result.entries ?? [];
      browserDebugError = '';
    } catch (error) { browserDebugError = error instanceof Error ? error.message : 'Debug logs could not be loaded.'; }
  }

  async function copyBrowserDebugLogs() {
    await navigator.clipboard.writeText(browserDebugEntries.map(entry => JSON.stringify(entry)).join(String.fromCharCode(10)));
  }

  function exportBrowserDebugLogs() {
    const blob = new Blob([browserDebugEntries.map(entry => JSON.stringify(entry)).join(String.fromCharCode(10))], { type: 'application/x-ndjson' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'maxer-browser-debug.ndjson';
    link.click();
    URL.revokeObjectURL(url);
  }

  async function clearBrowserDebugLogs() {
    const response = await fetch('/api/debug/browser', { method: 'DELETE' });
    if (!response.ok) throw new Error('Debug logs could not be cleared.');
    browserDebugEntries = [];
  }

  onMount(() => {
    const refreshVisibleLogs = () => {
      if (browserDebugEnabled && document.visibilityState === 'visible') void loadBrowserDebugLogs();
    };
    refreshVisibleLogs();
    const interval = window.setInterval(refreshVisibleLogs, 5000);
    document.addEventListener('visibilitychange', refreshVisibleLogs);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisibleLogs);
    };
  });

  function persistTheme() {
    if (!visualPreferencesReady) return;
    saveThemePreferences(themePreferences, window.localStorage);
    applyThemePreferences(themePreferences, window.matchMedia('(prefers-color-scheme: dark)').matches);
    window.dispatchEvent(new Event('maxer-ui-preferences-change'));
  }

  function chooseThemePreset(preset: ThemePreset) {
    themePreferences = { ...themePreferences, preset };
    persistTheme();
  }

  function persistIcons() {
    saveIconPreferences(iconPreferences, window.localStorage);
    window.dispatchEvent(new Event('maxer-icons-change'));
  }

  function resetIcons() {
    iconPreferences = loadIconPreferences({ getItem: () => null });
    persistIcons();
  }

  function resetInterfaceToRecommended() {
    for (let index = window.localStorage.length - 1; index >= 0; index -= 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith('maxer-disclosure-v1:')) window.localStorage.removeItem(key);
    }
    interfacePreferences = defaultInterfacePreferences(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    persistInterfacePreferences();
  }

  function persistInterfacePreferences() {
    saveInterfacePreferences(interfacePreferences, window.localStorage);
    applyMotionPreference(interfacePreferences.animations && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    applyMotionStyle(interfacePreferences.motionStyle);
    window.dispatchEvent(new Event('maxer-ui-preferences-change'));
  }

  async function lockWorkspace() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.assign('/');
  }

  let locationLabel = data.preferences.locationLabel;
  let autoTailorApplications = data.preferences.autoTailorApplications ?? false;
  let browserHeadless = data.preferences.browserHeadless ?? false;
  let browserChannel: BrowserChannel = data.preferences.browserChannel ?? 'chromium';
  let browserTorEnabled = data.preferences.browserTorEnabled ?? false;
  let browserTorPort = data.preferences.browserTorPort ?? 9050;
  let browserDebugEnabled = false;
  let autoUseReviewedApplicationAnswers = data.preferences.autoUseReviewedApplicationAnswers ?? false;
  let sessionIdleTimeoutMinutes = data.preferences.sessionIdleTimeoutMinutes ?? 30;
  let vaultIdleTimeoutMinutes = data.preferences.vaultIdleTimeoutMinutes ?? 5;
  let marketDataRefreshHours = data.preferences.marketDataRefreshHours ?? 24;
  let marketDataProvider = data.preferences.marketDataProvider ?? 'bls';
  let marketDataScope = data.preferences.marketDataScope ?? 'world';
  let marketDataCountryCode = data.preferences.marketDataCountryCode ?? 'USA';
  let postalCode = data.preferences.postalCode ?? '';
  let radiusMiles = data.preferences.radiusMiles;
  let employmentTypes = [...data.preferences.employmentTypes];
  let includeRemote = data.preferences.includeRemote;
  let remoteRegionPreference: 'any' | 'us-only' = data.preferences.remoteRegionPreference ?? 'any';
  let preferredWorkArrangement = data.preferences.preferredWorkArrangement ?? 'any';
  let includeContract = data.preferences.includeContract;
  let includeGovernmentJobs = data.preferences.includeGovernmentJobs ?? true;
  let minimumPay = data.preferences.minimumPayCents === null ? '' : String(data.preferences.minimumPayCents / 100);
  let searchQuery = data.preferences.searchQuery;
  let targetTitlesText = data.preferences.targetTitles.join('\n');
  let requiredKeywordsText = data.preferences.requiredKeywords.join('\n');
  let preferredKeywordsText = data.preferences.preferredKeywords.join('\n');
  let excludedKeywordsText = data.preferences.excludedKeywords.join('\n');
  let maxPostingAgeDays = data.preferences.maxPostingAgeDays;
  let softRequiredKeywordsText = (data.preferences.softRequiredKeywords ?? []).join('\\n');
  let softExcludedKeywordsText = (data.preferences.softExcludedKeywords ?? []).join('\\n');
  let allowedCompaniesText = (data.preferences.allowedCompanies ?? []).join('\\n');
  let preferredCompaniesText = (data.preferences.preferredCompanies ?? []).join('\\n');
  let blockedCompaniesText = (data.preferences.blockedCompanies ?? []).join('\\n');
  let preferredIndustries = [...(data.preferences.preferredIndustries ?? [])];
  let preferredShifts = [...(data.preferences.preferredShifts ?? [])];
  let maxCommuteMinutes = data.preferences.maxCommuteMinutes ?? 45;
  let minimumPayHard = data.preferences.minimumPayHard ?? true;
  let maxPostingAgeHard = data.preferences.maxPostingAgeHard ?? true;
  let maxCommuteHard = data.preferences.maxCommuteHard ?? false;
  let workArrangementHard = data.preferences.workArrangementHard ?? false;
  let preferredIndustriesHard = data.preferences.preferredIndustriesHard ?? false;
  let preferredShiftsHard = data.preferences.preferredShiftsHard ?? false;
  let recommendationFocus = data.preferences.recommendationFocus ?? 'balanced';
  let includeStretchRoles = data.preferences.includeStretchRoles ?? true;
  let recommendationExplorationPercent = data.preferences.recommendationExplorationPercent ?? 10;
  let recommendationRelevanceWeight = data.preferences.recommendationRelevanceWeight ?? 34;
  let recommendationQualificationWeight = data.preferences.recommendationQualificationWeight ?? 22;
  let recommendationPayWeight = data.preferences.recommendationPayWeight ?? 14;
  let recommendationCommuteWeight = data.preferences.recommendationCommuteWeight ?? 8;
  let recommendationFreshnessWeight = data.preferences.recommendationFreshnessWeight ?? 8;
  let recommendationCompanyWeight = data.preferences.recommendationCompanyWeight ?? 6;
  let recommendationQualityWeight = data.preferences.recommendationQualityWeight ?? 8;
  let recommendationBehaviorDecayDays = data.preferences.recommendationBehaviorDecayDays ?? 180;
  let recommendationFeedbackDecayDays = data.preferences.recommendationFeedbackDecayDays ?? 120;
  let recommendationMaxPerCompany = data.preferences.recommendationMaxPerCompany ?? 2;
  let recommendationMaxPerSource = data.preferences.recommendationMaxPerSource ?? 3;
  let recommendationExplorationStrategy = data.preferences.recommendationExplorationStrategy ?? 'balanced';
  let recommendationSemanticEnabled = data.preferences.recommendationSemanticEnabled ?? true;
  let recommendationQualityTolerance = data.preferences.recommendationQualityTolerance ?? 'balanced';
  type MatchSignalPreference = {
    id: string; label: string; type: 'builtin' | 'custom'; enabled: boolean; weight: number; terms?: string[];
  };
  let matchScoringSignals: MatchSignalPreference[] = (data.preferences.matchScoringSignals ?? []).map((signal) => ({
    ...signal, ...(signal.terms ? { terms: [...signal.terms] } : {})
  }));
  let newMatchSignalLabel = '';
  let newMatchSignalTerms = '';
  let matchSignalError = '';
  let recommendationSemanticStatus: {
    enabled: boolean; runtimeInstalled: boolean; modelInstalled: boolean; running: boolean;
    indexedJobs: number; totalJobs: number; pendingTasks: number; modelId: string; dimensions: number;
  } | null = null;
  let recommendationSemanticBusy = false;
  let recommendationSemanticNotice = '';
  let recommendationSemanticError = '';
  let recommendationSignalResetBusy = false;
  let recommendationSignalResetNotice = '';
  let recommendationSignalResetError = '';
  let currencyRateNotice = '';
  let currencyRateError = '';
  let currencyRateSaving = false;
  let currencyRateStatus = data.currencyRateStatus;
  type SourcePermissionDefaults = PageData['sourceAccessDefaults'];
  let sourceAccessDefaults: SourcePermissionDefaults = { ...data.sourceAccessDefaults };
  let sourceDefaultsSaving = false;
  let sourceDefaultsNotice = '';
  let sourceDefaultsError = '';
  type ApplicationPermissionDefaults = PageData['applicationPermissionDefaults'];
  let applicationPermissionDefaults: ApplicationPermissionDefaults = [...data.applicationPermissionDefaults];
  let applicationPermissionDefaultsSaving = false;
  let applicationPermissionDefaultsNotice = '';
  let applicationPermissionDefaultsError = '';
  let applicationPermissionDefaultsConfirmed = false;
  let workflowPreferences = { ...data.workflowPreferences };
  let workflowPreferencesSaving = false;
  let workflowPreferencesNotice = '';
  let workflowPreferencesError = '';
  const permissionPresets = {
    safe: ['open'],
    assist: ['open', 'autofill', 'attach_documents', 'screening'],
    auto: ['open', 'autofill', 'attach_documents', 'screening', 'submit']
  } as const;
  function applyPermissionPreset(preset: keyof typeof permissionPresets) {
    applicationPermissionDefaults = [...permissionPresets[preset]];
    applicationPermissionDefaultsConfirmed = false;
    applicationPermissionDefaultsNotice = preset.charAt(0).toUpperCase() + preset.slice(1) + ' preset selected. Confirm and save to apply it to inherited employer boards.';
    applicationPermissionDefaultsError = '';
  }
  const applicationPermissionOptions = [
    { capability: 'open', label: 'Open employer page' },
    { capability: 'autofill', label: 'Autofill confirmed contact fields' },
    { capability: 'attach_documents', label: 'Attach selected resume and documents' },
    { capability: 'screening', label: 'Screening assistance' },
    { capability: 'submit', label: 'Allow automatic submission' }
  ] as const;
  const sourcePermissionGroups = [
    {
      label: 'Job source operations',
      permissions: [
        { capability: 'jobs.discover', label: 'Discover job listings' },
        { capability: 'jobs.fetch_details', label: 'Fetch job details' },
        { capability: 'jobs.store', label: 'Store job records' },
        { capability: 'jobs.display', label: 'Display collected jobs' }
      ]
    }
  ] as const;
  let matchPresetSaving = false;
  let matchPresetNotice = '';
  let matchPresetError = '';
  async function saveSourcePermissionDefaults() {
    sourceDefaultsSaving = true;
    sourceDefaultsNotice = '';
    sourceDefaultsError = '';
    try {
      const response = await fetch('/api/sources/policy-defaults', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ defaults: sourceAccessDefaults })
      });
      const result = await response.json() as { defaults?: SourcePermissionDefaults; error?: string };
      if (!response.ok || !result.defaults) throw new Error(result.error ?? 'Source permission defaults could not be saved.');
      sourceAccessDefaults = { ...result.defaults };
      sourceDefaultsNotice = 'Global source permission defaults saved. Sources using inherited defaults will follow these choices.';
    } catch (error) {
      sourceDefaultsError = error instanceof Error ? error.message : 'Source permission defaults could not be saved.';
    } finally {
      sourceDefaultsSaving = false;
    }
  }

  async function saveWorkflowPreferences() {
    workflowPreferencesSaving = true;
    workflowPreferencesNotice = '';
    workflowPreferencesError = '';
    try {
      const response = await fetch('/api/application-workflow/preferences', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          lastTemplate: workflowPreferences.lastTemplate,
          queueMaxConcurrency: workflowPreferences.queueMaxConcurrency,
          queueDailyQuota: workflowPreferences.queueDailyQuota,
          followUpDays: workflowPreferences.followUpDays
        })
      });
      const result = await response.json() as { preferences?: typeof workflowPreferences; error?: string };
      if (!response.ok || !result.preferences) throw new Error(result.error ?? 'Application workflow defaults could not be saved.');
      workflowPreferences = { ...result.preferences };
      workflowPreferencesNotice = 'Application workflow defaults saved.';
    } catch (error) {
      workflowPreferencesError = error instanceof Error ? error.message : 'Application workflow defaults could not be saved.';
    } finally { workflowPreferencesSaving = false; }
  }

  async function saveApplicationPermissionDefaults() {
    if (!applicationPermissionDefaultsConfirmed) {
      applicationPermissionDefaultsError = 'Confirm that these defaults apply to existing and future boards using inheritance.';
      return;
    }
    applicationPermissionDefaultsSaving = true;
    applicationPermissionDefaultsNotice = '';
    applicationPermissionDefaultsError = '';
    try {
      const response = await fetch('/api/application-adapters/defaults', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ capabilities: applicationPermissionDefaults })
      });
      const result = await response.json() as { capabilities?: ApplicationPermissionDefaults; error?: string };
      if (!response.ok || !result.capabilities) throw new Error(result.error ?? 'Employer permission defaults could not be saved.');
      applicationPermissionDefaults = [...result.capabilities];
      applicationPermissionDefaultsNotice = 'Workspace defaults saved and applied to all employer boards using inheritance. Board-specific overrides were left unchanged; new boards will inherit these defaults.';
    } catch (error) {
      applicationPermissionDefaultsError = error instanceof Error ? error.message : 'Employer permission defaults could not be saved.';
    } finally {
      applicationPermissionDefaultsSaving = false;
    }
  }

  async function useMatchScoringPreset(presetId: MatchPresetId) {
    matchPresetSaving = true;
    matchPresetNotice = '';
    matchPresetError = '';
    const nextSignals = applyMatchScoringPreset(matchScoringSignals, presetId);
    try {
      const response = await fetch('/api/preferences/match-signals', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ signals: nextSignals })
      });
      const result = await response.json() as { signals?: MatchSignalPreference[]; error?: string };
      if (!response.ok || !result.signals) throw new Error(result.error ?? 'Match scoring preset could not be saved.');
      matchScoringSignals = result.signals.map((signal) => ({
        ...signal, ...(signal.terms ? { terms: [...signal.terms] } : {})
      }));
      const preset = MATCH_SCORING_PRESETS.find((item) => item.id === presetId);
      matchPresetNotice = (preset?.label ?? 'Match scoring') + ' preset applied and saved. Custom signals were preserved.';
    } catch (error) {
      matchPresetError = error instanceof Error ? error.message : 'Match scoring preset could not be saved.';
    } finally {
      matchPresetSaving = false;
    }
  }

  function splitTerms(value: string): string[] {
    return [...new Set(value.split(/[\r\n,;]+/).map((term) => term.trim()).filter(Boolean))].slice(0, 30);
  }

  function updateMatchSignalTerms(id: string, value: string) {
    const terms = [...new Set(value.split(/[\r\n,;]+/).map((term) => term.trim())
      .filter((term) => term.length >= 2 && term.length <= 60))].slice(0, 20);
    matchScoringSignals = matchScoringSignals.map((signal) => signal.id === id ? { ...signal, terms } : signal);
  }

  function addMatchSignal() {
    matchSignalError = '';
    const label = newMatchSignalLabel.trim();
    const terms = [...new Set(newMatchSignalTerms.split(/[\r\n,;]+/).map((term) => term.trim()).filter((term) => term.length >= 2 && term.length <= 60))].slice(0, 20);
    if (!label || !terms.length) {
      matchSignalError = 'Enter a signal name and at least one matching term.';
      return;
    }
    if (matchScoringSignals.some((signal) => signal.label.toLocaleLowerCase() === label.toLocaleLowerCase())) {
      matchSignalError = 'Signal names must be unique.';
      return;
    }
    if (matchScoringSignals.filter((signal) => signal.type === 'custom').length >= 12) {
      matchSignalError = 'You can add up to 12 custom signals.';
      return;
    }
    matchScoringSignals = [...matchScoringSignals, {
      id: 'custom-' + crypto.randomUUID(), label, type: 'custom', enabled: true, weight: 5, terms
    }];
    newMatchSignalLabel = '';
    newMatchSignalTerms = '';
  }

  function removeMatchSignal(id: string) {
    matchScoringSignals = matchScoringSignals.filter((signal) => signal.id !== id || signal.type !== 'custom');
  }
  let notice = '';
  let errorMessage = '';
  let saving = false;
  let scheduleEnabled = data.schedule.enabled;
  let intervalMinutes = data.schedule.intervalMinutes;
  let scheduleNotice = '';
  let scheduleError = '';
  let scheduleSaving = false;

  interface ApplicationPreparationPreferences {
    autoTailorApplications: boolean;
    browserHeadless: boolean;
    autoUseReviewedApplicationAnswers: boolean;
    browserDebugEnabled: boolean;
    browserChannel: BrowserChannel;
    browserTorEnabled: boolean;
    browserTorPort: number;
  }
  type ApplicationPreparationPreferenceKey = Exclude<keyof ApplicationPreparationPreferences, 'browserChannel' | 'browserTorEnabled' | 'browserTorPort'>;

  let browserDebugEntries: Array<{ id: number; timestamp: string; level: string; scope: string; event: string; details?: Record<string, unknown> }> = [];
  let browserDebugError = '';
  let applicationPreparationSaving = false;
  let applicationPreparationNotice = '';
  let applicationPreparationError = '';
  let applicationPreparationSaveQueue: Promise<void> = Promise.resolve();
  let applicationPreparationSaveVersion = 0;

  function getApplicationPreparationPreferenceValues(): ApplicationPreparationPreferences {
    return { autoTailorApplications, browserHeadless, autoUseReviewedApplicationAnswers, browserDebugEnabled, browserChannel, browserTorEnabled, browserTorPort };
  }

  async function loadApplicationPreparationPreferences() {
    const version = applicationPreparationSaveVersion;
    try {
      const response = await fetch('/api/preferences/application-preparation', { cache: 'no-store' });
      const result = await response.json() as {
        error?: string;
        preferences?: ApplicationPreparationPreferences;
      };
      if (!response.ok || !result.preferences) throw new Error(result.error ?? 'Auto Apply settings could not be loaded.');
      if (version !== applicationPreparationSaveVersion) return;
      autoTailorApplications = result.preferences.autoTailorApplications;
      browserHeadless = result.preferences.browserHeadless;
      browserChannel = result.preferences.browserChannel ?? 'chromium';
      browserTorEnabled = result.preferences.browserTorEnabled ?? false;
      browserTorPort = result.preferences.browserTorPort ?? 9050;
      autoUseReviewedApplicationAnswers = result.preferences.autoUseReviewedApplicationAnswers;
      browserDebugEnabled = result.preferences.browserDebugEnabled;
    } catch (error) {
      if (version === applicationPreparationSaveVersion) {
        applicationPreparationError = error instanceof Error ? error.message : 'Auto Apply settings could not be loaded.';
      }
    }
  }

  function persistApplicationPreparationPreferences() {
    const preferences = getApplicationPreparationPreferenceValues();
    const version = ++applicationPreparationSaveVersion;
    applicationPreparationSaving = true;
    applicationPreparationNotice = '';
    applicationPreparationError = '';

    applicationPreparationSaveQueue = applicationPreparationSaveQueue.catch(() => undefined).then(async () => {
      const response = await fetch('/api/preferences/application-preparation', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(preferences)
      });
      const result = await response.json() as {
        error?: string;
        preferences?: ApplicationPreparationPreferences;
      };
      if (!response.ok || !result.preferences) throw new Error(result.error ?? 'Application preparation settings could not be saved.');
      if (
        result.preferences.autoTailorApplications !== preferences.autoTailorApplications ||
        result.preferences.browserHeadless !== preferences.browserHeadless ||
        result.preferences.autoUseReviewedApplicationAnswers !== preferences.autoUseReviewedApplicationAnswers ||
        result.preferences.browserDebugEnabled !== preferences.browserDebugEnabled ||
        (result.preferences.browserChannel ?? 'chromium') !== preferences.browserChannel ||
        (result.preferences.browserTorEnabled ?? false) !== preferences.browserTorEnabled ||
        (result.preferences.browserTorPort ?? 9050) !== preferences.browserTorPort
      ) throw new Error('Application preparation settings were not persisted. Try changing the setting again.');

      if (version === applicationPreparationSaveVersion) {
        autoTailorApplications = result.preferences.autoTailorApplications;
        browserHeadless = result.preferences.browserHeadless;
        autoUseReviewedApplicationAnswers = result.preferences.autoUseReviewedApplicationAnswers;
        browserDebugEnabled = result.preferences.browserDebugEnabled;
        browserChannel = result.preferences.browserChannel ?? 'chromium';
        browserTorEnabled = result.preferences.browserTorEnabled ?? false;
        browserTorPort = result.preferences.browserTorPort ?? 9050;
        applicationPreparationNotice = 'Application preparation settings saved.';
      }
      return undefined;
    }).catch((error: unknown) => {
      if (version === applicationPreparationSaveVersion) {
        applicationPreparationError = error instanceof Error ? error.message : 'Application preparation settings could not be saved.';
      }
    }).finally(() => {
      if (version === applicationPreparationSaveVersion) applicationPreparationSaving = false;
    });
  }

  function saveApplicationPreparationPreference(key: ApplicationPreparationPreferenceKey, value: boolean) {
    if (key === 'autoTailorApplications') autoTailorApplications = value;
    else if (key === 'browserHeadless') browserHeadless = value;
    else if (key === 'autoUseReviewedApplicationAnswers') autoUseReviewedApplicationAnswers = value;
    else browserDebugEnabled = value;
    persistApplicationPreparationPreferences();
  }

  function saveBrowserChannel(value: BrowserChannel) {
    browserChannel = value;
    persistApplicationPreparationPreferences();
  }

  function saveBrowserTorEnabled(value: boolean) {
    browserTorEnabled = value;
    persistApplicationPreparationPreferences();
  }

  function saveBrowserTorPort(value: number) {
    if (!Number.isSafeInteger(value) || value < 1 || value > 65535) {
      applicationPreparationError = 'Enter a valid local Tor SOCKS port between 1 and 65535.';
      return;
    }
    browserTorPort = value;
    persistApplicationPreparationPreferences();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    notice = '';
    errorMessage = '';
    saving = true;
    try {
      await applicationPreparationSaveQueue;
      if (applicationPreparationError) throw new Error(applicationPreparationError);
      const minimum = minimumPay.trim() === '' ? null : Number(minimumPay);
      if (minimum !== null && (!Number.isFinite(minimum) || minimum < 0)) {
        errorMessage = 'Enter a valid minimum amount, or leave it blank.';
        notice = 'Auto Apply settings saved. Correct the other preference errors and save again.';
        return;
      }
      if (!matchScoringSignals.some((signal) => signal.enabled && signal.weight > 0)) {
        errorMessage = 'Enable at least one match signal with a positive weight.';
        notice = 'Auto Apply settings saved. Correct the other preference errors and save again.';
        return;
      }
      const signalLabels = matchScoringSignals.map((signal) => signal.label.trim().toLocaleLowerCase());
      if (new Set(signalLabels).size !== signalLabels.length) {
        errorMessage = 'Match signal names must be unique.';
        notice = 'Auto Apply settings saved. Correct the other preference errors and save again.';
        return;
      }
      if (matchScoringSignals.some((signal) => signal.type === 'custom' &&
        (!(signal.terms?.length) || signal.terms.some((term) => term.trim().length < 2 || term.trim().length > 60)))) {
        errorMessage = 'Each custom signal needs at least one valid term.';
        notice = 'Auto Apply settings saved. Correct the other preference errors and save again.';
        return;
      }
      const response = await fetch('/api/preferences', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          locationLabel,
          postalCode: postalCode.trim() === '' ? null : postalCode.trim(),
          radiusMiles,
          employmentTypes,
          includeRemote,
          remoteRegionPreference,
          preferredWorkArrangement,
          includeContract,
          includeGovernmentJobs,
          minimumPayCents: minimum === null ? null : Math.round(minimum * 100),
          searchQuery,
          targetTitles: splitTerms(targetTitlesText).slice(0, 10),
          requiredKeywords: splitTerms(requiredKeywordsText),
          preferredKeywords: splitTerms(preferredKeywordsText),
          excludedKeywords: splitTerms(excludedKeywordsText),
          maxPostingAgeDays,
          softRequiredKeywords: splitTerms(softRequiredKeywordsText),
          softExcludedKeywords: splitTerms(softExcludedKeywordsText),
          allowedCompanies: splitTerms(allowedCompaniesText),
          preferredCompanies: splitTerms(preferredCompaniesText),
          blockedCompanies: splitTerms(blockedCompaniesText),
          preferredIndustries,
          preferredShifts,
          matchScoringSignals,
          maxCommuteMinutes,
          minimumPayHard,
          maxPostingAgeHard,
          maxCommuteHard,
          workArrangementHard,
          preferredIndustriesHard,
          preferredShiftsHard,
          recommendationFocus,
          includeStretchRoles,
          recommendationExplorationPercent,
          recommendationRelevanceWeight,
          recommendationQualificationWeight,
          recommendationPayWeight,
          recommendationCommuteWeight,
          recommendationFreshnessWeight,
          recommendationCompanyWeight,
          recommendationQualityWeight,
          recommendationBehaviorDecayDays,
          recommendationFeedbackDecayDays,
          recommendationMaxPerCompany,
          recommendationMaxPerSource,
          recommendationExplorationStrategy,
          recommendationSemanticEnabled,
          recommendationQualityTolerance,
          sessionIdleTimeoutMinutes,
          vaultIdleTimeoutMinutes,
          marketDataRefreshHours,
          marketDataProvider,
          marketDataScope,
          marketDataCountryCode
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Preferences could not be saved.');
      await invalidateAll();
      notice = 'Preferences saved. Match recalculation is queued and processed in batches.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Preferences could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function refreshRecommendationSemanticStatus() {
    try {
      const response = await fetch('/api/recommendations/semantic');
      const result = await response.json();
      if (response.ok) recommendationSemanticStatus = result.semantic;
    } catch {
      recommendationSemanticError = 'Semantic search status could not be loaded.';
    }
  }

  async function configureRecommendationSemantic(action: 'install' | 'index') {
    recommendationSemanticBusy = true;
    recommendationSemanticNotice = '';
    recommendationSemanticError = '';
    try {
      const response = await fetch('/api/recommendations/semantic', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Semantic search could not be configured.');
      recommendationSemanticStatus = result.semantic;
      recommendationSemanticEnabled = true;
      recommendationSemanticNotice = action === 'install'
        ? 'The existing local embedding model is selected. Indexing and profile embedding are queued for the background worker.'
        : 'Semantic indexing has been queued for the background worker.';
      await refreshRecommendationSemanticStatus();
    } catch (error) {
      recommendationSemanticError = error instanceof Error ? error.message : 'Semantic search could not be configured.';
    } finally {
      recommendationSemanticBusy = false;
    }
  }

  function resetRecommendationSignals(scope: 'behavior' | 'feedback' | 'all') {
    const label = scope === 'all' ? 'all learned behavior and feedback signals' : scope === 'behavior' ? 'saved-job and application behavior history' : 'recommendation feedback history';
    requestPreferenceConfirmation({
      kind: 'reset-signals', scope, title: 'Reset recommendation signals?',
      description: 'This removes ' + label + '. Existing jobs and applications will remain unchanged. New behavior will be learned from this point forward.',
      buttonLabel: 'Reset signals', variant: 'danger'
    });
  }

  async function performResetRecommendationSignals(scope: 'behavior' | 'feedback' | 'all') {
    recommendationSignalResetBusy = true;
    recommendationSignalResetNotice = '';
    recommendationSignalResetError = '';
    try {
      const response = await fetch('/api/recommendations/signals/reset', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ scope })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Recommendation signals could not be reset.');
      recommendationSignalResetNotice = 'Selected recommendation signals were reset. New behavior will be learned from this point forward.';
    } catch (error) {
      recommendationSignalResetError = error instanceof Error ? error.message : 'Recommendation signals could not be reset.';
    } finally {
      recommendationSignalResetBusy = false;
    }
  }

  async function refreshCurrencyRates() {
    currencyRateSaving = true;
    currencyRateNotice = '';
    currencyRateError = '';
    try {
      const response = await fetch('/api/exchange-rates', { method: 'POST' });
      const result = await response.json();
      if (!response.ok || !result.status) throw new Error(result.error ?? 'Exchange rates could not be refreshed.');
      currencyRateStatus = result.status;
      currencyRateNotice = 'Currency reference rates refreshed. Existing job matches will use them during their next scoring pass.';
    } catch (error) {
      currencyRateError = error instanceof Error ? error.message : 'Exchange rates could not be refreshed.';
    } finally {
      currencyRateSaving = false;
    }
  }

  async function saveSchedule(event: SubmitEvent) {
    event.preventDefault();
    scheduleNotice = '';
    scheduleError = '';
    scheduleSaving = true;
    try {
      const response = await fetch('/api/schedule', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled: scheduleEnabled, intervalMinutes })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Schedule could not be saved.');
      scheduleNotice = scheduleEnabled ? 'Automatic source crawling enabled.' : 'Automatic source crawling disabled.';
    } catch (error) {
      scheduleError = error instanceof Error ? error.message : 'Schedule could not be saved.';
    } finally {
      scheduleSaving = false;
    }
  }

  let presetName = '';
  let presetNotice = '';
  let presetError = '';
  let presets = data.presets;
  let pendingPreset: PageData['presets'][number] | null = null;
  let presetDeleteDialogOpen = false;
  let selectedPresetId = presets[0]?.id ?? '';
  let notificationSettings = { ...data.notificationSettings };
  let notificationNotice = '';
  let notificationError = '';
  let notificationSaving = false;

  let autoUpdatesEnabled = data.desktopSettings.autoUpdatesEnabled;
  let desktopSettingsBusy = false;
  let desktopSettingsNotice = '';
  let desktopSettingsError = '';
  let automaticUpdatesAvailability = data.automaticUpdatesAvailability;
  let databaseEncrypted = data.databaseEncrypted;
  let databaseEncryptionBusy = false;
  let databaseEncryptionNotice = '';
  let databaseEncryptionError = '';

  let localAiOverview = data.localAi;
  let recommendationEmbeddingDimensions: 256 | 768 = data.localAi.retrievalPreferences.embeddingDimensions;
  let recommendationRerankerEnabled = data.localAi.retrievalPreferences.rerankerEnabled;
  let localRetrievalSaving = false;
  let localRetrievalError = '';
  let localRetrievalNotice = '';
  let localAiSettings = { ...data.localAi.settings };
  let localAiProviderApiKey = '';
  let localAiClearProviderApiKey = false;
  let discoveredModelPath = data.localAi.discoveredFiles.models[0]?.path ?? '';
  let discoveredRuntimePath = data.localAi.discoveredFiles.runtimes[0]?.path ?? '';
  $: selectedLocalAiModel = localAiOverview.models.find((model) => model.id === localAiSettings.modelId);
  $: selectedLocalAiModelInstalled = Boolean(selectedLocalAiModel?.installed);
  let localAiNotice = '';
  let localAiError = '';
  let localAiSaving = false;
  let localAiTesting = false;
  let localAiTimer: ReturnType<typeof setInterval> | undefined;
  type LocalAiCatalogResult = { id: string; url: string; description: string; license: string; downloads: number; likes: number; lastModified: string | null; tags: string[]; abliterated: boolean };
  type LocalAiGgufFile = {
    filename: string;
    sizeBytes: number;
    sha256: string;
    estimatedRuntimeMemoryBytes: number;
    minimumMemoryBytes: number;
    requiredAvailableMemoryBytes: number;
    compatibility: 'likely' | 'memory-pressure' | 'unlikely';
    compatibilityReason: string | null;
    gpuMemoryAvailableBytes: number;
  };
  type LocalAiRepositoryFiles = { repository: string; revision: string; license: string; files: LocalAiGgufFile[] };
  type LocalAiCommunityModelOption = LocalAiGgufFile & {
    id: string;
    repository: string;
    revision: string;
    license: string;
    licenseKey: string;
    installable: boolean;
    installabilityReason: 'insufficient_storage' | 'storage_unknown' | null;
    diskRequirementBytes: number;
    quantization: string;
  };
  let modelSearchRepositoryFiles: LocalAiRepositoryFiles | null = null;
  let modelSearchRepositories: LocalAiRepositoryFiles[] = [];
  let modelSearchAcceptedLicenses: string[] = [];
  let modelSearchQuery = '';
  let modelSearchResults: LocalAiCatalogResult[] = [];
  let modelSearchNextCursor: string | null = null;
  let modelSearchActiveQuery = '';
  let modelSearchActiveAbliterated = false;
  let modelSearchBusy = false;
  let modelSearchError = '';
  let modelSearchNotice = '';

  type LocalAiWizardTask = 'resume' | 'cover-letter' | 'job-matching';
  let localAiWizardStep = 1;
  let localAiWizardTask: LocalAiWizardTask = 'resume';
  let localAiWizardModelId = data.localAi.recommendation.id;
  let localAiWizardIncludeJobMatching = false;
  let localAiWizardBusy = false;
  let localAiWizardError = '';
  let localAiWizardNotice = '';
  let localAiWizardEnableSemanticAfterInstall = false;
  let localAiWizardSemanticBusy = false;
  $: localAiWizardModels = localAiOverview.models.filter((model) => {
    const terms = localAiWizardTask === 'resume'
      ? /resume|tailor|writing|rewriting|summar/i
      : /cover|writing|general|advanced/i;
    return model.tasks.some((task) => terms.test(task));
  });
  $: localAiWizardCommunityModels = modelSearchRepositories.flatMap((repository) =>
    repository.files.map((file): LocalAiCommunityModelOption => {
      const diskRequirementBytes = Math.ceil(file.sizeBytes + Math.max(512 * 1024 * 1024, file.sizeBytes * 0.08));
      const availableStorageBytes = localAiOverview.hardware.storage.availableBytes;
      const diskEnough = availableStorageBytes !== null && availableStorageBytes >= diskRequirementBytes;
      const quantization = file.filename.match(/(?:IQ\d+_[A-Z0-9_]+|Q\d+_[A-Z0-9_]+|Q\d+|F16|BF16|FP16)/i)?.[0] ?? 'Unknown';
      return {
        ...file,
        id: 'community:' + repository.repository + ':' + file.sha256 + ':' + file.filename,
        repository: repository.repository,
        revision: repository.revision,
        license: repository.license,
        licenseKey: repository.repository + '@' + repository.revision + ':' + repository.license,
        installable: diskEnough,
        installabilityReason: diskEnough ? null : availableStorageBytes === null ? 'storage_unknown' : 'insufficient_storage',
        diskRequirementBytes,
        quantization
      };
    })
  );
  $: localAiWizardSelectedCommunityModel = localAiWizardCommunityModels.find((model) => model.id === localAiWizardModelId) ?? null;
  $: localAiWizardSelectedModel = localAiOverview.models.find((model) => model.id === localAiWizardModelId);
  $: localAiWizardRuntimeApprovalBlocked = localAiOverview.runtimeInstalled && !localAiOverview.runtimeVerified && !localAiOverview.runtimeRepairable;
  $: localAiWizardModelOnly = localAiWizardTask !== 'job-matching' && (
    Boolean(localAiWizardSelectedCommunityModel) ||
    (Boolean(localAiWizardSelectedModel) &&
      (localAiWizardSelectedModel !== undefined && (!localAiWizardSelectedModel.compatible || localAiWizardRuntimeApprovalBlocked || !localAiOverview.inferencePlatform.supported)))
  );
  $: localAiWizardEmbeddingOnly = localAiWizardTask === 'job-matching' &&
    (!localAiOverview.jobMatchingModel.compatible || localAiWizardRuntimeApprovalBlocked || !localAiOverview.inferencePlatform.supported);
  $: localAiWizardCanInstall = localAiWizardTask === 'job-matching'
    ? localAiOverview.jobMatchingModel.installable
    : localAiWizardSelectedCommunityModel
      ? localAiWizardSelectedCommunityModel.installable && modelSearchAcceptedLicenses.includes(localAiWizardSelectedCommunityModel.licenseKey)
      : Boolean(localAiWizardSelectedModel?.installable);

  function setLocalAiModelLicenseAccepted(licenseKey: string, accepted: boolean) {
    modelSearchAcceptedLicenses = accepted
      ? [...new Set([...modelSearchAcceptedLicenses, licenseKey])]
      : modelSearchAcceptedLicenses.filter((key) => key !== licenseKey);
  }

  function formatLocalAiBytes(value: number | null | undefined): string {
    if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return 'Unknown';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let size = value;
    let unit = 0;
    while (size >= 1024 && unit < units.length - 1) { size /= 1024; unit += 1; }
    return size.toFixed(unit === 0 ? 0 : 1) + ' ' + units[unit];
  }

  async function applyRecommendedLocalAiSettings() {
    localAiSettings = { ...localAiSettings, ...localAiOverview.recommendedSettings };
    await saveLocalAiSettings();
  }

  async function searchLocalAiModels(cursor?: string) {
    const isNextPage = Boolean(cursor);
    modelSearchBusy = true;
    modelSearchError = '';
    modelSearchNotice = '';
    if (!isNextPage) {
      modelSearchResults = [];
      modelSearchNextCursor = null;
      modelSearchActiveQuery = modelSearchQuery.trim();
      modelSearchActiveAbliterated = localAiSettings.abliteratedSearchEnabled;
      modelSearchRepositoryFiles = null;
    }
    try {
      if (modelSearchActiveAbliterated && !await saveLocalAiSettings()) return;
      const response = await fetch('/api/local-ai/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          query: modelSearchActiveQuery,
          includeAbliterated: modelSearchActiveAbliterated,
          ...(cursor ? { cursor } : {})
        })
      });
      const result = await response.json() as { models?: LocalAiCatalogResult[]; nextCursor?: string | null; error?: string };
      if (!response.ok || !result.models) throw new Error(result.error ?? 'Model search could not be completed.');
      if (isNextPage) {
        const knownIds = new Set(modelSearchResults.map((model) => model.id));
        modelSearchResults = [...modelSearchResults, ...result.models.filter((model) => !knownIds.has(model.id))];
      } else {
        modelSearchResults = result.models;
      }
      modelSearchNextCursor = result.nextCursor ?? null;
      modelSearchNotice = modelSearchResults.length
        ? modelSearchResults.length + ' public GGUF model repositories loaded. Browse any result to add its verified quantizations to the model picker.'
        : 'No matching GGUF model repositories were found.';
    } catch (error) {
      modelSearchError = error instanceof Error ? error.message : 'Model search could not be completed.';
    } finally {
      modelSearchBusy = false;
    }
  }

  async function browseLocalAiModelFiles(repository: string) {
    modelSearchBusy = true;
    modelSearchError = '';
    modelSearchNotice = '';
    modelSearchRepositoryFiles = null;
    try {
      const response = await fetch('/api/local-ai/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ repository })
      });
      const result = await response.json() as { repositoryFiles?: LocalAiRepositoryFiles; error?: string };
      const repositoryFiles = result.repositoryFiles;
      if (!response.ok || !repositoryFiles) throw new Error(result.error ?? 'The repository GGUF files could not be verified.');
      modelSearchRepositoryFiles = repositoryFiles;
      modelSearchRepositories = [
        ...modelSearchRepositories.filter((item) => item.repository !== repositoryFiles.repository),
        repositoryFiles
      ];
      const firstFile = repositoryFiles.files[0];
      if (firstFile) {
        localAiWizardModelId = 'community:' + repositoryFiles.repository + ':' + firstFile.sha256;
      }
      modelSearchNotice = repositoryFiles.files.length
        ? repositoryFiles.files.length + ' checksum-verifiable GGUF file(s) found. Their RAM/CPU estimates are now available in the model picker.'
        : 'No GGUF files with verifiable SHA-256 metadata were found in this repository.';
    } catch (error) {
      modelSearchError = error instanceof Error ? error.message : 'The repository files could not be verified.';
    } finally {
      modelSearchBusy = false;
    }
  }

  type AiConsentEvent = {
    id: string; documentType: 'resume' | 'cover_letter'; documentId: string;
    provider: string; model: string; dataCategories: string[]; payloadHash: string;
    outcome: string; failureCategory: string | null; consentedAt: string; completedAt: string | null;
  };
  let aiConsentEvents: AiConsentEvent[] = [];
  let aiConsentLoading = false;
  let aiConsentError = '';
  let snapshotRetentionDays: 30 | 90 | 365 = 90;
  let snapshotRetentionBusy = false;
  let snapshotRetentionNotice = '';
  let snapshotRetentionError = '';

  function purgeOldProfileSnapshots() {
    requestPreferenceConfirmation({
      kind: 'purge-snapshots', retentionDays: snapshotRetentionDays,
      title: 'Purge old source-profile snapshots?',
      description: 'This permanently removes duplicated profile snapshots older than ' + snapshotRetentionDays + ' days. Saved document text and revisions remain, but AI assistance will be disabled for documents whose snapshots are purged.',
      buttonLabel: 'Purge snapshots', variant: 'danger'
    });
  }

  async function performPurgeOldProfileSnapshots(retentionDays: 30 | 90 | 365) {
    snapshotRetentionBusy = true;
    snapshotRetentionNotice = '';
    snapshotRetentionError = '';
    try {
      const response = await fetch('/api/document-privacy/purge-source-snapshots', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ retentionDays })
      });
      const result = await response.json() as { result?: { resumeSnapshotsPurged: number; coverLetterSnapshotsPurged: number }; error?: string };
      if (!response.ok || !result.result) throw new Error(result.error ?? 'Profile snapshots could not be purged.');
      snapshotRetentionNotice = result.result.resumeSnapshotsPurged + ' resume snapshot(s) and ' + result.result.coverLetterSnapshotsPurged + ' cover-letter snapshot(s) purged.';
    } catch (error) {
      snapshotRetentionError = error instanceof Error ? error.message : 'Profile snapshots could not be purged.';
    } finally {
      snapshotRetentionBusy = false;
    }
  }

  async function loadAiConsentHistory() {
    aiConsentLoading = true;
    aiConsentError = '';
    try {
      const response = await fetch('/api/ai/consent-events');
      const result = await response.json() as { events?: AiConsentEvent[]; error?: string };
      if (!response.ok || !result.events) throw new Error(result.error ?? 'AI history could not be loaded.');
      aiConsentEvents = result.events;
    } catch (error) {
      aiConsentError = error instanceof Error ? error.message : 'AI history could not be loaded.';
    } finally {
      aiConsentLoading = false;
    }
  }

  onDestroy(() => {
    if (localAiTimer) clearInterval(localAiTimer);
  });

  function stopLocalAiPolling() {
    if (localAiTimer) clearInterval(localAiTimer);
    localAiTimer = undefined;
  }

  async function refreshLocalAi(refreshHardware = false) {
    try {
      const response = await fetch('/api/local-ai' + (refreshHardware ? '?refreshHardware=1' : ''), { cache: 'no-store' });
      const result = await response.json() as { overview?: PageData['localAi']; error?: string };
      if (!response.ok || !result.overview) throw new Error(result.error ?? 'Local AI status could not be loaded.');
      localAiOverview = result.overview;
      if (result.overview.install?.kind === 'community-model' && result.overview.install.status !== 'running') localAiSettings = { ...result.overview.settings };
      recommendationEmbeddingDimensions = result.overview.retrievalPreferences.embeddingDimensions;
      recommendationRerankerEnabled = result.overview.retrievalPreferences.rerankerEnabled;
      if (localAiOverview.install?.status !== 'running') {
        stopLocalAiPolling();
        if (localAiOverview.install?.status === 'completed' && localAiWizardEnableSemanticAfterInstall) {
          localAiWizardEnableSemanticAfterInstall = false;
          void enableLocalAiSemanticMatching();
        } else if (localAiOverview.install?.status === 'failed') {
          localAiWizardEnableSemanticAfterInstall = false;
          localAiWizardError = localAiOverview.install.error ?? localAiOverview.install.message;
          localAiWizardBusy = false;
        } else if (localAiOverview.install?.status === 'completed') {
          localAiWizardBusy = false;
          if (!localAiWizardNotice) localAiWizardNotice = localAiOverview.install.message;
        }
      }
    } catch (error) {
      localAiError = error instanceof Error ? error.message : 'Local AI status could not be loaded.';
      localAiWizardError = localAiError;
      localAiWizardBusy = false;
      stopLocalAiPolling();
    }
  }

  async function enableLocalAiSemanticMatching() {
    localAiWizardSemanticBusy = true;
    try {
      const response = await fetch('/api/recommendations/semantic', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'install' })
      });
      const result = await response.json() as { error?: string; semantic?: NonNullable<typeof recommendationSemanticStatus> };
      if (!response.ok || !result.semantic?.enabled) throw new Error(result.error ?? 'Job matching could not be enabled after installation.');
      recommendationSemanticStatus = result.semantic;
      recommendationSemanticEnabled = true;
      localAiWizardNotice = 'Job matching passed its embedding test. Semantic indexing has been queued.';
      await refreshLocalAi();
    } catch (error) {
      localAiWizardError = error instanceof Error ? error.message : 'Job matching could not be enabled.';
    } finally {
      localAiWizardSemanticBusy = false;
      localAiWizardBusy = false;
    }
  }

  function chooseLocalAiWizardTask(task: LocalAiWizardTask) {
    localAiWizardTask = task;
    if (task !== 'job-matching') {
      const matching = localAiOverview.models.filter((model) => model.tasks.some((item) =>
        task === 'resume' ? /resume|tailor|writing|rewriting|summar/i.test(item) : /cover|writing|general|advanced/i.test(item)
      ));
      localAiWizardModelId = (matching.find((model) => model.id === localAiOverview.recommendation.id && model.installable) ??
        matching.find((model) => model.installable) ??
        matching[0] ??
        localAiOverview.recommendation).id;
    }
    localAiWizardError = '';
    localAiWizardNotice = '';
  }

  async function startLocalAiWizardInstall() {
    localAiWizardBusy = true;
    localAiWizardError = '';
    localAiWizardNotice = '';
    const jobMatchingOnly = localAiWizardTask === 'job-matching';
    const selectedCommunityModel = localAiWizardSelectedCommunityModel;
    if (selectedCommunityModel && !modelSearchAcceptedLicenses.includes(selectedCommunityModel.licenseKey)) {
      localAiWizardError = 'Review and accept the declared license for this Hugging Face model before downloading it.';
      localAiWizardBusy = false;
      return;
    }
    if (!localAiWizardCanInstall) {
      const installabilityReason = jobMatchingOnly
        ? localAiOverview.jobMatchingModel.installabilityReason
        : selectedCommunityModel?.installabilityReason ?? localAiWizardSelectedModel?.installabilityReason;
      localAiWizardError = installabilityReason === 'insufficient_storage'
        ? 'Not enough space is available on the Maxer data volume for this model.'
        : installabilityReason === 'storage_unknown'
          ? 'Maxer could not read free space on the Maxer data volume.'
          : 'Review the selected model and its storage requirements.';
      localAiWizardBusy = false;
      return;
    }
    const modelOnly = localAiWizardModelOnly;
    const communitySelection = selectedCommunityModel
      ? {
          repository: selectedCommunityModel.repository,
          revision: selectedCommunityModel.revision,
          filename: selectedCommunityModel.filename,
          sizeBytes: selectedCommunityModel.sizeBytes,
          sha256: selectedCommunityModel.sha256,
          license: selectedCommunityModel.license,
          licenseAccepted: true as const
        }
      : null;
    const embeddingModelOnly = localAiWizardEmbeddingOnly;
    localAiWizardEnableSemanticAfterInstall = !modelOnly && !embeddingModelOnly &&
      (jobMatchingOnly || (localAiWizardIncludeJobMatching && localAiOverview.jobMatchingModel.compatible && localAiOverview.jobMatchingModel.installable));
    try {
      const response = await fetch(communitySelection ? '/api/local-ai/community' : '/api/local-ai', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(communitySelection ?? (jobMatchingOnly
          ? { kind: embeddingModelOnly ? 'embedding-model' : 'embedding' }
          : {
              kind: modelOnly ? 'model' : 'recommended',
              modelId: localAiWizardModelId,
              enableJobMatching: !modelOnly && !embeddingModelOnly && localAiWizardIncludeJobMatching &&
                localAiOverview.jobMatchingModel.compatible && localAiOverview.jobMatchingModel.installable
            }))
      });
      const result = await response.json() as { install?: NonNullable<PageData['localAi']['install']>; error?: string };
      if (!response.ok || !result.install) throw new Error(result.error ?? 'The installation could not be started.');
      localAiOverview = { ...localAiOverview, install: result.install };
      if (modelOnly || embeddingModelOnly) {
        localAiWizardNotice = 'The model will be downloaded and verified without launching it. Runtime approval, hardware suitability, and inference testing are separate from installation.';
      }
      localAiWizardStep = 4;
      if (result.install.status === 'failed') {
        localAiWizardEnableSemanticAfterInstall = false;
        localAiWizardError = result.install.error ?? result.install.message;
        localAiWizardBusy = false;
        return;
      }
      if (result.install.status === 'completed') {
        if (localAiWizardEnableSemanticAfterInstall) {
          localAiWizardEnableSemanticAfterInstall = false;
          await enableLocalAiSemanticMatching();
        } else {
          localAiWizardNotice = result.install.message;
          localAiWizardBusy = false;
        }
        await refreshLocalAi();
        return;
      }
      stopLocalAiPolling();
      localAiTimer = setInterval(() => { void refreshLocalAi(); }, 1000);
    } catch (error) {
      localAiWizardEnableSemanticAfterInstall = false;
      localAiWizardError = error instanceof Error ? error.message : 'The installation could not be started.';
      localAiWizardBusy = false;
    }
  }

  async function testLocalAiWizardModel() {
    localAiWizardBusy = true;
    localAiWizardError = '';
    localAiWizardNotice = '';
    try {
      const response = await fetch('/api/local-ai/test', { method: 'POST' });
      const result = await response.json() as { error?: string; response?: string; elapsedMs?: number };
      if (!response.ok) throw new Error(result.error ?? 'The local model test failed.');
      localAiWizardNotice = 'Local generation test passed in ' + (result.elapsedMs ?? 0).toFixed(0) + ' ms.';
      await refreshLocalAi();
    } catch (error) {
      localAiWizardError = error instanceof Error ? error.message : 'The local model test failed.';
    } finally {
      localAiWizardBusy = false;
    }
  }

  async function saveLocalAiRetrievalPreferences() {
    localRetrievalSaving = true;
    localRetrievalError = '';
    localRetrievalNotice = '';
    try {
      const response = await fetch('/api/preferences/local-ai-retrieval', {
        method:'PUT',
        headers:{'content-type':'application/json'},
        body:JSON.stringify({
          embeddingDimensions:recommendationEmbeddingDimensions,
          rerankerEnabled:recommendationRerankerEnabled
        })
      });
      const result = await response.json() as {
        retrievalPreferences?: { embeddingDimensions:256|768; rerankerEnabled:boolean };
        reindexQueued?:boolean;
        error?:string;
      };
      if(!response.ok||!result.retrievalPreferences) throw new Error(result.error ?? 'Local retrieval preferences could not be saved.');
      recommendationEmbeddingDimensions=result.retrievalPreferences.embeddingDimensions;
      recommendationRerankerEnabled=result.retrievalPreferences.rerankerEnabled;
      localAiOverview={...localAiOverview,retrievalPreferences:result.retrievalPreferences};
      localRetrievalNotice=result.reindexQueued
        ? 'Retrieval settings saved. Existing vectors will be refreshed in bounded background batches.'
        : 'Retrieval settings saved.';
    } catch(error) {
      localRetrievalError=error instanceof Error?error.message:'Local retrieval preferences could not be saved.';
    } finally {
      localRetrievalSaving=false;
    }
  }

  async function saveLocalAiSettings(): Promise<boolean> {
    localAiSaving = true;
    localAiNotice = '';
    localAiError = '';
    try {
      const response = await fetch('/api/local-ai', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...localAiSettings,
          setupCompletedAt: undefined,
          ...(localAiProviderApiKey.trim() ? { providerApiKey: localAiProviderApiKey.trim() } : {}),
          ...(localAiClearProviderApiKey ? { clearProviderApiKey: true } : {})
        })
      });
      const result = await response.json() as { overview?: PageData['localAi']; error?: string };
      if (!response.ok || !result.overview) throw new Error(result.error ?? 'Local AI settings could not be saved.');
      localAiOverview = result.overview;
      recommendationEmbeddingDimensions = result.overview.retrievalPreferences.embeddingDimensions;
      recommendationRerankerEnabled = result.overview.retrievalPreferences.rerankerEnabled;
      localAiSettings = { ...result.overview.settings };
      localAiProviderApiKey = '';
      localAiClearProviderApiKey = false;
      localAiNotice = 'AI provider settings saved.';
      return true;
    } catch (error) {
      localAiError = error instanceof Error ? error.message : 'Local AI settings could not be saved.';
      return false;
    } finally {
      localAiSaving = false;
    }
  }

  async function adoptDiscoveredLocalAiFiles() {
    localAiSaving = true; localAiError = ''; localAiNotice = '';
    try {
      const response = await fetch('/api/local-ai/discover', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...(discoveredModelPath ? { modelPath: discoveredModelPath } : {}), ...(discoveredRuntimePath ? { runtimePath: discoveredRuntimePath } : {}) })
      });
      const result = await response.json() as { settings?: typeof localAiSettings; error?: string };
      if (!response.ok || !result.settings) throw new Error(result.error ?? 'Selected local files could not be verified.');
      localAiSettings = { ...localAiSettings, ...result.settings };
      await refreshLocalAi();
      localAiNotice = 'Existing local files were verified and added. Nothing was copied or downloaded.';
    } catch (error) { localAiError = error instanceof Error ? error.message : 'Selected local files could not be verified.'; }
    finally { localAiSaving = false; }
  }

  async function testLocalAi() {
    localAiTesting = true;
    localAiNotice = '';
    localAiError = '';
    try {
      const response = await fetch('/api/local-ai/test', { method: 'POST' });
      const result = await response.json() as { error?: string; response?: string; elapsedMs?: number; provider?: string; model?: string };
      if (!response.ok) throw new Error(result.error ?? 'AI provider test failed.');
      await refreshLocalAi();
      localAiNotice = result.provider
        ? result.provider + ' connection passed for ' + (result.model ?? 'the selected model') + ' in ' + (result.elapsedMs ?? 0).toFixed(0) + ' ms: ' + (result.response ?? 'No response text.')
        : 'Local model test passed in ' + (result.elapsedMs ?? 0).toFixed(0) + ' ms: ' + (result.response ?? 'No response text.');
    } catch (error) {
      localAiError = error instanceof Error ? error.message : 'Local AI test failed.';
    } finally {
      localAiTesting = false;
    }
  }

  function removeManagedLocalAi() {
    requestPreferenceConfirmation({
      kind: 'remove-managed-ai', title: 'Remove legacy managed AI files?',
      description: 'This removes only legacy Maxer-managed local AI files from earlier versions. Custom model files are not deleted.',
      buttonLabel: 'Remove managed files', variant: 'danger'
    });
  }

  async function performRemoveManagedLocalAi() {
    localAiError = '';
    localAiNotice = '';
    try {
      const response = await fetch('/api/local-ai/managed', { method: 'DELETE' });
      const result = await response.json() as { error?: string; overview?: PageData['localAi'] };
      if (!response.ok) throw new Error(result.error ?? 'Managed AI files could not be removed.');
      if (result.overview) {
        localAiOverview = result.overview;
        localAiSettings = { ...result.overview.settings };
      } else await refreshLocalAi();
      localAiNotice = 'Legacy Maxer-managed AI files were removed. Your selected custom model files were left untouched.';
    } catch (error) {
      localAiError = error instanceof Error ? error.message : 'Managed AI files could not be removed.';
    }
  }

  $: localAiProgress = localAiOverview.install?.totalBytes
    ? Math.min(100, Math.round(localAiOverview.install.downloadedBytes / localAiOverview.install.totalBytes * 100))
    : 0;
  $: localAiInstallRunning = localAiOverview.install?.status === 'running';

  async function savePreset() {
    presetNotice = ''; presetError = '';
    if (!presetName.trim()) { presetError = 'Enter a preset name.'; return; }
    try {
      const response = await fetch('/api/search-presets', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: presetName })
      });
      const result = await response.json() as { preset?: PageData['presets'][number]; error?: string };
      if (!response.ok || !result.preset) throw new Error(result.error ?? 'Preset could not be saved.');
      presets = [...presets, result.preset].toSorted((a, b) => a.name.localeCompare(b.name));
      selectedPresetId = result.preset.id;
      presetName = '';
      presetNotice = 'Current job preferences saved as a preset.';
    } catch (error) { presetError = error instanceof Error ? error.message : 'Preset could not be saved.'; }
  }

  async function loadPreset() {
    if (!selectedPresetId) return;
    presetError = '';
    try {
      const response = await fetch('/api/search-presets/' + selectedPresetId + '/load', { method: 'POST' });
      const result = await response.json() as { filters?: Record<string, unknown>; error?: string };
      if (!response.ok || !result.filters) throw new Error(result.error ?? 'Preset could not be loaded.');
      const filters = result.filters;
      const params = new URLSearchParams();
      if (typeof filters.query === 'string' && filters.query) params.set('q', filters.query);
      if (typeof filters.location === 'string' && filters.location) params.set('location', filters.location);
      if (typeof filters.employmentType === 'string' && filters.employmentType) params.set('type', filters.employmentType);
      if (typeof filters.workArrangement === 'string' && filters.workArrangement) params.set('work', filters.workArrangement);
      if (typeof filters.sourceId === 'string' && filters.sourceId) params.set('source', filters.sourceId);
      if (typeof filters.postedWithinDays === 'number') params.set('posted', String(filters.postedWithinDays));
      if (typeof filters.sort === 'string' && filters.sort !== 'relevance') params.set('sort', filters.sort);
      if (typeof filters.pageSize === 'number') params.set('pageSize', String(filters.pageSize));
      location.assign(params.size ? '/?' + params.toString() : '/');
    } catch (error) { presetError = error instanceof Error ? error.message : 'Preset could not be loaded.'; }
  }

  function deletePreset(id: string) {
    pendingPreset = presets.find((preset) => preset.id === id) ?? null;
    presetDeleteDialogOpen = pendingPreset !== null;
  }

  async function confirmDeletePreset() {
    if (!pendingPreset) return;
    const preset = pendingPreset;
    presetDeleteDialogOpen = false;
    presetError = '';
    try {
      const response = await fetch('/api/search-presets/' + preset.id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Preset could not be deleted.');
      presets = presets.filter((item) => item.id !== preset.id);
      if (selectedPresetId === preset.id) selectedPresetId = presets[0]?.id ?? '';
    } catch (error) { presetError = error instanceof Error ? error.message : 'Preset could not be deleted.'; }
    finally { pendingPreset = null; }
  }

  async function saveNotificationSettings() {
    notificationSaving = true; notificationNotice = ''; notificationError = '';
    try {
      const response = await fetch('/api/notification-settings', {
        method: 'PUT', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(notificationSettings)
      });
      const result = await response.json() as { settings?: typeof notificationSettings; error?: string };
      if (!response.ok || !result.settings) throw new Error(result.error ?? 'Notification settings could not be saved.');
      notificationSettings = result.settings;
      notificationNotice = 'Notification settings saved.';
      await invalidateAll();
    } catch (error) { notificationError = error instanceof Error ? error.message : 'Notification settings could not be saved.'; }
    finally { notificationSaving = false; }
  }

  async function enableBrowserNotifications() {
    notificationError = ''; notificationNotice = '';
    if (!('Notification' in window)) { notificationError = 'This browser does not support desktop notifications.'; return; }
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') { notificationError = 'Browser notification permission was not granted.'; return; }
    notificationSettings = { ...notificationSettings, browserEnabled: true };
    await saveNotificationSettings();
  }

  let accountNotice = '';
  let accountError = '';
  let deleting = false;
  let deletePassword = '';
  let deleteConfirmation = '';

  async function saveAutomaticUpdates(enabled: boolean) {
    desktopSettingsBusy = true; desktopSettingsNotice = ''; desktopSettingsError = '';
    try {
      const response = await fetch('/api/desktop/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ autoUpdatesEnabled: enabled }) });
      const result = await response.json() as { settings?: { autoUpdatesEnabled: boolean }; availability?: typeof automaticUpdatesAvailability; error?: string };
      if (!response.ok || !result.settings) throw new Error(result.error ?? 'Automatic update preferences could not be saved.');
      autoUpdatesEnabled = result.settings.autoUpdatesEnabled;
      automaticUpdatesAvailability = result.availability ?? automaticUpdatesAvailability;
      desktopSettingsNotice = autoUpdatesEnabled
        ? 'Automatic update checks are enabled and will begin the next time the desktop app launches.'
        : 'Automatic update checks are disabled and will stop on the next desktop app launch.';
    } catch (error) { desktopSettingsError = error instanceof Error ? error.message : 'Automatic update preferences could not be saved.'; autoUpdatesEnabled = !enabled; }
    finally { desktopSettingsBusy = false; }
  }

  function setDatabaseEncryption(enabled: boolean) {
    requestPreferenceConfirmation({
      kind: 'database-encryption', enabled, title: enabled ? 'Enable database encryption?' : 'Disable database encryption?',
      description: enabled
        ? 'Maxer will use the operating-system key store, encrypt the SQLite database, and restart. Keep your recovery information available.'
        : 'Maxer will retain a verified encrypted recovery copy, decrypt the SQLite database, and restart. Other files are not encrypted by this setting.',
      buttonLabel: enabled ? 'Enable encryption and restart' : 'Disable encryption and restart', variant: 'primary'
    });
  }

  async function performDatabaseEncryption(enabled: boolean) {
    databaseEncryptionError = ''; databaseEncryptionNotice = '';
    const bridge = (window as Window & { maxerDesktop?: { configureDatabaseEncryption?: (next: boolean) => Promise<{ restartScheduled: boolean }> } }).maxerDesktop;
    if (!bridge?.configureDatabaseEncryption) { databaseEncryptionError = 'Use the packaged Maxer desktop app to change database encryption. Browser mode cannot access the OS key store or safely re-key the live database.'; return; }
    databaseEncryptionBusy = true;
    try {
      await bridge.configureDatabaseEncryption(enabled);
      databaseEncryptionNotice = 'Encryption preference saved. Maxer is restarting to apply the change.';
    } catch (error) { databaseEncryptionError = error instanceof Error ? error.message : 'Database encryption could not be changed.'; databaseEncryptionBusy = false; }
  }

  async function deleteWorkspace(event: SubmitEvent) {
    event.preventDefault();
    accountNotice = '';
    accountError = '';
    deleting = true;
    try {
      const response = await fetch('/api/data/delete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password: deletePassword, confirmation: deleteConfirmation })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Workspace data could not be deleted.');
      if (result.storageCompacted) location.assign('/');
      else {
        accountNotice = 'Workspace records and sessions were deleted, but SQLite could not compact the database file. Stop other Maxer processes and retry cleanup before reusing this data directory.';
        deletePassword = '';
        deleteConfirmation = '';
      }
    } catch (error) {
      accountError = error instanceof Error ? error.message : 'Workspace data could not be deleted.';
    } finally {
      deleting = false;
    }
  }
</script>

<svelte:head>
  <title>Settings · Maxer</title>
  <meta name="description" content="Configure Maxer's appearance, job search, automation safeguards, local AI, notifications, and data protection." />
</svelte:head>
<main class="content standalone settings-page">
  <PageHeader
    title="Settings"
    description="Configure how Maxer looks and works, what it searches, and how your local workspace is protected."
  >
    <svelte:fragment slot="actions">
      <a class="secondary" href="/personalization">Personalization profiles</a>
      <a class="secondary" href="/">Back to jobs</a>
    </svelte:fragment>
  </PageHeader>
  {#if notice}<p class="notice settings-feedback" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error settings-feedback" role="alert">{errorMessage}</p>{/if}

  <div class="settings-layout">
    <aside class="settings-sidebar" aria-label="Settings navigation">
      <div class="settings-sidebar-heading">
        <span class="eyebrow">WORKSPACE SETTINGS</span>
        <strong>Make Maxer yours</strong>
        <p>Choose a section to configure your workspace.</p>
      </div>
      <nav class="settings-anchor-nav" aria-label="Settings sections">
        <div class="settings-nav-group">
          <span class="settings-nav-label">Personalize</span>
          <a href="#appearance"><Icon name="palette" size={16} />Appearance</a>
          <a href="#settings-icons"><Icon name="widgets" size={16} />Icons</a>
          <a href="#local-profile"><Icon name="badge" size={16} />Local profile</a>
        </div>
        <div class="settings-nav-group">
          <span class="settings-nav-label">Search and matching</span>
          <a href="#settings-search-intent"><Icon name="search" size={16} />Search preferences</a>
          <a href="#settings-location"><Icon name="location_on" size={16} />Location</a>
          <a href="#settings-employment"><Icon name="work" size={16} />Employment</a>
          <a href="#settings-compensation"><Icon name="payments" size={16} />Pay and commute</a>
          <a href="#settings-match-signals"><Icon name="tune" size={16} />Match scoring</a>
          <a href="#market-data-refresh-setting"><Icon name="query_stats" size={16} />Market data</a>
        </div>
        <div class="settings-nav-group">
          <span class="settings-nav-label">Automation</span>
          <a href="#auto-tailoring-setting"><Icon name="description" size={16} />Application documents</a>
          <a href="#settings-scheduled-search"><Icon name="schedule" size={16} />Source schedules</a>
          <a href="#ai-model-setup"><Icon name="memory" size={16} />AI Model Setup</a>
        </div>
        <div class="settings-nav-group">
          <span class="settings-nav-label">Workspace</span>
          <a href="#security-lock-settings"><Icon name="lock_clock" size={16} />Security and locking</a>
          <a href="#settings-notifications"><Icon name="notifications" size={16} />Notifications</a>
          <a href="#settings-workspace-security"><Icon name="shield_lock" size={16} />Data controls</a>
        </div>
      </nav>
      <a class="settings-sidebar-footer" href="/onboarding?edit=1"><Icon name="checklist" size={16} />Review setup wizard</a>
    </aside>
    <div class="settings-content">

  <section class="panel settings-profile-panel" id="local-profile">
    <div class="section-heading">
      <div><p class="eyebrow">CANDIDATE DETAILS</p><h2>Local profile</h2><p class="muted">Confirmed details used for job matching and permitted application autofill.</p></div>
      <a class="secondary" href="/resumes#profile">{data.confirmedProfile ? 'Edit local profile' : 'Create local profile'}</a>
    </div>
    {#if data.confirmedProfile}
      <div class="settings-profile-summary">
        <strong>{data.confirmedProfile.fullName || 'Confirmed candidate'}</strong>
        <span>{[data.confirmedProfile.email, data.confirmedProfile.phone, data.confirmedProfile.location].filter(Boolean).join(' · ') || 'No contact details confirmed'}</span>
      </div>
    {:else}
      <p class="fine-print">No local profile has been confirmed yet. Add your own details or review an imported resume before Maxer uses them for matching or autofill.</p>
    {/if}
  </section>

  <section class="settings-overview" aria-label="Related workspace tools">
    <a href="/sources"><Icon name="travel_explore" size={16} /><strong>Job sources</strong></a>
    <a href="/resumes#library"><Icon name="description" size={16} /><strong>Resume library</strong></a>
    <a href="/extension"><Icon name="extension" size={16} /><strong>Browser extension</strong></a>
    <a href="/categories"><Icon name="category" size={16} /><strong>Categories</strong></a>
    <a href="/plugins"><Icon name="extension" size={16} /><strong>Plugins</strong></a>
    <a href="/insights"><Icon name="insights" size={16} /><strong>Insights</strong></a>
  </section>
  
  <section class="panel ai-setup-wizard" id="ai-model-setup">
    <div class="section-heading">
      <div>
        <p class="eyebrow">LOCAL AI · GUIDED SETUP</p>
        <h2>AI Model Setup Wizard</h2>
        <p class="muted">Check hardware, choose models for resume writing or job matching, install verified files, and let Maxer configure and test them.</p>
      </div>
      <span class="application-stage">{localAiOverview.ready ? 'Local AI ready' : localAiOverview.inferencePlatform.supported ? 'Setup available' : 'Platform restricted'}</span>
    </div>
    <nav class="ai-wizard-steps" aria-label="AI setup steps">
      {#each ['Hardware', 'Choose models', 'Install', 'Verify'] as label, index}
        <button type="button" class:active={localAiWizardStep === index + 1} class:done={localAiWizardStep > index + 1} onclick={() => { if (!localAiWizardBusy && index + 1 <= localAiWizardStep) localAiWizardStep = index + 1; }} disabled={localAiWizardBusy || index + 1 > localAiWizardStep}>
          <span>{index + 1}</span>{label}
        </button>
      {/each}
    </nav>

    {#if localAiWizardStep === 1}
      <div class="ai-wizard-section">
        <div class="ai-hardware-grid">
          <article><span>Processor</span><strong>{localAiOverview.hardware.cpuModel}</strong><small>{localAiOverview.hardware.cpuPhysicalCores ?? 'Unknown'} physical cores · {localAiOverview.hardware.cpuThreads} logical threads</small></article>
          <article><span>System memory</span><strong>{formatLocalAiBytes(localAiOverview.hardware.totalMemoryBytes)}</strong><small>{formatLocalAiBytes(localAiOverview.hardware.availableMemoryBytes)} currently available</small></article>
          <article><span>Graphics</span><strong>{localAiOverview.hardware.gpu.length ? localAiOverview.hardware.gpu.map((gpu) => gpu.name).join(', ') : 'CPU inference'}</strong><small>{localAiOverview.hardware.gpu.length ? localAiOverview.hardware.gpu.map((gpu) => gpu.backend + ' · ' + formatLocalAiBytes(gpu.memoryBytes) + (gpu.memoryFreeBytes != null ? ' free ' + formatLocalAiBytes(gpu.memoryFreeBytes) : '')).join('; ') : 'No supported accelerator reported'}</small></article>
          <article><span>Model storage</span><strong>{formatLocalAiBytes(localAiOverview.hardware.storage.availableBytes)} free</strong><small>{localAiOverview.hardware.storage.path}</small></article>
        </div>
        <div class="ai-wizard-recommendation">
          <div>
            <span class="eyebrow">BEST FIT FOR THIS DEVICE</span>
            <h3>{localAiOverview.recommendation.name}</h3>
            <p>{localAiOverview.recommendation.description}</p>
            <p class="fine-print">{formatLocalAiBytes(localAiOverview.recommendation.sizeBytes)} base model · {formatLocalAiBytes(localAiOverview.recommendation.estimatedRuntimeMemoryBytes)} estimated runtime RAM · {localAiOverview.recommendation.quantization ?? 'model quantization'} · {localAiOverview.recommendation.license}</p>
          </div>
          <span class:status-good={localAiOverview.recommendation.installable} class:status-bad={!localAiOverview.recommendation.installable}>{localAiOverview.recommendation.installable ? 'Ready to download' : localAiOverview.recommendation.installabilityReason === 'insufficient_storage' ? 'Not enough storage' : 'Storage unavailable'}</span>
          {#if !localAiOverview.recommendation.compatible}<p class="fine-print">This recommendation can still be downloaded, but it exceeds the current RAM/CPU estimate for running it.</p>{/if}
        </div>
        {#if !localAiOverview.inferencePlatform.supported}
          <p class="notice" role="status">{localAiOverview.inferencePlatform.reason} Model files can still be downloaded and checksum-verified; runtime installation and inference activation remain unavailable on this platform.</p>
        {:else}
          <p class="fine-print">Production local inference is available only when Maxer can start its Linux systemd sandbox. Maxer rechecks that isolation policy before installing or launching a runtime.</p>
        {/if}
        {#if localAiOverview.runtimeInstalled && !localAiOverview.runtimeVerified && !localAiOverview.runtimeRepairable}
          <p class="notice" role="alert">The configured custom llama.cpp executable no longer matches its approved SHA-256. Maxer will not execute or replace it automatically. This does not block model downloads; re-verify the runtime checksum or clear the custom path before running a model.</p>
        {:else if localAiOverview.runtimeInstalled && !localAiOverview.runtimeVerified && localAiOverview.runtimeRepairable}
          <p class="notice" role="status">The managed llama.cpp runtime needs an integrity repair. The wizard will replace it with a fresh checksum-verified official build.</p>
        {/if}
        <div class="job-actions">
          <button class="secondary" type="button" onclick={() => refreshLocalAi(true)} disabled={localAiWizardBusy}>Re-run hardware assessment</button>
          <button class="primary" type="button" onclick={() => localAiWizardStep = 2} disabled={localAiWizardBusy}>Choose AI tasks</button>
        </div>
      </div>
    {:else if localAiWizardStep === 2}
      <div class="ai-wizard-section">
        <h3>What should Maxer use local AI for?</h3>
        <div class="ai-task-choices">
          <button type="button" class:active={localAiWizardTask === 'resume'} onclick={() => chooseLocalAiWizardTask('resume')}>
            <strong>Resume writing</strong><span>Tailor summaries and existing experience to a specific role.</span>
          </button>
          <button type="button" class:active={localAiWizardTask === 'cover-letter'} onclick={() => chooseLocalAiWizardTask('cover-letter')}>
            <strong>Cover letters</strong><span>Draft and revise role-specific letters using confirmed profile evidence.</span>
          </button>
          <button type="button" class:active={localAiWizardTask === 'job-matching'} onclick={() => chooseLocalAiWizardTask('job-matching')}>
            <strong>Job matching</strong><span>Compare job descriptions with your interests and confirmed profile locally.</span>
          </button>
        </div>
        {#if localAiWizardTask === 'job-matching'}
          <div class="ai-model-summary">
            <h3>{localAiOverview.jobMatchingModel.name}</h3>
            <p>{localAiOverview.jobMatchingModel.description}</p>
            <p class="fine-print">{localAiOverview.jobMatchingModel.qualityTier} · {formatLocalAiBytes(localAiOverview.jobMatchingModel.sizeBytes)} · {formatLocalAiBytes(localAiOverview.jobMatchingModel.estimatedRuntimeMemoryBytes)} estimated runtime memory · minimum RAM {formatLocalAiBytes(localAiOverview.jobMatchingModel.minimumMemoryBytes)} · {localAiOverview.jobMatchingModel.license}</p>
            <p class="fine-print">{localAiOverview.jobMatchingModel.qualityNote}</p>
            <span class:status-good={localAiOverview.jobMatchingModel.installable} class:status-bad={!localAiOverview.jobMatchingModel.installable}>{localAiOverview.jobMatchingModel.installed ? 'Already installed' : localAiOverview.jobMatchingModel.installable ? 'Ready to download' : localAiOverview.jobMatchingModel.installabilityReason === 'insufficient_storage' ? 'Not enough storage' : 'Storage unavailable'}</span>
            {#if !localAiOverview.jobMatchingModel.compatible}<p class="fine-print">This model can still be downloaded; the detected RAM/CPU budget may prevent it from running.</p>{/if}
            {#if (localAiOverview.runtimeInstalled && !localAiOverview.runtimeVerified && !localAiOverview.runtimeRepairable) || !localAiOverview.inferencePlatform.supported}<p class="fine-print">Runtime approval or platform support is required separately before semantic matching can run.</p>{/if}
            {#if localAiOverview.jobMatchingModel.installed}<p class="fine-print">This model is already installed.</p>{/if}
          </div>
        {:else}
          <p class="fine-print">Choose a model from Maxer’s catalog or search Hugging Face for public GGUF repositories. Each verified GGUF quantization is added to this picker with its download size and estimated runtime RAM. Storage controls downloads; RAM/CPU estimates predict whether it is likely to run.</p>
          <div class="ai-model-summary">
            <label>Generation model
              <select bind:value={localAiWizardModelId}>
                <optgroup label="Maxer model catalog">
                  {#each localAiWizardModels as model (model.id)}
                    <option value={model.id} disabled={!model.installable}>{model.name} · {formatLocalAiBytes(model.downloadSizeBytes)} download · {formatLocalAiBytes(model.estimatedRuntimeMemoryBytes)} runtime RAM · {model.compatible ? 'estimated fit' : 'may exceed PC RAM/CPU'}</option>
                  {/each}
                </optgroup>
                {#if localAiWizardCommunityModels.length}
                  <optgroup label="Hugging Face · verified GGUF files">
                    {#each localAiWizardCommunityModels as model (model.id)}
                      <option value={model.id} disabled={!model.installable}>{model.repository} · {model.filename} · {formatLocalAiBytes(model.sizeBytes)} download · {formatLocalAiBytes(model.estimatedRuntimeMemoryBytes)} runtime RAM · {model.compatibility === 'likely' ? 'likely fit' : model.compatibility === 'memory-pressure' ? 'low free RAM' : 'may not fit'}</option>
                    {/each}
                  </optgroup>
                {/if}
              </select>
            </label>
          </div>
          {#if localAiWizardSelectedCommunityModel}
            <div class="ai-model-summary">
              <h3>{localAiWizardSelectedCommunityModel.repository} · {localAiWizardSelectedCommunityModel.filename}</h3>
              <p><strong>Download:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.sizeBytes)} · <strong>Quantization:</strong> {localAiWizardSelectedCommunityModel.quantization}</p>
              <p><strong>Estimated runtime memory:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.estimatedRuntimeMemoryBytes)} · <strong>Minimum system RAM:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.minimumMemoryBytes)}</p>
              <p><strong>Recommended currently available RAM:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.requiredAvailableMemoryBytes)} · <strong>Detected GPU memory:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.gpuMemoryAvailableBytes)}</p>
              {#if localAiWizardSelectedCommunityModel.compatibility === 'likely'}
                <p class="status-good">Likely to fit the detected CPU and system-memory budget.</p>
              {:else if localAiWizardSelectedCommunityModel.compatibility === 'memory-pressure'}
                <p class="notice" role="status">Potentially compatible, but current free RAM is below the estimate. Close other applications and reassess before running this model.</p>
              {:else}
                <p class="notice" role="status">This model exceeds the conservative system RAM/CPU estimate for this computer. It can still be downloaded, but Maxer will not launch it while the estimate fails.</p>
              {/if}
              <p class="fine-print">{localAiWizardSelectedCommunityModel.compatibilityReason} GPU offload, context length, and runtime settings can change actual memory use. This is an estimate, not a guarantee; the inference test is the final compatibility check.</p>
              <p><strong>Download status:</strong> {#if localAiWizardSelectedCommunityModel.installable}<span class="status-good">Enough storage available</span>{:else if localAiWizardSelectedCommunityModel.installabilityReason === 'insufficient_storage'}<span class="status-bad">Not enough storage</span>{:else}<span class="status-bad">Storage unavailable</span>{/if}</p>
              <label class="check-option"><input type="checkbox" checked={modelSearchAcceptedLicenses.includes(localAiWizardSelectedCommunityModel.licenseKey)} onchange={(event) => setLocalAiModelLicenseAccepted(localAiWizardSelectedCommunityModel.licenseKey, event.currentTarget.checked)} /> I have reviewed and accept the {localAiWizardSelectedCommunityModel.license} license for this exact repository revision.</label>
              <p class="fine-print">Third-party model capabilities and behavior are not independently verified by Maxer. Review the model card before installation.</p>
            </div>
          {:else if localAiWizardSelectedModel}
            <div class="ai-model-summary">
              <h3>{localAiWizardSelectedModel.name}</h3>
              <p>{localAiWizardSelectedModel.description}</p>
              <p class="fine-print">{localAiWizardSelectedModel.qualityTier} · {formatLocalAiBytes(localAiWizardSelectedModel.downloadSizeBytes)} download · {formatLocalAiBytes(localAiWizardSelectedModel.estimatedRuntimeMemoryBytes)} runtime memory · {formatLocalAiBytes(localAiWizardSelectedModel.minimumMemoryBytes)} minimum system RAM · {localAiWizardSelectedModel.quantization ?? 'model-specific quantization'} · {localAiWizardSelectedModel.license}</p>
              <p class="fine-print">{localAiWizardSelectedModel.qualityNote}</p>
              {#if localAiWizardSelectedModel.compatible}<p class="status-good">Estimated to fit this computer’s detected RAM/CPU budget.</p>{:else}<p class="notice" role="status">This model can still be downloaded, but it exceeds the current RAM/CPU estimate for running it.</p>{/if}
            </div>
          {/if}
          <section class="application-preparation">
            <h3>Search Hugging Face models</h3>
            <p class="fine-print">Search public GGUF model repositories 100 at a time, then load additional result pages as needed. Browse a repository to verify its pinned revision, declared license, file sizes, and SHA-256 hashes. Individual quantizations will then appear in the model picker above.</p>
            <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.abliteratedSearchEnabled} /> Allow searching for abliterated / uncensored GGUF models</label>
            <p class="fine-print">Abliterated models may have altered refusal behavior. This option is off by default. It does not grant models additional tools or operating-system access, and does not make untrusted models safe.</p>
            <div class="form-grid">
              <label>Model search query
                <input bind:value={modelSearchQuery} maxlength="80" placeholder="e.g. Qwen 8B instruct, Llama 3.1, Mistral" />
              </label>
              <div><button class="secondary" type="button" onclick={() => searchLocalAiModels()} disabled={modelSearchBusy || (modelSearchQuery.trim().length < 2 && !localAiSettings.abliteratedSearchEnabled)}>{modelSearchBusy ? 'Searching…' : 'Search Hugging Face'}</button></div>
            </div>
            {#if modelSearchNotice}<p class="notice" role="status">{modelSearchNotice}</p>{/if}
            {#if modelSearchError}<p class="error" role="alert">{modelSearchError}</p>{/if}
            {#if modelSearchResults.length}
              <ul class="preparation-list">
                {#each modelSearchResults as model (model.id)}
                  <li>
                    <strong><a href={model.url} target="_blank" rel="noreferrer">{model.id}</a>{#if model.abliterated} · Abliterated{/if}</strong>
                    <p class="fine-print">{model.description || 'No repository description provided.'}</p>
                    <p class="fine-print">License: {model.license} · Downloads: {model.downloads.toLocaleString()} · Likes: {model.likes.toLocaleString()}</p>
                    {#if model.lastModified}<p class="fine-print">Last updated: {new Date(model.lastModified).toLocaleDateString()}</p>{/if}
                    <button class="secondary" type="button" onclick={() => browseLocalAiModelFiles(model.id)} disabled={modelSearchBusy || localAiInstallRunning}>Load verified GGUF files into picker</button>
                  </li>
                {/each}
              </ul>
              {#if modelSearchNextCursor}
                <button class="secondary" type="button" onclick={() => searchLocalAiModels(modelSearchNextCursor ?? undefined)} disabled={modelSearchBusy}>
                  {modelSearchBusy ? 'Loading…' : 'Load more Hugging Face results'}
                </button>
              {/if}
            {/if}
            {#if modelSearchRepositoryFiles}
              {@const verifiedRepositoryFiles = modelSearchRepositoryFiles}
              <div class="ai-model-summary">
                <h3>{verifiedRepositoryFiles.repository}</h3>
                <p class="fine-print">Pinned revision: <code>{verifiedRepositoryFiles.revision}</code> · Declared license: <strong>{verifiedRepositoryFiles.license}</strong></p>
                <p class="fine-print">Review the <a href={'https://huggingface.co/' + verifiedRepositoryFiles.repository} target="_blank" rel="noreferrer">model card and license</a>. Maxer verifies the immutable revision, GGUF header, file size, and SHA-256, but does not independently audit third-party model behavior.</p>
                {#if verifiedRepositoryFiles.files.length}
                  <p>{verifiedRepositoryFiles.files.length} checksum-verifiable GGUF file(s) loaded into the model picker. Select a quantization above to see its PC-fit estimate.</p>
                  <label class="check-option"><input type="checkbox" checked={modelSearchAcceptedLicenses.includes(verifiedRepositoryFiles.repository + '@' + verifiedRepositoryFiles.revision + ':' + verifiedRepositoryFiles.license)} onchange={(event) => setLocalAiModelLicenseAccepted(verifiedRepositoryFiles.repository + '@' + verifiedRepositoryFiles.revision + ':' + verifiedRepositoryFiles.license, event.currentTarget.checked)} /> I have reviewed and accept the declared {verifiedRepositoryFiles.license} license for this exact repository revision.</label>
                {:else}
                  <p class="fine-print">No public GGUF files with verifiable SHA-256 metadata were found. Maxer will not install an unverifiable download.</p>
                {/if}
              </div>
            {/if}
          </section>
        {/if}
        <div class="job-actions">
          <button class="secondary" type="button" onclick={() => localAiWizardStep = 1}>Back</button>
          <button class="primary" type="button" onclick={() => localAiWizardStep = 3} disabled={!localAiWizardCanInstall}>Review installation</button>
        </div>
      </div>
    {:else if localAiWizardStep === 3}
      <div class="ai-wizard-section">
        <h3>Review installation</h3>
        {#if localAiWizardTask === 'job-matching'}
          <p><strong>Model:</strong> {localAiOverview.jobMatchingModel.name}</p>
          <p><strong>Files:</strong> Nomic GGUF model{#if !localAiWizardEmbeddingOnly} and the official llama.cpp runtime if one is not already configured{/if}.</p>
        {:else if localAiWizardSelectedCommunityModel}
          <p><strong>Model:</strong> {localAiWizardSelectedCommunityModel.repository} · {localAiWizardSelectedCommunityModel.filename}</p>
          <p><strong>Download:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.sizeBytes)} · {localAiWizardSelectedCommunityModel.license} · {localAiWizardSelectedCommunityModel.quantization}</p>
          <p><strong>Estimated memory:</strong> {formatLocalAiBytes(localAiWizardSelectedCommunityModel.estimatedRuntimeMemoryBytes)} runtime · {formatLocalAiBytes(localAiWizardSelectedCommunityModel.minimumMemoryBytes)} minimum system RAM</p>
          <p><strong>PC assessment:</strong> {localAiWizardSelectedCommunityModel.compatibility === 'likely' ? 'Likely fit' : localAiWizardSelectedCommunityModel.compatibility === 'memory-pressure' ? 'Potential fit after freeing RAM' : 'Exceeds conservative RAM/CPU estimate'}</p>
          <p class="fine-print">The selected file is downloaded and checksum-verified only. Runtime approval and a successful inference test are required before it can be used.</p>
        {:else if localAiWizardSelectedModel}
          <p><strong>Model:</strong> {localAiWizardSelectedModel.name}</p>
          <p><strong>Model file:</strong> {formatLocalAiBytes(localAiWizardSelectedModel.sizeBytes)} · {localAiWizardSelectedModel.license} · {localAiWizardSelectedModel.quantization ?? 'model-specific quantization'}</p>
          <p><strong>Estimated memory:</strong> {formatLocalAiBytes(localAiWizardSelectedModel.estimatedRuntimeMemoryBytes)} runtime · {formatLocalAiBytes(localAiWizardSelectedModel.minimumMemoryBytes)} minimum system RAM</p>
          {#if !localAiWizardSelectedModel.compatible}<p class="notice" role="status">This model will still be downloaded and verified. Maxer will not launch it while detected RAM or CPU resources are insufficient.</p>{/if}
        {/if}
        <p><strong>Runtime:</strong>
          {#if localAiWizardModelOnly || localAiWizardEmbeddingOnly}
            Runtime installation and approval are not part of this download. Configure and verify a supported runtime separately before running the model.
          {:else if localAiOverview.runtimeVerified}
            The configured llama.cpp executable passed its SHA-256 check and will be reused.
          {:else if localAiOverview.runtimeInstalled && localAiOverview.runtimeRepairable}
            The managed executable failed its SHA-256 check and will be replaced with a fresh official build.
          {:else if localAiOverview.runtimeInstalled}
            The custom executable requires explicit checksum approval in Advanced AI Settings; Maxer will not overwrite it.
          {:else}
            Download the official Linux build for the detected CPU architecture and available backend.
          {/if}
        </p>
        <p><strong>Storage:</strong> {formatLocalAiBytes(localAiOverview.hardware.storage.availableBytes)} available in {localAiOverview.hardware.storage.path}.</p>
        {#if localAiWizardTask !== 'job-matching' && localAiWizardSelectedModel?.compatible && localAiOverview.runtimeRepairable && localAiOverview.inferencePlatform.supported && localAiOverview.jobMatchingModel.compatible && localAiOverview.jobMatchingModel.installable && (!recommendationSemanticEnabled || !localAiOverview.jobMatchingModel.installed)}
          <label class="check-option"><input type="checkbox" bind:checked={localAiWizardIncludeJobMatching} />
            {localAiOverview.jobMatchingModel.installed
              ? 'Also enable semantic job matching using the installed Nomic model.'
              : 'Also install and enable semantic job matching (' + formatLocalAiBytes(localAiOverview.jobMatchingModel.sizeBytes) + ' additional model).'}
          </label>
        {/if}
        <p class="fine-print">Model downloads are independent of runtime installation and RAM estimates. Maxer verifies pinned revisions, declared licenses, SHA-256 digests, and GGUF headers, then stores files in its private data directory. Runtime approval and inference tests are required separately before a downloaded model can run.</p>
        <div class="job-actions">
          <button class="secondary" type="button" onclick={() => localAiWizardStep = 2} disabled={localAiWizardBusy}>Back</button>
          <button class="primary" type="button" onclick={startLocalAiWizardInstall} disabled={localAiWizardBusy || !localAiWizardCanInstall || (!localAiWizardModelOnly && !localAiWizardEmbeddingOnly && localAiWizardIncludeJobMatching && (!localAiOverview.jobMatchingModel.compatible || !localAiOverview.jobMatchingModel.installable))}>
            {localAiWizardBusy ? 'Starting…' : localAiWizardModelOnly || localAiWizardEmbeddingOnly ? 'Download model' : 'Install and configure Maxer'}
          </button>
        </div>
      </div>
    {:else}
      <div class="ai-wizard-section" aria-live="polite">
        <h3>{localAiOverview.install?.status === 'running' ? 'Installing and configuring' : localAiOverview.install?.status === 'failed' ? 'Setup needs attention' : localAiOverview.install?.kind === 'model' || localAiOverview.install?.kind === 'community-model' || localAiOverview.install?.kind === 'embedding-model' ? 'Model installed' : 'Verification complete'}</h3>
        {#if localAiOverview.install?.status === 'running'}
          <p>{localAiOverview.install.message}</p>
          <p class="fine-print">Phase: {localAiOverview.install.phase} · Started {new Date(localAiOverview.install.startedAt).toLocaleTimeString()}</p>
          <progress value={localAiProgress} max="100"></progress>
          {#if localAiOverview.install.totalBytes}
            <p class="fine-print">{formatLocalAiBytes(localAiOverview.install.downloadedBytes)} of {formatLocalAiBytes(localAiOverview.install.totalBytes)} · {localAiProgress}%</p>
          {/if}
        {:else if localAiOverview.install?.status === 'completed'}
          <p class="status-good">{localAiWizardNotice || localAiOverview.install.message}</p>
          <p><strong>Generation:</strong> {localAiOverview.ready ? 'Configured and passing the runtime check' : 'Not enabled on this device or not selected'}</p>
          <p><strong>Job matching:</strong> {localAiOverview.jobMatchingModel.installed ? 'Model installed' : 'Not installed'} · {recommendationSemanticEnabled ? 'Semantic matching enabled' : 'Semantic matching not enabled'}</p>
          {#if localAiOverview.runtimeBenchmark}
            <p class="fine-print">Last generation benchmark: {localAiOverview.runtimeBenchmark.elapsedMs.toFixed(0)} ms on {localAiOverview.runtimeBenchmark.modelId}.</p>
          {/if}
        {/if}
        {#if localAiWizardError}<p class="error" role="alert">{localAiWizardError}</p>{/if}
        {#if localAiWizardNotice}<p class="notice" role="status">{localAiWizardNotice}</p>{/if}
        {#if localAiWizardSemanticBusy}<p class="fine-print">Testing the semantic embedding model and enabling background indexing…</p>{/if}
        <div class="job-actions">
          {#if localAiOverview.ready}
            <button class="secondary" type="button" onclick={testLocalAiWizardModel} disabled={localAiWizardBusy}>Run generation test</button>
          {/if}
          <button class="secondary" type="button" onclick={() => { localAiWizardStep = 1; localAiWizardError = ''; }} disabled={localAiWizardBusy}>Run assessment again</button>
          <a class="primary" href="#settings-local-ai">Advanced AI settings</a>
        </div>
      </div>
    {/if}
    {#if localAiWizardError && localAiWizardStep !== 4}<p class="error" role="alert">{localAiWizardError}</p>{/if}
  </section>

  <div class="settings-utility-grid">
  <section class="panel security-settings-panel" id="database-encryption">
    <div class="section-heading"><div><p class="eyebrow">LOCAL DATA SECURITY</p><h2>Database encryption at rest</h2><p class="muted">Current database: <strong>{databaseEncrypted ? "Encrypted" : "Not encrypted"}</strong></p></div></div>
    <p class="fine-print">This setting encrypts Maxer’s SQLite database using SQLCipher and an OS-protected key. It does not encrypt uploaded resumes, downloads, exports, or every browser-profile file; use full-disk encryption for those files. Disabling database encryption retains an encrypted recovery copy before decrypting the active database.</p>
    <div class="job-actions">
      {#if databaseEncrypted}
        <button class="secondary" type="button" onclick={() => setDatabaseEncryption(false)} disabled={databaseEncryptionBusy}>{databaseEncryptionBusy ? "Preparing restart…" : "Disable database encryption"}</button>
      {:else}
        <button class="primary" type="button" onclick={() => setDatabaseEncryption(true)} disabled={databaseEncryptionBusy}>{databaseEncryptionBusy ? "Preparing restart…" : "Enable database encryption"}</button>
      {/if}
    </div>
    {#if databaseEncryptionNotice}<p class="notice" role="status">{databaseEncryptionNotice}</p>{/if}
    {#if databaseEncryptionError}<p class="error" role="alert">{databaseEncryptionError}</p>{/if}
  </section>
  <section class="panel desktop-settings" id="desktop-updates">
    <div class="section-heading"><div><p class="eyebrow">DESKTOP APP</p><h2>Automatic updates</h2><p class="muted">Choose whether Maxer checks the configured desktop release feed automatically.</p></div></div>
    <label class="check-option"><input type="checkbox" checked={autoUpdatesEnabled} onchange={(event) => saveAutomaticUpdates(event.currentTarget.checked)} disabled={desktopSettingsBusy || (!automaticUpdatesAvailability.supported && !autoUpdatesEnabled)} /> Enable automatic update checks</label>
    <p class="fine-print">{automaticUpdatesAvailability.reason}</p>
    {#if desktopSettingsNotice}<p class="notice" role="status">{desktopSettingsNotice}</p>{/if}
    {#if desktopSettingsError}<p class="error" role="alert">{desktopSettingsError}</p>{/if}
  </section>
  </div>
  <section class="panel visual-settings" id="appearance">
    <div class="section-heading"><div><p class="eyebrow">PERSONALIZE MAXER</p><h2>Appearance and accessibility</h2></div></div>
    <p class="muted">Changes apply immediately in this browser. Visual preferences are stored locally and do not change your job or application data.</p>
    {#if visualPreferencesReady}
      <fieldset class="mx-mode-setting">
        <legend>Interface detail</legend>
        <label class="mx-mode-choice">
          <input type="radio" name="interface-mode" value="simple" bind:group={interfacePreferences.mode} onchange={persistInterfacePreferences} />
          <span><strong>Simple · recommended</strong><small>Show the next useful action first. Specialist options stay available in expandable sections.</small></span>
        </label>
        <label class="mx-mode-choice">
          <input type="radio" name="interface-mode" value="advanced" bind:group={interfacePreferences.mode} onchange={persistInterfacePreferences} />
          <span><strong>Advanced</strong><small>Open specialist sections by default while keeping risky actions behind their own confirmations.</small></span>
        </label>
        <button class="secondary" type="button" onclick={resetInterfaceToRecommended}>Reset to recommended</button>
      </fieldset>
    {/if}
    {#if visualPreferencesReady}
      <label class="check-option">
        <input type="checkbox" bind:checked={interfacePreferences.animations} onchange={persistInterfacePreferences} disabled={prefersReducedMotion} />
        Enable interface motion
      </label>
      <p class="fine-print">{prefersReducedMotion ? 'Your device requests reduced motion. Maxer keeps nonessential movement off while that setting is active.' : 'Turn off motion effects across Maxer. This preference is saved on this device.'}</p>
      <fieldset class="motion-style-settings">
        <legend>Motion style</legend>
        <p class="fine-print">Choose how Maxer communicates changes. Motion is used for navigation, new results, expandable details, and progress feedback—not decorative background movement.</p>
        <div class="motion-style-grid">
          {#each MOTION_STYLES as style (style.value)}
            <label class="motion-style-option" class:chosen={interfacePreferences.motionStyle === style.value} data-motion-style={style.value}>
              <input type="radio" name="motion-style" value={style.value} bind:group={interfacePreferences.motionStyle} onchange={() => { persistInterfacePreferences(); playMotionStylePreview(style.value); }} />
              <span class="motion-style-preview" use:animateMotionPreview aria-hidden="true">
                <span class="motion-preview-heading">
                  <span class="motion-preview-brand"></span>
                  <span class="motion-preview-heading-line"></span>
                  <span class="motion-preview-count"></span>
                </span>
                <span class="motion-preview-results">
                  <span class="motion-preview-card">
                    <span class="motion-preview-company motion-preview-company--one"></span>
                    <span class="motion-preview-copy"><span></span><span></span></span>
                    <span class="motion-preview-badge"></span>
                  </span>
                  <span class="motion-preview-card">
                    <span class="motion-preview-company motion-preview-company--two"></span>
                    <span class="motion-preview-copy"><span></span><span></span></span>
                    <span class="motion-preview-badge"></span>
                  </span>
                  <span class="motion-preview-card">
                    <span class="motion-preview-company motion-preview-company--three"></span>
                    <span class="motion-preview-copy"><span></span><span></span></span>
                    <span class="motion-preview-badge"></span>
                  </span>
                </span>
              </span>
              <span class="motion-style-copy"><strong>{style.label}</strong><small>{style.description}</small></span>
            </label>
          {/each}
        </div>
      </fieldset>
      <div class="visual-settings-grid">
        <label>Color mode
          <select bind:value={themePreferences.mode} onchange={persistTheme}>
            <option value="system">Use device setting</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <div class="theme-presets">
          <span class="visual-label">Accent theme</span>
          <div class="theme-preset-list">
            {#each Object.entries(THEME_PRESETS) as entry}
              <button type="button" class="theme-preset" class:chosen={themePreferences.preset === entry[0]} aria-pressed={themePreferences.preset === entry[0]} onclick={() => chooseThemePreset(entry[0] as ThemePreset)}>
                <span class="theme-swatch" style={'--swatch:' + entry[1].accent}></span>{entry[1].name}
              </button>
            {/each}
            <button type="button" class="theme-preset" class:chosen={themePreferences.preset === 'custom'} aria-pressed={themePreferences.preset === 'custom'} onclick={() => chooseThemePreset('custom')}>
              <span class="theme-swatch custom-swatch"></span>Custom
            </button>
          </div>
        </div>
      </div>
      {#if themePreferences.preset === 'custom'}
        <div class="theme-color-grid">
          <label>Accent<input type="color" bind:value={themePreferences.custom.accent} onchange={persistTheme} /></label>
          <label>Background<input type="color" bind:value={themePreferences.custom.background} onchange={persistTheme} /></label>
          <label>Surface<input type="color" bind:value={themePreferences.custom.surface} onchange={persistTheme} /></label>
          <label>Muted surface<input type="color" bind:value={themePreferences.custom.surfaceMuted} onchange={persistTheme} /></label>
          <label>Primary text<input type="color" bind:value={themePreferences.custom.text} onchange={persistTheme} /></label>
          <label>Muted text<input type="color" bind:value={themePreferences.custom.muted} onchange={persistTheme} /></label>
          <label>Border<input type="color" bind:value={themePreferences.custom.border} onchange={persistTheme} /></label>
        </div>
        <p class="fine-print">For readable controls and labels, keep strong contrast between text, surfaces, and accents.</p>
      {/if}
      <div class="visual-toggles">
        <label class="check-option"><input type="checkbox" bind:checked={interfacePreferences.suggestedSearches} onchange={persistInterfacePreferences} /> Show suggested searches on the Jobs page</label>
      </div>
    {:else}
      <p class="fine-print">Loading appearance preferences…</p>
    {/if}
  </section>
  <DisclosureSection id="settings-icons" title="Icon preferences" summary="Customize navigation and action symbols" tier="more">
<section class="panel icon-settings" id="icons">
    <div class="section-heading"><div><p class="eyebrow">MATERIAL DESIGN 3</p><h2>Icons</h2><p class="muted">Use Material Symbols throughout Maxer and choose the symbol for each navigation item or common action. Changes apply immediately on this device.</p></div></div>
    <label class="icon-style-setting">Material Symbols style
      <select bind:value={iconPreferences.style} onchange={persistIcons}>
        {#each ICON_STYLES as style}<option value={style.value}>{style.label}</option>{/each}
      </select>
    </label>
    <div class="icon-settings-grid">
      {#each ICON_KEYS as key}
        <label>{ICON_LABELS[key]}
          <select bind:value={iconPreferences[key]} onchange={persistIcons}>
            {#each ICON_OPTIONS as option}<option value={option}>{option.replace(/_/g, ' ')}</option>{/each}
          </select>
        </label>
      {/each}
    </div>
    <div class="job-actions"><button class="secondary" type="button" onclick={resetIcons}>Restore default icons</button></div>
  </section>
</DisclosureSection>
    <DisclosureSection id="settings-local-ai" title="Advanced AI settings" summary={localAiSettings.provider === 'local' ? 'Local model · ' + (localAiOverview.recommendation.name || localAiSettings.modelId) + ' · ' + (localAiSettings.enabled ? 'enabled' : 'disabled') : 'External provider · ' + localAiSettings.provider + ' · ' + (localAiSettings.enabled ? 'enabled' : 'disabled')} tier="advanced" description="Select existing model files, resource limits, or an external provider. Local inference uses RAM/CPU/GPU. External providers receive the text described in their data-handling terms.">
<section class="panel" id="local-ai">
    <div class="section-heading">
      <div><p class="eyebrow">PRIVATE INFERENCE</p><h2>Local AI and model management</h2></div>
      <span class="application-stage">{localAiOverview.providerInfo.available ? 'Ready' : 'Not ready'}</span>
    </div>
    <p class="muted">Maxer can adopt existing GGUF models and llama.cpp files, or install supported models and runtimes through the AI Model Setup Wizard above. Local inference starts only when needed and unloads after two minutes without a request.</p>
    <div class="local-ai-discovery">
      <h3>Detected files on this computer</h3>
      <div class="form-grid">
        <label>GGUF model
          <select bind:value={discoveredModelPath}><option value="">Do not change model</option>{#each localAiOverview.discoveredFiles.models as model}<option value={model.path}>{model.filename} · {formatLocalAiBytes(model.sizeBytes)}</option>{/each}</select>
        </label>
        <label>llama.cpp server executable
          <select bind:value={discoveredRuntimePath}><option value="">Do not change runtime</option>{#each localAiOverview.discoveredFiles.runtimes as runtime}<option value={runtime.path}>{runtime.path}</option>{/each}</select>
        </label>
      </div>
      <button class="secondary" type="button" onclick={adoptDiscoveredLocalAiFiles} disabled={localAiSaving || (!discoveredModelPath && !discoveredRuntimePath)}>{localAiSaving ? "Verifying…" : "Use selected existing files"}</button>
      <div class="form-grid">
        <label>Enter an existing GGUF path
          <input bind:value={discoveredModelPath} maxlength="4096" placeholder="/home/user/Models/model.gguf" />
        </label>
        <label>Enter an existing llama-server path
          <input bind:value={discoveredRuntimePath} maxlength="4096" placeholder="/usr/bin/llama-server" />
        </label>
      </div>
      <button class="secondary" type="button" onclick={() => void refreshLocalAi()} disabled={localAiSaving}>Rescan model folders and executable paths</button>
      <p class="fine-print">Discovery does not execute files. When selected, Maxer validates file type, calculates SHA-256, and checks it again before model launch.</p>
      {#if !localAiOverview.discoveredFiles.models.length || !localAiOverview.discoveredFiles.runtimes.length}
        <p class="fine-print">No existing files were found in common folders. Use the AI Model Setup Wizard to install a supported model and runtime, or enter existing paths below.</p>
      {/if}
    </div>
    <div class="preparation-list">
      <p><strong>CPU:</strong> {localAiOverview.hardware.cpuModel} · {localAiOverview.hardware.cpuPhysicalCores ?? 'Unknown'} physical cores · {localAiOverview.hardware.cpuThreads} logical threads</p>
      <p><strong>CPU features:</strong> {localAiOverview.hardware.cpuFeatures?.length ? localAiOverview.hardware.cpuFeatures.join(', ').toUpperCase() : 'Not reported by this operating system'}</p>
      <p><strong>Memory:</strong> {formatLocalAiBytes(localAiOverview.hardware.totalMemoryBytes)} total · {formatLocalAiBytes(localAiOverview.hardware.availableMemoryBytes)} available to Maxer</p>
      <p><strong>GPU:</strong> {localAiOverview.hardware.gpu.length ? localAiOverview.hardware.gpu.map((item) => item.name + ' · ' + item.backend + ' · ' + formatLocalAiBytes(item.memoryBytes) + (item.memoryKind === 'shared' ? ' shared' : item.memoryKind === 'unified' ? ' unified' : item.memoryKind === 'dedicated' ? ' dedicated' : '') + (item.memoryFreeBytes !== undefined && item.memoryFreeBytes !== null ? ' · ' + formatLocalAiBytes(item.memoryFreeBytes) + ' free' : '') + (item.driverVersion ? ' · driver ' + item.driverVersion : '')).join('; ') : 'No supported accelerator detected; CPU inference will be used.'}</p>
      <p><strong>Model storage:</strong> {formatLocalAiBytes(localAiOverview.storage.availableBytes)} free of {formatLocalAiBytes(localAiOverview.storage.totalBytes)} · {localAiOverview.storage.path}</p>
      <p><strong>Suggested generation model:</strong> {localAiOverview.recommendation.name} · {formatLocalAiBytes(localAiOverview.recommendation.sizeBytes)} file size · {formatLocalAiBytes(localAiOverview.recommendation.estimatedRuntimeMemoryBytes)} estimated runtime memory · {localAiOverview.recommendation.license}</p>
      {#if localAiOverview.executionRecommendation.mode === "generation-and-embeddings"}
        <p class="fine-print"><strong>Recommended mode: generation and embeddings.</strong> {localAiOverview.executionRecommendation.reason}</p>
      {:else if localAiOverview.executionRecommendation.mode === "embeddings-only"}
        <p class="notice" role="status"><strong>Recommended mode: embeddings only.</strong> {localAiOverview.executionRecommendation.reason}</p>
      {:else}
        <p class="notice" role="status"><strong>Recommended mode: deterministic tools only.</strong> {localAiOverview.executionRecommendation.reason}</p>
      {/if}
      <p class="fine-print">Selected mode quantization: {localAiOverview.executionRecommendation.quantization} · estimated runtime memory {formatLocalAiBytes(localAiOverview.executionRecommendation.requiredMemoryBytes)}. Hardware recommendations use detected CPU, RAM, GPU/VRAM, and available storage.</p>
      {#if localAiOverview.executionRecommendation.mode === "generation-and-embeddings" && localAiOverview.runtimeBenchmark}
        <p class="fine-print">Local inference benchmark: {localAiOverview.runtimeBenchmark.elapsedMs.toFixed(0)} ms · {localAiOverview.runtimeBenchmark.modelId} · {new Date(localAiOverview.runtimeBenchmark.benchmarkedAt).toLocaleString()}.</p>
      {:else if localAiOverview.executionRecommendation.mode === "generation-and-embeddings"}
        <p class="fine-print">The first successful local-model test records a benchmark for this hardware/model pair. Rerun the test after changing the model or runtime settings.</p>
      {:else if localAiOverview.executionRecommendation.mode === "embeddings-only"}
        <p class="fine-print">Generation is skipped on this device. An existing Nomic embedding GGUF file can support semantic retrieval without a separate generation model.</p>
      {:else}
        <p class="fine-print">No local inference benchmark is run because neither the generation model nor the embedding model fits the detected resource budget.</p>
      {/if}
      <p class="fine-print">Use the AI Model Setup Wizard above to install supported models and runtime builds. Downloads are revision-pinned, SHA-256 verified, size-limited, and stored in Maxer’s private data directory.</p>
    </div>
    <div class="form-grid">
      <label>AI provider
        <select bind:value={localAiSettings.provider}>
          <option value="local">Local AI (private, no network required after setup)</option>
          <option value="openai">External API (OpenAI-compatible)</option>
        </select>
      </label>
      {#if localAiSettings.provider === 'openai'}
        <p class="fine-print">Connect OpenAI, OpenRouter, Groq, Together AI, Fireworks, DeepSeek, Mistral, or another OpenAI-compatible endpoint. Requests are sent only after the relevant per-action consent. Provider usage limits, retention, and charges are controlled by that provider.</p>
        <label>API base URL
          <input bind:value={localAiSettings.providerApiBaseUrl} maxlength="300" placeholder="https://openrouter.ai/api/v1" autocomplete="url" />
        </label>
        <label>Model identifier
          <input bind:value={localAiSettings.providerModel} maxlength="120" placeholder="provider/model-name" autocomplete="off" />
        </label>
        <label>API key
          <input type="password" bind:value={localAiProviderApiKey} maxlength="512" autocomplete="new-password" placeholder={localAiSettings.providerApiKeyConfigured ? 'Saved securely · leave blank to keep current key' : 'Paste provider API key'} />
        </label>
        {#if localAiSettings.providerApiKeyConfigured}
          <label class="check-option"><input type="checkbox" bind:checked={localAiClearProviderApiKey} /> Clear the saved external API key</label>
        {/if}
        <p class="fine-print">Maxer saves the key encrypted with the database encryption key and never returns it to the browser. The endpoint must be public HTTPS on port 443. Leave the API key blank to keep the saved key. Existing <code>MAXER_OPENAI_API_KEY</code> / <code>MAXER_OPENAI_MODEL</code> environment settings remain supported when no saved key is used.</p>
      {/if}
      <label>Provider enabled
        <select bind:value={localAiSettings.enabled}>
          <option value={true}>Enabled</option>
          <option value={false}>Disabled</option>
        </select>
      </label>
      <label>Model
        <select bind:value={localAiSettings.modelId}>
          {#each localAiOverview.models as model (model.id)}
            <option value={model.id}>{model.name}</option>
          {/each}
          <option value="custom">{localAiSettings.customModelName || 'Custom GGUF model'}</option>
        </select>
      </label>
      {#if selectedLocalAiModel}
        <p class="fine-print">{selectedLocalAiModel.description}</p>
        <p class="fine-print">Download: {formatLocalAiBytes(selectedLocalAiModel.sizeBytes)} · Estimated runtime memory: {formatLocalAiBytes(selectedLocalAiModel.estimatedRuntimeMemoryBytes)} · Minimum system RAM: {formatLocalAiBytes(selectedLocalAiModel.minimumMemoryBytes)} · CPU threads: {selectedLocalAiModel.minimumCpuThreads ?? '2+'} · Recommended dedicated GPU memory: {formatLocalAiBytes(selectedLocalAiModel.recommendedGpuMemoryBytes ?? null)} · Quantization: {selectedLocalAiModel.quantization ?? 'model-specific'}</p>
        {#if selectedLocalAiModel.id === 'apex-resume-qwen25-3b'}
          <p class="fine-print">This community fine-tune is focused on resume tailoring. Review the <a href="https://huggingface.co/ahmadd46/apex-resume-qwen-3b" target="_blank" rel="noreferrer">model card</a> before using it; Maxer has not independently benchmarked it.</p>
        {/if}
      {/if}
      <label>Performance profile
        <select bind:value={localAiSettings.performanceMode}>
          <option value="low-memory">Low memory · lowest resource use</option>
          <option value="balanced">Balanced · recommended</option>
          <option value="full-power">Full power · faster, higher resource use</option>
        </select>
      </label>
      <label>Context length
        <select bind:value={localAiSettings.contextTokens}>
          <option value={2048}>2,048 tokens</option><option value={4096}>4,096 tokens</option><option value={8192}>8,192 tokens</option><option value={16384}>16,384 tokens</option><option value={32768}>32,768 tokens</option>
        </select>
      </label>
      <label>Target GPU memory use
        <select bind:value={localAiSettings.maxMemoryPercent}>
          <option value={40}>40% · conservative</option><option value={55}>55%</option><option value={65}>65% · recommended</option><option value={75}>75%</option><option value={90}>90% · maximum</option>
        </select>
      </label>
      <label>CPU threads (blank = automatic)
        <input type="number" min="1" max="64" bind:value={localAiSettings.threads} placeholder="Automatic" />
      </label>
      <label>GPU layers
        <input type="number" min="-1" max="999" bind:value={localAiSettings.gpuLayers} />
        <span class="fine-print">-1 = automatic · 0 = CPU only · 1–999 = maximum layers to offload</span>
      </label>
      <label>Reasoning effort
        <select bind:value={localAiSettings.reasoningEffort}>
          <option value="quick">Quick · lower latency and token use</option>
          <option value="balanced">Balanced · normal writing tasks</option>
          <option value="deep">Deep · more deliberate reasoning where supported</option>
        </select>
      </label>
      <label>Maximum output tokens
        <select bind:value={localAiSettings.maxOutputTokens}>
          <option value={1024}>1,024 · brief</option><option value={2048}>2,048</option><option value={4096}>4,096</option><option value={8192}>8,192</option><option value={12000}>12,000 · long output</option>
        </select>
      </label>
      <label>Temperature
        <input type="number" min="0" max="1" step="0.05" bind:value={localAiSettings.temperature} />
        <span class="fine-print">Lower values are more deterministic. Default: 0.2.</span>
      </label>
      <label>Top-p
        <input type="number" min="0.1" max="1" step="0.05" bind:value={localAiSettings.topP} />
        <span class="fine-print">Nucleus sampling threshold. Default: 0.9.</span>
      </label>
      <label>Repeat penalty
        <input type="number" min="1" max="1.5" step="0.01" bind:value={localAiSettings.repeatPenalty} />
        <span class="fine-print">Discourages repeated phrases. Default: 1.05.</span>
      </label>
    </div>
    <section class="application-preparation">
      <h3>Recommended resource profile</h3>
      <p class="fine-print">Suggested from your CPU, logical threads, available RAM, accelerator memory, and storage. Applying it changes the local inference settings below; it does not change your selected model or privacy permissions.</p>
      <div class="preparation-list">
        <p><strong>Performance:</strong> {localAiOverview.recommendedSettings.performanceMode}</p>
        <p><strong>Context:</strong> {localAiOverview.recommendedSettings.contextTokens.toLocaleString()} tokens · <strong>CPU threads:</strong> {localAiOverview.recommendedSettings.threads ?? 'Automatic'} · <strong>GPU layers:</strong> {localAiOverview.recommendedSettings.gpuLayers === -1 ? 'Automatic' : localAiOverview.recommendedSettings.gpuLayers}</p>
        <p><strong>Reasoning effort:</strong> {localAiOverview.recommendedSettings.reasoningEffort} · <strong>Maximum output:</strong> {localAiOverview.recommendedSettings.maxOutputTokens.toLocaleString()} tokens · <strong>GPU memory target:</strong> {localAiOverview.recommendedSettings.maxMemoryPercent}%</p>
      </div>
      <button class="secondary" type="button" onclick={applyRecommendedLocalAiSettings} disabled={localAiSaving || localAiInstallRunning}>{localAiSaving ? 'Saving…' : 'Apply recommended resource settings'}</button>
    </section>
    <section class="application-preparation">
      <h3>AI data access permissions</h3>
      <p class="fine-print">These permissions control which confirmed profile and job fields are included in each AI request. Disabled categories are omitted from the prompt and its audit record. The current document draft is included because Maxer must give the model the text it is asked to revise.</p>
      <div class="form-grid">
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeJobDescription} /> Include job posting details and requirements</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeExperience} /> Include professional summary and work history</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeSkills} /> Include confirmed skills</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeEducation} /> Include education</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeCertifications} /> Include certifications</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeProjects} /> Include projects</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeVolunteerExperience} /> Include volunteer experience</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeAwards} /> Include awards</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.includeLanguages} /> Include languages</label>
      </div>
      <h3>Allowed AI operations</h3>
      <p class="fine-print">Choose which edits the model may propose. Each operation also requires its matching data-access category: summaries and experience require work-history access, while skills reordering requires skills access. Turning off either layer prevents that field from being sent as an editing target and leaves it unchanged in the saved draft.</p>
      <div class="form-grid">
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.allowResumeSummaryEditing} disabled={!localAiSettings.includeExperience} /> Rewrite resume professional summaries</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.allowResumeExperienceEditing} disabled={!localAiSettings.includeExperience} /> Rewrite existing resume experience bullets</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.allowResumeSkillsEditing} disabled={!localAiSettings.includeSkills} /> Reorder existing resume skills (cannot add or rename skills)</label>
        <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.allowCoverLetterEditing} /> Edit cover-letter drafts</label>
      </div>
      <p class="fine-print">Maxer does not give the model direct access to your filesystem, shell, browser, employer accounts, email, application submission, or arbitrary tools. The model returns a proposed document edit; Maxer validates claims and requires you to review and accept the result. Custom model code and the llama.cpp runtime still run with Maxer's operating-system permissions.</p>
    </section>
    {#if localAiSettings.modelId === 'custom'}
      <div class="form-grid">
        <label>Existing GGUF model file path
          <input bind:value={localAiSettings.customModelPath} maxlength="4096" placeholder="/absolute/path/to/model.gguf" />
        </label>
        <label>Approved GGUF SHA-256
          <input bind:value={localAiSettings.customModelSha256} maxlength="64" pattern="[a-fA-F0-9]{64}" placeholder="64-character SHA-256" />
        </label>
        <label>Model display name
          <input bind:value={localAiSettings.customModelName} maxlength="80" placeholder="My local model" />
        </label>
      </div>
      <p class="fine-print">Custom models must be regular GGUF files accessible to the Maxer process. Enter the SHA-256 from a trusted source; Maxer checks it when saving and again before launch. The file is not copied or deleted by Maxer.</p>
    {:else}
      {#if selectedLocalAiModelInstalled}
        <p class="notice" role="status">This catalog model already exists in Maxer's legacy model directory and will be used in place.</p>
      {:else}
        <p class="fine-print">Use the AI Model Setup Wizard above to install a supported catalog model. Existing GGUF files can also be selected from the detector or entered below.</p>
      {/if}
      <p class="fine-print">The model file is read from its original location; Maxer does not create a second copy.</p>
    {/if}
    <div class="form-grid">
      <label>Existing llama.cpp runtime path
        <input bind:value={localAiSettings.runtimePath} maxlength="4096" placeholder="/usr/bin/llama-server or another existing executable" />
      </label>
      <label>Approved executable SHA-256
        <input bind:value={localAiSettings.runtimeSha256} maxlength="64" pattern="[a-fA-F0-9]{64}" placeholder="64-character SHA-256" disabled={!localAiSettings.runtimePath || localAiSettings.runtimePath.startsWith(localAiOverview.storage.path + '/local-ai/runtime/')} />
      </label>
      <div>
        <p class="fine-print">Custom executables are not launched until this hash matches the file. Linux/macOS: <code>sha256sum</code> or <code>shasum -a 256</code>. Windows: <code>Get-FileHash -Algorithm SHA256</code>. Maxer checks the hash again immediately before launch.</p>
        <p class="fine-print">Selected runtime: {localAiOverview.runtimeInstalled ? localAiOverview.runtimePath : 'No executable selected'}</p>
      </div>
    </div>
    <section class="application-preparation">
      <h3>Duplicated source-profile retention</h3>
      <p class="fine-print">Each tailored resume and cover letter stores a source-profile snapshot so its original facts can be checked later. Purging removes only those duplicate snapshots. The current confirmed profile, saved document text, and revision history remain. AI editing is disabled for a document after its source snapshot is purged; generate a new document to use AI again.</p>
      <label>Keep duplicated profile snapshots for
        <select bind:value={snapshotRetentionDays} disabled={snapshotRetentionBusy}>
          <option value={30}>30 days</option>
          <option value={90}>90 days</option>
          <option value={365}>365 days</option>
        </select>
      </label>
      <button class="secondary" type="button" onclick={purgeOldProfileSnapshots} disabled={snapshotRetentionBusy}>{snapshotRetentionBusy ? 'Purging…' : 'Purge older profile snapshots'}</button>
      {#if snapshotRetentionNotice}<p class="notice" role="status">{snapshotRetentionNotice}</p>{/if}
      {#if snapshotRetentionError}<p class="error" role="alert">{snapshotRetentionError}</p>{/if}
      <h3>AI document-processing history</h3>
      <p class="fine-print">Each AI request records its provider, model, document, data categories, SHA-256 hash of the submitted payload, and success or failure. The submitted resume content is not displayed here.</p>
      <button class="secondary" type="button" onclick={loadAiConsentHistory} disabled={aiConsentLoading}>{aiConsentLoading ? 'Loading history…' : 'Load AI processing history'}</button>
      {#if aiConsentError}<p class="error" role="alert">{aiConsentError}</p>{/if}
      {#if aiConsentEvents.length}
        <ul class="preparation-list">
          {#each aiConsentEvents as event (event.id)}
            <li>
              <strong>{event.documentType === 'resume' ? 'Resume' : 'Cover letter'} · {event.provider} · {event.model}</strong>
              <p class="fine-print">{event.outcome} · {new Date(event.consentedAt).toLocaleString()}</p>
              <p class="fine-print">Data: {event.dataCategories.join(', ')}</p>
              <p class="fine-print">Payload SHA-256: <code>{event.payloadHash}</code></p>
              {#if event.failureCategory}<p class="fine-print">Failure category: {event.failureCategory}</p>{/if}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="fine-print">No AI document requests have been recorded in this workspace, or load the history to check.</p>
      {/if}
    </section>
    <section class="application-preparation">
      <h3>Optional local search grounding</h3>
      <p class="fine-print">Connect to a SearXNG instance running on this computer. When enabled, Maxer sends only the employer and job-title query to that search service, then gives returned snippets to the model as untrusted background context. Resume contents are not sent to SearXNG, and retrieved claims are never treated as evidence about your experience.</p>
      <label class="check-option"><input type="checkbox" bind:checked={localAiSettings.searchEnabled} /> Use local SearXNG search results as optional context</label>
      <label>SearXNG loopback endpoint
        <input bind:value={localAiSettings.searchEndpoint} maxlength="2048" placeholder="http://127.0.0.1:8080" />
      </label>
    </section>
    {#if localAiInstallRunning}
      <section class="application-preparation" aria-live="polite">
        <p><strong>Installing {localAiOverview.install?.phase ?? 'local AI'}</strong></p>
        <p class="fine-print">{localAiOverview.install?.message}</p>
        <progress value={localAiProgress} max="100"></progress>
        {#if localAiOverview.install?.totalBytes}
          <p class="fine-print">{(localAiOverview.install.downloadedBytes / 1024 / 1024).toFixed(0)} MB of {(localAiOverview.install.totalBytes / 1024 / 1024).toFixed(0)} MB · {localAiProgress}%</p>
        {/if}
      </section>
    {:else if localAiOverview.install?.status === 'failed'}
      <p class="error" role="alert">{localAiOverview.install.error ?? localAiOverview.install.message}</p>
    {/if}
    {#if localAiNotice}<p class="notice" role="status">{localAiNotice}</p>{/if}
    {#if localAiError}<p class="error" role="alert">{localAiError}</p>{/if}
    <div class="job-actions">
      <button class="primary" type="button" onclick={saveLocalAiSettings} disabled={localAiSaving || localAiInstallRunning}>{localAiSaving ? 'Saving…' : 'Save AI settings'}</button>
      <button class="secondary" type="button" onclick={testLocalAi} disabled={localAiTesting || !localAiOverview.providerInfo.available}>{localAiTesting ? 'Testing…' : localAiSettings.provider === 'local' ? 'Test local model' : 'Test external provider'}</button>
      <button class="secondary" type="button" onclick={() => refreshLocalAi()} disabled={localAiInstallRunning}>Refresh hardware and status</button>
      <button class="danger-button" type="button" onclick={removeManagedLocalAi} disabled={localAiInstallRunning}>Remove downloaded AI files</button>
    </div>
    <p class="fine-print">The sampling and reasoning controls are applied to local inference. OpenAI API output limits are applied separately; the external provider may not support every local sampling option. Full power mode can use more CPU, GPU memory, and battery. The context and memory settings are targets rather than hard operating-system memory limits. Custom GGUF models and executable paths run with the same access rights as Maxer.</p>
  </section>
</DisclosureSection>
  <DisclosureSection id="settings-scheduled-search" title="Automatic source crawling" summary={scheduleEnabled ? 'On · tiered background crawl' : 'Off · enable for automatic source updates'} tier="more">
<section class="panel" id="scheduled-search">
    <h2>Automatic source crawling</h2>
      <p class="muted">The separate worker crawls enabled boards one at a time, prioritizing active employers. Hot boards refresh at the selected interval, active boards daily, and quiet boards weekly. Newly enabled boards are queued automatically; repeated failures back off instead of being retried continuously.</p>
      <p class="fine-print">{data.schedule.workerActive ? 'Worker detected' : 'Worker not detected — start it with npm run worker.'}</p>
      {#if data.schedule.lastCompletedAt}<p class="fine-print">Last board crawl: {new Date(data.schedule.lastCompletedAt).toLocaleString()}</p>{/if}
      {#if data.schedule.lastError}<p class="error">Last worker error: {data.schedule.lastError}</p>{/if}
      <form class="schedule-form" onsubmit={saveSchedule}>
        <label class="check-option"><input type="checkbox" bind:checked={scheduleEnabled} /> Enable automatic source crawling</label>
        <label>Hot-board refresh interval
          <select bind:value={intervalMinutes}>
            <option value={60}>Every hour</option>
            <option value={360}>Every 6 hours</option>
            <option value={720}>Every 12 hours</option>
            <option value={1440}>Daily</option>
            <option value={10080}>Weekly</option>
          </select>
        </label>
        {#if data.schedule.nextRunAt}<p class="fine-print">Next run: {new Date(data.schedule.nextRunAt).toLocaleString()}</p>{/if}
        {#if scheduleNotice}<p class="notice" role="status">{scheduleNotice}</p>{/if}
        {#if scheduleError}<p class="error" role="alert">{scheduleError}</p>{/if}
        <button class="secondary" type="submit" disabled={scheduleSaving}>{scheduleSaving ? 'Saving…' : 'Save schedule'}</button>
    </form>
  </section>
</DisclosureSection>
  <form class="preferences-form" id="search-settings" onsubmit={save}>
    <section class="panel" id="security-lock-settings">
      <h2>Automatic locking</h2>
      <p class="muted">Choose how long Maxer and the credential vault may remain idle before locking. Set either to Never to disable its inactivity timer.</p>
      <div class="form-grid">
        <label for="session-idle-timeout">Maxer workspace lock
          <select id="session-idle-timeout" bind:value={sessionIdleTimeoutMinutes}>
            <option value={0}>Never · until logout or 12-hour session expiry</option>
            <option value={5}>5 minutes</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes · default</option><option value={60}>1 hour</option><option value={120}>2 hours</option>
          </select>
        </label>
        <label for="vault-idle-timeout">Credential vault lock
          <select id="vault-idle-timeout" bind:value={vaultIdleTimeoutMinutes}>
            <option value={0}>Never · until logout or manual lock</option>
            <option value={5}>5 minutes · default</option><option value={10}>10 minutes</option><option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={60}>1 hour</option><option value={120}>2 hours</option>
          </select>
        </label>
      </div>
      <p class="fine-print">Maxer sessions still expire after 12 hours even when idle locking is disabled. The vault still locks on logout and continues to require recent master-password or recovery-key authentication for sensitive credential actions.</p>
    </section>
    <section class="panel" id="market-data-refresh-setting">
      <h2>National labor-market data</h2>
      <p class="muted">Choose the national or global dataset used by Insights. U.S. BLS provides detailed occupation-level projections. World Bank / ILO indicators cover the world or a selected country.</p>
      <label>Data source
        <select bind:value={marketDataProvider}>
          <option value="bls">United States · BLS occupation projections</option>
          <option value="world-bank">World Bank / ILO · world and country indicators</option>
        </select>
      </label>
      {#if marketDataProvider === 'world-bank'}
        <label>Geographic dataset
          <select bind:value={marketDataScope}>
            <option value="world">World aggregate</option>
            <option value="country">Select a country</option>
          </select>
        </label>
        {#if marketDataScope === 'country'}
          <label>Country
            <select bind:value={marketDataCountryCode}>
              {#each data.marketCountries as country}
                <option value={country.code}>{country.name} ({country.code})</option>
              {/each}
            </select>
          </label>
        {/if}
        <p class="fine-print">World Bank labor indicators include unemployment, youth unemployment, labor-force participation, employment-to-population ratio, and employment by broad sector. Most are ILO modelled estimates. They are not vacancy counts or occupation-specific forecasts.</p>
      {:else}
        <p class="fine-print">BLS provides detailed U.S. occupation projections, annual openings, employment estimates, and wages. It does not represent job listings or labor markets outside the United States.</p>
      {/if}
      <label>Refresh interval
        <select bind:value={marketDataRefreshHours}>
          <option value={6}>Every 6 hours</option><option value={12}>Every 12 hours</option><option value={24}>Every 24 hours</option><option value={168}>Every week</option><option value={720}>Every month</option>
        </select>
      </label>
      <p class="fine-print">The interval controls when Maxer rechecks the selected source. These datasets update on their own release calendars; checking more frequently does not make the underlying statistics newer. The Maxer worker must be running for background refreshes.</p>
    </section>
    <section class="panel" id="auto-tailoring-setting">
      <h2>Application preparation</h2>
      <p class="muted">Automatically create and select a confirmed job-specific resume whenever you use Auto Apply. Maxer uses only your confirmed profile and will not add unverified qualifications.</p>
      <label class="check-option"><input type="checkbox" checked={autoTailorApplications} onchange={(event) => saveApplicationPreparationPreference('autoTailorApplications', event.currentTarget.checked)} /> Automatically tailor and select a job-specific resume for Auto Apply</label>
      <p class="fine-print">Uses your confirmed profile only. When enabled, Maxer confirms the generated version for that application and attaches that selected version where the employer permits it.</p>
      <label class="check-option"><input type="checkbox" checked={browserHeadless} onchange={(event) => saveApplicationPreparationPreference('browserHeadless', event.currentTarget.checked)} /> Run Auto Apply browser sessions headlessly</label>
      <p class="fine-print">Headless sessions have no visible browser window. Maxer pauses when required information or human verification needs you; switch to visible mode to complete it. This setting does not bypass site restrictions or challenges.</p>
      <label for="application-browser-channel">Browser
        <select id="application-browser-channel" value={browserChannel} onchange={(event) => saveBrowserChannel(event.currentTarget.value as BrowserChannel)}>
          <option value="chromium">Playwright-managed Chromium</option>
          <option value="chrome">Installed Google Chrome</option>
          <option value="msedge">Installed Microsoft Edge</option>
        </select>
      </label>
      <p class="fine-print">Chrome and Edge must already be installed. Maxer uses an isolated application profile, not your regular personal browser profile. Firefox and WebKit are not enabled because the current application workflow depends on Chromium-specific request controls.</p>
      <label class="check-option"><input type="checkbox" checked={browserTorEnabled} onchange={(event) => saveBrowserTorEnabled(event.currentTarget.checked)} /> Route assisted browser traffic through my local Tor service</label>
      <label for="application-tor-socks-port">Local Tor SOCKS5 port
        <input id="application-tor-socks-port" type="number" min="1" max="65535" step="1" value={browserTorPort} onchange={(event) => saveBrowserTorPort(event.currentTarget.valueAsNumber)} />
      </label>
      <p class="fine-print">Uses a Tor service you have already installed and started on this computer. Default Tor SOCKS port: 9050; Tor Browser commonly uses 9150. Maxer connects only to 127.0.0.1 and never starts or reconfigures Tor. With this enabled, browser connections and DNS use Tor; if Tor is unavailable, the session fails with no direct-network fallback. Tor can be slower, and some employers block Tor exit nodes. Employer allowlists, permissions, verification pauses, and submission confirmations still apply. Tor routing requires the Playwright browser driver; the experimental Nodriver runtime will stop with an explanatory error.</p>
      <label class="check-option"><input type="checkbox" checked={browserDebugEnabled} onchange={(event) => saveApplicationPreparationPreference('browserDebugEnabled', event.currentTarget.checked)} /> Enable browser and Auto Apply debug logging</label>
      <p class="fine-print">Records navigation decisions, detected form controls, automation steps, pauses, and errors. Logs are kept in a bounded in-memory buffer and cleared when the server restarts. Field values, screening answers, credentials, cookies, and file contents are excluded.</p>
      <div class="stack-sm">
        <div class="row-wrap"><strong>Browser debugger</strong><span class="fine-print">{browserDebugEntries.length} log entries</span></div>
        <div class="button-row"><button type="button" class="button secondary" onclick={loadBrowserDebugLogs}>Refresh logs</button><button type="button" class="button secondary" onclick={copyBrowserDebugLogs} disabled={!browserDebugEntries.length}>Copy logs</button><button type="button" class="button secondary" onclick={exportBrowserDebugLogs} disabled={!browserDebugEntries.length}>Export .ndjson</button><button type="button" class="button secondary" onclick={clearBrowserDebugLogs} disabled={!browserDebugEntries.length}>Clear</button></div>
        {#if browserDebugError}<p class="error" role="alert">{browserDebugError}</p>{/if}
        <pre class="debug-log-viewer">{browserDebugEntries.slice(-150).map(entry => entry.timestamp + ' [' + entry.level + '] ' + entry.scope + ': ' + entry.event + (entry.details ? ' ' + JSON.stringify(entry.details) : '')).join(String.fromCharCode(10)) || 'No debug entries yet. Enable logging, then run Auto Apply.'}</pre>
      </div>
      <label class="check-option"><input type="checkbox" checked={autoUseReviewedApplicationAnswers} onchange={(event) => saveApplicationPreparationPreference('autoUseReviewedApplicationAnswers', event.currentTarget.checked)} /> Reuse previously reviewed screening answers when the employer asks the same question</label>
      <p class="fine-print">Only encrypted answers you previously wrote and marked as reviewed are eligible, and the employer board must permit both screening assistance and autofill. Matching is exact to the current question and its choices. New questions, changed choices, and unanswered required fields still pause Auto Apply. This does not invent or infer eligibility, demographic, or legal answers.</p>
      {#if applicationPreparationSaving}<p class="fine-print" role="status">Saving application preparation settings…</p>{:else if applicationPreparationNotice}<p class="fine-print" role="status">{applicationPreparationNotice}</p>{/if}
      {#if applicationPreparationError}<p class="error" role="alert">{applicationPreparationError}</p>{/if}
    </section>
    <DisclosureSection id="settings-search-intent" title="Role and keyword preferences" summary={(targetTitlesText.trim() ? splitTerms(targetTitlesText).length + ' target titles' : 'No target titles') + ' · ' + (requiredKeywordsText.trim() ? splitTerms(requiredKeywordsText).length + ' required terms' : 'No required terms')} tier="more">
<section class="panel">
      <h2>Search intent and relevance</h2>
      <p class="muted">Use these to discover roles and rank them against your confirmed resume. Target titles improve relevance; required and excluded terms are hard filters. No screening or eligibility answers are generated from these settings.</p>
      <label>General search terms
        <input bind:value={searchQuery} maxlength="120" placeholder="customer support, operations, entry-level" />
      </label>
      <label>Target job titles (one per line)
        <textarea bind:value={targetTitlesText} rows="3" placeholder="Customer Service Representative&#10;Operations Associate&#10;Administrative Assistant"></textarea>
      </label>
      <div class="form-grid">
        <label>Must-have keywords (every term must appear)
          <textarea bind:value={requiredKeywordsText} rows="3" placeholder="full-time&#10;customer service"></textarea>
        </label>
        <label>Preferred keywords (boost matching jobs)
          <textarea bind:value={preferredKeywordsText} rows="3" placeholder="training provided&#10;career growth"></textarea>
        </label>
        <label>Exclude keywords
          <textarea bind:value={excludedKeywordsText} rows="3" placeholder="commission only&#10;unpaid"></textarea>
        </label>
      </div>
      <label>Maximum posting age
        <select bind:value={maxPostingAgeDays}>
          <option value={null}>Any age</option>
          <option value={1}>Past 24 hours</option>
          <option value={3}>Past 3 days</option>
          <option value={7}>Past 7 days</option>
          <option value={14}>Past 14 days</option>
          <option value={30}>Past 30 days</option>
          <option value={90}>Past 90 days</option>
        </select>
      </label>
      <label class="check-option"><input type="checkbox" bind:checked={maxPostingAgeHard} /> Exclude postings older than this limit (otherwise rank them lower)</label>
      <h3>Hard and soft filters</h3>
      <p class="muted">Must-have and excluded keywords above remain hard filters. Soft requirements and soft exclusions affect ranking but never automatically remove a listing.</p>
      <div class="form-grid">
        <label>Soft requirements (ranking penalty when missing)
          <textarea bind:value={softRequiredKeywordsText} rows="3" placeholder="customer support experience&#10;Excel"></textarea>
        </label>
        <label>Soft exclusions (ranking penalty when present)
          <textarea bind:value={softExcludedKeywordsText} rows="3" placeholder="commission-based&#10;weekend work"></textarea>
        </label>
      </div>
      <h3>Company preferences</h3>
      <div class="form-grid">
        <label>Allowed companies (hard allow-list; leave blank for any employer)
          <textarea bind:value={allowedCompaniesText} rows="2" placeholder="Company A&#10;Company B"></textarea>
        </label>
        <label>Preferred companies (ranking boost)
          <textarea bind:value={preferredCompaniesText} rows="2" placeholder="Company C&#10;Company D"></textarea>
        </label>
        <label>Blocked companies (hard exclusion)
          <textarea bind:value={blockedCompaniesText} rows="2" placeholder="Company E"></textarea>
        </label>
      </div>
      <h3>Preferred industries</h3>
      <div class="check-grid">
        {#each [
          ['healthcare','Healthcare'],['technology','Technology'],['finance','Finance'],
          ['education','Education'],['retail','Retail'],['logistics','Logistics'],
          ['manufacturing','Manufacturing'],['hospitality','Hospitality'],['construction','Construction'],
          ['government','Government'],['professional_services','Professional services'],
          ['cleaning_facilities','Cleaning and facilities']
        ] as industry}
          <label class="check-option"><input type="checkbox" bind:group={preferredIndustries} value={industry[0]} /> {industry[1]}</label>
        {/each}
      </div>
      <h3>Preferred shifts</h3>
      <div class="check-grid">
        <label class="check-option"><input type="checkbox" bind:group={preferredShifts} value="day" /> Day</label>
        <label class="check-option"><input type="checkbox" bind:group={preferredShifts} value="evening" /> Evening</label>
        <label class="check-option"><input type="checkbox" bind:group={preferredShifts} value="overnight" /> Overnight</label>
        <label class="check-option"><input type="checkbox" bind:group={preferredShifts} value="weekend" /> Weekend</label>
        <label class="check-option"><input type="checkbox" bind:group={preferredShifts} value="flexible" /> Flexible / rotating</label>
      </div>
      <label class="check-option"><input type="checkbox" bind:checked={maxCommuteHard} /> Exclude jobs above my commute limit</label>
      <label class="check-option"><input type="checkbox" bind:checked={workArrangementHard} /> Require my selected work arrangement</label>
      <label class="check-option"><input type="checkbox" bind:checked={preferredIndustriesHard} /> Require one of my preferred industries</label>
      <label class="check-option"><input type="checkbox" bind:checked={preferredShiftsHard} /> Require one of my preferred shifts when a schedule is disclosed</label>
      <label>Maximum estimated one-way commute
        <select bind:value={maxCommuteMinutes}>
          <option value={15}>15 minutes</option>
          <option value={30}>30 minutes</option>
          <option value={45}>45 minutes</option>
          <option value={60}>60 minutes</option>
          <option value={90}>90 minutes</option>
          <option value={120}>120 minutes</option>
          <option value={180}>No practical limit (180 minutes)</option>
        </select>
      </label>
      <h3>Source permission defaults</h3>
      <p class="muted">Set the workspace defaults for ATS boards, public career pages, and custom RSS, Atom, or JSON feeds. Each source can inherit these choices or use its own overrides on the Sources page. Defaults never approve a protected source or replace its required permission evidence and review. Employer-specific browser and application permissions remain separately controlled under Application Sessions.</p>
      <div class="form-grid">
        {#each sourcePermissionGroups as group}
          <fieldset class="panel">
            <legend>{group.label}</legend>
            {#each group.permissions as permission}
              <label class="check-option">
                <input type="checkbox" bind:checked={sourceAccessDefaults[permission.capability]} />
                {permission.label}
              </label>
            {/each}
          </fieldset>
        {/each}
      </div>
      {#if sourceDefaultsNotice}<p class="notice" role="status">{sourceDefaultsNotice}</p>{/if}
      {#if sourceDefaultsError}<p class="error" role="alert">{sourceDefaultsError}</p>{/if}
      <button class="secondary" type="button" onclick={saveSourcePermissionDefaults} disabled={sourceDefaultsSaving}>{sourceDefaultsSaving ? 'Saving…' : 'Save source defaults'}</button>
      <h3>Employer board permission defaults</h3>
      <p class="muted">These are the default capabilities for employer boards in Maxer, not employer-issued authorization. Existing and newly added boards inherit these settings unless you save a board-specific override in the employer permissions editor. Changes here update inherited boards only; overrides remain unchanged. Automatic submission is available as an optional default, but every application still requires a fresh final review and your separate approval. Destination terms and restrictions still apply.</p>
      <div class="account-card-actions" aria-label="Permission presets">
        <button class="secondary" type="button" onclick={() => applyPermissionPreset('safe')}>Safe</button>
        <button class="secondary" type="button" onclick={() => applyPermissionPreset('assist')}>Assist</button>
        <button class="secondary" type="button" onclick={() => applyPermissionPreset('auto')}>Auto</button>
      </div>
      <p class="fine-print">Safe opens employer pages only. Assist also autofills approved contact fields, attaches selected documents, and supports screening assistance. Auto additionally enables the submission capability; it does not bypass employer overrides, live-form checks, or per-application final review and approval. Each preset still requires your explicit confirmation and save.</p>
      <fieldset class="panel">
        <legend>Default capabilities for inherited employer boards</legend>
        {#each applicationPermissionOptions as permission}
          <label class="check-option">
            <input type="checkbox" value={permission.capability} bind:group={applicationPermissionDefaults} onchange={() => applicationPermissionDefaultsConfirmed = false} />
            {permission.label}
          </label>
        {/each}
      </fieldset>
      <label class="check-option"><input type="checkbox" bind:checked={applicationPermissionDefaultsConfirmed} /> I understand these defaults apply to existing and future boards that inherit workspace permissions. Board-specific overrides are not changed. I will use enabled capabilities only where permitted, and personally review and approve each automatic submission.</label>
      {#if applicationPermissionDefaultsNotice}<p class="notice" role="status">{applicationPermissionDefaultsNotice}</p>{/if}
      {#if applicationPermissionDefaultsError}<p class="error" role="alert">{applicationPermissionDefaultsError}</p>{/if}
      <button class="secondary" type="button" onclick={saveApplicationPermissionDefaults} disabled={applicationPermissionDefaultsSaving || !applicationPermissionDefaultsConfirmed}>{applicationPermissionDefaultsSaving ? 'Saving…' : 'Save workspace defaults'}</button>
      <h3>Application workflow defaults</h3>
      <p class="muted">Remember your resume template and queue limits, and choose when follow-up reminders should be scheduled after a submission.</p>
      <div class="form-grid">
        <label>Default resume template
          <select bind:value={workflowPreferences.lastTemplate}>
            <option value="ats">ATS compatible</option>
            <option value="modern">Modern</option>
            <option value="compact">Compact</option>
            <option value="executive">Executive</option>
          </select>
        </label>
        <label>Default queue daily quota
          <input type="number" min="1" max="25" step="1" bind:value={workflowPreferences.queueDailyQuota} />
        </label>
        <label>Default queue concurrency
          <select bind:value={workflowPreferences.queueMaxConcurrency}>
            <option value={1}>1 at a time</option>
            <option value={2}>2 at a time</option>
          </select>
        </label>
        <label>Follow-up reminder after applying
          <select bind:value={workflowPreferences.followUpDays}>
            <option value={3}>3 days</option>
            <option value={5}>5 days</option>
            <option value={7}>7 days</option>
            <option value={10}>10 days</option>
            <option value={14}>14 days</option>
          </select>
        </label>
      </div>
      {#if workflowPreferencesNotice}<p class="notice" role="status">{workflowPreferencesNotice}</p>{/if}
      {#if workflowPreferencesError}<p class="error" role="alert">{workflowPreferencesError}</p>{/if}
      <button class="secondary" type="button" onclick={saveWorkflowPreferences} disabled={workflowPreferencesSaving}>{workflowPreferencesSaving ? 'Saving…' : 'Save workflow defaults'}</button>
      <h3>Match scoring presets</h3>
      <p class="muted">Choose a ready-to-use scoring profile. Presets update and save the built-in signals immediately, recalculate match scores, and leave your custom signals untouched. Fine-grained weights and custom signals remain available under Advanced match scoring.</p>
      <div class="form-grid">
        {#each MATCH_SCORING_PRESETS as preset (preset.id)}
          <div class="panel">
            <strong>{preset.label}</strong>
            <p class="fine-print">{preset.description}</p>
            <button class="secondary" type="button" onclick={() => useMatchScoringPreset(preset.id)} disabled={matchPresetSaving}>{matchPresetSaving ? 'Applying…' : 'Use preset'}</button>
          </div>
        {/each}
      </div>
      {#if matchPresetNotice}<p class="notice" role="status">{matchPresetNotice}</p>{/if}
      {#if matchPresetError}<p class="error" role="alert">{matchPresetError}</p>{/if}
      <DisclosureSection id="settings-match-signals" title="Advanced match scoring" summary="Tune individual scoring signals and define custom signals" tier="advanced">
        <h3>Match score signals</h3>
        <p class="muted">These signals calculate each job’s match score. Higher weights have more influence; disabled or zero-weight signals are ignored. Qualification fit compares required skills, education, credentials, and dated, role-relevant experience. A confirmed shortfall in a required experience or education threshold can cap the score at 49. Missing keyword evidence lowers fit but is not treated as proof that you are unqualified; unknown evidence also lowers match confidence.</p>
        <div class="form-grid">
          {#each matchScoringSignals as signal (signal.id)}
            <div class="panel">
              <label class="check-option"><input type="checkbox" bind:checked={signal.enabled} /> {signal.label}</label>
              <label>Priority weight · {signal.weight}
                <input type="range" min="0" max="100" step="1" bind:value={signal.weight} />
              </label>
              {#if signal.type === 'custom'}
                <label>Signal name
                  <input bind:value={signal.label} maxlength="60" />
                </label>
                <label>Match terms (one per line)
                  <textarea rows="2" value={(signal.terms ?? []).join('\n')} oninput={(event) => updateMatchSignalTerms(signal.id, event.currentTarget.value)}></textarea>
                </label>
                <button class="quiet-button" type="button" onclick={() => removeMatchSignal(signal.id)}>Remove signal</button>
              {/if}
            </div>
          {/each}
        </div>
        <div class="form-grid">
          <label>Custom signal name
            <input bind:value={newMatchSignalLabel} maxlength="60" placeholder="Portfolio work" />
          </label>
          <label>Terms to detect (one per line)
            <textarea bind:value={newMatchSignalTerms} rows="2" maxlength="1200" placeholder="portfolio\ncase study\nshipped design"></textarea>
          </label>
        </div>
        {#if matchSignalError}<p class="error" role="alert">{matchSignalError}</p>{/if}
        <button class="secondary" type="button" onclick={addMatchSignal}>Add custom signal</button>
      </DisclosureSection>
      <h3>Recommendation ranking</h3>
      <p class="muted">These controls change how Maxer orders eligible jobs. They never override your hard exclusions.</p>
      <label>Prioritize
        <select bind:value={recommendationFocus}>
          <option value="balanced">Balanced match</option>
          <option value="relevance">Role relevance</option>
          <option value="pay">Higher pay</option>
          <option value="commute">Shorter commute</option>
        </select>
      </label>
      <label class="check-option"><input type="checkbox" bind:checked={includeStretchRoles} /> Include adjacent stretch roles</label>
      <label>Explore adjacent roles · {recommendationExplorationPercent}%
        <input type="range" min="0" max="30" step="5" bind:value={recommendationExplorationPercent} />
      </label>
      <p class="fine-print">Exploration reserves a small part of recommendations for qualified roles outside your usual title patterns. Set it to 0% to turn exploration off.</p>

      <h3>Ranking weights</h3>
      <p class="muted">Adjust how much each signal contributes to the recommendation score. Available signals are normalized automatically when a listing has missing data.</p>
      <div class="form-grid">
        <label>Role relevance · {recommendationRelevanceWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationRelevanceWeight} />
        </label>
        <label>Qualification fit · {recommendationQualificationWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationQualificationWeight} />
        </label>
        <label>Pay · {recommendationPayWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationPayWeight} />
        </label>
        <label>Commute · {recommendationCommuteWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationCommuteWeight} />
        </label>
        <label>Freshness · {recommendationFreshnessWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationFreshnessWeight} />
        </label>
        <label>Employer affinity · {recommendationCompanyWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationCompanyWeight} />
        </label>
        <label>Listing quality · {recommendationQualityWeight}
          <input type="range" min="0" max="100" step="1" bind:value={recommendationQualityWeight} />
        </label>
      </div>
      <h3>Diversity and exploration</h3>
      <div class="form-grid">
        <label>Maximum jobs per employer
          <select bind:value={recommendationMaxPerCompany}>
            {#each [1,2,3,4,5] as count}<option value={count}>{count}</option>{/each}
          </select>
        </label>
        <label>Maximum jobs per source
          <select bind:value={recommendationMaxPerSource}>
            {#each [1,2,3,4,5,6,8,10] as count}<option value={count}>{count}</option>{/each}
          </select>
        </label>
        <label>Exploration strategy
          <select bind:value={recommendationExplorationStrategy}>
            <option value="balanced">Balanced discovery</option>
            <option value="adjacent-careers">Related careers first</option>
            <option value="new-employers">New employers first</option>
            <option value="skill-expansion">Transferable skills first</option>
          </select>
        </label>
        <label>Listing risk tolerance
          <select bind:value={recommendationQualityTolerance}>
            <option value="strict">Strict · stronger risk penalty</option>
            <option value="balanced">Balanced</option>
            <option value="inclusive">Inclusive · softer risk penalty</option>
          </select>
        </label>
      </div>
      <h3>Learning and history</h3>
      <div class="form-grid">
        <label>Behavior influence half-life
          <select bind:value={recommendationBehaviorDecayDays}>
            <option value={30}>30 days</option><option value={90}>90 days</option>
            <option value={180}>180 days</option><option value={365}>365 days</option><option value={730}>730 days</option>
          </select>
        </label>
        <label>Feedback influence half-life
          <select bind:value={recommendationFeedbackDecayDays}>
            <option value={7}>7 days</option><option value={30}>30 days</option>
            <option value={60}>60 days</option><option value={120}>120 days</option>
            <option value={365}>365 days</option><option value={730}>730 days</option>
          </select>
        </label>
      </div>
      <p class="fine-print">Behavior decay controls how quickly saved and advanced application history loses influence. Feedback decay independently controls how long explicit dismissal reasons affect future ranking.</p>
      <div class="job-actions">
        <button class="secondary" type="button" disabled={recommendationSignalResetBusy} onclick={() => resetRecommendationSignals('behavior')}>Reset behavior signals</button>
        <button class="secondary" type="button" disabled={recommendationSignalResetBusy} onclick={() => resetRecommendationSignals('feedback')}>Reset feedback signals</button>
        <button class="danger-button" type="button" disabled={recommendationSignalResetBusy} onclick={() => resetRecommendationSignals('all')}>Reset all learning signals</button>
      </div>
      {#if recommendationSignalResetNotice}<p class="notice" role="status">{recommendationSignalResetNotice}</p>{/if}
      {#if recommendationSignalResetError}<p class="error" role="alert">{recommendationSignalResetError}</p>{/if}
      <h3>Local semantic matching</h3>
      <p class="muted">Nomic v1.5 compares job descriptions with your confirmed resume/profile on this device using its document/query task prefixes. Hybrid retrieval fuses FTS5 and semantic ranks. The semantic score weight starts at 15% and is calibrated locally from explicit saves, applications, hides, and negative feedback only after a balanced sample; it is bounded to 0–30%. It does not establish qualifications or override hard filters. Vectors remain in Maxer’s SQLite database.</p>
      <label class="check-option"><input type="checkbox" bind:checked={recommendationSemanticEnabled} /> Use local semantic matching in job search and recommendations</label>
      <div class="form-grid">
        <label>Embedding dimensions
          <select bind:value={recommendationEmbeddingDimensions}>
            <option value={768}>768 · full v1.5 vector</option>
            <option value={256}>256 · Matryoshka reduced storage</option>
          </select>
        </label>
        <div><strong>Local reranker</strong><label class="check-option"><input type="checkbox" bind:checked={recommendationRerankerEnabled} /> Enable optional top-50 local reranking</label><p class="fine-print">Off by default. Uses your confirmed profile and the local language model to reorder at most 50 existing results. It cannot change qualification evidence or add results.</p></div>
      </div>
      <div class="job-actions"><button class="secondary" type="button" onclick={saveLocalAiRetrievalPreferences} disabled={localRetrievalSaving}>{localRetrievalSaving ? "Saving…" : "Save retrieval settings"}</button></div>
      {#if localRetrievalNotice}<p class="notice" role="status">{localRetrievalNotice}</p>{/if}
      {#if localRetrievalError}<p class="error" role="alert">{localRetrievalError}</p>{/if}
      {#if recommendationSemanticStatus}
        <p class="fine-print">
          Runtime {recommendationSemanticStatus.runtimeInstalled ? 'installed' : 'not installed'} ·
          embedding model {recommendationSemanticStatus.modelInstalled ? 'installed' : 'not installed'} ·
          {recommendationSemanticStatus.indexedJobs.toLocaleString()} / {recommendationSemanticStatus.totalJobs.toLocaleString()} jobs indexed ·
          {recommendationSemanticStatus.pendingTasks} tasks pending
        </p>
      {:else}
        <p class="fine-print">Checking local semantic-search readiness…</p>
      {/if}
      <div class="job-actions">
        <button class="secondary" type="button" onclick={() => configureRecommendationSemantic('install')} disabled={recommendationSemanticBusy || !recommendationSemanticStatus?.modelInstalled}>
          {recommendationSemanticBusy ? 'Setting up…' : 'Use existing embedding model'}
        </button>
        <button class="secondary" type="button" onclick={() => configureRecommendationSemantic('index')} disabled={recommendationSemanticBusy || !recommendationSemanticStatus?.modelInstalled}>
          Queue indexing
        </button>
        <button class="quiet-button" type="button" onclick={refreshRecommendationSemanticStatus}>Refresh status</button>
      </div>
      {#if recommendationSemanticNotice}<p class="notice" role="status">{recommendationSemanticNotice}</p>{/if}
      {#if recommendationSemanticError}<p class="error" role="alert">{recommendationSemanticError}</p>{/if}

    </section>
</DisclosureSection>
    <DisclosureSection id="settings-location" title="Location filters" summary={(locationLabel || 'No search area') + ' · ' + radiusMiles + ' mile radius'} tier="more">
<section class="panel">
      <h2>Location</h2>
      <p class="muted">Enter a 5-digit ZIP to set the center for a metro-wide search. Supported Minnesota city names also resolve. Distances use offline Census area points and are approximate straight-line miles, not driving routes or street-level distances. Unknown locations remain eligible.</p>
      <div class="form-grid">
        <label>Search area
          <input bind:value={locationLabel} maxlength="120" required placeholder="Minneapolis–Saint Paul, MN" />
        </label>
        <label>ZIP code (recommended for radius filtering)
          <input bind:value={postalCode} inputmode="numeric" maxlength="5" pattern="[0-9]{5}" placeholder="55420" />
        </label>
        <label>Search radius
          <span class="input-suffix"><input type="number" bind:value={radiusMiles} min="1" max="150" required /><span>miles</span></span>
        </label>
      </div>
    </section>
</DisclosureSection>
    <DisclosureSection id="settings-employment" title="Employment preferences" summary={employmentTypes.length + ' employment types · ' + (includeRemote ? 'remote included' : 'remote excluded')} tier="more">
<section class="panel">
      <h2>Employment type</h2>
      <p class="muted">At least one type must be selected. Listings with unknown employment type remain eligible.</p>
      <div class="check-grid">
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="fulltime" /> Full-time</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="parttime" /> Part-time</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="internship" /> Internship</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="contract" /> Contract</label>
        <label class="check-option"><input type="checkbox" bind:group={employmentTypes} value="temporary" /> Temporary / seasonal</label>
      </div>
      <label class="check-option"><input type="checkbox" bind:checked={includeContract} /> Include identified contract, temporary, and seasonal roles</label>
      <label class="check-option"><input type="checkbox" bind:checked={includeGovernmentJobs} /> Include federal, state, and local government jobs</label>
      <label class="check-option"><input type="checkbox" bind:checked={includeRemote} /> Include remote positions</label>
      <label>Remote location restriction
        <select bind:value={remoteRegionPreference}>
          <option value="any">Any disclosed region</option>
          <option value="us-only">Remote roles explicitly limited to the United States</option>
        </select>
      </label>
      <p class="fine-print">Listings with undisclosed remote regions remain eligible. This filter only excludes remote jobs that explicitly state they are outside the United States.</p>
      <label>Preferred work arrangement
        <select bind:value={preferredWorkArrangement}>
          <option value="any">No preference</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>
      </label>
    </section>
</DisclosureSection>
    <DisclosureSection id="settings-compensation" title="Compensation and commute" summary={minimumPay ? '$' + minimumPay + ' / hour minimum' : 'No minimum pay filter'} tier="more">
<section class="panel">
      <h2>Compensation</h2>
      <p class="muted">The minimum is compared with confirmed USD hourly ranges when a provider supplies them. Jobs with unknown or overlapping pay remain eligible.</p>
      <label>Minimum hourly pay (USD)
        <span class="input-suffix"><span>$</span><input bind:value={minimumPay} type="number" min="0" step="0.01" placeholder="No minimum" /></span>
      </label>
      <label class="check-option"><input type="checkbox" bind:checked={minimumPayHard} /> Exclude jobs below this pay instead of only lowering their score</label>
      <div class="job-actions">
        <button class="secondary" type="button" onclick={refreshCurrencyRates} disabled={currencyRateSaving}>
          {currencyRateSaving ? 'Refreshing rates…' : 'Refresh international currency rates'}
        </button>
        {#if currencyRateStatus?.rateDate}
          <span class="fine-print">{currencyRateStatus.currencyCount} currencies · reference date {currencyRateStatus.rateDate}{currencyRateStatus.stale ? ' · stale' : ''}</span>
        {:else}
          <span class="fine-print">International salary conversion has not been initialized yet.</span>
        {/if}
      </div>
      {#if currencyRateNotice}<p class="notice" role="status">{currencyRateNotice}</p>{/if}
      {#if currencyRateError}<p class="error" role="alert">{currencyRateError}</p>{/if}
    </section>
</DisclosureSection>
    <button class="primary" type="submit" disabled={saving || employmentTypes.length === 0}>{saving ? 'Saving…' : 'Save preferences'}</button>
  </form>
  <DisclosureSection id="settings-search-presets" title="Saved search presets" summary={presets.length ? presets.length + ' saved presets' : 'No saved presets'} tier="more">
<section class="panel" id="saved-searches">
    <h2>Saved search presets</h2>
    <p class="muted">Presets capture your saved job wants and can also include the current dashboard filters. Use the dashboard's Save preset control to capture both together.</p>
    <div class="compact-form">
      <label>Preset name<input bind:value={presetName} maxlength="80" placeholder="Entry-level operations, local roles, remote support…" /></label>
      <button class="secondary" type="button" onclick={savePreset} disabled={!presetName.trim()}>Save current preferences</button>
      {#if presets.length}
        <label>Load preset<select bind:value={selectedPresetId}>{#each presets as preset}<option value={preset.id}>{preset.name}</option>{/each}</select></label>
        <button class="primary" type="button" onclick={loadPreset} disabled={!selectedPresetId}>Load preset</button>
        <div class="preparation-list">
          {#each presets as preset}
            <div class="job-actions"><span>{preset.name} · Updated {new Date(preset.updatedAt).toLocaleDateString()}</span><button class="quiet-button" type="button" onclick={() => deletePreset(preset.id)}>Delete</button></div>
          {/each}
        </div>
      {:else}
        <p class="fine-print">No saved presets yet.</p>
      {/if}
      {#if presetNotice}<p class="notice" role="status">{presetNotice}</p>{/if}
      {#if presetError}<p class="error" role="alert">{presetError}</p>{/if}
    </div>
  </section>
</DisclosureSection>
  <DisclosureSection id="settings-notifications" title="Notifications" summary={(notificationSettings.notifyNewJobs ? 'New job alerts on' : 'New job alerts off') + ' · ' + (notificationSettings.notifyActionRequired ? 'Review alerts on' : 'Review alerts off')} tier="more">
<section class="panel" id="notifications">
    <h2>Notifications</h2>
    <p class="muted">Maxer can alert you about new matching jobs and applications waiting for your review. Browser notifications appear in your computer's notification center while Maxer is open in this browser.</p>
    <label class="check-option"><input type="checkbox" bind:checked={notificationSettings.notifyNewJobs} /> Notify me when new matching jobs are found</label>
    <label class="check-option"><input type="checkbox" bind:checked={notificationSettings.notifyActionRequired} /> Notify me when an application needs my attention</label>
    <div class="job-actions">
      <button class="secondary" type="button" onclick={enableBrowserNotifications}>Enable browser / computer notifications</button>
      <label class="check-option"><input type="checkbox" checked={notificationSettings.browserEnabled} disabled /> Browser notifications enabled</label>
    </div>
    <h3>Email alerts</h3>
    <p class="fine-print">{data.emailDeliveryConfigured ? 'SMTP delivery is configured.' : 'Email delivery is not configured yet. Set MAXER_SMTP_HOST, MAXER_SMTP_PORT=465, MAXER_SMTP_USER, MAXER_SMTP_PASSWORD, and MAXER_SMTP_FROM in your local .env file.'}</p>
    <label>Email address for alerts<input type="email" bind:value={notificationSettings.emailAddress} maxlength="320" placeholder="you@example.com" /></label>
    <label class="check-option"><input type="checkbox" bind:checked={notificationSettings.emailEnabled} disabled={!data.emailDeliveryConfigured} /> Email me a digest of new jobs and action-required items</label>
    {#if notificationNotice}<p class="notice" role="status">{notificationNotice}</p>{/if}
    {#if notificationError}<p class="error" role="alert">{notificationError}</p>{/if}
    <button class="secondary" type="button" onclick={saveNotificationSettings} disabled={notificationSaving}>{notificationSaving ? 'Saving…' : 'Save notification settings'}</button>
  </section>
</DisclosureSection>
  <DisclosureSection id="settings-workspace-security" title="Advanced data controls" summary="Lock, export, or permanently delete local workspace data" tier="advanced" description="Exports contain private profile and resume information. Permanent deletion cannot be undone and cannot erase operating-system backups or snapshots.">
<section class="panel data-management" id="privacy">
    <h2>Workspace security</h2>
    <p class="muted">Lock Maxer when you are finished. You will need your local workspace password to unlock it again.</p>
    <button class="secondary" type="button" onclick={lockWorkspace}>Lock workspace</button>
    <div class="divider"></div>
    <h2>Export or delete data</h2>
    <p class="muted">Export your jobs, applications, notes, source settings, preferences, search history, and uploaded resume files as a JSON file. Resume contents are included in Base64; password hashes and session tokens are never included.</p>
    <a class="secondary export-link" href="/api/data/export">Download JSON export</a>
    <div class="deletion-warning">
      <h3>Permanent deletion</h3>
      <p>This removes your local owner account, preferences, employer boards, jobs, saved and hidden states, applications and notes, uploaded resumes, search history, and worker state. It cannot be undone. You will return to the initial setup screen.</p>
      <p class="fine-print">Database cleanup cannot erase operating-system backups or snapshots, and storage hardware may retain remapped copies. Keep full-disk encryption enabled on this device.</p>
    </div>
    {#if accountNotice}<p class="notice" role="status">{accountNotice}</p><a class="back-link" href="/">Return to setup</a>{/if}
    {#if accountError}<p class="error" role="alert">{accountError}</p>{/if}
    <form class="compact-form" onsubmit={deleteWorkspace}>
      <label for="delete-password">Current password</label>
      <input id="delete-password" type="password" bind:value={deletePassword} autocomplete="current-password" required maxlength="1024" />
      <label for="delete-confirmation">Type DELETE to confirm</label>
      <input id="delete-confirmation" bind:value={deleteConfirmation} autocomplete="off" required pattern="DELETE" />
      <button class="danger-button" type="submit" disabled={deleting || !deletePassword || deleteConfirmation !== 'DELETE'}>{deleting ? 'Deleting…' : 'Permanently delete all data'}</button>
    </form>
  </section>
</DisclosureSection>
  <Dialog bind:open={presetDeleteDialogOpen} title="Delete saved preset?" description="This only deletes the saved filter preset. It does not delete jobs or applications.">
    {#if pendingPreset}
      <p>Delete <strong>{pendingPreset.name}</strong>?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmDeletePreset}>Delete preset</button><button class="secondary" type="button" onclick={() => { presetDeleteDialogOpen=false; pendingPreset=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
    </div>
  </div>
<style>
  .settings-page { width: min(1460px, calc(100% - 48px)); max-width: none; margin-inline: auto; padding-top: clamp(22px, 3vw, 38px); }
  .settings-page :global(.ui-page-header) { margin-bottom: 2px; }
  .settings-page :global(.ui-page-description) { max-width: 760px; }
  .settings-layout { display: grid; grid-template-columns: 238px minmax(0, 1fr); align-items: start; gap: clamp(18px, 2.2vw, 30px); }
  .settings-sidebar { position: sticky; top: 14px; display: grid; gap: 14px; max-height: calc(100dvh - 28px); min-width: 0; overflow-y: auto; padding: 16px 12px 12px; border: 1px solid var(--mx-border); border-radius: 18px; background: var(--mx-surface); box-shadow: none; scrollbar-width: thin; }
  .settings-sidebar-heading { display: grid; gap: 5px; padding: 2px 8px 12px; border-bottom: 1px solid var(--mx-border); }
  .settings-sidebar-heading .eyebrow { margin: 0; font-size: 10px; }
  .settings-sidebar-heading strong { color: var(--mx-text); font-size: 15px; letter-spacing: -.02em; }
  .settings-sidebar-heading p { margin: 0; color: var(--mx-muted); font-size: 12px; line-height: 1.45; }
  .settings-anchor-nav { position: static; display: grid; gap: 13px; padding: 0; border: 0; border-radius: 0; background: transparent; box-shadow: none; backdrop-filter: none; }
  .settings-nav-group { display: grid; gap: 3px; }
  .settings-nav-label { padding: 0 9px 4px; color: var(--mx-muted); font-size: 10px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
  .settings-anchor-nav a { display: flex; width: 100%; min-height: 44px; align-items: center; gap: 9px; padding: 8px 10px; border: 1px solid transparent; border-radius: 9px; color: var(--mx-muted); font-size: 12px; font-weight: 650; text-decoration: none; transition: background var(--mx-motion-fast), color var(--mx-motion-fast), border-color var(--mx-motion-fast); }
  .settings-anchor-nav a:hover, .settings-anchor-nav a:focus-visible { border-color: color-mix(in srgb, var(--mx-accent) 22%, var(--mx-border)); background: var(--mx-accent-soft); color: var(--mx-accent-strong); outline: none; }
  .settings-anchor-nav a :global(.material-symbols-outlined) { color: var(--mx-accent-strong); font-size: 12px; }
  .settings-sidebar-footer { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 8px 10px; border-top: 1px solid var(--mx-border); color: var(--mx-accent-strong); font-size: 12px; font-weight: 750; text-decoration: none; }
  .settings-content { display: grid; align-content: start; gap: 16px; min-width: 0; }
  .settings-content > .panel, .settings-content > .settings-utility-grid > .panel, .settings-content > .preferences-form > .panel { min-width: 0; padding: clamp(17px, 2vw, 24px); border-radius: 16px; }
  .settings-content .section-heading { align-items: center; gap: 16px; }
  .settings-utility-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: stretch; gap: 14px; min-width: 0; }
  .settings-utility-grid > .panel { display: grid; align-content: start; gap: 10px; margin: 0; }
  .settings-profile-panel { display: grid; gap: 12px; scroll-margin-top: 18px; }
  .settings-profile-panel .section-heading { margin: 0; }
  .settings-profile-panel .section-heading p { margin: 4px 0 0; }
  .settings-profile-summary { display: grid; gap: 4px; padding: 12px 14px; border: 1px solid var(--mx-border); border-radius: 11px; background: var(--mx-surface-muted); }
  .settings-profile-summary strong { color: var(--mx-text); font-size: 13px; }
  .settings-profile-summary span { color: var(--mx-muted); font-size: 12px; overflow-wrap: anywhere; }
  .settings-overview { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .settings-overview a { display: flex; min-width: 0; min-height: 44px; align-items: center; gap: 8px; padding: 9px 11px; border: 1px solid var(--mx-border); border-radius: 10px; background: var(--mx-surface); color: var(--mx-muted); text-decoration: none; transition: border-color var(--mx-motion-fast), background var(--mx-motion-fast), color var(--mx-motion-fast); }
  .settings-overview a:hover { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .settings-overview a :global(.material-symbols-outlined) { flex: 0 0 auto; color: var(--mx-accent-strong); font-size: 17px; }
  .settings-overview strong { overflow: hidden; color: inherit; font-size: 11px; font-weight: 750; text-overflow: ellipsis; white-space: nowrap; }
  .settings-content .preferences-form { display: grid; gap: 14px; max-width: none; margin: 0; }
  .settings-content .preferences-form > .panel { margin: 0; }
  .settings-content .preferences-form > .primary[type="submit"] { position: sticky; bottom: 12px; z-index: 3; justify-self: end; min-width: 180px; min-height: 44px; box-shadow: var(--mx-shadow-popover); }
  .settings-content :global(.mx-disclosure) { width: 100%; border-radius: 14px; }
  .settings-content :global(.mx-disclosure summary) { min-height: 58px; padding: 12px 16px; }
  .settings-content :global(.mx-disclosure-title) { font-size: 13px; }
  .settings-content :global(.mx-disclosure-summary) { font-size: 12px; }
  .settings-content :global(.mx-disclosure-content) { padding: 0 14px 14px; }
  .settings-content :global(.mx-disclosure-content > .panel) { margin: 0; border-radius: 12px; box-shadow: none; }
  .settings-content #appearance, .settings-content #icons, .settings-content #settings-local-ai, .settings-content #settings-scheduled-search, .settings-content #market-data-refresh-setting, .settings-content #security-lock-settings, .settings-content #auto-tailoring-setting, .settings-content #settings-search-intent, .settings-content #settings-location, .settings-content #settings-employment, .settings-content #settings-compensation, .settings-content #settings-notifications, .settings-content #settings-workspace-security { scroll-margin-top: 18px; }
  .settings-content .form-grid { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
  .settings-content .settings-utility-grid .fine-print { margin-top: 0; }
  @media (max-width: 1080px) { .settings-layout { grid-template-columns: 205px minmax(0, 1fr); gap: 16px; } .settings-overview { grid-template-columns: repeat(2, minmax(0, 1fr)); } .settings-utility-grid { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 820px) { .settings-layout { grid-template-columns: minmax(0, 1fr); } .settings-sidebar { position: static; max-height: none; overflow: visible; } .settings-anchor-nav { grid-template-columns: repeat(2, minmax(0, 1fr)); } .settings-sidebar-footer { display: none; } }
  @media (max-width: 560px) { .settings-page { width: calc(100% - 32px); padding-top: 24px; } .settings-page :global(.ui-page-actions) { width: 100%; } .settings-page :global(.ui-page-actions a) { flex: 1; } .settings-anchor-nav { grid-template-columns: minmax(0, 1fr); } .settings-overview { grid-template-columns: repeat(2, minmax(0, 1fr)); } .settings-content > .panel, .settings-content > .settings-utility-grid > .panel, .settings-content > .preferences-form > .panel { padding: 15px; } .settings-content .preferences-form > .primary[type="submit"] { width: 100%; justify-self: stretch; } }
</style>

  <Dialog bind:open={preferenceConfirmationOpen} title={pendingPreferenceConfirmation?.title ?? 'Confirm change'} description={pendingPreferenceConfirmation?.description ?? 'Review this change before continuing.'}>
    {#if pendingPreferenceConfirmation}
      <div class="job-actions">
        <button class={pendingPreferenceConfirmation.variant === 'danger' ? 'danger-button' : 'primary'} type="button" onclick={confirmPreferenceAction} disabled={preferenceConfirmationBusy}>
          {preferenceConfirmationBusy ? 'Applying…' : pendingPreferenceConfirmation.buttonLabel}
        </button>
        <button class="secondary" type="button" onclick={() => { preferenceConfirmationOpen = false; pendingPreferenceConfirmation = null; }} disabled={preferenceConfirmationBusy}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>
