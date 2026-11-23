import { describe, expect, it } from 'vitest';
import {
  classifyJunkieControl,
  classifyJunkieQuestionKind,
  classifyJunkieWidget,
  detectJunkieQuestions,
  evaluateJunkieFillPolicy,
  inferJunkieProfileField,
  isJunkieControlCandidate,
  normalizeJunkieOption,
  normalizeJunkieText,
  scoreJunkieEvidence,
  resolveJunkieOptionMatches,
  JUNKIE_CUSTOM_CONTROL_SELECTOR
} from './index.js';

describe('Junkie universal control detection', () => {
  it('recognizes the full supported native input family', () => {
    const cases = [
      ['text', 'native-text', 'short-text'],
      ['email', 'native-text', 'email'],
      ['tel', 'native-text', 'telephone'],
      ['url', 'native-text', 'url'],
      ['number', 'spinbutton', 'number'],
      ['date', 'date-picker', 'date'],
      ['month', 'date-picker', 'date'],
      ['range', 'slider', 'number'],
      ['radio', 'radio', 'single-choice'],
      ['checkbox', 'checkbox', 'checkbox'],
      ['file', 'file-upload', 'file']
    ] as const;
    for (const [type, widget, kind] of cases) {
      expect(classifyJunkieWidget({ tagName: 'input', type })).toBe(widget);
      expect(classifyJunkieQuestionKind({ tagName: 'input', type })).toBe(kind);
    }
  });

  it('recognizes week inputs and never treats credential or submission controls as answer fields', () => {
    expect(classifyJunkieWidget({ tagName: 'input', type: 'week' })).toBe('date-picker');
    expect(classifyJunkieQuestionKind({ tagName: 'input', type: 'week' })).toBe('date');
    for (const type of ['password', 'hidden', 'submit', 'button', 'reset', 'image']) {
      expect(classifyJunkieWidget({ tagName: 'input', type })).toBe('unsupported');
    }
    for (const autocomplete of ['current-password', 'new-password', 'one-time-code', 'cc-number', 'cc-csc']) {
      const assessment = classifyJunkieControl({
        tagName: 'input', type: 'text', autocomplete, label: 'Additional information', name: 'extra'
      });
      expect(assessment.sensitive).toBe(true);
      expect(evaluateJunkieFillPolicy({
        assessment, value: 'untrusted', source: 'reviewed_answer', mapping: 'reviewed_question'
      }).allowed).toBe(false);
    }
  });

  it('recognizes native select and textarea multiplicity', () => {
    expect(classifyJunkieWidget({ tagName: 'select' })).toBe('native-select');
    expect(classifyJunkieQuestionKind({ tagName: 'select' })).toBe('single-choice');
    expect(classifyJunkieQuestionKind({ tagName: 'select', multiple: true })).toBe('multi-select');
    expect(classifyJunkieQuestionKind({ tagName: 'textarea' })).toBe('long-text');
  });

  it('recognizes accessible custom widgets independently of ATS vendor', () => {
    const cases = [
      ['textbox', false, false, 'custom', 'short-text'],
      ['textbox', false, true, 'custom', 'long-text'],
      ['searchbox', false, false, 'custom', 'short-text'],
      ['combobox', false, false, 'combobox', 'single-choice'],
      ['combobox', true, false, 'combobox', 'multi-select'],
      ['listbox', true, false, 'listbox', 'multi-select'],
      ['radio', false, false, 'radio', 'single-choice'],
      ['checkbox', false, false, 'checkbox', 'checkbox'],
      ['switch', false, false, 'switch', 'checkbox'],
      ['spinbutton', false, false, 'spinbutton', 'number'],
      ['slider', false, false, 'slider', 'number']
    ] as const;
    for (const [role, multiple, multiline, widget, kind] of cases) {
      const input = { tagName: 'div', role, multiple, multiline };
      expect(classifyJunkieWidget(input)).toBe(widget);
      expect(classifyJunkieQuestionKind(input)).toBe(kind);
      expect(isJunkieControlCandidate(input)).toBe(true);
    }
  });

  it('recognizes button-based ARIA comboboxes without an explicit role', () => {
    const control = { tagName: 'button', ariaHasPopup: 'listbox', label: 'Country of residence', id: 'residence-country' };
    expect(isJunkieControlCandidate(control)).toBe(true);
    expect(classifyJunkieWidget(control)).toBe('combobox');
    expect(classifyJunkieQuestionKind(control)).toBe('single-choice');
    expect(classifyJunkieControl(control).confidence).toBeGreaterThanOrEqual(75);
  });

  it('includes common ARIA custom widgets in the browser selector', () => {
    for (const role of ['textbox', 'searchbox', 'combobox', 'listbox', 'radio', 'checkbox', 'switch', 'spinbutton', 'slider']) {
      expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('[role="' + role + '"]');
    }
    expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('[contenteditable="true"]');
    expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('button[aria-haspopup="listbox"]');
  });

  it('classifies ARIA text and numeric widgets for reviewed answer entry', () => {
    expect(classifyJunkieQuestionKind({ tagName: 'div', role: 'textbox', multiline: false })).toBe('short-text');
    expect(classifyJunkieQuestionKind({ tagName: 'div', role: 'textbox', multiline: true })).toBe('long-text');
    expect(classifyJunkieQuestionKind({ tagName: 'div', role: 'searchbox' })).toBe('short-text');
    expect(classifyJunkieQuestionKind({ tagName: 'div', role: 'spinbutton', type: 'number' })).toBe('number');
    expect(classifyJunkieQuestionKind({ tagName: 'button', ariaHasPopup: 'listbox' })).toBe('single-choice');
  });

  it('recognizes contenteditable and rejects arbitrary non-controls', () => {
    expect(classifyJunkieWidget({ tagName: 'div', contentEditable: true })).toBe('contenteditable');
    expect(classifyJunkieQuestionKind({ tagName: 'div', contentEditable: true })).toBe('long-text');
    expect(isJunkieControlCandidate({ tagName: 'div' })).toBe(false);
    expect(classifyJunkieWidget({ tagName: 'div' })).toBe('unsupported');
  });

  it('keeps file uploads detectable without treating them as text questions', () => {
    const assessment = classifyJunkieControl({
      tagName: 'input', type: 'file', name: 'candidate_resume', label: 'Resume or CV',
      required: true, value: ''
    });
    expect(assessment.widget).toBe('file-upload');
    expect(assessment.questionKind).toBe('file');
    expect(assessment.required).toBe(true);
  });
});

