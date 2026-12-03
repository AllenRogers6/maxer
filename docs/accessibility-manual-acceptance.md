# Manual accessibility acceptance record

This record supplements the automated route-level accessible-name, ARIA-reference, focus-indicator, theme, and responsive checks. It is not complete until a person performs the workflows with a keyboard, a real screen reader, and actual browser zoom controls on each supported desktop operating system.

Do not mark a method complete because a viewport was resized, CSS zoom was applied, or an automated accessibility scan passed.

## Test environment

Complete one record per supported operating-system/browser combination.

- Release commit:
- Maxer version:
- Tester:
- Test date:
- Operating system and version:
- Browser and exact version:
- Display resolution and scaling:
- Screen reader and exact version:
- Keyboard/layout and input method:
- Evidence location (restricted, no personal data):

## Keyboard-only acceptance

Start with a fresh page load. Use the keyboard only; do not use a pointer to recover focus or operate controls.

| Workflow | Pass/fail/not run | Evidence or defect ID |
| --- | --- | --- |
| Navigate primary navigation and return to the main content |  |  |
| Open, navigate, and close menus without losing focus |  |  |
| Open and close dialogs; focus enters, remains contained, and returns to the trigger |  |  |
| Operate disclosures, tabs, selects, checkboxes, and date controls |  |  |
| Complete a form, encounter validation errors, correct them, and submit |  |  |
| Edit and save a resume/profile section |  |  |
| Review an application and operate its required actions |  |  |
| Unlock/lock the Vault and operate its backup controls |  |  |
| Navigate status updates and asynchronous errors without a mouse |  |  |
| Reach every visible interactive control in a logical order with a visible focus indicator |  |  |

## Screen-reader acceptance

Record the exact screen reader, browser, and OS versions above. Use the screen reader's browse/reading mode and forms/focus mode where applicable.

| Workflow | Expected result | Pass/fail/not run | Evidence or defect ID |
| --- | --- | --- | --- |
| Page entry and heading navigation | Page title and one clear main heading are announced |  |  |
| Landmark navigation | Main, navigation, and complementary landmarks are meaningful and not duplicated confusingly |  |  |
| Form labels and instructions | Controls expose labels, required state, descriptions, and errors |  |  |
| Dialog lifecycle | Dialog name and modal state are announced; focus does not escape; closing returns focus |  |  |
| Validation and save feedback | Errors and successful status changes are announced without requiring visual discovery |  |  |
| Dynamic lists and filters | Result counts, empty states, and updates are announced appropriately |  |  |
| Resume builder | Section names, ordering controls, and preview state are understandable |  |  |
| Vault and application review | Sensitive and consequential actions have clear names and states |  |  |

## Actual 200% browser-zoom acceptance

Use the browser's own zoom command or menu (200%). Do not simulate it by setting a 640 CSS-pixel viewport or applying CSS `zoom`. Record the browser's displayed zoom percentage.

| Workflow | Pass/fail/not run | Evidence or defect ID |
| --- | --- | --- |
| Primary navigation remains usable |  |  |
| No essential content or controls are clipped or hidden |  |  |
| Text reflows without two-dimensional scrolling for ordinary content |  |  |
| Dialogs and menus fit the available viewport and remain operable |  |  |
| Forms, validation messages, and buttons remain visible and usable |  |  |
| Resume editor and preview remain navigable without overlap |  |  |
| Diagnostics and Vault pages remain readable and operable |  |  |

## Defect and sign-off record

| Defect ID | Route/workflow | Impact | Reproduction steps | Owner | Fix commit | Retest result |
| --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |

- Keyboard-only tester decision:
- Screen-reader tester decision:
- 200% zoom tester decision:
- Unresolved blockers:
- Release owner decision and date:

A supported OS/browser configuration fails acceptance if a required workflow is not operable, has an inaccessible name/state, loses focus unexpectedly, or hides essential content at 200% zoom. Do not average failures away across platforms. Keep recordings and detailed user data in a restricted evidence store; commit only sanitized defect IDs and outcomes.
