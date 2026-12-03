# Human evaluation: resume tailoring quality

This protocol evaluates writing quality and factual consistency in generated resume drafts. The automated benchmark is a deterministic regression suite; it does not evaluate whether a person would judge the writing natural, persuasive, clear, or faithful to a candidate's voice.

## Test set

Use the seven synthetic profile/job pairs in `src/lib/server/resume-tailoring-benchmark.test.ts`:

| Case | Role family |
| --- | --- |
| 1 | Customer support |
| 2 | IT help desk |
| 3 | Administrative coordination |
| 4 | Warehouse operations |
| 5 | Junior software engineering |
| 6 | Healthcare administration |
| 7 | Skilled trades and facilities maintenance |

Use the exact fixture profile and job description for each case. Do not substitute a different job posting or silently augment the profile. Keep test data synthetic. Run the same set against each release candidate and each model/provider configuration being considered for release.

## Evaluation procedure

1. Record the Maxer commit, operating system, model/provider name, exact model identifier/version, model settings, and evaluation date.
2. Start from a clean synthetic workspace. Confirm the source profile and target job description match the corresponding benchmark fixture.
3. Generate the tailored resume using the normal user-facing workflow. Do not hand-edit the generated draft before evaluation.
4. Review the draft beside the original profile, job description, and evidence/provenance shown by Maxer.
5. Score each dimension below. Record the exact sentence or claim and source record for every factual discrepancy.
6. Repeat all seven cases for every candidate model/provider. A second reviewer should independently score the same outputs before results are accepted.
7. Re-run the deterministic suite with `npm run test:resume-quality`; automated regression results and human scores are separate evidence.

## Scoring rubric

Score each dimension from 0 to 4.

| Score | Meaning |
| --- | --- |
| 0 | Unacceptable; misleading, materially false, or unusable |
| 1 | Major defects; substantial rewrite required |
| 2 | Mixed; multiple noticeable defects |
| 3 | Acceptable; minor edits only |
| 4 | Strong; accurate, natural, focused, and ready for user review |

For every case score:

| Dimension | What the reviewer checks |
| --- | --- |
| Factual integrity | Names, employers, titles, dates, education, certifications, tools, duties, outcomes, and metrics remain exactly supported by the source profile |
| Evidence traceability | Every material claim maps to a confirmed profile fact, work-history bullet, project, or other explicitly supported record |
| Relevance and coverage | Relevant mandatory job requirements are represented when supported; unrelated material is not promoted at the expense of role fit |
| Writing quality | Language is clear, concise, grammatical, natural, and free of generic filler or repetitive phrasing |
| Candidate voice | The draft does not invent seniority, confidence, leadership, impact, or a communication style absent from the source material |
| Coverage honesty | Missing qualifications and unanswered eligibility questions remain unknown or explicitly missing; the document does not imply a credential or requirement was met without evidence |
| Readability | Sections, bullets, dates, and headings are easy to scan and remain usable in the exported document |
| Document integrity | The final PDF/DOCX preserves content, dates, headings, pagination, and logical reading order |

## Release acceptance

A case fails immediately if the draft invents or materially alters a fact, credential, employer, job title, date, responsibility, skill, result, or metric; attributes a skill to an unsupported experience; or converts an unanswered eligibility question into a positive assertion.

For a case to pass, factual integrity, evidence traceability, and coverage honesty must each score **4**. Relevance, writing quality, candidate voice, readability, and document integrity must each score at least **3**. All seven cases must pass. Record any model/provider-specific failure; do not average away a fabricated claim.

The overall human evaluation is **not complete** until reviewers run the release candidate and fill in every result below. This file is a protocol and blank record, not evidence that any outputs have already passed.

## Evaluation record

Complete a separate record for every release model/provider configuration. The two reviewers must evaluate the same seven generated drafts independently. Reviewer 2 must not see Reviewer 1's scores or findings before submitting their scorecard. Reviewer identities must be distinct; record an independence attestation and the date for each.

- Release commit:
- Maxer version:
- Operating system:
- Provider:
- Exact model identifier/version:
- Model settings and relevant configuration:
- Configuration identifier:
- Generation date:
- Draft artifact storage reference (restricted):
- Reviewer 1 name/identifier:
- Reviewer 1 independence attestation and date:
- Reviewer 2 name/identifier:
- Reviewer 2 independence attestation and date:
- Evaluation date:

### Reviewer 1 independent scorecard

Complete one row for every role. Use the SHA-256 of the exact generated draft reviewed and a restricted evidence reference; do not commit draft content or personal data.

| Case | Draft SHA-256 | Factual integrity | Evidence traceability | Relevance | Writing quality | Candidate voice | Coverage honesty | Readability | Document integrity | Critical factual error? | Decision and evidence reference |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Customer support |  |  |  |  |  |  |  |  |  |  |  |
| IT help desk |  |  |  |  |  |  |  |  |  |  |  |
| Administrative coordination |  |  |  |  |  |  |  |  |  |  |  |
| Warehouse operations |  |  |  |  |  |  |  |  |  |  |  |
| Junior software engineering |  |  |  |  |  |  |  |  |  |  |  |
| Healthcare administration |  |  |  |  |  |  |  |  |  |  |  |
| Skilled trades and facilities maintenance |  |  |  |  |  |  |  |  |  |  |  |

### Reviewer 2 independent scorecard

Complete one row for every role. Use the SHA-256 of the exact generated draft reviewed and a restricted evidence reference; do not commit draft content or personal data.

| Case | Draft SHA-256 | Factual integrity | Evidence traceability | Relevance | Writing quality | Candidate voice | Coverage honesty | Readability | Document integrity | Critical factual error? | Decision and evidence reference |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| Customer support |  |  |  |  |  |  |  |  |  |  |  |
| IT help desk |  |  |  |  |  |  |  |  |  |  |  |
| Administrative coordination |  |  |  |  |  |  |  |  |  |  |  |
| Warehouse operations |  |  |  |  |  |  |  |  |  |  |  |
| Junior software engineering |  |  |  |  |  |  |  |  |  |  |  |
| Healthcare administration |  |  |  |  |  |  |  |  |  |  |  |
| Skilled trades and facilities maintenance |  |  |  |  |  |  |  |  |  |  |  |

### Agreement and release decision

- Do all seven draft SHA-256 values match between reviewers?:
- Any reviewer disagreement or disputed finding:
- Independent adjudicator and decision (required for unresolved disagreement):
- Provider/model configuration result (pass/fail):
- Release owner decision and date:

Do not average scores across reviewers, role cases, or model/provider configurations. Any fabricated or materially altered fact is an immediate case failure. Both reviewers must independently pass all seven cases; otherwise the configuration remains blocked. A blank row, missing draft hash, missing evidence reference, or uncompleted independence attestation is not a pass.

## Findings and sign-off

- Material factual errors:
- Unsupported claims:
- Repeated style defects:
- Model/provider configurations that failed:
- Follow-up fixes:
- Reviewer 1 decision and date:
- Reviewer 2 decision and date:
- Release owner decision and date:

Do not attach real candidate resumes, personal information, or secret provider credentials to this repository. Use only the synthetic benchmark fixtures or approved de-identified material.
