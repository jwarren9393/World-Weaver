import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import type { EntityRecord } from '../entities';
import { mediaStore } from '../../core/media';
import {
  formatEntitySummary,
  getPinMeta,
  getStrokeMeta,
  isZoomTierVisible,
  type MapOverlayMetadata,
} from './atlasMetadata';
import {
  clampNorm,
  computeFitViewport,
  computePathDistance,
  computeStrokeMidpoint,
  formatDistance,
  simplifyStrokePoints,
  strokePointsToSvgPath,
  zoomViewportAroundPoint,
} from './geometry';
import { PinIcon } from './PinIcon';
import {
  getLabelPresetDef,
  LABEL_SIZE_PX,
  STAMP_SIZE_PX,
  StampGlyphPaths,
} from './stamps';
import {
  findVectorRegionAtPoint,
  type MapVectorData,
  type VectorLayerVisibility,
  type VectorPoint,
} from './vectorData';
import {
  VectorOverlayLayer,
  type SelectedVectorTarget,
} from './VectorOverlayLayer';
import type {
  AtlasTool,
  MapPinRecord,
  MapRecord,
  MapStrokeRecord,
  StrokePoint,
  StrokeTool,
  ViewportState,
} from './types';

export interface AtlasCanvasHandle {
  zoomIn: () => void;
  zoomOut: () => void;
  fitToView: () => void;
  centerOnNorm: (xNorm: number, yNorm: number) => void;
  finishDraft: () => void;
  cancelDraft: () => void;
  undoDraftVertex: () => boolean;
}

export interface AtlasCanvasProps {
  map: MapRecord;
  baseMediaOpfsPath: string | null;
  pins: readonly MapPinRecord[];
  strokes: readonly MapStrokeRecord[];
  entitiesById?: ReadonlyMap<string, EntityRecord>;
  overlayMeta?: MapOverlayMetadata;
  vectorData?: MapVectorData | null;
  vectorVisibility?: VectorLayerVisibility;
  selectedVectorTarget?: SelectedVectorTarget | null;
  onSelectVectorTarget?: (target: SelectedVectorTarget | null) => void;
  editingVectorRegionId?: string | null;
  onUpdateVectorRegionPolygon?: (regionId: string, points: VectorPoint[]) => void;
  placingVectorPlace?: boolean;
  onPlaceVectorNode?: (xNorm: number, yNorm: number) => void;
  connectingFromNodeId?: string | null;
  showAllZoomTiers?: boolean;
  tool: AtlasTool;
  regionMode?: 'corners' | 'freeform';
  penOnly: boolean;
  strokeColor: string;
  strokeWidth: number;
  fillOpacity: number;
  selectedPinId: string | null;
  selectedStrokeId: string | null;
  onSelectPin: (pinId: string | null) => void;
  onOpenPinTarget: (pin: MapPinRecord) => void;
  onSelectStroke: (strokeId: string | null) => void;
  onPlacePin: (xNorm: number, yNorm: number) => void;
  onPlaceStamp?: (xNorm: number, yNorm: number) => void;
  onPlaceLabel?: (xNorm: number, yNorm: number) => void;
  onCommitStroke: (tool: StrokeTool, points: StrokePoint[]) => void;
  onUpdateStrokePoints?: (strokeId: string, points: StrokePoint[]) => void;
  onEraseStroke?: (strokeId: string) => void;
  onDraftCountChange?: (count: number) => void;
  onZoomChange?: (zoomPercent: number) => void;
}

interface CommittedStrokesLayerProps {
  strokes: readonly MapStrokeRecord[];
  overlayMeta?: MapOverlayMetadata;
  zoomScale: number;
  fitScale: number;
  showAllZoomTiers: boolean;
  mapWidth: number;
  mapHeight: number;
  scaleValue: number;
  scaleUnits: string;
  selectedStrokeId: string | null;
  interactive: boolean;
  onSelectStroke: (strokeId: string) => void;
  onStartVertexDrag?: (strokeId: string, vertexIndex: number, e: React.PointerEvent<SVGCircleElement>) => void;
  onStartPointDrag?: (strokeId: string, e: React.PointerEvent<SVGGElement>) => void;
}

