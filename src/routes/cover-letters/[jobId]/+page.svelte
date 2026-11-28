<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import DocumentDiff from '#lib/components/ui/DocumentDiff.svelte';
import { invalidateAll } from '$app/navigation';
import type { PageData } from './$types.js';
export let data: PageData;
type Content = { fullName:string; email:string; phone:string; location:string; recipient:string; subject:string; greeting:string; opening:string; body:string; closing:string; signOff:string };
type EvidenceCard = { id:string; requirement:string; evidence:string; source:string };
type Analysis = { matchedSkills:string[]; jobTermsNotFoundInProfile:string[]; hasJobDescription:boolean; hasProfileSummary:boolean; tone?:'formal'|'conversational'; targetWords?:250|300|350; wordCount?:number; belowTarget?:boolean; priorityRequirements?:string[]; evidenceParagraphs?:string[]; selectedEvidenceIds?:string[]; evidenceMap?:Array<{requirement:string;evidence:string;source:string;sourceEntryId?:string}> };
type Letter = { id:string; status:'draft'|'confirmed'; version:number; content:Content; analysis:Analysis; updatedAt:string; stale:{profileChanged:boolean;jobChanged:boolean;sourceSnapshotPurged:boolean;isStale:boolean} };
type Revision = { id:string; documentId:string; version:number; status:'draft'|'confirmed'; content:Content; changeNote:string|null; createdAt:string };
let current: Letter | null = data.coverLetters[0] ?? null;
let draft: Content | null = current?.status === 'draft' ? {...current.content} : null;
let analysis: Analysis | null = current?.analysis ?? null;
let stage:'edit'|'review' = 'edit';
let acknowledged = false;
let busy = false;
let errorMessage = '';
let notice = '';
let revisions: Revision[] = data.revisions;
let viewingRevision: Revision | null = null;
let aiConsent = false;
let aiSuggestion: Content | null = null;
let aiSectionAccepted = { opening: false, body: false, closing: false };
let tone: 'formal'|'conversational' = 'formal';
let cjkLocale: 'auto' | 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant' = 'auto';
let targetWords: 250|300|350 = 300;
let selectedEvidenceIds: string[] = data.evidenceCards.slice(0, 2).map((item: EvidenceCard) => item.id);
$: revisions = data.revisions;
$: {
  const valid = selectedEvidenceIds.filter((id) => data.evidenceCards.some((card: EvidenceCard) => card.id === id));
  if (valid.length !== selectedEvidenceIds.length) {
    selectedEvidenceIds = [...valid, ...data.evidenceCards
      .filter((card: EvidenceCard) => !valid.includes(card.id))
      .slice(0, Math.max(0, 2 - valid.length))
      .map((card: EvidenceCard) => card.id)].slice(0, 3);
  }
}

