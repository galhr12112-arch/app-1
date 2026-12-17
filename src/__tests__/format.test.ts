import { formatRelative, statusLabel } from '@/lib/format';

describe('formatRelative', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  it.each([
    ['2026-12-17T11:59:40Z', 'Just now'],
    ['2026-12-17T11:55:00Z', '5m ago'],
    ['2026-12-17T09:00:00Z', '3h ago'],
    ['2026-12-16T10:00:00Z', 'Yesterday'],
    ['2026-12-13T12:00:00Z', '4d ago'],
  ])('%s → %s', (iso, expected) => {
    expect(formatRelative(iso, now)).toBe(expected);
  });
  it('never reports future timestamps as negative', () => {
    expect(formatRelative('2026-12-17T12:05:00Z', now)).toBe('Just now');
  });
});

it('labels statuses', () => {
  expect(statusLabel('draft')).toBe('Needs photo');
  expect(statusLabel('photo_added')).toBe('Photo ready');
});
