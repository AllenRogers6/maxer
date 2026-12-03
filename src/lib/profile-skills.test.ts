import { describe, expect, it } from 'vitest';
import { addProfileSkill, parseProfileSkills, serializeProfileSkills, updateProfileSkill } from './profile-skills.js';

describe('structured profile skills', () => {
  it('parses common separators without hiding duplicate source entries', () => {
    expect(parseProfileSkills('TypeScript\nReact, Node.js; typescript | Git')).toEqual([
      'TypeScript', 'React', 'Node.js', 'typescript', 'Git'
    ]);
  });

  it('round-trips a list using the existing newline profile format', () => {
    const source = 'Customer service\nMicrosoft Excel\nScheduling';
    expect(serializeProfileSkills(parseProfileSkills(source))).toBe(source);
  });

  it('adds and edits skills without mutating the original list', () => {
    const original = ['Customer service', 'Microsoft Excel'];
    const added = addProfileSkill(original, 'Scheduling');
    const edited = updateProfileSkill(added, 0, 'Customer support');

    expect(original).toEqual(['Customer service', 'Microsoft Excel']);
    expect(added).toEqual(['Customer service', 'Microsoft Excel', 'Scheduling']);
    expect(edited[0]).toBe('Customer support');
  });

  it('rejects blank and duplicate additions', () => {
    const skills = ['TypeScript'];
    expect(addProfileSkill(skills, '  ')).toBe(skills);
    expect(addProfileSkill(skills, 'typescript')).toBe(skills);
    expect(addProfileSkill(Array.from({ length: 85 }, (_, index) => 'Skill ' + index), 'Extra')).toHaveLength(86);
  });
});
