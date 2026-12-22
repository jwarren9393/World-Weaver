import {
  buildInPlaceholders,
  dbClient,
  getBranchLineage,
  getBranchLineageByBranchId,
  resolveBranchedRows,
  type BatchStatement,
  type SqlRow,
  type SqlValue,
} from '../../core/db';
import { mediaStore } from '../../core/media';
import {
  countMediaAssetReferences,
  countMediaAssetsByOpfsPath,
  deleteMediaAssetRecord,
  getMediaAsset,
} from '../entities';
import { clampNorm, parseStrokePoints, serializeStrokePoints } from './geometry';
import {
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  type AtlasEraRecord,
  type AtlasSearchHit,
  type CreateMapInput,
  type CreateMapLayerInput,
  type CreateMapPinInput,
  type CreateMapStrokeInput,
  type MapLayerKind,
  type MapLayerRecord,
  type MapPinRecord,
  type MapRecord,
  type MapStrokeRecord,
  type StrokeTool,
  type UpdateMapInput,
  type UpdateMapLayerInput,
  type UpdateMapPinInput,
  type UpdateMapStrokeInput,
} from './types';

function mapMapRow(row: SqlRow): MapRecord {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    parentMapId: typeof row['parent_map_id'] === 'string' ? row['parent_map_id'] : null,
    title: String(row['title'] ?? ''),
    baseMediaId: typeof row['base_media_id'] === 'string' ? row['base_media_id'] : null,
    width: Number(row['width'] ?? DEFAULT_MAP_WIDTH),
    height: Number(row['height'] ?? DEFAULT_MAP_HEIGHT),
    scaleUnits: String(row['scale_units'] ?? 'mi'),
    scaleValue: Number(row['scale_value'] ?? 1),
  };
}

function mapLayerRow(row: SqlRow): MapLayerRecord {
  return {
    id: String(row['id'] ?? ''),
    mapId: String(row['map_id'] ?? ''),
    name: String(row['name'] ?? ''),
    kind: (row['kind'] as MapLayerKind) ?? 'pins',
    visibleDefault: Number(row['visible_default'] ?? 1) === 1,
    eraFilterId: typeof row['era_filter_id'] === 'string' ? row['era_filter_id'] : null,
  };
}

