<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import ResumePdfViewer from '#lib/components/ResumePdfViewer.svelte';
  import ResumePdfThumbnail from '#lib/components/ResumePdfThumbnail.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import ProfileExperienceEditor from '#lib/components/ProfileExperienceEditor.svelte';
  import ProfileSkillsEditor from '#lib/components/ProfileSkillsEditor.svelte';
  import ProfileCollectionEditor from '#lib/components/ProfileCollectionEditor.svelte';
  import ProfileSkillEvidenceEditor from '#lib/components/ProfileSkillEvidenceEditor.svelte';
  export let data: PageData;
  let resumeSearch = '';
  let resumes = [...data.resumes];
  let libraryItems = [...data.libraryItems];
  const libraryPageSize = 6;
  let libraryPageNumber = 1;
  let previewItem: PageData['libraryItems'][number] | null = null;
  let previewBlob: Blob | null = null;
  let previewOpen = false;
  let previewBusy = false;
  let previewError = '';
  let pendingResumeDelete: PageData['resumes'][number] | null = null;
  let deleteDialogOpen = false;
  $: filteredLibraryItems = libraryItems.filter((item) =>
    [item.name, item.details, item.previewName, item.previewHeading].some((value) =>
      value.toLowerCase().includes(resumeSearch.trim().toLowerCase())
    )
  );
  $: libraryPageCount = Math.max(1, Math.ceil(filteredLibraryItems.length / libraryPageSize));
  $: if (libraryPageNumber > libraryPageCount) libraryPageNumber = libraryPageCount;
  $: pagedLibraryItems = filteredLibraryItems.slice(
    (libraryPageNumber - 1) * libraryPageSize,
    libraryPageNumber * libraryPageSize
  );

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
  let profileExperienceValid = true;
  let profileSkillsValid = true;
  let profileProjectsValid = true;
  let profileVolunteerValid = true;
  let profileAwardsValid = true;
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

  function updateResumeSearch(value: string) {
    resumeSearch = value;
    libraryPageNumber = 1;
  }

  async function previewResume(item: PageData['libraryItems'][number]) {
    previewItem = item;
    previewBlob = null;
    previewError = '';
    previewOpen = true;
    previewBusy = true;
    try {
      const response = await fetch(item.previewUrl, { headers: { accept: 'application/pdf' } });
      if (!response.ok) throw new Error('Preview could not be loaded. ' + response.status);
      previewBlob = await response.blob();
    } catch (error) {
      previewError = error instanceof Error ? error.message : 'Resume preview could not be loaded.';
    } finally {
      previewBusy = false;
    }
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
      await invalidateAll();
      resumes = [...data.resumes];
      libraryItems = [...data.libraryItems];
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
    if (!profileExperienceValid || !profileSkillsValid || !profileProjectsValid || !profileVolunteerValid || !profileAwardsValid) {
      errorMessage = 'Complete or correct the structured profile sections before continuing.';
      return;
    }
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
      const result = await response.json() as { profile?: ProfileDraft; error?: string; persisted?: boolean };
      if (!response.ok || !result.profile || (activeResumeId === 'manual' && result.persisted !== true)) {
        throw new Error(result.error ?? 'The profile save could not be verified. Your edits remain available for another attempt.');
      }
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
      libraryItems = libraryItems.filter((item) => !(item.kind === 'uploaded' && item.id === target.id));
      if (activeResumeId === target.id) discardDraft();
      notice = 'Resume deleted.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be deleted.';
    } finally {
      busy = false;
      pendingResumeDelete = null;
    }
  }

</script>

<svelte:head>
  <title>Resumes · Maxer</title>
  <meta name="description" content="Manage your confirmed career profile, imported documents, resumes, CVs, and job-tailored versions." />
