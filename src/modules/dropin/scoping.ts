import type { EntityRecord } from '../entities';
import type { EntityPerspectiveRecord } from '../knowledge';
import type { DropInContextPacket, EntityDossier, IndexCard, PerspectiveAccessContext } from './types';

export function isOrderActiveAtDate(
  validFromOrder: number | null,
  validToOrder: number | null,
  anchorDateOrder: number | null,
): boolean {
  if (anchorDateOrder === null) return true;
  if (validFromOrder !== null && validFromOrder > anchorDateOrder) return false;
  if (validToOrder !== null && validToOrder < anchorDateOrder) return false;
  return true;
}

export function isEventVisibleAtDate(
  sortOrder: number,
  anchorDateOrder: number | null,
): boolean {
  if (anchorDateOrder === null) return true;
  return sortOrder <= anchorDateOrder;
}

export function isEraActiveAtDate(
  startOrder: number,
  endOrder: number | null,
  anchorDateOrder: number | null,
): boolean {
  if (anchorDateOrder === null) return false;
  if (startOrder > anchorDateOrder) return false;
  if (endOrder !== null && endOrder < anchorDateOrder) return false;
  return true;
}

function resolveHolderRootId(
  holderEntityId: string | null,
  entityRootMap: ReadonlyMap<string, string>,
): string | null {
  if (!holderEntityId) return null;
  return entityRootMap.get(holderEntityId) ?? holderEntityId;
}

/**
 * Strict 4D perspective gate:
 * 1. Rejects claims outside [validFromOrder, validToOrder] for anchorDateOrder.
 * 2. Never leaks unshared secrets (including objective secrets, which have no holder).
 * 3. Faction/region/character perspectives require the cast/persona/anchor to hold them.
 */
export function canScopeSeePerspective(
  perspective: Pick<
    EntityPerspectiveRecord,
    'perspectiveKind' | 'holderEntityId' | 'validFromOrder' | 'validToOrder' | 'confidence'
  >,
  anchorDateOrder: number | null,
  access: PerspectiveAccessContext,
  entityRootMap: ReadonlyMap<string, string>,
): boolean {
  if (!isOrderActiveAtDate(perspective.validFromOrder, perspective.validToOrder, anchorDateOrder)) {
    return false;
  }

  const holderRootId = resolveHolderRootId(perspective.holderEntityId, entityRootMap);

  if (perspective.confidence === 'secret') {
    switch (perspective.perspectiveKind) {
      case 'objective':
        return false;
      case 'character':
        return holderRootId !== null && access.castEntityIds.has(holderRootId);
      case 'faction':
        return holderRootId !== null && access.castFactionIds.has(holderRootId);
      case 'region':
        return holderRootId !== null && access.castRegionIds.has(holderRootId);
    }
  }

  switch (perspective.perspectiveKind) {
    case 'objective':
      return access.allowObjectiveFacts;
    case 'character':
      return holderRootId !== null && access.castEntityIds.has(holderRootId);
    case 'faction':
      return holderRootId !== null && access.castFactionIds.has(holderRootId);
    case 'region':
      return holderRootId !== null && access.castRegionIds.has(holderRootId);
  }
}

export function truncateText(text: string, maxChars: number): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean.length <= maxChars) return clean;
  if (maxChars <= 1) return clean.slice(0, maxChars);
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

export function toIndexCard(entity: EntityRecord, maxChars = 240): IndexCard {
  const rootId = entity.overridesEntityId ?? entity.id;
  const rawSummary = entity.summary.trim() || entity.body.trim();
  return {
    id: entity.id,
    rootId,
    name: entity.name,
    entityType: entity.entityType,
    summary: truncateText(rawSummary || `${entity.entityType} entry`, maxChars),
  };
}

export function toEntityDossier(entity: EntityRecord, maxBodyChars = 700): EntityDossier {
  const card = toIndexCard(entity, 240);
  const nonEmptyFields: Record<string, string> = {};
  for (const [key, val] of Object.entries(entity.fields)) {
    if (val.trim()) {
      nonEmptyFields[key] = truncateText(val, 200);
    }
  }
  return {
    ...card,
    aliases: entity.aliases,
    bodyExcerpt: entity.body.trim() ? truncateText(entity.body, maxBodyChars) : '',
    fields: nonEmptyFields,
  };
}

function formatDossierLines(dossier: EntityDossier, labelPrefix = ''): string {
  const lines: string[] = [];
  const aliasNote = dossier.aliases.length > 0 ? ` (aka ${dossier.aliases.join(', ')})` : '';
  lines.push(`${labelPrefix}${dossier.name} [${dossier.entityType}]${aliasNote}: ${dossier.summary}`);
  for (const [k, v] of Object.entries(dossier.fields)) {
    lines.push(`  - ${k.replace(/_/g, ' ')}: ${v}`);
  }
  if (dossier.bodyExcerpt) {
    lines.push(`  Notes: ${dossier.bodyExcerpt}`);
  }
  return lines.join('\n');
}

