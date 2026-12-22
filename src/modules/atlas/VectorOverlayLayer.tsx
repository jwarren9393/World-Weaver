import React, { useMemo, useState } from 'react';
import type { EntityRecord } from '../entities';
import { formatEntitySummary } from './atlasMetadata';
import {
  getDefaultRegionColor,
  isVectorTierVisible,
  type MapVectorData,
  type VectorLayerVisibility,
  type VectorNode,
  type VectorPoint,
  type VectorRegion,
  type VectorStyleHint,
} from './vectorData';

export interface SelectedVectorTarget {
  kind: 'node' | 'region' | 'feature';
  id: string;
}

export interface VectorOverlayLayerProps {
  vectorData: MapVectorData;
  visibility: VectorLayerVisibility;
  zoomScale: number;
  fitScale?: number;
  showAllZoomTiers: boolean;
  mapWidth: number;
  mapHeight: number;
  interactive: boolean;
  entitiesById?: ReadonlyMap<string, EntityRecord>;
  selectedTarget: SelectedVectorTarget | null;
  hoveredRegionId?: string | null;
  editingRegionId?: string | null;
  regionPolygonOverride?: { regionId: string; points: VectorPoint[] } | null;
  connectingFromNodeId?: string | null;
  onSelectTarget: (target: SelectedVectorTarget | null) => void;
  onStartRegionVertexDrag?: (
    regionId: string,
    vertexIndex: number,
    e: React.PointerEvent<SVGCircleElement>,
  ) => void;
}

function pointsToSvgPath(
  points: readonly VectorPoint[],
  mapWidth: number,
  mapHeight: number,
  closed = false,
): string {
  if (points.length < 2) return '';
  const first = points[0];
  if (!first) return '';
  let d = `M ${(first[0] * mapWidth).toFixed(1)} ${(first[1] * mapHeight).toFixed(1)}`;
  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;
    d += ` L ${(pt[0] * mapWidth).toFixed(1)} ${(pt[1] * mapHeight).toFixed(1)}`;
  }
  if (closed) d += ' Z';
  return d;
}

