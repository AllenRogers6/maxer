// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { inflateRawSync } from 'node:zlib';
import { ResumeParsingError } from './resume-parsing-errors.js';

export interface ExtractedResumeProfile {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  summary: string;
  skills: string;
  experience: string;
  education: string;
  certifications: string;
  firstName?: string; middleName?: string; middleInitial?: string; lastName?: string; nameSuffix?: string;
  city?: string; state?: string; postalCode?: string; country?: string; phoneCountry?: string;
  linkedinUrl?: string; portfolioUrl?: string; githubUrl?: string; otherLinks?: string;
  projects?: string; volunteerExperience?: string; awards?: string; languages?: string; applicationSource?: string;
}

export interface ResumeTextExtraction {
  profile: ExtractedResumeProfile;
  format: 'PDF' | 'DOCX';
  pageCount: number | null;
  characterCount: number;
}

const MAX_RESUME_PAGES = 25;
const MAX_RESUME_TEXT_CHARS = 100_000;
const MAX_DOCX_XML_BYTES = 25 * 1024 * 1024;

function normalizeText(value: string): string {
  // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
  return value.replace(/\u0000/g, '').replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n').replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_RESUME_TEXT_CHARS);
}

function findEndOfCentralDirectory(bytes: Buffer): number {
  const floor = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= floor; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new ResumeParsingError('The DOCX archive could not be read.', 422);
}

function extractDocxXml(bytes: Buffer): string {
  const end = findEndOfCentralDirectory(bytes);
  const entryCount = bytes.readUInt16LE(end + 10);
  const directorySize = bytes.readUInt32LE(end + 12);
  const directoryOffset = bytes.readUInt32LE(end + 16);
  if (entryCount < 2 || entryCount > 512 || directoryOffset + directorySize !== end) {
    throw new ResumeParsingError('The DOCX archive structure is invalid.', 422);
  }

  let cursor = directoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > end || bytes.readUInt32LE(cursor) !== 0x02014b50) {
      throw new ResumeParsingError('The DOCX archive structure is invalid.', 422);
    }
    const flags = bytes.readUInt16LE(cursor + 8);
    const compression = bytes.readUInt16LE(cursor + 10);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const commentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const recordLength = 46 + nameLength + extraLength + commentLength;
    if (cursor + recordLength > end || (flags & 1) !== 0 ||
      (compression !== 0 && compression !== 8) ||
      uncompressedSize > MAX_DOCX_XML_BYTES || localOffset + 30 > directoryOffset) {
      throw new ResumeParsingError('The DOCX archive contains an unsupported entry.', 422);
    }

    const name = bytes.toString('utf8', cursor + 46, cursor + 46 + nameLength);
    if (name === 'word/document.xml') {
      if (bytes.readUInt32LE(localOffset) !== 0x04034b50) {
        throw new ResumeParsingError('The DOCX document entry is invalid.', 422);
      }
      const localNameLength = bytes.readUInt16LE(localOffset + 26);
      const localExtraLength = bytes.readUInt16LE(localOffset + 28);
      const localName = bytes.toString('utf8', localOffset + 30, localOffset + 30 + localNameLength);
      const dataOffset = localOffset + 30 + localNameLength + localExtraLength;
      if (localName !== name || dataOffset + compressedSize > directoryOffset) {
        throw new ResumeParsingError('The DOCX document entry is invalid.', 422);
      }
      const compressed = bytes.subarray(dataOffset, dataOffset + compressedSize);
      let xml: Buffer;
      try {
        xml = compression === 0
          ? Buffer.from(compressed)
          : inflateRawSync(compressed, { maxOutputLength: MAX_DOCX_XML_BYTES });
      } catch {
        throw new ResumeParsingError('The DOCX document could not be decompressed safely.', 422);
      }
      if (xml.length !== uncompressedSize) {
        throw new ResumeParsingError('The DOCX document entry failed its size check.', 422);
      }
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(xml);
      } catch {
        throw new ResumeParsingError('The DOCX document is not valid UTF-8 text.', 422);
      }
    }
    cursor += recordLength;
  }
  throw new ResumeParsingError('The DOCX file does not contain a readable document.', 422);
}

function decodeXmlText(value: string): string {
  return value
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, decimal: string) => {
      const codePoint = Number(decimal);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hexadecimal: string) => {
      const codePoint = Number.parseInt(hexadecimal, 16);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint) : '';
    });
}