const CommittedStrokesLayer = React.memo(function CommittedStrokesLayer({
  strokes,
  overlayMeta,
  zoomScale,
  fitScale,
  showAllZoomTiers,
  mapWidth,
  mapHeight,
  scaleValue,
  scaleUnits,
  selectedStrokeId,
  interactive,
  onSelectStroke,
  onStartVertexDrag,
  onStartPointDrag,
}: CommittedStrokesLayerProps): React.JSX.Element {
  return (
    <svg
      viewBox={`0 0 ${mapWidth} ${mapHeight}`}
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
    >
      {strokes.map((stroke) => {
        const meta = getStrokeMeta(overlayMeta, stroke.id, stroke.overridesStrokeId);
        const isSelected = stroke.id === selectedStrokeId;

        if (meta?.kind === 'stamp' || meta?.kind === 'label') {
          const anchor = stroke.points[0];
          if (!anchor) return null;
          const visible =
            isSelected || isZoomTierVisible(meta.zoomTier, zoomScale, showAllZoomTiers, fitScale);
          if (!visible) return null;

          const cx = anchor.x * mapWidth;
          const cy = anchor.y * mapHeight;

          if (meta.kind === 'stamp') {
            const sizePx = STAMP_SIZE_PX[meta.stampSize ?? 'm'];
            const half = sizePx / 2;
            const scaleFactor = sizePx / 24;
            return (
              <g
                key={stroke.id}
                transform={`translate(${cx}, ${cy})`}
                style={{
                  color: stroke.color,
                  pointerEvents: interactive ? 'all' : 'none',
                  cursor: interactive ? 'grab' : 'default',
                }}
                onPointerDown={(e) => {
                  if (!interactive) return;
                  e.stopPropagation();
                  onStartPointDrag?.(stroke.id, e);
                }}
                onClick={(e) => {
                  if (!interactive) return;
                  e.stopPropagation();
                  onSelectStroke(stroke.id);
                }}
              >
                {isSelected && (
                  <circle
                    cx={0}
                    cy={0}
                    r={half + 6}
                    fill="var(--ww-accent)"
                    fillOpacity={0.14}
                    stroke="var(--ww-accent)"
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                  />
                )}
                <g transform={`translate(${-half}, ${-half}) scale(${scaleFactor})`}>
                  <StampGlyphPaths kind={meta.stampKind ?? 'mountain'} />
                </g>
              </g>
            );
          }

          // Cartographic Label
          const presetDef = getLabelPresetDef(meta.labelPreset);
          const fontSize = LABEL_SIZE_PX[meta.labelSize ?? 'm'];
          const rotation = meta.labelRotation ?? 0;
          const textValue = stroke.label.trim() || 'Label';
          const displayText = presetDef.uppercase ? textValue.toUpperCase() : textValue;

          return (
            <g
              key={stroke.id}
              transform={`translate(${cx}, ${cy})${rotation ? ` rotate(${rotation})` : ''}`}
              style={{
                pointerEvents: interactive ? 'all' : 'none',
                cursor: interactive ? 'grab' : 'default',
              }}
              onPointerDown={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onStartPointDrag?.(stroke.id, e);
              }}
              onClick={(e) => {
                if (!interactive) return;
                e.stopPropagation();
                onSelectStroke(stroke.id);
              }}
            >
              {isSelected && (
                <circle
                  cx={0}
                  cy={0}
                  r={Math.max(10, fontSize * 0.55)}
                  fill="var(--ww-accent)"
                  fillOpacity={0.14}
                  stroke="var(--ww-accent)"
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                />
              )}
              <text
                x={0}
                y={0}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={fontSize}
                fontWeight={presetDef.fontWeight}
                fontStyle={presetDef.italic ? 'italic' : 'normal'}
                letterSpacing={presetDef.letterSpacing}
                fill={stroke.color}
                stroke="var(--ww-surface)"
                strokeWidth={Math.max(2.5, fontSize * 0.16)}
                strokeOpacity={0.78}
                strokeLinejoin="round"
                style={{
                  fontFamily: 'var(--font-literary, Georgia, serif)',
                  paintOrder: 'stroke fill',
                  userSelect: 'none',
                }}
              >
                {displayText}
              </text>
            </g>
          );
        }

        const isPolygon = stroke.tool === 'polygon';
        const isRuler = stroke.tool === 'ruler';
        const isSmooth = stroke.tool === 'freehand';
        if (
          isPolygon &&
          !isSelected &&
          !isZoomTierVisible(meta?.zoomTier, zoomScale, showAllZoomTiers, fitScale)
        ) {
          return null;
        }
        const d = strokePointsToSvgPath(stroke.points, mapWidth, mapHeight, {
          closed: isPolygon,
          smooth: isSmooth,
        });
        if (!d) return null;

        const midpoint = isRuler ? computeStrokeMidpoint(stroke.points) : null;
        const distanceLabel = isRuler
          ? formatDistance(
              computePathDistance(stroke.points, mapWidth, mapHeight, scaleValue),
              scaleUnits,
            )
          : '';

        return (
          <g key={stroke.id}>
            {isSelected && (
              <path
                d={d}
                fill="none"
                stroke="var(--ww-accent)"
                strokeOpacity={0.35}
                strokeWidth={stroke.strokeWidth + 8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            <path
              d={d}
              fill={isPolygon ? stroke.color : 'none'}
              fillOpacity={isPolygon ? stroke.fillOpacity : 0}
              stroke={stroke.color}
              strokeWidth={stroke.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={isRuler ? '8 6' : undefined}
            />
            {interactive && (
              <path
                d={d}
                fill={isPolygon ? 'transparent' : 'none'}
                stroke="transparent"
                strokeWidth={Math.max(14, stroke.strokeWidth + 10)}
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ pointerEvents: isPolygon ? 'all' : 'stroke', cursor: 'pointer' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectStroke(stroke.id);
                }}
              />
            )}
            {interactive && isSelected && stroke.tool !== 'freehand' && (
              <g>
                {stroke.points.map((pt, idx) => (
                  <g
                    key={idx}
                    transform={`translate(${pt.x * mapWidth}, ${pt.y * mapHeight})`}
                  >
                    <g style={{ transform: 'scale(calc(1 / var(--map-scale, 1)))' }}>
                      <circle
                        cx={0}
                        cy={0}
                        r={7}
                        fill="#ffffff"
                        stroke={stroke.color}
                        strokeWidth={2.5}
                        style={{ pointerEvents: 'all', cursor: 'grab' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onStartVertexDrag?.(stroke.id, idx, e);
                        }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    </g>
                  </g>
                ))}
              </g>
            )}
            {isRuler && midpoint && (
              <g
                transform={`translate(${midpoint.x * mapWidth}, ${midpoint.y * mapHeight})`}
                className="pointer-events-none"
              >
                <g style={{ transform: 'scale(calc(1 / var(--map-scale, 1)))' }}>
                  <rect
                    x={-44}
                    y={-12}
                    width={88}
                    height={22}
                    rx={6}
                    fill="var(--ww-surface-elevated)"
                    stroke={stroke.color}
                    strokeWidth={1.2}
                  />
                  <text
                    x={0}
                    y={3}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight={600}
                    fill="var(--ww-text)"
                  >
                    {stroke.label ? `${stroke.label} · ${distanceLabel}` : distanceLabel}
                  </text>
                </g>
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
});

interface PinsLayerProps {
  pins: readonly MapPinRecord[];
  entitiesById?: ReadonlyMap<string, EntityRecord>;
  overlayMeta?: MapOverlayMetadata;
  zoomScale: number;
  fitScale: number;
  showAllZoomTiers: boolean;
  selectedPinId: string | null;
  interactive: boolean;
  onSelectPin: (pinId: string) => void;
  onOpenPinTarget: (pin: MapPinRecord) => void;
}

const PinsLayer = React.memo(function PinsLayer({
  pins,
  entitiesById,
  overlayMeta,
  zoomScale,
  fitScale,
  showAllZoomTiers,
  selectedPinId,
  interactive,
  onSelectPin,
  onOpenPinTarget,
}: PinsLayerProps): React.JSX.Element {
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);

  return (
    <div className="pointer-events-none absolute inset-0">
      {pins.map((pin) => {
        const isSelected = pin.id === selectedPinId;
        const meta = getPinMeta(overlayMeta, pin.id, pin.overridesPinId);
        if (
          !isSelected &&
          !isZoomTierVisible(meta?.zoomTier, zoomScale, showAllZoomTiers, fitScale)
        ) {
          return null;
        }
        const hasTarget = Boolean(pin.linkedChildMapId || pin.entityId);
        const linkedEntity = pin.entityId ? entitiesById?.get(pin.entityId) ?? null : null;
        const summary = formatEntitySummary(linkedEntity);
        const showTooltip = interactive && hoveredPinId === pin.id && !isSelected;

        return (
          <button
            key={pin.id}
            type="button"
            onMouseEnter={() => setHoveredPinId(pin.id)}
            onMouseLeave={() => setHoveredPinId((prev) => (prev === pin.id ? null : prev))}
            onPointerDown={(e) => {
              if (interactive) e.stopPropagation();
            }}
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              setHoveredPinId(null);
              onSelectPin(pin.id);
            }}
            onDoubleClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              if (hasTarget) {
                onOpenPinTarget(pin);
              }
            }}
            style={{
              left: `${pin.xNorm * 100}%`,
              top: `${pin.yNorm * 100}%`,
              transform: 'translate(-50%, -100%) scale(calc(1 / var(--map-scale, 1)))',
              transformOrigin: '50% 100%',
              pointerEvents: interactive ? 'auto' : 'none',
              zIndex: showTooltip ? 30 : isSelected ? 20 : 10,
            }}
            className={`group absolute flex flex-col items-center focus:outline-none ${
              interactive ? 'cursor-pointer' : ''
            }`}
          >
            {showTooltip && (
              <div className="pointer-events-none absolute bottom-full left-1/2 mb-2 hidden w-56 -translate-x-1/2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]/95 p-2.5 text-left shadow-xl backdrop-blur-sm md:block">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate font-literary text-xs font-semibold text-[var(--ww-text)]">
                    {pin.label || linkedEntity?.name || 'Map Pin'}
                  </span>
                  {linkedEntity && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                        linkedEntity.status === 'canon'
                          ? 'bg-[var(--ww-success)]/15 text-[var(--ww-success)]'
                          : 'bg-[var(--ww-bg)] text-[var(--ww-text-muted)]'
                      }`}
                    >
                      {linkedEntity.status}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] capitalize text-[var(--ww-text-muted)]">
                  {linkedEntity ? linkedEntity.entityType : pin.icon}
                  {pin.linkedChildMapId ? ' · Child Map' : ''}
                </div>
                {summary && (
                  <p className="mt-1.5 line-clamp-3 text-[11px] leading-snug text-[var(--ww-text-muted)]">
                    {summary}
                  </p>
                )}
              </div>
            )}
            <div
              className={`relative flex h-8 w-8 items-center justify-center rounded-full border shadow-md transition-transform group-hover:scale-110 ${
                isSelected
                  ? 'border-[var(--ww-accent-contrast)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)] ring-2 ring-[var(--ww-accent)]/50'
                  : 'border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)]'
              }`}
            >
              <PinIcon name={pin.icon} className="h-4 w-4" />
              {pin.linkedChildMapId && (
                <span
                  className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-[var(--ww-surface)] bg-[var(--ww-success)]"
                  title="Links to child map"
                />
              )}
            </div>
            {pin.label && (
              <span className="mt-0.5 max-w-[140px] truncate rounded-md border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-1.5 py-0.5 text-[11px] font-medium text-[var(--ww-text)] shadow-sm">
                {pin.label}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
});

export const AtlasCanvas = forwardRef<AtlasCanvasHandle, AtlasCanvasProps>(function AtlasCanvas(
  {
    map,
    baseMediaOpfsPath,
    pins,
    strokes,
    entitiesById,
    overlayMeta,
    vectorData,
    vectorVisibility,
    selectedVectorTarget = null,
    onSelectVectorTarget,
    editingVectorRegionId = null,
    onUpdateVectorRegionPolygon,
    placingVectorPlace = false,
    onPlaceVectorNode,
    connectingFromNodeId = null,
    showAllZoomTiers = false,
    tool,
    regionMode = 'corners',
    penOnly,
    strokeColor,
    strokeWidth,
    fillOpacity,
    selectedPinId,
    selectedStrokeId,
    onSelectPin,
    onOpenPinTarget,
    onSelectStroke,
    onPlacePin,
    onPlaceStamp,
    onPlaceLabel,
    onCommitStroke,
    onUpdateStrokePoints,
    onEraseStroke,
    onDraftCountChange,
    onZoomChange,
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const draftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rulerReadoutRef = useRef<HTMLSpanElement | null>(null);

  const [bgImageUrl, setBgImageUrl] = useState<string | null>(null);
  const [rulerActive, setRulerActive] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const fitScaleRef = useRef(1);

  const viewportRef = useRef<ViewportState>({ x: 0, y: 0, scale: 1 });
  const wheelSyncTimerRef = useRef<number | null>(null);

  // Active pointers for pan / pinch-zoom / drawing
  const activePointersRef = useRef<
    Map<number, { x: number; y: number; pointerType: string }>
  >(new Map());
  const panAnchorRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const rightClickPanRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);
  const suppressNextContextMenuRef = useRef(false);
  const touchHoldPanTimerRef = useRef<number | null>(null);
  const touchHoldOriginRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
  } | null>(null);
  const lastFittedMapKeyRef = useRef<string | null>(null);
  const pinchAnchorRef = useRef<{
    dist: number;
    midX: number;
    midY: number;
    origViewport: ViewportState;
  } | null>(null);

  // Draft stroke refs (never trigger React re-render on pointermove)
  const isFreehandDrawingRef = useRef(false);
  const isErasingRef = useRef(false);
  const erasedInSwipeRef = useRef<Set<string>>(new Set());
  const draftPointsRef = useRef<StrokePoint[]>([]);
  const draftCursorRef = useRef<StrokePoint | null>(null);
  const draggingDraftVertexRef = useRef<{
    index: number;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const activeMultiPointRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const firstPointerDraftRevertRef = useRef<{
    pointerId: number;
    prevCount: number;
  } | null>(null);
  const pendingPinRef = useRef<{
    pointerId: number;
    xNorm: number;
    yNorm: number;
    startX: number;
    startY: number;
  } | null>(null);
  const rafPendingRef = useRef(false);

  const isFreeformPolygon = tool === 'polygon' && regionMode === 'freeform';
  const isFreehandTool = tool === 'freehand' || isFreeformPolygon;

  // Committed stroke vertex drag state (Browse / select mode)
  const committedVertexDragRef = useRef<{
    strokeId: string;
    vertexIndex: number;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
    points: StrokePoint[];
  } | null>(null);
  const [committedDragOverride, setCommittedDragOverride] = useState<{
    strokeId: string;
    points: StrokePoint[];
  } | null>(null);

  // Unified Vector Region hover & vertex drag state
  const [hoveredRegionId, setHoveredRegionId] = useState<string | null>(null);
  const vectorVertexDragRef = useRef<{
    regionId: string;
    vertexIndex: number;
    pointerId: number;
    startX: number;
    startY: number;
    moved: boolean;
    points: VectorPoint[];
  } | null>(null);
  const [vectorRegionDragOverride, setVectorRegionDragOverride] = useState<{
    regionId: string;
    points: VectorPoint[];
  } | null>(null);

  const mapWidth = map.width > 0 ? map.width : 1600;
  const mapHeight = map.height > 0 ? map.height : 1000;

  // Backing canvas resolution capped at 2048px on long edge
  const canvasScale = Math.min(1, 2048 / Math.max(mapWidth, mapHeight));
  const canvasW = Math.max(1, Math.round(mapWidth * canvasScale));
  const canvasH = Math.max(1, Math.round(mapHeight * canvasScale));

  const applyViewportDom = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const { x, y, scale } = viewportRef.current;
    stage.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
    stage.style.setProperty('--map-scale', String(scale));
  }, []);

  const syncZoomDisplay = useCallback(() => {
    const scale = viewportRef.current.scale;
    setZoomScale(scale);
    onZoomChange?.(Math.round(scale * 100));
  }, [onZoomChange]);

  const fitToView = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const fitVp = computeFitViewport(rect.width, rect.height, mapWidth, mapHeight, 28);
    viewportRef.current = fitVp;
    fitScaleRef.current = fitVp.scale;
    setFitScale(fitVp.scale);
    applyViewportDom();
    syncZoomDisplay();
  }, [applyViewportDom, mapHeight, mapWidth, syncZoomDisplay]);

  const zoomBy = useCallback(
    (factor: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      viewportRef.current = zoomViewportAroundPoint(
        viewportRef.current,
        factor,
        rect.width / 2,
        rect.height / 2,
      );
      applyViewportDom();
      syncZoomDisplay();
    },
    [applyViewportDom, syncZoomDisplay],
  );

  const centerOnNorm = useCallback(
    (xNorm: number, yNorm: number) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const targetScale = Math.max(viewportRef.current.scale, 1);
      viewportRef.current = {
        x: rect.width / 2 - clampNorm(xNorm) * mapWidth * targetScale,
        y: rect.height / 2 - clampNorm(yNorm) * mapHeight * targetScale,
        scale: targetScale,
      };
      applyViewportDom();
      syncZoomDisplay();
    },
    [applyViewportDom, mapHeight, mapWidth, syncZoomDisplay],
  );

  const drawDraftCanvasNow = useCallback(() => {
    rafPendingRef.current = false;
    const canvas = draftCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const pts = draftPointsRef.current;
    if (pts.length === 0) {
      if (rulerReadoutRef.current) {
        rulerReadoutRef.current.textContent = '';
      }
      return;
    }

    const previewPts =
      !isFreehandTool && draftCursorRef.current ? [...pts, draftCursorRef.current] : pts;

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineWidth = strokeWidth * canvasScale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (tool === 'ruler') {
      ctx.setLineDash([8 * canvasScale, 6 * canvasScale]);
    } else {
      ctx.setLineDash([]);
    }

    const first = previewPts[0];
    if (first) {
      ctx.beginPath();
      ctx.moveTo(first.x * canvas.width, first.y * canvas.height);
      for (let i = 1; i < previewPts.length; i += 1) {
        const pt = previewPts[i];
        if (!pt) continue;
        ctx.lineTo(pt.x * canvas.width, pt.y * canvas.height);
      }
      if (tool === 'polygon' && previewPts.length >= 3) {
        ctx.closePath();
        ctx.save();
        ctx.globalAlpha = fillOpacity;
        ctx.fill();
        ctx.restore();
      }
      ctx.stroke();
    }

    // Draw crisp vertex handles for multi-point tools (tap/drag to reshape)
    if (!isFreehandTool) {
      ctx.setLineDash([]);
      for (let i = 0; i < pts.length; i += 1) {
        const pt = pts[i];
        if (!pt) continue;
        const cx = pt.x * canvas.width;
        const cy = pt.y * canvas.height;
        ctx.beginPath();
        ctx.arc(cx, cy, 6.5 * canvasScale, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.lineWidth = 2.2 * canvasScale;
        ctx.strokeStyle = strokeColor;
        ctx.stroke();
      }
    }
    ctx.restore();

    if (tool === 'ruler' && rulerReadoutRef.current) {
      const dist = computePathDistance(previewPts, mapWidth, mapHeight, map.scaleValue);
      rulerReadoutRef.current.textContent = formatDistance(dist, map.scaleUnits);
    }
  }, [canvasScale, fillOpacity, isFreehandTool, map.scaleUnits, map.scaleValue, mapHeight, mapWidth, strokeColor, strokeWidth, tool]);

  const scheduleDraftDraw = useCallback(() => {
    if (rafPendingRef.current) return;
    rafPendingRef.current = true;
    window.requestAnimationFrame(drawDraftCanvasNow);
  }, [drawDraftCanvasNow]);

  const clearDraft = useCallback(() => {
    isFreehandDrawingRef.current = false;
    draggingDraftVertexRef.current = null;
    activeMultiPointRef.current = null;
    firstPointerDraftRevertRef.current = null;
    pendingPinRef.current = null;
    draftPointsRef.current = [];
    draftCursorRef.current = null;
    setRulerActive(false);
    onDraftCountChange?.(0);
    scheduleDraftDraw();
  }, [onDraftCountChange, scheduleDraftDraw]);

  const undoDraftVertex = useCallback((): boolean => {
    if (draftPointsRef.current.length === 0) return false;
    draggingDraftVertexRef.current = null;
    draftPointsRef.current = draftPointsRef.current.slice(0, -1);
    onDraftCountChange?.(draftPointsRef.current.length);
    if (draftPointsRef.current.length === 0) {
      draftCursorRef.current = null;
      setRulerActive(false);
    }
    scheduleDraftDraw();
    return true;
  }, [onDraftCountChange, scheduleDraftDraw]);

  const finishDraft = useCallback(() => {
    if (
      tool === 'select' ||
      tool === 'pin' ||
      tool === 'stamp' ||
      tool === 'label' ||
      tool === 'eraser' ||
      isFreehandTool
    ) {
      clearDraft();
      return;
    }
    const pts = [...draftPointsRef.current];
    const minPts = tool === 'polygon' ? 3 : 2;
    clearDraft();
    if (pts.length >= minPts) {
      onCommitStroke(tool, pts);
    }
  }, [clearDraft, onCommitStroke, tool]);

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoomBy(1.25),
      zoomOut: () => zoomBy(0.8),
      fitToView,
      centerOnNorm,
      finishDraft,
      cancelDraft: clearDraft,
      undoDraftVertex,
    }),
    [centerOnNorm, clearDraft, finishDraft, fitToView, undoDraftVertex, zoomBy],
  );

  // Load base map image from OPFS and always revoke object URLs on cleanup
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    if (!baseMediaOpfsPath) {
      setBgImageUrl(null);
      return;
    }

    void mediaStore.getObjectUrl(baseMediaOpfsPath).then((url) => {
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      createdUrl = url;
      setBgImageUrl(url);
    });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [baseMediaOpfsPath]);

  // Fit viewport only when switching maps or dimensions (never on tool/tab switch)
  useEffect(() => {
    const key = `${map.id}:${mapWidth}x${mapHeight}`;
    if (lastFittedMapKeyRef.current === key) return;
    lastFittedMapKeyRef.current = key;
    fitToView();
    clearDraft();
  }, [map.id, mapWidth, mapHeight, fitToView, clearDraft]);

  useEffect(() => {
    return () => {
      if (touchHoldPanTimerRef.current !== null) {
        window.clearTimeout(touchHoldPanTimerRef.current);
      }
    };
  }, []);

  // Clear in-progress draft when switching tools or region mode
  useEffect(() => {
    clearDraft();
  }, [tool, regionMode, clearDraft]);

  // Keyboard shortcuts for multi-point draft tools
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (draftPointsRef.current.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable) ||
        Boolean(document.querySelector('[role="dialog"]'))
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        clearDraft();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        finishDraft();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        draftPointsRef.current.pop();
        onDraftCountChange?.(draftPointsRef.current.length);
        if (draftPointsRef.current.length === 0) setRulerActive(false);
        scheduleDraftDraw();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearDraft, finishDraft, onDraftCountChange, scheduleDraftDraw]);

  const clientToNorm = useCallback(
    (clientX: number, clientY: number): StrokePoint | null => {
      const container = containerRef.current;
      if (!container) return null;
      const rect = container.getBoundingClientRect();
      const { x, y, scale } = viewportRef.current;
      const localX = (clientX - rect.left - x) / scale;
      const localY = (clientY - rect.top - y) / scale;
      return {
        x: clampNorm(localX / mapWidth),
        y: clampNorm(localY / mapHeight),
      };
    },
    [mapHeight, mapWidth],
  );

  const findErasableStrokeId = useCallback(
    (norm: StrokePoint): string | null => {
      const scale = viewportRef.current.scale;
      const px = norm.x * mapWidth * scale;
      const py = norm.y * mapHeight * scale;

      for (let i = strokes.length - 1; i >= 0; i -= 1) {
        const stroke = strokes[i];
        if (!stroke || stroke.points.length === 0) continue;
        const meta = getStrokeMeta(overlayMeta, stroke.id, stroke.overridesStrokeId);
        if (stroke.tool === 'polygon' && meta?.kind !== 'stamp' && meta?.kind !== 'label') continue;
        if (!isZoomTierVisible(meta?.zoomTier, scale, showAllZoomTiers, fitScaleRef.current)) {
          continue;
        }
        const threshold =
          meta?.kind === 'stamp' || meta?.kind === 'label'
            ? Math.max(22, (meta.kind === 'stamp' ? STAMP_SIZE_PX[meta.stampSize ?? 'm'] : 28) * 0.65 * scale)
            : Math.max(14, stroke.strokeWidth * scale + 10);

        for (let j = 0; j < stroke.points.length; j += 1) {
          const a = stroke.points[j];
          if (!a) continue;
          const ax = a.x * mapWidth * scale;
          const ay = a.y * mapHeight * scale;
          const b = stroke.points[j + 1];
          if (!b) {
            if (Math.hypot(px - ax, py - ay) <= threshold) return stroke.id;
            continue;
          }
          const bx = b.x * mapWidth * scale;
          const by = b.y * mapHeight * scale;
          const dx = bx - ax;
          const dy = by - ay;
          const lenSq = dx * dx + dy * dy;
          const t = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq)) : 0;
          const dist = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
          if (dist <= threshold) return stroke.id;
        }
      }
      return null;
    },
    [mapHeight, mapWidth, overlayMeta, showAllZoomTiers, strokes],
  );

  const cancelTouchHoldTimer = useCallback(() => {
    if (touchHoldPanTimerRef.current !== null) {
      window.clearTimeout(touchHoldPanTimerRef.current);
      touchHoldPanTimerRef.current = null;
    }
    touchHoldOriginRef.current = null;
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container) return;

    if (e.button === 2) {
      cancelTouchHoldTimer();
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      rightClickPanRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origX: viewportRef.current.x,
        origY: viewportRef.current.y,
        moved: false,
      };
      return;
    }

    activePointersRef.current.set(e.pointerId, {
      x: e.clientX,
      y: e.clientY,
      pointerType: e.pointerType,
    });

    try {
      container.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events
    }

    // Two-finger pinch-zoom / pan
    if (activePointersRef.current.size >= 2) {
      cancelTouchHoldTimer();
      pendingPinRef.current = null;
      if (isFreehandDrawingRef.current) {
        clearDraft();
      }
      if (firstPointerDraftRevertRef.current) {
        const revert = firstPointerDraftRevertRef.current;
        firstPointerDraftRevertRef.current = null;
        draftPointsRef.current = draftPointsRef.current.slice(0, revert.prevCount);
        activeMultiPointRef.current = null;
        draggingDraftVertexRef.current = null;
        draftCursorRef.current = null;
        onDraftCountChange?.(draftPointsRef.current.length);
        if (draftPointsRef.current.length === 0) setRulerActive(false);
        scheduleDraftDraw();
      }
      panAnchorRef.current = null;
      const pts = Array.from(activePointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      if (p0 && p1) {
        const rect = container.getBoundingClientRect();
        pinchAnchorRef.current = {
          dist: Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y)),
          midX: (p0.x + p1.x) / 2 - rect.left,
          midY: (p0.y + p1.y) / 2 - rect.top,
          origViewport: { ...viewportRef.current },
        };
      }
      return;
    }

    const isMiddleButton = e.button === 1;
    const isTouchIgnoredByPenOnly =
      penOnly &&
      e.pointerType === 'touch' &&
      tool !== 'select' &&
      tool !== 'pin' &&
      tool !== 'stamp' &&
      tool !== 'label';

    if (placingVectorPlace && tool === 'select' && !isMiddleButton) {
      const norm = clientToNorm(e.clientX, e.clientY);
      if (!norm) return;
      pendingPinRef.current = {
        pointerId: e.pointerId,
        xNorm: norm.x,
        yNorm: norm.y,
        startX: e.clientX,
        startY: e.clientY,
      };
      return;
    }

    if (tool === 'select' || isMiddleButton || isTouchIgnoredByPenOnly) {
      panAnchorRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origX: viewportRef.current.x,
        origY: viewportRef.current.y,
        moved: false,
      };
      return;
    }

    const norm = clientToNorm(e.clientX, e.clientY);
    if (!norm) return;

    // Tablet/touch: brief tap-and-hold (320ms without moving) pans the canvas until released
    cancelTouchHoldTimer();
    if (e.pointerType === 'touch') {
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      touchHoldOriginRef.current = { pointerId, startX, startY };
      touchHoldPanTimerRef.current = window.setTimeout(() => {
        touchHoldPanTimerRef.current = null;
        touchHoldOriginRef.current = null;
        if (!activePointersRef.current.has(pointerId) || activePointersRef.current.size !== 1) {
          return;
        }
        pendingPinRef.current = null;
        isErasingRef.current = false;
        if (isFreehandDrawingRef.current) {
          isFreehandDrawingRef.current = false;
          draftPointsRef.current = [];
          scheduleDraftDraw();
        }
        if (firstPointerDraftRevertRef.current?.pointerId === pointerId) {
          const revert = firstPointerDraftRevertRef.current;
          firstPointerDraftRevertRef.current = null;
          draftPointsRef.current = draftPointsRef.current.slice(0, revert.prevCount);
          activeMultiPointRef.current = null;
          draggingDraftVertexRef.current = null;
          draftCursorRef.current = null;
          onDraftCountChange?.(draftPointsRef.current.length);
          if (draftPointsRef.current.length === 0) setRulerActive(false);
          scheduleDraftDraw();
        }
        panAnchorRef.current = {
          pointerId,
          startX,
          startY,
          origX: viewportRef.current.x,
          origY: viewportRef.current.y,
          moved: true,
        };
      }, 320);
    }

    if (tool === 'eraser') {
      isErasingRef.current = true;
      erasedInSwipeRef.current.clear();
      const hitId = findErasableStrokeId(norm);
      if (hitId && !erasedInSwipeRef.current.has(hitId)) {
        erasedInSwipeRef.current.add(hitId);
        onEraseStroke?.(hitId);
      }
      return;
    }

    if (tool === 'pin' || tool === 'stamp' || tool === 'label') {
      pendingPinRef.current = {
        pointerId: e.pointerId,
        xNorm: norm.x,
        yNorm: norm.y,
        startX: e.clientX,
        startY: e.clientY,
      };
      return;
    }

    if (isFreehandTool) {
      isFreehandDrawingRef.current = true;
      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? clampNorm(e.pressure) : undefined;
      draftPointsRef.current = [pressure !== undefined ? { ...norm, p: pressure } : norm];
      scheduleDraftDraw();
      return;
    }

    // Multi-point tools: polyline, polygon, ruler
    // Check if user tapped/clicked near an existing corner so they can drag to reshape it
    const scale = viewportRef.current.scale;
    let hitIdx: number | null = null;
    let bestDist = 16;
    for (let i = 0; i < draftPointsRef.current.length; i += 1) {
      const pt = draftPointsRef.current[i];
      if (!pt) continue;
      const distPx = Math.hypot((pt.x - norm.x) * mapWidth * scale, (pt.y - norm.y) * mapHeight * scale);
      if (distPx <= bestDist) {
        bestDist = distPx;
        hitIdx = i;
      }
    }

    if (hitIdx !== null) {
      draggingDraftVertexRef.current = {
        index: hitIdx,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
      draftCursorRef.current = null;
      scheduleDraftDraw();
      return;
    }

    const prevCount = draftPointsRef.current.length;
    draftPointsRef.current = [...draftPointsRef.current, norm];
    draftCursorRef.current = norm;
    firstPointerDraftRevertRef.current = {
      pointerId: e.pointerId,
      prevCount,
    };
    activeMultiPointRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    onDraftCountChange?.(draftPointsRef.current.length);
    if (tool === 'ruler') setRulerActive(true);
    scheduleDraftDraw();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    // Desktop right-click-and-hold pan
    if (rightClickPanRef.current && rightClickPanRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - rightClickPanRef.current.startX;
      const dy = e.clientY - rightClickPanRef.current.startY;
      if (Math.hypot(dx, dy) > 5) {
        rightClickPanRef.current.moved = true;
      }
      viewportRef.current = {
        ...viewportRef.current,
        x: rightClickPanRef.current.origX + dx,
        y: rightClickPanRef.current.origY + dy,
      };
      applyViewportDom();
      return;
    }

    // Cancel touch-hold pan timer if finger starts drawing/moving immediately
    if (touchHoldOriginRef.current && touchHoldOriginRef.current.pointerId === e.pointerId) {
      if (
        Math.hypot(
          e.clientX - touchHoldOriginRef.current.startX,
          e.clientY - touchHoldOriginRef.current.startY,
        ) > 8
      ) {
        cancelTouchHoldTimer();
      }
    }

    const existing = activePointersRef.current.get(e.pointerId);
    if (existing) {
      existing.x = e.clientX;
      existing.y = e.clientY;
    }

    // 2-finger pinch zoom & pan
    if (activePointersRef.current.size >= 2 && pinchAnchorRef.current) {
      const container = containerRef.current;
      if (!container) return;
      const pts = Array.from(activePointersRef.current.values());
      const p0 = pts[0];
      const p1 = pts[1];
      if (!p0 || !p1) return;

      const rect = container.getBoundingClientRect();
      const newDist = Math.max(1, Math.hypot(p1.x - p0.x, p1.y - p0.y));
      const newMidX = (p0.x + p1.x) / 2 - rect.left;
      const newMidY = (p0.y + p1.y) / 2 - rect.top;

      const anchor = pinchAnchorRef.current;
      const factor = newDist / anchor.dist;
      const zoomed = zoomViewportAroundPoint(
        anchor.origViewport,
        factor,
        anchor.midX,
        anchor.midY,
      );
      viewportRef.current = {
        x: zoomed.x + (newMidX - anchor.midX),
        y: zoomed.y + (newMidY - anchor.midY),
        scale: zoomed.scale,
      };
      applyViewportDom();
      return;
    }

    // Committed stroke corner drag (Browse / select mode)
    if (vectorVertexDragRef.current && vectorVertexDragRef.current.pointerId === e.pointerId) {
      const drag = vectorVertexDragRef.current;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) <= 4) {
        return;
      }
      drag.moved = true;
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm) {
        const nextPts = drag.points.map((pt, i) =>
          i === drag.vertexIndex ? ([norm.x, norm.y] as VectorPoint) : pt,
        );
        drag.points = nextPts;
        setVectorRegionDragOverride({ regionId: drag.regionId, points: nextPts });
      }
      return;
    }

    if (committedVertexDragRef.current && committedVertexDragRef.current.pointerId === e.pointerId) {
      const drag = committedVertexDragRef.current;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) <= 4) {
        return;
      }
      drag.moved = true;
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm) {
        const nextPts = drag.points.map((pt, i) => (i === drag.vertexIndex ? norm : pt));
        drag.points = nextPts;
        setCommittedDragOverride({ strokeId: drag.strokeId, points: nextPts });
      }
      return;
    }

    // Dragging an existing corner in a multi-point draft (Region / Route / Ruler)
    if (draggingDraftVertexRef.current && draggingDraftVertexRef.current.pointerId === e.pointerId) {
      const drag = draggingDraftVertexRef.current;
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5) {
        drag.moved = true;
      }
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm && drag.moved) {
        draftPointsRef.current = draftPointsRef.current.map((pt, i) => (i === drag.index ? norm : pt));
        scheduleDraftDraw();
      }
      return;
    }

    // Dragging out a new line segment in a multi-point tool (tablet / touch / mouse drag)
    if (activeMultiPointRef.current && activeMultiPointRef.current.pointerId === e.pointerId) {
      const drag = activeMultiPointRef.current;
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 10) {
        drag.moved = true;
      }
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm) {
        draftCursorRef.current = norm;
        scheduleDraftDraw();
      }
      return;
    }

    // Single-pointer pan
    if (panAnchorRef.current && panAnchorRef.current.pointerId === e.pointerId) {
      const dx = e.clientX - panAnchorRef.current.startX;
      const dy = e.clientY - panAnchorRef.current.startY;
      if (Math.hypot(dx, dy) > 4) {
        panAnchorRef.current.moved = true;
      }
      viewportRef.current = {
        ...viewportRef.current,
        x: panAnchorRef.current.origX + dx,
        y: panAnchorRef.current.origY + dy,
      };
      applyViewportDom();
      return;
    }

    // Eraser swipe
    if (e.type === 'pointercancel') {
      if (isErasingRef.current) {
        isErasingRef.current = false;
        erasedInSwipeRef.current.clear();
      }
      if (pendingPinRef.current?.pointerId === e.pointerId) {
        pendingPinRef.current = null;
      }
      if (vectorVertexDragRef.current?.pointerId === e.pointerId) {
        vectorVertexDragRef.current = null;
        setVectorRegionDragOverride(null);
      }
      if (committedVertexDragRef.current?.pointerId === e.pointerId) {
        committedVertexDragRef.current = null;
        setCommittedDragOverride(null);
      }
      if (draggingDraftVertexRef.current?.pointerId === e.pointerId) {
        draggingDraftVertexRef.current = null;
      }
      if (activeMultiPointRef.current?.pointerId === e.pointerId) {
        activeMultiPointRef.current = null;
        draftCursorRef.current = null;
        scheduleDraftDraw();
      }
      if (panAnchorRef.current?.pointerId === e.pointerId) {
        panAnchorRef.current = null;
      }
      if (isFreehandDrawingRef.current) {
        isFreehandDrawingRef.current = false;
        draftPointsRef.current = [];
        scheduleDraftDraw();
      }
      return;
    }

    if (isErasingRef.current) {
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm) {
        const hitId = findErasableStrokeId(norm);
        if (hitId && !erasedInSwipeRef.current.has(hitId)) {
          erasedInSwipeRef.current.add(hitId);
          onEraseStroke?.(hitId);
        }
      }
      return;
    }

    // Freehand drawing
    if (isFreehandDrawingRef.current) {
      const norm = clientToNorm(e.clientX, e.clientY);
      if (!norm) return;
      const pts = draftPointsRef.current;
      const prev = pts[pts.length - 1];
      const minDelta = 1.5 / (viewportRef.current.scale * Math.max(mapWidth, mapHeight));
      if (!prev || Math.hypot(norm.x - prev.x, norm.y - prev.y) >= minDelta) {
        const pressure =
          e.pointerType === 'pen' && e.pressure > 0 ? clampNorm(e.pressure) : undefined;
        pts.push(pressure !== undefined ? { ...norm, p: pressure } : norm);
        scheduleDraftDraw();
      }
      return;
    }

    // Rubber-band preview for multi-point tools
    if (
      !isFreehandTool &&
      (tool === 'polyline' || tool === 'polygon' || tool === 'ruler') &&
      draftPointsRef.current.length > 0
    ) {
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm) {
        draftCursorRef.current = norm;
        scheduleDraftDraw();
      }
      return;
    }

    // Subtle region polygon hover highlight in Browse mode (never blocks panning)
    if (
      tool === 'select' &&
      !placingVectorPlace &&
      !connectingFromNodeId &&
      vectorData &&
      vectorVisibility?.enabled &&
      vectorVisibility.borders
    ) {
      const norm = clientToNorm(e.clientX, e.clientY);
      if (norm) {
        const hit = findVectorRegionAtPoint(vectorData, norm.x, norm.y, {
          zoomScale: viewportRef.current.scale,
          fitScale: fitScaleRef.current,
          showAllTiers: showAllZoomTiers,
          selectedRegionId: selectedVectorTarget?.kind === 'region' ? selectedVectorTarget.id : null,
        });
        const nextId = hit?.id ?? null;
        setHoveredRegionId((prev) => (prev === nextId ? prev : nextId));
      }
    } else if (hoveredRegionId !== null) {
      setHoveredRegionId(null);
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (container) {
      try {
        if (container.hasPointerCapture(e.pointerId)) {
          container.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
    }

    if (rightClickPanRef.current && rightClickPanRef.current.pointerId === e.pointerId) {
      if (rightClickPanRef.current.moved) {
        suppressNextContextMenuRef.current = true;
      }
      rightClickPanRef.current = null;
      return;
    }

    if (touchHoldOriginRef.current?.pointerId === e.pointerId) {
      cancelTouchHoldTimer();
    }

    activePointersRef.current.delete(e.pointerId);

    if (activePointersRef.current.size < 2 && pinchAnchorRef.current) {
      pinchAnchorRef.current = null;
      syncZoomDisplay();
    }

    if (e.type === 'pointercancel') {
      if (isErasingRef.current) {
        isErasingRef.current = false;
        erasedInSwipeRef.current.clear();
      }
      if (pendingPinRef.current?.pointerId === e.pointerId) {
        pendingPinRef.current = null;
      }
      if (vectorVertexDragRef.current?.pointerId === e.pointerId) {
        vectorVertexDragRef.current = null;
        setVectorRegionDragOverride(null);
      }
      if (committedVertexDragRef.current?.pointerId === e.pointerId) {
        committedVertexDragRef.current = null;
        setCommittedDragOverride(null);
      }
      if (draggingDraftVertexRef.current?.pointerId === e.pointerId) {
        draggingDraftVertexRef.current = null;
      }
      if (activeMultiPointRef.current?.pointerId === e.pointerId) {
        activeMultiPointRef.current = null;
        draftCursorRef.current = null;
        scheduleDraftDraw();
      }
      if (panAnchorRef.current?.pointerId === e.pointerId) {
        panAnchorRef.current = null;
      }
      if (isFreehandDrawingRef.current) {
        isFreehandDrawingRef.current = false;
        draftPointsRef.current = [];
        scheduleDraftDraw();
      }
      return;
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      erasedInSwipeRef.current.clear();
      return;
    }

    if (firstPointerDraftRevertRef.current?.pointerId === e.pointerId) {
      firstPointerDraftRevertRef.current = null;
    }

    if (pendingPinRef.current && pendingPinRef.current.pointerId === e.pointerId) {
      const pending = pendingPinRef.current;
      pendingPinRef.current = null;
      if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) <= 12) {
        if (placingVectorPlace && tool === 'select') {
          onPlaceVectorNode?.(pending.xNorm, pending.yNorm);
        } else if (tool === 'stamp') {
          onPlaceStamp?.(pending.xNorm, pending.yNorm);
        } else if (tool === 'label') {
          onPlaceLabel?.(pending.xNorm, pending.yNorm);
        } else {
          onPlacePin(pending.xNorm, pending.yNorm);
        }
      }
      return;
    }

    if (vectorVertexDragRef.current && vectorVertexDragRef.current.pointerId === e.pointerId) {
      const drag = vectorVertexDragRef.current;
      vectorVertexDragRef.current = null;
      setVectorRegionDragOverride(null);
      if (drag.moved) {
        onUpdateVectorRegionPolygon?.(drag.regionId, drag.points);
      }
      return;
    }

    if (committedVertexDragRef.current && committedVertexDragRef.current.pointerId === e.pointerId) {
      const drag = committedVertexDragRef.current;
      committedVertexDragRef.current = null;
      setCommittedDragOverride(null);
      if (drag.moved) {
        onUpdateStrokePoints?.(drag.strokeId, drag.points);
      }
      return;
    }

    if (draggingDraftVertexRef.current && draggingDraftVertexRef.current.pointerId === e.pointerId) {
      const drag = draggingDraftVertexRef.current;
      draggingDraftVertexRef.current = null;
      if (!drag.moved && tool === 'polygon' && drag.index === 0 && draftPointsRef.current.length >= 3) {
        finishDraft();
      }
      return;
    }

    if (activeMultiPointRef.current && activeMultiPointRef.current.pointerId === e.pointerId) {
      const drag = activeMultiPointRef.current;
      activeMultiPointRef.current = null;
      const endNorm = clientToNorm(e.clientX, e.clientY) ?? draftCursorRef.current;
      if (drag.moved && endNorm) {
        const last = draftPointsRef.current[draftPointsRef.current.length - 1];
        const movedEnough =
          !last || Math.hypot(endNorm.x - last.x, endNorm.y - last.y) > 0.002;
        if (movedEnough) {
          draftPointsRef.current = [...draftPointsRef.current, endNorm];
          onDraftCountChange?.(draftPointsRef.current.length);
        }
      }
      if (e.pointerType !== 'mouse' || drag.moved) {
        draftCursorRef.current = null;
      }
      scheduleDraftDraw();
      return;
    }

    if (panAnchorRef.current && panAnchorRef.current.pointerId === e.pointerId) {
      const wasTap = !panAnchorRef.current.moved;
      panAnchorRef.current = null;
      if (wasTap && tool === 'select') {
        if (
          !connectingFromNodeId &&
          vectorData &&
          vectorVisibility?.enabled &&
          vectorVisibility.borders
        ) {
          const norm = clientToNorm(e.clientX, e.clientY);
          if (norm) {
            const hitRegion = findVectorRegionAtPoint(vectorData, norm.x, norm.y, {
              zoomScale: viewportRef.current.scale,
              fitScale: fitScaleRef.current,
              showAllTiers: showAllZoomTiers,
              selectedRegionId:
                selectedVectorTarget?.kind === 'region' ? selectedVectorTarget.id : null,
            });
            if (hitRegion) {
              onSelectPin(null);
              onSelectStroke(null);
              onSelectVectorTarget?.({ kind: 'region', id: hitRegion.id });
              return;
            }
          }
        }
        onSelectPin(null);
        onSelectStroke(null);
        onSelectVectorTarget?.(null);
      }
      return;
    }

    if (isFreehandDrawingRef.current) {
      isFreehandDrawingRef.current = false;
      const rawPts = [...draftPointsRef.current];
      draftPointsRef.current = [];
      scheduleDraftDraw();
      const simplified = simplifyStrokePoints(rawPts, 0.0012);
      if (isFreeformPolygon) {
        if (simplified.length >= 3) {
          onCommitStroke('polygon', simplified);
        }
      } else if (simplified.length >= 2) {
        onCommitStroke('freehand', simplified);
      }
    }
  };

  const handleDoubleClick = () => {
    if (!isFreehandTool && (tool === 'polyline' || tool === 'polygon' || tool === 'ruler')) {
      finishDraft();
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (suppressNextContextMenuRef.current) {
      suppressNextContextMenuRef.current = false;
      return;
    }
    if (!isFreehandTool && (tool === 'polyline' || tool === 'polygon' || tool === 'ruler')) {
      if (draftPointsRef.current.length > 0) {
        finishDraft();
      }
      return;
    }
    if (tool === 'select') {
      onSelectPin(null);
      onSelectStroke(null);
      onSelectVectorTarget?.(null);
    }
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      viewportRef.current = zoomViewportAroundPoint(viewportRef.current, factor, anchorX, anchorY);
      applyViewportDom();

      if (wheelSyncTimerRef.current !== null) {
        window.clearTimeout(wheelSyncTimerRef.current);
      }
      wheelSyncTimerRef.current = window.setTimeout(() => {
        syncZoomDisplay();
        wheelSyncTimerRef.current = null;
      }, 120);
    };

    container.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', onWheel);
      if (wheelSyncTimerRef.current !== null) {
        window.clearTimeout(wheelSyncTimerRef.current);
        wheelSyncTimerRef.current = null;
      }
    };
  }, [applyViewportDom, syncZoomDisplay]);

  const cursorClass =
    placingVectorPlace || connectingFromNodeId
      ? 'cursor-crosshair'
      : tool === 'select'
        ? 'cursor-grab active:cursor-grabbing'
        : 'cursor-crosshair';

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onPointerLeave={() => {
        if (hoveredRegionId !== null) setHoveredRegionId(null);
      }}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      style={{ touchAction: 'none' }}
      className={`relative h-full w-full select-none overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-bg)] ${cursorClass}`}
    >
      {/* Transformed Map Stage */}
      <div
        ref={stageRef}
        style={{
          width: `${mapWidth}px`,
          height: `${mapHeight}px`,
          transformOrigin: '0 0',
        }}
        className="relative shadow-lg"
      >
        {/* Base Map Image or Calm Cartographic Grid */}
        {bgImageUrl ? (
          <img
            src={bgImageUrl}
            alt={map.title}
            draggable={false}
            className="pointer-events-none h-full w-full select-none object-fill"
          />
        ) : (
          <div
            className="pointer-events-none h-full w-full border border-[var(--ww-border)] bg-[var(--ww-surface)]"
            style={{
              backgroundImage:
                'linear-gradient(to right, color-mix(in srgb, var(--ww-border) 45%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, var(--ww-border) 45%, transparent) 1px, transparent 1px)',
              backgroundSize: '64px 64px',
            }}
          />
        )}

        {/* Live Interactive Vector World Overlay (under user strokes & pins) */}
        {vectorData && vectorVisibility && (
          <VectorOverlayLayer
            vectorData={vectorData}
            visibility={vectorVisibility}
            zoomScale={zoomScale}
            fitScale={fitScale}
            showAllZoomTiers={showAllZoomTiers}
            mapWidth={mapWidth}
            mapHeight={mapHeight}
            interactive={tool === 'select' && !placingVectorPlace}
            entitiesById={entitiesById}
            selectedTarget={selectedVectorTarget}
            hoveredRegionId={tool === 'select' && !placingVectorPlace ? hoveredRegionId : null}
            editingRegionId={tool === 'select' ? editingVectorRegionId : null}
            regionPolygonOverride={vectorRegionDragOverride}
            connectingFromNodeId={connectingFromNodeId}
            onSelectTarget={(target) => {
              if (target) {
                onSelectPin(null);
                onSelectStroke(null);
              }
              onSelectVectorTarget?.(target);
            }}
            onStartRegionVertexDrag={(regionId, vertexIndex, e) => {
              const targetRegion = vectorData.regions.find((r) => r.id === regionId);
              if (!targetRegion?.polygon || targetRegion.polygon.length < 3) return;
              try {
                containerRef.current?.setPointerCapture(e.pointerId);
              } catch {
                // Ignore
              }
              vectorVertexDragRef.current = {
                regionId,
                vertexIndex,
                pointerId: e.pointerId,
                startX: e.clientX,
                startY: e.clientY,
                moved: false,
                points: targetRegion.polygon.map((p) => [p[0], p[1]] as VectorPoint),
              };
              setVectorRegionDragOverride({
                regionId,
                points: targetRegion.polygon.map((p) => [p[0], p[1]] as VectorPoint),
              });
            }}
          />
        )}

        {/* Committed Strokes (memoized) */}
        <CommittedStrokesLayer
          strokes={
            committedDragOverride
              ? strokes.map((s) =>
                  s.id === committedDragOverride.strokeId
                    ? { ...s, points: committedDragOverride.points }
                    : s,
                )
              : strokes
          }
          overlayMeta={overlayMeta}
          zoomScale={zoomScale}
          fitScale={fitScale}
          showAllZoomTiers={showAllZoomTiers}
          mapWidth={mapWidth}
          mapHeight={mapHeight}
          scaleValue={map.scaleValue}
          scaleUnits={map.scaleUnits}
          selectedStrokeId={selectedStrokeId}
          interactive={tool === 'select' && !placingVectorPlace && !connectingFromNodeId}
          onSelectStroke={(id) => {
            onSelectPin(null);
            onSelectVectorTarget?.(null);
            onSelectStroke(id);
          }}
          onStartVertexDrag={(strokeId, vertexIndex, e) => {
            const targetStroke = strokes.find((s) => s.id === strokeId);
            if (!targetStroke) return;
            try {
              containerRef.current?.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
            committedVertexDragRef.current = {
              strokeId,
              vertexIndex,
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
              points: [...targetStroke.points],
            };
            setCommittedDragOverride({ strokeId, points: [...targetStroke.points] });
          }}
          onStartPointDrag={(strokeId, e) => {
            const targetStroke = strokes.find((s) => s.id === strokeId);
            if (!targetStroke || targetStroke.points.length === 0) return;
            onSelectPin(null);
            onSelectVectorTarget?.(null);
            onSelectStroke(strokeId);
            try {
              containerRef.current?.setPointerCapture(e.pointerId);
            } catch {
              // Ignore
            }
            committedVertexDragRef.current = {
              strokeId,
              vertexIndex: 0,
              pointerId: e.pointerId,
              startX: e.clientX,
              startY: e.clientY,
              moved: false,
              points: [...targetStroke.points],
            };
            setCommittedDragOverride({ strokeId, points: [...targetStroke.points] });
          }}
        />

        {/* In-progress Stylus/Pointer Draft Canvas */}
        <canvas
          ref={draftCanvasRef}
          width={canvasW}
          height={canvasH}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Pins Layer (memoized) */}
        <PinsLayer
          pins={pins}
          entitiesById={entitiesById}
          overlayMeta={overlayMeta}
          zoomScale={zoomScale}
          fitScale={fitScale}
          showAllZoomTiers={showAllZoomTiers}
          selectedPinId={selectedPinId}
          interactive={tool === 'select' && !placingVectorPlace && !connectingFromNodeId}
          onSelectPin={(id) => {
            onSelectStroke(null);
            onSelectVectorTarget?.(null);
            onSelectPin(id);
          }}
          onOpenPinTarget={onOpenPinTarget}
        />
      </div>

      {/* Live Ruler Distance Pill */}
      {rulerActive && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]/95 px-3 py-1 text-xs font-semibold text-[var(--ww-text)] shadow-sm">
          Distance: <span ref={rulerReadoutRef}>0 {map.scaleUnits}</span>
        </div>
      )}
    </div>
  );
});
