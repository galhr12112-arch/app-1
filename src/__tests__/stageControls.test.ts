import { TurntableMotion } from '@/components/stage/stageControls';

describe('TurntableMotion', () => {
  it('auto-rotates when idle', () => {
    const m = new TurntableMotion();
    expect(m.step(0.016, true)).toBeGreaterThan(0);
    expect(m.step(0.016, false)).toBe(0);
  });
  it('follows drag velocity, pauses auto-rotate while dragging, then decays', () => {
    const m = new TurntableMotion();
    m.beginDrag(0, 0);
    m.drag(100, 100); // 1000 px/s
    const during = m.step(0.016, true);
    expect(during).toBeGreaterThan(0);
    m.endDrag();
    const first = m.step(0.05, false);
    let later = first;
    for (let i = 0; i < 100; i++) later = m.step(0.05, false);
    expect(Math.abs(later)).toBeLessThan(Math.abs(first) * 0.01);
  });
  it('clamps extreme flings', () => {
    const m = new TurntableMotion();
    m.beginDrag(0, 0);
    m.drag(100000, 16);
    expect(m.step(0.05, false)).toBeLessThanOrEqual(14 * 0.05);
  });
});
