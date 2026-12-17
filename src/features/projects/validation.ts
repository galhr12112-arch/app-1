import type { Project } from './types';

export const PROJECT_NAME_MAX = 60;

export type NameValidation = { ok: true; value: string } | { ok: false; error: string };

/** Trims, collapses whitespace and enforces length limits for project names. */
export function validateProjectName(raw: string): NameValidation {
  const value = raw.replace(/\s+/g, ' ').trim();
  if (value.length === 0) return { ok: false, error: 'Give your project a name.' };
  if (value.length > PROJECT_NAME_MAX) {
    return { ok: false, error: `Keep it under ${PROJECT_NAME_MAX} characters.` };
  }
  return { ok: true, value };
}

/** Suggests "Untitled project", "Untitled project 2", … avoiding names already in use. */
export function suggestProjectName(existing: Pick<Project, 'name'>[]): string {
  const base = 'Untitled project';
  const names = new Set(existing.map((p) => p.name.toLowerCase()));
  if (!names.has(base.toLowerCase())) return base;
  let n = 2;
  while (names.has(`${base} ${n}`.toLowerCase())) n += 1;
  return `${base} ${n}`;
}

export type ProjectSort = 'recent' | 'name' | 'created';

export function sortProjects(projects: Project[], sort: ProjectSort): Project[] {
  const copy = [...projects];
  switch (sort) {
    case 'name':
      return copy.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    case 'created':
      return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    case 'recent':
    default:
      return copy.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
}

export function filterProjects(projects: Project[], query: string): Project[] {
  const q = query.trim().toLowerCase();
  if (!q) return projects;
  return projects.filter((p) => p.name.toLowerCase().includes(q));
}

export function extensionForMime(mime: string): string {
  switch (mime) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/heic':
    case 'image/heif':
      return 'heic';
    default:
      return 'jpg';
  }
}
