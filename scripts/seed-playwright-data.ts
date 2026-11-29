import { getDatabase } from '../src/lib/server/db/index.js';

const database = getDatabase().sqlite;
const code = '10-1000.00';
const soc = '10-1000';

database.prepare(
  'INSERT OR IGNORE INTO onet_occupations(code,title,description) VALUES(?,?,?)'
).run(code, 'Playwright Career Fixture', 'A deterministic career profile for browser route and visual regression tests.');

database.prepare(
  'INSERT OR IGNORE INTO onet_occupation_job_zones(occupation_code,job_zone) VALUES(?,?)'
).run(code, 3);

const addInterest = database.prepare(
  'INSERT OR IGNORE INTO onet_career_interests(occupation_code,interest_code,interest_score) VALUES(?,?,?)'
);
for (const interest of ['R', 'I', 'A', 'S', 'E', 'C']) {
  addInterest.run(code, interest, 4);
}

database.prepare(
  'INSERT OR IGNORE INTO onet_occupation_tasks(occupation_code,task_id,task_text,task_type) VALUES(?,?,?,?)'
).run(code, 'PLAYWRIGHT-1', 'Review information, document findings, and prepare a practical work plan.', 'Core');

const refreshedAt = new Date().toISOString();
const nextRefreshAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
const occupation = {
  title: 'Playwright Career Fixture',
  soc,
  growthPercent: 8,
  annualOpenings: 1200,
  medianAnnualWage: 62000,
  annualMeanWage: 65000,
  typicalEducation: "Bachelor's degree",
  relatedWorkExperience: 'None',
  typicalOnTheJobTraining: 'Moderate-term on-the-job training'
};
const marketSnapshot = {
  kind: 'bls',
  occupations: [occupation],
  fastestGrowing: [occupation],
  mostOpenings: [occupation],
  underRadar: [],
  projectionsSourceUrl: 'https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm',
  projectionsPublishedAt: refreshedAt.slice(0, 10),
  employmentReferencePeriod: 'May 2025',
  fetchedAt: refreshedAt,
  nextRefreshAt,
  stale: false
};
database.prepare(`INSERT INTO labor_market_cache(id,snapshot_json,fetched_at,next_refresh_at)
  VALUES(1,?,?,?)
  ON CONFLICT(id) DO UPDATE SET
    snapshot_json=excluded.snapshot_json,
    fetched_at=excluded.fetched_at,
    next_refresh_at=excluded.next_refresh_at`)
  .run(JSON.stringify(marketSnapshot), refreshedAt, nextRefreshAt);

database.close();
process.stdout.write('Seeded deterministic career and market-data fixtures for browser tests.\\n');
