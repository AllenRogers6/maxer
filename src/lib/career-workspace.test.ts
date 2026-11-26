import { describe, expect, it } from 'vitest';
import { buildCareerActionPlan, CAREER_INTERVIEW_QUESTIONS, CAREER_PLAN_TASK_IDS, summarizeCareerTaskRatings } from './career-workspace.js';

describe('career action planning', () => {
  it('builds a complete checklist and uses occupation-specific evidence', () => {
    const tasks = buildCareerActionPlan({
      onetCode: '29-1141.00',
      soc: '29-1141',
      title: 'Registered Nurses',
      typicalEducation: "Bachelor's degree",
      relatedWorkExperience: 'None',
      typicalOnTheJobTraining: 'None',
      tasks: [{ text: 'Monitor, record, and report symptoms or changes in patients’ conditions.', type: 'Core' }]
    }, { title: 'Open RN nursing textbooks', url: 'https://example.org/open-rn' });

    expect(tasks.map((task) => task.id)).toEqual(CAREER_PLAN_TASK_IDS);
    expect(tasks.find((task) => task.id === 'requirements')?.description).toContain('state licensing');
    expect(tasks.find((task) => task.id === 'foundation')?.description).toContain('Open RN nursing textbooks');
    expect(tasks.find((task) => task.id === 'practice')?.description).toContain('Monitor, record, and report symptoms');
    expect(tasks.find((task) => task.id === 'practice')?.description).toContain('required training and supervision');
    expect(tasks.find((task) => task.id === 'evidence')?.title).toBe('Build evidence of your skills');
  });

  it('summarizes personal reactions without turning them into a job-fit score', () => {
    expect(summarizeCareerTaskRatings({
      'Review reports': 'appealing',
      'Speak to clients': 'unsure',
      'Lift heavy objects': 'not-for-me'
    })).toEqual({ appealing: 1, unsure: 1, notForMe: 1, rated: 3 });
    expect(summarizeCareerTaskRatings({})).toEqual({ appealing: 0, unsure: 0, notForMe: 0, rated: 0 });
  });

  it('adds supervision cautions for hands-on occupations and provides interview prompts', () => {
    const tasks = buildCareerActionPlan({
      onetCode: '47-2111.00',
      soc: '47-2111',
      title: 'Electricians',
      typicalEducation: 'High school diploma',
      relatedWorkExperience: 'None',
      typicalOnTheJobTraining: 'Apprenticeship',
      tasks: [{ text: 'Install electrical wiring and equipment.', type: 'Core' }]
    });

    expect(tasks.find((task) => task.id === 'practice')?.description).toContain('approved training and supervision');
    expect(tasks.find((task) => task.id === 'evidence')?.title).toBe('Document supervised skills');
    expect(CAREER_INTERVIEW_QUESTIONS.length).toBeGreaterThanOrEqual(6);
  });
});
