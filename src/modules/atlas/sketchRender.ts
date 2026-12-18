import type { EntityRecord } from '../entities';
import type { MapLayerRecord, MapPinRecord, MapStrokeRecord, StrokePoint } from './types';

export type MapStylePresetId =
  | 'world-default'
  | 'tolkien-parchment'
  | 'hand-drawn'
  | 'painted-fantasy'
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
    prompt: 'detailed top-down illustrated cartographic map',
  },
  {
    id: 'tolkien-parchment',
    label: '2D Tolkien Parchment / Ink',
    prompt:
      '2D antique parchment cartography, fine sepia ink coastlines, hand-drawn mountain ranges, subtle compass rose motifs, aged vellum texture, top-down flat map',
  },
  {
    id: 'hand-drawn',
    label: 'Hand-Drawn Atlas',
    prompt:
      'hand-drawn fantasy atlas illustration, crisp pen-and-ink linework, gentle watercolor terrain washes, top-down cartographic map',
  },
  {
    id: 'painted-fantasy',
    label: 'Painted Fantasy',
    prompt:
      'richly painted top-down fantasy world map, lush forested valleys, snow-capped peaks, atmospheric coastal shading, detailed cartography',
  },
  {
    id: 'tactical-scifi',
    label: 'Tactical Blueprint / Sci-Fi',
    prompt:
      'clean tactical sci-fi cartographic blueprint, crisp vector contour lines, muted slate and cyan grid aesthetics, top-down orbital survey map',
  },
];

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
}

export function buildSketchMapPrompt(input: BuildSketchMapPromptInput): string {
  const preset =
    MAP_STYLE_PRESETS.find((p) => p.id === input.stylePresetId) ?? MAP_STYLE_PRESETS[0]!;
  const adherenceOpt =
    SKETCH_ADHERENCE_OPTIONS.find((a) => a.id === input.adherence) ?? SKETCH_ADHERENCE_OPTIONS[1]!;

  const layerById = new Map(input.layers.map((l) => [l.id, l]));
  const lines: string[] = [];

  lines.push(
    `Top-down illustrated cartographic map titled "${input.mapTitle}" for the world "${input.worldName}".`,
  );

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
    'Transform rough sketched shapes, lines, and symbols into finished cartographic terrain and features (for example, mountain triangles into illustrated mountain ranges, winding lines into rivers or roads, enclosed shapes into regions or forests). Do not render raw UI boxes or literal placeholder labels.',
  );

  const featureHints: string[] = [];

  for (const stroke of input.strokes) {
    if (stroke.tool === 'ruler') continue;
    const layer = layerById.get(stroke.layerId);
    if (layer && !layer.visibleDefault) continue;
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

  for (const pin of input.pins) {
    const layer = layerById.get(pin.layerId);
    if (layer && !layer.visibleDefault) continue;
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

  return lines.join('\n');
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

  const visibleLayerIds = new Set(
    input.layers.filter((l) => l.visibleDefault).map((l) => l.id),
  );
  const strokeScale = target.width / Math.max(1, input.width);

  for (const stroke of input.strokes) {
    if (stroke.tool === 'ruler') continue;
    if (visibleLayerIds.size > 0 && !visibleLayerIds.has(stroke.layerId)) continue;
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

  return canvas.toDataURL('image/png');
}
