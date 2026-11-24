import { describe, expect, it } from 'vitest';
import {
  APPLICATION_PROFILE_FIELDS,
  DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
  ApplicationAdapterMappingConfigSchema,
  parseStoredApplicationAdapterMappingConfig,
  resolveConfiguredEmployerApplicationLandingUrl,
  resolveConfiguredProfileField
} from './application-adapter-config.js';

describe('confirmed profile mapping fields', () => {
  it('allows phone dialing country to be mapped independently of residence country', () => {
    expect(APPLICATION_PROFILE_FIELDS).toContain('phoneCountry');
    const config = {
      ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
      fieldMappings: [
        { attribute: 'name' as const, value: 'phone_country', profileField: 'phoneCountry' as const },
        { attribute: 'name' as const, value: 'residence_country', profileField: 'country' as const }
      ]
    };
    expect(ApplicationAdapterMappingConfigSchema.safeParse(config).success).toBe(true);
  });
});

describe('employer-specific ATS mappings', () => {
  it('resolves an exact configured source host to its ATS tenant', () => {
    const config = {
      ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
      landingPage: { ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG.landingPage, sourceHost:'careers.example.com', sourcePathPrefix:'/jobs', targetHost:'jobs.ashbyhq.com', jobIdQueryParameter:'job', applicationPathTemplate:'/example/{jobId}/application' }
    };
    expect(resolveConfiguredEmployerApplicationLandingUrl({
      sourceUrl:'https://careers.example.com/jobs/software-engineer?job=abc-123',
      sourceHost:'careers.example.com', targetHost:'jobs.ashbyhq.com', config,
      isAllowedTargetHost:(host)=>host==='jobs.ashbyhq.com'
    })).toBe('https://jobs.ashbyhq.com/example/abc-123/application');
  });

  it('rejects off-host inputs, path-prefix lookalikes, traversal, and unknown ATS targets', () => {
    const config = {
      ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
      landingPage:{ ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG.landingPage, sourceHost:'careers.example.com', sourcePathPrefix:'/jobs', targetHost:'jobs.ashbyhq.com', jobIdQueryParameter:'job', applicationPathTemplate:'/example/{jobId}/apply' }
    };
    const base={sourceHost:'careers.example.com',targetHost:'jobs.ashbyhq.com',config,isAllowedTargetHost:(host:string)=>host==='jobs.ashbyhq.com'};
    expect(resolveConfiguredEmployerApplicationLandingUrl({...base,sourceUrl:'https://evil.example.com/jobs/1?job=1'})).toBeNull();
    expect(resolveConfiguredEmployerApplicationLandingUrl({...base,sourceUrl:'https://careers.example.com/jobs-evil?job=1'})).toBeNull();
    expect(resolveConfiguredEmployerApplicationLandingUrl({...base,sourceUrl:'https://careers.example.com/jobs/../private?job=1'})).toBeNull();
    expect(resolveConfiguredEmployerApplicationLandingUrl({...base,isAllowedTargetHost:()=>false,sourceUrl:'https://careers.example.com/jobs/1?job=1'})).toBeNull();
  });

  it('rejects duplicate control identities at the API schema boundary', () => {
    const duplicate = {
      ...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,
      fieldMappings: [
        { attribute: 'name' as const, value: 'email', profileField: 'email' as const },
        { attribute: 'name' as const, value: 'Email', profileField: 'fullName' as const }
      ]
    };
    expect(ApplicationAdapterMappingConfigSchema.safeParse(duplicate).success).toBe(false);
  });

  it('never maps truth-sensitive controls and rejects ambiguous matches', () => {
    const config={...DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG,fieldMappings:[
      {attribute:'name' as const,value:'candidate_email',profileField:'email' as const},
      {attribute:'id' as const,value:'auth-status',profileField:'country' as const}
    ]};
    expect(resolveConfiguredProfileField({name:'candidate_email'},config,'Email')).toBe('email');
    expect(resolveConfiguredProfileField({name:'candidate_email'},config,'Are you authorized to work?')).toBeNull();
    expect(resolveConfiguredProfileField({name:'candidate_email',id:'auth-status'},config,'Email')).toBeNull();
    expect(parseStoredApplicationAdapterMappingConfig(JSON.stringify({...config,unexpected:true}))).toEqual(DEFAULT_APPLICATION_ADAPTER_MAPPING_CONFIG);
  });
});
