import { createHash } from 'node:crypto';
import type { BrowserLocator, BrowserPage } from '../browser-driver.js';

export interface JunkieAriaOption {
  label: string;
  value: string;
  selected: boolean;
  disabled: boolean;
}

export interface JunkieAriaSelectionResult {
  stage: 'ok' | 'no_options' | 'incomplete' | 'stale_snapshot' | 'no_match' | 'ambiguous' | 'not_retained';
  selected: string[];
  optionCount: number;
  matchCount: number;
  reason?: string;
}

export interface JunkieAriaOptionSnapshotState {
  role: string;
  expanded: boolean;
  selected: string[];
  options: JunkieAriaOption[];
  ambiguous: boolean;
  scope?: readonly string[];
  expectedOptionCount?: number | null;
  truncated?: boolean;
}

export interface JunkieAriaOptionSnapshot {
  snapshotId: string;
  options: Array<JunkieAriaOption & { optionId: string }>;
  selected: string[];
  optionCount: number;
  totalOptionCount: number;
  optionsComplete: boolean;
  reason?: string;
}

export interface JunkieExpectedOption {
  label: string;
  value: string;
}

type JunkieOptionMatcher = (answer: string, label: string, value: string) => boolean;

function normalizedPlaceholder(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const JUNKIE_PLACEHOLDER_OPTIONS = new Set([
  'selectplaceholder', 'selectanoption', 'chooseanoption', 'pleaseselect', 'selectone'
]);

function isPlaceholderOption(option: { label: string; value: string }): boolean {
  return !option.label.trim() || JUNKIE_PLACEHOLDER_OPTIONS.has(normalizedPlaceholder(option.label)) ||
    JUNKIE_PLACEHOLDER_OPTIONS.has(normalizedPlaceholder(option.value));
}

function canonicalOptionPairs(options: readonly JunkieExpectedOption[]): string[] {
  return [...new Set(options.filter((option) => !isPlaceholderOption(option)).map((option) => JSON.stringify([
    option.label.replace(/\s+/g, ' ').trim(),
    option.value.replace(/\s+/g, ' ').trim()
  ])))].toSorted();
}

export function junkieExpectedOptionsMatch(
  expected: readonly JunkieExpectedOption[],
  actual: readonly JunkieAriaOption[]
): boolean {
  const expectedOptions = expected.filter((option) => !isPlaceholderOption(option));
  const actualOptions = actual.filter((option) => !isPlaceholderOption(option));
  if (!expectedOptions.length || expectedOptions.length !== actualOptions.length) return false;
  const left = canonicalOptionPairs(expectedOptions);
  const right = canonicalOptionPairs(actualOptions);
  return left.length === expectedOptions.length && right.length === actualOptions.length &&
    left.length === right.length && left.every((value, index) => value === right[index]);
}

function snapshotHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
}

export function createJunkieAriaOptionSnapshot(
  state: JunkieAriaOptionSnapshotState,
  maximumOptions = 1000
): JunkieAriaOptionSnapshot {
  if (!Number.isSafeInteger(maximumOptions) || maximumOptions < 1 || maximumOptions > 5000) {
    throw new RangeError('Junkie option snapshot limits must be between 1 and 5000.');
  }
  const options = state.options.slice(0, maximumOptions);
  const truncated = state.truncated === true || state.options.length > maximumOptions;
  const expectedOptionCount = state.expectedOptionCount ?? null;
  const scope = [...(state.scope ?? [])];
  const snapshotId = snapshotHash({
    version: 1, role: state.role, scope,
    options: options.map((option) => [option.label, option.value, option.disabled]),
    expectedOptionCount, truncated
  });
  const optionsComplete = options.length > 0 && !state.ambiguous && !truncated &&
    (expectedOptionCount === null || expectedOptionCount <= options.length);
  const reason = state.ambiguous
    ? 'Multiple unrelated employer option lists are visible.'
    : truncated
      ? 'The employer option list exceeded Maxer’s safe snapshot limit.'
      : expectedOptionCount !== null && expectedOptionCount > options.length
        ? 'The employer control exposes only part of its option list.'
        : !options.length
          ? 'The employer custom control did not expose a readable option list.'
          : undefined;
  return {
    snapshotId,
    options: options.map((option, index) => ({
      ...option, optionId: snapshotHash([snapshotId, index, option.label, option.value]).slice(0, 24)
    })),
    selected: [...state.selected],
    optionCount: options.length,
    totalOptionCount: expectedOptionCount ?? state.options.length,
    optionsComplete,
    ...(reason ? { reason } : {})
  };
}

