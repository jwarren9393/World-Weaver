import { describe, expect, it } from 'vitest';
import {
  buildMapBreadcrumbs,
  computeFitViewport,
  computePathDistance,
  formatDistance,
  isLayerVisible,
  isRangeVisibleInEra,
  parseStrokePoints,
  serializeStrokePoints,
  simplifyStrokePoints,
  strokePointsToSvgPath,
  wouldCreateMapCycle,
  zoomViewportAroundPoint,
} from '../src/modules/atlas/geometry';

describe('atlas geometry & helpers', () => {
  it('parses and serializes stroke points with clamping and pressure', () => {
    const serialized = serializeStrokePoints([
      { x: -0.2, y: 0.5, p: 0.7512 },
      { x: 1.4, y: 0.25 },
    ]);
    expect(serialized).toBe('[[0,0.5,0.751],[1,0.25]]');

    const fromTuples = parseStrokePoints(serialized);
    expect(fromTuples).toEqual([
      { x: 0, y: 0.5, p: 0.751 },
      { x: 1, y: 0.25 },
    ]);

    const fromObjects = parseStrokePoints(
      JSON.stringify([{ x: 0.3, y: 0.6, p: 1.2 }, { x: 'bad', y: 0.5 }]),
    );
    expect(fromObjects).toEqual([{ x: 0.3, y: 0.6, p: 1 }]);

    expect(parseStrokePoints('not json')).toEqual([]);
  });

  it('simplifies dense collinear points while preserving endpoints', () => {
    const dense = [
      { x: 0, y: 0 },
      { x: 0.25, y: 0.0002 },
      { x: 0.5, y: -0.0001 },
      { x: 0.75, y: 0.0001 },
      { x: 1, y: 0 },
    ];
    const simplified = simplifyStrokePoints(dense, 0.002);
    expect(simplified).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
  });

  it('generates SVG paths for smooth freehand, polyline, and closed polygon', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 0 },
    ];
    const smooth = strokePointsToSvgPath(pts, 100, 100, { smooth: true });
    expect(smooth).toContain('M 0 0 Q 50 50 75 25 L 100 0');

    const linear = strokePointsToSvgPath(pts, 100, 100, { closed: true });
    expect(linear).toBe('M 0 0 L 50 50 L 100 0 Z');
  });

  it('computes aspect-ratio-correct path distance and formats units', () => {
    // 2000x1000 map, full width = 200 km -> full height = 100 km
    const horizontal = computePathDistance(
      [
        { x: 0, y: 0.5 },
        { x: 0.5, y: 0.5 },
      ],
      2000,
      1000,
      200,
    );
    expect(horizontal).toBeCloseTo(100, 5);

    const vertical = computePathDistance(
      [
        { x: 0.5, y: 0 },
        { x: 0.5, y: 1 },
      ],
      2000,
      1000,
      200,
    );
    expect(vertical).toBeCloseTo(100, 5);

    expect(formatDistance(142.4, 'km')).toBe('142 km');
    expect(formatDistance(12.5, 'mi')).toBe('12.5 mi');
    expect(formatDistance(3.25, 'leagues')).toBe('3.25 leagues');
  });

  it('builds breadcrumbs and guards against parent map cycles', () => {
    const maps = [
      { id: 'world', parentMapId: null, title: 'World' },
      { id: 'region', parentMapId: 'world', title: 'Region' },
      { id: 'city', parentMapId: 'region', title: 'City' },
    ];

    expect(buildMapBreadcrumbs(maps, 'city').map((m) => m.id)).toEqual([
      'world',
      'region',
      'city',
    ]);
    expect(wouldCreateMapCycle(maps, 'world', 'city')).toBe(true);
    expect(wouldCreateMapCycle(maps, 'world', 'world')).toBe(true);
    expect(wouldCreateMapCycle(maps, 'city', 'world')).toBe(false);
  });

  it('evaluates era range overlap and layer visibility', () => {
    const era = { startOrder: 100, endOrder: 200 };
    expect(isRangeVisibleInEra(null, null, era)).toBe(true);
    expect(isRangeVisibleInEra(50, 100, era)).toBe(true);
    expect(isRangeVisibleInEra(201, 300, era)).toBe(false);
    expect(isRangeVisibleInEra(150, null, { startOrder: 200, endOrder: null })).toBe(true);

    const layer = { id: 'l1', visibleDefault: true, eraFilterId: 'e1' };
    expect(isLayerVisible(layer, {}, null)).toBe(true);
    expect(isLayerVisible(layer, {}, 'e1')).toBe(true);
    expect(isLayerVisible(layer, {}, 'e2')).toBe(false);
    expect(isLayerVisible(layer, { l1: false }, 'e1')).toBe(false);
  });

  it('computes fit viewport and preserves anchor point on zoom', () => {
    const fit = computeFitViewport(1000, 600, 1600, 1000, 20);
    expect(fit.scale).toBeCloseTo(0.56, 2);

    const initial = { x: 100, y: 50, scale: 1 };
    const anchorX = 400;
    const anchorY = 300;
    const worldXBefore = (anchorX - initial.x) / initial.scale;
    const worldYBefore = (anchorY - initial.y) / initial.scale;

    const zoomed = zoomViewportAroundPoint(initial, 1.5, anchorX, anchorY);
    const worldXAfter = (anchorX - zoomed.x) / zoomed.scale;
    const worldYAfter = (anchorY - zoomed.y) / zoomed.scale;

    expect(worldXAfter).toBeCloseTo(worldXBefore, 6);
    expect(worldYAfter).toBeCloseTo(worldYBefore, 6);
  });
});
