import type { BrowserLocator, BrowserPage } from '../browser-driver.js';

export interface JunkieAriaOption {
  label: string;
  value: string;
  selected: boolean;
  disabled: boolean;
}

export interface JunkieAriaSelectionResult {
  stage: 'ok' | 'no_options' | 'no_match' | 'ambiguous' | 'not_retained';
  selected: string[];
  optionCount: number;
  matchCount: number;
  reason?: string;
}

type JunkieOptionMatcher = (answer: string, label: string, value: string) => boolean;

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
  questionId: string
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
  if (!state.options.length) {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: 'no_options', selected: state.selected, optionCount: 0, matchCount: 0,
      reason: 'The employer custom control did not expose a readable option list.'
    };
  }
  const resolution = resolveJunkieOptionMatches(state.options, requested, multiple, matcher);
  if (resolution.stage !== 'ok') {
    await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
    return {
      stage: resolution.stage,
      selected: state.selected,
      optionCount: state.options.length,
      matchCount: resolution.matchCount,
      reason: resolution.reason
    };
  }
  const targets = resolution.matches.map((options) => options[0]!);
  const token = 'junkie-' + questionId.replace(/[^a-z0-9-]/gi, '').slice(0, 72);
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index]!;
    state = await readState(control);
    if (!state.options.length && multiple && state.role !== 'listbox') {
      await control.click({ timeout: 1500 }).catch(() => undefined);
      await control.press('ArrowDown', { timeout: 1000 }).catch(() => undefined);
      state = await readState(control);
    }
    const currentOption = state.options.filter((option) =>
      option.label === target.label && option.value === target.value
    );
    if (currentOption.length !== 1 || currentOption[0]!.disabled) {
      await control.press('Escape', { timeout: 1000 }).catch(() => undefined);
      return {
        stage: 'not_retained',
        selected: state.selected, optionCount: state.options.length, matchCount: currentOption.length,
        reason: currentOption.length
          ? 'The matching employer option became disabled before selection.'
          : 'The employer option list changed before Maxer could safely select the reviewed value.'
      };
    }
    if (currentOption[0]!.selected) continue;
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
      exact[0]!.setAttribute('data-maxer-junkie-option-uid', argument.token);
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
  const verified = multiple
    ? targets.every((target) => state.options.some((option) =>
        option.selected && option.label === target.label && option.value === target.value
      ) || state.selected.some((value) => matcher(target.label, value, value)))
    : targets.length === 1 && (
        state.options.some((option) => option.selected && matcher(requested[0]!, option.label, option.value)) ||
        state.selected.some((value) => matcher(requested[0]!, value, value))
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

async function readState(control: BrowserLocator): Promise<{
  role: string;
  expanded: boolean;
  selected: string[];
  options: JunkieAriaOption[];
  ambiguous: boolean;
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
    const options = [...new Set(resolvedRoots)].flatMap((root) => [
      ...(root.matches('[role="option"]') ? [root] : []),
      ...Array.from(root.querySelectorAll('[role="option"]'))
    ]).filter(isVisible).map((option) => {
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
      ambiguous
    };
  });
}
