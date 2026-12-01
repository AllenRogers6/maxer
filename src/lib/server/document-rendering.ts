import { deflateRawSync, deflateSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TailoredResumeContent } from './resume-tailorings.js';
import type { CoverLetterContent } from './cover-letters.js';
import { RESUME_DESIGN_ICON_GLYPHS } from '#lib/ui/icons.js';

export type DocumentBlock =
  | { type: 'title'; text: string }
  | { type: 'subtitle'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'role'; text: string }
  | { type: 'date'; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'link'; text: string; url: string };

const MAX_DOCUMENT_CHARACTERS = 60000;
const LETTER_WIDTH = 612;
const LETTER_HEIGHT = 792;
export type ResumeTemplate = 'ats' | 'modern' | 'compact' | 'executive' | 'sidebar' | 'minimal' | 'serif' | 'bold' | 'timeline' | 'custom' | 'academic' | 'research' | 'faculty' | 'international' | 'scholar' | 'comprehensive' | 'cv-custom';

export const RESUME_TEMPLATES: ReadonlyArray<{ id: ResumeTemplate; label: string; description: string }> = [
  { id: 'ats', label: 'ATS Classic', description: 'Clean single-column layout optimized for applicant tracking.' },
  { id: 'modern', label: 'Modern Teal', description: 'Contemporary spacing with a restrained teal accent rail.' },
  { id: 'compact', label: 'Compact', description: 'Dense, space-efficient typography for longer work histories.' },
  { id: 'executive', label: 'Executive', description: 'Formal navy banner, centered header, and generous spacing.' },
  { id: 'sidebar', label: 'Sidebar', description: 'Indigo page rail with an inset content column.' },
  { id: 'minimal', label: 'Minimal', description: 'Monochrome, spacious layout with understated headings.' },
  { id: 'serif', label: 'Classic Serif', description: 'Traditional centered presentation with formal rules.' },
  { id: 'bold', label: 'Bold Impact', description: 'Strong color banner and high-contrast section bands.' },
  { id: 'timeline', label: 'Timeline', description: 'Chronological visual guide with a continuous section rail.' },
  { id: 'custom', label: 'Custom canvas', description: 'A user-built design with independent page and section styling.' }
];

export const CV_TEMPLATES: ReadonlyArray<{ id: ResumeTemplate; label: string; description: string }> = [
  { id: 'academic', label: 'Academic Traditional', description: 'Scholarly serif masthead with formal hierarchy and publication-ready section rules.' },
  { id: 'research', label: 'Research Portfolio', description: 'Spacious research-led design for publications, methods, projects, and funding.' },
  { id: 'faculty', label: 'Faculty Dossier', description: 'Formal faculty presentation for appointments, teaching, research, and institutional service.' },
  { id: 'international', label: 'International Academic', description: 'Conventional A4 academic CV with clear structure and restrained typography.' },
  { id: 'scholar', label: 'Contemporary Scholar', description: 'Modern academic design with subtle color and clear scholarly sections.' },
  { id: 'comprehensive', label: 'Comprehensive CV', description: 'Readable long-form layout for extensive appointments, publications, and service.' },
  { id: 'cv-custom', label: 'Academic Custom Canvas', description: 'A distinct scholarly canvas with user-controlled page and section styling.' }
];

export interface ResumeSectionConfig {
  id: string;
  title: string;
  visible: boolean;
  content?: string;
}

export interface ResumeDesignOptions {
  accentColor?: string;
  titleColor?: string;
  bodyColor?: string;
  bodySize?: number;
  titleSize?: number;
  subtitleSize?: number;
  headingSize?: number;
  margin?: number;
  spacing?: 'compact' | 'normal' | 'relaxed';
  lineSpacing?: number;
  paragraphSpacing?: number;
  pageSize?: 'letter' | 'a4';
  headerStyle?: 'plain' | 'rule' | 'banner';
  headingCase?: 'uppercase' | 'title';
  titleAlignment?: 'left' | 'center';
  headingAlignment?: 'left' | 'center' | 'right';
  dateAlignment?: 'left' | 'center' | 'right';
  bulletStyle?: 'disc' | 'square' | 'dash' | 'arrow' | 'numbered';
  bulletIndent?: number;
  sectionSpacing?: number;
  headingRule?: boolean;
  showPageNumbers?: boolean;
  sectionIcons?: Record<string, string>;
  contactIcons?: Partial<Record<'location' | 'email' | 'phone', string | undefined>>;
  pageBackgroundColor?: string;
  pagePattern?: 'none' | 'dots' | 'grid' | 'diagonal' | 'crosshatch' | 'waves';
  patternColor?: string;
  pageFrame?: 'none' | 'thin' | 'double' | 'corners';
  frameColor?: string;
  frameWidth?: number;
  structure?: 'single' | 'left-rail' | 'right-rail' | 'top-band';
  sectionStyle?: 'plain' | 'underline' | 'filled' | 'outlined' | 'left-accent' | 'numbered';
  sectionBackgroundColor?: string;
}

type TemplateStyle = {
  margin: number; titleSize: number; subtitleSize: number; headingSize: number; bodySize: number;
  titleColor: string; accentColor: string; bodyColor: string;
  titleHex: string; accentHex: string; bodyHex: string;
  headingBefore: number; paragraphAfter: number; bulletAfter: number; lineSpacing: number;
  pageWidth: number; pageHeight: number; pageSize: 'letter' | 'a4';
  headerStyle: 'plain' | 'rule' | 'banner'; headingCase: 'uppercase' | 'title'; showPageNumbers: boolean;
  titleAlignment: 'left' | 'center'; headingAlignment: 'left' | 'center' | 'right';
  dateAlignment: 'left' | 'center' | 'right'; bulletStyle: 'disc' | 'square' | 'dash' | 'arrow' | 'numbered';
  bulletIndent: number; subtitleRule: boolean; headingRule: boolean;
  layout: 'ats' | 'modern' | 'compact' | 'executive' | 'sidebar' | 'minimal' | 'serif' | 'bold' | 'timeline' | 'academic' | 'research' | 'faculty' | 'international' | 'scholar' | 'comprehensive' | 'cv-custom';
  pageBackgroundHex: string; pattern: 'none' | 'dots' | 'grid' | 'diagonal' | 'crosshatch' | 'waves';
  patternHex: string; frame: 'none' | 'thin' | 'double' | 'corners'; frameHex: string; frameWidth: number;
  structure: 'single' | 'left-rail' | 'right-rail' | 'top-band';
  sectionStyle: 'plain' | 'underline' | 'filled' | 'outlined' | 'left-accent' | 'numbered';
  sectionBackgroundHex: string;
};

type TemplatePreset = Omit<TemplateStyle,
  | 'pageBackgroundHex' | 'pattern' | 'patternHex' | 'frame' | 'frameHex' | 'frameWidth'
  | 'structure' | 'sectionStyle' | 'sectionBackgroundHex'
  | 'headingAlignment' | 'dateAlignment' | 'bulletStyle' | 'bulletIndent'>;

const TEMPLATE_STYLES: Record<ResumeTemplate, TemplatePreset> = {
  ats: { margin: 52, titleSize: 22, subtitleSize: 9, headingSize: 10, bodySize: 9.2, titleColor: '0.08 0.10 0.13', accentColor: '0.16 0.25 0.37', bodyColor: '0.10 0.12 0.15', titleHex: '141A22', accentHex: '29405E', bodyHex: '191F26', headingBefore: 5, paragraphAfter: 3, bulletAfter: 2, lineSpacing: 1.38, headerStyle: 'plain', headingCase: 'uppercase', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'ats' },
  modern: { margin: 50, titleSize: 24, subtitleSize: 9, headingSize: 10.5, bodySize: 9.4, titleColor: '0.08 0.16 0.19', accentColor: '0.04 0.38 0.39', bodyColor: '0.12 0.16 0.17', titleHex: '14292F', accentHex: '0A6164', bodyHex: '1F292B', headingBefore: 8, paragraphAfter: 5, bulletAfter: 3, lineSpacing: 1.42, headerStyle: 'rule', headingCase: 'uppercase', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'modern' },
  compact: { margin: 42, titleSize: 20, subtitleSize: 8.5, headingSize: 9.5, bodySize: 8.6, titleColor: '0.09 0.14 0.22', accentColor: '0.17 0.31 0.51', bodyColor: '0.12 0.15 0.19', titleHex: '17243A', accentHex: '2B4F82', bodyHex: '1F2730', headingBefore: 5, paragraphAfter: 2, bulletAfter: 1, lineSpacing: 1.34, headerStyle: 'plain', headingCase: 'uppercase', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'compact' },
  executive: { margin: 58, titleSize: 26, subtitleSize: 9, headingSize: 11, bodySize: 9.5, titleColor: '0.10 0.16 0.25', accentColor: '0.25 0.32 0.43', bodyColor: '0.12 0.15 0.19', titleHex: '1A2940', accentHex: '40516D', bodyHex: '202832', headingBefore: 10, paragraphAfter: 6, bulletAfter: 4, lineSpacing: 1.48, headerStyle: 'banner', headingCase: 'uppercase', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'center', subtitleRule: false, headingRule: true, showPageNumbers: true, layout: 'executive' },
  sidebar: { margin: 48, titleSize: 23, subtitleSize: 8.8, headingSize: 10.2, bodySize: 9.1, titleColor: '0.12 0.17 0.32', accentColor: '0.24 0.28 0.58', bodyColor: '0.13 0.16 0.22', titleHex: '1F2B52', accentHex: '3D4794', bodyHex: '222938', headingBefore: 8, paragraphAfter: 4, bulletAfter: 2.5, lineSpacing: 1.4, headerStyle: 'rule', headingCase: 'uppercase', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'sidebar' },
  minimal: { margin: 62, titleSize: 23, subtitleSize: 8.5, headingSize: 9.8, bodySize: 9.2, titleColor: '0.12 0.13 0.15', accentColor: '0.34 0.37 0.40', bodyColor: '0.18 0.19 0.20', titleHex: '202124', accentHex: '575D63', bodyHex: '2E3033', headingBefore: 11, paragraphAfter: 6, bulletAfter: 3, lineSpacing: 1.52, headerStyle: 'plain', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: false, layout: 'minimal' },
  serif: { margin: 56, titleSize: 25, subtitleSize: 9, headingSize: 10.5, bodySize: 9.4, titleColor: '0.22 0.16 0.17', accentColor: '0.43 0.22 0.27', bodyColor: '0.18 0.16 0.16', titleHex: '38292B', accentHex: '6E3844', bodyHex: '2E2829', headingBefore: 10, paragraphAfter: 5, bulletAfter: 3, lineSpacing: 1.46, headerStyle: 'plain', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'center', subtitleRule: true, headingRule: true, showPageNumbers: true, layout: 'serif' },
  bold: { margin: 50, titleSize: 25, subtitleSize: 9, headingSize: 10.5, bodySize: 9.3, titleColor: '0.12 0.10 0.22', accentColor: '0.35 0.16 0.61', bodyColor: '0.13 0.13 0.18', titleHex: '1F1938', accentHex: '59299C', bodyHex: '22202C', headingBefore: 9, paragraphAfter: 4.5, bulletAfter: 3, lineSpacing: 1.4, headerStyle: 'banner', headingCase: 'uppercase', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'bold' },
  timeline: { margin: 50, titleSize: 24, subtitleSize: 9, headingSize: 10.2, bodySize: 9.1, titleColor: '0.08 0.23 0.18', accentColor: '0.09 0.39 0.29', bodyColor: '0.12 0.18 0.16', titleHex: '153B2F', accentHex: '17644A', bodyHex: '202E28', headingBefore: 9, paragraphAfter: 4.5, bulletAfter: 2.5, lineSpacing: 1.4, headerStyle: 'rule', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'timeline' },
  custom: { margin: 48, titleSize: 27, subtitleSize: 9.2, headingSize: 11, bodySize: 9.4, titleColor: '0.10 0.12 0.20', accentColor: '0.25 0.28 0.65', bodyColor: '0.13 0.15 0.19', titleHex: '191F33', accentHex: '4047A8', bodyHex: '212630', headingBefore: 9, paragraphAfter: 5, bulletAfter: 3, lineSpacing: 1.42, headerStyle: 'plain', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'ats' },
  academic: { margin: 58, titleSize: 25, subtitleSize: 8.8, headingSize: 10.8, bodySize: 9.6, titleColor: '0.16 0.13 0.12', accentColor: '0.42 0.29 0.24', bodyColor: '0.19 0.17 0.15', titleHex: '29211F', accentHex: '6B4A3E', bodyHex: '302B28', headingBefore: 12, paragraphAfter: 5.5, bulletAfter: 3, lineSpacing: 1.5, headerStyle: 'plain', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'center', subtitleRule: true, headingRule: true, showPageNumbers: true, layout: 'academic' },
  research: { margin: 62, titleSize: 24, subtitleSize: 8.8, headingSize: 10.5, bodySize: 9.7, titleColor: '0.12 0.17 0.21', accentColor: '0.23 0.34 0.41', bodyColor: '0.19 0.22 0.25', titleHex: '1E2C36', accentHex: '3A5668', bodyHex: '303840', headingBefore: 14, paragraphAfter: 6.5, bulletAfter: 3, lineSpacing: 1.55, headerStyle: 'rule', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: true, showPageNumbers: true, layout: 'research' },
  faculty: { margin: 60, titleSize: 26, subtitleSize: 9, headingSize: 11.2, bodySize: 9.8, titleColor: '0.13 0.20 0.27', accentColor: '0.19 0.29 0.40', bodyColor: '0.17 0.21 0.25', titleHex: '203246', accentHex: '314B65', bodyHex: '2B3540', headingBefore: 13, paragraphAfter: 6, bulletAfter: 4, lineSpacing: 1.5, headerStyle: 'banner', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'center', subtitleRule: false, headingRule: false, showPageNumbers: true, layout: 'faculty' },
  international: { margin: 54, titleSize: 23, subtitleSize: 8.6, headingSize: 10.5, bodySize: 9.5, titleColor: '0.12 0.18 0.24', accentColor: '0.29 0.38 0.46', bodyColor: '0.19 0.22 0.26', titleHex: '1E2D3C', accentHex: '4B6175', bodyHex: '303943', headingBefore: 11, paragraphAfter: 5, bulletAfter: 3, lineSpacing: 1.46, headerStyle: 'rule', headingCase: 'title', pageWidth: 595.28, pageHeight: 841.89, pageSize: 'a4', titleAlignment: 'left', subtitleRule: false, headingRule: true, showPageNumbers: true, layout: 'international' },
  scholar: { margin: 54, titleSize: 25, subtitleSize: 9, headingSize: 10.8, bodySize: 9.6, titleColor: '0.09 0.22 0.21', accentColor: '0.19 0.37 0.36', bodyColor: '0.16 0.23 0.22', titleHex: '173936', accentHex: '315F5B', bodyHex: '293A38', headingBefore: 12, paragraphAfter: 5.5, bulletAfter: 3, lineSpacing: 1.5, headerStyle: 'rule', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: true, showPageNumbers: true, layout: 'scholar' },
  comprehensive: { margin: 48, titleSize: 23, subtitleSize: 8.5, headingSize: 10.2, bodySize: 9.25, titleColor: '0.13 0.17 0.23', accentColor: '0.27 0.34 0.42', bodyColor: '0.19 0.22 0.26', titleHex: '202C3A', accentHex: '44566C', bodyHex: '303943', headingBefore: 9, paragraphAfter: 3.5, bulletAfter: 2, lineSpacing: 1.4, headerStyle: 'plain', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'left', subtitleRule: false, headingRule: true, showPageNumbers: true, layout: 'comprehensive' },
  'cv-custom': { margin: 52, titleSize: 27, subtitleSize: 9, headingSize: 11, bodySize: 9.6, titleColor: '0.12 0.19 0.23', accentColor: '0.33 0.42 0.47', bodyColor: '0.18 0.23 0.25', titleHex: '1E313A', accentHex: '536B77', bodyHex: '2E3A40', headingBefore: 12, paragraphAfter: 5.5, bulletAfter: 3, lineSpacing: 1.5, headerStyle: 'plain', headingCase: 'title', pageWidth: LETTER_WIDTH, pageHeight: LETTER_HEIGHT, pageSize: 'letter', titleAlignment: 'center', subtitleRule: false, headingRule: true, showPageNumbers: true, layout: 'cv-custom' }
};