function pointsToSmoothSvgPath(
  points: readonly VectorPoint[],
  mapWidth: number,
  mapHeight: number,
): string {
  if (points.length < 2) return '';
  if (points.length === 2) {
    return pointsToSvgPath(points, mapWidth, mapHeight, false);
  }
  const p0 = points[0]!;
  let d = `M ${(p0[0] * mapWidth).toFixed(1)} ${(p0[1] * mapHeight).toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const curr = points[i]!;
    const next = points[i + 1]!;
    const cx = curr[0] * mapWidth;
    const cy = curr[1] * mapHeight;
    const mx = ((curr[0] + next[0]) * 0.5) * mapWidth;
    const my = ((curr[1] + next[1]) * 0.5) * mapHeight;
    d += ` Q ${cx.toFixed(1)} ${cy.toFixed(1)}, ${mx.toFixed(1)} ${my.toFixed(1)}`;
  }
  const last = points[points.length - 1]!;
  d += ` L ${(last[0] * mapWidth).toFixed(1)} ${(last[1] * mapHeight).toFixed(1)}`;
  return d;
}

/**
 * Orient polyline points left-to-right so SVG `<textPath>` labels never render upside-down.
 */
function orientPointsLeftToRight(points: readonly VectorPoint[]): readonly VectorPoint[] {
  if (points.length < 2) return points;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  if (last[0] < first[0]) {
    return [...points].reverse();
  }
  return points;
}

function polylineLengthPx(
  points: readonly VectorPoint[],
  mapWidth: number,
  mapHeight: number,
): number {
  let len = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    len += Math.hypot((b[0] - a[0]) * mapWidth, (b[1] - a[1]) * mapHeight);
  }
  return len;
}

interface CityVectorPalette {
  streetCasing: string;
  streetFill: string;
  arterialCasing: string;
  arterialFill: string;
  highwayCasing: string;
  highwayFill: string;
  bridgeDeck: string;
  bridgeRoadFill: string;
  bridgeAbutment: string;
  labelFill: string;
  labelHalo: string;
  districtFill: string;
}

function getCityVectorPalette(styleHint?: VectorStyleHint): CityVectorPalette {
  switch (styleHint) {
    case 'dark-metro':
      return {
        streetCasing: 'rgba(18, 21, 27, 0.18)',
        streetFill: 'rgba(64, 74, 94, 0.16)',
        arterialCasing: 'rgba(21, 26, 36, 0.24)',
        arterialFill: 'rgba(139, 154, 178, 0.22)',
        highwayCasing: '#291e0f',
        highwayFill: '#e0a243',
        bridgeDeck: '#d6dce6',
        bridgeRoadFill: '#edf1f7',
        bridgeAbutment: 'rgba(148, 163, 184, 0.45)',
        labelFill: '#e2e8f0',
        labelHalo: '#0f172a',
        districtFill: '#cbd5e1',
      };
    case 'blueprint-urban':
      return {
        streetCasing: 'rgba(7, 18, 33, 0.20)',
        streetFill: 'rgba(56, 189, 248, 0.16)',
        arterialCasing: 'rgba(10, 29, 51, 0.26)',
        arterialFill: 'rgba(125, 211, 252, 0.24)',
        highwayCasing: '#0c2740',
        highwayFill: '#38bdf8',
        bridgeDeck: '#e0f2fe',
        bridgeRoadFill: '#f0f9ff',
        bridgeAbutment: 'rgba(125, 211, 252, 0.50)',
        labelFill: '#e0f2fe',
        labelHalo: '#08182b',
        districtFill: '#bae6fd',
      };
    case 'clean-roadmap':
    default:
      return {
        streetCasing: 'rgba(185, 174, 155, 0.20)',
        streetFill: 'rgba(255, 255, 255, 0.16)',
        arterialCasing: 'rgba(165, 154, 136, 0.26)',
        arterialFill: 'rgba(255, 253, 247, 0.20)',
        highwayCasing: '#b6893b',
        highwayFill: '#f4c668',
        bridgeDeck: '#f5f2ec',
        bridgeRoadFill: '#ffffff',
        bridgeAbutment: 'rgba(130, 124, 114, 0.42)',
        labelFill: '#3c2e22',
        labelHalo: '#f8f3e8',
        districtFill: '#3c291b',
      };
  }
}

function formatNodeKindLabel(kind: VectorNode['kind']): string {
  switch (kind) {
    case 'capital':
      return 'Capital';
    case 'city':
      return 'City';
    case 'port':
      return 'Port';
    case 'town':
      return 'Town';
    case 'village':
      return 'Village';
    case 'peak':
      return 'Peak';
    case 'ruin':
      return 'Ruins';
    case 'station':
      return 'Transit Station';
    case 'hospital':
      return 'Hospital';
    case 'dock':
      return 'Docks / Wharf';
    case 'plaza':
      return 'Plaza';
    case 'civic':
      return 'Civic Hub';
    case 'landmark':
      return 'Landmark';
  }
}

function formatRegionKindLabel(kind: VectorRegion['kind']): string {
  switch (kind) {
    case 'realm':
      return 'Realm';
    case 'province':
      return 'Province';
    case 'sea':
      return 'Sea';
    case 'range':
      return 'Mountain Range';
    case 'woods':
      return 'Woodland';
    case 'valley':
      return 'Valley';
    case 'district':
      return 'District';
  }
}

function renderNodeGlyph(node: VectorNode, isSelected: boolean): React.JSX.Element {
  const stroke = isSelected ? 'var(--ww-accent)' : '#2b1e16';
  const accentFill = isSelected ? 'var(--ww-accent)' : '#8c3b2b';

  switch (node.kind) {
    case 'capital':
      return (
        <g>
          <circle cx={0} cy={0} r={6.2} fill="#fff9ef" stroke={stroke} strokeWidth={1.6} />
          <circle cx={0} cy={0} r={3.1} fill={accentFill} />
        </g>
      );
    case 'city':
      return (
        <g>
          <circle cx={0} cy={0} r={4.8} fill="#fff9ef" stroke={stroke} strokeWidth={1.5} />
          <circle cx={0} cy={0} r={1.8} fill={stroke} />
        </g>
      );
    case 'port':
      return (
        <g>
          <rect
            x={-4.2}
            y={-4.2}
            width={8.4}
            height={8.4}
            rx={1.5}
            transform="rotate(45)"
            fill="#e6f2f6"
            stroke={isSelected ? 'var(--ww-accent)' : '#214e6b'}
            strokeWidth={1.5}
          />
          <circle cx={0} cy={0} r={1.6} fill={isSelected ? 'var(--ww-accent)' : '#214e6b'} />
        </g>
      );
    case 'town':
      return <circle cx={0} cy={0} r={3.4} fill="#fff9ef" stroke={stroke} strokeWidth={1.4} />;
    case 'village':
      return <circle cx={0} cy={0} r={2.4} fill="#f4ebd8" stroke={stroke} strokeWidth={1.2} />;
    case 'ruin':
      return (
        <rect
          x={-3.2}
          y={-3.2}
          width={6.4}
          height={6.4}
          fill="none"
          stroke={isSelected ? 'var(--ww-accent)' : '#5c4b3c'}
          strokeWidth={1.4}
          strokeDasharray="2 1.2"
        />
      );
    case 'peak':
      return (
        <polygon
          points="0,-5.2 5.2,3.8 -5.2,3.8"
          fill="#f2ebe0"
          stroke={isSelected ? 'var(--ww-accent)' : '#4a3829'}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      );
    case 'station':
      return (
        <g>
          <rect
            x={-4.4}
            y={-4.4}
            width={8.8}
            height={8.8}
            rx={2}
            fill="#e0f2fe"
            stroke={isSelected ? 'var(--ww-accent)' : '#0369a1'}
            strokeWidth={1.5}
          />
          <circle cx={0} cy={0} r={1.8} fill={isSelected ? 'var(--ww-accent)' : '#0369a1'} />
        </g>
      );
    case 'hospital':
      return (
        <g>
          <circle cx={0} cy={0} r={4.8} fill="#fef2f2" stroke={isSelected ? 'var(--ww-accent)' : '#b91c1c'} strokeWidth={1.4} />
          <path d="M -2.3 0 H 2.3 M 0 -2.3 V 2.3" stroke={isSelected ? 'var(--ww-accent)' : '#b91c1c'} strokeWidth={1.5} strokeLinecap="round" />
        </g>
      );
    case 'dock':
      return (
        <g>
          <rect
            x={-4}
            y={-4}
            width={8}
            height={8}
            rx={1.5}
            transform="rotate(45)"
            fill="#e0f2fe"
            stroke={isSelected ? 'var(--ww-accent)' : '#1e5a7d'}
            strokeWidth={1.4}
          />
          <circle cx={0} cy={0} r={1.5} fill={isSelected ? 'var(--ww-accent)' : '#1e5a7d'} />
        </g>
      );
    case 'plaza':
      return (
        <g>
          <circle cx={0} cy={0} r={4.4} fill="#ecfdf5" stroke={isSelected ? 'var(--ww-accent)' : '#2f7d55'} strokeWidth={1.4} />
          <circle cx={0} cy={0} r={1.6} fill={isSelected ? 'var(--ww-accent)' : '#2f7d55'} />
        </g>
      );
    case 'civic':
      return (
        <g>
          <rect x={-4.6} y={-4.6} width={9.2} height={9.2} rx={1.6} fill="#fef9c3" stroke={isSelected ? 'var(--ww-accent)' : '#854d0e'} strokeWidth={1.5} />
          <circle cx={0} cy={0} r={1.8} fill={isSelected ? 'var(--ww-accent)' : '#854d0e'} />
        </g>
      );
    case 'landmark':
      return (
        <polygon
          points="0,-5.4 4.8,0 0,5.4 -4.8,0"
          fill="#fdf2f8"
          stroke={isSelected ? 'var(--ww-accent)' : '#9d174d'}
          strokeWidth={1.4}
          strokeLinejoin="round"
        />
      );
  }
}

export const VectorOverlayLayer = React.memo(function VectorOverlayLayer({
  vectorData,
  visibility,
  zoomScale,
  fitScale = 1,
  showAllZoomTiers,
  mapWidth,
  mapHeight,
  interactive,
  entitiesById,
  selectedTarget,
  hoveredRegionId = null,
  editingRegionId = null,
  regionPolygonOverride = null,
  connectingFromNodeId = null,
  onSelectTarget,
  onStartRegionVertexDrag,
}: VectorOverlayLayerProps): React.JSX.Element | null {
  const [hovered, setHovered] = useState<{
    kind: 'node' | 'region' | 'feature';
    id: string;
    xPx: number;
    yPx: number;
  } | null>(null);

  const regionsById = useMemo(() => {
    const map = new Map<string, VectorRegion>();
    for (const r of vectorData.regions) {
      map.set(r.id, r);
    }
    return map;
  }, [vectorData.regions]);

  const hoveredInfo = useMemo(() => {
    if (!hovered || !interactive) return null;
    if (selectedTarget && selectedTarget.kind === hovered.kind && selectedTarget.id === hovered.id) {
      return null;
    }
    if (hovered.kind === 'node') {
      const node = vectorData.nodes.find((n) => n.id === hovered.id);
      if (!node) return null;
      const region = node.regionId ? regionsById.get(node.regionId) ?? null : null;
      const entity = node.entityId ? entitiesById?.get(node.entityId) ?? null : null;
      return {
        name: node.name,
        subtitle: region
          ? `${formatNodeKindLabel(node.kind)} · ${region.name}`
          : formatNodeKindLabel(node.kind),
        summary: formatEntitySummary(entity) || node.summary || '',
        status: entity?.status ?? null,
        isWikiLinked: Boolean(node.entityId),
        xPx: hovered.xPx,
        yPx: hovered.yPx,
      };
    }
    if (hovered.kind === 'feature') {
      const feat = vectorData.features.find((f) => f.id === hovered.id);
      if (!feat) return null;
      return {
        name: feat.name,
        subtitle: 'Vector Road · Click to select',
        summary: '',
        status: null,
        isWikiLinked: false,
        xPx: hovered.xPx,
        yPx: hovered.yPx,
      };
    }
    const region = regionsById.get(hovered.id);
    if (!region) return null;
    const entity = region.entityId ? entitiesById?.get(region.entityId) ?? null : null;
    return {
      name: region.name,
      subtitle: formatRegionKindLabel(region.kind),
      summary: formatEntitySummary(entity) || region.summary || '',
      status: entity?.status ?? null,
      isWikiLinked: Boolean(region.entityId),
      xPx: hovered.xPx,
      yPx: hovered.yPx,
    };
  }, [hovered, interactive, selectedTarget, vectorData.nodes, vectorData.features, regionsById, entitiesById]);

  if (!visibility.enabled) return null;

  const invScaleStroke = Math.max(0.25, Math.min(2.2, 1 / Math.max(0.25, zoomScale)));
  const isCity = vectorData.generatorKind === 'city';
  const cityPalette = getCityVectorPalette(vectorData.styleHint);

  return (
    <div className="pointer-events-none absolute inset-0">
      <svg
        viewBox={`0 0 ${mapWidth} ${mapHeight}`}
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      >
        {/* Reusable curved paths for SVG textPath river & street labels */}
        {visibility.labels && (
          <defs>
            {vectorData.features.map((feat) => {
              if (
                feat.kind !== 'river' &&
                feat.kind !== 'highway' &&
                feat.kind !== 'arterial' &&
                feat.kind !== 'street'
              ) {
                return null;
              }
              if (!feat.name || feat.name.startsWith('Arterial ') || feat.name.startsWith('Street ')) {
                return null;
              }
              const lenPx = polylineLengthPx(feat.points, mapWidth, mapHeight);
              const baseFont =
                feat.kind === 'river'
                  ? 11
                  : feat.kind === 'highway'
                    ? 10.5
                    : feat.kind === 'arterial'
                      ? 9.8
                      : 8.8;
              const minForText = feat.name.length * baseFont * 0.72 + 28;
              const minLen = Math.max(
                minForText,
                feat.kind === 'river'
                  ? 100
                  : feat.kind === 'highway'
                    ? 150
                    : feat.kind === 'arterial'
                      ? 130
                      : 120,
              );
              if (lenPx < minLen) return null;
              const oriented = orientPointsLeftToRight(feat.points);
              const d = pointsToSmoothSvgPath(oriented, mapWidth, mapHeight);
              if (!d) return null;
              return <path key={`tp-def-${feat.id}`} id={`ww-tp-${feat.id}`} d={d} />;
            })}
          </defs>
        )}

        {/* 1. Realm / District / User-Drawn Region Borders & Translucent Tints */}
        {visibility.borders && (
          <g>
            {vectorData.regions.map((region, idx) => {
              const effectivePolygon =
                regionPolygonOverride && regionPolygonOverride.regionId === region.id
                  ? regionPolygonOverride.points
                  : region.polygon;
              if (!effectivePolygon || effectivePolygon.length < 3) return null;
              const isSelected =
                selectedTarget?.kind === 'region' && selectedTarget.id === region.id;
              const isHoveredRegion = hoveredRegionId === region.id;
              const visible =
                isSelected || isVectorTierVisible(region.tier, zoomScale, showAllZoomTiers, fitScale);
              const d = pointsToSvgPath(effectivePolygon, mapWidth, mapHeight, true);
              if (!d) return null;
              const color = region.color ?? getDefaultRegionColor(region.id, idx);
              const fillOpacity = !visible
                ? 0
                : isSelected
                  ? 0.22
                  : isHoveredRegion
                    ? 0.17
                    : isCity
                      ? 0.085
                      : 0.11;
              const strokeOpacity = !visible
                ? 0
                : isSelected
                  ? 0.95
                  : isHoveredRegion
                    ? 0.85
                    : isCity
                      ? 0.52
                      : 0.65;
              const strokeWidthPx =
                (isSelected ? 2.6 : isHoveredRegion ? 2.1 : isCity ? 1.5 : 1.75) *
                invScaleStroke;

              return (
                <path
                  key={`border-${region.id}`}
                  d={d}
                  fill={color}
                  fillOpacity={fillOpacity}
                  stroke={isSelected ? 'var(--ww-accent)' : color}
                  strokeOpacity={strokeOpacity}
                  strokeWidth={strokeWidthPx}
                  strokeLinejoin="round"
                  strokeDasharray={
                    isSelected || editingRegionId === region.id
                      ? undefined
                      : `${7 * invScaleStroke} ${4 * invScaleStroke}`
                  }
                  style={{
                    transition: 'fill-opacity 180ms ease, stroke-opacity 180ms ease',
                  }}
                />
              );
            })}
          </g>
        )}

        {/* 2. Named Rivers, Roads, City Streets, Arterials, Highways & Bridges */}
        {visibility.waterwaysAndRoads && (
          <g>
            {/* 2a. Local streets (tier 3 — Close zoom >= 2.2x fit, subtle overlay over baked PNG) */}
            {vectorData.features.map((feat) => {
              if (feat.kind !== 'street') return null;
              const visible = isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers, fitScale);
              const d = pointsToSvgPath(feat.points, mapWidth, mapHeight, false);
              if (!d) return null;
              const w = Math.max(0.9, feat.width) * invScaleStroke;
              return (
                <g key={feat.id} style={{ opacity: visible ? 1 : 0, transition: 'opacity 200ms ease' }}>
                  <path
                    d={d}
                    fill="none"
                    stroke={cityPalette.streetCasing}
                    strokeWidth={w + 0.5 * invScaleStroke}
                    strokeLinecap="round"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={cityPalette.streetFill}
                    strokeWidth={w}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            {/* 2b. Core City Arterials (subtle overlay over baked PNG so labels & geometry stay aligned) */}
            {vectorData.features.map((feat) => {
              if (feat.kind !== 'arterial') return null;
              const visible =
                isCity || isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers, fitScale);
              const d = pointsToSvgPath(feat.points, mapWidth, mapHeight, false);
              if (!d) return null;
              const w = Math.max(1.4, feat.width) * invScaleStroke;
              return (
                <g key={feat.id} style={{ opacity: visible ? 1 : 0, transition: 'opacity 200ms ease' }}>
                  <path
                    d={d}
                    fill="none"
                    stroke={cityPalette.arterialCasing}
                    strokeWidth={w + 0.8 * invScaleStroke}
                    strokeLinecap="round"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={cityPalette.arterialFill}
                    strokeWidth={w}
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            {/* 2c. Terrain Rivers & Roads */}
            {vectorData.features.map((feat) => {
              if (feat.kind !== 'river' && feat.kind !== 'road' && feat.kind !== 'border') return null;
              const visible = isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers, fitScale);
              const d =
                feat.kind === 'river'
                  ? pointsToSmoothSvgPath(feat.points, mapWidth, mapHeight)
                  : pointsToSvgPath(feat.points, mapWidth, mapHeight, false);
              if (!d) return null;

              if (feat.kind === 'river') {
                return (
                  <path
                    key={feat.id}
                    d={d}
                    fill="none"
                    stroke="#3b7a9e"
                    strokeOpacity={visible ? 0.5 : 0}
                    strokeWidth={feat.width * invScaleStroke}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ transition: 'stroke-opacity 200ms ease' }}
                  />
                );
              }

              if (feat.kind === 'road') {
                const isSelectedRoad =
                  selectedTarget?.kind === 'feature' && selectedTarget.id === feat.id;
                const roadVisible = isSelectedRoad || visible;
                const midIdx = Math.floor(feat.points.length / 2);
                const midPt = feat.points[midIdx] ?? feat.points[0]!;
                return (
                  <g key={feat.id} style={{ opacity: roadVisible ? 1 : 0, transition: 'opacity 200ms ease' }}>
                    {isSelectedRoad && (
                      <path
                        d={d}
                        fill="none"
                        stroke="var(--ww-accent)"
                        strokeOpacity={0.42}
                        strokeWidth={Math.max(7, feat.width * 1.15 + 6) * invScaleStroke}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    <path
                      d={d}
                      fill="none"
                      stroke={isSelectedRoad ? 'var(--ww-accent)' : '#6b4d33'}
                      strokeOpacity={isSelectedRoad ? 0.96 : 0.72}
                      strokeWidth={Math.max(1.1, feat.width * 1.15) * invScaleStroke}
                      strokeDasharray={
                        feat.tier === 3
                          ? `${3.2 * invScaleStroke} ${3.2 * invScaleStroke}`
                          : `${5.5 * invScaleStroke} ${3.5 * invScaleStroke}`
                      }
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {interactive && roadVisible && (
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={Math.max(12, feat.width + 10) * invScaleStroke}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                        onMouseEnter={() => {
                          setHovered({
                            kind: 'feature',
                            id: feat.id,
                            xPx: midPt[0] * mapWidth,
                            yPx: midPt[1] * mapHeight,
                          });
                        }}
                        onMouseLeave={() => {
                          setHovered((prev) =>
                            prev?.kind === 'feature' && prev.id === feat.id ? null : prev,
                          );
                        }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setHovered(null);
                          onSelectTarget({ kind: 'feature', id: feat.id });
                        }}
                      />
                    )}
                  </g>
                );
              }

              return (
                <path
                  key={feat.id}
                  d={d}
                  fill="none"
                  stroke="#5b4636"
                  strokeOpacity={visible ? 0.6 : 0}
                  strokeWidth={feat.width * invScaleStroke}
                  strokeDasharray={`${6 * invScaleStroke} ${4 * invScaleStroke}`}
                  style={{ transition: 'stroke-opacity 200ms ease' }}
                />
              );
            })}

            {/* 2d. Smooth City Highways (legacy compatibility) */}
            {vectorData.features.map((feat) => {
              if (feat.kind !== 'highway') return null;
              const visible = isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers, fitScale);
              const d = pointsToSmoothSvgPath(feat.points, mapWidth, mapHeight);
              if (!d) return null;
              const w = Math.max(2.4, feat.width) * invScaleStroke;
              return (
                <g key={feat.id} style={{ opacity: visible ? 1 : 0, transition: 'opacity 200ms ease' }}>
                  <path
                    d={d}
                    fill="none"
                    stroke={cityPalette.highwayCasing}
                    strokeWidth={w + 2.2 * invScaleStroke}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={cityPalette.highwayFill}
                    strokeWidth={w}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

            {/* 2e. City Bridges (clean pale deck with subtle edge casing matching Studio preview) */}
            {vectorData.features.map((feat) => {
              if (feat.kind !== 'bridge' || feat.points.length < 2) return null;
              const visible =
                isCity || isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers, fitScale);
              const a = feat.points[0]!;
              const b = feat.points[feat.points.length - 1]!;
              const x0 = a[0] * mapWidth;
              const y0 = a[1] * mapHeight;
              const x1 = b[0] * mapWidth;
              const y1 = b[1] * mapHeight;
              const dx = x1 - x0;
              const dy = y1 - y0;
              const len = Math.hypot(dx, dy);
              if (len < 0.5) return null;
              const ux = dx / len;
              const uy = dy / len;
              const overlap = Math.max(4.5, feat.width * 1.25) * invScaleStroke;
              const ox0 = x0 - ux * overlap;
              const oy0 = y0 - uy * overlap;
              const ox1 = x1 + ux * overlap;
              const oy1 = y1 + uy * overlap;
              const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
              const isHw = feat.width >= 4.2;
              const roadW = Math.max(1.8, feat.width) * invScaleStroke;
              const deckW = roadW + 0.9 * invScaleStroke;
              const railW = deckW + 0.9 * invScaleStroke;
              const abutLen = railW * 0.48;
              const abutThick = 0.85 * invScaleStroke;

              return (
                <g
                  key={feat.id}
                  data-kind="bridge"
                  style={{ opacity: visible ? 1 : 0, transition: 'opacity 200ms ease' }}
                >
                  <line
                    x1={ox0}
                    y1={oy0}
                    x2={ox1}
                    y2={oy1}
                    stroke={cityPalette.bridgeAbutment}
                    strokeWidth={railW}
                    strokeLinecap="butt"
                  />
                  <line
                    x1={ox0}
                    y1={oy0}
                    x2={ox1}
                    y2={oy1}
                    stroke={cityPalette.bridgeDeck}
                    strokeWidth={deckW}
                    strokeLinecap="butt"
                  />
                  <line
                    x1={ox0}
                    y1={oy0}
                    x2={ox1}
                    y2={oy1}
                    stroke={isHw ? cityPalette.highwayFill : cityPalette.bridgeRoadFill}
                    strokeWidth={roadW}
                    strokeLinecap="round"
                  />
                  <rect
                    x={-abutThick * 0.5}
                    y={-abutLen}
                    width={abutThick}
                    height={abutLen * 2}
                    fill={cityPalette.bridgeAbutment}
                    transform={`translate(${ox0}, ${oy0}) rotate(${angleDeg})`}
                  />
                  <rect
                    x={-abutThick * 0.5}
                    y={-abutLen}
                    width={abutThick}
                    height={abutLen * 2}
                    fill={cityPalette.bridgeAbutment}
                    transform={`translate(${ox1}, ${oy1}) rotate(${angleDeg})`}
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* 2f. Curved SVG <textPath> Labels for Terrain Rivers & City Streets/Highways */}
        {visibility.labels && (
          <g className="pointer-events-none">
            {vectorData.features.map((feat) => {
              if (
                feat.kind !== 'river' &&
                feat.kind !== 'highway' &&
                feat.kind !== 'arterial' &&
                feat.kind !== 'street'
              ) {
                return null;
              }
              if (!feat.name || feat.name.startsWith('Arterial ') || feat.name.startsWith('Street ')) {
                return null;
              }
              const visible = isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers, fitScale);
              if (!visible) return null;

              const lenPx = polylineLengthPx(feat.points, mapWidth, mapHeight);
              const baseFont =
                feat.kind === 'river'
                  ? 11
                  : feat.kind === 'highway'
                    ? 10.5
                    : feat.kind === 'arterial'
                      ? 9.8
                      : 8.8;
              const minForText = feat.name.length * baseFont * 0.72 + 28;
              const minLen = Math.max(
                minForText,
                feat.kind === 'river'
                  ? 100
                  : feat.kind === 'highway'
                    ? 150
                    : feat.kind === 'arterial'
                      ? 130
                      : 120,
              );
              if (lenPx < minLen) return null;

              if (feat.kind === 'river') {
                const fontSize = (feat.tier === 1 ? 11.5 : 10) * invScaleStroke;
                return (
                  <text
                    key={`lbl-${feat.id}`}
                    fontSize={fontSize}
                    fontStyle="italic"
                    fontWeight={600}
                    fill="#2b5f7e"
                    stroke="#f8f2e4"
                    strokeWidth={3.0 * invScaleStroke}
                    strokeOpacity={0.86}
                    strokeLinejoin="round"
                    letterSpacing="0.06em"
                    style={{
                      fontFamily: 'var(--font-literary, Georgia, serif)',
                      paintOrder: 'stroke fill',
                      userSelect: 'none',
                    }}
                  >
                    <textPath href={`#ww-tp-${feat.id}`} startOffset="50%" textAnchor="middle">
                      {feat.name}
                    </textPath>
                  </text>
                );
              }

              // City highway / arterial / local street labels
              const fontSize =
                feat.kind === 'highway'
                  ? 10.5 * invScaleStroke
                  : feat.kind === 'arterial'
                    ? 9.8 * invScaleStroke
                    : 8.8 * invScaleStroke;
              const haloWidth =
                (feat.kind === 'highway' ? 2.0 : 1.4) * invScaleStroke;
              return (
                <text
                  key={`lbl-${feat.id}`}
                  fontSize={fontSize}
                  fontWeight={feat.kind === 'highway' ? 700 : 500}
                  fill={cityPalette.labelFill}
                  stroke={cityPalette.labelHalo}
                  strokeWidth={haloWidth}
                  strokeOpacity={0.78}
                  strokeLinejoin="round"
                  letterSpacing="0.02em"
                  style={{
                    fontFamily: 'system-ui, -apple-system, sans-serif',
                    paintOrder: 'stroke fill',
                    userSelect: 'none',
                  }}
                >
                  <textPath href={`#ww-tp-${feat.id}`} startOffset="50%" textAnchor="middle">
                    {feat.name}
                  </textPath>
                </text>
              );
            })}
          </g>
        )}

        {/* 3. Clickable Settlements & Landmarks (Nodes) */}
        {visibility.settlements && (
          <g>
            {vectorData.nodes.map((node) => {
              const isSelected =
                selectedTarget?.kind === 'node' && selectedTarget.id === node.id;
              const isConnectSource = connectingFromNodeId === node.id;
              const isConnectCandidate = Boolean(connectingFromNodeId && !isConnectSource);
              const isHoveredNode = hovered?.kind === 'node' && hovered.id === node.id;
              const visible =
                isSelected ||
                isConnectSource ||
                isConnectCandidate ||
                isVectorTierVisible(node.tier, zoomScale, showAllZoomTiers, fitScale);
              const cx = node.x * mapWidth;
              const cy = node.y * mapHeight;
              const hasWikiLink = Boolean(node.entityId);

              const labelSize =
                node.kind === 'capital'
                  ? 12.5
                  : node.kind === 'city' || node.kind === 'port'
                    ? 11
                    : node.kind === 'town'
                      ? 10
                      : 9.5;
              const labelY = node.kind === 'capital' ? -11 : -9;

              return (
                <g
                  key={node.id}
                  transform={`translate(${cx}, ${cy})`}
                  style={{
                    opacity: visible ? 1 : 0,
                    pointerEvents: visible && interactive ? 'all' : 'none',
                    cursor: visible && interactive ? 'pointer' : 'default',
                    transition: 'opacity 200ms ease',
                  }}
                  onMouseEnter={() => {
                    if (!interactive) return;
                    setHovered({ kind: 'node', id: node.id, xPx: cx, yPx: cy });
                  }}
                  onMouseLeave={() => {
                    setHovered((prev) =>
                      prev?.kind === 'node' && prev.id === node.id ? null : prev,
                    );
                  }}
                  onPointerDown={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                    setHovered(null);
                    onSelectTarget({ kind: 'node', id: node.id });
                  }}
                >
                  <g style={{ transform: 'scale(calc(1 / var(--map-scale, 1)))' }}>
                    {(isSelected || isConnectSource) && (
                      <circle
                        cx={0}
                        cy={0}
                        r={11}
                        fill="var(--ww-accent)"
                        fillOpacity={isConnectSource ? 0.28 : 0.18}
                        stroke="var(--ww-accent)"
                        strokeWidth={isConnectSource ? 2 : 1.6}
                      />
                    )}
                    {isConnectCandidate && isHoveredNode && (
                      <circle
                        cx={0}
                        cy={0}
                        r={11}
                        fill="var(--ww-accent)"
                        fillOpacity={0.14}
                        stroke="var(--ww-accent)"
                        strokeWidth={1.6}
                        strokeDasharray="3 2"
                      />
                    )}
                    {/* Generous invisible hit area for touch/desktop clicks */}
                    <circle cx={0} cy={0} r={11} fill="transparent" />
                    {/* Subtle ring distinguishing Wiki-promoted canon places from unlinked map flavor */}
                    {hasWikiLink && !isSelected && (
                      <circle
                        cx={0}
                        cy={0}
                        r={7.8}
                        fill="var(--ww-success)"
                        fillOpacity={0.1}
                        stroke="var(--ww-success)"
                        strokeOpacity={0.65}
                        strokeWidth={1.15}
                      />
                    )}
                    {renderNodeGlyph(node, isSelected)}
                    {hasWikiLink && (
                      <circle
                        cx={6.5}
                        cy={-6.5}
                        r={2.5}
                        fill="var(--ww-success)"
                        stroke="#ffffff"
                        strokeWidth={1}
                      />
                    )}
                    {visibility.labels && (
                      <text
                        x={0}
                        y={labelY}
                        textAnchor="middle"
                        dominantBaseline="auto"
                        fontSize={labelSize}
                        fontWeight={node.kind === 'capital' ? 700 : node.kind === 'city' || node.kind === 'port' ? 600 : 500}
                        fontStyle={node.kind === 'peak' || node.kind === 'ruin' ? 'italic' : 'normal'}
                        fill={isSelected ? 'var(--ww-accent)' : '#231912'}
                        stroke="#f8f2e4"
                        strokeWidth={3.2}
                        strokeOpacity={0.9}
                        strokeLinejoin="round"
                        style={{
                          fontFamily: 'var(--font-literary, Georgia, serif)',
                          paintOrder: 'stroke fill',
                          userSelect: 'none',
                        }}
                      >
                        {node.name}
                      </text>
                    )}
                  </g>
                </g>
              );
            })}
          </g>
        )}

        {/* 4. Region & Geographic Labels (Realms, Seas, Ranges, Woods, Valleys) */}
        {visibility.labels && (
          <g>
            {vectorData.regions.map((region) => {
              const isSelected =
                selectedTarget?.kind === 'region' && selectedTarget.id === region.id;
              const isHoveredLabel = hoveredRegionId === region.id || (hovered?.kind === 'region' && hovered.id === region.id);
              const visible =
                isSelected || isVectorTierVisible(region.tier, zoomScale, showAllZoomTiers, fitScale);
              const cx = region.centerX * mapWidth;
              const cy = region.centerY * mapHeight;

              const isRealm =
                region.kind === 'realm' ||
                region.kind === 'province' ||
                region.kind === 'district';
              const isSea = region.kind === 'sea';
              const fontSize = isRealm ? (region.kind === 'district' ? 13.5 : 15) : isSea ? 14 : 11.5;
              const letterSpacing = isRealm ? '0.14em' : isSea ? '0.18em' : '0.06em';
              const displayName = isRealm || isSea ? region.name.toUpperCase() : region.name;
              const fill = isSelected || isHoveredLabel
                ? 'var(--ww-accent)'
                : isSea
                  ? '#265878'
                  : isCity && region.kind === 'district'
                    ? cityPalette.districtFill
                    : isRealm
                      ? '#3c291b'
                      : '#4a3d31';
              const labelHalo = isCity ? cityPalette.labelHalo : '#f9f4e8';

              return (
                <g
                  key={`label-${region.id}`}
                  transform={`translate(${cx}, ${cy})`}
                  style={{
                    opacity: visible ? (isRealm ? 0.85 : isSea ? 0.82 : 0.78) : 0,
                    pointerEvents: visible && interactive ? 'all' : 'none',
                    cursor: visible && interactive ? 'pointer' : 'default',
                    transition: 'opacity 200ms ease',
                  }}
                  onMouseEnter={() => {
                    if (!interactive) return;
                    setHovered({ kind: 'region', id: region.id, xPx: cx, yPx: cy });
                  }}
                  onMouseLeave={() => {
                    setHovered((prev) =>
                      prev?.kind === 'region' && prev.id === region.id ? null : prev,
                    );
                  }}
                  onPointerDown={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    if (!interactive) return;
                    e.stopPropagation();
                    setHovered(null);
                    onSelectTarget({ kind: 'region', id: region.id });
                  }}
                >
                  <g style={{ transform: 'scale(calc(1 / var(--map-scale, 1)))' }}>
                    <text
                      x={0}
                      y={0}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={fontSize}
                      fontWeight={isRealm ? 700 : 600}
                      fontStyle={isRealm ? 'normal' : 'italic'}
                      letterSpacing={letterSpacing}
                      fill={fill}
                      stroke={labelHalo}
                      strokeWidth={isRealm || isSea ? 3.5 : 2.8}
                      strokeOpacity={0.82}
                      strokeLinejoin="round"
                      style={{
                        fontFamily: 'var(--font-literary, Georgia, serif)',
                        paintOrder: 'stroke fill',
                        userSelect: 'none',
                      }}
                    >
                      {displayName}
                    </text>
                  </g>
                </g>
              );
            })}
          </g>
        )}

        {/* 5. Draggable Corner Handles when Editing a Region's Shape */}
        {interactive && editingRegionId && visibility.borders && (() => {
          const region = regionsById.get(editingRegionId);
          if (!region) return null;
          const pts =
            regionPolygonOverride && regionPolygonOverride.regionId === region.id
              ? regionPolygonOverride.points
              : region.polygon;
          if (!pts || pts.length < 3) return null;
          const handleStroke = region.color ?? getDefaultRegionColor(region.id);
          return (
            <g>
              {pts.map((pt, idx) => (
                <g
                  key={`vh-${region.id}-${idx}`}
                  transform={`translate(${pt[0] * mapWidth}, ${pt[1] * mapHeight})`}
                >
                  <g style={{ transform: 'scale(calc(1 / var(--map-scale, 1)))' }}>
                    <circle
                      cx={0}
                      cy={0}
                      r={7}
                      fill="#ffffff"
                      stroke={handleStroke}
                      strokeWidth={2.5}
                      style={{ pointerEvents: 'all', cursor: 'grab' }}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onStartRegionVertexDrag?.(region.id, idx, e);
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  </g>
                </g>
              ))}
            </g>
          );
        })()}
      </svg>

      {/* Lightweight Desktop Hover Tooltip */}
      {hoveredInfo && (
        <div
          style={{
            left: `${hoveredInfo.xPx}px`,
            top: `${hoveredInfo.yPx}px`,
            transform: 'translate(-50%, calc(-100% - 14px)) scale(calc(1 / var(--map-scale, 1)))',
            transformOrigin: '50% 100%',
            zIndex: 35,
          }}
          className="pointer-events-none absolute hidden w-56 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]/95 p-2.5 text-left shadow-xl backdrop-blur-sm md:block"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="truncate font-literary text-xs font-semibold text-[var(--ww-text)]">
              {hoveredInfo.name}
            </span>
            {hoveredInfo.status ? (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                  hoveredInfo.status === 'canon'
                    ? 'bg-[var(--ww-success)]/15 text-[var(--ww-success)]'
                    : 'bg-[var(--ww-bg)] text-[var(--ww-text-muted)]'
                }`}
              >
                {hoveredInfo.status}
              </span>
            ) : hoveredInfo.isWikiLinked ? (
              <span className="shrink-0 rounded-full bg-[var(--ww-success)]/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--ww-success)]">
                Wiki
              </span>
            ) : null}
          </div>
          <div className="mt-0.5 text-[10px] text-[var(--ww-text-muted)]">
            {hoveredInfo.subtitle}
          </div>
          {hoveredInfo.summary && (
            <p className="mt-1.5 line-clamp-3 text-[11px] leading-snug text-[var(--ww-text-muted)]">
              {hoveredInfo.summary}
            </p>
          )}
        </div>
      )}
    </div>
  );
});