export async function readJunkieAriaOptionsSnapshot(
  control: BrowserLocator,
  openControl = true
): Promise<JunkieAriaOptionSnapshot> {
  let state = await readState(control);
  if (openControl && !state.options.length && !state.expanded && state.role !== 'listbox') {
    await control.click({ timeout: 2000 }).catch(() => undefined);
    await control.press('ArrowDown', { timeout: 1000 }).catch(() => undefined);
    state = await readState(control);
  }
  return createJunkieAriaOptionSnapshot(state);
}

export async function selectJunkieAriaOptionById(
  page: BrowserPage,
  control: BrowserLocator,
  optionId: string,
  snapshotId: string,
  repairExisting: boolean,
  questionId: string
): Promise<JunkieAriaSelectionResult> {
  const snapshot = await readJunkieAriaOptionsSnapshot(control, true);
  if (snapshot.snapshotId !== snapshotId) {
    return {
      stage: 'stale_snapshot', selected: snapshot.selected, optionCount: snapshot.optionCount,
      matchCount: 0, reason: 'The employer option list changed after review. Read the current options again.'
    };
  }
  if (!snapshot.optionsComplete) {
    return {
      stage: 'incomplete', selected: snapshot.selected, optionCount: snapshot.optionCount,
      matchCount: 0, reason: snapshot.reason ?? 'The employer option list is incomplete.'
    };
  }
  const matches = snapshot.options.filter((option) => option.optionId === optionId);
  const matchedOption = matches[0];
  if (matches.length !== 1 || !matchedOption || matchedOption.disabled) {
    return {
      stage: matches.length > 1 ? 'ambiguous' : 'no_match',
      selected: snapshot.selected, optionCount: snapshot.optionCount, matchCount: matches.length,
      reason: 'The option ID does not identify exactly one enabled employer option.'
    };
  }
  const target = matchedOption;
  const exactValue = JSON.stringify([target.label, target.value]);
  return selectJunkieAriaOptions(
    page, control, [exactValue], false, repairExisting,
    (answer, label, value) => answer === JSON.stringify([label, value]),
    questionId, snapshotId
  );
}

export interface JunkieAriaOptionMatchResolution {
  stage: 'ok' | 'no_options' | 'no_match' | 'ambiguous';
  matches: JunkieAriaOption[][];
  matchCount: number;
  reason?: string;
}

export function resolveJunkieOptionMatches(
  options: readonly JunkieAriaOption[],
  answers: readonly string[],
  multiple: boolean,
  matcher: JunkieOptionMatcher
): JunkieAriaOptionMatchResolution {
  const requested = [...new Set(answers.map((answer) => answer.trim()).filter(Boolean))];
  if (!options.length) {
    return { stage: 'no_options', matches: [], matchCount: 0, reason: 'The employer custom control did not expose a readable option list.' };
  }
  if (!requested.length || (!multiple && requested.length !== 1)) {
    return {
      stage: 'no_match', matches: [], matchCount: 0,
      reason: !requested.length ? 'The reviewed response is empty.' :
        'A single-choice employer control requires exactly one reviewed answer.'
    };
  }
  const matches = requested.map((answer) => options.filter((option) =>
    !option.disabled && matcher(answer, option.label, option.value)
  ));
  const matchCount = matches.reduce((sum, values) => sum + values.length, 0);
  if (matches.some((values) => values.length > 1)) {
    return {
      stage: 'ambiguous', matches, matchCount,
      reason: 'More than one employer option matches the reviewed answer.'
    };
  }
  if (matches.some((values) => values.length !== 1)) {
    return {
      stage: 'no_match', matches, matchCount,
      reason: 'The reviewed answer does not match an available employer option.'
    };
  }
  return { stage: 'ok', matches, matchCount };
}

