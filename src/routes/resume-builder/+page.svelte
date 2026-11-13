<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
  type ResumeDraft = {
    fullName: string; email: string; phone: string; location: string;
    targetTitle: string; targetEmployer: string; summary: string; skills: string;
    experience: string; education: string; certifications: string;
  };
  let draft: ResumeDraft = { ...data.profile, targetTitle: '', targetEmployer: '' };
  let busy = false;
  let errorMessage = '';
  let notice = '';

  async function download(format: 'pdf' | 'docx' | 'txt') {
    busy = true; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/resume-builder', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ format, content: draft })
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
    <div class="form-grid">
      <label>Target role (optional)<input bind:value={draft.targetTitle} maxlength="250" /></label>
      <label>Target employer (optional)<input bind:value={draft.targetEmployer} maxlength="250" /></label>
    </div>
    <label>Professional summary<textarea bind:value={draft.summary} rows="4" maxlength="5000"></textarea></label>
    <label>Skills<textarea bind:value={draft.skills} rows="5" maxlength="5000"></textarea></label>
    <label>Work experience<textarea bind:value={draft.experience} rows="8" maxlength="12000"></textarea></label>
    <label>Education<textarea bind:value={draft.education} rows="5" maxlength="8000"></textarea></label>
    <label>Certifications and licenses<textarea bind:value={draft.certifications} rows="4" maxlength="8000"></textarea></label>
    <div class="job-actions">
      <button class="primary" type="button" onclick={() => download('pdf')} disabled={busy}>{busy ? 'Generating…' : 'Download PDF'}</button>
      <button class="secondary" type="button" onclick={() => download('docx')} disabled={busy}>Download DOCX</button>
      <button class="secondary" type="button" onclick={() => download('txt')} disabled={busy}>Download TXT</button>
    </div>
  </form>
  <section class="panel section">
    <h2>Tailor to a specific job</h2>
    <p class="muted">Open a saved job and choose Standard or Extreme tailoring. Both modes use only facts from your confirmed profile.</p>
    <a class="secondary" href="/">Find jobs to tailor for</a>
  </section>
</main>
