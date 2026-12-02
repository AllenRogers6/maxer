export type NomicEmbeddingTask = 'search_document' | 'search_query';

export function prefixNomicEmbeddingText(task: NomicEmbeddingTask, text: string): string {
  if (!text.trim()) throw new Error('Nomic embedding text must not be empty.');
  return task + ': ' + text;
}

export function findVerbatimSourceSpan(source: string, candidate: string): string | null {
  if (!candidate.trim()) return null;
  const exact = source.indexOf(candidate);
  if (exact >= 0) return source.slice(exact, exact + candidate.length);
  const target = candidate.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim();
  if (!target) return null;
  let normalized = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (let index = 0; index < source.length;) {
    const codePoint = source.codePointAt(index);
    if (codePoint === undefined) break;
    const character = String.fromCodePoint(codePoint);
    const next = index + character.length;
    if (/\s/u.test(character)) {
      if (normalized && !normalized.endsWith(' ')) {
        normalized += ' ';
        starts.push(index);
        ends.push(next);
      } else if (normalized.endsWith(' ')) {
        ends[ends.length - 1] = next;
      }
    } else {
      const value = character.normalize('NFKC').toLocaleLowerCase('en-US');
      normalized += value;
      for (let offset = 0; offset < value.length; offset += 1) {
        starts.push(index);
        ends.push(next);
      }
    }
    index = next;
  }
  const match = normalized.indexOf(target);
  if (match < 0) return null;
  const start = starts[match];
  const end = ends[match + target.length - 1];
  return start === undefined || end === undefined || end <= start ? null : source.slice(start, end);
}

export interface SemanticFeedbackSample {
  similarity: number;
  label: 1 | -1;
  outcome: 'saved' | 'applied' | 'hidden' | 'not_interested' | 'low_quality';
}

export interface SemanticWeightEstimate {
  weightPercent: number;
  sampleCount: number;
  positiveSamples: number;
  negativeSamples: number;
  ready: boolean;
  positiveMean: number | null;
  negativeMean: number | null;
}

export function reciprocalRankFusion(
  rankings: readonly (readonly string[])[],
  rankConstant = 60
): Map<string, number> {
  const validRankings = rankings.filter((ranking) => ranking.length > 0);
  const scores = new Map<string, number>();
  if (!validRankings.length) return scores;
  for (const ranking of validRankings) {
    const seen = new Set<string>();
    ranking.forEach((id, index) => {
      if (!id || seen.has(id)) return;
      seen.add(id);
      scores.set(id, (scores.get(id) ?? 0) + 1 / (rankConstant + index + 1));
    });
  }
  const maximum = validRankings.length / (rankConstant + 1);
  for (const [id, value] of scores) scores.set(id, value / maximum);
  return scores;
}

export function truncateMatryoshkaEmbedding(
  embedding: ArrayLike<number>,
  dimensions: 256 | 768
): Float32Array {
  if (embedding.length < dimensions) throw new Error('The source embedding is shorter than the requested dimensions.');
  const full = Float32Array.from(Array.from({ length: embedding.length }, (_, index) => Number(embedding[index])));
  let mean = 0;
  for (const value of full) {
    if (!Number.isFinite(value)) throw new Error('The source embedding contains a non-finite value.');
    mean += value;
  }
  mean /= full.length;
  let variance = 0;
  for (const value of full) variance += (value - mean) ** 2;
  variance /= full.length;
  const inverseStdDev = 1 / Math.sqrt(variance + 1e-5);
  for (let index = 0; index < full.length; index += 1) {
    const value = full[index];
    if (value === undefined) throw new Error('The source embedding vector is incomplete.');
    full[index] = (value - mean) * inverseStdDev;
  }
  const vector = full.slice(0, dimensions);
  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (!norm) throw new Error('The normalized Matryoshka embedding has zero magnitude.');
  for (let index = 0; index < vector.length; index += 1) {
    const value = vector[index];
    if (value === undefined) throw new Error('The normalized embedding vector is incomplete.');
    vector[index] = value / norm;
  }
  return vector;
}

