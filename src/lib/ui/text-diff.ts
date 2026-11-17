export interface TextDiffPart {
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
    const row = rows[left]!;
    const next = rows[left + 1]!;
    for (let right = after.length - 1; right >= 0; right -= 1) {
      row[right] = before[left] === after[right]
        ? next[right + 1]! + 1
        : Math.max(next[right]!, row[right + 1]!);
    }
  }

  const beforeParts: TextDiffPart[] = [];
  const afterParts: TextDiffPart[] = [];
  let left = 0;
  let right = 0;
  while (left < before.length || right < after.length) {
    if (left < before.length && right < after.length && before[left] === after[right]) {
      append(beforeParts, before[left]!, false);
      append(afterParts, after[right]!, false);
      left += 1;
      right += 1;
    } else if (left < before.length && (right >= after.length || rows[left + 1]![right]! >= rows[left]![right + 1]!)) {
      append(beforeParts, before[left]!, true);
      left += 1;
    } else {
      append(afterParts, after[right]!, true);
      right += 1;
    }
  }
  return { before: beforeParts, after: afterParts };
}
