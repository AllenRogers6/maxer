import { describe, expect, it } from 'vitest';
import {
  applicationQuestionPromptsAreEquivalent,
  buildApplicationQuestionIdentity,
  buildApplicationQuestionStructuralSignals,
  canUseApplicationQuestionDraft
} from './application-question-identity.js';
const base = {
  prompt: 'Are you authorized to work in the United States?',
  answerKind: 'single-choice',
  options: [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no' }],
  scope: ['provider:greenhouse', 'form:application', 'frame:https://boards.example/jobs/1'],
  structuralSignals: ['name:work_authorized', 'id:work-authorized']
};
describe('shared application question identity', () => {
  it('builds the same structural identity signals for browser and Junkie controls', () => {
    expect(buildApplicationQuestionStructuralSignals({
      id: 'work-authorized',
      name: 'work_authorized',
      groupName: 'eligibility',
      dataAutomationId: 'work-authorization',
      dataTestId: 'work-auth',
      dataTest: 'eligibility-field',
      dataQa: 'authorization',
      dataFieldId: 'work-authorization-field'
    })).toEqual([
      'id:work-authorized',
      'name:work_authorized',
      'name:eligibility',
      'automation:work-authorization',
      'testid:work-auth',
      'test:eligibility-field',
      'qa:authorization',
      'field:work-authorization-field'
    ]);
    expect(buildApplicationQuestionStructuralSignals({})).toEqual([]);
  });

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
    const ordinal = buildApplicationQuestionIdentity({ ...base, repeaterItemStable: false });
    expect(ordinal.identityTrust).toBe('ambiguous');
    expect(ordinal.structuralIdentityTrust).toBe('weak');
  });
  it('marks semantic collisions ambiguous despite distinct structural keys', () => {
    const first = buildApplicationQuestionIdentity(base);
    const second = buildApplicationQuestionIdentity({ ...base, structuralSignals: ['name:work_authorized_secondary','id:work-authorized-secondary'], duplicateSemanticIdentity: true });
    expect(first.semanticKey).toBe(second.semanticKey);
    expect(first.structuralKey).not.toBe(second.structuralKey);
    expect(second.identityTrust).toBe('ambiguous');
    expect(second.structuralIdentityTrust).toBe('stable');
  });

  it('allows exact application-scoped answers for stable controls but blocks shared reuse on collisions', () => {
    const collision = buildApplicationQuestionIdentity({ ...base, duplicateSemanticIdentity: true });
    expect(canUseApplicationQuestionDraft({
      identityTrust: collision.identityTrust,
      structuralIdentityTrust: collision.structuralIdentityTrust,
      exactApplicationDraft: true
    })).toBe(true);
    expect(canUseApplicationQuestionDraft({
      identityTrust: collision.identityTrust,
      structuralIdentityTrust: collision.structuralIdentityTrust,
      exactApplicationDraft: false
    })).toBe(false);
    const weak = buildApplicationQuestionIdentity({ ...base, repeaterItemStable: false });
    expect(canUseApplicationQuestionDraft({
      identityTrust: weak.identityTrust,
      structuralIdentityTrust: weak.structuralIdentityTrust,
      exactApplicationDraft: true
    })).toBe(false);
  });
  it('scopes employer-specific questions to the employer', () => {
    const acme = buildApplicationQuestionIdentity({ ...base, prompt: 'Have you previously worked here?', employerScoped: true, employerName: 'Acme Inc.' });
    const other = buildApplicationQuestionIdentity({ ...base, prompt: 'Have you previously worked here?', employerScoped: true, employerName: 'Example LLC' });
    expect(acme.semanticKey).not.toBe(other.semanticKey);
  });
});
