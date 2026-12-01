<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  interface Command {
    label: string;
    description: string;
    href: string;
    icon: string;
    keywords: string;
  }

  const commands: Command[] = [
    { label: 'Search jobs', description: 'Find and compare opportunities', href: '/', icon: 'search', keywords: 'jobs discovery search' },
    { label: 'Find My Career', description: 'Explore careers, fit, and learning paths', href: '/career-finder', icon: 'explore', keywords: 'career assessment interests occupations training' },
    { label: 'Applications', description: 'Track stages, follow-ups, and documents', href: '/applications', icon: 'assignment', keywords: 'pipeline apply tracker' },
    { label: 'Needs you', description: 'Review paused work, uncertain submissions, and replies', href: '/needs-you', icon: 'inbox', keywords: 'paused prepared uncertain submitted inbox replies' },
    { label: 'Automation sessions', description: 'Review preparation queues, progress, and permissions', href: '/application-sessions', icon: 'queue', keywords: 'application sessions automation queue pause submit' },
    { label: 'Sources and access policies', description: 'Manage employer boards, feeds, and allowed access', href: '/sources', icon: 'travel_explore', keywords: 'sources feeds permissions policy' },
    { label: 'Connected accounts', description: 'Manage destination account metadata', href: '/accounts', icon: 'manage_accounts', keywords: 'accounts login employer' },
    { label: 'Documents and profile', description: 'Manage resumes, cover letters, and confirmed profile facts', href: '/resumes', icon: 'description', keywords: 'documents resume cv profile tailoring cover letter' },
    { label: 'Resume builder', description: 'Design and edit a live resume', href: '/resume-builder', icon: 'edit_document', keywords: 'resume editor studio template design' },
    { label: 'CV Studio', description: 'Create and edit a detailed curriculum vitae', href: '/cv-studio', icon: 'school', keywords: 'cv curriculum vitae academic publications research teaching grants' },
    { label: 'Browser extension', description: 'Connect Maxer with scoped browser actions', href: '/extension', icon: 'extension', keywords: 'browser extension chrome edge integration connection token' },
    { label: 'Browser profiles', description: 'Manage isolated browser sessions', href: '/browser-profiles', icon: 'folder_managed', keywords: 'browser chrome profile session' },
    { label: 'Credential vault', description: 'Unlock and manage encrypted credentials', href: '/vault', icon: 'lock', keywords: 'password vault secrets credentials' },
    { label: 'Insights', description: 'Review search activity and career trends', href: '/insights', icon: 'insights', keywords: 'analytics stats trends' },
    { label: 'Progress', description: 'Track career goals and learning milestones', href: '/progress', icon: 'trending_up', keywords: 'career goals learning milestones progress' },
    { label: 'System diagnostics', description: 'Inspect local services and application health', href: '/diagnostics', icon: 'monitor_heart', keywords: 'system health troubleshooting logs advanced' },
    { label: 'Job categories', description: 'Organize opportunities with categories', href: '/categories', icon: 'category', keywords: 'categories labels' },
    { label: 'Plugins', description: 'Configure scoring and organization plugins', href: '/plugins', icon: 'extension', keywords: 'plugins scoring rules' },
    { label: 'Preferences', description: 'Configure appearance, local AI, and privacy', href: '/preferences', icon: 'settings', keywords: 'settings preferences ai theme privacy' }
  ];

  let paletteOpen = false;
  let helpOpen = false;
  let query = '';
  let activeIndex = 0;
  let searchInput: HTMLInputElement;

  function normalizeSearchText(value: string): string {
    return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  $: filteredCommands = commands.filter((command) => {
    const haystack = normalizeSearchText(command.label + ' ' + command.description + ' ' + command.keywords);
    const terms = normalizeSearchText(query).trim().split(/\s+/).filter(Boolean);
    return terms.every((term) => haystack.includes(term));
  });
  $: if (activeIndex >= filteredCommands.length) activeIndex = 0;

  function scrollActiveOptionIntoView(): void {
    if (typeof document === 'undefined') return;
    requestAnimationFrame(() => {
      document.getElementById('maxer-command-option-' + activeIndex)?.scrollIntoView({ block: 'nearest' });
    });
  }

  function moveActive(direction: number): void {
    if (!filteredCommands.length) return;
    activeIndex = (activeIndex + direction + filteredCommands.length) % filteredCommands.length;
    scrollActiveOptionIntoView();
  }

  function openPalette(): void {
    helpOpen = false;
    paletteOpen = true;
    query = '';
    activeIndex = 0;
    requestAnimationFrame(() => {
      searchInput?.focus();
      scrollActiveOptionIntoView();
    });
  }

  function openHelp(): void {
    paletteOpen = false;
    helpOpen = true;
  }

  function handleGlobalKeydown(event: KeyboardEvent): void {
    const target = event.target;
    const typing = target instanceof HTMLElement &&
      (target.isContentEditable || Boolean(target.closest('input, textarea, select, [contenteditable="true"]')));
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openPalette();
      return;
    }
    if (event.key === '?' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      openHelp();
    }
  }

  function handleSearchKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    } else if (event.key === 'Home' && filteredCommands.length) {
      event.preventDefault();
      activeIndex = 0;
      scrollActiveOptionIntoView();
    } else if (event.key === 'End' && filteredCommands.length) {
      event.preventDefault();
      activeIndex = filteredCommands.length - 1;
      scrollActiveOptionIntoView();
    } else if (event.key === 'PageDown' && filteredCommands.length) {
      event.preventDefault();
      activeIndex = Math.min(filteredCommands.length - 1, activeIndex + 6);
      scrollActiveOptionIntoView();
    } else if (event.key === 'PageUp' && filteredCommands.length) {
      event.preventDefault();
      activeIndex = Math.max(0, activeIndex - 6);
      scrollActiveOptionIntoView();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const command = filteredCommands[activeIndex];
      if (command) void runCommand(command);
    }
  }

  async function runCommand(command: Command): Promise<void> {
    paletteOpen = false;
    await goto(command.href);
  }

  onMount(() => {
    window.addEventListener('keydown', handleGlobalKeydown);
    return () => window.removeEventListener('keydown', handleGlobalKeydown);
  });
