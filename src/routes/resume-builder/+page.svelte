<script lang="ts">
  import { afterUpdate, onDestroy, onMount } from 'svelte';
  import ResumePdfViewer from '#lib/components/ResumePdfViewer.svelte';
  import type { PageData } from './$types.js';

  export let data: PageData;

  type ResumeDraft = {
    fullName: string;
    email: string;
    phone: string;
    location: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    targetTitle: string;
    targetEmployer: string;
    linkedinUrl: string;
    portfolioUrl: string;
    githubUrl: string;
    otherLinks: string;
    summary: string;
    skills: string;
    experience: string;
    education: string;
    certifications: string;
    projects: string;
    volunteerExperience: string;
    awards: string;
    languages: string;
  };

  type ResumeSection = {
    id: string;
    title: string;
    visible: boolean;
    content: string;
  };

  type ResumeDesign = {
    accentColor: string;
    titleColor: string;
    bodyColor: string;
    bodySize: number;
    titleSize: number;
    subtitleSize: number;
    headingSize: number;
    margin: number;
    spacing: 'compact' | 'normal' | 'relaxed';
    lineSpacing: number;
    paragraphSpacing: number;
    pageSize: 'letter' | 'a4';
    headerStyle: 'plain' | 'rule' | 'banner';
    headingCase: 'uppercase' | 'title';
    titleAlignment: 'left' | 'center';
    headingRule: boolean;
    showPageNumbers: boolean;
  };

  type ExportFormat = 'pdf' | 'docx' | 'txt';
  type Template = 'ats' | 'modern' | 'compact' | 'executive';

  const templateChoices: Array<{ id: Template; name: string; description: string }> = [
    { id: 'ats', name: 'ATS Classic', description: 'Clean single-column layout for straightforward scanning.' },
    { id: 'modern', name: 'Modern Teal', description: 'Contemporary hierarchy with restrained color and a top rule.' },
    { id: 'compact', name: 'Compact', description: 'Tighter spacing for experience-heavy resumes.' },
    { id: 'executive', name: 'Executive', description: 'Centered name and stronger section hierarchy.' }
  ];

  const profile = data.profile;
  let draft: ResumeDraft = {
    fullName: profile.fullName ?? '',
    email: profile.email ?? '',
    phone: profile.phone ?? '',
    location: profile.location ?? '',
    city: profile.city ?? '',
    state: profile.state ?? '',
    postalCode: profile.postalCode ?? '',
    country: profile.country ?? '',
    targetTitle: '',
    targetEmployer: '',
    linkedinUrl: profile.linkedinUrl ?? '',
    portfolioUrl: profile.portfolioUrl ?? '',
    githubUrl: profile.githubUrl ?? '',
    otherLinks: profile.otherLinks ?? '',
    summary: profile.summary ?? '',
    skills: profile.skills ?? '',
    experience: profile.experience ?? '',
    education: profile.education ?? '',
    certifications: profile.certifications ?? '',
    projects: profile.projects ?? '',
    volunteerExperience: profile.volunteerExperience ?? '',
    awards: profile.awards ?? '',
    languages: profile.languages ?? ''
  };

  let sections: ResumeSection[] = [
    { id: 'summary', title: 'Professional Summary', visible: true, content: draft.summary },
    { id: 'experience', title: 'Work Experience', visible: true, content: draft.experience },
    { id: 'skills', title: 'Skills', visible: true, content: draft.skills },
    { id: 'education', title: 'Education', visible: true, content: draft.education },
    { id: 'certifications', title: 'Certifications and Licenses', visible: true, content: draft.certifications },
    { id: 'projects', title: 'Projects and Selected Work', visible: Boolean(draft.projects), content: draft.projects },
    { id: 'volunteer', title: 'Volunteer Experience', visible: Boolean(draft.volunteerExperience), content: draft.volunteerExperience },
    { id: 'awards', title: 'Awards and Honors', visible: Boolean(draft.awards), content: draft.awards },
    { id: 'languages', title: 'Languages', visible: Boolean(draft.languages), content: draft.languages },
    { id: 'links', title: 'Professional Links', visible: true, content: '' }
  ];

  const sectionFields: Record<string, keyof ResumeDraft> = {
    summary: 'summary',
    experience: 'experience',
    skills: 'skills',
    education: 'education',
    certifications: 'certifications',
    projects: 'projects',
    volunteer: 'volunteerExperience',
    awards: 'awards',
    languages: 'languages'
  };

  let template: Template = 'modern';
  let design: ResumeDesign = {
    accentColor: '#0A6164',
    titleColor: '#14292F',
    bodyColor: '#1F292B',
    bodySize: 9.4,
    titleSize: 24,
    subtitleSize: 9,
    headingSize: 10.5,
    margin: 50,
    spacing: 'normal',
    lineSpacing: 1.42,
    paragraphSpacing: 5,
    pageSize: 'letter',
    headerStyle: 'rule',
    headingCase: 'uppercase',
    titleAlignment: 'left',
    headingRule: false,
    showPageNumbers: true
  };
  let cjkLocale: 'auto' | 'ja' | 'ko' | 'zh-Hans' | 'zh-Hant' = 'auto';
  let busy = false;
  let errorMessage = '';
  let notice = '';
  let previewBlob: Blob | null = null;
  let previewLoading = false;
  let previewError = '';
  let previewTimer: ReturnType<typeof setTimeout> | undefined;
  let previewController: AbortController | undefined;
  let lastScheduledSignature = '';
  let customSectionCount = 0;

  function requestContent(): ResumeDraft {
    const content = { ...draft };
    for (const section of sections) {
      const field = sectionFields[section.id];
      if (field) content[field] = section.content;
    }
    return content;
  }

  function requestSections() {
    const defaultTitles: Record<string, string> = {
      summary: 'Professional Summary',
      experience: 'Work Experience',
      skills: 'Skills',
      education: 'Education',
      certifications: 'Certifications and Licenses',
      projects: 'Projects and Selected Work',
      volunteer: 'Volunteer Experience',
      awards: 'Awards and Honors',
      languages: 'Languages',
      links: 'Professional Links'
    };
    return sections.map((section) => {
      const title = section.title.trim() || (defaultTitles[section.id] ?? 'Additional Information');
      return section.id.startsWith('custom-')
        ? { id: section.id, title, visible: section.visible, content: section.content }
        : { id: section.id, title, visible: section.visible };
    });
  }

  function sectionMaxLength(id: string): number {
    const limits: Record<string, number> = {
      summary: 5000, skills: 5000, experience: 12000, education: 8000,
      certifications: 8000, projects: 12000, volunteer: 8000, awards: 5000,
      languages: 3000
    };
    return limits[id] ?? 10000;
  }

  function requestBody(format: ExportFormat) {
    return {
      format,
      template,
      cjkLocale: cjkLocale === 'auto' ? undefined : cjkLocale,
      content: requestContent(),
      sections: requestSections(),
      design
    };
  }

  $: previewSignature = JSON.stringify({ draft, sections, template, design, cjkLocale });

  afterUpdate(() => {
    if (!previewSignature || previewSignature === lastScheduledSignature) return;
    lastScheduledSignature = previewSignature;
    schedulePreview();
  });

  onMount(() => {
    if (previewSignature && !lastScheduledSignature) {
      lastScheduledSignature = previewSignature;
      schedulePreview();
    }
  });

  function schedulePreview() {
    if (previewTimer) clearTimeout(previewTimer);
    previewController?.abort();
    previewTimer = setTimeout(() => {
      void refreshPreview();
    }, 650);
  }

  async function refreshPreview() {
    const signature = previewSignature;
    const controller = new AbortController();
    previewController = controller;
    previewLoading = true;
    previewError = '';
    try {
      const response = await fetch('/api/resume-builder', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(requestBody('pdf')),
        signal: controller.signal
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'The PDF preview could not be generated.');
      }
      const blob = await response.blob();
      if (controller.signal.aborted || signature !== previewSignature) return;
      previewBlob = blob;
    } catch (error) {
      if (controller.signal.aborted) return;
      previewError = error instanceof Error ? error.message : 'The PDF preview could not be generated.';
    } finally {
      if (previewController === controller) {
        previewController = undefined;
        previewLoading = false;
      }
    }
  }

  async function download(format: ExportFormat) {
    busy = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/resume-builder', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(requestBody(format))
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
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notice = format.toUpperCase() + ' generated using the current resume content and design.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Resume export failed.';
    } finally {
      busy = false;
    }
  }

  function applyTemplate(value: Template) {
    template = value;
    const presets: Record<Template, ResumeDesign> = {
      ats: {
        accentColor: '#29405E', titleColor: '#141A22', bodyColor: '#191F26',
        bodySize: 9.2, titleSize: 22, subtitleSize: 9, headingSize: 10, margin: 52,
        spacing: 'normal', lineSpacing: 1.38, paragraphSpacing: 3, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      modern: {
        accentColor: '#0A6164', titleColor: '#14292F', bodyColor: '#1F292B',
        bodySize: 9.4, titleSize: 24, subtitleSize: 9, headingSize: 10.5, margin: 50,
        spacing: 'normal', lineSpacing: 1.42, paragraphSpacing: 5, pageSize: 'letter',
        headerStyle: 'rule', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      compact: {
        accentColor: '#2B4F82', titleColor: '#17243A', bodyColor: '#1F2730',
        bodySize: 8.6, titleSize: 20, subtitleSize: 8.5, headingSize: 9.5, margin: 42,
        spacing: 'compact', lineSpacing: 1.34, paragraphSpacing: 2, pageSize: 'letter',
        headerStyle: 'plain', headingCase: 'uppercase', titleAlignment: 'left',
        headingRule: false, showPageNumbers: true
      },
      executive: {
        accentColor: '#40516D', titleColor: '#1A2940', bodyColor: '#202832',
        bodySize: 9.5, titleSize: 26, subtitleSize: 9, headingSize: 11, margin: 58,
        spacing: 'relaxed', lineSpacing: 1.48, paragraphSpacing: 6, pageSize: 'letter',
        headerStyle: 'banner', headingCase: 'uppercase', titleAlignment: 'center',
        headingRule: true, showPageNumbers: true
      }
    };
    design = { ...presets[value] };
  }

  function moveSection(index: number, direction: -1 | 1) {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= sections.length) return;
    const next = [...sections];
    [next[index], next[nextIndex]] = [next[nextIndex]!, next[index]!];
    sections = next;
  }

  function addCustomSection() {
    customSectionCount += 1;
    sections = [...sections, {
      id: 'custom-' + customSectionCount,
      title: 'Additional Information',
      visible: true,
      content: ''
    }];
  }

  function removeCustomSection(id: string) {
    sections = sections.filter((section) => section.id !== id);
  }

  function updateSectionContent(section: ResumeSection, value: string) {
    section.content = value;
    sections = [...sections];
  }

  function updateSectionTitle(section: ResumeSection, value: string) {
    section.title = value;
    sections = [...sections];
  }

  function updateSectionVisibility(section: ResumeSection, value: boolean) {
    section.visible = value;
    sections = [...sections];
  }

  onDestroy(() => {
    if (previewTimer) clearTimeout(previewTimer);
    previewController?.abort();
  });
</script>

<svelte:head>
  <title>Resume builder · Maxer</title>
  <meta name="description" content="Build, customize, preview, and export a resume in Maxer." />
</svelte:head>

<main class="content resume-builder-page">
  <a class="back-link" href="/resumes">← Resumes</a>
  <div class="builder-heading">
    <div>
      <p class="eyebrow">RESUME STUDIO</p>
      <h1>Build your resume</h1>
      <p class="muted">Edit every section, rearrange the layout, customize the design, and see the PDF update as you work. Changes here do not overwrite your confirmed profile.</p>
    </div>
    <div class="builder-heading-actions">
      <button class="secondary" type="button" onclick={() => download('docx')} disabled={busy}>Export DOCX</button>
      <button class="primary" type="button" onclick={() => download('pdf')} disabled={busy}>{busy ? 'Preparing…' : 'Download PDF'}</button>
    </div>
  </div>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <div class="resume-builder-grid">
    <div class="resume-editor">
      <section class="panel editor-panel">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">01 · CONTACT</p>
            <h2>Personal information</h2>
          </div>
          <span class="fine-print">Shown at the top</span>
        </div>
        <label>Full name
          <input bind:value={draft.fullName} maxlength="90" required autocomplete="name" />
        </label>
        <div class="form-grid">
          <label>Email
            <input type="email" bind:value={draft.email} maxlength="254" autocomplete="email" />
          </label>
          <label>Phone
            <input bind:value={draft.phone} maxlength="40" autocomplete="tel" />
          </label>
          <label>Location
            <input bind:value={draft.location} maxlength="100" placeholder="City, State" />
          </label>
        </div>
        <details class="editor-details">
          <summary>More contact details and links</summary>
          <div class="form-grid">
            <label>City<input bind:value={draft.city} maxlength="100" /></label>
            <label>State / province<input bind:value={draft.state} maxlength="100" /></label>
            <label>Postal code<input bind:value={draft.postalCode} maxlength="24" /></label>
            <label>Country<input bind:value={draft.country} maxlength="100" /></label>
            <label>LinkedIn URL<input type="url" bind:value={draft.linkedinUrl} maxlength="2048" placeholder="https://" /></label>
            <label>Portfolio URL<input type="url" bind:value={draft.portfolioUrl} maxlength="2048" placeholder="https://" /></label>
            <label>GitHub URL<input type="url" bind:value={draft.githubUrl} maxlength="2048" placeholder="https://" /></label>
          </div>
          <label>Other links
            <textarea bind:value={draft.otherLinks} rows="3" maxlength="5000" placeholder="Project name — https://example.com"></textarea>
          </label>
        </details>
        <details class="editor-details">
          <summary>Target role (optional)</summary>
          <div class="form-grid">
            <label>Target title<input bind:value={draft.targetTitle} maxlength="250" /></label>
            <label>Target employer<input bind:value={draft.targetEmployer} maxlength="250" /></label>
          </div>
        </details>
      </section>

      <section class="panel editor-panel">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">02 · CONTENT</p>
            <h2>Resume sections</h2>
          </div>
          <span class="fine-print">{sections.filter((section) => section.visible).length} included</span>
        </div>
        <p class="muted">Turn sections on or off, rename headings, edit their content, and move them into the order you want. Changes are reflected in the PDF preview.</p>

        <div class="resume-section-list">
          {#each sections as section, index (section.id)}
            <article class:section-hidden={!section.visible} class="resume-section-editor">
              <div class="resume-section-controls">
                <label class="include-section">
                  <input type="checkbox" checked={section.visible} onchange={(event) => updateSectionVisibility(section, event.currentTarget.checked)} />
                  <span>Include</span>
                </label>
                <input class="section-title-input" aria-label="Section heading" value={section.title} maxlength="80" oninput={(event) => updateSectionTitle(section, event.currentTarget.value)} />
                <div class="section-order-actions">
                  <button type="button" class="icon-button" aria-label="Move section up" title="Move up" onclick={() => moveSection(index, -1)} disabled={index === 0}>↑</button>
                  <button type="button" class="icon-button" aria-label="Move section down" title="Move down" onclick={() => moveSection(index, 1)} disabled={index === sections.length - 1}>↓</button>
                  {#if section.id.startsWith('custom-')}
                    <button type="button" class="icon-button remove-section" aria-label="Remove section" title="Remove section" onclick={() => removeCustomSection(section.id)}>×</button>
                  {/if}
                </div>
              </div>
              {#if section.id === 'links'}
                <p class="fine-print section-help">Uses the LinkedIn, portfolio, GitHub, and other links entered above.</p>
              {:else}
                <textarea
                  aria-label={section.title + ' content'}
                  rows={section.id === 'experience' || section.id === 'projects' ? 7 : section.id === 'summary' ? 4 : 3}
                  maxlength={sectionMaxLength(section.id)}
                  value={section.content}
                  oninput={(event) => updateSectionContent(section, event.currentTarget.value)}
                  disabled={!section.visible}
                  placeholder="Add the information you want employers to see…"
                ></textarea>
              {/if}
            </article>
          {/each}
        </div>
        <button class="secondary add-section-button" type="button" onclick={addCustomSection}>＋ Add custom section</button>
      </section>

      <section class="panel editor-panel">
        <div class="panel-heading">
          <div>
            <p class="eyebrow">03 · DESIGN</p>
            <h2>Style and layout</h2>
          </div>
        </div>
        <div class="template-grid" aria-label="Resume starting designs">
          {#each templateChoices as choice (choice.id)}
            <button
              type="button"
              class="template-option"
              class:selected={template === choice.id}
              aria-pressed={template === choice.id}
              onclick={() => applyTemplate(choice.id)}
            >
              <span class={"template-sheet template-" + choice.id} aria-hidden="true">
                <span class="template-mock-name">Alex Morgan</span>
                <span class="template-mock-contact">Minneapolis · email · phone</span>
                <span class="template-mock-section">EXPERIENCE</span>
                <span class="template-mock-line long"></span>
                <span class="template-mock-line medium"></span>
                <span class="template-mock-line"></span>
                <span class="template-mock-section">EDUCATION</span>
                <span class="template-mock-line medium"></span>
                <span class="template-mock-line short"></span>
              </span>
              <span class="template-option-copy">
                <strong>{choice.name}</strong>
                <small>{choice.description}</small>
              </span>
            </button>
          {/each}
        </div>
        <p class="fine-print">Each card shows the starting document layout. Select one, then customize it below.</p>
        <div class="design-color-grid">
          <label>Accent color
            <input type="color" bind:value={design.accentColor} />
          </label>
          <label>Name color
            <input type="color" bind:value={design.titleColor} />
          </label>
          <label>Body text color
            <input type="color" bind:value={design.bodyColor} />
          </label>
        </div>
        <div class="design-range">
          <label for="resume-title-size">Name size <strong>{design.titleSize.toFixed(1)} pt</strong></label>
          <input id="resume-title-size" type="range" min="18" max="34" step="0.5" bind:value={design.titleSize} />
        </div>
        <div class="design-range">
          <label for="resume-subtitle-size">Contact line size <strong>{design.subtitleSize.toFixed(1)} pt</strong></label>
          <input id="resume-subtitle-size" type="range" min="7" max="13" step="0.5" bind:value={design.subtitleSize} />
        </div>
        <div class="design-range">
          <label for="resume-body-size">Body text size <strong>{design.bodySize.toFixed(1)} pt</strong></label>
          <input id="resume-body-size" type="range" min="7.5" max="12" step="0.1" bind:value={design.bodySize} />
        </div>
        <div class="design-range">
          <label for="resume-heading-size">Section heading size <strong>{design.headingSize.toFixed(1)} pt</strong></label>
          <input id="resume-heading-size" type="range" min="9" max="15" step="0.5" bind:value={design.headingSize} />
        </div>
        <div class="design-range">
          <label for="resume-margin">Page margins <strong>{design.margin} pt</strong></label>
          <input id="resume-margin" type="range" min="32" max="72" step="2" bind:value={design.margin} />
        </div>
        <div class="design-range">
          <label for="resume-line-spacing">Line spacing <strong>{design.lineSpacing.toFixed(2)}×</strong></label>
          <input id="resume-line-spacing" type="range" min="1.1" max="1.9" step="0.05" bind:value={design.lineSpacing} />
        </div>
        <div class="design-range">
          <label for="resume-paragraph-spacing">Paragraph spacing <strong>{design.paragraphSpacing.toFixed(1)} pt</strong></label>
          <input id="resume-paragraph-spacing" type="range" min="0" max="12" step="0.5" bind:value={design.paragraphSpacing} />
        </div>
        <div class="form-grid">
          <label>Spacing preset
            <select bind:value={design.spacing}>
              <option value="compact">Compact</option>
              <option value="normal">Balanced</option>
              <option value="relaxed">Relaxed</option>
            </select>
          </label>
          <label>Name alignment
            <select bind:value={design.titleAlignment}>
              <option value="left">Left</option>
              <option value="center">Centered</option>
            </select>
          </label>
          <label>Page size
            <select bind:value={design.pageSize}>
              <option value="letter">US Letter</option>
              <option value="a4">A4</option>
            </select>
          </label>
          <label>Header treatment
            <select bind:value={design.headerStyle}>
              <option value="plain">Plain</option>
              <option value="rule">Accent rule</option>
              <option value="banner">Color banner</option>
            </select>
          </label>
          <label>Section heading case
            <select bind:value={design.headingCase}>
              <option value="uppercase">UPPERCASE</option>
              <option value="title">Title Case</option>
            </select>
          </label>
        </div>
        <label class="include-section design-toggle">
          <input type="checkbox" bind:checked={design.headingRule} />
          <span>Draw a line beneath section headings</span>
        </label>
        <label class="include-section design-toggle">
          <input type="checkbox" bind:checked={design.showPageNumbers} />
          <span>Show PDF page numbers</span>
        </label>
        <label>PDF character style
          <select bind:value={cjkLocale}>
            <option value="auto">Automatic language detection</option>
            <option value="ja">Japanese</option>
            <option value="zh-Hans">Simplified Chinese</option>
            <option value="zh-Hant">Traditional Chinese</option>
            <option value="ko">Korean</option>
          </select>
        </label>
        <p class="fine-print">The regional option changes CJK glyph forms in PDF output only.</p>
      </section>

      <div class="export-actions">
        <button class="primary" type="button" onclick={() => download('pdf')} disabled={busy}>{busy ? 'Preparing…' : 'Download PDF'}</button>
        <button class="secondary" type="button" onclick={() => download('docx')} disabled={busy}>Download DOCX</button>
        <button class="secondary" type="button" onclick={() => download('txt')} disabled={busy}>Download TXT</button>
      </div>
    </div>

    <aside class="resume-preview-panel">
      <div class="preview-toolbar">
        <div>
          <p class="eyebrow">LIVE PREVIEW</p>
          <h2>PDF document</h2>
        </div>
        <div class="preview-status" role="status" aria-live="polite">
          {#if previewLoading}<span class="preview-dot updating"></span> Updating
          {:else if previewError}<span class="preview-dot"></span> Needs attention
          {:else if previewBlob}<span class="preview-dot ready"></span> Up to date
          {:else}<span class="preview-dot"></span> Preparing
          {/if}
        </div>
      </div>
      {#if previewError}
        <p class="error" role="alert">{previewError}</p>
        <button class="secondary" type="button" onclick={() => { lastScheduledSignature = ''; schedulePreview(); }}>Retry preview</button>
      {/if}
      <ResumePdfViewer pdf={previewBlob} />
      <p class="fine-print preview-footnote">This is the generated PDF. The preview stays in place as pages update.</p>
    </aside>
  </div>
</main>

<style>
  .resume-builder-page { max-width: 1540px; }
  .builder-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 1.5rem; margin: 1rem 0 1.5rem; }
  .builder-heading h1 { margin: 0.2rem 0 0.55rem; }
  .builder-heading .muted { max-width: 760px; margin-bottom: 0; }
  .builder-heading-actions, .export-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; }
  .resume-builder-grid { display: grid; grid-template-columns: minmax(360px, 0.9fr) minmax(460px, 1.1fr); align-items: start; gap: 1.25rem; }
  .resume-editor { display: grid; gap: 1rem; min-width: 0; }
  .editor-panel { display: grid; gap: 0.85rem; }
  .panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.75rem; }
  .panel-heading h2, .preview-toolbar h2 { margin: 0; font-size: 1.15rem; }
  .panel-heading .eyebrow, .preview-toolbar .eyebrow { margin-bottom: 0.25rem; }
  .editor-panel label { display: grid; gap: 0.35rem; }
  .editor-panel input:not([type="checkbox"]):not([type="color"]):not([type="range"]), .editor-panel textarea, .editor-panel select { width: 100%; min-width: 0; }
  .editor-details { border-top: 1px solid var(--border, #d8dee5); padding-top: 0.75rem; }
  .editor-details summary { cursor: pointer; font-weight: 600; }
  .editor-details > :not(summary) { margin-top: 0.8rem; }
  .resume-section-list { display: grid; gap: 0.7rem; }
  .resume-section-editor { border: 1px solid var(--border, #d8dee5); border-radius: 12px; padding: 0.75rem; display: grid; gap: 0.65rem; min-width: 0; }
  .resume-section-editor.section-hidden { opacity: 0.72; background: var(--surface-muted, rgba(120, 130, 140, 0.06)); }
  .resume-section-controls { display: grid; grid-template-columns: auto minmax(100px, 1fr) auto; align-items: center; gap: 0.55rem; }
  .include-section { display: flex !important; align-items: center; gap: 0.45rem !important; white-space: nowrap; }
  .include-section input { width: auto !important; }
  .section-title-input { font-weight: 650; }
  .section-order-actions { display: flex; gap: 0.2rem; }
  .icon-button { border: 1px solid var(--border, #d8dee5); background: transparent; color: inherit; width: 30px; height: 30px; border-radius: 7px; cursor: pointer; font-size: 1rem; }
  .icon-button:disabled { opacity: 0.32; cursor: not-allowed; }
  .remove-section { color: #b42318; }
  .resume-section-editor textarea { min-height: 82px; resize: vertical; }
  .section-help { margin: 0; }
  .add-section-button { justify-self: start; }
  .template-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.7rem; }
  .template-option { display: grid; gap: 0.65rem; justify-items: stretch; padding: 0.6rem; border: 1px solid var(--border, #d8dee5); border-radius: 11px; text-align: left; color: inherit; background: transparent; cursor: pointer; min-width: 0; }
  .template-option.selected { border-color: var(--accent, #0A6164); box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent, #0A6164) 20%, transparent); background: var(--surface-muted, rgba(120,130,140,.05)); }
  .template-option:focus-visible { outline: 2px solid var(--accent, #0A6164); outline-offset: 2px; }
  .template-option-copy { display: grid; gap: 0.2rem; }
  .template-option-copy strong { font-size: 0.88rem; }
  .template-option-copy small { color: var(--muted, #667085); font-size: 0.75rem; line-height: 1.35; }
  .template-sheet { display: grid; align-content: start; gap: 4px; width: 100%; aspect-ratio: 0.78; padding: 9px 10px; overflow: hidden; border: 1px solid #d8dee5; border-radius: 4px; background: #fff; color: #1f2937; box-shadow: 0 2px 7px rgba(15,23,42,.08); }
  .template-mock-name { display: block; color: #17243a; font-size: clamp(0.55rem, 1vw, 0.76rem); line-height: 1.1; font-weight: 800; }
  .template-mock-contact { display: block; color: #667085; font-size: clamp(0.28rem, .58vw, 0.42rem); white-space: nowrap; }
  .template-mock-section { display: block; margin-top: 7px; padding-bottom: 2px; border-bottom: 1px solid #d7dde4; color: #29405e; font-size: clamp(0.34rem, .65vw, 0.48rem); font-weight: 800; letter-spacing: .06em; }
  .template-mock-line { display: block; width: 80%; height: 3px; border-radius: 3px; background: #d9dfe6; }
  .template-mock-line.long { width: 100%; }
  .template-mock-line.medium { width: 90%; }
  .template-mock-line.short { width: 62%; }
  .template-modern .template-mock-name { color: #14292f; }
  .template-modern .template-mock-contact { margin-bottom: 4px; }
  .template-modern .template-mock-section { color: #0a6164; border-color: #0a6164; }
  .template-compact { gap: 2px; padding: 8px; }
  .template-compact .template-mock-name { font-size: clamp(.5rem, .9vw, .66rem); }
  .template-compact .template-mock-section { margin-top: 4px; }
  .template-executive { padding: 12px 10px; }
  .template-executive .template-mock-name, .template-executive .template-mock-contact { text-align: center; }
  .template-executive .template-mock-name { padding: 8px 3px; border-radius: 2px; background: #40516d; color: #fff; font-size: clamp(.56rem, 1vw, .74rem); }
  .template-executive .template-mock-section { color: #40516d; border-color: #40516d; }
  .design-color-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.75rem; }
  .design-color-grid input[type="color"] { width: 100%; height: 42px; padding: 0.15rem; border: 1px solid var(--border, #d8dee5); border-radius: 8px; background: transparent; }
  .design-range { display: grid; gap: 0.25rem; }
  .design-range label { display: flex; align-items: center; justify-content: space-between; }
  .design-range input { width: 100%; }
  .design-toggle { margin-top: 0.25rem; }
  .export-actions { padding-bottom: 1rem; }
  .resume-preview-panel { position: sticky; top: 1rem; min-width: 0; border: 1px solid var(--border, #d8dee5); border-radius: 14px; overflow: hidden; background: var(--panel, #fff); box-shadow: 0 8px 28px rgba(15, 23, 42, 0.08); }
  .preview-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 0.9rem 1rem; border-bottom: 1px solid var(--border, #d8dee5); }
  .preview-status { display: flex; align-items: center; gap: 0.4rem; font-size: 0.78rem; color: var(--muted, #667085); white-space: nowrap; }
  .preview-dot { width: 8px; height: 8px; border-radius: 50%; background: #98a2b3; }
  .preview-dot.ready { background: #12b76a; }
  .preview-dot.updating { background: #f79009; }

  .preview-footnote { padding: 0.65rem 0.9rem; margin: 0; border-top: 1px solid var(--border, #d8dee5); }
  @media (max-width: 1050px) {
    .resume-builder-grid { grid-template-columns: minmax(0, 1fr); }
    .resume-preview-panel { position: static; }

  }
  @media (max-width: 680px) {
    .builder-heading { align-items: flex-start; flex-direction: column; }
    .builder-heading-actions { width: 100%; }
    .builder-heading-actions button, .export-actions button { flex: 1 1 auto; }
    .resume-section-controls { grid-template-columns: auto minmax(90px, 1fr); }
    .section-order-actions { grid-column: 1 / -1; justify-self: end; }
    .design-color-grid { grid-template-columns: 1fr; }
    .template-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }

  }
</style>
