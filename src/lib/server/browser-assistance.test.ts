import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { VerifiedEmployerAttachmentFile } from './browser-assistance-attachments.js';

function requireTestValue<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error('Expected the test fixture value to exist.');
  return value;
}
import { shouldPersistConfirmedCountryOptionValue, mergeReviewedApplicationOptionValues, shouldRetainReviewedApplicationCheckbox, resolveBrowserQuestionControlIndices } from './browser-assistance-questions.js';
import { applicationComboboxSearchValue, resolveSelectedInternationalPhoneCountry } from './browser-assistance-widgets.js';
import { getApplicationAdapterFieldSelector } from '../application-adapters.js';
import { isPermittedApplicationFrameUrl, isPermittedDriverHost } from './browser-driver.js';
import { getReusableApplicationQuestionKey } from './application-question-intents.js';
import { BrowserAssistanceError, isCurrentEmploymentCheckbox, validateInternationalPhoneValue, applicationAnswerMatchesOption, applicationCityOptionMatches, applicationCountryOptionMatches, browserTextValueFitsMaxLength, formatProfileDateForControl, parseConfirmedProfileName, parseInternationalPhoneValue, parseProfileMonthYear, splitApplicationMultiSelectAnswer, buildBrowserApplicationQuestions, filterBrowserApplicationQuestionsForPermissions, filterRequiredUnansweredBrowserQuestions, shouldReplaceInvalidEmployerAnswer, buildBrowserReviewFields, createBrowserFormCheckpointHash, createBrowserReviewValueFingerprint, findMissingRequiredGreenhouseSchemaFields, reviewedApplicationValueReadbackMatches, isEmployerFileInputAvailable, isEmployerPendingFileSelectionMatch, canReplaceEmployerFileInputSelection, shouldClearUnconfirmedEmployerFileSelection, resolveEmployerAttachmentReviewFiles, classifyConfirmedProfileField, isExplicitManualEmploymentQuestion, confirmedProfileFieldValue, confirmedProfileFieldValueForControl, confirmedProfileValueForMaxLength, confirmedProfileOptionMatches, isConfirmedCurrentResidenceCountry, isConfirmedPhoneCountryControl, isConfirmedLocationAutocompleteControl, detectBrowserVerification, classifyBrowserPageKind, matchesConfirmedProfileControl, resolveConfirmedProfileControlIndex, shouldRetryBrowserComboboxPointerOpen, shouldRetryBrowserComboboxKeyboardOpen, parseGreenhouseJobBoardSchema, resolveGreenhouseBoardJobIdentifiers, handoffExternalCredentialToActiveBrowser, isPermittedBrowserRequestUrl, hasSuccessfulGreenhouseUploadStorageResponse, isConfirmedGreenhouseUploadAttachment, isEmployerUploadConfirmationSatisfied, hasBrowserFormAdvanced, hasNewBrowserFormValidation, resolveEmployerApplicationLandingUrl, resolveSupportedApplicationUrl, resolveSupportedApplicationUrlFromCandidates, cleanBrowserLabel, fieldSignal, isEmployerResumeAutofillControlLabel, countVerifiedEmployerResumeAttachments, waitForBrowserControlValidity, shouldUseConfirmedProfileComboboxFreeTextFallback, shouldSelectConfirmedPhoneCountry, resolveConfirmedPhoneCountryPreference, applicationCountrySearchVariants, applicationPhoneCountryOptionMatches, isConfirmedProfileRepairAllowed } from './browser-assistance.js';

describe('international phone dialing country selection', () => {
  it('preserves an existing dialing country unless the user explicitly repairs it', () => {
    expect(shouldSelectConfirmedPhoneCountry('', 'us', false)).toBe(true);
    expect(shouldSelectConfirmedPhoneCountry('us', 'us', false)).toBe(true);
    expect(shouldSelectConfirmedPhoneCountry('us', 'gb', false)).toBe(false);
    expect(shouldSelectConfirmedPhoneCountry('us', 'gb', true)).toBe(true);
  });

  it('reuses the live dialing country unless an explicitly approved repair conflicts', () => {
    const unitedStates = { code: 'us', label: 'United States', dialCode: '1' };
    expect(resolveSelectedInternationalPhoneCountry(unitedStates, 'United States', false))
      .toEqual({ code: 'us', dialCode: '1' });
    expect(resolveSelectedInternationalPhoneCountry(unitedStates, 'United Kingdom', false))
      .toEqual({ code: 'us', dialCode: '1' });
    expect(resolveSelectedInternationalPhoneCountry(
      { code: 'gb', label: 'United Kingdom', dialCode: '44' }, 'United Kingdom', true
    )).toEqual({ code: 'gb', dialCode: '44' });
    expect(resolveSelectedInternationalPhoneCountry(unitedStates, 'United Kingdom', true)).toBeNull();
    expect(resolveSelectedInternationalPhoneCountry(
      { code: 'us', label: 'United States', dialCode: '' }, 'United States', false
    )).toBeNull();
  });

  it('resolves a country name before using an ambiguous dialing prefix', () => {
    expect(resolveConfirmedPhoneCountryPreference('US', '', 'Canada')).toBe('US');
    expect(resolveConfirmedPhoneCountryPreference('+1', '', 'United States')).toBe('United States');
    expect(resolveConfirmedPhoneCountryPreference('', '', 'United States')).toBe('United States');
  });
});

describe('international phone form control scanning', () => {
  it('excludes the widget country-search input from independent profile fields', () => {
    const autofill = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    expect(autofill).toContain("control.closest('.iti__country-list, .iti__dropdown-content, .iti__search-input')");
    expect(autofill).toContain('rawControls.filter((control) => !control.isInternationalPhoneCountrySearch)');
  });

  it('commits phone-country combobox choices before checking their readback', () => {
    const widgets = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    expect(widgets).toContain("const focusCommitted = profileField === 'phoneCountry'");
    expect(widgets).toContain('if (!focusCommitted)');
  });
});

describe('country combobox search values', () => {
  it('keeps ISO country codes intact instead of searching their expanded display names', () => {
    expect(applicationComboboxSearchValue('US', 'Country', 'country')).toBe('US');
    expect(applicationComboboxSearchValue('UK', 'Country', 'country')).toBe('UK');
    expect(applicationComboboxSearchValue('MY', 'Phone country', 'phoneCountry')).toBe('MY');
    expect(applicationComboboxSearchValue('United States (+1)', 'Country', 'country')).toBe('United States');
    expect(applicationComboboxSearchValue('United Kingdom (+44)', 'Country', 'country')).toBe('United Kingdom');
  });
});

describe('country combobox option matching', () => {
  it('matches ISO codes and common display-name variants without cross-matching', () => {
    expect(applicationCountryOptionMatches('EG', 'Egypt (+20)', 'EG')).toBe(true);
    expect(applicationCountryOptionMatches('US', 'US - United States (+1)', 'united_states')).toBe(true);
    expect(applicationCountryOptionMatches('United States', 'USA (+1)', 'US')).toBe(true);
    expect(applicationCountryOptionMatches('United States', 'United States of America', '')).toBe(true);
    expect(applicationCountryOptionMatches('GB', 'United Kingdom +44', 'GBR')).toBe(true);
    expect(applicationCountryOptionMatches('United Kingdom', 'Great Britain', 'UK')).toBe(true);
    expect(applicationCountryOptionMatches('EGY', 'Egypt', '')).toBe(true);
    expect(applicationCountryOptionMatches('United States', 'United Kingdom (+44)', 'GB')).toBe(false);
    expect(applicationCountryOptionMatches('+1', 'Canada (+1)', '')).toBe(false);
  });

  it('matches saved full country names to abbreviated checkbox options', () => {
    const prompt = 'Please select the country or countries you anticipate working in for the role.';
    expect(applicationAnswerMatchesOption(prompt, 'United States', 'US', 'US')).toBe(true);
    expect(applicationAnswerMatchesOption(prompt, 'United Kingdom', 'UK', 'UK')).toBe(true);
    expect(applicationAnswerMatchesOption(prompt, 'Malaysia', 'MY', 'MY')).toBe(true);
    expect(applicationAnswerMatchesOption(prompt, 'United States', 'United Kingdom', 'UK')).toBe(false);
  });

  it('uses the US ISO code in the dialog while retaining employer option values for other countries', () => {
    const [question] = buildBrowserApplicationQuestions([{
      tagName: 'select',
      type: 'select',
      name: 'country',
      id: 'residence-country',
      label: 'Please select the country where you currently reside.',
      labels: [],
      choices: ['United States of America', 'Malaysia'],
      choiceValues: ['United States of America', 'MY'],
      required: true,
      answered: false
    }]);
    expect(question).toMatchObject({
      profileField: 'country',
      options: ['United States of America', 'Malaysia'],
      optionValues: ['US', 'MY']
    });
  });

  it('generates alternate queries when the employer uses a different country label', () => {
    expect(applicationCountrySearchVariants('United States')).toEqual([
      'United States', 'US', 'USA', 'United States of America'
    ]);
    expect(applicationCountrySearchVariants('EG')).toContain('EGY');
    expect(applicationCountrySearchVariants('GB')).toContain('Great Britain');
  });

  it('never treats a shared calling code as a unique phone country', () => {
    const sharedCallingCodeOptions = [
      { label: 'United States (+1)', value: 'US' },
      { label: 'Canada (+1)', value: 'CA' },
      { label: 'Puerto Rico (+1)', value: 'PR' }
    ];
    expect(sharedCallingCodeOptions.filter((option) =>
      applicationPhoneCountryOptionMatches('+1', option.label, option.value)
    )).toHaveLength(0);
    expect(applicationPhoneCountryOptionMatches('United States', 'US (+1)', 'us')).toBe(true);
    expect(applicationPhoneCountryOptionMatches('+1', 'United States (+1)', '+1')).toBe(false);
  });
});

describe('reviewed multi-select answer preservation', () => {
  it('adds reviewed selections without removing choices already selected by the applicant', () => {
    expect(mergeReviewedApplicationOptionValues(['Canada', 'US'], ['Australia', 'US'])).toEqual([
      'Australia', 'Canada', 'US'
    ]);
  });

  it('replaces the existing selection only for an explicitly approved invalid-answer repair', () => {
    expect(mergeReviewedApplicationOptionValues(['Canada', 'US'], ['Australia'], true)).toEqual(['Australia']);
  });

  it('preserves checked employer boxes while adding reviewed choices', () => {
    expect(shouldRetainReviewedApplicationCheckbox(true, false)).toBe(true);
    expect(shouldRetainReviewedApplicationCheckbox(false, true)).toBe(true);
    expect(shouldRetainReviewedApplicationCheckbox(true, false, true)).toBe(false);
  });
});

describe('reviewed screening answer control identity', () => {
  it('allows a reviewed phone correction to update its linked dialing-country selector', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    expect(source).toContain("repairFields.includes('phoneCountry') || repairFields.includes('phone')");
  });

  it('does not reject a combobox when its role was inferred during the question scan', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    expect(source).toContain('Boolean(expected.role && item.role && item.role !== expected.role)');
  });
});

describe('reviewed answer replacement policy', () => {
  it('replaces a populated employer answer only while that required question remains invalid', () => {
    expect(shouldReplaceInvalidEmployerAnswer(true, false)).toBe(true);
    expect(shouldReplaceInvalidEmployerAnswer(true, true)).toBe(false);
    expect(shouldReplaceInvalidEmployerAnswer(false, false)).toBe(false);
    expect(shouldReplaceInvalidEmployerAnswer(false, true)).toBe(false);
  });
});

describe('explicit invalid profile repair', () => {
  it('only authorizes replacing the exact invalid profile field the user reviewed', () => {
    expect(isConfirmedProfileRepairAllowed('city', ['city'], false)).toBe(true);
    expect(isConfirmedProfileRepairAllowed('city', ['country'], false)).toBe(false);
    expect(isConfirmedProfileRepairAllowed('city', ['city'], true)).toBe(false);
    expect(isConfirmedProfileRepairAllowed('phone', ['phoneCountry'], false)).toBe(true);
    expect(isConfirmedProfileRepairAllowed('phone', [], false)).toBe(false);
  });

  it('keeps invalid required profile controls in the question list even when they contain text', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', name: 'location', id: 'city', label: 'Location (City)', labels: ['Location (City)'], required: true, answered: true, invalid: true },
      { tagName: 'input', type: 'text', name: 'city', id: 'city-valid', label: 'City', labels: ['City'], required: true, answered: true, invalid: false },
      { tagName: 'select', type: 'select', name: 'country', id: 'residence-country', label: 'Please select the country where you currently reside.', labels: [], choices: ['United States', 'Canada'], required: true, answered: false }
    ]);
    expect(questions).toMatchObject([
      { prompt: 'Location', profileField: 'location', answered: true, invalid: true },
      { prompt: 'Please select the country where you currently reside.', profileField: 'country', answered: false }
    ]);
    expect(filterRequiredUnansweredBrowserQuestions(questions)).toHaveLength(2);
  });
});

describe('confirmed profile text-combobox fallback', () => {
  const safeTextInput = {
    textInput: true,
    customSelect: false,
    hasDatalist: false,
    hasRequiredHiddenControl: false,
    autocomplete: 'off'
  };

  it('allows only plain text city and country controls without option-backed validation', () => {
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('city', 'Bloomington', safeTextInput)).toBe(true);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('country', 'United States', safeTextInput)).toBe(true);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('phoneCountry', 'United States', safeTextInput)).toBe(false);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('country', '', safeTextInput)).toBe(false);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('country', 'United States', { ...safeTextInput, customSelect: true })).toBe(false);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('country', 'United States', { ...safeTextInput, hasDatalist: true })).toBe(false);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('country', 'United States', { ...safeTextInput, hasRequiredHiddenControl: true })).toBe(false);
    expect(shouldUseConfirmedProfileComboboxFreeTextFallback('country', 'United States', { ...safeTextInput, autocomplete: 'both' })).toBe(false);
  });
});

describe('employer native resume autofill action matching', () => {
  it('matches explicit resume-autofill controls without matching submit or unrelated actions', () => {
    expect(isEmployerResumeAutofillControlLabel('Autofill my application')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Autofill my application with my resume')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Autofill application')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Autofill with Resume')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Autofill with my resume')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Autofill using your resume')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Use my resume to autofill')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Fill application from my resume')).toBe(true);
    expect(isEmployerResumeAutofillControlLabel('Submit application')).toBe(false);
    expect(isEmployerResumeAutofillControlLabel('Upload resume')).toBe(false);
    expect(isEmployerResumeAutofillControlLabel('Autofill with LinkedIn')).toBe(false);
    expect(isEmployerResumeAutofillControlLabel('Continue')).toBe(false);
  });

  it('recognizes a verified resume attachment after an ATS clears input.files', () => {
    expect(countVerifiedEmployerResumeAttachments([
      { label: 'Resume/CV', files: [{ name: 'resume.pdf' }] },
      { label: 'Cover letter', files: [{ name: 'cover.pdf' }] },
      { label: 'Resume/CV', files: [] }
    ])).toBe(1);
    expect(countVerifiedEmployerResumeAttachments([
      { label: 'Resume', files: [{ name: 'one.pdf' }] },
      { label: 'Resume', files: [{ name: 'two.pdf' }] }
    ])).toBe(2);
    expect(countVerifiedEmployerResumeAttachments([
      { label: 'File attachment', files: [{ name: 'resume.pdf' }] }
    ])).toBe(0);
  });

  it('waits for asynchronous employer validation to settle', async () => {
    let calls = 0;
    const locator = {
      evaluate: async () => ({
        valid: ++calls >= 3,
        message: '',
        invalid: false,
        hiddenRequiredInvalid: false,
        nativeFlags: {
          valueMissing: false, typeMismatch: false, patternMismatch: false,
          tooShort: false, tooLong: false, badInput: false, customError: false
        },
        intlTelInputValid: null,
        intlTelInputErrorCode: null
      })
    };
    const result = await waitForBrowserControlValidity(locator as never, 4, 1);
    expect(result.valid).toBe(true);
    expect(calls).toBe(3);
  });
});

describe('structured international phone values', () => {
  it('normalizes E.164 values and preserves phone extensions', () => {
    expect(parseInternationalPhoneValue('+1 (612) 555-0123', '1')).toEqual({
      e164: '+16125550123',
      nationalNumber: '6125550123'
    });
    expect(parseInternationalPhoneValue('612-555-0123', '+1')).toEqual({
      e164: '+16125550123',
      nationalNumber: '6125550123'
    });
    expect(parseInternationalPhoneValue('+44 20 7946 0958', '1')).toBeNull();
    expect(parseInternationalPhoneValue('0044 20 7946 0958', '44')).toEqual({
      e164: '+442079460958',
      nationalNumber: '2079460958'
    });
    expect(parseInternationalPhoneValue('0044 20 7946 0958', '1')).toBeNull();
    expect(parseInternationalPhoneValue('+1 23', '1')).toBeNull();
    expect(parseInternationalPhoneValue('+1 612 555 0123 ext 9', '1')).toEqual({
      e164: '+16125550123',
      nationalNumber: '6125550123',
      extension: '9'
    });
    expect(parseInternationalPhoneValue('6125550123x12345678901', '1')).toBeNull();
    expect(validateInternationalPhoneValue('+1 213 373 4253', '1')).toBe(true);
    expect(validateInternationalPhoneValue('+1 123', '1')).toBe(false);
  });
});

describe('phone extension field classification', () => {
  it('maps explicit phone extension controls separately from phone numbers', () => {
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: 'Phone extension' })).toBe('phoneExtension');
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', autocomplete: 'tel-extension' })).toBe('phoneExtension');
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: 'Extension' })).toBeNull();
  });
});

describe('current employment checkbox classification', () => {
  it('recognizes only explicit current-employment checkbox controls', () => {
    expect(isCurrentEmploymentCheckbox({ tagName: 'input', type: 'checkbox', label: 'I currently work here' })).toBe(true);
    expect(isCurrentEmploymentCheckbox({ tagName: 'input', type: 'checkbox', label: 'This is my current position' })).toBe(true);
    expect(isCurrentEmploymentCheckbox({ tagName: 'input', type: 'checkbox', label: 'I am willing to relocate' })).toBe(false);
    expect(isCurrentEmploymentCheckbox({ tagName: 'input', type: 'text', label: 'Currently employed' })).toBe(false);
    expect(isCurrentEmploymentCheckbox({ tagName: 'input', type: 'checkbox', label: 'Are you currently authorized to work?' })).toBe(false);
  });
});

describe('structured profile name parsing', () => {
  it('preserves explicit suffixes in a separate field and abstains on ambiguous suffix labels', () => {
    expect(parseConfirmedProfileName('Dr. Morgan Taylor Lee Jr.')).toMatchObject({
      firstName: 'Morgan', middleName: 'Taylor', lastName: 'Lee', suffix: 'Jr.'
    });
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', autocomplete: 'honorific-suffix' })).toBe('nameSuffix');
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: 'Suffix' })).toBeNull();
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: 'Reference name suffix', autocomplete: 'honorific-suffix' })).toBeNull();
  });
  it('keeps compound family-name particles together and preserves suffix handling', () => {
    expect(parseConfirmedProfileName('Juan de la Cruz')).toMatchObject({
      firstName: 'Juan', middleName: '', lastName: 'de la Cruz'
    });
    expect(parseConfirmedProfileName('Jean Claude Van Damme')).toMatchObject({
      firstName: 'Jean', middleName: 'Claude', lastName: 'Van Damme'
    });
    expect(parseConfirmedProfileName('Mary Jane Smith, Jr.')).toMatchObject({
      firstName: 'Mary', middleName: 'Jane', lastName: 'Smith', suffix: 'Jr.'
    });
  });

  it('abstains on excessively ambiguous long names', () => {
    expect(parseConfirmedProfileName('One Two Three Four Five Six')).toEqual({
      firstName: '', middleName: '', middleInitial: '', lastName: '', suffix: ''
    });
  });
});

describe('explicit text date format conversion', () => {
  it('converts valid ISO dates only when the employer supplies an unambiguous format', () => {
    expect(formatProfileDateForControl('experienceStartDate', '2024-03-09', 'text', 'Start date (MM/DD/YYYY)', '')).toBe('03/09/2024');
    expect(formatProfileDateForControl('experienceStartDate', '2024-03-09', 'text', 'Date DD-MM-YYYY', '')).toBe('09-03-2024');
    expect(formatProfileDateForControl('experienceStartDate', '2024-03-09', 'text', 'Date YYYY/MM/DD', '')).toBe('2024/03/09');
    expect(formatProfileDateForControl('experienceStartDate', '2024-02-31', 'date', 'Start date', '')).toBeNull();
    expect(formatProfileDateForControl('experienceStartDate', '2024-02-31', 'text', 'Date MM/DD/YYYY', '')).toBeNull();
    expect(formatProfileDateForControl('experienceStartDate', '03/09/2024', 'text', 'Start date', '')).toBe('03/09/2024');
  });
});

describe('browser combobox opening retries', () => {
  it('retries a closed combobox when one empty listbox is already present', () => {
    expect(shouldRetryBrowserComboboxPointerOpen(false, 0, 1, 'empty', false)).toBe(true);
  });

  it('retries when no listbox exists yet', () => {
    expect(shouldRetryBrowserComboboxPointerOpen(false, 0, 0, 'empty', false)).toBe(true);
  });

  it('does not retry expanded, ambiguous, populated, or already retried pointer menus', () => {
    expect(shouldRetryBrowserComboboxPointerOpen(true, 0, 1, 'empty', false)).toBe(false);
    expect(shouldRetryBrowserComboboxPointerOpen(false, 0, 2, 'ambiguous', false)).toBe(false);
    expect(shouldRetryBrowserComboboxPointerOpen(false, 1, 1, 'single-listbox', false)).toBe(false);
    expect(shouldRetryBrowserComboboxPointerOpen(false, 0, 1, 'empty', true)).toBe(false);
  });

  it('retries an empty expanded combobox with keyboard input without toggling it closed', () => {
    expect(shouldRetryBrowserComboboxKeyboardOpen(0, 1, 'empty', false)).toBe(true);
    expect(shouldRetryBrowserComboboxKeyboardOpen(0, 1, 'single-listbox', false)).toBe(true);
    expect(shouldRetryBrowserComboboxKeyboardOpen(0, 2, 'ambiguous', false)).toBe(false);
    expect(shouldRetryBrowserComboboxKeyboardOpen(1, 1, 'single-listbox', false)).toBe(false);
    expect(shouldRetryBrowserComboboxKeyboardOpen(0, 1, 'empty', true)).toBe(false);
  });
});

describe('Greenhouse upload confirmation', () => {
  const successfulResponse = {
    host: 'grnhse-prod-jben-us-east-1.s3.amazonaws.com',
    routeClass: 'multipart',
    method: 'POST',
    resourceType: 'xhr',
    phase: 'response' as const,
    status: 201,
    responseErrorCategory: null,
    failureCode: null,
    requestBytes: 2279,
    responseBytes: 418,
    requestMime: 'multipart/form-data',
    responseMime: 'application/xml'
  };

  it('recognizes a successful Greenhouse S3 multipart upload response', () => {
    expect(hasSuccessfulGreenhouseUploadStorageResponse([successfulResponse])).toBe(true);
  });

  it('requires both a visible attachment filename and a successful storage response', () => {
    expect(isConfirmedGreenhouseUploadAttachment(true, false, 'none', [successfulResponse])).toBe(true);
    expect(isConfirmedGreenhouseUploadAttachment(false, false, 'none', [successfulResponse])).toBe(false);
    expect(isConfirmedGreenhouseUploadAttachment(true, true, 'none', [successfulResponse])).toBe(false);
    expect(isConfirmedGreenhouseUploadAttachment(true, false, 'employer_validation', [successfulResponse])).toBe(false);
  });

  it('does not let retained input or a rendered item bypass Greenhouse storage evidence', () => {
    const attempt = {
      confirmation: 'rendered-item-and-storage-evidence' as const,
      retainedFilesConfirmed: true,
      renderedItemConfirmed: true,
      filenameVisible: true,
      uploadPending: false,
      uploadErrorCategory: 'none',
      networkEvents: []
    };
    expect(isEmployerUploadConfirmationSatisfied(attempt)).toBe(false);
    expect(isEmployerUploadConfirmationSatisfied({
      ...attempt,
      networkEvents: [successfulResponse]
    })).toBe(true);
    expect(isEmployerUploadConfirmationSatisfied({
      ...attempt,
      filenameVisible: false,
      networkEvents: [successfulResponse]
    })).toBe(false);
    expect(isEmployerUploadConfirmationSatisfied({
      ...attempt,
      uploadPending: true,
      networkEvents: [successfulResponse]
    })).toBe(false);
    expect(isEmployerUploadConfirmationSatisfied({
      ...attempt,
      uploadErrorCategory: 'employer_validation',
      networkEvents: [successfulResponse]
    })).toBe(false);
  });

  it('allows retained-input or rendered-item confirmation for other adapter upload policies', () => {
    const attempt = {
      confirmation: 'retained-input-or-rendered-item' as const,
      retainedFilesConfirmed: false,
      renderedItemConfirmed: false,
      filenameVisible: false,
      uploadPending: false,
      uploadErrorCategory: 'none',
      networkEvents: []
    };
    expect(isEmployerUploadConfirmationSatisfied({
      ...attempt,
      retainedFilesConfirmed: true
    })).toBe(true);
    expect(isEmployerUploadConfirmationSatisfied({
      ...attempt,
      renderedItemConfirmed: true
    })).toBe(true);
    expect(isEmployerUploadConfirmationSatisfied(attempt)).toBe(false);
  });

  it('rejects unrelated hosts and malformed Greenhouse storage responses', () => {
    const rejectedEvents = [
      { ...successfulResponse, host: 'attacker.s3.amazonaws.com' },
      { ...successfulResponse, host: 'grnhse-prod-jben-us-east-1.s3.amazonaws.com.attacker.test' },
      { ...successfulResponse, method: 'GET' },
      { ...successfulResponse, resourceType: 'document' },
      { ...successfulResponse, routeClass: 'xhr' },
      { ...successfulResponse, phase: 'request' as const },
      { ...successfulResponse, status: 403 },
      { ...successfulResponse, requestMime: 'application/json' },
      { ...successfulResponse, responseMime: 'text/plain' },
      { ...successfulResponse, responseErrorCategory: 'transport_error' },
      { ...successfulResponse, failureCode: 'NETWORK_FAILURE' }
    ];
    for (const event of rejectedEvents) {
      expect(hasSuccessfulGreenhouseUploadStorageResponse([event])).toBe(false);
    }
  });
});

