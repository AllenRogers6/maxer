export const CAREER_INTERESTS = [
  { code: 'R', label: 'Realistic', description: 'Hands-on work with tools, equipment, materials, or the outdoors.' },
  { code: 'I', label: 'Investigative', description: 'Research, analysis, science, and solving complex problems.' },
  { code: 'A', label: 'Artistic', description: 'Design, writing, creativity, and original expression.' },
  { code: 'S', label: 'Social', description: 'Teaching, helping, supporting, and working closely with people.' },
  { code: 'E', label: 'Enterprising', description: 'Leading, persuading, organizing, and building initiatives.' },
  { code: 'C', label: 'Conventional', description: 'Organizing information, working with details, and improving processes.' }
] as const;

export type CareerInterestCode = typeof CAREER_INTERESTS[number]['code'];
export const CAREER_WORK_VALUES = [
  { code: 'achievement', label: 'Achievement', description: 'Doing meaningful work and seeing the results of your effort.' },
  { code: 'independence', label: 'Independence', description: 'Having autonomy, responsibility, and room to make decisions.' },
  { code: 'recognition', label: 'Recognition', description: 'Advancement, recognition, status, and opportunities to lead.' },
  { code: 'relationships', label: 'Relationships', description: 'Helpful coworkers, service to others, and positive interactions.' },
  { code: 'support', label: 'Support', description: 'Fair management, dependable policies, and supportive leadership.' },
  { code: 'workingConditions', label: 'Working conditions', description: 'Security, compensation, schedule, and a comfortable work environment.' }
] as const;
export type CareerWorkValueCode = typeof CAREER_WORK_VALUES[number]['code'];
export const CAREER_VALUE_QUESTIONS = CAREER_WORK_VALUES.map((value) => ({
  id: value.code,
  code: value.code,
  text: 'How important is ' + value.description.charAt(0).toLowerCase() + value.description.slice(1)
}));
export type CareerPriority = 'interest' | 'pay' | 'growth' | 'openings' | 'shorter-training';
export type CareerEducationLevel = 'no-credential' | 'high-school' | 'some-college' | 'certificate' | 'associate' | 'bachelor' | 'graduate';
export type CareerTrainingCommitment = 'none' | 'under-year' | 'one-two-years' | 'four-years' | 'graduate' | 'open';

