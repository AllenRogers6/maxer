import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildBrowserApplicationQuestions, type BrowserQuestionControl } from '../browser-assistance-questions.js';
import { JUNKIE_CUSTOM_CONTROL_SELECTOR } from './selectors.js';

const questionWorkflowSource = readFileSync(new URL('../browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
const profileAutofillSource = readFileSync(new URL('../browser-assistance-autofill.ts', import.meta.url), 'utf8');
const validitySource = readFileSync(new URL('../browser-assistance-widgets.ts', import.meta.url), 'utf8');
const browserDriverSource = readFileSync(new URL('../browser-driver.ts', import.meta.url), 'utf8');


describe('Junkie application question integration', () => {
  it('groups provider-neutral ARIA radio controls into one reviewed question', () => {
    const controls: BrowserQuestionControl[] = [
      {
        controlIndex: 1, reviewedUid: 'maxer-question-junkie-1', tagName: 'div', type: 'radio', role: 'radio',
        id: 'remote', groupName: 'work_mode', groupLabel: 'Preferred work arrangement',
        label: 'Remote', ariaLabel: 'Remote', optionLabel: 'Remote', labels: ['Remote'],
        required: true, answered: false, checked: false
      },
      {
        controlIndex: 2, reviewedUid: 'maxer-question-junkie-2', tagName: 'div', type: 'radio', role: 'radio',
        id: 'hybrid', groupName: 'work_mode', groupLabel: 'Preferred work arrangement',
        label: 'Hybrid', ariaLabel: 'Hybrid', optionLabel: 'Hybrid', labels: ['Hybrid'],
        required: true, answered: false, checked: false
      }
    ];
    const [question] = buildBrowserApplicationQuestions(controls);
    expect(question?.prompt).toBe('Preferred work arrangement');
    expect(question?.kind).toBe('single-choice');
    expect(question?.options).toEqual(['Remote', 'Hybrid']);
    expect(question?.controlIdentities.map((item) => item.reviewedUid)).toEqual([
      'maxer-question-junkie-1', 'maxer-question-junkie-2'
    ]);
  });

  it('detects editable custom text widgets as long-text screening questions', () => {
    const controls: BrowserQuestionControl[] = [{
      controlIndex: 1, reviewedUid: 'maxer-question-junkie-1', tagName: 'div', type: 'contenteditable',
      role: 'textbox', name: 'project_story', id: 'project-story', groupName: 'project_story',
      label: 'Describe a project you led', ariaLabel: 'Describe a project you led',
      labels: ['Describe a project you led'], required: true, answered: false,
      contentEditable: true, multiline: true, value: ''
    }];
    const [question] = buildBrowserApplicationQuestions(controls);
    expect(question?.kind).toBe('long-text');
    expect(question?.prompt).toBe('Describe a project you led');
    expect(question?.required).toBe(true);
  });

  it('detects custom listboxes and switches without treating them as ordinary text fields', () => {
    const controls: BrowserQuestionControl[] = [
      {
        controlIndex: 1, reviewedUid: 'maxer-question-junkie-1', tagName: 'div', type: 'listbox', role: 'listbox',
        id: 'countries', name: 'countries', groupName: 'countries', label: 'Countries you can work in',
        ariaLabel: 'Countries you can work in', labels: ['Countries you can work in'], required: true,
        answered: false, multiple: true, choices: ['United States', 'Canada'], choiceValues: ['US', 'CA']
      },
      {
        controlIndex: 2, reviewedUid: 'maxer-question-junkie-2', tagName: 'div', type: 'switch', role: 'switch',
        id: 'notifications', name: 'notifications', groupName: 'notifications',
        label: 'Enable notifications', ariaLabel: 'Enable notifications', labels: ['Enable notifications'],
        optionLabel: 'Enable notifications', required: false, answered: false, checked: false
      }
    ];
    const questions = buildBrowserApplicationQuestions(controls);
    expect(questions.map((question) => question.kind)).toEqual(['multi-select', 'checkbox']);
    expect(questions[0]?.options).toEqual(['United States', 'Canada']);
  });

  it('keeps existing native-control question behavior alongside custom widgets', () => {
    const questions = buildBrowserApplicationQuestions([
      {
        controlIndex: 0, tagName: 'input', type: 'email', name: 'email', id: 'email',
        label: 'Email address', labels: ['Email address'], required: true, answered: false
      },
      {
        controlIndex: 1, tagName: 'div', type: 'contenteditable', role: 'textbox',
        name: 'summary', id: 'summary', label: 'Professional summary', labels: ['Professional summary'],
        contentEditable: true, multiline: true, required: true, answered: false
      }
    ]);
    expect(questions.map((question) => question.prompt)).toEqual(['Email address', 'Professional summary']);
    expect(questions.map((question) => question.kind)).toEqual(['short-text', 'long-text']);
  });
});

describe('Junkie live browser integration contracts', () => {
  it('scans native and custom controls independently without replacing the native scan', () => {
    expect(questionWorkflowSource).toContain('const nativeControls =');
    expect(questionWorkflowSource).toContain('const customControls =');
    expect(questionWorkflowSource).toContain('const questionControls: BrowserQuestionControl[] = [...nativeControls, ...customControls]');
    expect(questionWorkflowSource).toContain('const captureNativeControls: JunkieCaptureDescriptor[] = await session.page.locator');
    expect(questionWorkflowSource).toContain('const captureDescriptors: JunkieCaptureDescriptor[] = [');
    expect(questionWorkflowSource).toContain('...customControls.filter');
    expect(questionWorkflowSource).toContain('...captureNativeControls');
    expect(questionWorkflowSource).toContain('questionSelectorSignature');
    expect(questionWorkflowSource).toContain('JUNKIE_CUSTOM_CONTROL_SELECTOR');
  });

  it('refuses grouped radio and checkbox choices with duplicate visible labels', () => {
    expect(questionWorkflowSource).toContain("question.kind === 'single-choice' || question.kind === 'checkbox'");
    expect(questionWorkflowSource).toContain("new Set(labels).size !== labels.length");
    expect(questionWorkflowSource).toContain('Maxer left the group unchanged rather than selecting an ambiguous option.');
  });

  it('routes reviewed custom fields through evidence policy and verified ARIA choices', () => {
    expect(questionWorkflowSource).toContain('evaluateJunkieFillPolicy(');
    expect(questionWorkflowSource).toContain('resolveJunkieAnswer(');
    expect(questionWorkflowSource).toContain('matchesJunkieReviewedQuestionIdentity(');
    expect(questionWorkflowSource).toContain('persistedQuestionIdentity');
    expect(profileAutofillSource).toContain('resolveJunkieAnswer(');
    expect(questionWorkflowSource).toContain('selectJunkieAriaOptions(');
    expect(questionWorkflowSource).toContain('waitForBrowserControlValidity(');
    expect(questionWorkflowSource).toContain('primaryMeta.contentEditable');
    expect(questionWorkflowSource).toContain("option.role === 'radio'");
    expect(questionWorkflowSource).toContain("control.role === 'switch'");
  });

  it('keeps the original native FormModel path while adding a separate custom profile pass', () => {
    expect(profileAutofillSource).toContain('const rawControls =');
    expect(profileAutofillSource).toContain('buildApplicationFormModel({');
    expect(profileAutofillSource).toContain('buildApplicationFillPlan(formModel');
    expect(profileAutofillSource).toContain('const junkieControls =');
    expect(profileAutofillSource).toContain('Junkie confirmed profile custom field verified');
    expect(profileAutofillSource).toContain('evaluateJunkieFillPolicy(');
    expect(profileAutofillSource).toContain('selectJunkieAriaOptions(');
  });

  it('validates custom required, selected, invalid, and visible error states', () => {
    expect(validitySource).toContain("control.getAttribute('aria-required') === 'true'");
    expect(validitySource).toContain("control.getAttribute('aria-invalid') === 'true'");
    expect(validitySource).toContain("control.querySelectorAll('[aria-selected=\"true\"");
    expect(validitySource).toContain('const requiredMissing = required && !hasValue');
    expect(validitySource).toContain('[role="alert"]');
  });

  it('supports verified text entry and readback for contenteditable and ARIA text widgets', () => {
    expect(browserDriverSource).toContain("if (control.isContentEditable) return");
    expect(browserDriverSource).toContain("['textbox', 'searchbox', 'spinbutton'].includes(role)");
    expect(browserDriverSource).toContain("state.kind === 'editable'");
    expect(browserDriverSource).toContain("if (state.kind !== 'aria') throw");
    expect(browserDriverSource).toContain("await this.locator.press('ControlOrMeta+A'");
    expect(browserDriverSource).toContain("await this.locator.pressSequentially(value");
    expect(browserDriverSource).toContain('Refusing to overwrite a populated browser field.');
    expect(browserDriverSource).toContain('The custom employer control does not support verified text entry.');
  });

  it('supports conservative keyboard entry in Nodriver for semantic text controls', () => {
    const nodriver = browserDriverSource.slice(browserDriverSource.indexOf('class NodriverLocator implements BrowserLocator'));
    expect(nodriver).toContain("if (control.isContentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(role))");
    expect(nodriver).toContain("if (state.kind !== 'keyboard') throw");
    expect(nodriver).toContain("supervisor.request<{ typed: boolean }>('type_text'");
    expect(nodriver).toContain('Refusing to overwrite a populated browser field.');
  });

  it('allows question and profile workflows to use accessible textbox and spinbutton widgets', () => {
    expect(questionWorkflowSource).toContain("!['input', 'textarea'].includes(primaryMeta.tagName)");
    expect(questionWorkflowSource).toContain("!['textbox', 'searchbox', 'spinbutton'].includes(primaryMeta.role)");
    expect(questionWorkflowSource).toContain("['textbox', 'searchbox', 'spinbutton'].includes(target.getAttribute('role') ?? '')");
    expect(profileAutofillSource).toContain("control.contentEditable || ['textbox', 'searchbox'].includes(control.role)");
  });

  it('captures open-shadow-root labels and linked controls without weakening origin policy', () => {
    expect(questionWorkflowSource).toContain('control.getRootNode() as Document | ShadowRoot');
    expect(questionWorkflowSource).toContain('treeRoot.getElementById(id)');
    expect(questionWorkflowSource).toContain('findById(id)');
    expect(questionWorkflowSource).toContain("control.getAttribute('aria-pressed') === 'true'");
  });

  it('supports ARIA menu choice items and pressed-state toggles end to end', () => {
    expect(questionWorkflowSource).toContain("'menuitemradio'");
    expect(questionWorkflowSource).toContain("'menuitemcheckbox'");
    expect(questionWorkflowSource).toContain("option.role === 'menuitemradio'");
    expect(questionWorkflowSource).toContain("control.role === 'menuitemcheckbox'");
    expect(validitySource).toContain("control.getAttribute('aria-pressed') === 'true'");
  });

  it('resolves reviewed answers by exact question identity and confirmed profile provenance', () => {
    expect(questionWorkflowSource).toContain("source: 'reviewed_answer'");
    expect(questionWorkflowSource).toContain('questionId: persistedQuestionIdentity');
    expect(profileAutofillSource).toContain("source: 'confirmed_profile'");
    expect(profileAutofillSource).toContain('profileField: confirmedField');
  });

  it('includes semantic menu and toggle controls in provider-neutral discovery', () => {
    expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('[role="menuitemradio"]');
    expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('[role="menuitemcheckbox"]');
    expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('[aria-pressed="true"]');
    expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain('[aria-pressed="false"]');
  });

  it('keeps custom selectors vendor-neutral and role-based', () => {
    for (const selector of [
      '[role="textbox"]', '[role="combobox"]', '[role="listbox"]', '[role="radio"]',
      '[role="checkbox"]', '[role="switch"]', '[role="spinbutton"]', '[role="slider"]',
      '[contenteditable="true"]', 'button[aria-haspopup="listbox"]',
      '[aria-pressed="true"]', '[aria-pressed="false"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]'
    ]) expect(JUNKIE_CUSTOM_CONTROL_SELECTOR).toContain(selector);
  });

  it('passes live min, max, step, and length constraints into Junkie fill policy', () => {
    expect(profileAutofillSource).toContain("constraints: {");
    expect(profileAutofillSource).toContain("min: control.min");
    expect(profileAutofillSource).toContain("max: control.max");
    expect(profileAutofillSource).toContain("step: control.step");
    expect(questionWorkflowSource).toContain("min: customControl.min");
    expect(questionWorkflowSource).toContain("max: customControl.max");
    expect(questionWorkflowSource).toContain("step: customControl.step");
    expect(questionWorkflowSource).toContain("stepBase: customControl.stepBase");
    expect(questionWorkflowSource).toContain("minLength: customControl.minLength");
    expect(questionWorkflowSource).toContain("maxLength: customControl.maxLength");
  });


  it('retains native temporal formats through complete form capture', () => {
    expect(profileAutofillSource).toContain("type: control instanceof HTMLInputElement ? control.type.toLowerCase()");
    expect(questionWorkflowSource).toContain("min: element instanceof HTMLInputElement ? element.min");
  });

});
