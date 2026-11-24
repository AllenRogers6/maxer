import { describe, expect, it } from 'vitest';
import {
  analyzeJunkieQuestion,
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
  resolveJunkieAnswer,
  matchesJunkieReviewedQuestionIdentity,
  validateJunkieAnswerFormat,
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

  it('preserves the native date, month, week, time, and datetime-local answer formats', () => {
    const cases = [
      ['date', 'date'],
      ['month', 'date-month'],
      ['week', 'date-week'],
      ['time', 'time'],
      ['datetime-local', 'datetime-local']
    ] as const;
    for (const [type, format] of cases) {
      expect(classifyJunkieControl({ tagName: 'input', type, id: type, name: type, label: 'Date of event', schemaName: type }).analysis.answerFormat).toBe(format);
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

  it('recognizes pressed-state toggle buttons and menu choice roles', () => {
    const toggle = { tagName: 'button', ariaPressed: 'false', label: 'Enable notifications', id: 'notifications' };
    expect(isJunkieControlCandidate(toggle)).toBe(true);
    expect(classifyJunkieWidget(toggle)).toBe('switch');
    expect(classifyJunkieQuestionKind(toggle)).toBe('checkbox');
    expect(classifyJunkieWidget({ tagName: 'div', role: 'menuitemradio' })).toBe('radio');
    expect(classifyJunkieQuestionKind({ tagName: 'div', role: 'menuitemradio' })).toBe('single-choice');
    expect(classifyJunkieWidget({ tagName: 'div', role: 'menuitemcheckbox' })).toBe('checkbox');
    expect(classifyJunkieQuestionKind({ tagName: 'div', role: 'menuitemcheckbox' })).toBe('checkbox');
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

  it('does not guess that generic city and state fields represent home residence', () => {
    expect(inferJunkieProfileField('City')).toBeNull();
    expect(inferJunkieProfileField('State')).toBeNull();
    expect(inferJunkieProfileField('City for the position')).toBeNull();
    expect(inferJunkieProfileField('Current city')).toBe('city');
    expect(inferJunkieProfileField('Current state')).toBe('state');
  });

  it('infers response formats without mapping alternate work contact fields to the profile', () => {
    const workEmail = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'work_email', id: 'work-email', label: 'Work email'
    });
    const alternatePhone = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'alternate_phone', id: 'alternate-phone', label: 'Alternate phone'
    });
    expect(workEmail.profileField).toBeNull();
    expect(workEmail.questionKind).toBe('email');
    expect(workEmail.analysis.answerFormat).toBe('email');
    expect(alternatePhone.profileField).toBeNull();
    expect(alternatePhone.questionKind).toBe('telephone');
    expect(alternatePhone.analysis.answerFormat).toBe('telephone');
  });

  it('tightens risk using section, group, description, and option evidence', () => {
    const sectionSensitive = classifyJunkieControl({
      tagName: 'select',
      type: 'select-one',
      label: 'Select eligibility status',
      sectionLabel: 'Work authorization',
      options: [
        { label: 'Authorized without sponsorship', value: 'authorized' },
        { label: 'Require visa sponsorship', value: 'sponsorship' }
      ]
    });
    const optionSensitive = classifyJunkieControl({
      tagName: 'select',
      type: 'select-one',
      label: 'Select your current status',
      options: [
        { label: 'Other', value: 'other' },
        { label: 'I require visa sponsorship', value: 'sponsor' }
      ]
    });
    const descriptionSensitive = classifyJunkieControl({
      tagName: 'input',
      type: 'text',
      label: 'Eligibility status',
      description: 'This question asks whether you are legally authorized to work.'
    });

    expect(sectionSensitive.sensitive).toBe(true);
    expect(optionSensitive.sensitive).toBe(true);
    expect(descriptionSensitive.sensitive).toBe(true);
    expect(sectionSensitive.analysis.risk).toBe('sensitive');
    expect(optionSensitive.requiresReview).toBe(true);
  });

  it('does not autofill third-party contact names from the applicant profile', () => {
    for (const context of [
      { groupLabel: 'Reference contact' },
      { sectionLabel: 'Emergency contact' },
      { formLabel: 'Manager information' },
      { groupLabel: 'Spouse or partner information' },
      { sectionLabel: 'Recruiter contact' }
    ]) {
      const assessment = classifyJunkieControl({
        tagName: 'input',
        type: 'text',
        label: 'First name',
        autocomplete: 'given-name',
        ...context
      });
      expect(assessment.profileField, JSON.stringify(context)).toBeNull();
      expect(assessment.requiresReview, JSON.stringify(context)).toBe(true);
      expect(assessment.analysis.signals).toContain('third-party-profile-context');
    }
  });

  it('does not map hypothetical, future-employment, or sensitive prompts into profile values', () => {
    for (const label of [
      'Will you now or in the future require visa sponsorship?',
      'Are you legally authorized to work in the United States?',
      'What is your expected salary?',
      'Date of birth',
      'How old are you?',
      'Age',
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
      'Do you require sponsorship?',
      'Do you need visa sponsorship?',
      'Will this employer need to sponsor your work permit?'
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
    expect(scoreJunkieEvidence([{ kind: 'schema', value: 'email' }])).toBe(100);
    expect(scoreJunkieEvidence([
      { kind: 'schema', value: 'email' },
      { kind: 'accessible-name', value: 'Email address' }
    ])).toBe(100);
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

describe('Junkie semantic question analysis', () => {
  it.each([
    ['Where do you intend to work?', 'short-text', 'work-location', 'high'],
    ['Are you willing to relocate?', 'single-choice', 'relocation', 'high'],
    ['How much travel are you comfortable with?', 'short-text', 'travel', 'high'],
    ['What is your expected salary?', 'number', 'compensation', 'sensitive'],
    ['Describe your most relevant project', 'long-text', 'application-screening', 'medium'],
    ['List your technical skills', 'long-text', 'skills', 'medium'],
    ['What degree did you earn?', 'short-text', 'education', 'medium'],
    ['What certifications do you hold?', 'long-text', 'certifications', 'medium'],
    ['When can you start?', 'date', 'availability', 'medium'],
    ['What is your country of residence?', 'single-choice', 'personal-contact', 'low']
  ] as const)('classifies "%s" by intent and risk', (prompt, kind, intent, risk) => {
    const analysis = analyzeJunkieQuestion(prompt, kind);
    expect(analysis.intent).toBe(intent);
    expect(analysis.risk).toBe(risk);
    expect(analysis.confidence).toBeGreaterThan(0);
  });

  it('uses guarded profile-field evidence to classify terse personal contact labels', () => {
    const city = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'city', id: 'city', label: 'Current city'
    });
    const state = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'state', id: 'state', label: 'Current state'
    });
    expect(city.profileField).toBe('city');
    expect(city.analysis.intent).toBe('personal-contact');
    expect(city.analysis.requiresReview).toBe(false);
    expect(state.profileField).toBe('state');
    expect(state.analysis.intent).toBe('personal-contact');
    expect(state.analysis.requiresReview).toBe(false);
  });

  it('blocks sponsorship and visa questions even when the question is phrased without work context', () => {
    for (const prompt of [
      'Do you require sponsorship?',
      'Do you need visa sponsorship?',
      'Will this employer need to sponsor your work permit?'
    ]) {
      const assessment = classifyJunkieControl({
        tagName: 'input', type: 'text', name: 'eligibility', id: 'eligibility', label: prompt
      });
      expect(assessment.sensitive, prompt).toBe(true);
      expect(assessment.analysis.risk, prompt).toBe('sensitive');
    }
  });

  it('allows an exact reviewed answer for a high-risk work-location question', () => {
    const assessment = classifyJunkieControl({
      tagName: 'input', type: 'text', role: 'textbox',
      name: 'target_work_location', id: 'target-work-location',
      label: 'Where do you intend to work?'
    });
    const resolution = resolveJunkieAnswer({
      assessment,
      questionId: 'question-target-work-location',
      candidates: [{
        source: 'reviewed_answer',
        value: 'Minneapolis, Minnesota',
        questionId: 'question-target-work-location',
        reviewedAt: '2026-11-23T12:00:00.000Z'
      }]
    });
    expect(assessment.analysis.intent).toBe('work-location');
    expect(assessment.analysis.risk).toBe('high');
    expect(assessment.sensitive).toBe(false);
    expect(resolution.status).toBe('resolved');
    expect(evaluateJunkieFillPolicy({
      assessment,
      value: resolution.value ?? '',
      source: 'reviewed_answer',
      mapping: 'reviewed_question'
    }).allowed).toBe(true);
  });

  it('classifies multi-checkbox questions as many-valued instead of boolean', () => {
    const analysis = analyzeJunkieQuestion('Select your preferred work locations', 'checkbox', { multiple: true });
    expect(analysis.answerFormat).toBe('multi-select');
    expect(analysis.cardinality).toBe('many');
  });

  it('keeps high-risk reviewed answers separate from sensitive prohibited answers', () => {
    const location = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'work_location', id: 'work-location',
      label: 'Where do you intend to work?'
    });
    const eligibility = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'eligibility', id: 'work-eligibility',
      label: 'Are you legally authorized to work in this country?'
    });
    expect(location.analysis.risk).toBe('high');
    expect(location.sensitive).toBe(false);
    expect(eligibility.analysis.risk).toBe('sensitive');
    expect(eligibility.sensitive).toBe(true);
  });
});

