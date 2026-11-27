export const ICON_KEYS = [
  'jobs', 'sources', 'insights', 'applications', 'accounts', 'profiles', 'resumes', 'vault',
  'settings', 'progress', 'search', 'autoApply', 'save', 'edit', 'delete', 'upload', 'requirements'
] as const;

export type IconKey = (typeof ICON_KEYS)[number];
export type IconStyle = 'rounded' | 'outlined' | 'sharp';
export type IconPreferences = Record<IconKey, string> & { style: IconStyle };

export const ICON_STYLES: Array<{ value: IconStyle; label: string }> = [
  { value: 'rounded', label: 'Rounded' },
  { value: 'outlined', label: 'Outlined' },
  { value: 'sharp', label: 'Sharp' }
];

export const ICON_LABELS: Record<IconKey, string> = {
  jobs: 'Jobs navigation',
  sources: 'Sources navigation',
  insights: 'Insights navigation',
  applications: 'Applications navigation',
  accounts: 'Accounts navigation',
  profiles: 'Browser profiles navigation',
  resumes: 'Resumes navigation',
  vault: 'Credential vault navigation',
  settings: 'Settings navigation',
  progress: 'Progress navigation',
  search: 'Search action',
  autoApply: 'Auto Apply action',
  save: 'Save action',
  edit: 'Edit action',
  delete: 'Delete action',
  upload: 'Upload action',
  requirements: 'Job requirements'
};

export const ICON_OPTIONS = [
  'work', 'work_outline', 'search', 'manage_search', 'travel_explore', 'business_center',
  'insights', 'query_stats', 'analytics', 'assignment', 'assignment_turned_in', 'fact_check',
  'account_circle', 'manage_accounts', 'person', 'person_search', 'description', 'article',
  'folder', 'folder_open', 'folder_managed', 'lock', 'lock_open', 'settings', 'tune', 'build', 'bookmark',
  'bookmark_add', 'edit', 'edit_note', 'delete', 'delete_outline', 'upload_file', 'file_upload',
  'check_circle', 'task_alt', 'send', 'open_in_new', 'category', 'sell', 'filter_list',
  'notifications', 'home', 'dashboard', 'language', 'link', 'visibility', 'verified_user',
  'mail', 'call', 'location_on', 'school', 'code', 'emoji_events', 'star', 'palette', 'format_quote', 'public', 'schedule', 'groups', 'support_agent', 'payments'
] as const;

export const DEFAULT_ICONS: IconPreferences = {
  jobs: 'work',
  sources: 'travel_explore',
  insights: 'insights',
  applications: 'assignment',
  accounts: 'account_circle',
  profiles: 'folder_managed',
  resumes: 'description',
  vault: 'lock',
  settings: 'settings',
  progress: 'emoji_events',
  search: 'search',
  autoApply: 'task_alt',
  save: 'bookmark_add',
  edit: 'edit',
  delete: 'delete_outline',
  upload: 'upload_file',
  requirements: 'fact_check',
  style: 'rounded'
};

export const ICON_STORAGE_KEY = 'maxer-material-icons-v1';

export function loadIconPreferences(storage?: Pick<Storage, 'getItem'>): IconPreferences {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(ICON_STORAGE_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...DEFAULT_ICONS };
    const value = parsed as Record<string, unknown>;
    const symbols = Object.fromEntries(ICON_KEYS.map((key) => [
      key,
      typeof value[key] === 'string' && /^[a-z0-9_]{2,48}$/.test(value[key] as string)
        ? value[key] as string
        : DEFAULT_ICONS[key]
    ])) as Record<IconKey, string>;
    const style = value.style === 'outlined' || value.style === 'sharp' ? value.style : 'rounded';
    return { ...symbols, style };
  } catch {
    return { ...DEFAULT_ICONS };
  }
}

export function saveIconPreferences(value: IconPreferences, storage?: Pick<Storage, 'setItem'>): void {
  try { storage?.setItem(ICON_STORAGE_KEY, JSON.stringify(value)); } catch { /* Storage may be unavailable. */ }
}


export const RESUME_DESIGN_ICON_GLYPHS: Record<string, string> = {
  work: '💼', work_outline: '💼', business_center: '💼',
  search: '🔎', manage_search: '🔎', travel_explore: '🌐',
  insights: '📈', query_stats: '📊', analytics: '📊',
  assignment: '📋', assignment_turned_in: '✅', fact_check: '☑️',
  account_circle: '👤', manage_accounts: '👥', person: '👤', person_search: '🔎',
  description: '📄', article: '📰', folder: '📁', folder_open: '📂', folder_managed: '🗂️',
  lock: '🔒', lock_open: '🔓', settings: '⚙️', tune: '🎚️', build: '🛠️',
  bookmark: '🔖', bookmark_add: '🔖', edit: '✏️', edit_note: '📝', delete: '🗑️',
  delete_outline: '🗑️', upload_file: '📤', file_upload: '📤', check_circle: '✅',
  task_alt: '☑️', send: '📨', open_in_new: '↗️', category: '🗂️', sell: '🏷️',
  filter_list: '☷', notifications: '🔔', home: '🏠', dashboard: '▦', language: '🌐',
  link: '🔗', visibility: '👁️', verified_user: '🛡️', mail: '✉️', call: '📞',
  location_on: '📍', school: '🎓', code: '💻', emoji_events: '🏆', star: '⭐',
  palette: '🎨', format_quote: '❝', public: '🌍', schedule: '🕒', groups: '👥',
  support_agent: '🎧', payments: '💳'
};
