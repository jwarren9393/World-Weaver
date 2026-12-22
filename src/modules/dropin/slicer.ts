import { listMapPins, listMaps, type MapPinRecord, type MapRecord } from '../atlas';
import { extractWikiLinkTargets, listEntities, type EntityRecord } from '../entities';
import { listPerspectivesForWorld } from '../knowledge';
import { listRelationships } from '../relations';
import { listEras, listEvents } from '../timeline';
import { getWorld, listBranches } from '../worlds';
import {
  canScopeSeePerspective,
  isEraActiveAtDate,
  isEventVisibleAtDate,
  isOrderActiveAtDate,
  toEntityDossier,
  toIndexCard,
  truncateText,
} from './scoping';
import type {
  DropInContextPacket,
  DropInScope,
  EntityDossier,
  IndexCard,
  PerspectiveAccessContext,
  ScopedEvent,
  ScopedPerspective,
  ScopedRelationship,
} from './types';

function addEntityToRootMaps(
  entity: EntityRecord,
  entityRootMap: Map<string, string>,
  entityByRootId: Map<string, EntityRecord>,
): string {
  const rootId = entity.overridesEntityId ?? entity.id;
  entityRootMap.set(entity.id, rootId);
  entityRootMap.set(rootId, rootId);
  entityByRootId.set(rootId, entity);
  return rootId;
}

function getPinDistanceSq(a: MapPinRecord, b: MapPinRecord): number {
  const dx = a.xNorm - b.xNorm;
  const dy = a.yNorm - b.yNorm;
  return dx * dx + dy * dy;
}