describe('Junkie answer format validation', () => {
  it('validates email, absolute HTTP URLs, telephone numbers, numbers, and calendar dates', () => {
    expect(validateJunkieAnswerFormat('email', 'person@example.com').valid).toBe(true);
    expect(validateJunkieAnswerFormat('email', 'person@invalid').valid).toBe(false);
    expect(validateJunkieAnswerFormat('url', 'https://example.com/profile').valid).toBe(true);
    expect(validateJunkieAnswerFormat('url', 'javascript:alert(1)').valid).toBe(false);
    expect(validateJunkieAnswerFormat('url', 'https://user:password@example.com').valid).toBe(false);
    expect(validateJunkieAnswerFormat('telephone', '+1 (612) 555-0199').valid).toBe(true);
    expect(validateJunkieAnswerFormat('telephone', '123').valid).toBe(false);
    expect(validateJunkieAnswerFormat('number', '75,000.50').valid).toBe(true);
    expect(validateJunkieAnswerFormat('number', 'seventy five').valid).toBe(false);
    expect(validateJunkieAnswerFormat('date', '2026-02-28').valid).toBe(true);
    expect(validateJunkieAnswerFormat('date', '2026-02-30').valid).toBe(false);
    expect(validateJunkieAnswerFormat('date-month', '2026-11').valid).toBe(true);
    expect(validateJunkieAnswerFormat('date-month', '2026-13').valid).toBe(false);
    expect(validateJunkieAnswerFormat('date-week', '2025-W53').valid).toBe(false);
    expect(validateJunkieAnswerFormat('date-week', '2026-W53').valid).toBe(true);
    expect(validateJunkieAnswerFormat('date-week', '2026-W47').valid).toBe(true);
    expect(validateJunkieAnswerFormat('time', '17:45').valid).toBe(true);
    expect(validateJunkieAnswerFormat('time', '17:45:10.500').valid).toBe(true);
    expect(validateJunkieAnswerFormat('time', '25:45').valid).toBe(false);
    expect(validateJunkieAnswerFormat('datetime-local', '2026-11-23T17:45').valid).toBe(true);
    expect(validateJunkieAnswerFormat('datetime-local', '2026-02-30T17:45').valid).toBe(false);
  });

  it('validates boolean states and leaves files to the attachment subsystem', () => {
    expect(validateJunkieAnswerFormat('boolean', 'I agree').valid).toBe(true);
    expect(validateJunkieAnswerFormat('boolean', 'maybe').valid).toBe(false);
    expect(validateJunkieAnswerFormat('file', 'resume.pdf').valid).toBe(false);
    expect(validateJunkieAnswerFormat('unknown', 'some answer').valid).toBe(false);
  });
});

