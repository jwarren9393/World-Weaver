import React from 'react';
import type { LabelPreset, StampKind, StampSize, ZoomTier } from './atlasMetadata';

export type StampCategory = 'fantasy' | 'modern' | 'scifi';

export interface StampDef {
  id: StampKind;
  label: string;
  category: StampCategory;
  defaultZoomTier: ZoomTier;
}

export const STAMP_DEFS: readonly StampDef[] = [
  { id: 'mountain', label: 'Mountain', category: 'fantasy', defaultZoomTier: 'world' },
  { id: 'peaks', label: 'Peaks', category: 'fantasy', defaultZoomTier: 'world' },
  { id: 'volcano', label: 'Volcano', category: 'fantasy', defaultZoomTier: 'world' },
  { id: 'forest-pine', label: 'Pine Forest', category: 'fantasy', defaultZoomTier: 'region' },
  { id: 'forest-deciduous', label: 'Deciduous Forest', category: 'fantasy', defaultZoomTier: 'region' },
  { id: 'city-walled', label: 'Walled City', category: 'fantasy', defaultZoomTier: 'region' },
  { id: 'town', label: 'Town', category: 'fantasy', defaultZoomTier: 'local' },
  { id: 'castle', label: 'Castle', category: 'fantasy', defaultZoomTier: 'region' },
  { id: 'ruins', label: 'Ruins', category: 'fantasy', defaultZoomTier: 'local' },
  { id: 'port', label: 'Port', category: 'fantasy', defaultZoomTier: 'region' },
  { id: 'compass-rose', label: 'Compass Rose', category: 'fantasy', defaultZoomTier: 'always' },
  { id: 'danger', label: 'Danger', category: 'fantasy', defaultZoomTier: 'region' },
  // Modern / Urban stamps
  { id: 'building', label: 'Building / Tower', category: 'modern', defaultZoomTier: 'local' },
  { id: 'transit', label: 'Transit Hub', category: 'modern', defaultZoomTier: 'local' },
  { id: 'airport', label: 'Airport', category: 'modern', defaultZoomTier: 'region' },
  { id: 'park', label: 'Park', category: 'modern', defaultZoomTier: 'local' },
  { id: 'industrial', label: 'Industrial', category: 'modern', defaultZoomTier: 'region' },
  { id: 'hospital', label: 'Hospital', category: 'modern', defaultZoomTier: 'local' },
  // Sci-Fi / Space stamps
  { id: 'spaceport', label: 'Spaceport', category: 'scifi', defaultZoomTier: 'region' },
  { id: 'orbital-station', label: 'Orbital Station', category: 'scifi', defaultZoomTier: 'world' },
  { id: 'beacon', label: 'Beacon / Relay', category: 'scifi', defaultZoomTier: 'region' },
  { id: 'anomaly', label: 'Anomaly', category: 'scifi', defaultZoomTier: 'region' },
  { id: 'outpost', label: 'Outpost', category: 'scifi', defaultZoomTier: 'local' },
  { id: 'sector-ring', label: 'Sector Ring', category: 'scifi', defaultZoomTier: 'world' },
];

export const STAMP_KINDS: readonly StampKind[] = STAMP_DEFS.map((d) => d.id);

export const STAMP_SIZE_PX: Readonly<Record<StampSize, number>> = {
  s: 22,
  m: 32,
  l: 46,
};

export interface LabelPresetDef {
  id: LabelPreset;
  label: string;
  shortLabel: string;
  defaultZoomTier: ZoomTier;
  italic: boolean;
  uppercase: boolean;
  letterSpacing: string;
  fontWeight: number;
}

