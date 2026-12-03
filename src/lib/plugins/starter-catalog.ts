import type { PluginPermission } from './types.js';

export interface PluginStarter {
  id: 'entry-level-role-finder' | 'apprenticeship-pathway-finder' | 'remote-work-badges' | 'application-pipeline-overview';
  name: string;
  description: string;
  kind: 'rule' | 'javascript';
  version: '1.0.0';
  rules: {
    matchTerms: string[];
    excludeTerms: string[];
    scoreAdjustment: number;
    badge: string;
    categorySlugs: string[];
  };
  sourceCode: string;
  permissions: PluginPermission[];
}

const emptyRules = {
  matchTerms: [],
  excludeTerms: [],
  scoreAdjustment: 0,
  badge: '',
  categorySlugs: []
};

export const PLUGIN_STARTERS: readonly PluginStarter[] = [
  {
    id: 'entry-level-role-finder',
    name: 'Entry-level Role Finder',
    description: 'Adds a modest match boost and an Entry-level badge when a posting explicitly uses early-career language.',
    kind: 'rule',
    version: '1.0.0',
    rules: {
      matchTerms: ['entry level', 'entry-level', 'junior', 'associate', 'new grad'],
      excludeTerms: ['senior', 'staff engineer', 'principal', 'director'],
      scoreAdjustment: 4,
      badge: 'Entry-level',
      categorySlugs: []
    },
    sourceCode: '',
    permissions: []
  },
  {
    id: 'apprenticeship-pathway-finder',
    name: 'Apprenticeship and Training Finder',
    description: 'Highlights apprenticeships, trainee programs, and jobs that advertise structured on-the-job training.',
    kind: 'rule',
    version: '1.0.0',
    rules: {
      matchTerms: ['apprentice', 'apprenticeship', 'trainee', 'trainees', 'training provided'],
      excludeTerms: [],
      scoreAdjustment: 3,
      badge: 'Training pathway',
      categorySlugs: []
    },
    sourceCode: '',
    permissions: []
  },
  {
    id: 'remote-work-badges',
    name: 'Work Arrangement Badges',
    description: 'Adds display-only Remote or Hybrid labels to job cards using the job fields already supplied to the plugin.',
    kind: 'javascript',
    version: '1.0.0',
    rules: emptyRules,
    permissions: ['jobs.read', 'jobs.decorate'],
    sourceCode: `Maxer.on('jobs.decorate', (job) => {
  const arrangement = String(job.workArrangement || '').toLowerCase();
  const location = String(job.locationText || '').toLowerCase();
  const badges = [];

  if (arrangement === 'remote' || location.includes('remote')) {
    badges.push('Remote');
  } else if (arrangement === 'hybrid' || location.includes('hybrid')) {
    badges.push('Hybrid');
  }

  return { badges };
});
`
  },
  {
    id: 'application-pipeline-overview',
    name: 'Application Pipeline Overview',
    description: 'Adds a small dashboard that counts application statuses using Maxer’s limited, read-only application summary API.',
    kind: 'javascript',
    version: '1.0.0',
    rules: emptyRules,
    permissions: ['applications.read', 'ui.pages', 'ui.navigation'],
    sourceCode: `Maxer.registerPage({
  id: 'application-overview',
  title: 'Application overview',
  description: 'A read-only summary of the application pipeline.',
  render({ root, data }) {
    const heading = document.createElement('h2');
    heading.textContent = 'Application pipeline';

    const status = document.createElement('p');
    status.textContent = 'Select Refresh to load your application summary.';

    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.textContent = 'Refresh summary';

    const results = document.createElement('ul');
    refresh.addEventListener('click', async () => {
      refresh.disabled = true;
      status.textContent = 'Loading applications…';
      results.replaceChildren();

      try {
        const applications = await data.applications();
        const counts = new Map();
        for (const application of applications) {
          const key = String(application.status || 'unknown');
          counts.set(key, (counts.get(key) || 0) + 1);
        }

        status.textContent = applications.length + ' applications in this workspace';
        for (const [name, count] of [...counts.entries()].sort()) {
          const item = document.createElement('li');
          item.textContent = name.replaceAll('_', ' ') + ': ' + count;
          results.append(item);
        }
        if (applications.length === 0) {
          status.textContent = 'No applications have been recorded yet.';
        }
      } catch {
        status.textContent = 'The application summary could not be loaded.';
      } finally {
        refresh.disabled = false;
      }
    });

    root.append(heading, status, refresh, results);
  }
});
`
  }
] as const;

export function getPluginStarter(id: string): PluginStarter | null {
  return PLUGIN_STARTERS.find((starter) => starter.id === id) ?? null;
}
