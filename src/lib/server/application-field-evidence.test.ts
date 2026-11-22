import { describe, expect, it } from 'vitest';
import {
  buildBrowserFieldIdentitySignals,
  createBrowserFieldEvidenceRecord,
  hasStrongBrowserFieldIdentity,
  scoreBrowserFieldIdentitySignals,
  mayWriteBrowserField
} from './application-field-evidence.js';

describe('browser field evidence policy', () => {
  it('accepts an exact ATS schema field identity as a single authoritative signal', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      name: 'job_application[first_name]',
      label: 'First name'
    }, 'job_application[first_name]');

    expect(signals).toEqual([{ kind: 'ats_schema', value: 'job_application[first_name]' }]);
    expect(hasStrongBrowserFieldIdentity(signals)).toBe(true);
  });

  it('scores independent identity evidence using bounded weighted confidence', () => {
    expect(scoreBrowserFieldIdentitySignals([{ kind: 'ats_schema', value: 'candidate_email' }])).toBe(100);
    expect(scoreBrowserFieldIdentitySignals([{ kind: 'control_identifier', value: 'name:email' }, { kind: 'accessible_name', value: 'Email' }])).toBe(75);
    expect(scoreBrowserFieldIdentitySignals([{ kind: 'accessible_name', value: 'Email' }])).toBe(0);
  });

  it('requires two independent identity signals when no exact ATS schema ID exists', () => {
    expect(hasStrongBrowserFieldIdentity(buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      name: 'first_name',
      label: 'First name'
    }))).toBe(true);
    expect(hasStrongBrowserFieldIdentity(buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      autocomplete: 'given-name',
      ariaLabel: 'First name'
    }))).toBe(true);
  });

  it('uses provider-specific field identifiers when an accessible label corroborates them', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      dataAutomationId: 'legalNameSection_firstName',
      ariaLabel: 'First name'
    });
    expect(signals).toEqual([
      { kind: 'control_identifier', value: 'data-automation-id:legalNameSection_firstName' },
      { kind: 'accessible_name', value: 'First name' }
    ]);
    expect(hasStrongBrowserFieldIdentity(signals)).toBe(true);
  });

  it('does not treat generic ATS wrapper attributes as field identities', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      dataAutomationId: 'formField',
      dataTestId: 'application-form'
    });
    expect(signals).toEqual([]);
    expect(hasStrongBrowserFieldIdentity(signals)).toBe(false);
  });

  it('uses explicit accessible label references when native and ATS identifiers are absent', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      ariaLabelledBy: 'candidate-first-name-label',
      ariaLabel: 'First name'
    });
    expect(signals).toEqual([
      { kind: 'control_identifier', value: 'aria-labelledby:candidate-first-name-label' },
      { kind: 'accessible_name', value: 'First name' }
    ]);
    expect(hasStrongBrowserFieldIdentity(signals)).toBe(true);
  });

  it('preserves multiple accessible label references as one stable identity', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      ariaLabelledBy: 'candidate-first-name-label candidate-first-name-hint',
      ariaLabel: 'First name'
    });
    expect(signals[0]).toEqual({
      kind: 'control_identifier',
      value: 'aria-labelledby:candidate-first-name-label candidate-first-name-hint'
    });
    expect(hasStrongBrowserFieldIdentity(signals)).toBe(true);
  });

  it('rejects generic and malformed accessible label references as field identities', () => {
    for (const ariaLabelledBy of ['label', 'form field', 'first name label<script>', 'x'.repeat(200)]) {
      const signals = buildBrowserFieldIdentitySignals({
        tagName: 'input',
        type: 'text',
        ariaLabelledBy,
        ariaLabel: 'First name'
      });
      expect(signals.some((signal) => signal.kind === 'control_identifier')).toBe(false);
      expect(hasStrongBrowserFieldIdentity(signals)).toBe(false);
    }
  });

  it('accepts an explicit accessible name corroborated by a specialized input type', () => {
    const emailSignals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'email',
      ariaLabel: 'Email address'
    });
    expect(emailSignals.map((signal) => signal.kind)).toEqual([
      'accessible_name',
      'specialized_control'
    ]);
    expect(hasStrongBrowserFieldIdentity(emailSignals)).toBe(true);
  });

  it('abstains when a field is identified by only one semantic signal', () => {
    expect(hasStrongBrowserFieldIdentity(buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      label: 'First name'
    }))).toBe(false);
    expect(hasStrongBrowserFieldIdentity(buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      name: 'candidate_field'
    }))).toBe(false);
  });

  it('does not count duplicated accessible labels as independent signals', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'text',
      label: 'First name',
      ariaLabel: 'First name',
      placeholder: 'First name'
    });
    expect(signals.map((signal) => signal.kind)).toEqual(['accessible_name']);
    expect(hasStrongBrowserFieldIdentity(signals)).toBe(false);
  });

  it('requires a stable field ID, confirmed source, closed mapping rule, and strong identity', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'email',
      name: 'email'
    });
    const plan = {
      fieldId: 'field-0123456789abcdefabcd',
      signals,
      valueSource: 'confirmed_profile' as const,
      mappingRule: 'profile_field' as const
    };

    expect(mayWriteBrowserField(plan)).toBe(true);
    expect(mayWriteBrowserField({ ...plan, valueSource: 'model_generated' as never })).toBe(false);
    expect(mayWriteBrowserField({ ...plan, mappingRule: 'fuzzy' as never })).toBe(false);
    expect(mayWriteBrowserField({ ...plan, fieldId: 'email' })).toBe(false);
    expect(mayWriteBrowserField({ ...plan, signals: [] })).toBe(false);
  });

  it('records only bounded, source-traceable evidence and rejects invalid metadata', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'email',
      name: 'email'
    });
    const evidence = createBrowserFieldEvidenceRecord({
      fieldId: 'field-0123456789abcdefabcd',
      label: 'Email',
      pageUrl: 'https://boards.greenhouse.io/example/jobs/123',
      signals,
      valueSource: 'confirmed_profile',
      mappingRule: 'profile_field',
      verifyResult: 'passed',
      verificationReason: 'dom_value_and_native_validity',
      recordedAt: new Date().toISOString()
    });

    expect(evidence).toMatchObject({
      fieldId: 'field-0123456789abcdefabcd',
      valueSource: 'confirmed_profile',
      mappingRule: 'profile_field',
      verifyResult: 'passed'
    });
    expect(() => createBrowserFieldEvidenceRecord({
      ...evidence,
      pageUrl: 'http://example.test'
    })).toThrow('Field evidence metadata is invalid.');
  });

  it('preserves explicit failed verification for review without treating it as trusted', () => {
    const signals = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: 'email',
      name: 'email'
    });
    const evidence = createBrowserFieldEvidenceRecord({
      fieldId: 'field-0123456789abcdefabcd',
      label: 'Email',
      pageUrl: 'https://boards.greenhouse.io/example/jobs/123',
      signals,
      valueSource: 'confirmed_profile',
      mappingRule: 'profile_field',
      verifyResult: 'failed',
      verificationReason: 'employer_validation_failed',
      recordedAt: new Date().toISOString()
    });

    expect(evidence.verifyResult).toBe('failed');
  });
});