async function generate() {
  if (data.evidenceCards.length < 2 || selectedEvidenceIds.length < 2 || selectedEvidenceIds.length > 3) {
    errorMessage = 'Select two or three supported evidence cards before generating the letter.'; return;
  }
  busy = true; errorMessage = ''; notice = '';
  try {
    const response = await fetch('/api/jobs/' + data.job.id + '/cover-letter', {method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({tone,targetWords,evidenceEntryIds:selectedEvidenceIds})});
    const result = await response.json() as {coverLetter?:Letter; error?:string};
    if (!response.ok || !result.coverLetter) throw new Error(result.error ?? 'Cover letter could not be generated.');
    current = result.coverLetter; draft = {...result.coverLetter.content}; analysis = result.coverLetter.analysis;
    aiSuggestion = null; stage = 'edit'; acknowledged = false;
    await invalidateAll();
    notice = 'Draft generated from your confirmed profile. Add a real example and review every statement.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Cover letter could not be generated.'; }
  finally { busy = false; }
}
async function improveWithAI() {
  if ((data.aiRequiresConsent && !aiConsent) || !current || !draft || !data.aiProviderAvailable) return;
  if (!(await persist('draft'))) return;
  busy = true; errorMessage = ''; notice = '';
  try {
    const response = await fetch('/api/ai/improve', {
      method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({documentType:'cover_letter',documentId:current.id,consent:true})
    });
    const result = await response.json() as {content?:Content; error?:string};
    if (!response.ok || !result.content) throw new Error(result.error ?? 'AI assistance failed.');
    aiSuggestion = result.content;
    aiSectionAccepted = { opening: false, body: false, closing: false };
    aiConsent = false;
    notice = 'AI suggestions are ready. Review and accept each section separately.';
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'AI assistance failed.'; }
  finally { busy = false; }
}
async function applyAiSuggestions() {
  if (!draft || !aiSuggestion) return;
  draft = {
    ...draft,
    opening: aiSectionAccepted.opening ? aiSuggestion.opening : draft.opening,
    body: aiSectionAccepted.body ? aiSuggestion.body : draft.body,
    closing: aiSectionAccepted.closing ? aiSuggestion.closing : draft.closing
  };
  aiSuggestion = null;
  if (await persist('draft')) notice = 'Accepted AI sections were saved as a new draft version.';
}
async function persist(status:'draft'|'confirmed', reviewed = false):Promise<boolean> {
  if (!draft || !current) return false;
  busy = true; errorMessage = '';
  try {
    const response = await fetch('/api/cover-letters/' + current.id, {
      method:'PUT', headers:{'content-type':'application/json'},
      body:JSON.stringify({content:draft,status,reviewed,expectedVersion:current.version})
    });
    const result = await response.json() as {coverLetter?:Letter; error?:string};
    if (!response.ok || !result.coverLetter) throw new Error(result.error ?? 'Cover letter could not be saved.');
    current = result.coverLetter; draft = {...result.coverLetter.content}; analysis = result.coverLetter.analysis;
    await invalidateAll();
    return true;
  } catch (error) { errorMessage = error instanceof Error ? error.message : 'Cover letter could not be saved.'; return false; }
  finally { busy = false; }
}
async function preview(event:SubmitEvent) {
  event.preventDefault();
  if (!draft || !draft.fullName.trim() || !draft.subject.trim() || !draft.greeting.trim() ||
      !draft.opening.trim() || !draft.closing.trim() || !draft.signOff.trim() || !draft.recipient.trim()) {
    errorMessage = 'Complete the candidate name, recipient, subject, greeting, opening, closing, and sign-off.'; return;
  }
  if (draft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
    errorMessage = 'Correct the email address before continuing.'; return;
  }
  if (await persist('draft')) { stage = 'review'; acknowledged = false; }
}
async function restoreRevision(revision:Revision) {
  busy = true; errorMessage = ''; notice = '';
  try {
    const response = await fetch('/api/cover-letters/' + revision.documentId + '/revisions/' + revision.version + '/restore', {method:'POST'});
    const result = await response.json() as {coverLetter?:Letter; error?:string};
    if (!response.ok || !result.coverLetter) throw new Error(result.error ?? 'Revision could not be restored.');
    current = result.coverLetter;
    aiSuggestion = null;
    draft = {...result.coverLetter.content};
    analysis = result.coverLetter.analysis;
    stage = 'edit';
    acknowledged = false;
    viewingRevision = null;
    notice = 'Version ' + revision.version + ' was restored as a new draft version ' + result.coverLetter.version + '.';
    await invalidateAll();
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'Revision could not be restored.';
  } finally {
    busy = false;
  }
}
async function confirmLetter() {
  if (!acknowledged || !draft) return;
  if (await persist('confirmed', true)) { draft = null; stage = 'edit'; acknowledged = false; notice = 'Confirmed cover letter is ready to download.'; }
}
function openVersion(letter:Letter) {
  current = letter; analysis = letter.analysis; aiSuggestion = null;
  draft = letter.status === 'draft' ? {...letter.content} : null;
  stage = 'edit'; acknowledged = false; errorMessage = '';
}
</script>

