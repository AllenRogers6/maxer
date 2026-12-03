<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  // oxlint-disable import/no-unassigned-import -- global stylesheets are loaded for their CSS side effects.
  import './app.css';
  import './design-system.css';
  import './theme-overrides.css';
  import './shell-layout.css';
  import './motion-system.css';
  import './workspace-redesign.css';
  // oxlint-enable import/no-unassigned-import
  import NotificationBridge from '#lib/components/NotificationBridge.svelte';
  import ToastHost from '#lib/components/ui/ToastHost.svelte';
  import LocalAiSetupPrompt from '#lib/components/LocalAiSetupPrompt.svelte';
  import CommandPalette from '#lib/components/ui/CommandPalette.svelte';
  import PluginRuntime from '#lib/components/PluginRuntime.svelte';
  import { pluginPages } from '#lib/ui/plugin-runtime.js';
  import Icon from '#lib/components/ui/Icon.svelte';
  import { applyThemePreferences, loadThemePreferences } from '#lib/ui/theme.js';
  import { applyInterfaceMode, applyMotionPreference, applyMotionStyle, loadInterfacePreferences, type InterfacePreferences } from '#lib/ui/preferences.js';
  import type { LayoutData } from './$types.js';

  export let data: LayoutData;

  let menuOpen = false;
  let navMoreOpen = false;
  let mobileMenuToggle: HTMLButtonElement;
  let navMoreSummary: HTMLElement;
  let sidebarCollapsed = false;
  let showTop = false;
  let animationsEnabled = true;
  let announcement = '';
  let interfacePreferences: InterfacePreferences = { animations: true, motionStyle: 'fluid', suggestedSearches: true, mode: 'simple' };
  let activePluginId = '';
  let activePluginPageId = '';
  let applySessionIdleTimeout: ((authenticated: boolean, minutes: number) => void) | null = null;

  $: applySessionIdleTimeout?.(data.authenticated, data.sessionIdleTimeoutMinutes ?? 30);
  $: moreDestinationActive = ['/professional-development', '/achievements', '/networking', '/integrations', '/progress', '/insights', '/application-sessions', '/accounts', '/browser-profiles', '/diagnostics', '/categories', '/plugins', '/extension', '/vault'].some((path) => page.url.pathname.startsWith(path));
  $: activePluginId = page.url.pathname.match(/^\/plugins\/([0-9a-f-]{36})$/i)?.[1] ?? '';
  $: activePluginPageId = /^[a-z0-9][a-z0-9-]{0,39}$/.test(page.url.searchParams.get('page') ?? '') ? page.url.searchParams.get('page') ?? '' : '';

  function syncDesktopTheme(): void {
    const root = document.documentElement;
    const desktop = window as Window & {
      maxerDesktop?: { updateTheme?: (theme: { accent: string; background: string }) => void };
    };
    desktop.maxerDesktop?.updateTheme?.({
      accent: root.style.getPropertyValue('--mx-accent').trim(),
      background: root.style.getPropertyValue('--mx-background').trim()
    });
  }

  function handleNavigationKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || (!menuOpen && !navMoreOpen)) return;
    const closeMobileMenu = menuOpen;
    const closeMoreMenu = navMoreOpen;
    menuOpen = false;
    navMoreOpen = false;
    event.preventDefault();
    if (closeMobileMenu) mobileMenuToggle?.focus();
    else if (closeMoreMenu) navMoreSummary?.focus();
  }

  function toggleSidebar(): void {
    sidebarCollapsed = !sidebarCollapsed;
    document.documentElement.dataset.sidebarCollapsed = sidebarCollapsed ? 'true' : 'false';
    try {
      window.localStorage.setItem('maxer-sidebar-collapsed-v1', String(sidebarCollapsed));
    } catch { /* The sidebar remains usable when storage is unavailable. */ }
  }

  afterNavigate(async () => {
    if (typeof document === 'undefined') return;
    await tick();
    const main = document.getElementById('main-content');
    if (main instanceof HTMLElement && document.documentElement.dataset.motion === 'on') {
      main.classList.remove('route-motion-enter');
      void main.offsetWidth;
      main.classList.add('route-motion-enter');
    }
    const heading = main?.querySelector('h1');
    if (main instanceof HTMLElement) main.focus({ preventScroll: true });
    if (heading?.textContent) announcement = heading.textContent.trim();
    menuOpen = false;
    navMoreOpen = false;
  });

  onMount(() => {
    try {
      sidebarCollapsed = window.localStorage.getItem('maxer-sidebar-collapsed-v1') === 'true';
    } catch { sidebarCollapsed = false; }
    document.documentElement.dataset.sidebarCollapsed = sidebarCollapsed ? 'true' : 'false';
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const darkMode = window.matchMedia('(prefers-color-scheme: dark)');
    interfacePreferences = loadInterfacePreferences(window.localStorage, reducedMotion.matches);
    animationsEnabled = interfacePreferences.animations && !reducedMotion.matches;
    applyMotionPreference(animationsEnabled);
    applyMotionStyle(interfacePreferences.motionStyle);
    applyInterfaceMode(interfacePreferences.mode);
    let themePreferences = loadThemePreferences(window.localStorage);
    applyThemePreferences(themePreferences, darkMode.matches);
    syncDesktopTheme();
    const syncVisualPreferences = () => {
      themePreferences = loadThemePreferences(window.localStorage);
      interfacePreferences = loadInterfacePreferences(window.localStorage, reducedMotion.matches);
      animationsEnabled = interfacePreferences.animations && !reducedMotion.matches;
      applyThemePreferences(themePreferences, darkMode.matches);
      syncDesktopTheme();
      applyMotionPreference(animationsEnabled);
      applyMotionStyle(interfacePreferences.motionStyle);
      applyInterfaceMode(interfacePreferences.mode);
    };
    const updateTheme = (event: MediaQueryListEvent) => {
      if (themePreferences.mode === 'system') {
        applyThemePreferences(themePreferences, event.matches);
        syncDesktopTheme();
      }
    };
    let scrollFrame: number | undefined;
    const updateScroll = () => {
      if (scrollFrame !== undefined) return;
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = undefined;
        showTop = window.scrollY > 480;
      });
    };
    const activityKey = 'maxer:session-last-activity';
    let sessionAuthenticated = false;
    let sessionTimeoutMs = 30 * 60 * 1000;
    let lastActivityAt = Date.now();
    let lockTimer: ReturnType<typeof setTimeout> | undefined;
    let locking = false;
    let lastStoredAt = 0;
    const readActivity = () => {
      try {
        const stored = Number(window.localStorage.getItem(activityKey));
        if (Number.isFinite(stored) && stored > lastActivityAt) lastActivityAt = stored;
      } catch { /* Server-side session expiry remains authoritative when storage is unavailable. */ }
      return lastActivityAt;
    };
    const scheduleLock = () => {
      if (lockTimer) clearTimeout(lockTimer);
      lockTimer = undefined;
      if (!sessionAuthenticated || sessionTimeoutMs <= 0 || locking) return;
      const remaining = sessionTimeoutMs - (Date.now() - readActivity());
      lockTimer = setTimeout(() => { void enforceSessionLock(); }, Math.max(1, remaining));
    };
    const enforceSessionLock = async () => {
      if (!sessionAuthenticated || sessionTimeoutMs <= 0 || locking) return;
      if (Date.now() - readActivity() < sessionTimeoutMs) {
        scheduleLock();
        return;
      }
      locking = true;
      try {
        await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin', keepalive: true });
      } catch { /* The server also enforces this idle timeout on the next request. */ }
      try { window.localStorage.removeItem(activityKey); } catch { /* Ignore unavailable storage. */ }
      window.location.replace('/');
    };
    const recordActivity = () => {
      if (!sessionAuthenticated || locking) return;
      if (sessionTimeoutMs > 0 && Date.now() - readActivity() >= sessionTimeoutMs) {
        void enforceSessionLock();
        return;
      }
      lastActivityAt = Date.now();
      if (lastActivityAt - lastStoredAt >= 1000) {
        lastStoredAt = lastActivityAt;
        try { window.localStorage.setItem(activityKey, String(lastActivityAt)); } catch { /* In-tab timeout remains active. */ }
      }
      scheduleLock();
    };
    const syncActivity = (event: StorageEvent) => {
      if (event.key !== activityKey) return;
      if (event.newValue === null) {
        sessionAuthenticated = false;
        if (lockTimer) clearTimeout(lockTimer);
        if (!locking) window.location.replace('/');
        return;
      }
      const timestamp = Number(event.newValue);
      if (Number.isFinite(timestamp)) lastActivityAt = Math.max(lastActivityAt, timestamp);
      scheduleLock();
    };
    const checkOnReturn = () => {
      if (document.visibilityState === 'visible') void enforceSessionLock();
    };
    const configureSessionLock = (authenticated: boolean, minutes: number) => {
      const wasAuthenticated = sessionAuthenticated;
      sessionAuthenticated = authenticated;
      sessionTimeoutMs = Math.max(0, minutes) * 60_000;
      if (!authenticated) {
        if (lockTimer) clearTimeout(lockTimer);
        lockTimer = undefined;
        return;
      }
      if (!wasAuthenticated) {
        lastActivityAt = Date.now();
        lastStoredAt = lastActivityAt;
        try { window.localStorage.setItem(activityKey, String(lastActivityAt)); } catch { /* In-tab timeout remains active. */ }
      }
      scheduleLock();
    };
    applySessionIdleTimeout = configureSessionLock;
    configureSessionLock(data.authenticated, data.sessionIdleTimeoutMinutes ?? 30);

    let diagnosticWindowStartedAt = Date.now();
    let diagnosticCount = 0;
    const reportClientFailure = (kind: 'window.error' | 'window.unhandledrejection', reason: unknown, fallback = '') => {
      if (!data.authenticated) return;
      const now = Date.now();
      if (now - diagnosticWindowStartedAt >= 60_000) {
        diagnosticWindowStartedAt = now;
        diagnosticCount = 0;
      }
      if (diagnosticCount >= 12) return;
      diagnosticCount += 1;
      const exception = reason instanceof Error ? reason : null;
      void fetch('/api/diagnostics/client', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          event: kind,
          name: exception?.name ?? 'ClientError',
          message: (exception?.message ?? fallback) || 'Unhandled client-side exception.',
          stack: exception?.stack ?? ''
        })
      }).catch(() => undefined);
    };
    const onClientError = (event: ErrorEvent) => {
      if (event.target === window && (event.error || event.message)) reportClientFailure('window.error', event.error, event.message);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => reportClientFailure('window.unhandledrejection', event.reason);

    const onResourceError = (event: Event) => {
      if (event.target === window || !data.authenticated) return;
      const target = event.target;
      const tagName = target instanceof Element ? target.tagName.toLowerCase() : 'unknown';
      const resourceType = ['script', 'link', 'img', 'iframe', 'audio', 'video'].includes(tagName) ? tagName : 'other';
      void fetch('/api/diagnostics/client', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          event: 'client.resource.error',
          name: 'ResourceLoadError',
          message: 'A client resource failed to load.',
          source: 'window',
          resourceType
        })
      }).catch(() => undefined);
    };
    window.addEventListener('error', onClientError);
    window.addEventListener('error', onResourceError, true);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    window.addEventListener('pointerdown', recordActivity, { passive: true });
    window.addEventListener('keydown', recordActivity);
    window.addEventListener('touchstart', recordActivity, { passive: true });
    window.addEventListener('scroll', recordActivity, { passive: true });
    window.addEventListener('storage', syncActivity);
    document.addEventListener('visibilitychange', checkOnReturn);
    window.addEventListener('maxer-ui-preferences-change', syncVisualPreferences);
    const syncStoredVisualPreferences = (event: StorageEvent) => {
      if (event.key === 'maxer-theme-v1' || event.key === 'maxer-interface-preferences-v1') syncVisualPreferences();
    };
    window.addEventListener('storage', syncStoredVisualPreferences);
    darkMode.addEventListener('change', updateTheme);
    reducedMotion.addEventListener('change', syncVisualPreferences);
    window.addEventListener('scroll', updateScroll, { passive: true });
    updateScroll();
    return () => {
      if (lockTimer) clearTimeout(lockTimer);
      applySessionIdleTimeout = null;
      window.removeEventListener('pointerdown', recordActivity);
      window.removeEventListener('keydown', recordActivity);
      window.removeEventListener('touchstart', recordActivity);
      window.removeEventListener('scroll', recordActivity);
      window.removeEventListener('storage', syncActivity);
      document.removeEventListener('visibilitychange', checkOnReturn);
      darkMode.removeEventListener('change', updateTheme);
      reducedMotion.removeEventListener('change', syncVisualPreferences);
      window.removeEventListener('maxer-ui-preferences-change', syncVisualPreferences);
      window.removeEventListener('storage', syncStoredVisualPreferences);
      if (scrollFrame !== undefined) window.cancelAnimationFrame(scrollFrame);
      window.removeEventListener('scroll', updateScroll);
      window.removeEventListener('error', onClientError);
      window.removeEventListener('error', onResourceError, true);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  });
