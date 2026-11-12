<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/stores';
  import './app.css';
  import NotificationBridge from '#lib/components/NotificationBridge.svelte';
  import type { LayoutData } from './$types.js';
  export let data: LayoutData;
  let menuOpen = false;
  let showTop = false;
  let animationsEnabled = true;

  onMount(() => {
    const preference = localStorage.getItem('maxer-animations');
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    animationsEnabled = preference === null ? !reducedMotion : preference === 'on';
    document.documentElement.dataset.motion = animationsEnabled ? 'on' : 'off';
    const updateScroll = () => showTop = window.scrollY > 480;
    updateScroll();
    window.addEventListener('scroll', updateScroll, { passive: true });
    return () => window.removeEventListener('scroll', updateScroll);
  });

  function toggleAnimations() {
    animationsEnabled = !animationsEnabled;
    localStorage.setItem('maxer-animations', animationsEnabled ? 'on' : 'off');
    document.documentElement.dataset.motion = animationsEnabled ? 'on' : 'off';
  }

  async function lockWorkspace() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.assign('/');
  }
</script>

<svelte:head>
  <title>Maxer — Job search, organized</title>
  <meta name="description" content="A private, local-first job discovery and application tracker." />
</svelte:head>

{#if data.authenticated}
  <NotificationBridge data={data} />
  <header class="global-nav">
    <a class="brand" href="/" aria-label="Maxer home"><span class="brand-mark small">M</span><span>Maxer</span></a>
    <button class="mobile-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} onclick={() => menuOpen = !menuOpen}>☰</button>
    <nav class:open={menuOpen} aria-label="Main navigation">
      <a class:active={$page.url.pathname === '/'} href="/" onclick={() => menuOpen = false}>Find jobs</a>
      <a class:active={$page.url.pathname.startsWith('/sources')} href="/sources" onclick={() => menuOpen = false}>Sources</a>
      <a class:active={$page.url.pathname.startsWith('/applications')} href="/applications" onclick={() => menuOpen = false}>Applications</a>
      <a class:active={$page.url.pathname.startsWith('/accounts')} href="/accounts" onclick={() => menuOpen = false}>Accounts</a>
      <a class:active={$page.url.pathname.startsWith('/resumes') || $page.url.pathname.startsWith('/tailor')} href="/resumes" onclick={() => menuOpen = false}>Resumes</a>
      <a class:active={$page.url.pathname.startsWith('/preferences')} href="/preferences" onclick={() => menuOpen = false}>Preferences</a>
    </nav>
    <div class="nav-tools">
      <button class="quiet-button motion-toggle" type="button" aria-pressed={!animationsEnabled} onclick={toggleAnimations}>{animationsEnabled ? 'Animations on' : 'Animations off'}</button>
      <button class="quiet-button" type="button" onclick={lockWorkspace}>Lock</button>
    </div>
  </header>
{/if}
<slot />
{#if data.authenticated && showTop}
  <button class="back-to-top" type="button" aria-label="Back to top" onclick={() => window.scrollTo({ top: 0, behavior: animationsEnabled ? 'smooth' : 'auto' })}>↑</button>
{/if}
