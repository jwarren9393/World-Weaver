import type { ImageGenerationRequest, NanoGptImageModel } from '../../core/ai';
import type { EntityRecord } from '../entities';
import type { MapLayerRecord, MapPinRecord, MapStrokeRecord, StrokePoint } from './types';

export type MapGenerationMode = 'scratch' | 'sketch';

export type MapStylePresetId =
  | 'world-default'
  | 'tolkien-parchment'
  | 'hand-drawn'
  | 'painted-fantasy'
  | 'bw-line-art'
  | 'medieval-political'
  | 'modern-roadmap'
  | 'realistic-terrain'
  | 'post-apocalyptic'
  | 'tactical-scifi';

export interface MapStylePreset {
  id: MapStylePresetId;
  label: string;
  prompt: string;
}

export const MAP_STYLE_PRESETS: readonly MapStylePreset[] = [
  {
    id: 'world-default',
    label: 'World Default Style',
    prompt: 'detailed flat top-down illustrated cartographic map',
  },
  {
    id: 'tolkien-parchment',
    label: '2D Tolkien Parchment / Ink',
    prompt:
      '2D antique parchment cartography, fine sepia ink coastlines, hand-drawn mountain ranges, subtle aged vellum texture, flat top-down map',
  },
  {
    id: 'hand-drawn',
    label: 'Hand-Drawn Atlas',
    prompt:
      'hand-drawn atlas illustration, crisp pen-and-ink linework, gentle watercolor terrain washes, flat top-down cartographic map',
  },
  {
    id: 'painted-fantasy',
    label: 'Painted Fantasy',
    prompt:
      'richly painted full-color top-down fantasy map, lush forested valleys, snow-capped peaks, atmospheric coastal shading, flat orthographic cartography',
  },
  {
    id: 'bw-line-art',
    label: 'Black & White Line Art',
    prompt:
      'strict monochrome black-and-white ink cartography, clean black linework on white paper, cross-hatching for elevation and coastlines, no color washes, flat top-down map',
  },
  {
    id: 'medieval-political',
    label: 'Medieval Political Map',
    prompt:
      'medieval political map on antique paper, clean kingdom and province borders, muted heraldic color fills, crisp inked coastlines, flat top-down historical cartography',
  },
  {
    id: 'modern-roadmap',
    label: 'Modern / Contemporary Map',
    prompt:
      'clean modern vector street and regional map, crisp roads, highways, green parks, flat blue water bodies, built-up blocks, minimalist flat top-down cartography',
  },
  {
    id: 'realistic-terrain',
    label: 'Realistic Top-Down Terrain',
    prompt:
      'realistic top-down satellite-style terrain map, natural elevation relief, distinct biomes, crisp coastlines, rivers, natural overhead lighting, flat orthographic view',
  },
  {
    id: 'post-apocalyptic',
    label: 'Post-Apocalyptic Survey',
    prompt:
      'weathered post-apocalyptic survey map, faded muted ink on stained paper, scarred wasteland zones, ruined districts, hazard contours, flat top-down cartography',
  },
  {
    id: 'tactical-scifi',
    label: 'Tactical Blueprint / Sci-Fi',
    prompt:
      'clean tactical sci-fi cartographic blueprint, crisp vector contour lines, slate and cyan contour grid, flat top-down orbital survey map',
  },
];

export type MapScaleHint = 'world' | 'continent' | 'region' | 'city' | 'site';

export const MAP_SCALE_OPTIONS: ReadonlyArray<{
  id: MapScaleHint;
  label: string;
  prompt: string;
}> = [
  {
    id: 'world',
    label: 'World / Planet',
    prompt: 'world-scale flat map showing continents, major oceans, archipelagos, and broad biomes',
  },
  {
    id: 'continent',
    label: 'Continent',
    prompt: 'continent-scale map showing distinct regions, mountain ranges, major river basins, and coastlines',
  },
  {
    id: 'region',
    label: 'Region / Kingdom',
    prompt: 'regional map showing valleys, forests, roads, rivers, coastlines, and settlements',
  },
  {
    id: 'city',
    label: 'City / District',
    prompt: 'overhead city map showing street networks, districts, plazas, walls, and waterways',
  },
  {
    id: 'site',
    label: 'Dungeon / Site',
    prompt: 'top-down site or floorplan map showing walls, rooms, corridors, courtyards, and terrain features',
  },
];

