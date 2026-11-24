import { describe, expect, it } from 'vitest';
import { applicationQuestionPromptsAreEquivalent, buildApplicationQuestionIdentity } from './application-question-identity.js';
const base = {
  prompt: 'Are you authorized to work in the United States?',
  answerKind: 'single-choice',
  options: [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }],
  scope: ['provider:greenhouse', 'form:application', 'frame:https://boards.example/jobs/1'],
  structuralSignals: ['name:work_authorized', 'id:work-authorized']
};
describe('shared application question identity', () => {
  it('keeps semantic option identity independent of option order', () => {
    const first = buildApplicationQuestionIdentity(base);
    const reordered = buildApplicationQuestionIdentity({ ...base, options: [...base.options].reverse() });
    expect(reordered.semanticKey).toBe(first.semanticKey);
    expect(reordered.structuralKey).toBe(first.structuralKey);
  });
  it('preserves negation and numeric distinctions', () => {
    const positive = buildApplicationQuestionIdentity(base);
    const negative = buildApplicationQuestionIdentity({ ...base, prompt: 'Are you not authorized to work in the United States?' });
    const twoYears = buildApplicationQuestionIdentity({ ...base, prompt: 'Do you have 2 years of experience?' });
    const threeYears = buildApplicationQuestionIdentity({ ...base, prompt: 'Do you have 3 years of experience?' });
    expect(negative.semanticKey).not.toBe(positive.semanticKey);
    expect(threeYears.semanticKey).not.toBe(twoYears.semanticKey);
    expect(applicationQuestionPromptsAreEquivalent('Current employer *', 'Current employer (required)')).toBe(true);
  });
  it('does not trust generated-only or ordinal repeater identities', () => {
    expect(buildApplicationQuestionIdentity({ ...base, structuralSignals: ['id:react-aria-14', 'name:field-12'] }).identityTrust).toBe('weak');
    expect(buildApplicationQuestionIdentity({ ...base, repeaterItemStable: false }).identityTrust).toBe('ambiguous');
  });
  it('marks semantic collisions ambiguous despite distinct structural keys', () => {
    const first = buildApplicationQuestionIdentity(base);
    const second = buildApplicationQuestionIdentity({ ...base, structuralSignals: ['name:work_authorized_secondary','id:work-authorized-secondary'], duplicateSemanticIdentity: true });
    expect(first.semanticKey).toBe(second.semanticKey);
    expect(first.structuralKey).not.toBe(second.structuralKey);
    expect(second.identityTrust).toBe('ambiguous');
  });
  it('scopes employer-specific questions to the employer', () => {
    const acme = buildApplicationQuestionIdentity({ ...base, prompt: 'Have you previously worked here?', employerScoped: true, employerName: 'Acme Inc.' });
    const other = buildApplicationQuestionIdentity({ ...base, prompt: 'Have you previously worked here?', employerScoped: true, employerName: 'Example LLC' });
    expect(acme.semanticKey).not.toBe(other.semanticKey);
  });
});