export const LABEL_PRESETS: readonly LabelPresetDef[] = [
  {
    id: 'ocean',
    label: 'Ocean / Sea',
    shortLabel: 'Ocean',
    defaultZoomTier: 'world',
    italic: true,
    uppercase: false,
    letterSpacing: '0.18em',
    fontWeight: 500,
  },
  {
    id: 'region',
    label: 'Region / Empire',
    shortLabel: 'Region',
    defaultZoomTier: 'world',
    italic: false,
    uppercase: true,
    letterSpacing: '0.22em',
    fontWeight: 600,
  },
  {
    id: 'settlement',
    label: 'Settlement / Landmark',
    shortLabel: 'Place',
    defaultZoomTier: 'local',
    italic: false,
    uppercase: false,
    letterSpacing: '0.03em',
    fontWeight: 600,
  },
];

export const LABEL_SIZE_PX: Readonly<Record<StampSize, number>> = {
  s: 14,
  m: 22,
  l: 34,
};

export function getLabelPresetDef(preset: LabelPreset | undefined): LabelPresetDef {
  return LABEL_PRESETS.find((p) => p.id === preset) ?? LABEL_PRESETS[2]!;
}

export function getStampDef(kind: StampKind | undefined): StampDef {
  return STAMP_DEFS.find((d) => d.id === kind) ?? STAMP_DEFS[0]!;
}

/**
 * Pure SVG vector glyph (24x24 viewBox) for flat cartography stamps.
 * Renders as a `<g>` so it can be embedded directly inside the map SVG overlay.
 */