export const TEXT_FREE_MAP_INSTRUCTION =
  'Flat orthographic nadir 2D cartography filling the frame edge to edge, clean unlabeled terrain surface, bare coastlines and open ocean margins, pure illustration without lettering or borders.';

export type SketchAdherence = 'tight' | 'balanced' | 'creative';

export const SKETCH_ADHERENCE_OPTIONS: ReadonlyArray<{
  id: SketchAdherence;
  label: string;
  strength: number;
  guidance: string;
}> = [
  {
    id: 'tight',
    label: 'Tight to sketch',
    strength: 0.45,
    guidance:
      'Follow the exact coastlines, boundaries, paths, and spatial layout of the reference sketch closely.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    strength: 0.65,
    guidance:
      'Preserve the overall geography, coastlines, and relative positions from the reference sketch while refining shapes into natural terrain.',
  },
  {
    id: 'creative',
    label: 'Creative polish',
    strength: 0.82,
    guidance:
      'Use the reference sketch as a loose compositional guide and freely embellish coastlines, terrain textures, and cartographic details.',
  },
];

export function describeNormalizedPosition(xNorm: number, yNorm: number): string {
  const x = Math.max(0, Math.min(1, xNorm));
  const y = Math.max(0, Math.min(1, yNorm));
  const v = y < 0.33 ? 'top' : y > 0.67 ? 'bottom' : 'middle';
  const h = x < 0.33 ? 'left' : x > 0.67 ? 'right' : 'center';
  if (v === 'middle' && h === 'center') return 'center';
  if (v === 'middle') return h;
  if (h === 'center') return v;
  return `${v}-${h}`;
}

function getStrokeCentroid(points: readonly StrokePoint[]): { xNorm: number; yNorm: number } {
  if (points.length === 0) return { xNorm: 0.5, yNorm: 0.5 };
  let sumX = 0;
  let sumY = 0;
  for (const pt of points) {
    sumX += pt.x;
    sumY += pt.y;
  }
  return {
    xNorm: sumX / points.length,
    yNorm: sumY / points.length,
  };
}

export function filterVisibleSketchStrokes(
  layers: readonly MapLayerRecord[],
  strokes: readonly MapStrokeRecord[],
): MapStrokeRecord[] {
  const nonRuler = strokes.filter((s) => s.tool !== 'ruler');
  if (layers.length === 0) return nonRuler;
  const visibleLayerIds = new Set(layers.filter((l) => l.visibleDefault).map((l) => l.id));
  return nonRuler.filter((s) => visibleLayerIds.has(s.layerId));
}

export function filterVisibleSketchPins(
  layers: readonly MapLayerRecord[],
  pins: readonly MapPinRecord[],
): MapPinRecord[] {
  if (layers.length === 0) return [...pins];
  const visibleLayerIds = new Set(layers.filter((l) => l.visibleDefault).map((l) => l.id));
  return pins.filter((p) => visibleLayerIds.has(p.layerId));
}

export interface BuildSketchMapPromptInput {
  mapTitle: string;
  worldName: string;
  worldArtStylePrompt?: string;
  genreTone?: string;
  stylePresetId: MapStylePresetId;
  adherence: SketchAdherence;
  layers: readonly MapLayerRecord[];
  strokes: readonly MapStrokeRecord[];
  pins: readonly MapPinRecord[];
  entitiesById?: ReadonlyMap<string, EntityRecord>;
  customInstructions?: string;
  textFree?: boolean;
  includePinMarkers?: boolean;
}

