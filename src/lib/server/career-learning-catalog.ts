import type { CareerGuideResource, CareerLearningResourceCategory } from './career-learning.js';

const item = (
  title: string,
  url: string,
  type: CareerLearningResourceCategory,
  category: string,
  description: string,
  keywords: string[],
  access: 'free' | 'freemium' = 'free',
  accessNote = access === 'free'
    ? 'Free learning material or public reference. Confirm any optional credential, membership, or event fee with the provider.'
    : 'Free material is available; optional memberships, exams, certificates, or advanced features may cost extra.'
): CareerGuideResource => ({ title, url, type, category, description, access, accessNote, keywords });

export const EXPANDED_GENERAL_RESOURCES: CareerGuideResource[] = [
  item('OpenLearn by The Open University', 'https://www.open.edu/openlearn/', 'course', 'Free university short courses', 'Study free short courses across business, education, health, technology, science, and the arts. Check each course page for its learning outcomes and any optional paid credit.', ['all careers', 'short courses', 'university', 'professional development']),
  item('HP LIFE free business courses', 'https://www.life-global.org/', 'course', 'Free business and digital skills', 'Take free self-paced courses in entrepreneurship, finance, marketing, communication, and digital business skills.', ['business', 'finance', 'marketing', 'communication', 'entrepreneurship']),
  item('NonprofitReady', 'https://www.nonprofitready.org/', 'course', 'Free nonprofit professional training', 'Access a large free library for fundraising, grant writing, leadership, governance, accounting, operations, marketing, and volunteer engagement.', ['nonprofit', 'fundraising', 'grant writing', 'leadership', 'operations']),
  item('Google Applied Digital Skills', 'https://applieddigitalskills.withgoogle.com/', 'course', 'Free workplace digital-skills lessons', 'Practice practical digital workflows using project-based lessons for productivity, collaboration, communication, and workplace technology.', ['digital skills', 'office', 'productivity', 'communication']),
  item('GCFGlobal learning library', 'https://edu.gcfglobal.org/', 'course', 'Free foundational and workplace lessons', 'Build computer, office-software, math, reading, and career-readiness foundations through free lessons and practice.', ['computer basics', 'office', 'career readiness', 'digital literacy']),
  item('Khan Academy', 'https://www.khanacademy.org/', 'course', 'Free academic foundations', 'Strengthen math, science, computing, economics, and other foundational subjects with free lessons and practice.', ['math', 'science', 'computing', 'economics', 'foundations']),
  item('MIT OpenCourseWare', 'https://ocw.mit.edu/', 'course', 'Open university course materials', 'Browse free course notes, assignments, readings, and lecture materials across engineering, science, computing, management, and more. Materials are not MIT enrollment or credit.', ['engineering', 'science', 'technology', 'business', 'course materials']),
  item('MERLOT open learning materials', 'https://www.merlot.org/merlot/', 'reference', 'Open education library', 'Search a peer-curated collection of open learning materials across career and academic disciplines.', ['open education', 'textbooks', 'workforce', 'teaching']),
  item('OER Commons', 'https://www.oercommons.org/', 'reference', 'Open educational resources', 'Find openly licensed teaching and learning materials, course collections, lesson plans, and workforce resources.', ['open education', 'lesson plans', 'workforce', 'textbooks']),
  item('WorldCat libraries', 'https://www.worldcat.org/libraries', 'other', 'Public and academic library finder', 'Find libraries that may provide free books, academic databases, software access, career workshops, makerspaces, and research help. Card eligibility and database access vary.', ['library', 'local', 'books', 'databases', 'workshops']),
  item('CareerForce Minnesota training programs', 'https://careerforce.mn.gov/training-programs', 'official', 'Minnesota public workforce training finder', 'Search Minnesota training opportunities. Listed programs may be free for eligible job seekers; confirm eligibility, location, start dates, and remaining costs.', ['Minnesota', 'workforce', 'training', 'career change'], 'freemium', 'Search is free. Program funding and eligibility vary; not every listed program is free for every applicant.'),
  item('CareerOneStop', 'https://www.careeronestop.org/', 'official', 'U.S. Department of Labor career services', 'Compare career paths, local training, credentials, apprenticeships, job-search guidance, and workforce services.', ['career planning', 'training', 'credentials', 'apprenticeship']),
  item('USAGov job-training guide', 'https://www.usa.gov/job-training', 'official', 'Federal and state training guidance', 'Learn how to find state and federal job-training programs and check eligibility, funding, and available support.', ['free training', 'workforce', 'government', 'financial aid']),
  item('Apprenticeship.gov', 'https://www.apprenticeship.gov/', 'official', 'Registered apprenticeship information', 'Explore registered apprenticeships that combine paid work, supervised instruction, and progressive skills development.', ['apprenticeship', 'paid training', 'trades', 'career entry']),
  item('O*NET OnLine', 'https://www.onetonline.org/', 'official', 'Occupation and skill profiles', 'Review occupation tasks, skills, knowledge, tools, work activities, and related job titles to focus learning on actual work.', ['occupation', 'tasks', 'skills', 'job duties']),
  item('BLS Occupational Outlook Handbook', 'https://www.bls.gov/ooh/', 'official', 'Occupation entry and labor-market reference', 'Compare typical education, duties, wages, and outlook. Use it as a starting point, then confirm current local licensing and employer requirements.', ['occupations', 'education', 'pay', 'job outlook']),
  item('U.S. Department of Labor CareerOneStop credential finder', 'https://www.careeronestop.org/Toolkit/Training/find-certifications.aspx', 'official', 'Credential and certification lookup', 'Research occupational certifications and issuing organizations. A listed credential is not automatically required or valuable for every employer.', ['certifications', 'credentials', 'licensing']),
  item('U.S. Department of Labor Registered Apprenticeship partner finder', 'https://www.apprenticeship.gov/partner-finder', 'official', 'Apprenticeship program contacts', 'Find apprenticeship sponsors and partners to ask about occupations, entry requirements, paid training, and application windows.', ['apprenticeship', 'sponsors', 'trades', 'training']),
  item('Class Central free-course search', 'https://www.classcentral.com/', 'other', 'Course discovery directory', 'Search courses from universities and learning platforms. Review the individual provider page because audit access, certificates, and subscriptions have different costs.', ['course search', 'MOOC', 'university', 'online learning'], 'freemium', 'The directory is free to search; linked courses, certificates, and subscriptions have mixed pricing.'),
  item('VolunteerMatch', 'https://www.volunteermatch.org/', 'other', 'Experience-building opportunities', 'Find volunteer projects that may help build transferable experience, references, and community connections. Check role requirements and expenses before committing.', ['volunteering', 'experience', 'community', 'portfolio']),
  item('Idealist learning and nonprofit resources', 'https://www.idealist.org/', 'other', 'Social-impact career community', 'Explore nonprofit and social-impact organizations, career resources, and volunteer opportunities to understand mission-driven work.', ['nonprofit', 'social impact', 'volunteering', 'community']),
  item('Toastmasters club finder', 'https://www.toastmasters.org/find-a-club', 'community', 'Communication and leadership practice', 'Find a local club to practice public speaking, structured feedback, facilitation, and leadership. Club dues and guest policies vary.', ['communication', 'public speaking', 'leadership', 'community'], 'freemium', 'Club visits may be free; membership and participation fees vary by club.'),
  item('Stack Exchange network', 'https://stackexchange.com/sites', 'community', 'Specialist peer Q&A communities', 'Find occupation and subject-specific Q&A communities. Treat answers as peer input and verify regulated, safety-critical, or legal guidance against authoritative sources.', ['community', 'professional questions', 'peer learning', 'Q&A']),
  item('Reddit career and professional communities', 'https://www.reddit.com/topics/careers', 'community', 'Peer experience and career discussion', 'Discover occupation-specific communities and firsthand discussions. Community posts are anecdotal; verify credentials, licensing, safety, and compensation claims independently.', ['community', 'career change', 'peer advice', 'occupation']),
  item('GitHub Explore', 'https://github.com/explore', 'practice', 'Open-source projects and portfolios', 'Find public projects, starter issues, documentation, and real-world collaboration opportunities for technical and creative roles.', ['GitHub', 'open source', 'portfolio', 'projects']),
  item('PublicSkills open practice materials', 'https://www.skillscommons.org/', 'practice', 'Community-college workforce materials', 'Search open workforce-development materials created by colleges and training partners. Relevance and completeness vary by collection.', ['workforce', 'community college', 'technical skills', 'open education']),
  item('Saylor Academy', 'https://saylor.org/CourseCatalog', 'course', 'Free self-paced college and career courses', 'Study free self-paced courses in business, computer science, communication, mathematics, and other foundations.', ['business', 'computer science', 'communication', 'college foundations']),
  item('Open Textbook Library', 'https://open.umn.edu/opentextbooks', 'reference', 'University of Minnesota open textbooks', 'Find peer-reviewed, openly licensed textbooks across business, computer science, education, humanities, mathematics, and sciences.', ['textbooks', 'open education', 'Minnesota', 'university']),
  item('LibreTexts', 'https://libretexts.org/', 'reference', 'Open textbooks and course materials', 'Search free open textbooks and learning materials across science, engineering, business, humanities, and workforce subjects.', ['textbooks', 'science', 'engineering', 'open education']),
  item('DigitalLearn', 'https://www.digitallearn.org/', 'course', 'Free digital-literacy lessons', 'Practice computer basics, internet use, online safety, and everyday digital skills through public-library learning materials.', ['digital literacy', 'computer basics', 'online safety', 'workplace']),
  item('Alison free-to-study courses', 'https://alison.com/', 'course', 'Free-to-study course catalog', 'Study a broad range of career and workplace subjects at no cost; digital certificates, diplomas, and some services have fees.', ['career skills', 'business', 'technology', 'healthcare'], 'freemium', 'Courses can be studied free; optional certificates, diplomas, and other services are paid.'),
  item('edX course catalog', 'https://www.edx.org/search', 'other', 'University and industry course directory', 'Search courses from universities and training providers. Free audit access varies by course; certificates, graded work, and extended access may require payment.', ['university', 'course search', 'professional development'], 'freemium', 'Some courses offer free audit access; certificates, graded assignments, and some course access require payment.'),
  item('Harvard free online courses', 'https://pll.harvard.edu/catalog/free', 'course', 'Free university course catalog', 'Browse Harvard courses currently listed as free. Confirm whether a specific course is self-paced and whether a verified certificate costs extra.', ['university', 'computer science', 'business', 'health']),
  item('Stanford Online free courses', 'https://online.stanford.edu/free-courses', 'course', 'Free Stanford course directory', 'Find Stanford Online courses offered for free. Enrollment terms, schedules, and certificates vary by course.', ['university', 'engineering', 'technology', 'science']),
  item('OASIS open educational resources search', 'https://oasis.geneseo.edu/', 'reference', 'Open education discovery index', 'Search open textbooks, course materials, interactive lessons, and other openly available resources from multiple repositories.', ['open education', 'textbooks', 'course materials', 'research'])
];