</svelte:head>
<main class="content standalone resume-library-page">
  <PageHeader
    title="Documents & profile"
    description="Keep your confirmed career details, build resumes and CVs, and maintain separate versions for each opportunity."
  >
    <svelte:fragment slot="actions">

    <a class="secondary" href="/tailor">Tailor for a saved job</a>
    <a class="secondary" href="/resume-builder">Open Resume Studio</a>
    <a class="secondary" href="/cv-studio">Open CV Studio</a>
    <a class="quiet-button" href="/">Find jobs</a>
    </svelte:fragment>
  </PageHeader>

  <section class="resume-workflow" aria-label="Resume workflow">
    <a class="resume-workflow-step" href={confirmedProfile || !profileDraft ? "#profile" : "#profile-draft"}>
      <span class="resume-workflow-number">01</span>
      <span><strong>Confirm your profile</strong><small>{confirmedProfile ? 'Your details are confirmed and ready to reuse.' : 'Review and confirm details before autofill.'}</small></span>
      <Badge tone={confirmedProfile ? 'success' : 'warning'}>{confirmedProfile ? 'Ready' : 'Review'}</Badge>
    </a>
    <a class="resume-workflow-step" href="#import-resume">
      <span class="resume-workflow-number">02</span>
      <span><strong>Import or create a document</strong><small>{libraryItems.length} saved {libraryItems.length === 1 ? 'version' : 'versions'} in your library.</small></span>
      <Icon name="arrow_forward" size={17} />
    </a>
    <a class="resume-workflow-step" href="/tailor">
      <span class="resume-workflow-number">03</span>
      <span><strong>Tailor for a saved job</strong><small>Choose an opportunity, generate a separate version, and review each suggested change.</small></span>
      <Icon name="arrow_forward" size={17} />
    </a>
    <a class="resume-workflow-step" href="/cv-studio">
      <span class="resume-workflow-number">04</span>
      <span><strong>Build a curriculum vitae</strong><small>Create a detailed CV with publications, research, teaching, grants, and service.</small></span>
      <Icon name="arrow_forward" size={17} />
    </a>
  </section>

  {#if notice}<p class="notice resume-feedback" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error resume-feedback" role="alert">{errorMessage}</p>{/if}

  <section class="panel resume-upload-panel" id="import-resume">
    <div class="section-heading">
      <div><p class="eyebrow">ADD A SOURCE DOCUMENT</p><h2>Import an existing resume</h2><p class="fine-print">PDF and DOCX files are parsed locally. Extracted fields are suggestions only; nothing becomes your confirmed profile until you review and confirm it.</p></div>
      <Badge>Private · local</Badge>
    </div>
    <p class="fine-print">PDF and DOCX only · 10 MiB maximum per file · 50 MiB total storage · up to 20 files. Files are stored unchanged.</p>
    <form class="compact-form" onsubmit={upload}>
      <label for="resume-file">Resume file</label>
      <input id="resume-file" type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onchange={selectFile} required />
      {#if selectedFile}<p class="fine-print">{selectedFile.name} · {formatSize(selectedFile.size)}</p>{/if}
      <button class="primary" type="submit" disabled={busy || !selectedFile}>{busy ? 'Saving…' : 'Upload resume'}</button>
    </form>
  </section>

  {#if !confirmedProfile && !profileDraft}
    <section class="panel section" id="profile"><h2>Create your local profile without uploading a resume</h2><p class="muted">Enter your own details and confirm them. Maxer will use only the information you provide for matching and application autofill.</p><button class="secondary" type="button" onclick={editConfirmedProfile}>Create profile manually</button></section>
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

      <DisclosureSection
        id="resume-profile-evidence"
        title="Evidence used for matching"
        summary={data.profileEvidence.length + ' structured records from your confirmed profile'}
        tier="more"
      >
        <p class="fine-print">Each fact keeps its source and confirmation history. Imported claims remain attributed to the source document; manual additions and edits are identified separately.</p>
        <div class="profile-evidence-list">
          {#each data.profileEvidence as evidence (evidence.id)}
            <article class="profile-evidence-record">
              <div>
                <span class="profile-evidence-section">{evidence.section}</span>
                <small>{evidence.entryType.replaceAll('_', ' ')}</small>
              </div>
              <p>{evidence.sourceText}</p>
              <div class="profile-evidence-provenance">
                <small>{evidence.origin === 'resume_import' ? evidence.sourceResumeFilename ? 'Imported from ' + evidence.sourceResumeFilename : 'Imported from a resume (source file unavailable)' : 'Added manually'}</small>
                <small>{evidence.verificationStatus === 'updated_after_confirmation' ? 'Edited after initial confirmation' : 'Confirmed'}</small>
                <small>Confirmed {evidence.confirmedAt.slice(0, 10)}</small>
              </div>
              <small>Evidence fingerprint · {evidence.evidenceHash.slice(0, 12)}</small>
            </article>
          {/each}
        </div>
      </DisclosureSection>

      <ProfileSkillEvidenceEditor />

      <p class="fine-print">This is user-confirmed information. It is stored locally and is not sent to an external service.</p>
    </section>
  {/if}

  {#if profileDraft && reviewStage === 'edit'}
    <section class="panel section" id="profile-draft">
      <p class="eyebrow">STEP 1 OF 2 · EDIT EXTRACTED DETAILS</p>
      <div class="profile-draft-title">
        <h2>Review your profile details</h2>
        <Badge tone="warning">{activeResumeId === 'manual' ? 'Manual draft · not confirmed' : 'Extracted · not verified'}</Badge>
      </div>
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
        <ProfileSkillsEditor bind:value={profileDraft.skills} bind:valid={profileSkillsValid} disabled={busy} />
        <h3>Work history</h3>
        <ProfileExperienceEditor bind:value={profileDraft.experience} bind:valid={profileExperienceValid} disabled={busy} />
        <label for="profile-education">Education</label>
        <textarea id="profile-education" bind:value={profileDraft.education} rows="5" maxlength="8000"></textarea>
        <label for="profile-certifications">Certifications and licenses</label>
        <textarea id="profile-certifications" bind:value={profileDraft.certifications} rows="5" maxlength="8000"></textarea>
        <DisclosureSection id="resume-profile-extra" title="More options" summary="Add location details, professional links, languages, and application preferences" tier="more">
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
        <label for="profile-languages">Languages<textarea id="profile-languages" bind:value={profileDraft.languages} rows="3" maxlength="3000"></textarea></label>
        <label for="profile-application-source">Default application referral/source answer (optional)<input id="profile-application-source" bind:value={profileDraft.applicationSource} maxlength="120" placeholder="Only use when consistently accurate" /></label>

        </DisclosureSection>
        <section class="profile-collection-sections" aria-label="Additional career evidence">
          <h3>Projects and selected work</h3>
          <ProfileCollectionEditor kind="projects" bind:value={profileDraft.projects} bind:valid={profileProjectsValid} disabled={busy} />
          <h3>Volunteer experience</h3>
          <ProfileCollectionEditor kind="volunteer" bind:value={profileDraft.volunteerExperience} bind:valid={profileVolunteerValid} disabled={busy} />
          <h3>Awards and honors</h3>
          <ProfileCollectionEditor kind="awards" bind:value={profileDraft.awards} bind:valid={profileAwardsValid} disabled={busy} />
        </section>
        <button class="primary" type="submit" disabled={busy || !profileExperienceValid || !profileSkillsValid || !profileProjectsValid || !profileVolunteerValid || !profileAwardsValid}>Continue to final review</button>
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
        <h3>Projects and selected work</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.projects)}</pre>
        <h3>Volunteer experience</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.volunteerExperience)}</pre>
        <h3>Awards and honors</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.awards)}</pre>
        <h3>Languages</h3>
        <pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:inherit">{display(profileDraft.languages)}</pre>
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

  <section class="section stored-resume-library" id="library">
    <div class="section-heading">
      <div><p class="eyebrow">DOCUMENT LIBRARY</p><h2>Stored documents</h2><p class="fine-print">Imported originals, saved Resume Studio and CV Studio versions, and job-tailored resumes.</p></div>
      <div class="library-counts"><strong>{libraryItems.length}</strong><span>saved</span><small>{resumes.length} / 20 imported files</small></div>
    </div>
    <label class="resume-search" for="resume-search">Find a document
      <input id="resume-search" value={resumeSearch} oninput={(event) => updateResumeSearch(event.currentTarget.value)} placeholder="Search names, employers, or job titles…" />
    </label>
    {#if libraryItems.length === 0}
      <div class="empty-state">
        <h3>No saved documents yet</h3>
        <p>Upload a PDF or DOCX, build a resume or CV, or create a job-tailored resume.</p>
        <div class="job-actions">
          <a class="secondary" href="/resume-builder">Open Resume Studio</a>
          <a class="secondary" href="/cv-studio">Open CV Studio</a>
        </div>
      </div>
    {:else if filteredLibraryItems.length === 0}
      <div class="empty-state"><h3>No documents match</h3><p>Try another name, employer, or job title.</p></div>
    {:else}
      <div class="resume-card-grid library-card-grid">
        {#each pagedLibraryItems as item (item.kind + ':' + item.id)}
          <article class="job-card library-resume-card">
            <div class="library-preview-sheet">
              <button class="library-preview-open" type="button" aria-label={'Preview ' + item.name} onclick={() => previewResume(item)}>
                <ResumePdfThumbnail src={item.previewUrl} />
                <span class="sr-only">Preview {item.name}</span>
              </button>
              <div class="library-preview-overlay">
                <div class="library-resume-copy">
                  <div class="library-preview-topline">
                    <span class="library-preview-kind"><Icon name="description" size={14} />{item.kind === 'builder' && item.name.startsWith('CV · ') ? 'CV' : item.kind === 'uploaded' ? 'Original' : 'Resume'}</span>
                    <span class="library-preview-format">{item.format}</span>
                  </div>
                  <strong class="library-preview-name" title={item.name}>{item.name}</strong>
                  <p class="library-preview-details">{item.details}</p>
                  <div class="library-preview-updated"><Icon name="schedule" size={13} /><span>Updated {new Date(item.updatedAt).toLocaleDateString()}</span></div>
                  <div class="library-preview-actions">
                    <button class="library-preview-primary" type="button" onclick={() => previewResume(item)} disabled={previewBusy}><Icon name="visibility" size={16} />Preview</button>
                    <a class="library-preview-edit" href={item.editUrl}><Icon name="edit" size={16} />{item.kind === 'builder' ? (item.name.startsWith('CV · ') ? 'Edit CV' : 'Edit resume') : 'Edit copy'}</a>
                  </div>
                  {#if item.kind === 'uploaded'}
                    <details class="library-preview-more">
                      <summary><span><Icon name="more_horiz" size={16} />More actions</span></summary>
                      <div class="library-preview-more-content">
                        <div class="library-preview-secondary-actions">
                          <a href={'/api/resumes/' + item.id}><Icon name="download" size={14} />Download original</a>
                          <button type="button" onclick={() => extractResume(item.id, item.name)} disabled={busy}><Icon name="auto_fix_high" size={14} />Extract details</button>
                        </div>
                        <div class="library-preview-delete">
                          <p>Removes only this imported original. Saved and tailored copies remain.</p>
                          <button class="danger-button" type="button" onclick={() => requestRemoveResume(item.id)} disabled={busy}><Icon name="delete_outline" size={14} />Delete original</button>
                        </div>
                      </div>
                    </details>
                  {/if}
                </div>
              </div>
            </div>
          </article>
        {/each}
      </div>
      {#if libraryPageCount > 1}
      <nav class="library-pagination" aria-label="Document library pages">
        <button class="secondary" type="button" onclick={() => libraryPageNumber = Math.max(1, libraryPageNumber - 1)} disabled={libraryPageNumber <= 1}>Previous</button>
        <span>Page <strong>{libraryPageNumber}</strong> of {libraryPageCount} <small>· {filteredLibraryItems.length} documents</small></span>
        <button class="secondary" type="button" onclick={() => libraryPageNumber = Math.min(libraryPageCount, libraryPageNumber + 1)} disabled={libraryPageNumber >= libraryPageCount}>Next</button>
      </nav>
      {/if}
    {/if}
  </section>
  <Dialog bind:open={deleteDialogOpen} title="Delete resume?" description="This permanently removes the original file from local resume storage.">
    {#if pendingResumeDelete}
      <p>Delete <strong>{pendingResumeDelete.filename}</strong>?</p>
      <div class="job-actions">
        <button class="danger-button" type="button" onclick={confirmRemoveResume} disabled={busy}>Delete resume</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingResumeDelete = null; }}>Cancel</button>
      </div>
    {/if}
  </Dialog>
  <Dialog bind:open={previewOpen} title={previewItem?.name ?? 'Resume preview'} description={previewItem?.details ?? 'Preview of the selected resume.'}>
    {#if previewBusy}
      <p class="fine-print" role="status">Preparing PDF preview…</p>
    {:else if previewError}
      <p class="error" role="alert">{previewError}</p>
    {:else if previewBlob}
      <ResumePdfViewer pdf={previewBlob} />
    {/if}
    {#if previewItem}
      <div class="job-actions library-preview-actions">
        <a class="secondary" href={previewItem.editUrl}>{previewItem.kind === 'builder' ? (previewItem.name.startsWith('CV · ') ? 'Edit CV' : 'Edit resume') : 'Create editable copy'}</a>
        {#if previewItem.kind === 'uploaded'}<a href={'/api/resumes/' + previewItem.id}>Download original</a>{/if}
      </div>
    {/if}
  </Dialog>
</main>

<style>
.profile-evidence-list { display: grid; gap: 0; }
.profile-evidence-record { display: grid; gap: 5px; padding: 12px 0; border-top: 1px solid var(--mx-border); }
.profile-evidence-record > div { display: flex; align-items: baseline; gap: 9px; }
.profile-evidence-section { color: var(--mx-text); font-size: 11px; font-weight: 700; text-transform: capitalize; }
.profile-evidence-record p { margin: 0; color: var(--mx-text); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.profile-evidence-record small { color: var(--mx-muted); font-size: 10px; text-transform: capitalize; }
.profile-evidence-provenance { display: flex; flex-wrap: wrap; gap: 5px 12px; }
.profile-evidence-provenance small { color: var(--mx-accent-strong); font-weight: 650; text-transform: none; }
.profile-draft-title { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 6px; }
.profile-draft-title h2 { margin: 0; }

.profile-collection-sections { display: grid; gap: 13px; padding-top: 12px; border-top: 1px solid var(--mx-border); }
  .profile-collection-sections > h3 { margin: 3px 0 -4px; font-size: 14px; }
    .resume-library-page :global(.ui-page-header) { margin-bottom: 19px; }
  .resume-library-page :global(.ui-page-description) { max-width: 760px; }
  .resume-workflow { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; margin-bottom: 19px; }
  .resume-workflow-step { display: grid; grid-template-columns: 34px minmax(0,1fr) auto; align-items: center; gap: 10px; min-width: 0; padding: 13px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface); color: var(--mx-text); text-decoration: none; box-shadow: none; transition: border-color var(--mx-motion-fast),background var(--mx-motion-fast),transform var(--mx-motion-fast); }
  .resume-workflow-step:hover { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); color: var(--mx-text); transform: translateY(-1px); }
  .resume-workflow-number { display: grid; width: 32px; height: 32px; place-items: center; border-radius: 10px; background: var(--mx-accent-soft); color: var(--mx-accent-strong); font-size: 11px; font-weight: 850; font-variant-numeric: tabular-nums; }
  .resume-workflow-step > span:nth-child(2) { display: grid; gap: 3px; min-width: 0; }
  .resume-workflow-step strong { color: var(--mx-text); font-size: 12px; }
  .resume-workflow-step small { color: var(--mx-muted); font-size: 11px; line-height: 1.4; }
  .resume-workflow-step > :global(.material-symbols-outlined) { color: var(--mx-accent-strong); }
  .resume-feedback { margin-bottom: 16px; }
  .resume-upload-panel { scroll-margin-top: 22px; }
  .resume-upload-panel .section-heading { align-items: flex-start; }
  .resume-upload-panel .section-heading h2 { margin: 0; font-size: 19px; }
  .resume-upload-panel .section-heading p { max-width: 710px; margin: 5px 0 0; line-height: 1.5; }
  .resume-library-page #profile,.resume-library-page #library { scroll-margin-top: 22px; }
  .stored-resume-library { display: grid; gap: 1rem; }
  .stored-resume-library > .section-heading { align-items: flex-start; }
  .library-counts { display: grid; justify-items: end; gap: .1rem; color: var(--mx-muted); font-size: .75rem; }
  .library-counts strong { color: var(--mx-text); font-size: 1.25rem; font-variant-numeric: tabular-nums; }
  .library-counts small { margin-top: .25rem; }
  .stored-resume-library > .resume-search { width: min(100%, 400px); justify-self: start; margin-inline: 0; }
  .library-card-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 240px)); justify-content: start; align-items: stretch; }
  .library-resume-card { display: block; width: 100%; max-width: 240px; min-width: 0; padding: 0; overflow: hidden; }
  .library-preview-sheet { position: relative; display: grid; align-content: start; width: 100%; max-width: 240px; min-width: 0; min-height: 320px; margin-inline: auto; overflow: hidden; border: 0; border-radius: inherit; background: var(--mx-surface-muted); }
  .library-preview-open { display: grid; place-items: center; width: 100%; min-width: 0; min-height: 320px; padding: 12px; overflow: hidden; border: 0; border-radius: inherit; background: var(--mx-surface-muted); cursor: zoom-in; }
  .library-preview-open :global(.resume-thumbnail) { width: 100%; max-width: 212px; height: 278px; min-height: 278px; aspect-ratio: .76; }
  .library-preview-open :global(canvas) { width: 100%; height: auto; max-width: 100%; max-height: 100%; }
  .library-preview-overlay {
    position: absolute;
    inset: 0;
    z-index: 2;
    display: grid;
    align-content: stretch;
    padding: 15px;
    overflow-y: auto;
    background:
      radial-gradient(ellipse at 100% 0%, color-mix(in srgb, var(--mx-accent) 30%, transparent), transparent 48%),
      linear-gradient(155deg, rgb(8 23 27 / 97%), rgb(19 39 43 / 96%));
    color: #fff;
    opacity: 0;
    visibility: hidden;
    transform: translateY(5px);
    transition: opacity var(--mx-motion-fast), visibility var(--mx-motion-fast), transform var(--mx-motion-fast);
    scrollbar-width: thin;
    scrollbar-color: rgb(255 255 255 / 30%) transparent;
  }
  .library-preview-sheet:hover .library-preview-overlay,
  .library-preview-sheet:focus-within .library-preview-overlay { opacity: 1; visibility: visible; transform: translateY(0); }
  .library-preview-sheet { transition: box-shadow var(--mx-motion-fast), border-color var(--mx-motion-fast); }
  .library-preview-sheet:hover { box-shadow: 0 12px 30px rgb(5 20 24 / 20%); }
  .library-resume-copy { display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto auto auto; align-content: stretch; gap: 10px; width: 100%; min-width: 0; height: 100%; }
  .library-preview-topline { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
  .library-preview-kind { display: inline-flex; align-items: center; gap: 6px; min-width: 0; color: rgb(255 255 255 / 76%); font-size: 11px; font-weight: 800; letter-spacing: .11em; text-transform: uppercase; }
  .library-preview-kind :global(.mx-icon) { color: var(--mx-accent-strong); font-size: 11px; }
  .library-preview-format { display: inline-flex; align-items: center; min-height: 22px; padding: 3px 7px; border: 1px solid rgb(255 255 255 / 20%); border-radius: 6px; background: rgb(255 255 255 / 8%); color: rgb(255 255 255 / 76%); font-size: 11px; font-weight: 800; letter-spacing: .04em; }
  .library-preview-name { display: -webkit-box; overflow: hidden; margin: 1px 0 0; color: #fff; font-size: 1.02rem; font-weight: 820; letter-spacing: -.025em; line-height: 1.25; overflow-wrap: anywhere; -webkit-box-orient: vertical; line-clamp: 3; -webkit-line-clamp: 3; }
  .library-preview-details { display: -webkit-box; overflow: hidden; align-self: start; margin: 0; color: rgb(255 255 255 / 77%); font-size: 12px; line-height: 1.5; overflow-wrap: anywhere; -webkit-box-orient: vertical; line-clamp: 3; -webkit-line-clamp: 3; }
  .library-preview-updated { display: flex; align-items: center; gap: 6px; min-width: 0; margin: 0; color: rgb(255 255 255 / 62%); font-size: 11px; line-height: 1.3; }
  .library-preview-updated :global(.mx-icon) { flex: 0 0 auto; color: rgb(255 255 255 / 58%); }
  .library-preview-overlay .library-preview-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; margin: 0; }
  .library-preview-overlay .library-preview-actions a,
  .library-preview-overlay .library-preview-actions button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    min-height: 44px;
    padding: 7px 8px;
    border: 1px solid rgb(255 255 255 / 22%);
    border-radius: 9px;
    background: rgb(255 255 255 / 8%);
    color: #fff;
    font-size: .69rem;
    font-weight: 760;
    line-height: 1.2;
    text-align: center;
    text-decoration: none;
    white-space: nowrap;
    transition: background var(--mx-motion-fast), border-color var(--mx-motion-fast), transform var(--mx-motion-fast);
  }
  .library-preview-overlay .library-preview-actions :global(.mx-icon) { flex: 0 0 auto; }
  .library-preview-overlay .library-preview-primary { border-color: var(--mx-accent-strong); background: var(--mx-accent); color: var(--mx-accent-foreground); box-shadow: 0 3px 10px color-mix(in srgb, var(--mx-accent) 24%, transparent); }
  .library-preview-overlay .library-preview-actions a:hover,
  .library-preview-overlay .library-preview-actions button:hover { border-color: rgb(255 255 255 / 42%); background: rgb(255 255 255 / 16%); color: #fff; transform: translateY(-1px); }
  .library-preview-overlay .library-preview-primary:hover { border-color: var(--mx-accent-hover); background: var(--mx-accent-hover); color: var(--mx-accent-foreground); }
  .library-preview-overlay .library-preview-actions button:disabled { opacity: .55; cursor: wait; transform: none; }
  .library-preview-more { min-width: 0; border-top: 1px solid rgb(255 255 255 / 16%); padding-top: 5px; }
  .library-preview-more > summary { display: flex; align-items: center; min-height: 44px; color: rgb(255 255 255 / 75%); cursor: pointer; font-size: 11px; font-weight: 740; list-style: none; }
  .library-preview-more > summary::-webkit-details-marker { display: none; }
  .library-preview-more > summary span { display: inline-flex; align-items: center; gap: 5px; }
  .library-preview-more > summary:hover { color: #fff; }
  .library-preview-more-content { display: grid; gap: 8px; padding-top: 6px; }
  .library-preview-secondary-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
  .library-preview-secondary-actions a,
  .library-preview-secondary-actions button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-width: 0;
    min-height: 44px;
    padding: 5px 6px;
    border: 1px solid rgb(255 255 255 / 18%);
    border-radius: 7px;
    background: rgb(255 255 255 / 6%);
    color: rgb(255 255 255 / 88%);
    font-size: .68rem;
    font-weight: 700;
    line-height: 1.2;
    text-align: center;
    text-decoration: none;
  }
  .library-preview-secondary-actions :global(.mx-icon) { flex: 0 0 auto; }
  .library-preview-secondary-actions button:disabled { opacity: .55; cursor: wait; }
  .library-preview-delete { display: grid; gap: 6px; padding-top: 7px; border-top: 1px solid rgb(255 255 255 / 13%); }
  .library-preview-delete p { margin: 0; color: rgb(255 255 255 / 62%); font-size: 11px; line-height: 1.4; }
  .library-preview-overlay .library-preview-delete .danger-button { display: inline-flex; align-items: center; justify-self: start; gap: 5px; min-height: 44px; padding: 5px 8px; border: 1px solid color-mix(in srgb, var(--mx-danger) 68%, white); border-radius: 7px; background: color-mix(in srgb, var(--mx-danger) 84%, transparent); color: #fff; font-size: .7rem; font-weight: 750; }
  .library-pagination { display: flex; justify-content: center; align-items: center; gap: .8rem; padding: .75rem 0; color: var(--mx-muted); font-size: .82rem; }
  .library-pagination span { min-width: 150px; text-align: center; }
  .library-pagination small { display: block; font-size: 12px; }
  .library-preview-actions { margin-top: .7rem; }
  @media (max-width: 900px) { .resume-workflow { grid-template-columns: 1fr; } }
  @media (max-width: 560px) {
    .resume-library-page :global(.ui-page-actions) { width: 100%; }
    .resume-library-page :global(.ui-page-actions a) { flex: 1 1 auto; }
    .resume-workflow-step { padding: 11px; }
  }
  @media (hover: none) {
    .library-preview-open { min-height: 250px; }
    .library-preview-open :global(.resume-thumbnail) { height: 230px; min-height: 230px; max-height: 230px; }
    .library-preview-overlay { position: relative; inset: auto; opacity: 1; visibility: visible; padding: 14px; border-top: 1px solid var(--mx-border); background: var(--mx-surface); color: var(--mx-text); }
    .library-resume-copy { height: auto; grid-template-rows: auto; }
    .library-preview-overlay { background: var(--mx-surface); color: var(--mx-text); }
    .library-preview-kind, .library-preview-details, .library-preview-updated { color: var(--mx-muted); }
    .library-preview-kind :global(.mx-icon), .library-preview-updated :global(.mx-icon) { color: var(--mx-accent-strong); }
    .library-preview-format { border-color: var(--mx-border); background: var(--mx-surface-muted); color: var(--mx-muted); }
    .library-preview-name { color: var(--mx-text); }
    .library-preview-overlay .library-preview-actions a, .library-preview-overlay .library-preview-actions button { border-color: var(--mx-border); background: var(--mx-surface-muted); color: var(--mx-text); }
    .library-preview-overlay .library-preview-primary { border-color: var(--mx-accent-strong); background: var(--mx-accent); color: var(--mx-accent-foreground); }
    .library-preview-more { border-color: var(--mx-border); }
    .library-preview-more > summary { color: var(--mx-muted); }
    .library-preview-secondary-actions a, .library-preview-secondary-actions button { border-color: var(--mx-border); background: var(--mx-surface-muted); color: var(--mx-text); }
    .library-preview-delete { border-color: var(--mx-border); }
    .library-preview-delete p { color: var(--mx-muted); }
    .library-preview-overlay .library-preview-delete .danger-button { border-color: var(--mx-danger); background: var(--mx-danger); color: var(--mx-danger-foreground); }
  }
  @media (max-width: 620px) {
    .library-resume-card { grid-template-columns: minmax(0, 1fr); gap: .65rem; padding: .7rem; }
    .library-preview-sheet { width: min(100%, 220px); justify-self: center; }
    .library-pagination { gap: .45rem; }
  }
</style>
