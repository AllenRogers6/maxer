import { randomUUID } from 'node:crypto';
import type { CareerDetail } from './career-discovery.js';
import { getDatabase } from './db/index.js';

export type CareerLearningResourceCategory = 'course' | 'official' | 'practice' | 'community' | 'reference' | 'other';
export interface CareerLearningResource {
  id: string;
  title: string;
  url: string;
  category: CareerLearningResourceCategory;
  notes: string;
  createdAt: string;
}
export interface CareerGuideResource {
  title: string;
  url: string;
  category: string;
  description: string;
}
export interface CareerLearningGuide {
  introduction: string;
  steps: Array<{ title: string; description: string }>;
  resources: CareerGuideResource[];
  caution: string;
}
export interface CareerJobSource {
  title: string;
  url: string;
  description: string;
  market: 'local' | 'government' | 'international' | 'private' | 'apprenticeship';
  marketLabel: string;
  external: boolean;
}

const GENERAL_RESOURCES: CareerGuideResource[] = [
  { title: 'O*NET occupation profile', url: 'https://www.onetonline.org/', category: 'Official occupation data', description: 'Review tasks, skills, work activities, and related occupations.' },
  { title: 'CareerOneStop', url: 'https://www.careeronestop.org/', category: 'U.S. Department of Labor resource', description: 'Compare training options, certifications, and local career information.' },
  { title: 'Apprenticeship.gov', url: 'https://www.apprenticeship.gov/', category: 'Apprenticeships', description: 'Find registered apprenticeship pathways and earn-while-you-learn options.' },
  { title: 'Public library learning resources', url: 'https://www.worldcat.org/libraries', category: 'Local learning', description: 'Locate public libraries that may offer books, databases, workshops, and learning support.' }
];

