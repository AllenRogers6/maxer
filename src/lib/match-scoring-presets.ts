export type MatchPresetId = 'balanced' | 'qualification' | 'skills-experience' | 'pay-focused' | 'location-schedule';

export interface MatchPreset {
  id: MatchPresetId;
  label: string;
  description: string;
  weights: Record<string, number>;
}

const defaults = {
  qualification: 40, experience: 0, education: 0, skills: 0, certifications: 0,
  role: 20, location: 12, compensation: 8, employment: 5, freshness: 4,
  keywords: 4, employer: 2, industry: 2, schedule: 1, behavior: 2, plugins: 0
};

export const MATCH_SCORING_PRESETS: MatchPreset[] = [
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'A broad match across qualifications, role relevance, location, and pay.',
    weights: { ...defaults }
  },
  {
    id: 'qualification',
    label: 'Qualification first',
    description: 'Prioritize required experience, education, skills, and credentials.',
    weights: {
      qualification: 35, experience: 20, education: 10, skills: 10, certifications: 5,
      role: 10, location: 3, compensation: 2, employment: 1, freshness: 1,
      keywords: 1, employer: 0, industry: 0, schedule: 0, behavior: 2, plugins: 0
    }
  },
  {
    id: 'skills-experience',
    label: 'Skills and experience',
    description: 'Emphasize hands-on skills and relevant work history without ignoring role fit.',
    weights: {
      qualification: 20, experience: 25, education: 5, skills: 25, certifications: 10,
      role: 10, location: 2, compensation: 1, employment: 1, freshness: 0,
      keywords: 1, employer: 0, industry: 0, schedule: 0, behavior: 0, plugins: 0
    }
  },
  {
    id: 'pay-focused',
    label: 'Pay focused',
    description: 'Give compensation more influence while keeping qualification fit important.',
    weights: {
      qualification: 28, experience: 5, education: 3, skills: 3, certifications: 1,
      role: 15, location: 8, compensation: 25, employment: 4, freshness: 4,
      keywords: 2, employer: 2, industry: 0, schedule: 0, behavior: 0, plugins: 0
    }
  },
  {
    id: 'location-schedule',
    label: 'Location and schedule',
    description: 'Favor practical commute, work arrangement, and schedule fit.',
    weights: {
      qualification: 25, experience: 5, education: 2, skills: 3, certifications: 0,
      role: 15, location: 22, compensation: 8, employment: 10, freshness: 4,
      keywords: 4, employer: 2, industry: 2, schedule: 6, behavior: 2, plugins: 0
    }
  }
];

export interface MatchPresetSignal {
  id: string;
  type: 'builtin' | 'custom';
  enabled: boolean;
  weight: number;
  [key: string]: unknown;
}

export function applyMatchScoringPreset<T extends MatchPresetSignal>(
  signals: T[],
  presetId: MatchPresetId
): T[] {
  const preset = MATCH_SCORING_PRESETS.find((item) => item.id === presetId);
  if (!preset) throw new Error('Unknown match scoring preset.');
  return signals.map((signal) => {
    if (signal.type === 'custom') return signal;
    const weight = preset.weights[signal.id] ?? 0;
    return { ...signal, enabled: weight > 0, weight };
  });
}
