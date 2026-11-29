export type InterfaceMode = 'simple' | 'advanced';

export const MOTION_STYLES = [
  {
    value: 'subtle',
    label: 'Subtle',
    description: 'Quiet feedback with short fades and restrained movement. Keeps attention on the work.'
  },
  {
    value: 'fluid',
    label: 'Fluid',
    description: 'Connected transitions and gentle spatial movement. Makes navigation and panels feel continuous.'
  },
  {
    value: 'expressive',
    label: 'Expressive',
    description: 'More noticeable arrivals and spring-like feedback. Gives new results and progress a clearer sense of momentum.'
  }
] as const;

export type MotionStyle = typeof MOTION_STYLES[number]['value'];

export interface InterfacePreferences {
  animations: boolean;
  motionStyle: MotionStyle;
  suggestedSearches: boolean;
  mode: InterfaceMode;
}

export const INTERFACE_STORAGE_KEY = 'maxer-interface-preferences-v1';

const isMotionStyle = (value: unknown): value is MotionStyle =>
  value === 'subtle' || value === 'fluid' || value === 'expressive';

export function defaultInterfacePreferences(reducedMotion = false): InterfacePreferences {
  return {
    animations: !reducedMotion,
    motionStyle: 'fluid',
    suggestedSearches: true,
    mode: 'simple'
  };
}

export function loadInterfacePreferences(
  storage?: Pick<Storage, 'getItem'>,
  reducedMotion = false
): InterfacePreferences {
  const fallback = defaultInterfacePreferences(reducedMotion);
  try {
    const raw = storage?.getItem(INTERFACE_STORAGE_KEY);
    const legacy = storage?.getItem('maxer-animations');
    if (!raw) {
      return {
        ...fallback,
        animations: legacy == null ? fallback.animations : legacy === 'on'
      };
    }

    const value = JSON.parse(raw) as Partial<InterfacePreferences>;
    return {
      // Keep the user's choice; the active OS preference is applied separately.
      animations: typeof value.animations === 'boolean'
        ? value.animations
        : legacy == null ? fallback.animations : legacy === 'on',
      motionStyle: isMotionStyle(value.motionStyle) ? value.motionStyle : 'fluid',
      suggestedSearches: typeof value.suggestedSearches === 'boolean' ? value.suggestedSearches : true,
      mode: value.mode === 'advanced' ? 'advanced' : 'simple'
    };
  } catch {
    return fallback;
  }
}

export function saveInterfacePreferences(
  value: InterfacePreferences,
  storage?: Pick<Storage, 'setItem'>
): void {
  try {
    storage?.setItem(INTERFACE_STORAGE_KEY, JSON.stringify(value));
    storage?.setItem('maxer-animations', value.animations ? 'on' : 'off');
  } catch {
    // Keep the in-memory preference when browser storage is unavailable.
  }
}

export function applyMotionPreference(enabled: boolean, root?: HTMLElement): void {
  const element = root ?? (typeof document === 'undefined' ? undefined : document.documentElement);
  if (element) element.dataset.motion = enabled ? 'on' : 'off';
}

export function applyMotionStyle(style: MotionStyle, root?: HTMLElement): void {
  const element = root ?? (typeof document === 'undefined' ? undefined : document.documentElement);
  if (element) element.dataset.motionStyle = isMotionStyle(style) ? style : 'fluid';
}

export function applyInterfaceMode(mode: InterfaceMode, root?: HTMLElement): void {
  const element = root ?? (typeof document === 'undefined' ? undefined : document.documentElement);
  if (element) element.dataset.uiMode = mode;
}