function mapPinRow(row: SqlRow): MapPinRecord {
  return {
    id: String(row['id'] ?? ''),
    mapId: String(row['map_id'] ?? ''),
    layerId: String(row['layer_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesPinId: typeof row['overrides_pin_id'] === 'string' ? row['overrides_pin_id'] : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    entityId: typeof row['entity_id'] === 'string' ? row['entity_id'] : null,
    linkedChildMapId:
      typeof row['linked_child_map_id'] === 'string' ? row['linked_child_map_id'] : null,
    xNorm: clampNorm(Number(row['x_norm'] ?? 0.5)),
    yNorm: clampNorm(Number(row['y_norm'] ?? 0.5)),
    icon: String(row['icon'] ?? 'pin'),
    label: String(row['label'] ?? ''),
    validFromOrder: typeof row['valid_from_order'] === 'number' ? row['valid_from_order'] : null,
    validToOrder: typeof row['valid_to_order'] === 'number' ? row['valid_to_order'] : null,
  };
}

function mapStrokeRow(row: SqlRow): MapStrokeRecord {
  return {
    id: String(row['id'] ?? ''),
    mapId: String(row['map_id'] ?? ''),
    layerId: String(row['layer_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesStrokeId:
      typeof row['overrides_stroke_id'] === 'string' ? row['overrides_stroke_id'] : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    tool: (row['tool'] as StrokeTool) ?? 'freehand',
    color: String(row['color'] ?? '#8c6239'),
    strokeWidth: Number(row['stroke_width'] ?? 2),
    fillOpacity: Number(row['fill_opacity'] ?? 0),
    points: parseStrokePoints(row['points_json']),
    label: String(row['label'] ?? ''),
    validFromOrder: typeof row['valid_from_order'] === 'number' ? row['valid_from_order'] : null,
    validToOrder: typeof row['valid_to_order'] === 'number' ? row['valid_to_order'] : null,
  };
}

interface InternalAtlasEraRow extends AtlasEraRecord {
  overridesEraId: string | null;
  isDeleted: boolean;
}

function mapEraRow(row: SqlRow): InternalAtlasEraRow {
  return {
    id: String(row['id'] ?? ''),
    worldId: String(row['world_id'] ?? ''),
    branchId: String(row['branch_id'] ?? ''),
    overridesEraId: typeof row['overrides_era_id'] === 'string' ? row['overrides_era_id'] : null,
    isDeleted: Number(row['is_deleted'] ?? 0) === 1,
    name: String(row['name'] ?? ''),
    startOrder: Number(row['start_order'] ?? 0),
    endOrder: typeof row['end_order'] === 'number' ? row['end_order'] : null,
    color: String(row['color'] ?? '#8c6239'),
  };
}

// --- Maps ---

export async function listMaps(worldId: string): Promise<MapRecord[]> {
  const rows = await dbClient.query(
    'SELECT * FROM maps WHERE world_id = ? ORDER BY title COLLATE NOCASE ASC',
    [worldId],
  );
  return rows.map(mapMapRow);
}

export async function getMap(mapId: string): Promise<MapRecord | null> {
  const rows = await dbClient.query('SELECT * FROM maps WHERE id = ? LIMIT 1', [mapId]);
  return rows[0] ? mapMapRow(rows[0]) : null;
}

export async function createMap(input: CreateMapInput): Promise<MapRecord> {
  const id = crypto.randomUUID();
  const title = input.title.trim() || 'Untitled Map';
  const width =
    typeof input.width === 'number' && input.width > 0 ? Math.round(input.width) : DEFAULT_MAP_WIDTH;
  const height =
    typeof input.height === 'number' && input.height > 0
      ? Math.round(input.height)
      : DEFAULT_MAP_HEIGHT;
  const scaleUnits = input.scaleUnits?.trim() || 'mi';
  const scaleValue =
    typeof input.scaleValue === 'number' && input.scaleValue > 0 ? input.scaleValue : 100;

  const defaultLayers: ReadonlyArray<{ name: string; kind: MapLayerKind }> = [
    { name: 'Pins', kind: 'pins' },
    { name: 'Borders', kind: 'borders' },
    { name: 'Routes', kind: 'routes' },
    { name: 'Annotations', kind: 'annotations' },
  ];

  const statements: BatchStatement[] = [
    {
      sql: `INSERT INTO maps
            (id, world_id, parent_map_id, title, base_media_id, width, height, scale_units, scale_value)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      bind: [
        id,
        input.worldId,
        input.parentMapId ?? null,
        title,
        input.baseMediaId ?? null,
        width,
        height,
        scaleUnits,
        scaleValue,
      ],
    },
    ...defaultLayers.map((layer) => ({
      sql: `INSERT INTO map_layers
            (id, map_id, name, kind, visible_default, era_filter_id)
            VALUES (?, ?, ?, ?, 1, NULL)`,
      bind: [crypto.randomUUID(), id, layer.name, layer.kind] as SqlValue[],
    })),
  ];

  await dbClient.batch(statements);

  return {
    id,
    worldId: input.worldId,
    parentMapId: input.parentMapId ?? null,
    title,
    baseMediaId: input.baseMediaId ?? null,
    width,
    height,
    scaleUnits,
    scaleValue,
  };
}

export async function updateMap(
  mapId: string,
  patch: UpdateMapInput,
): Promise<MapRecord | null> {
  const existing = await getMap(mapId);
  if (!existing) return null;

  const nextTitle = patch.title !== undefined ? patch.title.trim() || existing.title : existing.title;
  const nextParentMapId =
    patch.parentMapId !== undefined ? patch.parentMapId : existing.parentMapId;
  const nextBaseMediaId =
    patch.baseMediaId !== undefined ? patch.baseMediaId : existing.baseMediaId;
  const nextWidth =
    patch.width !== undefined && patch.width > 0 ? Math.round(patch.width) : existing.width;
  const nextHeight =
    patch.height !== undefined && patch.height > 0 ? Math.round(patch.height) : existing.height;
  const nextScaleUnits =
    patch.scaleUnits !== undefined ? patch.scaleUnits.trim() || existing.scaleUnits : existing.scaleUnits;
  const nextScaleValue =
    patch.scaleValue !== undefined && patch.scaleValue > 0 ? patch.scaleValue : existing.scaleValue;

  await dbClient.exec(
    `UPDATE maps
     SET parent_map_id = ?, title = ?, base_media_id = ?, width = ?, height = ?, scale_units = ?, scale_value = ?
     WHERE id = ?`,
    [
      nextParentMapId,
      nextTitle,
      nextBaseMediaId,
      nextWidth,
      nextHeight,
      nextScaleUnits,
      nextScaleValue,
      mapId,
    ],
  );

  return {
    ...existing,
    parentMapId: nextParentMapId,
    title: nextTitle,
    baseMediaId: nextBaseMediaId,
    width: nextWidth,
    height: nextHeight,
    scaleUnits: nextScaleUnits,
    scaleValue: nextScaleValue,
  };
}

export async function deleteMap(mapId: string): Promise<void> {
  const mapRows = await dbClient.query(
    'SELECT base_media_id FROM maps WHERE id = ? LIMIT 1',
    [mapId],
  );
  const baseMediaId =
    typeof mapRows[0]?.['base_media_id'] === 'string' ? mapRows[0]['base_media_id'] : null;

  await dbClient.batch([
    { sql: 'DELETE FROM maps WHERE id = ?', bind: [mapId] },
    { sql: 'DELETE FROM app_kv WHERE key = ?', bind: [`map_terrain_recipe:${mapId}`] },
    { sql: 'DELETE FROM app_kv WHERE key = ?', bind: [`map_overlay_meta:${mapId}`] },
    { sql: 'DELETE FROM app_kv WHERE key = ?', bind: [`map_vector_data:${mapId}`] },
  ]);

  if (!baseMediaId) return;

  const asset = await getMediaAsset(baseMediaId);
  if (!asset) return;

  const refs = await countMediaAssetReferences(baseMediaId);
  if (refs.total > 0) return;

  await deleteMediaAssetRecord(baseMediaId);
  if ((await countMediaAssetsByOpfsPath(asset.opfsPath)) === 0) {
    try {
      await mediaStore.delete(asset.opfsPath);
    } catch {
      // ignore OPFS cleanup errors in non-browser/test environments
    }
  }

  if (asset.thumbMediaId) {
    const thumb = await getMediaAsset(asset.thumbMediaId);
    if (thumb) {
      const thumbRefs = await countMediaAssetReferences(thumb.id);
      if (thumbRefs.total === 0) {
        await deleteMediaAssetRecord(thumb.id);
        if ((await countMediaAssetsByOpfsPath(thumb.opfsPath)) === 0) {
          try {
            await mediaStore.delete(thumb.opfsPath);
          } catch {
            // ignore OPFS cleanup errors in non-browser/test environments
          }
        }
      }
    }
  }
}

// --- Layers ---

export async function listMapLayers(mapId: string): Promise<MapLayerRecord[]> {
  const rows = await dbClient.query('SELECT * FROM map_layers WHERE map_id = ? ORDER BY rowid ASC', [
    mapId,
  ]);
  return rows.map(mapLayerRow);
}

export async function createMapLayer(input: CreateMapLayerInput): Promise<MapLayerRecord> {
  const id = crypto.randomUUID();
  const name = input.name.trim() || 'Layer';
  const visibleDefault = input.visibleDefault ?? true;
  const eraFilterId = input.eraFilterId ?? null;

  await dbClient.exec(
    `INSERT INTO map_layers (id, map_id, name, kind, visible_default, era_filter_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, input.mapId, name, input.kind, visibleDefault ? 1 : 0, eraFilterId],
  );

  return {
    id,
    mapId: input.mapId,
    name,
    kind: input.kind,
    visibleDefault,
    eraFilterId,
  };
}

export async function updateMapLayer(
  layerId: string,
  patch: UpdateMapLayerInput,
): Promise<MapLayerRecord | null> {
  const rows = await dbClient.query('SELECT * FROM map_layers WHERE id = ? LIMIT 1', [layerId]);
  const existing = rows[0] ? mapLayerRow(rows[0]) : null;
  if (!existing) return null;

  const nextName = patch.name !== undefined ? patch.name.trim() || existing.name : existing.name;
  const nextKind = patch.kind ?? existing.kind;
  const nextVisible = patch.visibleDefault ?? existing.visibleDefault;
  const nextEraFilterId =
    patch.eraFilterId !== undefined ? patch.eraFilterId : existing.eraFilterId;

  await dbClient.exec(
    `UPDATE map_layers
     SET name = ?, kind = ?, visible_default = ?, era_filter_id = ?
     WHERE id = ?`,
    [nextName, nextKind, nextVisible ? 1 : 0, nextEraFilterId, layerId],
  );

  return {
    ...existing,
    name: nextName,
    kind: nextKind,
    visibleDefault: nextVisible,
    eraFilterId: nextEraFilterId,
  };
}

export async function deleteMapLayer(layerId: string, activeBranchId?: string): Promise<void> {
  if (activeBranchId) {
    const [otherPins, otherStrokes] = await Promise.all([
      dbClient.query(
        'SELECT 1 FROM map_pins WHERE layer_id = ? AND branch_id != ? AND is_deleted = 0 LIMIT 1',
        [layerId, activeBranchId],
      ),
      dbClient.query(
        'SELECT 1 FROM map_strokes WHERE layer_id = ? AND branch_id != ? AND is_deleted = 0 LIMIT 1',
        [layerId, activeBranchId],
      ),
    ]);
    if (otherPins.length > 0 || otherStrokes.length > 0) {
      throw new Error(
        'Cannot delete this layer from a forked branch because another timeline branch still has pins or strokes on it. Hide the layer instead.',
      );
    }
  }
  await dbClient.exec('DELETE FROM map_layers WHERE id = ?', [layerId]);
}

// --- Pins ---

export async function listMapPins(mapId: string, branchId: string): Promise<MapPinRecord[]> {
  const lineage = await getBranchLineageByBranchId(branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM map_pins WHERE map_id = ? AND branch_id IN (${placeholders}) ORDER BY rowid ASC`,
    [mapId, ...branchIds],
  );
  return resolveBranchedRows(rows.map(mapPinRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesPinId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  });
}

export async function listPinCountsByMapForWorld(
  worldId: string,
  branchId: string,
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const lineage = await getBranchLineageByBranchId(branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return counts;
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT p.* FROM map_pins p
     INNER JOIN maps m ON m.id = p.map_id
     WHERE m.world_id = ? AND p.branch_id IN (${placeholders})
     ORDER BY p.rowid ASC`,
    [worldId, ...branchIds],
  );

  const grouped = new Map<string, MapPinRecord[]>();
  for (const row of rows) {
    const pin = mapPinRow(row);
    const list = grouped.get(pin.mapId) ?? [];
    list.push(pin);
    grouped.set(pin.mapId, list);
  }

  for (const [mapId, mapRows] of grouped.entries()) {
    const resolved = resolveBranchedRows(mapRows, lineage, {
      getId: (r) => r.id,
      getBranchId: (r) => r.branchId,
      getOverridesId: (r) => r.overridesPinId,
      isDeleted: (r) => r.isDeleted,
      getOrderValue: (r) => r.validFromOrder,
    });
    counts.set(mapId, resolved.length);
  }

  return counts;
}

export async function createMapPin(input: CreateMapPinInput): Promise<MapPinRecord> {
  const id = crypto.randomUUID();
  const xNorm = clampNorm(input.xNorm);
  const yNorm = clampNorm(input.yNorm);
  const icon = input.icon?.trim() || 'pin';
  const label = input.label?.trim() ?? '';

  await dbClient.exec(
    `INSERT INTO map_pins
     (id, map_id, layer_id, branch_id, overrides_pin_id, is_deleted, entity_id, linked_child_map_id, x_norm, y_norm, icon, label, valid_from_order, valid_to_order)
     VALUES (?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.mapId,
      input.layerId,
      input.branchId,
      input.entityId ?? null,
      input.linkedChildMapId ?? null,
      xNorm,
      yNorm,
      icon,
      label,
      input.validFromOrder ?? null,
      input.validToOrder ?? null,
    ],
  );

  return {
    id,
    mapId: input.mapId,
    layerId: input.layerId,
    branchId: input.branchId,
    overridesPinId: null,
    isDeleted: false,
    entityId: input.entityId ?? null,
    linkedChildMapId: input.linkedChildMapId ?? null,
    xNorm,
    yNorm,
    icon,
    label,
    validFromOrder: input.validFromOrder ?? null,
    validToOrder: input.validToOrder ?? null,
  };
}

export async function updateMapPin(
  pinId: string,
  patch: UpdateMapPinInput,
  activeBranchId?: string,
): Promise<MapPinRecord | null> {
  const rows = await dbClient.query('SELECT * FROM map_pins WHERE id = ? LIMIT 1', [pinId]);
  const existing = rows[0] ? mapPinRow(rows[0]) : null;
  if (!existing) return null;

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesPinId ?? existing.id;
  let existingOverride: MapPinRecord | null = null;
  if (isCow && activeBranchId) {
    const overrideRows = await dbClient.query(
      'SELECT * FROM map_pins WHERE branch_id = ? AND overrides_pin_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    existingOverride = overrideRows[0] ? mapPinRow(overrideRows[0]) : null;
  }

  const base = existingOverride ?? existing;
  const nextLayerId = patch.layerId ?? base.layerId;
  const nextEntityId = patch.entityId !== undefined ? patch.entityId : base.entityId;
  const nextChildMapId =
    patch.linkedChildMapId !== undefined ? patch.linkedChildMapId : base.linkedChildMapId;
  const nextX = patch.xNorm !== undefined ? clampNorm(patch.xNorm) : base.xNorm;
  const nextY = patch.yNorm !== undefined ? clampNorm(patch.yNorm) : base.yNorm;
  const nextIcon = patch.icon !== undefined ? patch.icon.trim() || base.icon : base.icon;
  const nextLabel = patch.label !== undefined ? patch.label : base.label;
  const nextFrom =
    patch.validFromOrder !== undefined ? patch.validFromOrder : base.validFromOrder;
  const nextTo = patch.validToOrder !== undefined ? patch.validToOrder : base.validToOrder;

  if (isCow && activeBranchId) {
    if (existingOverride) {
      await dbClient.exec(
        `UPDATE map_pins
         SET is_deleted = 0, layer_id = ?, entity_id = ?, linked_child_map_id = ?, x_norm = ?, y_norm = ?, icon = ?, label = ?, valid_from_order = ?, valid_to_order = ?
         WHERE id = ?`,
        [
          nextLayerId,
          nextEntityId,
          nextChildMapId,
          nextX,
          nextY,
          nextIcon,
          nextLabel,
          nextFrom,
          nextTo,
          existingOverride.id,
        ],
      );
      return {
        ...existingOverride,
        isDeleted: false,
        layerId: nextLayerId,
        entityId: nextEntityId,
        linkedChildMapId: nextChildMapId,
        xNorm: nextX,
        yNorm: nextY,
        icon: nextIcon,
        label: nextLabel,
        validFromOrder: nextFrom,
        validToOrder: nextTo,
      };
    }

    const overrideId = crypto.randomUUID();
    await dbClient.exec(
      `INSERT INTO map_pins
       (id, map_id, layer_id, branch_id, overrides_pin_id, is_deleted, entity_id, linked_child_map_id, x_norm, y_norm, icon, label, valid_from_order, valid_to_order)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        overrideId,
        existing.mapId,
        nextLayerId,
        activeBranchId,
        rootId,
        nextEntityId,
        nextChildMapId,
        nextX,
        nextY,
        nextIcon,
        nextLabel,
        nextFrom,
        nextTo,
      ],
    );
    return {
      id: overrideId,
      mapId: existing.mapId,
      layerId: nextLayerId,
      branchId: activeBranchId,
      overridesPinId: rootId,
      isDeleted: false,
      entityId: nextEntityId,
      linkedChildMapId: nextChildMapId,
      xNorm: nextX,
      yNorm: nextY,
      icon: nextIcon,
      label: nextLabel,
      validFromOrder: nextFrom,
      validToOrder: nextTo,
    };
  }

  await dbClient.exec(
    `UPDATE map_pins
     SET layer_id = ?, entity_id = ?, linked_child_map_id = ?, x_norm = ?, y_norm = ?, icon = ?, label = ?, valid_from_order = ?, valid_to_order = ?
     WHERE id = ?`,
    [
      nextLayerId,
      nextEntityId,
      nextChildMapId,
      nextX,
      nextY,
      nextIcon,
      nextLabel,
      nextFrom,
      nextTo,
      pinId,
    ],
  );

  return {
    ...existing,
    layerId: nextLayerId,
    entityId: nextEntityId,
    linkedChildMapId: nextChildMapId,
    xNorm: nextX,
    yNorm: nextY,
    icon: nextIcon,
    label: nextLabel,
    validFromOrder: nextFrom,
    validToOrder: nextTo,
  };
}

export async function deleteMapPin(pinId: string, activeBranchId?: string): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM map_pins WHERE id = ? LIMIT 1', [pinId]);
  const existing = rows[0] ? mapPinRow(rows[0]) : null;
  if (!existing) return;

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesPinId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM map_pins WHERE branch_id = ? AND overrides_pin_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE map_pins SET is_deleted = 1 WHERE id = ?', [existingOverrideId]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO map_pins
       (id, map_id, layer_id, branch_id, overrides_pin_id, is_deleted, entity_id, linked_child_map_id, x_norm, y_norm, icon, label, valid_from_order, valid_to_order)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.mapId,
        existing.layerId,
        activeBranchId,
        rootId,
        existing.entityId,
        existing.linkedChildMapId,
        existing.xNorm,
        existing.yNorm,
        existing.icon,
        existing.label,
        existing.validFromOrder,
        existing.validToOrder,
      ],
    );
    return;
  }

  if (existing.overridesPinId !== null) {
    await dbClient.exec('UPDATE map_pins SET is_deleted = 1 WHERE id = ?', [pinId]);
    return;
  }

  await dbClient.exec('DELETE FROM map_pins WHERE id = ?', [pinId]);
}

