import {
  extensionForMime,
  filterProjects,
  sortProjects,
  suggestProjectName,
  validateProjectName,
} from '@/features/projects/validation';
import type { Project } from '@/features/projects/types';

const p = (name: string, createdAt: string, updatedAt: string): Project => ({
  id: name,
  name,
  status: 'draft',
  sourceImagePath: null,
  sourceImageUri: null,
  scene: null,
  assets: { models: [], videos: [] },
  createdAt,
  updatedAt,
});

describe('validateProjectName', () => {
  it('trims and collapses whitespace', () => {
    expect(validateProjectName('  Aurora   Headphones ')).toEqual({ ok: true, value: 'Aurora Headphones' });
  });
  it('rejects empty names', () => {
    expect(validateProjectName('   ').ok).toBe(false);
  });
  it('rejects names over the limit', () => {
    expect(validateProjectName('x'.repeat(61)).ok).toBe(false);
    expect(validateProjectName('x'.repeat(60)).ok).toBe(true);
  });
});

describe('suggestProjectName', () => {
  it('avoids existing names case-insensitively', () => {
    expect(suggestProjectName([])).toBe('Untitled project');
    expect(suggestProjectName([{ name: 'untitled PROJECT' }, { name: 'Untitled project 2' }])).toBe('Untitled project 3');
  });
});

describe('sorting and filtering', () => {
  const items = [
    p('beta', '2026-01-02T00:00:00Z', '2026-03-01T00:00:00Z'),
    p('Alpha', '2026-01-03T00:00:00Z', '2026-02-01T00:00:00Z'),
    p('gamma', '2026-01-01T00:00:00Z', '2026-04-01T00:00:00Z'),
  ];
  it('sorts by recent edit, name and creation', () => {
    expect(sortProjects(items, 'recent').map((x) => x.name)).toEqual(['gamma', 'beta', 'Alpha']);
    expect(sortProjects(items, 'name').map((x) => x.name)).toEqual(['Alpha', 'beta', 'gamma']);
    expect(sortProjects(items, 'created').map((x) => x.name)).toEqual(['Alpha', 'beta', 'gamma']);
  });
  it('does not mutate the input', () => {
    const copy = [...items];
    sortProjects(items, 'name');
    expect(items).toEqual(copy);
  });
  it('filters by case-insensitive substring', () => {
    expect(filterProjects(items, 'AL').map((x) => x.name)).toEqual(['Alpha']);
    expect(filterProjects(items, '  ')).toHaveLength(3);
  });
});

it('maps mime types to file extensions', () => {
  expect(extensionForMime('image/png')).toBe('png');
  expect(extensionForMime('image/heic')).toBe('heic');
  expect(extensionForMime('image/jpeg')).toBe('jpg');
  expect(extensionForMime('application/octet-stream')).toBe('jpg');
});

describe('public Supabase key guard', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isPublicSupabaseKey } = require('@/lib/config') as typeof import('@/lib/config');
  const jwt = (payload: object) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
  it('accepts anon and publishable keys', () => {
    expect(isPublicSupabaseKey(jwt({ role: 'anon', iss: 'supabase' }))).toBe(true);
    expect(isPublicSupabaseKey('sb_publishable_abcdefghijklmnopqrstuvwxyz')).toBe(true);
  });
  it('rejects service-role and secret keys', () => {
    expect(isPublicSupabaseKey(jwt({ role: 'service_role', iss: 'supabase' }))).toBe(false);
    expect(isPublicSupabaseKey('sb_secret_abcdefghijklmnopqrstuvwxyz')).toBe(false);
    expect(isPublicSupabaseKey('')).toBe(false);
  });
});
