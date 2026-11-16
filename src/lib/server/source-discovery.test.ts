import { describe, expect, it } from 'vitest';
import { detectEmployerBoardFromUrl, detectEmployerBoardsFromHtml } from './source-discovery.js';

describe('employer ATS discovery', () => {
  it.each([
    ['https://boards.greenhouse.io/target/jobs/123', 'greenhouse', 'target'],
    ['https://job-boards.greenhouse.io/kohls/jobs/123', 'greenhouse', 'kohls'],
    ['https://boards-api.greenhouse.io/v1/boards/walmart/jobs/123', 'greenhouse', 'walmart'],
    ['https://jobs.lever.co/retailer/123', 'lever', 'retailer'],
    ['https://jobs.ashbyhq.com/company/123', 'ashby', 'company'],
    ['https://apply.workable.com/store/j/123', 'workable', 'store'],
    ['https://jobs.smartrecruiters.com/retailer/123', 'smartrecruiters', 'retailer'],
    ['https://acme.recruitee.com/o/123', 'recruitee', 'acme'],
    ['https://store.breezy.hr/p/123', 'breezy', 'store'],
    ['https://retailer.teamtailor.com/jobs/123', 'teamtailor', 'retailer'],
    ['https://retailer.jobs.personio.de/job/123', 'personio', 'retailer'],
    ['https://kohls.wd504.myworkdayjobs.com/en-US/kohlscareers/job/123', 'workday', 'kohls.wd504.myworkdayjobs.com/kohlscareers'],
    ['https://acme.bamboohr.com/careers/42', 'bamboohr', 'https://acme.bamboohr.com/careers/list'],
    ['https://acme.applytojob.com/apply/role', 'jazzhr', 'https://acme.applytojob.com/apply'],
    ['https://ats.rippling.com/acme/jobs/123', 'rippling', 'https://ats.rippling.com/acme/jobs'],
    ['https://recruiting.paylocity.com/recruiting/jobs/All/abc123/details/123', 'paylocity', 'https://recruiting.paylocity.com/recruiting/jobs/All/abc123'],
    ['https://recruiting.ultipro.com/ABC1000/JobBoard/abc123/Opportunity/123', 'ukg', 'https://recruiting.ultipro.com/ABC1000/JobBoard/abc123/Opportunity'],
    ['https://acme.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/requisitions/123', 'oracle_recruiting', 'https://acme.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1001/requisitions'],
    ['https://career4.successfactors.com/job/123', 'successfactors', 'https://career4.successfactors.com/job/123'],
    ['https://career4.successfactors.com/career?company=ACME&career_job_req_id=40121', 'successfactors', 'https://career4.successfactors.com/career?company=ACME&career_job_req_id=40121'],
    ['https://acme.icims.com/jobs/123/job', 'icims', 'https://acme.icims.com/jobs/search'],
    ['https://www.governmentjobs.com/careers/acme/jobs/123', 'neogov', 'https://www.governmentjobs.com/careers/acme']
  ])('detects %s', (url, kind, identifier) => {
    expect(detectEmployerBoardFromUrl(url)).toEqual({ kind, identifier });
  });

  it.each([
    'http://jobs.lever.co/retailer/123',
    'https://jobs.lever.co.attacker.example/retailer/123',
    'https://user@jobs.lever.co/retailer/123',
    'https://jobs.lever.co:8443/retailer/123',
    'https://jobs.lever.co/%2e%2e/123',
    'javascript:alert(1)',
    'not a URL'
  ])('rejects noncanonical or unsafe URL %s', (url) => {
    expect(detectEmployerBoardFromUrl(url)).toBeNull();
  });
});

describe('career-page ATS link discovery', () => {
  it('identifies supported ATS boards linked from an employer career page', () => {
    expect(detectEmployerBoardsFromHtml(`
      <a href="https://jobs.lever.co/acme/123">Open role</a>
      <a href="https://jobs.lever.co/acme/456">Another role</a>
      <a href="https://acme.wd5.myworkdayjobs.com/en-US/careers/job/789">Workday role</a>
      <iframe src="https://retailer.bamboohr.com/careers/12"></iframe>
    `, 'https://careers.acme.example/jobs')).toMatchObject([
      { kind: 'lever', identifier: 'acme', occurrences: 2 },
      { kind: 'bamboohr', identifier: 'https://retailer.bamboohr.com/careers/list', occurrences: 1 },
      { kind: 'workday', identifier: 'acme.wd5.myworkdayjobs.com/careers', occurrences: 1 }
    ]);
  });

  it('ignores insecure, malformed, and non-provider links', () => {
    expect(detectEmployerBoardsFromHtml(`
      <a href="http://jobs.lever.co/acme/1">insecure</a>
      <a href="https://jobs.lever.co.attacker.example/acme/1">impostor</a>
      <a href="javascript:alert(1)">unsafe</a>
    `, 'https://careers.acme.example/jobs')).toEqual([]);
    expect(detectEmployerBoardsFromHtml('<a href="https://jobs.lever.co/acme/1">job</a>', 'http://careers.example.com')).toEqual([]);
  });
});