// --- Strokes ---

export async function listMapStrokes(mapId: string, branchId: string): Promise<MapStrokeRecord[]> {
  const lineage = await getBranchLineageByBranchId(branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM map_strokes WHERE map_id = ? AND branch_id IN (${placeholders}) ORDER BY rowid ASC`,
    [mapId, ...branchIds],
  );
  return resolveBranchedRows(rows.map(mapStrokeRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesStrokeId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  });
}

export async function createMapStroke(input: CreateMapStrokeInput): Promise<MapStrokeRecord> {
  const id = crypto.randomUUID();
  const color = input.color?.trim() || '#8c6239';
  const strokeWidth =
    typeof input.strokeWidth === 'number' && input.strokeWidth > 0 ? input.strokeWidth : 2.5;
  const fillOpacity =
    typeof input.fillOpacity === 'number'
      ? Math.min(1, Math.max(0, input.fillOpacity))
      : input.tool === 'polygon'
        ? 0.2
        : 0;
  const label = input.label?.trim() ?? '';
  const pointsJson = serializeStrokePoints(input.points);

  await dbClient.exec(
    `INSERT INTO map_strokes
     (id, map_id, layer_id, branch_id, overrides_stroke_id, is_deleted, tool, color, stroke_width, fill_opacity, points_json, label, valid_from_order, valid_to_order)
     VALUES (?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.mapId,
      input.layerId,
      input.branchId,
      input.tool,
      color,
      strokeWidth,
      fillOpacity,
      pointsJson,
      label,
      input.validFromOrder ?? null,
      input.validToOrder ?? null,
    ],
  );

  return {
    id,
    mapId: input.mapId,
    layerId: input.layerId,
    branchId: input.branchId,
    overridesStrokeId: null,
    isDeleted: false,
    tool: input.tool,
    color,
    strokeWidth,
    fillOpacity,
    points: parseStrokePoints(pointsJson),
    label,
    validFromOrder: input.validFromOrder ?? null,
    validToOrder: input.validToOrder ?? null,
  };
}