describe('Junkie persisted review identity', () => {
  it('accepts an exact application-scoped question identity', () => {
    expect(matchesJunkieReviewedQuestionIdentity({
      currentQuestionId: 'question-1234567890abcdefabcd',
      persistedQuestionId: 'question-1234567890abcdefabcd',
      scope: 'application'
    })).toBe(true);
  });

  it('accepts a shared answer only through the exact reusable key', () => {
    expect(matchesJunkieReviewedQuestionIdentity({
      currentQuestionId: 'question-current123456789012',
      persistedQuestionId: 'question-reusable123456789',
      scope: 'shared',
      reusableQuestionId: 'question-reusable123456789'
    })).toBe(true);
  });

  it('rejects stale, unrelated, and cross-scope question identities', () => {
    expect(matchesJunkieReviewedQuestionIdentity({
      currentQuestionId: 'question-current123456789012',
      persistedQuestionId: 'question-previous123456789',
      scope: 'application',
      reusableQuestionId: 'question-previous123456789'
    })).toBe(false);
    expect(matchesJunkieReviewedQuestionIdentity({
      currentQuestionId: 'question-current123456789012',
      persistedQuestionId: 'question-reusable123456789',
      scope: 'application',
      reusableQuestionId: 'question-reusable123456789'
    })).toBe(false);
    expect(matchesJunkieReviewedQuestionIdentity({
      currentQuestionId: '',
      persistedQuestionId: 'question-current123456789012',
      scope: 'application'
    })).toBe(false);
  });
});

