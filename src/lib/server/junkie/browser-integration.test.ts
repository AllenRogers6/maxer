import { describe, expect, it } from 'vitest';
import { buildBrowserApplicationQuestions } from '../browser-assistance-questions.js';
import type { BrowserQuestionControl } from '../browser-assistance-questions.js';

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
