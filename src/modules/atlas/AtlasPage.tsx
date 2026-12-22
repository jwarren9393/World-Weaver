import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Compass,
  Eraser,
  Eye,
  EyeOff,
  Hexagon,
  Layers,
  MapPin,
  Mountain,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Route,
  Ruler,
  Settings2,
  Sparkles,
  Stamp,
  Trash2,
  Type,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { createEntity, getMediaAsset, listEntities, type EntityRecord } from '../entities';
import { getDefaultProfileIdForPack } from '../generators';
import {
  getSettingPackLabelName,
  getSettingPackShortLabelName,
  sortStampsBySettingPack,
  useWorld,
} from '../worlds';
import { Badge, Button, Card } from '../../shared';
import { AllMapsView } from './AllMapsView';
import { AtlasCanvas, type AtlasCanvasHandle } from './AtlasCanvas';
import {
  createEmptyOverlayMeta,
  getPinMeta,
  getStrokeMeta,
  isOverlayRowOwnedByBranch,
  loadMapOverlayMeta,
  removePinMeta,
  removeStrokeMeta,
  saveMapOverlayMeta,
  setPinMeta,
  setStrokeMeta,
  ZOOM_TIER_LABELS,
  ZOOM_TIERS,
  type LabelPreset,
  type MapOverlayMetadata,
  type StampKind,
  type StampSize,
  type StrokeOverlayMeta,
  type ZoomTier,
} from './atlasMetadata';
import {
  buildMapBreadcrumbs,
  computePathDistance,
  defaultLayerKindForTool,
  formatDistance,
  isLayerVisible,
  isRangeVisibleAtDate,
  isRangeVisibleInEra,
} from './geometry';
import { resolveInitialAtlasMapId } from './mapHub';
import { MapModal } from './MapModal';
import { PinPopover } from './PinPopover';
import {
  deleteMapTerrainRecipe,
  getRecipeGeneratorKind,
  loadProceduralMapRecipe,
  saveProceduralMapRecipe,
  type ProceduralMapRecipe,
  type TerrainRegionBounds,
} from './proceduralTerrain';
import { RegionCardPopover } from './RegionCardPopover';
import { clearSavedSketchDraft, RenderSketchModal } from './RenderSketchModal';
import type { MapGenerationMode } from './sketchRender';
import {
  getLabelPresetDef,
  getStampDef,
  LABEL_PRESETS,
  STAMP_DEFS,
  StampIcon,
  type StampCategory,
} from './stamps';
import { TerrainStudioModal } from './TerrainStudioModal';
import { VectorNodePopover } from './VectorNodePopover';
import type { SelectedVectorTarget } from './VectorOverlayLayer';
import {
  addVectorNode,
  addVectorRegion,
  appendCappedVectorUndoEntry,
  connectVectorNodesWithRoad,
  createEmptyMapVectorData,
  createVectorHistoryState,
  DEFAULT_VECTOR_LAYER_VISIBILITY,
  deleteMapVectorData,
  listRoadsForNode,
  loadMapVectorData,
  pushVectorHistory,
  removeVectorFeature,
  removeVectorNode,
  removeVectorRegion,
  saveMapVectorData,
  stepVectorRedo,
  stepVectorUndo,
  updateVectorNode,
  updateVectorRegion,
  type MapVectorData,
  type VectorHistoryState,
  type VectorLayerVisibility,
  type VectorNode,
  type VectorPoint,
  type VectorRegion,
} from './vectorData';
import {
  createMap,
  createMapLayer,
  createMapPin,
  createMapStroke,
  deleteMap,
  deleteMapLayer,
  deleteMapPin,
  deleteMapStroke,
  listErasForAtlas,
  listMapLayers,
  listMapPins,
  listMaps,
  listMapStrokes,
  updateMap,
  updateMapLayer,
  updateMapPin,
  updateMapStroke,
} from './repository';
import {
  CARTOGRAPHY_COLORS,
  MAP_LAYER_KINDS,
  type AtlasEraRecord,
  type AtlasTool,
  type CreateMapInput,
  type MapLayerKind,
  type MapLayerRecord,
  type MapPinRecord,
  type MapRecord,
  type MapStrokeRecord,
  type StrokePoint,
  type StrokeTool,
  type UpdateMapInput,
  type UpdateMapPinInput,
} from './types';