describe('permitted employer application frames', () => {
  it('allows hidden upload controls in registered Greenhouse application frames only', () => {
    expect(isPermittedApplicationFrameUrl(
      'https://job-boards.greenhouse.io/embed/job_app?for=acme&token=123',
      'greenhouse',
      'boards.greenhouse.io'
    )).toBe(true);
    expect(isPermittedApplicationFrameUrl(
      'https://boards.eu.greenhouse.io/embed/job_app?for=acme&token=123',
      'greenhouse',
      'job-boards.eu.greenhouse.io'
    )).toBe(true);
    expect(isPermittedApplicationFrameUrl(
      'https://attacker.example/embed/job_app',
      'greenhouse',
      'boards.greenhouse.io'
    )).toBe(false);
    expect(isPermittedApplicationFrameUrl(
      'https://jobs.lever.co/acme/123',
      'lever',
      'jobs.eu.lever.co'
    )).toBe(false);
    expect(isPermittedDriverHost('job-boards.greenhouse.io', 'greenhouse', 'boards.greenhouse.io')).toBe(true);
    expect(isPermittedDriverHost('attacker.example', 'greenhouse', 'boards.greenhouse.io')).toBe(false);
  });

  it('searches trusted frames for hidden enabled file inputs instead of falling back to the top-level page', () => {
    const source = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const resolve = source.slice(source.indexOf('private async resolveFormLocator'), source.indexOf('async adoptPopup'));
    expect(resolve).toContain('isFileInputSelector');
    expect(resolve).toContain('enabledFileInputCount');
    expect(resolve).toContain("element instanceof HTMLInputElement && element.type === 'file' && !element.disabled");
  });
});

describe('supported browser-assistance URLs', () => {
  it('resolves the six provider-specialized ATS platforms and rejects host lookalikes', () => {
    const urls = [
      ['https://boards.greenhouse.io/acme/jobs/123', 'greenhouse'],
      ['https://jobs.lever.co/acme/123', 'lever'],
      ['https://jobs.ashbyhq.com/acme/123', 'ashby'],
      ['https://nvidia.wd5.myworkdayjobs.com/en-US/Careers/job/123', 'workday'],
      ['https://careers-acme.icims.com/jobs/123', 'icims'],
      ['https://jobs.smartrecruiters.com/Acme/123', 'smartrecruiters']
    ] as const;
    for (const [url, provider] of urls) {
      expect(resolveSupportedApplicationUrl(url, provider)?.provider).toBe(provider);
    }
    expect(resolveSupportedApplicationUrl('https://jobs.ashbyhq.com.attacker.example/acme/123')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://nvidia.wd5.myworkdayjobs.com:444/en-US/Careers')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=8265686', 'greenhouse')).toMatchObject({
      provider: 'greenhouse',
      host: 'job-boards.greenhouse.io'
    });
    expect(resolveSupportedApplicationUrl('https://job-boards.greenhouse.io/embed/job_app?for=stripe')).toBeNull();
  });

  it('routes Stripe career URLs directly to the matching Greenhouse application form', () => {
    const greenhouseUrl = 'https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=8265686';
    expect(resolveEmployerApplicationLandingUrl('https://stripe.com/careers/listing/writer-content-marketing/8265686'))
      .toBe(greenhouseUrl);
    expect(resolveEmployerApplicationLandingUrl('https://stripe.com/careers/apply/writer-content-marketing/8265686'))
      .toBe(greenhouseUrl);
    expect(resolveEmployerApplicationLandingUrl('https://stripe.com/careers/listing/writer-content-marketing/8265686?gh_jid=8265686'))
      .toBe(greenhouseUrl);
    expect(resolveEmployerApplicationLandingUrl('https://stripe.com/careers/listing/writer-content-marketing/8265686?gh_jid=1'))
      .toBeNull();
    expect(resolveEmployerApplicationLandingUrl('https://attacker.example/careers/listing/writer-content-marketing/8265686'))
      .toBeNull();
  });

  it('supports direct employer-hosted application pages without enabling job boards', () => {
    expect(resolveSupportedApplicationUrl('https://careers.acme.com/jobs/123', 'custom')).toMatchObject({
      provider: 'custom', host: 'careers.acme.com'
    });
    expect(resolveSupportedApplicationUrl('https://www.indeed.com/viewjob/123', null)).toBeNull();
    expect(resolveSupportedApplicationUrl('https://app.joinhandshake.com/jobs/123', 'custom')).toBeNull();
    expect(isPermittedBrowserRequestUrl('https://careers.acme.com/jobs/123', 'custom', 'careers.acme.com')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://other.acme.com/jobs/123', 'custom', 'careers.acme.com')).toBe(false);
    expect(isPermittedBrowserRequestUrl('https://careers.acme.com:8443/jobs/123', 'custom', 'careers.acme.com')).toBe(false);
  });

  it('returns only ATS-specific field containers for conditional runtime fallback', () => {
    expect(getApplicationAdapterFieldSelector('workday')).toContain('[data-automation-id="formField"]');
    expect(getApplicationAdapterFieldSelector('icims')).toContain('#jobapp');
    expect(getApplicationAdapterFieldSelector('smartrecruiters')).toContain('[data-test*="form"]');
    expect(getApplicationAdapterFieldSelector('ashby')).toContain('[data-testid*="application"]');
    expect(getApplicationAdapterFieldSelector('greenhouse')).not.toContain('input, textarea, select');
    expect(getApplicationAdapterFieldSelector('custom')).toContain('form input, form textarea, form select');
  });
  it('accepts direct Greenhouse application pages', () => {
    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme/jobs/12345?gh_src=source#apply', 'greenhouse')).toEqual({
      provider: 'greenhouse',
      url: 'https://boards.greenhouse.io/acme/jobs/12345?gh_src=source',
      host: 'boards.greenhouse.io'
    });
  });

  it('accepts direct Lever application pages', () => {
    expect(resolveSupportedApplicationUrl('https://jobs.lever.co/acme/7d1f6a5e-1a2b-4c3d-8e9f-123456789abc', 'lever')).toMatchObject({
      provider: 'lever',
      host: 'jobs.lever.co'
    });
  });

  it('selects a valid direct ATS link even when a newer source record is an aggregator URL', () => {
    const resolved = resolveSupportedApplicationUrlFromCandidates([
      'https://www.indeed.com/viewjob?jk=abc123',
      'https://jobs.lever.co/acme/7d1f6a5e-1a2b-4c3d-8e9f-123456789abc',
      'https://careers.acme.example/jobs/123'
    ]);
    expect(resolved).toMatchObject({ provider: 'lever', host: 'jobs.lever.co' });
  });

  it('uses only explicit employer destinations for generic career portals', () => {
    expect(resolveSupportedApplicationUrlFromCandidates(
      ['https://www.indeed.com/viewjob?jk=abc123', 'https://careers.acme.com/jobs/123'],
      ['https://careers.acme.com/jobs/123']
    )).toMatchObject({ provider: 'custom', host: 'careers.acme.com' });
    expect(resolveSupportedApplicationUrlFromCandidates(
      ['https://www.indeed.com/viewjob?jk=abc123'],
      []
    )).toBeNull();
  });

  it('checks all saved source records and custom feeds when resolving a direct ATS URL', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const statement = source.slice(
      source.indexOf('function getBrowserTargetStatement'),
      source.indexOf('function getBrowserTarget(')
    );
    const target = source.slice(
      source.indexOf('function getBrowserTarget('),
      source.indexOf('export function getApplicationBrowserAssistanceState')
    );
    expect(statement).toContain('FROM job_source_records WHERE job_posting_id = a.job_posting_id');
    expect(statement).toContain('FROM custom_feed_job_records WHERE job_posting_id = a.job_posting_id');
    expect(statement).toContain('FROM federated_job_records WHERE job_posting_id = a.job_posting_id');
    expect(statement).toContain('ORDER BY source_order, sort_at DESC, sort_id');
    expect(statement).not.toContain('LIMIT 1');
    expect(target).toContain('resolveSupportedApplicationUrlFromCandidates');
  });

  it('routes saved Stripe listing sessions through the official application landing page', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const progress = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const advance = progress.slice(
      progress.indexOf('export async function advanceToApplicationFormForSession'),
      progress.indexOf('export async function advanceApplicationFormStepForSession')
    );
    const handoff = source.slice(
      source.indexOf('export async function reopenApplicationBrowserAssistanceVisible'),
      source.indexOf('export async function startApplicationBrowserAssistance')
    );
    expect(advance).toContain('resolveEmployerApplicationLandingUrl(currentUrl.toString())');
    expect(advance).toContain('await session.page.navigate(employerApplicationLandingUrl)');
    expect(handoff).toContain('resolveEmployerApplicationLandingUrl(currentUrl) ?? currentUrl');
  });

  it('follows same-host Apply links and adopts links to supported external ATS platforms', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const page = readFileSync(new URL('./browser-assistance-page.ts', import.meta.url), 'utf8');
    const advance = source.slice(source.indexOf('export async function advanceToApplicationFormForSession'), source.indexOf('export async function advanceApplicationFormStepForSession'));
    expect(advance).toContain('resolveSupportedApplicationUrl(candidate.href)');
    expect(advance).toContain("resolved.provider !== 'custom'");
    expect(advance).toContain('await session.page.navigate(selectedDestination.url)');
    expect(advance).toContain('await session.page.navigate(selected.href)');
    expect(advance).toContain('setApplicationBrowserAssistanceUrl(applicationId, destination.url)');
    expect(advance).toContain('session.details.provider = destination.provider');
    expect(advance).toContain('session.details.host = destination.host');
    expect(advance).toContain('resolveSupportedApplicationUrl(currentUrl.toString())');
    expect(advance).toContain('setApplicationBrowserAssistanceUrl(applicationId, destination.url)');
    expect(advance).toContain('classifyBrowserPageKind(pageInspection, applicationControls)');
    expect(advance).toContain('no supported Apply control found');
    expect(advance).toContain('Open the employer’s Apply control in the visible browser');
    expect(advance).not.toContain('job application|career');
    expect(advance).toContain("if (pageKind === 'application_form')");
    expect(page).toContain('function hasBrowserApplicationForm');
    expect(page).toContain('controls.filter((control)');
  });

  it('only permits the active employer host and recognized ATS hosts during browser navigation', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    expect(driver).toContain("provider === 'greenhouse' && host === GREENHOUSE_GEOCODING_HOST");
    expect(worker).toContain('provider == "greenhouse" and normalized == "api-geocode-earth-proxy.greenhouse.io"');
    expect(isPermittedBrowserRequestUrl('https://api-geocode-earth-proxy.greenhouse.io/v1/search', 'greenhouse', 'job-boards.greenhouse.io')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://api-geocode-earth-proxy.greenhouse.io/v1/search', 'lever', 'jobs.lever.co')).toBe(false);
    expect(driver).toContain('navigate(url: string): Promise<void>');
    expect(driver).toContain("supervisor.request('navigate'");
    expect(worker).toContain('if op == "navigate":');
    expect(worker).toContain('for domains in PROVIDER_HOSTS.values()');
    expect(worker).toContain('"job-boards.cdn.greenhouse.io"');
    expect(worker).toContain('expected_host and normalized == expected_host.lower()');
  });

  it('uses an unambiguous generic single-file input for the selected resume', () => {
    const source = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    const plannerStart = source.indexOf('export function planEmployerDocumentAssignments');
    const attachmentStart = source.indexOf('export async function attachSelectedApplicationDocumentsForSession');
    const planner = source.slice(plannerStart, attachmentStart);
    expect(planner).toContain('const genericSingle = input.fileInputs.length === 1 ? input.fileInputs[0] : undefined;');
    expect(source).toContain('application document');
    expect(source).toContain('supporting documents?');
    expect(source).toContain("input.getAttribute('aria-labelledby')");
    expect(source).toContain('data-automation-id="formField"');
    expect(source).toContain('input.parentElement?.parentElement?.parentElement?.textContent');
  });


  it('uses the same direct ATS candidate resolution for employer permissions', () => {
    const source = readFileSync(new URL('./application-automation.ts', import.meta.url), 'utf8');
    const target = source.slice(
      source.indexOf('function resolveApplication'),
      source.indexOf('function adapterForApplication')
    );
    expect(target).toContain('resolveApplicationAdapterUrlFromCandidates');
    expect(target).toContain('FROM job_source_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC');
    expect(target).toContain('FROM custom_feed_job_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC');
    expect(target).toContain('FROM federated_job_records WHERE job_posting_id = ? ORDER BY last_synced_at DESC');
  });

  it('rejects unsupported, mismatched, non-HTTPS, and malformed destinations', () => {
    for (const value of [
      'http://boards.greenhouse.io/acme/jobs/12345',
      'https://boards.greenhouse.io.attacker.example/acme/jobs/12345',
      'https://boards.greenhouse.io:8443/acme/jobs/12345',
      'https://user:pass@boards.greenhouse.io/acme/jobs/12345',
      'https://example.com/acme/jobs/12345',
      'not a URL'
    ]) {
      expect(resolveSupportedApplicationUrl(value, null)).toBeNull();
    }

    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme/jobs/12345', 'lever')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://jobs.lever.co/acme')).toBeNull();
  });

  it('limits browser requests to the selected provider and supported challenge resources', () => {
    expect(isPermittedBrowserRequestUrl('https://boards.greenhouse.io/acme/jobs/12345', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://job-boards.cdn.greenhouse.io/assets/application.css', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://www.google.com/recaptcha/api.js', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://jobs.lever.co/acme/role', 'lever')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://jobs.ashbyhq.com/acme/role', 'ashby')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://tenant.wd5.myworkdayjobs.com/Careers', 'workday')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://careers-acme.icims.com/jobs/1', 'icims')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://jobs.smartrecruiters.com/Acme/1', 'smartrecruiters')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://other.wd5.myworkdayjobs.com/en-US/Careers', 'workday', 'acme.wd5.myworkdayjobs.com')).toBe(false);
    expect(isPermittedBrowserRequestUrl('https://nvidia.wd5.myworkdayjobs.com/en-US/Careers', 'workday', 'nvidia.wd5.myworkdayjobs.com')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://example.com/script.js', 'lever')).toBe(false);
    expect(isPermittedBrowserRequestUrl('http://127.0.0.1:4173/api', 'greenhouse')).toBe(false);
    expect(isPermittedBrowserRequestUrl('https://boards.greenhouse.io:8443/acme/jobs/12345', 'greenhouse')).toBe(false);
  });
});

describe('manual verification handoff detection', () => {
  it('resumes the visible driver before inspecting after a JavaScript dialog handoff', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const start = source.indexOf('export async function resumeApplicationBrowserAssistance');
    const end = source.indexOf('const browserReviewWorkflowRuntime', start);
    const resume = source.slice(start, end);
    expect(resume.indexOf("current.details.attention?.kind === 'javascript_dialog'")).toBeLessThan(resume.indexOf('await current.driverSession.resume()'));
    expect(resume.indexOf('await current.driverSession.resume()')).toBeLessThan(resume.indexOf('current.page.inspect()'));
  });


  const inspect = (overrides: Partial<{
    url: string;
    title: string;
    text: string;
    httpStatus: number | null;
    verificationSignals: { captchaChallengeVisible: boolean; otpInputVisible: boolean };
  }> = {}) => ({
    url: 'https://boards.greenhouse.io/acme/jobs/1',
    title: 'Application',
    text: '',
    httpStatus: null,
    verificationSignals: { captchaChallengeVisible: false, otpInputVisible: false },
    ...overrides
  });

  it('classifies visible CAPTCHA and OTP challenges from structural signals', () => {
    expect(detectBrowserVerification(inspect({
      verificationSignals: { captchaChallengeVisible: true, otpInputVisible: false }
    }))?.kind).toBe('captcha');
    expect(detectBrowserVerification(inspect({
      verificationSignals: { captchaChallengeVisible: false, otpInputVisible: true }
    }))?.kind).toBe('mfa');
  });

  it('classifies main-document access denials and rate limits from status codes', () => {
    expect(detectBrowserVerification(inspect({ httpStatus: 403 }))?.kind).toBe('access_denied');
    expect(detectBrowserVerification(inspect({ httpStatus: 401 }))?.kind).toBe('access_denied');
    expect(detectBrowserVerification(inspect({ httpStatus: 429 }))?.kind).toBe('rate_limit');
    expect(detectBrowserVerification(inspect({
      httpStatus: 401,
      verificationSignals: { captchaChallengeVisible: false, otpInputVisible: true }
    }))?.kind).toBe('mfa');
  });

  it('does not flag normal pages containing CAPTCHA references or verification wording', () => {
    expect(detectBrowserVerification(inspect({
      title: 'Software Engineer',
      url: 'https://boards.greenhouse.io/acme/jobs/1?recaptcha=enabled',
      text: 'This site uses reCAPTCHA. Check your email after submitting. This job handles rate limit and forbidden response errors.'
    }))).toBeNull();
    expect(detectBrowserVerification(inspect({
      title: 'Application received',
      text: 'Your application was submitted. Check your email for a confirmation.'
    }))).toBeNull();
  });
});

  it('classifies application forms, postings, login walls, and account creation', () => {
    const inspection = (overrides: Partial<{
      url: string;
      title: string;
      text: string;
      httpStatus: number | null;
      verificationSignals: { captchaChallengeVisible: boolean; otpInputVisible: boolean };
    }> = {}) => ({
      url: 'https://boards.greenhouse.io/acme/jobs/1',
      title: 'Careers',
      text: '',
      httpStatus: null,
      verificationSignals: { captchaChallengeVisible: false, otpInputVisible: false },
      ...overrides
    });
    const profileControls = [
      { type: 'text', formSignal: 'job_application', label: 'First Name' },
      { type: 'email', formSignal: 'job_application', label: 'Email' }
    ];
    expect(classifyBrowserPageKind(inspection(), profileControls)).toBe('application_form');
    expect(classifyBrowserPageKind(inspection(), [
      { type: 'text', formSignal: 'job_posting', label: 'Search jobs' }
    ])).toBe('job_posting');
    expect(classifyBrowserPageKind(inspection(), [
      { type: 'password', formSignal: 'application_login', label: 'Password' }
    ])).toBe('login');
    expect(classifyBrowserPageKind(inspection(), [
      { type: 'password', formSignal: 'application_login', label: 'Password' },
      { type: 'password', formSignal: 'application_login', label: 'Confirm password' }
    ])).toBe('account_creation');
  });

  it('distinguishes expired sessions, prior applications, and email verification', () => {
    const inspection = (text: string) => ({ url: 'https://boards.greenhouse.io/acme/jobs/1', title: 'Careers', text, httpStatus: null, verificationSignals: { captchaChallengeVisible: false, otpInputVisible: false } });
    expect(classifyBrowserPageKind(inspection('Your session has expired. Please sign in again.'), [])).toBe('session_expired');
    expect(classifyBrowserPageKind(inspection('You have already applied for this position.'), [])).toBe('already_applied');
    expect(classifyBrowserPageKind(inspection('Check your email to verify your email address.'), [])).toBe('email_verification');
  });

  it('recognizes common closed-posting wording without a form', () => {
    const inspection = (text: string) => ({ url: 'https://boards.greenhouse.io/acme/jobs/1', title: 'Careers', text, httpStatus: null, verificationSignals: { captchaChallengeVisible: false, otpInputVisible: false } });
    expect(classifyBrowserPageKind(inspection('This position is no longer available.'), [])).toBe('closed_posting');
    expect(classifyBrowserPageKind(inspection('Applications for this role have closed.'), [])).toBe('closed_posting');
  });

  it('stops on closed postings, server errors, verification, and existing confirmations', () => {
    const inspection = (overrides: Partial<{
      url: string;
      title: string;
      text: string;
      httpStatus: number | null;
      verificationSignals: { captchaChallengeVisible: boolean; otpInputVisible: boolean };
    }> = {}) => ({
      url: 'https://boards.greenhouse.io/acme/jobs/1',
      title: 'Careers',
      text: '',
      httpStatus: null,
      verificationSignals: { captchaChallengeVisible: false, otpInputVisible: false },
      ...overrides
    });
    expect(classifyBrowserPageKind(inspection({ httpStatus: 410 }), [])).toBe('closed_posting');
    expect(classifyBrowserPageKind(inspection({ httpStatus: 503 }), [])).toBe('error');
    expect(classifyBrowserPageKind(inspection({
      verificationSignals: { captchaChallengeVisible: true, otpInputVisible: false }
    }), [])).toBe('verification');
    expect(classifyBrowserPageKind(inspection({
      title: 'Application received',
      text: 'Thank you for applying. We received your application.'
    }), [])).toBe('confirmation');
    expect(classifyBrowserPageKind(inspection({
      text: 'This position is no longer accepting applications.'
    }), [])).toBe('closed_posting');
  });

  it('uses the same classifier before navigation and form-step advancement', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    expect(source).toContain('classifyBrowserPageKind(pageInspection, applicationControls)');
    expect(source).toContain('classifyBrowserPageKind(pageInspection, pageControls)');
  });

  it('only records main-frame navigation status and never treats subresource failures as verification', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    expect(driver).toContain('request.isNavigationRequest() && request.frame().parentFrame() === null');
    expect(driver).toContain('verificationSignals: { captchaChallengeVisible, otpInputVisible }');
    expect(worker).toContain('cdp.page.FrameNavigated');
    expect(worker).toContain('cdp.network.RequestWillBeSent');
    expect(worker).toContain('async def on_request_will_be_sent');
    expect(worker).toContain('resource_type == "document" and frame_id and (');
    expect(worker).toContain('self.main_frame_id is None or frame_id == self.main_frame_id');
    expect(worker).toContain('"otpInputVisible": signals.get("otpInputVisible") is True');
  });