export async function assembleDropInContext(
  scope: DropInScope,
): Promise<DropInContextPacket> {
  const [world, branches, entities, eras, events, relationships, allPerspectives, maps, rawPins] =
    await Promise.all([
      getWorld(scope.worldId),
      listBranches(scope.worldId),
      listEntities(scope.worldId, scope.branchId),
      listEras(scope.worldId, scope.branchId),
      listEvents(scope.worldId, scope.branchId),
      listRelationships(scope.worldId, scope.branchId),
      listPerspectivesForWorld(scope.worldId, scope.branchId),
      scope.anchorMapId ? listMaps(scope.worldId) : Promise.resolve([] as MapRecord[]),
      scope.anchorMapId
        ? listMapPins(scope.anchorMapId, scope.branchId)
        : Promise.resolve([] as MapPinRecord[]),
    ]);

  const branch = branches.find((b) => b.id === scope.branchId) ?? null;

  const entityRootMap = new Map<string, string>();
  const entityByRootId = new Map<string, EntityRecord>();
  const entityByNameLower = new Map<string, EntityRecord>();

  for (const ent of entities) {
    addEntityToRootMaps(ent, entityRootMap, entityByRootId);
    entityByNameLower.set(ent.name.trim().toLowerCase(), ent);
    for (const alias of ent.aliases) {
      const key = alias.trim().toLowerCase();
      if (key && !entityByNameLower.has(key)) {
        entityByNameLower.set(key, ent);
      }
    }
  }

  const resolveRoot = (id: string | null | undefined): string | null => {
    if (!id) return null;
    return entityRootMap.get(id) ?? id;
  };

  // Anchor map & pins (filtered by anchorDateOrder)
  const anchorMap = scope.anchorMapId
    ? (maps.find((m) => m.id === scope.anchorMapId) ?? null)
    : null;

  let futurePinsCount = 0;
  const activePins: MapPinRecord[] = [];
  for (const pin of rawPins) {
    if (isOrderActiveAtDate(pin.validFromOrder, pin.validToOrder, scope.anchorDateOrder)) {
      activePins.push(pin);
    } else {
      futurePinsCount += 1;
    }
  }

  const anchorPin = scope.anchorPinId
    ? (activePins.find((p) => p.id === scope.anchorPinId || p.overridesPinId === scope.anchorPinId) ??
      null)
    : null;

  const anchorLocationRootId = resolveRoot(anchorPin?.entityId);
  const anchorLocationEntity = anchorLocationRootId
    ? (entityByRootId.get(anchorLocationRootId) ?? null)
    : null;
  const anchorLocation: EntityDossier | null = anchorLocationEntity
    ? toEntityDossier(anchorLocationEntity, 500)
    : null;

  const nearbyPins = anchorPin
    ? activePins
        .filter((p) => p.id !== anchorPin.id)
        .sort((a, b) => getPinDistanceSq(anchorPin, a) - getPinDistanceSq(anchorPin, b))
        .slice(0, 6)
    : activePins.slice(0, 6);

  // Active era
  const activeEra =
    eras.find((e) => isEraActiveAtDate(e.startOrder, e.endOrder, scope.anchorDateOrder)) ?? null;

  // Persona & Cast
  const personaRootId = resolveRoot(scope.personaEntityId);
  const personaEntity = personaRootId ? (entityByRootId.get(personaRootId) ?? null) : null;
  const persona = personaEntity ? toEntityDossier(personaEntity, 500) : null;

  const castRootIds = new Set<string>();
  const cast: EntityDossier[] = [];
  for (const rawId of scope.castEntityIds) {
    const rootId = resolveRoot(rawId);
    if (!rootId || castRootIds.has(rootId)) continue;
    if (rootId === personaRootId) continue;
    const ent = entityByRootId.get(rootId);
    if (!ent) continue;
    castRootIds.add(rootId);
    cast.push(toEntityDossier(ent, 650));
  }

  // Build PerspectiveAccessContext
  const accessCastIds = new Set<string>(castRootIds);
  if (personaRootId) accessCastIds.add(personaRootId);

  const accessFactionIds = new Set<string>();
  const accessRegionIds = new Set<string>();

  for (const rootId of accessCastIds) {
    const ent = entityByRootId.get(rootId);
    if (!ent) continue;
    if (ent.entityType === 'faction') accessFactionIds.add(rootId);
    if (ent.entityType === 'location') accessRegionIds.add(rootId);
  }
  if (anchorLocationRootId && entityByRootId.has(anchorLocationRootId)) {
    accessRegionIds.add(anchorLocationRootId);
  }

  // Filter relationships by anchorDateOrder and derive org-based faction memberships
  let futureRelCount = 0;
  const dateActiveRelationships = relationships.filter((rel) => {
    const ok = isOrderActiveAtDate(rel.validFromOrder, rel.validToOrder, scope.anchorDateOrder);
    if (!ok) futureRelCount += 1;
    return ok;
  });

  for (const rel of dateActiveRelationships) {
    if (rel.category !== 'org') continue;
    const srcRoot = resolveRoot(rel.sourceEntityId);
    const tgtRoot = resolveRoot(rel.targetEntityId);
    if (!srcRoot || !tgtRoot) continue;
    const srcEnt = entityByRootId.get(srcRoot);
    const tgtEnt = entityByRootId.get(tgtRoot);
    if (
      accessCastIds.has(srcRoot) &&
      tgtEnt?.entityType === 'faction' &&
      rel.targetToSourceScore >= 0 &&
      rel.sourceToTargetScore >= 0
    ) {
      accessFactionIds.add(tgtRoot);
    }
    if (
      accessCastIds.has(tgtRoot) &&
      srcEnt?.entityType === 'faction' &&
      rel.sourceToTargetScore >= 0 &&
      rel.targetToSourceScore >= 0
    ) {
      accessFactionIds.add(srcRoot);
    }
  }

  const focusRootIds = new Set<string>(accessCastIds);
  if (anchorLocationRootId && entityByRootId.has(anchorLocationRootId)) {
    focusRootIds.add(anchorLocationRootId);
  }

  const relevantRelationships = dateActiveRelationships.filter((rel) => {
    const srcRoot = resolveRoot(rel.sourceEntityId);
    const tgtRoot = resolveRoot(rel.targetEntityId);
    if (!srcRoot || !tgtRoot) return false;
    if (!entityByRootId.has(srcRoot) || !entityByRootId.has(tgtRoot)) return false;
    return focusRootIds.has(srcRoot) || focusRootIds.has(tgtRoot);
  });

  const activeRelationships: ScopedRelationship[] = relevantRelationships
    .slice(0, 12)
    .map((rel) => {
      const srcRoot = resolveRoot(rel.sourceEntityId);
      const tgtRoot = resolveRoot(rel.targetEntityId);
      return {
        id: rel.id,
        sourceName: (srcRoot && entityByRootId.get(srcRoot)?.name) || 'Unknown',
        targetName: (tgtRoot && entityByRootId.get(tgtRoot)?.name) || 'Unknown',
        category: rel.category,
        label: rel.label,
        sourceToTargetScore: rel.sourceToTargetScore,
        targetToSourceScore: rel.targetToSourceScore,
        bloodlineFlag: rel.bloodlineFlag,
        notes: rel.notes,
      };
    });

  // Filter events strictly up to anchorDateOrder
  let futureEventsCount = 0;
  const visibleEvents = events.filter((ev) => {
    const ok = isEventVisibleAtDate(ev.sortOrder, scope.anchorDateOrder);
    if (!ok) futureEventsCount += 1;
    return ok;
  });

  const scoredEvents = visibleEvents.map((ev) => {
    let relevance = 0;
    if (scope.anchorMapId && ev.mapId === scope.anchorMapId) relevance += 3;
    for (const pid of ev.participantEntityIds) {
      const pRoot = resolveRoot(pid);
      if (pRoot && focusRootIds.has(pRoot)) relevance += 4;
    }
    return { ev, relevance };
  });

  scoredEvents.sort((a, b) => {
    if (b.ev.sortOrder !== a.ev.sortOrder) return b.ev.sortOrder - a.ev.sortOrder;
    return b.relevance - a.relevance;
  });

  const selectedEvents = scoredEvents.slice(0, 8).map((s) => s.ev);
  const recentEventIds = new Set<string>();
  for (const e of selectedEvents) {
    recentEventIds.add(e.id);
    if (e.overridesEventId) recentEventIds.add(e.overridesEventId);
  }
  const eventById = new Map<string, typeof events[number]>();
  for (const e of events) {
    eventById.set(e.id, e);
    if (e.overridesEventId) eventById.set(e.overridesEventId, e);
  }

  const recentEvents: ScopedEvent[] = selectedEvents.map((ev) => ({
    id: ev.id,
    title: ev.title,
    dateLabel: ev.dateLabel,
    sortOrder: ev.sortOrder,
    track: ev.track,
    summary: truncateText(ev.summary || ev.body, 220),
    participantNames: ev.participantEntityIds
      .map((pid) => {
        const root = resolveRoot(pid);
        return root ? entityByRootId.get(root)?.name : undefined;
      })
      .filter((n): n is string => Boolean(n)),
  }));

  // 1-hop Neighborhood Zoom Lens (Index Cards)
  const neighborhoodRootIds = new Set<string>();
  const addNeighbor = (id: string | null | undefined) => {
    const root = resolveRoot(id);
    if (!root || focusRootIds.has(root)) return;
    if (!entityByRootId.has(root)) return;
    neighborhoodRootIds.add(root);
  };

  for (const rel of relevantRelationships) {
    addNeighbor(rel.sourceEntityId);
    addNeighbor(rel.targetEntityId);
  }
  for (const ev of selectedEvents) {
    for (const pid of ev.participantEntityIds) addNeighbor(pid);
  }
  for (const pin of nearbyPins) {
    addNeighbor(pin.entityId);
  }
  for (const rootId of focusRootIds) {
    const ent = entityByRootId.get(rootId);
    if (!ent) continue;
    const targets = extractWikiLinkTargets(`${ent.summary}\n${ent.body}`);
    for (const t of targets) {
      const targetEnt = entityByNameLower.get(t.trim().toLowerCase());
      if (targetEnt) addNeighbor(targetEnt.id);
    }
  }

  const neighborhoodCards: IndexCard[] = Array.from(neighborhoodRootIds)
    .slice(0, 12)
    .map((rootId) => toIndexCard(entityByRootId.get(rootId)!));

  // Filter perspectives strictly by Branch + Date + Cast/Faction/Region access
  const access: PerspectiveAccessContext = {
    castEntityIds: accessCastIds,
    castFactionIds: accessFactionIds,
    castRegionIds: accessRegionIds,
    allowObjectiveFacts: true,
  };

  const subjectScopeRootIds = new Set<string>([...focusRootIds, ...neighborhoodRootIds]);
  let hiddenPerspectivesCount = 0;
  const scopedPerspectives: ScopedPerspective[] = [];

  for (const p of allPerspectives) {
    if (!canScopeSeePerspective(p, scope.anchorDateOrder, access, entityRootMap)) {
      hiddenPerspectivesCount += 1;
      continue;
    }

    const subjEntityRoot = resolveRoot(p.subjectEntityId);
    const isAboutSubject =
      (subjEntityRoot !== null && subjectScopeRootIds.has(subjEntityRoot)) ||
      (p.subjectEventId !== null && recentEventIds.has(p.subjectEventId));

    if (!isAboutSubject) continue;

    const holderRoot = resolveRoot(p.holderEntityId);
    const subjectName = subjEntityRoot
      ? (entityByRootId.get(subjEntityRoot)?.name ?? 'Unknown')
      : p.subjectEventId
        ? (eventById.get(p.subjectEventId)?.title ?? 'Event')
        : 'World';

    scopedPerspectives.push({
      id: p.id,
      subjectEntityId: p.subjectEntityId,
      subjectEventId: p.subjectEventId,
      subjectName,
      perspectiveKind: p.perspectiveKind,
      holderEntityId: p.holderEntityId,
      holderName: holderRoot ? (entityByRootId.get(holderRoot)?.name ?? null) : null,
      confidence: p.confidence,
      claimSummary: p.claimSummary,
      claimBody: p.claimBody,
    });
  }

  return {
    scope,
    worldName: world?.name ?? 'Untitled World',
    genreTone: world?.genreTone ?? '',
    worldSpine: world?.worldSpine ?? '',
    branchName: branch?.name ?? 'Main Canon',
    branchSummary: branch?.summary ?? '',
    activeEra,
    anchorMap,
    anchorPin,
    anchorLocation,
    nearbyPins,
    persona,
    cast,
    neighborhoodCards,
    recentEvents,
    activeRelationships,
    perspectives: scopedPerspectives.slice(0, 14),
    librarianCards: [],
    excludedCounts: {
      futureEvents: futureEventsCount,
      futurePins: futurePinsCount,
      futureRelationships: futureRelCount,
      hiddenPerspectives: hiddenPerspectivesCount,
    },
  };
}
