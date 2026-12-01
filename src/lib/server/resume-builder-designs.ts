import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ICON_OPTIONS } from '#lib/ui/icons.js';
import { getDatabase } from './db/index.js';
import type { ResumeDesignOptions, ResumeTemplate } from './document-rendering.js';

export type ResumeBuilderStudioKind = 'resume' | 'cv';

const studioKindSchema = z.enum(['resume', 'cv']);
const templateSchema = z.enum(['ats', 'modern', 'compact', 'executive', 'sidebar', 'minimal', 'serif', 'bold', 'timeline', 'custom', 'academic', 'research', 'faculty', 'international', 'scholar', 'comprehensive', 'cv-custom']);
const iconSchema = z.union([z.literal('none'), z.enum(ICON_OPTIONS)]);
const sectionIconSchema = z.record(
  z.string().regex(/^(summary|skills|experience|education|certifications|projects|volunteer|awards|languages|links|custom-[a-z0-9-]{1,40})$/),
  iconSchema
).refine((icons) => Object.keys(icons).length <= 20, 'Choose icons for at most 20 sections.');
const contactIconSchema = z.object({
  location: iconSchema.optional(),
  email: iconSchema.optional(),
  phone: iconSchema.optional()
}).strict();
const cvTemplateIds = new Set([
  'academic', 'research', 'faculty', 'international', 'scholar', 'comprehensive', 'cv-custom'
]);

export const resumeDesignOptionsSchema = z.object({
  accentColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  titleColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  bodyColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  bodySize: z.number().min(7.5).max(12),
  titleSize: z.number().min(18).max(34),
  subtitleSize: z.number().min(7).max(13),
  headingSize: z.number().min(9).max(15),
  margin: z.number().min(32).max(72),
  spacing: z.enum(['compact', 'normal', 'relaxed']),
  lineSpacing: z.number().min(1.1).max(1.9),
  paragraphSpacing: z.number().min(0).max(12),
  pageSize: z.enum(['letter', 'a4']),
  headerStyle: z.enum(['plain', 'rule', 'banner']),
  headingCase: z.enum(['uppercase', 'title']),
  titleAlignment: z.enum(['left', 'center']),
  headingAlignment: z.enum(['left', 'center', 'right']).optional().default('left'),
  dateAlignment: z.enum(['left', 'center', 'right']).optional().default('right'),
  bulletStyle: z.enum(['disc', 'square', 'dash', 'arrow', 'numbered']).optional().default('disc'),
  bulletIndent: z.number().min(4).max(32).optional().default(9),
  sectionSpacing: z.number().min(3).max(24).optional().default(8),
  headingRule: z.boolean(),
  showPageNumbers: z.boolean(),
  sectionIcons: sectionIconSchema.optional().default({}),
  contactIcons: contactIconSchema.optional().default({}),
  pageBackgroundColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().default('#FFFFFF'),
  pagePattern: z.enum(['none', 'dots', 'grid', 'diagonal', 'crosshatch', 'waves']).optional().default('none'),
  patternColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().default('#E7ECF2'),
  pageFrame: z.enum(['none', 'thin', 'double', 'corners']).optional().default('none'),
  frameColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().default('#C8D1DC'),
  frameWidth: z.number().min(0.5).max(4).optional().default(1),
  structure: z.enum(['single', 'left-rail', 'right-rail', 'top-band']).optional().default('single'),
  sectionStyle: z.enum(['plain', 'underline', 'filled', 'outlined', 'left-accent', 'numbered']).optional().default('plain'),
  sectionBackgroundColor: z.string().regex(/^#[0-9a-f]{6}$/i).optional().default('#0A6164')
}).strict();

export const resumeBuilderDesignSchema = z.object({
  id: z.string().uuid().optional(),
  expectedVersion: z.number().int().min(1).optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(240).default(''),
  template: templateSchema,
  studioKind: studioKindSchema.default('resume'),
  design: resumeDesignOptionsSchema
}).strict().superRefine((value, context) => {
  const isCvTemplate = cvTemplateIds.has(value.template);
  if ((value.studioKind === 'cv') !== isCvTemplate) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['template'],
      message: value.studioKind === 'cv'
        ? 'Choose an academic CV template for CV Studio.'
        : 'Choose a Resume Studio template for Resume Studio.'
    });
  }
  if (value.id && value.expectedVersion === undefined) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['expectedVersion'],
      message: 'A version is required when updating a saved design.'
    });
  }
});

