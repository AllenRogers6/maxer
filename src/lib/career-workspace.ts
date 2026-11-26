export const CAREER_PLAN_TASK_IDS = [
  'requirements',
  'reality-check',
  'foundation',
  'practice',
  'evidence',
  'costs',
  'entry-route'
] as const;

export type CareerPlanTaskId = typeof CAREER_PLAN_TASK_IDS[number];
export const CAREER_TASK_RATINGS = ['appealing', 'unsure', 'not-for-me'] as const;
export type CareerTaskRating = typeof CAREER_TASK_RATINGS[number];
export type CareerTaskRatings = Record<string, CareerTaskRating>;

export interface CareerTaskRatingSummary {
  appealing: number;
  unsure: number;
  notForMe: number;
  rated: number;
}

export function summarizeCareerTaskRatings(ratings: CareerTaskRatings): CareerTaskRatingSummary {
  const values = Object.values(ratings);
  return {
    appealing: values.filter((value) => value === 'appealing').length,
    unsure: values.filter((value) => value === 'unsure').length,
    notForMe: values.filter((value) => value === 'not-for-me').length,
    rated: values.length
  };
}


export interface CareerPlanTask {
  id: CareerPlanTaskId;
  title: string;
  description: string;
}

export interface CareerWorkspaceSummary {
  occupationCode: string;
  completedTaskIds: CareerPlanTaskId[];
  taskRatings: CareerTaskRatings;
  notes: string;
  savedAt: string;
  updatedAt: string;
  career: {
    soc: string;
    onetCode: string;
    title: string;
    medianAnnualWage: number | null;
    annualMeanWage: number | null;
    growthPercent: number | null;
    annualOpenings: number | null;
    typicalEducation: string | null;
    relatedWorkExperience: string | null;
    typicalOnTheJobTraining: string | null;
    jobZone: number | null;
    assessmentMatch: { matchScore: number; interestFit: string | null } | null;
  };
}

export interface CareerPlanCareer {
  onetCode: string;
  soc: string;
  title: string;
  typicalEducation: string | null;
  relatedWorkExperience: string | null;
  typicalOnTheJobTraining: string | null;
  tasks: Array<{ text: string; type: string }>;
}

export const CAREER_INTERVIEW_QUESTIONS = [
  'What does a normal day actually look like, including the less visible tasks?',
  'Which parts of the job are most difficult for a beginner?',
  'What skills do you use every week that surprised you when you started?',
  'What is the most realistic entry route in this area?',
  'Which credentials or courses do employers genuinely recognize?',
  'What are the schedule, physical, customer-facing, and stress demands?',
  'What would you do differently if you were entering this career today?'
] as const;

export function buildCareerActionPlan(
  career: CareerPlanCareer,
  firstFreeResource?: { title: string; url: string } | null
): CareerPlanTask[] {
  const group = career.soc.slice(0, 2);
  const title = career.title.toLowerCase();
  const regulated = ['21', '23', '25', '29', '31', '33'].includes(group) ||
    /nurse|teacher|social worker|counselor|attorney|lawyer|police|firefighter|emt|paramedic|pilot/.test(title);
  const handsOn = ['17', '47', '49', '51', '53'].includes(group) ||
    /electrician|plumber|welder|mechanic|technician|carpenter|hvac|chef|cook/.test(title);
  const firstTask = career.tasks[0]?.text;
  const practiceCaution = handsOn
    ? ' Do not perform hazardous or regulated work without approved training and supervision.'
    : regulated
      ? ' Do not perform clinical, legal, safety-critical, or licensed work without required training and supervision.'
      : '';
  const entryRequirements = [
    career.typicalEducation ? 'Typical entry education: ' + career.typicalEducation + '.' : '',
    career.relatedWorkExperience && career.relatedWorkExperience !== 'None' ? 'Related experience: ' + career.relatedWorkExperience + '.' : '',
    career.typicalOnTheJobTraining ? 'Typical on-the-job training: ' + career.typicalOnTheJobTraining + '.' : ''
  ].filter(Boolean).join(' ');

  return [
    {
      id: 'requirements',
      title: 'Verify the real entry requirements',
      description: (entryRequirements ? entryRequirements + ' ' : '') +
        (regulated
          ? 'Check the exact state licensing or certification authority, approved-program rules, supervised hours, exams, and background checks before enrolling.'
          : 'Compare at least three current local job postings. Separate required qualifications from preferred skills, and confirm whether employers accept certificates, apprenticeships, portfolios, or equivalent experience.')
    },
    {
      id: 'reality-check',
      title: 'Talk to someone doing this work',
      description: 'Request a short informational interview, job shadow, open house, or community conversation. Ask about actual daily tasks, schedules, difficult parts, working conditions, and realistic entry routes.'
    },
    {
      id: 'foundation',
      title: 'Choose a no-cost starting resource',
      description: firstFreeResource
        ? 'Start with ' + firstFreeResource.title + '. Use the career guide’s free resources first and confirm that the material teaches a skill employers use.'
        : 'Use the career guide’s free resources, public libraries, and workforce programs to learn the foundations before paying for a course.'
    },
    {
      id: 'practice',
      title: 'Try one realistic job task',
      description: firstTask
        ? 'Use this O*NET task as a safe learning exercise: ' + firstTask + practiceCaution
        : 'Find a beginner exercise, simulation, public project, volunteer activity, or supervised practice opportunity that reflects the actual work.' + practiceCaution
    },
    {
      id: 'evidence',
      title: handsOn ? 'Document supervised skills' : 'Build evidence of your skills',
      description: handsOn
        ? 'Keep a record of tools, procedures, safety practices, and tasks practiced under qualified supervision. Do not claim independent competency before you are qualified.'
        : 'Create one small project, work sample, case study, writing sample, or portfolio entry that demonstrates a skill used in this occupation. Ask a practitioner for feedback.'
    },
    {
      id: 'costs',
      title: 'Check the full cost and funding options',
      description: 'Compare tuition, fees, supplies, travel, exam costs, time away from work, and completion rates. Check grants, public workforce funding, community-college options, employer-paid training, and paid apprenticeships.'
    },
    {
      id: 'entry-route',
      title: 'Choose your first realistic entry point',
      description: 'Identify a trainee, assistant, apprentice, internship, volunteer-to-paid, or entry-level route that matches your current qualifications. Update your resume with relevant evidence and apply when the required qualifications are met.'
    }
  ];
}
