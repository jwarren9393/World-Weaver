import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crop,
  Dices,
  Eraser,
  Hand,
  Lock,
  Maximize2,
  Mountain,
  Paintbrush,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Trees,
  Undo2,
  Unlock,
  Waves,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { mediaStore } from '../../core/media';
import { upsertMediaAssetRecord } from '../entities';
import type { NameProfileId } from '../generators';
import { Button } from '../../shared';
import { generateRandomSeed } from './proceduralNoise';
import {
  generateTerrainVectorData,
  preloadTerrainVectorPacks,
} from './terrainVectorGen';
import {
  generateCityVectorData,
  preloadCityVectorPacks,
} from './cityVectorGen';
import type { MapVectorData } from './vectorData';
import {
  applySculptBrush,
  bakeTerrainToBlob,
  brushCellsToRadiusNorm,
  brushSliderToGridCells,
  cloneSculptMask,
  composeRegionBounds,
  createDefaultTerrainRecipe,
  createEmptySculptMask,
  cropSculptMask,
  decodeSculptMask,
  detectOrientationFromDimensions,
  encodeSculptMask,
  generateTerrainField,
  getDefaultScaleForTemplate,
  getOrientationMeta,
  getRecipeGeneratorKind,
  hasSculptMaskEdits,
  isFullRegionBounds,
  normalizeRegionBounds,
  renderTerrainToCanvas,
  TERRAIN_ORIENTATIONS,
  TERRAIN_STYLES,
  TERRAIN_TEMPLATES,
  type MapGeneratorKind,
  type ProceduralMapRecipe,
  type SculptBrushEdge,
  type SculptBrushId,
  type TerrainOrientationId,
  type TerrainRecipe,
  type TerrainRegionBounds,
  type TerrainSculptMask,
  type TerrainSliders,
  type TerrainStyleId,
  type TerrainTemplateId,
} from './proceduralTerrain';
import {
  bakeCityToBlob,
  CITY_STYLES,
  CITY_TEMPLATES,
  createDefaultCityRecipe,
  generateCityLayout,
  getDefaultScaleForCityTemplate,
  renderCityToCanvas,
  type CityRecipe,
  type CitySliders,
  type CityStyleId,
  type CityTemplateId,
} from './proceduralCity';
import {
  bakeSectorToBlob,
  createDefaultSectorRecipe,
  generateSectorLayout,
  getDefaultScaleForSectorTemplate,
  renderSectorToCanvas,
  SECTOR_STYLES,
  SECTOR_TEMPLATES,
  type SectorRecipe,
  type SectorSliders,
  type SectorStyleId,
  type SectorTemplateId,
} from './proceduralSector';
import type { MapRecord } from './types';

export interface TerrainStudioModalProps {
  open: boolean;
  worldId: string;
  activeMap: MapRecord | null;
  initialRecipe?: ProceduralMapRecipe | null;
  defaultMapTitle?: string;
  defaultWidth?: number;
  defaultHeight?: number;
  defaultStyle?: TerrainStyleId;
  defaultGeneratorKind?: MapGeneratorKind;
  defaultNameProfileId?: NameProfileId;
  onClose: () => void;
  onCreateNewMap: (
    mediaId: string,
    title: string,
    width: number,
    height: number,
    recipe: ProceduralMapRecipe,
    meta?: {
      parentMapId?: string | null;
      scaleValue?: number;
      scaleUnits?: string;
      regionBounds?: TerrainRegionBounds;
      vectorData?: MapVectorData | null;
    },
  ) => Promise<void>;
  onApplyAsBaseImage?: (
    mediaId: string,
    width: number,
    height: number,
    recipe: ProceduralMapRecipe,
    vectorData?: MapVectorData | null,
  ) => Promise<void>;
}

type StudioMode = 'scratch' | 'sculpt';
type ActiveSculptTool = 'pan' | SculptBrushId;

function formatNiceScaleDistance(
  canvasCssWidth: number,
  totalScaleValue: number,
  scaleUnits: string,
): { barPx: number; label: string } {
  const safeWidth = Math.max(120, canvasCssWidth);
  const safeScale = Math.max(0.1, totalScaleValue);
  const targetPx = 105;
  const rawUnits = (targetPx / safeWidth) * safeScale;
  const exp = Math.floor(Math.log10(rawUnits));
  const base = Math.pow(10, exp);
  const frac = rawUnits / base;
  const niceMult = frac >= 5 ? 5 : frac >= 2 ? 2 : 1;
  const niceUnits = Math.max(0.1, niceMult * base);
  const barPx = Math.max(36, Math.min(180, Math.round((niceUnits / safeScale) * safeWidth)));
  const formatted =
    niceUnits >= 10
      ? Math.round(niceUnits).toLocaleString()
      : Number(niceUnits.toFixed(1)).toString();
  return { barPx, label: `${formatted} ${scaleUnits}` };
}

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

const CITY_SLIDER_DEFS: ReadonlyArray<{
  key: keyof CitySliders;
  label: string;
  low: string;
  high: string;
}> = [
  { key: 'density', label: 'Density', low: 'Sprawl', high: 'Dense' },
  { key: 'gridRegularity', label: 'Grid Regularity', low: 'Organic', high: 'Strict' },
  { key: 'waterfront', label: 'Waterfront', low: 'Narrow', high: 'Prominent' },
  { key: 'greenSpace', label: 'Green Space', low: 'Minimal', high: 'Parks' },
  { key: 'highways', label: 'Highways', low: 'Few', high: 'Arterials' },
];

const SECTOR_SLIDER_DEFS: ReadonlyArray<{
  key: keyof SectorSliders;
  label: string;
  low: string;
  high: string;
}> = [
  { key: 'starCount', label: 'Star Count', low: 'Sparse (~12)', high: 'Dense (~80)' },
  { key: 'laneConnectivity', label: 'Lane Connectivity', low: 'Chokepoints', high: 'Dense Web' },
  { key: 'nebulaIntensity', label: 'Nebula Intensity', low: 'Clear Void', high: 'Rich Gas' },
  { key: 'sectorGrid', label: 'Sector Grid', low: 'Hidden', high: 'Crisp' },
  { key: 'hazards', label: 'Hazards', low: 'None', high: 'Many' },
];