describe('Junkie provenance-aware answer resolution', () => {
  it('resolves a confirmed profile candidate only for the exact inferred profile field', () => {
    const assessment = classifyJunkieControl({
      tagName: 'input', type: 'text', role: 'textbox',
      name: 'first_name', id: 'first-name', label: 'First name', required: true
    });
    const result = resolveJunkieAnswer({
      assessment,
      questionId: 'profile-first-name',
      candidates: [{
        source: 'confirmed_profile',
        value: 'Jane',
        profileField: 'firstName',
        provenance: 'confirmed profile'
      }]
    });
    expect(assessment.profileField).toBe('firstName');
    expect(result.status).toBe('resolved');
    expect(result.value).toBe('Jane');
  });

  it('accepts a reviewed screening answer only for the exact question and a valid review timestamp', () => {
    const assessment = classifyJunkieControl({
      tagName: 'textarea', type: 'textarea', role: 'textbox',
      name: 'project_story', id: 'project-story',
      label: 'Describe a project you led', multiline: true, required: true
    });
    const reviewedAt = '2026-11-23T12:00:00.000Z';
    const result = resolveJunkieAnswer({
      assessment,
      questionId: 'question-project-story',
      candidates: [{
        source: 'reviewed_answer',
        value: 'I led the migration of our deployment pipeline.',
        questionId: 'question-project-story',
        reviewedAt
      }]
    });
    expect(result.status).toBe('resolved');
    expect(result.source).toBe('reviewed_answer');
  });

  it('rejects stale question identities, missing review timestamps, and conflicting answers', () => {
    const assessment = classifyJunkieControl({
      tagName: 'textarea', type: 'textarea', role: 'textbox',
      name: 'project_story', id: 'project-story',
      label: 'Describe a project you led', multiline: true
    });
    const wrongQuestion = resolveJunkieAnswer({
      assessment,
      questionId: 'question-current',
      candidates: [{
        source: 'reviewed_answer', value: 'Reviewed answer',
        questionId: 'question-previous', reviewedAt: '2026-11-23T12:00:00.000Z'
      }]
    });
    expect(wrongQuestion.status).toBe('missing');

    const noTimestamp = resolveJunkieAnswer({
      assessment,
      questionId: 'question-current',
      candidates: [{
        source: 'reviewed_answer', value: 'Reviewed answer',
        questionId: 'question-current'
      }]
    });
    expect(noTimestamp.status).toBe('missing');

    const conflict = resolveJunkieAnswer({
      assessment,
      questionId: 'question-current',
      candidates: [
        {
          source: 'reviewed_answer', value: 'Answer A',
          questionId: 'question-current', reviewedAt: '2026-11-23T12:00:00.000Z'
        },
        {
          source: 'reviewed_answer', value: 'Answer B',
          questionId: 'question-current', reviewedAt: '2026-11-23T12:00:00.000Z'
        }
      ]
    });
    expect(conflict.status).toBe('ambiguous');
  });

  it('never resolves legal or sensitive questions, even when an answer is reviewed', () => {
    const assessment = classifyJunkieControl({
      tagName: 'input', type: 'text', id: 'work-eligibility',
      name: 'work_eligibility', label: 'Are you legally authorized to work?'
    });
    const result = resolveJunkieAnswer({
      assessment,
      questionId: 'question-work-eligibility',
      candidates: [{
        source: 'reviewed_answer', value: 'Yes',
        questionId: 'question-work-eligibility', reviewedAt: '2026-11-23T12:00:00.000Z'
      }]
    });
    expect(result.status).toBe('blocked');
  });

  it('requires answer confidence and rejects malformed reviewed values', () => {
    const email = classifyJunkieControl({
      tagName: 'input', type: 'email', name: 'email', id: 'email',
      label: 'Email address'
    });
    const malformed = resolveJunkieAnswer({
      assessment: email,
      questionId: 'question-email',
      candidates: [{
        source: 'reviewed_answer', value: 'invalid-email',
        questionId: 'question-email', reviewedAt: '2026-11-23T12:00:00.000Z'
      }]
    });
    expect(malformed.status).toBe('invalid');

    const weak = classifyJunkieControl({
      tagName: 'input', type: 'text', label: 'First name'
    });
    const lowConfidence = resolveJunkieAnswer({
      assessment: weak,
      questionId: 'question-first-name',
      candidates: [{
        source: 'reviewed_answer', value: 'Jane',
        questionId: 'question-first-name', reviewedAt: '2026-11-23T12:00:00.000Z',
        confidence: 100
      }]
    });
    expect(lowConfidence.status).toBe('blocked');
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

  it('groups custom ARIA menu radio and checkbox items by their form group', () => {
    const radioQuestions = detectJunkieQuestions([
      { index: 0, tagName: 'div', type: 'text', role: 'menuitemradio', groupName: 'work_mode', groupLabel: 'Work mode', label: 'Remote' },
      { index: 1, tagName: 'div', type: 'text', role: 'menuitemradio', groupName: 'work_mode', groupLabel: 'Work mode', label: 'Hybrid' }
    ]);
    const checkboxQuestions = detectJunkieQuestions([
      { index: 0, tagName: 'div', type: 'text', role: 'menuitemcheckbox', groupName: 'regions', groupLabel: 'Regions', label: 'North' },
      { index: 1, tagName: 'div', type: 'text', role: 'menuitemcheckbox', groupName: 'regions', groupLabel: 'Regions', label: 'South' }
    ]);
    expect(radioQuestions).toHaveLength(1);
    expect(radioQuestions[0]?.options.map((item) => item.label)).toEqual(['Remote', 'Hybrid']);
    expect(checkboxQuestions).toHaveLength(1);
    expect(checkboxQuestions[0]?.questionKind).toBe('checkbox');
    expect(checkboxQuestions[0]?.options.map((item) => item.label)).toEqual(['North', 'South']);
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


describe('Junkie fill-policy constraint preflight', () => {
  it('blocks out-of-range and off-step reviewed answers before browser writes', () => {
    const assessment = classifyJunkieControl({
      tagName: 'input', type: 'number', name: 'experience_years',
      id: 'experience-years', label: 'Years of experience', schemaName: 'experience_years'
    });
    const base = {
      assessment,
      source: 'reviewed_answer' as const,
      mapping: 'reviewed_question' as const
    };
    expect(evaluateJunkieFillPolicy({
      ...base,
      value: '2.5',
      constraints: { type: 'number', min: 0, max: 10, step: 0.5 }
    }).allowed).toBe(true);
    expect(evaluateJunkieFillPolicy({
      ...base,
      value: '12',
      constraints: { type: 'number', min: 0, max: 10, step: 0.5 }
    })).toMatchObject({ allowed: false, reason: expect.stringContaining('above') });
    expect(evaluateJunkieFillPolicy({
      ...base,
      value: '2.3',
      constraints: { type: 'number', min: 0, max: 10, step: 0.5 }
    })).toMatchObject({ allowed: false, reason: expect.stringContaining('increment') });
  });

  it('blocks text that exceeds the employer's live maximum without shortening it', () => {
    const assessment = classifyJunkieControl({
      tagName: 'input', type: 'text', name: 'first_name',
      id: 'first-name', label: 'First name', schemaName: 'first_name'
    });
    expect(evaluateJunkieFillPolicy({
      assessment,
      value: 'Alexandria',
      source: 'reviewed_answer',
      mapping: 'reviewed_question',
      constraints: { type: 'text', maxLength: 8 }
    })).toMatchObject({ allowed: false, reason: expect.stringContaining('did not truncate') });
  });
});
