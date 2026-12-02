interface TextDiffPart {
  text: string;
  changed: boolean;
}

export interface TextDiff {
  before: TextDiffPart[];
  after: TextDiffPart[];
}

function tokenize(value: string): string[] {
  return value.match(/[\p{L}\p{M}\p{N}_+#.-]+|\s+|[^\s]/gu) ?? [];
}

function append(parts: TextDiffPart[], text: string, changed: boolean): void {
  if (!text) return;
  const previous = parts[parts.length - 1];
  if (previous?.changed === changed) previous.text += text;
  else parts.push({ text, changed });
}

function prefixSuffixDiff(before: string[], after: string[]): TextDiff {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix += 1;
  let suffix = 0;
  while (suffix < before.length - prefix && suffix < after.length - prefix &&
    before[before.length - suffix - 1] === after[after.length - suffix - 1]) suffix += 1;
  const beforeParts: TextDiffPart[] = [];
  const afterParts: TextDiffPart[] = [];
  append(beforeParts, before.slice(0, prefix).join(''), false);
  append(beforeParts, before.slice(prefix, before.length - suffix).join(''), true);
  append(afterParts, after.slice(0, prefix).join(''), false);
  append(afterParts, after.slice(prefix, after.length - suffix).join(''), true);
  append(beforeParts, before.slice(before.length - suffix).join(''), false);
  append(afterParts, after.slice(after.length - suffix).join(''), false);
  return { before: beforeParts, after: afterParts };
}

export function diffText(beforeText: string, afterText: string): TextDiff {
  const before = tokenize(beforeText);
  const after = tokenize(afterText);
  if (before.length * after.length > 100000 || before.length > 400 || after.length > 400) {
    return prefixSuffixDiff(before, after);
  }
  const rows = Array.from({ length: before.length + 1 }, () => new Uint16Array(after.length + 1));
  for (let left = before.length - 1; left >= 0; left -= 1) {
    const row = rows[left];
    const next = rows[left + 1];
    if (!row || !next) throw new Error('Text diff matrix rows are incomplete.');
    for (let right = after.length - 1; right >= 0; right -= 1) {
      const diagonal = next[right + 1];
      const below = next[right];
      const adjacent = row[right + 1];
      if (diagonal === undefined || below === undefined || adjacent === undefined) {
        throw new Error('Text diff matrix cell is unavailable.');
      }
      row[right] = before[left] === after[right]
        ? diagonal + 1
        : Math.max(below, adjacent);
    }
  }

  const beforeParts: TextDiffPart[] = [];
  const afterParts: TextDiffPart[] = [];
  let left = 0;
  let right = 0;
  while (left < before.length || right < after.length) {
    const beforeToken = before[left];
    const afterToken = after[right];
    if (left < before.length && beforeToken === undefined) throw new Error('Text diff source token is unavailable.');
    if (right < after.length && afterToken === undefined) throw new Error('Text diff target token is unavailable.');
    if (left < before.length && right < after.length && beforeToken === afterToken) {
      if (beforeToken === undefined || afterToken === undefined) {
        throw new Error('Text diff comparison token is unavailable.');
      }
      append(beforeParts, beforeToken, false);
      append(afterParts, afterToken, false);
      left += 1;
      right += 1;
    } else if (left < before.length) {
      if (right >= after.length) {
        if (beforeToken === undefined) throw new Error('Text diff source token is unavailable.');
        append(beforeParts, beforeToken, true);
        left += 1;
      } else {
        const nextRow = rows[left + 1];
        const currentRow = rows[left];
        const skipBeforeScore = nextRow?.[right];
        const skipAfterScore = currentRow?.[right + 1];
        if (skipBeforeScore === undefined || skipAfterScore === undefined || beforeToken === undefined || afterToken === undefined) {
          throw new Error('Text diff comparison cell is unavailable.');
        }
        if (skipBeforeScore >= skipAfterScore) {
          append(beforeParts, beforeToken, true);
          left += 1;
        } else {
          append(afterParts, afterToken, true);
          right += 1;
        }
      }
    } else {
      if (afterToken === undefined) throw new Error('Text diff target token is unavailable.');
      append(afterParts, afterToken, true);
      right += 1;
    }
  }
  return { before: beforeParts, after: afterParts };
}
