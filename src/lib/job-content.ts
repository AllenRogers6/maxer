import { decodeHTML } from 'entities';
import { parseFragment } from 'parse5';

const MAX_DESCRIPTION_LENGTH = 1_000_000;
export const JOB_CONTENT_PARSER_VERSION = '2.0.0';

const MAX_DESCRIPTION_LENGTH = 1_000_000;
export const JOB_CONTENT_PARSER_VERSION = '2.0.0';

interface HtmlNode {
  nodeName: string;
  tagName?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: HtmlNode[];
  value?: string;
}

interface ParsedLine {
  text: string;
  bullet: boolean;
  depth: number;
  bold: boolean;
  heading: boolean;
  startOffset: number;
  endOffset: number;
  blankBefore: boolean;
}

type PrimarySection =
  | 'general' | 'ignore' | 'required' | 'preferred' | 'responsibilities' | 'benefits'
  | 'compensation' | 'experience' | 'education' | 'certifications' | 'skills'
  | 'location' | 'workArrangement' | 'travel' | 'schedule' | 'clearance'
  | 'visaSponsorship' | 'languages' | 'techStack' | 'application' | 'physicalRequirements';

export interface ParsedJobRequirements {
  required: string[];
  preferred: string[];
  responsibilities: string[];
  benefits: string[];
  compensation: string[];
  experience: string[];
  education: string[];
  certifications: string[];
  skills: string[];
}

export type JobRequirementCategory = keyof ParsedJobRequirements
  | 'location' | 'workArrangement' | 'travel' | 'schedule' | 'clearance'
  | 'visaSponsorship' | 'languages' | 'techStack' | 'application'
  | 'physicalRequirements' | 'general';

export type RequirementImportance = 'must' | 'should' | 'nice';
export type RequirementLogic = 'all' | 'any';

export interface JobRequirementItem {
  text: string;
  sourceText: string;
  section: PrimarySection;
  category: JobRequirementCategory;
  normalizedValue: string;
  canonicalKey: string;
  importance: RequirementImportance;
  confidence: number;
  startOffset: number;
  endOffset: number;
  logic: RequirementLogic;
  alternatives: string[];
  hardKnockout: boolean;
}

export interface JobExperienceRequirement {
  min: number;
  max: number | null;
  unit: 'years' | 'months';
  subject: string | null;
  raw: string;
  confidence: number;
}

export interface JobEducationRequirement {
  level: 'high-school' | 'associate' | 'bachelor' | 'master' | 'doctorate' | 'professional' | 'unspecified';
  field: string | null;
  equivalency: string | null;
  raw: string;
  confidence: number;
}

export interface JobSkill {
  name: string;
  canonicalKey: string;
  kind: 'hard' | 'soft' | 'tool';
  years: number | null;
  proficiency: 'beginner' | 'intermediate' | 'advanced' | 'expert' | null;
  confidence: number;
  startOffset: number;
  endOffset: number;
}

export interface JobSalary {
  min: number | null;
  max: number | null;
  currency: string;
  period: 'hour' | 'month' | 'year' | 'unknown';
  raw: string;
  bonus: boolean;
  equity: boolean;
  confidence: number;
}

export interface JobLogistics {
  workArrangement: 'remote' | 'hybrid' | 'onsite' | 'unspecified';
  employmentTypes: string[];
  locations: string[];
  travelPercent: number | null;
  relocation: boolean | null;
  onCall: boolean | null;
  visaSponsorship: 'available' | 'unavailable' | 'unspecified';
  shift: string | null;
}

export interface JobContentDiagnostic {
  code: string;
  message: string;
  sourceText?: string;
}

export interface ParsedJobContent extends ParsedJobRequirements {
  parserVersion: string;
  normalizedText: string;
  items: JobRequirementItem[];
  unclassified: string[];
  experienceRequirements: JobExperienceRequirement[];
  educationRequirements: JobEducationRequirement[];
  extractedSkills: JobSkill[];
  salaries: JobSalary[];
  logistics: JobLogistics;
  seniority: 'intern' | 'junior' | 'mid' | 'senior' | 'staff' | 'principal' | 'manager' | 'director' | 'executive' | 'unknown';
  diagnostics: JobContentDiagnostic[];
}

interface NormalizedDocument {
  text: string;
  lines: ParsedLine[];
  jsonLd: unknown[];
  truncated: boolean;
}

function decodeRepeatedEntities(value: string): string {
  let result = value;
  for (let index = 0; index < 3; index += 1) {
    const decoded = decodeHTML(result);
    if (decoded === result) break;
    result = decoded;
  }
  return result;
}

function nodeTag(node: HtmlNode): string {
  return node.tagName ?? node.nodeName;
}

function nodeAttribute(node: HtmlNode, name: string): string | undefined {
  return node.attrs?.find((attribute) => attribute.name.toLowerCase() === name)?.value;
}

function childNodes(node: HtmlNode): HtmlNode[] {
  return node.childNodes ?? [];
}

function textContent(node: HtmlNode): string {
  if (node.nodeName === '#text') return node.value ?? '';
  return childNodes(node).map(textContent).join('');
}

function parseHtmlFragment(input: string): { root: HtmlNode; jsonLd: unknown[] } {
  const root = parseFragment(input) as unknown as HtmlNode;
  const jsonLd: unknown[] = [];
  const visit = (node: HtmlNode) => {
    if (nodeTag(node) === 'script' && /application\/ld\+json/i.test(nodeAttribute(node, 'type') ?? '')) {
      try {
        jsonLd.push(JSON.parse(textContent(node).trim()));
      } catch {
        // Ignore malformed third-party structured data.
      }
    }
    for (const child of childNodes(node)) visit(child);
  };
  visit(root);
  return { root, jsonLd };
}

function inlineText(node: HtmlNode): string {
  const tag = nodeTag(node);
  if (node.nodeName === '#text') return node.value ?? '';
  if (tag === 'br') return '\n';
  if (tag === 'img') return nodeAttribute(node, 'alt') ?? '';
  return childNodes(node).map(inlineText).join('');
}

function allContentBold(node: HtmlNode): boolean {
  const meaningful = childNodes(node).filter((child) =>
    child.nodeName === '#text' ? Boolean(child.value?.trim()) : true
  );
  return meaningful.length > 0 && meaningful.every((child) =>
    child.nodeName === '#text'
      ? !child.value?.trim()
      : ['strong', 'b'].includes(nodeTag(child)) || allContentBold(child)
  );
}

function listBlocks(node: HtmlNode, depth: number): string[] {
  const result: string[] = [];
  for (const child of childNodes(node)) {
    if (nodeTag(child) !== 'li') continue;
    const content: string[] = [];
    const nested: HtmlNode[] = [];
    for (const item of childNodes(child)) {
      const tag = nodeTag(item);
      if (item.nodeName !== '#text' && (tag === 'ul' || tag === 'ol')) nested.push(item);
      else content.push(inlineText(item));
    }
    const text = content.join('').replace(/\s+/g, ' ').trim();
    if (text) result.push('  '.repeat(depth) + '• ' + text);
    for (const list of nested) result.push(...listBlocks(list, depth + 1));
  }
  return result;
}