export const CAREER_QUESTION_GROUPS = [
  {
    code: 'R',
    title: 'Practical and hands-on',
    questions: [
      { id: 'r1', text: 'Building, repairing, or assembling physical things sounds satisfying.' },
      { id: 'r2', text: 'I would enjoy using tools, machines, or technical equipment.' },
      { id: 'r3', text: 'I like work that involves moving around or being outdoors.' },
      { id: 'r4', text: 'I would rather make, fix, or operate something than only talk about it.' },
      { id: 'r5', text: 'I would enjoy troubleshooting equipment and finding the cause of a mechanical problem.' },
      { id: 'r6', text: 'I like working with physical materials where safety and precision matter.' }
    ]
  },
  {
    code: 'I',
    title: 'Research and problem-solving',
    questions: [
      { id: 'i1', text: 'I enjoy investigating why something happens and finding evidence.' },
      { id: 'i2', text: 'Working with data, patterns, numbers, or detailed information interests me.' },
      { id: 'i3', text: 'I like diagnosing difficult problems and figuring out how systems work.' },
      { id: 'i4', text: 'I would enjoy learning deeply about scientific, technical, or complex subjects.' },
      { id: 'i5', text: 'I enjoy comparing several explanations before deciding which is best supported.' },
      { id: 'i6', text: 'I would enjoy learning specialized tools or methods to answer difficult questions.' }
    ]
  },
  {
    code: 'A',
    title: 'Creative and expressive',
    questions: [
      { id: 'a1', text: 'I enjoy designing visuals, products, spaces, or experiences.' },
      { id: 'a2', text: 'Writing, storytelling, or communicating ideas creatively appeals to me.' },
      { id: 'a3', text: 'I like making things that are original, expressive, or visually interesting.' },
      { id: 'a4', text: 'I prefer having room to experiment instead of following one fixed method.' },
      { id: 'a5', text: 'I like revising creative work based on feedback until it communicates clearly.' },
      { id: 'a6', text: 'I enjoy presenting or performing creative work for an audience.' }
    ]
  },
  {
    code: 'S',
    title: 'People and helping',
    questions: [
      { id: 's1', text: 'I enjoy teaching, explaining, or helping someone learn a new skill.' },
      { id: 's2', text: 'Supporting people through a difficult situation feels meaningful.' },
      { id: 's3', text: 'I would enjoy work involving care, service, coaching, or guidance.' },
      { id: 's4', text: 'I like listening, communicating, and working through problems with others.' },
      { id: 's5', text: 'I can stay patient when someone needs repeated explanations or support.' },
      { id: 's6', text: 'I would enjoy adapting my communication to people with different needs.' }
    ]
  },
  {
    code: 'E',
    title: 'Leadership and influence',
    questions: [
      { id: 'e1', text: 'I enjoy taking the lead and helping a group reach a goal.' },
      { id: 'e2', text: 'Presenting ideas, persuading, negotiating, or selling appeals to me.' },
      { id: 'e3', text: 'I like starting projects, businesses, or initiatives and making them happen.' },
      { id: 'e4', text: 'I am comfortable making decisions, setting direction, and taking responsibility.' },
      { id: 'e5', text: 'I enjoy setting measurable goals and tracking progress toward them.' },
      { id: 'e6', text: 'I am comfortable building relationships and persuading others to support an idea.' }
    ]
  },
  {
    code: 'C',
    title: 'Structure and organization',
    questions: [
      { id: 'c1', text: 'I enjoy keeping records, schedules, files, or information organized.' },
      { id: 'c2', text: 'I like careful work where accuracy and attention to detail matter.' },
      { id: 'c3', text: 'Following clear processes and making them more efficient appeals to me.' },
      { id: 'c4', text: 'I would enjoy working with budgets, measurements, lists, or structured data.' },
      { id: 'c5', text: 'I like finding errors and checking information against clear standards.' },
      { id: 'c6', text: 'I enjoy learning structured systems and following procedures accurately.' }
    ]
  }
] as const;

export const CAREER_QUESTION_COUNT = CAREER_QUESTION_GROUPS.reduce((total, group) => total + group.questions.length, 0);
export const CAREER_TOTAL_QUESTION_COUNT = CAREER_QUESTION_COUNT + CAREER_WORK_VALUES.length;
export const CAREER_RATING_LABELS = ['Not at all', 'A little', 'Not sure', 'Interested', 'Very interested'] as const;
export const CAREER_IMPORTANCE_LABELS = ['Not important', 'Slightly important', 'Moderately important', 'Very important', 'Essential'] as const;
export const CAREER_EDUCATION_OPTIONS: Array<{ value: CareerEducationLevel; label: string }> = [
  { value: 'no-credential', label: 'No diploma or credential yet' },
  { value: 'high-school', label: 'High school diploma or GED' },
  { value: 'some-college', label: 'Some college, no degree' },
  { value: 'certificate', label: 'Trade school or certificate' },
  { value: 'associate', label: 'Associate degree' },
  { value: 'bachelor', label: "Bachelor's degree" },
  { value: 'graduate', label: 'Graduate or professional degree' }
];
export const CAREER_TRAINING_OPTIONS: Array<{ value: CareerTrainingCommitment; label: string }> = [
  { value: 'none', label: 'I want to start with what I know now' },
  { value: 'under-year', label: 'A few months to about one year' },
  { value: 'one-two-years', label: 'One to two years' },
  { value: 'four-years', label: 'Up to four years' },
  { value: 'graduate', label: 'Graduate or professional study is possible' },
  { value: 'open', label: 'I am open to different paths' }
];
export const CAREER_PRIORITY_OPTIONS: Array<{ value: CareerPriority; label: string }> = [
  { value: 'interest', label: 'Enjoying the day-to-day work' },
  { value: 'pay', label: 'Higher earning potential' },
  { value: 'growth', label: 'Strong projected growth' },
  { value: 'openings', label: 'Many expected job openings' },
  { value: 'shorter-training', label: 'A shorter or more affordable path into the field' }
];

