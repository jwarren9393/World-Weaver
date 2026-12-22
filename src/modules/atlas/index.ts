export { AtlasPage } from './AtlasPage';
export { listMapPins, listMaps, searchAtlas } from './repository';
export {
  composeRegionBounds,
  createDefaultTerrainRecipe,
  getRecipeGeneratorKind,
  loadMapTerrainRecipe,
  loadProceduralMapRecipe,
  normalizeRegionBounds,
  parseProceduralMapRecipe,
  saveMapTerrainRecipe,
  saveProceduralMapRecipe,
  terrainRecipeKvKey,
} from './proceduralTerrain';
export type {
  MapGeneratorKind,
  ProceduralMapRecipe,
  SculptBrushEdge,
  SculptBrushId,
  TerrainOrientationId,
  TerrainRecipe,
  TerrainRegionBounds,
  TerrainSliders,
  TerrainStyleId,
  TerrainTemplateId,
} from './proceduralTerrain';
export {
  bakeCityToBlob,
  CITY_STYLES,
  CITY_TEMPLATES,
  createDefaultCityRecipe,
  DEFAULT_CITY_SLIDERS,
  generateCityLayout,
  getDefaultScaleForCityTemplate,
  renderCityToCanvas,
} from './proceduralCity';
export type {
  CityBlock,
  CityDistrictInfo,
  CityHighwayPath,
  CityLayout,
  CityPoint,
  CityPolygon,
  CityRecipe,
  CityRiverPath,
  CityRoadSegment,
  CitySliders,
  CityStyleId,
  CityTemplateId,
  RenderCityOptions,
} from './proceduralCity';
export {
  bakeSectorToBlob,
  createDefaultSectorRecipe,
  DEFAULT_SECTOR_SLIDERS,
  generateSectorLayout,
  getDefaultScaleForSectorTemplate,
  renderSectorToCanvas,
  SECTOR_STYLES,
  SECTOR_TEMPLATES,
} from './proceduralSector';
export type {
  JumpLane,
  NebulaCloud,
  SectorHazard,
  SectorLayout,
  SectorRecipe,
  SectorSliders,
  SectorStyleId,
  SectorTemplateId,
  StarNode,
} from './proceduralSector';
export {
  createEmptyOverlayMeta,
  deleteMapOverlayMeta,
  formatEntitySummary,
  getPinMeta,
  getStrokeMeta,
  isZoomTierVisible,
  loadMapOverlayMeta,
  overlayMetaKvKey,
  parseOverlayMeta,
  removePinMeta,
  removeStrokeMeta,
  saveMapOverlayMeta,
  setPinMeta,
  setStrokeMeta,
  ZOOM_TIER_LABELS,
  ZOOM_TIER_THRESHOLDS,
  ZOOM_TIERS,
} from './atlasMetadata';
export type {
  LabelPreset,
  MapOverlayMetadata,
  PinOverlayMeta,
  StampKind,
  StampSize,
  StrokeOverlayMeta,
  ZoomTier,
} from './atlasMetadata';
export {
  getLabelPresetDef,
  getStampDef,
  LABEL_PRESETS,
  LABEL_SIZE_PX,
  STAMP_DEFS,
  STAMP_KINDS,
  STAMP_SIZE_PX,
} from './stamps';
export type { LabelPresetDef, StampCategory, StampDef } from './stamps';
export {
  addVectorRegion,
  computePolygonArea,
  computePolygonCentroid,
  createEmptyMapVectorData,
  DEFAULT_VECTOR_LAYER_VISIBILITY,
  deleteMapVectorData,
  findVectorRegionAtPoint,
  getDefaultRegionColor,
  getMaxVisibleVectorTier,
  isVectorTierVisible,
  loadMapVectorData,
  MAP_VECTOR_DATA_KV_PREFIX,
  parseMapVectorData,
  pointInVectorPolygon,
  REGION_COLOR_PALETTE,
  removeVectorNode,
  removeVectorRegion,
  saveMapVectorData,
  updateVectorNode,
  updateVectorRegion,
  VECTOR_LOD_THRESHOLDS,
  vectorDataKvKey,
} from './vectorData';
export type {
  MapVectorData,
  VectorFeature,
  VectorFeatureKind,
  VectorGeneratorKind,
  VectorLayerVisibility,
  VectorNode,
  VectorNodeKind,
  VectorPoint,
  VectorRegion,
  VectorRegionKind,
  VectorStyleHint,
  VectorTier,
} from './vectorData';
export {
  generateTerrainVectorData,
  preloadTerrainVectorPacks,
} from './terrainVectorGen';
export type { GenerateTerrainVectorOptions } from './terrainVectorGen';
export {
  generateCityVectorData,
  preloadCityVectorPacks,
} from './cityVectorGen';
export type { GenerateCityVectorOptions } from './cityVectorGen';
export type {
  AtlasSearchHit,
  AtlasTool,
  MapLayerKind,
  MapLayerRecord,
  MapPinRecord,
  MapRecord,
  MapStrokeRecord,
  StrokePoint,
  StrokeTool,
} from './types';
