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
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getMediaAsset, listEntities, type EntityRecord } from '../entities';
import { useWorld } from '../worlds';
import { Badge, Button, Card } from '../../shared';
import { AtlasCanvas, type AtlasCanvasHandle } from './AtlasCanvas';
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
  loadMapTerrainRecipe,
  saveMapTerrainRecipe,
  type TerrainRecipe,
} from './proceduralTerrain';
import { RenderSketchModal } from './RenderSketchModal';
import type { MapGenerationMode } from './sketchRender';
import { TerrainStudioModal } from './TerrainStudioModal';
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
  const { activeWorld, activeBranch, createWorld } = useWorld();

  const canvasRef = useRef<AtlasCanvasHandle | null>(null);

  const [maps, setMaps] = useState<MapRecord[]>([]);
  const [activeMapId, setActiveMapId] = useState<string | null>(null);
  const [layers, setLayers] = useState<MapLayerRecord[]>([]);
  const [pins, setPins] = useState<MapPinRecord[]>([]);
  const [strokes, setStrokes] = useState<MapStrokeRecord[]>([]);
  const [eras, setEras] = useState<AtlasEraRecord[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [baseMediaOpfsPath, setBaseMediaOpfsPath] = useState<string | null>(null);

  const [tool, setTool] = useState<AtlasTool>('select');
  const [regionMode, setRegionMode] = useState<'corners' | 'freeform'>('corners');
  const [penOnly, setPenOnly] = useState(false);
  const [strokeColor, setStrokeColor] = useState<string>(CARTOGRAPHY_COLORS[0]);
  const [strokeWidth, setStrokeWidth] = useState<number>(3);
  const [fillOpacity, setFillOpacity] = useState<number>(0.2);

  const [layerOverrides, setLayerOverrides] = useState<Record<string, boolean>>({});
  const [activeEraId, setActiveEraId] = useState<string | null>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [newLayerName, setNewLayerName] = useState('');
  const [newLayerKind, setNewLayerKind] = useState<MapLayerKind>('annotations');

  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>(null);
  const [strokeLabelDraft, setStrokeLabelDraft] = useState('');
  const [draftVertexCount, setDraftVertexCount] = useState(0);
  const [undoHistory, setUndoHistory] = useState<Array<{ kind: 'stroke' | 'pin'; id: string }>>([]);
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
  const [activeMapTerrainRecipe, setActiveMapTerrainRecipe] = useState<TerrainRecipe | null>(null);
  const [terrainStudioInitialRecipe, setTerrainStudioInitialRecipe] =
    useState<TerrainRecipe | null>(null);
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
      loadMapTerrainRecipe(activeMap.id),
    ]).then(([mapLayers, mapPins, mapStrokes, media, savedRecipe]) => {
      if (cancelled) return;
      setLayers(mapLayers);
      setPins(mapPins);
      setStrokes(mapStrokes);
      setBaseMediaOpfsPath(media?.opfsPath ?? null);
      setActiveMapTerrainRecipe(savedRecipe);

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
    },
    [activeBranch?.id, selectedStrokeId],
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
    if (last.kind === 'pin') {
      await deleteMapPin(last.id, activeBranch?.id);
      setPins((prev) => prev.filter((p) => p.id !== last.id));
      if (selectedPinId === last.id) setSelectedPinId(null);
      return;
    }
    await deleteMapStroke(last.id, activeBranch?.id);
    setStrokes((prev) => prev.filter((s) => s.id !== last.id));
    if (selectedStrokeId === last.id) setSelectedStrokeId(null);
  }, [isDraftingPoints, undoHistory, activeBranch?.id, selectedPinId, selectedStrokeId]);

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

  const handleSavePin = async (pinId: string, patch: UpdateMapPinInput) => {
    const updated = await updateMapPin(pinId, patch, activeBranch?.id);
    if (updated) {
      setPins((prev) => prev.map((p) => (p.id === pinId ? updated : p)));
      if (selectedPinId === pinId && updated.id !== pinId) {
        setSelectedPinId(updated.id);
      }
    }
  };

  const handleDeletePin = async (pinId: string) => {
    await deleteMapPin(pinId, activeBranch?.id);
    setPins((prev) => prev.filter((p) => p.id !== pinId));
    setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'pin' && u.id === pinId)));
    if (selectedPinId === pinId) setSelectedPinId(null);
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

  const handleSaveStrokeLabel = async () => {
    if (!selectedStroke) return;
    const trimmed = strokeLabelDraft.trim();
    if (trimmed === selectedStroke.label) return;
    const prevId = selectedStroke.id;
    const updated = await updateMapStroke(
      prevId,
      { label: trimmed },
      activeBranch?.id,
    );
    if (updated) {
      setStrokes((prev) => prev.map((s) => (s.id === prevId ? updated : s)));
      if (selectedStrokeId === prevId && updated.id !== prevId) {
        setSelectedStrokeId(updated.id);
      }
    }
  };

  const handleDeleteSelectedStroke = async () => {
    if (!selectedStroke) return;
    const id = selectedStroke.id;
    await deleteMapStroke(id, activeBranch?.id);
    setStrokes((prev) => prev.filter((s) => s.id !== id));
    setUndoHistory((prev) => prev.filter((u) => !(u.kind === 'stroke' && u.id === id)));
    setSelectedStrokeId(null);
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
    await deleteMap(mapId);
    const remaining = await listMaps(activeWorld?.id ?? '');
    setMaps(remaining);
    if (activeMapId === mapId) {
      const nextMap = remaining[0] ?? null;
      if (nextMap) {
        selectMap(nextMap.id);
      } else {
        setActiveMapId(null);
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
          onClose={() => setTerrainStudioOpen(false)}
          onCreateNewMap={async (mediaId, title, width, height, recipe) => {
            const created = await handleCreateMap({
              worldId: activeWorld.id,
              title,
              parentMapId: null,
              baseMediaId: mediaId,
              width,
              height,
            });
            await saveMapTerrainRecipe(created.id, recipe);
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
                ? 'Edit Procedural Terrain (reopens saved seed, sliders & sculpt)'
                : 'Open Offline Procedural Terrain Studio'
            }
          >
            <Mountain className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span className="hidden md:inline">
              {activeMapTerrainRecipe ? 'Edit Terrain' : 'Terrain'}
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
            title="Map Settings"
          >
            <Settings2 className="h-3.5 w-3.5" />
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

      {/* Interactive Cartographic Canvas */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AtlasCanvas
          ref={canvasRef}
          map={activeMap}
          baseMediaOpfsPath={baseMediaOpfsPath}
          pins={visiblePins}
          strokes={visibleStrokes}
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

        {/* Bottom Floating Dock & Contextual Strip */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3">
          {/* Selected Stroke Pill */}
          {selectedStroke && tool === 'select' && (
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
        onClose={() => setTerrainStudioOpen(false)}
        onCreateNewMap={async (mediaId, title, width, height, recipe) => {
          const created = await handleCreateMap({
            worldId: activeWorld.id,
            title,
            parentMapId: activeMap.parentMapId,
            baseMediaId: mediaId,
            width,
            height,
            scaleValue: activeMap.scaleValue,
            scaleUnits: activeMap.scaleUnits,
          });
          await saveMapTerrainRecipe(created.id, recipe);
          setActiveMapTerrainRecipe(recipe);
        }}
        onApplyAsBaseImage={async (mediaId, width, height, recipe) => {
          await handleUpdateMap(activeMap.id, { baseMediaId: mediaId, width, height });
          await saveMapTerrainRecipe(activeMap.id, recipe);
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
