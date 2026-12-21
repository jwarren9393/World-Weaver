import React, { useMemo, useState } from 'react';
import type { EntityRecord } from '../entities';
import { formatEntitySummary } from './atlasMetadata';
import {
  isVectorTierVisible,
  type MapVectorData,
  type VectorLayerVisibility,
  type VectorNode,
  type VectorPoint,
  type VectorRegion,
} from './vectorData';

export interface SelectedVectorTarget {
  kind: 'node' | 'region';
  id: string;
}

export interface VectorOverlayLayerProps {
  vectorData: MapVectorData;
  visibility: VectorLayerVisibility;
  zoomScale: number;
  showAllZoomTiers: boolean;
  mapWidth: number;
  mapHeight: number;
  interactive: boolean;
  entitiesById?: ReadonlyMap<string, EntityRecord>;
  selectedTarget: SelectedVectorTarget | null;
  connectingFromNodeId?: string | null;
  onSelectTarget: (target: SelectedVectorTarget | null) => void;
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
  }
}

export const VectorOverlayLayer = React.memo(function VectorOverlayLayer({
  vectorData,
  visibility,
  zoomScale,
  showAllZoomTiers,
  mapWidth,
  mapHeight,
  interactive,
  entitiesById,
  selectedTarget,
  connectingFromNodeId = null,
  onSelectTarget,
}: VectorOverlayLayerProps): React.JSX.Element | null {
  const [hovered, setHovered] = useState<{
    kind: 'node' | 'region';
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
      xPx: hovered.xPx,
      yPx: hovered.yPx,
    };
  }, [hovered, interactive, selectedTarget, vectorData.nodes, regionsById, entitiesById]);

  if (!visibility.enabled) return null;

  const invScaleStroke = Math.max(0.25, Math.min(2.2, 1 / Math.max(0.25, zoomScale)));

  return (
    <div className="pointer-events-none absolute inset-0">
      <svg
        viewBox={`0 0 ${mapWidth} ${mapHeight}`}
        className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
      >
        {/* 1. Realm Borders & Subtle Translucent Fills */}
        {visibility.borders && (
          <g>
            {vectorData.regions.map((region) => {
              if (!region.polygon || region.polygon.length < 3) return null;
              const isSelected =
                selectedTarget?.kind === 'region' && selectedTarget.id === region.id;
              const visible =
                isSelected || isVectorTierVisible(region.tier, zoomScale, showAllZoomTiers);
              const d = pointsToSvgPath(region.polygon, mapWidth, mapHeight, true);
              if (!d) return null;
              const color = region.color ?? '#8c6239';

              return (
                <path
                  key={`border-${region.id}`}
                  d={d}
                  fill={color}
                  fillOpacity={visible ? (isSelected ? 0.16 : 0.065) : 0}
                  stroke={isSelected ? 'var(--ww-accent)' : color}
                  strokeOpacity={visible ? (isSelected ? 0.85 : 0.45) : 0}
                  strokeWidth={(isSelected ? 2.4 : 1.5) * invScaleStroke}
                  strokeDasharray={`${7 * invScaleStroke} ${4 * invScaleStroke}`}
                  style={{
                    transition: 'fill-opacity 200ms ease, stroke-opacity 200ms ease',
                  }}
                />
              );
            })}
          </g>
        )}

        {/* 2. Named Rivers & Roads */}
        {visibility.waterwaysAndRoads && (
          <g>
            {vectorData.features.map((feat) => {
              const visible = isVectorTierVisible(feat.tier, zoomScale, showAllZoomTiers);
              const d = pointsToSvgPath(feat.points, mapWidth, mapHeight, false);
              if (!d) return null;

              if (feat.kind === 'river') {
                return (
                  <path
                    key={feat.id}
                    d={d}
                    fill="none"
                    stroke="#3b7a9e"
                    strokeOpacity={visible ? 0.55 : 0}
                    strokeWidth={feat.width * invScaleStroke}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ transition: 'stroke-opacity 200ms ease' }}
                  />
                );
              }

              if (feat.kind === 'road') {
                return (
                  <path
                    key={feat.id}
                    d={d}
                    fill="none"
                    stroke="#6b4d33"
                    strokeOpacity={visible ? 0.72 : 0}
                    strokeWidth={Math.max(1.1, feat.width * 1.15) * invScaleStroke}
                    strokeDasharray={
                      feat.tier === 3
                        ? `${3.2 * invScaleStroke} ${3.2 * invScaleStroke}`
                        : `${5.5 * invScaleStroke} ${3.5 * invScaleStroke}`
                    }
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ transition: 'stroke-opacity 200ms ease' }}
                  />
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
                isVectorTierVisible(node.tier, zoomScale, showAllZoomTiers);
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
              const visible =
                isSelected || isVectorTierVisible(region.tier, zoomScale, showAllZoomTiers);
              const cx = region.centerX * mapWidth;
              const cy = region.centerY * mapHeight;

              const isRealm = region.kind === 'realm' || region.kind === 'province';
              const isSea = region.kind === 'sea';
              const fontSize = isRealm ? 15 : isSea ? 14 : 11.5;
              const letterSpacing = isRealm ? '0.14em' : isSea ? '0.18em' : '0.06em';
              const displayName = isRealm || isSea ? region.name.toUpperCase() : region.name;
              const fill = isSelected
                ? 'var(--ww-accent)'
                : isSea
                  ? '#265878'
                  : isRealm
                    ? '#3c291b'
                    : '#4a3d31';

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
                      stroke="#f9f4e8"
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
            {hoveredInfo.status && (
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                  hoveredInfo.status === 'canon'
                    ? 'bg-[var(--ww-success)]/15 text-[var(--ww-success)]'
                    : 'bg-[var(--ww-bg)] text-[var(--ww-text-muted)]'
                }`}
              >
                {hoveredInfo.status}
              </span>
            )}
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