export interface CareerAssessmentAnswers {
  ratings: Record<string, number>;
  workValues?: Record<CareerWorkValueCode, number>;
  educationLevel: CareerEducationLevel;
  trainingCommitment: CareerTrainingCommitment;
  minimumAnnualPay: number;
  priority: CareerPriority;
}

export type CareerInterestProfile = Record<CareerInterestCode, number>;

const validEducation = new Set(CAREER_EDUCATION_OPTIONS.map((option) => option.value));
const validTraining = new Set(CAREER_TRAINING_OPTIONS.map((option) => option.value));
const validPriorities = new Set(CAREER_PRIORITY_OPTIONS.map((option) => option.value));
const questionIds = CAREER_QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => question.id));

export function validateCareerAssessmentAnswers(value: unknown): value is CareerAssessmentAnswers {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const input = value as Record<string, unknown>;
  if (!input.ratings || typeof input.ratings !== 'object' || Array.isArray(input.ratings)) return false;
  const ratings = input.ratings as Record<string, unknown>;
  if (Object.keys(ratings).length !== questionIds.length || questionIds.some((id) => typeof ratings[id] !== 'number' || !Number.isInteger(ratings[id]) || Number(ratings[id]) < 1 || Number(ratings[id]) > 5)) return false;
  const workValues = input.workValues;
  const validWorkValues = workValues === undefined || Boolean(workValues && typeof workValues === 'object' &&
    !Array.isArray(workValues) && Object.keys(workValues).length === CAREER_WORK_VALUES.length &&
    CAREER_WORK_VALUES.every((value) => Number.isInteger((workValues as Record<string, unknown>)[value.code]) &&
      Number((workValues as Record<string, unknown>)[value.code]) >= 1 &&
      Number((workValues as Record<string, unknown>)[value.code]) <= 5));
  return validWorkValues &&
    validEducation.has(input.educationLevel as CareerEducationLevel) &&
    validTraining.has(input.trainingCommitment as CareerTrainingCommitment) &&
    validPriorities.has(input.priority as CareerPriority) &&
    typeof input.minimumAnnualPay === 'number' &&
    Number.isInteger(input.minimumAnnualPay) &&
    input.minimumAnnualPay >= 0 &&
    input.minimumAnnualPay <= 400000 &&
    Object.keys(input).every((key) => ['ratings', 'workValues', 'educationLevel', 'trainingCommitment', 'minimumAnnualPay', 'priority'].includes(key));
}

export function normalizeCareerAssessmentAnswers(answers: CareerAssessmentAnswers): CareerAssessmentAnswers {
  const workValues = Object.fromEntries(CAREER_WORK_VALUES.map((value) => [
    value.code,
    answers.workValues?.[value.code] ?? 3
  ])) as Record<CareerWorkValueCode, number>;
  return { ...answers, workValues };
}

export function calculateWorkValueFit(
  preferences: Partial<Record<CareerWorkValueCode, number>> | undefined,
  occupation: Partial<Record<CareerWorkValueCode, number>>
): number | null {
  if (!preferences || CAREER_WORK_VALUES.some((value) => !Number.isFinite(preferences[value.code]))) return null;
  if (CAREER_WORK_VALUES.some((value) => !Number.isFinite(occupation[value.code]))) return null;
  const difference = CAREER_WORK_VALUES.reduce((sum, value) => {
    const preferred = (Number(preferences[value.code]) - 1) / 4;
    const occupational = (Number(occupation[value.code]) - 1) / 6;
    return sum + Math.abs(preferred - occupational);
  }, 0) / CAREER_WORK_VALUES.length;
  return Math.round((1 - difference) * 100);
}

