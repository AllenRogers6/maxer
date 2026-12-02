<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import DocumentDiff from '#lib/components/ui/DocumentDiff.svelte';
import { invalidateAll } from '$app/navigation';
import type { PageData } from './$types.js';
export let data: PageData;
type Content = { fullName:string; email:string; phone:string; location:string; targetTitle:string; targetEmployer:string; summary:string; skills:string; experience:string; education:string; certifications:string; city?:string; state?:string; postalCode?:string; country?:string; linkedinUrl?:string; portfolioUrl?:string; githubUrl?:string; otherLinks?:string; projects?:string; volunteerExperience?:string; awards?:string; languages?:string };
type Analysis = {
  matchedSkills:string[];
  changeBudget?: { totalUnits:number; maximumChangedUnits:number; changedUnits:number; percentageLimit:number };
  changeDiff?: Array<{ section:'skills'|'experience'; before:string; after:string }>;
  otherProfileSkills:string[];
  jobTermsNotFoundInProfile:string[];
  experienceEvidence?: Array<{text:string; sourceEntryId?:string; relevanceScore:number; matchedRequirements:string[]; priority:number}>;
  requirementCoverage?: Array<{requirement:string; category:string; supported:boolean; status?:'supported'|'not_supported'|'unknown'; evidence:string[]}>;
  hasJobDescription:boolean;
  requirements?: { required:string[]; preferred:string[]; responsibilities:string[]; benefits:string[]; compensation:string[]; experience:string[]; education:string[]; certifications:string[]; skills:string[] };
  intensity?:'standard'|'extreme'
};
type RecordItem = { id:string; status:'draft'|'confirmed'; version:number; content:Content; analysis:Analysis; updatedAt:string; stale:{profileChanged:boolean;jobChanged:boolean;sourceSnapshotPurged:boolean;isStale:boolean} };
type Revision = { id:string; documentId:string; version:number; status:'draft'|'confirmed'; content:Content; changeNote:string|null; createdAt:string };
type ExtractedRequirement = { requirement:string; category:string; sourceQuote:string };
type EvidenceSuggestion = { requirement:string; category:string; sourceQuote:string; entryId:string; entryLabel:string; similarity:number; status:'possible_match_requires_confirmation' };
type AtsReport = { template:'ats'|'modern'|'compact'|'executive'; score:number; pageCount:number; sourceWords:number; extractedWords:number; textCoverage:number; readingOrder:number; headings:{expected:string[];missing:string[]}; dates:{expected:string[];missing:string[]}; fonts:{families:string[];embedded:boolean;recognized:boolean}; missingTokens:string[]; extraTokens:string[]; warnings:string[] };
type Snippet = { id:string; sourceEntryId:string; sourceLocator:string; sourceEntryHash:string; snippetText:string; reviewedAt:string; createdAt:string; updatedAt:string; stale:boolean; previousSourceText:string; currentSourceText:string; sourceMissing:boolean; removedLines:string[]; addedLines:string[] };
type SkillSuggestion = { skill:string; jobCount:number; jobTitles:string[] };
type PagePlan = { targetPages: 1 | 2; currentPages: number; projectedPages: number; reachedTarget: boolean; suggestions: Array<{id:string;lineIndex:number;text:string;relevanceScore:number;reason:string}> };
let pageTarget: '1' | '2' = '2';
let pagePlan: PagePlan | null = null;
let pagePlanBusy = false;
let pagePlanSnapshot = '';
let selectedPageRemovals: number[] = [];
let current: RecordItem | null = data.tailorings.find((item) => item.id === data.selectedTailoringId) ?? data.tailorings[0] ?? null;
let draft: Content | null = current?.status === 'draft' ? {...current.content} : null;
let analysis: Analysis | null = current?.analysis ?? null;
let stage: 'edit'|'review' = 'edit';
let acknowledged = false;
let busy = false;
let errorMessage = '';
let notice = '';
let revisions: Revision[] = data.revisions;
let viewingRevision: Revision | null = null;
let aiConsent = false;
let requirementExtractionBusy = false;
let evidenceSuggestions: EvidenceSuggestion[] = [];
let evidenceSuggestionsBusy = false;
let evidenceSuggestionsError = '';
let requirementExtractionError = '';
let requirementExtraction: { source:'local-ai'|'deterministic-fallback'; requirements:ExtractedRequirement[]; parserVersion:string } | null = null;
let aiSuggestion: Content | null = null;
let aiSummaryAccepted = false;
let aiBulletAccepted: boolean[] = [];
let aiBulletChanges: Array<{ lineIndex: number; original: string; proposed: string }> = [];
$: aiBulletChanges = draft && aiSuggestion
  ? (() => {
      const suggestedLines = aiSuggestion.experience.split(/\r?\n/);
      return draft.experience.split(/\r?\n/).map((original, lineIndex) => ({
        lineIndex, original, proposed: suggestedLines[lineIndex] ?? original
      })).filter((item) => /^\s*[•●▪◦*-]\s+/.test(item.original) && item.original !== item.proposed);
    })()
  : [];
let intensity: 'standard' | 'extreme' = 'standard';
let template: 'ats' | 'modern' | 'compact' | 'executive' = 'modern';
let atsReport: AtsReport | null = null;
let atsLintBusy = false;
let skillSuggestions: SkillSuggestion[] = [...data.unknownSkillSuggestions];
let snippets: Snippet[] = [...data.evidenceSnippets];
let snippetReviewed: Record<string, boolean> = {};
let cjkLocale: 'auto' | 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant' = 'auto';
$: if (atsReport && atsReport.template !== template) atsReport = null;
$: revisions = data.revisions;

