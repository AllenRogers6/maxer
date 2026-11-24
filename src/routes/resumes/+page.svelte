<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  export let data: PageData;
  let resumeSearch = '';
  let resumes = [...data.resumes];
  let pendingResumeDelete: PageData['resumes'][number] | null = null;
  let deleteDialogOpen = false;
  let selectedResume: PageData['resumes'][number] | null = null;
  let resumeDialogOpen = false;
  $: filteredResumes = resumes.filter((resume) => resume.filename.toLowerCase().includes(resumeSearch.trim().toLowerCase()));

  type ProfileDraft = {
    fullName: string;
    email: string;
    phone: string;
    phoneCountry: string;
    firstName?: string; middleName?: string; middleInitial?: string; lastName?: string; nameSuffix?: string;
    location: string;
    summary: string;
    skills: string;
    experience: string;
    education: string;
    certifications: string;
    city: string; state: string; postalCode: string; country: string;
    linkedinUrl: string; portfolioUrl: string; githubUrl: string; otherLinks: string;
    projects: string; volunteerExperience: string; awards: string; languages: string; applicationSource: string;
  };

  let selectedFile: File | null = null;
  let busy = false;
  let errorMessage = '';
  let notice = '';
  let profileDraft: ProfileDraft | null = null;
  let activeResumeId = '';
  let confirmedProfile: ProfileDraft | null = data.confirmedProfile ? {
    ...data.confirmedProfile,
    city: data.confirmedProfile.city ?? '',
    state: data.confirmedProfile.state ?? '',
    postalCode: data.confirmedProfile.postalCode ?? '',
    country: data.confirmedProfile.country ?? '',
    phoneCountry: data.confirmedProfile.phoneCountry ?? '',
    linkedinUrl: data.confirmedProfile.linkedinUrl ?? '',
    portfolioUrl: data.confirmedProfile.portfolioUrl ?? '',
    githubUrl: data.confirmedProfile.githubUrl ?? '',
    otherLinks: data.confirmedProfile.otherLinks ?? '',
    projects: data.confirmedProfile.projects ?? '',
    volunteerExperience: data.confirmedProfile.volunteerExperience ?? '',
    awards: data.confirmedProfile.awards ?? '',
    languages: data.confirmedProfile.languages ?? '',
    applicationSource: data.confirmedProfile.applicationSource ?? ''
  } : null;
  let reviewStage: 'edit' | 'confirm' = 'edit';
  let reviewAcknowledged = false;
  let extractionLabel = '';
  let experienceTitle = '';
  let experienceOrganization = '';
  let experienceStart = '';
  let experienceEnd = '';
  let experienceCurrent = true;
  let experienceHighlights = '';

  function editConfirmedProfile() {
    if (!confirmedProfile) {
      profileDraft = { fullName: '', email: '', phone: '', phoneCountry: '', location: '', summary: '', skills: '', experience: '', education: '', certifications: '', city: '', state: '', postalCode: '', country: '', linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: '', projects: '', volunteerExperience: '', awards: '', languages: '', applicationSource: '' };
      extractionLabel = 'Manually created local profile';
    } else {
      profileDraft = { ...confirmedProfile };
      extractionLabel = 'Editing your confirmed local profile';
    }
    activeResumeId = 'manual';
    reviewStage = 'edit';
    reviewAcknowledged = false;
    errorMessage = '';
    notice = '';
  }

  function monthLabel(value: string): string {
    const [year, month] = value.split('-').map(Number);
    return new Date(year ?? 0, (month ?? 1) - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  function appendWorkExperience() {
    if (!profileDraft) return;
    errorMessage = '';
    if (!experienceTitle.trim() || !experienceStart || (!experienceCurrent && !experienceEnd)) {
      errorMessage = 'Enter the role title and its start and end dates.';
      return;
    }
    if (!experienceCurrent && experienceEnd < experienceStart) {
      errorMessage = 'The end date must be after the start date.';
      return;
    }
    const title = experienceTitle.trim() + (experienceOrganization.trim() ? ' — ' + experienceOrganization.trim() : '');
    const dates = monthLabel(experienceStart) + ' – ' + (experienceCurrent ? 'Present' : monthLabel(experienceEnd));
    const highlights = experienceHighlights.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
      .map((line) => /^[-•*]/.test(line) ? line : '- ' + line);
    const entry = [title, dates, ...highlights].join('\n');
    const combined = [profileDraft.experience.trim(), entry].filter(Boolean).join('\n\n');
    if (combined.length > 12000) {
      errorMessage = 'This work history would exceed the 12,000-character limit.';
      return;
    }
    profileDraft = { ...profileDraft, experience: combined };
    experienceTitle = '';
    experienceOrganization = '';
    experienceStart = '';
    experienceEnd = '';
    experienceCurrent = true;
    experienceHighlights = '';
  }

  function selectFile(event: Event) {
    selectedFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    errorMessage = '';
  }

  function formatSize(bytes: number): string {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function display(value: string): string {
    return value.trim() || 'Not provided';
  }

  async function upload(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    notice = '';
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
      selectedFile = null;
      notice = 'Resume uploaded and saved locally.';
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be uploaded.';
    } finally {
      busy = false;
    }
  }

  async function extractResume(id: string, filename: string) {
    busy = true;
    errorMessage = '';
    notice = '';
    profileDraft = null;
    activeResumeId = '';
    reviewStage = 'edit';
    reviewAcknowledged = false;
    try {
      const response = await fetch('/api/resumes/' + id + '/extract', { method: 'POST' });
      const result = await response.json() as {
        extraction?: { profile: ProfileDraft; format: string; pageCount: number | null; characterCount: number };
        error?: string;
      };
      if (!response.ok || !result.extraction) throw new Error(result.error ?? 'Resume could not be parsed.');
      activeResumeId = id;
      profileDraft = { ...result.extraction.profile, phoneCountry: result.extraction.profile.phoneCountry ?? '' };
      extractionLabel = filename + ' · ' + result.extraction.format +
        (result.extraction.pageCount === null ? '' : ' · ' + result.extraction.pageCount + ' pages');
      notice = 'Extraction is a draft. Review and correct each section before proceeding.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be parsed.';
    } finally {
      busy = false;
    }
  }

  function openFinalReview(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    if (!profileDraft) return;
    if (!profileDraft.fullName.trim()) {
      errorMessage = 'Add the candidate name before confirming this profile.';
      return;
    }
    if (profileDraft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileDraft.email.trim())) {
      errorMessage = 'Correct the email address before continuing.';
      return;
    }
    reviewAcknowledged = false;
    reviewStage = 'confirm';
  }

  function returnToEditing() {
    reviewAcknowledged = false;
    reviewStage = 'edit';
    errorMessage = '';
  }

  async function confirmProfile() {
    if (!profileDraft || !activeResumeId || reviewStage !== 'confirm' || !reviewAcknowledged) return;
    busy = true;
    errorMessage = '';
    notice = '';
    try {
      const profileEndpoint = activeResumeId === 'manual' ? '/api/profile' : '/api/resumes/' + activeResumeId + '/extract';
      const response = await fetch(profileEndpoint, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...profileDraft, reviewed: true })
      });
      const result = await response.json() as { profile?: ProfileDraft; error?: string };
      if (!response.ok || !result.profile) throw new Error(result.error ?? 'Profile could not be confirmed.');
      confirmedProfile = result.profile;
      profileDraft = null;
      activeResumeId = '';
      reviewStage = 'edit';
      reviewAcknowledged = false;
      notice = 'Profile confirmed and saved locally. You can use these verified details when preparing applications.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Profile could not be confirmed.';
    } finally {
      busy = false;
    }
  }

  function discardDraft() {
    profileDraft = null;
    activeResumeId = '';
    reviewStage = 'edit';
    reviewAcknowledged = false;
    errorMessage = '';
  }

  function requestRemoveResume(id: string) {
    pendingResumeDelete = resumes.find((resume) => resume.id === id) ?? null;
    deleteDialogOpen = pendingResumeDelete !== null;
  }

  async function confirmRemoveResume() {
    const target = pendingResumeDelete;
    if (!target) return;
    deleteDialogOpen = false;
    busy = true;
    errorMessage = '';
    try {
      const response = await fetch('/api/resumes/' + target.id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Resume could not be deleted.');
      resumes = resumes.filter((resume) => resume.id !== target.id);
      if (activeResumeId === target.id) discardDraft();
      if (selectedResume?.id === target.id) { selectedResume = null; resumeDialogOpen = false; }
      notice = 'Resume deleted.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be deleted.';
    } finally {
      busy = false;
      pendingResumeDelete = null;
    }
  }

</script>

<svelte:head><title>Resumes · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">PRIVATE DOCUMENTS</p>
  <h1>Resumes</h1>
  <p class="muted">PDF and DOCX files are parsed locally on this device. Extracted fields are suggestions only; nothing becomes your confirmed profile until you review and confirm it.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel">
    <div class="section-heading"><div><h2>Resume tools</h2><p class="fine-print">Generate a general resume or tailor it to one saved job.</p></div><a class="secondary" href="/resume-builder">Generate resume</a></div>
    <h2>Upload a resume</h2>
    <p class="fine-print">PDF and DOCX only · 10 MiB maximum per file · 50 MiB total storage · up to 20 files. Files are stored unchanged.</p>
    <form class="compact-form" onsubmit={upload}>
      <label for="resume-file">Resume file</label>
      <input id="resume-file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onchange={selectFile} required />
      {#if selectedFile}<p class="fine-print">{selectedFile.name} · {formatSize(selectedFile.size)}</p>{/if}
      <button class="primary" type="submit" disabled={busy || !selectedFile}>{busy ? 'Saving…' : 'Upload resume'}</button>
    </form>
  </section>

  {#if !confirmedProfile && !profileDraft}
    <section class="panel section"><h2>Create your local profile without uploading a resume</h2><p class="muted">Enter your own details and confirm them. Maxer will use only the information you provide for matching and application autofill.</p><button class="secondary" type="button" onclick={editConfirmedProfile}>Create profile manually</button></section>
  {/if}

  {#if confirmedProfile}
    <section class="panel section" id="profile">
      <div class="section-heading"><div><p class="eyebrow">CONFIRMED LOCAL PROFILE</p><h2>{confirmedProfile.fullName || 'Profile details'}</h2></div><button class="secondary" type="button" onclick={editConfirmedProfile} disabled={busy}>Edit local profile</button></div>
      <p>{[confirmedProfile.email, confirmedProfile.phone, confirmedProfile.location].filter(Boolean).join(' · ') || 'No contact details confirmed'}</p>
      <DisclosureSection id="resume-confirmed-details" title="More options" summary="View your confirmed skills, work history, education, credentials, and links" tier="more">
      <div class="section">
        <h3>Summary</h3>
        <p>{display(confirmedProfile.summary)}</p>
        <h3>Skills</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.skills)}</pre>
        <h3>Work history</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.experience)}</pre>
        <h3>Education</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.education)}</pre>
        <h3>Certifications and licenses</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.certifications)}</pre>
        <h3>Location details</h3><p>{[confirmedProfile.city, confirmedProfile.state, confirmedProfile.postalCode, confirmedProfile.country].filter(Boolean).join(', ') || 'Not provided'}</p>
        <h3>Professional links</h3><ul class="preparation-list">
          {#each [{label:'LinkedIn',url:confirmedProfile.linkedinUrl},{label:'Portfolio',url:confirmedProfile.portfolioUrl},{label:'GitHub',url:confirmedProfile.githubUrl}] as link}
            {#if link.url}<li><a class="text-link" href={link.url} target="_blank" rel="noopener noreferrer">{link.label}</a></li>{/if}
          {/each}
        </ul>
        <h3>Projects and selected work</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.projects ?? '')}</pre>
        <h3>Volunteer experience</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.volunteerExperience ?? '')}</pre>
        <h3>Awards and honors</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.awards ?? '')}</pre>
        <h3>Languages</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(confirmedProfile.languages ?? '')}</pre>
      </div>
      </DisclosureSection>

      <p class="fine-print">This is user-confirmed information. It is stored locally and is not sent to an external service.</p>
    </section>
  {/if}

  {#if profileDraft && reviewStage === 'edit'}
    <section class="panel section">
      <p class="eyebrow">STEP 1 OF 2 · EDIT EXTRACTED DETAILS</p>
      <h2>Review your profile details</h2>
      <p class="muted">{extractionLabel}. Check the candidate details and each section. Correct errors, remove irrelevant information, and add anything the parser missed. Empty sections are allowed.</p>
      <form class="compact-form" onsubmit={openFinalReview}>
        <label for="profile-name">Full name</label>
        <input id="profile-name" bind:value={profileDraft.fullName} maxlength="90" required />
        <label for="profile-email">Email</label>
        <input id="profile-email" type="email" bind:value={profileDraft.email} maxlength="254" />
        <label for="profile-phone">Phone</label>
        <input id="profile-phone" bind:value={profileDraft.phone} maxlength="40" />
        <label for="profile-phone-country">Phone country / dialing country</label>
        <input id="profile-phone-country" bind:value={profileDraft.phoneCountry} maxlength="100" placeholder="US or United States" autocomplete="off" />
        <p class="fine-print">Used to choose the correct country and dialing code for phone autofill. This is separate from your residence country.</p>
        <label for="profile-location">Location</label>
        <input id="profile-location" bind:value={profileDraft.location} maxlength="100" />
        <label for="profile-summary">Professional summary</label>
        <textarea id="profile-summary" bind:value={profileDraft.summary} rows="4" maxlength="5000"></textarea>
        <label for="profile-skills">Skills</label>
        <textarea id="profile-skills" bind:value={profileDraft.skills} rows="5" maxlength="5000"></textarea>
        <label for="profile-experience">Work history</label>
        <textarea id="profile-experience" bind:value={profileDraft.experience} rows="7" maxlength="12000"></textarea>
        <details class="requirement-accordion">
          <summary>Add a dated work experience</summary>
          <p class="muted">Add each role with its dates. Maxer uses date ranges to calculate relevant experience without double-counting overlapping jobs.</p>
          <div class="form-grid">
            <label>Job title<input bind:value={experienceTitle} maxlength="120" placeholder="Visual Designer" /></label>
            <label>Employer<input bind:value={experienceOrganization} maxlength="120" placeholder="Company name" /></label>
            <label>Start date<input type="month" bind:value={experienceStart} /></label>
            <label>End date<input type="month" bind:value={experienceEnd} disabled={experienceCurrent} /></label>
          </div>
          <label class="check-option"><input type="checkbox" bind:checked={experienceCurrent} /> I currently work here</label>
          <label>Responsibilities and achievements (one per line)
            <textarea bind:value={experienceHighlights} rows="3" maxlength="3000" placeholder="Led product design across multiple surfaces&#10;Collaborated with product and engineering teams"></textarea>
          </label>
          <button class="secondary" type="button" onclick={appendWorkExperience}>Add to work history</button>
        </details>
        <label for="profile-education">Education</label>
        <textarea id="profile-education" bind:value={profileDraft.education} rows="5" maxlength="8000"></textarea>
        <label for="profile-certifications">Certifications and licenses</label>
        <textarea id="profile-certifications" bind:value={profileDraft.certifications} rows="5" maxlength="8000"></textarea>
        <DisclosureSection id="resume-profile-extra" title="More options" summary="Add city, professional links, projects, and other details" tier="more">
        <h3>Location details</h3>
        <div class="form-grid">
          <label for="profile-city">City<input id="profile-city" bind:value={profileDraft.city} maxlength="100" /></label>
          <label for="profile-state">State / province<input id="profile-state" bind:value={profileDraft.state} maxlength="100" /></label>
          <label for="profile-postal-code">Postal code<input id="profile-postal-code" bind:value={profileDraft.postalCode} maxlength="24" /></label>
        </div>
        <label for="profile-country">Country<input id="profile-country" bind:value={profileDraft.country} maxlength="100" /></label>
        <h3>Professional links</h3>
        <div class="form-grid">
          <label for="profile-linkedin">LinkedIn URL<input id="profile-linkedin" type="url" bind:value={profileDraft.linkedinUrl} maxlength="2048" placeholder="https://www.linkedin.com/in/…" /></label>
          <label for="profile-portfolio">Portfolio URL<input id="profile-portfolio" type="url" bind:value={profileDraft.portfolioUrl} maxlength="2048" /></label>
          <label for="profile-github">GitHub URL<input id="profile-github" type="url" bind:value={profileDraft.githubUrl} maxlength="2048" /></label>
        </div>
        <label for="profile-other-links">Other links (one label and HTTPS URL per line)</label>
        <textarea id="profile-other-links" bind:value={profileDraft.otherLinks} rows="3" maxlength="5000" placeholder="Project name — https://…"></textarea>
        <h3>Additional sections</h3>
        <label for="profile-projects">Projects and selected work<textarea id="profile-projects" bind:value={profileDraft.projects} rows="5" maxlength="12000"></textarea></label>
        <label for="profile-volunteer">Volunteer experience<textarea id="profile-volunteer" bind:value={profileDraft.volunteerExperience} rows="4" maxlength="8000"></textarea></label>
        <label for="profile-awards">Awards and honors<textarea id="profile-awards" bind:value={profileDraft.awards} rows="3" maxlength="5000"></textarea></label>
        <label for="profile-languages">Languages<textarea id="profile-languages" bind:value={profileDraft.languages} rows="3" maxlength="3000"></textarea></label>
        <label for="profile-application-source">Default application referral/source answer (optional)<input id="profile-application-source" bind:value={profileDraft.applicationSource} maxlength="120" placeholder="Only use when consistently accurate" /></label>

        </DisclosureSection>
        <button class="primary" type="submit" disabled={busy}>Continue to final review</button>
        <button class="quiet-button" type="button" onclick={discardDraft} disabled={busy}>Discard extracted draft</button>
      </form>
    </section>
  {:else if profileDraft && reviewStage === 'confirm'}
    <section class="panel section">
      <p class="eyebrow">STEP 2 OF 2 · FINAL CONFIRMATION</p>
      <h2>Confirm your profile</h2>
      <p class="muted">Review this final version. Nothing has been saved as your confirmed profile yet. Go back to edit any field, or confirm to save this version locally.</p>
      <p class="fine-print">{extractionLabel}</p>
      <div class="section">
        <h3>Candidate details</h3>
        <p><strong>{profileDraft.fullName}</strong></p>
        <p>{[profileDraft.email, profileDraft.phone, profileDraft.location].filter(Boolean).join(' · ') || 'No contact details'}</p>
        <h3>Professional summary</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.summary)}</pre>
        <h3>Skills</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.skills)}</pre>
        <h3>Work history</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.experience)}</pre>
        <h3>Education</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.education)}</pre>
        <h3>Certifications and licenses</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.certifications)}</pre>
      </div>
      <label class="check-option">
        <input type="checkbox" bind:checked={reviewAcknowledged} />
        I reviewed and corrected these details. I confirm they accurately represent my profile.
      </label>
      <div class="job-actions">
        <button class="secondary" type="button" onclick={returnToEditing} disabled={busy}>Back to edit</button>
        <button class="primary" type="button" onclick={confirmProfile} disabled={busy || !reviewAcknowledged}>{busy ? 'Saving…' : 'Confirm and save profile'}</button>
        <button class="quiet-button" type="button" onclick={discardDraft} disabled={busy}>Discard draft</button>
      </div>
    </section>
  {/if}

  <section class="section">
    <div class="section-heading"><div><p class="eyebrow">LOCAL FILES</p><h2>Stored resumes</h2></div><span class="fine-print">{data.resumes.length} / 20 files</span></div>
    <label class="resume-search" for="resume-search">Find a resume<input id="resume-search" bind:value={resumeSearch} placeholder="Search file names…" /></label>
    {#if data.resumes.length === 0}
      <div class="empty-state"><h3>No resumes uploaded</h3><p>Your original files remain unchanged. Upload a PDF or DOCX to extract profile suggestions.</p></div>
    {:else}
      {#if filteredResumes.length}
      <div class="resume-card-grid">
        {#each filteredResumes as resume (resume.id)}
          <article class="job-card">
            <div class="job-main">
              <h3>{resume.filename}</h3>
              <p>{resume.contentType === 'application/pdf' ? 'PDF' : 'DOCX'} · {formatSize(resume.sizeBytes)}</p>
              <p class="fine-print">Uploaded {new Date(resume.createdAt).toLocaleString()} · SHA-256 {resume.sha256.slice(0, 12)}…</p>
            </div>
            <div class="job-actions">
              <button class="secondary" type="button" onclick={() => { selectedResume = resume; resumeDialogOpen = true; }}>View / manage</button>
              <a href={'/api/resumes/' + resume.id}>Download</a>
              <button class="secondary" type="button" onclick={() => extractResume(resume.id, resume.filename)} disabled={busy}>{busy ? 'Working…' : 'Extract details'}</button>
              <DisclosureSection id={'resume-delete-' + resume.id} title="Advanced" summary="Delete this uploaded resume" tier="advanced" description="This permanently removes the original uploaded file from local storage. The confirmed profile is managed separately.">
                <button class="danger-button" type="button" onclick={() => requestRemoveResume(resume.id)} disabled={busy}>Delete</button>
              </DisclosureSection>
            </div>
          </article>
        {/each}
      </div>
      {:else}
        <div class="empty-state"><h3>No resumes match</h3><p>Try a different file name.</p></div>
      {/if}
    {/if}
  </section>
  <Dialog bind:open={resumeDialogOpen} title={selectedResume?.filename ?? 'Resume details'} description="Original resume files are stored locally. Review extracted information before using it.">
    {#if selectedResume}
      <div class="resume-dialog-details">
        <p><strong>Format:</strong> {selectedResume.contentType === 'application/pdf' ? 'PDF' : 'DOCX'}</p>
        <p><strong>Size:</strong> {formatSize(selectedResume.sizeBytes)}</p>
        <p><strong>Uploaded:</strong> {new Date(selectedResume.createdAt).toLocaleString()}</p>
        <p class="fine-print">SHA-256 {selectedResume.sha256}</p>
        <div class="account-form-actions">
          <a class="secondary" href={'/api/resumes/' + selectedResume.id}>Download original</a>
          <button class="primary" type="button" onclick={() => { const item = selectedResume!; resumeDialogOpen = false; void extractResume(item.id, item.filename); }} disabled={busy}>Extract details</button>
          <DisclosureSection id="resume-delete-file" title="Advanced" summary="Delete the original uploaded file" tier="advanced" description="This permanently removes the uploaded file from local resume storage. Extracted profile information is managed separately.">
            <button class="danger-button" type="button" onclick={() => { const item = selectedResume!; resumeDialogOpen = false; requestRemoveResume(item.id); }} disabled={busy}>Delete file</button>
          </DisclosureSection>
        </div>
      </div>
    {/if}
  </Dialog>
  <Dialog bind:open={deleteDialogOpen} title="Delete resume?" description="This permanently removes the original file from local resume storage.">
    {#if pendingResumeDelete}
      <p>Delete <strong>{pendingResumeDelete.filename}</strong>?</p>
      <div class="job-actions">
        <button class="danger-button" type="button" onclick={confirmRemoveResume} disabled={busy}>Delete resume</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingResumeDelete = null; }}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>