export function buildSketchMapPrompt(input: BuildSketchMapPromptInput): string {
  const preset =
    MAP_STYLE_PRESETS.find((p) => p.id === input.stylePresetId) ?? MAP_STYLE_PRESETS[0]!;
  const adherenceOpt =
    SKETCH_ADHERENCE_OPTIONS.find((a) => a.id === input.adherence) ?? SKETCH_ADHERENCE_OPTIONS[1]!;
  const textFree = input.textFree !== false;

  const layerById = new Map(input.layers.map((l) => [l.id, l]));
  const lines: string[] = [];

  if (textFree) {
    lines.push('Top-down flat illustrated cartographic map.');
  } else {
    lines.push(
      `Top-down flat illustrated cartographic map titled "${input.mapTitle}" for the world "${input.worldName}".`,
    );
  }

  const styleParts: string[] = [preset.prompt];
  if (input.worldArtStylePrompt?.trim()) {
    styleParts.push(input.worldArtStylePrompt.trim());
  }
  if (input.genreTone?.trim()) {
    styleParts.push(`Genre & tone: ${input.genreTone.trim()}`);
  }
  lines.push(`Art style: ${styleParts.join('. ')}.`);
  lines.push(adherenceOpt.guidance);
  lines.push(
    'Transform rough sketched shapes, lines, and symbols into finished cartographic terrain and features (for example, mountain triangles into illustrated mountain ranges, winding lines into rivers or roads, enclosed shapes into regions or forests). Render finished cartographic terrain cleanly across the full frame.',
  );

  if (input.includePinMarkers) {
    lines.push(
      'Subtle circular guide dots on the reference sketch mark key landmark positions; place natural settlements or notable features at those spots without drawing literal marker pins or rings.',
    );
  }

  const featureHints: string[] = [];
  const visibleStrokes = filterVisibleSketchStrokes(input.layers, input.strokes);
  const visiblePins = filterVisibleSketchPins(input.layers, input.pins);

  for (const stroke of visibleStrokes) {
    const layer = layerById.get(stroke.layerId);
    const label = stroke.label.trim();
    const layerLabel = layer ? `${layer.name} (${layer.kind})` : 'sketch';
    const centroid = getStrokeCentroid(stroke.points);
    const pos = describeNormalizedPosition(centroid.xNorm, centroid.yNorm);
    if (label) {
      featureHints.push(`- "${label}" (${stroke.tool} on ${layerLabel} layer, near ${pos})`);
    } else if (layer && layer.kind !== 'annotations') {
      featureHints.push(`- ${stroke.tool} feature on ${layer.name} (${layer.kind}) layer, near ${pos}`);
    }
  }

  for (const pin of visiblePins) {
    const entity = pin.entityId ? input.entitiesById?.get(pin.entityId) : undefined;
    const label = pin.label.trim() || entity?.name || 'Landmark';
    const pos = describeNormalizedPosition(pin.xNorm, pin.yNorm);
    featureHints.push(`- ${label} (${pin.icon || 'pin'} marker, at ${pos})`);
  }

  if (featureHints.length > 0) {
    lines.push('Map features and landmarks from the sketch:');
    lines.push(...featureHints.slice(0, 35));
  }

  if (input.customInstructions?.trim()) {
    lines.push(`Additional direction: ${input.customInstructions.trim()}`);
  }

  if (textFree) {
    lines.push(TEXT_FREE_MAP_INSTRUCTION);
  }

  return lines.join('\n');
}

export interface BuildBaseMapPromptInput {
  mapTitle: string;
  worldName: string;
  worldArtStylePrompt?: string;
  genreTone?: string;
  stylePresetId: MapStylePresetId;
  geographyPrompt: string;
  scaleHint?: MapScaleHint;
  textFree?: boolean;
  customInstructions?: string;
}