function startEdit() { if (current) { draft = {...current.content}; analysis = current.analysis; aiSuggestion = null; stage = 'edit'; } }
async function runAtsLint() {
  if (!current) return;
  atsLintBusy = true; errorMessage = ''; atsReport = null;
  try {
    const response = await fetch('/api/resume-tailorings/' + current.id + '/ats-lint?template=' + template);
    const result = await response.json() as {template?:AtsReport['template']; report?:AtsReport; error?:string};
    if (!response.ok || !result.report || !result.template) throw new Error(result.error ?? 'ATS compatibility check failed.');
    atsReport = {...result.report, template:result.template};
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'ATS compatibility check failed.';
  } finally { atsLintBusy = false; }
}
async function confirmUnknownSkill(skill: string) {
  busy = true; errorMessage = '';
  try {
    const response = await fetch('/api/profile/skill-confirmations', {
      method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({skill})
    });
    const result = await response.json() as {suggestions?:SkillSuggestion[]; error?:string};
    if (!response.ok) throw new Error(result.error ?? 'Skill could not be confirmed.');
    skillSuggestions = result.suggestions ?? skillSuggestions.filter((item) => item.skill !== skill);
    notice = 'Added "' + skill + '" to your confirmed profile skills. Matching and embeddings will refresh.';
    await invalidateAll();
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Skill could not be confirmed.'; }
  finally { busy = false; }
}
async function saveSnippet(sourceEntryId: string, snippetText: string) {
  if (!snippetReviewed[sourceEntryId]) return;
  busy = true; errorMessage = '';
  try {
    const response = await fetch('/api/resume-snippets', {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({sourceEntryId,snippetText,reviewed:true})
    });
    const result = await response.json() as {snippet?:Snippet; error?:string};
    const savedSnippet = result.snippet;
    if (!response.ok || !savedSnippet) throw new Error(result.error ?? 'Snippet could not be saved.');
    snippets = [savedSnippet, ...snippets.filter((item) => item.id !== savedSnippet.id)];
    snippetReviewed[sourceEntryId] = false;
    notice = 'Reviewed source excerpt saved for reuse.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Snippet could not be saved.'; }
  finally { busy = false; }
}
async function refreshSnippet(id: string) {
  busy = true; errorMessage = '';
  try {
    const response = await fetch('/api/resume-snippets/' + id, {
      method:'PATCH', headers:{'content-type':'application/json'}, body:JSON.stringify({reviewed:true})
    });
    const result = await response.json() as {snippet?:Snippet; error?:string};
    const refreshedSnippet = result.snippet;
    if (!response.ok || !refreshedSnippet) throw new Error(result.error ?? 'Snippet could not be refreshed.');
    snippets = snippets.map((item) => item.id === id ? refreshedSnippet : item);
    notice = 'Source diff reviewed and snippet hash refreshed.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Snippet could not be refreshed.'; }
  finally { busy = false; }
}
async function reuseSnippet(id: string) {
  if (!current) return;
  busy = true; errorMessage = '';
  try {
    const response = await fetch('/api/resume-snippets/' + id + '/reuse', {method:'POST'});
    const result = await response.json() as {reuse?:{snippetText:string;sourceEntryId:string}; error?:string};
    if (!response.ok || !result.reuse) throw new Error(result.error ?? 'Snippet is not safe to reuse.');
    const base = draft ?? {...current.content};
    draft = {...base, experience:[base.experience.trim(), '• ' + result.reuse.snippetText].filter(Boolean).join('\n')};
    stage = 'edit';
    notice = 'Snippet inserted into this draft. Review its placement before saving.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Snippet could not be reused.'; }
  finally { busy = false; }
}
async function generate() {
  busy = true; errorMessage = ''; notice = '';
  try {
    const response = await fetch('/api/jobs/' + data.job.id + '/tailor', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({intensity,template})});
    const result = await response.json() as {tailoring?:RecordItem; error?:string};
    if (!response.ok || !result.tailoring) throw new Error(result.error ?? 'Could not generate the draft.');
    current = result.tailoring; draft = {...result.tailoring.content}; analysis = result.tailoring.analysis; atsReport = null; aiSuggestion = null; aiBulletAccepted = []; stage = 'edit';
    await invalidateAll();
    notice = 'Draft generated from your confirmed profile. Review and correct every section.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Could not generate the draft.'; }
  finally { busy = false; }
}
async function runRequirementExtraction() {
  requirementExtractionBusy = true;
  requirementExtractionError = '';
  try {
    const response = await fetch('/api/jobs/' + data.job.id + '/requirement-extraction', { method:'POST' });
    const result = await response.json() as { extraction?: typeof requirementExtraction; error?:string };
    if (!response.ok || !result.extraction) throw new Error(result.error ?? 'Requirement extraction could not be completed.');
    requirementExtraction = result.extraction;
  } catch (error) {
    requirementExtractionError = error instanceof Error ? error.message : 'Requirement extraction could not be completed.';
  } finally {
    requirementExtractionBusy = false;
  }
}
async function findPossibleResumeEvidence() {
  const unknownRequirements = (analysis?.requirementCoverage ?? [])
    .filter((item) => item.status === 'unknown' && item.category !== 'eligibility')
    .map((item) => item.requirement)
    .slice(0, 40);
  evidenceSuggestionsBusy = true;
  evidenceSuggestionsError = '';
  evidenceSuggestions = [];
  try {
    if (!unknownRequirements.length) {
      evidenceSuggestionsError = 'No unresolved requirements are currently marked as needing confirmation.';
      return;
    }
    const response = await fetch('/api/jobs/' + data.job.id + '/evidence-suggestions', {
      method:'POST',
      headers:{'content-type':'application/json'},
      body:JSON.stringify({ unknownRequirements })
    });
    const result = await response.json() as { suggestions?: EvidenceSuggestion[]; reason?:string; error?:string };
    if (!response.ok || !result.suggestions) throw new Error(result.error ?? 'Possible evidence could not be retrieved.');
    evidenceSuggestions = result.suggestions;
    if (!evidenceSuggestions.length && result.reason) evidenceSuggestionsError = result.reason;
  } catch (error) {
    evidenceSuggestionsError = error instanceof Error ? error.message : 'Possible evidence could not be retrieved.';
  } finally {
    evidenceSuggestionsBusy = false;
  }
}
async function improveWithAI() {
  if ((data.aiRequiresConsent && !aiConsent) || !current || !draft || !data.aiProviderAvailable) return;
  if (!(await persist('draft'))) return;
  busy = true; errorMessage = ''; notice = '';
  try {
    const response = await fetch('/api/ai/improve', {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({documentType:'resume',documentId:current.id,consent:true})
    });
    const result = await response.json() as {content?:Content; error?:string};
    if (!response.ok || !result.content) throw new Error(result.error ?? 'AI assistance failed.');
    aiSuggestion = result.content;
    aiSummaryAccepted = false;
    aiBulletAccepted = result.content.experience.split(/\r?\n/).map(() => false);
    aiConsent = false;
    notice = 'AI suggestions are ready. Accept only the summary and bullets you want to keep.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'AI assistance failed.'; }
  finally { busy = false; }
}
async function applyAiSuggestions() {
  if (!draft || !aiSuggestion) return;
  const lines = draft.experience.split(/\r?\n/);
  const proposed = aiSuggestion.experience.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const currentLine = lines[index];
    if (aiBulletAccepted[index] && currentLine !== undefined) lines[index] = proposed[index] ?? currentLine;
  }
  draft = {
    ...draft,
    summary: aiSummaryAccepted ? aiSuggestion.summary : draft.summary,
    experience: lines.join('\n')
  };
  aiSuggestion = null;
  aiBulletAccepted = [];
  if (await persist('draft')) notice = 'Accepted AI changes were saved as a new draft version.';
}
async function generatePagePlan() {
  if (!draft || !current) return;
  if (!(await persist('draft'))) return;
  pagePlanBusy = true; errorMessage = '';
  try {
    const response = await fetch('/api/resume-tailorings/' + current.id + '/page-plan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ targetPages: Number(pageTarget), template })
    });
    const result = await response.json() as { plan?: PagePlan; error?: string };
    if (!response.ok || !result.plan) throw new Error(result.error ?? 'Page recommendations could not be generated.');
    pagePlan = result.plan;
    pagePlanSnapshot = draft.experience;
    selectedPageRemovals = [];
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'Page recommendations could not be generated.';
  } finally {
    pagePlanBusy = false;
  }
}
async function applyPagePruning() {
  if (!draft || !pagePlan || !selectedPageRemovals.length) return;
  if (draft.experience !== pagePlanSnapshot) {
    errorMessage = 'Work history changed after the recommendations were generated. Run page optimization again before applying them.';
    return;
  }
  const remove = new Set(selectedPageRemovals);
  const lines = draft.experience.replace(/\r\n?/g, '\n').split('\n');
  draft = { ...draft, experience: lines.filter((_, index) => !remove.has(index)).join('\n') };
  const removedCount = remove.size;
  pagePlan = null;
  pagePlanSnapshot = '';
  selectedPageRemovals = [];
  if (await persist('draft')) notice = 'Removed ' + removedCount + ' selected experience bullet' + (removedCount === 1 ? '' : 's') + ' and saved a new draft version.';
}
async function persist(status:'draft'|'confirmed', reviewed = false): Promise<boolean> {
  if (!draft || !current) return false;
  busy = true; errorMessage = '';
  try {
    const response = await fetch('/api/resume-tailorings/' + current.id, {
      method:'PUT', headers:{'content-type':'application/json'},
      body:JSON.stringify({content:draft,status,reviewed,expectedVersion:current.version})
    });
    const result = await response.json() as {tailoring?:RecordItem; error?:string};
    if (!response.ok || !result.tailoring) throw new Error(result.error ?? 'Could not save the tailored resume.');
    current = result.tailoring; draft = {...result.tailoring.content}; analysis = result.tailoring.analysis; atsReport = null;
    await invalidateAll();
    return true;
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Could not save the tailored resume.'; return false; }
  finally { busy = false; }
}
async function preview(event:SubmitEvent) {
  event.preventDefault();
  if (!draft || !draft.fullName.trim() || !draft.targetTitle.trim() || !draft.targetEmployer.trim()) {
    errorMessage = 'Candidate name, target role, and employer are required.'; return;
  }
  if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
    errorMessage = 'Correct the email address before continuing.'; return;
  }
  if (await persist('draft')) { stage = 'review'; acknowledged = false; }
}
async function restoreRevision(revision:Revision) {
  if (!current || revision.documentId === '') return;
  busy = true; errorMessage = ''; notice = '';
  try {
    const response = await fetch('/api/resume-tailorings/' + revision.documentId + '/revisions/' + revision.version + '/restore', {method:'POST'});
    const result = await response.json() as {tailoring?:RecordItem; error?:string};
    if (!response.ok || !result.tailoring) throw new Error(result.error ?? 'Revision could not be restored.');
    current = result.tailoring;
    draft = {...result.tailoring.content};
    analysis = result.tailoring.analysis;
    atsReport = null;
    stage = 'edit';
    acknowledged = false;
    viewingRevision = null;
    notice = 'Version ' + revision.version + ' was restored as a new draft version ' + result.tailoring.version + '.';
    await invalidateAll();
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'Revision could not be restored.';
  } finally {
    busy = false;
  }
}
async function confirmVersion() {
  if (!acknowledged || !draft) return;
  if (await persist('confirmed', true)) { draft = null; stage = 'edit'; notice = 'Confirmed tailored resume is ready to download.'; }
}
</script>

