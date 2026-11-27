import { expect, test } from '@playwright/test';

const resourceId = '00000000-0000-4000-8000-000000000001';

const protectedReadRoutes = [
  '/api/accounts',
  '/api/application-adapters',
  '/api/application-sessions',
  '/api/applications',
  '/api/browser-profiles',
  '/api/career-assessments',
  '/api/career-learning-resources',
  '/api/career-workspace',
  '/api/categories',
  '/api/cluster/status',
  '/api/credential-providers',
  '/api/custom-boards',
  '/api/custom-feeds',
  '/api/data/export',
  '/api/desktop/preferences',
  '/api/employer-boards',
  '/api/extension/connections',
  '/api/jobs',
  '/api/local-ai',
  '/api/notifications',
  '/api/plugins',
  '/api/preferences',
  '/api/progress',
  '/api/resume-snippets',
  '/api/resumes',
  '/api/sources',
  '/api/vault',
  '/api/employer-boards',
  '/api/exchange-rates',
  '/api/search-presets',
  '/api/ai/consent-events',
  '/api/application-replies',
  '/api/notification-settings',
  '/api/resumes/' + resourceId,
  '/api/resumes/' + resourceId + '/preview',
  '/api/sources/' + resourceId + '/policy',
  '/api/sources/' + resourceId + '/history',
  '/api/plugins/' + resourceId + '/storage',
  '/api/jobs/' + resourceId + '/categories'
] as const;

const protectedMutationRoutes = [
  { method: 'POST', path: '/api/applications' },
  { method: 'POST', path: '/api/career-assessments' },
  { method: 'POST', path: '/api/custom-boards' },
  { method: 'POST', path: '/api/custom-feeds' },
  { method: 'POST', path: '/api/data/delete' },
  { method: 'PUT', path: '/api/desktop/preferences' },
  { method: 'POST', path: '/api/extension/connections' },
  { method: 'POST', path: '/api/jobs' },
  { method: 'PATCH', path: '/api/local-ai' },
  { method: 'POST', path: '/api/onboarding' },
  { method: 'POST', path: '/api/plugins' },
  { method: 'PUT', path: '/api/preferences' },
  { method: 'PUT', path: '/api/profile' },
  { method: 'PUT', path: '/api/progress' },
  { method: 'POST', path: '/api/resume-snippets' },
  { method: 'POST', path: '/api/resumes' },
  { method: 'POST', path: '/api/vault' },
  { method: 'POST', path: '/api/vault/credentials' },
  { method: 'POST', path: '/api/searches' },
  { method: 'PUT', path: '/api/schedule' },
  { method: 'POST', path: '/api/analytics' },
  { method: 'POST', path: '/api/ai/improve' },
  { method: 'POST', path: '/api/sources/bulk' },
  { method: 'POST', path: '/api/exchange-rates' },
  { method: 'POST', path: '/api/search-presets' },
  { method: 'POST', path: '/api/onboarding/skip' },
  { method: 'POST', path: '/api/local-ai/setup' },
  { method: 'POST', path: '/api/local-ai/search' },
  { method: 'POST', path: '/api/local-ai/discover' },
  { method: 'POST', path: '/api/plugins/install' },
  { method: 'POST', path: '/api/plugins/inspect' },
  { method: 'POST', path: '/api/jobs/import' },
  { method: 'POST', path: '/api/diagnostics/client' },
  { method: 'PUT', path: '/api/progress/cosmetics' },
  { method: 'PATCH', path: '/api/jobs/' + resourceId },
  { method: 'DELETE', path: '/api/jobs/' + resourceId },
  { method: 'PATCH', path: '/api/plugins/' + resourceId },
  { method: 'DELETE', path: '/api/plugins/' + resourceId },
  { method: 'PATCH', path: '/api/sources/' + resourceId },
  { method: 'DELETE', path: '/api/sources/' + resourceId },
  { method: 'PATCH', path: '/api/accounts/' + resourceId },
  { method: 'DELETE', path: '/api/accounts/' + resourceId },
  { method: 'PATCH', path: '/api/categories/' + resourceId },
  { method: 'DELETE', path: '/api/categories/' + resourceId },
  { method: 'PATCH', path: '/api/custom-feeds/' + resourceId },
  { method: 'DELETE', path: '/api/custom-feeds/' + resourceId },
  { method: 'PATCH', path: '/api/custom-boards/' + resourceId },
  { method: 'DELETE', path: '/api/custom-boards/' + resourceId },
  { method: 'PATCH', path: '/api/notifications/' + resourceId },
  { method: 'PUT', path: '/api/sources/' + resourceId + '/policy' },
  { method: 'PUT', path: '/api/plugins/' + resourceId + '/storage' },
  { method: 'PUT', path: '/api/jobs/' + resourceId + '/categories' },
  { method: 'POST', path: '/api/search-presets/' + resourceId },
  { method: 'DELETE', path: '/api/search-presets/' + resourceId },
  { method: 'PUT', path: '/api/cover-letters/' + resourceId },
  { method: 'PATCH', path: '/api/resume-snippets/' + resourceId },
  { method: 'PATCH', path: '/api/employer-boards/' + resourceId },
  { method: 'POST', path: '/api/resumes/' + resourceId + '/extract' },
  { method: 'PUT', path: '/api/resumes/' + resourceId + '/extract' },
  { method: 'PATCH', path: '/api/jobs/' + resourceId + '/disposition' },
  { method: 'POST', path: '/api/jobs/' + resourceId + '/cover-letter' },
  { method: 'POST', path: '/api/jobs/' + resourceId + '/tailor' },
  { method: 'DELETE', path: '/api/local-ai/managed' }
] as const;

test.describe('unauthenticated API access', () => {
  for (const path of protectedReadRoutes) {
    test('GET ' + path + ' requires a local owner session', async ({ request }) => {
      const response = await request.get(path);
      expect(response.status(), path + ' must not expose workspace data').toBe(401);
    });
  }

  for (const route of protectedMutationRoutes) {
    test(route.method + ' ' + route.path + ' requires a local owner session', async ({ request }) => {
      const response = await request.fetch(route.path, {
        method: route.method,
        data: {}
      });
      expect(response.status(), route.method + ' ' + route.path + ' must reject unauthenticated writes').toBe(401);
    });
  }

  test('extension status requires a valid extension connection token', async ({ request }) => {
    const response = await request.get('/api/extension/status');
    expect(response.status()).toBe(401);
  });
});
