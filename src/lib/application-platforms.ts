export type ApplicationPlatformCategory = 'ATS' | 'Job board' | 'Career portal' | 'Other';
export type ApplicationPlatformGroup = 'common' | 'additional';
export interface ApplicationPlatform { id: string; label: string; category: ApplicationPlatformCategory; group: ApplicationPlatformGroup; domains: string[]; }

export const APPLICATION_PLATFORM_CATALOG: ApplicationPlatform[] = [
  { id: 'greenhouse', label: 'Greenhouse', category: 'ATS', group: 'common', domains: ['boards.greenhouse.io', 'job-boards.greenhouse.io'] },
  { id: 'lever', label: 'Lever', category: 'ATS', group: 'common', domains: ['jobs.lever.co', 'jobs.eu.lever.co'] },
  { id: 'workday', label: 'Workday Recruiting', category: 'ATS', group: 'common', domains: ['myworkdayjobs.com', 'myworkdaysite.com'] },
  { id: 'icims', label: 'iCIMS', category: 'ATS', group: 'common', domains: ['icims.com'] },
  { id: 'oracle-taleo', label: 'Oracle Taleo / Recruiting', category: 'ATS', group: 'common', domains: ['taleo.net', 'oraclecloud.com'] },
  { id: 'successfactors', label: 'SAP SuccessFactors', category: 'ATS', group: 'common', domains: ['successfactors.com'] },
  { id: 'smartrecruiters', label: 'SmartRecruiters', category: 'ATS', group: 'common', domains: ['smartrecruiters.com', 'careers.smartrecruiters.com'] },
  { id: 'ashby', label: 'Ashby', category: 'ATS', group: 'common', domains: ['ashbyhq.com'] },
  { id: 'workable', label: 'Workable', category: 'ATS', group: 'common', domains: ['workable.com'] },
  { id: 'bamboohr', label: 'BambooHR', category: 'ATS', group: 'common', domains: ['bamboohr.com'] },
  { id: 'adp', label: 'ADP Recruiting', category: 'ATS', group: 'common', domains: ['adp.com'] },
  { id: 'ukg', label: 'UKG / UltiPro', category: 'ATS', group: 'common', domains: ['ultipro.com', 'ukg.com'] },
  { id: 'jobvite', label: 'Jobvite', category: 'ATS', group: 'common', domains: ['jobvite.com'] },
  { id: 'indeed', label: 'Indeed', category: 'Job board', group: 'common', domains: ['indeed.com'] },
  { id: 'linkedin', label: 'LinkedIn Jobs', category: 'Job board', group: 'common', domains: ['linkedin.com'] },
  { id: 'ziprecruiter', label: 'ZipRecruiter', category: 'Job board', group: 'common', domains: ['ziprecruiter.com'] },
  { id: 'glassdoor', label: 'Glassdoor', category: 'Job board', group: 'common', domains: ['glassdoor.com'] },
  { id: 'monster', label: 'Monster', category: 'Job board', group: 'common', domains: ['monster.com'] },
  { id: 'careerbuilder', label: 'CareerBuilder', category: 'Job board', group: 'common', domains: ['careerbuilder.com'] },
  { id: 'handshake', label: 'Handshake', category: 'Career portal', group: 'common', domains: ['joinhandshake.com', 'handshake.com'] },
  { id: 'usajobs', label: 'USAJOBS', category: 'Job board', group: 'common', domains: ['usajobs.gov'] },
  { id: 'governmentjobs', label: 'GovernmentJobs / NEOGOV', category: 'Job board', group: 'common', domains: ['governmentjobs.com', 'neogov.com'] },
  { id: 'simplyhired', label: 'SimplyHired', category: 'Job board', group: 'common', domains: ['simplyhired.com'] },
  { id: 'snagajob', label: 'Snagajob', category: 'Job board', group: 'common', domains: ['snagajob.com'] },
  { id: 'wellfound', label: 'Wellfound', category: 'Job board', group: 'common', domains: ['wellfound.com', 'angel.co'] },
  { id: 'builtin', label: 'Built In', category: 'Job board', group: 'common', domains: ['builtin.com'] },
  { id: 'jazzhr', label: 'JazzHR', category: 'ATS', group: 'additional', domains: ['jazz.co', 'applytojob.com'] },
  { id: 'breezyhr', label: 'Breezy HR', category: 'ATS', group: 'additional', domains: ['breezy.hr'] },
  { id: 'recruitee', label: 'Recruitee', category: 'ATS', group: 'additional', domains: ['recruitee.com'] },
  { id: 'teamtailor', label: 'Teamtailor', category: 'ATS', group: 'additional', domains: ['teamtailor.com'] },
  { id: 'pinpoint', label: 'Pinpoint', category: 'ATS', group: 'additional', domains: ['pinpointhq.com'] },
  { id: 'rippling', label: 'Rippling Recruiting', category: 'ATS', group: 'additional', domains: ['rippling.com'] },
  { id: 'comeet', label: 'Comeet', category: 'ATS', group: 'additional', domains: ['comeet.com'] },
  { id: 'personio', label: 'Personio', category: 'ATS', group: 'additional', domains: ['personio.com'] },
  { id: 'zoho-recruit', label: 'Zoho Recruit', category: 'ATS', group: 'additional', domains: ['zohorecruit.com', 'zoho.com'] },
  { id: 'avature', label: 'Avature', category: 'ATS', group: 'additional', domains: ['avature.net'] },
  { id: 'phenom', label: 'Phenom', category: 'ATS', group: 'additional', domains: ['phenompeople.com'] },
  { id: 'eightfold', label: 'Eightfold AI', category: 'ATS', group: 'additional', domains: ['eightfold.ai'] },
  { id: 'clearcompany', label: 'ClearCompany', category: 'ATS', group: 'additional', domains: ['clearcompany.com'] },
  { id: 'dayforce', label: 'Dayforce', category: 'ATS', group: 'additional', domains: ['dayforcehcm.com', 'dayforce.com'] },
  { id: 'paylocity', label: 'Paylocity', category: 'ATS', group: 'additional', domains: ['paylocity.com'] },
  { id: 'paycom', label: 'Paycom', category: 'ATS', group: 'additional', domains: ['paycom.com'] },
  { id: 'careerplug', label: 'CareerPlug', category: 'ATS', group: 'additional', domains: ['careerplug.com'] },
  { id: 'applicantpro', label: 'ApplicantPro', category: 'ATS', group: 'additional', domains: ['applicantpro.com'] },
  { id: 'jobscore', label: 'JobScore', category: 'ATS', group: 'additional', domains: ['jobscore.com'] },
  { id: 'fountain', label: 'Fountain', category: 'ATS', group: 'additional', domains: ['fountain.com'] },
  { id: 'workstream', label: 'Workstream', category: 'ATS', group: 'additional', domains: ['workstream.us'] },
  { id: 'hireology', label: 'Hireology', category: 'ATS', group: 'additional', domains: ['hireology.com'] },
  { id: 'bullhorn', label: 'Bullhorn', category: 'ATS', group: 'additional', domains: ['bullhorn.com'] },
  { id: 'dice', label: 'Dice', category: 'Job board', group: 'additional', domains: ['dice.com'] },
  { id: 'flexjobs', label: 'FlexJobs', category: 'Job board', group: 'additional', domains: ['flexjobs.com'] },
  { id: 'themuse', label: 'The Muse', category: 'Job board', group: 'additional', domains: ['themuse.com'] },
  { id: 'custom', label: 'Employer-hosted application', category: 'Career portal', group: 'additional', domains: [] }
];

