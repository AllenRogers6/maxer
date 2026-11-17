export const SKILL_EQUIVALENTS: Readonly<Record<string, readonly string[]>> = {
  'customer service': ['customer support', 'client service', 'client support', 'guest services'],
  'microsoft excel': ['excel', 'spreadsheets', 'spreadsheet software'],
  scheduling: ['appointment scheduling', 'calendar management', 'staff scheduling'],
  'point of sale': ['pos', 'point-of-sale', 'cash register', 'payment processing'],
  'data entry': ['data processing', 'record entry', 'database updates'],
  troubleshooting: ['issue resolution', 'technical support', 'problem solving'],
  'inventory management': ['stock control', 'inventory control', 'stock management'],
  'order processing': ['order fulfillment', 'order management'],
  communication: ['written communication', 'verbal communication', 'customer communication'],
  'project management': ['project coordination', 'project planning']
};

export function normalizeMatchingText(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function containsMatchingPhrase(haystack: string, phrase: string): boolean {
  const normalizedHaystack = ' ' + normalizeMatchingText(haystack) + ' ';
  const normalizedPhrase = ' ' + normalizeMatchingText(phrase) + ' ';
  return normalizedPhrase.trim().length > 0 && normalizedHaystack.includes(normalizedPhrase);
}

export function skillEquivalentPhrases(skill: string): string[] {
  const normalized = normalizeMatchingText(skill);
  const groups = Object.entries(SKILL_EQUIVALENTS).filter(([canonical, aliases]) =>
    canonical === normalized || aliases.some((alias) => normalizeMatchingText(alias) === normalized)
  );
  return [...new Set([skill, ...groups.flatMap(([canonical, aliases]) => [canonical, ...aliases])])];
}

export function splitSkillList(value: string): string[] {
  return [...new Set(value.split(/\r?\n|[,;|]/).map((item) => item.trim()).filter(Boolean))].slice(0, 80);
}

export function matchProfileSkills(skillsText: string, postingText: string): string[] {
  return splitSkillList(skillsText).filter((skill) =>
    skillEquivalentPhrases(skill).some((alias) => containsMatchingPhrase(postingText, alias))
  );
}

export function findMissingRequirementTerms(requirements: string[], profileText: string, skillsText: string): string[] {
  const skills = splitSkillList(skillsText);
  return [...new Set(requirements.filter((term) => !containsMatchingPhrase(profileText, term) &&
    !skills.some((skill) => skillEquivalentPhrases(skill).some((alias) => containsMatchingPhrase(term, alias)))))]
    .slice(0, 30);
}
