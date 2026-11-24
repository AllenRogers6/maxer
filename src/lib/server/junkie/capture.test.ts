import { describe, expect, it } from 'vitest';
import { captureJunkieForm, validateJunkieFillTargets } from './capture.js';

describe('Junkie full-form capture', () => {
  it('captures required, optional, answered, disabled, hidden, unsupported and file controls without dropping them', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'text', id: 'first', name: 'first_name', label: 'First name', required: true },
      { tagName: 'textarea', id: 'optional', name: 'notes', label: 'Additional notes', value: 'already entered' },
      { tagName: 'input', type: 'text', id: 'disabled', label: 'Disabled field', disabled: true },
      { tagName: 'input', type: 'text', id: 'hidden', label: 'Hidden field', visible: false },
      { tagName: 'input', type: 'password', id: 'password', label: 'Account password', value: 'secret' },
      { tagName: 'input', type: 'file', id: 'resume', name: 'resume', label: 'Upload resume', accept: '.pdf,.docx', required: true }
    ], { formIdentity: 'example-application' });

    expect(snapshot.summary.controls).toBe(6);
    expect(snapshot.summary.required).toBe(2);
    expect(snapshot.summary.fileUploads).toBe(1);
    expect(snapshot.summary.hidden).toBe(1);
    expect(snapshot.summary.disabled).toBe(1);
    expect(snapshot.fields.map((field) => field.id)).toHaveLength(6);
    expect(snapshot.fields.find((field) => field.controlId === 'password')?.state).toBe('blocked-sensitive');
    expect(snapshot.fields.find((field) => field.controlId === 'resume')?.accept).toBe('.pdf,.docx');
    expect(JSON.stringify(snapshot)).not.toContain('secret');
  });

  it('separates unkeyed repeated items but blocks them from reviewed autofill', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'radio', id: 'item-1-yes', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'Yes', repeaterId: 'employment-history', repeaterItemId: 'unkeyed-item-0', repeaterItemStable: false, reviewedUid: 'item-1-yes' },
      { tagName: 'input', type: 'radio', id: 'item-1-no', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'No', repeaterId: 'employment-history', repeaterItemId: 'unkeyed-item-0', repeaterItemStable: false, reviewedUid: 'item-1-no' },
      { tagName: 'input', type: 'radio', id: 'item-2-yes', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'Yes', repeaterId: 'employment-history', repeaterItemId: 'unkeyed-item-1', repeaterItemStable: false, reviewedUid: 'item-2-yes' },
      { tagName: 'input', type: 'radio', id: 'item-2-no', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'No', repeaterId: 'employment-history', repeaterItemId: 'unkeyed-item-1', repeaterItemStable: false, reviewedUid: 'item-2-no' }
    ], { formIdentity: 'unkeyed-repeaters' });

    expect(snapshot.questions).toHaveLength(2);
    expect(snapshot.fields.every((field) => !field.identityStable && field.ambiguousIdentity)).toBe(true);
    expect(snapshot.questions.every((question) => !question.eligibleForReviewedAnswer)).toBe(true);
    expect(validateJunkieFillTargets(snapshot, ['item-1-yes']).valid).toBe(false);
  });

  it('groups radio controls into one question while preserving every option and selected state', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'radio', id: 'r1', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Preferred work arrangement', optionLabel: 'Remote', label: 'Remote', value: 'remote' },
      { tagName: 'input', type: 'radio', id: 'r2', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Preferred work arrangement', optionLabel: 'Hybrid', label: 'Hybrid', value: 'hybrid', checked: true },
      { tagName: 'input', type: 'radio', id: 'r3', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Preferred work arrangement', optionLabel: 'On-site', label: 'On-site', value: 'onsite' }
    ], { formIdentity: 'work' });

    expect(snapshot.questions).toHaveLength(1);
    expect(snapshot.questions[0]?.prompt).toBe('Preferred work arrangement');
    expect(snapshot.questions[0]?.options.map((option) => option.label)).toEqual(['Remote', 'Hybrid', 'On-site']);
    expect(snapshot.questions[0]?.answered).toBe(true);
    expect(snapshot.questions[0]?.controlIds).toHaveLength(3);
  });

  it('keeps repeated radio groups separate by stable repeater item identity', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'radio', id: 'work-1-yes', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'Yes', optionValue: 'yes', repeaterId: 'employment-history', repeaterItemId: 'employment-1', formId: 'application', sectionLabel: 'Employment history' },
      { tagName: 'input', type: 'radio', id: 'work-1-no', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'No', optionValue: 'no', repeaterId: 'employment-history', repeaterItemId: 'employment-1', formId: 'application', sectionLabel: 'Employment history' },
      { tagName: 'input', type: 'radio', id: 'work-2-yes', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'Yes', optionValue: 'yes', repeaterId: 'employment-history', repeaterItemId: 'employment-2', formId: 'application', sectionLabel: 'Employment history' },
      { tagName: 'input', type: 'radio', id: 'work-2-no', name: 'current_role', groupName: 'current_role', groupLabel: 'Is this your current role?', optionLabel: 'No', optionValue: 'no', repeaterId: 'employment-history', repeaterItemId: 'employment-2', formId: 'application', sectionLabel: 'Employment history' }
    ], { formIdentity: 'repeaters' });

    expect(snapshot.questions).toHaveLength(2);
    expect(snapshot.questions.map((question) => question.options.map((option) => option.label)))
      .toEqual([['Yes', 'No'], ['Yes', 'No']]);
    expect(snapshot.questions[0]?.fingerprint).not.toBe(snapshot.questions[1]?.fingerprint);
    expect(snapshot.fields.every((field) => field.identityStable && !field.ambiguousIdentity)).toBe(true);
  });

  it('treats a grouped checkbox set as multi-select and preserves option states', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'checkbox', id: 'c1', name: 'skills', groupName: 'skills', groupLabel: 'Select skills', optionLabel: 'TypeScript', label: 'TypeScript', checked: true },
      { tagName: 'input', type: 'checkbox', id: 'c2', name: 'skills', groupName: 'skills', groupLabel: 'Select skills', optionLabel: 'Python', label: 'Python' },
      { tagName: 'input', type: 'checkbox', id: 'c3', name: 'skills', groupName: 'skills', groupLabel: 'Select skills', optionLabel: 'Rust', label: 'Rust' }
    ], { formIdentity: 'skills' });

    expect(snapshot.questions[0]?.questionKind).toBe('multi-select');
    expect(snapshot.questions[0]?.options.map((option) => option.selected)).toEqual([true, false, false]);
  });

  it('does not treat the default checkbox value as a selected answer', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input',
      type: 'checkbox',
      id: 'terms',
      name: 'terms',
      label: 'Receive updates',
      value: 'on',
      valuePresent: false,
      checked: false
    }], { formIdentity: 'unchecked-checkbox' });

    expect(snapshot.questions[0]?.answered).toBe(false);
  });

  it('preserves the employer value for each native radio option', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'radio', id: 'work-remote', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', label: 'Remote', optionLabel: 'Remote', optionValue: 'REMOTE' },
      { tagName: 'input', type: 'radio', id: 'work-onsite', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', label: 'On-site', optionLabel: 'On-site', optionValue: 'ON_SITE' }
    ], { formIdentity: 'radio-values' });

    expect(snapshot.questions[0]?.options.map((option) => option.value)).toEqual(['REMOTE', 'ON_SITE']);
  });

  it('preserves the native value for individual radio options', () => {
    const snapshot = captureJunkieForm([
      {
        tagName: 'input', type: 'radio', id: 'state-ge', name: 'state', groupName: 'state',
        groupLabel: 'State', optionLabel: 'Georgia', optionValue: 'GE'
      },
      {
        tagName: 'input', type: 'radio', id: 'state-ga', name: 'state', groupName: 'state',
        groupLabel: 'State', optionLabel: 'Georgia', optionValue: 'US-GA'
      }
    ], { formIdentity: 'radio-underlying-values' });

    expect(snapshot.questions[0]?.options.map((option) => option.value)).toEqual(['GE', 'US-GA']);
    expect(snapshot.questions[0]?.ambiguousOptions).toBe(true);
  });

  it('marks read-only controls with a dedicated capture state and blocks them', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input', type: 'text', id: 'readonly', name: 'readonly',
      reviewedUid: 'readonly', label: 'Read-only field', readOnly: true
    }], { formIdentity: 'readonly-state' });

    expect(snapshot.fields[0]?.state).toBe('read-only');
    expect(validateJunkieFillTargets(snapshot, ['readonly']).valid).toBe(false);
  });

  it('preserves custom option values and marks duplicate labels as ambiguous', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'div',
      role: 'combobox',
      id: 'country',
      label: 'Country',
      options: [
        { label: 'Georgia', value: 'GE' },
        { label: 'Georgia', value: 'US-GA' }
      ]
    }], { formIdentity: 'country' });

    expect(snapshot.questions[0]?.options).toHaveLength(2);
    expect(snapshot.questions[0]?.ambiguousOptions).toBe(true);
    expect(snapshot.questions[0]?.eligibleForReviewedAnswer).toBe(false);
  });

  it('reports option and control truncation instead of claiming complete coverage', () => {
    const controls = [
      {
        tagName: 'select',
        id: 'region',
        name: 'region',
        label: 'Region',
        options: Array.from({ length: 8 }, (_, index) => ({ label: 'Region ' + index, value: String(index) }))
      },
      { tagName: 'input', type: 'text', id: 'extra', name: 'extra', label: 'Extra' }
    ];
    const snapshot = captureJunkieForm(controls, {
      formIdentity: 'large-form',
      maxControls: 1,
      maxOptionsPerControl: 3
    });

    expect(snapshot.fields).toHaveLength(1);
    expect(snapshot.fields[0]?.options).toHaveLength(3);
    expect(snapshot.fields[0]?.optionsTruncated).toBe(true);
    expect(snapshot.summary.omittedControls).toBe(1);
    expect(snapshot.summary.truncated).toBe(true);
    expect(snapshot.summary.controlsTruncated).toBe(true);
  });

  it('uses stable identifiers rather than changing DOM order when fingerprinting fields', () => {
    const first = captureJunkieForm([
      { tagName: 'input', type: 'text', id: 'email', name: 'email', label: 'Email address' },
      { tagName: 'input', type: 'text', id: 'phone', name: 'phone', label: 'Phone number' }
    ], { formIdentity: 'profile' });
    const second = captureJunkieForm([
      { tagName: 'input', type: 'text', id: 'phone', name: 'phone', label: 'Phone number' },
      { tagName: 'input', type: 'text', id: 'email', name: 'email', label: 'Email address' }
    ], { formIdentity: 'profile' });

    const firstIds = new Map(first.fields.map((field) => [field.controlId, field.fingerprint]));
    const secondIds = new Map(second.fields.map((field) => [field.controlId, field.fingerprint]));
    expect(secondIds.get('email')).toBe(firstIds.get('email'));
    expect(secondIds.get('phone')).toBe(firstIds.get('phone'));
  });

  it('blocks fills when an inventory truncates controls outside the requested field', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'text', id: 'email', name: 'email', reviewedUid: 'email', label: 'Email address' },
      { tagName: 'input', type: 'text', id: 'omitted', name: 'omitted', reviewedUid: 'omitted', label: 'Omitted field' }
    ], { formIdentity: 'truncated-target', maxControls: 1 });

    expect(validateJunkieFillTargets(snapshot, ['email'])).toMatchObject({ valid: false });
  });

  it('blocks a target control whose custom option list is incomplete', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input',
      type: 'text',
      role: 'combobox',
      id: 'region',
      name: 'region',
      reviewedUid: 'region',
      label: 'Region',
      optionsComplete: false
    }], { formIdentity: 'incomplete-target' });

    expect(validateJunkieFillTargets(snapshot, ['region'])).toMatchObject({ valid: false });
  });

  it('never silently treats incomplete ARIA option lists as fillable', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'div',
      role: 'combobox',
      id: 'industry',
      label: 'Industry',
      options: [{ label: 'Technology', value: 'tech' }],
      optionsComplete: false
    }], { formIdentity: 'industry' });

    expect(snapshot.questions[0]?.optionsComplete).toBe(false);
    expect(snapshot.questions[0]?.requiresReview).toBe(true);
    expect(snapshot.summary.incompleteOptionLists).toBe(1);
  });

  it('does not count an unselected placeholder as an answered select question', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'select',
      id: 'country',
      name: 'country',
      label: 'Country',
      required: true,
      selectedValue: 'Please select',
      valuePresent: false,
      options: [
        { label: 'Please select', value: '', selected: true },
        { label: 'United States', value: 'US' }
      ]
    }], { formIdentity: 'placeholder' });

    expect(snapshot.questions[0]?.answered).toBe(false);
    expect(snapshot.summary.unansweredRequired).toBe(1);
  });

  it('does not expose raw current answers in the capture snapshot', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input',
      type: 'text',
      id: 'phone',
      name: 'phone',
      label: 'Phone number',
      value: '+1 555 555 0100'
    }], { formIdentity: 'privacy' });

    expect(JSON.stringify(snapshot)).not.toContain('+1 555 555 0100');
    expect(snapshot.fields[0]?.currentValuePresent).toBe(true);
  });

  it('does not treat a shared form id as a stable field identity', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input',
      type: 'text',
      formId: 'application-form',
      label: 'Unidentified field'
    }], { formIdentity: 'identity' });

    expect(snapshot.fields[0]?.identityStable).toBe(false);
    expect(snapshot.fields[0]?.ambiguousIdentity).toBe(true);
    expect(snapshot.questions[0]?.eligibleForReviewedAnswer).toBe(false);
  });

  it('validates exact scan identities before allowing reviewed autofill', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input',
      type: 'text',
      id: 'phone',
      name: 'phone',
      reviewedUid: 'maxer-question-1',
      label: 'Phone number'
    }], { formIdentity: 'fill-gate' });

    expect(validateJunkieFillTargets(snapshot, ['maxer-question-1'])).toEqual({ valid: true });
    expect(validateJunkieFillTargets(snapshot, ['missing-control']).valid).toBe(false);
    expect(validateJunkieFillTargets(snapshot, ['maxer-question-1', 'maxer-question-1']).valid).toBe(false);
  });

  it('blocks hidden, disabled, read-only, sensitive, unsupported and ambiguous fill targets', () => {
    const unsafe = [
      { tagName: 'input', type: 'text', id: 'hidden', name: 'hidden', reviewedUid: 'hidden', label: 'Hidden', visible: false },
      { tagName: 'input', type: 'text', id: 'disabled', name: 'disabled', reviewedUid: 'disabled', label: 'Disabled', disabled: true },
      { tagName: 'input', type: 'text', id: 'readonly', name: 'readonly', reviewedUid: 'readonly', label: 'Read only', readOnly: true },
      { tagName: 'input', type: 'password', id: 'password', name: 'password', reviewedUid: 'password', label: 'Password' },
      { tagName: 'div', type: 'custom', role: 'tree', id: 'unsupported', name: 'unsupported', reviewedUid: 'unsupported', label: 'Unsupported' },
      { tagName: 'input', type: 'text', formId: 'form', reviewedUid: 'ambiguous', label: 'Ambiguous' }
    ];
    const snapshot = captureJunkieForm(unsafe, { formIdentity: 'unsafe-fill-gate' });
    for (const uid of ['hidden', 'disabled', 'readonly', 'password', 'unsupported', 'ambiguous']) {
      expect(validateJunkieFillTargets(snapshot, [uid]).valid).toBe(false);
    }
  });

  it('records exactly one reason-coded disposition for every detected control', () => {
    const snapshot = captureJunkieForm([
      { tagName: 'input', type: 'text', id: 'email', name: 'email', label: 'Email address' },
      { tagName: 'input', type: 'password', id: 'password', name: 'password', label: 'Password' },
      { tagName: 'div', role: 'tree', id: 'unsupported', name: 'unsupported', label: 'Unsupported control' },
      { tagName: 'input', type: 'text', id: 'omitted', name: 'omitted', label: 'Omitted control' }
    ], { formIdentity: 'dispositions', maxControls: 3 });

    expect(snapshot.dispositions).toHaveLength(4);
    expect(new Set(snapshot.dispositions.map((item) => item.captureIndex)).size).toBe(4);
    expect(snapshot.dispositions.map((item) => item.status)).toEqual([
      'listed', 'blocked', 'unsupported', 'blocked'
    ]);
    expect(snapshot.dispositions.map((item) => item.reason)).toEqual([
      'included-in-question', 'sensitive-control', 'unsupported-widget', 'capture-limit-exceeded'
    ]);
    expect(snapshot.summary.detectedControls).toBe(4);
    expect(snapshot.summary.controls).toBe(3);
    expect(snapshot.summary.dispositionCounts).toEqual({
      total: 4, listed: 1, autoHandled: 0, blocked: 2, unsupported: 1, ignored: 0
    });
    expect(snapshot.dispositions[3]?.fieldId).toBeNull();
  });

  it('binds fill validation to the exact page URL and mutation version', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input',
      type: 'text',
      id: 'email',
      name: 'email',
      reviewedUid: 'email-control',
      label: 'Email address'
    }], {
      formIdentity: 'versioned-form',
      captureContext: {
        pageUrl: 'https://jobs.example/apply?job=42',
        mutationVersion: 'frame-1:mutation-9'
      }
    });

    expect(snapshot.captureContext?.fingerprint).toHaveLength(24);
    expect(validateJunkieFillTargets(snapshot, ['email-control'], {
      pageUrl: 'https://jobs.example/apply?job=42',
      mutationVersion: 'frame-1:mutation-9'
    })).toEqual({ valid: true });
    expect(validateJunkieFillTargets(snapshot, ['email-control'], {
      pageUrl: 'https://jobs.example/apply?job=43',
      mutationVersion: 'frame-1:mutation-9'
    }).valid).toBe(false);
    expect(validateJunkieFillTargets(snapshot, ['email-control'], {
      pageUrl: 'https://jobs.example/apply?job=42',
      mutationVersion: 'frame-1:mutation-10'
    }).valid).toBe(false);
    expect(validateJunkieFillTargets(snapshot, ['email-control'], {
      pageUrl: 'https://jobs.example/apply?job=42',
      mutationVersion: null
    }).valid).toBe(false);
  });

  it('rejects stale-version checks when the snapshot has no capture context', () => {
    const snapshot = captureJunkieForm([{
      tagName: 'input', type: 'text', id: 'email', name: 'email',
      reviewedUid: 'email-control', label: 'Email address'
    }], { formIdentity: 'unversioned-form' });

    expect(validateJunkieFillTargets(snapshot, ['email-control'], {
      pageUrl: 'https://jobs.example/apply',
      mutationVersion: null
    })).toMatchObject({ valid: false });
  });

  it('assigns stable semantic identity independent of option ordering', () => {
    const first = captureJunkieForm([{
      tagName: 'select', id: 'work-mode', name: 'work_mode', label: 'Preferred work mode',
      options: [{ label: 'Remote', value: 'remote' }, { label: 'Hybrid', value: 'hybrid' }]
    }], { formIdentity: 'identity-order' });
    const reordered = captureJunkieForm([{
      tagName: 'select', id: 'work-mode', name: 'work_mode', label: 'Preferred work mode',
      options: [{ label: 'Hybrid', value: 'hybrid' }, { label: 'Remote', value: 'remote' }]
    }], { formIdentity: 'identity-order' });
    expect(first.questions[0]?.semanticKey).toBe(reordered.questions[0]?.semanticKey);
    expect(first.questions[0]?.structuralKey).toBe(reordered.questions[0]?.structuralKey);
    expect(first.questions[0]?.identityTrust).toBe('stable');
  });
  it('marks duplicate semantic questions and ordinal repeater items ambiguous', () => {
    const duplicate = captureJunkieForm([
      { tagName: 'input', type: 'text', id: 'answer-one', name: 'answer_one', label: 'Describe your experience' },
      { tagName: 'input', type: 'text', id: 'answer-two', name: 'answer_two', label: 'Describe your experience' }
    ], { formIdentity: 'duplicate-prompts' });
    const repeated = captureJunkieForm([{
      tagName: 'input', type: 'text', id: 'current-role', name: 'current_role',
      label: 'Current role', repeaterId: 'employment', repeaterItemId: 'unkeyed-item-0',
      repeaterItemStable: false
    }], { formIdentity: 'untrusted-repeater' });
    expect(duplicate.questions[0]?.semanticKey).toBe(duplicate.questions[1]?.semanticKey);
    expect(duplicate.questions.every((question) => question.identityTrust === 'ambiguous')).toBe(true);
    expect(duplicate.questions.every((question) => question.structuralIdentityTrust === 'stable')).toBe(true);
    expect(repeated.questions[0]?.identityTrust).toBe('ambiguous');
    expect(repeated.questions[0]?.structuralIdentityTrust).toBe('weak');
  });
  it('rejects unsafe capture limits', () => {
    expect(() => captureJunkieForm([], { maxControls: 0 })).toThrow(RangeError);
    expect(() => captureJunkieForm([], { maxOptionsPerControl: 5001 })).toThrow(RangeError);
  });
});