const CUSTOM_GREENHOUSE = { id: 'greenhouse-custom', label: 'Greenhouse (employer-hosted)', category: 'ATS' as const };
const MY_GREENHOUSE = { id: 'my-greenhouse', label: 'MyGreenhouse candidate portal', category: 'Career portal' as const };
const CUSTOM = { id: 'custom', label: 'Employer-hosted application', category: 'Career portal' as const };
export interface DetectedApplicationPlatform { id: string; label: string; category: ApplicationPlatformCategory; }

function isHostOrSubdomain(hostname: string, domain: string): boolean {
  return hostname === domain || hostname.endsWith('.' + domain);
}

export function normalizePublicHttpsUrl(value: string | null | undefined): string | null {
  if (!value || value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value.trim()); } catch { return null; }
  const hostname = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port || hostname.endsWith('.')) return null;
  if (!hostname.includes('.') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith('[')) return null;
  if (['localhost', 'local', 'internal', 'test', 'invalid', 'example'].some((suffix) => hostname === suffix || hostname.endsWith('.' + suffix))) return null;
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))+$/.test(hostname)) return null;
  url.hash = '';
  return url.toString();
}

export function detectApplicationPlatform(value: string | null | undefined): DetectedApplicationPlatform {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) return CUSTOM;
  const url = new URL(normalized);
  const hostname = url.hostname.toLowerCase();
  if (hostname === 'my.greenhouse.io') return MY_GREENHOUSE;
  if (url.searchParams.has('gh_jid')) return CUSTOM_GREENHOUSE;
  const match = APPLICATION_PLATFORM_CATALOG.find((platform) => platform.domains.some((domain) => isHostOrSubdomain(hostname, domain)));
  if (match) return { id: match.id, label: match.label, category: match.category };
  if (hostname.endsWith('greenhouse.io')) return CUSTOM_GREENHOUSE;
  if (hostname.endsWith('lever.co')) return { id: 'lever-custom', label: 'Lever (employer-hosted)', category: 'ATS' };
  return CUSTOM;
}
