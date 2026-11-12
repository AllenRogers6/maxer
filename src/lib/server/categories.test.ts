import { describe, expect, it } from 'vitest';
import { getCategorySlugsForText } from './categories.js';

describe('expanded built-in job taxonomy', () => {
  it('classifies specialized AI security roles', () => {
    const categories = getCategorySlugsForText('Staff Engineer, Enterprise Security. Build secure reference architectures for the AI ecosystem, agentic AI identity, and identity and access control.');
    expect(categories).toContain('cybersecurity');
    expect(categories).toContain('security-specialties');
  });

  it('classifies specialist roles across non-office occupations', () => {
    expect(getCategorySlugsForText('Aircraft Maintenance Technician')).toContain('transportation-aviation');
    expect(getCategorySlugsForText('Solar Installation Technician')).toContain('environment-energy');
    expect(getCategorySlugsForText('Technical Writer')).toContain('writing-translation');
    expect(getCategorySlugsForText('Paralegal')).toContain('legal-compliance');
  });
});
