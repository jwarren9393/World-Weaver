import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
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
import { AtlasCanvas, type AtlasCanvasHandle } from './AtlasCanvas';
import {
  createEmptyOverlayMeta,
  getPinMeta,
  getStrokeMeta,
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
import { MapModal } from './MapModal';
import { PinPopover } from './PinPopover';
import {
  getRecipeGeneratorKind,
  loadProceduralMapRecipe,
  saveProceduralMapRecipe,
  type ProceduralMapRecipe,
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
  connectVectorNodesWithRoad,
  DEFAULT_VECTOR_LAYER_VISIBILITY,
  deleteMapVectorData,
  listRoadsForNode,
  loadMapVectorData,
  removeVectorFeature,
  removeVectorNode,
  removeVectorRegion,
  saveMapVectorData,
  updateVectorNode,
  updateVectorRegion,
  type MapVectorData,
  type VectorLayerVisibility,
  type VectorNode,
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

function buildMapHierarchyOptions(
  maps: readonly MapRecord[],
): Array<{ map: MapRecord; depth: number }> {
  const byParent = new Map<string | null, MapRecord[]>();
  const ids = new Set(maps.map((m) => m.id));
  for (const m of maps) {
    const parentKey = m.parentMapId && ids.has(m.parentMapId) ? m.parentMapId : null;
    const list = byParent.get(parentKey) ?? [];
    list.push(m);
    byParent.set(parentKey, list);
  }

  const out: Array<{ map: MapRecord; depth: number }> = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    const children = byParent.get(parentId) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      out.push({ map: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export function AtlasPage(): React.JSX.Element {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { activeWorld, activeBranch, activeSettingPack, createWorld } = useWorld();

  const canvasRef = useRef<AtlasCanvasHandle | null>(null);

  const [maps, setMaps] = useState<MapRecord[]>([]);
  const [activeMapId, setActiveMapId] = useState<string | null>(null);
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
  const [fillOpacity, setFillOpacity] = useState<number>(0.2);

  // Phase B: Zoom tiers, Stamps, Labels
  const [showAllZoomTiers, setShowAllZoomTiers] = useState(false);
  const [vectorData, setVectorData] = useState<MapVectorData | null>(null);
  const [vectorVisibility, setVectorVisibility] = useState<VectorLayerVisibility>(() => ({
    ...DEFAULT_VECTOR_LAYER_VISIBILITY,
  }));
  const [selectedVectorTarget, setSelectedVectorTarget] = useState<SelectedVectorTarget | null>(null);
  const [placingVectorPlace, setPlacingVectorPlace] = useState(false);
  const [connectingRoadFromId, setConnectingRoadFromId] = useState<string | null>(null);
  const [vectorUndoStack, setVectorUndoStack] = useState<MapVectorData[]>([]);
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
  const [confirmClearCanvas, setConfirmClearCanvas] = useState(false);
  const [clearingCanvas, setClearingCanvas] = useState(false);
  const [quickWorldName, setQuickWorldName] = useState('');
  const [creatingWorld, setCreatingWorld] = useState(false);
  const [worldCreateError, setWorldCreateError] = useState<string | null>(null);

  const requestedMapId = searchParams.get('map');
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

    setActiveMapId((prev) => {
      if (requestedMapId && worldMaps.some((m) => m.id === requestedMapId)) {
        return requestedMapId;
      }
      if (prev && worldMaps.some((m) => m.id === prev)) {
        return prev;
      }
      return worldMaps[0]?.id ?? null;
    });
  }, [activeWorld, activeBranch, requestedMapId]);

  useEffect(() => {
    void loadWorldMaps();
  }, [loadWorldMaps]);

  const activeMap = useMemo(
    () => maps.find((m) => m.id === activeMapId) ?? null,
    [maps, activeMapId],
  );

  // Sync ?map= URL parameter when activeMapId changes
  const selectMap = useCallback(
    (mapId: string, focusPinId?: string | null) => {
      setActiveMapId(mapId);
      setSelectedPinId(focusPinId ?? null);
      setSelectedStrokeId(null);
      setSelectedVectorTarget(null);
      setPlacingVectorPlace(false);
      setConnectingRoadFromId(null);
      setVectorUndoStack([]);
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

  // Load layers, pins, strokes, base media asset, and optional procedural terrain recipe for the active map
  useEffect(() => {
    if (!activeMap || !activeBranch) {
      setLayers([]);
      setPins([]);
      setStrokes([]);
      setBaseMediaOpfsPath(null);
      setActiveMapTerrainRecipe(null);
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

    void Promise.all([
      listMapLayers(activeMap.id),
      listMapPins(activeMap.id, activeBranch.id),
      listMapStrokes(activeMap.id, activeBranch.id),
      activeMap.baseMediaId ? getMediaAsset(activeMap.baseMediaId) : Promise.resolve(null),
      loadProceduralMapRecipe(activeMap.id),
      loadMapOverlayMeta(activeMap.id),
      loadMapVectorData(activeMap.id),
    ]).then(([mapLayers, mapPins, mapStrokes, media, savedRecipe, savedMeta, savedVector]) => {
      if (cancelled) return;
      setLayers(mapLayers);
      setPins(mapPins);
      setStrokes(mapStrokes);
      setBaseMediaOpfsPath(media?.opfsPath ?? null);
      setActiveMapTerrainRecipe(savedRecipe);
      setVectorData(savedVector);
      setSelectedVectorTarget(null);
      setPlacingVectorPlace(false);
      setConnectingRoadFromId(null);
      setVectorUndoStack([]);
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
  }, [activeMap, activeBranch, requestedPinId]);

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
      if (e.key === 'Escape') {
        e.preventDefault();
        setPlacingVectorPlace(false);
        setConnectingRoadFromId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [placingVectorPlace, connectingRoadFromId]);

  const persistVectorData = useCallback(
    async (next: MapVectorData, recordUndo?: { toastMessage?: string }) => {
      if (!activeMap) return;
      if (recordUndo && vectorData) {
        const snapshot = vectorData;
        setVectorUndoStack((prev) => [...prev.slice(-19), snapshot]);
        setUndoHistory((prev) => [
          ...prev,
          { kind: 'vector', id: `vec-${Date.now().toString(36)}` },
        ]);
        if (recordUndo.toastMessage) {
          showVectorToast(recordUndo.toastMessage);
        }
      }
      setVectorData(next);
      await saveMapVectorData(activeMap.id, next);
    },
    [activeMap, vectorData, showVectorToast],
  );

  const handleUndoVector = useCallback(async () => {
    if (!activeMap || vectorUndoStack.length === 0) return;
    const previous = vectorUndoStack[vectorUndoStack.length - 1];
    if (!previous) return;
    setVectorUndoStack((prev) => prev.slice(0, -1));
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
    setVectorData(previous);
    await saveMapVectorData(activeMap.id, previous);
  }, [activeMap, vectorUndoStack]);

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
      if (connectingRoadFromId && target?.kind === 'node' && vectorData) {
        if (target.id !== connectingRoadFromId) {
          const fromNode = vectorData.nodes.find((n) => n.id === connectingRoadFromId);
          const toNode = vectorData.nodes.find((n) => n.id === target.id);
          const { data: next, feature } = connectVectorNodesWithRoad(
            vectorData,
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
    [connectingRoadFromId, vectorData, persistVectorData, showVectorToast],
  );

  const handlePlaceVectorNode = useCallback(
    async (xNorm: number, yNorm: number) => {
      if (!vectorData) return;
      // Assign nearest realm region if one exists
      const realmCandidates = vectorData.regions.filter(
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
      const { data: next, node } = addVectorNode(vectorData, {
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
    [vectorData, persistVectorData],
  );

  const handleRenameVectorTarget = useCallback(
    async (nextName: string) => {
      if (!vectorData || !selectedVectorTarget) return;
      const next =
        selectedVectorTarget.kind === 'node'
          ? updateVectorNode(vectorData, selectedVectorTarget.id, { name: nextName })
          : updateVectorRegion(vectorData, selectedVectorTarget.id, { name: nextName });
      await persistVectorData(next, {});
    },
    [vectorData, selectedVectorTarget, persistVectorData],
  );

  const handleUpdateVectorTargetSummary = useCallback(
    async (nextSummary: string) => {
      if (!vectorData || !selectedVectorTarget) return;
      const next =
        selectedVectorTarget.kind === 'node'
          ? updateVectorNode(vectorData, selectedVectorTarget.id, { summary: nextSummary })
          : updateVectorRegion(vectorData, selectedVectorTarget.id, { summary: nextSummary });
      await persistVectorData(next, {});
    },
    [vectorData, selectedVectorTarget, persistVectorData],
  );

  const handleUpdateVectorNodeMeta = useCallback(
    async (patch: Partial<Pick<VectorNode, 'kind' | 'tier' | 'regionId'>>) => {
      if (!vectorData || selectedVectorTarget?.kind !== 'node') return;
      const next = updateVectorNode(vectorData, selectedVectorTarget.id, patch);
      await persistVectorData(next, {});
    },
    [vectorData, selectedVectorTarget, persistVectorData],
  );

  const handleRemoveVectorRoad = useCallback(
    async (roadId: string) => {
      if (!vectorData) return;
      const road = vectorData.features.find((f) => f.id === roadId);
      const next = removeVectorFeature(vectorData, roadId);
      await persistVectorData(next, {
        toastMessage: `Removed ${road?.name ?? 'road'}`,
      });
    },
    [vectorData, persistVectorData],
  );

  const handleLinkVectorTargetEntity = useCallback(
    async (entityId: string | null) => {
      if (!vectorData || !selectedVectorTarget) return;
      const next =
        selectedVectorTarget.kind === 'node'
          ? updateVectorNode(vectorData, selectedVectorTarget.id, { entityId })
          : updateVectorRegion(vectorData, selectedVectorTarget.id, { entityId });
      await persistVectorData(next);
    },
    [vectorData, selectedVectorTarget, persistVectorData],
  );

  const handlePromoteVectorTargetToWiki = useCallback(async () => {
    if (!activeWorld || !activeBranch || !vectorData || !selectedVectorTarget) return;
    const item = selectedVectorNode ?? selectedVectorRegion;
    if (!item) return;
    const kindNote = selectedVectorNode
      ? `${selectedVectorNode.kind}${selectedVectorNodeRegionName ? ` in ${selectedVectorNodeRegionName}` : ''}`
      : selectedVectorRegion?.kind ?? 'location';
    const userNote = item.summary?.trim();
    const summaryText = userNote
      ? userNote
      : `${item.name} — ${kindNote} on ${activeMap?.title ?? 'the map'}.`;
    const created = await createEntity({
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      entityType: 'location',
      name: item.name,
      summary: summaryText,
      body: userNote ? `*Map context:* ${kindNote} on ${activeMap?.title ?? 'the map'}.` : '',
      status: 'draft',
      tags: ['atlas', kindNote.split(' ')[0] ?? 'location'],
    });
    setEntities((prev) => [...prev, created]);
    await handleLinkVectorTargetEntity(created.id);
  }, [
    activeWorld,
    activeBranch,
    activeMap?.title,
    vectorData,
    selectedVectorTarget,
    selectedVectorNode,
    selectedVectorRegion,
    selectedVectorNodeRegionName,
    handleLinkVectorTargetEntity,
  ]);

  const handleDeleteVectorTarget = useCallback(async () => {
    if (!vectorData || !selectedVectorTarget) return;
    const label =
      (selectedVectorNode ?? selectedVectorRegion)?.name ??
      (selectedVectorTarget.kind === 'node' ? 'place' : 'region');
    const next =
      selectedVectorTarget.kind === 'node'
        ? removeVectorNode(vectorData, selectedVectorTarget.id)
        : removeVectorRegion(vectorData, selectedVectorTarget.id);
    setSelectedVectorTarget(null);
    setConnectingRoadFromId(null);
    await persistVectorData(next, {
      toastMessage: `Removed ${label}`,
    });
  }, [
    vectorData,
    selectedVectorTarget,
    selectedVectorNode,
    selectedVectorRegion,
    persistVectorData,
  ]);

  const persistOverlayMeta = useCallback(
    async (next: MapOverlayMetadata) => {
      if (!activeMap) return;
      overlayMetaRef.current = next;
      setOverlayMeta(next);
      await saveMapOverlayMeta(activeMap.id, next);
    },
    [activeMap],
  );

  const handleUpdateStrokeMeta = useCallback(
    async (strokeId: string, patch: StrokeOverlayMeta) => {
      const next = setStrokeMeta(overlayMetaRef.current, strokeId, patch);
      await persistOverlayMeta(next);
    },
    [persistOverlayMeta],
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

  const hierarchyOptions = useMemo(() => buildMapHierarchyOptions(maps), [maps]);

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
      const layer = await ensureLayerForTool('pin');
      if (!layer) return;

      const created = await createMapPin({
        mapId: activeMap.id,
        layerId: layer.id,
        branchId: activeBranch.id,
        xNorm,
        yNorm,
        icon: 'pin',
        label: '',
      });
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
      const layer = await ensureLayerForTool(strokeTool);
      if (!layer) return;

      const created = await createMapStroke({
        mapId: activeMap.id,
        layerId: layer.id,
        branchId: activeBranch.id,
        tool: strokeTool,
        color: strokeColor,
        strokeWidth,
        fillOpacity: strokeTool === 'polygon' ? fillOpacity : 0,
        points,
      });
      setStrokes((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'stroke', id: created.id }]);
    },
    [activeMap, activeBranch, ensureLayerForTool, strokeColor, strokeWidth, fillOpacity],
  );

  const handleEraseStroke = useCallback(
    async (strokeId: string) => {
      await deleteMapStroke(strokeId, activeBranch?.id);
      setStrokes((prev) => prev.filter((s) => s.id !== strokeId));
      setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'stroke' && u.id === strokeId)));
      if (selectedStrokeId === strokeId) setSelectedStrokeId(null);
      if (strokeId in overlayMetaRef.current.strokes) {
        await persistOverlayMeta(removeStrokeMeta(overlayMetaRef.current, strokeId));
      }
    },
    [activeBranch?.id, persistOverlayMeta, selectedStrokeId],
  );

  const handlePlaceStamp = useCallback(
    async (xNorm: number, yNorm: number) => {
      if (!activeMap || !activeBranch) return;
      const layer = await ensureLayerForTool('stamp');
      if (!layer) return;

      const created = await createMapStroke({
        mapId: activeMap.id,
        layerId: layer.id,
        branchId: activeBranch.id,
        tool: 'freehand',
        color: strokeColor,
        strokeWidth: 2,
        fillOpacity: 0,
        points: [{ x: xNorm, y: yNorm }],
        label: getStampDef(activeStampKind).label,
      });
      setStrokes((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'stroke', id: created.id }]);
      const nextMeta = setStrokeMeta(overlayMetaRef.current, created.id, {
        kind: 'stamp',
        stampKind: activeStampKind,
        stampSize: activeStampSize,
        zoomTier: activeStampZoomTier,
      });
      await persistOverlayMeta(nextMeta);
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
      const layer = await ensureLayerForTool('label');
      if (!layer) return;

      const presetDef = getLabelPresetDef(activeLabelPreset);
      const created = await createMapStroke({
        mapId: activeMap.id,
        layerId: layer.id,
        branchId: activeBranch.id,
        tool: 'freehand',
        color: strokeColor,
        strokeWidth: 2,
        fillOpacity: 0,
        points: [{ x: xNorm, y: yNorm }],
        label: `${getSettingPackShortLabelName(activeSettingPack, presetDef.id)} Name`,
      });
      setStrokes((prev) => [...prev, created]);
      setUndoHistory((prev) => [...prev, { kind: 'stroke', id: created.id }]);
      const nextMeta = setStrokeMeta(overlayMetaRef.current, created.id, {
        kind: 'label',
        labelPreset: activeLabelPreset,
        labelSize: activeLabelSize,
        labelRotation: activeLabelRotation,
        zoomTier: activeLabelZoomTier,
      });
      await persistOverlayMeta(nextMeta);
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
    setClearingCanvas(true);
    try {
      for (const s of strokes) {
        await deleteMapStroke(s.id, activeBranch?.id);
      }
      setStrokes([]);
      setSelectedStrokeId(null);
      setUndoHistory((prev) => prev.filter((u) => u.kind !== 'stroke'));
      setConfirmClearCanvas(false);
    } finally {
      setClearingCanvas(false);
    }
  }, [activeBranch?.id, clearingCanvas, strokes]);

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
  const canUndo = isDraftingPoints || undoHistory.length > 0;

  const handleUndo = useCallback(async () => {
    if (isDraftingPoints) {
      canvasRef.current?.undoDraftVertex();
      return;
    }
    const last = undoHistory[undoHistory.length - 1];
    if (!last) return;
    setUndoHistory((prev) => prev.slice(0, -1));
    if (last.kind === 'vector') {
      await handleUndoVector();
      return;
    }
    if (last.kind === 'pin') {
      await deleteMapPin(last.id, activeBranch?.id);
      setPins((prev) => prev.filter((p) => p.id !== last.id));
      if (selectedPinId === last.id) setSelectedPinId(null);
      if (last.id in overlayMetaRef.current.pins) {
        await persistOverlayMeta(removePinMeta(overlayMetaRef.current, last.id));
      }
      return;
    }
    await deleteMapStroke(last.id, activeBranch?.id);
    setStrokes((prev) => prev.filter((s) => s.id !== last.id));
    if (selectedStrokeId === last.id) setSelectedStrokeId(null);
    if (last.id in overlayMetaRef.current.strokes) {
      await persistOverlayMeta(removeStrokeMeta(overlayMetaRef.current, last.id));
    }
  }, [isDraftingPoints, undoHistory, handleUndoVector, activeBranch?.id, persistOverlayMeta, selectedPinId, selectedStrokeId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (canUndo) {
          e.preventDefault();
          void handleUndo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUndo, handleUndo]);

  const handleSavePin = async (pinId: string, patch: UpdateMapPinInput, zoomTier: ZoomTier) => {
    const updated = await updateMapPin(pinId, patch, activeBranch?.id);
    if (updated) {
      setPins((prev) => prev.map((p) => (p.id === pinId ? updated : p)));
      if (selectedPinId === pinId && updated.id !== pinId) {
        setSelectedPinId(updated.id);
      }
      const nextMeta = setPinMeta(overlayMetaRef.current, updated.id, { zoomTier });
      await persistOverlayMeta(nextMeta);
    }
  };

  const handleDeletePin = async (pinId: string) => {
    await deleteMapPin(pinId, activeBranch?.id);
    setPins((prev) => prev.filter((p) => p.id !== pinId));
    setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'pin' && u.id === pinId)));
    if (selectedPinId === pinId) setSelectedPinId(null);
    if (pinId in overlayMetaRef.current.pins) {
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
    await deleteMapStroke(id, activeBranch?.id);
    setStrokes((prev) => prev.filter((s) => s.id !== id));
    setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'stroke' && u.id === id)));
    if (selectedStrokeId === id) setSelectedStrokeId(null);
    if (id in overlayMetaRef.current.strokes) {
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

  const handleCreateMap = async (input: CreateMapInput): Promise<MapRecord> => {
    const created = await createMap(input);
    setMaps((prev) => [...prev, created].sort((a, b) => a.title.localeCompare(b.title)));
    selectMap(created.id);
    return created;
  };

  const handleUpdateMap = async (mapId: string, patch: UpdateMapInput) => {
    const updated = await updateMap(mapId, patch);
    if (updated) {
      setMaps((prev) =>
        prev.map((m) => (m.id === mapId ? updated : m)).sort((a, b) => a.title.localeCompare(b.title)),
      );
      if (updated.baseMediaId) {
        const asset = await getMediaAsset(updated.baseMediaId);
        setBaseMediaOpfsPath(asset?.opfsPath ?? null);
      } else {
        setBaseMediaOpfsPath(null);
      }
    }
  };

  const handleDeleteMap = async (mapId: string) => {
    clearSavedSketchDraft(mapId);
    await deleteMap(mapId);
    const remaining = await listMaps(activeWorld?.id ?? '');
    setMaps(remaining);
    if (activeMapId === mapId) {
      const nextMap = remaining[0] ?? null;
      if (nextMap) {
        selectMap(nextMap.id);
      } else {
        setActiveMapId(null);
        setLayers([]);
        setPins([]);
        setStrokes([]);
        setBaseMediaOpfsPath(null);
        setActiveMapTerrainRecipe(null);
        setVectorData(null);
        setSelectedVectorTarget(null);
        const next = new URLSearchParams(searchParams);
        next.delete('map');
        next.delete('pin');
        setSearchParams(next, { replace: true });
      }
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
      <div className="mx-auto max-w-2xl py-8">
        <Card elevated className="space-y-4 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
            <Compass className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-literary text-xl font-semibold">No Maps in {activeWorld.name}</h2>
            <p className="text-sm text-[var(--ww-text-muted)]">
              Generate an instant procedural landmass offline (zero AI required), upload an existing map, or paint one with AI.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="primary"
              onClick={() => {
                setTerrainStudioInitialRecipe(null);
                setTerrainStudioDefaults({ title: `${activeWorld.name} Map` });
                setTerrainStudioOpen(true);
              }}
            >
              <Mountain className="h-4 w-4" /> Generate Procedural Map
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setEditingMap(null);
                setMapModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Create / Upload Map
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setGeneratorMode('scratch');
                setGeneratorDefaults({ title: `${activeWorld.name} Map` });
                setRenderSketchOpen(true);
              }}
            >
              <Sparkles className="h-4 w-4 text-[var(--ww-accent)]" /> AI Map
            </Button>
          </div>
        </Card>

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
            setTerrainStudioInitialRecipe(null);
            setTerrainStudioDefaults(opts);
            setTerrainStudioOpen(true);
          }}
        />

        <TerrainStudioModal
          open={terrainStudioOpen}
          worldId={activeWorld.id}
          activeMap={null}
          initialRecipe={terrainStudioInitialRecipe}
          defaultMapTitle={terrainStudioDefaults.title}
          defaultWidth={terrainStudioDefaults.width}
          defaultHeight={terrainStudioDefaults.height}
          defaultStyle={activeSettingPack.defaultTerrainStyle}
          defaultGeneratorKind={activeSettingPack.defaultMapGenerator}
          defaultNameProfileId={getDefaultProfileIdForPack(activeSettingPack.id)}
          onClose={() => setTerrainStudioOpen(false)}
          onCreateNewMap={async (mediaId, title, width, height, recipe, meta) => {
            const created = await handleCreateMap({
              worldId: activeWorld.id,
              title,
              parentMapId: meta?.parentMapId ?? null,
              baseMediaId: mediaId,
              width,
              height,
              ...(meta?.scaleValue ? { scaleValue: meta.scaleValue } : {}),
              ...(meta?.scaleUnits ? { scaleUnits: meta.scaleUnits } : {}),
            });
            await saveProceduralMapRecipe(created.id, recipe);
            if (meta?.vectorData) {
              await saveMapVectorData(created.id, meta.vectorData);
              setVectorData(meta.vectorData);
            }
            setActiveMapTerrainRecipe(recipe);
          }}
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
        {/* Left: Map switcher & nested breadcrumbs */}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1">
            <select
              aria-label="Select map"
              title="Switch active map"
              value={activeMap.id}
              onChange={(e) => selectMap(e.target.value)}
              className="max-w-[180px] bg-transparent text-xs font-semibold text-[var(--ww-text)] focus:outline-none sm:max-w-[240px]"
            >
              {hierarchyOptions.map(({ map, depth }) => (
                <option key={map.id} value={map.id}>
                  {'— '.repeat(depth)}
                  {map.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                setEditingMap(null);
                setMapModalOpen(true);
              }}
              title="New Map"
              aria-label="New Map"
              className="rounded p-0.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-accent)] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {breadcrumbs.length > 1 && (
            <nav aria-label="Map hierarchy" className="hidden items-center gap-1 text-xs sm:flex">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <React.Fragment key={crumb.id}>
                    {idx > 0 && <ChevronRight className="h-3 w-3 text-[var(--ww-text-muted)]" />}
                    {isLast ? (
                      <span className="font-medium text-[var(--ww-text)]">{crumb.title}</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => selectMap(crumb.id)}
                        className="text-[var(--ww-text-muted)] hover:text-[var(--ww-accent)] cursor-pointer"
                      >
                        {crumb.title}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </nav>
          )}
        </div>

        {/* Right: Era pill, Date filter pill, Layers popover, Map Settings, Zoom */}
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

          <div className="relative">
            <Button
              size="sm"
              variant={layersOpen ? 'primary' : 'secondary'}
              onClick={() => setLayersOpen((prev) => !prev)}
              title="Layers & Era Filter"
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
                          <button
                            type="button"
                            title="Delete Layer"
                            onClick={() => {
                              void deleteMapLayer(layer.id, activeBranch.id)
                                .then(() => {
                                  setLayers((prev) => prev.filter((l) => l.id !== layer.id));
                                  setPins((prev) => prev.filter((p) => p.layerId !== layer.id));
                                  setStrokes((prev) => prev.filter((s) => s.layerId !== layer.id));
                                })
                                .catch((err) => {
                                  window.alert(
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not delete this layer.',
                                  );
                                });
                            }}
                            className="rounded p-0.5 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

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
              </div>
            )}
          </div>

          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setTerrainStudioInitialRecipe(activeMapTerrainRecipe);
              setTerrainStudioDefaults({});
              setTerrainStudioOpen(true);
            }}
            title={
              activeMapTerrainRecipe
                ? 'Edit Procedural Map (reopens saved generator, seed & sliders)'
                : 'Open Offline Procedural Map Studio (Terrain, City Grid & Star Sector)'
            }
          >
            <Mountain className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span className="hidden md:inline">
              {activeMapTerrainRecipe
                ? getRecipeGeneratorKind(activeMapTerrainRecipe) === 'city'
                  ? 'Edit City'
                  : getRecipeGeneratorKind(activeMapTerrainRecipe) === 'sector'
                    ? 'Edit Sector'
                    : 'Edit Terrain'
                : 'Studio'}
            </span>
          </Button>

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

          {strokes.length > 0 && (
            <div className="relative">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConfirmClearCanvas((prev) => !prev)}
                title="Clear all drawings on this map"
              >
                <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
                <span className="hidden lg:inline">Clear</span>
              </Button>
              {confirmClearCanvas && (
                <div className="absolute right-0 top-full z-30 mt-2 w-60 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3 shadow-xl">
                  <p className="mb-2 text-xs font-medium text-[var(--ww-text)]">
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
              )}
            </div>
          )}

          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setEditingMap(activeMap);
              setMapModalOpen(true);
            }}
            title="Edit Map, switch base image, manage Library, or delete map"
            aria-label="Edit Map"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Edit Map</span>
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

      {/* Quick One-Tap Layer Peeling Strip */}
      <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto px-0.5 pb-0.5 [scrollbar-width:none]">
        {layers.map((layer) => {
          const isShown = layerOverrides[layer.id] ?? layer.visibleDefault;
          return (
            <button
              key={layer.id}
              type="button"
              onClick={() =>
                setLayerOverrides((prev) => ({
                  ...prev,
                  [layer.id]: !isShown,
                }))
              }
              title={isShown ? `Hide ${layer.name} layer` : `Show ${layer.name} layer`}
              className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                isShown
                  ? 'border-[var(--ww-accent)]/40 bg-[var(--ww-surface)] text-[var(--ww-text)] hover:border-[var(--ww-accent)]'
                  : 'border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-text-muted)] line-through opacity-70 hover:opacity-100'
              }`}
            >
              {isShown ? (
                <Eye className="h-3 w-3 text-[var(--ww-accent)]" />
              ) : (
                <EyeOff className="h-3 w-3" />
              )}
              <span>{layer.name}</span>
            </button>
          );
        })}
        <span className="mx-0.5 h-3.5 w-px shrink-0 bg-[var(--ww-border)]" />
        {vectorData && (
          <>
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
              title="Click the map to place a new vector settlement or landmark"
              className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
                placingVectorPlace
                  ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                  : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text)] hover:border-[var(--ww-accent)]/50'
              }`}
            >
              <Plus className="h-3 w-3" />
              <span>{placingVectorPlace ? 'Cancel Place' : 'Add Place'}</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setShowAllZoomTiers((prev) => !prev)}
          title={
            showAllZoomTiers
              ? 'Showing all zoom tiers — click to switch to Auto Zoom Tiers'
              : 'Auto-hiding detailed pins & labels when zoomed out — click to show all'
          }
          className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
            showAllZoomTiers
              ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
              : 'border-[var(--ww-border)] bg-[var(--ww-surface)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
          }`}
        >
          <span>{showAllZoomTiers ? 'All Tiers' : 'Auto Zoom'}</span>
        </button>
      </div>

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
        {selectedPin && (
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
        {vectorUndoToast && vectorUndoStack.length > 0 && (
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
                {(['all', 'fantasy', 'modern', 'scifi'] as const).map((cat) => (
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
                        : cat === 'modern'
                          ? 'Modern'
                          : 'Sci-Fi'}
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
                  <span className="h-4 w-px bg-[var(--ww-border)]" />
                  <div className="flex items-center gap-1">
                    {[0.15, 0.3, 0.45].map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => setFillOpacity(op)}
                        className={`rounded-lg px-1.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                          fillOpacity === op
                            ? 'bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                            : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {Math.round(op * 100)}%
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
                { id: 'select', label: 'Browse', icon: MousePointer2 },
                { id: 'pin', label: 'Pin', icon: MapPin },
                { id: 'stamp', label: 'Stamp', icon: Stamp },
                { id: 'label', label: 'Label', icon: Type },
                { id: 'freehand', label: 'Draw', icon: PenTool },
                { id: 'polyline', label: 'Route', icon: Route },
                { id: 'polygon', label: 'Region', icon: Hexagon },
                { id: 'ruler', label: 'Ruler', icon: Ruler },
                { id: 'eraser', label: 'Eraser', icon: Eraser },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTool(id)}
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

            {canUndo && (
              <>
                <span className="mx-0.5 h-5 w-px bg-[var(--ww-border)]" />
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  title={
                    isDraftingPoints
                      ? 'Undo Last Point (Ctrl + Z)'
                      : undoHistory[undoHistory.length - 1]?.kind === 'pin'
                        ? 'Undo Last Pin (Ctrl + Z)'
                        : 'Undo Last Shape (Ctrl + Z)'
                  }
                  className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-medium text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </button>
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
          setTerrainStudioInitialRecipe(null);
          setTerrainStudioDefaults(opts);
          setTerrainStudioOpen(true);
        }}
      />

      <TerrainStudioModal
        open={terrainStudioOpen}
        worldId={activeWorld.id}
        activeMap={activeMap}
        initialRecipe={terrainStudioInitialRecipe}
        defaultMapTitle={terrainStudioDefaults.title}
        defaultWidth={terrainStudioDefaults.width}
        defaultHeight={terrainStudioDefaults.height}
        defaultStyle={activeSettingPack.defaultTerrainStyle}
        defaultGeneratorKind={activeSettingPack.defaultMapGenerator}
        defaultNameProfileId={getDefaultProfileIdForPack(activeSettingPack.id)}
        onClose={() => setTerrainStudioOpen(false)}
        onCreateNewMap={async (mediaId, title, width, height, recipe, meta) => {
          const parentId = meta?.parentMapId ?? activeMap.parentMapId;
          const created = await handleCreateMap({
            worldId: activeWorld.id,
            title,
            parentMapId: parentId,
            baseMediaId: mediaId,
            width,
            height,
            scaleValue: meta?.scaleValue ?? activeMap.scaleValue,
            scaleUnits: meta?.scaleUnits ?? activeMap.scaleUnits,
          });
          await saveProceduralMapRecipe(created.id, recipe);
          if (meta?.vectorData) {
            await saveMapVectorData(created.id, meta.vectorData);
            setVectorData(meta.vectorData);
          }
          setActiveMapTerrainRecipe(recipe);

          // Auto-create a linked pin on the parent map at the center of the cropped regionBounds
          if (parentId === activeMap.id && meta?.regionBounds && activeBranch) {
            const pinLayer =
              layers.find((l) => l.name.toLowerCase() === 'pins') ?? layers[0];
            if (pinLayer) {
              const b = meta.regionBounds;
              const xNorm = Math.max(0, Math.min(1, (b.x0 + b.x1) * 0.5));
              const yNorm = Math.max(0, Math.min(1, (b.y0 + b.y1) * 0.5));
              await createMapPin({
                mapId: activeMap.id,
                layerId: pinLayer.id,
                branchId: activeBranch.id,
                xNorm,
                yNorm,
                icon: 'pin',
                label: title,
                linkedChildMapId: created.id,
              });
            }
          }
        }}
        onApplyAsBaseImage={async (mediaId, width, height, recipe, nextVectorData) => {
          await handleUpdateMap(activeMap.id, { baseMediaId: mediaId, width, height });
          await saveProceduralMapRecipe(activeMap.id, recipe);
          if (nextVectorData !== undefined) {
            if (nextVectorData) {
              await saveMapVectorData(activeMap.id, nextVectorData);
              setVectorData(nextVectorData);
            } else {
              await deleteMapVectorData(activeMap.id);
              setVectorData(null);
              setSelectedVectorTarget(null);
            }
          }
          setActiveMapTerrainRecipe(recipe);
        }}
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
        onApplyAsBaseImage={async (mediaId) => {
          await handleUpdateMap(activeMap.id, { baseMediaId: mediaId });
        }}
      />
    </div>
  );
}