function colorStyle(value: string | undefined, fallbackHex: string, fallbackRgb: string): { hex: string; rgb: string } {
  const candidate = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
  const hex = candidate ? candidate.slice(1).toUpperCase() : fallbackHex;
  const channels = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  return {
    hex,
    rgb: candidate ? channels.map((channel) => channel.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')).join(' ') : fallbackRgb
  };
}

function clampDesignNumber(value: number | undefined, minimum: number, maximum: number, fallback: number): number {
  return value !== undefined && Number.isFinite(value)
    ? Math.max(minimum, Math.min(maximum, value))
    : fallback;
}

function getTemplateStyle(template: ResumeTemplate = 'modern', design?: ResumeDesignOptions): TemplateStyle {
  const base = TEMPLATE_STYLES[template] ?? TEMPLATE_STYLES.modern;
  const accent = colorStyle(design?.accentColor, base.accentHex, base.accentColor);
  const title = colorStyle(design?.titleColor, base.titleHex, base.titleColor);
  const body = colorStyle(design?.bodyColor, base.bodyHex, base.bodyColor);
  const spacing = design?.spacing ?? 'normal';
  const spacingFactor = spacing === 'compact' ? 0.68 : spacing === 'relaxed' ? 1.45 : 1;
  const pageSize = design?.pageSize ?? base.pageSize;
  return {
    ...base,
    margin: clampDesignNumber(design?.margin, 32, 72, base.margin),
    bodySize: clampDesignNumber(design?.bodySize, 7.5, 12, base.bodySize),
    titleSize: clampDesignNumber(design?.titleSize, 18, 34, base.titleSize),
    subtitleSize: clampDesignNumber(design?.subtitleSize, 7, 13, base.subtitleSize),
    headingSize: clampDesignNumber(design?.headingSize, 9, 15, base.headingSize),
    headingBefore: clampDesignNumber(design?.sectionSpacing, 3, 24, base.headingBefore * spacingFactor),
    paragraphAfter: clampDesignNumber(design?.paragraphSpacing, 0, 12, base.paragraphAfter * spacingFactor),
    bulletAfter: base.bulletAfter * spacingFactor,
    lineSpacing: clampDesignNumber(design?.lineSpacing, 1.1, 1.9, spacing === 'compact' ? 1.28 : spacing === 'relaxed' ? 1.62 : base.lineSpacing),
    pageSize,
    pageWidth: pageSize === 'a4' ? 595.28 : LETTER_WIDTH,
    pageHeight: pageSize === 'a4' ? 841.89 : LETTER_HEIGHT,
    headerStyle: design?.headerStyle ?? base.headerStyle,
    headingCase: design?.headingCase ?? base.headingCase,
    showPageNumbers: typeof design?.showPageNumbers === 'boolean' ? design.showPageNumbers : base.showPageNumbers,
    titleAlignment: design?.titleAlignment === 'center' ? 'center' : design?.titleAlignment === 'left' ? 'left' : base.titleAlignment,
    headingAlignment: design?.headingAlignment ?? 'left',
    dateAlignment: design?.dateAlignment ?? 'right',
    bulletStyle: design?.bulletStyle ?? 'disc',
    bulletIndent: clampDesignNumber(design?.bulletIndent, 4, 32, 9),
    headingRule: typeof design?.headingRule === 'boolean' ? design.headingRule : base.headingRule,
    accentHex: accent.hex,
    accentColor: accent.rgb,
    titleHex: title.hex,
    titleColor: title.rgb,
    bodyHex: body.hex,
    bodyColor: body.rgb,
    pageBackgroundHex: colorStyle(design?.pageBackgroundColor, 'FFFFFF', '1 1 1').hex,
    pattern: design?.pagePattern ?? 'none',
    patternHex: colorStyle(design?.patternColor, 'E7ECF2', '0.906 0.925 0.949').hex,
    frame: design?.pageFrame ?? 'none',
    frameHex: colorStyle(design?.frameColor, 'C8D1DC', '0.784 0.82 0.863').hex,
    frameWidth: clampDesignNumber(design?.frameWidth, 0.5, 4, 1),
    structure: design?.structure ?? 'single',
    sectionStyle: design?.sectionStyle ?? (base.layout === 'comprehensive' ? 'numbered' : base.layout === 'bold' ? 'filled' : base.layout === 'timeline' ? 'left-accent' : base.headingRule ? 'underline' : 'plain'),
    sectionBackgroundHex: colorStyle(design?.sectionBackgroundColor, base.accentHex, base.accentColor).hex
  };
}
type TrueTypeFont = {
  bytes: Buffer;
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  bbox: [number, number, number, number];
  numGlyphs: number;
  numberOfHMetrics: number;
  cmap4: number | null;
  cmap12: number | null;
  glyphFor: (codePoint: number) => number;
  advanceWidth: (glyphId: number) => number;
};

type PdfFontEncoder = {
  font: TrueTypeFont;
  encode: (value: string) => string;
  measure: (value: string, size: number) => number;
  has: (codePoint: number) => boolean;
  hasGlyph: (codePoint: number) => boolean;
  widths: string;
  toUnicode: Buffer;
  cidToGid: Buffer;
};

export type PdfCjkLocale = 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant';

export function isPdfCjkLocale(value: string): value is PdfCjkLocale {
  return value === 'ja' || value === 'ko' || value === 'zh-Hans' || value === 'zh-Hant';
}
type CjkFontRegion = 'JP' | 'SC' | 'TC' | 'KR';
type PdfEmojiImage = { data: Buffer; alpha: Buffer; width: number; height: number; resourceName: string };
type PdfFontFamily = {
  regular: PdfFontEncoder;
  bold: PdfFontEncoder;
  cjk: Map<CjkFontRegion, PdfFontEncoder>;
  emoji?: PdfFontEncoder;
  emojiImages: Map<string, PdfEmojiImage>;
  locale?: CjkFontRegion;
  resourceNames: Map<PdfFontEncoder, string>;
};
type PdfFontRun = { text: string; font: PdfFontEncoder; invisible: boolean; image?: PdfEmojiImage };

const TRUE_TYPE_FONTS = new Map<string, TrueTypeFont>();
const GRAPHEME_SEGMENTER = new Intl.Segmenter('en', { granularity: 'grapheme' });

const GENERATED_FONT_DIRECTORIES = [
  join(process.cwd(), 'static', 'fonts', 'generated'),
  join(process.cwd(), 'build', 'client', 'fonts', 'generated'),
  join(process.cwd(), 'build', 'client', 'static', 'fonts', 'generated')
];

function generatedPdfAsset(name: string): Buffer {
  const path = GENERATED_FONT_DIRECTORIES.map((directory) => join(directory, name)).find(existsSync);
  if (!path) throw new Error('The generated PDF asset is missing: ' + name + '. Run npm run prepare:pdf-fonts and retry the export.');
  return readFileSync(path);
}

function fontAsset(name: string): Buffer {
  const binary = GENERATED_FONT_DIRECTORIES.map((directory) => join(directory, name + '.ttf')).find(existsSync);
  if (binary) return readFileSync(binary);
  const encodedDirectories = [
    join(process.cwd(), 'static', 'fonts'),
    join(process.cwd(), 'build', 'client', 'fonts'),
    join(process.cwd(), 'build', 'client', 'static', 'fonts')
  ];
  const encoded = encodedDirectories.map((directory) => join(directory, name + '.ttf.base64')).find(existsSync);
  if (!encoded) throw new Error('The PDF font asset is missing: ' + name + '. Run npm run prepare:pdf-fonts and retry the export.');
  return Buffer.from(readFileSync(encoded, 'utf8').trim(), 'base64');
}

function parseTrueTypeFont(name: string): TrueTypeFont {
  const cached = TRUE_TYPE_FONTS.get(name);
  if (cached) return cached;
  const bytes = fontAsset(name);
  if (bytes.length < 12) throw new Error('The bundled PDF font is invalid: ' + name + '.');
  const tableCount = bytes.readUInt16BE(4);
  const tables = new Map<string, { offset: number; length: number }>();
  for (let index = 0; index < tableCount; index += 1) {
    const offset = 12 + index * 16;
    const tag = bytes.toString('ascii', offset, offset + 4);
    const tableOffset = bytes.readUInt32BE(offset + 8);
    const length = bytes.readUInt32BE(offset + 12);
    if (tableOffset + length > bytes.length) throw new Error('The bundled PDF font has an invalid ' + tag + ' table.');
    tables.set(tag, { offset: tableOffset, length });
  }
  const table = (tag: string) => {
    const value = tables.get(tag);
    if (!value) throw new Error('The bundled PDF font is missing its ' + tag + ' table.');
    return value;
  };
  const head = table('head');
  const hhea = table('hhea');
  const maxp = table('maxp');
  const hmtx = table('hmtx');
  const cmap = table('cmap');
  const unitsPerEm = bytes.readUInt16BE(head.offset + 18);
  const ascent = bytes.readInt16BE(hhea.offset + 4);
  const descent = bytes.readInt16BE(hhea.offset + 6);
  const numberOfHMetrics = bytes.readUInt16BE(hhea.offset + 34);
  const numGlyphs = bytes.readUInt16BE(maxp.offset + 4);
  if (!unitsPerEm || !numberOfHMetrics || !numGlyphs || hmtx.length < numberOfHMetrics * 4) {
    throw new Error('The bundled PDF font has invalid horizontal metrics.');
  }
  const bbox: [number, number, number, number] = [
    bytes.readInt16BE(head.offset + 36), bytes.readInt16BE(head.offset + 38),
    bytes.readInt16BE(head.offset + 40), bytes.readInt16BE(head.offset + 42)
  ];
  const os2 = tables.get('OS/2');
  const capHeight = os2 && os2.length >= 90 && bytes.readUInt16BE(os2.offset) >= 2
    ? bytes.readInt16BE(os2.offset + 88)
    : ascent;
  let cmap4: number | null = null;
  let cmap12: number | null = null;
  const encodingCount = bytes.readUInt16BE(cmap.offset + 2);
  let best4 = -1;
  let best12 = -1;
  for (let index = 0; index < encodingCount; index += 1) {
    const record = cmap.offset + 4 + index * 8;
    const platform = bytes.readUInt16BE(record);
    const encoding = bytes.readUInt16BE(record + 2);
    const subtable = cmap.offset + bytes.readUInt32BE(record + 4);
    const format = bytes.readUInt16BE(subtable);
    const score = platform === 3 && encoding === 10 ? 8 : platform === 0 ? 6 : platform === 3 && encoding === 1 ? 4 : 0;
    if (format === 12 && score > best12) { best12 = score; cmap12 = subtable; }
    if (format === 4 && score > best4) { best4 = score; cmap4 = subtable; }
  }
  if (cmap4 === null && cmap12 === null) throw new Error('The bundled PDF font has no supported Unicode character map.');

  const glyphFromFormat12 = (codePoint: number): number => {
    if (cmap12 === null) return 0;
    const groups = bytes.readUInt32BE(cmap12 + 12);
    let low = 0;
    let high = groups - 1;
    while (low <= high) {
      const middle = (low + high) >>> 1;
      const group = cmap12 + 16 + middle * 12;
      const start = bytes.readUInt32BE(group);
      const end = bytes.readUInt32BE(group + 4);
      if (codePoint < start) high = middle - 1;
      else if (codePoint > end) low = middle + 1;
      else return bytes.readUInt32BE(group + 8) + codePoint - start;
    }
    return 0;
  };
  const glyphFromFormat4 = (codePoint: number): number => {
    if (cmap4 === null || codePoint > 0xffff) return 0;
    const segmentCount = bytes.readUInt16BE(cmap4 + 6) / 2;
    const endCodes = cmap4 + 14;
    const startCodes = endCodes + segmentCount * 2 + 2;
    const deltas = startCodes + segmentCount * 2;
    const rangeOffsets = deltas + segmentCount * 2;
    for (let index = 0; index < segmentCount; index += 1) {
      const end = bytes.readUInt16BE(endCodes + index * 2);
      if (codePoint > end) continue;
      const start = bytes.readUInt16BE(startCodes + index * 2);
      if (codePoint < start) return 0;
      const delta = bytes.readInt16BE(deltas + index * 2);
      const rangeAddress = rangeOffsets + index * 2;
      const range = bytes.readUInt16BE(rangeAddress);
      if (range === 0) return (codePoint + delta) & 0xffff;
      const glyphAddress = rangeAddress + range + (codePoint - start) * 2;
      if (glyphAddress + 2 > bytes.length) return 0;
      const glyph = bytes.readUInt16BE(glyphAddress);
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  };
  const font: TrueTypeFont = {
    bytes, unitsPerEm, ascent, descent, capHeight, bbox, numGlyphs,
    numberOfHMetrics, cmap4, cmap12,
    glyphFor: (codePoint) => {
      const glyph = glyphFromFormat12(codePoint) || glyphFromFormat4(codePoint);
      return glyph < numGlyphs ? glyph : 0;
    },
    advanceWidth: (glyphId) => bytes.readUInt16BE(hmtx.offset + Math.min(glyphId, numberOfHMetrics - 1) * 4)
  };
  TRUE_TYPE_FONTS.set(name, font);
  return font;
}

const COMPRESSED_PDF_FONT_ASSETS = new WeakMap<Buffer, Buffer>();

function compressedPdfFontAsset(font: TrueTypeFont): Buffer {
  const cached = COMPRESSED_PDF_FONT_ASSETS.get(font.bytes);
  if (cached) return cached;
  const compressed = deflateSync(font.bytes, { level: 6 });
  COMPRESSED_PDF_FONT_ASSETS.set(font.bytes, compressed);
  return compressed;
}

function requiredCodePoint(value: string): number {
  const codePoint = value.codePointAt(0);
  if (codePoint === undefined) throw new Error('Expected a non-empty Unicode character.');
  return codePoint;
}

function utf16Hex(codePoint: number): string {
  if (codePoint <= 0xffff) return codePoint.toString(16).padStart(4, '0').toUpperCase();
  const value = codePoint - 0x10000;
  return (0xd800 + (value >>> 10)).toString(16).padStart(4, '0').toUpperCase() +
    (0xdc00 + (value & 0x3ff)).toString(16).padStart(4, '0').toUpperCase();
}

function buildToUnicodeCMap(entries: Array<{ cid: number; unicode: string }>): Buffer {
  const groups: string[] = [];
  for (let offset = 0; offset < entries.length; offset += 100) {
    const chunk = entries.slice(offset, offset + 100);
    groups.push(chunk.length + ' beginbfchar\n' +
      chunk.map((entry) =>
        '<' + entry.cid.toString(16).padStart(4, '0').toUpperCase() + '> <' +
        Array.from(entry.unicode, (character) => utf16Hex(requiredCodePoint(character))).join('') + '>'
      ).join('\n') + '\nendbfchar');
  }
  return Buffer.from([
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Maxer-NotoSans-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...groups,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end'
  ].join('\n'), 'ascii');
}

function isInvisiblePdfFormat(codePoint: number): boolean {
  return codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f) ||
    codePoint === 0x200c || codePoint === 0x200d ||
    (codePoint >= 0xe0020 && codePoint <= 0xe007f) ||
    (codePoint >= 0xfe00 && codePoint <= 0xfe0f) ||
    (codePoint >= 0xe0100 && codePoint <= 0xe01ef);
}

function isCjkPdfCodePoint(codePoint: number): boolean {
  return (codePoint >= 0x2500 && codePoint <= 0x257f) ||
    (codePoint >= 0x2e80 && codePoint <= 0x2eff) ||
    (codePoint >= 0x2f00 && codePoint <= 0x2fdf) ||
    (codePoint >= 0x3000 && codePoint <= 0x303f) ||
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x3100 && codePoint <= 0x312f) ||
    (codePoint >= 0x3130 && codePoint <= 0x318f) ||
    (codePoint >= 0x31a0 && codePoint <= 0x31ff) ||
    (codePoint >= 0x3200 && codePoint <= 0x33ff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xa960 && codePoint <= 0xa97f) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0xfe30 && codePoint <= 0xfe4f) ||
    (codePoint >= 0xff00 && codePoint <= 0xffef) ||
    (codePoint >= 0x20000 && codePoint <= 0x323af);
}

