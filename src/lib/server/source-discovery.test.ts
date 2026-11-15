import { describe, expect, it } from 'vitest';
import { detectEmployerBoardFromUrl } from './source-discovery.js';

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
    ['https://kohls.wd504.myworkdayjobs.com/en-US/kohlscareers/job/123', 'workday', 'kohls.wd504.myworkdayjobs.com/kohlscareers']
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