describe('confirmed-profile autofill field selection', () => {
  const field = (overrides: Partial<Parameters<typeof classifyConfirmedProfileField>[0]>) => ({
    tagName: 'input',
    type: 'text',
    ...overrides
  });

  it('does not autofill preferred, manager, screening, or street-address fields', () => {
    for (const label of ['Preferred name', 'Hiring manager name', 'Manager name', 'Recruiter name', 'Street address', 'Preferred location', 'Screening question']) {
      expect(classifyConfirmedProfileField(field({ label }))).toBeNull();
    }
    expect(classifyConfirmedProfileField(field({ label: 'What is your current or previous employer?' }))).toBe('employer');
  });

  it('separates phone dial-country controls from confirmed residence-country fields', () => {
    const phoneCountry = field({
      role: 'combobox',
      groupLabel: 'Country* Country* Country* Phone',
      label: 'Country* Country* Country* Phone'
    });
    const residenceCountry = field({
      role: 'combobox',
      groupLabel: 'Phone',
      label: 'Please select the country where you currently reside.'
    });
    expect(isConfirmedPhoneCountryControl(phoneCountry)).toBe(true);
    expect(isConfirmedCurrentResidenceCountry(residenceCountry)).toBe(true);
    expect(isConfirmedPhoneCountryControl(residenceCountry)).toBe(false);
    expect(classifyConfirmedProfileField(residenceCountry)).toBe('country');

    const stripePhoneCountry = field({
      name: 'application.country',
      role: 'combobox',
      groupLabel: 'Phone',
      label: 'application.country'
    });
    expect(isConfirmedPhoneCountryControl(stripePhoneCountry)).toBe(true);
    expect(classifyConfirmedProfileField(stripePhoneCountry)).toBe('phoneCountry');
    expect(buildBrowserApplicationQuestions([{
      ...stripePhoneCountry,
      required: true,
      labels: [],
      answered: false
    }])).toMatchObject([{ prompt: 'Phone country', profileField: 'phoneCountry', required: true, answered: false }]);
  });

  it('recognizes Stripe location.label as the current profile location widget', () => {
    const location = field({ name: 'location', id: 'location', label: 'location.label *', role: 'combobox' });
    expect(isConfirmedLocationAutocompleteControl(location)).toBe(true);
    expect(classifyConfirmedProfileField(location)).toBe('location');

    const questions = buildBrowserApplicationQuestions([{
      ...location,
      required: true,
      labels: ['location.label'],
      answered: false
    }]);
    expect(questions).toMatchObject([
      { prompt: 'Location', profileField: 'location', required: true, answered: false }
    ]);

    for (const label of ['Preferred location', 'Job location', 'Location for this role']) {
      expect(isConfirmedLocationAutocompleteControl(field({ label }))).toBe(false);
      expect(classifyConfirmedProfileField(field({ label }))).toBeNull();
    }
  });

  it('keeps classifier, listbox, phone, and verification patterns correctly escaped', () => {
    const assistance = readFileSync(new URL('./browser-assistance-page.ts', import.meta.url), 'utf8') +
      readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    expect(assistance).toContain(String.raw`/\b(application|candidate|job application)\b/i`);
    expect(assistance).toContain(String.raw`split(/\s+/)`);
    expect(assistance).toContain(String.raw`replace(/\D/g, '')`);
    expect(assistance).toContain(String.raw`const countryOption = page.locator('.iti__country[data-country-code="'`);
    expect(driver).toContain(String.raw`/recaptcha\/.*bframe`);
    expect(driver).toContain(String.raw`/one[- ]?time|verification`);
  });

  it('uses trusted text, keyboard, and pointer actions for custom menu widgets', () => {
    const assistance = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    const autofill = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    expect(assistance).toContain("locator.click({ timeout: 1500 }).catch(() => undefined)");
    expect(assistance).toContain('locator.fill(search, { timeout: 4000 })');
    expect(autofill).toContain('international phone control re-resolved after country selection');
    expect(autofill).toContain('resolveConfirmedPhoneCountryPreference');
    expect(assistance).toContain('applicationCountryOptionMatches(answer, label, value)');
    expect(assistance).toContain('applicationCountrySearchVariants(answer)');
    expect(assistance).toContain('country combobox search variant completed');
    const variantSearchIndex = assistance.indexOf('const searchVariants = applicationCountrySearchVariants(answer)');
    const emptyMenuFallbackIndex = assistance.indexOf('if (!menu.options.length)', variantSearchIndex);
    expect(variantSearchIndex).toBeGreaterThan(-1);
    expect(emptyMenuFallbackIndex).toBeGreaterThan(variantSearchIndex);
    expect(assistance).not.toContain('locator.pressSequentially(search, { timeout: 4000 })');
    expect(assistance).toContain('country free-text fallback completed');
    expect(autofill).toContain('input[type="tel"][data-intl-tel-input-id="');
    expect(driver).toContain('this.locator.pressSequentially(value, options)');
    expect(driver).toContain("supervisor.request<{ typed: boolean }>('type_text'");
    expect(worker).toContain('cdp.input_.insert_text(value)');
    expect(worker).toContain('cdp.input_.dispatch_mouse_event');
    expect(worker).toContain('cdp.input_.dispatch_key_event');
    expect(worker).toContain('"type_text"} and self.paused');
  });

  it('supports Greenhouse option rows and datalist-backed profile controls', () => {
    const widgets = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    const autofill = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const combobox = widgets.slice(
      widgets.indexOf('async function readBrowserComboboxOptions'),
      widgets.indexOf('async function readBrowserDatalistOptions')
    );
    const datalist = widgets.slice(
      widgets.indexOf('async function readBrowserDatalistOptions'),
      widgets.indexOf('function applicationComboboxSearchValue')
    );
    const workflow = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const source = widgets + autofill + workflow;
    expect(combobox).toContain('[class*="select__option"]');
    expect(combobox).toContain('[data-option-index]');
    expect(combobox).toContain('[data-value]');
    expect(combobox).toContain('keyboardOpenRetried');
    expect(combobox).not.toContain("if (!state.expanded) await locator.press('Escape'");
    expect(combobox).toContain("document.querySelectorAll('.pac-container')");
    expect(combobox).toContain("candidateScopeMode = 'google-places'");
    expect(widgets).toContain("page.locator('.pac-container .pac-item').nth");
    expect(widgets).toContain('sourceIndex: allGooglePlacesOptions.indexOf(item)');
    expect(widgets).toContain('data-maxer-option-selection-verified');
    expect(widgets).not.toContain('settledInputValue');
    expect(widgets).toContain('matchesAnswer(state.inputValue, state.inputValue) && !state.expanded');
    expect(widgets).toContain("profileField === 'city' || profileField === 'location'");
    expect(widgets).toContain("element.setAttribute('data-maxer-option-selection-verified', 'true')");
    expect(autofill).toContain("const hasCurrentValue = profileControl.role === 'combobox'");
    expect(workflow).toContain('control.answered = Boolean(control.selectedValue?.trim())');
    expect(datalist).toContain('element.list.options');
    expect(datalist).toContain('slice(0, 300)');
    expect(source).not.toContain('phone country selection delegated to international phone control');
    expect(source).toContain('phone country combobox selection completed');
    expect(source).toContain('city free-text fallback completed');
    expect(source).toContain("control.role = 'combobox'");
    expect(autofill).toContain('candidateSchema[0]?.options.length');
    expect(source).toContain('question.options.length > 0');
    expect(source).toContain('[aria-selected="true"]');
    expect(source).toContain(String.raw`button, li, div, span, p, a';`);
    expect(source).toContain(String.raw`button, li, div, span, p, a')`);
    expect(source).toContain('button, li, div');
    expect(source).toContain("element instanceof HTMLInputElement ? element.value.trim() : ''");
    expect(source).toContain("confirmedProfileReadbackMatches('city', freeTextAnswer, retained)");
    expect(source).toContain('combobox keyboard selection fallback completed');
    expect(source).toContain("menu.visibleListboxCount === 1");
    expect(source).toContain("element.getAttribute('aria-activedescendant')");
    expect(source).toContain('hasRequiredHiddenControl');
    expect(source).toContain("!['list', 'both'].includes(state.autocomplete.toLowerCase())");
  });

  it('reports sanitized Greenhouse geocoding diagnostics when city suggestions are absent', () => {
    const source = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    const combobox = source.slice(source.indexOf('export async function selectBrowserComboboxOption'), source.indexOf('export async function ensureInternationalPhoneCountry'));
    expect(combobox).toContain('inspection?.geocodingNetworkIssues?.slice(-5)');
    expect(combobox).toContain('Greenhouse location service diagnostics:');
    expect(combobox).toContain("diagnostics.join(', ')");
    expect(driver).toContain("headers['content-type']");
    expect(driver).toContain("request.method().toUpperCase()");
    expect(worker).toContain('getattr(response, "mime_type"');
    expect(worker).toContain('self.geocoding_request_ids[request_id]');
    expect(worker).toContain('BLOCKED_BY_POLICY');
    expect(worker).not.toContain('request.url +');
  });

  it('keeps explicit current-employer and current-job-title questions user-authored', () => {
    expect(isExplicitManualEmploymentQuestion(field({
      tagName: 'input',
      type: 'text',
      label: 'Who is your current or previous employer?'
    }))).toBe(true);
    expect(isExplicitManualEmploymentQuestion(field({
      tagName: 'input',
      type: 'text',
      label: 'What is your current or previous job title?'
    }))).toBe(true);
    expect(isExplicitManualEmploymentQuestion(field({
      tagName: 'input',
      type: 'text',
      groupLabel: 'Work Experience',
      label: 'Employer'
    }))).toBe(false);

    const autofill = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    expect(autofill).toContain('if (isExplicitManualEmploymentQuestion(browserControl)) return null;');
  });

  it('recognizes Greenhouse question_* profile controls without treating their IDs as screening questions', () => {
    expect(classifyConfirmedProfileField(field({
      name: 'question_69718889',
      id: 'question_69718889',
      label: 'Please select the country where you currently reside.'
    }))).toBe('country');
    expect(classifyConfirmedProfileField(field({
      name: 'question_70039174',
      id: 'question_70039174',
      label: 'What is your current or previous job title?'
    }))).toBe('jobTitle');
    expect(classifyConfirmedProfileField(field({
      name: 'question_70039269',
      id: 'question_70039269',
      label: 'If located in the US, in what city and state do you reside?'
    }))).toBe('cityState');
    expect(classifyConfirmedProfileField(field({
      name: 'question_69718891',
      id: 'question_69718891',
      label: 'Are you authorized to work in the location(s) you selected?'
    }))).toBeNull();
  });

  it('recognizes standard contact and location fields', () => {
    expect(classifyConfirmedProfileField(field({ name: 'firstName' }))).toBe('firstName');
    expect(classifyConfirmedProfileField(field({ name: 'name' }))).toBe('fullName');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'family-name' }))).toBe('lastName');
    expect(classifyConfirmedProfileField(field({ type: 'email' }))).toBe('email');
    expect(classifyConfirmedProfileField(field({ type: 'tel' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ type: 'number', label: 'Phone number' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ inputMode: 'tel' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ name: 'phone', autocomplete: 'off' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ label: 'City' }))).toBe('city');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'address-level1' }))).toBe('state');
    expect(classifyConfirmedProfileField(field({ label: 'ZIP code' }))).toBe('postalCode');
    expect(classifyConfirmedProfileField(field({ label: 'Postcode' }))).toBe('postalCode');
    expect(classifyConfirmedProfileField(field({ label: 'Cell phone number' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ tagName: 'input', type: 'number', label: 'Postcode' }))).toBe('postalCode');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'tel-country-code' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ autocomplete: 'tel-extension' }))).toBe('phoneExtension');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'tel-area-code', type: 'tel' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ autocomplete: 'tel-local-prefix', type: 'tel' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ autocomplete: 'tel-national' }))).toBe('phone');
    expect(classifyConfirmedProfileField(field({ label: 'Phone country code' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ name: 'phone_country_code' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Phone extension' }))).toBe('phoneExtension');
    expect(classifyConfirmedProfileField(field({ label: 'Legal first name' }))).toBe('firstName');
    expect(classifyConfirmedProfileField(field({ label: 'Government last name' }))).toBe('lastName');
    expect(classifyConfirmedProfileField(field({ label: 'Legal name' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({
      label: 'Legal first name',
      title: 'Work authorization confirmation'
    }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Given name' }))).toBe('firstName');
    expect(classifyConfirmedProfileField(field({ label: 'Forename' }))).toBe('firstName');
    expect(classifyConfirmedProfileField(field({ label: 'Middle name' }))).toBe('middleName');
    expect(classifyConfirmedProfileField(field({ label: 'Middle initial' }))).toBe('middleInitial');
    expect(classifyConfirmedProfileField(field({ autocomplete: 'additional-name' }))).toBe('middleName');
    expect(classifyConfirmedProfileField(field({ label: 'Surname' }))).toBe('lastName');
    expect(classifyConfirmedProfileField(field({ label: 'Last name' }))).toBe('lastName');
    expect(classifyConfirmedProfileField(field({ label: 'Family name' }))).toBe('lastName');
    expect(classifyConfirmedProfileField(field({ label: 'Region' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ dataTestId: 'candidate-email' }))).toBe('email');
    expect(classifyConfirmedProfileField(field({ title: 'LinkedIn profile URL' }))).toBe('linkedinUrl');
    expect(classifyConfirmedProfileField(field({ label: 'Location' }))).toBe('location');
    expect(classifyConfirmedProfileField(field({ label: 'Location (City)' }))).toBe('city');
    expect(classifyConfirmedProfileField(field({ role: 'combobox', label: 'Location (City)' }))).toBe('city');
    const residenceCountryCombo = field({ role: 'combobox', label: 'Please select the country where you currently reside.' });
    expect(classifyConfirmedProfileField(residenceCountryCombo)).toBe('country');
    expect(isConfirmedCurrentResidenceCountry(residenceCountryCombo)).toBe(true);
    const phoneCountryCombo = field({ role: 'combobox', groupLabel: 'Phone', label: 'Country' });
    expect(classifyConfirmedProfileField(phoneCountryCombo)).toBe('phoneCountry');
    expect(isConfirmedPhoneCountryControl(phoneCountryCombo)).toBe(true);
    expect(isConfirmedCurrentResidenceCountry(phoneCountryCombo)).toBe(false);
    expect(classifyConfirmedProfileField(field({ label: 'If located in the US, in what city and state do you reside?' }))).toBe('cityState');
    expect(classifyConfirmedProfileField(field({ label: 'City, State' }))).toBe('cityState');
    expect(classifyConfirmedProfileField(field({ label: 'City / Province' }))).toBe('cityState');
    expect(classifyConfirmedProfileField(field({ label: 'City + State' }))).toBe('cityState');
    const currentResidenceCountry = field({ tagName: 'select', label: 'Please select the country where you currently reside.' });
    expect(classifyConfirmedProfileField(currentResidenceCountry)).toBe('country');
    expect(isConfirmedCurrentResidenceCountry(currentResidenceCountry)).toBe(true);
    const anticipatedWorkCountry = field({ tagName: 'select', label: 'Please select the country or countries you anticipate working in for this role.' });
    expect(classifyConfirmedProfileField(anticipatedWorkCountry)).toBeNull();
    expect(isConfirmedCurrentResidenceCountry(anticipatedWorkCountry)).toBe(false);
    expect(isConfirmedCurrentResidenceCountry(field({ tagName: 'select', name: 'country' }))).toBe(false);
    expect(classifyConfirmedProfileField(field({ tagName: 'select', name: 'country' }))).toBe('country');
    const autocompleteResidenceCountry = field({ tagName: 'select', autocomplete: 'country-name' });
    expect(classifyConfirmedProfileField(autocompleteResidenceCountry)).toBe('country');
    expect(isConfirmedCurrentResidenceCountry(autocompleteResidenceCountry)).toBe(true);
    expect(classifyConfirmedProfileField(field({ label: 'How did you hear about this job?' }))).toBe('applicationSource');
    expect(classifyConfirmedProfileField(field({ tagName: 'select', label: 'How did you hear about this job?' }))).toBe('applicationSource');
  });

  it('uses accessible help text and section aliases without treating scenario questions as profile data', () => {
    expect(classifyConfirmedProfileField(field({
      label: 'Additional details',
      description: 'Employment history: include previous roles, employers, and dates',
      tagName: 'textarea'
    }))).toBe('experienceSummary');
    expect(classifyConfirmedProfileField(field({
      label: 'Professional overview',
      tagName: 'textarea'
    }))).toBe('profileSummary');
    expect(classifyConfirmedProfileField(field({
      label: 'Tell us about a time you resolved a customer issue',
      tagName: 'textarea'
    }))).toBeNull();
    expect(classifyConfirmedProfileField(field({
      label: 'How would you handle a difficult customer?',
      tagName: 'textarea'
    }))).toBeNull();
    expect(classifyConfirmedProfileField(field({
      label: 'Describe your relevant experience',
      tagName: 'textarea'
    }))).toBeNull();
  });

  it('never selects screening, legal, demographic, salary, emergency, or file fields', () => {
    for (const label of [
      'Are you legally authorized to work in the United States?',
      'Will you now or in the future require visa sponsorship?',
      'Gender',
      'Race and ethnicity',
      'Veteran status',
      'Disability status',
      'Desired salary',
      'Emergency phone',
      'Company name',
      'Employer name',
      'Are you eligible to work in the United States?',
      'Current employer',
      'Upload resume',
      'Country of citizenship',
      'Nationality'
    ]) {
      expect(classifyConfirmedProfileField(field({ label, type: 'text' }))).toBeNull();
    }
    expect(classifyConfirmedProfileField(field({ type: 'email', label: 'Are you legally authorized to work?' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ type: 'email', label: 'Are you eligible to work in the United States?' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ type: 'file', name: 'resume' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ tagName: 'select', name: 'city' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ name: 'workAuthorization', autocomplete: 'off' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'LinkedIn profile URL', type: 'url' }))).toBe('linkedinUrl');
    expect(classifyConfirmedProfileField(field({ label: 'GitHub profile', type: 'url' }))).toBe('githubUrl');
    expect(classifyConfirmedProfileField(field({ label: 'Portfolio website', type: 'url' }))).toBe('portfolioUrl');
    expect(classifyConfirmedProfileField(field({ label: 'Who is your current or previous employer?' }))).toBe('employer');
    expect(classifyConfirmedProfileField(field({ label: 'What is your current or previous job title?' }))).toBe('jobTitle');
    expect(classifyConfirmedProfileField(field({ label: 'Employer name' }))).toBeNull();
  });

  it('uses accessible descriptions and ATS metadata to identify profile controls', () => {
    const assistance = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8') +
      readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    const fieldSelectors = readFileSync(new URL('./browser-assistance-field-selectors.ts', import.meta.url), 'utf8');
    expect(assistance).toContain("control.getAttribute('aria-describedby')");
    expect(assistance).toContain("control.getAttribute('title')");
    expect(assistance).toContain("control.getAttribute('data-test')");
    expect(assistance).toContain("control.getAttribute('data-qa')");
    expect(assistance).toContain("control.getAttribute('data-field-id')");
    expect(assistance).toContain("control.getAttribute('aria-description')");
    expect(assistance).toContain("requiredIndicator");
    expect(fieldSelectors).toContain("host.endsWith('.lever.co')");
    expect(fieldSelectors).toContain(".iCIMS_JobAppFormFieldLabel");
    expect(assistance).toContain(".application-field__description");
    expect(classifyConfirmedProfileField(field({ type: 'email', label: 'Email', title: 'Work authorization question' }))).toBeNull();
  });

  it('only reports profile autofill when the live employer field retains a valid value', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const widgets = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    const autofill = source;
    expect(autofill).toContain("profileField === 'country' && !isConfirmedCurrentResidenceCountry(profileControl) && !isConfirmedPhoneCountryControl(profileControl)");
    expect(autofill).toContain("let retainedValue = ''");
    expect(autofill).toContain('if (!retainedValue || !readbackMatchesSource)');
    expect(autofill).toContain('if (!validity.valid)');
    expect(widgets).toContain("input.getAttribute('aria-invalid') === 'true'");
  });

  it('ignores hidden duplicate controls when resolving profile fields', () => {
    const expected = { tagName: 'select', type: 'select', label: 'Please select the country where you currently reside.' };
    expect(resolveConfirmedProfileControlIndex(expected, [
      { ...expected, visible: false },
      { ...expected, visible: true }
    ])).toBe(1);
    expect(resolveConfirmedProfileControlIndex(expected, [
      { ...expected, visible: false },
      { ...expected, visible: false }
    ])).toBeNull();
  });

  it('only reads a fallback label from a single-control field wrapper', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const autofill = source.slice(source.indexOf('export async function autofillConfirmedProfileForSession'));
    expect(autofill).toContain('containerControls.length === 1');
    expect(autofill).not.toContain('[class*="question"]');
    expect(autofill).not.toContain('control.closest(\'fieldset, [role="group"]\')?.querySelector(\'legend\')');
  });

  it('matches refreshed profile controls by stable identity rather than stale position', () => {
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'tel', name: 'phone', label: 'Phone' },
      { tagName: 'input', type: 'tel', name: 'phone', label: 'Phone' }
    )).toBe(true);
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'tel', name: 'phone' },
      { tagName: 'input', type: 'text', name: 'phone' }
    )).toBe(false);
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'tel', id: 'phone-input' },
      { tagName: 'input', type: 'tel', id: 'other-input' }
    )).toBe(false);
  });

  it('refreshes profile field labels from live aria-label and placeholder attributes', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const resolver = source.slice(
      source.indexOf('const currentControls = await session.page.locator(selector).evaluateAll'),
      source.indexOf('const controlIndex = resolveConfirmedProfileControlIndex')
    );
    expect(resolver).toContain("ariaLabel: currentControl.getAttribute('aria-label')");
    expect(resolver).toContain("placeholder: currentControl.getAttribute('placeholder')");
  });

  it('matches profile controls exposed only through accessible labels', () => {
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'text', ariaLabel: 'Phone' },
      { tagName: 'input', type: 'text', ariaLabel: 'Phone' }
    )).toBe(true);
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'text', placeholder: 'Phone number' },
      { tagName: 'input', type: 'text', placeholder: 'Phone number' }
    )).toBe(true);
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'text', dataQa: 'profile-phone', ariaLabel: 'Phone' },
      { tagName: 'input', type: 'text', dataQa: 'profile-phone', ariaLabel: 'Phone' }
    )).toBe(true);
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'text', dataFieldId: 'candidate-email', ariaLabel: 'Email' },
      { tagName: 'input', type: 'text', dataFieldId: 'candidate-email', ariaLabel: 'Email' }
    )).toBe(true);
    expect(matchesConfirmedProfileControl(
      { tagName: 'input', type: 'text', ariaLabelledBy: 'phone-label', ariaLabel: 'Phone' },
      { tagName: 'input', type: 'text', ariaLabelledBy: 'phone-label', ariaLabel: 'Phone' }
    )).toBe(true);
    expect(resolveConfirmedProfileControlIndex(
      { tagName: 'input', type: 'text', dataQa: 'candidate-email' },
      [
        { tagName: 'input', type: 'text', dataQa: 'candidate-name' },
        { tagName: 'input', type: 'text', dataQa: 'candidate-email' }
      ]
    )).toBe(1);
  });

  it('resolves a unique profile field when ATS data attributes are shared by every field', () => {
    const shared = { tagName: 'input', type: 'text', dataAutomationId: 'formField', dataTestId: 'field' };
    expect(resolveConfirmedProfileControlIndex(
      { ...shared, ariaLabel: 'Phone' },
      [
        { ...shared, ariaLabel: 'Location (City)' },
        { ...shared, ariaLabel: 'Phone' },
        { ...shared, ariaLabel: 'Email' }
      ]
    )).toBe(1);
  });

  it('prefers a unique field name over a non-unique wrapper identifier', () => {
    expect(resolveConfirmedProfileControlIndex(
      { tagName: 'input', type: 'tel', name: 'phone', dataAutomationId: 'formField' },
      [
        { tagName: 'input', type: 'tel', name: 'mobile', dataAutomationId: 'formField' },
        { tagName: 'input', type: 'tel', name: 'phone', dataAutomationId: 'formField' }
      ]
    )).toBe(1);
  });

  it('derives only values explicitly present in the confirmed profile', () => {
    const profile = {
      fullName: 'Morgan Lee',
      email: 'morgan.lee@example.com',
      phone: '(612) 555-0133',
      location: 'Minneapolis, MN 55401',
      city: 'St. Paul',
      state: 'MN',
      postalCode: '55101',
      country: 'United States',
      applicationSource: 'LinkedIn',
      summary: '',
      skills: '',
      experience: '',
      education: '',
      certifications: ''
    };
    expect(confirmedProfileFieldValue('firstName', profile)).toBe('Morgan');
    expect(confirmedProfileFieldValue('middleName', profile)).toBe('');
    expect(confirmedProfileFieldValue('middleInitial', profile)).toBe('');
    expect(confirmedProfileFieldValue('lastName', profile)).toBe('Lee');
    const profileWithMiddleName = { ...profile, fullName: 'Morgan Taylor Lee Jr.' };
    expect(confirmedProfileFieldValue('firstName', profileWithMiddleName)).toBe('Morgan');
    expect(confirmedProfileFieldValue('middleName', profileWithMiddleName)).toBe('Taylor');
    expect(confirmedProfileFieldValue('middleInitial', profileWithMiddleName)).toBe('T');
    expect(confirmedProfileFieldValue('lastName', profileWithMiddleName)).toBe('Lee');
    const independentlyConfirmedNameParts = {
      ...profile,
      fullName: 'Alex Smith',
      firstName: 'Alex',
      middleName: '',
      middleInitial: '',
      lastName: 'Smith',
      nameSuffix: ''
    };
    expect(confirmedProfileFieldValue('firstName', independentlyConfirmedNameParts)).toBe('Alex');
    expect(confirmedProfileFieldValue('lastName', independentlyConfirmedNameParts)).toBe('Smith');
    const confirmedMiddleInitial = {
      ...profile,
      fullName: 'Morgan Taylor Lee',
      firstName: 'Morgan',
      middleName: 'Taylor',
      middleInitial: 'T',
      lastName: 'Lee',
      nameSuffix: ''
    };
    expect(confirmedProfileFieldValue('middleName', confirmedMiddleInitial)).toBe('Taylor');
    expect(confirmedProfileFieldValue('middleInitial', confirmedMiddleInitial)).toBe('T');
    const staleNameParts = { ...independentlyConfirmedNameParts, fullName: 'Jordan Lee' };
    expect(confirmedProfileFieldValue('firstName', staleNameParts)).toBe('Jordan');
    expect(confirmedProfileFieldValue('lastName', staleNameParts)).toBe('Lee');
    const profileWithHonorific = { ...profile, fullName: 'Dr. Morgan Taylor Lee, PhD' };
    expect(confirmedProfileFieldValue('firstName', profileWithHonorific)).toBe('Morgan');
    expect(confirmedProfileFieldValue('middleName', profileWithHonorific)).toBe('Taylor');
    expect(confirmedProfileFieldValue('lastName', profileWithHonorific)).toBe('Lee');
    const ambiguousCompoundName = { ...profile, fullName: 'Mary Ann Marie Smith' };
    expect(confirmedProfileFieldValue('firstName', ambiguousCompoundName)).toBe('');
    expect(confirmedProfileFieldValue('middleName', ambiguousCompoundName)).toBe('');
    expect(confirmedProfileFieldValue('middleInitial', ambiguousCompoundName)).toBe('');
    expect(confirmedProfileFieldValue('lastName', ambiguousCompoundName)).toBe('');
    const ambiguousNameWithTitles = { ...profile, fullName: 'Dr. Mary Ann Marie Smith, PhD' };
    expect(confirmedProfileFieldValue('firstName', ambiguousNameWithTitles)).toBe('');
    expect(confirmedProfileFieldValue('lastName', ambiguousNameWithTitles)).toBe('');
    expect(confirmedProfileFieldValue('city', profile)).toBe('St. Paul');
    expect(confirmedProfileFieldValue('location', { ...profile, location: '' })).toBe('St. Paul, MN, 55101');
    expect(confirmedProfileFieldValue('cityState', profile)).toBe('St. Paul, MN');
    expect(confirmedProfileFieldValue('state', profile)).toBe('MN');
    expect(confirmedProfileFieldValue('postalCode', profile)).toBe('55101');
    expect(confirmedProfileFieldValue('country', profile)).toBe('United States');
    expect(confirmedProfileFieldValue('phoneCountry', profile)).toBe('');
    const profileWithPhoneCountry = { ...profile, phoneCountry: 'United Kingdom' };
    expect(confirmedProfileFieldValue('country', profileWithPhoneCountry)).toBe('United States');
    expect(confirmedProfileFieldValue('phoneCountry', profileWithPhoneCountry)).toBe('United Kingdom');
    const profileWithWorkHistory = {
      ...profile,
      experience: 'Retail Associate — Target — 2022 - 2024\n• Assisted customers and processed purchases'
    };
    expect(confirmedProfileFieldValue('employer', profileWithWorkHistory)).toBe('Target');
    expect(confirmedProfileFieldValue('jobTitle', profileWithWorkHistory)).toBe('Retail Associate');
    expect(confirmedProfileFieldValue('employer', profile)).toBe('');
    expect(confirmedProfileFieldValue('jobTitle', profile)).toBe('');
    const profileWithTitleOnly = {
      ...profile,
      experience: 'Retail Associate\n• Assisted customers and processed purchases'
    };
    expect(confirmedProfileFieldValue('jobTitle', profileWithTitleOnly)).toBe('Retail Associate');
    expect(confirmedProfileFieldValue('employer', profileWithTitleOnly)).toBe('');
    expect(confirmedProfileFieldValue('applicationSource', profile)).toBe('LinkedIn');
    expect(confirmedProfileFieldValue('linkedinUrl', { ...profile, linkedinUrl: 'https://linkedin.com/in/morgan' })).toBe('https://linkedin.com/in/morgan');
    expect(confirmedProfileFieldValue('githubUrl', { ...profile, githubUrl: 'https://github.com/morgan' })).toBe('https://github.com/morgan');
    expect(confirmedProfileFieldValue('portfolioUrl', { ...profile, portfolioUrl: 'https://morgan.dev' })).toBe('https://morgan.dev');
  });

  it('matches structured experience and education records and profile-backed free-text fields', () => {
    const profile = {
      fullName: 'Morgan Lee',
      email: 'morgan.lee@example.com',
      phone: '(612) 555-0133',
      location: 'Minneapolis, MN',
      summary: 'Customer-focused professional with experience supporting technical teams.',
      skills: 'TypeScript\nPython\nLinux',
      experience: [
        'Retail Associate — Target — 2022 - 2024',
        '• Assisted customers and resolved order issues',
        'Software Engineer — Acme — 2019 - 2021',
        '• Built internal APIs and automated reports'
      ].join('\n'),
      education: [
        'Bachelor of Science in Computer Science, University of Minnesota, 2020',
        'Associate of Arts, Normandale Community College, 2018'
      ].join('\n'),
      certifications: 'AWS Certified Developer\nCompTIA Security+',
      projects: 'Built a local inventory application.',
      volunteerExperience: '',
      awards: '',
      languages: ''
    };
    const recentEmployer = field({ name: 'employment_0_company', label: 'Employer' });
    const previousEmployer = field({ name: 'employment_1_company', label: 'Employer' });
    const recentTitle = field({ name: 'employment_0_job_title', label: 'Job title' });
    const previousTitle = field({ name: 'employment_1_job_title', label: 'Job title' });
    const employmentControls = [recentEmployer, previousEmployer, recentTitle, previousTitle];

    expect(classifyConfirmedProfileField(recentEmployer)).toBe('employer');
    expect(classifyConfirmedProfileField(recentTitle)).toBe('jobTitle');
    expect(confirmedProfileFieldValueForControl('employer', recentEmployer, profile, employmentControls)).toBe('Target');
    expect(confirmedProfileFieldValueForControl('employer', previousEmployer, profile, employmentControls)).toBe('Acme');
    expect(confirmedProfileFieldValueForControl('jobTitle', recentTitle, profile, employmentControls)).toBe('Retail Associate');
    expect(confirmedProfileFieldValueForControl('jobTitle', previousTitle, profile, employmentControls)).toBe('Software Engineer');

    const firstSchool = field({ name: 'education_0_institution', label: 'School or institution' });
    const secondSchool = field({ name: 'education_1_institution', label: 'School or institution' });
    const schoolControls = [firstSchool, secondSchool];
    expect(classifyConfirmedProfileField(firstSchool)).toBe('educationInstitution');
    expect(confirmedProfileFieldValueForControl('educationInstitution', firstSchool, profile, schoolControls)).toBe('University of Minnesota');
    expect(confirmedProfileFieldValueForControl('educationInstitution', secondSchool, profile, schoolControls)).toBe('Normandale Community College');
    expect(confirmedProfileFieldValueForControl('educationDegree', field({ name: 'education_0_degree', label: 'Degree' }), profile)).toBe('Bachelor of Science in Computer Science');
    expect(confirmedProfileFieldValueForControl('educationField', field({ label: 'Major or field of study' }), profile)).toBe('Computer Science');
    expect(confirmedProfileFieldValueForControl('educationGraduationDate', field({ label: 'Graduation year' }), profile)).toBe('2020');

    expect(classifyConfirmedProfileField(field({ tagName: 'textarea', label: 'Please describe your relevant work experience' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ tagName: 'textarea', label: 'Describe your educational background' }))).toBe('educationSummary');
    expect(classifyConfirmedProfileField(field({ tagName: 'textarea', label: 'List the skills and technologies you use' }))).toBe('skillsSummary');
    expect(classifyConfirmedProfileField(field({ tagName: 'textarea', label: 'List your certifications and licenses' }))).toBe('certificationsSummary');
    expect(confirmedProfileFieldValue('skillsSummary', profile)).toBe('TypeScript\nPython\nLinux');
    expect(confirmedProfileFieldValue('certificationsSummary', profile)).toBe('AWS Certified Developer\nCompTIA Security+');
    const skillRows = [
      field({ name: 'skill_0', label: 'Skill' }),
      field({ name: 'skill_1', label: 'Skill' }),
      field({ name: 'skill_2', label: 'Skill' })
    ];
    expect(confirmedProfileFieldValueForControl('skillsSummary', requireTestValue(skillRows[0]), profile, skillRows)).toBe('TypeScript');
    expect(confirmedProfileFieldValueForControl('skillsSummary', requireTestValue(skillRows[1]), profile, skillRows)).toBe('Python');
    expect(confirmedProfileFieldValueForControl('skillsSummary', requireTestValue(skillRows[2]), profile, skillRows)).toBe('Linux');
    expect(confirmedProfileFieldValueForControl('skillsSummary', field({ name: 'skill_1', label: 'Skills' }), profile)).toBe('Python');
    expect(confirmedProfileFieldValueForControl('certificationsSummary', field({ name: 'certification_1', label: 'Certifications' }), profile)).toBe('CompTIA Security+');
    expect(confirmedProfileFieldValueForControl('skillsSummary', field({ label: 'Skills' }), profile)).toBe('TypeScript, Python, Linux');
    const certificationRows = [
      field({ name: 'certification_0', label: 'Certification' }),
      field({ name: 'certification_1', label: 'Certification' })
    ];
    expect(confirmedProfileFieldValueForControl('certificationsSummary', requireTestValue(certificationRows[0]), profile, certificationRows)).toBe('AWS Certified Developer');
    expect(confirmedProfileFieldValueForControl('certificationsSummary', requireTestValue(certificationRows[1]), profile, certificationRows)).toBe('CompTIA Security+');
    expect(classifyConfirmedProfileField(field({ label: 'What is your highest education level?' }))).toBe('educationDegree');
    expect(classifyConfirmedProfileField(field({ label: 'What strengths do you bring?', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'What technical capabilities do you have?', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'What capabilities have you developed?', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Tell us about your previous roles and responsibilities', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Describe your community service experience', tagName: 'textarea' }))).toBe('volunteerSummary');
    expect(classifyConfirmedProfileField(field({ label: 'List your honors and recognition', tagName: 'textarea' }))).toBe('awardsSummary');
    expect(classifyConfirmedProfileField(field({ label: 'Which school did you attend for your work authorization?', tagName: 'input' }))).toBeNull();
    expect(confirmedProfileFieldValue('profileSummary', profile)).toContain('Customer-focused professional');
    expect(classifyConfirmedProfileField(field({ label: 'Degree name' }))).toBe('educationDegree');
    expect(classifyConfirmedProfileField(field({ label: 'Tell us about your experience', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Tell us about yourself', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Give a brief introduction of yourself', tagName: 'textarea' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'List any professional license you hold', tagName: 'textarea' }))).toBe('certificationsSummary');
    expect(classifyConfirmedProfileField(field({ label: 'Which school did you attend?' }))).toBe('educationInstitution');
    expect(classifyConfirmedProfileField(field({ label: 'Have you attended college?' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'Have you graduated?' }))).toBeNull();
    expect(classifyConfirmedProfileField(field({ label: 'When did you graduate?' }))).toBe('educationGraduationDate');
    expect(classifyConfirmedProfileField(field({ label: 'Where did you study?' }))).toBe('educationInstitution');
    expect(classifyConfirmedProfileField(field({ label: 'What did you study?' }))).toBe('educationField');
    expect(classifyConfirmedProfileField(field({ label: 'Graduation year' }))).toBe('educationGraduationDate');
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'Bachelor of Science in Computer Science', "Bachelor's Degree", 'bachelor')).toBe(true);
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'Master of Science', "Bachelor's Degree", 'bachelor')).toBe(false);
    const reversedEducation = {
      ...profile,
      education: 'Associate of Arts, Normandale Community College, 2018\nBachelor of Science in Computer Science, University of Minnesota, 2020'
    };
    expect(confirmedProfileFieldValueForControl(
      'educationDegree',
      field({ label: 'What is your highest education level?' }),
      reversedEducation
    )).toBe('Bachelor of Science in Computer Science');
    expect(confirmedProfileOptionMatches('skillsSummary', 'JavaScript', 'JS', 'js')).toBe(true);
    expect(confirmedProfileOptionMatches('skillsSummary', 'AWS', 'Amazon Web Services', 'aws')).toBe(true);
    expect(confirmedProfileOptionMatches('certificationsSummary', 'AWS', 'Amazon Web Services', 'amazon-web-services')).toBe(false);
    expect(confirmedProfileOptionMatches('certificationsSummary', 'AWS', 'AWS', 'aws')).toBe(true);
  });

  it('does not infer motivation, eligibility, or sensitive demographic answers from resume content', () => {
    for (const label of [
      'Why do you want to work here?',
      'Are you authorized to work in this country?',
      'Will you require visa sponsorship?',
      'Gender identity',
      'Veteran status',
      'Preferred salary'
    ]) {
      expect(classifyConfirmedProfileField(field({ label, tagName: 'textarea' }))).toBeNull();
    }
  });
});