function tableRows(node: HtmlNode): string[] {
  const rows: string[] = [];
  const visit = (current: HtmlNode) => {
    for (const child of childNodes(current)) {
      if (nodeTag(child) === 'tr') {
        const cells = childNodes(child)
          .filter((cell) => ['td', 'th'].includes(nodeTag(cell)))
          .map((cell) => inlineText(cell).replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (cells.length) rows.push(cells.join(' | '));
      } else if (child.nodeName !== '#text') {
        visit(child);
      }
    }
  };
  visit(node);
  return rows;
}

function renderHtmlNode(node: HtmlNode): string {
  if (node.nodeName === '#text') return node.value ?? '';
  const tag = nodeTag(node);
  if (['script', 'style', 'noscript', 'svg', 'iframe', 'template'].includes(tag)) return '';
  if (nodeAttribute(node, 'aria-hidden') === 'true' || node.attrs?.some((attribute) => attribute.name === 'hidden')) return '';
  if (tag === 'br') return '\n';
  if (tag === 'hr') return '\n\n';
  if (tag === 'img') return nodeAttribute(node, 'alt') ? ' ' + nodeAttribute(node, 'alt') + ' ' : '';
  if (tag === 'ul' || tag === 'ol') return '\n' + listBlocks(node, 0).join('\n') + '\n';
  if (tag === 'table') return '\n\n' + tableRows(node).join('\n') + '\n\n';
  if (/^h[1-6]$/.test(tag)) {
    return '\n\n@@HEADING@@' + childNodes(node).map(inlineText).join('').trim() + '\n\n';
  }
  if (tag === 'p' && allContentBold(node)) {
    return '\n\n@@BOLD@@' + childNodes(node).map(inlineText).join('').trim() + '\n\n';
  }
  if (tag === 'li') return '• ' + childNodes(node).map(renderHtmlNode).join('');
  if (HTML_BLOCK_ELEMENTS.has(tag)) {
    return '\n\n' + childNodes(node).map(renderHtmlNode).join('') + '\n\n';
  }
  if (tag === 'strong' || tag === 'b') {
    return '**' + childNodes(node).map(renderHtmlNode).join('') + '**';
  }
  return childNodes(node).map(renderHtmlNode).join('');
}

function parseHtmlFragment(input: string): { root: HtmlNode; jsonLd: unknown[] } {
  const root: HtmlNode = { tag: '#root', attributes: {}, children: [] };
  const stack: HtmlNode[] = [root];
  const jsonLd: unknown[] = [];
  let index = 0;

  while (index < input.length) {
    if (input[index] !== '<') {
      const nextTag = input.indexOf('<', index);
      const end = nextTag === -1 ? input.length : nextTag;
      const text = decodeRepeatedEntities(input.slice(index, end));
      if (text) stack[stack.length - 1].children.push(text);
      index = end;
      continue;
    }

    if (input.startsWith('<!--', index)) {
      const end = input.indexOf('-->', index + 4);
      index = end === -1 ? input.length : end + 3;
      continue;
    }

    if (input.startsWith('<!', index) || input.startsWith('<?', index)) {
      const end = findTagEnd(input, index + 2);
      index = end === -1 ? input.length : end + 1;
      continue;
    }

    const end = findTagEnd(input, index + 1);
    if (end === -1) {
      stack[stack.length - 1].children.push(input.slice(index));
      break;
    }

    const token = input.slice(index + 1, end);
    const closing = /^\s*\//.test(token);
    const tagMatch = token.match(/^\s*\/?\s*([a-z][a-z0-9:-]*)/i);
    if (!tagMatch) {
      stack[stack.length - 1].children.push(input.slice(index, end + 1));
      index = end + 1;
      continue;
    }

    const tag = tagMatch[1].toLowerCase();
    if (closing) {
      for (let position = stack.length - 1; position > 0; position -= 1) {
        if (stack[position].tag === tag) {
          stack.length = position;
          break;
        }
      }
      index = end + 1;
      continue;
    }

    const attributes = parseAttributes(token.slice(tagMatch[0].length));
    if (tag === 'script' || tag === 'style' || tag === 'noscript') {
      const closingPattern = new RegExp('</' + tag + '\\s*>', 'ig');
      closingPattern.lastIndex = end + 1;
      const closingMatch = closingPattern.exec(input);
      const rawText = input.slice(end + 1, closingMatch?.index ?? input.length);
      if (tag === 'script' && /application\/ld\+json/i.test(attributes.type ?? '')) {
        try {
          jsonLd.push(JSON.parse(rawText.trim()));
        } catch {
          // Ignore malformed third-party structured data.
        }
      }
      index = closingMatch ? closingPattern.lastIndex : input.length;
      continue;
    }

    if (tag === 'svg' || tag === 'iframe' || tag === 'template') {
      const closingPattern = new RegExp('</' + tag + '\\s*>', 'ig');
      closingPattern.lastIndex = end + 1;
      const closingMatch = closingPattern.exec(input);
      index = closingMatch ? closingPattern.lastIndex : end + 1;
      continue;
    }

    const node: HtmlNode = { tag, attributes, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!HTML_VOID_ELEMENTS.has(tag) && !/\/\s*$/.test(token)) stack.push(node);
    index = end + 1;
  }

  return { root, jsonLd };
}

function inlineText(node: HtmlNode | string): string {
  if (typeof node === 'string') return node;
  if (node.tag === 'br') return '\n';
  if (node.tag === 'img') return node.attributes.alt ?? '';
  return node.children.map(inlineText).join('');
}

function allContentBold(node: HtmlNode): boolean {
  const meaningful = node.children.filter((child) => typeof child === 'string' ? child.trim() : true);
  return meaningful.length > 0 && meaningful.every((child) =>
    typeof child === 'string' ? !child.trim() : child.tag === 'strong' || child.tag === 'b' || allContentBold(child)
  );
}

function listBlocks(node: HtmlNode, depth: number): string[] {
  const result: string[] = [];
  for (const child of node.children) {
    if (typeof child === 'string' || child.tag !== 'li') continue;
    const content: string[] = [];
    const nested: HtmlNode[] = [];
    for (const item of child.children) {
      if (typeof item !== 'string' && (item.tag === 'ul' || item.tag === 'ol')) nested.push(item);
      else content.push(inlineText(item));
    }
    const text = content.join('').replace(/\s+/g, ' ').trim();
    if (text) result.push('  '.repeat(depth) + '• ' + text);
    for (const list of nested) result.push(...listBlocks(list, depth + 1));
  }
  return result;
}

function tableRows(node: HtmlNode): string[] {
  const rows: string[] = [];
  const visit = (current: HtmlNode) => {
    for (const child of current.children) {
      if (typeof child === 'string') continue;
      if (child.tag === 'tr') {
        const cells = child.children
          .filter((cell): cell is HtmlNode => typeof cell !== 'string' && (cell.tag === 'td' || cell.tag === 'th'))
          .map((cell) => inlineText(cell).replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (cells.length) rows.push(cells.join(' | '));
      } else {
        visit(child);
      }
    }
  };
  visit(node);
  return rows;
}

function renderHtmlNode(node: HtmlNode | string): string {
  if (typeof node === 'string') return node;
  const tag = node.tag;
  if (tag === 'script' || tag === 'style' || tag === 'noscript' || tag === 'svg' ||
      tag === 'iframe' || tag === 'template') return '';
  if (node.attributes['aria-hidden'] === 'true' || node.attributes.hidden !== undefined) return '';
  if (tag === 'br') return '\n';
  if (tag === 'hr') return '\n\n';
  if (tag === 'img') return node.attributes.alt ? ' ' + node.attributes.alt + ' ' : '';
  if (tag === 'ul' || tag === 'ol') return '\n' + listBlocks(node, 0).join('\n') + '\n';
  if (tag === 'table') return '\n\n' + tableRows(node).join('\n') + '\n\n';
  if (/^h[1-6]$/.test(tag)) {
    return '\n\n@@HEADING@@' + node.children.map(inlineText).join('').trim() + '\n\n';
  }
  if (tag === 'p' && allContentBold(node)) {
    return '\n\n@@BOLD@@' + node.children.map(inlineText).join('').trim() + '\n\n';
  }
  if (tag === 'li') return '• ' + node.children.map(renderHtmlNode).join('');
  if (HTML_BLOCK_ELEMENTS.has(tag)) {
    return '\n\n' + node.children.map(renderHtmlNode).join('') + '\n\n';
  }
  if (tag === 'strong' || tag === 'b') {
    return '**' + node.children.map(renderHtmlNode).join('') + '**';
  }
  return node.children.map(renderHtmlNode).join('');
}

function unescapeMarkup(input: string): string {
  return input
    .replace(/\\(?=<\/?[a-z][^>]*>)/gi, '')
    .replace(/\\([\\])/g, '$1')
    .replace(/\\([<>{}\[\]])/g, '$1');
}

function splitInlineBullets(line: string): string[] {
  if (!/\s[•·▪◦‣➢►●■✅✓]\s/u.test(line)) return [line];
  return line.split(/\s+[•·▪◦‣➢►●■✅✓]\s+/u).map((part) => part.trim()).filter(Boolean);
}

function stripBoilerplate(lines: ParsedLine[]): ParsedLine[] {
  const result: ParsedLine[] = [];
  for (const line of lines) {
    const normalized = line.text.trim().toLowerCase();
    if (/^(?:apply now|apply for this job|share this (?:job|role)|save this job|cookie preferences|manage cookies|accept cookies|privacy settings)$/.test(normalized)) continue;
    if (/^(?:equal opportunity employer|equal employment opportunity|eeo statement|diversity and inclusion statement|for information about your personal data)/.test(normalized)) break;
    if (/^we are an equal opportunity employer\b/.test(normalized) || /^we welcome applicants regardless of\b/.test(normalized)) continue;
    if (/^(?:powered by|jobs powered by|recruitment software by)\b/.test(normalized)) continue;
    result.push(line);
  }
  return result;
}

function normalizeDocument(input: string | null | undefined): NormalizedDocument {
  if (!input?.trim()) return { text: '', lines: [], jsonLd: [], truncated: false };
  const truncated = input.length > MAX_DESCRIPTION_LENGTH;
  let value = input.slice(0, MAX_DESCRIPTION_LENGTH)
    .replace(/^\s*\*{1,2}\s*job description\s*\*{1,2}\s*/i, '')
    .replace(/\r\n?/g, '\n')
    .normalize('NFKC');
  value = decodeRepeatedEntities(unescapeMarkup(value))
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)[^)]+\)/g, '$1');
  const parsed = parseHtmlFragment(value);
  const jsonLd = parsed.jsonLd;
  value = childNodes(parsed.root).map(renderHtmlNode).join('');

  value = decodeRepeatedEntities(value)
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/[ \t\f\v]+/g, ' ');

  const sourceLines = value.split('\n');
  const expanded: string[] = [];
  for (const sourceLine of sourceLines) {
    const leadingIndent = sourceLine.match(/^\s*/)?.[0] ?? '';
    const trimmed = sourceLine.trim();
    if (!trimmed) {
      expanded.push('');
      continue;
    }
    if (/^@@(?:HEADING|BOLD)@@/.test(trimmed)) {
      expanded.push(trimmed);
      continue;
    }
    const markdownHeading = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (markdownHeading) {
      expanded.push('@@HEADING@@' + markdownHeading[1].trim());
      continue;
    }
    const markdownBoldHeading = trimmed.match(/^\*\*(.{2,100}?)\*\*:?\s*$/);
    if (markdownBoldHeading) {
      expanded.push('@@BOLD@@' + markdownBoldHeading[1].trim().replace(/:$/, ''));
      continue;
    }
    const parts = splitInlineBullets(trimmed);
    const bulletPrefix = trimmed.match(/^([•·▪◦‣➢►●■✅✓*+]|[-–—]|\d+[.)])\s+/)?.[0] ?? '';
    expanded.push(...parts.map((part, index) => leadingIndent + (index > 0 && bulletPrefix ? bulletPrefix : '') + part));
  }

  const joined: string[] = [];
  for (const line of expanded) {
    if (!line) {
      if (joined.length && joined[joined.length - 1] !== '') joined.push('');
      continue;
    }
    const previous = joined[joined.length - 1];
    const isBullet = /^\s*(?:[•·▪◦‣➢►●■✅✓*+]|[-–—]|\d+[.)])\s+/.test(line);
    const isHeading = /^@@(?:HEADING|BOLD)@@/.test(line);
    const previousIsBullet = previous ? /^\s*(?:[•·▪◦‣➢►●■✅✓*+]|[-–—]|\d+[.)])\s+/.test(previous) : false;
    const previousIsHeading = previous ? /^@@(?:HEADING|BOLD)@@/.test(previous) : false;
    if (previous && previous !== '' && !isBullet && !isHeading && !previousIsBullet && !previousIsHeading &&
        !/[.!?:;)]$/.test(previous)) {
      joined[joined.length - 1] = previous + ' ' + line;
    } else {
      joined.push(line);
    }
  }

  const provisional: ParsedLine[] = [];
  for (let lineIndex = 0; lineIndex < joined.length; lineIndex += 1) {
    const raw = joined[lineIndex];
    const bold = raw.startsWith('@@BOLD@@');
    const heading = raw.startsWith('@@HEADING@@');
    const text = raw.replace(/^@@(?:HEADING|BOLD)@@/, '').trim()
      .replace(/\*\*(.*?)\*\*/g, '$1').replace(/__(.*?)__/g, '$1').replace(/\x60([^\x60]+)\x60/g, '$1');
    if (!text) continue;
    if (/^[•·.\\-_–—]+$/.test(text)) continue;
    provisional.push({
      text,
      bullet: /^\s*(?:[•·▪◦‣➢►●■✅✓*+]|[-–—]|\d+[.)])\s+/.test(text),
      depth: Math.max(0, Math.floor((raw.match(/^\s+/)?.[0].length ?? 0) / 2)),
      bold,
      heading,
      startOffset: 0,
      endOffset: text.length,
      blankBefore: lineIndex === 0 || joined[lineIndex - 1] === ''
    });
  }

  const lines = stripBoilerplate(provisional);
  const normalizedText = lines.map((line, index) => (index > 0 && line.blankBefore ? '\n' : '') + line.text).join('\n').replace(/[ \t]+$/gm, '').trim();
  let cursor = 0;
  for (const line of lines) {
    const start = normalizedText.indexOf(line.text, cursor);
    line.startOffset = start === -1 ? cursor : start;
    line.endOffset = line.startOffset + line.text.length;
    cursor = line.endOffset + 1;
  }

  return { text: normalizedText, lines, jsonLd, truncated };
}

