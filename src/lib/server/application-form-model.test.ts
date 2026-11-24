import { describe, expect, it } from 'vitest';
import { buildApplicationFormModel, classifyApplicationFormWidget } from './application-form-model.js';
import { buildApplicationFillPlan } from './application-fill-plan.js';
import { buildBrowserFieldIdentitySignals } from './application-field-evidence.js';

describe('validated application FormModel', () => {
  it('classifies native and custom form widgets', () => {
    expect(classifyApplicationFormWidget({ tagName: 'input', type: 'tel', dataIntlTelInputId: 'tel-1' })).toBe('international-phone');
    expect(classifyApplicationFormWidget({ tagName: 'input', type: 'text', role: 'combobox' })).toBe('aria-combobox');
    expect(classifyApplicationFormWidget({ tagName: 'input', type: 'checkbox' })).toBe('checkbox');
    for (const type of ['date', 'month', 'week', 'time', 'datetime-local']) {
      expect(classifyApplicationFormWidget({ tagName: 'input', type })).toBe('date-picker');
    }
  });

  it('rejects duplicate IDs and invalid confidence values', () => {
    const field = {
      id: 'field-1', label: 'Email', tagName: 'input', type: 'email', role: '', widget: 'native',
      classification: 'email', required: true, state: 'blank', confidence: 75,
      evidence: [{ kind: 'control_identifier', value: 'name:email' }, { kind: 'accessible_name', value: 'Email' }],
      optionCount: 0, maxLength: 254
    };
    const base = {
      version: 1, provider: 'greenhouse', pageUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      scannedAt: new Date().toISOString(), mutationVersion: null
    };
    expect(() => buildApplicationFormModel({ ...base, fields: [field, field] })).toThrow('live application form model');
    expect(() => buildApplicationFormModel({ ...base, fields: [{ ...field, confidence: 120 }] })).toThrow('live application form model');
  });

  it('attaches shared identity metadata to modeled fields', () => {
    const evidence = buildBrowserFieldIdentitySignals({
      tagName: 'input', type: 'email', name: 'email', label: 'Email address'
    });
    const model = buildApplicationFormModel({
      version: 1,
      provider: 'greenhouse',
      pageUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      scannedAt: new Date().toISOString(),
      mutationVersion: 'mutation-1',
      fields: [{
        id: 'maxer-control-email', label: 'Email address', tagName: 'input', type: 'email', role: '',
        widget: 'native', classification: 'email', required: true, state: 'blank',
        confidence: 75, evidence, optionCount: 0, maxLength: 254
      }]
    });
    expect(model.fields[0]?.identityTrust).toBe('stable');
    expect(model.fields[0]?.structuralKey).toMatch(/^question-structural-/);
    expect(model.fields[0]?.semanticKey).toMatch(/^question-semantic-/);
  });

  it('marks generated-only field identifiers as weak', () => {
    const model = buildApplicationFormModel({
      version: 1,
      provider: 'greenhouse',
      pageUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      scannedAt: new Date().toISOString(),
      mutationVersion: null,
      fields: [{
        id: 'maxer-control-0', label: 'Email address', tagName: 'input', type: 'email', role: '',
        widget: 'native', classification: 'email', required: true, state: 'blank',
        confidence: 75, evidence: [{ kind: 'control_identifier', value: 'id:field-12' }],
        optionCount: 0, maxLength: 254
      }]
    });
    expect(model.fields[0]?.identityTrust).toBe('weak');
  });

  it('keeps invalid populated fields blocked unless the caller authorizes a targeted repair', () => {
    const evidence = buildBrowserFieldIdentitySignals({ tagName: 'input', type: 'text', name: 'city', label: 'Location (City)' });
    const base = {
      version: 1 as const,
      provider: 'greenhouse',
      pageUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      scannedAt: new Date().toISOString(),
      mutationVersion: null
    };
    const proposal = {
      fieldId: 'maxer-control-city',
      profileField: 'city' as const,
      valueSource: 'confirmed_profile' as const,
      mappingRule: 'profile_field' as const,
      evidence
    };
    const invalidModel = buildApplicationFormModel({
      ...base,
      fields: [{
        id: 'maxer-control-city', label: 'Location (City)', tagName: 'input', type: 'text', role: '',
        widget: 'native', classification: 'city', required: true, state: 'invalid',
        confidence: 75, evidence, optionCount: 0, maxLength: 100
      }]
    });
    const repairModel = buildApplicationFormModel({
      ...base,
      fields: [{
        id: 'maxer-control-city', label: 'Location (City)', tagName: 'input', type: 'text', role: '',
        widget: 'native', classification: 'city', required: true, state: 'blank',
        confidence: 75, evidence, optionCount: 0, maxLength: 100
      }]
    });

    expect(buildApplicationFillPlan(invalidModel, [proposal]).actions).toHaveLength(0);
    expect(buildApplicationFillPlan(repairModel, [proposal]).actions).toMatchObject([
      { fieldId: 'maxer-control-city', profileField: 'city', valueSource: 'confirmed_profile' }
    ]);
  });

  it('creates only high-confidence fill actions and blocks duplicate mappings', () => {
    const evidence = buildBrowserFieldIdentitySignals({ tagName: 'input', type: 'email', name: 'email', label: 'Email' });
    const model = buildApplicationFormModel({
      version: 1, provider: 'greenhouse', pageUrl: 'https://boards.greenhouse.io/acme/jobs/1',
      scannedAt: new Date().toISOString(), mutationVersion: null,
      fields: [{
        id: 'maxer-control-0', label: 'Email', tagName: 'input', type: 'email', role: '',
        widget: 'native', classification: 'email', required: true, state: 'blank',
        confidence: 75, evidence, optionCount: 0, maxLength: 254
      }]
    });
    const proposal = {
      fieldId: 'maxer-control-0', profileField: 'email', valueSource: 'confirmed_profile',
      mappingRule: 'profile_field', evidence
    } as const;
    expect(buildApplicationFillPlan(model, [proposal]).actions).toHaveLength(1);
    expect(buildApplicationFillPlan(model, [proposal, proposal]).blockers[0]?.code).toBe('field_ambiguous');
    expect(buildApplicationFillPlan(model, [{ ...proposal, evidence: [{ kind: 'accessible_name', value: 'Email' }] }]).actions).toHaveLength(0);
  });
});