export async function selectJunkieAriaOptions(
  page: BrowserPage,
  control: BrowserLocator,
  answers: string[],
  multiple: boolean,
  repairExisting: boolean,
  matcher: JunkieOptionMatcher,
  questionId: string,
  expectedSnapshotId?: string,
  expectedOptions?: readonly JunkieExpectedOption[]
): Promise<JunkieAriaSelectionResult> {
  const requested = [...new Set(answers.map((answer) => answer.trim()).filter(Boolean))];
  if (!requested.length) {
    return { stage: 'no_match', selected: [], optionCount: 0, matchCount: 0, reason: 'The reviewed response is empty.' };
  }
  const initial = await readState(control);
  if (!multiple && initial.selected.length && !repairExisting) {
    return {
      stage: 'not_retained', selected: initial.selected, optionCount: initial.options.length, matchCount: 0,
      reason: 'A choice is already selected; it was not overwritten.'
    };
  }
  if (!initial.expanded && initial.role !== 'listbox') {
    await control.click({ timeout: 2000 }).catch(() => undefined);
    await control.press('ArrowDown', { timeout: 1000 }).catch(() => undefined);
  }
  let state = await readState(control);
  if (!state.options.length && state.ambiguous) {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: 'ambiguous', selected: state.selected, optionCount: 0, matchCount: 0,
      reason: 'Multiple unrelated employer option lists are visible. Maxer left the control unchanged.'
    };
  }
  const optionSnapshot = createJunkieAriaOptionSnapshot(state);
  if (!optionSnapshot.optionsComplete) {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: state.options.length ? 'incomplete' : 'no_options',
      selected: state.selected, optionCount: optionSnapshot.optionCount, matchCount: 0,
      reason: optionSnapshot.reason ?? 'The employer option list is incomplete.'
    };
  }
  if ((expectedSnapshotId && optionSnapshot.snapshotId !== expectedSnapshotId) ||
      (expectedOptions && !junkieExpectedOptionsMatch(expectedOptions, state.options))) {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: 'stale_snapshot', selected: state.selected,
      optionCount: optionSnapshot.optionCount, matchCount: 0,
      reason: 'The employer option list changed after review. Rescan the form and review the current choices.'
    };
  }
  const expectedOptionSnapshotId = optionSnapshot.snapshotId;
  const resolution = resolveJunkieOptionMatches(state.options, requested, multiple, matcher);
  if (resolution.stage !== 'ok') {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: resolution.stage,
      selected: state.selected,
      optionCount: state.options.length,
      matchCount: resolution.matchCount,
      ...(resolution.reason ? { reason: resolution.reason } : {})
    };
  }
  const targets = resolution.matches.flatMap((options) => options[0] ? [options[0]] : []);
  if (targets.length !== resolution.matches.length) {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: 'not_retained', selected: state.selected, optionCount: state.options.length, matchCount: targets.length,
      reason: 'Every reviewed employer choice must identify exactly one available option.'
    };
  }
  const token = 'junkie-' + questionId.replace(/[^a-z0-9-]/gi, '').slice(0, 72);
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    if (!target) {
      await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
      return {
        stage: 'not_retained', selected: state.selected, optionCount: state.options.length, matchCount: targets.length,
        reason: 'The employer option changed before selection.'
      };
    }
    state = await readState(control);
    if (!state.options.length && multiple && state.role !== 'listbox') {
      await control.click({ timeout: 1500 }).catch(() => undefined);
      await control.press('ArrowDown', { timeout: 1000 }).catch(() => undefined);
      state = await readState(control);
    }
    const currentSnapshot = createJunkieAriaOptionSnapshot(state);
    if (!currentSnapshot.optionsComplete || currentSnapshot.snapshotId !== expectedOptionSnapshotId ||
        (expectedOptions && !junkieExpectedOptionsMatch(expectedOptions, state.options))) {
      await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
      return {
        stage: currentSnapshot.optionsComplete ? 'stale_snapshot' : 'incomplete',
        selected: state.selected, optionCount: currentSnapshot.optionCount, matchCount: 0,
        reason: currentSnapshot.reason ?? 'The employer option list changed before selection.'
      };
    }
    const currentOption = state.options.filter((option) =>
      option.label === target.label && option.value === target.value
    );
    const currentTarget = currentOption[0];
    if (currentOption.length !== 1 || !currentTarget || currentTarget.disabled) {
      await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
      return {
        stage: 'not_retained',
        selected: state.selected, optionCount: state.options.length, matchCount: currentOption.length,
        reason: currentOption.length
          ? 'The matching employer option became disabled before selection.'
          : 'The employer option list changed before Maxer could safely select the reviewed value.'
      };
    }
    if (currentTarget.selected) continue;
    const stamped = await control.evaluateAll((elements, argument) => {
      const trigger = elements[0] as HTMLElement | undefined;
      if (!trigger || !argument) return 0;
      const treeRoot = trigger.getRootNode() as Document | ShadowRoot;
      const findById = (id: string) => treeRoot.getElementById(id) ?? document.getElementById(id);
      const roots = [...new Set([
        ...[trigger.getAttribute('aria-controls'), trigger.getAttribute('aria-owns')]
          .filter(Boolean).flatMap((value) => (value ?? '').split(/\\s+/))
          .map((id) => findById(id)).filter((item): item is HTMLElement => item instanceof HTMLElement),
        ...(trigger.getAttribute('role') === 'listbox' ? [trigger] : []),
        ...(trigger.getAttribute('role') !== 'listbox' && !trigger.getAttribute('aria-controls') && !trigger.getAttribute('aria-owns')
          ? Array.from(treeRoot.querySelectorAll('[role="listbox"]')).filter((root) => {
              const style = getComputedStyle(root);
              return root.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
            }) as HTMLElement[]
          : [])
      ])];
      const options = [...new Set(roots)].flatMap((root) => [
        ...(root.matches('[role="option"]') ? [root] : []),
        ...Array.from(root.querySelectorAll('[role="option"]'))
      ]);
      const exact = options.filter((option) => {
        const style = getComputedStyle(option);
        return option.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && option.getAttribute('aria-hidden') !== 'true' &&
          option.getAttribute('aria-disabled') !== 'true' &&
          (option.getAttribute('aria-label') || option.textContent || '').replace(/\\s+/g, ' ').trim() === argument.label &&
          (option.getAttribute('data-value') || option.getAttribute('aria-valuetext') ||
            option.getAttribute('value') || (option.textContent || '').replace(/\\s+/g, ' ').trim()) === argument.value;
      });
      if (exact.length !== 1) return exact.length;
      const exactOption = exact[0];
      if (!exactOption) return exact.length;
      exactOption.setAttribute('data-maxer-junkie-option-uid', argument.token);
      return 1;
    }, { label: target.label, value: target.value, token: token + '-' + index });
    if (stamped !== 1) {
      await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
      return {
        stage: stamped > 1 ? 'ambiguous' : 'not_retained',
        selected: state.selected, optionCount: state.options.length, matchCount: stamped,
        reason: 'The employer option identity changed before the selection could be applied.'
      };
    }
    const optionLocator = page.locator('[data-maxer-junkie-option-uid="' + token + '-' + index + '"]');
    if (await optionLocator.count() !== 1 || !(await optionLocator.isVisible())) {
      await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
      return {
        stage: 'not_retained', selected: state.selected, optionCount: state.options.length, matchCount: 0,
        reason: 'The reviewed employer option is no longer visible.'
      };
    }
    await optionLocator.click({ timeout: 2000 });
    await new Promise((resolve) => setTimeout(resolve, 120));
    state = await readState(control);
  }
  await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
  state = await readState(control);
  const requestedAnswer = requested[0];
  const verified = multiple
    ? targets.every((target) => state.options.some((option) =>
        option.selected && option.label === target.label && option.value === target.value
      ) || state.selected.some((value) => matcher(target.label, value, value)))
    : targets.length === 1 && requestedAnswer !== undefined && (
        state.options.some((option) => option.selected && matcher(requestedAnswer, option.label, option.value)) ||
        state.selected.some((value) => matcher(requestedAnswer, value, value))
      );
  return verified
    ? {
        stage: 'ok', selected: state.selected, optionCount: state.options.length,
        matchCount: targets.length
      }
    : {
        stage: 'not_retained', selected: state.selected, optionCount: state.options.length,
        matchCount: 0, reason: 'The custom employer control did not retain the reviewed selection after it closed.'
      };
}