function isEmojiPdfCodePoint(codePoint: number): boolean {
  return codePoint === 0x20e3 || codePoint === 0x00a9 || codePoint === 0x00ae ||
    codePoint === 0x203c || codePoint === 0x2049 || codePoint === 0x2122 ||
    (codePoint >= 0x2194 && codePoint <= 0x21ff) ||
    (codePoint >= 0x2300 && codePoint <= 0x23ff) ||
    (codePoint >= 0x2600 && codePoint <= 0x27ff) ||
    (codePoint >= 0x2b00 && codePoint <= 0x2bff) ||
    (codePoint >= 0x1f000 && codePoint <= 0x1faff) ||
    (codePoint >= 0x3297 && codePoint <= 0x3299);
}

function isEmojiPdfCluster(cluster: string): boolean {
  return Array.from(cluster).some((character) => {
    const point = requiredCodePoint(character);
    return isEmojiPdfCodePoint(point) || point === 0xfe0f;
  });
}

function createPdfFontEncoder(
  fontName: string,
  text: string,
  allowMissingGlyphs = false,
  unicodeSequences: string[] = []
): PdfFontEncoder {
  const font = parseTrueTypeFont(fontName);
  const codePoints = [...new Set(Array.from(text, (character) => requiredCodePoint(character)))].toSorted((a, b) => a - b);
  if (codePoints.length + unicodeSequences.length > 65535) {
    throw new Error('The document contains too many distinct characters for PDF font encoding.');
  }
  const cids = new Map<number, number>();
  const sequenceCids = new Map<string, number>();
  const entries: Array<{ cid: number; unicode: string; glyphId: number; width: number }> = [];
  let cid = 1;
  for (const codePoint of codePoints) {
    const glyphId = font.glyphFor(codePoint);
    if (!glyphId && !isInvisiblePdfFormat(codePoint) && !allowMissingGlyphs) continue;
    const width = glyphId ? Math.round(font.advanceWidth(glyphId) * 1000 / font.unitsPerEm) : 0;
    cids.set(codePoint, cid);
    entries.push({ cid, unicode: String.fromCodePoint(codePoint), glyphId, width });
    cid += 1;
  }
  for (const sequence of unicodeSequences) {
    if (!sequence || sequenceCids.has(sequence)) continue;
    sequenceCids.set(sequence, cid);
    entries.push({ cid, unicode: sequence, glyphId: 0, width: 0 });
    cid += 1;
  }
  const cidToGid = Buffer.alloc((entries.length + 1) * 2);
  for (const entry of entries) cidToGid.writeUInt16BE(entry.glyphId, entry.cid * 2);
  return {
    font,
    encode: (value) => {
      const sequenceCid = sequenceCids.get(value);
      if (sequenceCid) return sequenceCid.toString(16).padStart(4, '0').toUpperCase();
      return Array.from(value, (character) => {
        const value = cids.get(requiredCodePoint(character));
        if (value === undefined) throw new Error('The PDF font does not contain a character required by the document.');
        return value.toString(16).padStart(4, '0').toUpperCase();
      }).join('');
    },
    measure: (value, size) => Array.from(value).reduce((sum, character) => {
      const cid = cids.get(requiredCodePoint(character));
      const entry = cid === undefined ? undefined : entries[cid - 1];
      return sum + (entry?.width ?? 0) * size / 1000;
    }, 0),
    has: (codePoint) => cids.has(codePoint),
    hasGlyph: (codePoint) => font.glyphFor(codePoint) !== 0,
    widths: entries.map((entry) => entry.cid + ' [' + entry.width + ']').join(' '),
    toUnicode: buildToUnicodeCMap(entries),
    cidToGid
  };
}

