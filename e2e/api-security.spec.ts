import { expect, test } from '@playwright/test';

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
  '/api/vault'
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
  { method: 'POST', path: '/api/vault/credentials' }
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