export function calculateInterestProfile(ratings: Record<string, number>): CareerInterestProfile {
  const result = {} as CareerInterestProfile;
  for (const group of CAREER_QUESTION_GROUPS) {
    const values = group.questions.map((question) => ratings[question.id]);
    const validValues = values.filter((value): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5);
    if (validValues.length !== values.length) throw new Error('Complete every career interest question before continuing.');
    result[group.code] = Math.round((validValues.reduce((sum, value) => sum + value, 0) / validValues.length) * 100) / 100;
  }
  return result;
}

export function educationLevelValue(level: CareerEducationLevel): number {
  return ({ 'no-credential': 0, 'high-school': 1, 'some-college': 2, certificate: 2, associate: 3, bachelor: 4, graduate: 6 })[level];
}

export function maximumEducationForTraining(commitment: CareerTrainingCommitment): number {
  return ({ none: 1, 'under-year': 2, 'one-two-years': 3, 'four-years': 4, graduate: 6, open: 6 })[commitment];
}

export function educationRequirementLevel(value: string | null | undefined): number | null {
  if (!value) return null;
  const normalized = value.toLowerCase();
  if (/no formal educational credential/.test(normalized)) return 0;
  if (/high school|ged/.test(normalized)) return 1;
  if (/postsecondary nondegree|postsecondary.*award|certificate/.test(normalized)) return 2;
  if (/some college/.test(normalized)) return 2;
  if (/associate/.test(normalized)) return 3;
  if (/bachelor/.test(normalized)) return 4;
  if (/master/.test(normalized)) return 5;
  if (/doctoral|professional degree/.test(normalized)) return 6;
  return null;
}

export function pearsonInterestMatch(
  person: CareerInterestProfile,
  occupation: Partial<CareerInterestProfile>
): number {
  const codes = CAREER_INTERESTS.map((interest) => interest.code);
  if (codes.some((code) => !Number.isFinite(occupation[code]))) return 0;
  const a = codes.map((code) => person[code]);
  const b = codes.map((code) => occupation[code]!);
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  const numerator = a.reduce((sum, value, index) => sum + (value - meanA) * (b[index]! - meanB), 0);
  const denominatorA = Math.sqrt(a.reduce((sum, value) => sum + (value - meanA) ** 2, 0));
  const denominatorB = Math.sqrt(b.reduce((sum, value) => sum + (value - meanB) ** 2, 0));
  if (!denominatorA || !denominatorB) return 50;
  return Math.round(Math.max(0, Math.min(100, (numerator / (denominatorA * denominatorB) + 1) * 50)));
}

export interface CareerRoiEstimate {
  annualPayDifference: number;
  paybackYears: number | null;
  fiveYearNetDifference: number;
  tenYearNetDifference: number;
}

export function calculateCareerRoi(
  medianAnnualWage: number,
  currentAnnualIncome: number,
  totalTrainingCost: number
): CareerRoiEstimate {
  const safe = (value: number, maximum: number) => Number.isFinite(value) ? Math.max(0, Math.min(maximum, value)) : 0;
  const wage = safe(medianAnnualWage, 1_000_000);
  const income = safe(currentAnnualIncome, 1_000_000);
  const cost = safe(totalTrainingCost, 500_000);
  const annualPayDifference = wage - income;
  return {
    annualPayDifference,
    paybackYears: cost === 0 ? 0 : annualPayDifference > 0 ? cost / annualPayDifference : null,
    fiveYearNetDifference: annualPayDifference * 5 - cost,
    tenYearNetDifference: annualPayDifference * 10 - cost
  };
}