export function AtlasPage(): React.JSX.Element {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeWorld, activeBranch, activeSettingPack, createWorld } = useWorld();

  const canvasRef = useRef<AtlasCanvasHandle | null>(null);

  const [maps, setMaps] = useState<MapRecord[]>([]);
  const [activeMapId, setActiveMapId] = useState<string | null>(null);
  const activeMapIdRef = useRef<string | null>(activeMapId);
  useEffect(() => {
    activeMapIdRef.current = activeMapId;
  }, [activeMapId]);
  const [layers, setLayers] = useState<MapLayerRecord[]>([]);
  const [pins, setPins] = useState<MapPinRecord[]>([]);
  const [strokes, setStrokes] = useState<MapStrokeRecord[]>([]);
  const [eras, setEras] = useState<AtlasEraRecord[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [baseMediaOpfsPath, setBaseMediaOpfsPath] = useState<string | null>(null);
  const [overlayMeta, setOverlayMeta] = useState<MapOverlayMetadata>(() => createEmptyOverlayMeta());
  const overlayMetaRef = useRef<MapOverlayMetadata>(overlayMeta);
  useEffect(() => {
    overlayMetaRef.current = overlayMeta;
  }, [overlayMeta]);

  const [tool, setTool] = useState<AtlasTool>('select');
  const [regionMode, setRegionMode] = useState<'corners' | 'freeform'>('corners');
  const [penOnly, setPenOnly] = useState(false);
  const [strokeColor, setStrokeColor] = useState<string>(CARTOGRAPHY_COLORS[0]);
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const fillOpacity = 0.2;

  // Phase B: Zoom tiers, Stamps, Labels
  const [showAllZoomTiers, setShowAllZoomTiers] = useState(false);
  const [vectorData, setVectorData] = useState<MapVectorData | null>(null);
  const vectorDataRef = useRef<MapVectorData | null>(vectorData);
  useEffect(() => {
    vectorDataRef.current = vectorData;
  }, [vectorData]);
  const [vectorVisibility, setVectorVisibility] = useState<VectorLayerVisibility>(() => ({
    ...DEFAULT_VECTOR_LAYER_VISIBILITY,
  }));
  const [selectedVectorTarget, setSelectedVectorTarget] = useState<SelectedVectorTarget | null>(null);
  const [editingVectorRegionId, setEditingVectorRegionId] = useState<string | null>(null);
  const [placingVectorPlace, setPlacingVectorPlace] = useState(false);
  const [connectingRoadFromId, setConnectingRoadFromId] = useState<string | null>(null);
  const [vectorHistory, setVectorHistory] = useState<VectorHistoryState>(() =>
    createVectorHistoryState(),
  );
  const [vectorUndoToast, setVectorUndoToast] = useState<string | null>(null);
  const vectorToastTimerRef = useRef<number | null>(null);
  const [activeStampKind, setActiveStampKind] = useState<StampKind>('mountain');
  const [stampCategoryFilter, setStampCategoryFilter] = useState<'all' | StampCategory>('all');
  const [activeStampSize, setActiveStampSize] = useState<StampSize>('m');
  const [activeStampZoomTier, setActiveStampZoomTier] = useState<ZoomTier>('world');
  const [activeLabelPreset, setActiveLabelPreset] = useState<LabelPreset>('region');
  const [activeLabelSize, setActiveLabelSize] = useState<StampSize>('m');
  const [activeLabelRotation, setActiveLabelRotation] = useState<number>(0);
  const [activeLabelZoomTier, setActiveLabelZoomTier] = useState<ZoomTier>('world');

  const [layerOverrides, setLayerOverrides] = useState<Record<string, boolean>>({});
  const [activeEraId, setActiveEraId] = useState<string | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [newLayerName, setNewLayerName] = useState('');
  const [newLayerKind, setNewLayerKind] = useState<MapLayerKind>('annotations');
  const [confirmDeleteLayerId, setConfirmDeleteLayerId] = useState<string | null>(null);
  const [layerError, setLayerError] = useState<string | null>(null);

  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>(null);
  const [strokeLabelDraft, setStrokeLabelDraft] = useState('');
  const [draftVertexCount, setDraftVertexCount] = useState(0);
  const [undoHistory, setUndoHistory] = useState<Array<{ kind: 'stroke' | 'pin' | 'vector'; id: string }>>([]);
  const [zoomPercent, setZoomPercent] = useState(100);

  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [editingMap, setEditingMap] = useState<MapRecord | null>(null);
  const [renderSketchOpen, setRenderSketchOpen] = useState(false);
  const [generatorMode, setGeneratorMode] = useState<MapGenerationMode>('sketch');
  const [generatorDefaults, setGeneratorDefaults] = useState<{
    title?: string;
    width?: number;
    height?: number;
  }>({});
  const [terrainStudioOpen, setTerrainStudioOpen] = useState(false);
  const [terrainStudioDefaults, setTerrainStudioDefaults] = useState<{
    title?: string;
    width?: number;
    height?: number;
    parentMapId?: string | null;
    scaleValue?: number;
    scaleUnits?: string;
  }>({});
  const sortedStampDefs = useMemo(() => {
    const sorted = sortStampsBySettingPack(STAMP_DEFS, activeSettingPack);
    if (stampCategoryFilter === 'all') return sorted;
    return sorted.filter((d) => d.category === stampCategoryFilter);
  }, [activeSettingPack, stampCategoryFilter]);
  const [activeMapTerrainRecipe, setActiveMapTerrainRecipe] =
    useState<ProceduralMapRecipe | null>(null);
  const [terrainStudioInitialRecipe, setTerrainStudioInitialRecipe] =
    useState<ProceduralMapRecipe | null>(null);
  const [studioTargetMap, setStudioTargetMap] = useState<MapRecord | null>(null);
  const [confirmClearCanvas, setConfirmClearCanvas] = useState(false);
  const [clearingCanvas, setClearingCanvas] = useState(false);
  const [blankHintDismissedMapId, setBlankHintDismissedMapId] = useState<string | null>(null);
  const [quickWorldName, setQuickWorldName] = useState('');
  const [creatingWorld, setCreatingWorld] = useState(false);
  const [worldCreateError, setWorldCreateError] = useState<string | null>(null);

  const requestedMapId = searchParams.get('map');
  const requestedMapIdRef = useRef<string | null>(requestedMapId);
  const searchParamsRef = useRef(searchParams);
  useEffect(() => {
    requestedMapIdRef.current = requestedMapId;
  }, [requestedMapId]);
  useEffect(() => {
    searchParamsRef.current = searchParams;
  }, [searchParams]);
  const requestedPinId = searchParams.get('pin');
  const requestedEraId = searchParams.get('era');
  const requestedDateRaw = searchParams.get('date');
  const activeDateOrder = useMemo(() => {
    if (requestedDateRaw === null || requestedDateRaw.trim() === '') return null;
    const parsed = Number(requestedDateRaw);
    return Number.isFinite(parsed) ? parsed : null;
  }, [requestedDateRaw]);

  useEffect(() => {
    if (requestedEraId && eras.some((e) => e.id === requestedEraId)) {
      setActiveEraId(requestedEraId);
    } else if (!requestedEraId) {
      setActiveEraId((prev) => (prev && eras.some((e) => e.id === prev) ? prev : null));
    }
  }, [requestedEraId, eras]);

  const worldMapsReqRef = useRef(0);
  const loadWorldMaps = useCallback(async () => {
    const reqId = ++worldMapsReqRef.current;
    if (!activeWorld || !activeBranch) {
      setMaps([]);
      setActiveMapId(null);
      setEras([]);
      setEntities([]);
      return;
    }

    const [worldMaps, worldEras, worldEntities] = await Promise.all([
      listMaps(activeWorld.id),
      listErasForAtlas(activeWorld.id, activeBranch.id),
      listEntities(activeWorld.id, activeBranch.id),
    ]);
    if (reqId !== worldMapsReqRef.current) return;

    setMaps(worldMaps);
    setEras(worldEras);
    setEntities(worldEntities);

    const nextMapId = resolveInitialAtlasMapId(requestedMapIdRef.current, worldMaps);
    setActiveMapId(nextMapId);
    if (requestedMapIdRef.current && !nextMapId) {
      const next = new URLSearchParams(searchParamsRef.current);
      next.delete('map');
      next.delete('pin');
      setSearchParams(next, { replace: true });
    }
  }, [activeWorld, activeBranch, setSearchParams]);

  useEffect(() => {
    void loadWorldMaps();
  }, [loadWorldMaps]);

  const activeMap = useMemo(
    () => maps.find((m) => m.id === activeMapId) ?? null,
    [maps, activeMapId],
  );
  const activeMapRef = useRef<MapRecord | null>(activeMap);
  useEffect(() => {
    activeMapRef.current = activeMap;
  }, [activeMap]);
  const activeMapIdValue = activeMap?.id ?? null;
  const activeBranchIdValue = activeBranch?.id ?? null;

  // Sync ?map= URL parameter when activeMapId changes
  const selectMap = useCallback(
    (mapId: string, focusPinId?: string | null) => {
      setActiveMapId(mapId);
      setSelectedPinId(focusPinId ?? null);
      setSelectedStrokeId(null);
      setSelectedVectorTarget(null);
      setEditingVectorRegionId(null);
      setPlacingVectorPlace(false);
      setConnectingRoadFromId(null);
      setVectorHistory(createVectorHistoryState());
      setVectorUndoToast(null);
      setUndoHistory([]);
      const next = new URLSearchParams(searchParams);
      next.set('map', mapId);
      if (focusPinId) {
        next.set('pin', focusPinId);
      } else {
        next.delete('pin');
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleBackToAllMaps = useCallback(() => {
    setActiveMapId(null);
    setSelectedPinId(null);
    setSelectedStrokeId(null);
    setSelectedVectorTarget(null);
    setPlacingVectorPlace(false);
    setConnectingRoadFromId(null);
    setVectorHistory(createVectorHistoryState());
    setVectorUndoToast(null);
    setUndoHistory([]);
    setLayersOpen(false);
    setConfirmClearCanvas(false);
    const next = new URLSearchParams(searchParams);
    next.delete('map');
    next.delete('pin');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // Load layers, pins, strokes, base media asset, and optional procedural terrain recipe for the active map
  useEffect(() => {
    if (!activeMapIdValue || !activeBranchIdValue) {
      setLayers([]);
      setPins([]);
      setStrokes([]);
      setBaseMediaOpfsPath(null);
      setActiveMapTerrainRecipe(null);
      vectorDataRef.current = null;
      setVectorData(null);
      setSelectedVectorTarget(null);
      const empty = createEmptyOverlayMeta();
      overlayMetaRef.current = empty;
      setOverlayMeta(empty);
      return;
    }

    let cancelled = false;
    setSelectedStrokeId(null);
    setUndoHistory([]);
    const currentBaseMediaId = activeMapRef.current?.baseMediaId ?? null;

    void Promise.all([
      listMapLayers(activeMapIdValue),
      listMapPins(activeMapIdValue, activeBranchIdValue),
      listMapStrokes(activeMapIdValue, activeBranchIdValue),
      currentBaseMediaId ? getMediaAsset(currentBaseMediaId) : Promise.resolve(null),
      loadProceduralMapRecipe(activeMapIdValue),
      loadMapOverlayMeta(activeMapIdValue),
      loadMapVectorData(activeMapIdValue),
    ]).then(([mapLayers, mapPins, mapStrokes, media, savedRecipe, savedMeta, savedVector]) => {
      if (cancelled) return;
      setLayers(mapLayers);
      setPins(mapPins);
      setStrokes(mapStrokes);
      setBaseMediaOpfsPath(media?.opfsPath ?? null);
      setActiveMapTerrainRecipe(savedRecipe);
      vectorDataRef.current = savedVector;
      setVectorData(savedVector);
      setSelectedVectorTarget(null);
      setEditingVectorRegionId(null);
      setPlacingVectorPlace(false);
      setConnectingRoadFromId(null);
      setVectorHistory(createVectorHistoryState());
      setVectorUndoToast(null);
      overlayMetaRef.current = savedMeta;
      setOverlayMeta(savedMeta);

      if (requestedPinId) {
        const target = mapPins.find(
          (p) => p.id === requestedPinId || p.overridesPinId === requestedPinId,
        );
        if (target) {
          setSelectedPinId(target.id);
          window.requestAnimationFrame(() => {
            canvasRef.current?.centerOnNorm(target.xNorm, target.yNorm);
          });
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeMapIdValue, activeBranchIdValue, requestedPinId]);

  const activeEra = useMemo(
    () => eras.find((e) => e.id === activeEraId) ?? null,
    [eras, activeEraId],
  );

  const visibleLayerIds = useMemo(() => {
    const ids = new Set<string>();
    for (const layer of layers) {
      if (isLayerVisible(layer, layerOverrides, activeEraId)) {
        ids.add(layer.id);
      }
    }
    return ids;
  }, [layers, layerOverrides, activeEraId]);

  const visiblePins = useMemo(
    () =>
      pins.filter(
        (p) =>
          visibleLayerIds.has(p.layerId) &&
          isRangeVisibleInEra(p.validFromOrder, p.validToOrder, activeEra) &&
          isRangeVisibleAtDate(p.validFromOrder, p.validToOrder, activeDateOrder),
      ),
    [pins, visibleLayerIds, activeEra, activeDateOrder],
  );

  const visibleStrokes = useMemo(
    () =>
      strokes.filter(
        (s) =>
          visibleLayerIds.has(s.layerId) &&
          isRangeVisibleInEra(s.validFromOrder, s.validToOrder, activeEra) &&
          isRangeVisibleAtDate(s.validFromOrder, s.validToOrder, activeDateOrder),
      ),
    [strokes, visibleLayerIds, activeEra, activeDateOrder],
  );

  const selectedPin = useMemo(
    () => pins.find((p) => p.id === selectedPinId) ?? null,
    [pins, selectedPinId],
  );

  const selectedStroke = useMemo(
    () => strokes.find((s) => s.id === selectedStrokeId) ?? null,
    [strokes, selectedStrokeId],
  );

  const selectedStrokeMeta = useMemo(
    () =>
      selectedStroke
        ? getStrokeMeta(overlayMeta, selectedStroke.id, selectedStroke.overridesStrokeId)
        : undefined,
    [overlayMeta, selectedStroke],
  );

  const entitiesById = useMemo(() => {
    const map = new Map<string, EntityRecord>();
    for (const ent of entities) {
      map.set(ent.id, ent);
      if (ent.overridesEntityId) {
        map.set(ent.overridesEntityId, ent);
      }
    }
    return map;
  }, [entities]);

  const showVectorToast = useCallback((message: string) => {
    setVectorUndoToast(message);
    if (vectorToastTimerRef.current !== null) {
      window.clearTimeout(vectorToastTimerRef.current);
    }
    vectorToastTimerRef.current = window.setTimeout(() => {
      setVectorUndoToast(null);
      vectorToastTimerRef.current = null;
    }, 6500);
  }, []);

  useEffect(() => {
    return () => {
      if (vectorToastTimerRef.current !== null) {
        window.clearTimeout(vectorToastTimerRef.current);
      }
    };
  }, []);

  // Cancel Add Place / Connect Road on Escape
  useEffect(() => {
    if (!placingVectorPlace && !connectingRoadFromId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !activeMap ||
        mapModalOpen ||
        terrainStudioOpen ||
        renderSketchOpen ||
        Boolean(document.querySelector('[role="dialog"]'))
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setPlacingVectorPlace(false);
        setConnectingRoadFromId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    placingVectorPlace,
    connectingRoadFromId,
    activeMap,
    mapModalOpen,
    terrainStudioOpen,
    renderSketchOpen,
  ]);

  // Clear Edit Shape handles whenever selection moves off that region or leaving Browse mode
  useEffect(() => {
    if (!editingVectorRegionId) return;
    if (
      tool !== 'select' ||
      selectedVectorTarget?.kind !== 'region' ||
      selectedVectorTarget.id !== editingVectorRegionId
    ) {
      setEditingVectorRegionId(null);
    }
  }, [editingVectorRegionId, tool, selectedVectorTarget]);

  const persistVectorData = useCallback(
    async (next: MapVectorData, recordUndo?: { toastMessage?: string }) => {
      if (!activeMap) return;
      if (recordUndo) {
        const snapshot = vectorDataRef.current ?? createEmptyMapVectorData(next.generatorKind);
        setVectorHistory((prev) => pushVectorHistory(prev, snapshot));
        setUndoHistory((prev) =>
          appendCappedVectorUndoEntry(prev, {
            kind: 'vector',
            id: `vec-${Date.now().toString(36)}`,
          }),
        );
        if (recordUndo.toastMessage) {
          showVectorToast(recordUndo.toastMessage);
        }
      }
      vectorDataRef.current = next;
      setVectorData(next);
      await saveMapVectorData(activeMap.id, next);
    },
    [activeMap, showVectorToast],
  );

  const handleUndoVector = useCallback(async () => {
    const current = vectorDataRef.current;
    if (!activeMap || !current || vectorHistory.past.length === 0) return;
    const { next, history } = stepVectorUndo(vectorHistory, current);
    if (!next) return;
    setVectorHistory(history);
    setUndoHistory((prev) => {
      const idx = [...prev].reverse().findIndex((u) => u.kind === 'vector');
      if (idx === -1) return prev;
      const realIdx = prev.length - 1 - idx;
      return [...prev.slice(0, realIdx), ...prev.slice(realIdx + 1)];
    });
    setVectorUndoToast(null);
    if (vectorToastTimerRef.current !== null) {
      window.clearTimeout(vectorToastTimerRef.current);
      vectorToastTimerRef.current = null;
    }
    setSelectedVectorTarget(null);
    setConnectingRoadFromId(null);
    vectorDataRef.current = next;
    setVectorData(next);
    await saveMapVectorData(activeMap.id, next);
  }, [activeMap, vectorHistory]);

  const handleRedoVector = useCallback(async () => {
    const current = vectorDataRef.current;
    if (!activeMap || !current || vectorHistory.future.length === 0) return;
    const { next, history } = stepVectorRedo(vectorHistory, current);
    if (!next) return;
    setVectorHistory(history);
    setUndoHistory((prev) =>
      appendCappedVectorUndoEntry(prev, {
        kind: 'vector',
        id: `vec-redo-${Date.now().toString(36)}`,
      }),
    );
    setSelectedVectorTarget(null);
    setConnectingRoadFromId(null);
    vectorDataRef.current = next;
    setVectorData(next);
    await saveMapVectorData(activeMap.id, next);
  }, [activeMap, vectorHistory]);

  const selectedVectorNode = useMemo(
    () =>
      selectedVectorTarget?.kind === 'node' && vectorData
        ? vectorData.nodes.find((n) => n.id === selectedVectorTarget.id) ?? null
        : null,
    [selectedVectorTarget, vectorData],
  );

  const selectedVectorRegion = useMemo(
    () =>
      selectedVectorTarget?.kind === 'region' && vectorData
        ? vectorData.regions.find((r) => r.id === selectedVectorTarget.id) ?? null
        : null,
    [selectedVectorTarget, vectorData],
  );

  const selectedVectorFeature = useMemo(
    () =>
      selectedVectorTarget?.kind === 'feature' && vectorData
        ? vectorData.features.find((f) => f.id === selectedVectorTarget.id) ?? null
        : null,
    [selectedVectorTarget, vectorData],
  );

  const selectedVectorNodeRegionName = useMemo(() => {
    if (!selectedVectorNode?.regionId || !vectorData) return null;
    return vectorData.regions.find((r) => r.id === selectedVectorNode.regionId)?.name ?? null;
  }, [selectedVectorNode, vectorData]);

  const selectedNodeConnectedRoads = useMemo(() => {
    if (!selectedVectorNode || !vectorData) return [];
    return listRoadsForNode(vectorData, selectedVectorNode.id);
  }, [selectedVectorNode, vectorData]);

  const handleSelectVectorTarget = useCallback(
    async (target: SelectedVectorTarget | null) => {
      const current = vectorDataRef.current;
      if (connectingRoadFromId && target?.kind === 'node' && current) {
        if (target.id !== connectingRoadFromId) {
          const fromNode = current.nodes.find((n) => n.id === connectingRoadFromId);
          const toNode = current.nodes.find((n) => n.id === target.id);
          const { data: next, feature } = connectVectorNodesWithRoad(
            current,
            connectingRoadFromId,
            target.id,
          );
          setConnectingRoadFromId(null);
          if (feature) {
            await persistVectorData(next, {
              toastMessage: `Connected ${fromNode?.name ?? 'place'} to ${toNode?.name ?? 'place'}`,
            });
          } else {
            showVectorToast('Road already exists between those places');
          }
          setSelectedVectorTarget({ kind: 'node', id: connectingRoadFromId });
        } else {
          setConnectingRoadFromId(null);
        }
        return;
      }
      if (connectingRoadFromId && !target) {
        setConnectingRoadFromId(null);
        return;
      }
      setSelectedVectorTarget(target);
    },
    [connectingRoadFromId, persistVectorData, showVectorToast],
  );

  const handlePlaceVectorNode = useCallback(
    async (xNorm: number, yNorm: number) => {
      const current = vectorDataRef.current;
      if (!current) return;
      // Assign nearest realm region if one exists
      const realmCandidates = current.regions.filter(
        (r) => r.kind === 'realm' || r.kind === 'province',
      );
      let nearestRegionId: string | null = null;
      let bestDist = Infinity;
      for (const reg of realmCandidates) {
        const d = Math.hypot(reg.centerX - xNorm, reg.centerY - yNorm);
        if (d < bestDist) {
          bestDist = d;
          nearestRegionId = reg.id;
        }
      }
      const { data: next, node } = addVectorNode(current, {
        name: 'New Place',
        kind: 'town',
        x: xNorm,
        y: yNorm,
        tier: 2,
        regionId: nearestRegionId,
      });
      setPlacingVectorPlace(false);
      setSelectedPinId(null);
      setSelectedStrokeId(null);
      setSelectedVectorTarget({ kind: 'node', id: node.id });
      await persistVectorData(next, { toastMessage: `Added ${node.name}` });
    },
    [persistVectorData],
  );

  const handleRenameVectorTarget = useCallback(
    async (nextName: string) => {
      const current = vectorDataRef.current;
      if (!current || !selectedVectorTarget) return;
      const next =
        selectedVectorTarget.kind === 'node'
          ? updateVectorNode(current, selectedVectorTarget.id, { name: nextName })
          : updateVectorRegion(current, selectedVectorTarget.id, { name: nextName });
      await persistVectorData(next, {});
    },
    [selectedVectorTarget, persistVectorData],
  );

  const handleUpdateVectorTargetSummary = useCallback(
    async (nextSummary: string) => {
      const current = vectorDataRef.current;
      if (!current || !selectedVectorTarget) return;
      const next =
        selectedVectorTarget.kind === 'node'
          ? updateVectorNode(current, selectedVectorTarget.id, { summary: nextSummary })
          : updateVectorRegion(current, selectedVectorTarget.id, { summary: nextSummary });
      await persistVectorData(next, {});
    },
    [selectedVectorTarget, persistVectorData],
  );

  const handleUpdateVectorNodeMeta = useCallback(
    async (patch: Partial<Pick<VectorNode, 'kind' | 'tier' | 'regionId'>>) => {
      const current = vectorDataRef.current;
      if (!current || selectedVectorTarget?.kind !== 'node') return;
      const next = updateVectorNode(current, selectedVectorTarget.id, patch);
      await persistVectorData(next, {});
    },
    [selectedVectorTarget, persistVectorData],
  );

  const handleUpdateVectorRegionMeta = useCallback(
    async (patch: Partial<Pick<VectorRegion, 'color' | 'tier'>>) => {
      const current = vectorDataRef.current;
      if (!current || selectedVectorTarget?.kind !== 'region') return;
      const next = updateVectorRegion(current, selectedVectorTarget.id, patch);
      await persistVectorData(next, {});
    },
    [selectedVectorTarget, persistVectorData],
  );

  const handleUpdateVectorRegionPolygon = useCallback(
    async (regionId: string, points: VectorPoint[]) => {
      const current = vectorDataRef.current;
      if (!current) return;
      const next = updateVectorRegion(current, regionId, { polygon: points });
      await persistVectorData(next, { toastMessage: 'Reshaped region' });
    },
    [persistVectorData],
  );

  const handleRemoveVectorRoad = useCallback(
    async (roadId: string) => {
      const current = vectorDataRef.current;
      if (!current) return;
      const road = current.features.find((f) => f.id === roadId);
      const next = removeVectorFeature(current, roadId);
      await persistVectorData(next, {
        toastMessage: `Removed ${road?.name ?? 'road'}`,
      });
    },
    [persistVectorData],
  );

  const handleLinkVectorTargetEntity = useCallback(
    async (entityId: string | null) => {
      const current = vectorDataRef.current;
      if (!current || !selectedVectorTarget) return;
      const next =
        selectedVectorTarget.kind === 'node'
          ? updateVectorNode(current, selectedVectorTarget.id, { entityId })
          : updateVectorRegion(current, selectedVectorTarget.id, { entityId });
      await persistVectorData(next);
    },
    [selectedVectorTarget, persistVectorData],
  );

  const handlePromoteVectorTargetToWiki = useCallback(
    async (overrides?: { name?: string; summary?: string }) => {
      const current = vectorDataRef.current;
      if (!activeWorld || !activeBranch || !current || !selectedVectorTarget) return;
      const item =
        selectedVectorTarget.kind === 'node'
          ? current.nodes.find((n) => n.id === selectedVectorTarget.id) ?? null
          : current.regions.find((r) => r.id === selectedVectorTarget.id) ?? null;
      if (!item) return;
      const nodeItem =
        selectedVectorTarget.kind === 'node'
          ? (item as VectorNode)
          : null;
      const regionItem =
        selectedVectorTarget.kind === 'region'
          ? (item as VectorRegion)
          : null;
      const regionName = nodeItem?.regionId
        ? current.regions.find((r) => r.id === nodeItem.regionId)?.name ?? null
        : null;
      const kindNote = nodeItem
        ? `${nodeItem.kind}${regionName ? ` in ${regionName}` : ''}`
        : regionItem?.kind ?? 'location';
      const finalName = overrides?.name?.trim() || item.name;
      const userNote = (
        overrides?.summary !== undefined ? overrides.summary : item.summary
      )?.trim();
      const summaryText = userNote
        ? userNote
        : `${finalName} — ${kindNote} on ${activeMap?.title ?? 'the map'}.`;
      const created = await createEntity({
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        entityType: 'location',
        name: finalName,
        summary: summaryText,
        body: userNote ? `*Map context:* ${kindNote} on ${activeMap?.title ?? 'the map'}.` : '',
        status: 'draft',
        tags: ['atlas', kindNote.split(' ')[0] ?? 'location'],
      });
      setEntities((prev) => [...prev, created]);
      await handleLinkVectorTargetEntity(created.id);
    },
    [
      activeWorld,
      activeBranch,
      activeMap?.title,
      selectedVectorTarget,
      handleLinkVectorTargetEntity,
    ],
  );

  const handleDeleteVectorTarget = useCallback(async () => {
    const current = vectorDataRef.current;
    if (!current || !selectedVectorTarget) return;
    const label =
      selectedVectorTarget.kind === 'feature'
        ? current.features.find((f) => f.id === selectedVectorTarget.id)?.name ?? 'road'
        : selectedVectorTarget.kind === 'node'
          ? current.nodes.find((n) => n.id === selectedVectorTarget.id)?.name ?? 'place'
          : current.regions.find((r) => r.id === selectedVectorTarget.id)?.name ?? 'region';
    const next =
      selectedVectorTarget.kind === 'node'
        ? removeVectorNode(current, selectedVectorTarget.id)
        : selectedVectorTarget.kind === 'feature'
          ? removeVectorFeature(current, selectedVectorTarget.id)
          : removeVectorRegion(current, selectedVectorTarget.id);
    setSelectedVectorTarget(null);
    setConnectingRoadFromId(null);
    await persistVectorData(next, {
      toastMessage: `Removed ${label}`,
    });
  }, [selectedVectorTarget, persistVectorData]);

  const persistOverlayMeta = useCallback(
    async (next: MapOverlayMetadata, targetMapId?: string) => {
      const resolvedMapId = targetMapId ?? activeMap?.id;
      if (!resolvedMapId) return;
      if (activeMapIdRef.current === resolvedMapId) {
        overlayMetaRef.current = next;
        setOverlayMeta(next);
      }
      await saveMapOverlayMeta(resolvedMapId, next);
    },
    [activeMap],
  );

  const handleUpdateStrokeMeta = useCallback(
    async (strokeId: string, patch: StrokeOverlayMeta) => {
      const target = strokes.find((s) => s.id === strokeId);
      const next = setStrokeMeta(
        overlayMetaRef.current,
        strokeId,
        patch,
        target?.overridesStrokeId,
      );
      await persistOverlayMeta(next);
    },
    [persistOverlayMeta, strokes],
  );

  const handleUpdateStrokeColor = useCallback(
    async (strokeId: string, color: string) => {
      const updated = await updateMapStroke(strokeId, { color }, activeBranch?.id);
      if (updated) {
        setStrokes((prev) => prev.map((s) => (s.id === strokeId ? updated : s)));
        if (selectedStrokeId === strokeId && updated.id !== strokeId) {
          setSelectedStrokeId(updated.id);
        }
      }
    },
    [activeBranch?.id, selectedStrokeId],
  );

  useEffect(() => {
    setStrokeLabelDraft(selectedStroke?.label ?? '');
  }, [selectedStroke]);

  const breadcrumbs = useMemo(
    () => (activeMap ? buildMapBreadcrumbs(maps, activeMap.id) : []),
    [maps, activeMap],
  );

  // Resolve target layer for a given tool, auto-creating one if missing
  const ensureLayerForTool = useCallback(
    async (targetTool: AtlasTool): Promise<MapLayerRecord | null> => {
      if (!activeMap) return null;
      const desiredKind = defaultLayerKindForTool(targetTool);
      if (!desiredKind) return layers[0] ?? null;

      const matchingVisible = layers.find(
        (l) => l.kind === desiredKind && visibleLayerIds.has(l.id),
      );
      if (matchingVisible) return matchingVisible;

      const anyMatching = layers.find((l) => l.kind === desiredKind);
      if (anyMatching) {
        setLayerOverrides((prev) => ({ ...prev, [anyMatching.id]: true }));
        return anyMatching;
      }

      const defaultName =
        desiredKind.charAt(0).toUpperCase() + desiredKind.slice(1);
      const created = await createMapLayer({
        mapId: activeMap.id,
        name: defaultName,
        kind: desiredKind,
        visibleDefault: true,
      });
      setLayers((prev) => [...prev, created]);
      return created;
    },
    [activeMap, layers, visibleLayerIds],
  );

  const handlePlacePin = useCallback(
    async (xNorm: number, yNorm: number) => {
      if (!activeMap || !activeBranch) return;
      const targetMapId = activeMap.id;
      const layer = await ensureLayerForTool('pin');
      if (!layer) return;

      const created = await createMapPin({
        mapId: targetMapId,
        layerId: layer.id,
        branchId: activeBranch.id,
        xNorm,
        yNorm,
        icon: 'pin',
        label: '',
      });
      if (activeMapIdRef.current !== targetMapId) return;
      setPins((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'pin', id: created.id }]);
      setSelectedStrokeId(null);
      setSelectedPinId(created.id);
      setTool('select');
    },
    [activeMap, activeBranch, ensureLayerForTool],
  );

  const handleCommitStroke = useCallback(
    async (strokeTool: StrokeTool, points: StrokePoint[]) => {
      if (!activeMap || !activeBranch) return;

      // Dock Region tool saves directly into unified MapVectorData regions
      if (strokeTool === 'polygon') {
        const base =
          vectorDataRef.current ??
          createEmptyMapVectorData(
            activeMapTerrainRecipe && getRecipeGeneratorKind(activeMapTerrainRecipe) === 'city'
              ? 'city'
              : 'terrain',
          );
        const { data: next, region } = addVectorRegion(base, {
          name: 'New Region',
          polygon: points.map((p) => [p.x, p.y] as VectorPoint),
          color: strokeColor,
          tier: 1,
        });
        setVectorVisibility((prev) =>
          prev.enabled && prev.borders ? prev : { ...prev, enabled: true, borders: true },
        );
        setSelectedPinId(null);
        setSelectedStrokeId(null);
        setTool('select');
        setSelectedVectorTarget({ kind: 'region', id: region.id });
        await persistVectorData(next, { toastMessage: `Added ${region.name}` });
        return;
      }

      const layer = await ensureLayerForTool(strokeTool);
      if (!layer) return;

      const created = await createMapStroke({
        mapId: activeMap.id,
        layerId: layer.id,
        branchId: activeBranch.id,
        tool: strokeTool,
        color: strokeColor,
        strokeWidth,
        fillOpacity: 0,
        points,
      });
      setStrokes((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'stroke', id: created.id }]);
    },
    [
      activeMap,
      activeBranch,
      activeMapTerrainRecipe,
      persistVectorData,
      ensureLayerForTool,
      strokeColor,
      strokeWidth,
    ],
  );

  const handleEraseStroke = useCallback(
    async (strokeId: string) => {
      const target = strokes.find((s) => s.id === strokeId);
      await deleteMapStroke(strokeId, activeBranch?.id);
      setStrokes((prev) => prev.filter((s) => s.id !== strokeId));
      setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'stroke' && u.id === strokeId)));
      if (selectedStrokeId === strokeId) setSelectedStrokeId(null);
      if (
        isOverlayRowOwnedByBranch(target, activeBranch?.id) &&
        strokeId in overlayMetaRef.current.strokes
      ) {
        await persistOverlayMeta(removeStrokeMeta(overlayMetaRef.current, strokeId));
      }
    },
    [activeBranch?.id, persistOverlayMeta, selectedStrokeId, strokes],
  );

  const handlePlaceStamp = useCallback(
    async (xNorm: number, yNorm: number) => {
      if (!activeMap || !activeBranch) return;
      const targetMapId = activeMap.id;
      const baseMeta = overlayMetaRef.current;
      const layer = await ensureLayerForTool('stamp');
      if (!layer) return;

      const created = await createMapStroke({
        mapId: targetMapId,
        layerId: layer.id,
        branchId: activeBranch.id,
        tool: 'freehand',
        color: strokeColor,
        strokeWidth: 2,
        fillOpacity: 0,
        points: [{ x: xNorm, y: yNorm }],
        label: getStampDef(activeStampKind).label,
      });
      const currentMeta = activeMapIdRef.current === targetMapId ? overlayMetaRef.current : baseMeta;
      const nextMeta = setStrokeMeta(currentMeta, created.id, {
        kind: 'stamp',
        stampKind: activeStampKind,
        stampSize: activeStampSize,
        zoomTier: activeStampZoomTier,
      });
      await persistOverlayMeta(nextMeta, targetMapId);
      if (activeMapIdRef.current !== targetMapId) return;
      setStrokes((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'stroke', id: created.id }]);
    },
    [
      activeMap,
      activeBranch,
      ensureLayerForTool,
      strokeColor,
      activeStampKind,
      activeStampSize,
      activeStampZoomTier,
      persistOverlayMeta,
    ],
  );

  const handlePlaceLabel = useCallback(
    async (xNorm: number, yNorm: number) => {
      if (!activeMap || !activeBranch) return;
      const targetMapId = activeMap.id;
      const baseMeta = overlayMetaRef.current;
      const layer = await ensureLayerForTool('label');
      if (!layer) return;

      const presetDef = getLabelPresetDef(activeLabelPreset);
      const created = await createMapStroke({
        mapId: targetMapId,
        layerId: layer.id,
        branchId: activeBranch.id,
        tool: 'freehand',
        color: strokeColor,
        strokeWidth: 2,
        fillOpacity: 0,
        points: [{ x: xNorm, y: yNorm }],
        label: `${getSettingPackShortLabelName(activeSettingPack, presetDef.id)} Name`,
      });
      const currentMeta = activeMapIdRef.current === targetMapId ? overlayMetaRef.current : baseMeta;
      const nextMeta = setStrokeMeta(currentMeta, created.id, {
        kind: 'label',
        labelPreset: activeLabelPreset,
        labelSize: activeLabelSize,
        labelRotation: activeLabelRotation,
        zoomTier: activeLabelZoomTier,
      });
      await persistOverlayMeta(nextMeta, targetMapId);
      if (activeMapIdRef.current !== targetMapId) return;
      setStrokes((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'stroke', id: created.id }]);
      setSelectedPinId(null);
      setSelectedStrokeId(created.id);
      setTool('select');
    },
    [
      activeMap,
      activeBranch,
      activeSettingPack,
      ensureLayerForTool,
      strokeColor,
      activeLabelPreset,
      activeLabelSize,
      activeLabelRotation,
      activeLabelZoomTier,
      persistOverlayMeta,
    ],
  );

  const handleClearCanvas = useCallback(async () => {
    if (clearingCanvas || strokes.length === 0) return;
    const targetMapId = activeMap?.id;
    const baseMeta = overlayMetaRef.current;
    setClearingCanvas(true);
    try {
      let nextMeta = baseMeta;
      let metaChanged = false;
      for (const s of strokes) {
        await deleteMapStroke(s.id, activeBranch?.id);
        if (isOverlayRowOwnedByBranch(s, activeBranch?.id) && s.id in nextMeta.strokes) {
          nextMeta = removeStrokeMeta(nextMeta, s.id);
          metaChanged = true;
        }
      }
      if (metaChanged && targetMapId) {
        await persistOverlayMeta(nextMeta, targetMapId);
      }
      if (targetMapId && activeMapIdRef.current !== targetMapId) return;
      setStrokes([]);
      setSelectedStrokeId(null);
      setUndoHistory((prev) => prev.filter((u) => u.kind !== 'stroke'));
      setConfirmClearCanvas(false);
    } finally {
      setClearingCanvas(false);
    }
  }, [activeBranch?.id, activeMap?.id, clearingCanvas, persistOverlayMeta, strokes]);

  const handleUpdateStrokePoints = useCallback(
    async (strokeId: string, points: StrokePoint[]) => {
      const updated = await updateMapStroke(strokeId, { points }, activeBranch?.id);
      if (updated) {
        setStrokes((prev) => prev.map((s) => (s.id === strokeId ? updated : s)));
        if (selectedStrokeId === strokeId && updated.id !== strokeId) {
          setSelectedStrokeId(updated.id);
        }
      }
    },
    [activeBranch?.id, selectedStrokeId],
  );

  const isMultiPointToolActive =
    tool === 'polyline' || (tool === 'polygon' && regionMode === 'corners') || tool === 'ruler';
  const isDraftingPoints = isMultiPointToolActive && draftVertexCount > 0;
  const canUndo = isDraftingPoints || undoHistory.length > 0 || vectorHistory.past.length > 0;
  const canRedo = vectorHistory.future.length > 0;

  const handleUndo = useCallback(async () => {
    if (isDraftingPoints) {
      canvasRef.current?.undoDraftVertex();
      return;
    }
    const last = undoHistory[undoHistory.length - 1];
    if (!last) {
      if (vectorHistory.past.length > 0) {
        await handleUndoVector();
      }
      return;
    }
    if (last.kind === 'vector') {
      await handleUndoVector();
      return;
    }
    setUndoHistory((prev) => prev.slice(0, -1));
    if (last.kind === 'pin') {
      const targetPin = pins.find((p) => p.id === last.id);
      await deleteMapPin(last.id, activeBranch?.id);
      setPins((prev) => prev.filter((p) => p.id !== last.id));
      if (selectedPinId === last.id) setSelectedPinId(null);
      if (
        isOverlayRowOwnedByBranch(targetPin, activeBranch?.id) &&
        last.id in overlayMetaRef.current.pins
      ) {
        await persistOverlayMeta(removePinMeta(overlayMetaRef.current, last.id));
      }
      return;
    }
    const targetStroke = strokes.find((s) => s.id === last.id);
    await deleteMapStroke(last.id, activeBranch?.id);
    setStrokes((prev) => prev.filter((s) => s.id !== last.id));
    if (selectedStrokeId === last.id) setSelectedStrokeId(null);
    if (
      isOverlayRowOwnedByBranch(targetStroke, activeBranch?.id) &&
      last.id in overlayMetaRef.current.strokes
    ) {
      await persistOverlayMeta(removeStrokeMeta(overlayMetaRef.current, last.id));
    }
  }, [
    isDraftingPoints,
    undoHistory,
    vectorHistory.past.length,
    handleUndoVector,
    activeBranch?.id,
    persistOverlayMeta,
    selectedPinId,
    selectedStrokeId,
    pins,
    strokes,
  ]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !activeMap ||
        mapModalOpen ||
        terrainStudioOpen ||
        renderSketchOpen ||
        Boolean(document.querySelector('[role="dialog"]'))
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      const isEditable =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);
      if (isEditable) return;

      const lowerKey = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      // Redo: Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y
      if (mod && ((lowerKey === 'z' && e.shiftKey) || lowerKey === 'y')) {
        if (canRedo) {
          e.preventDefault();
          void handleRedoVector();
        }
        return;
      }

      // Undo: Ctrl/Cmd + Z
      if (mod && lowerKey === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          void handleUndo();
        }
        return;
      }

      // Escape: clear active Browse selection cleanly
      if (e.key === 'Escape' && tool === 'select') {
        if (selectedVectorTarget || selectedPinId || selectedStrokeId) {
          e.preventDefault();
          setSelectedVectorTarget(null);
          setSelectedPinId(null);
          setSelectedStrokeId(null);
          setConnectingRoadFromId(null);
        }
        return;
      }

      // Delete / Backspace: remove selected vector node, road, or region (undoable)
      if ((e.key === 'Delete' || e.key === 'Backspace') && tool === 'select' && selectedVectorTarget) {
        e.preventDefault();
        void handleDeleteVectorTarget();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeMap,
    mapModalOpen,
    terrainStudioOpen,
    renderSketchOpen,
    canUndo,
    canRedo,
    handleUndo,
    handleRedoVector,
    tool,
    selectedVectorTarget,
    selectedPinId,
    selectedStrokeId,
    handleDeleteVectorTarget,
  ]);

  const handleSavePin = async (pinId: string, patch: UpdateMapPinInput, zoomTier: ZoomTier) => {
    const targetMapId = activeMap?.id;
    const baseMeta = overlayMetaRef.current;
    const updated = await updateMapPin(pinId, patch, activeBranch?.id);
    if (updated) {
      const currentMeta =
        targetMapId && activeMapIdRef.current === targetMapId ? overlayMetaRef.current : baseMeta;
      const nextMeta = setPinMeta(
        currentMeta,
        updated.id,
        { zoomTier },
        Boolean(updated.overridesPinId),
      );
      if (targetMapId) {
        await persistOverlayMeta(nextMeta, targetMapId);
      }
      if (targetMapId && activeMapIdRef.current !== targetMapId) return;
      setPins((prev) => prev.map((p) => (p.id === pinId ? updated : p)));
      if (selectedPinId === pinId && updated.id !== pinId) {
        setSelectedPinId(updated.id);
      }
    }
  };

  const handleDeletePin = async (pinId: string) => {
    const targetPin = pins.find((p) => p.id === pinId);
    await deleteMapPin(pinId, activeBranch?.id);
    setPins((prev) => prev.filter((p) => p.id !== pinId));
    setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'pin' && u.id === pinId)));
    if (selectedPinId === pinId) setSelectedPinId(null);
    if (
      isOverlayRowOwnedByBranch(targetPin, activeBranch?.id) &&
      pinId in overlayMetaRef.current.pins
    ) {
      await persistOverlayMeta(removePinMeta(overlayMetaRef.current, pinId));
    }
  };

  const handleOpenPinTarget = (pin: MapPinRecord) => {
    if (pin.linkedChildMapId && maps.some((m) => m.id === pin.linkedChildMapId)) {
      selectMap(pin.linkedChildMapId);
      return;
    }
    if (pin.entityId) {
      navigate(`/wiki?entity=${pin.entityId}`);
    }
  };

  const handleSaveStrokeLabelById = async (strokeId: string, rawLabel: string) => {
    const target = strokes.find((s) => s.id === strokeId);
    if (!target) return;
    const trimmed = rawLabel.trim();
    if (trimmed === target.label) return;
    const updated = await updateMapStroke(strokeId, { label: trimmed }, activeBranch?.id);
    if (updated) {
      setStrokes((prev) => prev.map((s) => (s.id === strokeId ? updated : s)));
      if (selectedStrokeId === strokeId && updated.id !== strokeId) {
        setSelectedStrokeId(updated.id);
      }
    }
  };

  const handleSaveStrokeLabel = async () => {
    if (!selectedStroke) return;
    await handleSaveStrokeLabelById(selectedStroke.id, strokeLabelDraft);
  };

  const handleDeleteStrokeById = async (id: string) => {
    const targetStroke = strokes.find((s) => s.id === id);
    await deleteMapStroke(id, activeBranch?.id);
    setStrokes((prev) => prev.filter((s) => s.id !== id));
    setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'stroke' && u.id === id)));
    if (selectedStrokeId === id) setSelectedStrokeId(null);
    if (
      isOverlayRowOwnedByBranch(targetStroke, activeBranch?.id) &&
      id in overlayMetaRef.current.strokes
    ) {
      await persistOverlayMeta(removeStrokeMeta(overlayMetaRef.current, id));
    }
  };

  const handleDeleteSelectedStroke = async () => {
    if (!selectedStroke) return;
    await handleDeleteStrokeById(selectedStroke.id);
  };

  const handleAddLayer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMap || !newLayerName.trim()) return;
    const created = await createMapLayer({
      mapId: activeMap.id,
      name: newLayerName.trim(),
      kind: newLayerKind,
      visibleDefault: true,
    });
    setLayers((prev) => [...prev, created]);
    setNewLayerName('');
  };

  const handleCreateMap = async (
    input: CreateMapInput,
    options?: { select?: boolean },
  ): Promise<MapRecord> => {
    const created = await createMap(input);
    setMaps((prev) => [...prev, created].sort((a, b) => a.title.localeCompare(b.title)));
    if (options?.select !== false) {
      selectMap(created.id);
    }
    return created;
  };

  const autoCreateParentCropPin = async (
    parentMapId: string | null | undefined,
    childMapId: string,
    title: string,
    cropBounds: TerrainRegionBounds | undefined,
  ) => {
    if (!parentMapId || !cropBounds || !activeBranch) return;
    const parentLayers =
      activeMap?.id === parentMapId ? layers : await listMapLayers(parentMapId);
    const pinLayer =
      parentLayers.find((l) => l.name.toLowerCase() === 'pins') ?? parentLayers[0];
    if (!pinLayer) return;
    const xNorm = Math.max(0, Math.min(1, (cropBounds.x0 + cropBounds.x1) * 0.5));
    const yNorm = Math.max(0, Math.min(1, (cropBounds.y0 + cropBounds.y1) * 0.5));
    await createMapPin({
      mapId: parentMapId,
      layerId: pinLayer.id,
      branchId: activeBranch.id,
      xNorm,
      yNorm,
      icon: 'pin',
      label: title,
      linkedChildMapId: childMapId,
    });
  };

  const handleUpdateMap = async (
    mapId: string,
    patch: UpdateMapInput,
    options?: { preserveRecipe?: boolean },
  ) => {
    const updated = await updateMap(mapId, patch);
    if (updated) {
      setMaps((prev) =>
        prev.map((m) => (m.id === mapId ? updated : m)).sort((a, b) => a.title.localeCompare(b.title)),
      );
      if (patch.baseMediaId !== undefined && !options?.preserveRecipe) {
        await deleteMapTerrainRecipe(mapId);
        if (activeMapIdRef.current === mapId) {
          setActiveMapTerrainRecipe(null);
        }
      }
      if (activeMapIdRef.current === mapId) {
        if (updated.baseMediaId) {
          const asset = await getMediaAsset(updated.baseMediaId);
          setBaseMediaOpfsPath(asset?.opfsPath ?? null);
        } else {
          setBaseMediaOpfsPath(null);
        }
      }
    }
  };

  const handleDeleteMap = async (mapId: string) => {
    clearSavedSketchDraft(mapId);
    await deleteMap(mapId);
    const remaining = await listMaps(activeWorld?.id ?? '');
    setMaps(remaining);
    if (studioTargetMap?.id === mapId) {
      setStudioTargetMap(null);
      setTerrainStudioOpen(false);
    }
    if (activeMapId === mapId) {
      setActiveMapId(null);
      setLayers([]);
      setPins([]);
      setStrokes([]);
      setBaseMediaOpfsPath(null);
      setActiveMapTerrainRecipe(null);
      vectorDataRef.current = null;
      setVectorData(null);
      setSelectedVectorTarget(null);
      setEditingVectorRegionId(null);
      setPlacingVectorPlace(false);
      setConnectingRoadFromId(null);
      setVectorHistory(createVectorHistoryState());
      setVectorUndoToast(null);
      setUndoHistory([]);
      setSelectedPinId(null);
      setSelectedStrokeId(null);
      setLayersOpen(false);
      setConfirmClearCanvas(false);
      const next = new URLSearchParams(searchParams);
      next.delete('map');
      next.delete('pin');
      setSearchParams(next, { replace: true });
    }
  };

  const handleQuickCreateWorld = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingWorld) return;
    setCreatingWorld(true);
    setWorldCreateError(null);
    try {
      await createWorld({
        name: quickWorldName.trim() || 'New World',
      });
      setQuickWorldName('');
      setEditingMap(null);
      setMapModalOpen(true);
    } catch (err) {
      setWorldCreateError(err instanceof Error ? err.message : 'Failed to create world.');
    } finally {
      setCreatingWorld(false);
    }
  };

  if (!activeWorld || !activeBranch) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <Card elevated className="space-y-4 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
            <Compass className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-literary text-xl font-semibold">The Atlas</h2>
            <p className="text-sm text-[var(--ww-text-muted)]">
              Name your world below to create its Main Canon timeline and open your first map.
            </p>
          </div>

          {worldCreateError && (
            <div className="mx-auto max-w-md rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2 text-sm text-[var(--ww-danger)]">
              {worldCreateError}
            </div>
          )}

          <form
            onSubmit={(e) => void handleQuickCreateWorld(e)}
            className="mx-auto flex max-w-md flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              aria-label="World name"
              value={quickWorldName}
              onChange={(e) => setQuickWorldName(e.target.value)}
              placeholder="World name (e.g. The Shattered Reach)"
              disabled={creatingWorld}
              className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
            <Button type="submit" variant="primary" disabled={creatingWorld} className="shrink-0">
              <Plus className="h-4 w-4" />
              {creatingWorld ? 'Creating…' : 'Create World & Start Mapping'}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  if (maps.length === 0 || !activeMap) {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
        <AllMapsView
          worldId={activeWorld.id}
          worldName={activeWorld.name}
          branchId={activeBranch.id}
          maps={maps}
          activeDateOrder={activeDateOrder}
          onClearDateFilter={() => {
            const next = new URLSearchParams(searchParams);
            next.delete('date');
            setSearchParams(next, { replace: true });
          }}
          onOpenMap={(mapId) => selectMap(mapId)}
          onNewMap={() => {
            setEditingMap(null);
            setMapModalOpen(true);
          }}
          onGenerateProcedural={() => {
            setStudioTargetMap(null);
            setTerrainStudioInitialRecipe(null);
            setTerrainStudioDefaults({ title: `${activeWorld.name} Map` });
            setTerrainStudioOpen(true);
          }}
          onGenerateAiMap={() => {
            setGeneratorMode('scratch');
            setGeneratorDefaults({ title: `${activeWorld.name} Map` });
            setRenderSketchOpen(true);
          }}
          onEditInStudio={(map, recipe) => {
            setStudioTargetMap(map);
            setTerrainStudioInitialRecipe(recipe);
            setTerrainStudioDefaults({});
            setTerrainStudioOpen(true);
          }}
          onOpenSettings={(map) => {
            setEditingMap(map);
            setMapModalOpen(true);
          }}
          onDeleteMap={handleDeleteMap}
        />

        <MapModal
          open={mapModalOpen}
          worldId={activeWorld.id}
          maps={maps}
          editingMap={editingMap}
          onClose={() => setMapModalOpen(false)}
          onCreate={async (input) => {
            await handleCreateMap(input);
          }}
          onUpdate={handleUpdateMap}
          onDelete={handleDeleteMap}
          onOpenGenerateFromScratch={(opts) => {
            setGeneratorMode('scratch');
            setGeneratorDefaults(opts);
            setRenderSketchOpen(true);
          }}
          onOpenProceduralTerrain={(opts) => {
            setStudioTargetMap(null);
            setTerrainStudioInitialRecipe(null);
            setTerrainStudioDefaults(opts);
            setTerrainStudioOpen(true);
          }}
        />

        <TerrainStudioModal
          open={terrainStudioOpen}
          worldId={activeWorld.id}
          activeMap={studioTargetMap}
          initialRecipe={terrainStudioInitialRecipe}
          defaultMapTitle={terrainStudioDefaults.title}
          defaultWidth={terrainStudioDefaults.width}
          defaultHeight={terrainStudioDefaults.height}
          defaultStyle={activeSettingPack.defaultTerrainStyle}
          defaultGeneratorKind={activeSettingPack.defaultMapGenerator}
          defaultNameProfileId={getDefaultProfileIdForPack(activeSettingPack.id)}
          onClose={() => {
            setTerrainStudioOpen(false);
            setStudioTargetMap(null);
          }}
          onCreateNewMap={async (mediaId, title, width, height, recipe, meta) => {
            const parentId = meta?.parentMapId ?? terrainStudioDefaults.parentMapId ?? null;
            const created = await handleCreateMap(
              {
                worldId: activeWorld.id,
                title,
                parentMapId: parentId,
                baseMediaId: mediaId,
                width,
                height,
                ...(meta?.scaleValue ?? terrainStudioDefaults.scaleValue
                  ? { scaleValue: meta?.scaleValue ?? terrainStudioDefaults.scaleValue }
                  : {}),
                ...(meta?.scaleUnits ?? terrainStudioDefaults.scaleUnits
                  ? { scaleUnits: meta?.scaleUnits ?? terrainStudioDefaults.scaleUnits }
                  : {}),
              },
              { select: false },
            );
            await saveProceduralMapRecipe(created.id, recipe);
            if (meta?.vectorData) {
              await saveMapVectorData(created.id, meta.vectorData);
              vectorDataRef.current = meta.vectorData;
              setVectorData(meta.vectorData);
            }
            setActiveMapTerrainRecipe(recipe);
            await autoCreateParentCropPin(
              parentId,
              created.id,
              title,
              meta?.parentCropRect ?? meta?.regionBounds,
            );
            selectMap(created.id);
            setStudioTargetMap(null);
          }}
          onApplyAsBaseImage={
            studioTargetMap
              ? async (mediaId, width, height, recipe, nextVectorData) => {
                  await saveProceduralMapRecipe(studioTargetMap.id, recipe);
                  if (nextVectorData !== undefined) {
                    if (nextVectorData) {
                      await saveMapVectorData(studioTargetMap.id, nextVectorData);
                    } else {
                      await deleteMapVectorData(studioTargetMap.id);
                    }
                  }
                  await handleUpdateMap(
                    studioTargetMap.id,
                    {
                      baseMediaId: mediaId,
                      width,
                      height,
                    },
                    { preserveRecipe: true },
                  );
                  selectMap(studioTargetMap.id);
                  setStudioTargetMap(null);
                }
              : undefined
          }
        />

        <RenderSketchModal
          open={renderSketchOpen}
          worldId={activeWorld.id}
          worldName={activeWorld.name}
          worldArtStylePrompt={activeWorld.artStylePrompt}
          worldGenreTone={activeWorld.genreTone}
          activeMap={null}
          baseMediaOpfsPath={null}
          layers={[]}
          strokes={[]}
          pins={[]}
          entities={entities}
          initialMode="scratch"
          defaultMapTitle={generatorDefaults.title}
          defaultWidth={generatorDefaults.width}
          defaultHeight={generatorDefaults.height}
          defaultStylePresetId={activeSettingPack.defaultAiMapPresetId}
          onClose={() => setRenderSketchOpen(false)}
          onCreateNewMap={async (mediaId, title, width, height) => {
            await handleCreateMap({
              worldId: activeWorld.id,
              title,
              parentMapId: null,
              baseMediaId: mediaId,
              width,
              height,
            });
          }}
        />
      </div>
    );
  }

  const isDrawingTool =
    tool === 'freehand' || tool === 'polyline' || tool === 'polygon' || tool === 'ruler';
  const isMultiPointTool =
    tool === 'polyline' || (tool === 'polygon' && regionMode === 'corners') || tool === 'ruler';

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col gap-2 overflow-hidden">
      {/* Slim Atlas Header */}
      <div className="relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] px-3 py-2">
        {/* Left: Back to All Maps & clickable parent → child breadcrumbs */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={handleBackToAllMaps}
            title="Return to All Maps"
            aria-label="All Maps"
            className="shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>All Maps</span>
          </Button>

          <span className="h-4 w-px shrink-0 bg-[var(--ww-border)]" aria-hidden="true" />

          <nav aria-label="Map hierarchy" className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <React.Fragment key={crumb.id}>
                  {idx > 0 && <ChevronRight className="h-3 w-3 shrink-0 text-[var(--ww-text-muted)]" />}
                  {isLast ? (
                    <span className="truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
                      {crumb.title}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => selectMap(crumb.id)}
                      className="truncate text-[var(--ww-text-muted)] hover:text-[var(--ww-accent)] cursor-pointer"
                    >
                      {crumb.title}
                    </button>
                  )}
                </React.Fragment>
              );
            })}
          </nav>
        </div>

        {/* Right: Active filters + primary uncluttered actions (Studio, Layers, AI Render) + Zoom */}
        <div className="flex items-center gap-1.5">
          {activeDateOrder !== null && (
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('date');
                setSearchParams(next, { replace: true });
              }}
              title="Clear Chronicle date filter"
              className="flex items-center gap-1 rounded-full border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/12 px-2.5 py-0.5 text-[11px] font-medium text-[var(--ww-accent)] cursor-pointer"
            >
              <span>Date: {activeDateOrder}</span>
              <X className="h-3 w-3" />
            </button>
          )}
          {activeEra && (
            <Badge tone="accent">
              Era: {activeEra.name}
            </Badge>
          )}

          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setStudioTargetMap(activeMap);
              setTerrainStudioInitialRecipe(activeMapTerrainRecipe);
              setTerrainStudioDefaults({});
              setTerrainStudioOpen(true);
            }}
            title={
              activeMapTerrainRecipe
                ? 'Edit Procedural Map (reopens saved generator, seed & sliders)'
                : 'Open Offline Procedural Map Studio (Terrain & City Grid)'
            }
          >
            <Mountain className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span className="hidden md:inline">
              {activeMapTerrainRecipe
                ? getRecipeGeneratorKind(activeMapTerrainRecipe) === 'city'
                  ? 'Edit City'
                  : 'Edit Terrain'
                : 'Studio'}
            </span>
          </Button>

          <div className="relative">
            <Button
              size="sm"
              variant={layersOpen ? 'primary' : 'secondary'}
              onClick={() => setLayersOpen((prev) => !prev)}
              title="Layers, Visibility, Era Filter & Map Settings"
            >
              <Layers className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Layers</span>
            </Button>

            {layersOpen && (
              <div className="absolute top-full right-0 z-30 mt-2 w-72 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-3 shadow-xl">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-literary text-sm font-semibold">Map Layers</span>
                  <button
                    type="button"
                    onClick={() => setLayersOpen(false)}
                    className="rounded p-0.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mb-3 flex items-center justify-between gap-2 border-b border-[var(--ww-border)] pb-2.5">
                  <span className="text-[11px] font-medium text-[var(--ww-text-muted)]">
                    Zoom Visibility
                  </span>
                  <div className="flex rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setShowAllZoomTiers(false)}
                      className={`rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                        !showAllZoomTiers
                          ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                          : 'text-[var(--ww-text-muted)]'
                      }`}
                    >
                      Auto
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAllZoomTiers(true)}
                      className={`rounded-md px-2 py-0.5 font-medium cursor-pointer ${
                        showAllZoomTiers
                          ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                          : 'text-[var(--ww-text-muted)]'
                      }`}
                    >
                      All Tiers
                    </button>
                  </div>
                </div>

                {vectorData && (
                  <div className="mb-3 space-y-1.5 border-b border-[var(--ww-border)] pb-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[var(--ww-text-muted)]">
                        Vector Overlay
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setVectorVisibility((prev) => ({ ...prev, enabled: !prev.enabled }))
                        }
                        className={`rounded-md px-2 py-0.5 text-[10px] font-medium cursor-pointer ${
                          vectorVisibility.enabled
                            ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                            : 'bg-[var(--ww-bg)] text-[var(--ww-text-muted)]'
                        }`}
                      >
                        {vectorVisibility.enabled ? 'Shown' : 'Hidden'}
                      </button>
                    </div>
                    {vectorVisibility.enabled && (
                      <div className="grid grid-cols-2 gap-1 text-[10px]">
                        {(
                          [
                            { key: 'borders', label: 'Borders' },
                            { key: 'waterwaysAndRoads', label: 'Rivers & Roads' },
                            { key: 'settlements', label: 'Settlements' },
                            { key: 'labels', label: 'Labels' },
                          ] as const
                        ).map(({ key, label }) => {
                          const active = vectorVisibility[key];
                          return (
                            <button
                              key={key}
                              type="button"
                              onClick={() =>
                                setVectorVisibility((prev) => ({ ...prev, [key]: !prev[key] }))
                              }
                              className={`flex items-center gap-1 rounded-lg border px-1.5 py-1 text-left transition-colors cursor-pointer ${
                                active
                                  ? 'border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/10 text-[var(--ww-text)]'
                                  : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] line-through opacity-75'
                              }`}
                            >
                              {active ? (
                                <Eye className="h-3 w-3 shrink-0 text-[var(--ww-accent)]" />
                              ) : (
                                <EyeOff className="h-3 w-3 shrink-0" />
                              )}
                              <span className="truncate">{label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {eras.length > 0 && (
                  <div className="mb-3 border-b border-[var(--ww-border)] pb-2.5">
                    <label className="mb-1 block text-[11px] font-medium text-[var(--ww-text-muted)]">
                      Era Filter
                    </label>
                    <select
                      value={activeEraId ?? ''}
                      onChange={(e) => setActiveEraId(e.target.value || null)}
                      className="w-full rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs text-[var(--ww-text)] focus:outline-none"
                    >
                      <option value="">All Eras</option>
                      {eras.map((era) => (
                        <option key={era.id} value={era.id}>
                          {era.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {layers.map((layer) => {
                    const isShown = layerOverrides[layer.id] ?? layer.visibleDefault;
                    return (
                      <div
                        key={layer.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setLayerOverrides((prev) => ({
                              ...prev,
                              [layer.id]: !isShown,
                            }))
                          }
                          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                        >
                          {isShown ? (
                            <Eye className="h-3.5 w-3.5 shrink-0 text-[var(--ww-accent)]" />
                          ) : (
                            <EyeOff className="h-3.5 w-3.5 shrink-0 text-[var(--ww-text-muted)]" />
                          )}
                          <span className={`truncate ${isShown ? 'font-medium' : 'text-[var(--ww-text-muted)] line-through'}`}>
                            {layer.name}
                          </span>
                        </button>

                        {eras.length > 0 && (
                          <select
                            aria-label={`Era filter for ${layer.name}`}
                            value={layer.eraFilterId ?? ''}
                            onChange={(e) => {
                              const nextEra = e.target.value || null;
                              void updateMapLayer(layer.id, { eraFilterId: nextEra }).then((u) => {
                                if (u) {
                                  setLayers((prev) => prev.map((l) => (l.id === u.id ? u : l)));
                                }
                              });
                            }}
                            className="max-w-[78px] rounded border border-[var(--ww-border)] bg-[var(--ww-surface)] px-1 py-0.5 text-[10px] text-[var(--ww-text-muted)]"
                          >
                            <option value="">Any era</option>
                            {eras.map((era) => (
                              <option key={era.id} value={era.id}>
                                {era.name}
                              </option>
                            ))}
                          </select>
                        )}

                        {layers.length > 1 && (
                          confirmDeleteLayerId === layer.id ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Confirm delete layer ${layer.name}`}
                                onClick={() => {
                                  setConfirmDeleteLayerId(null);
                                  setLayerError(null);
                                  void deleteMapLayer(layer.id, activeBranch.id)
                                    .then(async () => {
                                      const removedPinIds = new Set(
                                        pins
                                          .filter(
                                            (p) =>
                                              p.layerId === layer.id &&
                                              isOverlayRowOwnedByBranch(p, activeBranch.id),
                                          )
                                          .map((p) => p.id),
                                      );
                                      const removedStrokeIds = new Set(
                                        strokes
                                          .filter(
                                            (s) =>
                                              s.layerId === layer.id &&
                                              isOverlayRowOwnedByBranch(s, activeBranch.id),
                                          )
                                          .map((s) => s.id),
                                      );
                                      let nextMeta = overlayMetaRef.current;
                                      let changed = false;
                                      for (const id of removedPinIds) {
                                        if (id in nextMeta.pins) {
                                          nextMeta = removePinMeta(nextMeta, id);
                                          changed = true;
                                        }
                                      }
                                      for (const id of removedStrokeIds) {
                                        if (id in nextMeta.strokes) {
                                          nextMeta = removeStrokeMeta(nextMeta, id);
                                          changed = true;
                                        }
                                      }
                                      if (changed && activeMap) {
                                        await persistOverlayMeta(nextMeta, activeMap.id);
                                      }
                                      setLayers((prev) => prev.filter((l) => l.id !== layer.id));
                                      setPins((prev) => prev.filter((p) => p.layerId !== layer.id));
                                      setStrokes((prev) => prev.filter((s) => s.layerId !== layer.id));
                                      setUndoHistory((prev) =>
                                        prev.filter(
                                          (u) =>
                                            !(u.kind === 'pin' && removedPinIds.has(u.id)) &&
                                            !(u.kind === 'stroke' && removedStrokeIds.has(u.id)),
                                        ),
                                      );
                                      if (selectedPinId && removedPinIds.has(selectedPinId)) {
                                        setSelectedPinId(null);
                                      }
                                      if (selectedStrokeId && removedStrokeIds.has(selectedStrokeId)) {
                                        setSelectedStrokeId(null);
                                      }
                                    })
                                    .catch((err) => {
                                      setLayerError(
                                        err instanceof Error
                                          ? err.message
                                          : 'Could not delete this layer.',
                                      );
                                    });
                                }}
                                className="rounded bg-[var(--ww-danger)] px-1.5 py-0.5 text-[10px] font-medium text-white cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                aria-label={`Cancel delete layer ${layer.name}`}
                                onClick={() => setConfirmDeleteLayerId(null)}
                                className="rounded px-1 py-0.5 text-[10px] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              title="Delete Layer"
                              aria-label={`Delete layer ${layer.name}`}
                              onClick={() => {
                                setLayerError(null);
                                setConfirmDeleteLayerId(layer.id);
                              }}
                              className="rounded p-0.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )
                        )}
                      </div>
                    );
                  })}
                </div>
                {layerError && (
                  <p role="alert" className="mt-2 rounded-lg border border-[var(--ww-danger)]/30 bg-[var(--ww-danger)]/10 px-2 py-1 text-[11px] text-[var(--ww-danger)]">
                    {layerError}
                  </p>
                )}

                <form onSubmit={(e) => void handleAddLayer(e)} className="mt-2.5 flex gap-1 border-t border-[var(--ww-border)] pt-2.5">
                  <input
                    type="text"
                    value={newLayerName}
                    onChange={(e) => setNewLayerName(e.target.value)}
                    placeholder="New layer…"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs focus:outline-none"
                  />
                  <select
                    value={newLayerKind}
                    onChange={(e) => setNewLayerKind(e.target.value as MapLayerKind)}
                    className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-1.5 py-1 text-[11px] focus:outline-none"
                  >
                    {MAP_LAYER_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" size="sm" variant="secondary">
                    <Plus className="h-3 w-3" />
                  </Button>
                </form>

                {/* Secondary Map Actions inside Layers popover */}
                <div className="mt-2.5 flex flex-col gap-1.5 border-t border-[var(--ww-border)] pt-2.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setLayersOpen(false);
                      setEditingMap(activeMap);
                      setMapModalOpen(true);
                    }}
                    className="w-full justify-start"
                  >
                    <Settings2 className="h-3.5 w-3.5" />
                    Map Settings
                  </Button>

                  {strokes.length > 0 && (
                    confirmClearCanvas ? (
                      <div className="rounded-lg border border-[var(--ww-danger)]/30 bg-[var(--ww-danger)]/10 p-2">
                        <p className="mb-1.5 text-[11px] font-medium text-[var(--ww-danger)]">
                          Clear all drawings on “{activeMap.title}”?
                        </p>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmClearCanvas(false)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            disabled={clearingCanvas}
                            onClick={() => void handleClearCanvas()}
                          >
                            {clearingCanvas ? 'Clearing…' : 'Clear All'}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmClearCanvas(true)}
                        className="w-full justify-start text-[var(--ww-danger)] hover:bg-[var(--ww-danger)]/10 hover:text-[var(--ww-danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Clear All Drawings
                      </Button>
                    )
                  )}
                </div>
              </div>
            )}
          </div>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const hasSketchOrBase =
                Boolean(activeMap.baseMediaId) || strokes.some((s) => s.tool !== 'ruler');
              setGeneratorMode(hasSketchOrBase ? 'sketch' : 'scratch');
              setGeneratorDefaults({});
              setRenderSketchOpen(true);
            }}
            title="Generate Base Map or Render Sketch with AI"
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span className="hidden lg:inline">AI Render</span>
          </Button>

          <div className="hidden items-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] sm:flex">
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomOut()}
              title="Zoom Out"
              className="p-1.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.fitToView()}
              title="Fit Map to Screen"
              className="px-1.5 text-[11px] font-medium text-[var(--ww-text-muted)] hover:text-[var(--ww-accent)] cursor-pointer"
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomIn()}
              title="Zoom In"
              className="p-1.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Compact Vector Quick Bar (all other layer & zoom toggles live cleanly in Layers popover) */}
      {vectorData && (
        <div className="flex shrink-0 items-center gap-1.5 px-0.5">
          <button
            type="button"
            onClick={() =>
              setVectorVisibility((prev) => ({ ...prev, enabled: !prev.enabled }))
            }
            title={
              vectorVisibility.enabled
                ? 'Hide interactive vector settlements, roads, borders & names'
                : 'Show interactive vector settlements, roads, borders & names'
            }
            className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              vectorVisibility.enabled
                ? 'border-[var(--ww-accent)]/40 bg-[var(--ww-surface)] text-[var(--ww-text)] hover:border-[var(--ww-accent)]'
                : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] line-through opacity-70 hover:opacity-100'
            }`}
          >
            {vectorVisibility.enabled ? (
              <Eye className="h-3 w-3 text-[var(--ww-accent)]" />
            ) : (
              <EyeOff className="h-3 w-3" />
            )}
            <span>Vector</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTool('select');
              setConnectingRoadFromId(null);
              setSelectedPinId(null);
              setSelectedStrokeId(null);
              setPlacingVectorPlace((prev) => !prev);
              if (!vectorVisibility.enabled) {
                setVectorVisibility((prev) => ({ ...prev, enabled: true, settlements: true }));
              }
            }}
            title="Click the map to place a new vector settlement or landmark inside the road & region network"
            className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              placingVectorPlace
                ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text)] hover:border-[var(--ww-accent)]/50'
            }`}
          >
            <Plus className="h-3 w-3" />
            <span>{placingVectorPlace ? 'Cancel Place' : 'Add Place'}</span>
          </button>
        </div>
      )}

      {/* Interactive Cartographic Canvas */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AtlasCanvas
          ref={canvasRef}
          map={activeMap}
          baseMediaOpfsPath={baseMediaOpfsPath}
          pins={visiblePins}
          strokes={visibleStrokes}
          entitiesById={entitiesById}
          overlayMeta={overlayMeta}
          vectorData={vectorData}
          vectorVisibility={vectorVisibility}
          selectedVectorTarget={selectedVectorTarget}
          onSelectVectorTarget={(target) => void handleSelectVectorTarget(target)}
          editingVectorRegionId={editingVectorRegionId}
          onUpdateVectorRegionPolygon={(regionId, pts) =>
            void handleUpdateVectorRegionPolygon(regionId, pts)
          }
          placingVectorPlace={placingVectorPlace}
          onPlaceVectorNode={(xNorm, yNorm) => void handlePlaceVectorNode(xNorm, yNorm)}
          connectingFromNodeId={connectingRoadFromId}
          showAllZoomTiers={showAllZoomTiers}
          tool={tool}
          regionMode={regionMode}
          penOnly={penOnly}
          strokeColor={strokeColor}
          strokeWidth={strokeWidth}
          fillOpacity={fillOpacity}
          selectedPinId={selectedPinId}
          selectedStrokeId={selectedStrokeId}
          onSelectPin={setSelectedPinId}
          onOpenPinTarget={handleOpenPinTarget}
          onSelectStroke={setSelectedStrokeId}
          onPlacePin={(xNorm, yNorm) => void handlePlacePin(xNorm, yNorm)}
          onPlaceStamp={(xNorm, yNorm) => void handlePlaceStamp(xNorm, yNorm)}
          onPlaceLabel={(xNorm, yNorm) => void handlePlaceLabel(xNorm, yNorm)}
          onCommitStroke={(t, pts) => void handleCommitStroke(t, pts)}
          onUpdateStrokePoints={(strokeId, pts) => void handleUpdateStrokePoints(strokeId, pts)}
          onEraseStroke={(strokeId) => void handleEraseStroke(strokeId)}
          onDraftCountChange={setDraftVertexCount}
          onZoomChange={setZoomPercent}
        />

        {/* Selected Pin Floating Popover */}
        {selectedPin && tool === 'select' && (
          <PinPopover
            pin={selectedPin}
            zoomTier={getPinMeta(overlayMeta, selectedPin.id, selectedPin.overridesPinId)?.zoomTier ?? 'always'}
            layers={layers}
            entities={entities}
            maps={maps}
            onClose={() => setSelectedPinId(null)}
            onSave={handleSavePin}
            onDelete={handleDeletePin}
            onOpenEntity={(entityId) => navigate(`/wiki?entity=${entityId}`)}
            onOpenChildMap={(childMapId) => selectMap(childMapId)}
            onOpenChronicle={(pin) => {
              const params = new URLSearchParams();
              params.set('map', pin.mapId);
              params.set('pin', pin.id);
              if (pin.entityId) params.set('entity', pin.entityId);
              navigate(`/chronicle?${params.toString()}`);
            }}
            onDropIn={(pin) => {
              const params = new URLSearchParams();
              params.set('map', pin.mapId);
              params.set('pin', pin.id);
              if (activeDateOrder !== null) {
                params.set('date', String(activeDateOrder));
              }
              navigate(`/play?${params.toString()}`);
            }}
          />
        )}

        {/* Empty Blank Canvas Hint Banner (dismissible per map) */}
        {!activeMap.baseMediaId &&
          !vectorData &&
          pins.length === 0 &&
          strokes.length === 0 &&
          !placingVectorPlace &&
          !connectingRoadFromId &&
          blankHintDismissedMapId !== activeMap.id && (
            <div className="pointer-events-auto absolute top-3 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-full border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]/95 px-3.5 py-1.5 text-xs text-[var(--ww-text-muted)] shadow-lg backdrop-blur-sm">
              <span>Blank canvas — draw using the dock below, or open Studio to generate terrain/city.</span>
              <button
                type="button"
                onClick={() => {
                  setStudioTargetMap(activeMap);
                  setTerrainStudioInitialRecipe(activeMapTerrainRecipe);
                  setTerrainStudioDefaults({});
                  setTerrainStudioOpen(true);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/12 px-2.5 py-0.5 text-[11px] font-medium text-[var(--ww-accent)] hover:bg-[var(--ww-accent)]/20 cursor-pointer"
              >
                <Mountain className="h-3 w-3" />
                <span>Open Studio</span>
              </button>
              <button
                type="button"
                onClick={() => setBlankHintDismissedMapId(activeMap.id)}
                aria-label="Dismiss blank canvas hint"
                className="rounded-full p-0.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

        {/* Active Vector Placement / Connect Road Hint Pill */}
        {(placingVectorPlace || connectingRoadFromId) && (
          <div className="pointer-events-auto absolute top-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--ww-accent)]/50 bg-[var(--ww-surface-elevated)]/95 px-3.5 py-1.5 text-xs font-medium text-[var(--ww-text)] shadow-lg backdrop-blur-sm">
            <span>
              {placingVectorPlace
                ? 'Click anywhere on the map to add a place · Esc to cancel'
                : 'Click another place to connect a road · Esc to cancel'}
            </span>
            <button
              type="button"
              onClick={() => {
                setPlacingVectorPlace(false);
                setConnectingRoadFromId(null);
              }}
              className="rounded-full p-0.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              aria-label="Cancel mode"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Vector Edit Undo Toast */}
        {vectorUndoToast && vectorHistory.past.length > 0 && (
          <div className="pointer-events-auto absolute bottom-24 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]/95 px-3.5 py-1.5 text-xs text-[var(--ww-text)] shadow-xl backdrop-blur-sm">
            <span>{vectorUndoToast}</span>
            <button
              type="button"
              onClick={() => void handleUndoVector()}
              className="font-semibold text-[var(--ww-accent)] hover:underline cursor-pointer"
            >
              Undo
            </button>
            <button
              type="button"
              onClick={() => setVectorUndoToast(null)}
              className="text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Selected Vector Settlement / Region Floating Popover */}
        {(selectedVectorNode || selectedVectorRegion) && tool === 'select' && (
          <VectorNodePopover
            node={selectedVectorNode}
            region={selectedVectorRegion}
            regionName={selectedVectorNodeRegionName}
            regions={vectorData?.regions ?? []}
            connectedRoads={selectedNodeConnectedRoads}
            connectingRoadActive={Boolean(
              selectedVectorNode && connectingRoadFromId === selectedVectorNode.id,
            )}
            entities={entities}
            onClose={() => {
              setSelectedVectorTarget(null);
              setConnectingRoadFromId(null);
            }}
            onRename={handleRenameVectorTarget}
            onUpdateSummary={handleUpdateVectorTargetSummary}
            onUpdateNodeMeta={handleUpdateVectorNodeMeta}
            onUpdateRegionMeta={handleUpdateVectorRegionMeta}
            editingShape={Boolean(
              selectedVectorRegion && editingVectorRegionId === selectedVectorRegion.id,
            )}
            onToggleEditShape={
              selectedVectorRegion
                ? () =>
                    setEditingVectorRegionId((prev) =>
                      prev === selectedVectorRegion.id ? null : selectedVectorRegion.id,
                    )
                : undefined
            }
            onStartConnectRoad={() => {
              if (selectedVectorNode) {
                setPlacingVectorPlace(false);
                setConnectingRoadFromId(selectedVectorNode.id);
              }
            }}
            onCancelConnectRoad={() => setConnectingRoadFromId(null)}
            onRemoveRoad={handleRemoveVectorRoad}
            onLinkEntity={handleLinkVectorTargetEntity}
            onPromoteToWiki={handlePromoteVectorTargetToWiki}
            onOpenEntity={(entityId) => navigate(`/wiki?entity=${entityId}`)}
            onDropIn={() => {
              const params = new URLSearchParams();
              params.set('map', activeMap.id);
              const item = selectedVectorNode ?? selectedVectorRegion;
              if (item?.entityId) {
                params.set('entity', item.entityId);
              }
              if (selectedVectorNode) {
                params.set('x', String(selectedVectorNode.x));
                params.set('y', String(selectedVectorNode.y));
              } else if (selectedVectorRegion) {
                params.set('x', String(selectedVectorRegion.centerX));
                params.set('y', String(selectedVectorRegion.centerY));
              }
              if (activeDateOrder !== null) {
                params.set('date', String(activeDateOrder));
              }
              navigate(`/play?${params.toString()}`);
            }}
            onDelete={handleDeleteVectorTarget}
          />
        )}

        {/* Selected Region (Polygon) Floating Wiki-Linked Card */}
        {selectedStroke &&
          tool === 'select' &&
          selectedStroke.tool === 'polygon' &&
          selectedStrokeMeta?.kind !== 'stamp' &&
          selectedStrokeMeta?.kind !== 'label' && (
            <RegionCardPopover
              stroke={selectedStroke}
              meta={selectedStrokeMeta}
              entities={entities}
              onClose={() => setSelectedStrokeId(null)}
              onSaveLabel={handleSaveStrokeLabelById}
              onUpdateMeta={handleUpdateStrokeMeta}
              onUpdateColor={handleUpdateStrokeColor}
              onDelete={handleDeleteStrokeById}
              onOpenEntity={(entityId) => navigate(`/wiki?entity=${entityId}`)}
              onDropIn={(_stroke, entity) => {
                const params = new URLSearchParams();
                params.set('map', activeMap.id);
                if (entity) {
                  params.set('entity', entity.overridesEntityId ?? entity.id);
                }
                if (activeDateOrder !== null) {
                  params.set('date', String(activeDateOrder));
                }
                navigate(`/play?${params.toString()}`);
              }}
            />
          )}

        {/* Bottom Floating Dock & Contextual Strip */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3">
          {/* Selected Vector Road Pill */}
          {selectedVectorFeature && tool === 'select' && (
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <Badge tone="neutral">Road</Badge>
              <span className="max-w-48 truncate font-medium text-[var(--ww-text)]">
                {selectedVectorFeature.name}
              </span>
              <span className="hidden text-[10px] text-[var(--ww-text-muted)] sm:inline">
                Del to remove
              </span>
              <button
                type="button"
                onClick={() => void handleDeleteVectorTarget()}
                title="Remove Road (Delete / Undoable)"
                className="rounded-lg p-1 text-[var(--ww-danger)] hover:bg-[var(--ww-danger)]/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedVectorTarget(null)}
                title="Deselect Road (Esc)"
                className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Selected Stamp Pill */}
          {selectedStroke && tool === 'select' && selectedStrokeMeta?.kind === 'stamp' && (
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <Badge tone="neutral">{getStampDef(selectedStrokeMeta.stampKind).label}</Badge>
              <div className="flex items-center gap-0.5">
                {(['s', 'm', 'l'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => void handleUpdateStrokeMeta(selectedStroke.id, { stampSize: sz })}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium uppercase cursor-pointer ${
                      (selectedStrokeMeta.stampSize ?? 'm') === sz
                        ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {CARTOGRAPHY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => void handleUpdateStrokeColor(selectedStroke.id, hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-4 w-4 rounded-full border cursor-pointer ${
                      selectedStroke.color === hex
                        ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                        : 'border-white/50'
                    }`}
                  />
                ))}
              </div>
              <select
                aria-label="Stamp zoom tier"
                value={selectedStrokeMeta.zoomTier ?? 'always'}
                onChange={(e) =>
                  void handleUpdateStrokeMeta(selectedStroke.id, {
                    zoomTier: e.target.value as ZoomTier,
                  })
                }
                className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-1.5 py-0.5 text-[11px] focus:outline-none"
              >
                {ZOOM_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {ZOOM_TIER_LABELS[tier]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleDeleteSelectedStroke()}
                title="Delete Stamp"
                className="rounded-lg p-1 text-[var(--ww-danger)] hover:bg-[var(--ww-danger)]/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Selected Map Label Pill */}
          {selectedStroke && tool === 'select' && selectedStrokeMeta?.kind === 'label' && (
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <input
                type="text"
                value={strokeLabelDraft}
                onChange={(e) => setStrokeLabelDraft(e.target.value)}
                onBlur={() => void handleSaveStrokeLabel()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveStrokeLabel();
                }}
                placeholder="Map label text…"
                className="w-36 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs focus:border-[var(--ww-accent)] focus:outline-none"
              />
              <select
                aria-label="Label style preset"
                value={selectedStrokeMeta.labelPreset ?? 'settlement'}
                onChange={(e) =>
                  void handleUpdateStrokeMeta(selectedStroke.id, {
                    labelPreset: e.target.value as LabelPreset,
                  })
                }
                className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-1.5 py-0.5 text-[11px] focus:outline-none"
              >
                {LABEL_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {getSettingPackLabelName(activeSettingPack, p.id)}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-0.5">
                {(['s', 'm', 'l'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => void handleUpdateStrokeMeta(selectedStroke.id, { labelSize: sz })}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium uppercase cursor-pointer ${
                      (selectedStrokeMeta.labelSize ?? 'm') === sz
                        ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {CARTOGRAPHY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => void handleUpdateStrokeColor(selectedStroke.id, hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-4 w-4 rounded-full border cursor-pointer ${
                      selectedStroke.color === hex
                        ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                        : 'border-white/50'
                    }`}
                  />
                ))}
              </div>
              <label className="flex items-center gap-1 text-[10px] text-[var(--ww-text-muted)]">
                <span>Tilt</span>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={5}
                  value={selectedStrokeMeta.labelRotation ?? 0}
                  onChange={(e) =>
                    void handleUpdateStrokeMeta(selectedStroke.id, {
                      labelRotation: Number(e.target.value),
                    })
                  }
                  className="w-16 accent-[var(--ww-accent)]"
                />
              </label>
              <select
                aria-label="Label zoom tier"
                value={selectedStrokeMeta.zoomTier ?? 'always'}
                onChange={(e) =>
                  void handleUpdateStrokeMeta(selectedStroke.id, {
                    zoomTier: e.target.value as ZoomTier,
                  })
                }
                className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-1.5 py-0.5 text-[11px] focus:outline-none"
              >
                {ZOOM_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {ZOOM_TIER_LABELS[tier]}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleDeleteSelectedStroke()}
                title="Delete Label"
                className="rounded-lg p-1 text-[var(--ww-danger)] hover:bg-[var(--ww-danger)]/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Selected Stroke Pill (Routes, Freehand, Ruler) */}
          {selectedStroke &&
            tool === 'select' &&
            selectedStroke.tool !== 'polygon' &&
            selectedStrokeMeta?.kind !== 'stamp' &&
            selectedStrokeMeta?.kind !== 'label' && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <Badge tone="neutral">{selectedStroke.tool}</Badge>
              {selectedStroke.tool === 'ruler' && (
                <span className="font-semibold text-[var(--ww-accent)]">
                  {formatDistance(
                    computePathDistance(
                      selectedStroke.points,
                      activeMap.width,
                      activeMap.height,
                      activeMap.scaleValue,
                    ),
                    activeMap.scaleUnits,
                  )}
                </span>
              )}
              <input
                type="text"
                value={strokeLabelDraft}
                onChange={(e) => setStrokeLabelDraft(e.target.value)}
                onBlur={() => void handleSaveStrokeLabel()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveStrokeLabel();
                }}
                placeholder="Add label…"
                className="w-36 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs focus:border-[var(--ww-accent)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleDeleteSelectedStroke()}
                title="Delete Stroke"
                className="rounded-lg p-1 text-[var(--ww-danger)] hover:bg-[var(--ww-danger)]/10 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Contextual Stamp Picker Strip */}
          {tool === 'stamp' && (
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <div className="flex items-center gap-0.5">
                {(['all', 'fantasy', 'modern'] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setStampCategoryFilter(cat)}
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-medium cursor-pointer ${
                      stampCategoryFilter === cat
                        ? 'bg-[var(--ww-accent)]/20 text-[var(--ww-accent)]'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {cat === 'all'
                      ? 'All'
                      : cat === 'fantasy'
                        ? 'Fantasy'
                        : 'Modern'}
                  </button>
                ))}
              </div>
              <span className="h-4 w-px bg-[var(--ww-border)]" />
              <div className="flex max-w-full items-center gap-1 overflow-x-auto [scrollbar-width:none]">
                {sortedStampDefs.map((def) => (
                  <button
                    key={def.id}
                    type="button"
                    title={def.label}
                    onClick={() => {
                      setActiveStampKind(def.id);
                      setActiveStampZoomTier(def.defaultZoomTier);
                    }}
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                      activeStampKind === def.id
                        ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                        : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    <StampIcon kind={def.id} className="h-4 w-4" />
                  </button>
                ))}
              </div>
              <span className="h-4 w-px bg-[var(--ww-border)]" />
              <div className="flex items-center gap-0.5">
                {(['s', 'm', 'l'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setActiveStampSize(sz)}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium uppercase cursor-pointer ${
                      activeStampSize === sz
                        ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <span className="h-4 w-px bg-[var(--ww-border)]" />
              <div className="flex items-center gap-1">
                {CARTOGRAPHY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => setStrokeColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                      strokeColor === hex
                        ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                        : 'border-white/50'
                    }`}
                  />
                ))}
              </div>
              <select
                aria-label="New stamp zoom tier"
                value={activeStampZoomTier}
                onChange={(e) => setActiveStampZoomTier(e.target.value as ZoomTier)}
                className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-1.5 py-0.5 text-[11px] focus:outline-none"
              >
                {ZOOM_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {ZOOM_TIER_LABELS[tier]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Contextual Map Label Style Strip */}
          {tool === 'label' && (
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <div className="flex items-center gap-1">
                {LABEL_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setActiveLabelPreset(preset.id);
                      setActiveLabelZoomTier(preset.defaultZoomTier);
                    }}
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                      activeLabelPreset === preset.id
                        ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {getSettingPackShortLabelName(activeSettingPack, preset.id)}
                  </button>
                ))}
              </div>
              <span className="h-4 w-px bg-[var(--ww-border)]" />
              <div className="flex items-center gap-0.5">
                {(['s', 'm', 'l'] as const).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setActiveLabelSize(sz)}
                    className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium uppercase cursor-pointer ${
                      activeLabelSize === sz
                        ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                        : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
              <span className="h-4 w-px bg-[var(--ww-border)]" />
              <div className="flex items-center gap-1">
                {CARTOGRAPHY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => setStrokeColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-4 w-4 rounded-full border transition-transform cursor-pointer ${
                      strokeColor === hex
                        ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                        : 'border-white/50'
                    }`}
                  />
                ))}
              </div>
              <label className="flex items-center gap-1 text-[10px] text-[var(--ww-text-muted)]">
                <span>Tilt</span>
                <input
                  type="range"
                  min={-45}
                  max={45}
                  step={5}
                  value={activeLabelRotation}
                  onChange={(e) => setActiveLabelRotation(Number(e.target.value))}
                  className="w-16 accent-[var(--ww-accent)]"
                />
              </label>
              <select
                aria-label="New label zoom tier"
                value={activeLabelZoomTier}
                onChange={(e) => setActiveLabelZoomTier(e.target.value as ZoomTier)}
                className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-1.5 py-0.5 text-[11px] focus:outline-none"
              >
                {ZOOM_TIERS.map((tier) => (
                  <option key={tier} value={tier}>
                    {ZOOM_TIER_LABELS[tier]}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Contextual Style Strip (only when drawing) */}
          {isDrawingTool && (
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 px-3 py-1.5 text-xs shadow-lg backdrop-blur-sm">
              <div className="flex items-center gap-1">
                {CARTOGRAPHY_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Color ${hex}`}
                    onClick={() => setStrokeColor(hex)}
                    style={{ backgroundColor: hex }}
                    className={`h-5 w-5 rounded-full border transition-transform cursor-pointer ${
                      strokeColor === hex
                        ? 'scale-110 border-[var(--ww-text)] ring-2 ring-[var(--ww-accent)]/40'
                        : 'border-white/50'
                    }`}
                  />
                ))}
              </div>

              {tool !== 'polygon' && (
                <>
                  <span className="h-4 w-px bg-[var(--ww-border)]" />

                  <div className="flex items-center gap-1">
                    {[2, 4, 7].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setStrokeWidth(w)}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                          strokeWidth === w
                            ? 'bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                            : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                </>
              )}

              {tool === 'polygon' && (
                <>
                  <span className="h-4 w-px bg-[var(--ww-border)]" />
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'corners', label: 'Corners' },
                        { id: 'freeform', label: 'Freeform' },
                      ] as const
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setRegionMode(mode.id)}
                        className={`rounded-lg px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                          regionMode === mode.id
                            ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                            : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <span className="h-4 w-px bg-[var(--ww-border)]" />

              <button
                type="button"
                onClick={() => setPenOnly((prev) => !prev)}
                title="Ignore single-finger touch while drawing so touch pans instead"
                className={`rounded-lg px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                  penOnly
                    ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                Pen only
              </button>

              {isMultiPointTool && draftVertexCount > 0 && (
                <>
                  <span className="h-4 w-px bg-[var(--ww-border)]" />
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => canvasRef.current?.finishDraft()}
                  >
                    <Check className="h-3.5 w-3.5" /> Finish
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => canvasRef.current?.cancelDraft()}
                  >
                    Cancel
                  </Button>
                </>
              )}
            </div>
          )}

          {/* Main Cartographic Tool Dock */}
          <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)]/95 p-1.5 shadow-xl backdrop-blur-sm">
            {(
              [
                { id: 'select', label: 'Browse', icon: MousePointer2, title: 'Browse, pan, zoom & select places, roads, regions, or pins' },
                { id: 'pin', label: 'Pin', icon: MapPin, title: 'Add a custom map pin overlay or nested child-map link' },
                { id: 'stamp', label: 'Stamp', icon: Stamp, title: 'Place decorative cartographic stamps' },
                { id: 'label', label: 'Label', icon: Type, title: 'Place custom typography labels' },
                { id: 'freehand', label: 'Draw', icon: PenTool, title: 'Freehand ink stroke' },
                { id: 'polyline', label: 'Route', icon: Route, title: 'Draw a multi-point route line' },
                { id: 'polygon', label: 'Region', icon: Hexagon, title: 'Draw an editable unified map region' },
                { id: 'ruler', label: 'Ruler', icon: Ruler, title: 'Measure distance using map scale' },
                { id: 'eraser', label: 'Eraser', icon: Eraser, title: 'Erase freehand strokes, routes, stamps, or labels' },
              ] as const
            ).map(({ id, label, icon: Icon, title }) => {
              const active = tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  title={title}
                  onClick={() => {
                    setTool(id);
                    setPlacingVectorPlace(false);
                    setConnectingRoadFromId(null);
                  }}
                  className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                      : 'text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}

            {(canUndo || canRedo) && (
              <>
                <span className="mx-0.5 h-5 w-px bg-[var(--ww-border)]" />
                {canUndo && (
                  <button
                    type="button"
                    onClick={() => void handleUndo()}
                    title={
                      isDraftingPoints
                        ? 'Undo Last Point (Ctrl + Z)'
                        : undoHistory[undoHistory.length - 1]?.kind === 'pin'
                          ? 'Undo Last Pin (Ctrl + Z)'
                          : undoHistory[undoHistory.length - 1]?.kind === 'vector'
                            ? 'Undo Vector Edit (Ctrl + Z)'
                            : 'Undo Last Shape (Ctrl + Z)'
                    }
                    className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                )}
                {canRedo && (
                  <button
                    type="button"
                    onClick={() => void handleRedoVector()}
                    title="Redo Vector Edit (Ctrl + Shift + Z)"
                    className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <MapModal
        open={mapModalOpen}
        worldId={activeWorld.id}
        maps={maps}
        editingMap={editingMap}
        defaultParentMapId={editingMap ? null : activeMap.id}
        onClose={() => setMapModalOpen(false)}
        onCreate={async (input) => {
          await handleCreateMap(input);
        }}
        onUpdate={handleUpdateMap}
        onDelete={handleDeleteMap}
        onOpenGenerateFromScratch={(opts) => {
          setGeneratorMode('scratch');
          setGeneratorDefaults(opts);
          setRenderSketchOpen(true);
        }}
        onOpenProceduralTerrain={(opts) => {
          setStudioTargetMap(null);
          setTerrainStudioInitialRecipe(null);
          setTerrainStudioDefaults(opts);
          setTerrainStudioOpen(true);
        }}
      />

      <TerrainStudioModal
        open={terrainStudioOpen}
        worldId={activeWorld.id}
        activeMap={studioTargetMap}
        initialRecipe={terrainStudioInitialRecipe}
        defaultMapTitle={terrainStudioDefaults.title}
        defaultWidth={terrainStudioDefaults.width}
        defaultHeight={terrainStudioDefaults.height}
        defaultStyle={activeSettingPack.defaultTerrainStyle}
        defaultGeneratorKind={activeSettingPack.defaultMapGenerator}
        defaultNameProfileId={getDefaultProfileIdForPack(activeSettingPack.id)}
        onClose={() => {
          setTerrainStudioOpen(false);
          setStudioTargetMap(null);
        }}
        onCreateNewMap={async (mediaId, title, width, height, recipe, meta) => {
          const parentId =
            meta?.parentMapId ??
            terrainStudioDefaults.parentMapId ??
            (studioTargetMap ? studioTargetMap.parentMapId : null);
          const created = await handleCreateMap(
            {
              worldId: activeWorld.id,
              title,
              parentMapId: parentId,
              baseMediaId: mediaId,
              width,
              height,
              scaleValue:
                meta?.scaleValue ??
                terrainStudioDefaults.scaleValue ??
                activeMap.scaleValue,
              scaleUnits:
                meta?.scaleUnits ??
                terrainStudioDefaults.scaleUnits ??
                activeMap.scaleUnits,
            },
            { select: false },
          );
          await saveProceduralMapRecipe(created.id, recipe);
          if (meta?.vectorData) {
            await saveMapVectorData(created.id, meta.vectorData);
            vectorDataRef.current = meta.vectorData;
            setVectorData(meta.vectorData);
          }
          setActiveMapTerrainRecipe(recipe);

          await autoCreateParentCropPin(
            parentId,
            created.id,
            title,
            meta?.parentCropRect ?? meta?.regionBounds,
          );
          selectMap(created.id);
          setStudioTargetMap(null);
        }}
        onApplyAsBaseImage={
          studioTargetMap
            ? async (mediaId, width, height, recipe, nextVectorData) => {
                await saveProceduralMapRecipe(studioTargetMap.id, recipe);
                if (nextVectorData !== undefined) {
                  if (nextVectorData) {
                    await saveMapVectorData(studioTargetMap.id, nextVectorData);
                    vectorDataRef.current = nextVectorData;
                    setVectorData(nextVectorData);
                  } else {
                    await deleteMapVectorData(studioTargetMap.id);
                    vectorDataRef.current = null;
                    setVectorData(null);
                    setSelectedVectorTarget(null);
                  }
                }
                setActiveMapTerrainRecipe(recipe);
                await handleUpdateMap(
                  studioTargetMap.id,
                  { baseMediaId: mediaId, width, height },
                  { preserveRecipe: true },
                );
                setStudioTargetMap(null);
              }
            : undefined
        }
      />

      <RenderSketchModal
        open={renderSketchOpen}
        worldId={activeWorld.id}
        worldName={activeWorld.name}
        worldArtStylePrompt={activeWorld.artStylePrompt}
        worldGenreTone={activeWorld.genreTone}
        activeMap={activeMap}
        baseMediaOpfsPath={baseMediaOpfsPath}
        layers={layers}
        strokes={strokes}
        pins={pins}
        entities={entities}
        initialMode={generatorMode}
        defaultMapTitle={generatorDefaults.title}
        defaultWidth={generatorDefaults.width}
        defaultHeight={generatorDefaults.height}
        defaultStylePresetId={activeSettingPack.defaultAiMapPresetId}
        onClose={() => setRenderSketchOpen(false)}
        onCreateNewMap={async (mediaId, title, width, height) => {
          await handleCreateMap({
            worldId: activeWorld.id,
            title,
            parentMapId: activeMap.parentMapId,
            baseMediaId: mediaId,
            width,
            height,
            scaleValue: activeMap.scaleValue,
            scaleUnits: activeMap.scaleUnits,
          });
        }}
        onApplyAsBaseImage={async (mediaId, width, height) => {
          await handleUpdateMap(activeMap.id, { baseMediaId: mediaId, width, height });
        }}
      />
    </div>
  );
}