export function normalizeJobDescription(input: string | null | undefined): string | null {
  const normalized = normalizeDocument(input).text;
  return normalized || null;
}

function cleanLine(line: ParsedLine): string {
  return line.text
    .replace(/^\s*(?:[•·▪◦‣➢►●■✅✓*+]|[-–—]|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function headingText(value: string): string {
  return value
    .replace(/^#{1,6}\s*/, '')
    .replace(/^\*\*(.*?)\*\*:?\s*$/, '$1')
    .replace(/^\*(.*?)\*:?\s*$/, '$1')
    .replace(/[:：]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const SECTION_RULES: Array<{ section: PrimarySection; pattern: RegExp }> = [
  { section: 'preferred', pattern: /\b(preferred(?: qualifications?)?|desired(?: qualifications?)?|nice[- ]to[- ]have|bonus points|additional qualifications?|what sets you apart)\b/i },
  { section: 'required', pattern: /\b(required(?: qualifications?)?|minimum qualifications?|basic qualifications?|must[- ]have|what makes you a great fit|what you(?:'|’)ll bring|what you bring|what you(?:'|’)ll need|what we(?:'|’)re looking for|qualifications?(?: include)?|requirements?)\b/i },
  { section: 'responsibilities', pattern: /\b(responsibilities|what you(?:'|’)ll do|what you(?:'|’)ll be doing|duties|your impact|key accountabilities)\b/i },
  { section: 'benefits', pattern: /\b(benefits|perks|what we offer|total rewards|why you(?:'|’)ll thrive|why work here|employee experience)\b/i },
  { section: 'compensation', pattern: /\b(compensation|salary|pay range|pay and benefits|compensation and rewards|compensation & rewards|on[- ]target earnings|ote)\b/i },
  { section: 'experience', pattern: /\b(experience(?: and| &) education|experience requirements?|years of experience|professional experience)\b/i },
  { section: 'education', pattern: /\b(education(?:al)? requirements?|academic qualifications?|degree requirements?)\b/i },
  { section: 'certifications', pattern: /\b(certifications?|licenses?|licences|credentials)\b/i },
  { section: 'skills', pattern: /\b(skills(?: and| &) credentials|technical skills|soft skills|core competencies|competencies|technologies)\b/i },
  { section: 'location', pattern: /\b(location|where you(?:'|’)ll work|work location|geographic requirements?)\b/i },
  { section: 'workArrangement', pattern: /\b(work arrangement|work model|remote work|remote[- ]first|hybrid|on[- ]site|onsite)\b/i },
  { section: 'travel', pattern: /\b(travel requirements?|travel expectations?)\b/i },
  { section: 'schedule', pattern: /\b(schedule|working hours|work hours|shift|hours of work|availability)\b/i },
  { section: 'clearance', pattern: /\b(security clearance|clearance requirements?)\b/i },
  { section: 'visaSponsorship', pattern: /\b(visa sponsorship|work authorization|right to work|immigration requirements?)\b/i },
  { section: 'languages', pattern: /\b(language requirements?|languages spoken|spoken languages)\b/i },
  { section: 'techStack', pattern: /\b(tech stack|technology stack|tools and technologies|platforms and tools)\b/i },
  { section: 'application', pattern: /\b(application process|how to apply|application instructions|hiring process|interview process)\b/i },
  { section: 'physicalRequirements', pattern: /\b(physical requirements?|physical demands|work environment)\b/i },
  { section: 'ignore', pattern: /\b(company overview|company profile|about the company|who we are|the opportunity|role overview|equal opportunity employer|equal employment opportunity|eeo statement|privacy notice|data protection notice|our culture)\b/i }
];

function classifyHeading(value: string): PrimarySection {
  const normalized = headingText(value);
  for (const rule of SECTION_RULES) {
    if (rule.pattern.test(normalized)) return rule.section;
  }
  if (/^about(?: the team| us)?$/i.test(normalized) || /^the team$/i.test(normalized) ||
      /^company information$/i.test(normalized) || /^additional information$/i.test(normalized) ||
      /^other information$/i.test(normalized)) return 'general';
  return 'general';
}

function isLikelyHeading(line: ParsedLine): boolean {
  if (line.bullet) return false;
  const value = line.text.trim();
  if (!value || value.length > 100 || value.split(/\s+/).length > 12 || /[.!?]$/.test(value)) return false;
  if (line.heading || line.bold || /[:：]$/.test(value)) return true;
  if (/^[A-Z][A-Z\s&/()-]{2,}$/.test(value) && value.split(/\s+/).length <= 10) return true;
  const words = value.split(/\s+/);
  const titleCase = words.filter((word) => /^[A-Z][a-z]/.test(word)).length;
  return titleCase >= Math.max(2, Math.ceil(words.length * 0.6)) && words.length <= 8;
}

function normalizedKey(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ').trim().replace(/\s+/g, '-');
}

function tokenSimilarity(left: string, right: string): number {
  const leftTokens = new Set(left.toLowerCase().match(/[a-z0-9+#]+/g) ?? []);
  const rightTokens = new Set(right.toLowerCase().match(/[a-z0-9+#]+/g) ?? []);
  if (!leftTokens.size || !rightTokens.size) return 0;
  let intersection = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) intersection += 1;
  return intersection / (leftTokens.size + rightTokens.size - intersection);
}

function addUnique(target: string[], value: string): void {
  if (!value || target.some((entry) => normalizedKey(entry) === normalizedKey(value) || tokenSimilarity(entry, value) >= 0.92)) return;
  target.push(value);
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14,
  fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, half: 0.5, decade: 10, decades: 10
};

function numberValue(value: string): number | null {
  const normalized = value.toLowerCase().trim();
  if (normalized in NUMBER_WORDS) return NUMBER_WORDS[normalized];
  if (normalized === 'a decade') return 10;
  if (/^\d+(?:\.\d+)?\+$/.test(normalized)) return Number(normalized.slice(0, -1));
  if (normalized === 'a decade') return 10;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

const EXPERIENCE_PATTERN = /\b(?:(?:minimum of|at least|no less than|more than|over)\s+)?(a decade|decades|decade|\d+(?:\.\d+)?\+?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|a|an|half)(?:\s*\(\s*(\d+(?:\.\d+)?)\s*\))?(?:\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty))?\s*(years?|yrs?|months?|mos?)\b/gi;

function extractExperienceRequirements(value: string): JobExperienceRequirement[] {
  const result: JobExperienceRequirement[] = [];
  EXPERIENCE_PATTERN.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = EXPERIENCE_PATTERN.exec(value))) {
    const rawMinimum = match[2] ?? match[1];
    const minimum = numberValue(rawMinimum === 'a' || rawMinimum === 'an' ? '1' : rawMinimum);
    const maximum = match[3] ? numberValue(match[3]) : null;
    if (minimum === null) continue;
    const unit = /^month|^mo/i.test(match[4]) ? 'months' : 'years';
    const prefix = value.slice(Math.max(0, match.index - 80), match.index);
    const suffix = value.slice(EXPERIENCE_PATTERN.lastIndex, EXPERIENCE_PATTERN.lastIndex + 90);
    const subject = (prefix.match(/(?:experience|background|work)\s+(?:in|with|of)\s+([^,.;:]+)/i)?.[1] ??
      suffix.match(/^\s+(?:of|in|with)\s+([^,.;:]+)/i)?.[1] ?? null)?.trim() ?? null;
    result.push({
      min: unit === 'months' ? minimum / 12 : minimum,
      max: maximum === null ? null : (unit === 'months' ? maximum / 12 : maximum),
      unit,
      subject: subject?.slice(0, 80) ?? null,
      raw: match[0],
      confidence: 0.91
    });
  }
  return result;
}

const SKILL_TAXONOMY: Array<{ name: string; aliases: string[]; kind: JobSkill['kind']; caseSensitive?: boolean; context?: RegExp }> = [
  { name: 'JavaScript', aliases: ['JavaScript', 'JS'], kind: 'hard' },
  { name: 'TypeScript', aliases: ['TypeScript', 'TS'], kind: 'hard' },
  { name: 'Python', aliases: ['Python'], kind: 'hard' },
  { name: 'Java', aliases: ['Java'], kind: 'hard' },
  { name: 'C++', aliases: ['C++'], kind: 'hard' },
  { name: 'C#', aliases: ['C#', 'C Sharp'], kind: 'hard' },
  { name: 'Go', aliases: ['Go', 'Golang'], kind: 'hard', caseSensitive: true, context: /\b(?:programming|language|golang|code|software|python|java|backend)\b/i },
  { name: 'Rust', aliases: ['Rust'], kind: 'hard', caseSensitive: true, context: /\b(?:programming|language|code|software|systems|backend)\b/i },
  { name: 'R', aliases: ['R'], kind: 'hard', caseSensitive: true, context: /\b(?:programming|language|statistics|statistical|data science|tidyverse|rstudio)\b/i },
  { name: 'SQL', aliases: ['SQL'], kind: 'hard' },
  { name: 'React', aliases: ['React', 'React.js'], kind: 'hard' },
  { name: 'Vue', aliases: ['Vue', 'Vue.js'], kind: 'hard' },
  { name: 'Angular', aliases: ['Angular'], kind: 'hard' },
  { name: 'Node.js', aliases: ['Node.js', 'NodeJS'], kind: 'hard' },
  { name: 'Kubernetes', aliases: ['Kubernetes', 'k8s'], kind: 'hard' },
  { name: 'Docker', aliases: ['Docker'], kind: 'hard' },
  { name: 'AWS', aliases: ['AWS', 'Amazon Web Services'], kind: 'tool' },
  { name: 'Azure', aliases: ['Azure', 'Microsoft Azure'], kind: 'tool' },
  { name: 'Google Cloud', aliases: ['Google Cloud', 'GCP'], kind: 'tool' },
  { name: 'PostgreSQL', aliases: ['PostgreSQL', 'Postgres'], kind: 'hard' },
  { name: 'MySQL', aliases: ['MySQL'], kind: 'hard' },
  { name: 'Redis', aliases: ['Redis'], kind: 'hard' },
  { name: 'Linux', aliases: ['Linux'], kind: 'hard' },
  { name: 'Git', aliases: ['Git'], kind: 'tool' },
  { name: 'Excel', aliases: ['Excel'], kind: 'tool', caseSensitive: true },
  { name: 'Salesforce', aliases: ['Salesforce'], kind: 'tool' },
  { name: 'Networking', aliases: ['networking'], kind: 'hard' },
  { name: 'Machine learning', aliases: ['machine learning', 'ML'], kind: 'hard' },
  { name: 'Data analysis', aliases: ['data analysis', 'data analytics'], kind: 'hard' },
  { name: 'Observability', aliases: ['observability'], kind: 'hard' },
  { name: 'Monitoring', aliases: ['monitoring'], kind: 'hard' },
  { name: 'Technical pre-sales', aliases: ['technical pre-sales', 'technical presales', 'pre-sales engineering'], kind: 'hard' },
  { name: 'Project management', aliases: ['project management'], kind: 'hard' },
  { name: 'Customer service', aliases: ['customer service', 'customer support'], kind: 'soft' },
  { name: 'Communication', aliases: ['communication', 'written and oral communication', 'verbal communication'], kind: 'soft' },
  { name: 'Troubleshooting', aliases: ['troubleshooting'], kind: 'hard' },
  { name: 'Leadership', aliases: ['leadership'], kind: 'soft' },
  { name: 'Collaboration', aliases: ['collaboration', 'teamwork'], kind: 'soft' },
  { name: 'Problem solving', aliases: ['problem solving', 'problem-solving'], kind: 'soft' },
  { name: 'Presentation', aliases: ['presentation skills', 'presentations'], kind: 'soft' },
  { name: 'Open source', aliases: ['open source', 'open-source'], kind: 'hard' }
];

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
}

function findSkillMatches(value: string): Array<{ name: string; kind: JobSkill['kind']; start: number; end: number; confidence: number }> {
  const matches: Array<{ name: string; kind: JobSkill['kind']; start: number; end: number; confidence: number }> = [];
  for (const skill of SKILL_TAXONOMY) {
    for (const alias of skill.aliases) {
      const expression = new RegExp('(^|[^A-Za-z0-9+#.])(' + escapeRegExp(alias) + ')(?=$|[^A-Za-z0-9+#.])', skill.caseSensitive ? 'g' : 'gi');
      let match: RegExpExecArray | null;
      while ((match = expression.exec(value))) {
        const start = match.index + match[1].length;
        const end = start + match[2].length;
        if (skill.context && !skill.context.test(value)) continue;
        matches.push({ name: skill.name, kind: skill.kind, start, end, confidence: skill.context ? 0.88 : 0.94 });
      }
    }
  }
  const unique = new Map<string, typeof matches[number]>();
  for (const match of matches.sort((a, b) => (b.end - b.start) - (a.end - a.start))) {
    const key = match.name;
    const overlap = [...unique.values()].some((entry) => entry.name === key && match.start < entry.end && match.end > entry.start);
    if (!overlap) unique.set(key + ':' + match.start, match);
  }
  return [...unique.values()].sort((a, b) => a.start - b.start);
}

function extractSkills(value: string, offset: number): JobSkill[] {
  const proficiency = /\b(expert|advanced|proficient|intermediate|beginner|entry[- ]level)\b/i.exec(value)?.[1]?.toLowerCase();
  const proficiencyLevel: JobSkill['proficiency'] = proficiency
    ? proficiency === 'expert' ? 'expert'
      : proficiency === 'advanced' || proficiency === 'proficient' ? 'advanced'
        : proficiency === 'intermediate' ? 'intermediate' : 'beginner'
    : null;
  const years = extractExperienceRequirements(value)[0]?.min ?? null;
  return findSkillMatches(value).map((match) => ({
    name: match.name,
    canonicalKey: 'skill:' + normalizedKey(match.name),
    kind: match.kind,
    years,
    proficiency: proficiencyLevel,
    confidence: match.confidence,
    startOffset: offset + match.start,
    endOffset: offset + match.end
  }));
}

const CERTIFICATIONS: Array<{ name: string; aliases: string[] }> = [
  { name: 'CISSP', aliases: ['CISSP'] },
  { name: 'CompTIA Security+', aliases: ['Security+', 'CompTIA Security+'] },
  { name: 'CompTIA Network+', aliases: ['Network+', 'CompTIA Network+'] },
  { name: 'CompTIA A+', aliases: ['CompTIA A+', 'A+ certification'] },
  { name: 'CCNA', aliases: ['CCNA', 'Cisco Certified Network Associate'] },
  { name: 'OSCP', aliases: ['OSCP', 'Offensive Security Certified Professional'] },
  { name: 'PMP', aliases: ['PMP', 'Project Management Professional'] },
  { name: 'CPA', aliases: ['CPA', 'Certified Public Accountant'] },
  { name: 'AWS Certified', aliases: ['AWS Certified'] },
  { name: 'Azure certification', aliases: ['Azure certification', 'Microsoft Certified'] },
  { name: 'CFA', aliases: ['CFA', 'Chartered Financial Analyst'] },
  { name: 'SHRM-CP', aliases: ['SHRM-CP'] },
  { name: 'PE', aliases: ['Professional Engineer', 'PE license'] },
  { name: 'CDL', aliases: ['CDL', 'commercial driver license'] },
  { name: 'LPN', aliases: ['LPN', 'Licensed Practical Nurse'] },
  { name: 'RN', aliases: ['Registered Nurse', 'RN license', 'RN certification'] }
];

function extractCertifications(value: string): string[] {
  const result: string[] = [];
  for (const certification of CERTIFICATIONS) {
    if (certification.aliases.some((alias) => new RegExp('(^|[^A-Za-z0-9])' + escapeRegExp(alias) + '(?=$|[^A-Za-z0-9])', 'i').test(value))) {
      addUnique(result, certification.name);
    }
  }
  return result;
}

function hasEducationNegation(value: string): boolean {
  return /\b(?:no|not|without)\s+(?:formal\s+)?(?:college\s+)?(?:degree|diploma|bachelor(?:'s)?|master(?:'s)?)\b/i.test(value) ||
    /\b(?:degree|diploma)\b[^.]{0,40}\bnot required\b/i.test(value);
}

function extractEducation(value: string): JobEducationRequirement[] {
  if (hasEducationNegation(value)) return [];
  const patterns: Array<{ level: JobEducationRequirement['level']; pattern: RegExp }> = [
    { level: 'high-school', pattern: /\b(?:high school diploma|GED)\b/i },
    { level: 'associate', pattern: /\b(?:associate(?:'s)?|A\.A\.|A\.S\.)\b/i },
    { level: 'bachelor', pattern: /\b(?:bachelor(?:'s)?|B\.?S\.?|B\.?A\.?|undergraduate degree)\b/i },
    { level: 'master', pattern: /\b(?:master(?:'s)?|M\.?S\.?|M\.?A\.?|M\.?B\.?A\.?|graduate degree)\b/i },
    { level: 'doctorate', pattern: /\b(?:doctoral|doctorate|Ph\.?D\.?|D\.?Sc\.?)\b/i },
    { level: 'professional', pattern: /\b(?:professional degree|J\.?D\.?|M\.?D\.?)\b/i }
  ];
  const result: JobEducationRequirement[] = [];
  for (const item of patterns) {
    const match = item.pattern.exec(value);
    if (!match) continue;
    const field = value.slice(match.index + match[0].length).match(/^\s+(?:degree\s+)?in\s+([^,.;]+)/i)?.[1]?.trim() ?? null;
    const equivalency = value.match(/\bor equivalent experience\b|\bor equivalent practical experience\b/i)?.[0] ?? null;
    result.push({ level: item.level, field, equivalency, raw: match[0], confidence: 0.92 });
  }
  return result;
}

function parseSalary(value: string): JobSalary[] {
  const ranges: JobSalary[] = [];
  const expression = /(?:(USD|CAD|AUD|NZD|EUR|GBP|INR|MXN)\s*)?(US\$|CA\$|AU\$|NZ\$|[$£€])?\s*(\d[\d,]*(?:\.\d+)?\s*[kK]?)\s*(?:-|–|—|to)\s*(?:(USD|CAD|AUD|NZD|EUR|GBP|INR|MXN)\s*)?(US\$|CA\$|AU\$|NZ\$|[$£€])?\s*(\d[\d,]*(?:\.\d+)?\s*[kK]?)(?:\s*(?:USD|CAD|AUD|NZD|EUR|GBP|INR|MXN))?(?:\s*(?:per|\/)\s*(hour|hr|month|year|annum|annual))?/gi;
  let match: RegExpExecArray | null;
  while ((match = expression.exec(value))) {
    const currencyToken = match[1] ?? match[2] ?? match[4] ?? match[5] ?? '';
    const currency = currencyToken.includes('£') ? 'GBP'
      : currencyToken.includes('€') ? 'EUR'
        : currencyToken.includes('CA') ? 'CAD'
          : currencyToken.includes('AU') ? 'AUD'
            : currencyToken.includes('NZ') ? 'NZD'
              : currencyToken.includes('$') ? 'USD'
                : currencyToken.toUpperCase() || 'USD';
    const parseAmount = (raw: string) => {
      const compact = raw.replace(/,/g, '').replace(/\s/g, '');
      return Number.parseFloat(compact.replace(/k$/i, '')) * (/k$/i.test(compact) ? 1000 : 1);
    };
    const raw = match[0].trim();
    const periodToken = (match[7] ?? '').toLowerCase();
    const period: JobSalary['period'] = /hour|hr/.test(periodToken) ? 'hour'
      : /month/.test(periodToken) ? 'month'
        : /year|annual|annum/.test(periodToken) ? 'year'
          : /\b(?:OTE|per annum|annually|annual salary)\b/i.test(value) ? 'year' : 'unknown';
    ranges.push({
      min: parseAmount(match[3]),
      max: parseAmount(match[6]),
      currency,
      period,
      raw,
      bonus: /\b(?:bonus|commission|incentive|OTE)\b/i.test(value),
      equity: /\b(?:equity|RSU|stock options|restricted stock)\b/i.test(value),
      confidence: 0.94
    });
  }
  return ranges;
}

function extractLogistics(value: string): JobLogistics {
  const arrangement: JobLogistics['workArrangement'] = /\bremote(?:[- ]first|[- ]only)?\b|\bwork from anywhere\b/i.test(value) ? 'remote'
    : /\bhybrid\b/i.test(value) ? 'hybrid'
      : /\b(?:on[- ]site|onsite|in[- ]office|office[- ]based)\b/i.test(value) ? 'onsite' : 'unspecified';
  const employmentTypes = ['full-time', 'part-time', 'contract', 'temporary', 'internship', 'permanent', 'freelance']
    .filter((type) => new RegExp('\\b' + type.replace('-', '[- ]') + '\\b', 'i').test(value));
  const locations = [...new Set(
    value.match(/\b(?:in|based in|located in|near)\s+[A-Z][A-Za-z.'’-]+(?:[\s,]+[A-Z][A-Za-z.'’-]+){0,3}/g) ?? []
  )].map((item) => item.replace(/^(?:in|based in|located in|near)\s+/i, '').trim()).slice(0, 12);
  const travel = /\b(?:up to\s*)?(\d{1,3})\s*%\s*travel\b/i.exec(value);
  const relocation = /\brelocation (?:assistance|support) (?:is )?(?:available|provided|offered)\b/i.test(value) ? true
    : /\b(?:no relocation|relocation (?:assistance|support) (?:is )?not available)\b/i.test(value) ? false : null;
  const onCall = /\bon[- ]call\b/i.test(value) && !/\bno on[- ]call\b/i.test(value) ? true
    : /\bno on[- ]call\b/i.test(value) ? false : null;
  const visaSponsorship: JobLogistics['visaSponsorship'] = /\b(?:will|can|may) sponsor (?:a )?visa\b|\bvisa sponsorship (?:is )?(?:available|provided)\b/i.test(value) ? 'available'
    : /\b(?:unable to|will not|cannot|can't) sponsor\b|\bno visa sponsorship\b|\bdoes not provide visa sponsorship\b/i.test(value) ? 'unavailable' : 'unspecified';
  const shift = /\b(first|second|third|day|night|overnight|rotating|swing)\s+shift\b/i.exec(value)?.[0] ?? null;
  return {
    workArrangement: arrangement, employmentTypes, locations,
    travelPercent: travel ? Number(travel[1]) : null,
    relocation, onCall, visaSponsorship, shift
  };
}

function findJobPosting(value: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 8 || !value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findJobPosting(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const object = value as Record<string, unknown>;
  const type = object['@type'];
  if (type === 'JobPosting' || (Array.isArray(type) && type.includes('JobPosting'))) return object;
  return object['@graph'] ? findJobPosting(object['@graph'], depth + 1) : null;
}

function extractJsonLdMetadata(jsonLd: unknown[]): Record<string, unknown> | null {
  for (const data of jsonLd) {
    const posting = findJobPosting(data);
    if (posting) return posting;
  }
  return null;
}

function addItem(
  items: JobRequirementItem[],
  line: ParsedLine,
  text: string,
  section: PrimarySection,
  category: JobRequirementCategory,
  importance: RequirementImportance,
  confidence: number,
  logic: RequirementLogic = 'all',
  alternatives: string[] = [],
  hardKnockout = false
): void {
  const normalizedValue = text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const canonicalKey = category + ':' + normalizedKey(normalizedValue);
  if (!normalizedValue || items.some((item) => item.category === category &&
      (item.canonicalKey === canonicalKey || tokenSimilarity(item.normalizedValue, normalizedValue) >= 0.94))) return;
  const relativeStart = Math.max(0, line.text.indexOf(text));
  items.push({
    text, sourceText: cleanLine(line), section, category, normalizedValue, canonicalKey,
    importance, confidence: Math.max(0.35, Math.min(0.99, confidence)),
    startOffset: line.startOffset + relativeStart,
    endOffset: line.startOffset + relativeStart + text.length,
    logic, alternatives, hardKnockout
  });
}

function isBoilerplateLine(value: string): boolean {
  return /^(?:apply now|apply for this job|share this (?:job|role)|cookie preferences|manage cookies|accept cookies|powered by greenhouse|powered by lever)$/i.test(value.trim());
}

function sentenceSegments(value: string): string[] {
  if (value.length <= 360) return [value];
  const result = value.match(/[^.!?]+[.!?]+(?:["'’)]*)|[^.!?]+$/g) ?? [value];
  return result.map((item) => item.trim()).filter(Boolean);
}

function splitHedgedClauses(value: string): Array<{ text: string; preferred: boolean }> {
  const parts = value.split(/(?<=[,;])\s+(?=(?:ideally|preferably|a plus|bonus(?: points)?|familiarity with|nice to have|would be an advantage)\b)/i);
  return parts.map((part) => {
    const text = part.trim().replace(/^[,;]\s*/, '');
    return {
      text,
      preferred: /^(?:ideally|preferably|a plus|bonus(?: points)?|familiarity with|nice to have|would be an advantage)\b/i.test(text) ||
        /\b(?:preferred|a plus|bonus|nice to have|would be an advantage)\b/i.test(text)
    };
  }).filter((part) => part.text.length > 0);
}

function isHardKnockout(value: string, section: PrimarySection): boolean {
  return section === 'clearance' || section === 'visaSponsorship' ||
    /\b(?:must be authorized to work|work authorization required|eligible to work|citizenship required|active security clearance|required clearance|must hold (?:a )?(?:valid )?license|valid driver'?s license required|no visa sponsorship)\b/i.test(value);
}

function inferSeniority(title: string, experience: JobExperienceRequirement[]): ParsedJobContent['seniority'] {
  const value = title.toLowerCase();
  if (/\b(?:chief|cto|cfo|ceo|vp|vice president|executive)\b/.test(value)) return 'executive';
  if (/\bdirector\b/.test(value)) return 'director';
  if (/\b(?:manager|management)\b/.test(value)) return 'manager';
  if (/\bprincipal\b/.test(value)) return 'principal';
  if (/\bstaff\b/.test(value)) return 'staff';
  if (/\b(?:senior|sr\.?)\b/.test(value)) return 'senior';
  if (/\b(?:junior|jr\.?|entry[- ]level|associate)\b/.test(value)) return 'junior';
  if (/\b(?:intern|internship|co-op)\b/.test(value)) return 'intern';
  const years = Math.max(0, ...experience.map((item) => item.min));
  if (years >= 8) return 'senior';
  if (years >= 4) return 'mid';
  if (experience.length) return 'junior';
  return 'unknown';
}

function appendJsonLdItems(items: JobRequirementItem[], posting: Record<string, unknown>, normalizedText: string): void {
  const fields: Array<{ key: string; category: JobRequirementCategory }> = [
    { key: 'qualifications', category: 'required' },
    { key: 'skills', category: 'skills' },
    { key: 'experienceRequirements', category: 'experience' },
    { key: 'educationRequirements', category: 'education' },
    { key: 'responsibilities', category: 'responsibilities' }
  ];
  for (const field of fields) {
    const source = posting[field.key];
    const values = Array.isArray(source) ? source : typeof source === 'string' ? [source] : [];
    for (const value of values) {
      if (typeof value !== 'string' || !value.trim()) continue;
      const text = value.trim();
      const offset = normalizedText.toLowerCase().indexOf(text.toLowerCase());
      if (offset === -1) continue;
      const synthetic: ParsedLine = {
        text, bullet: false, depth: 0, bold: false, heading: false,
        startOffset: offset, endOffset: offset + text.length, blankBefore: false
      };
      addItem(items, synthetic, text, field.category as PrimarySection, field.category, 'must', 0.98);
    }
  }
}

export function parseJobContent(
  description: string | null | undefined,
  options: { title?: string | null } = {}
): ParsedJobContent {
  const normalized = normalizeDocument(description);
  const normalizedText = normalized.text;
  const items: JobRequirementItem[] = [];
  const unclassified: string[] = [];
  const diagnostics: JobContentDiagnostic[] = [];
  const emptyLegacy: ParsedJobRequirements = {
    required: [], preferred: [], responsibilities: [], benefits: [], compensation: [],
    experience: [], education: [], certifications: [], skills: []
  };
  if (!normalizedText) {
    return {
      ...emptyLegacy, parserVersion: JOB_CONTENT_PARSER_VERSION, normalizedText: '',
      items, unclassified, experienceRequirements: [], educationRequirements: [],
      extractedSkills: [], salaries: [], logistics: extractLogistics(''),
      seniority: 'unknown', diagnostics
    };
  }
  if (normalized.truncated) diagnostics.push({
    code: 'input-truncated',
    message: 'The description exceeded the parser size limit and was truncated.'
  });

  const parsedLines = normalized.lines;
  const metadata = extractJsonLdMetadata(normalized.jsonLd);
  let section: PrimarySection = 'general';
  const experienceRequirements: JobExperienceRequirement[] = [];
  const educationRequirements: JobEducationRequirement[] = [];
  const extractedSkills: JobSkill[] = [];
  const salariesFromMetadata: JobSalary[] = [];
  const seenExperience = new Set<string>();
  const seenEducation = new Set<string>();
  const seenSkills = new Set<string>();

  for (const parsedLine of parsedLines) {
    const headingCandidate = isLikelyHeading(parsedLine);
    const candidate = headingText(parsedLine.text);
    const bullet = parsedLine.bullet;
    if (headingCandidate) {
      section = classifyHeading(candidate);
      continue;
    }

    let line = cleanLine(parsedLine);
    if (!line || isBoilerplateLine(line)) continue;

    const inlineLabel = line.match(/^([^:：]{2,64})[:：]\s+(.+)$/);
    if (!bullet && inlineLabel) {
      const inlineSection = classifyHeading(inlineLabel[1]);
      if (inlineSection !== 'general') {
        section = inlineSection;
        line = inlineLabel[2].trim();
      }
    }
    if (section === 'ignore') continue;

    for (const segment of sentenceSegments(line)) {
      for (const clause of splitHedgedClauses(segment)) {
        const candidateText = clause.text.replace(/\s+/g, ' ').trim();
        if (candidateText.length < 4) continue;

        const canExtractQualification = ['required', 'preferred', 'experience', 'education', 'certifications', 'skills', 'techStack'].includes(section)
          || (section === 'general' && (bullet || /\b(?:required|minimum|at least|years? of experience)\b/i.test(candidateText)));
        const experience = canExtractQualification ? extractExperienceRequirements(candidateText) : [];
        for (const item of experience) {
          const key = item.raw.toLowerCase() + ':' + (item.subject ?? '');
          if (!seenExperience.has(key)) {
            seenExperience.add(key);
            experienceRequirements.push(item);
          }
        }

        const education = canExtractQualification ? extractEducation(candidateText) : [];
        for (const item of education) {
          const key = item.level + ':' + (item.field ?? '').toLowerCase();
          if (!seenEducation.has(key)) {
            seenEducation.add(key);
            educationRequirements.push(item);
          }
        }

        const skillOffset = parsedLine.startOffset + Math.max(0, parsedLine.text.indexOf(candidateText));
        const canExtractSkills = ['required', 'preferred', 'skills', 'techStack'].includes(section) || (section === 'general' && bullet);
        const skills = canExtractSkills ? extractSkills(candidateText, skillOffset) : [];
        for (const item of skills) {
          const key = item.canonicalKey + ':' + item.startOffset;
          if (!seenSkills.has(key)) {
            seenSkills.add(key);
            extractedSkills.push(item);
          }
        }

        const certifications = extractCertifications(candidateText);
        const preferred = section === 'preferred' || clause.preferred;
        let category: JobRequirementCategory | null = null;
        const negatedDegreeOnly = hasEducationNegation(candidateText) && /\b(?:degree|diploma|bachelor|master)\b/i.test(candidateText);
        if (negatedDegreeOnly && !preferred) continue;
        if (section === 'required' || section === 'preferred') category = preferred ? 'preferred' : 'required';
        else if (section !== 'general' && section !== 'ignore') category = section;
        else if (/\b(?:[$£€]\s?\d|(?:USD|CAD|EUR|GBP)\s?\d)/i.test(candidateText)) category = 'compensation';
        else if (/\b(?:remote|hybrid|on[- ]site|onsite)\b/i.test(candidateText)) category = 'workArrangement';
        else if (/\b(?:travel up to|travel \d+%|\d+% travel)\b/i.test(candidateText)) category = 'travel';
        else if (experience.length && /\b(?:required|minimum|at least|years? of experience)\b/i.test(candidateText)) category = 'experience';
        else if (education.length && !hasEducationNegation(candidateText)) category = 'education';
        else if (certifications.length) category = 'certifications';
        else if (skills.length && bullet) category = 'skills';
        else if (/\b(?:work authorization|visa sponsorship|security clearance|citizenship required)\b/i.test(candidateText)) category = 'visaSponsorship';

        const isQualification = ['required', 'preferred', 'experience', 'education', 'certifications', 'skills',
          'location', 'workArrangement', 'travel', 'schedule', 'clearance', 'visaSponsorship', 'languages',
          'techStack', 'physicalRequirements'].includes(section);
        const sectionIsExplicitRequirement = ['required', 'preferred', 'experience', 'education', 'certifications'].includes(section);
        const sectionHasContentSignal = section === 'skills' || section === 'techStack'
          ? skills.length > 0 || certifications.length > 0
          : section === 'responsibilities' || section === 'benefits' || section === 'compensation'
            ? candidateText.length <= 360
            : false;
        const shouldKeep = category !== null && (
          bullet || (isQualification && sectionIsExplicitRequirement) || sectionHasContentSignal ||
          /\b(?:required|must have|minimum|at least|eligible to|work authorization|clearance)\b/i.test(candidateText) ||
          category === 'compensation' || category === 'workArrangement' || category === 'travel'
        );

        if (shouldKeep && category) {
          const hardKnockout = isHardKnockout(candidateText, section);
          const importance: RequirementImportance = preferred ? 'should'
            : /^(?:bonus|nice to have|a plus)\b/i.test(candidateText) ? 'nice' : 'must';
          const confidence = (section === 'general' ? 0.67 : 0.88) +
            (bullet ? 0.04 : 0) + (/\b(?:required|must have|minimum|at least)\b/i.test(candidateText) ? 0.03 : 0);
          const logic: RequirementLogic = /\b(?:either|or)\b|\/(?!\/)/i.test(candidateText) ? 'any' : 'all';
          const alternatives = logic === 'any' ? skills.map((item) => item.name) : [];
          addItem(items, parsedLine, candidateText, section, category, importance, confidence,
            logic, alternatives, hardKnockout);
        } else if (bullet && section === 'general' && candidateText.length <= 360) {
          addUnique(unclassified, candidateText);
        }

        if (experience.length && category !== 'experience') {
          addItem(items, parsedLine, candidateText, section, 'experience', preferred ? 'should' : 'must', 0.88);
        }
        if (education.length && category !== 'education' && !hasEducationNegation(candidateText)) {
          addItem(items, parsedLine, candidateText, section, 'education', preferred ? 'should' : 'must', 0.9);
        }
        if (skills.length && (section === 'skills' || section === 'required' || section === 'preferred' ||
            section === 'techStack' || (section === 'general' && bullet))) {
          for (const skill of skills) {
            addItem(items, parsedLine, skill.name, section, 'skills',
              preferred ? 'should' : 'must', skill.confidence, 'all', [], false);
          }
        }
        if (certifications.length && category !== 'certifications') {
          for (const certification of certifications) {
            addItem(items, parsedLine, certification, section, 'certifications', preferred ? 'should' : 'must', 0.91);
          }
        }
      }
    }
  }

  if (metadata) {
    appendJsonLdItems(items, metadata, normalizedText);
    const metadataSalary = metadata.baseSalary;
    if (metadataSalary && typeof metadataSalary === 'object') {
      const salary = metadataSalary as Record<string, unknown>;
      const value = salary.value && typeof salary.value === 'object' ? salary.value as Record<string, unknown> : {};
      const min = Number(value.minValue ?? value.value ?? NaN);
      const max = Number(value.maxValue ?? value.value ?? NaN);
      const unit = String(value.unitText ?? 'YEAR').toUpperCase();
      const currency = String(salary.currency ?? 'USD').toUpperCase();
      if (Number.isFinite(min) || Number.isFinite(max)) {
        salariesFromMetadata.push({
          min: Number.isFinite(min) ? min : null, max: Number.isFinite(max) ? max : null,
          currency, period: /hour/i.test(unit) ? 'hour' : /month/i.test(unit) ? 'month' : /year/i.test(unit) ? 'year' : 'unknown',
          raw: 'JSON-LD baseSalary', bonus: false, equity: false, confidence: 0.99
        });
      }
    }
  }

  const salaries = parseSalary(normalizedText).concat(salariesFromMetadata);
  const dedupedSalaries = salaries.filter((salary, index) =>
    salaries.findIndex((entry) => entry.min === salary.min && entry.max === salary.max && entry.currency === salary.currency) === index
  );
  const logistics = extractLogistics(normalizedText);
  const seniority = inferSeniority(options.title ?? '', experienceRequirements);

  const legacy: ParsedJobRequirements = {
    required: [], preferred: [], responsibilities: [], benefits: [], compensation: [],
    experience: [], education: [], certifications: [], skills: []
  };
  for (const item of items) {
    const target = legacy[item.category as keyof ParsedJobRequirements];
    if (!target) continue;
    if (item.category === 'required' && item.section === 'required') addUnique(target, item.sourceText);
    else if (item.category === 'skills' || item.category === 'experience' || item.category === 'education' || item.category === 'certifications') addUnique(target, item.sourceText);
    else if (item.category === 'preferred' && item.section === 'required' && item.text !== item.sourceText) continue;
    else addUnique(target, item.sourceText || item.text);
  }

  if (!items.length && unclassified.length) diagnostics.push({
    code: 'no-classified-requirements',
    message: 'Bullet items were found, but none matched a supported requirement category.'
  });
  if (metadata) diagnostics.push({
    code: 'jsonld-jobposting-used',
    message: 'Embedded JobPosting structured data was detected and used where its text matched the description.'
  });
  if (unclassified.length) diagnostics.push({
    code: 'unclassified-items',
    message: unclassified.length + ' bullet item(s) could not be assigned to a supported category.'
  });

  return {
    ...legacy, parserVersion: JOB_CONTENT_PARSER_VERSION, normalizedText,
    items, unclassified: [...new Set(unclassified)], experienceRequirements,
    educationRequirements, extractedSkills, salaries: dedupedSalaries,
    logistics, seniority, diagnostics
  };
}

export function parseJobRequirements(description: string | null | undefined): ParsedJobRequirements {
  const parsed = parseJobContent(description);
  return {
    required: parsed.required,
    preferred: parsed.preferred,
    responsibilities: parsed.responsibilities,
    benefits: parsed.benefits,
    compensation: parsed.compensation,
    experience: parsed.experience,
    education: parsed.education,
    certifications: parsed.certifications,
    skills: parsed.skills
  };
}
