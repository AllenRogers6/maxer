# Junkie

Junkie is Maxer's provider-neutral application-form analysis and safe-fill layer. It expands the existing ATS integrations without replacing their native FormModel, FillPlan, browser-field evidence, attachment pipeline, or submission safeguards.

## Architecture

Junkie separates form handling into five stages:

1. **Discovery and inventory** — scan native controls, semantic widgets, and file inputs. `captureJunkieForm` creates a complete inventory independently of the smaller review-dialog list, groups radio and checkbox questions within their form/frame/step/section scope, and captures explicit repeater-group and repeater-item identities so repeated employment or education entries do not collapse into one question. It records constraints and reports hidden, disabled, unsupported, sensitive, and incomplete controls.
2. **Control analysis** — collect accessible names, labels, descriptions, autocomplete, IDs, data attributes, roles, option lists, value state, required state, and validation state.
3. **Question analysis** — infer intent, response format, cardinality, risk, and evidence confidence. Intent categories include contact details, employment, experience, education, skills, certifications, work location, work mode, relocation, travel, availability, compensation, legal eligibility, self-identification, consent, references, and open-ended screening.
4. **Answer resolution** — accept a matching confirmed profile field or an explicitly reviewed answer tied to the exact question identity and review timestamp. Conflicting sources are marked ambiguous. Profile-inference exclusions are separate from hard-blocked sensitive-question categories.
5. **Safe execution** — check response format and policy, re-identify the live control, apply the value or exact option, then verify readback and employer validity.

## Supported controls

- Native text, email, telephone, URL, number, date/time, textarea, select, radio, checkbox, and file controls. File bytes continue through Maxer's verified document attachment workflow.
- Semantic custom textboxes, searchboxes, comboboxes, listboxes, radio buttons, checkbox/menu items, switches, pressed-state toggles, spinbuttons, sliders, and contenteditable regions.
- Button-based listbox triggers using aria-haspopup="listbox".
- Single- and multi-select matching with disabled-option filtering, unique-match requirements, changed-list checks, and post-selection verification.
- Controls whose labels and option lists are exposed through an open Shadow DOM.
- Multi-step forms and explicitly annotated repeaters, with group keys scoped by frame, form, step ID/label, section, and repeated-item identity. Unkeyed repeated items remain distinguishable in the live scan but are marked ambiguous and cannot receive automated fills.

## Answer and risk model

Each detected question is assigned an intent, risk level, expected answer format, cardinality, confidence, and review requirement. The capture snapshot never stores raw current field values; it records whether a value exists, preserves option labels/values, and marks truncation or incomplete custom option lists explicitly. A reviewed fill requires a non-truncated inventory and an exact, unique scanned control identity; hidden, disabled, read-only, sensitive, unsupported, or incomplete-option targets are rejected. Format checks cover email, HTTP(S) URLs, telephone numbers, numeric values, ISO date/month/week, time and local date-time values, boolean answers, and the dedicated file workflow. Preflight also enforces captured minimum/maximum values, numeric step increments, and text length limits before writing. Employer-provided regex patterns are not executed in the server process; the browser's native validity check remains authoritative.

Confirmed-profile values are only accepted when the inferred profile field matches the supplied field and the question is low-risk. Other application questions require an answer reviewed for the exact question ID. Sensitive legal, immigration, demographic, health, credential, identity, compensation, consent, and security-screening questions are not automatically answered.

High-risk but non-prohibited employer-specific questions, such as target work location or relocation preferences, can use an exact reviewed answer. Existing populated fields are not replaced unless the caller has explicit repair approval and the exact previous value still matches.

## Extension points

- Add widget and question semantics in types.ts, classify.ts, and intent.ts.
- Add universal selectors in selectors.ts; keep vendor-specific selectors in the existing ATS adapters.
- Extend unique option matching in aria-options.ts.
- Extend answer provenance and arbitration in answer-resolution.ts.
- Extend fill rules in policy.ts.
- Add synthetic fixtures and regression tests in junkie.test.ts and browser-integration.test.ts before wiring a new capability into the browser workflow.

## Boundaries

Junkie does not guarantee universal compatibility or 100% accuracy. The full-form inventory uses explicit safety caps (2,000 controls and 1,000 options per control by default, with a 999-question review ceiling and a 2,000-control choice-group re-identification ceiling) and reports every cap hit through its truncation summary rather than implying total coverage. Closed Shadow DOM, canvas-rendered controls, inaccessible custom widgets, unsupported cross-origin frames, proprietary event contracts, and controls that expose no usable semantics may still require a specialized adapter or manual input.

Junkie does not invent profile values, bypass employer validation, bypass CAPTCHAs or one-time codes, submit legal attestations, or widen the browser host allowlist. Unknown, ambiguous, low-confidence, or unverifiable fields are left for review rather than guessed.
