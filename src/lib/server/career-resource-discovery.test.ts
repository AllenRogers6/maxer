import { describe, expect, it } from 'vitest';
import {
  accessFromEvidence,
  buildDiscoveredResources,
  normalizeSearchResults,
  parseCareerResourceDiscoveryInput
} from './career-resource-discovery.js';

describe('career resource discovery', () => {
  it('requires explicit consent and validates provider and occupation input', () => {
    expect(parseCareerResourceDiscoveryInput({
      occupationCode: '15-1252.00',
      query: 'open source portfolio projects',
      provider: 'searxng',
      consent: true
    })).toEqual({
      occupationCode: '15-1252.00',
      query: 'open source portfolio projects',
      provider: 'searxng',
      consent: true
    });
    expect(() => parseCareerResourceDiscoveryInput({
      occupationCode: '15-1252.00',
      provider: 'tavily',
      consent: false
    })).toThrow(/consent/i);
    expect(() => parseCareerResourceDiscoveryInput({
      occupationCode: '15-1252.00',
      provider: 'unknown',
      consent: true
    })).toThrow(Error);
    expect(() => parseCareerResourceDiscoveryInput({
      occupationCode: '15-1252.00',
      provider: 'brave',
      consent: true,
      resumeText: 'must never be accepted'
    })).toThrow(Error);
  });

  it('accepts only HTTPS public search links and removes duplicate destinations', () => {
    const results = normalizeSearchResults([
      { title: 'Free course', url: 'https://learn.example.org/path?ref=one', content: 'Free course' },
      { title: 'Same page', url: 'https://learn.example.org/path?ref=two', content: 'duplicate' },
      { title: 'Loopback', url: 'https://127.0.0.1/admin', content: 'local' },
      { title: 'Non-HTTPS', url: 'http://example.org/course', content: 'not secure' },
      { title: 'Credential URL', url: 'https://user:pass@example.org/course', content: 'secret' }
    ]);
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual(expect.objectContaining({
      id: 'resource-1',
      title: 'Free course',
      url: 'https://learn.example.org/path?ref=one'
    }));
  });

  it('derives access labels from search evidence and leaves unverified prices unknown', () => {
    expect(accessFromEvidence('Open course', 'Free and open access')).toEqual(expect.objectContaining({ access: 'free' }));
    expect(accessFromEvidence('Training', 'Free lessons; paid certificate available')).toEqual(expect.objectContaining({ access: 'freemium' }));
    expect(accessFromEvidence('Certification bootcamp', 'Tuition is required')).toEqual(expect.objectContaining({ access: 'paid' }));
    expect(accessFromEvidence('Professional community', 'Join discussions with practitioners')).toEqual(expect.objectContaining({ access: 'unknown' }));
  });

  it('maps AI classifications only to known search results and retains their original URLs', () => {
    const results = [
      { id: 'resource-1', title: 'Open cyber labs', url: 'https://example.org/labs', content: 'Free hands-on exercises' },
      { id: 'resource-2', title: 'Practitioner forum', url: 'https://example.org/community', content: 'Peer discussion' }
    ];
    const output = buildDiscoveredResources(results, JSON.stringify({
      items: [
        { id: 'resource-2', type: 'community', relevance: 88, reason: 'Practitioner discussion relevant to the role.' },
        { id: 'invented-resource', type: 'course', relevance: 99, reason: 'This is not an actual search result.' },
        { id: 'resource-1', type: 'practice', relevance: 96, reason: 'Hands-on exercises support applied learning.' }
      ]
    }), 'Information Security Analysts', 'blue-team practice');
    expect(output.map((item) => item.id)).toEqual(['resource-1', 'resource-2']);
    expect(output[0]).toEqual(expect.objectContaining({
      url: 'https://example.org/labs',
      type: 'practice',
      category: 'Practice, projects, and simulations',
      access: 'free'
    }));
    expect(output[1]).toEqual(expect.objectContaining({
      url: 'https://example.org/community',
      type: 'community',
      access: 'unknown'
    }));
  });

  it('rejects malformed and duplicate AI classifications', () => {
    const results = [{ id: 'resource-1', title: 'Reference', url: 'https://example.org', content: '' }];
    expect(() => buildDiscoveredResources(results, 'not json', 'Career', '')).toThrow(/invalid resource classification/i);
    const output = buildDiscoveredResources(results, JSON.stringify({
      items: [
        { id: 'resource-1', type: 'reference', relevance: 80, reason: 'Useful reference.' },
        { id: 'resource-1', type: 'course', relevance: 99, reason: 'Duplicate ID.' }
      ]
    }), 'Career', '');
    expect(output).toHaveLength(1);
    expect(output[0]?.type).toBe('reference');
  });
});