describe('Greenhouse application schema shadow source', () => {
  it('parses only bounded field metadata and option labels from the public job-board schema', () => {
    const schema = parseGreenhouseJobBoardSchema({
      questions: [{
        label: 'Please select your country of residence.',
        required: true,
        fields: [{
          name: 'question_12345',
          type: 'multi_value_single_select',
          values: [{ label: 'United States', value: 'US' }, { label: 'Canada', value: 'CA' }]
        }]
      }],
      location_questions: [{
        label: 'Location',
        required: true,
        fields: [{ name: 'location', type: 'input_text', values: [] }]
      }]
    });
    expect(schema).toEqual({
      fields: [
        {
          name: 'question_12345',
          label: 'Please select your country of residence.',
          type: 'multi_value_single_select',
          required: true,
          options: ['United States', 'Canada']
        },
        {
          name: 'location',
          label: 'Location',
          type: 'input_text',
          required: true,
          options: []
        }
      ],
      questionCount: 1,
      locationQuestionCount: 1,
      complianceQuestionCount: 0,
      demographicQuestionCount: 0
    });
  });

  it('rejects malformed schema payloads and bounds entries and option counts', () => {
    expect(parseGreenhouseJobBoardSchema(null)).toBeNull();
    expect(parseGreenhouseJobBoardSchema({ questions: 'invalid' })).toBeNull();
    const schema = parseGreenhouseJobBoardSchema({
      questions: Array.from({ length: 250 }, (_, index) => ({
        label: 'Question ' + index,
        required: false,
        fields: [{ name: 'field_' + index, type: 'input_text' }]
      }))
    });
    expect(schema?.questionCount).toBe(200);
    expect(schema?.fields).toHaveLength(200);
  });



  it('parses compliance and demographic question blocks without merging their counts', () => {
    const schema = parseGreenhouseJobBoardSchema({
      compliance: {
        questions: [{
          label: 'Compliance statement',
          required: true,
          fields: [{ name: 'compliance_question_1', type: 'multi_value_single_select', values: [{ label: 'Agree' }] }]
        }]
      },
      demographic_questions: [{
        label: 'Voluntary demographic question',
        required: false,
        fields: [{ name: 'demographic_question_1', type: 'multi_value_single_select', values: [{ label: 'Prefer not to say' }] }]
      }]
    });
    expect(schema).toMatchObject({
      questionCount: 0,
      locationQuestionCount: 0,
      complianceQuestionCount: 1,
      demographicQuestionCount: 1,
      fields: [
        { name: 'compliance_question_1', required: true, options: ['Agree'] },
        { name: 'demographic_question_1', required: false, options: ['Prefer not to say'] }
      ]
    });
  });

  it('resolves embedded and direct Greenhouse job application URLs with strict host and identifier checks', () => {
    expect(resolveGreenhouseBoardJobIdentifiers('https://boards.greenhouse.io/acme/jobs/12345?gh_src=test'))
      .toEqual({ boardToken: 'acme', jobId: '12345' });
    expect(resolveGreenhouseBoardJobIdentifiers('https://job-boards.greenhouse.io/embed/job_app?for=acme&token=12345'))
      .toEqual({ boardToken: 'acme', jobId: '12345' });
    expect(resolveGreenhouseBoardJobIdentifiers('https://boards.greenhouse.io/acme/jobs/12abc')).toBeNull();
    expect(resolveGreenhouseBoardJobIdentifiers('https://boards.greenhouse.io.attacker.example/acme/jobs/123')).toBeNull();
    expect(resolveGreenhouseBoardJobIdentifiers('https://boards.greenhouse.io:8443/acme/jobs/123')).toBeNull();
    expect(resolveGreenhouseBoardJobIdentifiers('https://boards.greenhouse.io/acme/jobs/123/extra')).toBeNull();
  });

  it('fetches only the exact public Greenhouse Job Board API with validated board and job identifiers', () => {
    const source = readFileSync(new URL('./browser-assistance-greenhouse.ts', import.meta.url), 'utf8');
    expect(source).toContain('https://boards-api.greenhouse.io/v1/boards/');
    expect(source).toContain("['job-boards.greenhouse.io', 'boards.greenhouse.io']");
    expect(source).toContain("redirect: 'error'");
    expect(source).toContain("AbortSignal.timeout(4000)");
    expect(source).toContain("const maximumBytes = 1_000_000");
    expect(source).toContain("const reader = response.body?.getReader()");
    expect(source).toContain("if (provider !== 'greenhouse') return null;");
  });
});

