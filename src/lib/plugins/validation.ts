import { z } from 'zod';
import { PLUGIN_PERMISSION_IDS } from './types.js';

export const pluginRulesSchema = z.object({
  matchTerms: z.array(z.string().trim().min(2).max(60)).max(20),
  excludeTerms: z.array(z.string().trim().min(2).max(60)).max(20),
  scoreAdjustment: z.number().int().min(-20).max(20),
  badge: z.string().trim().max(32),
  categorySlugs: z.array(z.string().regex(/^[a-z0-9-]{1,60}$/)).max(5)
}).strict();

export const pluginPermissionsSchema = z.array(z.enum(PLUGIN_PERMISSION_IDS))
  .max(PLUGIN_PERMISSION_IDS.length);
