# Junkie form-analysis module

Junkie is Maxer's provider-neutral application-form analysis and safe-fill layer. It complements the existing ATS adapters and shared application workflow; it does not replace the native FormModel, FillPlan, browser-field evidence, document attachment, or submission safeguards.

This document is an implementation guide for contributors. For the product-level application workflow, see [Application automation](../../../../docs/application-automation.md). For the repository contribution rules, see [CONTRIBUTING.md](../../../../CONTRIBUTING.md).

## Pipeline

Junkie separates form handling into five stages:

1. **Capture** — `captureJunkieForm` inventories native controls and supported semantic widgets. It scopes grouped controls by form, frame, step, section, and repeater item. It records control constraints and reason-coded dispositions for controls that are hidden, disabled, unsupported, sensitive, incomplete, or excluded by capture limits.
2. **Control analysis** — collect accessible names, labels, descriptions, autocomplete, IDs, data attributes, roles, option lists, value-presence state, required state, and validation state.
3. **Question analysis** — infer the prompt intent, response format, cardinality, risk, and evidence confidence.
4. **Answer resolution** — accept a matching confirmed profile field or an explicitly reviewed answer bound to the exact question identity and review timestamp. Conflicting or ambiguous evidence is not guessed.
5. **Safe execution** — validate the response format and policy, re-identify the live control, apply the value or exact option, then verify readback and the employer's validity state.

## Identity and review safety

Junkie records two identities:

- **Structural identity** ties a question to its form/frame/step/repeater scope and stable employer control identifiers. Generated-only IDs and unkeyed repeater items are weak.
- **Semantic identity** represents the prompt, answer format, and canonical option set. Negation and numeric distinctions are preserved; option ordering is ignored; employer-scoped prompts include employer identity.

A duplicated semantic prompt does not invalidate a structurally stable control, but prevents shared-answer reuse. An exact application-scoped reviewed answer may still be used for that exact control. Weak or ambiguous structural identities remain blocked.

Before a reviewed fill, Junkie re-identifies the live control and, for custom options, checks that the option snapshot still matches what the user reviewed. Existing populated values are not overwritten unless the caller has explicit repair approval and the exact previous value still matches.

## Capture and option invariants

- Each detected control receives one reason-coded disposition, including controls omitted by a configured capture limit.
- The snapshot reports detected controls separately from captured controls and tracks truncation/incompleteness.
- Raw current field values are not stored in the capture snapshot; it records whether a value exists.
- ARIA combobox/listbox snapshots include stable option IDs, a fingerprint, completeness metadata, and a reason when options are empty, ambiguous, truncated, or partial.
- Before selection, the live option set is compared with the reviewed snapshot; selection state is verified afterward.
- Placeholder options are excluded from reviewed-option equality checks.

The inventory is bounded. Default limits are 2,000 detected controls and 1,000 options per control, with a 999-question review ceiling and a 2,000-control choice-group re-identification ceiling. Truncation is reported; the module must not imply that every control was captured.

## Supported control families

- Native text, email, telephone, URL, number, date/time, textarea, select, radio, checkbox, and file controls.
- Semantic textboxes, searchboxes, comboboxes, listboxes, radio buttons, checkbox/menu items, switches, pressed-state toggles, spinbuttons, sliders, and contenteditable regions.
- Button-based listbox triggers using `aria-haspopup="listbox"`.
- Single- and multi-select matching with disabled-option filtering, unique-match requirements, changed-list checks, and post-selection verification.
- Controls whose labels and options are exposed through an open Shadow DOM.
- Multi-step forms and explicitly annotated repeaters. Unkeyed repeated items remain distinguishable in the live scan but are considered ambiguous and cannot receive automated fills.

Closed Shadow DOM, canvas-rendered controls, inaccessible widgets, unsupported cross-origin frames, proprietary event contracts, and controls without usable semantics may still require a specialized adapter or manual input.

## Answer and risk model

Each question receives an intent, risk level, answer format, cardinality, confidence, and review requirement. Format checks cover email, HTTP(S) URLs, telephone numbers, numeric values, ISO date/month/week, time and local date-time values, boolean answers, and the dedicated file-attachment workflow. Preflight also enforces captured minimum/maximum values, native step increments for numeric and temporal fields, and text length limits. Employer-provided regex patterns are not executed in the server process; the browser's native validity check remains authoritative.

Confirmed-profile fields are defined in `../application-profile-fields.ts`. The profile vocabulary is broader than Junkie's deliberately narrower safe autofill allowlist: adding a field to resume extraction does not automatically authorize browser autofill. Context from descriptions, form/section/group labels, and options participates in sensitivity checks. Third-party contact contexts (references, emergency contacts, managers, recruiters, schools, and family/partner contacts) cannot inherit the applicant's own profile values.

Confirmed-profile values are accepted only when the inferred profile field matches the supplied field and the question is low risk. Other application questions require an answer reviewed for the exact question ID. Legal, immigration, demographic, health, credential, identity, compensation, consent, and security-screening questions are not automatically answered. Junkie does not invent qualifications or personal facts, submit legal attestations, bypass employer validation, or bypass CAPTCHA/MFA controls.

## Extension points

| Concern | Module |
| --- | --- |
| Capture and inventory | [capture.ts](capture.ts) |
| Control type and attributes | [classify.ts](classify.ts) |
| Question intent | [intent.ts](intent.ts) |
| Answer evidence and arbitration | [answer-resolution.ts](answer-resolution.ts) |
| Safe-fill policy | [policy.ts](policy.ts) |
| Generic selectors | [selectors.ts](selectors.ts) |
| Custom option snapshots | [aria-options.ts](aria-options.ts) |
| Shared types | [types.ts](types.ts) |

Keep vendor-specific selectors and behavior in the existing ATS adapters. Add fixtures and tests before enabling a new control type or answer path in the browser workflow.

## Tests

Run the focused Junkie tests:

```bash
npx vitest run src/lib/server/junkie/junkie.test.ts src/lib/server/junkie/browser-integration.test.ts
npm run check
```

Add cases for valid, invalid, ambiguous, stale, sensitive, and unsupported controls, including failure paths such as changed options or an invalid post-fill state.

Junkie does not guarantee universal compatibility or 100% accuracy. Unknown, ambiguous, low-confidence, or unverifiable fields remain for user review rather than being guessed.