const RESOURCES_BY_GROUP: Record<string, CareerGuideResource[]> = {
  '11': [
    { title: 'SBA Learning Platform', url: 'https://www.sba.gov/sba-learning-platform', category: 'Business and management', description: 'Free business fundamentals and management training.' },
    { title: 'OpenStax Business', url: 'https://openstax.org/subjects/business', category: 'Open textbooks', description: 'Free textbooks covering business, accounting, and management foundations.' }
  ],
  '13': [
    { title: 'AccountingCoach', url: 'https://www.accountingcoach.com/', category: 'Accounting practice', description: 'Plain-language accounting lessons, examples, and quizzes.' },
    { title: 'OpenStax Business', url: 'https://openstax.org/subjects/business', category: 'Open textbooks', description: 'Free textbooks for accounting, economics, and business fundamentals.' }
  ],
  '15': [
    { title: 'CS50 by Harvard', url: 'https://cs50.harvard.edu/x/', category: 'Computer science course', description: 'A structured introduction to computer science and programming.' },
    { title: 'freeCodeCamp', url: 'https://www.freecodecamp.org/learn/', category: 'Hands-on curriculum', description: 'Free coding exercises and projects for web development and related skills.' },
    { title: 'GitHub Skills', url: 'https://skills.github.com/', category: 'GitHub practice', description: 'Interactive projects for Git, GitHub, and collaborative development.' },
    { title: 'MDN Web Docs', url: 'https://developer.mozilla.org/', category: 'Technical documentation', description: 'Reference material and tutorials for web platform technologies.' }
  ],
  '17': [
    { title: 'MIT OpenCourseWare', url: 'https://ocw.mit.edu/', category: 'Engineering education', description: 'Free course materials in engineering, mathematics, and physical sciences.' },
    { title: 'OSHA Training', url: 'https://www.osha.gov/training', category: 'Safety training', description: 'Official workplace safety training information.' }
  ],
  '19': [
    { title: 'Khan Academy', url: 'https://www.khanacademy.org/', category: 'Foundational learning', description: 'Free practice for mathematics, science, and statistics foundations.' },
    { title: 'MIT OpenCourseWare', url: 'https://ocw.mit.edu/', category: 'Open courseware', description: 'Free university course materials in science and research subjects.' }
  ],
  '25': [
    { title: 'U.S. Department of Education', url: 'https://www.ed.gov/', category: 'Official education guidance', description: 'Review federal education programs, resources, and policy information.' },
    { title: 'Khan Academy', url: 'https://www.khanacademy.org/', category: 'Teaching resources', description: 'Free practice materials that can support lesson preparation and tutoring.' }
  ],
  '27': [
    { title: 'SAG-AFTRA Foundation', url: 'https://sagaftra.foundation/', category: 'Acting and performance', description: 'Professional development, educational programming, and conversations for performers.' },
    { title: 'National Endowment for the Arts', url: 'https://www.arts.gov/', category: 'Arts resources', description: 'Arts research, programs, and professional information.' },
    { title: 'Blender Training', url: 'https://www.blender.org/support/tutorials/', category: 'Creative tools', description: 'Free tutorials for 3D production and digital creative workflows.' }
  ],
  '29': [
    { title: 'CDC TRAIN', url: 'https://www.train.org/cdctrain/', category: 'Healthcare learning', description: 'Training opportunities from public health and healthcare partners.' },
    { title: 'NCSBN', url: 'https://www.ncsbn.org/', category: 'Nursing and licensing', description: 'Official nursing regulation and licensure information.' }
  ],
  '31': [
    { title: 'CDC TRAIN', url: 'https://www.train.org/cdctrain/', category: 'Healthcare learning', description: 'Training opportunities from public health and healthcare partners.' },
    { title: 'CareerOneStop', url: 'https://www.careeronestop.org/', category: 'Career and training search', description: 'Compare healthcare support training and credential options.' }
  ],
  '33': [
    { title: 'FEMA Emergency Management Institute', url: 'https://training.fema.gov/', category: 'Public safety training', description: 'Free independent study courses and emergency management training.' },
    { title: 'FEMA NIMS', url: 'https://www.fema.gov/emergency-managers/nims', category: 'Incident management', description: 'National Incident Management System training and guidance.' }
  ],
  '47': [
    { title: 'NCCER', url: 'https://www.nccer.org/', category: 'Construction training', description: 'Construction education, credentials, and craft training information.' },
    { title: 'Apprenticeship.gov', url: 'https://www.apprenticeship.gov/', category: 'Earn while learning', description: 'Find registered construction and trade apprenticeship pathways.' },
    { title: 'OSHA Training', url: 'https://www.osha.gov/training', category: 'Safety training', description: 'Official workplace safety education and training.' }
  ],
  '49': [
    { title: 'Apprenticeship.gov', url: 'https://www.apprenticeship.gov/', category: 'Technical apprenticeships', description: 'Find registered pathways in repair, installation, and maintenance.' },
    { title: 'NCCER', url: 'https://www.nccer.org/', category: 'Technical training', description: 'Explore industry-recognized craft training and credentials.' }
  ]
};

