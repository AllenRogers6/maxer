export interface OnetOccupation {
  code: string;
  title: string;
  aliases: readonly string[];
}

export const ONET_DATABASE_RELEASE = '31.0';
export const ONET_DATABASE_LICENSE = 'CC BY 4.0';
export const ONET_DATABASE_SOURCE = 'https://www.onetcenter.org/database.html';

export const ONET_OCCUPATIONS: readonly OnetOccupation[] = [
  { code: '43-4051.00', title: 'Customer Service Representatives', aliases: [
    'customer service representative', 'customer support representative', 'customer support agent',
    'customer service agent', 'customer service rep', 'customer support rep', 'customer care representative', 'client support representative',
    'customer experience associate', 'call center representative', 'contact center representative'
  ] },
  { code: '15-1232.00', title: 'Computer User Support Specialists', aliases: [
    'help desk technician', 'help desk analyst', 'helpdesk technician', 'it support specialist', 'technical support specialist',
    'service desk analyst', 'desktop support technician', 'computer support specialist'
  ] },
  { code: '15-1252.00', title: 'Software Developers', aliases: [
    'software engineer', 'software developer', 'application developer', 'backend developer',
    'back end developer', 'frontend developer', 'front end developer', 'full stack developer',
    'fullstack developer', 'programmer analyst'
  ] },
  { code: '15-1253.00', title: 'Software Quality Assurance Analysts and Testers', aliases: [
    'software qa analyst', 'qa analyst', 'qa engineer', 'software tester', 'quality assurance tester',
    'test automation engineer', 'automation tester'
  ] },
  { code: '15-1254.00', title: 'Web Developers', aliases: [
    'web developer', 'website developer', 'front end web developer', 'web application developer'
  ] },
  { code: '43-6014.00', title: 'Secretaries and Administrative Assistants', aliases: [
    'administrative assistant', 'admin assistant', 'executive assistant', 'office administrator',
    'administrative coordinator', 'administrative specialist', 'admin assistant', 'office assistant', 'executive assistant'
  ] },
  { code: '43-9061.00', title: 'Office Clerks, General', aliases: [
    'general office clerk', 'office clerk', 'office assistant', 'clerical assistant',
    'office support assistant', 'clerical associate'
  ] },
  { code: '43-4171.00', title: 'Receptionists and Information Clerks', aliases: [
    'receptionist', 'front desk receptionist', 'front desk associate', 'visitor services representative',
    'information clerk'
  ] },
  { code: '43-9021.00', title: 'Data Entry Keyers', aliases: [
    'data entry clerk', 'data entry specialist', 'data entry operator', 'data processing clerk'
  ] },
  { code: '41-2031.00', title: 'Retail Salespersons', aliases: [
    'retail sales associate', 'sales associate', 'retail associate', 'store sales associate',
    'retail customer service associate'
  ] },
  { code: '53-7065.00', title: 'Stockers and Order Fillers', aliases: [
    'stock associate', 'stock clerk', 'order filler', 'order picker', 'warehouse picker', 'inventory specialist',
    'inventory stocker', 'replenishment associate'
  ] },
  { code: '53-7062.00', title: 'Laborers and Freight, Stock, and Material Movers, Hand', aliases: [
    'warehouse associate', 'material handler', 'warehouse worker', 'general warehouse worker',
    'freight handler', 'package handler', 'dock worker'
  ] },
  { code: '43-5071.00', title: 'Shipping, Receiving, and Inventory Clerks', aliases: [
    'shipping and receiving clerk', 'shipping clerk', 'receiving clerk', 'inventory clerk', 'inventory specialist',
    'logistics clerk', 'warehouse inventory specialist'
  ] },
  { code: '43-3031.00', title: 'Bookkeeping, Accounting, and Auditing Clerks', aliases: [
    'bookkeeper', 'bookkeeping clerk', 'accounting clerk', 'accounts payable clerk',
    'accounts receivable clerk', 'billing clerk', 'payroll clerk'
  ] },
  { code: '13-1071.00', title: 'Human Resources Specialists', aliases: [
    'human resources specialist', 'hr specialist', 'hr coordinator', 'recruiting coordinator',
    'talent acquisition specialist', 'personnel specialist'
  ] },
  { code: '13-1161.00', title: 'Market Research Analysts and Marketing Specialists', aliases: [
    'marketing specialist', 'marketing analyst', 'market research analyst',
    'digital marketing specialist', 'marketing coordinator', 'seo specialist'
  ] },
  { code: '13-1082.00', title: 'Project Management Specialists', aliases: [
    'project manager', 'project coordinator', 'program coordinator', 'project management specialist',
    'implementation coordinator', 'implementation project manager'
  ] },
  { code: '13-1111.00', title: 'Management Analysts', aliases: [
    'management analyst', 'business analyst', 'operations analyst', 'process analyst',
    'business process analyst', 'organizational analyst'
  ] },
  { code: '15-1211.00', title: 'Computer Systems Analysts', aliases: [
    'systems analyst', 'computer systems analyst', 'it systems analyst', 'business systems analyst'
  ] },
  { code: '15-1244.00', title: 'Network and Computer Systems Administrators', aliases: [
    'systems administrator', 'system administrator', 'network administrator', 'network systems administrator',
    'it administrator'
  ] },
  { code: '29-2072.00', title: 'Medical Records Specialists', aliases: [
    'medical records specialist', 'medical records clerk', 'health information specialist',
    'medical coding specialist', 'medical coder', 'medical billing specialist'
  ] },
  { code: '37-2011.00', title: 'Janitors and Cleaners, Except Maids and Housekeeping Cleaners', aliases: [
    'janitor', 'commercial cleaner', 'building cleaner', 'custodian', 'custodial worker',
    'facilities cleaner'
  ] },
  { code: '49-9071.00', title: 'Maintenance and Repair Workers, General', aliases: [
    'maintenance technician', 'maintenance worker', 'facilities maintenance technician',
    'building maintenance worker', 'general repair technician'
  ] },
  { code: '53-3031.00', title: 'Driver/Sales Workers', aliases: [
    'delivery driver', 'route delivery driver', 'delivery associate', 'driver sales worker'
  ] },
  { code: '31-1120.00', title: 'Home Health and Personal Care Aides', aliases: [
    'home health aide', 'personal care aide', 'caregiver', 'home care aide',
    'personal care assistant'
  ] },
  { code: '35-3031.00', title: 'Waiters and Waitresses', aliases: [
    'server', 'restaurant server', 'food server', 'waiter', 'waitress'
  ] },
  { code: '35-3023.00', title: 'Fast Food and Counter Workers', aliases: [
    'counter associate', 'counter worker', 'fast food team member', 'quick service restaurant team member'
  ] }
];

const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('en-US')
  .replace(/[^\p{L}\p{N}+#]+/gu, ' ').replace(/\s+/g, ' ').trim();

const byAlias = new Map<string, OnetOccupation>();
for (const occupation of ONET_OCCUPATIONS) {
  byAlias.set(normalize(occupation.title), occupation);
  for (const alias of occupation.aliases) byAlias.set(normalize(alias), occupation);
}

export function getOnetOccupation(title: string): OnetOccupation | null {
  const normalized = normalize(title);
  if (!normalized) return null;
  const exact = byAlias.get(normalized);
  if (exact) return exact;
  for (const [alias, occupation] of byAlias) {
    if (normalized.length >= 8 && alias.length >= 8 &&
      (normalized.startsWith(alias + ' ') || alias.startsWith(normalized + ' '))) return occupation;
  }
  return null;
}

export function onetTitleSimilarity(left: string, right: string): number {
  const leftOccupation = getOnetOccupation(left);
  const rightOccupation = getOnetOccupation(right);
  return leftOccupation && rightOccupation && leftOccupation.code === rightOccupation.code ? 1 : 0;
}