export function buildBaseMapPrompt(input: BuildBaseMapPromptInput): string {
  const preset =
    MAP_STYLE_PRESETS.find((p) => p.id === input.stylePresetId) ?? MAP_STYLE_PRESETS[0]!;
  const scaleOpt = input.scaleHint
    ? MAP_SCALE_OPTIONS.find((s) => s.id === input.scaleHint)
    : undefined;
  const textFree = input.textFree !== false;

  const lines: string[] = [];
  const trimmedTitle = input.mapTitle.trim();
  const trimmedWorld = input.worldName.trim();

  if (textFree) {
    lines.push('Top-down flat cartographic base map.');
  } else if (trimmedTitle && trimmedWorld) {
    lines.push(
      `Top-down flat cartographic map titled "${trimmedTitle}" for the world "${trimmedWorld}".`,
    );
  } else if (trimmedTitle) {
    lines.push(`Top-down flat cartographic map titled "${trimmedTitle}".`);
  } else {
    lines.push(
      trimmedWorld
        ? `Top-down flat cartographic map for the world "${trimmedWorld}".`
        : 'Top-down flat cartographic map.',
    );
  }

  if (scaleOpt) {
    lines.push(`Map scale: ${scaleOpt.prompt}.`);
  }

  if (input.geographyPrompt.trim()) {
    lines.push(`Geography & features: ${input.geographyPrompt.trim()}.`);
  }

  const styleParts: string[] = [preset.prompt];
  if (preset.id === 'tolkien-parchment') {
    styleParts.push('fictional abstract landmass, empty ocean, flat overhead map');
  }
  if (input.worldArtStylePrompt?.trim()) {
    styleParts.push(input.worldArtStylePrompt.trim());
  }
  if (input.genreTone?.trim()) {
    styleParts.push(`Genre & tone: ${input.genreTone.trim()}`);
  }
  lines.push(`Art style: ${styleParts.join('. ')}.`);

  lines.push(
    'Flat orthographic nadir 2D cartography filling the frame edge to edge, clean overhead map composition with bare coastlines and open ocean margins.',
  );

  if (input.customInstructions?.trim()) {
    lines.push(`Additional direction: ${input.customInstructions.trim()}`);
  }

  if (textFree) {
    lines.push(TEXT_FREE_MAP_INSTRUCTION);
  }

  return lines.join('\n');
}

function parseAspectRatioString(raw: string): number | null {
  const parts = raw.split(':');
  if (parts.length !== 2) return null;
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

function parseSizeString(raw: string): number | null {
  const parts = raw.toLowerCase().split('x');
  if (parts.length !== 2) return null;
  const w = Number(parts[0]);
  const h = Number(parts[1]);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  return w / h;
}

function pickClosestOption(
  candidates: readonly string[],
  targetRatio: number,
  parseRatio: (raw: string) => number | null,
): string | undefined {
  let best: string | undefined;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const item of candidates) {
    const ratio = parseRatio(item);
    if (ratio === null) continue;
    const diff = Math.abs(Math.log(ratio / targetRatio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = item;
    }
  }
  return best;
}

export function selectMapImageSizing(
  width: number,
  height: number,
  model?: NanoGptImageModel,
): Pick<ImageGenerationRequest, 'size' | 'aspectRatio'> {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const ratio = safeW / safeH;

  if (model?.provider === 'openrouter') {
    const params = model.supportedParameters ?? [];
    if (params.includes('aspect_ratio')) {
      const pool =
        model.aspectRatios && model.aspectRatios.length > 0
          ? model.aspectRatios
          : ['16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16'];
      const chosen = pickClosestOption(pool, ratio, parseAspectRatioString);
      return chosen ? { aspectRatio: chosen } : {};
    }
    if (params.includes('size')) {
      const pool =
        model.sizes && model.sizes.length > 0
          ? model.sizes
          : ['1536x1024', '1024x1024', '1024x1536'];
      const chosen = pickClosestOption(pool, ratio, parseSizeString);
      return chosen ? { size: chosen } : {};
    }
    return {};
  }

  if (model?.resolutions && model.resolutions.length > 0) {
    const chosen = pickClosestOption(model.resolutions, ratio, parseSizeString);
    if (chosen) return { size: chosen };
  }

  if (ratio > 1.25) return { size: '1344x768' };
  if (ratio < 0.8) return { size: '768x1344' };
  return { size: '1024x1024' };
}

export interface BuildMapImageRequestInput {
  mode: MapGenerationMode;
  prompt: string;
  modelId: string;
  model?: NanoGptImageModel;
  targetWidth: number;
  targetHeight: number;
  sketchDataUrl?: string | null;
  strength?: number;
}

export function buildMapImageGenerationRequest(
  input: BuildMapImageRequestInput,
): ImageGenerationRequest {
  const sizing = selectMapImageSizing(input.targetWidth, input.targetHeight, input.model);
  const base: ImageGenerationRequest = {
    prompt: input.prompt.trim(),
    model: input.modelId,
    ...sizing,
    ...(input.model?.supportedParameters
      ? { supportedParameters: input.model.supportedParameters }
      : {}),
  };

  if (input.mode === 'scratch') {
    return base;
  }

  return {
    ...base,
    ...(input.sketchDataUrl ? { imageDataUrl: input.sketchDataUrl } : {}),
    ...(input.strength !== undefined ? { strength: input.strength } : {}),
    supportsImageToImage: input.model?.supportsImageToImage,
    inputModalities: input.model?.inputModalities,
  };
}

export function computeExportDimensions(
  width: number,
  height: number,
  maxDimension = 1024,
): { width: number; height: number } {
  const safeW = Math.max(64, width);
  const safeH = Math.max(64, height);
  const scale = Math.min(1, maxDimension / Math.max(safeW, safeH));
  return {
    width: Math.max(64, Math.round(safeW * scale)),
    height: Math.max(64, Math.round(safeH * scale)),
  };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load base map image for sketch export.'));
    img.src = src;
  });
}

