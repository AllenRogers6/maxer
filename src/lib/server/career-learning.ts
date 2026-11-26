import { randomUUID } from 'node:crypto';
import type { CareerDetail } from './career-discovery.js';
import { getCareerDetail } from './career-discovery.js';
import { getDatabase } from './db/index.js';
import {
  EXPANDED_GENERAL_RESOURCES,
  EXPANDED_GROUP_RESOURCES,
  EXPANDED_SPECIALTY_RESOURCE_RULES
} from './career-learning-catalog.js';

export type CareerLearningResourceCategory = 'course' | 'official' | 'practice' | 'community' | 'reference' | 'other';
export type CareerLearningResourceAccess = 'free' | 'freemium' | 'paid' | 'unknown';
export interface CareerLearningResource {
  id: string;
  title: string;
  url: string;
  category: CareerLearningResourceCategory;
  access: CareerLearningResourceAccess;
  notes: string;
  createdAt: string;
}
export interface CareerGuideResource {
  title: string;
  url: string;
  category: string;
  description: string;
  access: CareerLearningResourceAccess;
  accessNote: string;
  keywords: string[];
  type: CareerLearningResourceCategory;
  matchReason?: string;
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

function inferResourceType(category: string, title: string, description: string): CareerLearningResourceCategory {
  const text = (category + ' ' + title + ' ' + description).toLowerCase();
  if (/official|government|licens|regulat|department of labor|public agency|federal|state board|credential/.test(text)) return 'official';
  if (/community|forum|peer|practitioner|mentor|mentoring|podcast|stack exchange|reddit|discussion|q&a/.test(text)) return 'community';
  if (/practice|project|lab|challenge|simulation|quiz|exercise|hands-on|portfolio/.test(text)) return 'practice';
  if (/reference|documentation|textbook|library|manual|framework|standard|database|research|dictionary/.test(text)) return 'reference';
  if (/course|training|curriculum|lesson|academy|learning|education|tutorial|class/.test(text)) return 'course';
  return 'other';
}

const freeResource = (
  title: string,
  url: string,
  category: string,
  description: string,
  keywords: string[] = [],
  accessNote = 'Free to access; no payment is required for the linked learning material.'
): CareerGuideResource => ({
  title, url, category, description, access: 'free', accessNote, keywords,
  type: inferResourceType(category, title, description)
});

const freemiumResource = (
  title: string,
  url: string,
  category: string,
  description: string,
  accessNote: string,
  keywords: string[] = []
): CareerGuideResource => ({
  title, url, category, description, access: 'freemium', accessNote, keywords,
  type: inferResourceType(category, title, description)
});

const GENERAL_RESOURCES: CareerGuideResource[] = [
  freeResource('O*NET occupation profile', 'https://www.onetonline.org/', 'Official occupation data', 'Review the occupation’s tasks, skills, work activities, and related roles.', ['occupation', 'tasks', 'skills', 'duties']),
  freeResource('CareerOneStop', 'https://www.careeronestop.org/', 'U.S. Department of Labor', 'Compare career pathways, local training, credentials, and workforce services.', ['training', 'workforce', 'career pathway']),
  freeResource('USAGov free job training guide', 'https://www.usa.gov/job-training', 'Public workforce guidance', 'Find state and federal job-training programs and learn how to check eligibility and costs.', ['free training', 'workforce', 'government']),
  freeResource('SkillsCommons open training library', 'https://www.skillscommons.org/', 'Community-college open education', 'Search contributed, openly available workforce training materials across technical and professional subjects.', ['open education', 'workforce', 'community college']),
  freeResource('OpenStax open textbooks', 'https://openstax.org/subjects', 'Open textbooks', 'Use free, peer-reviewed textbooks to build foundational knowledge before paying for a program.', ['textbooks', 'foundations', 'open education']),
  freeResource('Public library learning resources', 'https://www.worldcat.org/libraries', 'Local learning', 'Find nearby libraries that may provide free books, databases, career workshops, and learning support.', ['library', 'local', 'workshops'], 'Library services are no-cost in many communities; cards, residency rules, and access to specific databases vary.')
];

const RESOURCES_BY_GROUP: Record<string, CareerGuideResource[]> = {
  '11': [
    freeResource('SBA Learning Platform', 'https://www.sba.gov/sba-learning-platform', 'Business and management', 'Free learning materials for business planning, operations, finance, and management.', ['business', 'operations', 'management', 'small business']),
    freeResource('SCORE free mentoring', 'https://www.score.org/find-mentor', 'Practitioner community', 'Request no-cost mentoring from experienced business professionals; mentor availability and fit vary by location.', ['mentor', 'small business', 'leadership', 'operations']),
    freeResource('OpenStax business textbooks', 'https://openstax.org/subjects/business', 'Open textbooks', 'Free textbooks for business, management, economics, and related foundations.', ['business', 'management', 'economics'])
  ],
  '13': [
    freeResource('OpenStax business and finance textbooks', 'https://openstax.org/subjects/business', 'Open textbooks', 'Study free, peer-reviewed foundations in business, economics, finance, and management.', ['business', 'finance', 'economics', 'management'])
  ],
  '15': [
    freeResource('CS50 by Harvard', 'https://cs50.harvard.edu/x/', 'Computer science foundations', 'Work through a structured introduction to computer science and problem solving; it is a foundation, not a substitute for specialist practice.', ['programming', 'computer science', 'IT']),
    freeResource('GitHub Skills', 'https://skills.github.com/', 'Collaborative development', 'Practice version control, repository workflows, and collaboration through interactive lessons.', ['git', 'github', 'collaboration', 'open source']),
    freemiumResource('Microsoft Learn', 'https://learn.microsoft.com/training/', 'Free IT and cloud training', 'Use free self-paced modules for cloud, identity, security, data, and developer tooling. Certification exams may cost extra.', 'Learning modules are free; optional Microsoft certification exams have separate fees.', ['IT', 'cloud', 'security', 'Microsoft'])
  ],
  '17': [
    freeResource('MIT OpenCourseWare engineering', 'https://ocw.mit.edu/', 'Engineering course materials', 'Study free engineering, mathematics, and physical-science course material, including notes and assignments.', ['engineering', 'math', 'mechanical', 'civil']),
    freeResource('Engineering LibreTexts', 'https://eng.libretexts.org/', 'Open engineering textbooks', 'Use openly available engineering textbooks and learning materials across engineering subjects.', ['engineering', 'textbooks', 'open education']),
    freeResource('Engineering Stack Exchange', 'https://engineering.stackexchange.com/', 'Practitioner Q&A', 'Read technical discussions and ask focused engineering questions; validate safety-critical answers against standards and licensed supervision.', ['engineering', 'design', 'technical', 'community']),
    freeResource('OSHA safety and health topics', 'https://www.osha.gov/safety-management', 'Workplace safety reference', 'Review free workplace safety guidance; this is not a substitute for required employer training or a recognized safety credential.', ['safety', 'workplace', 'construction', 'engineering'])
  ],
  '19': [
    freeResource('OpenStax science textbooks', 'https://openstax.org/subjects/science', 'Open science textbooks', 'Use free, peer-reviewed material for biology, chemistry, physics, and related foundations.', ['science', 'biology', 'chemistry', 'physics']),
    freeResource('MIT OpenCourseWare science', 'https://ocw.mit.edu/', 'Open course materials', 'Browse free science and research course materials, lectures, problem sets, and readings.', ['science', 'research', 'math']),
    freeResource('Zooniverse citizen science', 'https://www.zooniverse.org/', 'Community research projects', 'Contribute to real research projects with scientists and other volunteers; project prerequisites vary.', ['citizen science', 'research', 'community', 'volunteer'])
  ],
  '21': [
    freeResource('SAMHSA Prevention Training Now', 'https://www.samhsa.gov/technical-assistance/sptac/prevention-training-now', 'Public-service training', 'Complete free, self-paced modules for substance-use prevention practitioners.', ['behavioral health', 'prevention', 'social services']),
    freeResource('SocialWorkersToolbox free practice library', 'https://www.socialworkerstoolbox.com/', 'Free social-work practice library', 'Browse free downloadable worksheets, assessment aids, conversation prompts, therapeutic activities, and practical tools for social workers and related professionals.', ['social work', 'case work', 'assessment', 'practice', 'community']),
    freeResource('NASW Social Work Talks podcast', 'https://www.socialworkers.org/podcast', 'Social-work practitioner podcast', 'Listen to free conversations with social workers and subject-matter experts about current practice, policy, ethics, and professional issues.', ['social work', 'podcast', 'practice', 'professional development']),
    freeResource('Child Welfare Information Gateway', 'https://www.childwelfare.gov/', 'Public-service reference', 'Find federal child-welfare publications, practice resources, and training information.', ['social work', 'child welfare', 'human services']),
    freeResource('r/socialwork community', 'https://www.reddit.com/r/socialwork/', 'Practitioner community', 'Read peer discussions about social-work practice, education, and career pathways; verify legal and clinical guidance with official sources.', ['social work', 'community', 'practice'])
  ],
  '23': [
    freeResource('Cornell Legal Information Institute', 'https://www.law.cornell.edu/', 'Legal reference', 'Read free legal information and primary-law references for learning and research.', ['law', 'legal research', 'statutes']),
    freeResource('CourtListener', 'https://www.courtlistener.com/', 'Open legal research', 'Search free opinions, dockets, and legal-research materials to learn how legal sources are organized.', ['law', 'court opinions', 'research']),
    freeResource('Law Stack Exchange', 'https://law.stackexchange.com/', 'Legal community Q&A', 'Explore community discussions about legal concepts; it is educational discussion, not legal advice.', ['law', 'legal', 'community'])
  ],
  '25': [
    freeResource('OER Commons', 'https://www.oercommons.org/', 'Educator community library', 'Search and share free, open lesson plans, classroom activities, and learning materials.', ['teaching', 'lesson plans', 'open education', 'community']),
    freeResource('Khan Academy', 'https://www.khanacademy.org/', 'Teaching and subject foundations', 'Use free practice lessons and exercises to review material or prepare supplementary instruction.', ['teaching', 'math', 'science', 'tutoring']),
    freeResource('Edutopia', 'https://www.edutopia.org/', 'Educator community resources', 'Explore free classroom strategies, case studies, and practitioner stories from educators.', ['teaching', 'classroom', 'pedagogy', 'community']),
    freeResource('r/Teachers community', 'https://www.reddit.com/r/Teachers/', 'Educator community', 'Read peer discussions about classroom practice and teaching careers; check advice against district and licensing requirements.', ['teachers', 'community', 'classroom'])
  ],
  '27': [
    freeResource('National Endowment for the Arts', 'https://www.arts.gov/', 'Arts-sector information', 'Explore public arts research, grant information, and sector resources; this is background guidance rather than role-specific technical training.', ['arts', 'creative careers', 'arts administration'])
  ],
  '29': [
    freeResource('NCBI Bookshelf', 'https://www.ncbi.nlm.nih.gov/books/', 'Open health and medical references', 'Read free biomedical books and reports for background study; use current clinical guidelines and supervised training for care decisions.', ['healthcare', 'medicine', 'clinical reference', 'biomedical']),
    freeResource('Stanford Digital Medic Health Education Library', 'https://digitalmedic.stanford.edu/health-education-library-audiences', 'Open clinical education', 'Use open-access health education materials for clinical staff and community health workers; content is supplementary to approved clinical training.', ['healthcare', 'clinical staff', 'community health worker', 'patient education'])
  ],
  '31': [
    freeResource('Stanford Digital Medic Health Education Library', 'https://digitalmedic.stanford.edu/health-education-library-audiences', 'Open health education', 'Find free patient-education and community-health-worker learning materials. Use role-specific approved training for clinical duties.', ['healthcare support', 'patient education', 'community health']),
    freeResource('SkillsCommons healthcare learning library', 'https://www.skillscommons.org/', 'Open workforce education', 'Search free community-college workforce materials; check the topic and learning objectives because the collection spans multiple fields.', ['healthcare support', 'healthcare', 'workforce education'])
  ],
  '33': [
    freeResource('FEMA Independent Study Program', 'https://training.fema.gov/programs/independent-study/', 'Free emergency management courses', 'Take self-paced FEMA Independent Study courses offered free to the public; some advanced or classroom programs have separate eligibility.', ['emergency management', 'public safety', 'incident command']),
    freeResource('FEMA NIMS guidance', 'https://www.fema.gov/emergency-managers/nims', 'Incident management reference', 'Learn the National Incident Management System framework and terminology used in coordinated response.', ['NIMS', 'incident command', 'public safety']),
  ],
  '35': [
    freeResource('FDA Food Code', 'https://www.fda.gov/food/retail-food-protection/fda-food-code', 'Food safety reference', 'Use the FDA model food code as a free reference; local jurisdictions adopt and amend their own rules.', ['food safety', 'restaurant', 'kitchen']),
    freeResource('ChefTalk community forums', 'https://cheftalk.com/', 'Culinary practitioner community', 'Discuss cooking, kitchen work, equipment, and professional food-service questions with other cooks and chefs.', ['culinary', 'chef', 'kitchen', 'community']),
    freeResource('USDA Food Safety resources', 'https://www.fsis.usda.gov/food-safety', 'Food safety reference', 'Review free food-safety guidance for safe handling, preparation, and storage.', ['food safety', 'hospitality', 'food service'])
  ],
  '37': [
    freeResource('EPA Integrated Pest Management', 'https://www.epa.gov/safepestcontrol/integrated-pest-management-ipm-principles', 'Environmental and grounds-care reference', 'Learn prevention-focused pest management principles and safer approaches to pest control.', ['groundskeeping', 'pest management', 'environment']),
    freeResource('USDA Cooperative Extension', 'https://extension.org/', 'Community extension network', 'Find public university extension education and local expertise for land, plants, food systems, and environmental work.', ['extension', 'landscaping', 'horticulture', 'community'])
  ],
  '41': [
    freeResource('HubSpot Academy', 'https://academy.hubspot.com/', 'Free sales and marketing courses', 'Access free online training and learning paths for marketing, sales, customer service, and business software.', ['marketing', 'sales', 'CRM', 'content']),
    freeResource('Google Skillshop', 'https://skillshop.withgoogle.com/', 'Digital advertising and analytics', 'Learn Google Ads, Analytics, and related tools through free self-paced training; confirm exam or credential costs before registering.', ['marketing', 'analytics', 'advertising']),
    freeResource('r/sales community', 'https://www.reddit.com/r/sales/', 'Sales practitioner community', 'Read peer discussions about prospecting, account management, sales operations, and professional development.', ['sales', 'account management', 'community'])
  ],
  '43': [
    freeResource('GCFGlobal', 'https://edu.gcfglobal.org/', 'Free workplace digital skills', 'Practice computer basics, office software, communication, and workplace technology at no cost.', ['administrative', 'office', 'computer skills']),
    freemiumResource('Microsoft Learn', 'https://learn.microsoft.com/training/', 'Free productivity and technology training', 'Use free self-paced modules for Excel-related workflows, Microsoft 365, data, and business applications.', 'Learning modules are free; optional Microsoft certification exams have separate fees.', ['office', 'excel', 'productivity', 'microsoft'])
  ],
  '45': [
    freeResource('USDA Cooperative Extension', 'https://extension.org/', 'Community agriculture education', 'Connect with public university extension resources and local expertise in agriculture, plants, food systems, and natural resources.', ['agriculture', 'farming', 'horticulture', 'community']),
    freeResource('ATTRA Sustainable Agriculture', 'https://attra.ncat.org/', 'Free agriculture knowledge base', 'Explore practical publications, webinars, and technical assistance for sustainable agriculture; some services may have eligibility limits.', ['agriculture', 'soil', 'livestock', 'sustainable']),
    freeResource('USDA NRCS Conservation Practice Standards', 'https://www.nrcs.usda.gov/resources/guides-and-instructions', 'Official agricultural reference', 'Study conservation planning and land-management standards relevant to agricultural and natural-resource roles.', ['conservation', 'soil', 'land management'])
  ],
  '47': [
    freeResource('SkillsCommons trades learning library', 'https://www.skillscommons.org/', 'Open trades training', 'Search free open workforce materials in construction and the skilled trades; narrow the collection to the relevant craft before using a learning plan.', ['construction', 'trades', 'electrical', 'HVAC', 'carpentry']),
    freeResource('Explore The Trades career resources', 'https://explorethetrades.org/resources/', 'Trades career guidance', 'Use free career kits and introductory materials for plumbing, HVAC, and electrical careers; it is most relevant to those trades.', ['trades', 'electrical', 'plumbing', 'HVAC'])
  ],
  '49': [
    freeResource('SkillsCommons technical training library', 'https://www.skillscommons.org/', 'Open technical training', 'Search free workforce learning materials for installation, maintenance, repair, HVAC, and electrical subjects; verify that an item matches the specific equipment or trade.', ['repair', 'maintenance', 'technical training', 'HVAC', 'electrical'])
  ],
  '51': [
    freeResource('SkillsCommons manufacturing learning library', 'https://www.skillscommons.org/', 'Open manufacturing training', 'Search free open technical-education materials in industrial technology, manufacturing, and related areas; narrow the collection to the exact production process.', ['manufacturing', 'production', 'industrial', 'quality']),
    freeResource('OSHA safety and health topics', 'https://www.osha.gov/safety-management', 'Workplace safety reference', 'Review free safety guidance; required jobsite training and certifications may have separate costs.', ['manufacturing', 'safety', 'shop'])
  ],
  '53': [
    freeResource('SkillsCommons transportation learning library', 'https://www.skillscommons.org/', 'Open transportation training', 'Search free workforce training materials and open learning resources; narrow the collection to the exact transportation occupation.', ['transportation', 'logistics', 'commercial driving', 'operations'])
  ]
};

const SPECIALTY_RESOURCE_RULES: Array<{
  matches: (soc: string, title: string) => boolean;
  resources: CareerGuideResource[];
}> = [
  {
    matches: (soc, title) => soc.startsWith('15-1212') || /cybersecurity|information security|penetration tester|security analyst|security engineer|digital forensics/.test(title),
    resources: [
      freeResource('PortSwigger Web Security Academy', 'https://portswigger.net/web-security', 'Free security labs', 'Learn web-security concepts through free guided lessons and hands-on labs.', ['cybersecurity', 'web security', 'penetration testing']),
      freeResource('picoCTF by Carnegie Mellon', 'https://picoctf.org/', 'Community security challenges', 'Practice security fundamentals through free, gamified capture-the-flag challenges.', ['cybersecurity', 'CTF', 'practice', 'community']),
      freemiumResource('CyberDefenders community labs', 'https://cyberdefenders.org/blueteam-ctf-challenges/', 'Blue-team practice community', 'Practice SOC analysis, threat hunting, and digital-forensics workflows using community labs and shared writeups.', 'Community labs are free; premium labs and unlimited CyberRange access are paid. Free trial lab time is limited.', ['SOC', 'DFIR', 'blue team', 'cybersecurity', 'community']),
      freeResource('The Cyber Pantry', 'https://cyberpantry.org/', 'Free community-curated cyber library', 'Follow a curated beginner-to-advanced learning sequence across foundations, hands-on labs, blue team, red team, OSINT, reverse engineering, and communities.', ['cybersecurity', 'learning roadmap', 'community', 'CTF']),
      freemiumResource('The Plug: free and free-tier cyber learning index', 'https://hackingtheworkforce.org/resources/the-plug/', 'Community-curated cybersecurity learning directory', 'Search a regularly reviewed collection of courses, labs, podcasts, standards, and communities by skill level and topic.', 'The directory is free; it includes free courses, free tiers, scholarships, and some paid options. Check each provider listing before signing up.', ['cybersecurity', 'community', 'roadmaps', 'SOC', 'Linux', 'cloud', 'GRC']),
      freeResource('NIST Cybersecurity Framework', 'https://www.nist.gov/cyberframework', 'Official cybersecurity framework', 'Learn the NIST CSF outcomes and terminology used to organize cybersecurity risk-management work.', ['cybersecurity', 'risk management', 'GRC']),
      freeResource('Hopper’s Roppers Security Training', 'https://www.hoppersroppers.org/', 'Free community-built security curriculum', 'Follow a community-maintained set of free courses for beginners entering security roles.', ['cybersecurity', 'community', 'networking', 'Linux']),
      freemiumResource('NIST NICE cybersecurity learning directory', 'https://www.nist.gov/itl/applied-cybersecurity/nice/free-and-low-cost-online-cybersecurity-learning-content', 'Official free and low-cost cybersecurity directory', 'Search NIST-curated cybersecurity learning for different roles and skill levels.', 'The directory is free to use; linked courses range from free to low-cost or paid, and some have eligibility limits.', ['cybersecurity', 'NICE', 'career pathway', 'free training'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-1252') || /software developer|software engineer|programmer|application developer/.test(title),
    resources: [
      freeResource('Exercism language tracks and mentoring', 'https://exercism.org/tracks', 'Free community practice and peer mentoring', 'Build fluency through language-specific exercises, community discussion, and volunteer mentoring.', ['software', 'programming', 'practice', 'mentor']),
      freeResource('The Odin Project', 'https://www.theodinproject.com/paths', 'Free full-stack curriculum', 'Follow a sequenced, project-based path with peer support and an open curriculum.', ['software', 'web development', 'portfolio']),
      freeResource('GitHub open-source contribution guide', 'https://opensource.guide/how-to-contribute/', 'Community project experience', 'Learn how to find projects, make contributions, and collaborate through pull requests.', ['software', 'open source', 'github', 'portfolio']),
      freeResource('freeCodeCamp curriculum and forum', 'https://www.freecodecamp.org/learn/', 'Free community curriculum', 'Build programming skills through free projects and exercises, then use the learner forum for peer help.', ['software', 'coding', 'web', 'projects', 'community']),
      freeResource('MDN Web Docs', 'https://developer.mozilla.org/', 'Open technical reference', 'Learn and reference HTML, CSS, JavaScript, browser APIs, and web accessibility.', ['web', 'javascript', 'html', 'css'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-2051') || /data scientist|data analyst|data engineer|business intelligence|operations research analyst|statistician/.test(title),
    resources: [
      freeResource('DataTalks.Club free courses and community', 'https://github.com/DataTalksClub', 'Community-led data education', 'Join a community with free open-source courses, study groups, peer review, technical events, and Slack discussions.', ['data science', 'data engineering', 'machine learning', 'community']),
      freeResource('Kaggle Learn', 'https://www.kaggle.com/learn', 'Free applied data practice', 'Practice Python, data visualization, SQL, and machine learning with short hands-on lessons and datasets.', ['data', 'SQL', 'Python', 'machine learning']),
      freeResource('R for Data Science', 'https://r4ds.hadley.nz/', 'Open data-science textbook', 'Study a free, open book on data import, transformation, visualization, and communication using R.', ['data analysis', 'R', 'statistics'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-1241') || soc.startsWith('15-1242') || /network administrator|systems administrator|network engineer|cloud administrator/.test(title),
    resources: [
      freeResource('Cisco Skills for All', 'https://skillsforall.com/', 'Free networking and IT courses', 'Build networking, cybersecurity, and IT foundations with free Cisco learning pathways.', ['networking', 'IT', 'Cisco', 'systems']),
      freeResource('Linux Journey', 'https://linuxjourney.com/', 'Free community learning resource', 'Learn Linux concepts in sequence, from command-line basics to networking and permissions.', ['Linux', 'systems administration', 'networking']),
      freemiumResource('Microsoft Learn role-based training', 'https://learn.microsoft.com/training/', 'Free technical training', 'Use self-paced modules for cloud, identity, endpoint, and systems-administration topics.', 'Learning modules are free; optional Microsoft certification exams have separate fees.', ['cloud', 'Microsoft', 'systems'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-1255') || /user experience|ux designer|user interface|ui designer|product designer|graphic designer/.test(title),
    resources: [
      freemiumResource('Figma Community', 'https://www.figma.com/community', 'Design practitioner community', 'Study community files and design patterns; review individual file licenses before reuse.', 'Community browsing is free; some community creators may offer paid assets or templates.', ['UX', 'UI', 'design system', 'portfolio']),
      freeResource('Designed.org free design mentorship community', 'https://designed.org/', 'Free design community and mentorship', 'Connect with designers, join free discussions and critique, and explore mentorship, learning paths, podcasts, and career conversations.', ['UX', 'UI', 'design', 'portfolio', 'critique', 'mentorship', 'community']),
      freeResource('Open Source Design community', 'https://opensourcedesign.net/', 'Open-source design practitioner community', 'Join a free community forum for design feedback, open-source projects, workgroups, and peer discussion.', ['UX', 'UI', 'open source', 'portfolio', 'community']),
      freeResource('W3C Web Accessibility Initiative', 'https://www.w3.org/WAI/fundamentals/', 'Free accessibility guidance', 'Learn web accessibility principles and practical guidance for inclusive digital products.', ['accessibility', 'UX', 'UI', 'design']),
      freeResource('Laws of UX', 'https://lawsofux.com/', 'Free design reference', 'Review concise explanations of cognitive principles that influence product and interface design.', ['UX', 'human factors', 'design'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('29-1141') || /registered nurse|nurse practitioner|licensed practical nurse|licensed vocational nurse/.test(title),
    resources: [
      freeResource('Open RN nursing textbooks', 'https://www.ncbi.nlm.nih.gov/books/NBK590025/', 'Open nursing curriculum', 'Use peer-reviewed, openly licensed nursing textbooks and virtual learning materials.', ['RN', 'nursing', 'clinical skills']),
      freeResource('AllNurses specialty forums', 'https://allnurses.com/', 'Nursing practitioner community', 'Compare peer experiences about specialties, education, residencies, and career transitions.', ['nursing', 'specialty', 'community']),
      freeResource('TheNewRN learning center', 'https://thenewrn.com/nurse-learning-center/', 'Free nursing practice', 'Use free lessons, quizzes, self-assessments, and interactive learning tools.', ['nursing', 'NCLEX', 'practice'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-2011') || soc.startsWith('43-3031') || /accountant|auditor|bookkeeper|accounting clerk/.test(title),
    resources: [
      freemiumResource('AccountingCoach free materials', 'https://www.accountingcoach.com/materials', 'Accounting lessons and quizzes', 'Access free explanations, practice quizzes, Q&A, and a dictionary.', 'The linked free materials are no-cost; PRO videos, downloads, and certificates require payment.', ['accounting', 'bookkeeping', 'audit']),
      freeResource('Accounting Stack Exchange', 'https://accounting.stackexchange.com/', 'Community Q&A', 'Use peer discussions to deepen accounting concepts; verify tax and audit matters with authoritative standards.', ['accounting', 'audit', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('25-') || /teacher|educator|instructional coordinator|special education/.test(title),
    resources: [
      freeResource('OER Commons teaching collections', 'https://www.oercommons.org/', 'Educator-created open materials', 'Search and share free lesson plans, classroom resources, and openly licensed curricula.', ['teaching', 'lesson plans', 'community']),
      freeResource('Teaching Stack Exchange', 'https://teaching.stackexchange.com/', 'Educator community Q&A', 'Discuss teaching methods and classroom practice with other educators.', ['teaching', 'pedagogy', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('47-2111') || /electrician|electrical power-line|electrical installer/.test(title),
    resources: [
      freeResource('ElectricianTalk forums', 'https://www.electriciantalk.com/', 'Electrician practitioner community', 'Ask and read questions about installations, electrical code, tools, and estimating.', ['electrician', 'electrical', 'community']),
      freemiumResource('Mike Holt free electrical articles', 'https://www.mikeholt.com/', 'Electrical trade reference', 'Use free educational articles and code explanations.', 'Articles are free; course packages, books, and other training products may be paid.', ['electrical', 'NEC', 'code']),
      freeResource('Empower Trade free electrical training', 'https://empowertrade.org/apply/', 'Free trades training and mentorship', 'Apply for no-cost introductory electrical training and mentoring; cohorts have limited availability.', ['electrician', 'electrical', 'mentorship'], 'Free introductory program advertised by the nonprofit; acceptance and session availability vary.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('47-2152') || /plumber|pipefitter|steamfitter/.test(title),
    resources: [
      freeResource('Empower Trade free plumbing training', 'https://empowertrade.org/apply/', 'Free trades training and mentorship', 'Apply for no-cost introductory plumbing training and mentoring; cohorts have limited availability.', ['plumbing', 'pipefitting', 'mentorship'], 'Free introductory program advertised by the nonprofit; acceptance and session availability vary.'),
      freeResource('SkillsCommons plumbing and HVAC materials', 'https://www.skillscommons.org/', 'Open technical training', 'Search free community-college training materials and open educational resources for plumbing and HVAC.', ['plumbing', 'HVAC', 'technical training']),
      freeResource('r/Plumbing community', 'https://www.reddit.com/r/Plumbing/', 'Plumbing practitioner community', 'Read discussions about trade work, tools, and apprenticeship experiences; do not substitute posts for code or licensed supervision.', ['plumbing', 'community', 'apprenticeship'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('49-9021') || /hvac|heating|air conditioning|refrigeration mechanic/.test(title),
    resources: [
      freeResource('Empower Trade free HVAC training', 'https://empowertrade.org/apply/', 'Free trades training and mentorship', 'Apply for free introductory HVAC learning and mentorship; availability and acceptance vary.', ['HVAC', 'heating', 'refrigeration', 'mentorship'], 'Free introductory program advertised by the nonprofit; acceptance and session availability vary.'),
      freeResource('SkillsCommons HVAC learning materials', 'https://www.skillscommons.org/', 'Open technical training', 'Search community-college resources for HVAC fundamentals and applied technical training.', ['HVAC', 'heating', 'refrigeration']),
      freeResource('r/HVAC community', 'https://www.reddit.com/r/HVAC/', 'HVAC practitioner community', 'Read trade discussions and learn the vocabulary of the field; use approved training and supervision for safety-critical work.', ['HVAC', 'community', 'repair'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('51-4121') || /welder|welding|solderer|fabricator/.test(title),
    resources: [
      freeResource('WeldingWeb forums', 'https://weldingweb.com/', 'Welding practitioner community', 'Discuss welding processes, shop practice, equipment selection, and troubleshooting with other welders.', ['welding', 'fabrication', 'community']),
      freeResource('SkillsCommons welding materials', 'https://www.skillscommons.org/', 'Open technical training', 'Search free open workforce education materials for welding and industrial technology.', ['welding', 'fabrication', 'manufacturing'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('49-3023') || /automotive service technician|automotive mechanic|diesel mechanic/.test(title),
    resources: [
      freeResource('iFixit repair guides and community', 'https://www.ifixit.com/', 'Repair skills and community', 'Learn diagnostic thinking and repair workflows from free public guides and community-contributed documentation; vehicle coverage varies.', ['repair', 'diagnostics', 'mechanic', 'community']),
      freeResource('SkillsCommons automotive technology materials', 'https://www.skillscommons.org/', 'Open technical training', 'Search free workforce learning materials for automotive and industrial technology.', ['automotive', 'mechanic', 'technical training'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('35-1011') || soc.startsWith('35-1012') || /chef|head cook|restaurant cook/.test(title),
    resources: [
      freeResource('ChefTalk culinary forums', 'https://cheftalk.com/', 'Culinary practitioner community', 'Ask and read questions about kitchen work, food preparation, professional cooking, and equipment.', ['chef', 'culinary', 'kitchen', 'community']),
      freeResource('FDA Food Code', 'https://www.fda.gov/food/retail-food-protection/fda-food-code', 'Food safety reference', 'Study the FDA model food code; check the locally adopted code and employer procedures.', ['food safety', 'restaurant', 'kitchen'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-1161') || /marketing specialist|market research analyst|digital marketer|seo specialist/.test(title),
    resources: [
      freeResource('HubSpot Academy free marketing training', 'https://academy.hubspot.com/', 'Free marketing courses', 'Learn content, inbound marketing, email, sales, CRM, and analytics through free online courses.', ['marketing', 'content', 'CRM', 'SEO']),
      freeResource('Google Skillshop', 'https://skillshop.withgoogle.com/', 'Free analytics and advertising training', 'Learn Google Ads and Analytics tools; check separately whether a specific exam or credential has a fee.', ['marketing', 'advertising', 'analytics']),
      freeResource('r/marketing community', 'https://www.reddit.com/r/marketing/', 'Marketing practitioner community', 'Read peer discussion about campaign strategy, analytics, content, and marketing career development.', ['marketing', 'community', 'campaigns'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('17-2051') || /civil engineer|transportation engineer|structural engineer/.test(title),
    resources: [
      freeResource('Engineering LibreTexts', 'https://eng.libretexts.org/', 'Open civil engineering material', 'Study openly available engineering textbooks and foundational technical concepts.', ['civil engineering', 'structures', 'engineering']),
      freeResource('Engineering Stack Exchange', 'https://engineering.stackexchange.com/', 'Engineering community Q&A', 'Read peer discussion of engineering concepts; verify designs against codes and licensed professional review.', ['civil engineering', 'design', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('23-2011') || /paralegal|legal assistant|law clerk/.test(title),
    resources: [
      freeResource('NALA Paralegal Resource Navigator', 'https://nala.org/resourcenavigator/', 'Free paralegal professional resources', 'Use free downloadable career, education, and profession resources from the paralegal association; check any linked external event or program separately.', ['paralegal', 'legal assistant', 'legal research', 'community']),
      freeResource('Perfectly Paralegal resource library', 'https://perfectlyparalegal.com/paralegal-resources/', 'Free paralegal resource directory', 'Use a maintained, free directory for legal research, courts, rules, career information, and practice resources.', ['paralegal', 'legal assistant', 'legal research']),
      freeResource('r/paralegal community', 'https://www.reddit.com/r/paralegal/', 'Paralegal peer community', 'Read peer discussions about paralegal work, office practice, research workflows, and career development; verify jurisdiction-specific procedure with authoritative sources.', ['paralegal', 'legal assistant', 'community', 'career']),
      freeResource('Law Stack Exchange', 'https://law.stackexchange.com/', 'Legal community Q&A', 'Explore community discussions about legal concepts; it is educational discussion, not legal advice.', ['law', 'legal assistant', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('23-1011') || /lawyer|attorney|judge/.test(title),
    resources: [
      freeResource('Cornell Legal Information Institute', 'https://www.law.cornell.edu/', 'Free legal reference', 'Read free legal information and primary-law references for study and research.', ['law', 'legal research', 'statutes']),
      freeResource('CourtListener', 'https://www.courtlistener.com/', 'Open legal research', 'Search free opinions, dockets, and legal-research materials to learn how legal sources are organized.', ['law', 'court opinions', 'research'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('21-102') || /social worker|case worker|community service specialist|mental health counselor|substance abuse counselor|marriage and family therapist/.test(title),
    resources: [
      freeResource('INASW National Social Worker Community Resource Directory', 'https://ineedasocialworker.com/community/resources', 'Free client-referral directory', 'Find free, state-filterable community service listings that can help social workers build referral options for clients; the directory is a practice tool, not a clinical course.', ['social work', 'case management', 'community resources', 'referrals']),
      freemiumResource('Mind Remake Project clinical resource library', 'https://mindremakeproject.org/free-clinical-resource-library/', 'Behavioral-health professional resource library', 'Explore a large collection of evidence-informed resources for counselors, therapists, social workers, and students.', 'Most articles, worksheets, and references are free; some recommended books, courses, and interactive tools are paid.', ['counseling', 'therapy', 'social work', 'clinical practice'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('29-') || /physician|surgeon|pharmacist|dentist|medical laboratory|radiologic technologist|respiratory therapist|physical therapist|occupational therapist/.test(title),
    resources: [
      freeResource('NCBI Bookshelf', 'https://www.ncbi.nlm.nih.gov/books/', 'Open health and medical references', 'Read free biomedical books and reports for background study; use current clinical guidelines and supervised training for care decisions.', ['healthcare', 'medicine', 'clinical reference', 'biomedical']),
      freeResource('Stanford Digital Medic Health Education Library', 'https://digitalmedic.stanford.edu/health-education-library-audiences', 'Open clinical education', 'Use free open-access resources for clinical staff and community health workers; materials supplement approved education and supervised practice.', ['healthcare', 'clinical', 'patient education'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('31-1131') || /nursing assistant|nurse aide|certified nursing assistant|\bcna\b/.test(title),
    resources: [
      freeResource('Open RN Nursing Assistant textbook', 'https://www.ncbi.nlm.nih.gov/books/NBK599385/', 'Open nursing-assistant curriculum', 'Study openly available nursing-assistant concepts and foundational patient-care material.', ['CNA', 'nursing assistant', 'patient care']),
      freeResource('TheNewRN free nursing learning center', 'https://thenewrn.com/nurse-learning-center/', 'Free nursing practice', 'Use free lessons, quizzes, and self-assessments as supplementary study; not a substitute for a state-approved CNA program or skills evaluation.', ['CNA', 'patient care', 'practice']),
      freeResource('AllNurses community', 'https://allnurses.com/', 'Nursing and care community', 'Read peer discussions about patient care, education, and the transition into healthcare work.', ['CNA', 'nursing assistant', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('31-9092') || /medical assistant/.test(title),
    resources: [
      freeResource('Stanford Digital Medic Health Education Library', 'https://digitalmedic.stanford.edu/health-education-library-audiences', 'Open clinical education', 'Use open-access patient-education and clinical learning materials as supplementary study.', ['medical assistant', 'clinical support', 'patient education']),
      freeResource('NCBI Bookshelf', 'https://www.ncbi.nlm.nih.gov/books/', 'Open medical references', 'Read free biomedical books and reports to strengthen medical terminology and foundational knowledge.', ['medical assistant', 'medical terminology', 'healthcare'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('33-3051') || /police officer|sheriff patrol officer|law enforcement officer/.test(title),
    resources: [
      freeResource('COPS Training Portal', 'https://copstrainingportal.org/', 'Free law-enforcement training', 'Use the U.S. Department of Justice COPS Office-funded catalog of on-demand law-enforcement courses, eGuides, toolkits, and training videos.', ['police', 'law enforcement', 'community policing', 'training', 'public safety'], 'The portal states that its training is free to access. Agency policies, course prerequisites, and role-specific requirements still apply.'),
      freemiumResource('Police1 law-enforcement community', 'https://www.police1.com/', 'Police practitioner community and resource hub', 'Read current law-enforcement analysis, practice guidance, career resources, and peer discussions in a free professional community.', 'Community access and public articles are free; verified-member content and Police1 Academy training products may have separate terms or costs.', ['police', 'law enforcement', 'community policing', 'professional community', 'public safety'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('33-2011') || /firefighter|fire inspector|fire investigator/.test(title),
    resources: [
      freeResource('FEMA Independent Study Program', 'https://training.fema.gov/programs/independent-study/', 'Free emergency management courses', 'Take self-paced FEMA Independent Study courses offered free to the public; verify prerequisites and job-specific credential requirements with the local authority.', ['firefighter', 'emergency response', 'incident command']),
      freemiumResource('Fire Engineering community and learning', 'https://www.fireengineering.com/', 'Fire-service practitioner resources', 'Read free fire-service articles and practitioner discussion.', 'Articles are free; premium training, conferences, and some products are paid.', ['firefighter', 'fire service', 'community']),
      freeResource('r/Firefighting community', 'https://www.reddit.com/r/Firefighting/', 'Fire-service peer community', 'Read discussions about fire-service work, training pathways, equipment, and station life; verify safety-critical procedures with official standards and instructors.', ['firefighter', 'fire service', 'community', 'training'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('29-2042') || /emt|paramedic|emergency medical technician/.test(title),
    resources: [
      freeResource('r/EMS community', 'https://www.reddit.com/r/EMS/', 'Emergency medical services community', 'Read EMS practitioner discussions about education, field practice, and career paths; follow medical direction and local protocols.', ['EMS', 'paramedic', 'EMT', 'community']),
        freeResource('FEMA Independent Study Program', 'https://training.fema.gov/programs/independent-study/', 'Free emergency management courses', 'Study free self-paced incident-management topics; these do not replace EMS education, state authorization, or clinical competency checks.', ['EMS', 'incident command', 'emergency response'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-1071') || /human resources specialist|HR specialist|recruiter|talent acquisition/.test(title),
    resources: [
      freemiumResource('SHRM free HR resources', 'https://www.shrm.org/topics-tools', 'HR professional reference', 'Browse free public HR articles, workplace resources, and topic guides.', 'Public articles and topic guides are free; membership, paid events, courses, and certification products are separate.', ['human resources', 'recruiting', 'talent acquisition']),
      freeResource('r/humanresources community', 'https://www.reddit.com/r/humanresources/', 'HR practitioner community', 'Read peer discussion about recruiting, employee relations, HR operations, and workplace policies; verify advice against applicable law and employer policy.', ['HR', 'recruiting', 'employee relations', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-1081') || /logistician|logistics analyst|supply chain analyst|supply chain manager/.test(title),
    resources: [
      freeResource('MIT OpenCourseWare: logistics and supply chains', 'https://ocw.mit.edu/course-lists/transportation-logistics-and-supply-chains/', 'Free supply-chain course materials', 'Study free open course materials on logistics, inventory, transportation planning, and supply-chain management; no MIT credit or certificate is included.', ['logistics', 'supply chain', 'operations', 'inventory']),
      freeResource('r/supplychain community', 'https://www.reddit.com/r/supplychain/', 'Supply-chain practitioner community', 'Read peer discussions about procurement, inventory, logistics, and operations; verify advice against employer processes and professional standards.', ['supply chain', 'inventory', 'procurement', 'logistics', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-2051') || /financial analyst|investment analyst|budget analyst/.test(title),
    resources: [
      freeResource('OpenStax finance and economics textbooks', 'https://openstax.org/subjects/business', 'Open finance textbooks', 'Build a free foundation in economics, business, and finance using peer-reviewed textbooks.', ['finance', 'financial analysis', 'economics']),
      freeResource('Financial Modeling Prep community discussions', 'https://www.reddit.com/r/FinancialCareers/', 'Finance career community', 'Read peer discussions about analyst recruiting, financial modeling, and early-career preparation; independently verify advice.', ['financial analyst', 'finance', 'career community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('27-101') || /animator|multimedia artist|3d artist|motion graphics/.test(title),
    resources: [
      freeResource('Blender tutorials', 'https://www.blender.org/support/tutorials/', 'Free 3D and animation training', 'Learn 3D modeling, animation, and visual production using free Blender software and tutorials.', ['3d', 'animation', 'visual design']),
      freeResource('Blender Artists community', 'https://blenderartists.org/', 'Creative practitioner forum', 'Share work, ask workflow questions, and learn from an active community of Blender artists.', ['3d', 'animation', 'community', 'portfolio'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('27-1024') || /graphic designer|illustrator|digital artist/.test(title),
    resources: [
      freeResource('Krita documentation', 'https://docs.krita.org/', 'Free digital-art reference', 'Learn digital painting workflows using free, open-source illustration software.', ['illustration', 'digital art', 'painting']),
      freeResource('Society of the Sacred Pixel design community', 'https://www.societyofthesacredpixel.com/resources', 'Free graphic-design community and learning', 'Use free articles, portfolio advice, design briefs, and virtual community activities to build design skills and case studies.', ['graphic design', 'portfolio', 'design brief', 'community', 'critique']),
      freeResource('Blender Artists community', 'https://blenderartists.org/', 'Creative practitioner forum', 'Use the community to request critique and learn portfolio workflows; its focus is 3D and Blender rather than general graphic design.', ['digital art', 'portfolio', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('27-4021') || /photographer|photography|photographic/.test(title),
    resources: [
      freeResource('PIXLS.US photography community', 'https://discuss.pixls.us/', 'Photography practitioner community', 'Ask questions and share workflows around open-source photography, RAW processing, and image editing.', ['photography', 'RAW processing', 'darktable', 'community']),
      freeResource('darktable documentation', 'https://docs.darktable.org/', 'Free photography workflow reference', 'Learn non-destructive RAW photo processing with the open-source darktable workflow.', ['photography', 'RAW', 'photo editing'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('53-303') || /truck driver|heavy truck driver|delivery driver|commercial driver/.test(title),
    resources: [
      freeResource('FMCSA commercial driver guidance', 'https://www.fmcsa.dot.gov/registration/commercial-drivers-license', 'Official CDL reference', 'Review federal commercial-driver licensing information; state testing, training, and license fees may still apply.', ['CDL', 'truck driver', 'transportation']),
      freeResource('Minnesota State Transportation Center of Excellence', 'https://minntran.org/educator-resources/', 'Open truck-driving education resources', 'Find links to free and open truck-driving workforce materials and program-support resources; Minnesota-specific training routes may not apply elsewhere.', ['truck driver', 'CDL', 'Minnesota', 'transportation'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('53-201') || /pilot|aircraft pilot|commercial pilot|flight instructor/.test(title),
    resources: [
      freeResource('FAA Safety Team', 'https://www.faa.gov/faasteam', 'Free aviation safety learning', 'Find FAA safety education, online training, and proficiency resources for aviation participants.', ['pilot', 'aviation', 'flight safety']),
      freeResource('FAA Pilot Training and Testing', 'https://www.faa.gov/training_testing', 'Official pilot training reference', 'Review FAA pilot training and testing information; flight hours, instructors, medical certification, and practical tests can involve substantial costs.', ['pilot', 'flight training', 'aviation'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('47-2031') || /carpenter|carpentry/.test(title),
    resources: [
      freeResource('Empower Trade free carpentry training', 'https://empowertrade.org/apply/', 'Free trades training and mentorship', 'Apply for no-cost introductory carpentry training and mentorship; cohorts have limited availability.', ['carpentry', 'construction', 'mentorship'], 'Free introductory program advertised by the nonprofit; acceptance and session availability vary.'),
      freeResource('SkillsCommons carpentry materials', 'https://www.skillscommons.org/', 'Open carpentry training', 'Search free open workforce education materials for carpentry and construction skills.', ['carpentry', 'construction', 'framing'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('51-4121') || /welder|welding|solderer|fabricator/.test(title),
    resources: [
      freeResource('WeldingWeb community', 'https://weldingweb.com/', 'Welding practitioner forum', 'Discuss welding processes, shop practice, equipment selection, and troubleshooting with other welders.', ['welding', 'fabrication', 'community']),
      freeResource('SkillsCommons welding materials', 'https://www.skillscommons.org/', 'Open welding training', 'Search free open workforce education materials for welding and industrial technology.', ['welding', 'fabrication', 'manufacturing'])
    ]
  },
];

export function buildCareerLearningGuide(career: Pick<CareerDetail, 'soc' | 'title' | 'typicalEducation' | 'relatedWorkExperience' | 'typicalOnTheJobTraining'> & Partial<Pick<CareerDetail, 'onetCode'>>): CareerLearningGuide {
  const group = career.soc.slice(0, 2);
  const title = career.title.toLowerCase();
  const isRegulated = ['21', '23', '25', '29', '31', '33'].includes(group) || career.soc.startsWith('53-') ||
    /nurse|teacher|social worker|counselor|attorney|lawyer|police|firefighter|emt|paramedic/.test(title);
  const isHandsOn = ['17', '47', '49', '51', '53'].includes(group) ||
    /electrician|plumber|welder|mechanic|technician|carpenter|hvac|chef|cook/.test(title);
  const isSoftware = career.soc.startsWith('15-1252') || /software developer|software engineer|programmer/.test(title);
  const isData = career.soc.startsWith('15-2051') || /data scientist|data analyst|data engineer|statistician/.test(title);
  const isCyber = career.soc.startsWith('15-1212') || /cybersecurity|information security|security analyst|penetration tester/.test(title);
  const isNetwork = career.soc.startsWith('15-1241') || career.soc.startsWith('15-1242') || /network administrator|systems administrator|network engineer|cloud administrator/.test(title);
  const isHealthcare = group === '29' || group === '31' || /nurse|medical assistant|health technologist|physician|pharmacist|therapist/.test(title);
  const isTeaching = group === '25' || /teacher|educator|instructional coordinator/.test(title);
  const isTrades = ['47', '49', '51'].includes(group) || /electrician|plumber|welder|hvac|carpenter|mechanic/.test(title);
  const isAccounting = career.soc.startsWith('13-2011') || career.soc.startsWith('43-3031') || /accountant|bookkeeper|auditor|accounting clerk/.test(title);
  const isFinance = career.soc.startsWith('13-2051') || /financial analyst|investment analyst|budget analyst/.test(title);
  const isHumanResources = career.soc.startsWith('13-1071') || /human resources specialist|hr specialist|recruiter|talent acquisition/.test(title);
  const isLogistics = career.soc.startsWith('13-1081') || /logistician|logistics analyst|supply chain/.test(title);
  const isLegal = group === '23' || /paralegal|legal assistant|law clerk|attorney|lawyer/.test(title);
  const isSocialServices = group === '21' || /social worker|case worker|community service|mental health counselor|substance abuse counselor/.test(title);
  const isCreative = group === '27' || /designer|artist|animator|photographer/.test(title);
  const isSalesMarketing = group === '41' || /marketing|sales representative|market research/.test(title);
  const isTransportation = career.soc.startsWith('53-') || /truck driver|commercial driver|pilot|flight instructor|delivery driver/.test(title);
  const isPublicSafety = group === '33' || /firefighter|police officer|emt|paramedic/.test(title);
  const learningApproach = isTrades
    ? 'Use a supervised, hands-on route: learn safety and tool fundamentals, compare registered apprenticeships and employer training, then build verified task experience under qualified supervision. Do not treat videos or informal advice as authorization to perform regulated work.'
    : isHealthcare
      ? 'Start with the exact state-approved education and credential route for this occupation. Pair evidence-based study with supervised clinical practice; online resources can reinforce learning but cannot replace required coursework, clinical hours, exams, or licensure.'
      : isTeaching
        ? 'Check the state licensure route and grade or subject requirements first. Build subject knowledge, instructional practice, accessible lesson plans, and supervised classroom experience; requirements differ by state and role.'
        : isSoftware
          ? 'Follow a structured sequence: programming fundamentals, version control, testing, databases and APIs, then a specialization. Build and publish small working projects, request code review, and contribute to an established open-source project.'
          : isCyber
            ? 'Start with networking, Linux, operating-system and scripting fundamentals. Then follow a defensive or offensive track, practice only in authorized labs, document investigations or findings, and build a small portfolio of reproducible security work. Treat certifications as optional until local job postings show which ones employers require.'
            : isNetwork
              ? 'Learn networking fundamentals, routing, DNS, Linux and Windows administration, identity, and troubleshooting. Build a small lab, document network diagrams and change procedures, and practice cloud or infrastructure automation before specializing.'
              : isData
                ? 'Learn spreadsheet and SQL foundations, statistics, then Python or R and visualization. Practice on public datasets, explain your decisions, and publish reproducible projects with clear business or research questions.'
                : isAccounting
                  ? 'Build accounting fundamentals, spreadsheet fluency, reconciliations, journal entries, and financial-statement analysis. Practice with realistic examples and verify employer expectations for accounting software and credentials before paying for exam preparation.'
                  : isFinance
                    ? 'Strengthen financial statement analysis, corporate finance, economics, spreadsheet modeling, and data interpretation. Create documented valuation, budgeting, or forecasting case studies using public data, and distinguish investment credentials from employer preferences.'
                    : isHumanResources
                      ? 'Learn recruiting workflows, employment documentation, employee relations, HR information systems, compensation basics, and the employment laws relevant to your jurisdiction. Practice structured interview plans and policy writing; use practitioner communities for perspective, not legal advice.'
                      : isLogistics
                        ? 'Learn inventory control, procurement, demand planning, warehouse and transport operations, spreadsheets, SQL, and supply-chain metrics. Build a small case study that explains a bottleneck, service-level measure, or inventory decision.'
                        : isLegal
                          ? 'Build legal research, citation, document preparation, confidentiality, and jurisdiction-specific procedure skills. Practice with public opinions and statutes under supervision; paralegal work does not authorize independent legal advice or representation.'
                          : isSocialServices
                            ? 'Build interviewing, case documentation, referral, ethics, trauma-informed practice, and evidence-informed service skills. Learn local service networks and practice under qualified supervision; verify licensing and scope-of-practice requirements for the exact role.'
                            : isCreative
                              ? 'Learn the tools and principles used in the specific creative discipline, then develop a focused portfolio of realistic briefs or commissions. Seek critique from working practitioners and explain your process, constraints, accessibility choices, and revisions.'
                              : isSalesMarketing
                                ? 'Learn customer research, product knowledge, outreach, CRM, communication, and performance measurement. Build a small ethical sales or campaign case study with a clear goal, measurable results, and a reflection on what you would improve.'
                                : isTransportation
                                  ? 'Start with the safety rules, operational procedures, and licensing path for the exact vehicle or transport role. Use official manuals and free theory materials first, then plan the practical hours, supervised instruction, medical checks, and exams that may carry costs.'
                                  : isPublicSafety
                                    ? 'Learn the incident-command framework, local protocols, public-safety law, communication, and required physical or technical skills. Use official free study materials, then complete approved academy, clinical, or supervised field training for the exact role.'
                                    : 'Combine a recognized foundation with realistic practice, feedback from working people in the field, and evidence of applied skill. Compare the exact requirements in several current job postings before buying training.';
  const steps = [
    { title: 'Verify the real entry requirements', description: 'Use the occupation-specific official references and several current employer postings. Separate legally required licenses, accredited education, supervised hours, and exams from preferences that can be met with experience or a portfolio.' },
    { title: 'Choose a credible low-cost route', description: 'Compare free public learning, open textbooks, libraries, community programs, public workforce services, apprenticeships, and employer training before considering paid courses. Check total cost, prerequisites, completion expectations, and employer recognition.' },
    { title: 'Learn the job-specific foundations', description: learningApproach },
    { title: 'Practice with feedback', description: isHandsOn ? 'Use supervised labs, shop projects, approved simulations, or apprenticeship work. Follow safety rules and document the tasks you can perform independently.' : 'Complete realistic exercises or projects, ask a practitioner community for specific feedback, and keep evidence that demonstrates the role’s actual responsibilities.' },
    { title: 'Check readiness and credentials', description: 'Ask a working professional, instructor, or local employer to review your work. Confirm licensing and credential rules with the responsible authority; apply to trainee, assistant, internship, or entry-level roles when your evidence matches the requirements.' }
  ];
  const specific = SPECIALTY_RESOURCE_RULES.filter((rule) => rule.matches(career.soc, title)).flatMap((rule) => rule.resources);
  const resourcesByUrl = new Map<string, CareerGuideResource>();
  const onetResource = freeResource(
    'O*NET profile: ' + career.title,
    'https://www.onetonline.org/link/summary/' + encodeURIComponent(career.onetCode ?? career.soc + '.00'),
    'Official occupation profile',
    'Review this exact occupation’s tasks, skills, tools, work context, and related occupations.',
    ['occupation', career.title.toLowerCase(), 'tasks', 'skills']
  );
  for (const resource of [
    onetResource,
    ...GENERAL_RESOURCES.slice(1),
    ...EXPANDED_GENERAL_RESOURCES,
    ...(RESOURCES_BY_GROUP[group] ?? []),
    ...(EXPANDED_GROUP_RESOURCES[group] ?? []),
    ...specific,
    ...EXPANDED_SPECIALTY_RESOURCE_RULES.filter((rule) => rule.matches(career.soc, title)).flatMap((rule) => rule.resources)
  ]) {
    if (!resourcesByUrl.has(resource.url)) resourcesByUrl.set(resource.url, resource);
  }
  return {
    introduction: learningApproach,
    steps,
    resources: [...resourcesByUrl.values()],
    caution: isRegulated
      ? 'Online learning is supplementary. Regulated roles can require approved education, supervised hours, background checks, examinations, and jurisdiction-specific licenses. Verify requirements with the responsible regulator before enrolling or accepting work.'
      : 'Free resources can build foundational skills, but they do not guarantee employment or replace employer-specific training. Verify the current scope, cost, and recognition of any credential before paying.'
  };
}

export function getCareerJobSources(title: string): CareerJobSource[] {
  const query = encodeURIComponent(title);
  return [
    { title: 'Search jobs in Maxer', url: '/?q=' + query, description: 'Use Maxer’s main job search and add your city, ZIP code, employment type, and source filters.', market: 'local', marketLabel: 'Local and regional', external: false },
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
  occupationCode: string; title: string; url: string; category: CareerLearningResourceCategory; access: CareerLearningResourceAccess; notes: string;
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Provide a valid learning resource.');
  const value = input as Record<string, unknown>;
  const occupationCode = typeof value.occupationCode === 'string' ? value.occupationCode : '';
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const rawUrl = typeof value.url === 'string' ? value.url.trim() : '';
  const category = value.category as CareerLearningResourceCategory;
  const access = value.access === undefined ? 'unknown' : value.access as CareerLearningResourceAccess;
  const notes = typeof value.notes === 'string' ? value.notes.trim() : '';
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)) throw new Error('Select a valid occupation profile.');
  if (!title || title.length > 120) throw new Error('Resource title must be between 1 and 120 characters.');
  if (!RESOURCE_CATEGORIES.has(category)) throw new Error('Select a valid resource type.');
  if (!['free', 'freemium', 'paid', 'unknown'].includes(access)) throw new Error('Select a valid access-cost label.');
  if (notes.length > 500) throw new Error('Resource notes cannot exceed 500 characters.');
  let parsed: URL;
  try { parsed = new URL(rawUrl); } catch { throw new Error('Enter a valid HTTPS URL.'); }
  if (rawUrl.length > 2048 || parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error('Learning resource links must use a valid HTTPS address.');
  }
  return { occupationCode, title, url: parsed.toString(), category, access, notes };
}

export function listCareerLearningResources(ownerId: number, occupationCode: string): CareerLearningResource[] {
  return getDatabase().sqlite.prepare(
    'SELECT id,title,url,category,access,notes,created_at AS createdAt FROM career_learning_resources WHERE owner_id=? AND occupation_code=? ORDER BY created_at DESC,id DESC'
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
    client.prepare('INSERT INTO career_learning_resources(id,owner_id,occupation_code,title,url,category,access,notes,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
      .run(id, ownerId, resource.occupationCode, resource.title, resource.url, resource.category, resource.access, resource.notes, now, now);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new Error('This URL is already saved for this career.');
    throw error;
  }
  return { id, title: resource.title, url: resource.url, category: resource.category, access: resource.access, notes: resource.notes, createdAt: now };
}

export function deleteCareerLearningResource(ownerId: number, id: string): boolean {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1 || !/^[0-9a-f-]{36}$/i.test(id)) return false;
  return getDatabase().sqlite.prepare('DELETE FROM career_learning_resources WHERE id=? AND owner_id=?').run(id, ownerId).changes === 1;
}


export function listHiddenCareerRecommendationUrls(ownerId: number, occupationCode: string): string[] {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1 || !/^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)) return [];
  return (getDatabase().sqlite.prepare(
    'SELECT resource_url AS resourceUrl FROM career_learning_recommendation_preferences WHERE owner_id=? AND occupation_code=? ORDER BY hidden_at DESC'
  ).all(ownerId, occupationCode) as Array<{ resourceUrl: string }>).map((row) => row.resourceUrl);
}

export function setCareerRecommendationHidden(ownerId: number, occupationCode: string, resourceUrl: string, hidden: boolean): boolean {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Authentication required.');
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)) throw new Error('Select a valid occupation profile.');
  if (typeof hidden !== 'boolean' || typeof resourceUrl !== 'string' || resourceUrl.length > 2048) throw new Error('Provide a valid recommendation preference.');
  const career = getCareerDetail(occupationCode);
  if (!career) throw new Error('The selected occupation profile was not found.');
  if (!buildCareerLearningGuide(career).resources.some((resource) => resource.url === resourceUrl)) throw new Error('Only Maxer recommendations for this occupation can be hidden.');
  const client = getDatabase().sqlite;
  if (!hidden) {
    client.prepare('DELETE FROM career_learning_recommendation_preferences WHERE owner_id=? AND occupation_code=? AND resource_url=?').run(ownerId, occupationCode, resourceUrl);
    return false;
  }
  const count = (client.prepare('SELECT COUNT(*) AS count FROM career_learning_recommendation_preferences WHERE owner_id=? AND occupation_code=?').get(ownerId, occupationCode) as { count: number }).count;
  if (count >= 300) throw new Error('You can hide up to 300 recommendations for each career.');
  client.prepare('INSERT OR IGNORE INTO career_learning_recommendation_preferences(owner_id,occupation_code,resource_url,hidden_at) VALUES(?,?,?,?)').run(ownerId, occupationCode, resourceUrl, new Date().toISOString());
  return true;
}