function extractDocxText(bytes: Buffer): string {
  const xml = extractDocxXml(bytes);
  const paragraphs: string[] = [];
  for (const match of xml.matchAll(/<w:p\b[\s\S]*?<\/w:p>/g)) {
    const paragraph = match[0].replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:br\b[^>]*\/>/g, '\n');
    const pieces = [...paragraph.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)]
      .map((item) => decodeXmlText(item[1] ?? ''));
    const value = pieces.join('');
    if (value.trim()) paragraphs.push(value);
  }
  return normalizeText(paragraphs.join('\n'));
}

export async function extractPdfText(bytes: Buffer): Promise<{ text: string; pageCount: number }> {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(bytes.length);
  data.set(bytes);
  const task = getDocument({
    data,
    stopAtErrors: true,
    useWasm: false,
    useWorkerFetch: false,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0
  });
  try {
    const document = await task.promise;
    if (document.numPages < 1 || document.numPages > MAX_RESUME_PAGES) {
      throw new ResumeParsingError('PDF resumes must contain 25 pages or fewer.', 413);
    }
    const pages: string[] = [];
    let length = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent();
      const pageText = content.items.filter((item) => 'str' in item)
        .map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '')
        .join('');
      pages.push(pageText);
      length += pageText.length;
      page.cleanup();
      if (length >= MAX_RESUME_TEXT_CHARS) break;
    }
    return { text: normalizeText(pages.join('\n')), pageCount: document.numPages };
  } finally {
    await task.destroy();
  }
}

type ResumeSection = 'summary' | 'skills' | 'experience' | 'education' | 'certifications' |
  'projects' | 'volunteer' | 'awards' | 'languages' | 'links';

function classifySection(value: string): ResumeSection | null {
  const heading = value.toLowerCase().replace(/&/g, ' and ').replace(/[|:/()[\],.]+/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(professional )?(summary|profile|objective|career summary|about me)$/.test(heading)) return 'summary';
  if (/^(technical |core |key |relevant )?(skills|skills and tools|skills and abilities|competencies|areas of expertise|tools and technologies|technologies|technical proficiencies)$/.test(heading)) return 'skills';
  if (/^(professional |work |employment |career |relevant )?(experience|history)$/.test(heading)) return 'experience';
  if (/^(education|academic background|academic history|educational background|education and training|degrees)$/.test(heading)) return 'education';
  if (/^(professional )?(certifications|certificates|licenses|licences|certifications and licenses|licenses and certifications|licenses and certificates|training and certifications)$/.test(heading)) return 'certifications';
  if (/^(selected |personal |academic |professional )?(projects|projects and selected work|selected work|project experience|portfolio)$/.test(heading)) return 'projects';
  if (/^(volunteer( experience)?|community involvement|community service|volunteering)$/.test(heading)) return 'volunteer';
  if (/^(awards|honors|honours|awards and honors|awards and achievements|recognition)$/.test(heading)) return 'awards';
  if (/^(additional )?languages$|^language skills$/.test(heading)) return 'languages';
  if (/^(professional links|links|websites|online profiles|social profiles)$/.test(heading)) return 'links';
  return null;
}

function readSectionHeading(line: string): { section: ResumeSection; remainder: string } | null {
  const trimmed = line.trim();
  const inline = /^([^:]{2,60}):\s*(.*)$/.exec(trimmed);
  if (inline) {
    const section = classifySection(inline[1] ?? '');
    if (section) return { section, remainder: (inline[2] ?? '').trim() };
  }
  const section = classifySection(trimmed.replace(/[:|]+$/, ''));
  return section ? { section, remainder: '' } : null;
}

function normalizeSkillItems(lines: string[]): string {
  const values = lines.flatMap((line) => line.replace(/^[•●▪◦*-]\s*/, '').split(/\s*[;,|]\s*/))
    .map((value) => value.trim().replace(/^[-•●▪◦]\s*/, ''))
    .filter((value) => value.length > 1 && value.length <= 80);
  return [...new Set(values)].slice(0, 80).join('\n').slice(0, 5000);
}