export interface FlattenMapSketchInput {
  width: number;
  height: number;
  baseImageUrl?: string | null;
  layers: readonly MapLayerRecord[];
  strokes: readonly MapStrokeRecord[];
  pins?: readonly MapPinRecord[];
  includePinMarkers?: boolean;
  maxDimension?: number;
}

export async function flattenMapSketchToDataUrl(input: FlattenMapSketchInput): Promise<string> {
  const target = computeExportDimensions(input.width, input.height, input.maxDimension ?? 1024);
  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for sketch export.');
  }

  // Neutral parchment base so blank sketches have clear contrast
  ctx.fillStyle = '#f6f1e6';
  ctx.fillRect(0, 0, target.width, target.height);

  if (input.baseImageUrl) {
    try {
      const img = await loadImageElement(input.baseImageUrl);
      ctx.drawImage(img, 0, 0, target.width, target.height);
    } catch {
      // Fall back to neutral parchment background if base image cannot be drawn
    }
  }

  const visibleStrokes = filterVisibleSketchStrokes(input.layers, input.strokes);
  const strokeScale = target.width / Math.max(1, input.width);

  for (const stroke of visibleStrokes) {
    if (stroke.points.length < 2) continue;

    ctx.save();
    ctx.beginPath();
    const first = stroke.points[0]!;
    ctx.moveTo(first.x * target.width, first.y * target.height);
    for (let i = 1; i < stroke.points.length; i++) {
      const pt = stroke.points[i]!;
      ctx.lineTo(pt.x * target.width, pt.y * target.height);
    }

    if (stroke.tool === 'polygon') {
      ctx.closePath();
      if (stroke.fillOpacity > 0) {
        ctx.globalAlpha = Math.max(0, Math.min(1, stroke.fillOpacity));
        ctx.fillStyle = stroke.color;
        ctx.fill();
      }
    }

    ctx.globalAlpha = 1;
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = Math.max(1.5, stroke.strokeWidth * strokeScale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }

  if (input.includePinMarkers && input.pins && input.pins.length > 0) {
    const visiblePins = filterVisibleSketchPins(input.layers, input.pins);
    const outerRadius = Math.max(5, Math.round(target.width * 0.008));
    const innerRadius = Math.max(2.5, Math.round(target.width * 0.004));

    for (const pin of visiblePins) {
      const cx = pin.xNorm * target.width;
      const cy = pin.yNorm * target.height;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 252, 245, 0.72)';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.55)';
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, innerRadius, 0, Math.PI * 2);
      ctx.fillStyle = '#b45309';
      ctx.fill();
      ctx.restore();
    }
  }

  return canvas.toDataURL('image/png');
}