export const EXPANDED_GROUP_RESOURCES: Record<string, CareerGuideResource[]> = {
  '11': [
    item('SCORE free small-business mentoring', 'https://www.score.org/find-mentor', 'community', 'Volunteer business mentor network', 'Request free mentoring from experienced business owners and professionals; mentor availability and industry fit vary by location.', ['management', 'entrepreneurship', 'operations', 'small business']),
    item('SBA Learning Platform', 'https://www.sba.gov/sba-learning-platform', 'course', 'Small-business management lessons', 'Study business planning, finance, marketing, operations, and management through free SBA learning materials.', ['business', 'management', 'finance', 'leadership']),
    item('NonprofitReady leadership and governance', 'https://www.nonprofitready.org/', 'course', 'Free nonprofit management training', 'Find free courses in governance, nonprofit operations, volunteer management, fundraising, and leadership.', ['nonprofit management', 'governance', 'fundraising'])
  ],
  '13': [
    item('SEC Investor.gov', 'https://www.investor.gov/', 'official', 'Financial markets and securities reference', 'Study securities markets, investment products, disclosures, and investor-protection concepts using official SEC educational material.', ['finance', 'investment', 'securities', 'compliance']),
    item('Federal Reserve Education', 'https://www.federalreserveeducation.org/', 'course', 'Economics and financial-system education', 'Use free learning materials about money, banking, economics, monetary policy, and financial systems.', ['economics', 'banking', 'finance', 'risk']),
    item('IRS Tax Professionals', 'https://www.irs.gov/tax-professionals', 'official', 'Tax practitioner guidance', 'Find official tax law updates, forms, e-services, continuing-education references, and professional guidance. Check credential and representation rules.', ['accounting', 'tax', 'payroll', 'compliance'])
  ],
  '15': [
    item('The Missing Semester of Your CS Education', 'https://missing.csail.mit.edu/', 'course', 'Practical computing foundations', 'Learn command-line tools, shell scripting, editors, version control, debugging, and developer workflows through a free MIT course.', ['software', 'Linux', 'terminal', 'developer tools']),
    item('roadmap.sh', 'https://roadmap.sh/', 'practice', 'Community-maintained technical learning roadmaps', 'Follow visual roadmaps for software development, DevOps, cybersecurity, data, AI, and IT roles; use the roadmap as a guide rather than a hiring guarantee.', ['software', 'IT', 'data', 'DevOps', 'roadmaps']),
    item('Stack Overflow', 'https://stackoverflow.com/', 'community', 'Developer peer Q&A', 'Search focused technical questions and explanations from working developers. Check answer dates and reproduce solutions before relying on them.', ['programming', 'software', 'debugging', 'community'])
  ],
  '17': [
    item('Engineering Toolbox', 'https://www.engineeringtoolbox.com/', 'reference', 'Engineering calculations and data', 'Look up engineering reference tables, material properties, units, formulas, and applied technical information. Verify calculations against applicable codes and standards.', ['engineering', 'calculations', 'mechanical', 'civil']),
    item('NASA Technical Reports Server', 'https://ntrs.nasa.gov/', 'reference', 'Public aerospace and engineering research', 'Search technical reports and research publications for aerospace, systems, materials, engineering, and applied science topics.', ['engineering', 'aerospace', 'research', 'technical reports']),
    item('NIST Engineering Laboratory', 'https://www.nist.gov/el', 'official', 'Engineering measurement and standards research', 'Explore public research, measurement science, building technology, manufacturing, and engineering standards information.', ['engineering', 'measurement', 'manufacturing', 'standards'])
  ],
  '19': [
    item('PubMed', 'https://pubmed.ncbi.nlm.nih.gov/', 'reference', 'Biomedical and life-sciences literature', 'Search biomedical literature and abstracts to learn research methods and current topics. Full-text availability depends on the publisher or repository.', ['biology', 'medicine', 'research', 'laboratory']),
    item('NASA Earthdata', 'https://earthdata.nasa.gov/', 'practice', 'Open Earth-science datasets', 'Explore public satellite and Earth-science datasets for research, environmental analysis, GIS, and data-science practice.', ['earth science', 'GIS', 'climate', 'data']),
    item('Zooniverse', 'https://www.zooniverse.org/', 'community', 'Collaborative citizen-science projects', 'Contribute to real research projects with scientists and volunteers; project instructions and prerequisites vary.', ['science', 'research', 'citizen science', 'community'])
  ],
  '21': [
    item('SAMHSA training and technical assistance', 'https://www.samhsa.gov/technical-assistance', 'official', 'Behavioral-health practice guidance', 'Find public training, evidence-based resources, and technical assistance for behavioral health and community-service work.', ['social work', 'behavioral health', 'substance use', 'community services']),
    item('Child Welfare Information Gateway', 'https://www.childwelfare.gov/', 'official', 'Child and family services reference', 'Search federal publications, practice resources, policy material, and training information for child-welfare professionals.', ['child welfare', 'social work', 'case management']),
    item('National Human Services Assembly', 'https://www.nationalassembly.org/', 'community', 'Human-services practitioner network', 'Explore cross-sector resources and networks for organizations working in human services and community support.', ['human services', 'nonprofit', 'community', 'advocacy'])
  ],
  '23': [
    item('CourtListener', 'https://www.courtlistener.com/', 'practice', 'Open legal research and court records', 'Search free court opinions and available docket records to practice legal research and citation workflows.', ['law', 'paralegal', 'legal research', 'court opinions']),
    item('Justia Legal Research', 'https://www.justia.com/', 'reference', 'Public legal information and case law', 'Use free legal information, case-law resources, codes, and legal commentary as a starting point for research.', ['law', 'paralegal', 'legal research', 'case law']),
    item('U.S. Courts educational resources', 'https://www.uscourts.gov/about-federal-courts/educational-resources', 'official', 'Federal court system and procedure', 'Learn about federal courts, court operations, and legal-system processes through official educational resources.', ['law', 'court', 'legal assistant', 'court operations'])
  ],
  '25': [
    item('IRIS Center', 'https://iris.peabody.vanderbilt.edu/', 'course', 'Free educator training modules', 'Complete free evidence-based modules on instruction, classroom management, disability, and inclusive teaching. Modules are supplementary to state-approved teacher preparation.', ['teaching', 'special education', 'classroom', 'instruction']),
    item('National Center for Education Statistics', 'https://nces.ed.gov/', 'official', 'Education data and research', 'Use official education statistics, surveys, and datasets for teaching, school leadership, education research, and policy roles.', ['education', 'teaching', 'school administration', 'research']),
    item('Edutopia', 'https://www.edutopia.org/', 'community', 'Educator practice and classroom ideas', 'Explore free educator stories, classroom strategies, case studies, and practitioner discussions.', ['teaching', 'classroom', 'pedagogy', 'professional learning'])
  ],
  '27': [
    item('Blender documentation and tutorials', 'https://www.blender.org/support/tutorials/', 'course', 'Free 3D content and animation learning', 'Learn 3D modeling, animation, rendering, and production using open-source Blender and public learning materials.', ['3D', 'animation', 'visual effects', 'design']),
    item('Krita documentation', 'https://docs.krita.org/', 'reference', 'Digital illustration software reference', 'Learn painting, illustration, brushes, layers, and digital-art workflow using free open-source software.', ['illustration', 'digital art', 'painting', 'design']),
    item('GIMP documentation', 'https://docs.gimp.org/', 'reference', 'Image editing and compositing reference', 'Learn image editing, retouching, layers, and graphics workflows with free open-source tools.', ['graphic design', 'photo editing', 'compositing']),
    item('Open Source Design', 'https://opensourcedesign.net/', 'community', 'Open-source design collaboration', 'Join a free community for design feedback, open-source projects, workgroups, and peer discussion.', ['design', 'UX', 'UI', 'portfolio', 'community'])
  ],
  '29': [
    item('MedlinePlus', 'https://medlineplus.gov/', 'reference', 'Public medical and health reference', 'Read evidence-based health information and medical terminology from the U.S. National Library of Medicine.', ['healthcare', 'medicine', 'patient education', 'medical terminology']),
    item('CDC TRAIN', 'https://www.train.org/cdctrain/welcome', 'course', 'Public-health training directory', 'Find public-health and healthcare courses, including free learning. Availability and fees depend on the individual course and partner.', ['public health', 'healthcare', 'infection control', 'training'], 'freemium', 'The directory is free; individual courses may be free, restricted, or paid.'),
    item('AHRQ Patient Safety Network', 'https://psnet.ahrq.gov/', 'reference', 'Patient-safety research and case studies', 'Study free patient-safety articles, case studies, evidence, and learning resources. Apply content within approved clinical training and scope of practice.', ['nursing', 'patient safety', 'clinical quality', 'healthcare']),
  ],
  '31': [
    item('CDC Project Firstline', 'https://www.cdc.gov/project-firstline/', 'course', 'Infection-prevention learning', 'Use free infection-prevention training and resources designed for frontline healthcare workers.', ['CNA', 'medical assistant', 'infection prevention', 'healthcare']),
    item('MedlinePlus medical dictionary', 'https://medlineplus.gov/medicaldictionary.html', 'reference', 'Medical terminology reference', 'Look up health and clinical terms using a public National Library of Medicine resource.', ['medical assistant', 'patient care', 'medical terminology'])
  ],
  '33': [
    item('FEMA Emergency Management Institute', 'https://training.fema.gov/', 'course', 'Public emergency-management training', 'Find FEMA independent-study courses and emergency-management learning materials. Some advanced programs have eligibility or enrollment requirements.', ['public safety', 'emergency management', 'incident command']),
    item('National Incident Management System', 'https://www.fema.gov/emergency-managers/nims', 'official', 'Incident command and response framework', 'Learn the NIMS framework and terminology used in coordinated emergency response.', ['fire', 'police', 'EMS', 'incident command']),
  ],
  '35': [
    item('USDA Food Safety and Inspection Service', 'https://www.fsis.usda.gov/food-safety', 'official', 'Food handling and safety guidance', 'Review federal guidance on safe food handling, preparation, storage, and foodborne illness prevention.', ['food service', 'cook', 'restaurant', 'food safety']),
    item('FDA Food Code', 'https://www.fda.gov/food/retail-food-protection/fda-food-code', 'official', 'Retail food-safety model code', 'Study the FDA model food code and check which edition and amendments your local health authority has adopted.', ['food safety', 'restaurant', 'kitchen', 'hospitality']),
    item('ChefTalk', 'https://cheftalk.com/', 'community', 'Culinary practitioner forums', 'Read and join discussions about kitchen work, recipes, equipment, food preparation, and professional cooking.', ['chef', 'cook', 'culinary', 'restaurant'])
  ],
  '37': [
    item('USDA Forest Service learning resources', 'https://www.fs.usda.gov/learn', 'official', 'Forestry and natural-resources education', 'Explore public learning materials about forests, land stewardship, fire ecology, and natural-resource careers.', ['forestry', 'groundskeeping', 'environment', 'conservation']),
    item('Arbor Day Foundation tree resources', 'https://www.arborday.org/trees/', 'reference', 'Tree-care and urban forestry learning', 'Study tree selection, planting, care, and urban forestry basics; use qualified local arborists and safety procedures for hazardous work.', ['arborist', 'landscaping', 'tree care', 'horticulture']),
    item('EPA Integrated Pest Management', 'https://www.epa.gov/safepestcontrol/integrated-pest-management-ipm-principles', 'official', 'Pest-management principles', 'Learn prevention-focused integrated pest-management concepts and safer approaches to pest control.', ['groundskeeping', 'pest control', 'environment', 'landscaping'])
  ],
  '41': [
    item('Salesforce Trailhead', 'https://trailhead.salesforce.com/', 'course', 'Free CRM and business-technology training', 'Complete interactive learning modules for CRM, sales operations, customer service, analytics, and Salesforce tools.', ['sales', 'CRM', 'customer service', 'operations']),
    item('HubSpot Academy', 'https://academy.hubspot.com/', 'course', 'Free sales, marketing, and service courses', 'Learn prospecting, inbound marketing, content, CRM, customer service, and sales operations through free online courses.', ['sales', 'marketing', 'CRM', 'customer service']),
    item('Google Skillshop', 'https://skillshop.withgoogle.com/', 'course', 'Google advertising and analytics training', 'Learn Google Ads, Analytics, and related tools through self-paced training; confirm fees for any specific exam or credential.', ['marketing', 'advertising', 'analytics', 'sales']),
    item('Poynter News University', 'https://www.poynter.org/shop/', 'course', 'Journalism and communications learning', 'Find reporting, writing, editing, fact-checking, and media-literacy training. Some resources are free while workshops and courses may be paid.', ['journalism', 'communications', 'writing', 'media'], 'freemium', 'Free articles and selected resources are available; many courses, workshops, and events are paid.')
  ],
  '43': [
    item('Google Workspace Learning Center', 'https://support.google.com/a/users/', 'course', 'Free office productivity tutorials', 'Learn practical Google Docs, Sheets, Slides, Drive, and collaboration workflows using official tutorials.', ['administrative assistant', 'office', 'spreadsheets', 'productivity']),
    item('Microsoft Learn', 'https://learn.microsoft.com/training/', 'course', 'Free Microsoft technology training', 'Use free modules for Microsoft 365, Excel-related data workflows, identity, business applications, and workplace technology. Exams may cost extra.', ['office', 'Excel', 'Microsoft 365', 'administration'], 'freemium', 'Self-paced learning modules are free; optional exams, credentials, and instructor-led training may cost extra.'),
    item('GCFGlobal workplace skills', 'https://edu.gcfglobal.org/en/topics/work/', 'course', 'Free office and workplace lessons', 'Practice workplace communication, computer basics, office software, and professional skills.', ['office', 'administrative', 'workplace', 'computer skills']),
    item('NARA records management training', 'https://www.archives.gov/records-mgmt/training', 'official', 'Federal records-management guidance', 'Study public records-management basics, retention concepts, and official training material. Employer and jurisdiction rules still control.', ['records clerk', 'administrative', 'records management', 'compliance'])
  ],
  '45': [
    item('ATTRA Sustainable Agriculture', 'https://attra.ncat.org/', 'reference', 'Free sustainable-agriculture knowledge base', 'Explore practical publications, webinars, and technical assistance for sustainable farming and natural-resource work. Availability of individual assistance can depend on eligibility.', ['agriculture', 'soil', 'livestock', 'sustainable farming']),
    item('USDA Natural Resources Conservation Service', 'https://www.nrcs.usda.gov/', 'official', 'Conservation and land-management guidance', 'Use official conservation resources, practice standards, and planning references for agriculture and natural-resource occupations.', ['agriculture', 'conservation', 'soil', 'land management']),
    item('eXtension and Cooperative Extension', 'https://extension.org/', 'community', 'Public university extension network', 'Connect with land-grant university education and local expertise about crops, horticulture, livestock, food systems, and natural resources.', ['farming', 'horticulture', 'livestock', 'community']),
    item('Farmers.gov', 'https://www.farmers.gov/', 'official', 'Farm program and operational guidance', 'Research federal farm programs, conservation assistance, beginning-farmer resources, and operational support.', ['farming', 'agriculture', 'farm management', 'conservation'])
  ],
  '47': [
    item('Explore The Trades', 'https://explorethetrades.org/', 'course', 'Skilled-trades career and learning guidance', 'Explore plumbing, HVAC, and electrical career information, introductory materials, and pathways into the trades.', ['construction', 'plumbing', 'HVAC', 'electrical', 'apprenticeship']),
    item('OSHA construction safety topics', 'https://www.osha.gov/construction', 'official', 'Construction safety and health reference', 'Study public construction-safety requirements and hazard guidance; online reading does not replace employer-required training or site authorization.', ['construction', 'safety', 'carpentry', 'electrical']),
  ],
  '49': [
    item('HVAC School', 'https://www.hvacrschool.com/', 'course', 'Free HVAC and refrigeration learning', 'Study HVAC and refrigeration concepts through free articles, podcasts, videos, and practical field discussions. Follow manufacturer instructions and qualified supervision for hands-on tasks.', ['HVAC', 'refrigeration', 'maintenance', 'troubleshooting']),
    item('iFixit repair guides', 'https://www.ifixit.com/', 'practice', 'Community-contributed repair instructions', 'Learn diagnostic thinking and repair workflows from public guides; coverage varies, and equipment-specific safety procedures still apply.', ['maintenance', 'repair', 'diagnostics', 'technician']),
    item('Plant Services maintenance resources', 'https://www.plantservices.com/', 'reference', 'Industrial maintenance knowledge', 'Read public material on reliability, maintenance planning, operations, and industrial equipment. Some premium material may require registration or payment.', ['industrial maintenance', 'reliability', 'operations'], 'freemium', 'Public articles are available; some premium content and events may be paid.')
  ],
  '51': [
    item('NIST Manufacturing Extension Partnership', 'https://www.nist.gov/mep', 'official', 'Manufacturing improvement network', 'Find regional centers and public manufacturing resources for process improvement, quality, workforce development, and small manufacturers. Specific services may have fees.', ['manufacturing', 'quality', 'lean', 'process improvement'], 'freemium', 'Public information is free; some center services, consulting, or training may be paid.'),
    item('OSHA manufacturing safety topics', 'https://www.osha.gov/manufacturing', 'official', 'Manufacturing workplace safety', 'Review official hazard and safety guidance for manufacturing work. Required training and employer procedures still apply.', ['manufacturing', 'safety', 'production', 'shop']),
    item('SkillsCommons industrial maintenance materials', 'https://www.skillscommons.org/', 'practice', 'Open industrial and technical training', 'Search free open technical training materials for manufacturing, industrial maintenance, quality, and production processes.', ['manufacturing', 'industrial maintenance', 'quality', 'production'])
  ],
  '55': [
    item('Today’s Military career exploration', 'https://www.todaysmilitary.com/', 'official', 'Military occupation and training information', 'Explore military career fields, role descriptions, and general entry information. Verify all eligibility and service commitments with official recruiting sources.', ['military', 'service careers', 'occupation', 'training']),
    item('VA Transition Assistance Program', 'https://www.benefits.va.gov/transition/tap.asp', 'official', 'Military-to-civilian transition guidance', 'Review transition assistance information for service members moving into civilian work, education, and training.', ['military transition', 'veterans', 'civilian careers']),
    item('Credentialing Opportunities On-Line (COOL)', 'https://www.cool.osd.mil/', 'official', 'Military credential and certification mapping', 'Research civilian credentials connected to military occupational experience. Eligibility, exam funding, and program access depend on service rules.', ['military', 'credentials', 'certifications', 'career transition'])
  ]
};