export async function updateMapStroke(
  strokeId: string,
  patch: UpdateMapStrokeInput,
  activeBranchId?: string,
): Promise<MapStrokeRecord | null> {
  const rows = await dbClient.query('SELECT * FROM map_strokes WHERE id = ? LIMIT 1', [strokeId]);
  const existing = rows[0] ? mapStrokeRow(rows[0]) : null;
  if (!existing) return null;

  const isCow = Boolean(activeBranchId && existing.branchId !== activeBranchId);
  const rootId = existing.overridesStrokeId ?? existing.id;
  let existingOverride: MapStrokeRecord | null = null;
  if (isCow && activeBranchId) {
    const overrideRows = await dbClient.query(
      'SELECT * FROM map_strokes WHERE branch_id = ? AND overrides_stroke_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    existingOverride = overrideRows[0] ? mapStrokeRow(overrideRows[0]) : null;
  }

  const base = existingOverride ?? existing;
  const nextLayerId = patch.layerId ?? base.layerId;
  const nextColor = patch.color !== undefined ? patch.color.trim() || base.color : base.color;
  const nextWidth =
    patch.strokeWidth !== undefined && patch.strokeWidth > 0
      ? patch.strokeWidth
      : base.strokeWidth;
  const nextFill =
    patch.fillOpacity !== undefined
      ? Math.min(1, Math.max(0, patch.fillOpacity))
      : base.fillOpacity;
  const nextPointsJson =
    patch.points !== undefined
      ? serializeStrokePoints(patch.points)
      : serializeStrokePoints(base.points);
  const nextLabel = patch.label !== undefined ? patch.label : base.label;
  const nextFrom =
    patch.validFromOrder !== undefined ? patch.validFromOrder : base.validFromOrder;
  const nextTo = patch.validToOrder !== undefined ? patch.validToOrder : base.validToOrder;

  if (isCow && activeBranchId) {
    if (existingOverride) {
      await dbClient.exec(
        `UPDATE map_strokes
         SET is_deleted = 0, layer_id = ?, color = ?, stroke_width = ?, fill_opacity = ?, points_json = ?, label = ?, valid_from_order = ?, valid_to_order = ?
         WHERE id = ?`,
        [
          nextLayerId,
          nextColor,
          nextWidth,
          nextFill,
          nextPointsJson,
          nextLabel,
          nextFrom,
          nextTo,
          existingOverride.id,
        ],
      );
      return {
        ...existingOverride,
        isDeleted: false,
        layerId: nextLayerId,
        color: nextColor,
        strokeWidth: nextWidth,
        fillOpacity: nextFill,
        points: parseStrokePoints(nextPointsJson),
        label: nextLabel,
        validFromOrder: nextFrom,
        validToOrder: nextTo,
      };
    }

    const overrideId = crypto.randomUUID();
    await dbClient.exec(
      `INSERT INTO map_strokes
       (id, map_id, layer_id, branch_id, overrides_stroke_id, is_deleted, tool, color, stroke_width, fill_opacity, points_json, label, valid_from_order, valid_to_order)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        overrideId,
        existing.mapId,
        nextLayerId,
        activeBranchId,
        rootId,
        existing.tool,
        nextColor,
        nextWidth,
        nextFill,
        nextPointsJson,
        nextLabel,
        nextFrom,
        nextTo,
      ],
    );
    return {
      id: overrideId,
      mapId: existing.mapId,
      layerId: nextLayerId,
      branchId: activeBranchId,
      overridesStrokeId: rootId,
      isDeleted: false,
      tool: existing.tool,
      color: nextColor,
      strokeWidth: nextWidth,
      fillOpacity: nextFill,
      points: parseStrokePoints(nextPointsJson),
      label: nextLabel,
      validFromOrder: nextFrom,
      validToOrder: nextTo,
    };
  }

  await dbClient.exec(
    `UPDATE map_strokes
     SET layer_id = ?, color = ?, stroke_width = ?, fill_opacity = ?, points_json = ?, label = ?, valid_from_order = ?, valid_to_order = ?
     WHERE id = ?`,
    [
      nextLayerId,
      nextColor,
      nextWidth,
      nextFill,
      nextPointsJson,
      nextLabel,
      nextFrom,
      nextTo,
      strokeId,
    ],
  );

  return {
    ...existing,
    layerId: nextLayerId,
    color: nextColor,
    strokeWidth: nextWidth,
    fillOpacity: nextFill,
    points: parseStrokePoints(nextPointsJson),
    label: nextLabel,
    validFromOrder: nextFrom,
    validToOrder: nextTo,
  };
}

export async function deleteMapStroke(strokeId: string, activeBranchId?: string): Promise<void> {
  const rows = await dbClient.query('SELECT * FROM map_strokes WHERE id = ? LIMIT 1', [strokeId]);
  const existing = rows[0] ? mapStrokeRow(rows[0]) : null;
  if (!existing) return;

  if (activeBranchId && existing.branchId !== activeBranchId) {
    const rootId = existing.overridesStrokeId ?? existing.id;
    const overrideRows = await dbClient.query(
      'SELECT id FROM map_strokes WHERE branch_id = ? AND overrides_stroke_id = ? LIMIT 1',
      [activeBranchId, rootId],
    );
    const existingOverrideId =
      typeof overrideRows[0]?.['id'] === 'string' ? overrideRows[0]['id'] : null;

    if (existingOverrideId) {
      await dbClient.exec('UPDATE map_strokes SET is_deleted = 1 WHERE id = ?', [
        existingOverrideId,
      ]);
      return;
    }

    await dbClient.exec(
      `INSERT INTO map_strokes
       (id, map_id, layer_id, branch_id, overrides_stroke_id, is_deleted, tool, color, stroke_width, fill_opacity, points_json, label, valid_from_order, valid_to_order)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        existing.mapId,
        existing.layerId,
        activeBranchId,
        rootId,
        existing.tool,
        existing.color,
        existing.strokeWidth,
        existing.fillOpacity,
        serializeStrokePoints(existing.points),
        existing.label,
        existing.validFromOrder,
        existing.validToOrder,
      ],
    );
    return;
  }

  if (existing.overridesStrokeId !== null) {
    await dbClient.exec('UPDATE map_strokes SET is_deleted = 1 WHERE id = ?', [strokeId]);
    return;
  }

  await dbClient.exec('DELETE FROM map_strokes WHERE id = ?', [strokeId]);
}