export function formatDropInContextForPrompt(
  packet: DropInContextPacket,
  options?: { maxChars?: number },
): string {
  const maxChars = options?.maxChars ?? 6500;
  const sections: string[] = [];

  const spineLines = [`World: ${packet.worldName}`];
  if (packet.genreTone) spineLines.push(`Tone: ${packet.genreTone}`);
  spineLines.push(`Branch: ${packet.branchName}${packet.branchSummary ? ` — ${packet.branchSummary}` : ''}`);
  if (packet.worldSpine) spineLines.push(`World Spine:\n${truncateText(packet.worldSpine, 900)}`);
  sections.push(spineLines.join('\n'));

  const anchorLines: string[] = [];
  if (packet.anchorMap) anchorLines.push(`Map: ${packet.anchorMap.title}`);
  if (packet.anchorPin) anchorLines.push(`Pin: ${packet.anchorPin.label || 'Pinned location'}`);
  if (packet.scope.anchorDateOrder !== null) {
    const eraText = packet.activeEra ? ` (${packet.activeEra.name})` : '';
    anchorLines.push(`Timeline Date Order: ${packet.scope.anchorDateOrder}${eraText}`);
  } else if (packet.activeEra) {
    anchorLines.push(`Era: ${packet.activeEra.name}`);
  }
  if (packet.anchorLocation) {
    anchorLines.push(formatDossierLines(packet.anchorLocation, 'Setting: '));
  }
  if (packet.nearbyPins.length > 0) {
    anchorLines.push(
      `Nearby Landmarks: ${packet.nearbyPins.map((p) => p.label || p.icon).join(', ')}`,
    );
  }
  if (anchorLines.length > 0) {
    sections.push(`Scene Anchor:\n${anchorLines.join('\n')}`);
  }

  if (packet.persona) {
    sections.push(`Player Persona:\n${formatDossierLines(packet.persona)}`);
  }

  if (packet.cast.length > 0) {
    sections.push(
      `Active Cast:\n${packet.cast.map((c) => formatDossierLines(c, '• ')).join('\n')}`,
    );
  }

  if (packet.neighborhoodCards.length > 0) {
    sections.push(
      `Nearby & Related (Index Cards):\n${packet.neighborhoodCards
        .map((c) => `- ${c.name} [${c.entityType}]: ${c.summary}`)
        .join('\n')}`,
    );
  }

  if (packet.recentEvents.length > 0) {
    sections.push(
      `Recent History (up to current date):\n${packet.recentEvents
        .map((ev) => {
          const dateStr = ev.dateLabel ? `${ev.dateLabel} (#${ev.sortOrder})` : `#${ev.sortOrder}`;
          const castStr = ev.participantNames.length > 0 ? ` [${ev.participantNames.join(', ')}]` : '';
          return `- [${dateStr}] ${ev.title}${castStr}: ${ev.summary}`;
        })
        .join('\n')}`,
    );
  }

  if (packet.activeRelationships.length > 0) {
    sections.push(
      `Active Relationships:\n${packet.activeRelationships
        .map((r) => {
          const label = r.label ? ` (${r.label})` : '';
          const blood = r.bloodlineFlag ? ` [${r.bloodlineFlag}]` : '';
          return `- ${r.sourceName} ↔ ${r.targetName} [${r.category}${blood}]${label}: ${r.sourceToTargetScore} / ${r.targetToSourceScore}${r.notes ? ` — ${truncateText(r.notes, 120)}` : ''}`;
        })
        .join('\n')}`,
    );
  }

  if (packet.perspectives.length > 0) {
    sections.push(
      `In-World Perspectives:\n${packet.perspectives
        .map((p) => {
          const holder = p.holderName ?? p.perspectiveKind;
          return `- [${p.confidence} | ${holder}] on ${p.subjectName}: ${p.claimSummary}${p.claimBody ? ` — ${truncateText(p.claimBody, 180)}` : ''}`;
        })
        .join('\n')}`,
    );
  }

  if (packet.librarianCards.length > 0) {
    sections.push(
      `Retrieved Lore:\n${packet.librarianCards.map((c) => formatDossierLines(c, '• ')).join('\n')}`,
    );
  }

  const joined = sections.join('\n\n');
  if (joined.length <= maxChars) return joined;
  return `${joined.slice(0, Math.max(0, maxChars - 1)).trimEnd()}…`;
}
