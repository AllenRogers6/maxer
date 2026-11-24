import { parseJobContent } from '#lib/job-content.js';
import { completeLocalAi, getLocalAiSettings, isLocalAiReady } from './local-ai.js';
import { validateVerbatimRequirementExtraction, type VerbatimRequirement } from './local-ai-intelligence.js';
import { getDatabase } from './db/index.js';

export interface LocalRequirementExtraction {
  source: 'local-ai' | 'deterministic-fallback';
  requirements: VerbatimRequirement[];
  parserVersion: string;
}

function findVerbatimSpan(source: string, candidate: string): string | null {
  if (!candidate.trim()) return null;
  const exact = source.indexOf(candidate);
  if (exact >= 0) return source.slice(exact, exact + candidate.length);
  const normalizedCandidate = candidate.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\\s+/g, ' ').trim();
  if (!normalizedCandidate) return null;
  let normalized = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (let index = 0; index < source.length;) {
    const codePoint = source.codePointAt(index);
    if (codePoint === undefined) break;
    const character = String.fromCodePoint(codePoint);
    const next = index + character.length;
    if (/\\s/u.test(character)) {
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
  const match = normalized.indexOf(normalizedCandidate);
  if (match < 0) return null;
  const start = starts[match];
  const end = ends[match + normalizedCandidate.length - 1];
  return start === undefined || end === undefined || end <= start ? null : source.slice(start, end);
}

function findRequirementQuote(source: string, item: { sourceText: string; text: string }): string | null {
  return findVerbatimSpan(source, item.sourceText) ?? findVerbatimSpan(source, item.text);
}

const categoryValues = [
  'required','preferred','experience','education','certifications','skills','responsibilities',
  'location','workArrangement','travel','schedule','clearance','visaSponsorship','languages',
  'techStack','application','physicalRequirements','general'
] as const;

export async function extractJobRequirementsWithLocalAi(jobId: string): Promise<LocalRequirementExtraction> {
  const job = getDatabase().sqlite.prepare('SELECT description_text AS descriptionText,title FROM job_postings WHERE id=?')
    .get(jobId) as { descriptionText: string | null; title: string } | undefined;
  if (!job?.descriptionText?.trim()) throw new Error('This job does not have a usable description.');

  const deterministic = parseJobContent(job.descriptionText,{title:job.title});
  const fallback = (source: LocalRequirementExtraction['source']): LocalRequirementExtraction => ({
    source,
    parserVersion: deterministic.parserVersion,
    requirements: deterministic.items.slice(0,100).flatMap((item) => {
      const sourceQuote = findRequirementQuote(job.descriptionText!, item);
      return sourceQuote ? [{ requirement:item.text, category:item.category, sourceQuote }] : [];
    })
  });

  const settings = getLocalAiSettings();
  if (!settings.enabled || settings.provider !== 'local' || !isLocalAiReady()) return fallback('deterministic-fallback');
  const sourceText = job.descriptionText.slice(0,24000);
  if (sourceText.length < 20) return fallback('deterministic-fallback');

  const schema = {
    type:'object',
    properties:{
      requirements:{
        type:'array',
        maxItems:40,
        items:{
          type:'object',
          properties:{
            requirement:{type:'string',minLength:4,maxLength:500},
            category:{type:'string',enum:[...categoryValues]},
            sourceQuote:{type:'string',minLength:4,maxLength:1200}
          },
          required:['requirement','category','sourceQuote'],
          additionalProperties:false
        }
      }
    },
    required:['requirements'],
    additionalProperties:false
  };
  try {
    const response = await completeLocalAi([
      {role:'system',content:'Extract only explicit job requirements from the provided source text. Do not infer, fill gaps, rewrite as facts, or generate qualifications that are not stated. Every extracted requirement must include a sourceQuote copied verbatim from the source text. Use the shortest complete quote that directly supports the requirement. Do not extract employer marketing, benefits, or generic company descriptions. Preserve sensitive eligibility and screening topics as categories but do not interpret their meaning.'},
      {role:'user',content:JSON.stringify({title:job.title,sourceText})}
    ],schema);
    const parsed: unknown = JSON.parse(response);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback('deterministic-fallback');
    const candidates=(parsed as {requirements?:unknown}).requirements;
    if(!Array.isArray(candidates)) return fallback('deterministic-fallback');
    const valid=validateVerbatimRequirementExtraction(sourceText,candidates.filter((item):item is VerbatimRequirement=>Boolean(item&&typeof item==='object'&&!Array.isArray(item))));
    const deterministicKeys=new Set(deterministic.items.map((item)=>item.text.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g,' ').trim()));
    const supplements=valid.filter((item)=>!deterministicKeys.has(item.requirement.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g,' ').trim()));
    return {
      source:'local-ai',
      parserVersion:deterministic.parserVersion,
      requirements:[...fallback('deterministic-fallback').requirements,...supplements].slice(0,120)
    };
  } catch {
    return fallback('deterministic-fallback');
  }
}
