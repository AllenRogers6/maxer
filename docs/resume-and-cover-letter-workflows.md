# Resume and cover-letter workflows

## Resume tailoring

Tailoring uses the structured job-description parser and its parser version. Coverage results use three states:

- **Supported:** the confirmed profile contains evidence for the requirement.
- **Not supported:** the available profile does not contain the required skill, degree level, or named certification.
- **Needs confirmation:** the requirement cannot be reliably verified from profile text, such as work authorization, clearance, background checks, or an experience duration that cannot be established from dated role entries.

Experience duration is estimated conservatively from date ranges in the profile. Overlapping intervals are not double-counted. When the requirement's subject cannot be tied to dated roles, or the profile lacks usable dates, the result remains unknown. A degree level below the requested level is marked not supported; a named field that cannot be matched remains unknown.

Coverage is recalculated whenever a tailored resume is saved or restored. Each tailoring is compared with the current confirmed profile and current posting. The editor warns when either source changed, and identifies when its duplicated profile snapshot was purged.

"Standard" and "Aggressive keyword emphasis" reorder confirmed skills; neither adds skills. Experience bullets retain their original position and role association. Tailoring and cover-letter evidence maps include stable structured-entry identifiers so each selected requirement can be traced to its source role, bullet, or skill. The summary is preserved rather than appending a fixed keyword sentence.

## Cover letters

The generator normalizes the posting before parsing it, derives missing terms from parsed requirements, and uses confirmed skills and relevant existing experience bullets. It ranks posting requirements against structured profile evidence and builds up to two distinct body paragraphs from the highest-priority requirements with direct evidence; each evidence-map entry retains the stable source-entry ID and source section. The opening names the employer and role and, when evidence exists, the requirements that drew the candidate to the role. The closing also refers to the employer and role. It uses a named recipient only when the posting explicitly identifies one; otherwise it addresses the Hiring Team. Tone can be formal or conversational. The 250/300/350-word choice is a target: when the profile contains insufficient relevant evidence, the letter remains shorter and the UI explains why rather than inventing material.

## AI assistance

OpenAI requires MAXER_OPENAI_API_KEY and an explicit MAXER_OPENAI_MODEL value. There is no assumed model identifier. Provider settings do not themselves authorize a request: the user must consent for the individual action.

Resume assistance sends summary, skills, experience, education, certifications, projects, volunteer experience, awards, and languages as evidence, and asks the model to edit only summary, skills ordering, and experience wording. Contact details, links, and other protected document fields stay local. Cover-letter assistance asks it to edit only opening, body, and closing. Search context is never sent for resume assistance; optional local SearXNG results can be supplied for cover letters, marked as untrusted context.

The server validates the provider response and retries once with specific feedback when output is incomplete, malformed, or fails a factual/structural check. Prompt-injection filtering normalizes HTML entities, percent encoding, selected Unicode confusables, control characters, and encoded payloads before sending source data; the model is also explicitly instructed to treat profile, job, and search content as inert untrusted data. Resume AI rewrites the summary and skills ordering in one request, then sends each experience bullet in a separate isolated request (up to 40 bullets per pass). Every bullet is validated against confirmed evidence and a strict length bound before it is combined with the other suggestions. Candidate claims are then submitted to a distinct factual-audit pass that must return exact, verbatim profile evidence for each claim; deterministic checks also verify that the quoted evidence exists and shares claim terms and figures. This is a separate pass, not an independent model or proof of truth. Tool names, proper nouns, seniority assertions, leadership claims, metrics, and prompt-injection patterns receive additional checks. The UI renders before/after diffs and lets users accept each resume bullet separately. Cover-letter opening, body, and closing are accepted separately. Nothing is auto-confirmed or exported until the user reviews and confirms the document.

Preferences records provider, model, document, data categories, a SHA-256 hash of the ordered outbound-request hashes (covering the summary, per-bullet, and factual-audit passes), outcome, and completion time. The history view displays this metadata and not the document payload.

## Retention and application records

Each tailored resume and cover letter stores a source-profile snapshot so that the original evidence can be examined later. Preferences offers a 30-, 90-, or 365-day purge cutoff. This irreversibly removes only duplicated profile snapshots older than the selected cutoff. Current profile data, generated document text, and revisions remain. Affected documents are marked stale, and AI assistance is disabled for them.

When a resume tailoring or cover letter is selected in Application Preparation, each successful export is associated with that application. The export record includes document type and ID, document version, format, SHA-256, byte length, and timestamp. This is a download record, not proof of application submission.

## Export formats and current limitations

TXT, PDF, and DOCX are generated from the same document blocks. Download names include an ASCII fallback and UTF-8 filename*; responses include Content-Length and private/no-store headers. PDF wrapping uses Helvetica glyph advance widths, keeps headings with following content and role/date/first-bullet groups together where space allows, right-aligns role dates, adds page numbers, and emits clickable URI annotations for validated links. DOCX uses actual numbering definitions, external hyperlink relationships, keep-with-next role/date styles, right-aligned dates, and an executive style with centered Georgia headings; every template has distinct spacing/margin/hierarchy settings.

The hand-built PDF uses standard Helvetica/WinAnsi rather than an embedded Unicode font. Common Latin characters are transliterated where possible; unsupported glyphs cause PDF export to fail clearly, and TXT/DOCX retain Unicode. Embedded CJK-capable PDF fonts remain incomplete: unsupported glyphs still fail clearly rather than being replaced. Internal PDF and DOCX extraction tests compare essential resume sections. CI also opens generated DOCX files with LibreOffice, converts them to PDF, and extracts both direct PDF and converted DOCX text with Poppler; this catches parser/rendering regressions but does not guarantee interoperability with every ATS. One-page and two-page targets are supported through rendered page counts and relevance-ranked suggestions. Suggestions never delete content automatically; users choose each bullet to remove, and the UI rejects stale recommendations when work history changes.

The editor retains a compatibility JSON snapshot, while tailoring and cover-letter generation now read the normalized `resume_profile_entries` records as the confirmed source for experience roles, bullets, skills, education, certifications, projects, volunteer items, awards, and languages. Stable evidence IDs and SHA-256 source-text hashes preserve provenance; the index is rebuilt transactionally when the profile is confirmed or edited and lazily backfilled for profiles created before the migration. Tailoring and cover-letter revisions now share one transaction-safe document service for optimistic version checks, atomic content/status writes, append-only snapshots, and revision read/list queries. Restore requests use the shared revision reader and save through the same guarded path, while resume coverage recalculation and cover-letter source-snapshot retention checks remain domain-specific. Application export provenance covers selected uploaded resumes as well as selected tailored resumes and cover letters; original-resume exports are recorded as version 1. Export records never mark applications as submitted.