</script>

<div class="command-tools">
  <button class="command-trigger" type="button" aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K" onclick={openPalette}>
    <Icon name="search" size={17} />
    <span>Jump to…</span>
    <kbd>Ctrl / ⌘ K</kbd>
  </button>
  <button class="shortcuts-trigger" type="button" aria-label="Show keyboard shortcuts" onclick={openHelp}>?</button>
</div>

<Dialog bind:open={paletteOpen} title="Command palette" description="Search pages and jump directly to a workspace.">
  <div class="command-palette">
    <label for="maxer-command-search">Find a page or action</label>
    <input
      id="maxer-command-search"
      bind:this={searchInput}
      bind:value={query}
      oninput={() => { activeIndex = 0; scrollActiveOptionIntoView(); }}
      onkeydown={handleSearchKeydown}
      placeholder="Try “applications”, “resume”, or “settings”…"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={paletteOpen}
      aria-controls="maxer-command-results"
      aria-activedescendant={filteredCommands.length ? 'maxer-command-option-' + activeIndex : undefined}
    />
    <div class="command-results" id="maxer-command-results" role="listbox" aria-label="Available pages">
      {#each filteredCommands as command, index (command.href)}
        <button
          id={'maxer-command-option-' + index}
          type="button"
          role="option"
          tabindex="-1"
          aria-selected={index === activeIndex}
          class:active={index === activeIndex}
          onclick={() => void runCommand(command)}
        >
          <span class="command-result-icon"><Icon name={command.icon} size={18} /></span>
          <span><strong>{command.label}</strong><small>{command.description}</small></span>
          <span class="command-enter" aria-hidden="true">↵</span>
        </button>
      {/each}
    </div>
    {#if filteredCommands.length === 0}
      <p class="command-empty" role="status">No matching pages. Try another search.</p>
    {/if}
  </div>
</Dialog>

<Dialog bind:open={helpOpen} title="Keyboard shortcuts" description="Shortcuts work throughout Maxer. They do not trigger while you are typing.">
  <div class="shortcut-list">
    <div><span>Open command palette</span><kbd>Ctrl / ⌘ + K</kbd></div>
    <div><span>Show this shortcuts panel</span><kbd>?</kbd></div>
    <div><span>Move through command results</span><kbd>↑ / ↓</kbd></div>
    <div><span>Open selected command</span><kbd>Enter</kbd></div>
    <div><span>Close dialog or menu</span><kbd>Esc</kbd></div>
  </div>
  <p class="fine-print">Application changes, queue actions, and employer submissions still require their normal confirmation steps.</p>
</Dialog>