describe('user-controlled application question review', () => {
  it('keeps identically named choice groups on separate forms independent', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'radio', formId: 'form-a', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', optionLabel: 'Remote', label: 'Remote', labels: ['Remote'], required: true },
      { tagName: 'input', type: 'radio', formId: 'form-a', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', optionLabel: 'On-site', label: 'On-site', labels: ['On-site'], required: true },
      { tagName: 'input', type: 'radio', formId: 'form-b', name: 'work_mode', groupName: 'work_mode', groupLabel: 'Work mode', optionLabel: 'Hybrid', label: 'Hybrid', labels: ['Hybrid'], required: true }
    ]);

    expect(questions).toHaveLength(2);
    expect(questions.map((question) => question.options)).toEqual([['Remote', 'On-site'], ['Hybrid']]);
  });

  it('keeps identically named groups separate across steps, sections, frames and repeater items', () => {
    const base = {
      tagName: 'input',
      type: 'radio',
      formId: 'application',
      frameUrl: 'https://jobs.example/apply',
      stepLabel: 'Experience',
      sectionLabel: 'Employment history',
      repeaterId: 'employment-history',
      groupName: 'current_role',
      groupLabel: 'Is this your current role?',
      required: true
    };
    const controls = [
      { ...base, id: 'employment-1-yes', name: 'current_role', repeaterItemId: 'employment-1', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'employment-1-no', name: 'current_role', repeaterItemId: 'employment-1', optionLabel: 'No', labels: ['No'] },
      { ...base, id: 'employment-2-yes', name: 'current_role', repeaterItemId: 'employment-2', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'employment-2-no', name: 'current_role', repeaterItemId: 'employment-2', optionLabel: 'No', labels: ['No'] },
      { ...base, id: 'education-yes', name: 'current_role', stepLabel: 'Education', sectionLabel: 'Education history', repeaterId: 'education-history', repeaterItemId: 'education-1', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'education-no', name: 'current_role', stepLabel: 'Education', sectionLabel: 'Education history', repeaterId: 'education-history', repeaterItemId: 'education-1', optionLabel: 'No', labels: ['No'] },
      { ...base, id: 'frame-yes', name: 'current_role', frameUrl: 'https://jobs.example/embedded-form', repeaterItemId: 'frame-1', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'frame-no', name: 'current_role', frameUrl: 'https://jobs.example/embedded-form', repeaterItemId: 'frame-1', optionLabel: 'No', labels: ['No'] },
      { ...base, id: 'section-yes', name: 'current_role', sectionLabel: 'Volunteer history', repeaterItemId: 'section-1', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'section-no', name: 'current_role', sectionLabel: 'Volunteer history', repeaterItemId: 'section-1', optionLabel: 'No', labels: ['No'] }
    ];
    const questions = buildBrowserApplicationQuestions(controls);

    expect(questions).toHaveLength(5);
    expect(questions.every((question) => question.options.length === 2)).toBe(true);
    expect(new Set(questions.map((question) => question.id)).size).toBe(5);
  });

  it('keeps unkeyed repeated groups separate within a stable step scope', () => {
    const base = {
      tagName: 'input',
      type: 'radio',
      formId: 'application',
      frameUrl: 'https://jobs.example/apply',
      stepLabel: 'Experience',
      stepId: 'experience-step',
      sectionLabel: 'Employment history',
      repeaterId: 'employment-history',
      repeaterItemStable: false,
      groupName: 'current_role',
      groupLabel: 'Is this your current role?',
      required: true
    };
    const questions = buildBrowserApplicationQuestions([
      { ...base, id: 'item-0-yes', name: 'current_role', repeaterItemId: 'unkeyed-item-0', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'item-0-no', name: 'current_role', repeaterItemId: 'unkeyed-item-0', optionLabel: 'No', labels: ['No'] },
      { ...base, id: 'item-1-yes', name: 'current_role', repeaterItemId: 'unkeyed-item-1', optionLabel: 'Yes', labels: ['Yes'] },
      { ...base, id: 'item-1-no', name: 'current_role', repeaterItemId: 'unkeyed-item-1', optionLabel: 'No', labels: ['No'] }
    ]);

    expect(questions).toHaveLength(2);
    expect(new Set(questions.map((question) => question.id)).size).toBe(2);
  });

  it('scans more than forty required questions without truncating the question list', () => {
    const controls = Array.from({ length: 45 }, (_, index) => ({
      tagName: 'input',
      type: 'text',
      name: 'screening_question_' + index,
      id: 'screening-question-' + index,
      label: 'Describe your response to application question ' + index,
      labels: ['Describe your response to application question ' + index],
      required: true,
      answered: false
    }));
    expect(buildBrowserApplicationQuestions(controls)).toHaveLength(45);
  });

  it('preserves choice lists beyond thirty entries and marks option-cap truncation', () => {
    const choices = Array.from({ length: 45 }, (_, index) => 'Choice ' + index);
    const question = buildBrowserApplicationQuestions([{
      tagName: 'select',
      type: 'select',
      name: 'choice',
      id: 'choice',
      label: 'Which choice applies?',
      labels: [],
      choices,
      required: true,
      answered: false
    }])[0];
    expect(question?.options).toHaveLength(45);
    expect(question?.optionsComplete).toBeUndefined();

    const oversized = buildBrowserApplicationQuestions([{
      tagName: 'select',
      type: 'select',
      name: 'oversized_choice',
      id: 'oversized-choice',
      label: 'Which oversized choice applies?',
      labels: [],
      choices: Array.from({ length: 1001 }, (_, index) => 'Choice ' + index),
      required: true,
      answered: false
    }])[0];
    expect(oversized?.options).toHaveLength(1000);
    expect(oversized?.optionsComplete).toBe(false);
  });

  it('marks duplicate labels with conflicting values as ambiguous', () => {
    const question = buildBrowserApplicationQuestions([{
      tagName: 'select',
      type: 'select',
      name: 'department',
      id: 'department',
      label: 'Which department applies?',
      labels: [],
      choices: ['Georgia', 'Georgia'],
      choiceValues: ['GE', 'US-GA'],
      required: true,
      answered: false
    }])[0];
    expect(question?.optionsAmbiguous).toBe(true);
  });

  it('re-identifies choice groups containing more than forty controls', () => {
    const expected = Array.from({ length: 45 }, (_, index) => ({
      id: 'choice-' + index,
      name: 'skills',
      testId: '',
      automationId: '',
      tagName: 'input',
      type: 'checkbox',
      role: '',
      label: 'Skill ' + index,
      optionLabel: 'Skill ' + index,
      optionValue: 'skill-' + index
    }));
    const live = expected.map((control, index) => ({ ...control, index }));
    expect(resolveBrowserQuestionControlIndices(expected, live)).toHaveLength(45);
  });

  it('captures prompt labels and choices without capturing existing answers', () => {
    const questions = buildBrowserApplicationQuestions([
      {
        tagName: 'input', type: 'radio', name: 'work_authorization', id: 'auth-yes',
        label: 'Yes', labels: ['Yes'], groupLabel: 'Are you legally authorized to work in the United States?',
        groupName: 'work_authorization', optionLabel: 'Yes', required: true
      },
      {
        tagName: 'input', type: 'radio', name: 'work_authorization', id: 'auth-no',
        label: 'No', labels: ['No'], groupLabel: 'Are you legally authorized to work in the United States?',
        groupName: 'work_authorization', optionLabel: 'No', required: true
      },
      {
        tagName: 'textarea', type: 'textarea', name: 'additional_information', id: 'additional-information',
        label: 'Why are you interested in this role?', labels: ['Why are you interested in this role?'],
        required: false
      }
    ]);

    expect(questions.map((question) => ({
      prompt: question.prompt,
      kind: question.kind,
      required: question.required,
      options: question.options,
      controlIndexes: question.controlIndexes,
      controlOptionLabels: question.controlOptionLabels,
      answered: question.answered
    }))).toEqual([
      {
        prompt: 'Are you legally authorized to work in the United States?',
        kind: 'single-choice',
        required: true,
        options: ['Yes', 'No'],
        controlIndexes: [0, 1],
        controlOptionLabels: ['Yes', 'No'],
        answered: false
      },
      {
        prompt: 'Why are you interested in this role?',
        kind: 'long-text',
        required: false,
        options: [],
        controlIndexes: [2],
        controlOptionLabels: [''],
        answered: false
      }
    ]);
    expect(requireTestValue(questions[0]).controlIdentities).toMatchObject([
      { id: 'auth-yes', name: 'work_authorization', tagName: 'input', type: 'radio', label: 'Yes' },
      { id: 'auth-no', name: 'work_authorization', tagName: 'input', type: 'radio', label: 'No' }
    ]);
    expect(requireTestValue(questions[1]).controlIdentities).toMatchObject([
      { id: 'additional-information', name: 'additional_information', tagName: 'textarea', type: 'textarea' }
    ]);
    expect(requireTestValue(questions[0]).profileKey).toBe(requireTestValue(getReusableApplicationQuestionKey('Are you legally authorized to work in the United States?')));
    expect(questions.every((question) =>
      question.structuralKey.length > 0 && question.semanticKey.length > 0 &&
      question.answerFormat.length > 0 && question.identityTrust === 'stable' &&
      question.structuralIdentityTrust === 'stable'
    )).toBe(true);
    expect(requireTestValue(questions[0]).id).toMatch(/^question-[a-f0-9]{20}-1$/);
    expect(requireTestValue(questions[1]).id).toMatch(/^question-[a-f0-9]{20}-2$/);
    expect(requireTestValue(questions[0]).controlIndexes).toEqual([0, 1]);
    expect(JSON.stringify(questions)).not.toMatch(/Morgan|selected|answer value/i);
  });

  it('uses accessible descriptions and ATS metadata for unlabeled screening questions', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'textarea',
      type: 'textarea',
      title: 'Describe your relevant experience',
      dataTestId: 'candidate-experience',
      required: true,
      labels: [],
      answered: false
    }]);
    expect(questions[0]?.prompt).toBe('Describe your relevant experience');

    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const scan = source.slice(source.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    expect(scan).toContain("control.getAttribute('aria-describedby')");
    expect(scan).toContain("control.getAttribute('title')");
    expect(scan).toContain("control.getAttribute('data-test')");
  });

  it('re-identifies saved-answer controls after DOM reordering and rejects ambiguous matches', () => {
    const expected = [
      { id: 'auth-yes', name: 'work_authorization', testId: '', automationId: '', tagName: 'input', type: 'radio', role: '', label: 'Yes', optionLabel: 'Yes', optionValue: 'yes' },
      { id: 'auth-no', name: 'work_authorization', testId: '', automationId: '', tagName: 'input', type: 'radio', role: '', label: 'No', optionLabel: 'No', optionValue: 'no' }
    ];
    const live = [
      { ...requireTestValue(expected[1]), index: 0 },
      { ...requireTestValue(expected[0]), index: 1 }
    ];
    expect(resolveBrowserQuestionControlIndices(expected, live)).toEqual([1, 0]);
    expect(resolveBrowserQuestionControlIndices(expected, [
      { ...requireTestValue(expected[0]), id: 'duplicate', index: 0 },
      { ...requireTestValue(expected[0]), id: 'duplicate', index: 1 },
      { ...requireTestValue(expected[1]), index: 2 }
    ])).toBeNull();
  });

  it('matches saved controls when accessible descriptions differ between scans', () => {
    const expected = [{
      id: 'experience-detail',
      name: 'experience_detail',
      testId: '',
      automationId: '',
      tagName: 'textarea',
      type: 'textarea',
      role: '',
      label: 'Describe your relevant experience',
      optionLabel: '',
      optionValue: ''
    }];
    const live = [{
      ...requireTestValue(expected[0]),
      label: 'Describe your relevant experience Include relevant examples and details',
      index: 7
    }];
    expect(resolveBrowserQuestionControlIndices(expected, live)).toEqual([7]);
  });

  it('matches choice options by stable identity and option value, not group-label noise', () => {
    const expected = [
      { id: 'remote-yes', name: 'remote_work', testId: '', automationId: '', tagName: 'input', type: 'checkbox', role: '', label: 'Do you plan to work remotely? Yes', optionLabel: 'Yes', optionValue: 'yes' },
      { id: 'remote-no', name: 'remote_work', testId: '', automationId: '', tagName: 'input', type: 'checkbox', role: '', label: 'Do you plan to work remotely? No', optionLabel: 'No', optionValue: 'no' }
    ];
    const live = [
      { ...requireTestValue(expected[1]), label: 'If this role offers remote work, choose No', index: 4 },
      { ...requireTestValue(expected[0]), label: 'If this role offers remote work, choose Yes', index: 9 }
    ];
    expect(resolveBrowserQuestionControlIndices(expected, live)).toEqual([9, 4]);
  });

  it('re-identifies questions using provider-specific data attributes and accessible references', () => {
    const expected = [{
      id: '',
      name: '',
      testId: '',
      automationId: '',
      dataTest: 'application-question-email',
      dataQa: 'candidate-email',
      fieldId: 'applicant-email',
      labelledBy: 'email-label',
      tagName: 'input',
      type: 'text',
      role: '',
      label: 'Email address',
      optionLabel: '',
      optionValue: ''
    }];
    const live = [
      { ...requireTestValue(expected[0]), dataQa: 'candidate-name', index: 0 },
      { ...requireTestValue(expected[0]), index: 1 }
    ];
    expect(resolveBrowserQuestionControlIndices(expected, live)).toEqual([1]);
  });

  it('keeps identical unlabeled employer questions separate when their field identities differ', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', name: 'additional_info_1', id: 'additional-info-1', label: 'Unlabeled required field', labels: ['Unlabeled required field'], required: true },
      { tagName: 'input', type: 'text', name: 'additional_info_2', id: 'additional-info-2', label: 'Unlabeled required field', labels: ['Unlabeled required field'], required: true }
    ]);
    expect(questions).toHaveLength(2);
    expect(requireTestValue(questions[0]).prompt).toBe('Unlabeled required field');
    expect(requireTestValue(questions[1]).prompt).toBe('Unlabeled required field');
    expect(requireTestValue(questions[0]).id.split('-').slice(0, 2).join('-')).not.toBe(requireTestValue(questions[1]).id.split('-').slice(0, 2).join('-'));
  });

  it('preserves the employer country option value in the required-question dialog', () => {
    const question = buildBrowserApplicationQuestions([{
      tagName: 'select',
      type: 'select',
      name: 'residence_country',
      label: 'Please select the country where you currently reside.',
      labels: [],
      choices: ['United States'],
      choiceValues: ['US'],
      required: true,
      answered: false
    }])[0];
    expect(question).toMatchObject({
      profileField: 'country',
      options: ['United States'],
      optionValues: ['US']
    });
    const page = readFileSync(new URL('../../routes/applications/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain('question.optionValues?.[optionIndex] ?? option');
    const answerRoute = readFileSync(new URL('../../routes/api/applications/[id]/answers/+server.ts', import.meta.url), 'utf8');
    expect(answerRoute).toContain("field === 'country' && shouldPersistConfirmedCountryOptionValue(existing, value)");
  });

  it('persists an explicitly selected country code when it aliases the saved country name', () => {
    expect(shouldPersistConfirmedCountryOptionValue('United States', 'US')).toBe(true);
    expect(shouldPersistConfirmedCountryOptionValue('US', 'US')).toBe(false);
    expect(shouldPersistConfirmedCountryOptionValue('Canada', 'US')).toBe(false);
  });

  it('routes missing core profile fields to profile autofill and employment fields to manual review', () => {
    const controls = [
      { tagName: 'input', type: 'text', name: 'firstName', id: 'first-name', label: 'First Name', labels: ['First Name'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'lastName', id: 'last-name', label: 'Last Name', labels: ['Last Name'], required: true, answered: false },
      { tagName: 'input', type: 'email', name: 'email', id: 'email', label: 'Email', labels: ['Email'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'country', id: 'phone-country', role: 'combobox', groupLabel: 'Phone', label: 'Country', ariaLabel: 'Country', labels: [], required: true, answered: false },
      { tagName: 'input', type: 'tel', name: 'phone', id: 'phone', label: 'Phone', labels: ['Phone'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'location', id: 'city', label: 'Location (City)', labels: ['Location (City)'], required: true, answered: false },
      { tagName: 'select', type: 'select', name: 'country', label: 'Please select the country where you currently reside.', labels: ['Please select the country where you currently reside.'], required: true, answered: false, choices: ['United States', 'Canada'] },
      { tagName: 'input', type: 'text', name: 'employer', id: 'current-employer', label: 'Who is your current or previous employer?', labels: ['Who is your current or previous employer?'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'job_title', id: 'current-job-title', label: 'What is your current or previous job title?', labels: ['What is your current or previous job title?'], required: true, answered: false }
    ];
    expect(controls.map((control) => classifyConfirmedProfileField(control))).toEqual([
      'firstName', 'lastName', 'email', 'phoneCountry', 'phone', 'location', 'country', 'employer', 'jobTitle'
    ]);
    const questions = buildBrowserApplicationQuestions(controls);
    expect(questions.filter((question) => question.profileField).map((question) => question.profileField))
      .toEqual(['firstName', 'lastName', 'email', 'phoneCountry', 'phone', 'location', 'country']);
    expect(questions.filter((question) => !question.profileField).map((question) => question.prompt))
      .toEqual([
        'Who is your current or previous employer?',
        'What is your current or previous job title?'
      ]);
    expect(questions.filter((question) => !question.profileField).every((question) => question.employerScoped)).toBe(true);
    const unanswered = questions.filter((question) => question.profileField === 'phoneCountry' ||
      question.profileField === 'location' || question.profileField === 'country');
    expect(unanswered).toMatchObject([
      { prompt: 'Phone country', profileField: 'phoneCountry', required: true, answered: false },
      { prompt: 'Location', profileField: 'location', required: true, answered: false },
      { prompt: 'Please select the country where you currently reside.', profileField: 'country', required: true, answered: false }
    ]);
  });

  it('excludes employer-generated coordinate metadata from user questions', () => {
    expect(buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', name: 'longitude', id: 'longitude', label: 'Longitude', labels: [], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'latitude', id: 'latitude', label: 'Latitude', labels: [], required: true, answered: false }
    ])).toEqual([]);
  });

  it('filters out optional and already-answered controls after grouping', () => {
    const questions = [
      { id: 'required-missing', structuralKey: 'struct-required-missing', semanticKey: 'semantic-required-missing', identityTrust: 'stable' as const, structuralIdentityTrust: 'stable' as const, answerFormat: 'single-choice' as const, prompt: 'Work authorization', kind: 'single-choice' as const, required: true, options: ['Yes', 'No'], controlIndexes: [0], controlIdentities: [], controlOptionLabels: [], answered: false },
      { id: 'required-answered', structuralKey: 'struct-required-answered', semanticKey: 'semantic-required-answered', identityTrust: 'stable' as const, structuralIdentityTrust: 'stable' as const, answerFormat: 'single-choice' as const, prompt: 'Remote work', kind: 'single-choice' as const, required: true, options: ['Yes', 'No'], controlIndexes: [1], controlIdentities: [], controlOptionLabels: [], answered: true },
      { id: 'optional-missing', structuralKey: 'struct-optional-missing', semanticKey: 'semantic-optional-missing', identityTrust: 'stable' as const, structuralIdentityTrust: 'stable' as const, answerFormat: 'text' as const, prompt: 'Additional details', kind: 'short-text' as const, required: false, options: [], controlIndexes: [2], controlIdentities: [], controlOptionLabels: [], answered: false },
      { id: 'employer-invalid', structuralKey: 'struct-employer-invalid', semanticKey: 'semantic-employer-invalid', identityTrust: 'stable' as const, structuralIdentityTrust: 'stable' as const, answerFormat: 'boolean' as const, prompt: 'Country selection', kind: 'checkbox' as const, required: false, options: ['United States'], controlIndexes: [3], controlIdentities: [], controlOptionLabels: ['United States'], answered: true, invalid: true }
    ];
    expect(filterRequiredUnansweredBrowserQuestions(questions).map((question) => question.id))
      .toEqual(['required-missing', 'employer-invalid']);
  });

  it('shows only missing profile repairs when screening permission is disabled', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', name: 'firstName', label: 'First name', labels: ['First name'], required: true, answered: false },
      { tagName: 'input', type: 'email', name: 'email', label: 'Email', labels: ['Email'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'city', label: 'Location (City)', labels: ['Location (City)'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'location', label: 'If located in the US, in what city and state do you reside?', labels: ['If located in the US, in what city and state do you reside?'], required: true, answered: false },
      { tagName: 'select', type: 'select', name: 'country', label: 'Please select the country where you currently reside.', labels: [], choices: ['United States', 'Canada'], required: true, answered: false },
      { tagName: 'textarea', type: 'textarea', name: 'authorization', label: 'Are you authorized to work?', labels: ['Are you authorized to work?'], required: true, answered: false }
    ]);
    expect(filterBrowserApplicationQuestionsForPermissions(questions, false).map((question) => question.profileField))
      .toEqual(['firstName', 'email', 'city', 'location', 'country']);
    expect(filterBrowserApplicationQuestionsForPermissions(questions, true)).toHaveLength(6);
  });

  it('surfaces employment and education questions for explicit user entry, not profile autofill', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', name: 'employer', label: 'Who is your current employer?', labels: [], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'job_title', label: 'What is your current job title?', labels: [], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'school_name', label: 'What school did you attend?', labels: [], required: true, answered: false },
      { tagName: 'select', type: 'select', name: 'education_level', label: 'What is your highest degree or qualification?', labels: [], choices: ['High school', 'Bachelor degree', 'Master degree'], required: true, answered: false },
      { tagName: 'input', type: 'text', name: 'optional_employer', label: 'Additional employer', labels: [], required: false, answered: true }
    ]);
    expect(questions.map((question) => question.prompt)).toEqual([
      'Who is your current employer?',
      'What is your current job title?',
      'What school did you attend?',
      'What is your highest degree or qualification?'
    ]);
    expect(questions.every((question) => question.profileField === undefined)).toBe(true);
    expect(questions.some((question) => question.prompt === 'Additional employer')).toBe(false);
    expect(filterRequiredUnansweredBrowserQuestions(questions)).toHaveLength(4);
  });

  it('reads options only for unanswered voluntary comboboxes missing static choices', () => {
    const workflow = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const scan = workflow.slice(workflow.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    const widgets = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    expect(scan).toContain("question.voluntaryDisclosure !== true || question.kind !== 'single-choice' || question.options.length");
    expect(scan).toContain('readBrowserComboboxOptionsForReview(locator)');
    expect(scan).not.toContain('readBrowserComboboxOptions(');
    expect(widgets).toContain("await locator.press('Escape', { timeout: 1000 })");
  });

  it('uses the enclosing field label for unlabeled radio and checkbox options', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const scan = source.slice(source.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    expect(scan).toContain("groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel");
    expect(scan).toContain("optionLabel: isChoice ? labels.join(' ')");
  });

  it('does not apply a fieldset section heading to ordinary text or select controls', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const scan = source.slice(source.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    expect(scan).toContain("groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel");
    const builderSource = readFileSync(new URL('./browser-assistance-questions.ts', import.meta.url), 'utf8');
    const builder = builderSource.slice(
      builderSource.indexOf('export function buildBrowserApplicationQuestions'),
      builderSource.indexOf('function normalizeApplicationCityOption')
    );
    expect(builder).toContain("isChoice\n        ? control.groupLabel");
  });

  it('groups checkbox choices under their prompt for explicit answer review', () => {
    const questions = buildBrowserApplicationQuestions([
      {
        tagName: 'input', type: 'checkbox', name: 'remote_work', id: 'remote-yes',
        label: 'Yes', labels: ['Yes'], groupLabel: 'If this role offers remote work, do you plan to work remotely?',
        groupName: 'remote_work', optionLabel: 'Yes', required: true, answered: false
      },
      {
        tagName: 'input', type: 'checkbox', name: 'remote_work', id: 'remote-no',
        label: 'No', labels: ['No'], groupLabel: 'If this role offers remote work, do you plan to work remotely?',
        groupName: 'remote_work', optionLabel: 'No', required: true, answered: false
      }
    ]);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      prompt: 'If this role offers remote work, do you plan to work remotely?',
      kind: 'checkbox',
      options: ['Yes', 'No'],
      controlIndexes: [0, 1],
      controlOptionLabels: ['Yes', 'No']
    });
  });

  it('tracks only whether required answers are present, never the answer text', () => {
    const questions = buildBrowserApplicationQuestions([
      {
        tagName: 'input', type: 'radio', name: 'sponsorship', id: 'sponsorship-yes',
        label: 'Yes', labels: ['Yes'], groupLabel: 'Will you require visa sponsorship?',
        groupName: 'sponsorship', optionLabel: 'Yes', required: true, answered: false
      },
      {
        tagName: 'input', type: 'radio', name: 'sponsorship', id: 'sponsorship-no',
        label: 'No', labels: ['No'], groupLabel: 'Will you require visa sponsorship?',
        groupName: 'sponsorship', optionLabel: 'No', required: true, answered: true
      },
      {
        tagName: 'textarea', type: 'textarea', name: 'why', id: 'why',
        label: 'Why are you interested?', labels: ['Why are you interested?'],
        required: true, answered: false
      }
    ]);
    expect(questions).toMatchObject([
      { prompt: 'Will you require visa sponsorship?', answered: true, required: true },
      { prompt: 'Why are you interested?', answered: false, required: true }
    ]);
    expect(JSON.stringify(questions)).not.toMatch(/candidate-specific-answer-value/i);
  });

  it('surfaces voluntary demographic disclosures for explicit per-application review and filling', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'select', type: 'select', name: 'eeoc.questions.race_ethnicity.label', id: 'race-ethnicity', label: 'select.placeholder', labels: ['select.placeholder'], choices: ['Asian', 'Black or African American', 'White', 'Prefer not to answer'], choiceValues: ['asian', 'black', 'white', 'decline'], multiple: true, required: false },
      { tagName: 'select', type: 'select', name: 'eeoc.questions.gender.label', id: 'gender', label: 'select.placeholder', labels: ['select.placeholder'], choices: ['Woman', 'Man', 'Prefer not to say'], choiceValues: ['woman', 'man', 'decline'], required: true },
      { tagName: 'select', type: 'select', name: 'eeoc.questions.veteran_status.label', id: 'veteran-status', label: 'select.placeholder', labels: ['select.placeholder'], choices: ['Protected veteran', 'Not a protected veteran', 'Prefer not to answer'], required: false }
    ]);
    expect(questions).toMatchObject([
      { prompt: 'Race and ethnicity', required: false, answered: false, voluntaryDisclosure: true, options: ['Asian', 'Black or African American', 'White', 'Prefer not to answer'] },
      { prompt: 'Gender', required: false, answered: false, voluntaryDisclosure: true, options: ['Woman', 'Man', 'Prefer not to say'] },
      { prompt: 'Veteran status', required: false, answered: false, voluntaryDisclosure: true, options: ['Protected veteran', 'Not a protected veteran', 'Prefer not to answer'] }
    ]);
    expect(filterRequiredUnansweredBrowserQuestions(questions)).toHaveLength(3);
    expect(filterBrowserApplicationQuestionsForPermissions(questions, false)).toHaveLength(3);
    expect(questions.every((question) => question.controlIdentities.length === 1)).toBe(true);
  });

  it('humanizes Greenhouse EEOC localization keys without showing generic select placeholders', () => {
    const questions = buildBrowserApplicationQuestions([
      {
        tagName: 'select',
        type: 'select',
        name: 'eeoc.questions.hispanic_ethnicity.label',
        id: 'eeoc-hispanic-ethnicity',
        label: 'select.placeholder',
        labels: ['select.placeholder'],
        placeholder: 'select.placeholder',
        choices: ['select.placeholder', 'Hispanic or Latino', 'Not Hispanic or Latino', 'I do not wish to answer'],
        required: false
      },
      {
        tagName: 'select',
        type: 'select',
        name: 'eeoc.questions.gender.label',
        id: 'eeoc-gender',
        label: 'select.placeholder',
        labels: ['select.placeholder'],
        choices: ['Woman', 'Man', 'Prefer not to answer'],
        required: true
      }
    ]);
    expect(questions).toMatchObject([
      { prompt: 'Ethnicity', required: false, voluntaryDisclosure: true, options: ['Hispanic or Latino', 'Not Hispanic or Latino', 'I do not wish to answer'] },
      { prompt: 'Gender', required: false, voluntaryDisclosure: true, options: ['Woman', 'Man', 'Prefer not to answer'] }
    ]);
    expect(questions[0]?.prompt).not.toContain('select.placeholder');
  });

  it('excludes standard confirmed-profile fields but keeps sensitive questions for manual review', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'email', name: 'email', id: 'email', label: 'Email', labels: ['Email'], required: true },
      { tagName: 'input', type: 'text', name: 'firstName', id: 'first-name', label: 'First name', labels: ['First name'], required: true },
      { tagName: 'select', type: 'select', name: 'gender', id: 'gender', label: 'Gender identity', labels: ['Gender identity'], choices: ['Woman', 'Man', 'Prefer not to say'], required: true }
    ]);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      prompt: 'Gender',
      kind: 'single-choice',
      options: ['Woman', 'Man', 'Prefer not to say']
    });
  });

  it('bounds question count and prompt text', () => {
    const questions = buildBrowserApplicationQuestions(Array.from({ length: 60 }, (_, index) => ({
      tagName: 'input',
      type: 'text',
      name: `question_${index}`,
      id: `question-${index}`,
      label: 'x'.repeat(500),
      labels: [],
      required: false
    })));

    expect(questions).toHaveLength(40);
    expect(questions.every((question) => question.prompt.length <= 400)).toBe(true);
  });
});

describe('DOM-first ATS control handling', () => {
  it('classifies schema-backed text inputs as dropdown questions without an ARIA role', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'input',
      type: 'text',
      name: 'schedule_type',
      id: 'schedule-type',
      label: 'What type of schedule do you prefer?',
      labels: [],
      choices: ['On-site', 'Hybrid', 'Remote'],
      required: true,
      answered: false
    }]);

    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      prompt: 'What type of schedule do you prefer?',
      kind: 'single-choice',
      options: ['On-site', 'Hybrid', 'Remote'],
      required: true
    });
  });

  it('classifies voluntary self-identification comboboxes and preserves their accessible choices', () => {
    const question = buildBrowserApplicationQuestions([{
      tagName: 'input',
      type: 'text',
      role: 'combobox',
      id: 'gender-identity',
      name: 'gender',
      label: 'Gender identity',
      ariaLabel: 'Gender identity',
      labels: [],
      choices: ['Woman', 'Man', 'Non-binary', 'Prefer not to say'],
      choiceValues: ['woman', 'man', 'non_binary', 'decline'],
      required: false,
      answered: false
    }])[0];

    expect(question).toMatchObject({
      prompt: 'Gender',
      kind: 'single-choice',
      voluntaryDisclosure: true,
      required: false,
      options: ['Woman', 'Man', 'Non-binary', 'Prefer not to say']
    });

    const page = readFileSync(new URL('../../routes/applications/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain("{:else if question.kind === 'single-choice'}");
    expect(page).toContain("some((question) => !question.profileField)");
    const scanner = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    expect(scanner).toContain("control.getAttribute('aria-haspopup') === 'listbox'");
    expect(scanner).toContain("control.hasAttribute('aria-expanded')");
    expect(scanner).toContain("root.querySelectorAll('[role=\"option\"], option')");
    expect(scanner).toContain('readBrowserComboboxOptionsForReview(locator)');
    const fillMetadata = scanner.slice(scanner.indexOf('const meta = await Promise.all'), scanner.indexOf('const currentValidity'));
    expect(fillMetadata).toContain("control.getAttribute('aria-haspopup') === 'listbox'");
    expect(fillMetadata).toContain("control.hasAttribute('aria-expanded')");
    expect(page).not.toContain('!question.profileField && !question.voluntaryDisclosure');
  });

  it('keeps voluntary comboboxes as choice controls when choices are mounted lazily', () => {
    const question = buildBrowserApplicationQuestions([{
      tagName: 'input',
      type: 'text',
      role: 'combobox',
      id: 'eeoc-gender',
      name: 'eeoc.questions.gender.label',
      label: 'Gender',
      labels: [],
      choices: [],
      required: false,
      answered: false
    }])[0];
    expect(question).toMatchObject({
      prompt: 'Gender',
      kind: 'single-choice',
      voluntaryDisclosure: true,
      required: false,
      options: []
    });

    const page = readFileSync(new URL('../../routes/applications/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain("{:else if question.kind === 'single-choice'}");
  });

  it('classifies custom combobox fields as single-choice questions with DOM options', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'input',
      type: 'text',
      role: 'combobox',
      id: 'work-authorization',
      label: 'Are you authorized to work in the selected locations?',
      ariaLabel: 'Are you authorized to work in the selected locations?',
      labels: [],
      choices: ['Yes', 'No'],
      required: true,
      answered: false
    }]);

    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      prompt: 'Are you authorized to work in the selected locations?',
      kind: 'single-choice',
      options: ['Yes', 'No'],
      required: true
    });
  });

  it('identifies the Phone fieldset country combobox as a phone dialing-country control', () => {
    const control = {
      tagName: 'input',
      type: 'text',
      role: 'combobox',
      id: 'country',
      groupLabel: 'Phone',
      label: 'Country',
      ariaLabel: 'Country',
      labels: [],
      choices: ['United States', 'Canada'],
      required: true,
      answered: false
    };

    expect(classifyConfirmedProfileField(control)).toBe('phoneCountry');
    expect(isConfirmedPhoneCountryControl(control)).toBe(true);
    expect(isConfirmedCurrentResidenceCountry(control)).toBe(false);
    expect(buildBrowserApplicationQuestions([control])).toMatchObject([{
      prompt: 'Phone country',
      kind: 'single-choice',
      options: ['United States', 'Canada']
    }]);
  });

  it('classifies simplified profile dropdown descriptors used by Auto Apply summaries', () => {
    expect(classifyConfirmedProfileField({
      tagName: 'select',
      type: 'select',
      label: 'Phone country'
    })).toBe('phoneCountry');
    expect(classifyConfirmedProfileField({
      tagName: 'select',
      type: 'select',
      label: 'Location (City)'
    })).toBe('city');
    expect(classifyConfirmedProfileField({
      tagName: 'select',
      type: 'select',
      label: 'Please select the country or countries you anticipate working in for the role in which you are applying.'
    })).toBeNull();
    expect(classifyConfirmedProfileField({
      tagName: 'select',
      type: 'select',
      label: 'Will you require Stripe to sponsor you for a work permit now or in the future?'
    })).toBeNull();
  });

  it('summarizes a checkbox group once and ignores per-option native required validity', () => {
    const fields = buildBrowserReviewFields([
      {
        tagName: 'input', type: 'checkbox', name: 'work_locations[]', id: 'work-us',
        groupName: 'work_locations[]', groupLabel: 'Countries where you anticipate working',
        label: 'US', required: true, answered: true, valid: false
      },
      {
        tagName: 'input', type: 'checkbox', name: 'work_locations[]', id: 'work-canada',
        groupName: 'work_locations[]', groupLabel: 'Countries where you anticipate working',
        label: 'Canada', required: true, answered: false, valid: false
      }
    ], new Set());

    expect(fields).toEqual([{
      label: 'Countries where you anticipate working',
      type: 'checkbox',
      required: true,
      status: 'manual-review',
      invalid: false
    }]);
  });

  it('marks an unanswered required checkbox group as one missing field', () => {
    const fields = buildBrowserReviewFields([
      {
        tagName: 'input', type: 'checkbox', name: 'work_locations[]', id: 'work-us',
        groupName: 'work_locations[]', groupLabel: 'Countries where you anticipate working',
        label: 'US', required: true, answered: false, valid: false
      },
      {
        tagName: 'input', type: 'checkbox', name: 'work_locations[]', id: 'work-canada',
        groupName: 'work_locations[]', groupLabel: 'Countries where you anticipate working',
        label: 'Canada', required: true, answered: false, valid: false
      }
    ], new Set());

    expect(fields).toEqual([{
      label: 'Countries where you anticipate working',
      type: 'checkbox',
      required: true,
      status: 'empty',
      invalid: false
    }]);
  });

  it('excludes aria-hidden React Select backing inputs from visible field scans', () => {
    const questionSource = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const reviewSource = readFileSync(new URL('./browser-assistance-review-workflow.ts', import.meta.url), 'utf8');
    const progressSource = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const questionScan = questionSource.slice(questionSource.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    const finalReview = reviewSource.slice(reviewSource.indexOf('export async function getBrowserFinalApplicationReviewForSession'));
    const advance = progressSource.slice(progressSource.indexOf('export async function advanceApplicationFormStepForSession'));

    expect(questionScan).toContain("control.getAttribute('aria-hidden') === 'true'");
    expect(questionScan).toContain("item.getAttribute('aria-hidden') !== 'true'");
    expect(questionScan).not.toContain('selectedBrowserComboboxValue(control)');
    expect(finalReview).not.toContain('selectedBrowserComboboxValue(control)');
    expect(advance).not.toContain('selectedBrowserComboboxValue(control)');
    expect(finalReview).toContain("control.getAttribute('aria-hidden') !== 'true'");
    expect(finalReview).toContain("item.getAttribute('aria-hidden') !== 'true'");
    expect(advance).toContain("control.getAttribute('aria-hidden') === 'true'");
  });

  it('checks selected custom-combobox values instead of the empty search input', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const validation = source.slice(source.indexOf('async function collectBrowserValidationErrors'));
    expect(validation).toContain("element.getAttribute('role') ?? ''");
    expect(validation).toContain("querySelectorAll('[class*=\"single-value\"]");
    expect(validation).toContain('hiddenRequiredInput?.value?.trim()');
    expect(validation).toContain('hiddenRequiredInput.checkValidity()');
    expect(validation).toContain('if (!invalid && !(required && !effectiveValue)) continue');
  });

  it('uses actual custom-combobox selection and hidden required-input validity', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const autofillSource = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const answerFill = source.slice(
      source.indexOf('export async function fillReviewedApplicationAnswersForSession'),
      source.indexOf('export async function getApplicationBrowserQuestionsForSession')
    );
    const finalReviewSource = readFileSync(new URL('./browser-assistance-review-workflow.ts', import.meta.url), 'utf8');
    const finalReview = finalReviewSource.slice(finalReviewSource.indexOf('export async function getBrowserFinalApplicationReviewForSession'));
    expect(answerFill).toContain("primaryMeta.role === 'combobox'");
    expect(answerFill).toContain('selectBrowserComboboxOption');
    expect(finalReview).toContain("querySelectorAll('[class*=\"single-value\"], [class*=\"multi-value__label\"]')");
    expect(finalReview).not.toContain('selectedBrowserComboboxValue(control)');
    expect(finalReview).toContain('hiddenRequiredInput.checkValidity()');
    const widgetSource = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    const combobox = widgetSource.slice(widgetSource.indexOf('export async function selectBrowserComboboxOption'), widgetSource.indexOf('export async function ensureInternationalPhoneCountry'));
    expect(combobox).toContain('readBrowserComboboxOptions(locator, 4000)');
    expect(combobox).toContain('[location.city, location.state]');
    expect(widgetSource).toContain('.slice(0, 300)');
    expect(combobox).toContain("const matchesLocation = (value: string) => Boolean(");
    expect(combobox).toContain('applicationCityOptionMatches(location.city, location.state, value)');
    expect(combobox).toContain('matchesLocation(label) || matchesLocation(value)');
    expect(autofillSource).toContain('ensureInternationalPhoneCountry(session.page, locator,');
    expect(autofillSource).toContain("resolveConfirmedPhoneCountryPreference(profile.phoneCountry ?? '', profile.phone ?? '', profile.country ?? '')");
    expect(autofillSource).toContain('phoneWidgetNationalValue(value, phoneCountry.dialCode)');
    expect(autofillSource).toContain('expectedCurrentValue: currentValue');
  });
});



