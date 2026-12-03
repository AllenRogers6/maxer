import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, createApplication } from './jobs.js';
import {
  createNetworkingContact, createNetworkingInteraction, deleteNetworkingContact,
  getNetworkingContact, listNetworkingContacts, listNetworkingInteractions,
  normalizeNetworkingContactInput, NetworkingError, updateNetworkingContact, type NetworkingContactInput
} from './networking.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-networking-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase().sqlite.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('networking-test-owner', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function contactInput(overrides: Record<string, unknown> = {}): NetworkingContactInput {
  return {
    fullName: 'Jordan Lee',
    company: 'Northstar Systems',
    role: 'Technical Recruiter',
    email: 'Jordan.Lee@example.com',
    phone: '612-555-0100',
    linkedinUrl: 'https://www.linkedin.com/in/jordan-lee/',
    relationshipType: 'recruiter',
    source: 'Local technology meetup',
    notes: 'Interested in entry-level support and software roles.',
    ...overrides
  } as NetworkingContactInput;
}

describe('networking contacts', () => {
  it('creates, lists, updates, and deletes owner-scoped contacts', () => {
    const created = createNetworkingContact(1, contactInput());
    expect(created).toMatchObject({
      fullName: 'Jordan Lee',
      company: 'Northstar Systems',
      email: 'jordan.lee@example.com',
      relationshipType: 'recruiter',
      status: 'prospect',
      interactionCount: 0
    });
    expect(listNetworkingContacts(1)).toContainEqual(expect.objectContaining({ id: created.id }));
    expect(listNetworkingContacts(2)).toEqual([]);
    expect(getNetworkingContact(2, created.id)).toBeNull();

    const updated = updateNetworkingContact(1, created.id, contactInput({
      company: 'Northstar Labs',
      status: 'connected',
      notes: 'Connected after the meetup.'
    }));
    expect(updated).toMatchObject({ company: 'Northstar Labs', status: 'connected' });
    expect(updateNetworkingContact(2, created.id, contactInput())).toBeNull();
    expect(deleteNetworkingContact(2, created.id)).toBe(false);
    expect(deleteNetworkingContact(1, created.id)).toBe(true);
    expect(getNetworkingContact(1, created.id)).toBeNull();
  });

  it('validates contact details and restricts LinkedIn links to real HTTPS LinkedIn profile paths', () => {
    const normalized = normalizeNetworkingContactInput(contactInput({
      email: '  Jordan.Lee@example.com  ',
      linkedinUrl: 'https://www.linkedin.com/in/jordan-lee/'
    }));
    expect(normalized.email).toBe('jordan.lee@example.com');
    expect(normalized.linkedinUrl).toBe('https://www.linkedin.com/in/jordan-lee');
    expect(() => normalizeNetworkingContactInput(contactInput({ fullName: '   ' }))).toThrow(/contact name/i);
    expect(() => normalizeNetworkingContactInput(contactInput({ email: 'not-an-email' }))).toThrow(/valid email/i);
    expect(() => normalizeNetworkingContactInput(contactInput({ linkedinUrl: 'http://www.linkedin.com/in/jordan' }))).toThrow(NetworkingError);
    expect(() => normalizeNetworkingContactInput(contactInput({ linkedinUrl: 'https://linkedin.com.evil.test/in/jordan' }))).toThrow(NetworkingError);
    expect(() => normalizeNetworkingContactInput(contactInput({ linkedinUrl: 'https://www.linkedin.com/jobs/' }))).toThrow(NetworkingError);
  });

  it('records owner-scoped interactions, updates follow-up state, and cascades on contact deletion', () => {
    const created = createNetworkingContact(1, contactInput());
    const occurredAt = new Date(Date.now() - 60_000).toISOString();
    const followUpAt = new Date(Date.now() + 3 * 86400000).toISOString();
    const interaction = createNetworkingInteraction(1, created.id, {
      kind: 'meeting',
      summary: 'Discussed the company support team and upcoming openings.',
      occurredAt,
      nextFollowUpAt: followUpAt
    });
    expect(interaction).toMatchObject({
      contactId: created.id,
      kind: 'meeting',
      summary: 'Discussed the company support team and upcoming openings.',
      nextFollowUpAt: followUpAt
    });
    expect(getNetworkingContact(1, created.id)).toMatchObject({
      status: 'contacted',
      lastContactedAt: occurredAt,
      nextFollowUpAt: followUpAt,
      interactionCount: 1
    });
    expect(listNetworkingInteractions(1, created.id)).toEqual([interaction]);
    expect(() => listNetworkingInteractions(2, created.id)).toThrow(NetworkingError);
    expect(() => createNetworkingInteraction(2, created.id, { kind: 'note', summary: 'Cross-owner attempt' })).toThrow(/not found/i);
    expect(deleteNetworkingContact(1, created.id)).toBe(true);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM networking_interactions WHERE contact_id = ?')
      .get(created.id)).toEqual({ count: 0 });
  });

  it('links an interaction only to an application in the same workspace', () => {
    const job = addManualJob({
      title: 'Technical Support Specialist',
      employerName: 'Northstar Systems',
      locationText: 'Minneapolis, MN',
      url: 'https://example.test/jobs/support-specialist'
    });
    const application = createApplication(job.id);
    const contact = createNetworkingContact(1, contactInput());
    const linked = createNetworkingInteraction(1, contact.id, {
      kind: 'email',
      summary: 'Recruiter confirmed the application was received.',
      applicationId: application.id
    });
    expect(linked.applicationId).toBe(application.id);
    expect(() => createNetworkingInteraction(1, contact.id, {
      kind: 'note',
      summary: 'Attempt to link an unrelated application.',
      applicationId: 'missing-application'
    })).toThrow(/application was not found/i);
  });

  it('enforces bounded records and rejects invalid owners and interaction values', () => {
    expect(() => listNetworkingContacts(0)).toThrow(/authentication/i);
    expect(() => createNetworkingInteraction(1, 'missing', { kind: 'note', summary: 'No contact' })).toThrow(/not found/i);
    expect(() => createNetworkingContact(1, contactInput({ notes: 'x'.repeat(4001) }))).toThrow(/4000/i);
    expect(() => createNetworkingContact(1, contactInput({ relationshipType: 'unknown' }))).toThrow(/relationship type/i);
  });
});
