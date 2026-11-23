# Junkie

Junkie is Maxer's provider-neutral application-form analysis and safe-fill layer. It is additive to the existing ATS adapters: native controls continue through the established FormModel, FillPlan, browser-field evidence, and provider-specific workflows.

## Processing model

1. Discover controls from native form controls and visible semantic custom widgets.
2. Describe controls using labels, accessible names, aria-labelledby, descriptions, autocomplete, identifiers, roles, options, required/invalid state, and current values.
3. Classify questions by widget and response kind, group radio/checkbox choices, normalize labels, and flag conflicting choice identities.
4. Resolve a value source from a confirmed profile field or an explicitly reviewed application answer.
5. Apply policy before writing. Sensitive prompts, weak identity evidence, unknown mappings, populated values, disabled/read-only controls, and ambiguous options are not guessed.
6. Verify the value or selected option by readback and employer-visible/native validity signals. A failed verification is a skipped field, not a successful fill.

## Supported control families

- Native text, email, telephone, URL, number, date/time, textarea, select, radio, checkbox, and file controls (file bytes remain in the existing attachment pipeline).
- Accessible custom textboxes, searchboxes, comboboxes, listboxes, radio buttons, checkboxes, switches, spinbuttons, sliders, and contenteditable regions.
- Button-based listbox triggers using aria-haspopup="listbox".
- Single and multi-select option matching with disabled-option filtering, exact unique matching, changed-list checks, and post-selection verification.

## Extension points

- Add semantic widget and response types in types.ts.
- Add evidence signals or conservative profile-field inference in classify.ts.
- Add vendor-neutral selectors in selectors.ts; keep ATS-specific selectors in their existing adapter modules.
- Add deterministic option/value resolution in aria-options.ts and policy.ts.
- Add fixtures and policy tests in junkie.test.ts and browser-integration.test.ts.
- Extend the browser scan/fill adapter only after the package unit tests cover the new capability.

## Safety boundaries

Junkie does not guarantee universal compatibility or 100% accuracy. Arbitrary websites can use closed shadow roots, canvas-rendered controls, inaccessible custom widgets, unsupported cross-origin frames, or bespoke event contracts that cannot be safely inferred from DOM semantics.

Junkie does not invent profile values or answer sensitive legal, immigration, demographic, health, financial, identity-verification, consent, or security questions. General application questions require an exact reviewed answer. Existing populated fields are not replaced unless the caller has explicit repair approval and the exact previous value still matches. Every attempted write must be re-identified and verified.

CAPTCHAs, one-time codes, signatures, file uploads, employer-specific legal attestations, and unsupported controls remain in their existing dedicated or manual workflows. The browser host allowlist and submission safeguards are not relaxed to make an untrusted form appear supported.