<svelte:head>
  <title>Tailor resume · {data.job.title} · Maxer</title>
  <meta name="description" content="Create, review, and version a job-specific resume using supported facts from your confirmed profile." />
</svelte:head>
<main class="content standalone tailor-page">
  <PageHeader
    title="Job-specific resume"
    description={data.job.title + ' · ' + data.job.employerName + ' · ' + (data.job.locationText ?? 'Location not disclosed')}
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/applications">Applications</a>
    <a  class="quiet-button" href={'/cover-letters/' + data.job.id}>Cover letter</a>
    {#if current}<Badge  tone={current.status === 'confirmed' ? 'success' : 'warning'}>{current.status === 'confirmed' ? 'Confirmed version' : 'Draft saved'}</Badge>{/if}
    </svelte:fragment>
  </PageHeader>

  <div class="tailor-integrity-note">
    <Icon name="verified_user" size={18} />
    <p><strong>Confirmed experience only.</strong> Maxer prioritizes existing facts against this posting. Optional AI editing cannot add qualifications, metrics, employers, dates, or achievements that are not supported by your confirmed profile.</p>
  </div>

  <nav class="document-workflow-nav" aria-label="Tailored resume workflow">
    <a href="#tailor-resume-design"><span>01</span>Design</a>
    <a href="#tailor-job-posting"><span>02</span>Job details</a>
    <a href="#tailor-profile-match"><span>03</span>Evidence</a>
    <a href="#tailor-resume-editor"><span>04</span>Edit draft</a>
    <a href="#tailor-resume-review"><span>05</span>Final review</a>
    <a href="#tailor-version-history"><span>06</span>Versions</a>
  </nav>
  <DisclosureSection id="tailor-resume-design" title="More options" summary="Choose a template and tailoring intensity" tier="more">
<section class="panel section">
    <h2>Resume design</h2>
    <label>Export template
      <select bind:value={template}>
        <option value="ats">ATS Classic</option>
        <option value="modern">Modern Teal</option>
        <option value="compact">Compact</option>
        <option value="executive">Executive</option>
      </select>
    </label>
    <p class="fine-print">PDF and DOCX exports use the selected single-column, text-based template.</p>
    <label>CJK regional glyph style
      <select bind:value={cjkLocale}>
        <option value="auto">Automatic detection</option>
        <option value="ja">Japanese</option>
        <option value="zh-Hans">Simplified Chinese</option>
        <option value="zh-Hant">Traditional Chinese</option>
        <option value="ko">Korean</option>
      </select>
    </label>
    <p class="fine-print">Choose a region when a name or Han-only text is ambiguous. This changes PDF glyph forms only.</p>
  </section>
</DisclosureSection>
  <p><a class="text-link" href={'/cover-letters/' + data.job.id}>Create a cover letter for this job</a></p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if !data.hasConfirmedProfile}
    <section class="panel"><h2>Confirm your resume profile first</h2><a class="primary" href="/resumes">Review resume profile</a></section>
  {:else}
    <DisclosureSection id="tailor-job-posting" title="More options" summary="Inspect the source posting and its requirements" tier="more">
