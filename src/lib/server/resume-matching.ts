const SKILL_EQUIVALENTS: Readonly<Record<string, readonly string[]>> = {
  'customer service': [
    'customer support', 'client service', 'client support', 'guest services',
    'service orientation', 'social perceptiveness', 'active listening', 'customer relations'
  ],
  'teamwork collaboration': [
    'teamwork', 'team collaboration', 'collaboration', 'cooperation', 'coordination',
    'working with others', 'team player'
  ],
  communication: [
    'written communication', 'verbal communication', 'customer communication',
    'active listening', 'speaking', 'writing', 'reading comprehension'
  ],
  'time management': [
    'prioritization', 'prioritizing work', 'planning and prioritizing work',
    'scheduling', 'time management skills', 'managing time'
  ],
  organization: [
    'organizational skills', 'planning and organizing', 'organizing work',
    'record keeping', 'recordkeeping', 'maintaining records', 'documentation'
  ],
  'problem solving': [
    'problem-solving', 'complex problem solving', 'critical thinking',
    'judgment and decision making', 'troubleshooting', 'issue resolution'
  ],
  adaptability: [
    'flexibility', 'adapting to change', 'adjusting to change', 'resilience'
  ],
  'attention to detail': [
    'detail oriented', 'accuracy', 'precision', 'monitoring', 'quality control',
    'checking for errors', 'inspecting work'
  ],
  'fast learner': [
    'quick learner', 'active learning', 'learning strategies', 'rapid learning',
    'learning new procedures'
  ],
  dependability: [
    'reliability', 'dependable', 'punctuality', 'consistent attendance', 'work ethic'
  ],
  'computer literacy': [
    'computer skills', 'computer and electronics', 'computer literacy',
    'software use', 'digital tools', 'office productivity software'
  ],
  'microsoft office': [
    'microsoft 365', 'office suite', 'microsoft word', 'microsoft excel',
    'microsoft outlook', 'microsoft powerpoint', 'spreadsheet software',
    'word processing', 'presentation software', 'excel', 'outlook', 'powerpoint'
  ],
  'microsoft excel': ['excel', 'ms excel', 'spreadsheet', 'spreadsheets', 'spreadsheet software'],
  scheduling: ['appointment scheduling', 'calendar management', 'staff scheduling'],
  'point of sale': ['pos', 'point-of-sale', 'cash register', 'payment processing'],
  'data entry': ['data processing', 'record entry', 'database updates'],
  troubleshooting: ['issue resolution', 'technical support', 'problem solving'],
  'inventory management': ['stock control', 'inventory control', 'stock management'],
  'order processing': ['order fulfillment', 'order management'],
  communication: ['written communication', 'verbal communication', 'customer communication'],
  'project management': ['project coordination', 'project planning'],
  'javascript': ['js', 'ecmascript'],
  'typescript': ['ts'],
  'node.js': ['node', 'nodejs'],
  'postgresql': ['postgres'],
  'amazon web services': ['aws'],
  'microsoft word': ['ms word', 'word']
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


const MATCH_STOP_WORDS = new Set([
  'about', 'after', 'also', 'and', 'are', 'been', 'being', 'but', 'can', 'could',
  'did', 'does', 'doing', 'for', 'from', 'had', 'has', 'have', 'into', 'its',
  'more', 'most', 'not', 'our', 'out', 'over', 'such', 'than', 'that', 'the',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'under', 'was', 'were', 'with', 'within', 'you', 'your'
]);

export interface RequirementSignal {
  text: string;
  weight: number;
}

export interface RequirementEvidenceSource {
  id?: string;
  text: string;
  source: string;
}

export interface RankedRequirementEvidence extends RequirementEvidenceSource {
  requirement: string;
  weight: number;
  matchScore: number;
}

function meaningfulMatchingTokens(value: string): string[] {
  return normalizeMatchingText(value).split(' ')
    .filter((token) => token.length > 2 && !MATCH_STOP_WORDS.has(token));
}

export function matchesRequirementPhrase(text: string, phrase: string): boolean {
  if (normalizeMatchingText(phrase) === 'go') {
    return /\bGolang\b/i.test(text) ||
      /\bGo\b.{0,40}\b(?:programming|language|modules|goroutines|gofmt)\b/i.test(text) ||
      /\b(?:backend|server|API|microservice)\b.{0,40}\bGo\b/i.test(text);
  }
  return skillEquivalentPhrases(phrase).some((candidate) => containsMatchingPhrase(text, candidate));
}

export function scoreRequirementEvidence(value: string, signals: RequirementSignal[]): { score: number; matched: string[] } {
  const uniqueSignals = new Map<string, RequirementSignal>();
  for (const signal of signals) {
    const key = canonicalizeRequirement(signal.text);
    const existing = uniqueSignals.get(key);
    if (!existing || signal.weight > existing.weight) uniqueSignals.set(key, signal);
  }
  const rankedSignals = [...uniqueSignals.values()];
  const tokens = new Set(meaningfulMatchingTokens(value));
  const matched: string[] = [];
  let score = 0;
  const signalTerms = rankedSignals.map((signal) => [...new Set(meaningfulMatchingTokens(signal.text))]);
  const frequencies = new Map<string, number>();
  for (const terms of signalTerms) {
    for (const term of terms) frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
  }
  for (let index = 0; index < rankedSignals.length; index += 1) {
    const signal = rankedSignals[index];
    const terms = signalTerms[index];
    if (!signal || !terms) continue;
    if (!terms.length || (terms.length === 1 && !matchesRequirementPhrase(value, signal.text))) continue;
    const termWeight = (term: string) => 1 + Math.log(1 + rankedSignals.length / (frequencies.get(term) ?? 1));
    const totalWeight = terms.reduce((sum, term) => sum + termWeight(term), 0);
    const matchedWeight = terms.filter((term) => tokens.has(term)).reduce((sum, term) => sum + termWeight(term), 0);
    const coverage = matchedWeight / Math.max(1, totalWeight);
    const exact = matchesRequirementPhrase(value, signal.text);
    if (exact || coverage >= 0.5) {
      matched.push(signal.text);
      score += signal.weight * (exact ? 1 : coverage);
    }
  }
  return { score, matched: [...new Set(matched)].slice(0, 8) };
}

function canonicalizeRequirement(value: string): string {
  const normalized = normalizeMatchingText(value);
  return Object.entries(SKILL_EQUIVALENTS).find(([canonical, aliases]) =>
    canonical === normalized || aliases.some((alias) => normalizeMatchingText(alias) === normalized)
  )?.[0] ?? normalized;
}

export function rankRequirementEvidence(
  requirements: RequirementSignal[],
  evidence: RequirementEvidenceSource[]
): RankedRequirementEvidence[] {
  const unique = requirements.filter((item, index, all) =>
    all.findIndex((candidate) => canonicalizeRequirement(candidate.text) === canonicalizeRequirement(item.text)) === index
  );
  return unique.flatMap((requirement) => {
    const rankedEvidence = evidence.map((item) => ({
      item,
      score: scoreRequirementEvidence(item.text, [requirement]).score
    })).filter((candidate) => candidate.score > 0)
      .toSorted((left, right) => right.score - left.score);
    const best = rankedEvidence[0];
    return best ? [{
      ...best.item,
      requirement: requirement.text,
      weight: requirement.weight,
      matchScore: Math.round(best.score * 100) / 100
    }] : [];
  }).toSorted((left, right) => right.weight - left.weight || right.matchScore - left.matchScore);
}