export function buildCareerLearningGuide(career: Pick<CareerDetail, 'soc' | 'title' | 'typicalEducation' | 'relatedWorkExperience' | 'typicalOnTheJobTraining'>): CareerLearningGuide {
  const group = career.soc.slice(0, 2);
  const isRegulated = ['23', '29', '31', '33', '25'].includes(group);
  const isHandsOn = ['17', '47', '49', '51', '53'].includes(group);
  const learningApproach = isHandsOn
    ? 'Prioritize supervised practice, safety instruction, and an apprenticeship or employer-recognized training route over passive video-only learning.'
    : group === '15'
      ? 'Learn fundamentals, then build small projects that demonstrate working knowledge. Use official documentation and version-controlled practice.'
      : group === '27'
        ? 'Combine deliberate practice with a portfolio or audition-ready body of work. Seek feedback from working practitioners and learn the norms of the specific performance or creative specialty.'
        : 'Combine structured fundamentals with realistic tasks, feedback, and evidence of applied skill. Compare the skills taught with requirements in real openings.';
  const steps = [
    { title: 'Confirm the actual entry route', description: 'Review the O*NET profile and several current employer postings. Compare required credentials, licenses, portfolio evidence, experience, and preferred skills before choosing a program.' },
    { title: 'Choose the shortest credible training path', description: 'Compare community colleges, public workforce programs, certificates, employer training, and registered apprenticeships. Check total cost, completion rates, hands-on practice, and whether employers recognize the credential.' },
    { title: 'Learn the core skills in sequence', description: learningApproach },
    { title: 'Practice on work-like tasks', description: isHandsOn ? 'Use supervised labs, shop projects, simulations, or apprenticeship hours. Follow safety procedures and document the skills you can perform independently.' : 'Build realistic work samples, case studies, practice sessions, or supervised experience. Keep examples that demonstrate the responsibilities listed in job descriptions.' },
    { title: 'Validate readiness with employers', description: 'Ask a working professional or local employer to review your work. Identify remaining skill gaps, verify licensing rules with the correct authority, and apply to entry-level, trainee, or assistant roles when your evidence meets the requirements.' }
  ];
  return {
    introduction: learningApproach,
    steps,
    resources: [...GENERAL_RESOURCES, ...(RESOURCES_BY_GROUP[group] ?? [])],
    caution: isRegulated
      ? 'Regulated roles may require accredited education, supervised hours, exams, background checks, or jurisdiction-specific licenses. Online courses alone do not replace these requirements.'
      : 'No single course guarantees employment. Verify current employer requirements and the quality, cost, and recognition of any paid training before enrolling.'
  };
}

export function getCareerJobSources(title: string): CareerJobSource[] {
  const query = encodeURIComponent(title);
  return [
    { title: 'Search jobs in Maxer', url: '/?q=' + query, description: 'Use Maxer’s main job search and add your city, ZIP code, employment type, and source filters.', market: 'local', marketLabel: 'Local and regional', external: false },
    { title: 'State of Minnesota careers', url: 'https://mn.gov/mmb/careers/search-for-jobs/', description: 'Search state agency openings by title, location, agency, and job family.', market: 'local', marketLabel: 'Minnesota state government', external: true },
    { title: 'City of Minneapolis jobs', url: 'https://www.minneapolismn.gov/government/jobs/', description: 'Explore public openings, internships, leadership roles, and city career paths.', market: 'local', marketLabel: 'Minneapolis local government', external: true },
    { title: 'Hennepin County jobs', url: 'https://www.hennepincounty.gov/government/jobs', description: 'Search county employment, internships, job classifications, and public-service careers.', market: 'local', marketLabel: 'Hennepin County government', external: true },
    { title: 'USAJOBS', url: 'https://www.usajobs.gov/Search/Results?k=' + query, description: 'Search U.S. federal civilian roles and review hiring paths and eligibility requirements.', market: 'government', marketLabel: 'U.S. federal government', external: true },
    { title: 'GovernmentJobs', url: 'https://www.governmentjobs.com/jobs?keyword=' + query, description: 'Search participating city, county, state, and public agency employers.', market: 'government', marketLabel: 'State and local government', external: true },
    { title: 'State of Minnesota careers', url: 'https://mn.gov/mmb/careers/search-for-jobs/', description: 'Search state agency openings by title, location, agency, and job family.', market: 'government', marketLabel: 'Minnesota state government', external: true },
    { title: 'UN Careers', url: 'https://careers.un.org/', description: 'Explore international roles across the United Nations system.', market: 'international', marketLabel: 'International public service', external: true },
    { title: 'UNjobs', url: 'https://unjobs.org/search?keywords=' + query, description: 'Search international development and humanitarian vacancies from multiple organizations.', market: 'international', marketLabel: 'International organizations and NGOs', external: true },
    { title: 'Indeed', url: 'https://www.indeed.com/jobs?q=' + query, description: 'Search private employers and nonprofit organizations; set your preferred location on the site.', market: 'private', marketLabel: 'Private and nonprofit', external: true },
    { title: 'LinkedIn Jobs', url: 'https://www.linkedin.com/jobs/search/?keywords=' + query, description: 'Search employers, internships, and professional roles; confirm current requirements with the employer.', market: 'private', marketLabel: 'Private and nonprofit', external: true },
    { title: 'Apprenticeship.gov Job Finder', url: 'https://www.apprenticeship.gov/apprenticeship-job-finder', description: 'Look for registered apprenticeship opportunities and paid training pathways.', market: 'apprenticeship', marketLabel: 'Apprenticeships and training', external: true }
  ];
}