export const EXPANDED_SPECIALTY_RESOURCE_RULES: Array<{
  matches: (soc: string, title: string) => boolean;
  resources: CareerGuideResource[];
}> = [
  {
    matches: (soc, title) => soc.startsWith('15-125') || /software developer|software engineer|web developer|programmer/.test(title),
    resources: [
      item('The Odin Project', 'https://www.theodinproject.com/paths', 'course', 'Free project-based software curriculum', 'Follow a structured, project-based path with an open curriculum and peer support.', ['software', 'web development', 'JavaScript', 'portfolio']),
      item('freeCodeCamp', 'https://www.freecodecamp.org/learn/', 'practice', 'Free coding projects and exercises', 'Build programming skills through hands-on projects, exercises, and a learner community.', ['software', 'coding', 'web', 'projects']),
      item('MDN Web Docs', 'https://developer.mozilla.org/', 'reference', 'Web platform documentation', 'Learn and reference HTML, CSS, JavaScript, browser APIs, accessibility, and web development.', ['web development', 'JavaScript', 'HTML', 'CSS']),
      item('GitHub open-source contribution guide', 'https://opensource.guide/how-to-contribute/', 'practice', 'Open-source portfolio experience', 'Learn how to find projects, make contributions, write issues, and collaborate through pull requests.', ['software', 'open source', 'GitHub', 'portfolio'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-121') || /cybersecurity|information security|security analyst|penetration tester|digital forensics|incident responder/.test(title),
    resources: [
      item('OWASP learning and project library', 'https://owasp.org/', 'reference', 'Application-security standards and projects', 'Study application-security guidance, testing projects, secure development practices, and community-maintained security references.', ['cybersecurity', 'application security', 'secure coding', 'OWASP']),
      item('PortSwigger Web Security Academy', 'https://portswigger.net/web-security', 'practice', 'Free web-security labs', 'Learn web-security concepts through guided material and hands-on labs; use only authorized targets.', ['cybersecurity', 'web security', 'penetration testing']),
      item('picoCTF', 'https://picoctf.org/', 'practice', 'Free security challenges', 'Practice security fundamentals through educational capture-the-flag challenges.', ['cybersecurity', 'CTF', 'practice']),
      item('CyberDefenders', 'https://cyberdefenders.org/blueteam-ctf-challenges/', 'practice', 'Blue-team and DFIR community labs', 'Practice SOC analysis, threat hunting, and digital-forensics workflows with community challenges and writeups.', ['SOC', 'DFIR', 'blue team', 'incident response'], 'freemium', 'Selected community labs are free; premium CyberRange labs and extended access are paid.'),
      item('DetectionLab project', 'https://github.com/clong/DetectionLab', 'practice', 'Open-source defensive-security lab', 'Review an open-source blue-team lab project for understanding log generation, detection engineering, and security tooling. Check maintenance status before building it.', ['cybersecurity', 'blue team', 'SIEM', 'lab']),
      item('NIST NICE Framework', 'https://www.nist.gov/itl/applied-cybersecurity/nice/nice-framework-resource-center', 'official', 'Cybersecurity work roles and skills', 'Map cybersecurity work roles to tasks, knowledge, and skills when choosing a specialization and training path.', ['cybersecurity', 'NICE', 'job roles', 'skills'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-205') || /data analyst|data scientist|data engineer|business intelligence|statistician/.test(title),
    resources: [
      item('Kaggle Learn', 'https://www.kaggle.com/learn', 'practice', 'Free data and machine-learning exercises', 'Practice Python, SQL, data visualization, and machine learning with short lessons and public datasets.', ['data', 'SQL', 'Python', 'machine learning']),
      item('DataTalks.Club', 'https://github.com/DataTalksClub', 'community', 'Community-led data engineering courses', 'Join open-source courses, study groups, peer review, and technical discussions for data engineering and machine learning.', ['data engineering', 'data science', 'machine learning', 'community']),
      item('R for Data Science', 'https://r4ds.hadley.nz/', 'reference', 'Open data-science textbook', 'Study data import, transformation, visualization, and communication using R.', ['data analysis', 'R', 'statistics']),
      item('SQLBolt', 'https://sqlbolt.com/', 'practice', 'Interactive SQL lessons', 'Practice SQL queries and relational-database concepts in short interactive exercises.', ['SQL', 'database', 'data analyst'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-124') || /network administrator|systems administrator|network engineer|cloud administrator|devops engineer/.test(title),
    resources: [
      item('Cisco Skills for All', 'https://skillsforall.com/', 'course', 'Free networking and IT courses', 'Build networking, cybersecurity, and IT foundations with free Cisco learning paths.', ['networking', 'IT', 'Cisco', 'systems']),
      item('Linux Journey', 'https://linuxjourney.com/', 'course', 'Free Linux learning path', 'Learn Linux concepts in sequence, from shell basics to networking and permissions.', ['Linux', 'systems administration', 'networking']),
      item('OverTheWire Wargames', 'https://overthewire.org/wargames/', 'practice', 'Free command-line and security practice', 'Build terminal, Linux, and security fundamentals through progressively challenging exercises.', ['Linux', 'shell', 'networking', 'security']),
      item('Microsoft Learn role-based training', 'https://learn.microsoft.com/training/', 'course', 'Cloud and enterprise IT learning', 'Use free self-paced modules for cloud, identity, endpoints, infrastructure, and administration. Optional exams cost extra.', ['cloud', 'Microsoft', 'systems administration'], 'freemium', 'Learning modules are free; optional certification exams and instructor-led training may cost extra.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('15-1255') || /user experience|UX designer|user interface|UI designer|product designer/.test(title),
    resources: [
      item('W3C Web Accessibility Initiative', 'https://www.w3.org/WAI/fundamentals/', 'reference', 'Accessibility standards and learning', 'Learn accessibility principles, evaluation methods, and practical guidance for inclusive digital products.', ['UX', 'UI', 'accessibility', 'design']),
      item('Laws of UX', 'https://lawsofux.com/', 'reference', 'Human-centered design principles', 'Review concise explanations of cognitive principles that influence user experience and interface design.', ['UX', 'human factors', 'design']),
      item('Figma Community', 'https://www.figma.com/community', 'community', 'Design files and community examples', 'Study community files and design patterns; inspect each file license before reusing assets.', ['UX', 'UI', 'design systems', 'portfolio'], 'freemium', 'Community browsing is free; some creators offer paid assets and templates.'),
      item('Designed.org', 'https://designed.org/', 'community', 'Free design mentorship and critique', 'Connect with designers and explore free discussions, critique, mentorship, learning paths, and career conversations.', ['UX', 'UI', 'design', 'portfolio', 'mentorship'])
    ]
  },
  {
    matches: (soc, title) => /registered nurse|nurse practitioner|licensed practical nurse|licensed vocational nurse/.test(title) || soc.startsWith('29-114'),
    resources: [
      item('Open RN nursing textbooks', 'https://www.ncbi.nlm.nih.gov/books/NBK590025/', 'course', 'Open nursing curriculum', 'Use openly licensed, peer-reviewed nursing textbooks and virtual learning materials.', ['RN', 'nursing', 'clinical skills']),
      item('AllNurses', 'https://allnurses.com/', 'community', 'Nursing specialty and career forums', 'Compare peer experiences about specialties, education, residencies, and career transitions; validate clinical advice with current approved guidance.', ['nursing', 'specialty', 'community']),
      item('TheNewRN learning center', 'https://thenewrn.com/nurse-learning-center/', 'practice', 'Free nursing quizzes and learning tools', 'Use free lessons, quizzes, self-assessments, and interactive learning tools as supplementary study.', ['nursing', 'NCLEX', 'practice']),
      item('AHRQ TeamSTEPPS', 'https://www.ahrq.gov/teamstepps-program/index.html', 'course', 'Healthcare teamwork and communication', 'Study evidence-based teamwork, communication, and patient-safety tools used in healthcare settings.', ['nursing', 'patient safety', 'communication', 'teamwork'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('29-206') || /medical laboratory|clinical laboratory|lab technologist|phlebotomist/.test(title),
    resources: [
      item('CDC Laboratory Training', 'https://www.cdc.gov/labtraining/', 'course', 'Public laboratory training', 'Find free CDC learning and resources on laboratory quality, biosafety, diagnostics, and public-health laboratory practices.', ['laboratory', 'phlebotomy', 'biosafety', 'diagnostics']),
      item('Clinical and Laboratory Standards Institute', 'https://clsi.org/', 'reference', 'Laboratory standards reference', 'Use the public resources and education information to understand laboratory quality standards; many standards, products, and courses are paid.', ['medical laboratory', 'quality', 'clinical lab'], 'freemium', 'Public information is available; many standards documents and professional courses require payment.'),
      item('Lab Tests Online', 'https://www.testing.com/', 'reference', 'Laboratory test explanations', 'Review public explanations of medical laboratory tests and terminology. This is background reference, not a substitute for clinical interpretation.', ['laboratory', 'diagnostics', 'medical terminology'])
    ]
  },
  {
    matches: (soc, title) => /physician|surgeon|dentist|pharmacist|physical therapist|occupational therapist|respiratory therapist/.test(title),
    resources: [
      item('NCBI Bookshelf', 'https://www.ncbi.nlm.nih.gov/books/', 'reference', 'Open biomedical books and reports', 'Read public biomedical books and reports for background study; use current clinical guidelines and supervised training for care decisions.', ['medicine', 'healthcare', 'clinical reference', 'biomedical']),
      item('MedlinePlus', 'https://medlineplus.gov/', 'reference', 'Public health and medical reference', 'Build terminology and patient-education knowledge with National Library of Medicine content.', ['healthcare', 'medicine', 'patient education']),
      item('CDC TRAIN', 'https://www.train.org/cdctrain/welcome', 'course', 'Public-health training search', 'Find public-health and clinical courses; course cost and eligibility vary by provider.', ['clinical', 'public health', 'healthcare'], 'freemium', 'The directory is free; individual courses may be free, restricted, or paid.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('25-') || /teacher|educator|instructional coordinator|special education/.test(title),
    resources: [
      item('IRIS Center', 'https://iris.peabody.vanderbilt.edu/', 'course', 'Free evidence-based educator modules', 'Study inclusive instruction, classroom management, disability, and evidence-based teaching strategies through free modules.', ['teaching', 'special education', 'instruction', 'classroom']),
      item('Reading Rockets', 'https://www.readingrockets.org/', 'reference', 'Literacy instruction and reading research', 'Explore free resources for literacy, reading instruction, dyslexia, and family engagement.', ['teacher', 'literacy', 'reading', 'education']),
      item('Teaching Channel', 'https://www.teachingchannel.com/', 'community', 'Teacher practice and classroom examples', 'Explore teacher-created classroom examples and instructional resources; access to some features or programs may require registration or payment.', ['teacher', 'classroom', 'instruction'], 'freemium', 'Selected public resources are free; some programs and services require payment.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-201') || soc.startsWith('43-303') || /accountant|auditor|bookkeeper|accounting clerk|tax preparer/.test(title),
    resources: [
      item('AccountingCoach', 'https://www.accountingcoach.com/materials', 'course', 'Accounting lessons and quizzes', 'Access free explanations, practice quizzes, Q&A, and a dictionary to reinforce accounting and bookkeeping foundations.', ['accounting', 'bookkeeping', 'audit', 'tax'], 'freemium', 'Linked free materials are no-cost; PRO videos, downloads, and certificates require payment.'),
      item('Accounting Stack Exchange', 'https://accounting.stackexchange.com/', 'community', 'Accounting practitioner Q&A', 'Read peer discussions about accounting concepts and workflows; validate tax, audit, and reporting requirements with authoritative standards.', ['accounting', 'audit', 'community']),
      item('IRS Tax Professionals', 'https://www.irs.gov/tax-professionals', 'official', 'Tax practitioner guidance', 'Use official tax guidance, forms, e-services, and professional notices; verify the credentials and representation rights relevant to the role.', ['tax', 'accounting', 'compliance'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-107') || /human resources specialist|HR specialist|recruiter|talent acquisition/.test(title),
    resources: [
      item('SHRM HR topics and resources', 'https://www.shrm.org/topics-tools', 'reference', 'HR professional guidance', 'Browse public articles and topic guides about recruiting, employee relations, compensation, and HR operations.', ['HR', 'recruiting', 'employee relations'], 'freemium', 'Public articles are free; membership, events, courses, and certification products may cost extra.'),
      item('EEOC employer guidance', 'https://www.eeoc.gov/employers', 'official', 'Workplace discrimination compliance', 'Study official employer guidance about equal employment opportunity and federal workplace discrimination rules.', ['HR', 'recruiting', 'employment law', 'compliance']),
      item('NLRB employer and employee resources', 'https://www.nlrb.gov/', 'official', 'Labor relations guidance', 'Learn about labor rights, workplace representation, and National Labor Relations Board procedures.', ['HR', 'labor relations', 'employee relations'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-108') || /logistician|logistics analyst|supply chain|procurement specialist/.test(title),
    resources: [
      item('MIT logistics and supply-chain course materials', 'https://ocw.mit.edu/course-lists/transportation-logistics-and-supply-chains/', 'course', 'Open logistics course materials', 'Study free course material covering logistics, inventory, transportation planning, and supply-chain management.', ['logistics', 'supply chain', 'inventory', 'procurement']),
      item('ASCM supply-chain resources', 'https://www.ascm.org/', 'reference', 'Supply-chain profession resources', 'Explore supply-chain career, terminology, and professional resources. Membership and certification preparation/exams can be paid.', ['supply chain', 'operations', 'procurement'], 'freemium', 'Public articles and information are free; memberships, courses, and certifications may cost extra.'),
      item('r/supplychain', 'https://www.reddit.com/r/supplychain/', 'community', 'Supply-chain practitioner community', 'Read peer discussions about procurement, inventory, logistics, and operations; independently verify operational and regulatory advice.', ['supply chain', 'inventory', 'procurement', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-205') || /financial analyst|investment analyst|budget analyst|personal financial advisor/.test(title),
    resources: [
      item('CFA Institute Investment Foundations overview', 'https://www.cfainstitute.org/programs/investment-foundations', 'course', 'Investment-industry foundations', 'Review the investment foundations program and its current access terms. Credential programs and examinations are not assumed free.', ['finance', 'investment', 'financial analysis'], 'freemium', 'Public introductory information is free; program access, credentials, or examinations may have fees.'),
      item('SEC EDGAR', 'https://www.sec.gov/edgar/search/', 'practice', 'Public-company filings for analysis', 'Practice financial statement and company research using public SEC filings and disclosures.', ['financial analysis', 'accounting', 'valuation', 'research']),
      item('OpenStax business and finance textbooks', 'https://openstax.org/subjects/business', 'course', 'Open finance and economics textbooks', 'Build foundations in economics, finance, and business with free peer-reviewed textbooks.', ['finance', 'economics', 'financial analysis'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('13-116') || /marketing specialist|market research analyst|digital marketer|SEO specialist/.test(title),
    resources: [
      item('HubSpot Academy', 'https://academy.hubspot.com/', 'course', 'Free marketing and sales courses', 'Learn content, inbound marketing, email, sales, CRM, and analytics through free courses.', ['marketing', 'content', 'CRM', 'SEO']),
      item('Google Skillshop', 'https://skillshop.withgoogle.com/', 'course', 'Free advertising and analytics training', 'Learn Google Ads and Analytics tools through self-paced lessons; check whether specific exams or credentials cost extra.', ['marketing', 'advertising', 'analytics']),
      item('Google Trends', 'https://trends.google.com/', 'practice', 'Search-interest research tool', 'Explore search-interest patterns and compare topics to practice audience, market, and content research.', ['marketing', 'market research', 'SEO', 'analytics'])
    ]
  },
  {
    matches: (soc, title) => /project management specialist|project manager|program manager/.test(title) || soc.startsWith('13-1082'),
    resources: [
      item('PMI KICKOFF', 'https://www.pmi.org/kickoff', 'course', 'Free project-management basics', 'Use PMI introductory project-management learning and templates to understand project planning and delivery.', ['project management', 'planning', 'agile', 'operations']),
      item('The Scrum Guide', 'https://scrumguides.org/', 'reference', 'Official Scrum framework guide', 'Read the free official Scrum Guide and translations to understand roles, events, and artifacts.', ['project management', 'Scrum', 'Agile', 'software']),
      item('Atlassian Agile Coach', 'https://www.atlassian.com/agile', 'course', 'Free Agile and teamwork learning', 'Learn Agile, Scrum, Kanban, retrospectives, and team workflows through free guides and examples.', ['project management', 'Agile', 'Scrum', 'Kanban'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('47-211') || /electrician|electrical power-line|electrical installer/.test(title),
    resources: [
      item('ElectricianTalk', 'https://www.electriciantalk.com/', 'community', 'Electrician practitioner forums', 'Read trade discussions about installations, electrical code, tools, estimating, and apprenticeship experiences. Verify code and safety information with official sources.', ['electrician', 'electrical', 'community']),
      item('Mike Holt free electrical articles', 'https://www.mikeholt.com/', 'reference', 'Electrical trade explanations', 'Use free educational articles and code explanations to reinforce fundamentals.', ['electrical', 'NEC', 'code'], 'freemium', 'Articles are free; course packages, books, and other training products may be paid.'),
      item('Empower Trade electrician training', 'https://empowertrade.org/our-programs/electrician-training/', 'course', 'Free online electrician introduction and mentorship', 'Study electrical theory, trade math, diagrams, tools, and job-site safety at no cost. This virtual beginner program does not issue licenses or apprenticeship hours; hands-on work requires supervised training.', ['electrician', 'electrical', 'mentorship'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('47-215') || /plumber|pipefitter|steamfitter/.test(title),
    resources: [
      item('Empower Trade plumbing training', 'https://empowertrade.org/our-programs/', 'course', 'Free plumbing introduction and trades mentorship', 'Explore Empower Trade free introductory plumbing learning and mentoring within its U.S. skilled-trades program. Check current application availability; the program does not award a plumbing license or apprenticeship hours.', ['plumbing', 'pipefitting', 'mentorship']),
      item('r/Plumbing', 'https://www.reddit.com/r/Plumbing/', 'community', 'Plumbing practitioner community', 'Read discussions about trade work, tools, and apprenticeship experiences. Do not substitute posts for code or licensed supervision.', ['plumbing', 'community', 'apprenticeship']),
      item('SkillsCommons plumbing and HVAC materials', 'https://www.skillscommons.org/', 'practice', 'Open plumbing and HVAC workforce learning', 'Search free community-college learning materials for plumbing, HVAC, and related technical training.', ['plumbing', 'HVAC', 'technical training'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('49-902') || /HVAC|heating|air conditioning|refrigeration mechanic/.test(title),
    resources: [
      item('HVAC School', 'https://www.hvacrschool.com/', 'course', 'Free HVAC field education', 'Use free articles, podcasts, and videos to learn HVAC and refrigeration concepts. Follow manufacturer instructions and qualified supervision for hands-on work.', ['HVAC', 'heating', 'refrigeration', 'troubleshooting']),
      item('r/HVAC', 'https://www.reddit.com/r/HVAC/', 'community', 'HVAC technician community', 'Read practitioner discussions to learn trade vocabulary and common issues; confirm safety-critical work with approved training.', ['HVAC', 'community', 'repair']),
      item('Empower Trade HVAC training', 'https://empowertrade.org/our-programs/hvac-training/', 'course', 'Free online HVAC introduction and mentorship', 'Study HVAC fundamentals, electrical basics, tools, measurement, diagrams, safety, and beginner diagnostics at no cost. This is introductory training, not EPA Section 608 certification or a state license.', ['HVAC', 'refrigeration', 'mentorship'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('51-412') || /welder|welding|solderer|fabricator/.test(title),
    resources: [
      item('WeldingWeb', 'https://weldingweb.com/', 'community', 'Welding practitioner forum', 'Discuss welding processes, shop practice, equipment selection, and troubleshooting with other welders.', ['welding', 'fabrication', 'community']),
      item('Weld.com', 'https://weld.com/', 'course', 'Welding demonstrations and learning', 'Explore welding demonstrations, videos, and educational material. Confirm the price of any linked course, event, or paid training.', ['welding', 'fabrication', 'metalwork'], 'freemium', 'Some public videos and articles are free; selected training and events may be paid.'),
      item('SkillsCommons welding materials', 'https://www.skillscommons.org/', 'practice', 'Open welding and manufacturing training', 'Search free workforce-development materials for welding, metal fabrication, and industrial technology.', ['welding', 'fabrication', 'manufacturing'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('49-302') || /automotive service technician|automotive mechanic|diesel mechanic/.test(title),
    resources: [
      item('TechForce Foundation', 'https://techforce.org/workingtechs/', 'community', 'Free automotive and diesel technician network', 'Connect technicians, students, instructors, and industry professionals; explore free career support, events, training, and technician community programs.', ['automotive', 'diesel', 'mechanic', 'technician']),
      item('iFixit repair guides', 'https://www.ifixit.com/', 'practice', 'Repair instructions and troubleshooting', 'Learn systematic diagnosis and repair workflows from public guides; vehicle and equipment coverage varies.', ['automotive', 'repair', 'diagnostics']),
      item('Minnesota State Transportation Center of Excellence', 'https://minntran.org/educator-resources/', 'reference', 'Minnesota transportation and technician learning links', 'Find open transportation, automotive, and diesel learning links. Some linked manufacturer programs are intended for students or partner schools.', ['Minnesota', 'automotive', 'diesel', 'transportation'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('35-101') || /chef|head cook|restaurant cook/.test(title),
    resources: [
      item('ChefTalk', 'https://cheftalk.com/', 'community', 'Professional cooking forums', 'Discuss kitchen work, food preparation, culinary techniques, and equipment with other cooks and chefs.', ['chef', 'culinary', 'kitchen']),
      item('USDA Food Safety', 'https://www.fsis.usda.gov/food-safety', 'official', 'Food handling and preparation guidance', 'Study free food-safety guidance on safe handling, preparation, and storage.', ['food safety', 'restaurant', 'kitchen']),
      item('FDA Food Code', 'https://www.fda.gov/food/retail-food-protection/fda-food-code', 'official', 'Retail food code reference', 'Read the FDA model food code and confirm the edition adopted by the local health authority.', ['food service', 'health code', 'restaurant'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('23-201') || /paralegal|legal assistant|law clerk/.test(title),
    resources: [
      item('NALA Resource Navigator', 'https://nala.org/resourcenavigator/', 'reference', 'Paralegal professional resources', 'Use public career, education, and practice resources from the paralegal association; check fees for optional events and programs.', ['paralegal', 'legal assistant', 'legal research']),
      item('Perfectly Paralegal resource directory', 'https://perfectlyparalegal.com/paralegal-resources/', 'reference', 'Free paralegal research directory', 'Find legal research, courts, rules, career information, and practice resources in a curated directory.', ['paralegal', 'legal assistant', 'legal research']),
      item('r/paralegal', 'https://www.reddit.com/r/paralegal/', 'community', 'Paralegal peer community', 'Read peer discussions about legal support work, office practice, research workflows, and career development; verify procedure with authoritative sources.', ['paralegal', 'legal assistant', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('21-102') || /social worker|case worker|community service specialist|mental health counselor|substance abuse counselor|marriage and family therapist/.test(title),
    resources: [
      item('SocialWorkersToolbox', 'https://www.socialworkerstoolbox.com/', 'practice', 'Free social-work worksheets and practice tools', 'Browse free downloadable worksheets, assessment aids, conversation prompts, therapeutic activities, and practical tools for social workers.', ['social work', 'case work', 'assessment', 'practice']),
      item('NASW Social Work Talks', 'https://www.socialworkers.org/podcast', 'community', 'Social-work practitioner podcast', 'Listen to free conversations with social workers and experts about practice, policy, ethics, and professional issues.', ['social work', 'podcast', 'practice']),
      item('Child Welfare Information Gateway', 'https://www.childwelfare.gov/', 'official', 'Federal child-welfare guidance', 'Find public publications, practice resources, and training information for child and family services.', ['social work', 'child welfare', 'human services']),
      item('Mind Remake Project clinical library', 'https://mindremakeproject.org/free-clinical-resource-library/', 'reference', 'Behavioral-health practice resource library', 'Explore resources for counselors, therapists, social workers, and students; some linked books and training products are paid.', ['counseling', 'therapy', 'social work'], 'freemium', 'Many articles and worksheets are free; some recommended books, courses, and tools are paid.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('33-305') || /police officer|sheriff patrol officer|law enforcement officer/.test(title),
    resources: [
      item('Police1', 'https://www.police1.com/', 'community', 'Law-enforcement professional community', 'Read public law-enforcement analysis, career resources, professional discussions, and practice guidance.', ['police', 'law enforcement', 'public safety'], 'freemium', 'Public articles are free; some member and academy resources may have separate terms or costs.'),
      item('FBI Law Enforcement Bulletin', 'https://leb.fbi.gov/', 'reference', 'Public law-enforcement research and practice', 'Read public FBI articles on investigations, leadership, training, and law-enforcement practice.', ['law enforcement', 'police', 'investigations']),
      item('COPS Training Portal', 'https://copstrainingportal.org/', 'course', 'Free law-enforcement training', 'Access public on-demand courses, eGuides, toolkits, and training videos funded by the U.S. Department of Justice COPS Office.', ['police', 'community policing', 'training'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('33-201') || /firefighter|fire inspector|fire investigator/.test(title),
    resources: [
      item('FEMA Independent Study Program', 'https://training.fema.gov/is/', 'course', 'Free emergency-management courses', 'Take self-paced FEMA courses on emergency response and incident management. Verify local academy and credential requirements separately.', ['firefighter', 'emergency response', 'incident command']),
      item('Fire Engineering', 'https://www.fireengineering.com/', 'reference', 'Fire-service articles and practice resources', 'Read public fire-service articles, technical discussions, and operational education; some training, events, and products are paid.', ['firefighter', 'fire service', 'community'], 'freemium', 'Public articles are free; premium training, conferences, and products may be paid.'),
      item('r/Firefighting', 'https://www.reddit.com/r/Firefighting/', 'community', 'Fire-service peer community', 'Read discussions about fire-service work, training pathways, equipment, and station life; verify safety-critical procedures with official standards and instructors.', ['firefighter', 'fire service', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('29-204') || /EMT|paramedic|emergency medical technician/.test(title),
    resources: [
      item('National Highway Traffic Safety Administration EMS', 'https://www.ems.gov/', 'official', 'National EMS guidance and resources', 'Find federal EMS system information, education resources, and national guidance. State certification and approved education requirements still apply.', ['EMS', 'paramedic', 'EMT', 'emergency response']),
      item('r/EMS', 'https://www.reddit.com/r/EMS/', 'community', 'EMS practitioner discussions', 'Read EMS practitioner discussions about education, field practice, and career paths; follow medical direction and local protocols.', ['EMS', 'paramedic', 'EMT', 'community']),
      item('FEMA Independent Study Program', 'https://training.fema.gov/is/', 'course', 'Free incident-management courses', 'Study free incident-management topics as a supplement; these do not replace EMS education, state authorization, or clinical competency assessment.', ['EMS', 'incident command', 'emergency response'])
    ]
  },
  {
  {
    matches: (soc, title) => soc.startsWith('17-101') || /architect|landscape architect/.test(title),
    resources: [
      item('NCARB candidate and architect resources', 'https://www.ncarb.org/become-architect/earn-license/ncarb-outreach-events/candidate-and-architect-resources', 'official', 'Architect licensure and experience guidance', 'Review the Architectural Experience Program, Architect Registration Examination guidelines, and official steps toward U.S. architectural licensure. Examination and application fees may apply.', ['architecture', 'architect', 'licensure', 'ARE']),
      item('Archinect', 'https://archinect.com/', 'community', 'Architecture community and project discussions', 'Explore architecture news, project discussions, professional community conversations, and career resources.', ['architecture', 'architect', 'design', 'community'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('29-113') || soc.startsWith('29-2056') || /veterinarian|veterinary technician|veterinary technologist/.test(title),
    resources: [
      item('Merck Veterinary Manual', 'https://www.merckvetmanual.com/', 'reference', 'Free veterinary clinical reference', 'Use a commercial-free veterinary reference written and reviewed by veterinarians, covering animal diseases, care, and management across species.', ['veterinarian', 'veterinary technician', 'animal health', 'clinical reference'])
    ]
  },
  {
    matches: (soc, title) => /journalist|reporter|correspondent|news analyst|news editor|investigative reporter/.test(title),
    resources: [
      item('Google News Initiative courses', 'https://newsinitiative.withgoogle.com/resources/courses/', 'course', 'Free digital journalism and verification lessons', 'Study digital reporting, search research, data visualization, source verification, and fact-checking tools through free lessons and courses.', ['journalism', 'reporting', 'fact checking', 'data journalism']),
      item('Investigative Reporters and Editors training', 'https://www.ire.org/training/', 'community', 'Investigative journalism training and peer network', 'Explore investigative reporting training, watchdog skills, data journalism, and fellowships. Many sessions are free for members; membership and some training may cost extra.', ['journalism', 'investigative reporting', 'data journalism'], 'freemium', 'Some training is free to members and fellowships may cover costs; membership and selected training can be paid.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('47-203') || /carpenter|carpentry|cabinetmaker/.test(title),
    resources: [
      item('Empower Trade carpentry and trades training', 'https://empowertrade.org/our-programs/', 'course', 'Free introductory carpentry and skilled-trades training', 'Explore free introductory carpentry, tool-safety, trade-math, and job-site learning with mentorship. Program availability is limited and it does not replace an apprenticeship or required hands-on supervision.', ['carpentry', 'carpenter', 'construction', 'mentorship']),
      item('r/Carpentry', 'https://www.reddit.com/r/Carpentry/', 'community', 'Carpenter and woodworking community', 'Read trade discussions about carpentry techniques, tools, materials, estimating, and job-site practice. Verify structural and safety advice against codes and qualified supervision.', ['carpentry', 'woodworking', 'construction', 'community'])
    ]
  },
    matches: (soc, title) => soc.startsWith('31-113') || /nursing assistant|nurse aide|certified nursing assistant|\bcna\b/.test(title),
    resources: [
      item('Nursing Assistant open textbook (WisTech Open)', 'https://wtcs.pressbooks.pub/nurseassist/', 'course', 'Free open nursing-assistant curriculum', 'Study nursing-assistant foundations, patient-care skills, client rights, scope of practice, and job-seeking skills using a CC BY open textbook. It supports, but does not replace, a state-approved CNA program or competency evaluation.', ['CNA', 'nursing assistant', 'patient care', 'healthcare support'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('53-303') || /truck driver|commercial driver|CDL/.test(title),
    resources: [
      item('FMCSA commercial driver resources', 'https://www.fmcsa.dot.gov/registration/commercial-drivers-license', 'official', 'Commercial driver licensing reference', 'Review federal CDL requirements and links to state licensing information. Training, testing, medical exams, and license fees may still apply.', ['CDL', 'truck driver', 'transportation', 'licensing'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('53-201') || /pilot|flight instructor|airline pilot/.test(title),
    resources: [
      item('FAA Safety Team', 'https://www.faa.gov/faasteam', 'course', 'Free aviation safety education', 'Find aviation safety education, online courses, and proficiency resources for pilots and aviation participants.', ['pilot', 'aviation', 'flight safety'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('53-305') || /bus driver|transit operator|shuttle driver/.test(title),
    resources: [
      item('Federal Transit Administration public transportation safety', 'https://www.transit.dot.gov/regulations-and-guidance/safety/public-transportation-agency-safety-plan-ptasp', 'official', 'Public transportation safety reference', 'Use federal public-transportation safety guidance for transit operations and safety planning.', ['transit', 'bus operator', 'transportation', 'safety'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('39-201') || /animal care|animal caretaker|veterinary assistant|pet sitter|animal shelter|animal trainer/.test(title),
    resources: [
      item('ASPCA Pro', 'https://www.aspcapro.org/', 'reference', 'Animal-care professional resources', 'Find free animal-welfare, shelter-care, behavior, and veterinary-support resources for animal-care professionals.', ['animal care', 'animal shelter', 'veterinary assistant']),
      item('Fear Free', 'https://fearfreepets.com/', 'course', 'Animal handling and low-stress care education', 'Explore animal-care education and behavior resources; some courses, certifications, and memberships require payment.', ['animal care', 'veterinary', 'grooming'], 'freemium', 'Public articles are free; many certification courses and memberships are paid.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('39-901') || /childcare|child care|preschool|early childhood|child care worker/.test(title),
    resources: [
      item('Head Start Early Childhood Learning and Knowledge Center', 'https://eclkc.ohs.acf.hhs.gov/', 'course', 'Free early-childhood workforce learning', 'Find free resources, practice guides, videos, and professional-development materials for early-childhood educators and family-service staff.', ['childcare', 'early childhood', 'preschool', 'family services'])
    ]
  },
  {
    matches: (soc, title) => /recreation worker|recreation coordinator|lifeguard|aquatic safety/.test(title) || soc.startsWith('39-903'),
    resources: [
      item('National Recreation and Park Association', 'https://www.nrpa.org/', 'community', 'Parks and recreation profession resources', 'Explore public resources and professional learning for recreation, parks, community programming, and outdoor services. Some membership events and courses cost extra.', ['recreation', 'parks', 'community programming', 'outdoors'], 'freemium', 'Public resources are free; membership, events, and some professional courses may cost extra.'),
      item('American Red Cross First Aid and Safety', 'https://www.redcross.org/take-a-class', 'course', 'First-aid and safety learning information', 'Review public safety guidance and course details. Formal instructor-led first-aid and lifeguard certifications are paid.', ['lifeguard', 'recreation', 'first aid'], 'freemium', 'Public information is free; instructor-led certification courses are paid.')
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('45-') || /farmer|agricultural|farm manager|soil|rancher|forestry|conservation/.test(title),
    resources: [
      item('ATTRA Sustainable Agriculture', 'https://attra.ncat.org/', 'reference', 'Free sustainable-farming publications', 'Use practical publications, webinars, and technical assistance for sustainable agriculture and farm operations.', ['agriculture', 'soil', 'livestock', 'farm']),
      item('USDA Cooperative Extension', 'https://extension.org/', 'community', 'University extension expertise', 'Find land-grant university learning and local expertise in crops, horticulture, livestock, food systems, and natural resources.', ['farming', 'horticulture', 'community']),
      item('USDA NRCS', 'https://www.nrcs.usda.gov/', 'official', 'Conservation practice standards', 'Study official land, soil, and conservation planning information relevant to agricultural and natural-resource roles.', ['conservation', 'soil', 'land management'])
    ]
  },
  {
    matches: (soc, title) => soc.startsWith('55-') || /military officer|enlisted|military specific/.test(title),
    resources: [
      item('Today’s Military', 'https://www.todaysmilitary.com/', 'official', 'Military occupation exploration', 'Compare military career fields and general entry information; verify service-specific eligibility and commitments with official sources.', ['military', 'service', 'career fields']),
      item('VA Transition Assistance Program', 'https://www.benefits.va.gov/transition/tap.asp', 'official', 'Veteran career transition support', 'Explore transition guidance for service members moving into civilian education, training, and work.', ['veterans', 'military transition', 'civilian careers']),
      item('Credentialing Opportunities On-Line', 'https://www.cool.osd.mil/', 'official', 'Military-to-civilian credential mapping', 'Research civilian certifications that may align with military experience; program eligibility and exam funding depend on service rules.', ['military', 'credentials', 'certifications'])
    ]
  }
];
