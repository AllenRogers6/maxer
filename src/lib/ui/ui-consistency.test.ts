import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildThemeVariables, defaultThemePreferences } from './theme.js';

const routeRoot = fileURLToPath(new URL('../../routes/', import.meta.url));
const componentRoot = fileURLToPath(new URL('../components/', import.meta.url));
const appTemplate = readFileSync(new URL('../../app.html', import.meta.url), 'utf8');
const runtimeTheme = readFileSync(new URL('./theme.js', import.meta.url), 'utf8');
const appStyles = readFileSync(new URL('../../routes/app.css', import.meta.url), 'utf8');
const designStyles = readFileSync(new URL('../../routes/design-system.css', import.meta.url), 'utf8');
const themeOverrides = readFileSync(new URL('../../routes/theme-overrides.css', import.meta.url), 'utf8');
const homePage = readFileSync(new URL('../../routes/+page.svelte', import.meta.url), 'utf8');
const layout = readFileSync(new URL('../../routes/+layout.svelte', import.meta.url), 'utf8');
const careerActionPlan = readFileSync(new URL('../components/career/CareerActionPlan.svelte', import.meta.url), 'utf8');
const applicationsPage = readFileSync(new URL('../../routes/applications/+page.svelte', import.meta.url), 'utf8');
const sessionsPage = readFileSync(new URL('../../routes/application-sessions/+page.svelte', import.meta.url), 'utf8');
const pipelineComponent = readFileSync(new URL('../components/ui/ApplicationPipeline.svelte', import.meta.url), 'utf8');

function listSvelteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = directory + '/' + entry.name;
    if (entry.isDirectory()) return listSvelteFiles(path);
    return entry.isFile() && entry.name.endsWith('.svelte') ? [path] : [];
  });
}

const routePages = listSvelteFiles(routeRoot).filter((path) => path.endsWith('/+page.svelte'));
const applicationComponents = listSvelteFiles(componentRoot);
const applicationSources = [...routePages, ...applicationComponents]
  .filter((path) => !path.includes('/test-harness/'))
  .map((path) => ({ path, content: readFileSync(path, 'utf8') }));

describe('application UI consistency', () => {
  it('uses the shared page header across user-facing route pages', () => {
    const missingHeaders = routePages
      .filter((path) => !path.includes('/test-harness/'))
      .filter((path) => {
        const source = readFileSync(path, 'utf8');
        return !/<PageHeader\b/.test(source);
      });

    expect(missingHeaders).toEqual([]);
  });

  it('does not use browser-native confirmation, prompt, or alert dialogs', () => {
    const nativeDialogCall = /\b(?:window\.)?(?:confirm|prompt|alert)\s*\(/;
    const violations = applicationSources.flatMap(({ path, content }) =>
      content.split('\n')
        .map((line, index) => nativeDialogCall.test(line) ? path + ':' + (index + 1) : null)
        .filter((entry): entry is string => entry !== null)
    );

    expect(violations).toEqual([]);
    expect(careerActionPlan).toContain('Dialog bind:open={removeCareerDialogOpen}');
  });

  it('keeps the old topbar and page-heading visual systems out of active stylesheets', () => {
    expect(appStyles).not.toMatch(/\.topbar\b|\.page-heading\b/);
    expect(designStyles).not.toMatch(/\.topbar\b|\.page-heading\b/);
    expect(themeOverrides).not.toMatch(/\.topbar\b|\.page-heading\b/);
  });

  it('keeps runtime and pre-hydration theme token names synchronized', () => {
    const bootstrap = appTemplate.match(/<script\b(?=[^>]*\bid="maxer-theme-bootstrap")[^>]*>([\s\S]*?)<\/script>/)?.[1] ?? '';
    const bootstrapTokens = [...bootstrap.matchAll(/['"](--mx-[\w-]+)['"]\s*:/g)]
      .map((match) => match[1])
      .sort();
    const runtimeTokens = Object.keys(buildThemeVariables(defaultThemePreferences(), false))
      .filter((name) => name.startsWith('--mx-'))
      .sort();

    expect(bootstrapTokens).toEqual(runtimeTokens);
    expect(runtimeTheme).toContain('export function buildThemeVariables');
  });

  it('uses one token owner for static fallbacks and keeps guest preview theme-aware', () => {
    expect(designStyles).toContain('--mx-background: #F4F7F8');
    expect(appStyles).not.toMatch(/--mx-[\w-]+\s*:/);
    expect(themeOverrides).not.toMatch(/--mx-[\w-]+\s*:/);
    expect(homePage).toContain('class:guest-mode={data.guest}');
    expect(themeOverrides).toContain('.auth-shell.guest-mode .auth-card');
    expect(themeOverrides).toContain('.guest-demo-list article');
  });

  it('places application controls inside their destination pages instead of the global shell', () => {
    expect(layout).not.toContain('ApplicationPipeline');
    expect(layout).not.toContain('BulkApplicationActions');
    expect(layout).not.toContain('GlobalQueueControl');
    expect(applicationsPage).toContain('<ApplicationPipeline applications={data.applications} showStats={false} showQuickActions={false} showViewAllLink={false} />');
    expect(applicationsPage).toContain('{#if data.applications.length}');
    expect(applicationsPage).toContain('<BulkApplicationActions applications={data.applications} />');
    expect(sessionsPage).toContain('<GlobalQueueControl sessions={data.sessions} />');
    expect(pipelineComponent).toContain('export let showStats = true');
  });
});
