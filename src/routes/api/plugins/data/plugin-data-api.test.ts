import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { createNetworkingContact } from '#lib/server/networking.js';
import { createComingUpItem } from '#lib/server/coming-up.js';
import { GET as getNetworkingSummaries } from './networking/+server.js';
import { GET as getPlannerSummaries } from './planner/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null): never {
  return { locals: { ownerId } } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-plugin-data-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;
  client.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('plugin-data-api-owner', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('plugin data extension APIs', () => {
  it('requires an authenticated workspace for networking and planner summaries', async () => {
    expect((await getNetworkingSummaries(event(null))).status).toBe(401);
    expect((await getPlannerSummaries(event(null))).status).toBe(401);
  });

  it('returns networking summaries without direct contact details or private notes', async () => {
    createNetworkingContact(1, {
      fullName: 'Taylor Jordan',
      company: 'Example Systems',
      role: 'Recruiter',
      email: 'taylor@example.test',
      phone: '+1 612 555 0100',
      linkedinUrl: 'https://www.linkedin.com/in/taylor-jordan/',
      relationshipType: 'recruiter',
      status: 'connected',
      notes: 'Private discussion notes must not reach plugins.'
    });
    const response = await getNetworkingSummaries(event(1));
    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.contacts).toHaveLength(1);
    expect(result.contacts[0]).toMatchObject({
      fullName: 'Taylor Jordan',
      company: 'Example Systems',
      role: 'Recruiter',
      relationshipType: 'recruiter',
      status: 'connected'
    });
    expect(JSON.stringify(result)).not.toContain('taylor@example.test');
    expect(JSON.stringify(result)).not.toContain('+1 612');
    expect(JSON.stringify(result)).not.toContain('linkedin.com');
    expect(JSON.stringify(result)).not.toContain('Private discussion notes');
  });

  it('returns planner item summaries without descriptions or internal links', async () => {
    createComingUpItem(1, {
      kind: 'personal_event',
      title: 'Prepare for a career conversation',
      description: 'Private preparation notes must not reach plugins.',
      scheduledAt: new Date(Date.now() + 86_400_000).toISOString()
    });
    const response = await getPlannerSummaries(event(1));
    expect(response.status).toBe(200);
    const result = await response.json();
    const plannerItem = result.items.find((item: { title?: string }) =>
      item.title === 'Prepare for a career conversation'
    );
    expect(plannerItem).toBeDefined();
    expect(plannerItem).toMatchObject({
      kind: 'personal_event',
      title: 'Prepare for a career conversation',
      completed: false
    });
    expect(JSON.stringify(result)).not.toContain('Private preparation notes');
    expect(plannerItem).not.toHaveProperty('description');
    expect(plannerItem).not.toHaveProperty('href');
    expect(plannerItem).not.toHaveProperty('applicationId');
  });
});