describe('API payload capture endpoint and review UI', () => {
  it('exposes an explicit capture action and clearly states that capture blocks transmission', () => {
    const route = readFileSync(new URL('../../routes/api/application-sessions/[id]/items/[itemId]/submission/+server.ts', import.meta.url), 'utf8');
    const page = readFileSync(new URL('../../routes/application-sessions/+page.svelte', import.meta.url), 'utf8');
    expect(route).toContain("action: z.literal('capture_api_payload')");
    expect(route).toContain('captureBrowserApiSubmissionPayload');
    expect(page).toContain("action: 'capture_api_payload'");
    expect(page).toContain('Capture & block API request (does not submit)');
    expect(page).toContain('The first capture attempt is blocked before transmission.');
  });
});

describe('blocked API payload capture integration', () => {
  it('keeps API capture available as an explicit fallback when a native form snapshot exists', () => {
    const source = readFileSync(new URL('./browser-assistance-review-workflow.ts', import.meta.url), 'utf8');
    const review = source.slice(source.indexOf('export async function getBrowserFinalApplicationReviewForSession'));
    expect(review).toContain("transport: 'native_form'");
    expect(review).toContain("actionPath: action.origin + action.pathname");
    expect(review).toContain('captureAvailable: gateStatus.supported && gateStatus.available && submitControlIndex !== null');
    const captureSource = readFileSync(new URL('./browser-assistance-submission.ts', import.meta.url), 'utf8');
    const capture = captureSource.slice(captureSource.indexOf('export async function captureBrowserApiSubmissionPayloadForSession'));
    expect(capture).not.toContain('already exposes a supported native form payload');
  });

  it('exposes a user-invoked capture action that blocks the first employer submit request', () => {
    const source = readFileSync(new URL('./browser-assistance-submission.ts', import.meta.url), 'utf8');
    const capture = source.slice(source.indexOf('export async function captureBrowserApiSubmissionPayloadForSession'));
    expect(capture).toContain('armSubmissionPayloadCapture');
    expect(capture).toContain("click({ timeout: 2500 })");
    expect(capture).toContain('waitForSubmissionPayloadGate(7000)');
    expect(capture).toContain("result.status !== 'captured'");
    expect(capture).toContain('getCapturedSubmissionPayloadSnapshot()');
  });
});

describe('mutation-aware application question scan cache', () => {
  it('reuses scan results only while the document, selector, and mutation version match', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const helper = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    const questions = source.slice(source.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    expect(helper).toContain("document.addEventListener(eventName, markInteractiveMutation, true)");
    expect(helper).toContain("documentToken + ':' + currentMutationVersion()");
    expect(questions).toContain('session.questionCache');
    expect(questions).toContain("helper?.scanControls(scanOptions?.selector ?? 'input, textarea, select')");
    expect(questions).toContain('const fieldSelectors = getEmployerApplicationFieldSelectors(new URL(pageUrl).hostname)');
    expect(questions).toContain('}, { selector: fieldSelector, ...fieldSelectors });');
    expect((questions.match(/scannedControls\.flatMap\(/g) ?? [])).toHaveLength(1);
    expect(questions).not.toContain('elements.flatMap((element, controlIndex) => {');
    expect(questions).toContain('afterMutationVersion === mutationVersion');
    expect(questions).toContain('cachedQuestions.selector === questionSelectorSignature');
    expect(questions).toContain('return visibleQuestions(cachedQuestions.questions)');
    expect(questions.indexOf('cachedQuestions.selector === questionSelectorSignature'))
      .toBeLessThan(questions.indexOf('.evaluateAll('));
    expect(questions).toContain('cachedQuestions?.pageUrl === pageUrl');
  });
});

describe('reviewed application answer scan reuse', () => {
  it('reuses the question scan and stamped identities instead of rescanning per answer', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const fill = source.slice(
      source.indexOf('export async function fillReviewedApplicationAnswersForSession'),
      source.indexOf('export async function getApplicationBrowserQuestionsForSession')
    );
    const questions = source.slice(source.indexOf('export async function getApplicationBrowserQuestionsForSession'));
    expect((fill.match(/\.evaluateAll\(/g) ?? [])).toHaveLength(0);
    expect(fill).toContain('question.controlIdentities.flatMap');
    expect(fill).toContain('locator.count()');
    expect(fill).toContain('item.reviewedUid !== expected.reviewedUid');
    expect(fill).toContain('item.name !== expected.name');
    expect(questions).toContain("control.setAttribute('data-maxer-question-uid', reviewedUid)");
    expect(questions).toContain('return visibleQuestions(cachedQuestions.questions)');
    expect(questions.indexOf('cachedQuestions.selector === questionSelectorSignature'))
      .toBeLessThan(questions.indexOf('.evaluateAll('));
  });
});


describe('Greenhouse schema-required final review fields', () => {
  it('returns required schema fields that are missing from live controls', () => {
    const schema = {
      fields: [
        { name: 'first_name', label: 'First name', type: 'text', required: true, options: [] },
        { name: 'work_authorization', label: 'Work authorization', type: 'radio', required: true, options: ['Yes', 'No'] },
        { name: 'optional_note', label: 'Optional note', type: 'text', required: false, options: [] }
      ],
      questionCount: 3,
      locationQuestionCount: 0,
      complianceQuestionCount: 1,
      demographicQuestionCount: 0
    };
    expect(findMissingRequiredGreenhouseSchemaFields(schema, [
      { name: '', id: 'first_name' }
    ])).toEqual([schema.fields[1]]);
  });

  it('does not require schema fields for non-Greenhouse adapters without a schema', () => {
    expect(findMissingRequiredGreenhouseSchemaFields(null, [])).toEqual([]);
  });
});

describe('invalid employer form controls', () => {
  it('flags invalid optional values so they cannot silently pass final review', () => {
    const fields = buildBrowserReviewFields([
      {
        tagName: 'input',
        type: 'email',
        name: 'optional_contact_email',
        label: 'Optional contact email',
        value: 'not-an-email',
        answered: true,
        required: false,
        valid: false
      }
    ], new Set());

    expect(fields).toMatchObject([{
      label: 'Optional contact email',
      required: false,
      invalid: true,
      status: 'empty'
    }]);
  });

  it('preserves invalid state when radio or checkbox controls are grouped', () => {
    const fields = buildBrowserReviewFields([
      {
        tagName: 'input', type: 'checkbox', name: 'acknowledgement', groupName: 'acknowledgement',
        groupLabel: 'Acknowledgement', label: 'Acknowledgement', answered: false, required: false, valid: false
      },
      {
        tagName: 'input', type: 'checkbox', name: 'acknowledgement', groupName: 'acknowledgement',
        groupLabel: 'Acknowledgement', label: 'Acknowledgement', optionLabel: 'I agree',
        answered: true, required: false, valid: true
      }
    ], new Set());

    expect(fields).toHaveLength(1);
    expect(fields[0]).toMatchObject({ invalid: true });
  });
});

describe('value-bound application review fields', () => {
  const secret = Buffer.alloc(32, 17).toString('hex');

  it('creates keyed fingerprints that change when a field value changes', () => {
    const fingerprint = createBrowserReviewValueFingerprint(secret, 'screening-answer');
    expect(fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(createBrowserReviewValueFingerprint(secret, 'screening-answer')).toBe(fingerprint);
    expect(createBrowserReviewValueFingerprint(secret, 'different-answer')).not.toBe(fingerprint);
    expect(() => createBrowserReviewValueFingerprint('invalid-key', 'value')).toThrow(Error);
  });

  it('stores review fingerprints without copying screening answers into review metadata', () => {
    const answer = 'private employer screening response';
    const fingerprint = createBrowserReviewValueFingerprint(secret, answer);
    const fields = buildBrowserReviewFields([
      {
        tagName: 'input',
        type: 'radio',
        name: 'screening_answer',
        groupName: 'screening_answer',
        groupLabel: 'Screening answer',
        label: 'Screening answer',
        optionLabel: 'Yes',
        value: 'yes',
        answered: true,
        required: true
      }
    ], new Set(), new Map(), 60, new Map([[0, fingerprint]]));

    expect(fields[0]).toMatchObject({ status: 'manual-review', valueFingerprint: fingerprint });
    expect(JSON.stringify(fields)).not.toContain(answer);
  });
});

describe('final application review field summary', () => {
  it('shows population state for standard contact fields without returning values', () => {
    const fields = buildBrowserReviewFields([
      { tagName: 'input', type: 'text', name: 'firstName', label: 'First name', required: true },
      { tagName: 'input', type: 'email', name: 'email', label: 'Email', required: true },
      { tagName: 'input', type: 'tel', name: 'phone', label: 'Phone', required: false }
    ], new Set([0, 1]));

    expect(fields).toEqual([
      { label: 'First name', type: 'text', required: true, status: 'populated', invalid: false },
      { label: 'Email', type: 'email', required: true, status: 'populated', invalid: false },
      { label: 'Phone', type: 'tel', required: false, status: 'empty', invalid: false }
    ]);
    expect(JSON.stringify(fields)).not.toMatch(/Morgan|morgan\\.lee|555-0133/i);
  });

  it('never inspects screening, eligibility, legal, choice, or custom-answer fields', () => {
    const fields = buildBrowserReviewFields([
      { tagName: 'input', type: 'text', name: 'workAuthorization', label: 'Legally authorized to work?', required: true },
      { tagName: 'input', type: 'radio', name: 'sponsorship', label: 'Will you require sponsorship?', required: true },
      { tagName: 'textarea', type: 'textarea', name: 'whyRole', label: 'Why are you interested?', required: false },
      { tagName: 'select', type: 'select', name: 'gender', label: 'Gender identity', required: false }
    ], new Set([0, 1, 2, 3]));

    expect(fields).toHaveLength(4);
    expect(fields.every((field) => field.status === 'manual-review')).toBe(true);
  });

  it('treats an unanswered required custom field as missing and an answered one as reviewable', () => {
    const fields = buildBrowserReviewFields([
      { tagName: 'textarea', type: 'textarea', name: 'why', label: 'Why are you interested?', required: true, answered: false },
      { tagName: 'select', type: 'select', name: 'workType', label: 'Preferred work type', required: true, answered: true, valid: true },
      { tagName: 'input', type: 'email', name: 'email', label: 'Email address', required: true, answered: true, valid: false }
    ], new Set());
    expect(fields).toMatchObject([
      { label: 'Why are you interested?', required: true, status: 'empty' },
      { label: 'Preferred work type', required: true, status: 'manual-review' },
      { label: 'Email address', required: true, status: 'empty' }
    ]);
    expect(JSON.stringify(fields)).not.toMatch(/the actual answer/i);
  });

  it('omits hidden, file, password, and submit controls', () => {
    const fields = buildBrowserReviewFields([
      { tagName: 'input', type: 'hidden', name: 'csrf', required: false },
      { tagName: 'input', type: 'file', name: 'resume', required: true },
      { tagName: 'input', type: 'password', name: 'password', required: true },
      { tagName: 'input', type: 'submit', name: 'submit', required: false }
    ], new Set());

    expect(fields).toEqual([]);
  });
});


describe('Auto Apply browser and form progression', () => {
  it('keeps Stripe work-location country questions under manual review', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'select',
      type: 'select',
      name: 'work_locations',
      id: 'work-locations',
      label: 'Please select the country or countries you anticipate working in for the role in which you are applying.',
      labels: ['Please select the country or countries you anticipate working in for the role in which you are applying.'],
      choices: ['Australia', 'Canada', 'US'],
      multiple: true,
      required: true
    }, {
      tagName: 'select',
      type: 'select',
      name: 'residence_country',
      id: 'residence-country',
      label: 'Please select the country where you currently reside.',
      labels: ['Please select the country where you currently reside.'],
      choices: ['US', 'Other'],
      required: true
    }]);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      prompt: 'Please select the country or countries you anticipate working in for the role in which you are applying.',
      kind: 'multi-select',
      required: true
    });
  });

  it('matches country names and common country codes for employer multi-selects', () => {
    expect(applicationAnswerMatchesOption(
      'Please select the country or countries you anticipate working in.',
      'United States',
      'US',
      'US'
    )).toBe(true);
    expect(applicationAnswerMatchesOption('Countries of work', 'USA', 'United States', 'US')).toBe(true);
    expect(applicationAnswerMatchesOption('Countries of work', 'Canada', 'Canada', 'CA')).toBe(true);
    expect(applicationAnswerMatchesOption('Country of residence', 'United States', 'United States (+1)', 'US')).toBe(true);
    expect(applicationAnswerMatchesOption('Country of residence', 'Germany', 'DE', 'DE')).toBe(true);
    expect(applicationAnswerMatchesOption('Country of residence', 'Australia', 'AU', 'AUS')).toBe(true);
    expect(applicationAnswerMatchesOption('Country of residence', 'United Kingdom', 'GBR', 'GBR')).toBe(true);
    expect(applicationAnswerMatchesOption('Work authorization', 'United States', 'US', 'US')).toBe(false);
  });

  it('keeps exact option matching invariant to case, required markers, whitespace, and option order', () => {
    const options = [
      { label: 'No', value: 'yes' },
      { label: 'Yes', value: 'no' },
      { label: 'Not sure', value: 'unsure' }
    ];
    const permutations = [
      options,
      options.toReversed(),
      [requireTestValue(options[1]), requireTestValue(options[2]), requireTestValue(options[0])]
    ];

    for (const ordered of permutations) {
      expect(ordered.filter((option) =>
        applicationAnswerMatchesOption('Work authorization', 'Yes', option.label, option.value)
      )).toEqual([{ label: 'Yes', value: 'no' }]);
    }
    for (const label of ['yes', ' YES ', 'Yes*', 'yEs**']) {
      expect(applicationAnswerMatchesOption('Work authorization', 'Yes', label, 'no')).toBe(true);
    }
  });

  it('does not trust an option value that conflicts with its visible label', () => {
    expect(applicationAnswerMatchesOption('Work authorization', 'Yes', 'No', 'Yes')).toBe(false);
    expect(applicationAnswerMatchesOption('Country of residence', 'United States', 'United Kingdom', 'US')).toBe(false);
    expect(applicationAnswerMatchesOption('Work authorization', 'yes', 'YES*', 'no')).toBe(true);
    expect(applicationAnswerMatchesOption('Country of residence', 'United States', 'US', 'CA')).toBe(true);
  });

  it('matches city suggestions by exact city and bidirectional state aliases', () => {
    expect(applicationCityOptionMatches('Bloomington', 'Minnesota', 'Bloomington, MN, United States')).toBe(true);
    expect(applicationCityOptionMatches('Bloomington', 'MN', 'Bloomington, Minnesota, United States')).toBe(true);
    expect(applicationCityOptionMatches('Bloomington', 'MN', 'Bloomington, Minnesota')).toBe(true);
    expect(applicationCityOptionMatches('Bloomington', 'MN', 'Bloomington, Wisconsin')).toBe(false);
    expect(applicationCityOptionMatches('Bloomington', 'MN', 'Bloomington Heights, Minnesota')).toBe(false);
    expect(applicationCityOptionMatches('Bloomington', '', 'Bloomington, Minnesota')).toBe(true);
  });

  it('splits multi-select answers on line breaks and semicolons without splitting country names', () => {
    expect(splitApplicationMultiSelectAnswer('United States\nCanada;United Kingdom')).toEqual([
      'United States',
      'Canada',
      'United Kingdom'
    ]);
  });

  it('gives unlabeled required controls a reviewable fallback prompt', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'input', type: 'text', name: '', id: '', required: true, labels: []
    }]);
    expect(questions).toMatchObject([{ prompt: 'Unlabeled required field', required: true }]);
  });

  it('re-resolves employer upload controls and verifies files after ATS rerenders', () => {
    const source = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    const resolver = source.slice(
      source.indexOf('async function resolveCurrentEmployerFileInput'),
      source.indexOf('function safeEmployerFilename')
    );
    const attachment = source.slice(source.indexOf('export async function attachSelectedApplicationDocumentsForSession'));
    expect(source).toContain('async function inspectEmployerFileInputs(page: BrowserPage)');
    expect(source).toContain('function findEmployerFileInput(');
    expect(resolver).toContain('findEmployerFileInput(liveInputs, expected)');
    expect(resolver).toContain('allowPendingSelection = false');
    expect(resolver).toContain('!allowPendingSelection && (match.hasFiles || match.hasRemoveAction)');
    expect(resolver).toContain("page.locator(selector).first()");
    const identityHelper = source.slice(
      source.indexOf('export function employerFileInputIdentity'),
      source.indexOf('export function isEmployerPendingFileSelectionMatch')
    );
    expect(identityHelper).toContain("['id', input.id]");
    expect(identityHelper).toContain("['automationId', input.automationId]");
    expect(identityHelper).toContain("['testId', input.testId]");
    expect(identityHelper).toContain("['name', input.name]");
    expect(source).toContain('employerFileInputIdentity(expectedInput)');
    expect(attachment).toContain('current.page, expectedInput, resumingPendingSelection');
    expect(attachment).toContain('canReplaceEmployerFileInputSelection(liveFiles, resumingPendingSelection ? pendingSelection?.files : undefined)');
    expect(attachment).toContain('const liveInputs = await inspectEmployerFileInputs(current.page)');
    expect(attachment).toContain('const liveInput = findEmployerFileInput(liveInputs, expectedInput)');
    expect(attachment).not.toContain('uploadInput.evaluate(');
    expect(attachment).toContain("uploadSpec.confirmation === 'rendered-item-and-storage-evidence' ? renderedUploadConfirmed");
    expect(attachment).toContain('isEmployerUploadConfirmationSatisfied(');
    expect(attachment).toContain('if (!uploadConfirmed)');
    expect(source).toContain('isConfirmedGreenhouseUploadAttachment(');
    expect(source).toContain("return filenameVisible && !uploadPending && uploadErrorCategory === 'none'");
    expect(source).toContain('hasSuccessfulGreenhouseUploadStorageResponse(events)');
    expect(attachment).toContain("page_filename_and_storage_response");
    expect(attachment).toContain('expectedMetadata.every((expected) => liveInput.contextText.includes(expected.name))');
    expect(attachment).toContain("uploadDeadline = Date.now() + (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' ? 30_000 : 20_000)");
    expect(source).toContain('hasRemoveAction: boolean');
    expect(source).toContain('The employer has not confirmed that the selected document finished uploading');
    expect(source).toContain("input.getAttribute('aria-describedby')");
    expect(source).toContain('advertisedMaxBytes');
    expect(source).toContain('advertisedMaxCount');
    expect(source).toContain('advertisedFormats');
    expect(source).toContain("input.accept ?? ''");
    expect(source).toContain('uploadErrorCategory');
    expect(source).toContain('employer_script_error');
    expect(source).toContain(String.raw`reading ['"]uploadFile['"]`);
    expect(source).toContain('The employer upload widget encountered a JavaScript error');
    expect(source).toContain("uploadNetworkEvents.find((event) => event.failureCode === 'HOST_NOT_ALLOWLISTED')");
    expect(source).toContain('The employer upload workflow requested a host that Maxer’s restricted browser policy blocked');
    expect(source).toContain('The employer upload request failed on ');
    expect(source).toContain('hasProgressIndicator');
    expect(source).toContain('employer upload control requirements');
    expect(source).toContain('employer document compatibility checked');
    expect(source).toContain('employer upload size requirements compared');
    expect(source).toContain('employer upload confirmation missing');
    expect(source).toContain('recordEmployerUploadNetworkDiagnostics');
    expect(source).toContain('responseErrorCategory: event.responseErrorCategory');
    expect(source).toContain("current.page.startUploadDiagnostics?.()");
    expect(source).toContain('networkCaptureSupported');
    expect(source).toContain('current.page.inspect().catch(() => null)');
    expect(source).toContain('nearbyRemoveSignalCount');
    expect(source).toContain('confirmationMethod');
    expect(source).toContain('controlId: /^[a-z][a-z0-9_-]{0,40}$/i.test(input.id)');
  });

  it('does not wait indefinitely on a stale Playwright file input locator', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const locatorStart = driver.indexOf('class PlaywrightLocator');
    const uploadStart = driver.indexOf('async setInputFiles(paths: string[]): Promise<void> {', locatorStart);
    const uploadEnd = driver.indexOf('\ntype ActiveSubmissionPayloadGate', uploadStart);
    const upload = driver.slice(uploadStart, uploadEnd);
    expect(upload).toContain("this.locator.waitFor({ state: 'attached', timeout: 5000 })");
    expect(upload).toContain('this.locator.setInputFiles(paths, { timeout: 15000 })');
  });

  it('stores headless mode as a SQLite integer and closes browsers after startup failures', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const persistence = source.slice(source.indexOf('function persistBrowserSession'), source.indexOf('function persistedBrowserSession'));
    const startup = source.slice(source.indexOf('export async function startApplicationBrowserAssistance'), source.indexOf('export async function inspectApplicationBrowserAssistanceSession'));
    expect(persistence).toContain('details.headless ? 1 : 0');
    expect(startup).toContain('await driverSession?.close().catch(() => undefined)');
    expect(startup).toContain("details.status = 'interrupted'");
  });

  it('checks upload limits only for documents matched to employer file fields', () => {
    const source = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    const attachment = source.slice(source.indexOf('export async function attachSelectedApplicationDocumentsForSession'));
    const validation = attachment.slice(
      attachment.indexOf('const uploadDocuments = [...assigned]'),
      attachment.indexOf('const applicationFilesDirectory = mkdtempSync')
    );
    expect(source).toContain('const uploadSpec = getApplicationAdapterUploadSpec(current.details.provider)');
    expect(validation).toContain('const maxFileBytes = uploadSpec.maxFileBytes');
    expect(validation).toContain('const maxTotalBytes = uploadSpec.maxTotalBytes');
    expect(validation).toContain('uploadSpec.maxFileCount');
    expect(validation).toContain('uploadConfirmationMode: uploadSpec.confirmation');
    expect(validation).toContain('document.bytes.length > maxFileBytes');
    expect(validation).toContain('total > maxTotalBytes');
    expect(validation).toContain('formatUploadSizeMiB(maxFileBytes)');
    expect(validation).toContain('Combined upload size:');
    expect(validation).toContain('formatUploadSizeMiB(document.bytes.length)');
  });

  it('reopens the live employer URL and restores non-password form state for visible review', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const handoffModule = readFileSync(new URL('./browser-assistance-handoff.ts', import.meta.url), 'utf8');
    const orchestration = source.slice(
      source.indexOf('export async function reopenApplicationBrowserAssistanceVisible'),
      source.indexOf('export async function startApplicationBrowserAssistance')
    );
    expect(handoffModule).toContain('const url = await session.page.url()');
    expect(orchestration).toContain('restoreBrowserHandoffState');
    expect(handoffModule).toContain('scrollTo(state.scrollX, state.scrollY)');
    expect(handoffModule).toContain('scrollX: scroll.x');
    expect(handoffModule).toContain('scrollY: scroll.y');
    expect(handoffModule).toContain("!['input', 'select'].includes(tagName)");
    expect(handoffModule).toContain("!['text', 'email', 'tel'].includes(type)");
    expect(handoffModule).toContain("profileField !== 'applicationSource'");
    expect(handoffModule).not.toContain('checked: control');
    expect(handoffModule).not.toContain('selectedValues:');
    expect(orchestration).toContain('startApplicationBrowserAssistance(applicationId, accountId, false, pageUrl)');
    expect(orchestration).toContain('hadLiveSession');
  });

  it('restores employer scroll position through both supported browser drivers', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    expect(driver).toContain('scrollTo(x: number, y: number): Promise<void>');
    expect(driver).toContain("supervisor.request('scroll'");
    expect(driver).toContain('window.scrollTo(left, top)');
    expect(worker).toContain('if op == "scroll":');
    expect(worker).toContain('if self.paused:');
    expect(worker).toContain('0 <= x <= 200000');
  });

  it('propagates the user-selected headless setting to both browser drivers', () => {
    const driver = readFileSync(new URL('./browser-driver.ts', import.meta.url), 'utf8');
    const worker = readFileSync(new URL('../../../python/browser_worker.py', import.meta.url), 'utf8');
    expect(driver).toMatch(/start\(sessionId: string, url: string, provider: BrowserProvider, profileAccountId\?: string, headless\?: boolean,/);
    const launchStart = driver.indexOf('browserServer = await chromium.launchServer({');
    const launchEnd = driver.indexOf('\n      });', launchStart);
    expect(launchStart).toBeGreaterThanOrEqual(0);
    expect(driver.slice(launchStart, launchEnd)).toContain('headless,');
    expect(driver).toContain("supervisor.request('start', { sessionId, url: url.toString(), provider, expectedHost: expectedHost ?? null, headless }");
    expect(worker).toContain('headless = request.get("headless", False)');
    expect(worker).toContain('headless=headless,');
  });

  it('requires an application form context before advancing any continuation button', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const pageSource = readFileSync(new URL('./browser-assistance-page.ts', import.meta.url), 'utf8');
    const advance = source.slice(source.indexOf('export async function advanceApplicationFormStepForSession'));
    expect(advance).toContain('no application form detected; refusing to advance');
    expect(advance).toContain("if (pageKind !== 'application_form')");
    expect(advance).toContain('classifyBrowserPageKind(pageInspection, pageControls)');
    expect(pageSource).toContain('export async function getBrowserPageControlSignals');
  });

  it('checks required form validity and never advances by clicking a submit control', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const advance = source.slice(source.indexOf('export async function advanceApplicationFormStepForSession'));
    expect(advance).toContain('control.checkValidity()');
    expect(advance).toContain('next step|continue');
    expect(advance).toContain('beforeInspection');
    expect(advance).toContain('application form did not advance');
    expect(advance).not.toMatch(/submit application/i);
    expect(advance).not.toContain('form.submit(');
    expect(advance).not.toContain('requestSubmit(');
  });

  it('follows a supported ATS application link instead of using unrelated employer forms', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const navigation = source.slice(
      source.indexOf('export async function advanceToApplicationFormForSession'),
      source.indexOf('async function inspectBrowserFormProgress')
    );
    expect(navigation).toContain("session.page.locator('a[href]')");
    expect(navigation).toContain('resolveSupportedApplicationUrl(link.href)');
    expect(navigation).toContain('resolvedApplicationLinks.length ? resolvedApplicationLinks : safeApplyCandidates');
    expect(navigation).toContain('destination.provider');
  });

  it('matches recovered browser sessions by application when a locked vault drops the account snapshot', () => {
    const source = readFileSync(new URL('./application-automation.ts', import.meta.url), 'utf8');
    const resume = source.slice(
      source.indexOf('export function setApplicationSessionState'),
      source.indexOf('export function pauseApplicationSessionsForVerification')
    );
    expect(resume).toContain('b.application_id = i.application_id AND b.state = \'running\'');
    expect(resume).not.toContain('b.account_id IS i.account_id');
  });

  it('pauses durable application queues when persisted browser sessions are recovered after restart', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const recovery = source.slice(
      source.indexOf('function initializeBrowserSessionRecovery'),
      source.indexOf('function persistBrowserSession')
    );
    expect(recovery).toContain("state IN ('running','paused')");
    expect(recovery).toContain('pauseApplicationSessionsForInterruption');
    expect(recovery.toLowerCase()).toContain('reopen the browser');
  });

  it('pauses instead of silently omitting selected documents', () => {
    const source = readFileSync(new URL('./application-auto-apply.ts', import.meta.url), 'utf8');
    expect(source).toContain('expectedSelectedDocuments');
    expect(source).toContain('uploadedDocumentCounts');
    expect(source).toContain('unattachedDocuments');
    expect(source).toContain('Attach or clear the selected document:');
  });

  it('recovers interrupted browser sessions and supports switching paused sessions to visible mode', () => {
    const source = readFileSync(new URL('./application-auto-apply.ts', import.meta.url), 'utf8');
    const browser = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    const leaseRecovery = browser.slice(
      browser.indexOf('function claimBrowserSessionLease'),
      browser.indexOf('function persistBrowserSession')
    );
    expect(source).toContain('const liveBrowserSession = await hasLiveApplicationBrowserAssistanceSession(applicationId)');
    expect(source).toContain("if (browserState?.status === 'paused' && liveBrowserSession)");
    expect(source).toContain("else if (browserState?.status === 'running' && liveBrowserSession)");
    expect(source).toContain('startApplicationBrowserAssistance(applicationId, account.accountId, requestedHeadless)');
    expect(source).toContain('resumeApplicationSessionsAfterVerification(applicationId)');
    expect(leaseRecovery).toContain("state = 'interrupted'");
    expect(leaseRecovery).toContain("state = 'running'");
    expect(leaseRecovery).toContain('lease_expires_at IS NULL OR lease_expires_at <= ?');
    expect(leaseRecovery).toContain('details.id = prior.id');
    expect(source).toContain("input.action === 'visible'");
    expect(source).toContain('reopenApplicationBrowserAssistanceVisible(applicationId, account.accountId)');
    expect(source).toContain('resumeApplicationBrowserAssistance(applicationId)');
  });

  it('submits only through the guarded per-application approval service after a clean live review', () => {
    const source = readFileSync(new URL('./application-auto-apply.ts', import.meta.url), 'utf8');
    expect(source).toContain("updateApplicationSessionItem(activeQueue.itemId, 'awaiting_approval')");
    expect(source).toContain("getApplicationCapabilityStatus(applicationId, 'attach_documents')");
    expect(source).toContain("getApplicationCapabilityStatus(applicationId, 'submit')");
    expect(source).toMatch(/getApplicationSubmissionPreview\(\s*activeQueue\.sessionId,\s*activeQueue\.itemId/);
    expect(source).toContain("if (submissionPreview.canSubmit && typeof submissionPreview.approvalToken === 'string'");
    expect(source).toContain('!submissionPreview.requiresManualReview');
    expect(source).toContain('!submissionPreview.requiresApiSubmissionConfirmation');
    expect(source).toContain('approveAndSubmitApplication({');
    expect(source).toContain('confirmed: true');
    expect(source).toContain('manualReviewConfirmed: true');
    expect(source).not.toContain('submitReviewedBrowserApplication');
  });
});