export function estimateLearnedSemanticWeight(
  samples: readonly SemanticFeedbackSample[],
  defaultWeight = 15
): SemanticWeightEstimate {
  const valid = samples.filter((sample) =>
    Number.isFinite(sample.similarity) &&
    sample.similarity >= 0 &&
    sample.similarity <= 1 &&
    (sample.label === 1 || sample.label === -1)
  );
  const positive = valid.filter((sample) => sample.label === 1);
  const negative = valid.filter((sample) => sample.label === -1);
  const ready = valid.length >= 20 && positive.length >= 5 && negative.length >= 5;
  const positiveMean = positive.length ? positive.reduce((sum, sample) => sum + sample.similarity, 0) / positive.length : null;
  const negativeMean = negative.length ? negative.reduce((sum, sample) => sum + sample.similarity, 0) / negative.length : null;
  if (!ready || positiveMean === null || negativeMean === null) {
    return {
      weightPercent: Math.max(0, Math.min(30, defaultWeight)),
      sampleCount: valid.length,
      positiveSamples: positive.length,
      negativeSamples: negative.length,
      ready: false,
      positiveMean,
      negativeMean
    };
  }
  const support = Math.min(1, valid.length / 100);
  const separation = positiveMean - negativeMean;
  const adjustment = separation * 50 * support;
  return {
    weightPercent: separation <= 0 ? 0 : Math.max(0, Math.min(30, defaultWeight + adjustment)),
    sampleCount: valid.length,
    positiveSamples: positive.length,
    negativeSamples: negative.length,
    ready: true,
    positiveMean,
    negativeMean
  };
}

export interface QuantizedVector {
  values: Int8Array;
  scale: number;
}

export function quantizeEmbeddingInt8(embedding: ArrayLike<number>): QuantizedVector {
  let maxAbs = 0;
  for (let index = 0; index < embedding.length; index += 1) {
    const value = Number(embedding[index]);
    if (!Number.isFinite(value)) throw new Error('Cannot quantize a non-finite embedding.');
    maxAbs = Math.max(maxAbs, Math.abs(value));
  }
  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const values = new Int8Array(embedding.length);
  for (let index = 0; index < embedding.length; index += 1) {
    values[index] = Math.max(-127, Math.min(127, Math.round(Number(embedding[index]) / scale)));
  }
  return { values, scale };
}

export function cosineSimilarityInt8(left: QuantizedVector, right: QuantizedVector): number {
  if (left.values.length !== right.values.length || !left.values.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.values.length; index += 1) {
    const a = left.values[index];
    const b = right.values[index];
    if (a === undefined || b === undefined) return 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  return leftNorm && rightNorm ? dot / Math.sqrt(leftNorm * rightNorm) : 0;
}

function normalizeWords(value: string): string[] {
  return [...new Set(value.normalize('NFKC').toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 1))];
}

function employerKey(value: string): string {
  return normalizeWords(value)
    .filter((word) => !['inc', 'llc', 'ltd', 'limited', 'corp', 'corporation', 'company', 'co', 'plc', 'gmbh'].includes(word))
    .join(' ');
}

function jaccard(left: readonly string[], right: readonly string[]): number {
  const a = new Set(left);
  const b = new Set(right);
  if (!a.size || !b.size) return 0;
  let overlap = 0;
  for (const value of a) if (b.has(value)) overlap += 1;
  return overlap / (a.size + b.size - overlap);
}