const GENERATOR_MODES: ReadonlyArray<{ id: MapGeneratorKind; label: string }> = [
  { id: 'terrain', label: 'Terrain' },
  { id: 'city', label: 'City Grid' },
  { id: 'sector', label: 'Star Sector' },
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
  defaultGeneratorKind,
  defaultNameProfileId,
  onClose,
  onCreateNewMap,
  onApplyAsBaseImage,
}: TerrainStudioModalProps): React.JSX.Element | null {
  const [generatorKind, setGeneratorKind] = useState<MapGeneratorKind>('terrain');
  const [studioMode, setStudioMode] = useState<StudioMode>('scratch');
  const [recipe, setRecipe] = useState<TerrainRecipe>(() => createDefaultTerrainRecipe());
  const [cityRecipe, setCityRecipe] = useState<CityRecipe>(() => createDefaultCityRecipe());
  const [sectorRecipe, setSectorRecipe] = useState<SectorRecipe>(() => createDefaultSectorRecipe());
  const [mapTitle, setMapTitle] = useState('');
  const [activeSculptTool, setActiveSculptTool] = useState<ActiveSculptTool>('raise-land');
  const [brushSlider, setBrushSlider] = useState(35); // 0..100 quadratic -> 1.2..36 grid cells
  const [brushEdge, setBrushEdge] = useState<SculptBrushEdge>('soft');
  const [penOnly, setPenOnly] = useState(false);
  const [cropMode, setCropMode] = useState(false);
  const [cropRect, setCropRect] = useState<TerrainRegionBounds | null>(null);
  const [sessionParentMapId, setSessionParentMapId] = useState<string | null>(null);
  const [sessionScaleOverride, setSessionScaleOverride] = useState<{
    scaleValue: number;
    scaleUnits: string;
  } | null>(null);
  const [canvasCssWidth, setCanvasCssWidth] = useState(800);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [previewQuality, setPreviewQuality] = useState<'crisp' | 'draft'>('crisp');
  const [hasParentDraft, setHasParentDraft] = useState(false);
  const [childDraftDirty, setChildDraftDirty] = useState(false);
  const [confirmBackToParent, setConfirmBackToParent] = useState(false);
  const [terrainUnlocked, setTerrainUnlocked] = useState(false);
  const [includeVectorOverlay, setIncludeVectorOverlay] = useState(true);
  const [savingAction, setSavingAction] = useState<'new-map' | 'apply-base' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Saved parent draft snapshot when launching a nested child region map
  const parentDraftSnapshotRef = useRef<{
    recipe: TerrainRecipe;
    sculptMask: TerrainSculptMask;
    mapTitle: string;
    parentMapId: string | null;
    scaleOverride: { scaleValue: number; scaleUnits: string } | null;
  } | null>(null);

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
  const crispBufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const crispTimerRef = useRef<number | null>(null);
  const isSculptDraggingRef = useRef(false);
  const lastRiversRef = useRef<ReturnType<typeof generateTerrainField>['rivers']>([]);
  const lastRenderedKeyRef = useRef<string | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  zoomRef.current = zoom;
  panRef.current = pan;
  const [spacePressed, setSpacePressed] = useState(false);
  const [hoverBrushPos, setHoverBrushPos] = useState<{
    x: number;
    y: number;
    diameter: number;
  } | null>(null);

  const interactionRef = useRef<{
    mode: 'none' | 'pan' | 'sculpt' | 'pinch' | 'crop';
    wasPanning: boolean;
    strokeStartTime: number;
    strokeCanCancel: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    cropAnchorU: number;
    cropAnchorV: number;
    pointers: Map<number, { x: number; y: number }>;
    pinchStartDist: number;
    pinchStartZoom: number;
    pinchMidX: number;
    pinchMidY: number;
    pinchStartPanX: number;
    pinchStartPanY: number;
  }>({
    mode: 'none',
    wasPanning: false,
    strokeStartTime: 0,
    strokeCanCancel: false,
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    cropAnchorU: 0,
    cropAnchorV: 0,
    pointers: new Map(),
    pinchStartDist: 0,
    pinchStartZoom: 1,
    pinchMidX: 0,
    pinchMidY: 0,
    pinchStartPanX: 0,
    pinchStartPanY: 0,
  });

  const exitCropMode = useCallback(() => {
    setCropMode(false);
    setCropRect(null);
    if (interactionRef.current.mode === 'crop') {
      interactionRef.current.mode = 'none';
    }
  }, []);

  // Initialize state when opened
  useEffect(() => {
    if (!open) return;
    setError(null);
    setSavingAction(null);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setStudioMode('scratch');
    exitCropMode();
    setSessionScaleOverride(null);
    parentDraftSnapshotRef.current = null;
    setHasParentDraft(false);
    setChildDraftDirty(false);
    setConfirmBackToParent(false);
    setTerrainUnlocked(false);
    lastRenderedKeyRef.current = null;
    setSidebarOpen(true);

    if (initialRecipe) {
      const kind = getRecipeGeneratorKind(initialRecipe);
      setGeneratorKind(kind);

      if (kind === 'city') {
        const cr = initialRecipe as CityRecipe;
        setCityRecipe({ ...cr, sliders: { ...cr.sliders } });
        setSessionParentMapId(activeMap?.parentMapId ?? null);
        setMapTitle(activeMap?.title ?? defaultMapTitle?.trim() ?? 'City Map');
        return;
      }

      if (kind === 'sector') {
        const sr = initialRecipe as SectorRecipe;
        setSectorRecipe({ ...sr, sliders: { ...sr.sliders } });
        setSessionParentMapId(activeMap?.parentMapId ?? null);
        setMapTitle(activeMap?.title ?? defaultMapTitle?.trim() ?? 'Star Sector Map');
        return;
      }

      const tr = initialRecipe as TerrainRecipe;
      const orient = getOrientationMeta(tr.orientation);
      setRecipe({
        ...tr,
        generatorKind: 'terrain',
        sliders: { ...tr.sliders },
      });
      setSessionParentMapId(tr.parentMapId ?? activeMap?.parentMapId ?? null);
      const decoded = decodeSculptMask(
        tr.sculptMask,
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

    const startKind: MapGeneratorKind = defaultGeneratorKind ?? 'terrain';
    setGeneratorKind(startKind);
    setSessionParentMapId(activeMap?.parentMapId ?? null);
    const defaultOrient =
      defaultWidth && defaultHeight
        ? detectOrientationFromDimensions(defaultWidth, defaultHeight)
        : activeMap
          ? detectOrientationFromDimensions(activeMap.width, activeMap.height)
          : 'landscape';

    const freshSeed = generateRandomSeed();
    const freshRecipe = createDefaultTerrainRecipe({
      seed: freshSeed,
      orientation: defaultOrient,
      ...(defaultStyle ? { style: defaultStyle } : {}),
    });
    const orient = getOrientationMeta(freshRecipe.orientation);
    setRecipe(freshRecipe);
    setCityRecipe(
      createDefaultCityRecipe({
        seed: freshSeed,
        orientation: defaultOrient,
      }),
    );
    setSectorRecipe(
      createDefaultSectorRecipe({
        seed: freshSeed,
        orientation: defaultOrient,
      }),
    );
    sculptMaskRef.current = createEmptySculptMask(orient.gridWidth, orient.gridHeight);
    undoStackRef.current = [];
    setUndoCount(0);
    setHasSculptEdits(false);
    setSculptRevision((r) => r + 1);
    setMapTitle(
      defaultMapTitle?.trim() ||
        (activeMap
          ? `${activeMap.title} — ${startKind === 'city' ? 'City' : startKind === 'sector' ? 'Sector' : 'Terrain'}`
          : startKind === 'city'
            ? 'New City Map'
            : startKind === 'sector'
              ? 'New Star Sector'
              : 'New World Map'),
    );
  }, [
    open,
    initialRecipe,
    activeMap,
    defaultMapTitle,
    defaultWidth,
    defaultHeight,
    defaultStyle,
    defaultGeneratorKind,
  ]);

  // Track rendered canvas CSS width for dynamic cartographic scale bar
  const activeOrientation =
    generatorKind === 'city'
      ? cityRecipe.orientation
      : generatorKind === 'sector'
        ? sectorRecipe.orientation
        : recipe.orientation;

  useEffect(() => {
    if (!open) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const updateWidth = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0) setCanvasCssWidth(rect.width);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateWidth);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [open, zoom, sidebarOpen, activeOrientation, generatorKind]);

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
        if (cropMode) {
          e.preventDefault();
          exitCropMode();
        } else {
          onClose();
        }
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
  }, [open, cropMode, exitCropMode, onClose]);

  // Cursor-anchored wheel zoom (non-passive so browser never intercepts or scrolls)
  useEffect(() => {
    if (!open) return;
    const vp = viewportRef.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      const pointerFromCenterX = e.clientX - (rect.left + rect.width * 0.5);
      const pointerFromCenterY = e.clientY - (rect.top + rect.height * 0.5);

      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;
      const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
      const nextZoom = Math.max(0.5, Math.min(6, Number((prevZoom * factor).toFixed(3))));
      if (nextZoom === prevZoom) return;

      const scaleRatio = nextZoom / prevZoom;
      const nextPan = {
        x: pointerFromCenterX - (pointerFromCenterX - prevPan.x) * scaleRatio,
        y: pointerFromCenterY - (pointerFromCenterY - prevPan.y) * scaleRatio,
      };
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [open]);

  // Live preview rendering for Terrain, City Grid, and Star Sector
  useEffect(() => {
    if (!open) return;
    const orient = getOrientationMeta(activeOrientation);

    let renderKey = '';
    if (generatorKind === 'city') {
      renderKey = [
        'city',
        cityRecipe.seed,
        cityRecipe.template,
        cityRecipe.orientation,
        cityRecipe.style,
        cityRecipe.sliders.density,
        cityRecipe.sliders.gridRegularity,
        cityRecipe.sliders.waterfront,
        cityRecipe.sliders.greenSpace,
        cityRecipe.sliders.highways,
      ].join('|');
    } else if (generatorKind === 'sector') {
      renderKey = [
        'sector',
        sectorRecipe.seed,
        sectorRecipe.template,
        sectorRecipe.orientation,
        sectorRecipe.style,
        sectorRecipe.sliders.starCount,
        sectorRecipe.sliders.laneConnectivity,
        sectorRecipe.sliders.nebulaIntensity,
        sectorRecipe.sliders.sectorGrid,
        sectorRecipe.sliders.hazards,
      ].join('|');
    } else {
      const boundsKey = recipe.regionBounds
        ? `${recipe.regionBounds.x0.toFixed(5)},${recipe.regionBounds.y0.toFixed(5)},${recipe.regionBounds.x1.toFixed(5)},${recipe.regionBounds.y1.toFixed(5)}`
        : 'full';
      renderKey = [
        'terrain',
        recipe.seed,
        recipe.template,
        recipe.orientation,
        recipe.style,
        recipe.sliders.seaLevel,
        recipe.sliders.roughness,
        recipe.sliders.mountains,
        recipe.sliders.moisture,
        recipe.sliders.rivers,
        boundsKey,
        sculptRevision,
        previewQuality,
      ].join('|');
    }

    if (lastRenderedKeyRef.current === renderKey) return;
    lastRenderedKeyRef.current = renderKey;

    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (crispTimerRef.current !== null) {
      window.clearTimeout(crispTimerRef.current);
      crispTimerRef.current = null;
    }

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      if (canvas.width !== orient.previewWidth) canvas.width = orient.previewWidth;
      if (canvas.height !== orient.previewHeight) canvas.height = orient.previewHeight;

      if (generatorKind === 'city') {
        const layout = generateCityLayout(cityRecipe);
        renderCityToCanvas(canvas, layout, cityRecipe.style, cityRecipe.seed);
        return;
      }

      if (generatorKind === 'sector') {
        const layout = generateSectorLayout(sectorRecipe);
        renderSectorToCanvas(canvas, layout, sectorRecipe.style, sectorRecipe.seed);
        return;
      }

      const mask =
        sculptMaskRef.current.width === orient.gridWidth &&
        sculptMaskRef.current.height === orient.gridHeight
          ? sculptMaskRef.current
          : null;

      if (!scratchCanvasRef.current) {
        scratchCanvasRef.current = document.createElement('canvas');
      }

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

      if (!isDraggingSculpt && previewQuality === 'crisp') {
        crispTimerRef.current = window.setTimeout(() => {
          crispTimerRef.current = null;
          if (isSculptDraggingRef.current) return;
          const targetCanvas = previewCanvasRef.current;
          if (!targetCanvas) return;

          if (!crispBufferCanvasRef.current) {
            crispBufferCanvasRef.current = document.createElement('canvas');
          }
          const crispBuf = crispBufferCanvasRef.current;
          if (crispBuf.width !== orient.previewWidth) crispBuf.width = orient.previewWidth;
          if (crispBuf.height !== orient.previewHeight) crispBuf.height = orient.previewHeight;

          const crispField = generateTerrainField(recipe, mask, {
            targetWidth: orient.previewWidth,
            targetHeight: orient.previewHeight,
            precomputedRivers: lastRiversRef.current,
          });
          renderTerrainToCanvas(crispBuf, crispField, recipe.style, recipe.seed, {
            scratchCanvas: scratchCanvasRef.current,
          });

          const targetCtx = targetCanvas.getContext('2d');
          if (targetCtx) {
            targetCtx.drawImage(crispBuf, 0, 0);
          }
        }, 300);
      }
    });

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (crispTimerRef.current !== null) {
        window.clearTimeout(crispTimerRef.current);
        crispTimerRef.current = null;
      }
    };
  }, [open, generatorKind, activeOrientation, recipe, cityRecipe, sectorRecipe, sculptRevision, previewQuality]);

  const handleGeneratorKindChange = (nextKind: MapGeneratorKind) => {
    if (nextKind === generatorKind) return;
    exitCropMode();
    if (nextKind !== 'terrain') {
      setStudioMode('scratch');
      setHoverBrushPos(null);
    }
    setGeneratorKind(nextKind);
    lastRenderedKeyRef.current = null;
  };

  const handleOrientationChange = (nextOrient: TerrainOrientationId) => {
    if (generatorKind === 'city') {
      if (nextOrient === cityRecipe.orientation) return;
      setCityRecipe((prev) => ({ ...prev, orientation: nextOrient }));
    } else if (generatorKind === 'sector') {
      if (nextOrient === sectorRecipe.orientation) return;
      setSectorRecipe((prev) => ({ ...prev, orientation: nextOrient }));
    } else {
      if (nextOrient === recipe.orientation) return;
      const meta = getOrientationMeta(nextOrient);
      const encoded = encodeSculptMask(sculptMaskRef.current);
      const nextMask = decodeSculptMask(encoded, meta.gridWidth, meta.gridHeight);
      sculptMaskRef.current = nextMask;
      undoStackRef.current = [];
      setUndoCount(0);
      setHasSculptEdits(hasSculptMaskEdits(nextMask));
      setRecipe((prev) => ({ ...prev, orientation: nextOrient }));
    }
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
      if (activeSculptTool === 'pan') return;
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const normX = (clientX - rect.left) / rect.width;
      const normY = (clientY - rect.top) / rect.height;
      if (normX < 0 || normX > 1 || normY < 0 || normY > 1) return;

      const orient = getOrientationMeta(recipe.orientation);
      const cells = brushSliderToGridCells(brushSlider);
      const radiusNorm = brushCellsToRadiusNorm(
        cells,
        Math.min(orient.gridWidth, orient.gridHeight),
      );
      applySculptBrush(
        sculptMaskRef.current,
        normX,
        normY,
        activeSculptTool,
        radiusNorm,
        0.22,
        brushEdge,
      );
      setHasSculptEdits(true);
      setSculptRevision((r) => r + 1);
    },
    [activeSculptTool, brushSlider, brushEdge, recipe.orientation],
  );

  const clientToCanvasNorm = (clientX: number, clientY: number): { u: number; v: number } | null => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      u: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      v: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button === 2) {
      e.preventDefault();
    }
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic/detached pointer capture errors
    }
    const inter = interactionRef.current;
    inter.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two-finger pinch zoom & pan (with 140ms accidental-dab cancel)
    if (inter.pointers.size === 2) {
      if (
        inter.mode === 'sculpt' &&
        inter.strokeCanCancel &&
        performance.now() - inter.strokeStartTime <= 140
      ) {
        const prev = undoStackRef.current.pop();
        if (prev) {
          sculptMaskRef.current = prev;
          setUndoCount(undoStackRef.current.length);
          setHasSculptEdits(hasSculptMaskEdits(prev));
        }
        isSculptDraggingRef.current = false;
        setSculptRevision((r) => r + 1);
      }
      inter.strokeCanCancel = false;
      const pts = Array.from(inter.pointers.values());
      inter.mode = 'pinch';
      inter.wasPanning = true;
      inter.pinchStartDist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      inter.pinchStartZoom = zoom;
      inter.pinchMidX = (pts[0]!.x + pts[1]!.x) * 0.5;
      inter.pinchMidY = (pts[0]!.y + pts[1]!.y) * 0.5;
      inter.pinchStartPanX = pan.x;
      inter.pinchStartPanY = pan.y;
      setHoverBrushPos(null);
      return;
    }

    // Pan triggers: right-click, middle-click, Space+left-click, Hand tool, or Pen-only touch
    const forcePan =
      generatorKind !== 'terrain' ||
      e.button === 2 ||
      e.button === 1 ||
      spacePressed ||
      (studioMode === 'sculpt' && activeSculptTool === 'pan') ||
      (studioMode === 'sculpt' && penOnly && e.pointerType === 'touch');

    if (generatorKind === 'terrain' && cropMode && !forcePan && e.button === 0 && inter.pointers.size === 1) {
      const pt = clientToCanvasNorm(e.clientX, e.clientY);
      if (pt) {
        inter.mode = 'crop';
        inter.cropAnchorU = pt.u;
        inter.cropAnchorV = pt.v;
        setCropRect({ x0: pt.u, y0: pt.v, x1: pt.u, y1: pt.v });
        return;
      }
    }

    const shouldSculpt =
      generatorKind === 'terrain' &&
      !cropMode &&
      !forcePan &&
      !inter.wasPanning &&
      studioMode === 'sculpt' &&
      activeSculptTool !== 'pan' &&
      e.button === 0 &&
      inter.pointers.size === 1;

    if (shouldSculpt) {
      const canvas = previewCanvasRef.current;
      const rect = canvas?.getBoundingClientRect();
      const insideCanvas =
        Boolean(rect) &&
        e.clientX >= rect!.left &&
        e.clientX <= rect!.right &&
        e.clientY >= rect!.top &&
        e.clientY <= rect!.bottom;
      if (insideCanvas) {
        undoStackRef.current.push(cloneSculptMask(sculptMaskRef.current));
        if (undoStackRef.current.length > MAX_UNDO_STEPS) {
          undoStackRef.current.shift();
        }
        setUndoCount(undoStackRef.current.length);
        inter.mode = 'sculpt';
        inter.strokeStartTime = performance.now();
        inter.strokeCanCancel = true;
        isSculptDraggingRef.current = true;
        paintAtClientPos(e.clientX, e.clientY);
        return;
      }
    }

    inter.mode = 'pan';
    inter.wasPanning = true;
    inter.startX = e.clientX;
    inter.startY = e.clientY;
    inter.startPanX = pan.x;
    inter.startPanY = pan.y;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const vp = viewportRef.current;
    const canvas = previewCanvasRef.current;
    const inter = interactionRef.current;

    const showHoverRing =
      generatorKind === 'terrain' &&
      studioMode === 'sculpt' &&
      activeSculptTool !== 'pan' &&
      !cropMode &&
      !spacePressed &&
      inter.mode !== 'pan' &&
      inter.mode !== 'pinch' &&
      !(e.pointerType === 'touch' && inter.mode !== 'sculpt');

    if (vp && showHoverRing) {
      const vpRect = vp.getBoundingClientRect();
      const canvasRect = canvas?.getBoundingClientRect();
      const orient = getOrientationMeta(recipe.orientation);
      const cells = brushSliderToGridCells(brushSlider);
      const radiusNorm = brushCellsToRadiusNorm(
        cells,
        Math.min(orient.gridWidth, orient.gridHeight),
      );
      const diameter =
        canvasRect && canvasRect.width > 0 && canvasRect.height > 0
          ? Math.max(8, radiusNorm * Math.min(canvasRect.width, canvasRect.height) * 2)
          : Math.max(10, cells * 2 * zoom);
      setHoverBrushPos({
        x: e.clientX - vpRect.left,
        y: e.clientY - vpRect.top,
        diameter,
      });
    } else if (!showHoverRing && hoverBrushPos !== null) {
      setHoverBrushPos(null);
    }

    if (!inter.pointers.has(e.pointerId)) return;
    inter.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (inter.mode === 'pinch' && inter.pointers.size === 2) {
      const pts = Array.from(inter.pointers.values());
      const dist = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y);
      if (inter.pinchStartDist > 0) {
        const nextZoom = inter.pinchStartZoom * (dist / inter.pinchStartDist);
        setZoom(Math.max(0.5, Math.min(6, Number(nextZoom.toFixed(3)))));
      }
      const midX = (pts[0]!.x + pts[1]!.x) * 0.5;
      const midY = (pts[0]!.y + pts[1]!.y) * 0.5;
      setPan({
        x: inter.pinchStartPanX + (midX - inter.pinchMidX),
        y: inter.pinchStartPanY + (midY - inter.pinchMidY),
      });
      return;
    }

    if (inter.mode === 'crop') {
      const pt = clientToCanvasNorm(e.clientX, e.clientY);
      if (!pt) return;
      const dx = pt.u - inter.cropAnchorU;
      const dy = pt.v - inter.cropAnchorV;
      // Aspect-locked normalized rectangle (since canvas has the orientation's aspect ratio,
      // equal normalized width & height preserves exact aspect ratio)
      const span = Math.max(Math.abs(dx), Math.abs(dy));
      const signX = dx >= 0 ? 1 : -1;
      const signY = dy >= 0 ? 1 : -1;
      const maxSpanX = signX > 0 ? 1 - inter.cropAnchorU : inter.cropAnchorU;
      const maxSpanY = signY > 0 ? 1 - inter.cropAnchorV : inter.cropAnchorV;
      const clampedSpan = Math.min(span, maxSpanX, maxSpanY);
      const endU = inter.cropAnchorU + signX * clampedSpan;
      const endV = inter.cropAnchorV + signY * clampedSpan;
      setCropRect({
        x0: Math.min(inter.cropAnchorU, endU),
        y0: Math.min(inter.cropAnchorV, endV),
        x1: Math.max(inter.cropAnchorU, endU),
        y1: Math.max(inter.cropAnchorV, endV),
      });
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
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore capture release errors
    }
    const inter = interactionRef.current;
    const wasSculpting = inter.mode === 'sculpt';
    inter.pointers.delete(e.pointerId);
    if (e.pointerType === 'touch') {
      setHoverBrushPos(null);
    }
    if (inter.pointers.size === 0) {
      inter.mode = 'none';
      inter.wasPanning = false;
      inter.strokeCanCancel = false;
      if (wasSculpting && isSculptDraggingRef.current) {
        isSculptDraggingRef.current = false;
        // Re-trace rivers cleanly & trigger crisp preview pass once sculpt stroke ends
        setSculptRevision((r) => r + 1);
      }
    }
  };

  const handleRestoreParentDraft = () => {
    const snap = parentDraftSnapshotRef.current;
    if (!snap) return;
    exitCropMode();
    setError(null);
    sculptMaskRef.current = cloneSculptMask(snap.sculptMask);
    undoStackRef.current = [];
    setUndoCount(0);
    setHasSculptEdits(hasSculptMaskEdits(sculptMaskRef.current));
    setRecipe({ ...snap.recipe, sliders: { ...snap.recipe.sliders } });
    setMapTitle(snap.mapTitle);
    setSessionParentMapId(snap.parentMapId);
    setSessionScaleOverride(snap.scaleOverride);
    parentDraftSnapshotRef.current = null;
    setHasParentDraft(false);
    setChildDraftDirty(false);
    setConfirmBackToParent(false);
    setTerrainUnlocked(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    lastRenderedKeyRef.current = null;
    setSculptRevision((r) => r + 1);
  };

  const requestBackToParent = () => {
    if (childDraftDirty) {
      setConfirmBackToParent(true);
    } else {
      handleRestoreParentDraft();
    }
  };

  const handleCreateNestedRegionMap = () => {
    setError(null);
    try {
      if (!cropRect) return;
      const spanW = cropRect.x1 - cropRect.x0;
      const spanH = cropRect.y1 - cropRect.y0;
      if (!Number.isFinite(spanW) || !Number.isFinite(spanH) || spanW < 0.01 || spanH < 0.01) {
        setError('Please drag a slightly larger region box before cropping (at least 1% of the map).');
        return;
      }

      const orient = getOrientationMeta(recipe.orientation);
      const currentScale =
        sessionScaleOverride ??
        (activeMap
          ? { scaleValue: activeMap.scaleValue, scaleUnits: activeMap.scaleUnits }
          : getDefaultScaleForTemplate(recipe.template));

      const nextBounds = composeRegionBounds(recipe.regionBounds, cropRect);
      const childScaleValue = Math.max(1, Number((currentScale.scaleValue * spanW).toFixed(1)));
      const projectedMask = cropSculptMask(
        sculptMaskRef.current,
        cropRect,
        orient.gridWidth,
        orient.gridHeight,
      );

      // Snapshot parent draft before entering nested region session so no work is ever lost
      parentDraftSnapshotRef.current = {
        recipe: { ...recipe, sliders: { ...recipe.sliders } },
        sculptMask: cloneSculptMask(sculptMaskRef.current),
        mapTitle,
        parentMapId: sessionParentMapId,
        scaleOverride: sessionScaleOverride,
      };
      setHasParentDraft(true);
      setChildDraftDirty(true);
      setConfirmBackToParent(false);
      setTerrainUnlocked(false);

      sculptMaskRef.current = projectedMask;
      undoStackRef.current = [];
      setUndoCount(0);
      setHasSculptEdits(hasSculptMaskEdits(projectedMask));

      const parentId = sessionParentMapId ?? activeMap?.id ?? null;
      setSessionParentMapId(parentId);
      setSessionScaleOverride({ scaleValue: childScaleValue, scaleUnits: currentScale.scaleUnits });
      setRecipe((prev) => ({
        ...prev,
        regionBounds: nextBounds,
        parentMapId: parentId,
      }));
      setMapTitle((prev) => {
        const base = prev.trim() || activeMap?.title || 'World';
        return base.endsWith('Region') ? `${base} (Zoom)` : `${base} — Region`;
      });
      setZoom(1);
      setPan({ x: 0, y: 0 });
      zoomRef.current = 1;
      panRef.current = { x: 0, y: 0 };
      lastRenderedKeyRef.current = null;
      setSculptRevision((r) => r + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create nested region map.');
    } finally {
      // Always exit crop mode cleanly so button never stays stuck
      exitCropMode();
    }
  };

  const bakeAndSave = async (action: 'new-map' | 'apply-base') => {
    if (savingAction !== null) return;
    setSavingAction(action);
    setError(null);

    try {
      let finalRecipe: ProceduralMapRecipe;
      let baked: { blob: Blob; width: number; height: number };
      let promptLabel: string;
      let generatedVectorData: MapVectorData | null = null;

      if (generatorKind === 'city') {
        finalRecipe = {
          ...cityRecipe,
          generatorKind: 'city',
          sliders: { ...cityRecipe.sliders },
        };
        if (includeVectorOverlay) {
          await preloadCityVectorPacks(defaultNameProfileId);
        }
        const cityBaked = await bakeCityToBlob(finalRecipe, {
          backdropOnly: includeVectorOverlay,
        });
        baked = { blob: cityBaked.blob, width: cityBaked.width, height: cityBaked.height };
        if (includeVectorOverlay) {
          generatedVectorData = generateCityVectorData(cityBaked.layout, finalRecipe, {
            profileId: defaultNameProfileId,
          });
        }
        promptLabel = `procedural:city:${finalRecipe.template}:${finalRecipe.style}:seed=${finalRecipe.seed}`;
      } else if (generatorKind === 'sector') {
        finalRecipe = {
          ...sectorRecipe,
          generatorKind: 'sector',
          sliders: { ...sectorRecipe.sliders },
        };
        baked = await bakeSectorToBlob(finalRecipe);
        promptLabel = `procedural:sector:${finalRecipe.template}:${finalRecipe.style}:seed=${finalRecipe.seed}`;
      } else {
        const serializedMask = encodeSculptMask(sculptMaskRef.current);
        finalRecipe = {
          ...recipe,
          generatorKind: 'terrain',
          sliders: { ...recipe.sliders },
          sculptMask: serializedMask,
        };
        if (includeVectorOverlay) {
          await preloadTerrainVectorPacks(defaultNameProfileId);
          const vectorField = generateTerrainField(finalRecipe, sculptMaskRef.current);
          generatedVectorData = generateTerrainVectorData(vectorField, finalRecipe, {
            profileId: defaultNameProfileId,
          });
        }
        baked = await bakeTerrainToBlob(finalRecipe, sculptMaskRef.current);
        promptLabel = `procedural:${finalRecipe.template}:${finalRecipe.style}:seed=${finalRecipe.seed}`;
      }

      const { blob, width, height } = baked;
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
        promptUsed: promptLabel,
      });

      const finalWidth = stored.asset.width ?? width;
      const finalHeight = stored.asset.height ?? height;

      if (action === 'apply-base' && onApplyAsBaseImage) {
        await onApplyAsBaseImage(
          stored.asset.id,
          finalWidth,
          finalHeight,
          finalRecipe,
          generatorKind === 'terrain' || generatorKind === 'city'
            ? generatedVectorData
            : undefined,
        );
      } else {
        const fallbackTitle =
          generatorKind === 'city'
            ? 'Procedural City'
            : generatorKind === 'sector'
              ? 'Star Sector'
              : 'Procedural Map';
        const finalTitle = mapTitle.trim() || fallbackTitle;
        const terrainParent =
          finalRecipe.generatorKind === 'terrain' || !finalRecipe.generatorKind
            ? (finalRecipe as TerrainRecipe).parentMapId
            : null;
        await onCreateNewMap(stored.asset.id, finalTitle, finalWidth, finalHeight, finalRecipe, {
          parentMapId: sessionParentMapId ?? terrainParent ?? activeMap?.parentMapId ?? null,
          ...(generatorKind === 'terrain' || generatorKind === 'city'
            ? { vectorData: generatedVectorData }
            : {}),
          ...(generatorKind === 'terrain' && isCroppedRegion
            ? { regionBounds: normalizeRegionBounds(recipe.regionBounds) }
            : {}),
          ...(sessionScaleOverride
            ? {
                scaleValue: sessionScaleOverride.scaleValue,
                scaleUnits: sessionScaleOverride.scaleUnits,
              }
            : generatorKind === 'city'
              ? getDefaultScaleForCityTemplate(cityRecipe.template)
              : generatorKind === 'sector'
                ? getDefaultScaleForSectorTemplate(sectorRecipe.template)
                : {}),
        });
        setChildDraftDirty(false);
        setConfirmBackToParent(false);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to bake procedural map.');
    } finally {
      setSavingAction(null);
    }
  };

  if (!open) return null;

  const orientMeta = getOrientationMeta(activeOrientation);
  const brushCells = brushSliderToGridCells(brushSlider);
  const effectiveScale =
    generatorKind === 'city'
      ? getDefaultScaleForCityTemplate(cityRecipe.template)
      : generatorKind === 'sector'
        ? getDefaultScaleForSectorTemplate(sectorRecipe.template)
        : (sessionScaleOverride ??
            (activeMap
              ? { scaleValue: activeMap.scaleValue, scaleUnits: activeMap.scaleUnits }
              : getDefaultScaleForTemplate(recipe.template)));
  const isCroppedRegion = generatorKind === 'terrain' && !isFullRegionBounds(recipe.regionBounds);
  const terrainLocked = isCroppedRegion && !terrainUnlocked;
  const normBounds = normalizeRegionBounds(recipe.regionBounds);
  const regionZoomFactor = (1 / Math.max(0.005, normBounds.x1 - normBounds.x0)).toFixed(1);
  const scaleBar = formatNiceScaleDistance(
    canvasCssWidth,
    effectiveScale.scaleValue,
    effectiveScale.scaleUnits,
  );
  const cropReady =
    generatorKind === 'terrain' &&
    Boolean(cropRect) &&
    cropRect!.x1 - cropRect!.x0 >= 0.01 &&
    cropRect!.y1 - cropRect!.y0 >= 0.01;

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
            <div className="flex items-center gap-2">
              <h2 className="truncate font-literary text-base font-semibold">
                {initialRecipe
                  ? generatorKind === 'city'
                    ? 'Edit City Map'
                    : generatorKind === 'sector'
                      ? 'Edit Star Sector'
                      : 'Edit Procedural Terrain'
                  : 'Procedural Map Studio'}
              </h2>
              {isCroppedRegion && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/12 px-2 py-0.5 text-[10px] font-medium text-[var(--ww-accent)]">
                  Child Region ({regionZoomFactor}×)
                </span>
              )}
              {isCroppedRegion && childDraftDirty && (
                <span className="inline-flex items-center rounded-full border border-[var(--ww-warning,theme(colors.amber.500))]/40 bg-amber-500/12 px-2 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                  Unsaved Draft
                </span>
              )}
              {hasParentDraft && (
                <button
                  type="button"
                  onClick={requestBackToParent}
                  title="Return to parent map draft without losing unsaved edits"
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-0.5 text-[10px] font-medium text-[var(--ww-text-muted)] hover:border-[var(--ww-accent)]/50 hover:text-[var(--ww-text)] cursor-pointer"
                >
                  <Undo2 className="h-2.5 w-2.5" /> Back to Parent
                </button>
              )}
            </div>
            <p className="hidden truncate text-[11px] text-[var(--ww-text-muted)] sm:block">
              100% offline, instant &amp; zero-AI · Bakes to {orientMeta.bakeWidth}×{orientMeta.bakeHeight}px flat map
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Top-level Generator Mode Pill: Terrain | City Grid | Star Sector */}
          <div
            className="hidden items-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-0.5 text-[11px] md:flex"
            role="tablist"
            aria-label="Map generator mode"
          >
            {GENERATOR_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={generatorKind === m.id}
                onClick={() => handleGeneratorKindChange(m.id)}
                className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                  generatorKind === m.id
                    ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {generatorKind === 'terrain' && (
            <div
              className="hidden items-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-0.5 text-[10px] sm:flex"
              title="Preview quality (Draft stays fast on lower-powered devices; bake is always full 2048px)"
            >
              {(['draft', 'crisp'] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setPreviewQuality(q)}
                  className={`rounded-lg px-2 py-1 font-medium capitalize transition-colors cursor-pointer ${
                    previewQuality === q
                      ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                      : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {generatorKind === 'terrain' && (
            <button
              type="button"
              onClick={() => {
                if (cropMode) {
                  exitCropMode();
                } else {
                  setCropRect(null);
                  setCropMode(true);
                }
              }}
              title="Drag a box on the map to crop & generate a nested child map"
              className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                cropMode
                  ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                  : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
              }`}
            >
              <Crop className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{cropMode ? 'Exit Crop' : 'Crop Region'}</span>
            </button>
          )}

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
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onPointerLeave={() => setHoverBrushPos(null)}
          className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[var(--ww-bg)] select-none touch-none ${
            cropMode || (studioMode === 'sculpt' && activeSculptTool !== 'pan' && !spacePressed)
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
            className="flex items-center justify-center p-4 will-change-transform"
          >
            <div className="relative">
              <canvas
                ref={previewCanvasRef}
                onContextMenu={(e) => e.preventDefault()}
                className="max-h-[78dvh] max-w-[92vw] rounded-xl border border-[var(--ww-border)] shadow-2xl lg:max-h-[84dvh] lg:max-w-[74vw]"
                style={{
                  aspectRatio: `${orientMeta.gridWidth} / ${orientMeta.gridHeight}`,
                }}
              />

              {/* Crop Region Selection Overlay */}
              {cropMode && cropRect && (
                <div
                  className="pointer-events-none absolute rounded-sm border-2 border-[var(--ww-accent)] bg-[var(--ww-accent)]/12 shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]"
                  style={{
                    left: `${cropRect.x0 * 100}%`,
                    top: `${cropRect.y0 * 100}%`,
                    width: `${(cropRect.x1 - cropRect.x0) * 100}%`,
                    height: `${(cropRect.y1 - cropRect.y0) * 100}%`,
                  }}
                >
                  {cropReady && (
                    <div className="absolute -top-6 left-0 whitespace-nowrap rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
                      {Math.round(effectiveScale.scaleValue * (cropRect.x1 - cropRect.x0))}{' '}
                      {effectiveScale.scaleUnits} wide
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Sculpt Brush Cursor Indicator (sized to exact rendered canvas radius) */}
          {studioMode === 'sculpt' &&
            activeSculptTool !== 'pan' &&
            !cropMode &&
            !spacePressed &&
            hoverBrushPos && (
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
            {generatorKind === 'city'
              ? 'City Grid preview — drag to pan · Scroll or pinch to inspect streets & bridges'
              : generatorKind === 'sector'
                ? 'Star Sector preview — drag to pan · Scroll or pinch to inspect lanes & hubs'
                : cropMode
                  ? 'Drag a rectangle over any bay, island, or valley to generate a nested child map'
                  : studioMode === 'sculpt'
                    ? activeSculptTool === 'pan'
                      ? 'Hand tool active — drag to pan · Scroll/pinch to zoom'
                      : 'Drag to sculpt · Right-click, Middle-click, or Space + drag to pan · Scroll/pinch to zoom'
                    : 'Drag to pan · Scroll or pinch to inspect coastlines up close'}
          </div>

          {/* Floating error toast when sidebar is hidden */}
          {!sidebarOpen && error && (
            <div className="absolute top-14 left-3 z-20 max-w-sm rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-surface)]/95 px-3 py-2 text-xs text-[var(--ww-danger)] shadow-lg backdrop-blur-sm">
              {error}
            </div>
          )}

          {/* Confirm Back to Parent when Child Region is unsaved */}
          {confirmBackToParent && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              className="absolute top-14 left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/98 px-3.5 py-2.5 text-xs shadow-2xl backdrop-blur-sm"
            >
              <span className="font-medium text-[var(--ww-text)]">
                Discard unsaved child region?
              </span>
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={savingAction !== null}
                onClick={() => {
                  setConfirmBackToParent(false);
                  void bakeAndSave('new-map');
                }}
              >
                <Plus className="h-3 w-3" /> Save Child Map
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                onClick={handleRestoreParentDraft}
              >
                Discard
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setConfirmBackToParent(false)}
              >
                Cancel
              </Button>
            </div>
          )}

          {/* Crop Action Pill (stop propagation so viewport pointerdown never clears cropRect!) */}
          {cropMode && cropReady && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-2 shadow-xl backdrop-blur-sm"
            >
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCreateNestedRegionMap();
                }}
              >
                <Crop className="h-3.5 w-3.5" />
                Create Nested Region Map
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={(e) => {
                  e.stopPropagation();
                  exitCropMode();
                }}
              >
                Cancel
              </Button>
            </div>
          )}

          {/* Bottom-Left Cartographic Scale Bar + Zoom Controls */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            className="absolute bottom-3 left-3 flex flex-col items-start gap-2"
          >
            <div className="pointer-events-none rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)]/90 px-2.5 py-1.5 shadow-sm backdrop-blur-sm">
              <div className="mb-1 text-[10px] font-semibold tracking-wide text-[var(--ww-text)]">
                {scaleBar.label}
              </div>
              <div
                className="h-1.5 border-x-2 border-b-2 border-[var(--ww-text)]/80"
                style={{ width: scaleBar.barPx }}
              />
            </div>

            <div className="flex items-center gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 p-1 shadow-lg backdrop-blur-sm">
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

              {/* Top-level Generator Mode Switcher inside sidebar (always reachable on mobile & tablet) */}
              <div
                className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-1 md:hidden"
                role="tablist"
                aria-label="Map generator mode"
              >
                {GENERATOR_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={generatorKind === m.id}
                    onClick={() => handleGeneratorKindChange(m.id)}
                    className={`rounded-lg px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      generatorKind === m.id
                        ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* Mode Switch: From Scratch / Sculpt (Terrain only) */}
              {generatorKind === 'terrain' && (
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      exitCropMode();
                      setStudioMode('scratch');
                    }}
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
                    onClick={() => {
                      exitCropMode();
                      setStudioMode('sculpt');
                    }}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                      studioMode === 'sculpt'
                        ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    Sculpt Brushes {hasSculptEdits ? '•' : ''}
                  </button>
                </div>
              )}

              {/* Sculpt Brush Controls (when in Terrain Sculpt mode) */}
              {generatorKind === 'terrain' && studioMode === 'sculpt' && (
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
                    <button
                      type="button"
                      title="Pan the map without sculpting"
                      onClick={() => setActiveSculptTool('pan')}
                      className={`col-span-2 flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        activeSculptTool === 'pan'
                          ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                          : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                      }`}
                    >
                      <Hand className="h-3.5 w-3.5 shrink-0" />
                      <span>Hand / Pan</span>
                    </button>
                    {SCULPT_BRUSHES.map(({ id, label, hint, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        title={hint}
                        onClick={() => setActiveSculptTool(id)}
                        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-left text-[11px] font-medium transition-colors cursor-pointer ${
                          activeSculptTool === id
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
                      <span className="font-medium text-[var(--ww-text)]">
                        {brushCells} cells
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={brushSlider}
                      onChange={(e) => setBrushSlider(Number(e.target.value))}
                      className="w-full accent-[var(--ww-accent)]"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] p-0.5 text-[10px]">
                      {(['soft', 'hard'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setBrushEdge(mode)}
                          className={`rounded-md px-2 py-1 font-medium capitalize cursor-pointer ${
                            brushEdge === mode
                              ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                              : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                          }`}
                        >
                          {mode} Edge
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setPenOnly((p) => !p)}
                      title="Stylus draws while single-finger touch always pans"
                      className={`rounded-lg border px-2 py-1 text-[10px] font-medium transition-colors cursor-pointer ${
                        penOnly
                          ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                          : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                      }`}
                    >
                      Pen only
                    </button>
                  </div>
                </div>
              )}

              {/* Parent-Child Terrain Lock Banner */}
              {generatorKind === 'terrain' && isCroppedRegion && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-2 text-[11px]">
                  <span className="flex items-center gap-1.5 text-[var(--ww-text-muted)]">
                    {terrainLocked ? (
                      <>
                        <Lock className="h-3 w-3 shrink-0 text-[var(--ww-accent)]" />
                        Locked to match parent map
                      </>
                    ) : (
                      <>
                        <Unlock className="h-3 w-3 shrink-0 text-amber-500" />
                        Detached from parent terrain
                      </>
                    )}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTerrainUnlocked((u) => !u)}
                    className="shrink-0 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--ww-text)] hover:border-[var(--ww-accent)]/50 cursor-pointer"
                  >
                    {terrainLocked ? 'Unlock Terrain' : 'Re-lock'}
                  </button>
                </div>
              )}

              {/* Generator-Specific Template, Seed, Orientation, Sliders & Styles */}
              {generatorKind === 'city' ? (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                      City Template
                    </label>
                    <select
                      value={cityRecipe.template}
                      onChange={(e) =>
                        setCityRecipe((prev) => ({
                          ...prev,
                          template: e.target.value as CityTemplateId,
                        }))
                      }
                      className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                    >
                      {CITY_TEMPLATES.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.label} — {tpl.description}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                        City Seed
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={cityRecipe.seed}
                          onChange={(e) =>
                            setCityRecipe((prev) => ({ ...prev, seed: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setCityRecipe((prev) => ({ ...prev, seed: generateRandomSeed() }))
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
                              cityRecipe.orientation === opt.id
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

                  <div className="space-y-2.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3">
                    {CITY_SLIDER_DEFS.map(({ key, label, low, high }) => (
                      <div key={key}>
                        <div className="mb-0.5 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[var(--ww-text)]">{label}</span>
                          <span className="text-[var(--ww-text-muted)]">
                            {cityRecipe.sliders[key]}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={cityRecipe.sliders[key]}
                          onChange={(e) =>
                            setCityRecipe((prev) => ({
                              ...prev,
                              sliders: { ...prev.sliders, [key]: Number(e.target.value) },
                            }))
                          }
                          className="w-full accent-[var(--ww-accent)]"
                        />
                        <div className="flex justify-between text-[10px] text-[var(--ww-text-muted)]">
                          <span>{low}</span>
                          <span>{high}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[var(--ww-text-muted)]">
                      City Style (Offline)
                    </span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {CITY_STYLES.map((style) => {
                        const active = cityRecipe.style === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            onClick={() =>
                              setCityRecipe((prev) => ({
                                ...prev,
                                style: style.id as CityStyleId,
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

                  {/* Interactive Vector City Layer Toggle */}
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2.5 text-xs">
                    <input
                      type="checkbox"
                      checked={includeVectorOverlay}
                      onChange={(e) => setIncludeVectorOverlay(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 accent-[var(--ww-accent)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-[var(--ww-text)]">
                        Include Vector Districts, Streets &amp; Landmarks
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-[var(--ww-text-muted)]">
                        Saves a clean backdrop image with live zoom-crisp highways, bridges, named streets, districts &amp; clickable landmarks.
                      </span>
                    </span>
                  </label>
                </>
              ) : generatorKind === 'sector' ? (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                      Sector Template
                    </label>
                    <select
                      value={sectorRecipe.template}
                      onChange={(e) =>
                        setSectorRecipe((prev) => ({
                          ...prev,
                          template: e.target.value as SectorTemplateId,
                        }))
                      }
                      className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                    >
                      {SECTOR_TEMPLATES.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.label} — {tpl.description}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                        Sector Seed
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={sectorRecipe.seed}
                          onChange={(e) =>
                            setSectorRecipe((prev) => ({ ...prev, seed: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setSectorRecipe((prev) => ({ ...prev, seed: generateRandomSeed() }))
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
                              sectorRecipe.orientation === opt.id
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

                  <div className="space-y-2.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3">
                    {SECTOR_SLIDER_DEFS.map(({ key, label, low, high }) => (
                      <div key={key}>
                        <div className="mb-0.5 flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[var(--ww-text)]">{label}</span>
                          <span className="text-[var(--ww-text-muted)]">
                            {sectorRecipe.sliders[key]}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={sectorRecipe.sliders[key]}
                          onChange={(e) =>
                            setSectorRecipe((prev) => ({
                              ...prev,
                              sliders: { ...prev.sliders, [key]: Number(e.target.value) },
                            }))
                          }
                          className="w-full accent-[var(--ww-accent)]"
                        />
                        <div className="flex justify-between text-[10px] text-[var(--ww-text-muted)]">
                          <span>{low}</span>
                          <span>{high}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-[var(--ww-text-muted)]">
                      Sector Style (Offline)
                    </span>
                    <div className="grid grid-cols-1 gap-1.5">
                      {SECTOR_STYLES.map((style) => {
                        const active = sectorRecipe.style === style.id;
                        return (
                          <button
                            key={style.id}
                            type="button"
                            onClick={() =>
                              setSectorRecipe((prev) => ({
                                ...prev,
                                style: style.id as SectorStyleId,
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
                </>
              ) : (
                <>
                  {/* Landmass Template */}
                  <div className={terrainLocked ? 'opacity-60' : ''}>
                    <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                      Landmass Template
                    </label>
                    <select
                      value={recipe.template}
                      disabled={terrainLocked}
                      onChange={(e) =>
                        setRecipe((prev) => ({
                          ...prev,
                          template: e.target.value as TerrainTemplateId,
                        }))
                      }
                      className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-3 py-2 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none disabled:cursor-not-allowed"
                    >
                      {TERRAIN_TEMPLATES.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.label} — {tpl.description}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Seed & Reroll + Orientation */}
                  <div className={`grid grid-cols-2 gap-2.5 ${terrainLocked ? 'opacity-60' : ''}`}>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                        World Seed
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={recipe.seed}
                          disabled={terrainLocked}
                          onChange={(e) =>
                            setRecipe((prev) => ({ ...prev, seed: e.target.value }))
                          }
                          className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none disabled:cursor-not-allowed"
                        />
                        <button
                          type="button"
                          disabled={terrainLocked}
                          onClick={() =>
                            setRecipe((prev) => ({ ...prev, seed: generateRandomSeed() }))
                          }
                          title="Reroll Seed"
                          className="flex shrink-0 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 text-[var(--ww-accent)] hover:bg-[var(--ww-surface-elevated)] disabled:cursor-not-allowed cursor-pointer"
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
                            disabled={terrainLocked}
                            onClick={() => handleOrientationChange(opt.id)}
                            className={`rounded-lg border px-1 py-1.5 text-[10px] font-medium transition-colors disabled:cursor-not-allowed cursor-pointer ${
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
                  <div className={`space-y-2.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 ${terrainLocked ? 'opacity-60' : ''}`}>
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
                          disabled={terrainLocked}
                          value={recipe.sliders[key]}
                          onChange={(e) => handleSliderChange(key, Number(e.target.value))}
                          className="w-full accent-[var(--ww-accent)] disabled:cursor-not-allowed"
                        />
                        <div className="flex justify-between text-[10px] text-[var(--ww-text-muted)]">
                          <span>{low}</span>
                          <span>{high}</span>
                        </div>
                        {key === 'rivers' && (
                          <p className="mt-1 text-[10px] leading-snug text-[var(--ww-text-muted)]/85">
                            Baked into terrain image—set to 0 to remove. Traces rivers downhill from peaks to sea.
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

                  {/* Interactive Vector World Layer Toggle */}
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2.5 text-xs">
                    <input
                      type="checkbox"
                      checked={includeVectorOverlay}
                      onChange={(e) => setIncludeVectorOverlay(e.target.checked)}
                      className="mt-0.5 h-3.5 w-3.5 accent-[var(--ww-accent)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-[var(--ww-text)]">
                        Include Vector Settlements, Roads &amp; Names
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-snug text-[var(--ww-text-muted)]">
                        Adds clickable capitals, ports, towns, realm borders, roads &amp; named geography that stay crisp at any zoom.
                      </span>
                    </span>
                  </label>
                </>
              )}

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
              {isCroppedRegion && (
                <p className="text-center text-[10px] leading-snug text-[var(--ww-text-muted)]">
                  {sessionParentMapId
                    ? 'Saves linked under the parent map with a pin at this region’s center.'
                    : 'Save the parent map first to auto-link pins.'}
                </p>
              )}
              <Button
                type="button"
                variant="primary"
                disabled={savingAction !== null}
                onClick={() => void bakeAndSave('new-map')}
                className="w-full justify-center"
              >
                <Plus className="h-3.5 w-3.5" />
                {savingAction === 'new-map'
                  ? 'Baking Map…'
                  : isCroppedRegion
                    ? 'Save Child Map'
                    : 'Create as New Map'}
              </Button>
              {activeMap && onApplyAsBaseImage && !isCroppedRegion && (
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