describe('Junkie semantic question analysis', () => {
  it('derives question prompts from accessible metadata before technical identifiers', () => {
    const assessment = classifyJunkieControl({
      tagName: 'div',
      role: 'textbox',
      label: 'Professional summary',
      ariaLabel: 'Professional summary',
      name: 'candidate_profile_bio',
      required: true
    });
    expect(assessment.prompt).toContain('Professional summary');
    expect(assessment.questionKind).toBe('short-text');
  });

  it('maps only explicit core profile signals', () => {
    const cases: Array<[string, string, string]> = [
      ['First name', 'given-name', 'firstName'],
      ['Surname', 'family-name', 'lastName'],
      ['Email address', 'email', 'email'],
      ['Telephone number', 'tel', 'phone'],
      ['Current city', 'address-level2', 'city'],
      ['State or province', 'address-level1', 'state'],
      ['Postal code', 'postal-code', 'postalCode'],
      ['Country of residence', 'country-name', 'country'],
      ['LinkedIn profile URL', '', 'linkedinUrl'],
      ['GitHub profile', '', 'githubUrl']
    ];
    for (const [label, autocomplete, field] of cases) {
      expect(inferJunkieProfileField(label, autocomplete)).toBe(field);
    }
  });

  it('does not map hypothetical, future-employment, or sensitive prompts into profile values', () => {
    for (const label of [
      'Will you now or in the future require visa sponsorship?',
      'Are you legally authorized to work in the United States?',
      'What is your expected salary?',
      'Date of birth',
      'Social Security Number',
      'Gender identity',
      'Disability status',
      'Are you willing to relocate?',
      'Where do you intend to work?'
    ]) {
      expect(inferJunkieProfileField(label)).toBeNull();
    }
  });

  it('flags legal, demographic, compensation, security, and health questions for manual review', () => {
    const cases = [
      'Are you authorized to work here?',
      'What is your salary expectation?',
      'Select your race and ethnicity',
      'Do you have a disability?',
      'Do you have a criminal record?',
      'Do you consent to a background check?',
      'Do you have any medical conditions?',
      'Do you require sponsorship?'
    ];
    for (const prompt of cases) {
      const assessment = classifyJunkieControl({ tagName: 'input', type: 'text', label: prompt, name: 'answer' });
      expect(assessment.sensitive, prompt).toBe(true);
      expect(assessment.requiresReview, prompt).toBe(true);
    }
  });

  it('normalizes diacritics, camelCase, punctuation, and duplicate accessible names', () => {
    expect(normalizeJunkieText('Prénom')).toBe('prenom');
    expect(normalizeJunkieText('candidateFirstName')).toBe('candidate first name');
    expect(normalizeJunkieText('Email address / E-mail')).toBe('email address e mail');
    expect(normalizeJunkieText('Phone Phone')).toBe('phone');
    expect(normalizeJunkieOption('São-Paulo')).toBe('saopaulo');
  });

  it('does not map destination work locations or phone-country widgets to personal profile data', () => {
    expect(inferJunkieProfileField('What city will you work in?')).toBeNull();
    expect(inferJunkieProfileField('Preferred state for this role')).toBeNull();
    expect(inferJunkieProfileField('Country where you anticipate working')).toBeNull();
    expect(inferJunkieProfileField('Phone country')).toBeNull();
    expect(inferJunkieProfileField('Current city')).toBe('city');
    expect(inferJunkieProfileField('Country of residence')).toBe('country');
    expect(inferJunkieProfileField('Personal email address')).toBe('email');
    expect(inferJunkieProfileField('Work email address')).toBeNull();
  });

  it('bounds question extraction for extremely large forms', () => {
    const controls = Array.from({ length: 600 }, (_, index) => ({
      index,
      tagName: 'input',
      type: 'text',
      name: 'custom_field_' + index,
      label: 'Custom question ' + index
    }));
    expect(detectJunkieQuestions(controls)).toHaveLength(100);
  });

  it('scores independent evidence and does not inflate duplicated label evidence', () => {
    expect(scoreJunkieEvidence([
      { kind: 'identifier', value: 'name:email' },
      { kind: 'accessible-name', value: 'Email address' }
    ])).toBe(65);
    expect(scoreJunkieEvidence([{ kind: 'accessible-name', value: 'Email address' }])).toBe(0);
    expect(scoreJunkieEvidence([{ kind: 'schema', value: 'email' }])).toBe(0);
    expect(scoreJunkieEvidence([
      { kind: 'schema', value: 'email' },
      { kind: 'accessible-name', value: 'Email address' }
    ])).toBe(85);
  });

  it('does not allow weak accessible labels alone to authorize a write', () => {
    const assessment = classifyJunkieControl({ tagName: 'input', type: 'text', label: 'First name' });
    const decision = evaluateJunkieFillPolicy({
      assessment, value: 'Jane', source: 'confirmed_profile', mapping: 'confirmed_profile_field'
    });
    expect(decision.allowed).toBe(false);
    expect(decision.reason).toContain('confidence');
  });
});