export interface ResumeBuilderDesign {
  id: string;
  studioKind: ResumeBuilderStudioKind;
  name: string;
  description: string;
  template: ResumeTemplate;
  design: ResumeDesignOptions;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface SaveResumeBuilderDesignInput {
  id?: string;
  studioKind?: ResumeBuilderStudioKind;
  expectedVersion?: number;
  name: string;
  description: string;
  template: ResumeTemplate;
  design: ResumeDesignOptions;
}

export class ResumeBuilderDesignError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumeBuilderDesignError';
  }
}

interface ResumeBuilderDesignRow {
  id: string;
  studio_kind: ResumeBuilderStudioKind;
  name: string;
  description: string;
  template: ResumeTemplate;
  design_json: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function parseDesign(row: ResumeBuilderDesignRow): ResumeBuilderDesign {
  return {
    id: row.id,
    studioKind: row.studio_kind,
    name: row.name,
    description: row.description,
    template: row.template,
    design: JSON.parse(row.design_json) as ResumeDesignOptions,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function findDesign(id: string): ResumeBuilderDesignRow | undefined {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return getDatabase().sqlite.prepare(
    'SELECT id, studio_kind, name, description, template, design_json, version, created_at, updated_at ' +
    'FROM resume_builder_designs WHERE id = ?'
  ).get(id) as ResumeBuilderDesignRow | undefined;
}

export function listResumeBuilderDesigns(studioKind: ResumeBuilderStudioKind = 'resume'): ResumeBuilderDesign[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT id, studio_kind, name, description, template, design_json, version, created_at, updated_at ' +
    'FROM resume_builder_designs WHERE studio_kind = ? ORDER BY updated_at DESC, name COLLATE NOCASE, id'
  ).all(studioKind) as ResumeBuilderDesignRow[];
  return rows.map(parseDesign);
}

export function saveResumeBuilderDesign(input: SaveResumeBuilderDesignInput): ResumeBuilderDesign {
  const sqlite = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const name = input.name.trim().slice(0, 80);
  const description = input.description.trim().slice(0, 240);
  const designJson = JSON.stringify(input.design);
  if (designJson.length > 12000) {
    throw new ResumeBuilderDesignError('This design exceeds the saved-design size limit.', 400);
  }

  if (input.id) {
    if (input.expectedVersion === undefined || !Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
      throw new ResumeBuilderDesignError('Reload this design before saving changes.', 409);
    }
    const updated = sqlite.prepare(
      'UPDATE resume_builder_designs SET name = ?, description = ?, template = ?, design_json = ?, ' +
      'version = version + 1, updated_at = ? WHERE id = ? AND studio_kind = ? AND version = ?'
    ).run(name, description, input.template, designJson, timestamp, input.id, input.studioKind ?? 'resume', input.expectedVersion);
    if (updated.changes !== 1) {
      throw new ResumeBuilderDesignError('This design changed in another editor or was deleted. Reload it before saving.', 409);
    }
    const saved = getResumeBuilderDesign(input.id);
    if (!saved) throw new ResumeBuilderDesignError('The saved design could not be reopened.', 500);
    return saved;
  }

  const id = randomUUID();
  sqlite.prepare(
    'INSERT INTO resume_builder_designs (id, studio_kind, name, description, template, design_json, version, created_at, updated_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)'
  ).run(id, input.studioKind ?? 'resume', name, description, input.template, designJson, timestamp, timestamp);
  const saved = getResumeBuilderDesign(id);
  if (!saved) throw new ResumeBuilderDesignError('The saved design could not be reopened.', 500);
  return saved;
}

export function getResumeBuilderDesign(id: string): ResumeBuilderDesign | null {
  const row = findDesign(id);
  return row ? parseDesign(row) : null;
}

export function deleteResumeBuilderDesign(id: string, studioKind: ResumeBuilderStudioKind = 'resume'): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  return getDatabase().sqlite.prepare('DELETE FROM resume_builder_designs WHERE id = ? AND studio_kind = ?').run(id, studioKind).changes === 1;
}
