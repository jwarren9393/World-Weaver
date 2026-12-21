export type MapLayerKind = 'pins' | 'borders' | 'routes' | 'annotations';

export const MAP_LAYER_KINDS: readonly MapLayerKind[] = [
  'pins',
  'borders',
  'routes',
  'annotations',
];

export type StrokeTool = 'freehand' | 'polyline' | 'polygon' | 'ruler';

export const STROKE_TOOLS: readonly StrokeTool[] = [
  'freehand',
  'polyline',
  'polygon',
  'ruler',
];

export type AtlasTool = 'select' | 'pin' | 'stamp' | 'label' | 'eraser' | StrokeTool;

export interface StrokePoint {
  x: number;
  y: number;
  p?: number;
}

export interface MapRecord {
  id: string;
  worldId: string;
  parentMapId: string | null;
  title: string;
  baseMediaId: string | null;
  width: number;
  height: number;
  scaleUnits: string;
  scaleValue: number;
}

export interface MapLayerRecord {
  id: string;
  mapId: string;
  name: string;
  kind: MapLayerKind;
  visibleDefault: boolean;
  eraFilterId: string | null;
}

export interface MapPinRecord {
  id: string;
  mapId: string;
  layerId: string;
  branchId: string;
  overridesPinId: string | null;
  isDeleted: boolean;
  entityId: string | null;
  linkedChildMapId: string | null;
  xNorm: number;
  yNorm: number;
  icon: string;
  label: string;
  validFromOrder: number | null;
  validToOrder: number | null;
}

export interface MapStrokeRecord {
  id: string;
  mapId: string;
  layerId: string;
  branchId: string;
  overridesStrokeId: string | null;
  isDeleted: boolean;
  tool: StrokeTool;
  color: string;
  strokeWidth: number;
  fillOpacity: number;
  points: StrokePoint[];
  label: string;
  validFromOrder: number | null;
  validToOrder: number | null;
}

export interface AtlasEraRecord {
  id: string;
  worldId: string;
  branchId: string;
  name: string;
  startOrder: number;
  endOrder: number | null;
  color: string;
}

export interface AtlasSearchHit {
  kind: 'map' | 'pin';
  id: string;
  mapId: string;
  title: string;
  subtitle: string;
}

export interface ViewportState {
  x: number;
  y: number;
  scale: number;
}

export interface CreateMapInput {
  worldId: string;
  parentMapId?: string | null;
  title: string;
  baseMediaId?: string | null;
  width?: number;
  height?: number;
  scaleUnits?: string;
  scaleValue?: number;
}

export interface UpdateMapInput {
  parentMapId?: string | null;
  title?: string;
  baseMediaId?: string | null;
  width?: number;
  height?: number;
  scaleUnits?: string;
  scaleValue?: number;
}

export interface CreateMapLayerInput {
  mapId: string;
  name: string;
  kind: MapLayerKind;
  visibleDefault?: boolean;
  eraFilterId?: string | null;
}

export interface UpdateMapLayerInput {
  name?: string;
  kind?: MapLayerKind;
  visibleDefault?: boolean;
  eraFilterId?: string | null;
}

export interface CreateMapPinInput {
  mapId: string;
  layerId: string;
  branchId: string;
  entityId?: string | null;
  linkedChildMapId?: string | null;
  xNorm: number;
  yNorm: number;
  icon?: string;
  label?: string;
  validFromOrder?: number | null;
  validToOrder?: number | null;
}

export interface UpdateMapPinInput {
  layerId?: string;
  entityId?: string | null;
  linkedChildMapId?: string | null;
  xNorm?: number;
  yNorm?: number;
  icon?: string;
  label?: string;
  validFromOrder?: number | null;
  validToOrder?: number | null;
}

export interface CreateMapStrokeInput {
  mapId: string;
  layerId: string;
  branchId: string;
  tool: StrokeTool;
  color?: string;
  strokeWidth?: number;
  fillOpacity?: number;
  points: StrokePoint[];
  label?: string;
  validFromOrder?: number | null;
  validToOrder?: number | null;
}

export interface UpdateMapStrokeInput {
  layerId?: string;
  color?: string;
  strokeWidth?: number;
  fillOpacity?: number;
  points?: StrokePoint[];
  label?: string;
  validFromOrder?: number | null;
  validToOrder?: number | null;
}

export const PIN_ICONS = [
  'pin',
  'city',
  'castle',
  'landmark',
  'mountain',
  'trees',
  'anchor',
  'compass',
  'flag',
  'star',
  'flame',
  'skull',
] as const;

export type PinIconName = (typeof PIN_ICONS)[number];

export const CARTOGRAPHY_COLORS = [
  '#8c6239',
  '#2c241b',
  '#9e2a2b',
  '#2b5b84',
  '#2d6a4f',
  '#b5832d',
  '#6d4c7d',
] as const;

export const SCALE_UNITS = ['km', 'mi', 'leagues', 'days', 'm', 'ft'] as const;

export const DEFAULT_MAP_WIDTH = 1600;
export const DEFAULT_MAP_HEIGHT = 1000;