describe('Junkie deterministic option matching', () => {
  const match = (answer: string, label: string, value: string) =>
    normalizeJunkieOption(answer) === normalizeJunkieOption(label) ||
    normalizeJunkieOption(answer) === normalizeJunkieOption(value);

  it('requires exactly one enabled match for a single-choice answer', () => {
    const result = resolveJunkieOptionMatches([
      { label: 'Remote', value: 'remote', selected: false, disabled: false },
      { label: 'Hybrid', value: 'hybrid', selected: false, disabled: false },
      { label: 'Remote', value: 'remote-disabled', selected: false, disabled: true }
    ], ['Remote'], false, match);
    expect(result.stage).toBe('ok');
    expect(result.matches.map((items) => items[0]?.value)).toEqual(['remote']);
    expect(result.matchCount).toBe(1);
  });

  it('refuses multiple enabled matches instead of choosing the first', () => {
    const result = resolveJunkieOptionMatches([
      { label: 'Other', value: 'Other', selected: false, disabled: false },
      { label: 'Other', value: 'Other', selected: false, disabled: false }
    ], ['Other'], false, match);
    expect(result.stage).toBe('ambiguous');
    expect(result.matchCount).toBe(2);
  });

  it('requires every requested multi-select answer to match one distinct enabled option', () => {
    const options = [
      { label: 'United States', value: 'US', selected: false, disabled: false },
      { label: 'Canada', value: 'CA', selected: false, disabled: false },
      { label: 'Mexico', value: 'MX', selected: false, disabled: true }
    ];
    const matched = resolveJunkieOptionMatches(options, ['United States', 'Canada', 'United States'], true, match);
    expect(matched.stage).toBe('ok');
    expect(matched.matches.map((items) => items[0]?.value)).toEqual(['US', 'CA']);
    const missing = resolveJunkieOptionMatches(options, ['United States', 'Mexico'], true, match);
    expect(missing.stage).toBe('no_match');
    expect(missing.matchCount).toBe(1);
  });

  it('rejects empty answers, missing options, and multiple values for single-choice controls', () => {
    expect(resolveJunkieOptionMatches([], ['Remote'], false, match).stage).toBe('no_options');
    expect(resolveJunkieOptionMatches([{ label: 'Remote', value: 'remote', selected: false, disabled: false }], [], false, match).stage).toBe('no_match');
    expect(resolveJunkieOptionMatches([
      { label: 'Remote', value: 'remote', selected: false, disabled: false },
      { label: 'Hybrid', value: 'hybrid', selected: false, disabled: false }
    ], ['Remote', 'Hybrid'], false, match).stage).toBe('no_match');
  });
});

