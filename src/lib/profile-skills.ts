export function parseProfileSkills(value: string): string[] {
  return value.split(/\r?\n|[,;|]/).map((item) => item.trim()).filter(Boolean);
}

export function serializeProfileSkills(skills: string[]): string {
  return skills.map((skill) => skill.trim()).filter(Boolean).join('\n');
}

export function updateProfileSkill(skills: string[], index: number, value: string): string[] {
  if (index < 0 || index >= skills.length) return skills;
  return skills.map((skill, currentIndex) => currentIndex === index ? value : skill);
}

export function addProfileSkill(skills: string[], value: string): string[] {
  const normalized = value.trim().normalize('NFKC').toLocaleLowerCase();
  if (!normalized || skills.some((skill) =>
    skill.trim().normalize('NFKC').toLocaleLowerCase() === normalized
  )) return skills;
  return [...skills, value.trim()];
}
