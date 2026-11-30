import { describe, expect, it } from 'vitest';
import { buildApplicationFormModel, classifyApplicationFormWidget } from './application-form-model.js';
import { DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG, resolveConfiguredProfileField } from '../application-adapter-config.js';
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


describe('autofill regression safety', () => {
  const base = {
    version: 1 as const,
    provider: 'greenhouse',
    pageUrl: 'https://boards.greenhouse.io/acme/jobs/1',
    scannedAt: '2026-11-29T12:00:00.000Z',
    mutationVersion: 'fixture-1'
  };

  function formField(input: {
    id: string;
    label: string;
    name: string;
    type?: string;
    required?: boolean;
    state?: 'blank' | 'invalid' | 'populated';
  }) {
    const evidence = buildBrowserFieldIdentitySignals({
      tagName: 'input',
      type: input.type ?? 'text',
      name: input.name,
      label: input.label,
      dataAutomationId: input.id
    });
    return {
      id: input.id,
      label: input.label,
      tagName: 'input',
      type: input.type ?? 'text',
      role: '',
      widget: 'native' as const,
      classification: input.name,
      required: input.required ?? true,
      state: input.state ?? 'blank',
      confidence: 80,
      evidence,
      optionCount: 0,
      maxLength: 254
    };
  }

  it('blocks required employer fields when no confirmed mapping or reviewed answer exists', () => {
    const model = buildApplicationFormModel({
      ...base,
      fields: [formField({ id: 'required-phone', label: 'Phone number', name: 'phone', type: 'tel' })]
    });
    const plan = buildApplicationFillPlan(model, []);
    expect(plan.actions).toEqual([]);
    expect(plan.blockers).toContainEqual(expect.objectContaining({
      code: 'required_field_missing',
      severity: 'blocking',
      fieldId: 'required-phone'
    }));
  });

  it('reports invalid required fields without silently replacing their values', () => {
    const evidence = buildBrowserFieldIdentitySignals({
      tagName: 'input', type: 'email', name: 'email', label: 'Email address'
    });
    const model = buildApplicationFormModel({
      ...base,
      fields: [formField({
        id: 'invalid-email', label: 'Email address', name: 'email', type: 'email', state: 'invalid'
      })]
    });
    const plan = buildApplicationFillPlan(model, [{
      fieldId: 'invalid-email',
      profileField: 'email',
      valueSource: 'confirmed_profile',
      mappingRule: 'profile_field',
      evidence
    }]);
    expect(plan.actions).toEqual([]);
    expect(plan.blockers).toContainEqual(expect.objectContaining({
      code: 'field_invalid',
      severity: 'blocking',
      fieldId: 'invalid-email'
    }));
  });

  it('applies autofill safeguards across every supported ATS form fixture', () => {
    // Synthetic URL/control fixtures model each supported adapter family. They
    // exercise the shared FormModel and fill-plan contract without contacting
    // employer sites or asserting that any individual employer uses one markup.
    const providers = [
      { provider: 'greenhouse', pageUrl: 'https://boards.greenhouse.io/acme/jobs/123' },
      { provider: 'lever', pageUrl: 'https://jobs.lever.co/acme/123' },
      { provider: 'ashby', pageUrl: 'https://jobs.ashbyhq.com/acme/123' },
      { provider: 'workday', pageUrl: 'https://acme.wd5.myworkdayjobs.com/en-US/External/job/123' },
      { provider: 'icims', pageUrl: 'https://careers-acme.icims.com/jobs/123/job' },
      { provider: 'smartrecruiters', pageUrl: 'https://jobs.smartrecruiters.com/Acme/123' }
    ] as const;

    for (const { provider, pageUrl } of providers) {
      const email = formField({
        id: provider + '-candidate-email',
        label: 'Email address',
        name: 'email',
        type: 'email'
      });
      const requiredScreening = formField({
        id: provider + '-work-authorization',
        label: 'Are you authorized to work in this country?',
        name: 'work_authorization'
      });
      const model = buildApplicationFormModel({
        version: 1,
        provider,
        pageUrl,
        scannedAt: '2026-11-29T12:00:00.000Z',
        mutationVersion: provider + '-fixture-1',
        fields: [email, requiredScreening]
      });

      const missing = buildApplicationFillPlan(model, []);
      expect(missing.actions, provider + ' must not invent profile answers').toEqual([]);
      expect(missing.blockers).toContainEqual(expect.objectContaining({
        code: 'required_field_missing',
        severity: 'blocking',
        fieldId: requiredScreening.id
      }));

      const exactProposal = {
        fieldId: email.id,
        profileField: 'email' as const,
        valueSource: 'confirmed_profile' as const,
        mappingRule: 'reviewed_mapping' as const,
        evidence: email.evidence
      };
      const mapped = buildApplicationFillPlan(model, [exactProposal]);
      expect(mapped.actions, provider + ' exact email mapping').toMatchObject([
        { fieldId: email.id, profileField: 'email', mappingRule: 'reviewed_mapping' }
      ]);
      expect(mapped.blockers).toContainEqual(expect.objectContaining({
        code: 'required_field_missing',
        fieldId: requiredScreening.id
      }));

      const ambiguous = buildApplicationFillPlan(model, [exactProposal, exactProposal]);
      expect(ambiguous.actions, provider + ' duplicate mapping must never be applied').toEqual([]);
      expect(ambiguous.blockers).toContainEqual(expect.objectContaining({
        code: 'field_ambiguous',
        fieldId: email.id
      }));

      const invalidEmail = buildApplicationFormModel({
        version: 1,
        provider,
        pageUrl,
        scannedAt: '2026-11-29T12:00:00.000Z',
        mutationVersion: provider + '-invalid-fixture',
        fields: [{ ...email, state: 'invalid' }]
      });
      const invalidPlan = buildApplicationFillPlan(invalidEmail, [exactProposal]);
      expect(invalidPlan.actions, provider + ' invalid populated field').toEqual([]);
      expect(invalidPlan.blockers).toContainEqual(expect.objectContaining({
        code: 'field_invalid',
        fieldId: email.id
      }));

      const employerMapping = {
        ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
        fieldMappings: [{
          attribute: 'dataAutomationId' as const,
          value: provider + '-candidate-email',
          profileField: 'email' as const
        }]
      };
      expect(resolveConfiguredProfileField(
        { dataAutomationId: provider + '-candidate-email' },
        employerMapping,
        'Email address'
      )).toBe('email');
      expect(resolveConfiguredProfileField(
        { dataAutomationId: provider + '-candidate-email' },
        employerMapping,
        'Work authorization'
      )).toBeNull();
    }
  });

  it('blocks duplicate and weak-identity proposals while allowing an exact employer-specific mapping', () => {
    const evidence = buildBrowserFieldIdentitySignals({
      tagName: 'input', type: 'email', name: 'email', label: 'Email address',
      dataAutomationId: 'candidate-email'
    });
    const model = buildApplicationFormModel({
      ...base,
      fields: [formField({ id: 'candidate-email', label: 'Email address', name: 'email', type: 'email' })]
    });
    const proposal = {
      fieldId: 'candidate-email',
      profileField: 'email' as const,
      valueSource: 'confirmed_profile' as const,
      mappingRule: 'reviewed_mapping' as const,
      evidence
    };
    const duplicated = buildApplicationFillPlan(model, [proposal, proposal]);
    expect(duplicated.actions).toEqual([]);
    expect(duplicated.blockers).toContainEqual(expect.objectContaining({ code: 'field_ambiguous' }));

    const mapping = {
      ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
      fieldMappings: [{ attribute: 'dataAutomationId' as const, value: 'candidate-email', profileField: 'email' as const }]
    };
    expect(resolveConfiguredProfileField(
      { dataAutomationId: 'candidate-email' }, mapping, 'Email address'
    )).toBe('email');
    expect(resolveConfiguredProfileField(
      { dataAutomationId: 'candidate-email' }, mapping, 'Work authorization'
    )).toBeNull();
  });
});