describe('Junkie question grouping and fill policy', () => {
  it('groups radio controls by their shared form identity and preserves visible choices', () => {
    const questions = detectJunkieQuestions([
      { index: 1, tagName: 'input', type: 'radio', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Preferred work mode', label: 'Remote' },
      { index: 2, tagName: 'input', type: 'radio', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Preferred work mode', label: 'Hybrid' },
      { index: 3, tagName: 'input', type: 'radio', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Preferred work mode', label: 'On-site' }
    ]);
    expect(questions).toHaveLength(1);
    expect(questions[0]?.options.map((option) => option.label)).toEqual(['Remote', 'Hybrid', 'On-site']);
    expect(questions[0]?.controlIndexes).toEqual([1, 2, 3]);
  });

  it('marks a grouped question ambiguous when duplicate labels have conflicting values', () => {
    const questions = detectJunkieQuestions([
      { index: 0, tagName: 'input', type: 'radio', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', label: 'Other', value: 'other-a' },
      { index: 1, tagName: 'input', type: 'radio', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', label: 'Other', value: 'other-b' }
    ]);
    expect(questions).toHaveLength(1);
    expect(questions[0]?.ambiguous).toBe(true);
  });

  it('keeps different controls separate even when their labels are repeated', () => {
    const questions = detectJunkieQuestions([
      { index: 0, tagName: 'input', type: 'text', name: 'first_name', label: 'First name' },
      { index: 1, tagName: 'input', type: 'text', name: 'alternate_first_name', label: 'First name' }
    ]);
    expect(questions).toHaveLength(2);
  });

  it('abstains for unknown question types and duplicate target mappings', () => {
    const assessment = classifyJunkieControl({ tagName: 'input', type: 'text', name: 'mystery_field', label: 'Additional information' });
    expect(assessment.profileField).toBeNull();
    expect(evaluateJunkieFillPolicy({
      assessment, value: 'anything', source: 'confirmed_profile', mapping: 'confirmed_profile_field'
    }).allowed).toBe(false);
  });

  it('does not overwrite answers without explicit invalid-value repair approval', () => {
    const assessment = classifyJunkieControl({ tagName: 'input', type: 'email', name: 'email', label: 'Email', value: 'bad@', invalid: true });
    expect(evaluateJunkieFillPolicy({
      assessment, value: 'valid@example.com', source: 'confirmed_profile', mapping: 'confirmed_profile_field'
    }).allowed).toBe(false);
    expect(evaluateJunkieFillPolicy({
      assessment, value: 'valid@example.com', source: 'confirmed_profile', mapping: 'confirmed_profile_field', replaceInvalid: true
    }).allowed).toBe(true);
  });

  it('requires a reviewed-answer source for arbitrary application questions', () => {
    const assessment = classifyJunkieControl({ tagName: 'textarea', type: 'textarea', role: 'textbox', label: 'Describe a project you led', name: 'project_story', required: true });
    expect(evaluateJunkieFillPolicy({
      assessment, value: 'I led a project.', source: 'confirmed_profile', mapping: 'confirmed_profile_field'
    }).allowed).toBe(false);
    expect(evaluateJunkieFillPolicy({
      assessment, value: 'I led a project.', source: 'reviewed_answer', mapping: 'reviewed_question'
    }).allowed).toBe(true);
  });
});