<section class="panel section">
      <h2>Job posting</h2>
      <label>Tailoring intensity
        <select bind:value={intensity} disabled={busy}>
          <option value="standard">Standard · prioritize clear, direct matches</option>
          <option value="extreme">Aggressive keyword emphasis · prioritize related confirmed facts</option>
        </select>
      </label>
      <p class="fine-print">Aggressive keyword emphasis prioritizes related skills already in your profile. It does not add skills, experience, qualifications, dates, or achievements you have not confirmed.</p>
      {#if data.job.descriptionText}<p class="muted">Saved job description available for relevance matching.</p>{:else}<p class="muted">No job description is saved. Matching will use the job title only.</p>{/if}
    </section>
</DisclosureSection>
    <div class="job-actions">
      <button class="primary" type="button" onclick={generate} disabled={busy}>{busy ? 'Generating…' : 'Generate job-specific draft'}</button>
    </div>
    {#if analysis}
      <DisclosureSection id="tailor-profile-match" title="Advanced match analysis" summary="Inspect evidence, missing terms, and requirement coverage" tier="advanced" description="A missing term is not proof that you lack a qualification. Tailoring may only use facts already confirmed in your profile.">
<section class="panel section">
        <h2>Profile match analysis</h2>
        <p class="fine-print">Tailoring mode: {(analysis.intensity ?? 'standard') === 'extreme' ? 'Extreme' : 'Standard'}</p>
        <h3>Confirmed skills found in posting</h3><p>{analysis.matchedSkills.join(' · ') || 'No exact matches found.'}</p>
        <h3>Other confirmed skills</h3><p>{analysis.otherProfileSkills.join(' · ') || 'None'}</p>
        <h3>Posting terms not found in profile</h3>
        <p>{analysis.jobTermsNotFoundInProfile.join(' · ') || 'No tracked gaps found.'}</p>
        {#if analysis.requirements}
        <div class="requirement-review">
          <h3>What the posting asks for</h3>
          <div class="requirement-grid">
            {#if analysis.requirements.required.length}
              <section><h4>Required</h4><ul>{#each analysis.requirements.required as item}<li>{item}</li>{/each}</ul></section>
            {/if}
            {#if analysis.requirements.preferred.length}
              <section><h4>Preferred</h4><ul>{#each analysis.requirements.preferred as item}<li>{item}</li>{/each}</ul></section>
            {/if}
            {#if analysis.requirements.responsibilities.length}
              <section><h4>Responsibilities</h4><ul>{#each analysis.requirements.responsibilities as item}<li>{item}</li>{/each}</ul></section>
            {/if}
            {#if analysis.requirements.experience.length}
              <section><h4>Experience</h4><ul>{#each analysis.requirements.experience as item}<li>{item}</li>{/each}</ul></section>
            {/if}
          </div>
        </div>
      {/if}
      {#if analysis.experienceEvidence?.length}
        <h3>Experience evidence prioritized for this job</h3>
        <p class="fine-print">Existing achievement bullets are reordered within their original lists. The employer, role, dates, and underlying facts are preserved.</p>
        <ol>
          {#each analysis.experienceEvidence.slice(0, 12) as item}
            <li><strong>{item.text}</strong>
              {#if item.matchedRequirements.length}<p class="fine-print">Relevant to: {item.matchedRequirements.join(' · ')}</p>{:else}<p class="fine-print">Retained from your profile; no direct requirement match was detected.</p>{/if}
            </li>
          {/each}
        </ol>
      {/if}
      {#if analysis.requirementCoverage?.length}
        <h3>Requirement coverage</h3>
        <p class="fine-print">Only confirmed profile evidence counts as supported. Unsupported requirements remain gaps rather than being turned into resume claims.</p>
        <ul>
          {#each analysis.requirementCoverage as item}
            <li><strong>{item.status === 'unknown' ? 'Needs confirmation' : item.supported ? 'Supported' : 'Not supported'}:</strong> {item.requirement}
              {#if item.evidence.length}<p class="fine-print">{item.evidence.join(' · ')}</p>{/if}
            </li>
          {/each}
        </ul>
      {/if}
      <section class="requirement-review">
        <h3>Possible evidence from your confirmed profile</h3>
        <p class="fine-print">Semantic retrieval can find related resume entries, but similarity does not establish that you meet a requirement. Every suggestion needs your confirmation and never changes the supported/unsupported assessment.</p>
        <button class="secondary" type="button" onclick={findPossibleResumeEvidence} disabled={evidenceSuggestionsBusy || !data.job.descriptionText || !(analysis?.requirementCoverage ?? []).some(item => item.status === "unknown" && item.category !== "eligibility")}>{evidenceSuggestionsBusy ? "Searching profile evidence…" : "Find possible resume evidence"}</button>
        {#if evidenceSuggestionsError}<p class="error" role="alert">{evidenceSuggestionsError}</p>{/if}
        {#if evidenceSuggestions.length}
          <ul>
            {#each evidenceSuggestions as suggestion}
              <li><strong>Possibly supported by:</strong> {suggestion.entryLabel} <span class="fine-print">({Math.round(suggestion.similarity * 100)}% semantic similarity)</span>
                <p class="fine-print">Possible evidence for “{suggestion.requirement}”. Source: “{suggestion.sourceQuote}”. Confirm the underlying experience in your profile before using it.</p>
                <a class="secondary" href="/resumes">Review and confirm profile evidence</a>
              </li>
            {/each}
          </ul>
        {:else if !evidenceSuggestionsBusy && !evidenceSuggestionsError}
          <p class="fine-print">No possible matches have been requested yet. Only unresolved requirements marked “Needs confirmation” are sent for local similarity matching.</p>
        {/if}
      </section>

      <section class="requirement-review">
        <h3>Quote-checked requirement extraction</h3>
        <p class="fine-print">Local AI may supplement the deterministic parser. Each extracted item must include a verbatim source quote; invalid or unquoted output is discarded. This is a reading aid, not a qualification decision.</p>
        <button class="secondary" type="button" onclick={runRequirementExtraction} disabled={requirementExtractionBusy || !data.job.descriptionText}>{requirementExtractionBusy ? "Extracting…" : "Run local quote-checked extraction"}</button>
        {#if requirementExtractionError}<p class="error" role="alert">{requirementExtractionError}</p>{/if}
        {#if requirementExtraction}
          <p class="fine-print">{requirementExtraction.source === "local-ai" ? "Local AI output accepted only after source-quote validation." : "Local AI unavailable or output invalid; deterministic parser fallback used."} · {requirementExtraction.requirements.length} quoted items · parser {requirementExtraction.parserVersion}</p>
          <ul>
            {#each requirementExtraction.requirements.slice(0, 40) as item, index}
              <li><strong>{item.requirement}</strong> <span class="fine-print">({item.category})</span><blockquote>{item.sourceQuote}</blockquote></li>
            {/each}
          </ul>
        {/if}
      </section>
      <p class="fine-print">A missing term is not a skill to add. Include it only if it accurately describes your experience. Related terms may rank verified skills higher, but they never create qualifications or claims.</p>
      {#if analysis.changeBudget}
        <section class="requirement-review">
          <h3>Tailoring change budget</h3>
          <p class="fine-print">Moved {analysis.changeBudget.changedUnits} of {analysis.changeBudget.totalUnits} reorderable items · cap {Math.round(analysis.changeBudget.percentageLimit * 100)}% ({analysis.changeBudget.maximumChangedUnits} items).</p>
          {#each analysis.changeDiff ?? [] as change}
            <h4>{change.section === 'skills' ? 'Skills' : 'Experience'} · base versus tailored</h4>
            <DocumentDiff before={change.before} after={change.after} />
          {/each}
        </section>
      {/if}
      <section class="requirement-review">
        <h3>ATS compatibility lint</h3>
        <p class="fine-print">Maxer exports the selected PDF template, extracts the PDF text again, and checks text retention, reading order, headings, dates, and embedded font information.</p>
        <button class="secondary" type="button" onclick={runAtsLint} disabled={atsLintBusy || !current}>{atsLintBusy ? 'Checking PDF…' : 'Run ATS compatibility check'}</button>
        {#if atsReport}
          <p><strong>ATS compatibility score: {atsReport.score}/100</strong> · {atsReport.pageCount} page(s)</p>
          <p class="fine-print">Text retained {atsReport.textCoverage}% · Reading order {atsReport.readingOrder}% · Embedded fonts {atsReport.fonts.embedded ? 'detected' : 'not detected'} · {atsReport.fonts.families.join(', ') || 'No font families recognized'}</p>
          {#if atsReport.headings.missing.length}<p class="fine-print">Missing headings: {atsReport.headings.missing.join(', ')}</p>{/if}
          {#if atsReport.dates.missing.length}<p class="fine-print">Missing dates: {atsReport.dates.missing.join(', ')}</p>{/if}
          {#if atsReport.missingTokens.length}<p class="fine-print">Text diff — missing: {atsReport.missingTokens.join(', ')}</p>{/if}
          {#if atsReport.extraTokens.length}<p class="fine-print">Text diff — extra: {atsReport.extraTokens.join(', ')}</p>{/if}
          {#each atsReport.warnings as warning}<p class="fine-print">{warning}</p>{/each}
        {/if}
        {#if current}
          <a class="text-link" href={'/api/resume-tailorings/' + current.id + '/evidence-graph?format=csv'}>Download requirement-to-evidence traceability sheet (CSV)</a>
        {/if}
      </section>
      <section class="requirement-review">
        <h3>Repeated unknown skills</h3>
        <p class="fine-print">Skills missing from three or more separate postings are listed for one-tap review. Confirm only the skills you genuinely have; no profile changes happen until you click Confirm.</p>
        {#if skillSuggestions.length}
          {#each skillSuggestions as suggestion}
            <div class="source-row">
              <div><strong>{suggestion.skill}</strong><small>Appeared as missing in {suggestion.jobCount} postings · {suggestion.jobTitles.join(' · ')}</small></div>
              <button class="secondary" type="button" onclick={() => confirmUnknownSkill(suggestion.skill)} disabled={busy}>Confirm skill</button>
            </div>
          {/each}
        {:else}
          <p class="fine-print">No repeated unknown skills currently meet the three-posting threshold.</p>
        {/if}
      </section>
      <section class="requirement-review">
        <h3>Reusable reviewed snippets</h3>
        <p class="fine-print">Save an exact excerpt from a confirmed resume entry. Source hashes are checked each time, and a changed source must be reviewed before reuse.</p>
        {#each analysis.experienceEvidence ?? [] as item}
          {#if item.sourceEntryId}
            {@const sourceEntryId = item.sourceEntryId}
            <div class="source-row">
              <div>
                <strong>{item.text}</strong>
                <label class="check-option"><input type="checkbox" bind:checked={snippetReviewed[sourceEntryId]} /> I reviewed this exact source excerpt.</label>
              </div>
              <button class="secondary" type="button" onclick={() => saveSnippet(sourceEntryId, item.text)} disabled={busy || !snippetReviewed[sourceEntryId]}>Save snippet</button>
            </div>
          {/if}
        {/each}
        {#each snippets as snippet (snippet.id)}
          <div class="source-row">
            <div>
              <strong>{snippet.snippetText}</strong>
              <small>{snippet.stale ? 'Stale source · review the source diff before reuse' : 'Source verified · reviewed ' + new Date(snippet.reviewedAt).toLocaleDateString()}</small>
              {#if snippet.stale}
                <DocumentDiff before={snippet.previousSourceText} after={snippet.currentSourceText} />
                {#if snippet.sourceMissing}
                  <p class="fine-print">The original source entry could not be located. This snippet cannot be refreshed safely.</p>
                {:else}
                  <button class="secondary" type="button" onclick={() => refreshSnippet(snippet.id)} disabled={busy}>I reviewed the diff — refresh source hash</button>
                {/if}
              {:else}
                <button class="secondary" type="button" onclick={() => reuseSnippet(snippet.id)} disabled={busy}>Use in this draft</button>
              {/if}
            </div>
          </div>
        {/each}
        {#if snippets.length === 0}<p class="fine-print">No reusable snippets saved yet.</p>{/if}
      </section>
      </section>
      </DisclosureSection>
    {/if}
    {#if current?.status === 'confirmed' && !draft}
      <section class="panel section">
        {#if current.stale.isStale}
          <section class="application-preparation" role="status">
            <strong>This tailoring may be out of date.</strong>
            <p class="fine-print">{#if current.stale.sourceSnapshotPurged}The stored source-profile snapshot was purged by your retention settings. {:else if current.stale.profileChanged}Your confirmed resume profile changed. {/if}{#if current.stale.jobChanged}The job posting changed since this tailoring was created. {/if}Review the current requirements or generate a fresh tailoring before relying on its coverage analysis.</p>
          </section>
        {/if}
        <p class="eyebrow">CONFIRMED VERSION</p><h2>{current.content.targetTitle}</h2>
        <p class="fine-print">Version {current.version} · Confirmed {new Date(current.updatedAt).toLocaleString()}</p>
        <div class="job-actions">
          <a class="primary" href={'/api/resume-tailorings/' + current.id + '/export'}>Download TXT</a>
          <a class="secondary" href={'/api/resume-tailorings/' + current.id + '/export?format=pdf&template=' + template + (cjkLocale === 'auto' ? '' : '&cjkLocale=' + cjkLocale)}>Download PDF</a>
          <a class="secondary" href={'/api/resume-tailorings/' + current.id + '/export?format=docx&template=' + template}>Download DOCX</a>
          <button class="secondary" type="button" onclick={startEdit}>Edit this version</button>
        </div>
      </section>
    {/if}
    {#if draft && current && stage === 'edit'}
      <section class="panel section" id="tailor-resume-editor">
        <p class="eyebrow">STEP 1 OF 2 · EDIT DRAFT</p><h2>Review tailored content</h2>
        <p class="muted">Matched skills and experience bullets are prioritized within the displayed change budget. Work history, education, and certifications remain grounded in the confirmed profile. Edit only what is accurate.</p>
        <form class="compact-form" onsubmit={preview}>
          <label for="tailor-name">Full name</label><input id="tailor-name" bind:value={draft.fullName} maxlength="90" required />
          <label for="tailor-email">Email</label><input id="tailor-email" type="email" bind:value={draft.email} maxlength="254" />
          <label for="tailor-phone">Phone</label><input id="tailor-phone" bind:value={draft.phone} maxlength="40" />
          <label for="tailor-location">Location</label><input id="tailor-location" bind:value={draft.location} maxlength="100" />
          <label for="tailor-title">Target role</label><input id="tailor-title" bind:value={draft.targetTitle} maxlength="250" required />
          <label for="tailor-employer">Target employer</label><input id="tailor-employer" bind:value={draft.targetEmployer} maxlength="200" required />
          <label for="tailor-summary">Professional summary</label><textarea id="tailor-summary" bind:value={draft.summary} rows="5" maxlength="5000"></textarea>
          <label for="tailor-skills">Skills</label><textarea id="tailor-skills" bind:value={draft.skills} rows="6" maxlength="5000"></textarea>
          <label for="tailor-experience">Work history</label><textarea id="tailor-experience" bind:value={draft.experience} rows="8" maxlength="12000"></textarea>
          <label for="tailor-education">Education</label><textarea id="tailor-education" bind:value={draft.education} rows="5" maxlength="8000"></textarea>
          <label for="tailor-certs">Certifications and licenses</label><textarea id="tailor-certs" bind:value={draft.certifications} rows="5" maxlength="8000"></textarea>
          <h3>Location and professional links</h3>
          <div class="form-grid">
            <label>City<input bind:value={draft.city} maxlength="100" /></label>
            <label>State / province<input bind:value={draft.state} maxlength="100" /></label>
            <label>Postal code<input bind:value={draft.postalCode} maxlength="24" /></label>
          </div>
          <label>Country<input bind:value={draft.country} maxlength="100" /></label>
          <div class="form-grid">
            <label>LinkedIn URL<input type="url" bind:value={draft.linkedinUrl} maxlength="2048" /></label>
            <label>Portfolio URL<input type="url" bind:value={draft.portfolioUrl} maxlength="2048" /></label>
            <label>GitHub URL<input type="url" bind:value={draft.githubUrl} maxlength="2048" /></label>
          </div>
          <label>Other professional links<textarea bind:value={draft.otherLinks} rows="3" maxlength="5000"></textarea></label>
          <h3>Additional sections</h3>
          <label>Projects and selected work<textarea bind:value={draft.projects} rows="5" maxlength="12000"></textarea></label>
          <label>Volunteer experience<textarea bind:value={draft.volunteerExperience} rows="4" maxlength="8000"></textarea></label>
          <label>Awards and honors<textarea bind:value={draft.awards} rows="3" maxlength="5000"></textarea></label>
          <label>Languages<textarea bind:value={draft.languages} rows="3" maxlength="3000"></textarea></label>
          <button class="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Continue to final review'}</button>
          <button class="secondary" type="button" onclick={() => persist('draft')} disabled={busy}>Save draft changes</button>
        </form>
        <section class="application-preparation">
          <h3>Page-length optimization</h3>
          <p class="fine-print">Choose a one-page or two-page target. Maxer renders the current resume, ranks lower-relevance or overlapping bullets against the posting, and proposes removals without changing your draft.</p>
          <label for="resume-page-target">Target length</label>
          <select id="resume-page-target" bind:value={pageTarget}>
            <option value="1">One page</option>
            <option value="2">Two pages</option>
          </select>
          <button class="secondary" type="button" onclick={generatePagePlan} disabled={busy || pagePlanBusy}>
            {pagePlanBusy ? 'Analyzing…' : 'Generate page recommendations'}
          </button>
          {#if pagePlan}
            <p class="fine-print">Current rendered length: {pagePlan.currentPages} page(s). Removing every suggested bullet would produce {pagePlan.projectedPages} page(s).</p>
            {#if pagePlan.suggestions.length}
              <p class="fine-print">Select the bullets you approve removing. Recommendations are not applied until you confirm below.</p>
              {#each pagePlan.suggestions as item}
                <label class="check-option">
                  <input type="checkbox" bind:group={selectedPageRemovals} value={item.lineIndex} />
                  Remove “{item.text}” ({item.relevanceScore}/100 relevance)
                  <span class="fine-print">{item.reason}</span>
                </label>
              {/each}
              <button class="secondary" type="button" onclick={applyPagePruning} disabled={busy || !selectedPageRemovals.length}>Apply selected removals</button>
            {:else}
              <p class="fine-print">{pagePlan.reachedTarget ? 'The resume already meets this page target. No bullets need removal.' : 'No additional bullets can be recommended safely. Each role retains at least one experience bullet.'}</p>
            {/if}
            {#if !pagePlan.reachedTarget && pagePlan.suggestions.length}
              <p class="fine-print">The available recommendations cannot safely reach the selected page target without removing the remaining evidence for at least one role.</p>
            {/if}
          {/if}
        </section>
        {#if data.aiProviderAvailable}
          <div class="section">
            <p class="eyebrow">{data.aiProviderLabel === 'Local AI' ? 'ON-DEVICE AI' : 'OPTIONAL EXTERNAL AI'}</p>
            {#if data.aiProviderLabel === 'Local AI'}
              <p class="fine-print">Runs on this device. Your resume, job description, and draft stay on this device. {#if data.aiSearchEnabled}Your optional local SearXNG connection may add employer and role context; it does not send your resume to the search provider.{:else}No search results are sent to the model.{/if} The model unloads after a short idle period.</p>
              <button class="secondary" type="button" onclick={improveWithAI} disabled={busy}>Improve draft with local AI</button>
            {:else}
              <p class="fine-print">If you consent, Maxer sends only relevant profile evidence (summary, skills, experience, education, certifications, projects, volunteer experience, awards, and languages), the job posting, and editable resume sections (summary, skills, and experience) to OpenAI. Your name, email, phone, address, links, education, certifications, and other protected document fields are kept local and reattached after the response. No search results are sent for resume editing. The exact request is recorded by provider, data categories, payload hash, and outcome. Nothing is sent until you check the box and click the button.</p>
              <label class="check-option"><input type="checkbox" bind:checked={aiConsent} /> I consent to send these details to OpenAI for this one request.</label>
              <button class="secondary" type="button" onclick={improveWithAI} disabled={busy || !aiConsent}>Improve draft with AI</button>
            {/if}
          </div>
        {/if}
        {#if aiSuggestion}
          <section class="application-preparation" aria-live="polite">
            <h3>Review AI suggestions</h3>
            <p class="fine-print">Each experience bullet was generated and checked separately. A second factual-audit pass required profile evidence quotes; this reduces unsupported claims but does not replace your review.</p>
            {#if aiSuggestion.summary !== draft.summary}
              <label class="check-option"><input type="checkbox" bind:checked={aiSummaryAccepted} /> Accept the suggested professional summary</label>
              <DocumentDiff before={draft.summary} after={aiSuggestion.summary} />
            {/if}
            {#each aiBulletChanges as item, index}
              <div class="application-preparation">
                <label class="check-option"><input type="checkbox" bind:checked={aiBulletAccepted[item.lineIndex]} /> Accept this experience bullet</label>
                <DocumentDiff before={item.original} after={item.proposed} />
              </div>
            {/each}
            {#if aiSuggestion.summary === draft.summary && aiBulletChanges.length === 0}
              <p class="fine-print">The AI did not produce any changes to the summary or experience bullets.</p>
            {/if}
            <div class="job-actions">
              <button class="primary" type="button" onclick={applyAiSuggestions} disabled={busy}>Save accepted suggestions</button>
              <button class="secondary" type="button" onclick={() => aiSuggestion = null} disabled={busy}>Discard suggestions</button>
            </div>
          </section>
        {/if}
      </section>
    {:else if draft && current && stage === 'review'}
      <section class="panel section" id="tailor-resume-review">
        <p class="eyebrow">STEP 2 OF 2 · FINAL REVIEW</p><h2>Confirm this tailored resume</h2>
        <p><strong>{draft.fullName}</strong></p><p>{[draft.email,draft.phone,draft.location].filter(Boolean).join(' · ')}</p>
        <h3>{draft.targetTitle} · {draft.targetEmployer}</h3>
        <h3>Professional summary</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.summary || 'Not provided'}</pre>
        <h3>Skills</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.skills || 'Not provided'}</pre>
        <h3>Work history</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.experience || 'Not provided'}</pre>
        <h3>Education</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.education || 'Not provided'}</pre>
        <h3>Certifications and licenses</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.certifications || 'Not provided'}</pre>
        <h3>Projects and selected work</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.projects || 'Not provided'}</pre>
        <h3>Volunteer experience</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.volunteerExperience || 'Not provided'}</pre>
        <h3>Awards and honors</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.awards || 'Not provided'}</pre>
        <h3>Languages</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{draft.languages || 'Not provided'}</pre>
        <h3>Professional links</h3><p>{[draft.linkedinUrl,draft.portfolioUrl,draft.githubUrl].filter(Boolean).join(' · ') || draft.otherLinks || 'Not provided'}</p>
        <label class="check-option"><input type="checkbox" bind:checked={acknowledged} /> I reviewed this job-specific version and confirm every statement is accurate.</label>
        <div class="job-actions">
          <button class="secondary" type="button" onclick={() => {stage='edit';acknowledged=false;}} disabled={busy}>Back to edit</button>
          <button class="primary" type="button" onclick={confirmVersion} disabled={busy || !acknowledged}>{busy ? 'Saving…' : 'Confirm tailored resume'}</button>
        </div>
      </section>
    {/if}
    {#if revisions.length}
      <DisclosureSection id="tailor-version-history" title="Advanced" summary="View and restore previous tailored drafts" tier="advanced" description="Restoring a version creates a draft and does not submit or send it.">
<section class="section">
        <p class="eyebrow">IMMUTABLE REVISIONS</p><h2>Document version history</h2>
        <p class="muted">Every saved change is preserved. Restoring a version creates a new draft and never overwrites history.</p>
        <div class="job-list">
          {#each data.tailorings as item (item.id)}
            <article class="job-card">
              <div class="job-main"><h3>{item.content.targetTitle} · {item.content.targetEmployer}</h3><p class="fine-print">Current version {item.version} · {item.status}</p></div>
              <div class="version-list">
                {#each revisions.filter((revision) => revision.documentId === item.id) as revision (revision.id)}
                  <div class="source-row">
                    <div><strong>Version {revision.version} · {revision.status}</strong><small>{new Date(revision.createdAt).toLocaleString()} · {revision.changeNote ?? 'Saved revision'}</small></div>
                    <div class="job-actions">
                      <button class="quiet-button" type="button" onclick={() => viewingRevision = revision}>View</button>
                      {#if revision.status === 'confirmed'}
                        <a class="text-link" href={'/api/resume-tailorings/' + revision.documentId + '/export?format=pdf&version=' + revision.version + '&template=' + template + (cjkLocale === 'auto' ? '' : '&cjkLocale=' + cjkLocale)}>PDF</a>
                        <a class="text-link" href={'/api/resume-tailorings/' + revision.documentId + '/export?format=docx&version=' + revision.version + '&template=' + template}>DOCX</a>
                      {/if}
                      <button class="secondary" type="button" onclick={() => restoreRevision(revision)} disabled={busy}>Restore as draft</button>
                    </div>
                  </div>
                {/each}
              </div>
            </article>
          {/each}
        </div>
      </section>
</DisclosureSection>
    {/if}
    {#if viewingRevision}
      {@const selectedRevision = viewingRevision}
      {#if selectedRevision}
      <section class="panel section">
        <p class="eyebrow">READ-ONLY SNAPSHOT · VERSION {selectedRevision.version}</p>
        <h2>{selectedRevision.content.targetTitle} · {selectedRevision.content.targetEmployer}</h2>
        <p class="fine-print">{selectedRevision.status} · {new Date(selectedRevision.createdAt).toLocaleString()} · {selectedRevision.changeNote ?? 'Saved revision'}</p>
        <h3>{selectedRevision.content.fullName}</h3>
        <h3>Professional summary</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{selectedRevision.content.summary || 'Not provided'}</pre>
        <h3>Skills</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{selectedRevision.content.skills || 'Not provided'}</pre>
        <h3>Work history</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{selectedRevision.content.experience || 'Not provided'}</pre>
        <h3>Education</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{selectedRevision.content.education || 'Not provided'}</pre>
        <h3>Certifications</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{selectedRevision.content.certifications || 'Not provided'}</pre>
        <div class="job-actions"><button class="secondary" type="button" onclick={() => viewingRevision = null}>Close snapshot</button><button class="primary" type="button" onclick={() => restoreRevision(selectedRevision)} disabled={busy}>Restore as draft</button></div>
      </section>
      {/if}
    {/if}
  {/if}
</main>

<style>
  .tailor-page { display: grid; gap: 15px; }
  .tailor-page :global(.ui-page-header) { margin-bottom: 0; }
  .tailor-page :global(.ui-page-description) { max-width: 760px; }
  .tailor-integrity-note { display: grid; grid-template-columns: 28px minmax(0,1fr); align-items: center; gap: 9px; padding: 12px 14px; border: 1px solid color-mix(in srgb,var(--mx-success) 28%,var(--mx-border)); border-radius: 12px; background: var(--mx-success-soft); }
  .tailor-integrity-note > :global(.material-symbols-outlined) { color: var(--mx-success); }
  .tailor-integrity-note p { margin: 0; color: var(--mx-text); font-size: 11px; line-height: 1.5; }
  .tailor-integrity-note strong { color: var(--mx-success); }
  .document-workflow-nav { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; border: 1px solid var(--mx-border); border-radius: 13px; background: var(--mx-surface-muted); }
  .document-workflow-nav a { display: inline-flex; min-height: 44px; align-items: center; gap: 6px; padding: 6px 9px; border-radius: 8px; color: var(--mx-muted); font-size: 10px; font-weight: 750; text-decoration: none; }
  .document-workflow-nav a:hover { background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .document-workflow-nav a span { color: var(--mx-accent-strong); font-size: 10px; font-weight: 900; font-variant-numeric: tabular-nums; }
  .tailor-page :global(#tailor-resume-design),.tailor-page :global(#tailor-job-posting),.tailor-page :global(#tailor-profile-match),.tailor-page #tailor-resume-editor,.tailor-page #tailor-resume-review,.tailor-page :global(#tailor-version-history) { scroll-margin-top: 24px; }
  .tailor-page .panel { border-color: var(--mx-border); background: var(--mx-surface); color: var(--mx-text); }
  .tailor-page .requirement-review { border-color: var(--mx-border); }
  .tailor-page .requirement-grid section { min-width: 0; }
  @media (max-width: 700px) {
    .tailor-page :global(.ui-page-actions) { width: 100%; }
    .tailor-page :global(.ui-page-actions a) { flex: 1; }
    .document-workflow-nav { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .document-workflow-nav a { flex: 0 0 auto; }
  }
</style>
