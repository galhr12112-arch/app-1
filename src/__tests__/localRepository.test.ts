import AsyncStorage from '@react-native-async-storage/async-storage';

import { LOCAL_PROJECTS_KEY, LocalProjectRepository } from '@/features/projects/localRepository';

jest.mock('@react-native-async-storage/async-storage', () =>
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

let mockUuid = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `id-${++mockUuid}` }));

const mockSaved: string[] = [];
const mockDeleted: string[] = [];
jest.mock('@/features/projects/media/localImageStore', () => ({
  saveProjectImage: jest.fn(async (id: string) => {
    mockSaved.push(id);
    return `projects/${id}/source.jpg`;
  }),
  resolveImageUri: (path: string | null) => (path ? `file:///docs/${path}` : null),
  deleteProjectMedia: jest.fn(async (id: string) => {
    mockDeleted.push(id);
  }),
  deleteAllMedia: jest.fn(async () => undefined),
}));

const image = { uri: 'file:///tmp/pick.jpg', mimeType: 'image/jpeg', width: 100, height: 100 };

beforeEach(async () => {
  await AsyncStorage.clear();
  mockSaved.length = 0;
  mockDeleted.length = 0;
});

describe('LocalProjectRepository', () => {
  it('creates, persists and lists projects newest first', async () => {
    const repo = new LocalProjectRepository();
    const a = await repo.create({ name: 'First' });
    const b = await repo.create({ name: 'Second', image });
    expect(a.status).toBe('draft');
    expect(a.sourceImageUri).toBeNull();
    expect(b.status).toBe('photo_added');
    expect(b.sourceImageUri).toBe(`file:///docs/projects/${b.id}/source.jpg`);

    // A fresh instance reads the same persisted data.
    const list = await new LocalProjectRepository().list();
    expect(list.map((p) => p.name)).toEqual(['Second', 'First']);
    const raw = JSON.parse((await AsyncStorage.getItem(LOCAL_PROJECTS_KEY)) ?? '[]');
    expect(raw[0]).not.toHaveProperty('sourceImageUri'); // only the relative path is stored
  });

  it('renames and bumps updatedAt', async () => {
    const repo = new LocalProjectRepository();
    const p = await repo.create({ name: 'Old' });
    await new Promise((r) => setTimeout(r, 5));
    const renamed = await repo.rename(p.id, 'New');
    expect(renamed.name).toBe('New');
    expect(renamed.updatedAt > p.updatedAt).toBe(true);
    expect(renamed.createdAt).toBe(p.createdAt);
  });

  it('adds a photo to an existing project', async () => {
    const repo = new LocalProjectRepository();
    const p = await repo.create({ name: 'Bottle' });
    const updated = await repo.setSourceImage(p.id, image);
    expect(updated.status).toBe('photo_added');
    expect(mockSaved).toEqual([p.id]);
  });

  it('deletes a project and its media', async () => {
    const repo = new LocalProjectRepository();
    const p = await repo.create({ name: 'Gone' });
    const keep = await repo.create({ name: 'Kept' });
    await repo.remove(p.id);
    expect((await repo.list()).map((x) => x.id)).toEqual([keep.id]);
    expect(mockDeleted).toEqual([p.id]);
  });

  it('serialises concurrent writes without losing data', async () => {
    const repo = new LocalProjectRepository();
    await Promise.all(Array.from({ length: 10 }, (_, i) => repo.create({ name: `P${i}` })));
    expect(await repo.list()).toHaveLength(10);
  });

  it('throws a clear error for a missing project', async () => {
    await expect(new LocalProjectRepository().rename('nope', 'x')).rejects.toThrow('no longer exists');
  });

  it('recovers from corrupted storage', async () => {
    await AsyncStorage.setItem(LOCAL_PROJECTS_KEY, '{not json');
    expect(await new LocalProjectRepository().list()).toEqual([]);
  });

  it('removeAll clears everything', async () => {
    const repo = new LocalProjectRepository();
    await repo.create({ name: 'A' });
    await repo.create({ name: 'B' });
    await repo.removeAll();
    expect(await repo.list()).toEqual([]);
  });

  it('saves a scene document with the project', async () => {
    const repo = new LocalProjectRepository();
    const p = await repo.create({ name: 'Scene' });
    expect(p.scene).toBeNull();
    const scene = { version: 1, material: { preset: 'metal' } };
    const saved = await repo.saveScene(p.id, scene);
    expect(saved.scene).toEqual(scene);
    const reloaded = (await new LocalProjectRepository().list()).find((x) => x.id === p.id);
    expect(reloaded?.scene).toEqual(scene);
    await expect(repo.saveScene('missing', scene)).rejects.toThrow();
  });
});