export function StampGlyphPaths({ kind }: { kind: StampKind }): React.JSX.Element {
  switch (kind) {
    case 'mountain':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 19 L11.5 5 L22 19 Z" fill="currentColor" fillOpacity={0.14} />
          <path d="M11.5 5 L13.5 11 L10 13.5 L12.5 16.5 L10.5 19" />
          <path d="M8.5 9.5 L11.5 11.2 L14.5 9.5" />
        </g>
      );
    case 'peaks':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M1.5 19 L7.5 9.5 L12.5 19" fill="currentColor" fillOpacity={0.12} />
          <path d="M11.5 19 L16.5 9 L22.5 19" fill="currentColor" fillOpacity={0.12} />
          <path d="M6.5 19 L12 5 L17.5 19 Z" fill="currentColor" fillOpacity={0.2} />
          <path d="M12 5 L13.5 11 L10.5 13.5" />
        </g>
      );
    case 'volcano':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.5 20 L9 9 L15 9 L21.5 20 Z" fill="currentColor" fillOpacity={0.18} />
          <path d="M9.2 9 Q12 10.6 14.8 9" />
          <path d="M10.2 6.6 Q9.5 4.5 11.5 3.6 Q13.8 2.8 14.2 5" />
          <path d="M14.5 6.8 Q16.2 5.4 17 4" />
        </g>
      );
    case 'forest-pine':
      return (
        <g fill="currentColor" fillOpacity={0.22} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.5 5 L3.5 11.5 H11.5 Z" />
          <path d="M7.5 9.5 L2.8 16 H12.2 Z" />
          <path d="M7.5 16 V19.5" fill="none" />
          <path d="M16 4 L12.5 10 H19.5 Z" />
          <path d="M16 8.5 L11.5 15.5 H20.5 Z" />
          <path d="M16 15.5 V19.5" fill="none" />
        </g>
      );
    case 'forest-deciduous':
      return (
        <g fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <circle cx={8} cy={10.5} r={4.5} />
          <path d="M8 15 V19.5" fill="none" />
          <circle cx={15.5} cy={9.5} r={5} />
          <path d="M15.5 14.5 V19.5" fill="none" />
        </g>
      );
    case 'city-walled':
      return (
        <g fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 19 V11 H6 V13 H9 V11 H15 V13 H18 V11 H21 V19 Z" />
          <path d="M10.5 19 V15.5 A1.5 1.5 0 0 1 13.5 15.5 V19" fill="none" />
          <path d="M8 11 V6.5 L12 4 L16 6.5 V11" />
          <path d="M12 4 V2" fill="none" />
        </g>
      );
    case 'town':
      return (
        <g fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 18.5 V12.5 L7.5 9 L12 12.5 V18.5 Z" />
          <path d="M12.5 18.5 V10.5 L17 7 L21 10.5 V18.5 Z" />
          <path d="M6.5 18.5 V15.5 H8.5 V18.5" fill="none" />
          <path d="M16 18.5 V14.5 H18 V18.5" fill="none" />
        </g>
      );
    case 'castle':
      return (
        <g fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20 V8 H6.5 V10 H8.5 V8 H11 V5 H13 V8 H15.5 V10 H17.5 V8 H20 V20 Z" />
          <path d="M10 20 V15.5 A2 2 0 0 1 14 15.5 V20" fill="none" />
          <path d="M12 5 V2.5 L15 3.6 L12 4.7" fill="currentColor" />
        </g>
      );
    case 'ruins':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 19 H21" />
          <path d="M6 19 V8 L8.5 10 V19" fill="currentColor" fillOpacity={0.18} />
          <path d="M11 19 V12 L13 13.5 V19" fill="currentColor" fillOpacity={0.18} />
          <path d="M16 19 V6 L18 7.5 V19" fill="currentColor" fillOpacity={0.18} />
          <path d="M5 7.5 H10" />
          <path d="M14.5 10.5 L19 9" />
        </g>
      );
    case 'port':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <circle cx={12} cy={5.5} r={2} />
          <path d="M12 7.5 V19.5" />
          <path d="M8 10.5 H16" />
          <path d="M5.5 14 A6.5 6.5 0 0 0 18.5 14" />
          <path d="M4 14.5 L5.5 13 L7 14.5" />
          <path d="M17 14.5 L18.5 13 L20 14.5" />
        </g>
      );
    case 'compass-rose':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
          <circle cx={12} cy={12} r={8.2} strokeOpacity={0.55} />
          <path d="M12 2 L14.4 9.6 L22 12 L14.4 14.4 L12 22 L9.6 14.4 L2 12 L9.6 9.6 Z" fill="currentColor" fillOpacity={0.16} />
          <path d="M12 2 L14.4 9.6 L12 12 Z" fill="currentColor" fillOpacity={0.55} />
          <path d="M12 22 L9.6 14.4 L12 12 Z" fill="currentColor" fillOpacity={0.55} />
          <circle cx={12} cy={12} r={1.4} fill="currentColor" />
        </g>
      );
    case 'danger':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3 L21 19 H3 Z" fill="currentColor" fillOpacity={0.16} />
          <path d="M12 9.2 V13.6" />
          <circle cx={12} cy={16.5} r={0.9} fill="currentColor" />
        </g>
      );
    // Modern / Urban stamps
    case 'building':
      return (
        <g fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 20 V6 H13 V20 Z" />
          <path d="M13 20 V11 H19 V20 Z" />
          <path d="M8 9.5 H10 M8 12.5 H10 M8 15.5 H10 M15.5 14 H16.5 M15.5 17 H16.5" fill="none" />
          <path d="M3 20 H21" fill="none" />
        </g>
      );
    case 'transit':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <rect x={5.5} y={4} width={13} height={12.5} rx={3} fill="currentColor" fillOpacity={0.15} />
          <path d="M6 10.5 H18" />
          <circle cx={9} cy={13.5} r={0.9} fill="currentColor" />
          <circle cx={15} cy={13.5} r={0.9} fill="currentColor" />
          <path d="M8 16.5 L6 20 M16 16.5 L18 20 M7.5 18.5 H16.5" />
        </g>
      );
    case 'airport':
      return (
        <g fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3 L13.6 9.5 L21 13.5 V15.5 L13.6 13.5 L13.2 18.2 L16 20 V21.2 L12 20 L8 21.2 V20 L10.8 18.2 L10.4 13.5 L3 15.5 V13.5 L10.4 9.5 Z" />
        </g>
      );
    case 'park':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 18 Q12 15.5 20 18" />
          <circle cx={9} cy={9.5} r={4} fill="currentColor" fillOpacity={0.2} />
          <path d="M9 13.5 V17" />
          <path d="M15.5 17 V14 M13 14.5 H18 M13.5 14.5 V17 M17.5 14.5 V17" />
        </g>
      );
    case 'industrial':
      return (
        <g fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 20 V11 L9 14 V11 L15 14 V8 H19 V20 Z" />
          <path d="M17 8 V4.5 H19.5 V8" fill="none" />
          <path d="M6.5 17 H8 M11 17 H12.5 M15.5 17 H17" fill="none" />
          <path d="M17.5 3 Q19.5 2 20.5 3.5" fill="none" />
        </g>
      );
    case 'hospital':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <rect x={4} y={4} width={16} height={16} rx={3} fill="currentColor" fillOpacity={0.14} />
          <path d="M12 7.8 V16.2 M7.8 12 H16.2" strokeWidth={2.2} />
        </g>
      );
    // Sci-Fi / Space stamps
    case 'spaceport':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3 C14.5 6 15.2 9.5 15 13 H9 C8.8 9.5 9.5 6 12 3 Z" fill="currentColor" fillOpacity={0.2} />
          <path d="M9 11 L6 14 V15.5 L9.3 14" />
          <path d="M15 11 L18 14 V15.5 L14.7 14" />
          <circle cx={12} cy={8.5} r={1.1} fill="currentColor" />
          <path d="M4 19.5 H20 M7 17 H17" />
        </g>
      );
    case 'orbital-station':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
          <circle cx={12} cy={12} r={7.2} strokeDasharray="3 2" />
          <circle cx={12} cy={12} r={2.8} fill="currentColor" fillOpacity={0.24} />
          <path d="M4.8 12 H9.2 M14.8 12 H19.2 M12 4.8 V9.2 M12 14.8 V19.2" />
          <rect x={3} y={10.5} width={2} height={3} fill="currentColor" />
          <rect x={19} y={10.5} width={2} height={3} fill="currentColor" />
        </g>
      );
    case 'beacon':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <circle cx={12} cy={7.5} r={1.6} fill="currentColor" />
          <path d="M8.5 5 Q6.5 7.5 8.5 10 M15.5 5 Q17.5 7.5 15.5 10" />
          <path d="M5.8 3.2 Q2.8 7.5 5.8 11.8 M18.2 3.2 Q21.2 7.5 18.2 11.8" />
          <path d="M12 9.1 L8 20 H16 Z" fill="currentColor" fillOpacity={0.14} />
          <path d="M9.5 16 H14.5" />
        </g>
      );
    case 'anomaly':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 4 A8 8 0 1 1 6.4 6.4" />
          <path d="M12 7.5 A4.5 4.5 0 1 1 8.8 15.2" />
          <path d="M12 10.5 A1.8 1.8 0 1 1 10.6 12.6" />
          <circle cx={12} cy={12} r={1.1} fill="currentColor" />
        </g>
      );
    case 'outpost':
      return (
        <g fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3.5 L19.5 7.8 V16.2 L12 20.5 L4.5 16.2 V7.8 Z" />
          <circle cx={12} cy={12} r={2.2} fill="none" />
          <path d="M12 3.5 V9.8 M19.5 16.2 L14 13.1 M4.5 16.2 L10 13.1" fill="none" />
        </g>
      );
    case 'sector-ring':
      return (
        <g fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
          <circle cx={12} cy={12} r={8.5} />
          <circle cx={12} cy={12} r={4.5} strokeOpacity={0.7} />
          <path d="M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22" />
          <circle cx={12} cy={12} r={1.2} fill="currentColor" />
        </g>
      );
  }
}

export function StampIcon({
  kind,
  className = 'h-4 w-4',
}: {
  kind: StampKind;
  className?: string;
}): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <StampGlyphPaths kind={kind} />
    </svg>
  );
}
