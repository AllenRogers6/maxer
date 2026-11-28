<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  export let data: PageData;
  let skipDialogOpen = false;

  type ProfileDraft = {
    fullName: string; email: string; phone: string; location: string; summary: string;
    skills: string; experience: string; education: string; certifications: string;
    city: string; state: string; postalCode: string; country: string;
    linkedinUrl: string; portfolioUrl: string; githubUrl: string; otherLinks: string;
    projects: string; volunteerExperience: string; awards: string; languages: string;
    applicationSource: string;
  };

  const emptyProfile: ProfileDraft = {
    fullName: '', email: '', phone: '', location: '', summary: '', skills: '',
    experience: '', education: '', certifications: '', city: '', state: '',
    postalCode: '', country: '', linkedinUrl: '', portfolioUrl: '', githubUrl: '',
    otherLinks: '', projects: '', volunteerExperience: '', awards: '', languages: '',
    applicationSource: ''
  };

  const steps = [
    { title: 'Your details', description: 'Contact information and resume' },
    { title: 'Your experience', description: 'Skills, work, and education' },
    { title: 'Your job search', description: 'Roles and work preferences' },
    { title: 'Review', description: 'Confirm your setup' }
  ];

  const employmentOptions = [
    { value: 'fulltime', label: 'Full-time' },
    { value: 'parttime', label: 'Part-time' },
    { value: 'internship', label: 'Internship' },
    { value: 'contract', label: 'Contract' },
    { value: 'temporary', label: 'Temporary' }
  ];

  const industryOptions = [
    { value: 'technology', label: 'Technology' },
    { value: 'healthcare', label: 'Healthcare' },
    { value: 'finance', label: 'Finance' },
    { value: 'education', label: 'Education' },
    { value: 'retail', label: 'Retail' },
    { value: 'logistics', label: 'Logistics' },
    { value: 'manufacturing', label: 'Manufacturing' },
    { value: 'hospitality', label: 'Hospitality' },
    { value: 'construction', label: 'Construction and trades' },
    { value: 'government', label: 'Government' },
    { value: 'professional_services', label: 'Professional services' },
    { value: 'cleaning_facilities', label: 'Cleaning and facilities' }
  ];

  const shiftOptions = [
    { value: 'day', label: 'Day' },
    { value: 'evening', label: 'Evening' },
    { value: 'overnight', label: 'Overnight' },
    { value: 'weekend', label: 'Weekend' },
    { value: 'flexible', label: 'Flexible' }
  ];

  let step = 1;
  let profileDraft: ProfileDraft = {
    ...emptyProfile,
    ...data.profile,
    city: data.profile?.city ?? '',
    state: data.profile?.state ?? '',
    postalCode: data.profile?.postalCode ?? '',
    country: data.profile?.country ?? '',
    linkedinUrl: data.profile?.linkedinUrl ?? '',
    portfolioUrl: data.profile?.portfolioUrl ?? '',
    githubUrl: data.profile?.githubUrl ?? '',
    otherLinks: data.profile?.otherLinks ?? '',
    projects: data.profile?.projects ?? '',
    volunteerExperience: data.profile?.volunteerExperience ?? '',
    awards: data.profile?.awards ?? '',
    languages: data.profile?.languages ?? '',
    applicationSource: data.profile?.applicationSource ?? ''
  };

  let resumes: PageData['resumes'] = [...data.resumes];
  let selectedFile: File | null = null;
  let resumeId: string | null = null;
  let resumeLabel = '';
  let busy = false;
  let notice = '';
  let errorMessage = '';
  let reviewed = false;

  let locationLabel = data.preferences.locationLabel === 'Minneapolis–Saint Paul, MN' && !data.preferences.postalCode
    ? '' : data.preferences.locationLabel;
  let postalCode = data.preferences.postalCode ?? (/^\d{5}/.test(profileDraft.postalCode) ? profileDraft.postalCode.slice(0, 5) : '');
  let radiusMiles = data.preferences.radiusMiles;
  let maxCommuteMinutes = data.preferences.maxCommuteMinutes ?? 45;
  let employmentTypes = [...data.preferences.employmentTypes];
  let includeRemote = data.preferences.includeRemote;
  let preferredWorkArrangement = data.preferences.preferredWorkArrangement ?? 'any';
  let includeContract = data.preferences.includeContract;
  let minimumPay = data.preferences.minimumPayCents === null ? '' : String(data.preferences.minimumPayCents / 100);
  let targetTitlesText = data.preferences.targetTitles.join('\n');
  let requiredKeywordsText = data.preferences.requiredKeywords.join('\n');
  let preferredKeywordsText = data.preferences.preferredKeywords.join('\n');
  let excludedKeywordsText = data.preferences.excludedKeywords.join('\n');
  let preferredIndustries = [...(data.preferences.preferredIndustries ?? [])];
  let preferredShifts = [...(data.preferences.preferredShifts ?? [])];

  function splitTerms(value: string, limit: number): string[] {
    return [...new Set(value.split(/[\r\n,;]+/).map((term) => term.trim()).filter(Boolean))].slice(0, limit);
  }

  function selectFile(event: Event) {
    selectedFile = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
    errorMessage = '';
    notice = '';
  }

  async function importResume(id: string, filename: string) {
    busy = true;
    resumeId = null;
    resumeLabel = '';
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/resumes/' + id + '/extract', { method: 'POST' });
      const result = await response.json() as {
        extraction?: { profile: Partial<ProfileDraft>; format: string; pageCount: number | null };
        error?: string;
      };
      if (!response.ok || !result.extraction) throw new Error(result.error ?? 'Resume could not be parsed.');
      const extracted = result.extraction.profile;
      const nonEmpty = Object.fromEntries(
        Object.entries(extracted).filter(([, value]) => typeof value === 'string' && value.trim() !== '')
      ) as Partial<ProfileDraft>;
      profileDraft = { ...profileDraft, ...nonEmpty };
      if (extracted.postalCode?.trim()) postalCode = /^\d{5}/.test(extracted.postalCode.trim()) ? extracted.postalCode.trim().slice(0, 5) : '';
      if (extracted.location?.trim() && !locationLabel) locationLabel = extracted.location.trim();
      resumeId = id;
      resumeLabel = filename + ' · ' + result.extraction.format +
        (result.extraction.pageCount === null ? '' : ' · ' + result.extraction.pageCount + ' pages');
      notice = 'Resume imported locally. Review every extracted field; nothing is confirmed until you finish onboarding.';
      step = 1;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be parsed.';
    } finally {
      busy = false;
    }
  }

  async function uploadAndImport() {
    errorMessage = '';
    notice = '';
    if (!selectedFile) {
      errorMessage = 'Choose a PDF or DOCX resume first.';
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      errorMessage = 'Resume files must be 10 MiB or smaller.';
      return;
    }
    busy = true;
    try {
      const body = new FormData();
      body.set('file', selectedFile);
      const response = await fetch('/api/resumes', { method: 'POST', body });
      const result = await response.json() as { resume?: { id: string; filename: string }; error?: string };
      if (!response.ok || !result.resume) throw new Error(result.error ?? 'Resume could not be uploaded.');
      resumes = [result.resume as PageData['resumes'][number], ...resumes.filter((item) => item.id !== result.resume!.id)];
      selectedFile = null;
      await importResume(result.resume.id, result.resume.filename);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume could not be uploaded.';
      busy = false;
    }
  }

  function continueManually() {
    resumeId = null;
    resumeLabel = '';
    notice = 'You can complete your profile manually. You can add resumes later from Documents.';
    errorMessage = '';
  }

  function validateCurrentStep(): boolean {
    errorMessage = '';
    if (step === 1) {
      if (!profileDraft.fullName.trim()) {
        errorMessage = 'Enter your name, or import it from a resume.';
        return false;
      }
      if (profileDraft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profileDraft.email.trim())) {
        errorMessage = 'Enter a valid email address, or leave it blank.';
        return false;
      }
    }
    if (step === 3) {
      if (locationLabel.trim().length < 2) {
        errorMessage = 'Enter the city or region where you want to search.';
        return false;
      }
      if (postalCode.trim() && !/^\d{5}$/.test(postalCode.trim())) {
        errorMessage = 'Enter a five-digit ZIP code or leave it blank.';
        return false;
      }
      if (!employmentTypes.length) {
        errorMessage = 'Choose at least one type of employment.';
        return false;
      }
      const minimum = minimumPay.trim() === '' ? null : Number(minimumPay);
      if (minimum !== null && (!Number.isFinite(minimum) || minimum < 0 || minimum > 200000)) {
        errorMessage = 'Enter a valid minimum pay amount between 0 and 200,000, or leave it blank.';
        return false;
      }
    }
    return true;
  }

  function nextStep() {
    if (!validateCurrentStep()) return;
    step = Math.min(4, step + 1);
    reviewed = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function previousStep() {
    errorMessage = '';
    step = Math.max(1, step - 1);
    reviewed = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function goToStep(target: number) {
    if (target < step && target >= 1) {
      step = target;
      errorMessage = '';
      reviewed = false;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function skipOnboarding() {
    if (busy) return;
    skipDialogOpen = false;
    busy = true;
    errorMessage = '';
    try {
      const response = await fetch('/api/onboarding/skip', { method: 'POST' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Onboarding could not be skipped.');
      location.assign('/');
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Onboarding could not be skipped.';
    } finally { busy = false; }
  }

  async function finishOnboarding() {
    errorMessage = '';
    notice = '';
    if (!reviewed) {
      errorMessage = 'Confirm that you reviewed your profile and job preferences.';
      return;
    }
    if (!validateCurrentStep()) return;
    busy = true;
    try {
      const minimum = minimumPay.trim() === '' ? null : Number(minimumPay);
      const response = await fetch('/api/onboarding', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          reviewed: true,
          resumeId,
          profile: profileDraft,
          preferences: {
            locationLabel: locationLabel.trim(),
            postalCode: postalCode.trim() ? postalCode.trim() : null,
            radiusMiles: Number(radiusMiles),
            employmentTypes,
            includeRemote,
            preferredWorkArrangement,
            includeContract: includeContract || employmentTypes.includes('contract') || employmentTypes.includes('temporary'),
            minimumPayCents: minimum === null ? null : Math.round(minimum * 100),
            targetTitles: splitTerms(targetTitlesText, 10),
            requiredKeywords: splitTerms(requiredKeywordsText, 30),
            preferredKeywords: splitTerms(preferredKeywordsText, 30),
            excludedKeywords: splitTerms(excludedKeywordsText, 30),
            preferredIndustries,
            preferredShifts,
            maxCommuteMinutes: Number(maxCommuteMinutes)
          }
        })
      });
      const result = await response.json() as { error?: string; completed?: boolean };
      if (!response.ok || !result.completed) throw new Error(result.error ?? 'Onboarding could not be completed.');
      location.assign('/');
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Onboarding could not be completed.';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <title>Welcome to Maxer · Set up your workspace</title>
  <meta name="description" content="Set up your private job-search profile and preferences in Maxer." />
</svelte:head>

<main class="content standalone onboarding-page">
  <PageHeader
    title="Set up your job search"
    description="A few details help Maxer find relevant roles, understand your experience, and prepare more accurate job applications. You can change everything later."
  >
    <svelte:fragment slot="actions">

    <Badge  tone="info">Step {step} of {steps.length}</Badge>
    <a  class="quiet-button" href="/">Return to jobs</a>
    </svelte:fragment>
  </PageHeader>

  <div class="onboarding-progress" role="progressbar" aria-label="Setup progress" aria-valuemin="1" aria-valuemax={steps.length} aria-valuenow={step}>
    <span style={'width:' + (step / steps.length * 100) + '%'}></span>
  </div>
  <nav class="onboarding-steps" aria-label="Setup progress">
    {#each steps as item, index}
      <button type="button" class:active={step === index + 1} class:complete={step > index + 1} aria-current={step === index + 1 ? 'step' : undefined} onclick={() => goToStep(index + 1)}>
        <span class="step-number">{#if step > index + 1}<Icon name="check" size={16} />{:else}{index + 1}{/if}</span>
        <span><strong>{item.title}</strong><small>{item.description}</small></span>
      </button>
    {/each}
  </nav>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  {#if step === 1}
    <section class="panel wizard-panel">
      <p class="eyebrow">STEP 1 OF 4 · YOUR DETAILS</p>
      <h2>Start with your profile</h2>
      <p class="muted">Upload a resume to prefill the information below, or enter it yourself. Resume extraction runs locally on this device.</p>

      <div class="resume-import">
        <div>
          <h3>Use a resume to fill this out</h3>
          <p class="fine-print">PDF or DOCX · 10 MiB maximum · Your original file stays in Maxer’s private local storage.</p>
          <div class="resume-upload-row">
            <label class="file-picker">Choose resume<input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onchange={selectFile} /></label>
            {#if selectedFile}<span class="fine-print">{selectedFile.name}</span>{/if}
            <button class="secondary" type="button" onclick={uploadAndImport} disabled={busy || !selectedFile}>{busy ? 'Importing…' : 'Upload and autofill'}</button>
          </div>
          {#if resumes.length}
            <div class="existing-resumes">
              <span class="fine-print">Or use a resume already stored in Maxer:</span>
              {#each resumes as resume}
                <button class="resume-choice" type="button" onclick={() => importResume(resume.id, resume.filename)} disabled={busy}>
                  <span>{resume.filename}</span><span>Use to autofill</span>
                </button>
              {/each}
            </div>
          {/if}
          {#if resumeLabel}<p class="import-success">Selected: {resumeLabel}</p>{/if}
        </div>
      </div>

      <div class="section-heading"><div><h3>Contact information</h3><p class="fine-print">These details can be used when preparing job applications. Review them for accuracy.</p></div></div>
      <div class="form-grid">
        <label>Full name<input bind:value={profileDraft.fullName} maxlength="90" autocomplete="name" required /></label>
        <label>Email address<input type="email" bind:value={profileDraft.email} maxlength="254" autocomplete="email" /></label>
        <label>Phone number<input type="tel" bind:value={profileDraft.phone} maxlength="40" autocomplete="tel" /></label>
        <label>Location shown on applications<input bind:value={profileDraft.location} maxlength="100" placeholder="City, State" /></label>
        <label>City<input bind:value={profileDraft.city} maxlength="100" autocomplete="address-level2" /></label>
        <label>State or province<input bind:value={profileDraft.state} maxlength="100" autocomplete="address-level1" /></label>
        <label>ZIP or postal code<input bind:value={profileDraft.postalCode} maxlength="24" autocomplete="postal-code" /></label>
        <label>Country<input bind:value={profileDraft.country} maxlength="100" autocomplete="country-name" /></label>
      </div>
      <p class="fine-print">No resume is required. You can complete your profile manually and upload documents later.</p>
      <button class="quiet-button" type="button" onclick={continueManually}>Continue without a resume</button>
    </section>
  {:else if step === 2}
    <section class="panel wizard-panel">
      <p class="eyebrow">STEP 2 OF 4 · YOUR EXPERIENCE</p>
      <h2>Tell Maxer what you bring</h2>
      <p class="muted">This information improves job matching and gives application preparation a reliable source of facts. Include only details you can verify.</p>
      <label>Professional summary<textarea bind:value={profileDraft.summary} rows="4" maxlength="5000" placeholder="A short overview of your experience and strengths"></textarea></label>
      <label>Skills<textarea bind:value={profileDraft.skills} rows="5" maxlength="5000" placeholder="Technical skills, tools, certifications, languages, and strengths"></textarea></label>
      <label>Work history<textarea bind:value={profileDraft.experience} rows="8" maxlength="12000" placeholder="Employer, role, dates, and responsibilities or achievements"></textarea></label>
      <label>Education<textarea bind:value={profileDraft.education} rows="4" maxlength="8000" placeholder="Schools, programs, degrees, and dates"></textarea></label>
      <label>Certifications and licenses<textarea bind:value={profileDraft.certifications} rows="3" maxlength="8000"></textarea></label>
      <details class="optional-details">
        <summary>Additional profile details</summary>
        <label>LinkedIn URL<input type="url" bind:value={profileDraft.linkedinUrl} maxlength="2048" placeholder="https://www.linkedin.com/in/…" /></label>
        <label>Portfolio URL<input type="url" bind:value={profileDraft.portfolioUrl} maxlength="2048" /></label>
        <label>GitHub URL<input type="url" bind:value={profileDraft.githubUrl} maxlength="2048" /></label>
        <label>Other professional links<textarea bind:value={profileDraft.otherLinks} rows="3" maxlength="5000" placeholder="Project name — https://…"></textarea></label>
        <label>Projects and selected work<textarea bind:value={profileDraft.projects} rows="4" maxlength="12000"></textarea></label>
        <label>Volunteer experience<textarea bind:value={profileDraft.volunteerExperience} rows="3" maxlength="8000"></textarea></label>
        <label>Awards and honors<textarea bind:value={profileDraft.awards} rows="3" maxlength="5000"></textarea></label>
        <label>Languages<textarea bind:value={profileDraft.languages} rows="3" maxlength="3000"></textarea></label>
        <label>Default application source answer<input bind:value={profileDraft.applicationSource} maxlength="120" placeholder="Only enter an answer that is consistently accurate" /></label>
      </details>
    </section>
  {:else if step === 3}
    <section class="panel wizard-panel">
      <p class="eyebrow">STEP 3 OF 4 · YOUR JOB SEARCH</p>
      <h2>What kind of work are you looking for?</h2>
      <p class="muted">These preferences guide job discovery and matching. You can leave optional filters open to see a broader range of opportunities.</p>

      <label>Job titles or roles you’re interested in<textarea bind:value={targetTitlesText} rows="3" placeholder="Software developer&#10;IT support specialist&#10;Cybersecurity analyst"></textarea><small>One title per line. Add up to 10; use related titles to broaden discovery.</small></label>
      <div class="preference-group">
        <h3>Industries you’re interested in</h3>
        <div class="choice-grid">
          {#each industryOptions as item}
            <label class="choice"><input type="checkbox" bind:group={preferredIndustries} value={item.value} /><span>{item.label}</span></label>
          {/each}
        </div>
      </div>
      <div class="preference-group">
        <h3>Employment types</h3>
        <div class="choice-grid">
          {#each employmentOptions as item}
            <label class="choice"><input type="checkbox" bind:group={employmentTypes} value={item.value} /><span>{item.label}</span></label>
          {/each}
        </div>
      </div>
      <div class="form-grid">
        <label>Preferred work arrangement<select bind:value={preferredWorkArrangement}>
          <option value="any">No preference</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option>
        </select></label>
        <label>Minimum pay (amount shown in job listings)<input type="number" min="0" max="200000" step="0.01" bind:value={minimumPay} placeholder="No minimum" /></label>
        <label>Search location<input bind:value={locationLabel} maxlength="120" placeholder="City, State or region" required /></label>
        <label>ZIP code for nearby searches<input bind:value={postalCode} maxlength="5" inputmode="numeric" placeholder="5-digit ZIP (optional)" /></label>
        <label>Search radius<select bind:value={radiusMiles}>
          <option value={5}>5 miles</option><option value={10}>10 miles</option><option value={25}>25 miles</option><option value={50}>50 miles</option><option value={75}>75 miles</option><option value={100}>100 miles</option><option value={150}>150 miles</option>
        </select></label>
        <label>Maximum preferred commute<select bind:value={maxCommuteMinutes}>
          <option value={15}>15 minutes</option><option value={30}>30 minutes</option><option value={45}>45 minutes</option><option value={60}>60 minutes</option><option value={90}>90 minutes</option><option value={120}>2 hours</option><option value={180}>3 hours</option>
        </select></label>
      </div>
      <label class="choice"><input type="checkbox" bind:checked={includeRemote} /><span>Include remote roles in addition to my selected arrangement</span></label>
      <label class="choice"><input type="checkbox" bind:checked={includeContract} /><span>Include contract and temporary opportunities</span></label>

      <div class="preference-group">
        <h3>Preferred shifts</h3>
        <div class="choice-grid">
          {#each shiftOptions as item}
            <label class="choice"><input type="checkbox" bind:group={preferredShifts} value={item.value} /><span>{item.label}</span></label>
          {/each}
        </div>
      </div>
      <div class="form-grid">
        <label>Skills or requirements to prioritize<textarea bind:value={requiredKeywordsText} rows="3" placeholder="One keyword or phrase per line"></textarea><small>Use for must-have terms that matter to your search.</small></label>
        <label>Additional skills or interests<textarea bind:value={preferredKeywordsText} rows="3" placeholder="One keyword or phrase per line"></textarea><small>These broaden your matching signals without excluding other roles.</small></label>
        <label>Roles or terms to avoid<textarea bind:value={excludedKeywordsText} rows="3" placeholder="One keyword or phrase per line"></textarea></label>
      </div>
    </section>
  {:else}
    <section class="panel wizard-panel">
      <p class="eyebrow">STEP 4 OF 4 · FINAL REVIEW</p>
      <h2>Review your Maxer setup</h2>
      <p class="muted">Check that the information is accurate. Maxer uses your confirmed profile for application preparation and your preferences for job discovery and matching.</p>
      <div class="review-block">
        <div><h3>Contact profile</h3><button class="text-button" type="button" onclick={() => goToStep(1)}>Edit</button></div>
        <strong>{profileDraft.fullName}</strong>
        <p>{[profileDraft.email, profileDraft.phone, profileDraft.location].filter(Boolean).join(' · ') || 'No contact details added'}</p>
        {#if resumeLabel}<p class="fine-print">Resume source: {resumeLabel}</p>{:else}<p class="fine-print">Manual profile · No resume selected</p>{/if}
      </div>
      <div class="review-block">
        <div><h3>Experience and skills</h3><button class="text-button" type="button" onclick={() => goToStep(2)}>Edit</button></div>
        <p>{profileDraft.summary || 'No summary added'}</p>
        <p><strong>Skills:</strong> {profileDraft.skills || 'Not added'}</p>
        <p><strong>Work history:</strong> {profileDraft.experience ? 'Added' : 'Not added'}</p>
        <p><strong>Education:</strong> {profileDraft.education ? 'Added' : 'Not added'}</p>
      </div>
      <div class="review-block">
        <div><h3>Job preferences</h3><button class="text-button" type="button" onclick={() => goToStep(3)}>Edit</button></div>
        <p><strong>Target roles:</strong> {splitTerms(targetTitlesText, 10).join(', ') || 'Open to exploring roles'}</p>
        <p><strong>Industries:</strong> {industryOptions.filter((item) => preferredIndustries.includes(item.value)).map((item) => item.label).join(', ') || 'No industry filter'}</p>
        <p><strong>Employment:</strong> {employmentOptions.filter((item) => employmentTypes.includes(item.value)).map((item) => item.label).join(', ')}</p>
        <p><strong>Location:</strong> {locationLabel}{postalCode ? ' · ' + postalCode : ''} · {radiusMiles} mile radius</p>
        <p><strong>Work arrangement:</strong> {preferredWorkArrangement === 'any' ? 'No preference' : preferredWorkArrangement}</p>
        <p><strong>Minimum pay:</strong> {minimumPay.trim() ? '$' + minimumPay : 'No minimum'}</p>
        <p><strong>Preferred shifts:</strong> {shiftOptions.filter((item) => preferredShifts.includes(item.value)).map((item) => item.label).join(', ') || 'No shift preference'}</p>
      </div>
      <label class="review-confirm"><input type="checkbox" bind:checked={reviewed} /> I reviewed these details and confirm they accurately represent my profile and job-search preferences.</label>
      <p class="fine-print">Your profile and resume files stay in Maxer’s private local storage. Resume extraction is performed locally. Any optional AI assistance is controlled separately and requires its own consent.</p>
    </section>
  {/if}

  <div class="wizard-actions">
    <button class="text-button" type="button" onclick={() => skipDialogOpen = true} disabled={busy}>Skip for now</button>
    {#if step > 1}<button class="secondary" type="button" onclick={previousStep} disabled={busy}>Back</button>{:else}<span></span>{/if}
    {#if step < 4}
      <button class="primary" type="button" onclick={nextStep} disabled={busy}>Continue</button>
    {:else}
      <button class="primary" type="button" onclick={finishOnboarding} disabled={busy || !reviewed}>{busy ? 'Saving setup…' : 'Finish setup and open Maxer'}</button>
    {/if}
  </div>
  <Dialog bind:open={skipDialogOpen} title="Skip profile and job-preference setup?" description="You can finish this setup later from Preferences. No profile or job preference values will be saved from the incomplete wizard.">
    <p>Maxer will open your workspace without the details that improve job matching and application preparation.</p>
    <div class="job-actions">
      <button class="primary" type="button" onclick={skipOnboarding} disabled={busy}>Skip setup</button>
      <button class="secondary" type="button" onclick={() => skipDialogOpen = false} disabled={busy}>Continue setup</button>
    </div>
  </Dialog>
</main>

<style>
  .onboarding-page { display: grid; gap: 15px; max-width: 960px; margin-inline: auto; padding-bottom: 4rem; }
  .onboarding-page :global(.ui-page-header) { margin: 0; }
  .onboarding-page :global(.ui-page-description) { max-width: 720px; }
  .onboarding-progress { height: 7px; overflow: hidden; border-radius: 99px; background: var(--mx-border); }
  .onboarding-progress span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent); transition: width var(--mx-motion-normal); }
  .onboarding-steps button { min-height: 78px; transition: border-color var(--mx-motion-fast),background var(--mx-motion-fast); }
  .onboarding-steps button:hover { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); }
  .onboarding-steps button.active { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); }
  .onboarding-steps button.active .step-number { background: var(--mx-accent); color: var(--mx-accent-foreground); }
  .onboarding-page .wizard-panel { border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); color: var(--mx-text); box-shadow: none; }
  .onboarding-page .wizard-panel .muted,.onboarding-page .wizard-panel .fine-print { color: var(--mx-muted); }
  .onboarding-page .wizard-panel input:not([type=checkbox]),.onboarding-page .wizard-panel textarea,.onboarding-page .wizard-panel select { border-color: var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface-muted); color: var(--mx-text); }
  .onboarding-page input[type=checkbox],.onboarding-page input[type=radio] { accent-color: var(--mx-accent-strong); }
  .onboarding-page #resume-import,.onboarding-page .resume-import,.onboarding-page .review-block,.onboarding-page .optional-details { scroll-margin-top: 24px; }
  @media (max-width: 700px) {
    .onboarding-page :global(.ui-page-actions) { width: 100%; }
    .onboarding-page :global(.ui-page-actions a) { flex: 1; }
  }

  .onboarding-page { max-width: 960px; margin-inline: auto; padding-bottom: 4rem; }
  .onboarding-intro { max-width: 720px; margin: 1.5rem auto 2rem; text-align: center; }
  .onboarding-intro h1 { margin: .35rem 0 .7rem; font-size: clamp(2rem, 5vw, 3rem); line-height: 1.08; }
  .onboarding-steps { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .6rem; margin: 0 0 1.25rem; }
  .onboarding-steps button { display: flex; align-items: center; gap: .65rem; min-width: 0; padding: .8rem; text-align: left; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); color: var(--mx-text); }
  .onboarding-steps button:disabled { opacity: 1; }
  .onboarding-steps button.active { border-color: var(--mx-accent-strong); background: var(--mx-surface); }
  .onboarding-steps button.complete .step-number { background: var(--mx-accent); color: var(--mx-accent-foreground); }
  .step-number { display: grid; place-items: center; flex: 0 0 2rem; width: 2rem; height: 2rem; border-radius: 50%; background: var(--mx-surface-muted); font-weight: 700; }
  .onboarding-steps strong, .onboarding-steps small { display: block; }
  .onboarding-steps strong { font-size: .9rem; }
  .onboarding-steps small { margin-top: .15rem; color: var(--mx-muted); font-size: 12px; }
  .wizard-panel { display: grid; gap: 1rem; }
  .wizard-panel > h2 { margin: -.65rem 0 0; }
  .wizard-panel h3 { margin: 0; }
  .wizard-panel label:not(.choice):not(.review-confirm) { display: grid; gap: .4rem; font-weight: 600; }
  .wizard-panel label small { color: var(--mx-muted); font-size: .78rem; font-weight: 400; }
  .wizard-panel input:not([type=checkbox]), .wizard-panel textarea, .wizard-panel select { width: 100%; min-width: 0; padding: .7rem .8rem; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface); color: var(--mx-text); font: inherit; font-weight: 400; }
  .wizard-panel textarea { resize: vertical; }
  .resume-import { padding: 1rem; border: 1px dashed var(--mx-border-strong, var(--mx-border)); border-radius: 12px; background: var(--mx-surface-muted); }
  .resume-import h3 { margin-bottom: .25rem; }
  .resume-upload-row { display: flex; align-items: center; flex-wrap: wrap; gap: .65rem; margin-top: .8rem; }
  .file-picker { display: inline-flex !important; align-items: center; padding: .65rem .85rem; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface); cursor: pointer; }
  .file-picker input { position: absolute; width: 1px !important; height: 1px; opacity: 0; }
  .existing-resumes { display: grid; gap: .35rem; margin-top: .8rem; }
  .resume-choice { display: flex; justify-content: space-between; gap: 1rem; padding: .55rem .7rem; border: 1px solid var(--mx-border); border-radius: 8px; background: var(--mx-surface); color: var(--mx-text); text-align: left; }
  .resume-choice span:last-child, .text-button { color: var(--mx-accent-strong); font-weight: 600; }
  .import-success { margin: .6rem 0 0; color: var(--mx-success); font-size: .85rem; }
  .section-heading { margin-top: .6rem; }
  .form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .85rem; }
  .preference-group { display: grid; gap: .6rem; }
  .choice-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; }
  .choice { display: flex; align-items: flex-start; gap: .55rem; padding: .65rem .75rem; border: 1px solid var(--mx-border); border-radius: 9px; font-weight: 400; }
  .choice input, .review-confirm input { margin-top: .15rem; accent-color: var(--mx-accent-strong); }
  .optional-details { padding-top: .6rem; border-top: 1px solid var(--mx-border); }
  .optional-details summary { cursor: pointer; font-weight: 600; }
  .optional-details > label { margin-top: .85rem; }
  .review-block { padding: .9rem 0; border-bottom: 1px solid var(--mx-border); }
  .review-block > div { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: .45rem; }
  .review-block p { margin: .3rem 0; }
  .text-button { border: 0; background: transparent; cursor: pointer; }
  .review-confirm { display: flex; align-items: flex-start; gap: .7rem; padding: .9rem; border: 1px solid var(--mx-border); border-radius: 10px; }
  .wizard-actions { display: flex; justify-content: space-between; gap: .75rem; margin: 1rem 0 2rem; }
  @media (max-width: 700px) {
    .onboarding-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .form-grid, .choice-grid { grid-template-columns: 1fr; }
    .resume-upload-row { align-items: stretch; flex-direction: column; }
    .resume-upload-row > * { max-width: 100%; }
  }
</style>