describe('browser session lease recovery', () => {
  it('only interrupts expired leases and requires an instance-owned heartbeat', () => {
    const source = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
    expect(source).toContain("lease_expires_at IS NULL OR lease_expires_at <= ?");
    expect(source).toContain("lease_expires_at > ?");
    expect(source).toContain("instance_id = ?");
    expect(source).toContain('BROWSER_SESSION_HEARTBEAT_MS = 10_000');
    expect(source).toContain('Another Maxer process currently owns this employer browser session');
    expect(source).toContain('handleLostBrowserSessionLease(current)');
  });

  it('adds persistent lease ownership and heartbeat columns', () => {
    const migration = readFileSync(new URL('../../../drizzle/0093_browser_session_leases.sql', import.meta.url), 'utf8');
    const schema = readFileSync(new URL('./db/schema.ts', import.meta.url), 'utf8');
    expect(migration).toContain('ADD COLUMN instance_id TEXT');
    expect(migration).toContain('ADD COLUMN heartbeat_at TEXT');
    expect(migration).toContain('ADD COLUMN lease_expires_at TEXT');
    expect(schema).toContain("instanceId: text('instance_id')");
    expect(schema).toContain("heartbeatAt: text('heartbeat_at')");
    expect(schema).toContain("leaseExpiresAt: text('lease_expires_at')");
  });
});

describe('user-controlled final application action', () => {
  it('binds the approved review to the exact outgoing payload before clicking', () => {
    const source = readFileSync(new URL('./browser-assistance-submission.ts', import.meta.url), 'utf8');
    const submit = source.slice(source.indexOf('export async function submitReviewedBrowserApplicationForSession'));
    expect(submit).toContain('review.submissionPayloadGate.fingerprint !== expectedReview.submissionPayloadGate.fingerprint');
    expect(submit).toContain('payloadSnapshot.fingerprint !== expectedReview.submissionPayloadGate.fingerprint');
    expect(submit).toContain('await session.page.armSubmissionPayloadGate(payloadSnapshot, session.submissionPayloadKey)');
    expect(submit).toContain('const payloadGatePromise = session.page.waitForSubmissionPayloadGate(8000)');
    expect(submit).toContain('const payloadGate = await payloadGatePromise');
    expect(submit).toContain("if (payloadGate.status === 'rejected')");
    expect(submit).toContain("if (payloadGate.status !== 'matched')");
    expect(submit).toContain('const finalPayloadGate: BrowserSubmissionPayloadGateResult = await session.page.waitForSubmissionPayloadGate(1000)');
    expect(submit).toContain("if (finalPayloadGate.status !== 'matched')");
    expect(submit).toContain('automaticConfirmationAllowed: false');
    expect(submit).toContain("confirmed: false");
    expect(submit).toContain("possible_success_requires_manual_verification");
    expect(submit).toContain('await session.page.waitForSubmissionUiChange(');
    expect(submit).not.toContain('setTimeout(resolve, 250)');
    expect(submit.indexOf('await session.page.armSubmissionPayloadGate')).toBeLessThan(submit.indexOf('await control.click'));
  });

  it('guards employer-control activation behind an exact-host submission permission', () => {
    const source = readFileSync(new URL('./browser-assistance-submission.ts', import.meta.url), 'utf8');
    const submit = source.slice(source.indexOf('export async function submitReviewedBrowserApplicationForSession'));
    expect(submit).toContain("requireApplicationCapability(applicationId, 'submit')");
    expect(submit).toContain('adapter.host !== expectedHost');
    expect(submit).toContain('JSON.stringify(review.fields) !== JSON.stringify(expectedReview.fields)');
    expect(submit).toContain('await control.click({ timeout: 2000 });');
    expect(submit).not.toContain('button.click();');
    expect(submit).not.toContain('form.submit(');
    expect(submit).not.toContain('requestSubmit(');
  });
});


describe('external credential handoff', () => {
  it('requires an active visible assisted browser session', async () => {
    await expect(handoffExternalCredentialToActiveBrowser('boards.greenhouse.io', {
      username: 'candidate@example.com',
      password: 'never-log-this-password'
    })).rejects.toThrow('Open the visible assisted browser');
  });
});


describe('grouped final review field limit', () => {
  it('counts a large radio group as one review field instead of raw controls', () => {
    const choices = Array.from({ length: 90 }, (_, index) => ({
      tagName: 'input',
      type: 'radio',
      name: 'work_authorization',
      groupName: 'work_authorization',
      groupLabel: 'Work authorization',
      label: 'Work authorization',
      optionLabel: 'Option ' + index,
      required: true,
      answered: index === 0
    } as const));
    expect(buildBrowserReviewFields(choices, new Set())).toHaveLength(1);
  });

  it('computes overflow using grouped review fields rather than raw control count', () => {
    const source = readFileSync(new URL('./browser-assistance-review-workflow.ts', import.meta.url), 'utf8');
    const review = source.slice(source.indexOf('export async function getBrowserFinalApplicationReviewForSession'));
    expect(review).toContain('additionalFieldCount: Math.max(0, allReviewFields.length - 60)');
  });
});

describe('application form structural progress detection', () => {
  const state = (overrides: Partial<Parameters<typeof hasBrowserFormAdvanced>[0]> = {}) => ({
    url: 'https://jobs.example.test/apply',
    stepFingerprint: 'step-a',
    controlFingerprint: 'controls-a',
    invalidControlIds: [],
    alertFingerprints: [],
    ...overrides
  });

  it('recognizes a new step by URL, heading, or control identity', () => {
    expect(hasBrowserFormAdvanced(state(), state({ stepFingerprint: 'step-b' }))).toBe(true);
    expect(hasBrowserFormAdvanced(state(), state({ controlFingerprint: 'controls-b' }))).toBe(true);
    expect(hasBrowserFormAdvanced(state(), state({ url: 'https://jobs.example.test/review' }))).toBe(true);
  });

  it('does not treat newly visible validation errors as successful progress', () => {
    const before = state();
    const after = state({ stepFingerprint: 'step-b', invalidControlIds: ['invalid-a'] });
    expect(hasNewBrowserFormValidation(before, after)).toBe(true);
    expect(hasBrowserFormAdvanced(before, after)).toBe(false);
  });

  it('treats a new alert as a validation failure when control identities are unchanged', () => {
    expect(hasBrowserFormAdvanced(state(), state({ alertFingerprints: ['alert-a'] }))).toBe(false);
  });

  it('does not recognize text-only changes as progress', () => {
    expect(hasBrowserFormAdvanced(state(), state())).toBe(false);
  });
});

describe('page-context combobox value readers', () => {
  it('does not call a Node-side helper from Playwright evaluate callbacks', () => {
    const source = readFileSync(new URL('./browser-assistance-widgets.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('selectedBrowserComboboxValue(element)');
  });
});

describe('stable browser form checkpoint identity', () => {
  it('hashes control identity and answered state without storing entered values', () => {
    const controls = [{
      index: 0,
      tagName: 'input',
      type: 'text',
      name: 'first_name',
      id: 'first-name',
      autocomplete: 'given-name',
      label: 'First name',
      required: true,
      answered: false
    }];
    expect(createBrowserFormCheckpointHash('/apply', controls))
      .toBe(createBrowserFormCheckpointHash('/apply', controls));
    expect(createBrowserFormCheckpointHash('/apply', controls))
      .not.toBe(createBrowserFormCheckpointHash('/apply', [{ ...requireTestValue(controls[0]), id: 'last-name' }]));
    expect(createBrowserFormCheckpointHash('/apply', controls))
      .not.toBe(createBrowserFormCheckpointHash('/apply', [{ ...requireTestValue(controls[0]), answered: true }]));
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const checkpoint = source.slice(
      source.indexOf('export async function getApplicationFormCheckpointHashForSession'),
      source.indexOf('export async function advanceApplicationFormStepForSession')
    );
    expect(checkpoint).toContain('answered');
    expect(checkpoint).not.toContain('value: control.value');
  });
});

describe('browser form checkpoint whitespace normalization', () => {
  it('uses a whitespace regex rather than matching literal backslashes', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const checkpoint = source.slice(source.indexOf('async function inspectBrowserFormProgress'), source.indexOf('async function collectBrowserValidationErrors'));
    expect(checkpoint).toContain('replace(/\\s+/g,');
    expect(checkpoint).not.toContain('replace(/\\\\s+/g,');
  });

  it('normalizes pause text and uses an actual null separator in skip deduplication', () => {
    const automationSource = readFileSync(new URL('./application-automation.ts', import.meta.url), 'utf8');
    const autoApplySource = readFileSync(new URL('./application-auto-apply.ts', import.meta.url), 'utf8');
    expect(automationSource).toContain("message.replace(/\\s+/g, ' ')");
    expect(automationSource).not.toContain("message.replace(/\\\\s+/g, ' ')");
    expect(autoApplySource).toContain("item.field + '\\u0000' + item.reason");
    expect(autoApplySource).not.toContain("item.field + '\\\\u0000' + item.reason");
  });
});

// A compact table of high-confidence profile classifications and intentional abstentions.
describe('confirmed profile field classifier golden cases', () => {
  it('classifies canonical profile signals and abstains on screening decisions', () => {
    const cases: Array<{
      name: string;
      field: Parameters<typeof classifyConfirmedProfileField>[0];
      expected: ReturnType<typeof classifyConfirmedProfileField>;
    }> = [
      { name: 'given name autocomplete', field: { tagName: 'input', type: 'text', autocomplete: 'given-name', label: 'First name' }, expected: 'firstName' },
      { name: 'family name autocomplete', field: { tagName: 'input', type: 'text', autocomplete: 'family-name', label: 'Last name' }, expected: 'lastName' },
      { name: 'email input', field: { tagName: 'input', type: 'email', label: 'Email address' }, expected: 'email' },
      { name: 'telephone input', field: { tagName: 'input', type: 'tel', label: 'Phone number' }, expected: 'phone' },
      { name: 'country name autocomplete', field: { tagName: 'input', type: 'text', autocomplete: 'country-name', label: 'Country' }, expected: 'country' },
      { name: 'city autocomplete', field: { tagName: 'input', type: 'text', autocomplete: 'address-level2', label: 'City' }, expected: 'city' },
      { name: 'state autocomplete', field: { tagName: 'input', type: 'text', autocomplete: 'address-level1', label: 'State' }, expected: 'state' },
      { name: 'postal autocomplete', field: { tagName: 'input', type: 'text', autocomplete: 'postal-code', label: 'Postal code' }, expected: 'postalCode' },
      { name: 'referral source', field: { tagName: 'input', type: 'text', label: 'How did you hear about us?' }, expected: 'applicationSource' },
      { name: 'current or previous employer', field: { tagName: 'input', type: 'text', label: 'Current or previous employer' }, expected: 'employer' },
      { name: 'current or previous job title', field: { tagName: 'input', type: 'text', label: 'Current or previous job title' }, expected: 'jobTitle' },
      { name: 'work authorization', field: { tagName: 'input', type: 'text', label: 'Are you authorized to work in this location?' }, expected: null },
      { name: 'visa sponsorship', field: { tagName: 'input', type: 'text', label: 'Will you require visa sponsorship?' }, expected: null },
      { name: 'demographic gender', field: { tagName: 'select', type: 'select', label: 'Gender identity' }, expected: null }
    ];
    for (const item of cases) {
      expect(classifyConfirmedProfileField(item.field)).toBe(item.expected);
    }
  });
});


describe('adapter-driven document upload preflight', () => {
  it('applies upload specifications and rejects unsupported files before writing temporary files', () => {
    const source = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    const plannerStart = source.indexOf('export function planEmployerDocumentAssignments');
    const attachmentStart = source.indexOf('export async function attachSelectedApplicationDocumentsForSession');
    const planner = source.slice(plannerStart, attachmentStart);
    const attachment = source.slice(attachmentStart);
    expect(planner).toContain('isApplicationAdapterUploadFileAllowed');
    expect(attachment).toContain('getApplicationAdapterUploadSpec(current.details.provider)');
    expect(attachment).toContain('isApplicationAdapterUploadContentAllowed');
    expect(attachment).toContain('uploadSpec.maxFileCount');
    expect(attachment).toContain('uploadSpec.confirmation');
    expect(plannerStart).toBeGreaterThanOrEqual(0);
    expect(plannerStart).toBeLessThan(attachmentStart);
    expect(attachment.indexOf('planEmployerDocumentAssignments('))
      .toBeLessThan(attachment.indexOf('mkdtempSync(join(tmpdir()'));
    expect(attachment.indexOf('isApplicationAdapterUploadContentAllowed'))
      .toBeLessThan(attachment.indexOf('mkdtempSync(join(tmpdir()'));
  });
});

describe('employer-advertised upload limit preflight', () => {
  it('enforces the employer file-size and file-count limits before writing temporary files', () => {
    const source = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    const start = source.indexOf('const uploadDocuments = [...assigned]');
    const end = source.indexOf('const applicationFilesDirectory = mkdtempSync', start);
    const preflight = source.slice(start, end);
    expect(preflight).toContain('input.advertisedMaxBytes !== null');
    expect(preflight).toContain('input.advertisedMaxCount !== null');
    expect(preflight).toContain('advertisedLimitViolations');
    expect(preflight).toContain('max_file_size');
    expect(preflight).toContain('max_file_count');
    expect(source.indexOf('advertisedLimitViolations', start))
      .toBeLessThan(source.indexOf('const applicationFilesDirectory = mkdtempSync', start));
  });
});

describe('Maxer-owned pending employer upload identity', () => {
  const pending = [
    { name: 'Resume.pdf', sizeBytes: 1024, contentType: 'application/pdf', sha256: 'a'.repeat(64) },
    { name: 'Cover Letter.pdf', sizeBytes: 512, contentType: 'application/pdf', sha256: 'b'.repeat(64) }
  ];

  it('recognizes only the exact files Maxer staged in the same input', () => {
    expect(isEmployerPendingFileSelectionMatch([
      { name: 'Resume.pdf', size: 1024, contentType: 'application/pdf' },
      { name: 'Cover Letter.pdf', size: 512, contentType: 'application/pdf' }
    ], pending)).toBe(true);
    expect(isEmployerPendingFileSelectionMatch([
      { name: 'Resume.pdf', size: 1024, contentType: 'application/pdf' }
    ], pending)).toBe(false);
    expect(isEmployerPendingFileSelectionMatch([
      { name: 'Resume.pdf', size: 1025, contentType: 'application/pdf' },
      { name: 'Cover Letter.pdf', size: 512, contentType: 'application/pdf' }
    ], pending)).toBe(false);
    expect(isEmployerPendingFileSelectionMatch([
      { name: 'Resume.pdf', size: 1024, contentType: 'application/pdf' },
      { name: 'Cover Letter.pdf', size: 512, contentType: 'application/pdf' }
    ], [])).toBe(false);
    expect(canReplaceEmployerFileInputSelection([], pending)).toBe(false);
    expect(canReplaceEmployerFileInputSelection([{ name: 'Resume.pdf', size: 1024, contentType: 'application/pdf' }])).toBe(false);
    expect(canReplaceEmployerFileInputSelection([], undefined)).toBe(true);
    expect(canReplaceEmployerFileInputSelection([
      { name: 'Resume.pdf', size: 1024, contentType: 'application/pdf', sha256: 'a'.repeat(64) },
      { name: 'Cover Letter.pdf', size: 512, contentType: 'application/pdf', sha256: 'b'.repeat(64) }
    ], pending)).toBe(true);
    expect(canReplaceEmployerFileInputSelection([
      { name: 'Resume.pdf', size: 1024, contentType: 'application/pdf', sha256: 'c'.repeat(64) },
      { name: 'Cover Letter.pdf', size: 512, contentType: 'application/pdf', sha256: 'b'.repeat(64) }
    ], pending)).toBe(false);
  });

  it('reuses an occupied input only when its retained selection matches Maxer pending metadata', () => {
    const occupied = { disabled: false, hasFiles: true, hasRemoveAction: false, contextText: 'Resume.pdf' };
    expect(isEmployerFileInputAvailable(occupied, ['Resume.pdf'], false, true)).toBe(true);
    expect(isEmployerFileInputAvailable(occupied, ['Resume.pdf'], false, false)).toBe(false);
    expect(isEmployerFileInputAvailable(occupied, ['Resume.pdf'], true, true)).toBe(false);
  });
});

describe('unconfirmed employer upload retry cleanup', () => {
  it('clears only Maxer-owned selections with no employer upload evidence', () => {
    const clean = {
      hadExistingSelection: false,
      fileInputRetained: true,
      uploadPending: false,
      pageLevelPending: false,
      hasRemoveAction: false,
      filenameVisible: false,
      networkEventCount: 0,
      uploadFailed: false
    };
    expect(shouldClearUnconfirmedEmployerFileSelection(clean)).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, hadExistingSelection: true, uploadFailed: true })).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, uploadPending: true, uploadFailed: true })).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, pageLevelPending: true, uploadFailed: true })).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, filenameVisible: true, uploadFailed: true })).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, networkEventCount: 1 })).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, uploadFailed: true })).toBe(true);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, hasRemoveAction: true, uploadFailed: true })).toBe(false);
    expect(shouldClearUnconfirmedEmployerFileSelection({ ...clean, fileInputRetained: false, uploadFailed: true })).toBe(false);
  });
});

describe('employer attachment upload idempotence', () => {
  const availableInput = {
    disabled: false,
    hasFiles: false,
    hasRemoveAction: false,
    contextText: ''
  };

  it('does not reuse an input with a rendered remove action after the ATS clears files', () => {
    expect(isEmployerFileInputAvailable({ ...availableInput, hasRemoveAction: true }, [])).toBe(false);
  });

  it('does not reuse an input when a selected filename remains in its context', () => {
    expect(isEmployerFileInputAvailable({ ...availableInput, contextText: 'Resume.pdf Remove' }, ['Resume.pdf'])).toBe(false);
  });

  it('does not reuse an input already recorded as uploaded in the active session', () => {
    expect(isEmployerFileInputAvailable(availableInput, [], true)).toBe(false);
  });

  it('allows a genuinely empty compatible input', () => {
    expect(isEmployerFileInputAvailable(availableInput, [])).toBe(true);
  });
});

describe('employer attachment final review after input reset', () => {
  it('uses the verified upload record when the ATS clears input.files', () => {
    const verified: VerifiedEmployerAttachmentFile[] = [{
      name: 'Morgan_Lee_Resume.pdf',
      sizeBytes: 24576,
      contentType: 'application/pdf',
      sha256: 'a'.repeat(64),
      documentExportId: null,
      documentType: 'uploaded_resume',
      documentId: 'resume-document-fixture',
      documentVersion: 1,
      format: 'pdf',
      evidenceSource: 'maxer_upload_verified'
    }];
    expect(resolveEmployerAttachmentReviewFiles([], verified, true)).toEqual(verified);
    expect(resolveEmployerAttachmentReviewFiles([], verified, false)).toEqual([]);
  });

  it('prefers live input.files when the employer retains the selection', () => {
    const live = [{ name: 'Resume.pdf', size: 1024, contentType: 'application/pdf' }];
    expect(resolveEmployerAttachmentReviewFiles(live, [], false)).toEqual([
      { name: 'Resume.pdf', sizeBytes: 1024, contentType: 'application/pdf', sha256: null }
    ]);
  });
});


