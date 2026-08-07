import { describe, it, expect } from 'vitest';
import { projectFootprintOutline, projectPoint } from './project';

const OBSERVER = { lat: 41.87, lon: -87.63 };

describe('projectPoint', () => {
  it('maps a due-east target near the horizontal center when heading east', () => {
    const pt = projectPoint(
      { lat: 41.87, lon: -87.62 },
      100,
      {
        observer: OBSERVER,
        headingDeg: 90,
        pitchDeg: 0,
        fovDeg: 60,
        viewportWidth: 400,
        viewportHeight: 800,
      },
    );
    expect(pt.x).toBeGreaterThan(180);
    expect(pt.x).toBeLessThan(220);
  });

  it('places the roof above the ground for a tall building', () => {
    const target = { lat: 41.875, lon: -87.63 };
    const inputs = {
      observer: OBSERVER,
      headingDeg: 0,
      pitchDeg: 0,
      fovDeg: 60,
      viewportWidth: 400,
      viewportHeight: 800,
    };
    const ground = projectPoint(target, 0, inputs);
    const roof = projectPoint(target, 300, inputs);
    expect(roof.y).toBeLessThan(ground.y);
  });
});

describe('projectFootprintOutline', () => {
  it('returns matching bottom/top rings for a rectangular footprint', () => {
    // Small rectangle due north of the observer.
    const footprint: [number, number][] = [
      [41.874, -87.6302],
      [41.874, -87.6298],
      [41.8744, -87.6298],
      [41.8744, -87.6302],
    ];
    const outline = projectFootprintOutline(footprint, 200, {
      observer: OBSERVER,
      headingDeg: 0,
      pitchDeg: 0,
      fovDeg: 60,
      viewportWidth: 400,
      viewportHeight: 800,
    });
    expect(outline).toBeDefined();
    expect(outline!.bottom).toHaveLength(4);
    expect(outline!.top).toHaveLength(4);
    // Roof should sit above (smaller y) the ground ring on average.
    const avgBottomY = outline!.bottom.reduce((s, p) => s + p.y, 0) / 4;
    const avgTopY = outline!.top.reduce((s, p) => s + p.y, 0) / 4;
    expect(avgTopY).toBeLessThan(avgBottomY);
  });

  it('returns undefined for a degenerate ring', () => {
    const outline = projectFootprintOutline(
      [
        [41.87, -87.63],
        [41.87, -87.63],
      ],
      100,
      {
        observer: OBSERVER,
        headingDeg: 0,
        pitchDeg: 0,
        fovDeg: 60,
        viewportWidth: 400,
        viewportHeight: 800,
      },
    );
    expect(outline).toBeUndefined();
  });
});
