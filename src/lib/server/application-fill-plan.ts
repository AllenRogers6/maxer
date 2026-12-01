import { z } from 'zod';
import { APPLICATION_PROFILE_FIELDS, type ApplicationProfileField } from '../application-adapter-config.js';
import { scoreBrowserFieldIdentitySignals, type BrowserFieldEvidenceSignal } from './application-field-evidence.js';
import type { ApplicationFormModel } from './application-form-model.js';

const APPLICATION_FILL_CONFIDENCE_THRESHOLD = 65;
const ApplicationBlockerCodeSchema = z.enum([
  'adapter_unsupported','permission_missing','destination_mismatch','verification_required',
  'required_field_missing','field_invalid','field_ambiguous','field_unmapped','attachment_missing',
  'submission_duplicate','submission_uncertain','payload_unverified','review_stale','unsupported_transport','user_input_required'
]);
const ApplicationBlockerSchema = z.object({
  code: ApplicationBlockerCodeSchema, severity: z.enum(['blocking','warning']),
  fieldId: z.string().max(100).nullable(), message: z.string().min(1).max(500)
}).strict();
export type ApplicationBlocker = z.infer<typeof ApplicationBlockerSchema>;
export interface ApplicationFillProposal {
  fieldId: string; profileField: ApplicationProfileField;
  valueSource: 'confirmed_profile'|'reviewed_answer';
  mappingRule: 'profile_field'|'exact_option'|'closed_alias'|'reviewed_mapping';
  evidence: readonly BrowserFieldEvidenceSignal[];
}
export interface ApplicationFillPlan {
  version: 1; modelVersion: 1;
  actions: Array<{fieldId: string;profileField: ApplicationProfileField;valueSource: ApplicationFillProposal['valueSource'];mappingRule: ApplicationFillProposal['mappingRule'];confidence: number;structuralKey: string;semanticKey: string}>;
  blockers: ApplicationBlocker[];
}
const forbidden = new Set([
  'workAuthorization','visa','citizenship','demographic','gender','pronouns','disability','veteranStatus',
  'salaryExpectation','legalDeclaration','screeningAnswer','reference','dateOfBirth','socialSecurityNumber',
  'password','streetAddress'
]);
export function buildApplicationFillPlan(model: ApplicationFormModel, proposals: readonly ApplicationFillProposal[], minimumConfidence = APPLICATION_FILL_CONFIDENCE_THRESHOLD): ApplicationFillPlan {
  const actions: ApplicationFillPlan['actions'] = [];
  const blockers: ApplicationBlocker[] = [];
  const ids = new Set<string>();
  const fields = new Map(model.fields.map((field) => [field.id, field]));
  const proposalCounts = new Map<string, number>();
  for (const proposal of proposals) {
    proposalCounts.set(proposal.fieldId, (proposalCounts.get(proposal.fieldId) ?? 0) + 1);
  }
  for (const proposal of proposals) {
    if ((proposalCounts.get(proposal.fieldId) ?? 0) > 1) {
      if (!ids.has(proposal.fieldId)) {
        ids.add(proposal.fieldId);
        blockers.push({
          code: 'field_ambiguous',
          severity: 'blocking',
          fieldId: proposal.fieldId,
          message: 'More than one fill mapping targets the same employer control.'
        });
      }
      continue;
    }
    if (ids.has(proposal.fieldId)) continue;
    ids.add(proposal.fieldId);
    const field = fields.get(proposal.fieldId);
    if (!field || !APPLICATION_PROFILE_FIELDS.includes(proposal.profileField) || forbidden.has(proposal.profileField)) {
      blockers.push({code:'field_unmapped',severity:field?.required?'blocking':'warning',fieldId:proposal.fieldId,message:'This employer control has no approved profile mapping.'});
      continue;
    }
    if (field.state === 'invalid') {
      blockers.push({
        code: 'field_invalid',
        severity: field.required ? 'blocking' : 'warning',
        fieldId: field.id,
        message: 'The employer field contains an invalid value and must be corrected before submission.'
      });
      continue;
    }
    if (['disabled','readonly','populated'].includes(field.state)) continue;
    if (field.identityTrust !== 'stable') {
      blockers.push({
        code: 'field_ambiguous',
        severity: field.required ? 'blocking' : 'warning',
        fieldId: field.id,
        message: 'The field has no trusted structural identity. Rescan or review the field before autofill.'
      });
      continue;
    }
    const structuralKey = field.structuralKey;
    const semanticKey = field.semanticKey;
    if (!structuralKey || !semanticKey) {
      blockers.push({
        code: 'field_ambiguous',
        severity: field.required ? 'blocking' : 'warning',
        fieldId: field.id,
        message: 'The field is missing a trusted structural or semantic identity. Rescan or review the field before autofill.'
      });
      continue;
    }
    const confidence = scoreBrowserFieldIdentitySignals(proposal.evidence);
    if (confidence < minimumConfidence) {
      blockers.push({code:'field_ambiguous',severity:field.required?'blocking':'warning',fieldId:field.id,message:'Field identity confidence is below the safe fill threshold.'});
      continue;
    }
    actions.push({
      fieldId: field.id,
      profileField: proposal.profileField,
      valueSource: proposal.valueSource,
      mappingRule: proposal.mappingRule,
      confidence,
      structuralKey,
      semanticKey
    });
  }
  for (const field of model.fields) {
    if (!field.required || ids.has(field.id) || !['blank', 'invalid'].includes(field.state)) continue;
    blockers.push({
      code: field.state === 'invalid' ? 'field_invalid' : 'required_field_missing',
      severity: 'blocking',
      fieldId: field.id,
      message: field.state === 'invalid'
        ? 'The required employer field contains an invalid value.'
        : 'A required employer field has no approved autofill or reviewed-answer mapping.'
    });
  }
  return {version:1,modelVersion:model.version,actions,blockers};
}
