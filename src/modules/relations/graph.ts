import type {
  RelationEntitySummary,
  RelationshipGap,
  RelationshipRecord,
} from './types';

export function clampRelationshipScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-100, Math.min(100, Math.round(value)));
}

export function scoreToSentiment(score: number): {
  label: string;
  tone: 'success' | 'accent' | 'neutral' | 'warning' | 'danger';
  color: string;
} {
  const s = clampRelationshipScore(score);
  if (s >= 60) {
    return { label: 'Devoted / Allied', tone: 'success', color: '#2d6a4f' };
  }
  if (s >= 20) {
    return { label: 'Warm / Friendly', tone: 'accent', color: '#3a7d5c' };
  }
  if (s > -20) {
    return { label: 'Neutral / Wary', tone: 'neutral', color: '#8c6239' };
  }
  if (s > -60) {
    return { label: 'Strained / Rival', tone: 'warning', color: '#b5651d' };
  }
  return { label: 'Hostile / Nemesis', tone: 'danger', color: '#9e2a2b' };
}

export function computeCircularLayout(
  nodeIds: readonly string[],
  width: number,
  height: number,
  padding = 56,
): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const count = nodeIds.length;
  if (count === 0) return positions;

  const cx = width / 2;
  const cy = height / 2;

  if (count === 1) {
    const only = nodeIds[0];
    if (only) positions.set(only, { x: cx, y: cy });
    return positions;
  }

  const rx = Math.max(40, width / 2 - padding);
  const ry = Math.max(40, height / 2 - padding);
  const radius = Math.min(rx, ry);

  nodeIds.forEach((id, idx) => {
    const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count;
    positions.set(id, {
      x: cx + radius * Math.cos(angle),
      y: cy + radius * Math.sin(angle),
    });
  });

  return positions;
}

export function findRelationshipGaps(
  entities: readonly RelationEntitySummary[],
  relationships: readonly RelationshipRecord[],
  limit = 6,
): RelationshipGap[] {
  const eligible = entities.filter(
    (e) => e.entityType === 'faction' || e.entityType === 'character',
  );
  if (eligible.length < 2) return [];

  const canonicalKey = (ent: RelationEntitySummary) => ent.overridesEntityId ?? ent.id;
  const entityRootById = new Map<string, string>();
  for (const ent of entities) {
    const rootId = canonicalKey(ent);
    entityRootById.set(ent.id, rootId);
    entityRootById.set(rootId, rootId);
  }
  const connected = new Set<string>();
  for (const rel of relationships) {
    const srcRoot = entityRootById.get(rel.sourceEntityId) ?? rel.sourceEntityId;
    const tgtRoot = entityRootById.get(rel.targetEntityId) ?? rel.targetEntityId;
    connected.add(`${srcRoot}::${tgtRoot}`);
    connected.add(`${tgtRoot}::${srcRoot}`);
  }

  const gaps: RelationshipGap[] = [];
  for (let i = 0; i < eligible.length; i += 1) {
    const a = eligible[i];
    if (!a) continue;
    const keyA = canonicalKey(a);
    for (let j = i + 1; j < eligible.length; j += 1) {
      const b = eligible[j];
      if (!b) continue;
      const keyB = canonicalKey(b);
      if (keyA === keyB) continue;
      if (connected.has(`${keyA}::${keyB}`)) continue;

      const bothFactions = a.entityType === 'faction' && b.entityType === 'faction';
      const oneFaction = a.entityType === 'faction' || b.entityType === 'faction';
      const priority = bothFactions ? 3 : oneFaction ? 2 : 1;
      gaps.push({ entityA: a, entityB: b, priority });
    }
  }

  return gaps
    .sort((x, y) => y.priority - x.priority || x.entityA.name.localeCompare(y.entityA.name))
    .slice(0, Math.max(1, limit));
}
