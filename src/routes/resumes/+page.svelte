<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;

  let selectedFile: File | null = null;
  let busy = false;
  let errorMessage = '';

  function selectFile(event: Event) {
    selectedFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    errorMessage = '';
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  async function upload(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    if (!selectedFile) return;
    if (selectedFile.size > 10 * 1024 * 1024) {
      errorMessage = 'Resume files must be 10 MiB or smaller.';
      return;
    }
    busy = true;
    try {
      const body = new FormData();
      body.set('file', selectedFile);
      const response = await fetch('/api/resumes', { method: 'POST', body });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Resume could not be uploaded.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be uploaded.';
    } finally {
      busy = false;
    }
  }

  async function removeResume(id: string) {
    if (!confirm('Permanently delete this resume file?')) return;
    busy = true;
    errorMessage = '';
    try {
      const response = await fetch('/api/resumes/' + id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Resume could not be deleted.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be deleted.';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>Resumes · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">PRIVATE DOCUMENTS</p>
  <h1>Resumes</h1>
  <p class="muted">Upload PDF or DOCX resumes for later profile extraction and document preparation. Files stay in your local Maxer data directory and are not sent to an external service.</p>
  <section class="panel">
    <h2>Upload a resume</h2>
    <p class="fine-print">PDF and DOCX only · 10 MiB maximum per file · 50 MiB total storage · up to 20 files. Files are stored unchanged.</p>
    <form class="compact-form" onsubmit={upload}>
      <label for="resume-file">Resume file</label>
      <input id="resume-file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onchange={selectFile} required />
      {#if selectedFile}<p class="fine-print">{selectedFile.name} · {formatSize(selectedFile.size)}</p>{/if}
      {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
      <button class="primary" type="submit" disabled={busy || !selectedFile}>{busy ? 'Saving…' : 'Upload resume'}</button>
    </form>
  </section>
  <section class="section">
    <div class="section-heading"><div><p class="eyebrow">LOCAL FILES</p><h2>Stored resumes</h2></div><span class="fine-print">{data.resumes.length} / 20 files</span></div>
    {#if data.resumes.length === 0}
      <div class="empty-state"><h3>No resumes uploaded</h3><p>Your original files remain unchanged. Parsing and profile extraction are a separate next step.</p></div>
    {:else}
      <div class="job-list">
        {#each data.resumes as resume (resume.id)}
          <article class="job-card">
            <div class="job-main">
              <h3>{resume.filename}</h3>
              <p>{resume.contentType === 'application/pdf' ? 'PDF' : 'DOCX'} · {formatSize(resume.sizeBytes)}</p>
              <p class="fine-print">Uploaded {new Date(resume.createdAt).toLocaleString()} · SHA-256 {resume.sha256.slice(0, 12)}…</p>
            </div>
            <div class="job-actions">
              <a href={'/api/resumes/' + resume.id}>Download</a>
              <button class="danger-button" type="button" onclick={() => removeResume(resume.id)} disabled={busy}>Delete</button>
            </div>
          </article>
        {/each}
      </div>
    {/if}
  </section>
</main>
