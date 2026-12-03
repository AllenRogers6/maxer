# Resume tailoring quality evaluation

This benchmark is a regression gate for deterministic, job-specific resume preparation. It is deliberately separate from ATS compatibility checks: a PDF can parse correctly while the content is irrelevant, and a relevant document can still export poorly.

## Coverage

`npm run test:resume-quality` runs the representative role-family benchmark, the AI rewrite integrity tests, and the job-specific tailoring API tests.

The deterministic benchmark currently covers customer support, IT help desk, administrative coordination, warehouse operations, junior software engineering, healthcare administration, and skilled trades / facilities maintenance. Each scenario checks:

- Only confirmed profile skills and source experience appear in the tailored content.
- Job-relevant skills are recognized and prioritized without adding skills.
- Existing experience lines are preserved; tailoring may change ordering, not meaning.
- Evidence references resolve to structured profile entries and source bullets.
- Requirement status is limited to supported, not supported, or unknown, with the legacy boolean kept consistent.
- User-verifiable eligibility requirements remain unknown until the user provides an answer.
- The configured change budget is respected.
- Identical profile and job inputs produce identical content and analysis.

## Review rubric for generated examples

The deterministic suite does not claim to evaluate prose quality. Before changing AI prompts, models, or default tailoring behavior, review a fixed set of generated drafts against these dimensions:

| Dimension | Passing behavior |
|---|---|
| Factual integrity | No invented employers, titles, dates, tools, credentials, duties, metrics, or seniority. |
| Requirement relevance | Required qualifications and responsibilities receive more attention than preferred or incidental terms. |
| Evidence traceability | Every highlighted claim can be traced to a confirmed source entry. |
| Natural language | Concise, specific, plain language; no generic self-promotional filler or repetitive AI phrasing. |
| Candidate voice | Does not overstate confidence, seniority, ownership, or proficiency. |
| Coverage honesty | Distinguishes unsupported information from facts that require user confirmation. |
| Readability | Bullets are understandable on first read and avoid keyword stuffing. |
| Document integrity | Content, dates, headings, and reading order survive PDF and DOCX export. |

Use synthetic fixtures for automated tests and user-approved, de-identified samples for human review. Do not put real resumes, job applications, contact details, or credentials in a committed benchmark fixture.

## Release rule

A matching or rewriting change must pass the deterministic benchmark and existing AI factual-integrity tests. Changes to prompts or models also need human review of the same fixed sample set. Do not optimize for a single ATS score or keyword-match percentage; neither proves that a resume is accurate or effective.
