export function normalizeJunkieText(value: string | undefined): string {
  const normalized = (value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
    .replace(/[._\[\]{}:/\\-]+/g, ' ')
    .replace(/[^\p{L}\p{N}@.+#]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
  if (!normalized) return '';
  const words = normalized.split(' ');
  if (words.length > 1 && words.length % 2 === 0) {
    const middle = words.length / 2;
    const left = words.slice(0, middle).join(' ');
    const right = words.slice(middle).join(' ');
    if (left === right) return left;
  }
  return normalized.slice(0, 1200);
}

export function normalizeJunkieOption(value: string | undefined): string {
  return normalizeJunkieText(value).replace(/[^\p{L}\p{N}]+/gu, '');
}

export function junkiePromptFromControl(input: {
  groupLabel?: string;
  label?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  placeholder?: string;
  title?: string;
  description?: string;
  name?: string;
  id?: string;
  dataAutomationId?: string;
  dataTestId?: string;
  dataTest?: string;
  dataQa?: string;
  dataFieldId?: string;
}): string {
  const groupLabel = (input.groupLabel ?? '').replace(/\s+/g, ' ').trim();
  if (groupLabel) return groupLabel.slice(0, 400);
  const labelled = [
    input.label,
    input.ariaLabel,
    input.ariaLabelledBy,
    input.placeholder,
    input.title,
    input.description
  ].map((value) => (value ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const primary = [...new Set(labelled)].join(' ').trim();
  if (primary) return primary.slice(0, 400);
  return [
    input.dataAutomationId,
    input.dataTestId,
    input.dataTest,
    input.dataQa,
    input.dataFieldId,
    input.name,
    input.id
  ].map((value) => (value ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._\[\]-]+/g, ' ').trim())
    .filter(Boolean)[0]?.slice(0, 400) ?? '';
}
