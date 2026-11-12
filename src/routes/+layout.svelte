<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import './app.css';
  import NotificationBridge from '#lib/components/NotificationBridge.svelte';
  import { applyThemePreferences, loadThemePreferences } from '#lib/ui/theme.js';
  import { applyMotionPreference, loadInterfacePreferences, saveInterfacePreferences } from '#lib/ui/preferences.js';
  import type { LayoutData } from './$types.js';
  export let data: LayoutData;
  let menuOpen=false,showTop=false,animationsEnabled=true;
  let interfacePreferences={animations:true,suggestedSearches:true};

  onMount(()=>{
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
    const darkMode=window.matchMedia('(prefers-color-scheme: dark)');
    interfacePreferences=loadInterfacePreferences(window.localStorage,reducedMotion.matches);
    animationsEnabled=interfacePreferences.animations;
    applyMotionPreference(animationsEnabled);
    let themePreferences=loadThemePreferences(window.localStorage);
    applyThemePreferences(themePreferences,darkMode.matches);
    const syncVisualPreferences=()=>{
      themePreferences=loadThemePreferences(window.localStorage);
      interfacePreferences=loadInterfacePreferences(window.localStorage,reducedMotion.matches);
      animationsEnabled=interfacePreferences.animations;
      applyThemePreferences(themePreferences,darkMode.matches);
      applyMotionPreference(animationsEnabled);
    };
    const updateTheme=(event:MediaQueryListEvent)=>{if(themePreferences.mode==='system')applyThemePreferences(themePreferences,event.matches)};
    window.addEventListener('maxer-ui-preferences-change',syncVisualPreferences);
    const updateScroll=()=>showTop=window.scrollY>480;
    darkMode.addEventListener('change',updateTheme);
    window.addEventListener('scroll',updateScroll,{passive:true});
    updateScroll();
    return()=>{
      darkMode.removeEventListener('change',updateTheme);
      window.removeEventListener('maxer-ui-preferences-change',syncVisualPreferences);
      window.removeEventListener('scroll',updateScroll);
    };
  });
  function toggleAnimations(){
    animationsEnabled=!animationsEnabled;
    interfacePreferences={...interfacePreferences,animations:animationsEnabled};
    saveInterfacePreferences(interfacePreferences,window.localStorage);
    applyMotionPreference(animationsEnabled);
  }
  async function lockWorkspace(){await fetch('/api/auth/logout',{method:'POST'});location.assign('/')}
</script>
<svelte:head><title>Maxer — Job search, organized</title><meta name="description" content="A private, local-first job discovery and application tracker."/></svelte:head>
{#if data.authenticated}
  <NotificationBridge data={data}/>
  <header class="global-nav">
    <a class="brand" href="/" aria-label="Maxer home"><span class="brand-mark small">M</span><span>Maxer</span></a>
    <button class="mobile-menu-toggle" type="button" aria-label={menuOpen?'Close navigation menu':'Open navigation menu'} aria-expanded={menuOpen} aria-controls="primary-navigation" onclick={()=>menuOpen=!menuOpen}>{menuOpen?'×':'☰'}</button>
    <nav id="primary-navigation" class:open={menuOpen} aria-label="Main navigation">
      <a class:active={page.url.pathname==='/'} aria-current={page.url.pathname==='/'?'page':undefined} href="/" onclick={()=>menuOpen=false}>Jobs</a>
      <a class:active={page.url.pathname.startsWith('/sources')} aria-current={page.url.pathname.startsWith('/sources')?'page':undefined} href="/sources" onclick={()=>menuOpen=false}>Sources</a>
      <a class:active={page.url.pathname.startsWith('/insights')} aria-current={page.url.pathname.startsWith('/insights')?'page':undefined} href="/insights" onclick={()=>menuOpen=false}>Insights</a>
      <a class:active={page.url.pathname.startsWith('/categories')} aria-current={page.url.pathname.startsWith('/categories')?'page':undefined} href="/categories" onclick={()=>menuOpen=false}>Categories</a>
      <a class:active={page.url.pathname.startsWith('/plugins')} aria-current={page.url.pathname.startsWith('/plugins')?'page':undefined} href="/plugins" onclick={()=>menuOpen=false}>Plugins</a>
      <a class:active={page.url.pathname.startsWith('/insights')} aria-current={page.url.pathname.startsWith('/insights')?'page':undefined} href="/insights" onclick={()=>menuOpen=false}>Insights</a>
      <a class:active={page.url.pathname.startsWith('/categories')} aria-current={page.url.pathname.startsWith('/categories')?'page':undefined} href="/categories" onclick={()=>menuOpen=false}>Categories</a>
      <a class:active={page.url.pathname.startsWith('/plugins')} aria-current={page.url.pathname.startsWith('/plugins')?'page':undefined} href="/plugins" onclick={()=>menuOpen=false}>Plugins</a>
      <a class:active={page.url.pathname.startsWith('/applications')} aria-current={page.url.pathname.startsWith('/applications')?'page':undefined} href="/applications" onclick={()=>menuOpen=false}>Applications</a>
      <a class:active={page.url.pathname.startsWith('/accounts')} aria-current={page.url.pathname.startsWith('/accounts')?'page':undefined} href="/accounts" onclick={()=>menuOpen=false}>Accounts</a>
      <a class:active={page.url.pathname.startsWith('/browser-profiles')} aria-current={page.url.pathname.startsWith('/browser-profiles')?'page':undefined} href="/browser-profiles" onclick={()=>menuOpen=false}>Profiles</a>
      <a class:active={page.url.pathname.startsWith('/resumes')||page.url.pathname.startsWith('/tailor')||page.url.pathname.startsWith('/cover-letters')} aria-current={page.url.pathname.startsWith('/resumes')||page.url.pathname.startsWith('/tailor')||page.url.pathname.startsWith('/cover-letters')?'page':undefined} href="/resumes" onclick={()=>menuOpen=false}>Resumes</a>
      <a class:active={page.url.pathname.startsWith('/vault')} aria-current={page.url.pathname.startsWith('/vault')?'page':undefined} href="/vault" onclick={()=>menuOpen=false}>Vault</a>
      <a class:active={page.url.pathname.startsWith('/preferences')} aria-current={page.url.pathname.startsWith('/preferences')?'page':undefined} href="/preferences" aria-label="Preferences" onclick={()=>menuOpen=false}>Settings</a>
    </nav>
    <div class="nav-tools">
      <button class="quiet-button motion-toggle" type="button" aria-pressed={animationsEnabled} onclick={toggleAnimations}>{animationsEnabled?'Animations on':'Animations off'}</button>
      <button class="quiet-button" type="button" onclick={lockWorkspace}>Lock</button>
    </div>
  </header>
{/if}
<div class="route-transition"><slot/></div>
{#if data.authenticated&&showTop}<button class="back-to-top" type="button" aria-label="Back to top" onclick={()=>window.scrollTo({top:0,behavior:animationsEnabled?'smooth':'auto'})}>↑</button>{/if}
