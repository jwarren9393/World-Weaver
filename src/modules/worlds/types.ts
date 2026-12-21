import type { SettingPackId } from './settingPacks';

export interface CalendarConfig {
  epochLabel: string;
  daysPerWeek: number;
  months: Array<{ name: string; days: number }>;
}

export const DEFAULT_CALENDAR_CONFIG: CalendarConfig = {
  epochLabel: 'Age of Stars',
  daysPerWeek: 7,
  months: [
    { name: 'Frostfall', days: 30 },
    { name: 'Thaw', days: 30 },
    { name: 'Bloom', days: 30 },
    { name: 'Highsun', days: 30 },
    { name: 'Harvest', days: 30 },
    { name: 'Dusk', days: 30 },
  ],
};

export interface WorldRecord {
  id: string;
  name: string;
  tagline: string;
  genreTone: string;
  worldSpine: string;
  artStylePrompt: string;
  calendar: CalendarConfig;
  defaultSkin: string;
  createdAt: number;
  updatedAt: number;
}

export type BranchStatus = 'canon' | 'active' | 'merged' | 'archived';

export interface TimelineBranchRecord {
  id: string;
  worldId: string;
  name: string;
  parentBranchId: string | null;
  forkDateOrder: number;
  status: BranchStatus;
  summary: string;
  createdAt: number;
}

export interface CreateWorldInput {
  name: string;
  tagline?: string;
  genreTone?: string;
  worldSpine?: string;
  artStylePrompt?: string;
  calendar?: CalendarConfig;
  defaultSkin?: string;
  settingPack?: SettingPackId;
}

export interface UpdateWorldInput {
  name?: string;
  tagline?: string;
  genreTone?: string;
  worldSpine?: string;
  artStylePrompt?: string;
  calendar?: CalendarConfig;
  defaultSkin?: string;
  settingPack?: SettingPackId;
}