function extractFields(text: string): ExtractedResumeProfile {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const sections: Record<ResumeSection, string[]> = {
    summary: [], skills: [], experience: [], education: [], certifications: [],
    projects: [], volunteer: [], awards: [], languages: [], links: []
  };
  let active: ResumeSection | null = null;
  for (const line of lines) {
    const heading = readSectionHeading(line);
    if (heading) {
      active = heading.section;
      if (heading.remainder) sections[active].push(heading.remainder);
      continue;
    }
    if (active) sections[active].push(line);
  }
  const firstLines = lines.slice(0, 10);
  const fullName = firstLines.find((line) => line.length >= 2 && line.length <= 90 && !line.includes('@') &&
    !/https?:\/\//i.test(line) && !/^\+?[\d().\s-]{8,}$/.test(line) &&
    !/^(resume|curriculum vitae|professional profile)$/i.test(line) && !/^[-•|:]/.test(line)) ?? '';
  const email = text.match(/[a-z0-9.!#$%&'*+/=?^_{}|~-]{1,64}@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/i)?.[0] ?? '';
  const phone = text.match(/(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/)?.[0] ?? '';
  const location = lines.find((line) => line.length <= 100 && /^[\p{L}][\p{L} .'-]{1,55},\s*[A-Z]{2}(?:\s+\d{5}(?:-\d{4})?)?$/u.test(line)) ?? '';
  const urls = [...new Set((text.match(/(?:https?:\/\/|www\.)[^\s<>()]+/gi) ?? [])
    .map((value) => value.replace(/[),.;]+$/g, ''))
    .flatMap((value) => {
      try {
        const url = new URL(/^https?:\/\//i.test(value) ? value : 'https://' + value);
        return url.protocol === 'http:' || url.protocol === 'https:' ? [url.toString()] : [];
      } catch { return []; }
    }))];
  const linkedinUrl = urls.find((value) => new URL(value).hostname.toLowerCase().includes('linkedin.com')) ?? '';
  const githubUrl = urls.find((value) => new URL(value).hostname.toLowerCase().includes('github.com')) ?? '';
  const portfolioUrl = urls.find((value) => value !== linkedinUrl && value !== githubUrl) ?? '';
  const primaryUrls = new Set([linkedinUrl, githubUrl, portfolioUrl].filter(Boolean));
  const otherLinks = urls.filter((value) => !primaryUrls.has(value)).map((value) => {
    const sourceLine = lines.find((line) => line.includes(value)) ?? '';
    const label = sourceLine.replace(value, '').replace(/[\s:—|-]+$/g, '').trim() || 'Link';
    return label + ' — ' + value;
  }).join('\n');
  return {
    fullName: fullName.replace(/^[•●▪◦*-]\s*/, ''), email, phone, location,
    summary: sections.summary.join('\n').slice(0, 5000),
    skills: normalizeSkillItems(sections.skills),
    experience: sections.experience.join('\n').slice(0, 12000),
    education: sections.education.join('\n').slice(0, 8000),
    certifications: sections.certifications.join('\n').slice(0, 8000),
    projects: sections.projects.join('\n').slice(0, 12000),
    volunteerExperience: sections.volunteer.join('\n').slice(0, 8000),
    awards: sections.awards.join('\n').slice(0, 5000),
    languages: sections.languages.join('\n').slice(0, 3000),
    linkedinUrl, githubUrl, portfolioUrl, otherLinks
  };
}
export async function extractResumeText(contentType: string, bytes: Buffer): Promise<ResumeTextExtraction> {
  let text: string;
  let format: 'PDF' | 'DOCX';
  let pageCount: number | null = null;
  if (contentType === 'application/pdf') {
    format = 'PDF';
    try {
      const result = await extractPdfText(bytes);
      text = result.text;
      pageCount = result.pageCount;
    } catch (error) {
      if (error instanceof ResumeParsingError) throw error;
      throw new ResumeParsingError('PDF parsing failed. The file may be encrypted, damaged, or unsupported.', 422);
    }
  } else if (contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    format = 'DOCX';
    text = extractDocxText(bytes);
  } else {
    throw new ResumeParsingError('Only stored PDF and DOCX resumes can be parsed.', 415);
  }
  if (text.length < 20) {
    throw new ResumeParsingError('No selectable text was found. Scanned or image-only resumes need OCR and cannot be parsed in this step.', 422);
  }
  return { profile: extractFields(text), format, pageCount, characterCount: text.length };
}
