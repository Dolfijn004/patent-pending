import { describe, expect, it } from 'vitest';
import { PITCH_BRIEFS, SKETCH_BRIEFS, pickPlan } from './briefs';

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

describe('brief bank', () => {
  it('has eight sketch and eight pitch briefs with unique ids', () => {
    expect(SKETCH_BRIEFS).toHaveLength(8);
    expect(PITCH_BRIEFS).toHaveLength(8);
    const ids = [...SKETCH_BRIEFS, ...PITCH_BRIEFS].map((brief) => brief.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const brief of [...SKETCH_BRIEFS, ...PITCH_BRIEFS]) {
      expect(brief.title.length).toBeGreaterThan(3);
      expect(brief.prompt.length).toBeGreaterThan(20);
    }
    expect(SKETCH_BRIEFS.every((brief) => brief.kind === 'sketch')).toBe(true);
    expect(PITCH_BRIEFS.every((brief) => brief.kind === 'pitch')).toBe(true);
  });

  it('picks four rounds alternating Sketch, Pitch, Sketch, Pitch without repeats', () => {
    const plan = pickPlan(seeded(42));
    expect(plan).toHaveLength(4);
    expect(plan.map((brief) => brief.kind)).toEqual(['sketch', 'pitch', 'sketch', 'pitch']);
    expect(new Set(plan.map((brief) => brief.id)).size).toBe(4);
    const again = pickPlan(seeded(42));
    expect(again.map((brief) => brief.id)).toEqual(plan.map((brief) => brief.id));
  });

  it('produces different plans for different random seeds', () => {
    const a = pickPlan(seeded(1)).map((brief) => brief.id);
    const b = pickPlan(seeded(999)).map((brief) => brief.id);
    expect(a.join(',')).not.toBe(b.join(','));
  });
});