function regionFromLocale(locale?: PdfCjkLocale): CjkFontRegion | undefined {
  if (locale === 'ja') return 'JP';
  if (locale === 'ko') return 'KR';
  if (locale === 'zh-Hant') return 'TC';
  if (locale === 'zh-Hans') return 'SC';
  return undefined;
}

function inferPdfCjkRegion(value: string, preferred?: CjkFontRegion): CjkFontRegion {
  if (preferred) return preferred;
  const points = Array.from(value, (character) => requiredCodePoint(character));
  const kana = points.filter((point) => point >= 0x3040 && point <= 0x30ff).length;
  const hangul = points.filter((point) =>
    (point >= 0x1100 && point <= 0x11ff) || (point >= 0x3130 && point <= 0x318f) ||
    (point >= 0xac00 && point <= 0xd7ff)
  ).length;
  if (kana && kana >= hangul) return 'JP';
  if (hangul) return 'KR';
  if (points.some((point) => point >= 0x3100 && point <= 0x312f)) return 'TC';
  const normalized = value.normalize('NFC');
  const traditional = Array.from(normalized).filter((character) => '這還為國裡發後學習體臺灣與專業業務應用軟體資訊網路聯繫職務經驗證書發展團隊專案關係處理'.includes(character)).length;
  const simplified = Array.from(normalized).filter((character) => '这还为国里发后学习体台湾与专业业务应用软件资讯网络联系职务经验证书发展团队项目关系处理'.includes(character)).length;
  return traditional > simplified ? 'TC' : 'SC';
}

function loadPdfEmojiImages(value: string): Map<string, PdfEmojiImage> {
  const candidates = [...new Set(Array.from(GRAPHEME_SEGMENTER.segment(value), (item) => item.segment))];
  if (!candidates.some(isEmojiPdfCluster)) return new Map();
  const manifest = JSON.parse(generatedPdfAsset('NotoEmojiColor.json').toString('utf8')) as {
    version: number;
    unicodeVersion: string;
    width: number;
    height: number;
    sequences: Record<string, { offset: number; length: number; alphaOffset: number; alphaLength: number }>;
  };
  const data = generatedPdfAsset('NotoEmojiColor.rgba.zlib');
  if (manifest.version !== 2 || manifest.unicodeVersion !== '18.0' ||
      manifest.width !== 128 || manifest.height !== 128 || !manifest.sequences) {
    throw new Error('The generated color emoji atlas is invalid or does not match Unicode Emoji 18.0.');
  }
  const images = new Map<string, PdfEmojiImage>();
  for (const cluster of candidates) {
    const entry = manifest.sequences[cluster];
    if (!entry) continue;
    if (!Number.isSafeInteger(entry.offset) || !Number.isSafeInteger(entry.length) ||
        !Number.isSafeInteger(entry.alphaOffset) || !Number.isSafeInteger(entry.alphaLength) ||
        entry.offset < 0 || entry.length <= 0 || entry.offset + entry.length > data.length ||
        entry.alphaOffset < 0 || entry.alphaLength <= 0 || entry.alphaOffset + entry.alphaLength > data.length ||
        (entry.offset < entry.alphaOffset + entry.alphaLength && entry.alphaOffset < entry.offset + entry.length)) {
      throw new Error('The generated color emoji atlas contains an invalid image range.');
    }
    images.set(cluster, {
      data: data.subarray(entry.offset, entry.offset + entry.length),
      alpha: data.subarray(entry.alphaOffset, entry.alphaOffset + entry.alphaLength),
      width: manifest.width,
      height: manifest.height,
      resourceName: 'Im' + (images.size + 1)
    });
  }
  return images;
}

function createPdfFontFamily(text: string, requestedLocale?: PdfCjkLocale): PdfFontFamily {
  const regular = createPdfFontEncoder('NotoSans-Regular', text);
  const bold = createPdfFontEncoder('NotoSans-Bold', text);
  const points = Array.from(text, (character) => requiredCodePoint(character));
  const hasCjk = points.some(isCjkPdfCodePoint);
  const hasEmoji = Array.from(GRAPHEME_SEGMENTER.segment(text), (item) => item.segment).some(isEmojiPdfCluster);
  const preferredRegion = regionFromLocale(requestedLocale);
  const regions = new Set<CjkFontRegion>();
  if (hasCjk && preferredRegion) regions.add(preferredRegion);
  else if (hasCjk) {
    for (const line of text.split(/\s+/)) {
      if (Array.from(line).some((character) => isCjkPdfCodePoint(requiredCodePoint(character)))) {
        regions.add(inferPdfCjkRegion(line));
      }
    }
    if (!regions.size) regions.add('SC');
  }
  const cjk = new Map<CjkFontRegion, PdfFontEncoder>();
  const resourceNames = new Map<PdfFontEncoder, string>([[regular, 'F1'], [bold, 'F2']]);
  const assets: Record<CjkFontRegion, [string, string]> = {
    JP: ['NotoSansCJK-Regular', 'F3'],
    SC: ['NotoSansCJKSC-Regular', 'F4'],
    TC: ['NotoSansCJKTC-Regular', 'F5'],
    KR: ['NotoSansCJKKR-Regular', 'F6']
  };
  for (const region of regions) {
    const [asset, resource] = assets[region];
    const encoder = createPdfFontEncoder(asset, text);
    cjk.set(region, encoder);
    resourceNames.set(encoder, resource);
  }
  const emojiImages = loadPdfEmojiImages(text);
  const emojiCharacters = new Set(Array.from(text).filter((character) => {
    const point = requiredCodePoint(character);
    return isEmojiPdfCodePoint(point) || isInvisiblePdfFormat(point);
  }));
  for (const cluster of emojiImages.keys()) {
    for (const character of Array.from(cluster)) emojiCharacters.add(character);
  }
  const emoji = hasEmoji
    ? createPdfFontEncoder('NotoEmoji-Regular', [...emojiCharacters].join(''), true, [...emojiImages.keys()])
    : undefined;
  if (emoji) resourceNames.set(emoji, 'F7');
  const colorEmojiCodePoints = new Set(
    [...emojiImages.keys()].flatMap((cluster) => Array.from(cluster, (character) => requiredCodePoint(character)))
  );
  const family: PdfFontFamily = {
    regular, bold, cjk, emojiImages, resourceNames,
    ...(preferredRegion ? { locale: preferredRegion } : {}),
    ...(emoji ? { emoji } : {})
  };
  for (const codePoint of new Set(points)) {
    if (isInvisiblePdfFormat(codePoint)) continue;
    if (regular.has(codePoint) || bold.has(codePoint) ||
        [...cjk.values()].some((font) => font.has(codePoint)) ||
        emoji?.hasGlyph(codePoint) || colorEmojiCodePoints.has(codePoint)) continue;
    throw new Error('The embedded PDF fonts cannot represent: ' + String.fromCodePoint(codePoint) +
      '. Export as DOCX or TXT to preserve this character.');
  }
  return family;
}

function pdfFontRuns(value: string, fonts: PdfFontFamily, bold: boolean): PdfFontRun[] {
  const runs: PdfFontRun[] = [];
  const append = (text: string, font: PdfFontEncoder, invisible: boolean, image?: PdfEmojiImage) => {
    const previous = runs[runs.length - 1];
    if (!image && previous && !previous.image && previous.font === font && previous.invisible === invisible) {
      previous.text += text;
    } else {
      runs.push({ text, font, invisible, ...(image ? { image } : {}) });
    }
  };
  for (const segment of value.split(/(\s+)/)) {
    const locale = fonts.locale ?? inferPdfCjkRegion(segment);
    for (const item of GRAPHEME_SEGMENTER.segment(segment)) {
      const cluster = item.segment;
      const image = fonts.emojiImages.get(cluster);
      if (image && fonts.emoji) {
        append(cluster, fonts.emoji, true, image);
        continue;
      }
      for (const character of Array.from(cluster)) {
        const codePoint = requiredCodePoint(character);
        if (isInvisiblePdfFormat(codePoint)) {
          append(character, fonts.regular, true);
          continue;
        }
        const primary = bold ? fonts.bold : fonts.regular;
        const latinFallback = bold ? fonts.regular : fonts.bold;
        const cjkFont = fonts.cjk.get(locale) ?? [...fonts.cjk.values()].find((font) => font.has(codePoint));
        if (primary.has(codePoint)) append(character, primary, false);
        else if (latinFallback.has(codePoint)) append(character, latinFallback, false);
        else if (fonts.emoji?.hasGlyph(codePoint)) append(character, fonts.emoji, false);
        else if (cjkFont?.has(codePoint)) append(character, cjkFont, false);
        else throw new Error('The embedded PDF fonts cannot represent: ' + character + '.');
      }
    }
  }
  return runs;
}

function measurePdfText(value: string, fontSize: number, fonts: PdfFontFamily, bold: boolean): number {
  return pdfFontRuns(value, fonts, bold).reduce((sum, run) =>
    sum + (run.image ? fontSize : run.font.measure(run.text, fontSize)), 0
  );
}

function pdfUnicodeString(value: string): string {
  const encoded = Buffer.from('\uFEFF' + value, 'utf16le');
  for (let index = 0; index < encoded.length; index += 2) {
    const first = encoded[index];
    const second = encoded[index + 1];
    if (first === undefined || second === undefined) continue;
    encoded[index] = second;
    encoded[index + 1] = first;
  }
  return '<' + encoded.toString('hex').toUpperCase() + '>';
}

function pdfStream(dictionary: string, stream: Buffer): Buffer {
  return Buffer.concat([Buffer.from(dictionary + '\nstream\n', 'ascii'), stream, Buffer.from('\nendstream', 'ascii')]);
}

function pdfFontObjects(fonts: PdfFontFamily): { objects: Buffer[]; resources: string } {
  const objects: Buffer[] = [];
  const add = (value: string | Buffer) => objects.push(Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1'));
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [] /Count 0 >>');
  const entries: Array<{ resource: string; name: string; font: PdfFontEncoder }> = [
    { resource: 'F1', name: 'NotoSans-Regular', font: fonts.regular },
    { resource: 'F2', name: 'NotoSans-Bold', font: fonts.bold }
  ];
  const cjkNames: Record<CjkFontRegion, string> = {
    JP: 'NotoSansCJKJP-Regular',
    SC: 'NotoSansCJKSC-Regular',
    TC: 'NotoSansCJKTC-Regular',
    KR: 'NotoSansCJKKR-Regular'
  };
  for (const [region, font] of fonts.cjk) {
    const resource = fonts.resourceNames.get(font);
    if (!resource) throw new Error('The configured CJK font resource is missing.');
    entries.push({ resource, name: cjkNames[region], font });
  }
  if (fonts.emoji) entries.push({ resource: 'F7', name: 'NotoEmoji-Regular', font: fonts.emoji });
  const fontReferences: string[] = [];
  for (const entry of entries) {
    const type0Id = objects.length + 1;
    const cidFontId = type0Id + 1;
    const descriptorId = type0Id + 2;
    const fontFileId = type0Id + 3;
    const unicodeId = type0Id + 4;
    const cidMapId = type0Id + 5;
    const font = entry.font.font;
    const box = font.bbox.map((value) => Math.round(value * 1000 / font.unitsPerEm)).join(' ');
    const descriptor = '<< /Type /FontDescriptor /FontName /' + entry.name +
      ' /Flags 32 /FontBBox [' + box + '] /ItalicAngle 0 /Ascent ' + Math.round(font.ascent * 1000 / font.unitsPerEm) +
      ' /Descent ' + Math.round(font.descent * 1000 / font.unitsPerEm) +
      ' /CapHeight ' + Math.round(font.capHeight * 1000 / font.unitsPerEm) +
      ' /StemV 80 /FontFile2 ' + fontFileId + ' 0 R >>';
    const cidFont = '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /' + entry.name +
      ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
      ' /FontDescriptor ' + descriptorId + ' 0 R /DW 1000 /W [' + entry.font.widths +
      '] /CIDToGIDMap ' + cidMapId + ' 0 R >>';
    const compressedFont = compressedPdfFontAsset(font);
    const compressedMap = deflateSync(entry.font.cidToGid, { level: 9 });
    add('<< /Type /Font /Subtype /Type0 /BaseFont /' + entry.name +
      ' /Encoding /Identity-H /DescendantFonts [' + cidFontId + ' 0 R] /ToUnicode ' + unicodeId + ' 0 R >>');
    add(cidFont);
    add(descriptor);
    add(pdfStream('<< /Length ' + compressedFont.length + ' /Length1 ' + font.bytes.length + ' /Filter /FlateDecode >>', compressedFont));
    add(pdfStream('<< /Length ' + entry.font.toUnicode.length + ' >>', entry.font.toUnicode));
    add(pdfStream('<< /Length ' + compressedMap.length + ' /Filter /FlateDecode >>', compressedMap));
    fonts.resourceNames.set(entry.font, entry.resource);
    fontReferences.push('/' + entry.resource + ' ' + type0Id + ' 0 R');
  }
  const imageReferences: string[] = [];
  for (const image of fonts.emojiImages.values()) {
    const alphaId = objects.length + 1;
    add(pdfStream('<< /Type /XObject /Subtype /Image /Width ' + image.width + ' /Height ' + image.height +
      ' /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ' + image.alpha.length + ' >>', image.alpha));
    const imageId = objects.length + 1;
    add(pdfStream('<< /Type /XObject /Subtype /Image /Width ' + image.width + ' /Height ' + image.height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ' + alphaId + ' 0 R /Filter /FlateDecode /Length ' +
      image.data.length + ' >>', image.data));
    imageReferences.push('/' + image.resourceName + ' ' + imageId + ' 0 R');
  }
  const resources = '/Font << ' + fontReferences.join(' ') + ' >>' +
    (imageReferences.length ? ' /XObject << ' + imageReferences.join(' ') + ' >>' : '');
  return { objects, resources };
}

const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85,
  0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a,
  0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92,
  0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97,
  0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c,
  0x017e: 0x9e, 0x0178: 0x9f
};