const RESOURCE_CATEGORIES = new Set<CareerLearningResourceCategory>(['course', 'official', 'practice', 'community', 'reference', 'other']);

function validateCareerResource(input: unknown): {
  occupationCode: string; title: string; url: string; category: CareerLearningResourceCategory; notes: string;
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Provide a valid learning resource.');
  const value = input as Record<string, unknown>;
  const occupationCode = typeof value.occupationCode === 'string' ? value.occupationCode : '';
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const rawUrl = typeof value.url === 'string' ? value.url.trim() : '';
  const category = value.category as CareerLearningResourceCategory;
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)) throw new Error('Select a valid occupation profile.');
  if (!title || title.length > 120) throw new Error('Resource title must be between 1 and 120 characters.');
  if (!RESOURCE_CATEGORIES.has(category)) throw new Error('Select a valid resource type.');
  if (notes.length > 500) throw new Error('Resource notes cannot exceed 500 characters.');
  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { throw new Error('Enter a valid HTTPS URL.'); }
  if (rawUrl.length > 2048 || parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('Learning resource links must use a valid HTTPS address.');
  }
  return { occupationCode, title, url: parsed.toString(), category, notes };
}

export function listCareerLearningResources(ownerId: number, occupationCode: string): CareerLearningResource[] {
  return getDatabase().sqlite.prepare(
    'SELECT id,title,url,category,notes,created_at AS createdAt FROM career_learning_resources WHERE owner_id=? AND occupation_code=? ORDER BY created_at DESC,id DESC'
  ).all(ownerId, occupationCode) as CareerLearningResource[];
}

export function addCareerLearningResource(ownerId: number, input: unknown): CareerLearningResource {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Authentication required.');
  const resource = validateCareerResource(input);
  const client = getDatabase().sqlite;
  const exists = client.prepare('SELECT 1 FROM onet_occupations WHERE code=? LIMIT 1').get(resource.occupationCode);
  if (!exists) throw new Error('The selected occupation profile was not found.');
  const count = (client.prepare('SELECT COUNT(*) AS count FROM career_learning_resources WHERE owner_id=? AND occupation_code=?').get(ownerId, resource.occupationCode) as { count: number }).count;
  if (count >= 50) throw new Error('You can save up to 50 learning resources for each career.');
  const id = randomUUID();
  const now = new Date().toISOString();
  try {
    client.prepare('INSERT INTO career_learning_resources(id,owner_id,occupation_code,title,url,category,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(id, ownerId, resource.occupationCode, resource.title, resource.url, resource.category, resource.notes, now, now);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new Error('This URL is already saved for this career.');
    throw error;
  }
  return { id, title: resource.title, url: resource.url, category: resource.category, notes: resource.notes, createdAt: now };
}

export function deleteCareerLearningResource(ownerId: number, id: string): boolean {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1 || !/^[0-9a-f-]{36}$/i.test(id)) return false;
  return getDatabase().sqlite.prepare('DELETE FROM career_learning_resources WHERE id=? AND owner_id=?').run(id, ownerId).changes === 1;
}