describe('employer upload filename preservation', () => {
  it('does not prefix employer-visible filenames with document ordering numbers', () => {
    const source = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
    expect(source).not.toContain("String(index).padStart(2, '0')");
    expect(source).toContain('safeEmployerFilename(item.filename)');
  });
});


describe('reviewed application answer readback', () => {
  it('accepts exact values with harmless whitespace normalization', () => {
    expect(reviewedApplicationValueReadbackMatches(' Morgan   Lee ', 'Morgan Lee')).toBe(true);
    expect(reviewedApplicationValueReadbackMatches('Line one\nLine two', 'Line one  Line two')).toBe(true);
  });

  it('rejects empty, truncated, transformed, or different values', () => {
    expect(reviewedApplicationValueReadbackMatches('Morgan Lee', '')).toBe(false);
    expect(reviewedApplicationValueReadbackMatches('Morgan Lee', 'Morgan')).toBe(false);
    expect(reviewedApplicationValueReadbackMatches('Yes', 'No')).toBe(false);
  });
});


describe('confirmed profile identity and location abstention', () => {
  it.each([
    ['full-name autocomplete', { tagName: 'input', type: 'text', autocomplete: 'name', label: 'Name' }, 'fullName'],
    ['explicit full name', { tagName: 'input', type: 'text', label: 'Full name' }, 'fullName'],
    ['ambiguous legal name', { tagName: 'input', type: 'text', label: 'Legal name' }, null],
    ['generic name', { tagName: 'input', type: 'text', label: 'Name' }, null],
    ['maiden name', { tagName: 'input', type: 'text', label: 'Maiden name' }, null],
    ['former name', { tagName: 'input', type: 'text', label: 'Former name' }, null],
    ['previous name', { tagName: 'input', type: 'text', label: 'Previous name' }, null],
    ['other name', { tagName: 'input', type: 'text', label: 'Other name' }, null],
    ['name prefix', { tagName: 'input', type: 'text', label: 'Name prefix' }, null],
    ['name suffix', { tagName: 'input', type: 'text', label: 'Name suffix' }, null],
    ['honorific prefix autocomplete', { tagName: 'input', type: 'text', autocomplete: 'honorific-prefix', label: 'Prefix' }, null],
    ['salutation', { tagName: 'input', type: 'text', label: 'Salutation' }, null],
    ['alternate URL', { tagName: 'input', type: 'url', label: 'Alternate URL' }, null],
    ['secondary website', { tagName: 'input', type: 'url', label: 'Secondary website' }, null],
    ['referrer email', { tagName: 'input', type: 'email', label: "Referrer's email" }, null],
    ['spouse phone', { tagName: 'input', type: 'tel', label: 'Spouse phone number' }, null],
    ['guardian email', { tagName: 'input', type: 'email', label: 'Guardian email' }, null],
    ['current city', { tagName: 'input', type: 'text', label: 'Current city' }, 'city'],
    ['current residence city', { tagName: 'input', type: 'text', label: 'City where you currently live' }, 'city'],
    ['target work city', { tagName: 'input', type: 'text', label: 'Which city do you intend to work in?' }, null],
    ['target work state', { tagName: 'input', type: 'text', label: 'Which state will you work in?' }, null],
    ['target postal code', { tagName: 'input', type: 'text', label: 'Postal code for this role' }, null],
    ['work location', { tagName: 'input', type: 'text', label: 'Work location' }, null]
  ])('handles %s conservatively', (_name, field, expected) => {
    expect(classifyConfirmedProfileField(field)).toBe(expected);
  });
});


describe('free-text profile classification requires an explicit list or summary request', () => {
  it.each([
    ['skills label only', { tagName: 'textarea', type: 'textarea', label: 'Skills' }, null],
    ['what are your strengths', { tagName: 'textarea', type: 'textarea', label: 'What are your strengths?' }, null],
    ['strengths and weaknesses', { tagName: 'textarea', type: 'textarea', label: 'Describe your strengths and weaknesses' }, null],
    ['behavioral example', { tagName: 'textarea', type: 'textarea', label: 'Describe a time you used your strongest skills' }, null],
    ['explicit skills list', { tagName: 'textarea', type: 'textarea', label: 'List your technical skills' }, 'skillsSummary'],
    ['explicit skills summary', { tagName: 'textarea', type: 'textarea', label: 'Summarize your core strengths' }, 'skillsSummary'],
    ['explicit experience summary', { tagName: 'textarea', type: 'textarea', label: 'Summarize your previous work experience' }, 'experienceSummary'],
    ['experience narrative without summary ask', { tagName: 'textarea', type: 'textarea', label: 'Describe your previous work experience' }, null],
    ['about yourself without summary ask', { tagName: 'textarea', type: 'textarea', label: 'Tell us about yourself' }, null],
    ['explicit professional background summary', { tagName: 'textarea', type: 'textarea', label: 'Summarize your professional background' }, 'profileSummary'],
    ['certification list', { tagName: 'textarea', type: 'textarea', label: 'List your certifications' }, 'certificationsSummary'],
    ['certifications without list ask', { tagName: 'textarea', type: 'textarea', label: 'Certifications' }, null]
  ])('handles %s conservatively', (_name, field, expected) => {
    expect(classifyConfirmedProfileField(field)).toBe(expected);
  });
});


describe('shared browser label normalization', () => {
  it.each([
    ['required marker', 'Country*', 'Country'],
    ['duplicate required label', 'Country* Country*', 'Country'],
    ['duplicate exact phrase', 'Email address Email address', 'Email address'],
    ['case-insensitive duplicate', 'Location LOCATION', 'Location'],
    ['whitespace', '  Current   city  ', 'Current city']
  ])('normalizes %s', (_name, input, expected) => {
    expect(cleanBrowserLabel(input)).toBe(expected);
  });

  it('deduplicates field signal sources after removing required markers', () => {
    expect(fieldSignal({
      tagName: 'input',
      type: 'text',
      label: 'Current city*',
      ariaLabel: 'Current city',
      groupLabel: 'Current city*'
    })).toBe('current city');
  });
});


describe('state and province option aliases', () => {
  it.each([
    ['abbreviation to full name', 'MN', 'Minnesota', 'minnesota', true],
    ['full name to abbreviation', 'Minnesota', 'MN', 'mn', true],
    ['same abbreviation', 'MN', 'MN', 'MN', true],
    ['different state', 'MN', 'Wisconsin', 'WI', false],
    ['state key prompt', 'MN', 'Minnesota', 'Minnesota', true],
    ['non-state prompt', 'MN', 'Minnesota', 'Minnesota', false]
  ])('%s', (label, answer, optionLabel, optionValue, expected) => {
    const prompt = label === 'non-state prompt' ? 'Work authorization' : 'state';
    expect(applicationAnswerMatchesOption(prompt, answer, optionLabel, optionValue)).toBe(expected);
  });

  it('does not fall back to a conflicting option value when a visible label exists', () => {
    expect(applicationAnswerMatchesOption('state', 'MN', 'Wisconsin', 'MN')).toBe(false);
  });
});


describe('employer field maximum length protection', () => {
  it('accepts unlimited and within-limit values', () => {
    expect(browserTextValueFitsMaxLength('resume profile', -1)).toBe(true);
    expect(browserTextValueFitsMaxLength('abc', 3)).toBe(true);
  });

  it('rejects values longer than maxlength without truncating them', () => {
    const value = 'Morgan Lee';
    expect(browserTextValueFitsMaxLength(value, 5)).toBe(false);
    expect(value).toBe('Morgan Lee');
  });

  it('treats a zero-length constraint as a real maximum', () => {
    expect(browserTextValueFitsMaxLength('x', 0)).toBe(false);
  });
});


describe('shared employer field metadata extraction', () => {
  it('uses one injected extractor for questions, final review, and step advance', () => {
    const sources = [
      'browser-assistance-page.ts', 'browser-assistance-question-workflow.ts',
      'browser-assistance-review-workflow.ts', 'browser-assistance-progress.ts',
      'browser-assistance-autofill.ts'
    ].map((file) => readFileSync(new URL('./' + file, import.meta.url), 'utf8')).join('\n');
    const helperSource = readFileSync(new URL('./browser-page-helpers.ts', import.meta.url), 'utf8');
    expect(helperSource).toContain('extractFieldMetadata');
    expect(sources.match(/extractFieldMetadata\(control\)/g)?.length).toBeGreaterThanOrEqual(4);
  });
});


describe('application form selector fallback', () => {
  it('checks the ATS container first and falls back to generic controls only when empty', () => {
    const source = readFileSync(new URL('./browser-assistance-questions.ts', import.meta.url), 'utf8');
    expect(source).toContain('return await page.locator(scopedSelector).count() > 0');
    expect(source).toContain(": 'input, textarea, select';");
  });
});


describe('form-less ATS application controls', () => {
  it('classifies and scans adapter-scoped fields without requiring a form element', () => {
    const pageSource = readFileSync(new URL('./browser-assistance-page.ts', import.meta.url), 'utf8');
    const progressSource = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const source = pageSource + progressSource;
    expect(source).toContain('getBrowserPageControlSignals(session.page, session.details.provider)');
    expect(source).toContain('const applicationRoot = form ?? control.closest(');
    expect(source).toContain("session.page.locator('button, input[type=\"submit\"], [role=\"button\"]')");
    expect(source).not.toContain("page.locator('form input, form textarea, form select').evaluateAll");
  });
});


describe('confirmed profile control scan reuse', () => {
  it('stamps controls once per pass and only rescans after a stamp is lost', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const scan = source.slice(source.indexOf('export async function autofillConfirmedProfileForSession'));
    expect(scan).toContain("control.setAttribute('data-maxer-uid', uid)");
    expect(scan).toContain(`const stampedLocator = session.page.locator('[data-maxer-uid="' + profileControl.uid + '"]')`);
    expect(scan).toContain('if (stampedCount === 1)');
    expect(scan).toContain('const currentControls = await session.page.locator(selector).evaluateAll');
    expect(scan).toContain('currentMaxLength = currentControls[controlIndex]?.maxLength ?? profileControl.maxLength');
  });
});


describe('native profile select prompt matching', () => {
  it('uses the visible employer label rather than the internal profile field key', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    const profileFill = source.slice(source.indexOf('export async function autofillConfirmedProfileForSession'));
    expect(profileFill).toContain('const optionMatchValue = value');
    expect(profileFill).toContain("applicationAnswerMatchesOption(fieldLabel, optionMatchValue, option.label ?? '', option.value ?? '')");
    expect(profileFill).toContain('applicationAnswerMatchesOption(fieldLabel, value, selectedLabel, retainedValue)');
    expect(profileFill).not.toContain('applicationAnswerMatchesOption(field, value, option.label, option.value)');
  });
});


describe('confirmed profile postal length normalization', () => {
  it('uses the ZIP5 prefix only for an exact ZIP+4 value and a five-character postal input', () => {
    expect(confirmedProfileValueForMaxLength('postalCode', '55101-1234', 5)).toBe('55101');
    expect(confirmedProfileValueForMaxLength('postalCode', '55101-1234', 10)).toBe('55101-1234');
    expect(confirmedProfileValueForMaxLength('city', 'Minneapolis', 5)).toBe('Minneapolis');
    expect(confirmedProfileValueForMaxLength('postalCode', 'ABCDEF-1234', 5)).toBe('ABCDEF-1234');
  });
});


describe('confirmed profile classifier abstention boundaries', () => {
  const classify = (label: string, tagName = 'textarea', type = tagName) =>
    classifyConfirmedProfileField({ tagName, type, label });

  it('does not map behavioral strengths prompts to the resume skills summary', () => {
    expect(classify('What are your strengths and weaknesses?')).toBeNull();
    expect(classify('Describe a time you used your strengths to resolve a conflict.')).toBeNull();
    expect(classify('Summarize your technical skills')).toBe('skillsSummary');
    expect(classify('List your core strengths')).toBe('skillsSummary');
  });

  it('does not map narrative work-experience questions without an explicit list or summary request', () => {
    expect(classify('Tell us about your work experience')).toBeNull();
    expect(classify('Describe your professional background')).toBeNull();
    expect(classify('Summarize your previous work experience')).toBe('experienceSummary');
    expect(classify('List your employment history')).toBe('experienceSummary');
  });

  it('does not fill target job location questions from the current residence profile', () => {
    for (const label of [
      'Which city do you intend to work in?',
      'Select the state for this position',
      'What postal code is the job location?',
      'Preferred work location'
    ]) {
      expect(classifyConfirmedProfileField({ tagName:'input',type:'text',label })).toBeNull();
    }
    expect(classifyConfirmedProfileField({ tagName:'input',type:'text',label:'Current city' })).toBe('city');
    expect(classifyConfirmedProfileField({ tagName:'input',type:'text',label:'Current state' })).toBe('state');
  });
});


describe('education degree equivalency matching', () => {
  it('matches certificate and trade qualifications without treating them as degrees', () => {
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'Professional Certificate', 'Certificate', 'certificate')).toBe(true);
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'Vocational Certificate', 'Trade Certificate', 'trade-certificate')).toBe(true);
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'Associate of Arts', 'Certificate', 'certificate')).toBe(false);
  });

  it('matches high-school equivalency labels without conflating them with diplomas at other levels', () => {
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'GED', 'High School Equivalency', 'secondary')).toBe(true);
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'High School Diploma', 'Secondary School Diploma', 'secondary')).toBe(true);
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'High School Diploma', "Bachelor's Degree", 'bachelor')).toBe(false);
  });

  it('retains Juris Doctor as a doctoral-level credential', () => {
    expect(applicationAnswerMatchesOption('Highest degree or qualification', 'Juris Doctor', 'Doctorate', 'doctorate')).toBe(true);
  });
});


describe('localized confirmed profile field labels', () => {
  const classify = (label: string, type = 'text') =>
    classifyConfirmedProfileField({ tagName: 'input', type, label });

  it('recognizes unambiguous Spanish, French, German, and Portuguese name and contact labels', () => {
    const cases: Array<[string, ReturnType<typeof classifyConfirmedProfileField>]> = [
      ['Nombre', 'firstName'],
      ['Apellido', 'lastName'],
      ['Nombre completo', 'fullName'],
      ['Prénom', 'firstName'],
      ['Nom de famille', 'lastName'],
      ['Vorname', 'firstName'],
      ['Nachname', 'lastName'],
      ['Primeiro nome', 'firstName'],
      ['Sobrenome', 'lastName'],
      ['Correo electrónico', 'email'],
      ['Courriel', 'email'],
      ['Telefonnummer', 'phone'],
      ['Número de telefone', 'phone']
    ];
    for (const [label, expected] of cases) expect(classify(label)).toBe(expected);
  });

  it('recognizes only explicit current-residence location labels', () => {
    const cases: Array<[string, ReturnType<typeof classifyConfirmedProfileField>]> = [
      ['Ciudad actual', 'city'],
      ['Ville de résidence', 'city'],
      ['Aktuelle Stadt', 'city'],
      ['Cidade atual', 'city'],
      ['Estado de residencia', 'state'],
      ['État actuel', 'state'],
      ['Aktuelles Bundesland', 'state'],
      ['CEP atual', 'postalCode'],
      ['Code postal actuel', 'postalCode'],
      ['País de residência', 'country'],
      ['Pays actuel', 'country'],
      ['Wohnland', 'country']
    ];
    for (const [label, expected] of cases) expect(classify(label)).toBe(expected);
  });

  it('abstains on ambiguous localized names and prospective work locations', () => {
    for (const label of ['Nome', 'Stadt', 'Cidade de trabalho', 'Ville pour le poste', 'País de trabajo']) {
      expect(classify(label)).toBeNull();
    }
  });
});


describe('application form validation signal identity', () => {
  it('distinguishes otherwise identical anonymous invalid controls and alert nodes', () => {
    const source = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
    const progress = source.slice(
      source.indexOf('async function inspectBrowserFormProgress'),
      source.indexOf('async function collectBrowserValidationErrors')
    );
    expect(progress).toContain(".filter(visible).map((element, index) => identity(element) + '|' + index)");
    expect(progress).toContain("identity(element) + '|' + index + '|' + clean(element.textContent ?? '')");
  });
});


describe('localized classifier signal precedence', () => {
  it('keeps input type and autocomplete signals stronger than localized labels', () => {
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'email', label: 'Nombre' })).toBe('email');
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'tel', label: 'Nombre' })).toBe('phone');
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', autocomplete: 'family-name', label: 'Prénom' })).toBe('lastName');
    expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', autocomplete: 'given-name', label: 'Apellido' })).toBe('firstName');
  });
});


describe('profile date control normalization', () => {
  it('converts partial textual dates to month input values', () => {
    for (const [source, expected] of [
      ['Jan 2020', '2020-01'],
      ['January 2020', '2020-01'],
      ['2020-01-15', '2020-01'],
      ['01/2020', '2020-01'],
      ['2020/01', '2020-01']
    ] as const) {
      expect(parseProfileMonthYear(source)).toBe(expected);
      expect(formatProfileDateForControl('experienceStartDate', source, 'month', 'Employment start date', '')).toBe(expected);
    }
  });

  it('formats explicit MM/YYYY text fields without guessing unsupported date formats', () => {
    expect(formatProfileDateForControl('experienceStartDate', 'Jan 2020', 'text', 'Start date (MM/YYYY)', '')).toBe('01/2020');
    expect(formatProfileDateForControl('experienceStartDate', 'Jan 2020', 'text', 'Start date', 'MM/YYYY')).toBe('01/2020');
    expect(formatProfileDateForControl('experienceStartDate', '2020', 'month', 'Start date', '')).toBeNull();
    expect(formatProfileDateForControl('experienceStartDate', '32/2020', 'month', 'Start date', '')).toBeNull();
  });

  it('keeps full-date inputs ISO-only and abstains on Present end dates', () => {
    expect(formatProfileDateForControl('experienceStartDate', '2020-01-15', 'date', 'Start date', '')).toBe('2020-01-15');
    expect(formatProfileDateForControl('experienceStartDate', 'Jan 2020', 'date', 'Start date', '')).toBeNull();
    expect(formatProfileDateForControl('experienceEndDate', 'Present', 'date', 'End date', '')).toBeNull();
    expect(formatProfileDateForControl('educationEndDate', 'Current', 'text', 'End date', '')).toBeNull();
  });
});


describe('date field type classification', () => {
  it('classifies month inputs when their labels identify employment date fields', () => {
    expect(classifyConfirmedProfileField({
      tagName: 'input',
      type: 'month',
      label: 'Employment start date'
    })).toBe('experienceStartDate');
    expect(classifyConfirmedProfileField({
      tagName: 'input',
      type: 'month',
      label: 'Education graduation date'
    })).toBe('educationGraduationDate');
  });

  it('does not infer a date field from an unqualified month control', () => {
    expect(classifyConfirmedProfileField({
      tagName: 'input',
      type: 'month',
      label: 'Month'
    })).toBeNull();
  });

  it('does not let punctuation elsewhere in a label override its explicit month format', () => {
    expect(formatProfileDateForControl(
      'experienceStartDate',
      'Jan 2020',
      'text',
      'Work-history start date (MM/YYYY)',
      ''
    )).toBe('01/2020');
    expect(formatProfileDateForControl(
      'experienceStartDate',
      'Jan 2020',
      'text',
      'Start date (MM-YYYY)',
      ''
    )).toBe('01-2020');
  });
});


describe('split month and year select matching', () => {
  it('matches month options by numeric value or English month alias only for month controls', () => {
    const monthControl = {
      tagName: 'select',
      type: 'select',
      name: 'employment_0_start_month',
      label: 'Employment start month'
    };
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', 'January', '1', monthControl)).toBe(true);
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', '01', '01', monthControl)).toBe(true);
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', 'February', '2', monthControl)).toBe(false);
  });

  it('matches four-digit years only for explicitly identified year controls', () => {
    const yearControl = {
      tagName: 'select',
      type: 'select',
      name: 'employment_0_start_year',
      label: 'Employment start year'
    };
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', '2020', '2020', yearControl)).toBe(true);
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', '2021', '2021', yearControl)).toBe(false);
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', '2020', '2020')).toBe(false);
  });

  it('does not infer month or year matches from an ambiguous date selector', () => {
    const dateControl = {
      tagName: 'select',
      type: 'select',
      name: 'employment_0_start_date',
      label: 'Employment start date'
    };
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', 'January', '1', dateControl)).toBe(false);
    expect(confirmedProfileOptionMatches('experienceStartDate', 'Jan 2020', '2020', '2020', dateControl)).toBe(false);
  });
});


describe('date autofill abstention guidance', () => {
  it('distinguishes ongoing dates and unrecognized date formats from missing profile data', () => {
    const source = readFileSync(new URL('./browser-assistance-autofill.ts', import.meta.url), 'utf8');
    expect(source).toContain('This profile record is ongoing. Mark the employer’s currently-employed checkbox');
    expect(source).toContain('The confirmed profile date does not match this employer control’s format. Enter it manually.');
  });
});


describe('reviewed application answer vault access', () => {
  it('requires an unlocked vault without applying the short credential reauthentication window', () => {
    const source = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
    const fill = source.slice(
      source.indexOf('export async function fillReviewedApplicationAnswersForSession'),
      source.indexOf('export async function getApplicationBrowserQuestionsForSession')
    );
    expect(fill).toContain('runtime.isVaultUnlocked()');
    expect(fill).toContain('listApplicationAnswerDrafts(applicationId)');
    expect(fill).not.toContain('requireRecentVaultAuthentication');
    expect(fill).not.toContain('VAULT_REAUTH_REQUIRED');
  });

  it('does not share current-employer or job-title answers across applications', () => {
    expect(getReusableApplicationQuestionKey('Who is your current or previous employer?', 'Stripe')).toBeNull();
    expect(getReusableApplicationQuestionKey('What is your current or previous job title?', 'Stripe')).toBeNull();
    expect(getReusableApplicationQuestionKey('Have you ever been employed by Stripe or a Stripe affiliate?', 'Stripe'))
      .toMatch(/^question-[a-f0-9]{20}$/);
  });
});

describe('typed browser assistance errors', () => {
  it('exposes stable codes independently of message wording', () => {
    expect(new BrowserAssistanceError('Changed wording', 423, 'VAULT_LOCKED').code).toBe('VAULT_LOCKED');
    expect(new BrowserAssistanceError('Changed wording', 409, 'UPLOAD_CONTROLS_MISSING').code).toBe('UPLOAD_CONTROLS_MISSING');
    expect(new BrowserAssistanceError('Other error', 400).code).toBe('BROWSER_ASSISTANCE_FAILED');
  });
});


describe('confirmed profile classifier deny-list golden cases', () => {
  it('abstains on names belonging to other people or alternate identities', () => {
    const labels = [
      "Referrer's name",
      "Maiden name",
      "Former name",
      "Previous name",
      "Other name",
      "Alias",
      "Nickname",
      "Spouse name",
      "Parent name",
      "Guardian name",
      "Relative name",
      "Friend name",
      "Colleague name",
      "Preferred name"
    ];
    for (const label of labels) {
      expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label })).toBeNull();
    }
  });

  it('does not reuse the applicant email, phone, or URL for secondary and third-party contact fields', () => {
    const cases = [
      { tagName: 'input', type: 'email', label: "Referrer's email" },
      { tagName: 'input', type: 'email', label: 'Other email' },
      { tagName: 'input', type: 'email', label: 'Previous email' },
      { tagName: 'input', type: 'tel', label: 'Reference phone' },
      { tagName: 'input', type: 'tel', label: 'Other phone' },
      { tagName: 'input', type: 'tel', label: 'Former phone' },
      { tagName: 'input', type: 'url', label: 'Other URL' },
      { tagName: 'input', type: 'url', label: 'Previous website' },
      { tagName: 'input', type: 'url', label: 'Reference URL' }
    ] as const;
    for (const field of cases) expect(classifyConfirmedProfileField(field)).toBeNull();
  });

  it('keeps canonical field recognition stable under case, whitespace, and required-marker changes', () => {
    const cases: Array<[string, ReturnType<typeof classifyConfirmedProfileField>]> = [
      ['First name', 'firstName'],
      ['Last name', 'lastName'],
      ['Full name', 'fullName'],
      ['Email address', 'email'],
      ['Phone number', 'phone'],
      ['Current city', 'city'],
      ['Current state', 'state'],
      ['Current postal code', 'postalCode'],
      ['Country of residence', 'country'],
      ['Current or previous employer', 'employer'],
      ['Current or previous job title', 'jobTitle'],
      ['How did you hear about us?', 'applicationSource']
    ];
    for (const [label, expected] of cases) {
      const variants = [
        label,
        label.toUpperCase(),
        '  ' + label.replace(/ /g, '   ') + '  ',
        label + ' *'
      ];
      for (const variant of variants) {
        expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label: variant })).toBe(expected);
      }
    }
  });

  it('does not allow polarity changes to turn screening or eligibility prompts into profile fields', () => {
    const prompts = [
      'Are you authorized to work in this location?',
      'Are you not authorized to work in this location?',
      'Will you require visa sponsorship?',
      'Will you not require visa sponsorship?',
      'Have you previously worked for this employer?',
      'Have you never worked for this employer?'
    ];
    for (const label of prompts) {
      expect(classifyConfirmedProfileField({ tagName: 'input', type: 'text', label })).toBeNull();
    }
  });
});


describe('confirmed profile classifier URL deny-list', () => {
  it('does not reuse the applicant portfolio URL for another person or an alternate website', () => {
    for (const label of [
      'Previous website',
      'Former website',
      'Reference website',
      'Reference URL',
      'Other URL',
      'Previous URL'
    ]) {
      expect(classifyConfirmedProfileField({ tagName: 'input', type: 'url', label })).toBeNull();
    }
  });
});