function cleanText(value: string): string {
  // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
  return value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, MAX_DOCUMENT_CHARACTERS);
}

function splitLines(value: string): string[] {
  return cleanText(value).split('\n').map((line) => line.trim()).filter(Boolean);
}

function safeDocumentLink(value: string): string | null {
  const candidate = value.trim();
  // oxlint-disable-next-line eslint/no-control-regex -- intentional control-character sanitization
  if (!candidate || /[\u0000-\u001f\u007f]/.test(candidate)) return null;
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(candidate)) return candidate;
  if (/^tel:\+?[0-9(). -]{7,}$/i.test(candidate)) return candidate.replace(/[(). -]/g, '');
  try {
    const url = new URL(candidate);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function appendLink(blocks: DocumentBlock[], label: string, value: string, url = value, icon = ''): void {
  const safeUrl = safeDocumentLink(url);
  if (safeUrl) blocks.push({ type: 'link', text: (icon ? icon + '  ' : '') + (label ? label + ': ' + value : value), url: safeUrl });
}

function resumeDesignIcon(name: string | undefined): string {
  if (!name || name === 'none') return '';
  return RESUME_DESIGN_ICON_GLYPHS[name] ?? '';
}

export function buildResumeDocumentBlocks(
  content: TailoredResumeContent,
  sectionConfig?: ResumeSectionConfig[],
  design?: ResumeDesignOptions
): DocumentBlock[] {
  const blocks: DocumentBlock[] = [{ type: 'title', text: content.fullName }];
  const location = content.location || [content.city, content.state, content.postalCode, content.country].filter(Boolean).join(', ');
  if (location) blocks.push({ type: 'subtitle', text: [resumeDesignIcon(design?.contactIcons?.location), location].filter(Boolean).join('  ') });
  appendLink(blocks, 'Email', content.email, 'mailto:' + content.email, resumeDesignIcon(design?.contactIcons?.email));
  appendLink(blocks, 'Phone', content.phone, 'tel:' + content.phone.replace(/[^\d+]/g, ''), resumeDesignIcon(design?.contactIcons?.phone));
  if (content.targetTitle || content.targetEmployer) {
    blocks.push({ type: 'paragraph', text: [content.targetTitle, content.targetEmployer].filter(Boolean).join('  ·  ') });
  }

  const createSection = (heading: string, value: string): DocumentBlock[] => {
    const lines = splitLines(value);
    if (!lines.length) return [];
    return [
      { type: 'heading', text: heading },
      ...lines.map((line): DocumentBlock => ({ type: 'paragraph', text: line }))
    ];
  };
  const sections: Record<string, DocumentBlock[]> = {};
  sections.summary = createSection('Professional Summary', content.summary);

  const skillLines = splitLines(content.skills);
  const groupedSkills: string[] = [];
  for (let offset = 0; offset < skillLines.length; offset += 4) {
    groupedSkills.push(skillLines.slice(offset, offset + 4).join('  ·  '));
  }
  sections.skills = createSection('Skills', groupedSkills.join('\n'));

  const experienceLines = splitLines(content.experience);
  if (experienceLines.length) {
    const experience: DocumentBlock[] = [{ type: 'heading', text: 'Work Experience' }];
    const dateLine = /^(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}\s*(?:-|–|—|to)\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:(?:19|20)\d{2}|present|current|now)$|^(?:present|current|now)$/i;
    for (let index = 0; index < experienceLines.length; index += 1) {
      const line = experienceLines[index];
      if (line === undefined) continue;
      const bullet = /^[•●▪◦*-]\s+(.+)$/.exec(line);
      if (bullet) {
        const bulletText = bullet[1];
        if (bulletText !== undefined) experience.push({ type: 'bullet', text: bulletText });
        continue;
      }
      if (dateLine.test(line)) {
        experience.push({ type: 'date', text: line });
        continue;
      }
      const nextLine = experienceLines[index + 1];
      const nextIsDate = nextLine !== undefined && dateLine.test(nextLine);
      const looksLikeRole = nextIsDate || /\s+(?:-|—|\|)\s+/.test(line);
      experience.push({ type: looksLikeRole ? 'role' : 'paragraph', text: line });
    }
    sections.experience = experience;
  } else {
    sections.experience = [];
  }

  sections.education = createSection('Education', content.education);
  sections.certifications = createSection('Certifications and Licenses', content.certifications);
  sections.projects = createSection('Projects and Selected Work', content.projects ?? '');
  sections.volunteer = createSection('Volunteer Experience', content.volunteerExperience ?? '');
  sections.awards = createSection('Awards and Honors', content.awards ?? '');
  sections.languages = createSection('Languages', content.languages ?? '');

  const links: Array<[string, string]> = [
    ['LinkedIn', content.linkedinUrl ?? ''],
    ['Portfolio', content.portfolioUrl ?? ''],
    ['GitHub', content.githubUrl ?? '']
  ].filter((item): item is [string, string] => Boolean(item[1]));
  for (const line of splitLines(content.otherLinks ?? '')) {
    const match = /^(.*?)\s*[—|-]\s*((?:https?:\/\/|mailto:|tel:)\S+)$/i.exec(line);
    if (match) {
      const [, label, url] = match;
      if (label !== undefined && url !== undefined) links.push([label.trim() || 'Link', url]);
    }
  }
  sections.links = links.length
    ? [
        { type: 'heading', text: 'Professional Links' },
        ...links.flatMap(([label, url]) => {
          const linkBlocks: DocumentBlock[] = [];
          appendLink(linkBlocks, label, url);
          return linkBlocks;
        })
      ]
    : [];

  const defaultOrder = ['summary', 'skills', 'experience', 'education', 'certifications', 'projects', 'volunteer', 'awards', 'languages', 'links'];
  const configured: ResumeSectionConfig[] = sectionConfig ?? defaultOrder.map((id) => {
    const firstBlock = sections[id]?.[0];
    return {
      id,
      title: firstBlock?.type === 'heading' ? firstBlock.text : id,
      visible: true
    };
  });
  const seen = new Set<string>();
  for (const section of configured) {
    if (!section.visible || seen.has(section.id)) continue;
    seen.add(section.id);
    if (section.id.startsWith('custom-')) {
      const icon = resumeDesignIcon(design?.sectionIcons?.[section.id]);
      blocks.push(...createSection((icon ? icon + '  ' : '') + section.title, section.content ?? ''));
      continue;
    }
    const sectionBlocks = sections[section.id];
    if (!sectionBlocks?.length) continue;
    blocks.push(...sectionBlocks.map((block, index) =>
      index === 0 && block.type === 'heading' && section.title.trim()
        ? { ...block, text: (resumeDesignIcon(design?.sectionIcons?.[section.id]) ? resumeDesignIcon(design?.sectionIcons?.[section.id]) + '  ' : '') + section.title.trim() }
        : block
    ));
  }
  return blocks;
}
export function buildCoverLetterDocumentBlocks(content: CoverLetterContent): DocumentBlock[] {
  const blocks: DocumentBlock[] = [
    { type: 'title', text: content.fullName }
  ];
  if (content.location) blocks.push({ type: 'subtitle', text: content.location });
  appendLink(blocks, 'Email', content.email, 'mailto:' + content.email);
  appendLink(blocks, 'Phone', content.phone, 'tel:' + content.phone.replace(/[^\d+]/g, ''));
  blocks.push(
    { type: 'paragraph', text: content.recipient },
    { type: 'heading', text: content.subject },
    { type: 'paragraph', text: content.greeting },
    { type: 'paragraph', text: content.opening }
  );
  for (const paragraph of cleanText(content.body).split(/\n{2,}/).map((part) => part.trim()).filter(Boolean)) {
    blocks.push({ type: 'paragraph', text: paragraph });
  }
  blocks.push({ type: 'paragraph', text: content.closing });
  for (const line of splitLines(content.signOff)) blocks.push({ type: 'paragraph', text: line });
  return blocks;
}
const PDF_TRANSLITERATIONS: Record<string, string> = { ł: 'l', Ł: 'L', ø: 'o', Ø: 'O', ß: 'ss', æ: 'ae', Æ: 'AE', œ: 'oe', Œ: 'OE', đ: 'd', Đ: 'D', ð: 'd', Ð: 'D', þ: 'th', Þ: 'TH' };

function toWinAnsi(value: string): string {
  return Array.from(cleanText(value), (character) => {
    const code = character.codePointAt(0) ?? 0x3f;
    if (code >= 0x20 && code <= 0x7e) return String.fromCharCode(code);
    if (code >= 0xa0 && code <= 0xff) return String.fromCharCode(code);
    const windows1252 = CP1252[code];
    if (windows1252 !== undefined) return String.fromCharCode(windows1252);
    const transliteration = PDF_TRANSLITERATIONS[character];
    if (transliteration) return transliteration;
    const normalized = character.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
    return normalized.length === 1 && normalized.charCodeAt(0) <= 0x7e ? normalized : '?';
  }).join('');
}

function pdfLiteral(value: string): string {
  return toWinAnsi(value).replace(/([\\()])/g, '\\$1').replace(/\n/g, ' ');
}

function wrapTextByWidth(value: string, maxWidth: number, fontSize: number, fonts: PdfFontFamily, bold: boolean): string[] {
  const lines: string[] = [];
  for (const sourceLine of cleanText(value).split(String.fromCharCode(10))) {
    const words = sourceLine.trim().split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let current = '';
    for (const word of words) {
      const candidate = current ? current + ' ' + word : word;
      if (measurePdfText(candidate, fontSize, fonts, bold) <= maxWidth) { current = candidate; continue; }
      if (current) { lines.push(current); current = ''; }
      if (measurePdfText(word, fontSize, fonts, bold) <= maxWidth) { current = word; continue; }
      let fragment = '';
      for (const character of Array.from(GRAPHEME_SEGMENTER.segment(word), (item) => item.segment)) {
        const expanded = fragment + character;
        if (fragment && measurePdfText(expanded, fontSize, fonts, bold) > maxWidth) { lines.push(fragment); fragment = character; }
        else fragment = expanded;
      }
      current = fragment;
    }
    if (current) lines.push(current);
  }
  return lines.length ? lines : [''];
}

function blockFontSize(block: DocumentBlock, style: TemplateStyle): number {
  if (block.type === 'title') return style.titleSize;
  if (block.type === 'subtitle') return style.subtitleSize;
  if (block.type === 'heading') return style.headingSize;
  if (block.type === 'role') return style.bodySize + 0.6;
  if (block.type === 'date') return Math.max(7, style.bodySize - 0.4);
  return style.bodySize;
}