<svelte:head>
  <title>Cover letter · {data.job.title} · Maxer</title>
  <meta name="description" content="Create, review, and version a cover letter from your confirmed profile and saved job details." />
</svelte:head>
<main class="content standalone cover-letter-page">
  <PageHeader
    eyebrow="DOCUMENT STUDIO"
    title="Cover letter"
    description={data.job.title + ' · ' + data.job.employerName + ' · ' + (data.job.locationText ?? 'Location not disclosed')}
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/applications">Applications</a>
    <a  class="quiet-button" href={'/tailor/' + data.job.id}>Tailor resume</a>
    {#if current}<Badge  tone={current.status === 'confirmed' ? 'success' : 'warning'}>{current.status === 'confirmed' ? 'Confirmed version' : 'Draft saved'}</Badge>{/if}
    </svelte:fragment>
  </PageHeader>

  <div class="cover-letter-integrity-note"><Icon name="verified_user" size={18} /><p><strong>Evidence-based content only.</strong> Your letter uses your confirmed profile and this saved posting. It does not invent work history, achievements, qualifications, or employer-specific details.</p></div>

  <nav class="document-workflow-nav" aria-label="Cover letter workflow">
    <a href="#cover-letter-preferences"><span>01</span>Writing preferences</a>
    <a href="#cover-letter-evidence"><span>02</span>Profile evidence</a>
    <a href="#cover-letter-editor"><span>03</span>Edit draft</a>
    <a href="#cover-letter-review"><span>04</span>Final review</a>
    <a href="#cover-letter-history"><span>05</span>Version history</a>
  </nav>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if !data.hasConfirmedProfile}
    <section class="panel section"><h2>Confirm your resume profile first</h2><p class="muted">Cover letters are based on your reviewed profile rather than guessed background details.</p><a class="primary" href="/resumes">Review resume profile</a></section>
  {:else}
    <DisclosureSection id="cover-letter-target" title="More options" summary="Review the employer and application destination" tier="more">
