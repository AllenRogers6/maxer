<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  export let data: PageData;
  type ResumeDraft = {
    fullName: string; email: string; phone: string; location: string;
    targetTitle: string; targetEmployer: string; summary: string; skills: string;
    experience: string; education: string; certifications: string;
    city: string; state: string; postalCode: string; country: string;
    linkedinUrl: string; portfolioUrl: string; githubUrl: string; otherLinks: string;
    projects: string; volunteerExperience: string; awards: string; languages: string;
  };
  let draft: ResumeDraft = { ...data.profile, targetTitle: '', targetEmployer: '', city: data.profile.city ?? '', state: data.profile.state ?? '', postalCode: data.profile.postalCode ?? '', country: data.profile.country ?? '', linkedinUrl: data.profile.linkedinUrl ?? '', portfolioUrl: data.profile.portfolioUrl ?? '', githubUrl: data.profile.githubUrl ?? '', otherLinks: data.profile.otherLinks ?? '', projects: data.profile.projects ?? '', volunteerExperience: data.profile.volunteerExperience ?? '', awards: data.profile.awards ?? '', languages: data.profile.languages ?? '' };
  let template: 'ats' | 'modern' | 'compact' | 'executive' = 'modern';
  let cjkLocale: 'auto' | 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant' = 'auto';
  let busy = false;
  let errorMessage = '';
  let notice = '';

  async function download(format: 'pdf' | 'docx' | 'txt') {
    busy = true; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/resume-builder', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format, template, cjkLocale: cjkLocale === 'auto' ? undefined : cjkLocale, content: draft })
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'Resume export failed.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = (draft.fullName || 'resume').trim().replace(/[^a-z0-9]+/gi, '-') + '-resume.' + format;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      notice = 'Resume generated from your confirmed local profile.';
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Resume export failed.'; }
    finally { busy = false; }
  }
</script>

<svelte:head><title>Resume builder · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/resumes">← Resumes</a>
  <p class="eyebrow">GENERAL RESUME</p>
  <h1>Generate a resume</h1>
  <p class="muted">Start with your confirmed local profile, edit the content for this version, and export as PDF, DOCX, or TXT. Your confirmed profile is not changed.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  <form class="panel compact-form" onsubmit={(event) => { event.preventDefault(); void download('pdf'); }}>
    <label>Full name<input bind:value={draft.fullName} maxlength="90" required /></label>
    <div class="form-grid">
      <label>Email<input type="email" bind:value={draft.email} maxlength="254" /></label>
      <label>Phone<input bind:value={draft.phone} maxlength="40" /></label>
      <label>Location<input bind:value={draft.location} maxlength="100" /></label>
    </div>

    <label>Professional summary<textarea bind:value={draft.summary} rows="4" maxlength="5000"></textarea></label>
    <label>Skills<textarea bind:value={draft.skills} rows="5" maxlength="5000"></textarea></label>
    <label>Work experience<textarea bind:value={draft.experience} rows="8" maxlength="12000"></textarea></label>
    <label>Education<textarea bind:value={draft.education} rows="5" maxlength="8000"></textarea></label>
    <label>Certifications and licenses<textarea bind:value={draft.certifications} rows="4" maxlength="8000"></textarea></label>
    <DisclosureSection id="resume-builder-links" title="More options" summary="Add a detailed location and professional links" tier="more">
<h2>Location and professional links</h2>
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
    <label>Other links<textarea bind:value={draft.otherLinks} rows="3" maxlength="5000" placeholder="Project name — https://…"></textarea></label>
    
</DisclosureSection>
    <DisclosureSection id="resume-builder-additional-sections" title="More options" summary="Add projects, volunteering, awards, and languages" tier="more">
<h2>Additional resume sections</h2>
    <label>Projects and selected work<textarea bind:value={draft.projects} rows="5" maxlength="12000"></textarea></label>
    <label>Volunteer experience<textarea bind:value={draft.volunteerExperience} rows="4" maxlength="8000"></textarea></label>
    <label>Awards and honors<textarea bind:value={draft.awards} rows="3" maxlength="5000"></textarea></label>
    <label>Languages<textarea bind:value={draft.languages} rows="3" maxlength="3000"></textarea></label>
    
</DisclosureSection>
    <DisclosureSection id="resume-builder-refinements" title="More options" summary={template === 'ats' ? 'ATS Classic · optional target details and live preview' : template === 'compact' ? 'Compact · optional target details and live preview' : template === 'executive' ? 'Executive · optional target details and live preview' : 'Modern Teal · optional target details and live preview'} tier="more">
    <div class="form-grid">
      <label>Target role (optional)<input bind:value={draft.targetTitle} maxlength="250" /></label>
      <label>Target employer (optional)<input bind:value={draft.targetEmployer} maxlength="250" /></label>
    </div>
    <label>Resume design
      <select bind:value={template}>
        <option value="ats">ATS Classic — plain single-column</option>
        <option value="modern">Modern Teal — balanced visual hierarchy</option>
        <option value="compact">Compact — space-efficient</option>
        <option value="executive">Executive — formal navy styling</option>
      </select>
    </label>
    <p class="fine-print">All templates use selectable text and a single-column layout. ATS Classic is the most conservative format for applicant tracking systems.</p>
    <label>CJK regional glyph style
      <select bind:value={cjkLocale} disabled={busy}>
        <option value="auto">Automatic detection</option>
        <option value="ja">Japanese</option>
        <option value="zh-Hans">Simplified Chinese</option>
        <option value="zh-Hant">Traditional Chinese</option>
        <option value="ko">Korean</option>
      </select>
    </label>
    <p class="fine-print">Choose a region when a name or Han-only text is ambiguous. This changes PDF glyph forms only.</p>
    <section class="resume-live-preview" aria-label="Resume header preview">
      <p class="eyebrow">LIVE HEADER PREVIEW</p>
      <h2>{draft.fullName || 'Your name'}</h2>
      <p>{[draft.email, draft.phone, draft.location, [draft.city, draft.state, draft.postalCode, draft.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'Contact details'}</p>
      <p>{[draft.linkedinUrl, draft.portfolioUrl, draft.githubUrl].filter(Boolean).join(' · ')}</p>
    </section>

    </DisclosureSection>
    <div class="job-actions">
      <button class="primary" type="button" onclick={() => download('pdf')} disabled={busy}>{busy ? 'Generating…' : 'Download PDF'}</button>
      <button class="secondary" type="button" onclick={() => download('docx')} disabled={busy}>Download DOCX</button>
      <button class="secondary" type="button" onclick={() => download('txt')} disabled={busy}>Download TXT</button>
    </div>
  </form>
  <section class="panel section">
    <h2>Tailor to a specific job</h2>
    <p class="muted">Open a saved job and choose Standard or Aggressive keyword emphasis. Both modes use only facts from your confirmed profile.</p>
    <a class="secondary" href="/">Find jobs to tailor for</a>
  </section>
</main>