interface PdfAnnotation {
  url: string;
  rect: [number, number, number, number];
}

interface PdfPage {
  stream: string;
  annotations: PdfAnnotation[];
}

function buildPdfPages(blocks: DocumentBlock[], style: TemplateStyle, fonts: PdfFontFamily): PdfPage[] {
  const pages: PdfPage[] = [];
  let commands: string[] = [];
  let annotations: PdfAnnotation[] = [];
  let y = style.pageHeight - style.margin;
  const leftRail = style.structure === 'left-rail' ? 18 : 0;
  const rightRail = style.structure === 'right-rail' ? 18 : 0;
  const contentLeft = style.margin + (style.layout === 'sidebar' ? 22 : style.layout === 'timeline' || style.layout === 'research' ? 15 : 0) + leftRail;
  const contentWidth = style.pageWidth - contentLeft - style.margin - rightRail;
  const patternRgb = colorStyle('#' + style.patternHex, style.patternHex, '0.906 0.925 0.949').rgb;
  const backgroundRgb = colorStyle('#' + style.pageBackgroundHex, style.pageBackgroundHex, '1 1 1').rgb;
  const frameRgb = colorStyle('#' + style.frameHex, style.frameHex, '0.784 0.82 0.863').rgb;
  const sectionRgb = colorStyle('#' + style.sectionBackgroundHex, style.sectionBackgroundHex, style.accentColor).rgb;
  const addPageDecoration = () => {
    const width = style.pageWidth;
    const height = style.pageHeight;
    if (style.pageBackgroundHex !== 'FFFFFF') commands.push(backgroundRgb + ' rg 0 0 ' + width.toFixed(2) + ' ' + height.toFixed(2) + ' re f');
    if (style.pattern !== 'none') {
      commands.push('q 0 0 ' + width.toFixed(2) + ' ' + height.toFixed(2) + ' re W n');
      if (style.pattern === 'dots') {
        commands.push(patternRgb + ' rg');
        for (let px = 12; px < width; px += 18) for (let py = 12; py < height; py += 18) commands.push(px.toFixed(2) + ' ' + py.toFixed(2) + ' 1.35 1.35 re f');
      } else if (style.pattern === 'grid') {
        commands.push(patternRgb + ' RG 0.3 w');
        for (let px = 0; px <= width; px += 18) commands.push(px.toFixed(2) + ' 0 m ' + px.toFixed(2) + ' ' + height.toFixed(2) + ' l S');
        for (let py = 0; py <= height; py += 18) commands.push('0 ' + py.toFixed(2) + ' m ' + width.toFixed(2) + ' ' + py.toFixed(2) + ' l S');
      } else if (style.pattern === 'diagonal' || style.pattern === 'crosshatch') {
        commands.push(patternRgb + ' RG 0.35 w');
        for (let px = -height; px <= width; px += 22) {
          commands.push(px.toFixed(2) + ' 0 m ' + (px + height).toFixed(2) + ' ' + height.toFixed(2) + ' l S');
          if (style.pattern === 'crosshatch') commands.push(px.toFixed(2) + ' ' + height.toFixed(2) + ' m ' + (px + height).toFixed(2) + ' 0 l S');
        }
      } else if (style.pattern === 'waves') {
        commands.push(patternRgb + ' RG 0.45 w');
        for (let py = 16; py < height; py += 24) {
          commands.push('0 ' + py.toFixed(2) + ' m');
          for (let px = 0; px < width; px += 48) commands.push(
            (px + 12).toFixed(2) + ' ' + (py + 7).toFixed(2) + ' ' +
            (px + 36).toFixed(2) + ' ' + (py + 7).toFixed(2) + ' ' +
            (px + 48).toFixed(2) + ' ' + py.toFixed(2) + ' c'
          );
          commands.push('S');
        }
      }
      commands.push('Q');
    }
    if (style.frame !== 'none') {
      commands.push(frameRgb + ' RG ' + style.frameWidth.toFixed(2) + ' w');
      if (style.frame === 'thin' || style.frame === 'double') {
        commands.push('12 12 ' + (width - 24).toFixed(2) + ' ' + (height - 24).toFixed(2) + ' re S');
        if (style.frame === 'double') commands.push('18 18 ' + (width - 36).toFixed(2) + ' ' + (height - 36).toFixed(2) + ' re S');
      } else {
        const corner = 22;
        commands.push('12 ' + (height - 12).toFixed(2) + ' m ' + (12 + corner) + ' ' + (height - 12).toFixed(2) + ' l 12 ' + (height - 12 - corner).toFixed(2) + ' l S');
        commands.push((width - 12).toFixed(2) + ' ' + (height - 12).toFixed(2) + ' m ' + (width - 12 - corner).toFixed(2) + ' ' + (height - 12).toFixed(2) + ' l ' + (width - 12).toFixed(2) + ' ' + (height - 12 - corner).toFixed(2) + ' l S');
        commands.push('12 12 m ' + (12 + corner) + ' 12 l 12 ' + (12 + corner) + ' l S');
        commands.push((width - 12).toFixed(2) + ' 12 m ' + (width - 12 - corner).toFixed(2) + ' 12 l ' + (width - 12).toFixed(2) + ' ' + (12 + corner) + ' l S');
      }
    }
    if (style.structure === 'left-rail') commands.push(style.accentColor + ' rg 0 0 18 ' + height.toFixed(2) + ' re f');
    if (style.structure === 'right-rail') commands.push(style.accentColor + ' rg ' + (width - 18).toFixed(2) + ' 0 18 ' + height.toFixed(2) + ' re f');
    if (style.structure === 'top-band') commands.push(style.accentColor + ' rg 0 ' + (height - 18).toFixed(2) + ' ' + width.toFixed(2) + ' 18 re f');
    if (style.layout === 'sidebar') commands.push(style.accentColor + ' rg 0 0 14 ' + height.toFixed(2) + ' re f');
    if (style.layout === 'bold') commands.push(style.accentColor + ' rg 0 ' + (height - 9).toFixed(2) + ' ' + width.toFixed(2) + ' 9 re f');
    if (style.layout === 'timeline') commands.push(style.accentColor + ' RG 1 w ' + (style.margin + 3) + ' ' + (style.margin - 12) + ' m ' + (style.margin + 3) + ' ' + (height - style.margin + 8) + ' l S');
    if (style.layout === 'academic') {
      commands.push(style.accentColor + ' RG 0.75 w ' + (style.margin + 34) + ' ' + (height - style.margin + 10) + ' m ' + (width - style.margin - 34) + ' ' + (height - style.margin + 10) + ' l S');
      commands.push(style.accentColor + ' RG 0.35 w ' + (style.margin + 48) + ' ' + (height - style.margin + 6) + ' m ' + (width - style.margin - 48) + ' ' + (height - style.margin + 6) + ' l S');
    }
    if (style.layout === 'research') {
      commands.push(style.accentColor + ' RG 0.85 w ' + (style.margin + 3) + ' ' + style.margin + ' m ' + (style.margin + 3) + ' ' + (height - style.margin) + ' l S');
    }
    if (style.layout === 'scholar') {
      commands.push(style.accentColor + ' rg ' + style.margin + ' ' + (height - style.margin + 12) + ' 72 3 re f');
    }
    if (style.layout === 'comprehensive') {
      commands.push(style.accentColor + ' RG 0.5 w ' + (width - style.margin + 7) + ' ' + (style.margin - 4) + ' m ' + (width - style.margin + 7) + ' ' + (height - style.margin + 4) + ' l S');
    }
  };
  addPageDecoration();
  const lineHeight = (size: number) => size * style.lineSpacing;
  const blockLines = (block: DocumentBlock) => wrapTextByWidth(
    block.type === 'heading' && style.headingCase === 'uppercase' ? block.text.toUpperCase() : block.text,
    contentWidth - (block.type === 'bullet' ? style.bulletIndent + 12 : 0),
    blockFontSize(block, style),
    fonts,
    block.type === 'title' || block.type === 'heading' || block.type === 'role'
  );
  const estimateHeight = (block: DocumentBlock) => {
    const size = blockFontSize(block, style);
    const before = block.type === 'title' ? 2 : block.type === 'heading' ? style.headingBefore : 0;
    const after = block.type === 'title' ? 2 : block.type === 'subtitle' ? 12 : block.type === 'heading' ? 2 : block.type === 'bullet' ? style.bulletAfter : style.paragraphAfter;
    return before + blockLines(block).length * lineHeight(size) + after + (block.type === 'subtitle' && style.subtitleRule ? 12 : 0);
  };
  const finishPage = () => {
    if (commands.length) {
      if (style.showPageNumbers) {
        const pageLabel = 'Page ' + (pages.length + 1);
        const pageX = style.pageWidth - style.margin - measurePdfText(pageLabel, 8, fonts, false);
        commands.push('0.42 0.46 0.50 rg');
        for (const run of pdfFontRuns(pageLabel, fonts, false)) {
          const resource = fonts.resourceNames.get(run.font);
          if (!resource) throw new Error('A PDF font resource was not registered.');
          commands.push('BT /' + resource + ' 8 Tf ' + (run.invisible ? '3 Tr ' : '') +
            '1 0 0 1 ' + pageX.toFixed(2) + ' 22 Tm <' + run.font.encode(run.text) +
            '> Tj' + (run.invisible ? ' 0 Tr' : '') + ' ET');
        }
      }
      pages.push({ stream: commands.join('\n'), annotations });
    }
    commands = [];
    annotations = [];
    y = style.pageHeight - style.margin;
    addPageDecoration();
  };
  const drawLine = (
    text: string,
    size: number,
    bold: boolean,
    color: string,
    x: number,
    alignment: 'left' | 'right' | 'center' = 'left',
    url?: string
  ) => {
    if (y < style.margin + lineHeight(size)) finishPage();
    if (y < style.margin + lineHeight(size)) throw new Error('PDF layout could not place a document line without clipping.');
    const width = measurePdfText(text, size, fonts, bold);
    const alignedX = alignment === 'right' ? contentLeft + contentWidth - width
      : alignment === 'center' ? contentLeft + (contentWidth - width) / 2 : x;
    commands.push(color + ' rg');
    let runX = alignedX;
    for (const run of pdfFontRuns(text, fonts, bold)) {
      const resource = fonts.resourceNames.get(run.font);
      if (!resource) throw new Error('A PDF font resource was not registered.');
      if (run.image) {
        commands.push('BT /' + resource + ' ' + size + ' Tf 3 Tr 1 0 0 1 ' +
          runX.toFixed(2) + ' ' + y.toFixed(2) + ' Tm <' + run.font.encode(run.text) + '> Tj 0 Tr ET');
        const imageSize = size;
        commands.push('q ' + imageSize.toFixed(2) + ' 0 0 ' + imageSize.toFixed(2) + ' ' +
          runX.toFixed(2) + ' ' + (y - imageSize * 0.12).toFixed(2) + ' cm /' + run.image.resourceName + ' Do Q');
        runX += imageSize;
      } else {
        commands.push('BT /' + resource + ' ' + size + ' Tf ' + (run.invisible ? '3 Tr ' : '') +
          '1 0 0 1 ' + runX.toFixed(2) + ' ' + y.toFixed(2) + ' Tm <' + run.font.encode(run.text) +
          '> Tj' + (run.invisible ? ' 0 Tr' : '') + ' ET');
        runX += run.font.measure(run.text, size);
      }
    }
    if (url) annotations.push({ url, rect: [alignedX - 1, y - 2, alignedX + width + 1, y + size + 2] });
    y -= lineHeight(size);
  };

  let sectionNumber = 0;
  let bulletNumber = 0;
  const bulletGlyph = style.bulletStyle === 'square' ? '▪'
    : style.bulletStyle === 'dash' ? '–'
    : style.bulletStyle === 'arrow' ? '›' : '•';
  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    if (!block) continue;
    if (block.type === 'link' && !safeDocumentLink(block.url)) continue;
    const size = blockFontSize(block, style);
    const bold = block.type === 'title' || block.type === 'heading' || block.type === 'role';
    const lines = blockLines(block);
    if (block.type === 'heading' && style.sectionStyle === 'numbered') {
      sectionNumber += 1;
      if (lines.length) lines[0] = String(sectionNumber).padStart(2, '0') + '  ' + lines[0];
    }
    const before = block.type === 'title' ? 2 : block.type === 'heading' ? style.headingBefore : 0;
    const after = block.type === 'title' ? 2 : block.type === 'subtitle' ? 12 : block.type === 'heading' ? 2 : block.type === 'bullet' ? style.bulletAfter : style.paragraphAfter;
    const extraRule = block.type === 'subtitle' && style.subtitleRule ? 12 : 0;
    const blockHeight = estimateHeight(block);
    const pageCapacity = style.pageHeight - style.margin * 2;

    if (commands.length && blockHeight <= pageCapacity && y - blockHeight < style.margin) finishPage();

    if (block.type === 'heading') {
      const nextBlock = blocks[index + 1];
      if (nextBlock) {
        const nextHeight = estimateHeight(nextBlock);
        if (commands.length && y - blockHeight - Math.min(nextHeight, lineHeight(blockFontSize(nextBlock, style)) * 2) < style.margin) finishPage();
      }
    }
    if (block.type === 'role') {
      let keepHeight = blockHeight;
      let cursor = index + 1;
      const dateBlock = blocks[cursor];
      if (dateBlock?.type === 'date') { keepHeight += estimateHeight(dateBlock); cursor += 1; }
      const bulletBlock = blocks[cursor];
      if (bulletBlock?.type === 'bullet') keepHeight += Math.min(estimateHeight(bulletBlock), lineHeight(blockFontSize(bulletBlock, style)) * 2);
      if (commands.length && keepHeight <= pageCapacity && y - keepHeight < style.margin) finishPage();
    }

    y -= before;
    if (block.type === 'title' && index === 0 && style.layout === 'modern') {
      const railHeight = style.titleSize + style.subtitleSize + 20;
      commands.push(style.accentColor + ' rg ' + Math.max(12, style.margin - 9) + ' ' +
        (y - railHeight + 7).toFixed(2) + ' 3 ' + railHeight.toFixed(2) + ' re f');
    }
    if (block.type === 'title' && index === 0 && style.headerStyle === 'banner') {
      const bannerHeight = lines.length * lineHeight(size) + 18;
      commands.push(style.accentColor + ' rg 0 ' + (y - bannerHeight + 8).toFixed(2) + ' ' +
        style.pageWidth.toFixed(2) + ' ' + (bannerHeight + 8).toFixed(2) + ' re f');
    }
    if (block.type === 'heading') {
      const bandHeight = Math.max(lineHeight(size) * lines.length + 6, size + 6);
      if (style.sectionStyle === 'filled') {
        commands.push(sectionRgb + ' rg ' + (contentLeft - 3) + ' ' + (y - bandHeight + 1).toFixed(2) + ' ' + (contentWidth + 6).toFixed(2) + ' ' + bandHeight.toFixed(2) + ' re f');
      } else if (style.sectionStyle === 'outlined') {
        commands.push(style.accentColor + ' RG 0.75 w ' + (contentLeft - 3) + ' ' + (y - bandHeight + 1).toFixed(2) + ' ' + (contentWidth + 6).toFixed(2) + ' ' + bandHeight.toFixed(2) + ' re S');
      } else if (style.sectionStyle === 'left-accent' || style.layout === 'timeline' || style.layout === 'research') {
        commands.push(style.accentColor + ' rg ' + (contentLeft - 4) + ' ' + (y - bandHeight + 1).toFixed(2) + ' 3 ' + bandHeight.toFixed(2) + ' re f');
      }
      if (style.layout === 'timeline') commands.push(style.accentColor + ' rg ' + (style.margin + 0.5) + ' ' + (y - 3).toFixed(2) + ' 5 5 re f');
      if (style.layout === 'research') commands.push(style.accentColor + ' rg ' + (style.margin + 0.7) + ' ' + (y - 3).toFixed(2) + ' 4.5 4.5 re f');
      if (style.layout === 'academic') commands.push(style.accentColor + ' RG 0.4 w ' + (contentLeft + 4) + ' ' + (y - bandHeight - 2).toFixed(2) + ' ' + (contentWidth - 8).toFixed(2) + ' 0 re S');
    }

    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex];
      if (line === undefined) continue;
      if (block.type === 'bullet') {
        const first = lineIndex === 0;
        const marker = style.bulletStyle === 'numbered' ? String(++bulletNumber) + '.' : bulletGlyph;
        drawLine(first ? marker + '  ' + line : line, size, false, style.bodyColor,
          contentLeft + style.bulletIndent + (first ? 0 : 9));
      } else if (block.type === 'date') {
        drawLine(line, size, false, '0.36 0.40 0.44', contentLeft, style.dateAlignment);
      } else if (block.type === 'link') {
        drawLine(line, size, false, '0.08 0.28 0.54', contentLeft, 'left', safeDocumentLink(block.url) ?? undefined);
      } else {
        const color = block.type === 'title' && style.headerStyle === 'banner' ? '1 1 1'
          : block.type === 'heading' && style.sectionStyle === 'filled' ? '1 1 1'
          : block.type === 'title' ? style.titleColor
          : block.type === 'heading' ? style.accentColor
          : block.type === 'subtitle' ? '0.32 0.37 0.40'
          : style.bodyColor;
        const alignment = block.type === 'title' ? style.titleAlignment
          : block.type === 'heading' ? style.headingAlignment : 'left';
        const blockX = block.type === 'heading' && (style.sectionStyle === 'filled' || style.sectionStyle === 'left-accent' || style.layout === 'timeline') ? contentLeft + 5
          : contentLeft;
        drawLine(line, size, bold, color, blockX, alignment);
      }
    }

    if (block.type === 'title' && style.headerStyle === 'rule') {
      y -= 3;
      commands.push(style.accentColor + ' RG 0.9 w ' + style.margin + ' ' + y.toFixed(2) + ' m ' + (style.pageWidth - style.margin) + ' ' + y.toFixed(2) + ' l S');
      y -= 3;
    } else if (block.type === 'subtitle' && style.subtitleRule) {
      y -= 4;
      commands.push(style.accentColor + ' RG 0.9 w ' + style.margin + ' ' + y.toFixed(2) + ' m ' + (style.pageWidth - style.margin) + ' ' + y.toFixed(2) + ' l S');
      y -= 8;
    } else if (block.type === 'heading' && (style.headingRule || style.sectionStyle === 'underline')) {
      y -= 2;
      commands.push(style.accentColor + ' RG 0.55 w ' + contentLeft + ' ' + y.toFixed(2) + ' m ' + (contentLeft + contentWidth) + ' ' + y.toFixed(2) + ' l S');
      y -= 3;
    } else {
      y -= after;
    }
  }

  if (commands.length || !pages.length) finishPage();
  return pages;
}
export function renderDocumentText(blocks: DocumentBlock[]): string {
  return blocks.map((block) => {
    const text = cleanText(block.text).trim();
    if (!text) return '';
    if (block.type === 'heading') return text.toUpperCase();
    if (block.type === 'bullet') return '•  ' + text;
    if (block.type === 'link') return safeDocumentLink(block.url) ? text + ' (' + block.url + ')' : '';
    return text;
  }).filter(Boolean).join('\n\n').trim() + '\n';
}