<section class="panel section">
      <p class="eyebrow">POSTING DETAILS</p><h2>Application target</h2>
      {#if data.job.descriptionText}<p class="muted">A saved job description is available for skill matching.</p>{:else}<p class="muted">No description is saved. The letter will use the job title and employer only.</p>{/if}
    </section>
</DisclosureSection>
    <section class="panel section" id="cover-letter-preferences">
      <h2>Writing preferences</h2>
      <div class="compact-form">
        <label for="cover-letter-tone">Tone</label>
        <select id="cover-letter-tone" bind:value={tone} disabled={busy}>
          <option value="formal">Formal and professional</option>
          <option value="conversational">Conversational and direct</option>
        </select>
        <label for="cover-letter-length">Target length</label>
        <select id="cover-letter-length" bind:value={targetWords} disabled={busy}>
          <option value={250}>250 words</option>
          <option value={300}>300 words</option>
          <option value={350}>350 words</option>
        </select>
      </div>
      <p class="fine-print">The selected length is a target, not a reason to add unsupported claims. If the confirmed profile contains limited relevant evidence, the letter stays shorter and identifies that it is below target.</p>
      <label for="cover-letter-cjk-locale">CJK regional glyph style</label>
      <select id="cover-letter-cjk-locale" bind:value={cjkLocale} disabled={busy}>
        <option value="auto">Automatic detection</option>
        <option value="ja">Japanese</option>
        <option value="zh-Hans">Simplified Chinese</option>
        <option value="zh-Hant">Traditional Chinese</option>
        <option value="ko">Korean</option>
      </select>
      <p class="fine-print">Choose a region when a name or Han-only text is ambiguous. This changes PDF glyph forms only.</p>
      <h3 id="cover-letter-evidence">Choose evidence cards</h3>
      <p class="fine-print">Select two or three supported facts from your confirmed resume. The letter is composed deterministically from these exact source entries; unselected evidence is not added.</p>
      {#if data.evidenceCards.length >= 2}
        {#each data.evidenceCards as card (card.id)}
          <label class="check-option">
            <input type="checkbox" bind:group={selectedEvidenceIds} value={card.id} disabled={busy || (!selectedEvidenceIds.includes(card.id) && selectedEvidenceIds.length >= 3)} />
            <strong>{card.requirement}</strong>
            <span class="fine-print">{card.source} · {card.evidence}</span>
          </label>
        {/each}
        <p class="fine-print">{selectedEvidenceIds.length} of 2–3 selected</p>
      {:else}
        <p class="fine-print">This posting does not currently have two distinct evidence cards supported by your confirmed profile. Add or review source evidence on the resume profile before generating an evidence-card letter.</p>
      {/if}
    </section>
    <div class="job-actions">
      <button class="primary" type="button" onclick={generate} disabled={busy || data.evidenceCards.length < 2 || selectedEvidenceIds.length < 2 || selectedEvidenceIds.length > 3}>{busy ? 'Generating…' : 'Generate evidence-card cover letter'}</button>
    </div>
    {#if analysis}
      <DisclosureSection id="cover-letter-evidence-analysis" title="More options" summary="See which profile facts support this letter" tier="more">

<section class="panel section">
        <p class="eyebrow">PROFILE MATCH</p><h2>Relevant confirmed details</h2>
        {#if analysis.wordCount !== undefined && analysis.targetWords}
          <p class="fine-print">Generated length: {analysis.wordCount} words · Target: {analysis.targetWords}{#if analysis.belowTarget} · Below target because the profile did not contain enough supported material to extend it safely.{/if}</p>
        {/if}
        {#if analysis.priorityRequirements?.length}
          <h3>Highest-priority requirements supported by your profile</h3>
          <ul>{#each analysis.priorityRequirements as requirement}<li>{requirement}</li>{/each}</ul>
        {/if}
        {#if analysis.evidenceParagraphs?.length}
          <h3>Evidence used in the letter</h3>
          {#each analysis.evidenceParagraphs as paragraph}<p>{paragraph}</p>{/each}
        {/if}
        <h3>Profile skills also found in the posting</h3><p>{analysis.matchedSkills.join(' · ') || 'No exact skill phrases matched.'}</p>
        <h3>Posting terms not found in your profile</h3><p>{analysis.jobTermsNotFoundInProfile.join(' · ') || 'No tracked terms were missing.'}</p>
        <p class="fine-print">Missing terms are not inserted into the letter. Add them only when you can support them with your actual experience.</p>
      </section>
</DisclosureSection>
    {/if}
    {#if current?.status === 'confirmed' && !draft}
      <section class="panel section">
        {#if current.stale.isStale}
          <section class="application-preparation" role="status">
            <strong>This cover letter may be out of date.</strong>
            <p class="fine-print">{#if current.stale.sourceSnapshotPurged}The stored source-profile snapshot was purged by your retention settings. {:else if current.stale.profileChanged}Your confirmed resume profile changed. {/if}{#if current.stale.jobChanged}The job posting changed since this letter was created. {/if}Review the letter and its supporting evidence before using it.</p>
          </section>
        {/if}
        <p class="eyebrow">CONFIRMED LETTER</p><h2>{current.content.subject}</h2><p class="fine-print">Version {current.version} · Confirmed {new Date(current.updatedAt).toLocaleString()}</p>
        <div class="job-actions">
          <a class="primary" href={'/api/cover-letters/' + current.id + '/export'}>Download TXT</a>
          <a class="secondary" href={'/api/cover-letters/' + current.id + '/export?format=pdf' + (cjkLocale === 'auto' ? '' : '&cjkLocale=' + cjkLocale)}>Download PDF</a>
          <a class="secondary" href={'/api/cover-letters/' + current.id + '/export?format=docx'}>Download DOCX</a>
          <button class="secondary" type="button" onclick={() => openVersion(current!)}>Edit this version</button>
        </div>
      </section>
    {/if}
    {#if draft && current && stage === 'edit'}
      <section class="panel section" id="cover-letter-editor">
        <p class="eyebrow">STEP 1 OF 2 · EDIT DRAFT</p><h2>Customize your letter</h2>
        <p class="muted">The opening names the role and employer. The body prioritizes the highest-weight posting requirements that have direct evidence in your confirmed profile. Review every example before using the letter.</p>
        <form class="compact-form" onsubmit={preview}>
          <label for="letter-name">Your name</label><input id="letter-name" bind:value={draft.fullName} maxlength="90" required />
          <label for="letter-email">Email</label><input id="letter-email" type="email" bind:value={draft.email} maxlength="254" />
          <label for="letter-phone">Phone</label><input id="letter-phone" bind:value={draft.phone} maxlength="40" />
          <label for="letter-location">Location</label><input id="letter-location" bind:value={draft.location} maxlength="100" />
          <label for="letter-recipient">Recipient</label><input id="letter-recipient" bind:value={draft.recipient} maxlength="160" required />
          <label for="letter-subject">Subject</label><input id="letter-subject" bind:value={draft.subject} maxlength="200" required />
          <label for="letter-greeting">Greeting</label><input id="letter-greeting" bind:value={draft.greeting} maxlength="200" required />
          <label for="letter-opening">Opening paragraph</label><textarea id="letter-opening" bind:value={draft.opening} rows="3" maxlength="3000" required></textarea>
          <label for="letter-body">Letter body</label><textarea id="letter-body" bind:value={draft.body} rows="9" maxlength="10000"></textarea>
          <label for="letter-closing">Closing paragraph</label><textarea id="letter-closing" bind:value={draft.closing} rows="3" maxlength="3000" required></textarea>
          <label for="letter-signoff">Sign-off</label><textarea id="letter-signoff" bind:value={draft.signOff} rows="2" maxlength="500" required></textarea>
          <button class="primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Continue to final review'}</button>
          <button class="secondary" type="button" onclick={() => persist('draft')} disabled={busy}>Save draft changes</button>
        </form>
        {#if data.aiProviderAvailable}
          <div class="section">
            <p class="eyebrow">{data.aiProviderLabel === 'Local AI' ? 'ON-DEVICE AI' : 'OPTIONAL EXTERNAL AI'}</p>
            {#if data.aiProviderLabel === 'Local AI'}
              <p class="fine-print">Runs on this device. Your resume, job description, and draft stay on this device. {#if data.aiSearchEnabled}Your optional local SearXNG connection may add employer and role context; it does not send your resume to the search provider.{:else}No search results are sent to the model.{/if} The model unloads after a short idle period.</p>
              <button class="secondary" type="button" onclick={improveWithAI} disabled={busy}>Improve draft with local AI</button>
            {:else}
              <p class="fine-print">If you consent, Maxer sends only the relevant profile evidence (summary, skills, experience, education, certifications, projects, volunteer experience, awards, and languages), the job posting, and the editable cover-letter sections (opening, body, and closing) to OpenAI. Contact details, links, and other protected document fields are kept local and reattached after the response. {#if data.aiSearchEnabled}Your enabled local SearXNG snippets are also included as untrusted context; they cannot verify candidate qualifications.{:else}No search context is included.{/if} The exact request is recorded by provider, data categories, payload hash, and outcome. Nothing is sent until you check the box and click the button.</p>
              <label class="check-option"><input type="checkbox" bind:checked={aiConsent} /> I consent to send these details to OpenAI for this one request.</label>
              <button class="secondary" type="button" onclick={improveWithAI} disabled={busy || !aiConsent}>Improve draft with AI</button>
            {/if}
          </div>
        {/if}
        {#if aiSuggestion}
          <section class="application-preparation" aria-live="polite">
            <h3>Review AI suggestions by section</h3>
            <p class="fine-print">A separate factual-audit pass checked candidate claims against verbatim profile evidence. This reduces unsupported claims but does not replace your review.</p>
            <label class="check-option"><input type="checkbox" bind:checked={aiSectionAccepted.opening} /> Accept opening</label>
            <DocumentDiff before={draft.opening} after={aiSuggestion.opening} />
            <label class="check-option"><input type="checkbox" bind:checked={aiSectionAccepted.body} /> Accept body</label>
            <DocumentDiff before={draft.body} after={aiSuggestion.body} />
            <label class="check-option"><input type="checkbox" bind:checked={aiSectionAccepted.closing} /> Accept closing</label>
            <DocumentDiff before={draft.closing} after={aiSuggestion.closing} />
            <div class="job-actions">
              <button class="primary" type="button" onclick={applyAiSuggestions} disabled={busy}>Save accepted sections</button>
              <button class="secondary" type="button" onclick={() => aiSuggestion = null} disabled={busy}>Discard suggestions</button>
            </div>
          </section>
        {/if}
      </section>
    {:else if draft && current && stage === 'review'}
      <section class="panel section" id="cover-letter-review">
        <p class="eyebrow">STEP 2 OF 2 · FINAL REVIEW</p><h2>Review the complete letter</h2>
        <div class="cover-letter-preview">
          <p><strong>{draft.fullName}</strong></p><p>{[draft.email,draft.phone,draft.location].filter(Boolean).join(' · ')}</p>
          <p>{draft.recipient}</p><p><strong>{draft.subject}</strong></p><p>{draft.greeting}</p><p>{draft.opening}</p>
          {#each draft.body.split(/\n{2,}/).filter(Boolean) as paragraph}<p>{paragraph}</p>{/each}
          <p>{draft.closing}</p><p>{draft.signOff}</p>
        </div>
        <label class="check-option"><input type="checkbox" bind:checked={acknowledged} /> I reviewed this letter and confirm that every statement is accurate and appropriate for this employer.</label>
        <div class="job-actions"><button class="secondary" type="button" onclick={() => {stage='edit';acknowledged=false;}} disabled={busy}>Back to edit</button><button class="primary" type="button" onclick={confirmLetter} disabled={busy || !acknowledged}>{busy ? 'Saving…' : 'Confirm cover letter'}</button></div>
      </section>
    {/if}
    {#if revisions.length}
      <DisclosureSection id="cover-letter-history" title="Advanced" summary="Inspect or restore earlier drafts" tier="advanced" description="Restoring a version creates a draft; it does not send the letter to an employer.">
<section class="section">
        <p class="eyebrow">IMMUTABLE REVISIONS</p><h2>Document version history</h2>
        <p class="muted">Every saved change is preserved. Restoring a version creates a new draft and never overwrites history.</p>
        <div class="job-list">
          {#each data.coverLetters as letter (letter.id)}
            <article class="job-card">
              <div class="job-main"><h3>{letter.content.subject}</h3><p class="fine-print">Current version {letter.version} · {letter.status}</p></div>
              <div class="version-list">
                {#each revisions.filter((revision) => revision.documentId === letter.id) as revision (revision.id)}
                  <div class="source-row">
                    <div><strong>Version {revision.version} · {revision.status}</strong><small>{new Date(revision.createdAt).toLocaleString()} · {revision.changeNote ?? 'Saved revision'}</small></div>
                    <div class="job-actions">
                      <button class="quiet-button" type="button" onclick={() => viewingRevision = revision}>View</button>
                      {#if revision.status === 'confirmed'}
                        <a class="text-link" href={'/api/cover-letters/' + revision.documentId + '/export?format=pdf&version=' + revision.version + (cjkLocale === 'auto' ? '' : '&cjkLocale=' + cjkLocale)}>PDF</a>
                        <a class="text-link" href={'/api/cover-letters/' + revision.documentId + '/export?format=docx&version=' + revision.version}>DOCX</a>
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
      <section class="panel section">
        <p class="eyebrow">READ-ONLY SNAPSHOT · VERSION {viewingRevision.version}</p>
        <h2>{viewingRevision.content.subject}</h2>
        <p class="fine-print">{viewingRevision.status} · {new Date(viewingRevision.createdAt).toLocaleString()} · {viewingRevision.changeNote ?? 'Saved revision'}</p>
        <div class="cover-letter-preview">
          <p><strong>{viewingRevision.content.fullName}</strong></p>
          <p>{[viewingRevision.content.email,viewingRevision.content.phone,viewingRevision.content.location].filter(Boolean).join(' · ')}</p>
          <p>{viewingRevision.content.recipient}</p><p><strong>{viewingRevision.content.subject}</strong></p>
          <p>{viewingRevision.content.greeting}</p><p>{viewingRevision.content.opening}</p>
          {#each viewingRevision.content.body.split(/\n{2,}/).filter(Boolean) as paragraph}<p>{paragraph}</p>{/each}
          <p>{viewingRevision.content.closing}</p><p>{viewingRevision.content.signOff}</p>
        </div>
        <div class="job-actions"><button class="secondary" type="button" onclick={() => viewingRevision = null}>Close snapshot</button><button class="primary" type="button" onclick={() => restoreRevision(viewingRevision!)} disabled={busy}>Restore as draft</button></div>
      </section>
    {/if}
  {/if}
</main>
<style>
  .cover-letter-page { display: grid; gap: 15px; }
  .cover-letter-page :global(.ui-page-header) { margin-bottom: 0; }
  .cover-letter-page :global(.ui-page-description) { max-width: 760px; }
  .cover-letter-integrity-note { display: grid; grid-template-columns: 28px minmax(0,1fr); align-items: center; gap: 9px; padding: 12px 14px; border: 1px solid color-mix(in srgb,var(--mx-success) 28%,var(--mx-border)); border-radius: 12px; background: var(--mx-success-soft); }
  .cover-letter-integrity-note > :global(.material-symbols-outlined) { color: var(--mx-success); }
  .cover-letter-integrity-note p { margin: 0; color: var(--mx-text); font-size: 11px; line-height: 1.5; }
  .cover-letter-integrity-note strong { color: var(--mx-success); }
  .document-workflow-nav { display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; border: 1px solid var(--mx-border); border-radius: 13px; background: var(--mx-surface-muted); }
  .document-workflow-nav a { display: inline-flex; min-height: 34px; align-items: center; gap: 6px; padding: 6px 9px; border-radius: 8px; color: var(--mx-muted); font-size: 10px; font-weight: 750; text-decoration: none; }
  .document-workflow-nav a:hover { background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .document-workflow-nav a span { color: var(--mx-accent); font-size: 9px; font-weight: 900; font-variant-numeric: tabular-nums; }
  .cover-letter-page #cover-letter-preferences,.cover-letter-page #cover-letter-evidence,.cover-letter-page #cover-letter-editor,.cover-letter-page #cover-letter-review,.cover-letter-page #cover-letter-history { scroll-margin-top: 24px; }
  .cover-letter-page .cover-letter-preview { padding: clamp(18px,3vw,30px); border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); color: var(--mx-text); }
  .cover-letter-page .cover-letter-preview p { color: var(--mx-text); line-height: 1.65; }
  @media (max-width: 700px) {
    .cover-letter-page :global(.ui-page-actions) { width: 100%; }
    .cover-letter-page :global(.ui-page-actions a) { flex: 1; }
    .document-workflow-nav { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .document-workflow-nav a { flex: 0 0 auto; }
  }
</style>