async function readState(control: BrowserLocator): Promise<JunkieAriaOptionSnapshotState & {
  scope: string[];
  expectedOptionCount: number | null;
  truncated: boolean;
}> {
  return control.evaluate((element) => {
    const trigger = element as HTMLElement;
    const rawRole = trigger.getAttribute('role') ?? '';
    const role = rawRole || (trigger.getAttribute('aria-haspopup') === 'listbox' ? 'combobox' : '');
    const treeRoot = trigger.getRootNode() as Document | ShadowRoot;
    const findById = (id: string) => treeRoot.getElementById(id) ?? document.getElementById(id);
    const ids = [trigger.getAttribute('aria-controls'), trigger.getAttribute('aria-owns')]
      .filter(Boolean).flatMap((value) => (value ?? '').split(/\\s+/));
    const roots = [...new Set([
      ...ids.map((id) => findById(id)).filter((item): item is HTMLElement => item instanceof HTMLElement),
      ...(role === 'listbox' ? [trigger] : [])
    ])];
    const isVisible = (item: Element) => {
      const style = getComputedStyle(item);
      return item.getClientRects().length > 0 && style.visibility !== 'hidden' &&
        style.display !== 'none' && item.getAttribute('aria-hidden') !== 'true' &&
        !item.closest('[aria-hidden="true"]');
    };
    const visibleListboxes = Array.from(treeRoot.querySelectorAll('[role="listbox"]')).filter(isVisible);
    const resolvedRoots = roots.length ? roots : visibleListboxes.length === 1 ? [visibleListboxes[0] as HTMLElement] : [];
    const ambiguous = !roots.length && visibleListboxes.length > 1;
    const rawOptions = [...new Set(resolvedRoots)].flatMap((root) => [
      ...(root.matches('[role="option"]') ? [root] : []),
      ...Array.from(root.querySelectorAll('[role="option"]'))
    ]).filter(isVisible);
    const options = rawOptions.slice(0, 1000).map((option) => {
      const label = (option.getAttribute('aria-label') || option.textContent || '').replace(/\\s+/g, ' ').trim();
      const value = option.getAttribute('data-value') || option.getAttribute('aria-valuetext') ||
        option.getAttribute('value') || (option.textContent || '').replace(/\\s+/g, ' ').trim();
      return {
        label,
        value,
        selected: option.getAttribute('aria-selected') === 'true' ||
          option.getAttribute('aria-checked') === 'true',
        disabled: option.getAttribute('aria-disabled') === 'true' || option.hasAttribute('disabled')
      };
    }).filter((option) => option.label);
    const expectedCounts = [...new Set([...resolvedRoots, ...visibleListboxes, ...rawOptions])]
      .flatMap((item) => ['aria-setsize', 'data-total-count', 'data-option-count']
        .map((attribute) => Number.parseInt(item.getAttribute(attribute) ?? '', 10))
        .filter((count) => Number.isSafeInteger(count) && count > 0));
    const expectedOptionCount = expectedCounts.length ? Math.max(...expectedCounts) : null;
    const scope = [
      ...ids.map((id) => 'controlled:' + id),
      ...resolvedRoots.map((root) => 'root:' + (root.id || root.getAttribute('data-testid') || root.getAttribute('data-automation-id') || root.getAttribute('role') || 'listbox')),
      'trigger:' + (trigger.id || trigger.getAttribute('name') || trigger.getAttribute('aria-label') || role)
    ];
    const selected = [
      ...options.filter((option) => option.selected).map((option) => option.label),
      ...Array.from(trigger.querySelectorAll('[aria-selected="true"], [data-selected="true"], [class*="multi-value__label"], [class*="single-value"]'))
        .map((item) => (item.getAttribute('aria-label') || item.textContent || '').replace(/\\s+/g, ' ').trim()),
      trigger.getAttribute('aria-valuetext')?.trim() ?? '',
      ...Array.from(trigger.closest('[data-field], [data-field-id], .form-field, .form-group')?.querySelectorAll('input[type="hidden"], input[aria-hidden="true"]') ?? [])
        .map((item) => (item as HTMLInputElement).value.trim())
    ].filter(Boolean);
    return {
      role,
      expanded: trigger.getAttribute('aria-expanded') === 'true',
      selected: [...new Set(selected)],
      options,
      ambiguous,
      scope,
      expectedOptionCount,
      truncated: rawOptions.length > 1000
    };
  });
}