function minHashSignature(value: string, size = 64): number[] {
  const tokens = normalizeWords(value);
  const shingles = tokens.length < 3 ? tokens : tokens.slice(0, -2).map((token, index) => [token, tokens[index + 1], tokens[index + 2]].join(' '));
  if (!shingles.length) return [];
  return Array.from({ length: size }, (_, seed) => {
    let minimum = 0xffffffff;
    for (const shingle of shingles) {
      let hash = (2166136261 ^ seed) >>> 0;
      for (let index = 0; index < shingle.length; index += 1) {
        hash ^= shingle.charCodeAt(index);
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      if (hash < minimum) minimum = hash;
    }
    return minimum;
  });
}

function signatureSimilarity(left: readonly number[], right: readonly number[]): number {
  if (!left.length || left.length !== right.length) return 0;
  let equal = 0;
  for (let index = 0; index < left.length; index += 1) if (left[index] === right[index]) equal += 1;
  return equal / left.length;
}

export interface NearDuplicateJob {
  id: string;
  employerName: string;
  title: string;
  descriptionText: string;
}

export interface NearDuplicateGroup {
  employerName: string;
  title: string;
  similarity: number;
  jobIds: string[];
}

export function findNearDuplicateJobGroups(
  jobs: readonly NearDuplicateJob[],
  options: { maxJobs?: number; titleThreshold?: number; descriptionThreshold?: number } = {}
): NearDuplicateGroup[] {
  const bounded = jobs.slice(0, Math.max(1, Math.min(500, options.maxJobs ?? 300)));
  const titleThreshold = options.titleThreshold ?? 0.82;
  const descriptionThreshold = options.descriptionThreshold ?? 0.82;
  const signatures = bounded.map((job) => minHashSignature(job.descriptionText));
  const adjacency = new Map<number, Array<{ index: number; score: number }>>();
  for (let left = 0; left < bounded.length; left += 1) {
    for (let right = left + 1; right < bounded.length; right += 1) {
      const a = bounded[left];
      const b = bounded[right];
      const leftSignature = signatures[left];
      const rightSignature = signatures[right];
      if (!a || !b || !leftSignature || !rightSignature) continue;
      if (!employerKey(a.employerName) || employerKey(a.employerName) !== employerKey(b.employerName)) continue;
      const titleScore = jaccard(normalizeWords(a.title), normalizeWords(b.title));
      if (titleScore < titleThreshold) continue;
      const bodyScore = signatureSimilarity(leftSignature, rightSignature);
      if (bodyScore < descriptionThreshold) continue;
      const score = titleScore * 0.35 + bodyScore * 0.65;
      adjacency.set(left, [...(adjacency.get(left) ?? []), { index: right, score }]);
      adjacency.set(right, [...(adjacency.get(right) ?? []), { index: left, score }]);
    }
  }
  const visited = new Set<number>();
  const groups: NearDuplicateGroup[] = [];
  for (const start of adjacency.keys()) {
    if (visited.has(start)) continue;
    const stack = [start];
    const indexes: number[] = [];
    const scores: number[] = [];
    while (stack.length) {
      const current = stack.pop();
      if (current === undefined || visited.has(current)) continue;
      visited.add(current);
      indexes.push(current);
      for (const item of adjacency.get(current) ?? []) {
        scores.push(item.score);
        if (!visited.has(item.index)) stack.push(item.index);
      }
    }
    if (indexes.length < 2) continue;
    const firstIndex = indexes[0];
    const first = firstIndex === undefined ? undefined : bounded[firstIndex];
    if (!first) continue;
    const jobIds = indexes.flatMap((index) => {
      const job = bounded[index];
      return job ? [job.id] : [];
    });
    if (jobIds.length < 2) continue;
    groups.push({
      employerName: first.employerName,
      title: first.title,
      similarity: scores.length ? scores.reduce((sum, value) => sum + value, 0) / scores.length : 0,
      jobIds
    });
  }
  return groups.toSorted((left, right) => right.similarity - left.similarity).slice(0, 50);
}

export interface VerbatimRequirement {
  requirement: string;
  category: string;
  sourceQuote: string;
}

function normalizeVerbatimRequirementText(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('en-US');
}

function normalizeCrossJobRequirementText(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function cosineSimilarity(left: ArrayLike<number>, right: ArrayLike<number>): number {
  if (!left.length || left.length !== right.length) return 0;
  let dot = 0, leftNorm = 0, rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    const a = Number(left[index]), b = Number(right[index]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  return leftNorm && rightNorm ? dot / Math.sqrt(leftNorm * rightNorm) : 0;
}

export function validateVerbatimRequirementExtraction(
  sourceText: string,
  candidates: readonly VerbatimRequirement[]
): VerbatimRequirement[] {
  const result: VerbatimRequirement[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates.slice(0, 100)) {
    if (!candidate || typeof candidate !== 'object'
      || typeof candidate.requirement !== 'string'
      || typeof candidate.sourceQuote !== 'string'
      || typeof candidate.category !== 'string') continue;
    const requirement = candidate.requirement.trim();
    const sourceQuote = candidate.sourceQuote.trim();
    const category = candidate.category.trim();
    if (!requirement || !sourceQuote || sourceQuote.length > 1200 || requirement.length > 500) continue;
    if (!['required', 'preferred', 'experience', 'education', 'certifications', 'skills', 'responsibilities', 'location', 'workArrangement', 'travel', 'schedule', 'clearance', 'visaSponsorship', 'languages', 'techStack', 'application', 'physicalRequirements', 'general'].includes(category)) continue;
    if (!sourceText.includes(sourceQuote)) continue;
    const normalizedRequirement = normalizeVerbatimRequirementText(requirement);
    if (normalizedRequirement.length < 4 || !normalizeVerbatimRequirementText(sourceQuote).includes(normalizedRequirement)) continue;
    const key = normalizedRequirement + '|' + category;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ requirement, category, sourceQuote });
  }
  return result;
}

export interface SavedJobRequirement {
  jobId: string;
  jobTitle: string;
  employerName: string;
  requirement: string;
  category: string;
}

export interface CrossJobGap {
  requirement: string;
  category: string;
  savedJobCount: number;
  jobs: Array<{ id: string; title: string; employerName: string }>;
}

export function aggregateCrossJobRequirementGaps(
  savedJobRequirements: readonly SavedJobRequirement[],
  confirmedProfileEntries: readonly string[],
  limit = 20
): CrossJobGap[] {
  const profileText = ' ' + normalizeCrossJobRequirementText(confirmedProfileEntries.join(' ').slice(0, 200000)) + ' ';
  const shortSkillNames = new Set(['go', 'r', 'c', 'c#', 'f#', 'qa', 'ui', 'ux']);
  const groups = new Map<string, CrossJobGap>();
  for (const item of savedJobRequirements) {
    if (['visaSponsorship', 'clearance', 'application'].includes(item.category)) continue;
    const requirement = item.requirement.trim();
    const normalized = normalizeCrossJobRequirementText(requirement);
    if (!normalized || (normalized.length < 3 && !shortSkillNames.has(normalized)) || profileText.includes(' ' + normalized + ' ')) continue;
    const key = normalized + '|' + item.category;
    const group = groups.get(key) ?? { requirement, category: item.category, savedJobCount: 0, jobs: [] };
    if (!group.jobs.some((job) => job.id === item.jobId)) {
      group.jobs.push({ id: item.jobId, title: item.jobTitle, employerName: item.employerName });
      group.savedJobCount += 1;
    }
    groups.set(key, group);
  }
  return [...groups.values()]
    .toSorted((left, right) => right.savedJobCount - left.savedJobCount || left.requirement.localeCompare(right.requirement))
    .slice(0, Math.max(1, Math.min(50, limit)))
    .map((item) => ({ ...item, jobs: item.jobs.slice(0, 5) }));
}

export function isEligibilityOrScreeningRequirement(requirement: string, category: string): boolean {
  if (['eligibility','visaSponsorship','clearance','application'].includes(category)) return true;
  return /\b(?:work authorization|authorized to work|right to work|visa sponsorship|sponsorship|security clearance|citizenship|background check|drug test|eligible to work|legal eligibility)\b/i.test(requirement);
}

export interface PossibleEvidenceSuggestion {
  requirement: string;
  category: string;
  sourceQuote: string;
  entryId: string;
  entryLabel: string;
  similarity: number;
  status: 'possible_match_requires_confirmation';
}

export function buildPossibleEvidenceSuggestions(
  requirements: readonly { requirement: string; category: string; sourceQuote?: string; embedding: ArrayLike<number> }[],
  entries: readonly { id: string; label: string; embedding: ArrayLike<number> }[],
  minimumSimilarity = 0.48
): PossibleEvidenceSuggestion[] {
  const result: PossibleEvidenceSuggestion[] = [];
  for (const requirement of requirements.slice(0, 40)) {
    if (isEligibilityOrScreeningRequirement(requirement.requirement, requirement.category)) continue;
    const matches = entries.map((entry) => ({ entry, similarity: cosineSimilarity(requirement.embedding, entry.embedding) }))
      .filter((item) => item.similarity >= minimumSimilarity)
      .toSorted((left, right) => right.similarity - left.similarity)
      .slice(0, 3);
    for (const match of matches) result.push({
      requirement: requirement.requirement,
      category: requirement.category,
      sourceQuote: requirement.sourceQuote ?? requirement.requirement,
      entryId: match.entry.id,
      entryLabel: match.entry.label,
      similarity: match.similarity,
      status: 'possible_match_requires_confirmation'
    });
  }
  return result;
}
