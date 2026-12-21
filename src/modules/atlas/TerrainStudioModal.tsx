import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Dices,
  Eraser,
  Maximize2,
  Mountain,
  Paintbrush,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Trees,
  Undo2,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { mediaStore } from '../../core/media';
import { upsertMediaAssetRecord } from '../entities';
import { Button } from '../../shared';
import { generateRandomSeed } from './proceduralNoise';
import {
  applySculptBrush,
  bakeTerrainToBlob,
  cloneSculptMask,
  createDefaultTerrainRecipe,
  createEmptySculptMask,
  decodeSculptMask,
  detectOrientationFromDimensions,
  encodeSculptMask,
  generateTerrainField,
  getOrientationMeta,
  hasSculptMaskEdits,
  renderTerrainToCanvas,
  TERRAIN_ORIENTATIONS,
  TERRAIN_STYLES,
  TERRAIN_TEMPLATES,
  type SculptBrushId,
  type TerrainOrientationId,
  type TerrainRecipe,
  type TerrainSculptMask,
  type TerrainSliders,
  type TerrainStyleId,
  type TerrainTemplateId,
} from './proceduralTerrain';
import type { MapRecord } from './types';

export interface TerrainStudioModalProps {
  open: boolean;
  worldId: string;
  activeMap: MapRecord | null;
  initialRecipe?: TerrainRecipe | null;
  defaultMapTitle?: string;
  defaultWidth?: number;
  defaultHeight?: number;
  defaultStyle?: TerrainStyleId;
  onClose: () => void;
  onCreateNewMap: (
    mediaId: string,
    title: string,
    width: number,
    height: number,
    recipe: TerrainRecipe,
  ) => Promise<void>;
  onApplyAsBaseImage?: (
    mediaId: string,
    width: number,
    height: number,
    recipe: TerrainRecipe,
  ) => Promise<void>;
}

type StudioMode = 'scratch' | 'sculpt';

const SCULPT_BRUSHES: ReadonlyArray<{
  id: SculptBrushId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'raise-land', label: 'Raise Land', hint: 'Lift terrain above sea level', icon: Paintbrush },
  { id: 'carve-water', label: 'Carve Water', hint: 'Carve bays, lakes & straits', icon: Waves },
  { id: 'raise-peak', label: 'Raise Peak', hint: 'Sculpt mountain ridges & peaks', icon: Mountain },
  { id: 'paint-forest', label: 'Paint Forest', hint: 'Boost lush woodland coverage', icon: Trees },
];

const SLIDER_DEFS: ReadonlyArray<{
  key: keyof TerrainSliders;
  label: string;
  low: string;
  high: string;
}> = [
  { key: 'seaLevel', label: 'Sea Level', low: 'Dry', high: 'Oceanic' },
  { key: 'roughness', label: 'Roughness', low: 'Smooth', high: 'Jagged' },
  { key: 'mountains', label: 'Mountains', low: 'Flatlands', high: 'Alpine' },
  { key: 'moisture', label: 'Moisture', low: 'Arid', high: 'Lush' },
  { key: 'rivers', label: 'Rivers', low: 'None', high: 'Many' },
];

const MAX_UNDO_STEPS = 20;