// --- Eras (read-only) ---

export async function listErasForAtlas(
  worldId: string,
  branchId: string,
): Promise<AtlasEraRecord[]> {
  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  if (lineage.length === 0) return [];
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const rows = await dbClient.query(
    `SELECT * FROM eras WHERE world_id = ? AND branch_id IN (${placeholders}) ORDER BY start_order ASC`,
    [worldId, ...branchIds],
  );
  const resolved = resolveBranchedRows(rows.map(mapEraRow), lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesEraId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.startOrder,
  });

  return resolved
    .map(({ overridesEraId: _o, isDeleted: _d, ...rest }) => rest)
    .sort((a, b) => a.startOrder - b.startOrder);
}

// --- Search (Ctrl/Cmd + K) ---

export async function searchAtlas(
  worldId: string,
  branchId: string,
  rawQuery: string,
): Promise<AtlasSearchHit[]> {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];
  const like = `%${trimmed}%`;
  const lowerNeedle = trimmed.toLowerCase();

  const lineage = await getBranchLineage(worldId, branchId, (s, b) => dbClient.query(s, b));
  const branchIds = lineage.map((n) => n.id);
  const placeholders = buildInPlaceholders(branchIds.length);

  const [mapRows, pinRows] = await Promise.all([
    dbClient.query(
      `SELECT id, title, scale_units, scale_value
       FROM maps
       WHERE world_id = ? AND title LIKE ? COLLATE NOCASE
       ORDER BY title COLLATE NOCASE ASC
       LIMIT 15`,
      [worldId, like],
    ),
    branchIds.length > 0
      ? dbClient.query(
          `SELECT p.*, m.title AS map_title
           FROM map_pins p
           JOIN maps m ON m.id = p.map_id
           WHERE m.world_id = ? AND p.branch_id IN (${placeholders})`,
          [worldId, ...branchIds],
        )
      : Promise.resolve<SqlRow[]>([]),
  ]);

  const mapTitleById = new Map<string, string>();
  const mappedPins: MapPinRecord[] = [];
  for (const row of pinRows) {
    const pin = mapPinRow(row);
    mappedPins.push(pin);
    mapTitleById.set(pin.mapId, String(row['map_title'] ?? ''));
  }

  const resolvedPins = resolveBranchedRows(mappedPins, lineage, {
    getId: (r) => r.id,
    getBranchId: (r) => r.branchId,
    getOverridesId: (r) => r.overridesPinId,
    isDeleted: (r) => r.isDeleted,
    getOrderValue: (r) => r.validFromOrder,
  })
    .filter((p) => p.label.toLowerCase().includes(lowerNeedle))
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(0, 20);

  const hits: AtlasSearchHit[] = [];

  for (const row of mapRows) {
    const id = String(row['id'] ?? '');
    const title = String(row['title'] ?? '');
    const units = String(row['scale_units'] ?? 'km');
    const val = Number(row['scale_value'] ?? 1);
    hits.push({
      kind: 'map',
      id,
      mapId: id,
      title,
      subtitle: `Map · ${val} ${units} wide`,
    });
  }

  for (const pin of resolvedPins) {
    const mapTitle = mapTitleById.get(pin.mapId) ?? '';
    hits.push({
      kind: 'pin',
      id: pin.id,
      mapId: pin.mapId,
      title: pin.label || 'Unnamed Pin',
      subtitle: `Pin on ${mapTitle}`,
    });
  }

  return hits;
}