</script>

<svelte:head>
  <title>Maxer — Job search, organized</title>
  <meta name="description" content="A private, local-first job discovery and application tracker." />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@20..48,100..700,0..1&family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,100..700,0..1&family=Material+Symbols+Sharp:opsz,wght,FILL,GRAD@20..48,100..700,0..1&display=swap" />
</svelte:head>

<svelte:window onkeydown={handleNavigationKeydown} />
<a class="skip-link" href="#main-content">Skip to content</a>
<ToastHost />
{#if data.authenticated && data.onboardingComplete}
  <NotificationBridge data={data} />
  <LocalAiSetupPrompt setupPending={data.localAiSetupPending} />
  <header class="global-nav" class:sidebar-collapsed={sidebarCollapsed}>
    <div class="sidebar-brand-row">
      <a class="brand" href="/" aria-label="Maxer home"><span class="brand-mark small">M</span><span class="brand-name">Maxer</span></a>
      <button class="sidebar-collapse-toggle" type="button" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} aria-expanded={!sidebarCollapsed} aria-controls="primary-navigation" title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} onclick={toggleSidebar}>
        <Icon name={sidebarCollapsed ? 'chevron_right' : 'chevron_left'} size={18} />
      </button>
    </div>
    <button bind:this={mobileMenuToggle} class="mobile-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="primary-navigation" onclick={() => menuOpen = !menuOpen}>
      <Icon name={menuOpen ? 'close' : 'menu'} size={19} />
    </button>
    <nav id="primary-navigation" class:open={menuOpen} aria-label="Main navigation">
      <span class="nav-section-label">WORKSPACE</span>
      <a class:active={page.url.pathname === '/'} aria-current={page.url.pathname === '/' ? 'page' : undefined} href="/" title="Jobs"><Icon iconKey="jobs" name="work" /><span class="nav-label">Jobs</span></a>
      <a class:active={page.url.pathname.startsWith('/job-decisions')} aria-current={page.url.pathname.startsWith('/job-decisions') ? 'page' : undefined} href="/job-decisions" title="Job decisions"><Icon name="checklist" /><span class="nav-label">Decisions</span></a>
      <a class:active={page.url.pathname.startsWith('/career-finder')} aria-current={page.url.pathname.startsWith('/career-finder') ? 'page' : undefined} href="/career-finder" title="Find My Career"><Icon iconKey="insights" name="insights" /><span class="nav-label">Find My Career</span></a>
      <a class:active={page.url.pathname.startsWith('/applications')} aria-current={page.url.pathname.startsWith('/applications') ? 'page' : undefined} href="/applications" title="Applications"><Icon iconKey="applications" name="assignment" /><span class="nav-label">Applications</span></a>
      <a class:active={page.url.pathname.startsWith('/needs-you')} aria-current={page.url.pathname.startsWith('/needs-you') ? 'page' : undefined} href="/needs-you" title="Needs you"><Icon name="inbox" /><span class="nav-label">Needs you</span></a>
      <a class:active={page.url.pathname.startsWith('/resumes') || page.url.pathname.startsWith('/resume-builder') || page.url.pathname.startsWith('/cv-studio') || page.url.pathname.startsWith('/tailor') || page.url.pathname.startsWith('/cover-letters')} aria-current={page.url.pathname.startsWith('/resumes') || page.url.pathname.startsWith('/resume-builder') || page.url.pathname.startsWith('/cv-studio') || page.url.pathname.startsWith('/tailor') || page.url.pathname.startsWith('/cover-letters') ? 'page' : undefined} href="/resumes" title="Documents"><Icon iconKey="resumes" name="description" /><span class="nav-label">Documents</span></a>
      <a class:active={page.url.pathname.startsWith('/sources')} aria-current={page.url.pathname.startsWith('/sources') ? 'page' : undefined} href="/sources" title="Sources"><Icon iconKey="sources" name="travel_explore" /><span class="nav-label">Sources</span></a>
      <a class:active={page.url.pathname.startsWith('/preferences')} aria-current={page.url.pathname.startsWith('/preferences') ? 'page' : undefined} href="/preferences" title="Preferences"><Icon iconKey="settings" name="settings" /><span class="nav-label">Preferences</span></a>
      <span class="nav-section-label">MANAGE</span>
      <details class="nav-more" bind:open={navMoreOpen}>
        <summary bind:this={navMoreSummary} class:active={moreDestinationActive} aria-label="Manage destinations" title="Manage destinations"><Icon name="more_horiz" /><span class="nav-label">Manage</span><span class="nav-more-chevron" aria-hidden="true"><Icon name="expand_more" size={18} /></span></summary>
        <div class="nav-more-menu">
          <span class="nav-menu-section-label">ACTIVITY</span>
          <a class:active={page.url.pathname.startsWith('/coming-up')} aria-current={page.url.pathname.startsWith('/coming-up') ? 'page' : undefined} href="/coming-up">Coming Up</a>
          <a class:active={page.url.pathname.startsWith('/professional-development')} aria-current={page.url.pathname.startsWith('/professional-development') ? 'page' : undefined} href="/professional-development">Professional Development</a>
          <a class:active={page.url.pathname.startsWith('/achievements')} aria-current={page.url.pathname.startsWith('/achievements') ? 'page' : undefined} href="/achievements">Achievement Library</a>
          <a class:active={page.url.pathname.startsWith('/networking')} aria-current={page.url.pathname.startsWith('/networking') ? 'page' : undefined} href="/networking">Networking Tracker</a>
          <a class:active={page.url.pathname.startsWith('/progress')} aria-current={page.url.pathname.startsWith('/progress') ? 'page' : undefined} href="/progress">Progress</a>
          <a class:active={page.url.pathname.startsWith('/insights') } aria-current={page.url.pathname.startsWith('/insights') ? 'page' : undefined} href="/insights">Insights</a>
          <a class:active={page.url.pathname.startsWith('/application-sessions') } aria-current={page.url.pathname.startsWith('/application-sessions') ? 'page' : undefined} href="/application-sessions">Automation sessions</a>

          <span class="nav-menu-section-label">ACCOUNTS & ACCESS</span>
          <a class:active={page.url.pathname.startsWith('/integrations')} aria-current={page.url.pathname.startsWith('/integrations') ? 'page' : undefined} href="/integrations">Integrations</a>
          <a class:active={page.url.pathname.startsWith('/accounts') } aria-current={page.url.pathname.startsWith('/accounts') ? 'page' : undefined} href="/accounts">Connected accounts</a>
          <a class:active={page.url.pathname.startsWith('/browser-profiles') } aria-current={page.url.pathname.startsWith('/browser-profiles') ? 'page' : undefined} href="/browser-profiles">Browser profiles</a>
          <a class:active={page.url.pathname.startsWith('/extension') } aria-current={page.url.pathname.startsWith('/extension') ? 'page' : undefined} href="/extension">Browser extension</a>
          <a class:active={page.url.pathname.startsWith('/vault') } aria-current={page.url.pathname.startsWith('/vault') ? 'page' : undefined} href="/vault">Credential vault</a>

          <span class="nav-menu-section-label">TOOLS</span>
          <a class:active={page.url.pathname.startsWith('/categories') } aria-current={page.url.pathname.startsWith('/categories') ? 'page' : undefined} href="/categories">Job categories</a>
          <a class:active={page.url.pathname.startsWith('/plugins') } aria-current={page.url.pathname.startsWith('/plugins') ? 'page' : undefined} href="/plugins">Plugins</a>
          {#each $pluginPages.filter((item) => data.plugins.some((plugin) => plugin.id === item.pluginId && plugin.permissions.includes('ui.navigation'))) as pluginPage (pluginPage.pluginId + ':' + pluginPage.id)}
            <a class:active={page.url.pathname === '/plugins/' + pluginPage.pluginId && activePluginPageId === pluginPage.id} aria-current={page.url.pathname === '/plugins/' + pluginPage.pluginId && activePluginPageId === pluginPage.id ? 'page' : undefined} href={'/plugins/' + pluginPage.pluginId + '?page=' + encodeURIComponent(pluginPage.id)} title={pluginPage.title}><Icon name="extension" /><span class="nav-label">{pluginPage.title}</span></a>
          {/each}

          <span class="nav-menu-section-label">SYSTEM</span>
          <a class:active={page.url.pathname.startsWith('/diagnostics') } aria-current={page.url.pathname.startsWith('/diagnostics') ? 'page' : undefined} href="/diagnostics">System diagnostics</a>
        </div>
      </details>
    </nav>
    <div class="nav-tools"><CommandPalette /></div>
  </header>

  <nav class="mobile-bottom-nav" aria-label="Quick navigation">
    <a class:active={page.url.pathname === '/'} aria-current={page.url.pathname === '/' ? 'page' : undefined} href="/"><Icon iconKey="jobs" name="work" size={20} /><span>Jobs</span></a>
    <a class:active={page.url.pathname.startsWith('/applications') || page.url.pathname.startsWith('/application-sessions')} aria-current={page.url.pathname.startsWith('/applications') ? 'page' : undefined} href="/applications"><Icon iconKey="applications" name="assignment" size={20} /><span>Apps</span></a>
    <a class:active={page.url.pathname.startsWith('/needs-you')} aria-current={page.url.pathname.startsWith('/needs-you') ? 'page' : undefined} href="/needs-you"><Icon name="inbox" size={20} /><span>Needs you</span></a>
    <a class:active={page.url.pathname.startsWith('/sources')} aria-current={page.url.pathname.startsWith('/sources') ? 'page' : undefined} href="/sources"><Icon iconKey="sources" name="travel_explore" size={20} /><span>Sources</span></a>
    <a class:active={page.url.pathname.startsWith('/resumes') || page.url.pathname.startsWith('/resume-builder') || page.url.pathname.startsWith('/cv-studio') || page.url.pathname.startsWith('/tailor') || page.url.pathname.startsWith('/cover-letters')} aria-current={page.url.pathname.startsWith('/resumes') || page.url.pathname.startsWith('/resume-builder') || page.url.pathname.startsWith('/cv-studio') || page.url.pathname.startsWith('/tailor') || page.url.pathname.startsWith('/cover-letters') ? 'page' : undefined} href="/resumes"><Icon iconKey="resumes" name="description" size={20} /><span>Documents</span></a>
    <a class:active={page.url.pathname.startsWith('/preferences')} aria-current={page.url.pathname.startsWith('/preferences') ? 'page' : undefined} href="/preferences"><Icon iconKey="settings" name="settings" size={20} /><span>Settings</span></a>
  </nav>
{/if}

<p class="sr-only" aria-live="polite" aria-atomic="true">{announcement}</p>
<div id="main-content" class="route-transition" tabindex="-1">
  <slot />
  {#if data.authenticated && data.onboardingComplete}
    <PluginRuntime plugins={data.plugins} activePluginId={activePluginId} currentPageId={activePluginPageId} />
  {/if}
</div>

{#if data.authenticated && data.onboardingComplete && showTop}
  <button class="back-to-top" type="button" aria-label="Back to top" onclick={() => window.scrollTo({ top: 0, behavior: animationsEnabled ? 'smooth' : 'auto' })}><Icon name="arrow_upward" size={18} /></button>
{/if}