export function TerrainStudioModal({
  open,
  worldId,
  activeMap,
  initialRecipe,
  defaultMapTitle,
  defaultWidth,
  defaultHeight,
  defaultStyle,
  onClose,
  onCreateNewMap,
  onApplyAsBaseImage,
}: TerrainStudioModalProps): React.JSX.Element | null {
  const [studioMode, setStudioMode] = useState<StudioMode>('scratch');
  const [recipe, setRecipe] = useState<TerrainRecipe>(() => createDefaultTerrainRecipe());
  const [mapTitle, setMapTitle] = useState('');
  const [activeBrush, setActiveBrush] = useState<SculptBrushId>('raise-land');
  const [brushSize, setBrushSize] = useState(14); // 4..30 -> maps to radiusNorm
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [savingAction, setSavingAction] = useState<'new-map' | 'apply-base' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sculpt mask & undo state (stored in refs for zero-lag painting + version counter to trigger rAF redraw)
  const sculptMaskRef = useRef<TerrainSculptMask>(createEmptySculptMask(256, 160));
  const undoStackRef = useRef<TerrainSculptMask[]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [hasSculptEdits, setHasSculptEdits] = useState(false);
  const [sculptRevision, setSculptRevision] = useState(0);

  // Canvas & pan/zoom viewport state
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const isSculptDraggingRef = useRef(false);
  const lastRiversRef = useRef<ReturnType<typeof generateTerrainField>['rivers']>([]);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [spacePressed, setSpacePressed] = useState(false);
  const [hoverBrushPos, setHoverBrushPos] = useState<{
    x: number;
    y: number;
    diameter: number;
  } | null>(null);

  const interactionRef = useRef<{
    mode: 'none' | 'pan' | 'sculpt' | 'pinch';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    pointers: Map<number, { x: number; y: number }>;
    pinchStartDist: number;
    pinchStartZoom: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    pointers: new Map(),
    pinchStartDist: 0,
    pinchStartZoom: 1,
  });

  // Initialize state when opened
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavingAction(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setStudioMode('scratch');
    setSidebarOpen(true);

    if (initialRecipe) {
      const orient = getOrientationMeta(initialRecipe.orientation);
      setRecipe({
        ...initialRecipe,
        sliders: { ...initialRecipe.sliders },
      });
      const decoded = decodeSculptMask(
        initialRecipe.sculptMask,
        orient.gridWidth,
        orient.gridHeight,
      );
      sculptMaskRef.current = decoded;
      undoStackRef.current = [];
      setUndoCount(0);
      setHasSculptEdits(hasSculptMaskEdits(decoded));
      setSculptRevision((r) => r + 1);
      setMapTitle(activeMap?.title ?? defaultMapTitle?.trim() ?? 'Procedural Map');
      return;
    }

    const defaultOrient =
      defaultWidth && defaultHeight
        ? detectOrientationFromDimensions(defaultWidth, defaultHeight)
        : activeMap
          ? detectOrientationFromDimensions(activeMap.width, activeMap.height)
          : 'landscape';

    const freshRecipe = createDefaultTerrainRecipe({
      seed: generateRandomSeed(),
      orientation: defaultOrient,
      ...(defaultStyle ? { style: defaultStyle } : {}),
    });
    const orient = getOrientationMeta(freshRecipe.orientation);
    setRecipe(freshRecipe);
    sculptMaskRef.current = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    undoStackRef.current = [];
    setUndoCount(0);
    setHasSculptEdits(false);
    setSculptRevision((r) => r + 1);
    setMapTitle(
      defaultMapTitle?.trim() ||
        (activeMap ? `${activeMap.title} — Terrain` : 'New World Map'),
    );
  }, [open, initialRecipe, activeMap, defaultMapTitle, defaultWidth, defaultHeight, defaultStyle]);

  // Keyboard shortcuts: Space for pan in sculpt mode, Ctrl+Z for sculpt undo, Escape to close
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpacePressed(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (undoStackRef.current.length > 0) {
          e.preventDefault();
          const prev = undoStackRef.current.pop();
          if (prev) {
            sculptMaskRef.current = prev;
            setUndoCount(undoStackRef.current.length);
            setHasSculptEdits(hasSculptMaskEdits(prev));
            setSculptRevision((r) => r + 1);
          }
        }
      } else if (e.key === 'Escape') {
        onClose();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [open, onClose]);

  // Live rAF-throttled terrain preview redraw
  useEffect(() => {
    if (!open) return;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const orient = getOrientationMeta(recipe.orientation);
      // Preview canvas resolution: 3x internal grid (crisp vector rivers/mountains, instant redraw)
      const previewW = orient.gridWidth * 3;
      const previewH = orient.gridHeight * 3;
      if (canvas.width !== previewW) canvas.width = previewW;
      if (canvas.height !== previewH) canvas.height = previewH;

      if (!scratchCanvasRef.current) {
        scratchCanvasRef.current = document.createElement('canvas');
      }

      const mask =
        sculptMaskRef.current.width === orient.gridWidth &&
        sculptMaskRef.current.height === orient.gridHeight
          ? sculptMaskRef.current
          : null;

      const isDraggingSculpt = isSculptDraggingRef.current;
      const field = generateTerrainField(recipe, mask, { skipRivers: isDraggingSculpt });
      if (isDraggingSculpt) {
        field.rivers = lastRiversRef.current;
      } else {
        lastRiversRef.current = field.rivers;
      }
      renderTerrainToCanvas(canvas, field, recipe.style, recipe.seed, {
        scratchCanvas: scratchCanvasRef.current,
      });
    });

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open, recipe, sculptRevision]);

  const handleOrientationChange = (nextOrient: TerrainOrientationId) => {
    if (nextOrient === recipe.orientation) return;
    const meta = getOrientationMeta(nextOrient);
    // Resample existing sculpt mask if present
    const encoded = encodeSculptMask(sculptMaskRef.current);
    const nextMask = decodeSculptMask(encoded, meta.gridWidth, meta.gridHeight);
    sculptMaskRef.current = nextMask;
    undoStackRef.current = [];
    setUndoCount(0);
    setHasSculptEdits(hasSculptMaskEdits(nextMask));
    setRecipe((prev) => ({ ...prev, orientation: nextOrient }));
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handleSliderChange = (key: keyof TerrainSliders, value: number) => {
    setRecipe((prev) => ({
      ...prev,
      sliders: {
        ...prev.sliders,
        [key]: value,
      },
    }));
  };

  const handleUndoSculpt = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    sculptMaskRef.current = prev;
    setUndoCount(undoStackRef.current.length);
    setHasSculptEdits(hasSculptMaskEdits(prev));
    setSculptRevision((r) => r + 1);
  };

  const handleClearSculpt = () => {
    if (!hasSculptMaskEdits(sculptMaskRef.current)) return;
    undoStackRef.current.push(cloneSculptMask(sculptMaskRef.current));
    if (undoStackRef.current.length > MAX_UNDO_STEPS) {
      undoStackRef.current.shift();
    }
    const orient = getOrientationMeta(recipe.orientation);
    sculptMaskRef.current = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    setUndoCount(undoStackRef.current.length);
    setHasSculptEdits(false);
    setSculptRevision((r) => r + 1);
  };

  const paintAtClientPos = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const normX = (clientX - rect.left) / rect.width;
      const normY = (clientY - rect.top) / rect.height;
      if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return;

      const radiusNorm = brushSize / 160;
      applySculptBrush(sculptMaskRef.current, normX, normY, activeBrush, radiusNorm, 0.22);
      setHasSculptEdits(true);
      setSculptRevision((r) => r + 1);
    },
    [activeBrush, brushSize],
  );

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    setZoom((prev) => Math.max(0.5, Math.min(6, Number((prev * factor).toFixed(3)))));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const inter = interactionRef.current;
    inter.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch zoom
    if (inter.pointers.size === 2) {
      const pts = Array.from(inter.pointers.values());
      inter.mode = 'pinch';
      inter.pinchStartDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      inter.pinchStartZoom = zoom;
      return;
    }

    const shouldSculpt =
      studioMode === 'sculpt' && !spacePressed && e.button === 0 && inter.pointers.size === 1;

    if (shouldSculpt) {
      // Push undo snapshot before stroke
      undoStackRef.current.push(cloneSculptMask(sculptMaskRef.current));
      if (undoStackRef.current.length > MAX_UNDO_STEPS) {
        undoStackRef.current.shift();
      }
      setUndoCount(undoStackRef.current.length);
      inter.mode = 'sculpt';
      isSculptDraggingRef.current = true;
      paintAtClientPos(e.clientX, e.clientY);
      return;
    }

    inter.mode = 'pan';
    inter.startX = e.clientX;
    inter.startY = e.clientY;
    inter.startPanX = pan.x;
    inter.startPanY = pan.y;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    const canvas = previewCanvasRef.current;
    if (vp) {
      const vpRect = vp.getBoundingClientRect();
      const canvasRect = canvas?.getBoundingClientRect();
      const radiusNorm = brushSize / 160;
      const diameter =
        canvasRect && canvasRect.width > 0 && canvasRect.height > 0
          ? Math.max(12, radiusNorm * Math.min(canvasRect.width, canvasRect.height) * 2)
          : Math.max(16, brushSize * 2.2 * zoom);
      setHoverBrushPos({
        x: e.clientX - vpRect.left,
        y: e.clientY - vpRect.top,
        diameter,
      });
    }

    const inter = interactionRef.current;
    if (!inter.pointers.has(e.pointerId)) return;
    inter.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (inter.mode === 'pinch' && inter.pointers.size === 2) {
      const pts = Array.from(inter.pointers.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      if (inter.pinchStartDist > 0) {
        const nextZoom = inter.pinchStartZoom * (dist / inter.pinchStartDist);
        setZoom(Math.max(0.5, Math.min(6, Number(nextZoom.toFixed(3)))));
      }
      return;
    }

    if (inter.mode === 'sculpt') {
      paintAtClientPos(e.clientX, e.clientY);
      return;
    }

    if (inter.mode === 'pan') {
      setPan({
        x: inter.startPanX + (e.clientX - inter.startX),
        y: inter.startPanY + (e.clientY - inter.startY),
      });
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    const inter = interactionRef.current;
    const wasSculpting = inter.mode === 'sculpt';
    inter.pointers.delete(e.pointerId);
    if (inter.pointers.size === 0) {
      inter.mode = 'none';
      if (wasSculpting && isSculptDraggingRef.current) {
        isSculptDraggingRef.current = false;
        // Re-trace rivers cleanly once the sculpt stroke ends
        setSculptRevision((r) => r + 1);
      }
    }
  };

  const bakeAndSave = async (action: 'new-map' | 'apply-base') => {
    if (savingAction !== null) return;
    setSavingAction(action);
    setError(null);

    try {
      const serializedMask = encodeSculptMask(sculptMaskRef.current);
      const finalRecipe: TerrainRecipe = {
        ...recipe,
        sliders: { ...recipe.sliders },
        sculptMask: serializedMask,
      };

      const { blob, width, height } = await bakeTerrainToBlob(finalRecipe, sculptMaskRef.current);
      const stored = await mediaStore.put(blob, {
        kind: 'map',
        generateThumbnail: true,
      });

      if (stored.thumbnail) {
        await upsertMediaAssetRecord({
          id: stored.thumbnail.id,
          worldId,
          kind: 'thumb',
          mimeType: stored.thumbnail.mimeType,
          byteSize: stored.thumbnail.byteSize,
          width: stored.thumbnail.width,
          height: stored.thumbnail.height,
          opfsPath: stored.thumbnail.opfsPath,
          thumbMediaId: null,
          promptUsed: '',
        });
      }

      await upsertMediaAssetRecord({
        id: stored.asset.id,
        worldId,
        kind: 'map',
        mimeType: stored.asset.mimeType,
        byteSize: stored.asset.byteSize,
        width: stored.asset.width ?? width,
        height: stored.asset.height ?? height,
        opfsPath: stored.asset.opfsPath,
        thumbMediaId: stored.thumbnail?.id ?? null,
        promptUsed: `procedural:${finalRecipe.template}:${finalRecipe.style}:seed=${finalRecipe.seed}`,
      });

      const finalWidth = stored.asset.width ?? width;
      const finalHeight = stored.asset.height ?? height;

      if (action === 'apply-base' && onApplyAsBaseImage) {
        await onApplyAsBaseImage(stored.asset.id, finalWidth, finalHeight, finalRecipe);
      } else {
        const finalTitle = mapTitle.trim() || 'Procedural Map';
        await onCreateNewMap(stored.asset.id, finalTitle, finalWidth, finalHeight, finalRecipe);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to bake procedural terrain map.');
    } finally {
      setSavingAction(null);
    }
  };

  if (!open) return null;

  const orientMeta = getOrientationMeta(recipe.orientation);

  return (
    <div
      className="fixed inset-0 z-50 flex h-dvh w-screen flex-col overflow-hidden bg-[var(--ww-bg)] text-[var(--ww-text)]"
      role="dialog"
      aria-modal="true"
      aria-label="Procedural Terrain Studio"
    >
      {/* Slim Top Studio Bar */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--ww-border)] bg-[var(--ww-surface)] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Mountain className="h-5 w-5 shrink-0 text-[var(--ww-accent)]" />
          <div className="min-w-0">
            <h2 className="truncate font-literary text-base font-semibold">
              {initialRecipe ? 'Edit Procedural Terrain' : 'Procedural Terrain Studio'}
            </h2>
            <p className="hidden truncate text-[11px] text-[var(--ww-text-muted)] sm:block">
              100% offline, instant &amp; zero-AI · Bakes to {orientMeta.bakeWidth}×{orientMeta.bakeHeight}px flat map
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSidebarOpen((prev) => !prev)}
            title={sidebarOpen ? 'Hide controls' : 'Show controls'}
            className="flex items-center gap-1.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs font-medium text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            {sidebarOpen ? (
              <>
                <PanelRightClose className="hidden h-3.5 w-3.5 lg:block" />
                <ChevronDown className="h-3.5 w-3.5 lg:hidden" />
                <span className="hidden sm:inline">Hide Controls</span>
              </>
            ) : (
              <>
                <PanelRightOpen className="hidden h-3.5 w-3.5 lg:block" />
                <ChevronUp className="h-3.5 w-3.5 lg:hidden" />
                <span className="hidden sm:inline">Controls</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Terrain Studio"
            className="rounded-xl p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Workspace: Full-Bleed Live Preview + Collapsible Controls */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Live Pan/Zoom Canvas Viewport (~75-80% width on desktop) */}
        <div
          ref={viewportRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onPointerLeave={() => setHoverBrushPos(null)}
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[var(--ww-bg)] select-none touch-none ${
            studioMode === 'sculpt' && !spacePressed
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className="flex items-center justify-center p-4 transition-transform duration-75 ease-out will-change-transform"
          >
            <canvas
              ref={previewCanvasRef}
              className="max-h-[78dvh] max-w-[92vw] rounded-xl border border-[var(--ww-border)] shadow-2xl lg:max-h-[84dvh] lg:max-w-[74vw]"
              style={{
                aspectRatio: `${orientMeta.gridWidth} / ${orientMeta.gridHeight}`,
              }}
            />
          </div>

          {/* Sculpt Brush Cursor Indicator (sized to exact rendered canvas radius) */}
          {studioMode === 'sculpt' && !spacePressed && hoverBrushPos && (
            <div
              className="pointer-events-none absolute rounded-full border-2 border-[var(--ww-accent)]/90 bg-[var(--ww-accent)]/10 ring-1 ring-white/75 shadow-sm"
              style={{
                width: hoverBrushPos.diameter,
                height: hoverBrushPos.diameter,
                left: hoverBrushPos.x - hoverBrushPos.diameter / 2,
                top: hoverBrushPos.y - hoverBrushPos.diameter / 2,
              }}
            />
          )}

          {/* Top-Left Hint Pill */}
          <div className="pointer-events-none absolute top-3 left-3 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/90 px-3 py-1.5 text-[11px] text-[var(--ww-text-muted)] shadow-sm backdrop-blur-sm">
            {studioMode === 'sculpt'
              ? 'Drag on map to sculpt · Hold Space + drag to pan · Scroll/pinch to zoom'
              : 'Drag to pan · Scroll or pinch to inspect coastlines up close'}
          </div>

          {/* Bottom-Left Zoom Controls */}
          <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 p-1 shadow-lg backdrop-blur-sm">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z / 1.25).toFixed(2))))}
              title="Zoom Out"
              className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title="Reset View"
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-accent)] cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" />
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(6, Number((z * 1.25).toFixed(2))))}
              title="Zoom In"
              className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Collapsible Right Sidebar (Desktop) / Bottom Drawer (Mobile/Tablet) */}
        {sidebarOpen && (
          <aside className="flex max-h-[46dvh] w-full shrink-0 flex-col border-t border-[var(--ww-border)] bg-[var(--ww-surface)] lg:max-h-none lg:w-84 lg:border-t-0 lg:border-l">
            <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
              {error && (
                <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-3 py-2 text-xs text-[var(--ww-danger)]">
                  {error}
                </div>
              )}

              {/* Mode Switch: From Scratch / Sculpt */}
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-1">
                <button
                  type="button"
                  onClick={() => setStudioMode('scratch')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    studioMode === 'scratch'
                      ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                      : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  From Scratch
                </button>
                <button
                  type="button"
                  onClick={() => setStudioMode('sculpt')}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    studioMode === 'sculpt'
                      ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                      : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  Sculpt Brushes {hasSculptEdits ? '•' : ''}
                </button>
              </div>

              {/* Sculpt Brush Controls (when in Sculpt mode) */}
              {studioMode === 'sculpt' && (
                <div className="space-y-3 rounded-xl border border-[var(--ww-accent)]/30 bg-[var(--ww-bg)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--ww-text)]">Guided Sculpt Brushes</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handleUndoSculpt}
                        disabled={undoCount === 0}
                        title="Undo Sculpt Stroke (Ctrl+Z)"
                        className="flex items-center gap-1 rounded-lg border border-[var(--ww-border)] px-2 py-1 text-[11px] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] disabled:opacity-40 cursor-pointer"
                      >
                        <Undo2 className="h-3 w-3" /> Undo
                      </button>
                      <button
                        type="button"
                        onClick={handleClearSculpt}
                        disabled={!hasSculptEdits}
                        title="Clear all sculpt edits"
                        className="flex items-center gap-1 rounded-lg border border-[var(--ww-border)] px-2 py-1 text-[11px] text-[var(--ww-danger)] hover:bg-[var(--ww-danger)]/10 disabled:opacity-40 cursor-pointer"
                      >
                        <Eraser className="h-3 w-3" /> Clear
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {SCULPT_BRUSHES.map(({ id, label, hint, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        title={hint}
                        onClick={() => setActiveBrush(id)}
                        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-left text-[11px] font-medium transition-colors cursor-pointer ${
                          activeBrush === id
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{label}</span>
                      </button>
                    ))}
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--ww-text-muted)]">
                      <span>Brush Size</span>
                      <span className="font-medium text-[var(--ww-text)]">{brushSize}</span>
                    </div>
                    <input
                      type="range"
                      min={4}
                      max={30}
                      value={brushSize}
                      onChange={(e) => setBrushSize(Number(e.target.value))}
                      className="w-full accent-[var(--ww-accent)]"
                    />
                  </div>
                </div>
              )}

              {/* Landmass Template */}
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                  Landmass Template
                </label>
                <select
                  value={recipe.template}
                  onChange={(e) =>
                    setRecipe((prev) => ({
                      ...prev,
                      template: e.target.value as TerrainTemplateId,
                    }))
                  }
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                >
                  {TERRAIN_TEMPLATES.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.label} — {tpl.description}
                    </option>
                  ))}
                </select>
              </div>

              {/* Seed & Reroll + Orientation */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                    World Seed
                  </label>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={recipe.seed}
                      onChange={(e) =>
                        setRecipe((prev) => ({ ...prev, seed: e.target.value }))
                      }
                      className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRecipe((prev) => ({ ...prev, seed: generateRandomSeed() }))
                      }
                      title="Reroll Seed"
                      className="flex shrink-0 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 text-[var(--ww-accent)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
                    >
                      <Dices className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                    Orientation
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {TERRAIN_ORIENTATIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleOrientationChange(opt.id)}
                        className={`rounded-lg border px-1 py-1.5 text-[10px] font-medium transition-colors cursor-pointer ${
                          recipe.orientation === opt.id
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {opt.label.slice(0, 4)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* 5 Core Terrain Sliders */}
              <div className="space-y-2.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3">
                {SLIDER_DEFS.map(({ key, label, low, high }) => (
                  <div key={key}>
                    <div className="mb-0.5 flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[var(--ww-text)]">{label}</span>
                      <span className="text-[var(--ww-text-muted)]">{recipe.sliders[key]}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={recipe.sliders[key]}
                      onChange={(e) => handleSliderChange(key, Number(e.target.value))}
                      className="w-full accent-[var(--ww-accent)]"
                    />
                    <div className="flex justify-between text-[10px] text-[var(--ww-text-muted)]">
                      <span>{low}</span>
                      <span>{high}</span>
                    </div>
                    {key === 'rivers' && (
                      <p className="mt-1 text-[10px] leading-snug text-[var(--ww-text-muted)]/85">
                        Traces smooth rivers downhill from peaks to sea; updates cleanly after each sculpt stroke.
                      </p>
                    )}
                  </div>
                ))}
              </div>

              {/* 5 Built-In Offline Cartography Styles */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-[var(--ww-text-muted)]">
                  Cartography Style (Offline)
                </span>
                <div className="grid grid-cols-1 gap-1.5">
                  {TERRAIN_STYLES.map((style) => {
                    const active = recipe.style === style.id;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        onClick={() =>
                          setRecipe((prev) => ({
                            ...prev,
                            style: style.id as TerrainStyleId,
                          }))
                        }
                        className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/12 text-[var(--ww-text)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        <div className="flex shrink-0 overflow-hidden rounded-md border border-black/15">
                          {style.swatch.map((hex) => (
                            <span
                              key={hex}
                              className="h-5 w-2.5"
                              style={{ backgroundColor: hex }}
                            />
                          ))}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[var(--ww-text)]">
                            {style.label}
                          </div>
                          <div className="truncate text-[10px] text-[var(--ww-text-muted)]">
                            {style.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Map Title */}
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                  Map Title (for Create as New Map)
                </label>
                <input
                  type="text"
                  value={mapTitle}
                  onChange={(e) => setMapTitle(e.target.value)}
                  placeholder="e.g. The Shattered Coast"
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                />
              </div>
            </div>

            {/* Save Actions Footer */}
            <footer className="flex flex-col gap-2 border-t border-[var(--ww-border)] bg-[var(--ww-surface)] p-3.5">
              <Button
                type="button"
                variant="primary"
                disabled={savingAction !== null}
                onClick={() => void bakeAndSave('new-map')}
                className="w-full justify-center"
              >
                <Plus className="h-3.5 w-3.5" />
                {savingAction === 'new-map' ? 'Baking Map…' : 'Create as New Map'}
              </Button>
              {activeMap && onApplyAsBaseImage && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={savingAction !== null}
                  onClick={() => void bakeAndSave('apply-base')}
                  className="w-full justify-center"
                >
                  <Check className="h-3.5 w-3.5" />
                  {savingAction === 'apply-base' ? 'Applying…' : 'Apply as Base Image'}
                </Button>
              )}
            </footer>
          </aside>
        )}
      </div>
    </div>
  );
}