export function renderDocumentPdf(blocks: DocumentBlock[], title: string, template: ResumeTemplate = 'modern', cjkLocale?: PdfCjkLocale, design?: ResumeDesignOptions): Buffer {
  const totalText = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalText > MAX_DOCUMENT_CHARACTERS) throw new Error('Document content exceeds the export limit.');
  const pageLabels = Array.from({ length: Math.max(2, Math.ceil(totalText / 500)) }, (_, index) => 'Page ' + (index + 1));
  const style = getTemplateStyle(template, design);
  const renderText = blocks.flatMap((block) => {
    const text = block.text.replace(/[\r\n\t]/g, ' ');
    return block.type === 'heading' ? [text, text.toUpperCase()] : [text];
  });
  const bulletGlyph = style.bulletStyle === 'square' ? '▪'
    : style.bulletStyle === 'dash' ? '–'
    : style.bulletStyle === 'arrow' ? '›' : '•';
  renderText.push(...pageLabels, style.bulletStyle === 'numbered' ? '0123456789.' : bulletGlyph, '0123456789');
  const fonts = createPdfFontFamily(renderText.join('\n'), cjkLocale);
  const pageStreams = buildPdfPages(blocks, style, fonts);
  const embedded = pdfFontObjects(fonts);
  const objects = embedded.objects;
  const pagePlans: Array<{ pageId: number; contentId: number; annotationIds: number[] }> = [];
  let nextObjectId = objects.length + 1;
  for (const page of pageStreams) {
    const pageId = nextObjectId++;
    const contentId = nextObjectId++;
    const annotationIds = page.annotations.map(() => nextObjectId++);
    pagePlans.push({ pageId, contentId, annotationIds });
  }
  const infoId = nextObjectId++;
  const addObject = (value: string | Buffer) => objects.push(Buffer.isBuffer(value) ? value : Buffer.from(value, 'latin1'));
  objects[1] = Buffer.from('<< /Type /Pages /Kids [' + pagePlans.map((plan) => plan.pageId + ' 0 R').join(' ') + '] /Count ' + pagePlans.length + ' >>', 'ascii');
  for (let index = 0; index < pageStreams.length; index += 1) {
    const page = pageStreams[index];
    const plan = pagePlans[index];
    if (!page || !plan) throw new Error('PDF page stream and layout plan are inconsistent.');
    const annots = plan.annotationIds.length ? ' /Annots [' + plan.annotationIds.map((id) => id + ' 0 R').join(' ') + ']' : '';
    addObject('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + style.pageWidth + ' ' + style.pageHeight +
      '] /Resources << ' + embedded.resources + ' >> /Contents ' + plan.contentId + ' 0 R' + annots + ' >>');
    const stream = Buffer.from(page.stream, 'ascii');
    addObject(pdfStream('<< /Length ' + stream.length + ' >>', stream));
    for (let annotationIndex = 0; annotationIndex < page.annotations.length; annotationIndex += 1) {
      const annotation = page.annotations[annotationIndex];
      const id = plan.annotationIds[annotationIndex];
      if (!annotation || id === undefined) throw new Error('PDF annotation and object plan are inconsistent.');
      if (id !== objects.length + 1) throw new Error('PDF annotation object numbering is inconsistent.');
      const rect = annotation.rect.map((value) => value.toFixed(2)).join(' ');
      addObject('<< /Type /Annot /Subtype /Link /Rect [' + rect +
        '] /Border [0 0 0] /A << /Type /Action /S /URI /URI (' + pdfLiteral(annotation.url) + ') >> >>');
    }
  }
  if (infoId !== objects.length + 1) throw new Error('PDF information object numbering is inconsistent.');
  addObject('<< /Title ' + pdfUnicodeString(title) + ' /Producer (Maxer) >>');
  const header = Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'binary');
  const chunks: Buffer[] = [header];
  const offsets = [0];
  let offset = header.length;
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(offset);
    const objectContent = objects[index];
    if (!objectContent) throw new Error('PDF object table contains a missing entry.');
    const object = Buffer.concat([
      Buffer.from((index + 1) + ' 0 obj\n', 'ascii'),
      objectContent,
      Buffer.from('\nendobj\n', 'ascii')
    ]);
    chunks.push(object);
    offset += object.length;
  }
  const xrefOffset = offset;
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (let index = 1; index < offsets.length; index += 1) {
    const objectOffset = offsets[index];
    if (objectOffset === undefined) throw new Error('PDF cross-reference offset is missing.');
    xref += String(objectOffset).padStart(10, '0') + ' 00000 n \n';
  }
  const trailer = 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R /Info ' + infoId +
    ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  chunks.push(Buffer.from(xref + trailer, 'ascii'));
  return Buffer.concat(chunks);
}
function xmlEscape(value: string): string {
  return cleanText(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function docxParagraph(block: DocumentBlock, hyperlinkId?: string, bulletIndent = 9): string {
  const style = block.type === 'title' ? 'Title'
    : block.type === 'subtitle' ? 'Subtitle'
    : block.type === 'heading' ? 'Heading1'
    : block.type === 'role' ? 'RoleHeading'
    : block.type === 'date' ? 'RoleDate'
    : 'Normal';
  const number = block.type === 'bullet' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : '';
  const indent = block.type === 'bullet'
    ? '<w:ind w:left="' + Math.round(bulletIndent * 40) + '" w:hanging="' + Math.round(bulletIndent * 20) + '"/>'
    : '';
  const content = block.type === 'link' && hyperlinkId
    ? '<w:hyperlink r:id="' + hyperlinkId + '" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t xml:space="preserve">' + xmlEscape(block.text) + '</w:t></w:r></w:hyperlink>'
    : '<w:r><w:t xml:space="preserve">' + xmlEscape(block.text) + '</w:t></w:r>';
  return '<w:p><w:pPr><w:pStyle w:val="' + style + '"/>' + number + indent + '</w:pPr>' + content + '</w:p>';
}
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipEntries(entries: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.from(entry.content, 'utf8');
    const compressed = deflateRawSync(raw, { level: 6 });
    const crc = crc32(raw);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    localParts.push(local, compressed);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(localOffset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    localOffset += local.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(localOffset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralDirectory, end]);
}

export function renderDocumentDocx(blocks: DocumentBlock[], title: string, template: ResumeTemplate = 'modern', design?: ResumeDesignOptions): Buffer {
  const totalText = blocks.reduce((sum, block) => sum + block.text.length, 0);
  if (totalText > MAX_DOCUMENT_CHARACTERS) throw new Error('Document content exceeds the export limit.');
  const style = getTemplateStyle(template, design);
  let headingNumber = 0;
  const exportBlocks = blocks.filter((block) => block.type !== 'link' || Boolean(safeDocumentLink(block.url)))
    .map((block) => {
      if (block.type !== 'heading') return block;
      headingNumber += 1;
      const heading = style.sectionStyle === 'numbered' ? String(headingNumber).padStart(2, '0') + '  ' + block.text : block.text;
      return { ...block, text: design?.headingCase === 'uppercase' ? heading.toUpperCase() : heading };
    });
  const hyperlinks = exportBlocks.flatMap((block, index) => {
    if (block.type !== 'link') return [];
    const url = safeDocumentLink(block.url);
    return url ? [{ index, url, id: 'rId' + (index + 3) }] : [];
  });
  const hyperlinkByIndex = new Map(hyperlinks.map((item) => [item.index, item.id]));
  const frameSides = style.frame === 'none' ? '' : ['top', 'left', 'bottom', 'right'].map((side) =>
    '<w:' + side + ' w:val="' + (style.frame === 'double' ? 'double' : 'single') + '" w:sz="' + Math.round(style.frameWidth * 8) + '" w:space="8" w:color="' + style.frameHex + '"/>'
  ).join('');
  const structureSides = style.structure === 'left-rail'
    ? '<w:left w:val="single" w:sz="20" w:space="0" w:color="' + style.accentHex + '"/>'
    : style.structure === 'right-rail'
      ? '<w:right w:val="single" w:sz="20" w:space="0" w:color="' + style.accentHex + '"/>'
      : style.structure === 'top-band'
        ? '<w:top w:val="single" w:sz="20" w:space="0" w:color="' + style.accentHex + '"/>'
        : '';
  const pageBorders = frameSides || structureSides
    ? '<w:pgBorders w:offsetFrom="page">' + frameSides + structureSides + '</w:pgBorders>' : '';
  const pageBackground = style.pageBackgroundHex === 'FFFFFF' ? '' : '<w:background w:color="' + style.pageBackgroundHex + '"/>';
  let docxSectionNumber = 0;
  const documentParagraphs = exportBlocks.map((block, index) => {
    const numberedBlock = block.type === 'heading' && style.sectionStyle === 'numbered'
      ? { ...block, text: String(++docxSectionNumber).padStart(2, '0') + '  ' + block.text }
      : block;
    return docxParagraph(numberedBlock, hyperlinkByIndex.get(index), style.bulletIndent);
  }).join('\n');
  const documentXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' + pageBackground + '<w:body>',
    documentParagraphs,
    '<w:sectPr><w:pgSz w:w="' + (style.pageSize === 'a4' ? '11906' : '12240') + '" w:h="' + (style.pageSize === 'a4' ? '16838' : '15840') + '"/><w:pgMar w:top="' + Math.round(style.margin * 20) + '" w:right="' + Math.round(style.margin * 20) + '" w:bottom="' + Math.round(style.margin * 20) + '" w:left="' + Math.round(style.margin * 20) + '" w:header="420" w:footer="420" w:gutter="0"/>' + pageBorders + '</w:sectPr>',
    '</w:body></w:document>'
  ].join('\n');
  const titleAlignment = style.titleAlignment === 'center' ? '<w:jc w:val="center"/>' : '';
  const headingAlignment = '<w:jc w:val="' + style.headingAlignment + '"/>';
  const dateAlignment = '<w:jc w:val="' + style.dateAlignment + '"/>';
  const titleBorder = style.headerStyle === 'rule' ? '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="5" w:color="' + style.accentHex + '"/></w:pBdr>' : '';
  const titleShading = style.headerStyle === 'banner' ? '<w:shd w:val="clear" w:color="auto" w:fill="' + style.accentHex + '"/>' : '';
  const titleColor = style.headerStyle === 'banner' ? 'FFFFFF' : style.titleHex;
  const headingSides = '<w:top w:val="single" w:sz="5" w:space="3" w:color="' + style.accentHex + '"/><w:left w:val="single" w:sz="5" w:space="3" w:color="' + style.accentHex + '"/><w:bottom w:val="single" w:sz="5" w:space="3" w:color="' + style.accentHex + '"/><w:right w:val="single" w:sz="5" w:space="3" w:color="' + style.accentHex + '"/>';
  const headingBorder = style.sectionStyle === 'outlined'
    ? '<w:pBdr>' + headingSides + '</w:pBdr>'
    : style.layout === 'research'
      ? '<w:pBdr><w:left w:val="single" w:sz="18" w:space="7" w:color="' + style.accentHex + '"/><w:bottom w:val="single" w:sz="4" w:space="3" w:color="' + style.accentHex + '"/></w:pBdr>'
      : style.layout === 'academic'
        ? '<w:pBdr><w:bottom w:val="double" w:sz="5" w:space="4" w:color="' + style.accentHex + '"/></w:pBdr>'
        : style.layout === 'scholar'
          ? '<w:pBdr><w:bottom w:val="single" w:sz="12" w:space="4" w:color="' + style.accentHex + '"/></w:pBdr>'
          : style.sectionStyle === 'left-accent' || style.layout === 'timeline'
            ? '<w:pBdr><w:left w:val="single" w:sz="18" w:space="7" w:color="' + style.accentHex + '"/></w:pBdr>'
            : style.sectionStyle === 'underline' || style.headingRule
              ? '<w:pBdr><w:bottom w:val="single" w:sz="5" w:space="3" w:color="' + style.accentHex + '"/></w:pBdr>' : '';
  const wordPattern = style.pattern === 'dots' ? 'pct10'
    : style.pattern === 'grid' || style.pattern === 'crosshatch' ? 'cross'
    : style.pattern === 'diagonal' ? 'diagStripe'
    : style.pattern === 'waves' ? 'pct5' : 'clear';
  const headingShading = style.sectionStyle === 'filled'
    ? '<w:shd w:val="' + wordPattern + '" w:color="' + style.patternHex + '" w:fill="' + style.sectionBackgroundHex + '"/>'
    : '';
  const headingColor = style.sectionStyle === 'filled' ? 'FFFFFF' : style.accentHex;
  const titleFont = ['executive', 'serif', 'academic', 'research', 'faculty'].includes(template) ? 'Georgia' : 'Arial';
  const stylesXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:lang w:val="en-US"/><w:sz w:val="' + Math.round(style.bodySize * 2) + '"/><w:szCs w:val="' + Math.round(style.bodySize * 2) + '"/><w:color w:val="' + style.bodyHex + '"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="' + Math.round(style.paragraphAfter * 20) + '" w:line="' + Math.round(style.bodySize * style.lineSpacing * 20) + '"/></w:pPr></w:pPrDefault></w:docDefaults>',
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:pPr>' + (style.layout === 'sidebar' ? '<w:pBdr><w:left w:val="single" w:sz="24" w:space="8" w:color="' + style.accentHex + '"/></w:pBdr>' : '') + '</w:pPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="100"/>' + titleAlignment + titleBorder + titleShading + '</w:pPr><w:rPr><w:rFonts w:ascii="' + titleFont + '" w:hAnsi="' + titleFont + '"/><w:b/><w:sz w:val="' + Math.round(style.titleSize * 2) + '"/><w:color w:val="' + titleColor + '"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="180"/></w:pPr><w:rPr><w:sz w:val="' + Math.round(style.subtitleSize * 2) + '"/><w:color w:val="52616B"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="' + Math.round(style.headingBefore * 20) + '" w:after="90"/>' + headingAlignment + headingBorder + headingShading + '</w:pPr><w:rPr><w:b/><w:sz w:val="' + Math.round(style.headingSize * 2) + '"/><w:color w:val="' + headingColor + '"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="RoleHeading"><w:name w:val="Role heading"/><w:basedOn w:val="Normal"/><w:next w:val="RoleDate"/><w:pPr><w:keepNext/><w:spacing w:before="100" w:after="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="' + Math.round((style.bodySize + 0.6) * 2) + '"/></w:rPr></w:style>',
    '<w:style w:type="paragraph" w:styleId="RoleDate"><w:name w:val="Role date"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr>' + dateAlignment + '<w:keepNext/><w:spacing w:after="40"/></w:pPr><w:rPr><w:sz w:val="' + Math.round(Math.max(7, style.bodySize - 0.4) * 2) + '"/><w:color w:val="64748B"/></w:rPr></w:style>',
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="175EA8"/><w:u w:val="single"/></w:rPr></w:style>',
    '</w:styles>'
  ].join('\n');
  const numberingFormat = style.bulletStyle === 'numbered' ? 'decimal' : 'bullet';
  const numberingGlyph = style.bulletStyle === 'square' ? '▪'
    : style.bulletStyle === 'dash' ? '–'
    : style.bulletStyle === 'arrow' ? '›' : '•';
  const numberingLabel = style.bulletStyle === 'numbered' ? '%1.' : numberingGlyph;
  const numberingLeft = Math.round(style.bulletIndent * 40);
  const numberingHanging = Math.round(style.bulletIndent * 20);
  const numberingXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">',
    '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="' + numberingFormat + '"/><w:lvlText w:val="' + numberingLabel + '"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="' + numberingLeft + '"/></w:tabs><w:ind w:left="' + numberingLeft + '" w:hanging="' + numberingHanging + '"/></w:pPr><w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr></w:lvl></w:abstractNum>',
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>',
    '</w:numbering>'
  ].join('\n');
  const contentTypes = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>',
    '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>',
    '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>',
    '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>',
    '</Types>'
  ].join('\n');
  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>',
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>',
    '</Relationships>'
  ].join('\n');
  const documentRelationships = [
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>',
    ...hyperlinks.map((item) => '<Relationship Id="' + item.id + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + xmlEscape(item.url) + '" TargetMode="External"/>')
  ];
  const documentRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    ...documentRelationships,
    '</Relationships>'
  ].join('\n');
  const escapedTitle = xmlEscape(title);
  const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + escapedTitle + '</dc:title><dc:creator>Maxer</dc:creator><cp:lastModifiedBy>Maxer</cp:lastModifiedBy></cp:coreProperties>';
  const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Maxer</Application></Properties>';
  return zipEntries([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rootRels },
    { name: 'word/document.xml', content: documentXml },
    { name: 'word/_rels/document.xml.rels', content: documentRels },
    { name: 'word/styles.xml', content: stylesXml },
    { name: 'word/numbering.xml', content: numberingXml },
    { name: 'docProps/core.xml', content: core },
    { name: 'docProps/app.xml', content: app }
  ]);
}