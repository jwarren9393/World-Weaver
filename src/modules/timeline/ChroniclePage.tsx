import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Compass,
  Eye,
  GitBranch,
  GitFork,
  History,
  Layers,
  Pencil,
  Plus,
  ScrollText,
  Trash2,
  X,
} from 'lucide-react';
import { dbClient, type BatchStatement } from '../../core/db';
import { listMaps, type MapRecord } from '../atlas';
import {
  createEntity,
  listEntities,
  updateEntity,
  type EntityRecord,
  type EntityStatus,
  type EntityType,
} from '../entities';
import {
  generateCompetingTruthProposals,
  simulateHistory,
} from '../generators';
import {
  createPerspective,
  deletePerspective,
  listPerspectivesForEvent,
  updatePerspective,
  type EntityPerspectiveRecord,
} from '../knowledge';
import {
  createRelationship,
  listRelationships,
  RelationsView,
  updateRelationship,
} from '../relations';
import { useWorld } from '../worlds';
import { Badge, Button, Card, ProposalSheet, type ProposalItem } from '../../shared';
import { BranchManagerModal } from './BranchManagerModal';
import { EraModal } from './EraModal';
import { EventModal } from './EventModal';
import {
  SimulateHistoryModal,
  type SimulateHistoryOptions,
} from './SimulateHistoryModal';
import {
  createEra,
  createEvent,
  deleteEra,
  deleteEvent,
  listEras,
  listEvents,
  listEventTracks,
  updateEra,
  updateEvent,
} from './repository';
import type { CreateEraInput, CreateEventInput, EraRecord, EventRecord } from './types';

type ChronicleTab = 'timeline' | 'relations';

export function ChroniclePage(): React.JSX.Element {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    activeWorld,
    branches,
    activeBranch,
    activeSettingPack,
    createWorld,
    selectBranch,
    refreshBranches,
  } = useWorld();
  const [quickWorldName, setQuickWorldName] = useState('');
  const [creatingWorld, setCreatingWorld] = useState(false);
  const [worldCreateError, setWorldCreateError] = useState<string | null>(null);

  const [tab, setTab] = useState<ChronicleTab>(() =>
    searchParams.get('tab') === 'relations' ? 'relations' : 'timeline',
  );

  const [eras, setEras] = useState<EraRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [maps, setMaps] = useState<MapRecord[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [eraFilter, setEraFilter] = useState<string>('all');
  const [trackFilter, setTrackFilter] = useState<string>('all');
  const [scrubDateOrder, setScrubDateOrder] = useState<number | null>(null);

  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [eraModalOpen, setEraModalOpen] = useState(false);
  const [editingEra, setEditingEra] = useState<EraRecord | null>(null);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null);
  const [truthProposalOpen, setTruthProposalOpen] = useState(false);
  const [truthProposalItems, setTruthProposalItems] = useState<ProposalItem[]>([]);
  const [truthNotice, setTruthNotice] = useState<string | null>(null);
  const [expandedEventPerspId, setExpandedEventPerspId] = useState<string | null>(null);
  const [eventPerspectives, setEventPerspectives] = useState<EntityPerspectiveRecord[]>([]);
  const [eventPerspLoading, setEventPerspLoading] = useState(false);
  const [editingPerspId, setEditingPerspId] = useState<string | null>(null);
  const [editingPerspSummary, setEditingPerspSummary] = useState('');
  const [editingPerspBody, setEditingPerspBody] = useState('');

  const loadEventPerspectives = useCallback(
    async (canonicalEventId: string) => {
      if (!activeWorld || !activeBranch) return;
      setEventPerspLoading(true);
      try {
        const list = await listPerspectivesForEvent(
          activeWorld.id,
          activeBranch.id,
          canonicalEventId,
        );
        setEventPerspectives(list);
      } finally {
        setEventPerspLoading(false);
      }
    },
    [activeWorld, activeBranch],
  );
  const [simModalOpen, setSimModalOpen] = useState(false);
  const [simProposalOpen, setSimProposalOpen] = useState(false);
  const [simProposalItems, setSimProposalItems] = useState<ProposalItem[]>([]);

  const filterMapId = searchParams.get('map');
  const filterPinId = searchParams.get('pin');
  const filterEntityId = searchParams.get('entity');

  const refreshReqRef = useRef(0);
  const refreshAll = useCallback(async () => {
    const reqId = ++refreshReqRef.current;
    if (!activeWorld || !activeBranch) {
      setEras([]);
      setEvents([]);
      setMaps([]);
      setEntities([]);
      return;
    }
    setLoading(true);
    try {
      const [worldEras, worldEvents, worldMaps, worldEntities] = await Promise.all([
        listEras(activeWorld.id, activeBranch.id),
        listEvents(activeWorld.id, activeBranch.id),
        listMaps(activeWorld.id),
        listEntities(activeWorld.id, activeBranch.id),
      ]);
      if (reqId !== refreshReqRef.current) return;
      setEras(worldEras);
      setEvents(worldEvents);
      setMaps(worldMaps);
      setEntities(worldEntities);
    } finally {
      if (reqId === refreshReqRef.current) {
        setLoading(false);
      }
    }
  }, [activeWorld, activeBranch]);

  useEffect(() => {
    setEraFilter('all');
    setTrackFilter('all');
    setScrubDateOrder(null);
  }, [activeWorld?.id]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const entityMap = useMemo(() => {
    const map = new Map<string, EntityRecord>();
    for (const ent of entities) {
      map.set(ent.overridesEntityId ?? ent.id, ent);
      map.set(ent.id, ent);
    }
    return map;
  }, [entities]);

  const mapTitleById = useMemo(
    () => new Map(maps.map((m) => [m.id, m.title])),
    [maps],
  );

  const eraById = useMemo(() => {
    const map = new Map<string, EraRecord>();
    for (const e of eras) {
      if (e.overridesEraId) map.set(e.overridesEraId, e);
      map.set(e.id, e);
    }
    return map;
  }, [eras]);

  const tracks = useMemo(() => listEventTracks(events), [events]);

  const dateBounds = useMemo(() => {
    if (events.length === 0) return null;
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const ev of events) {
      if (ev.sortOrder < min) min = ev.sortOrder;
      const end = ev.endSortOrder ?? ev.sortOrder;
      if (end > max) max = end;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
    return { min, max: Math.max(min + 1, max) };
  }, [events]);

  useEffect(() => {
    if (dateBounds && scrubDateOrder === null) {
      setScrubDateOrder(dateBounds.min);
    } else if (!dateBounds) {
      setScrubDateOrder(null);
    }
  }, [dateBounds, scrubDateOrder]);

  const filteredEvents = useMemo(() => {
    return events.filter((ev) => {
      if (eraFilter !== 'all') {
        const selectedEra = eraById.get(eraFilter);
        const canonicalEraId = selectedEra?.overridesEraId ?? eraFilter;
        const evEraId = ev.eraId ? (eraById.get(ev.eraId)?.overridesEraId ?? ev.eraId) : null;
        if (evEraId !== canonicalEraId && ev.eraId !== eraFilter) return false;
      }
      if (trackFilter !== 'all' && ev.track !== trackFilter) return false;
      if (filterMapId && ev.mapId !== filterMapId) return false;
      if (filterEntityId) {
        const canonicalTarget = entityMap.get(filterEntityId)?.overridesEntityId ?? filterEntityId;
        const matchesParticipant =
          ev.participantEntityIds.includes(filterEntityId) ||
          ev.participantEntityIds.includes(canonicalTarget);
        if (!matchesParticipant) return false;
      }
      return true;
    });
  }, [events, eraFilter, trackFilter, filterMapId, filterEntityId, entityMap]);

  const eventsByTrack = useMemo(() => {
    const grouped = new Map<string, EventRecord[]>();
    for (const ev of filteredEvents) {
      const key = ev.track || 'main';
      const list = grouped.get(key) ?? [];
      list.push(ev);
      grouped.set(key, list);
    }
    return Array.from(grouped.entries());
  }, [filteredEvents]);

  const handleSaveEra = async (input: CreateEraInput, existingId?: string) => {
    if (!activeBranch) return;
    if (existingId) {
      await updateEra(existingId, input, activeBranch.id);
    } else {
      await createEra(input);
    }
    await refreshAll();
  };

  const handleDeleteEra = async (eraId: string) => {
    if (!activeBranch) return;
    await deleteEra(eraId, activeBranch.id);
    if (eraFilter === eraId) setEraFilter('all');
    await refreshAll();
  };

  const handleSaveEvent = async (input: CreateEventInput, existingId?: string) => {
    if (!activeBranch) return;
    if (existingId) {
      await updateEvent(existingId, input, activeBranch.id);
    } else {
      await createEvent(input);
    }
    await refreshAll();
  };

  const handleDeleteEvent = async (eventId: string) => {
    if (!activeBranch) return;
    await deleteEvent(eventId, activeBranch.id);
    await refreshAll();
  };

  const handleRollHistory = async (opts: SimulateHistoryOptions) => {
    if (!activeWorld || !activeBranch) return;
    const branchRelationships = await listRelationships(activeWorld.id, activeBranch.id);
    const result = simulateHistory({
      entities: entities.map((e) => ({
        id: e.id,
        overridesEntityId: e.overridesEntityId,
        name: e.name,
        entityType: e.entityType,
        status: e.status,
        summary: e.summary,
        fields: e.fields,
        aliases: e.aliases,
      })),
      eras: eras.map((er) => ({
        id: er.id,
        name: er.name,
        startOrder: er.startOrder,
        endOrder: er.endOrder,
      })),
      events: events.map((ev) => ({
        id: ev.id,
        title: ev.title,
        sortOrder: ev.sortOrder,
        track: ev.track,
      })),
      relationships: branchRelationships.map((r) => ({
        id: r.id,
        overridesRelationshipId: r.overridesRelationshipId,
        sourceEntityId: r.sourceEntityId,
        targetEntityId: r.targetEntityId,
        category: r.category,
        label: r.label,
        sourceToTargetScore: r.sourceToTargetScore,
        targetToSourceScore: r.targetToSourceScore,
        notes: r.notes,
      })),
      packId: activeSettingPack.id,
      startOrder: opts.startOrder,
      stepYears: opts.stepYears,
      intensity: opts.intensity,
      seed: opts.seed,
      seedStarterCastIfEmpty: opts.seedStarterCastIfEmpty,
      includeCompetingTruths: opts.includeCompetingTruths,
    });
    setSimProposalItems(result.proposals);
    setSimProposalOpen(true);
  };

  const applyHistoryProposals = async (resolved: ProposalItem[]) => {
    if (!activeWorld || !activeBranch) return;

    const nameToEntityId = new Map<string, string>();
    for (const ent of entities) {
      nameToEntityId.set(ent.name.toLowerCase(), ent.overridesEntityId ?? ent.id);
    }

    let createdEntities = 0;
    let updatedEntities = 0;
    let createdEvents = 0;
    let changedRels = 0;
    let createdPerspectives = 0;

    // 1. Create starter entities first so events/relationships can link to them
    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (item.proposalKind !== 'create_entity' || !item.entityPayload) continue;
      const ep = item.entityPayload;
      if (!ep.name.trim()) continue;
      const created = await createEntity({
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        entityType: (ep.entityType as EntityType) || 'character',
        name: ep.name.trim(),
        status: (ep.status as EntityStatus) || 'draft',
        summary: ep.summary,
        body: ep.body,
        fields: ep.fields,
        tags: ep.tags,
        aliases: ep.aliases,
      });
      nameToEntityId.set(created.name.toLowerCase(), created.overridesEntityId ?? created.id);
      createdEntities += 1;
    }

    // 2. Apply mortality/status edits strictly into activeBranch
    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (item.proposalKind !== 'edit_entity' || !item.entityPayload || !item.targetEntityId) continue;
      const ep = item.entityPayload;
      const existing = entities.find(
        (e) => (e.overridesEntityId ?? e.id) === item.targetEntityId || e.id === item.targetEntityId,
      );
      await updateEntity(
        item.targetEntityId,
        {
          status: (ep.status as EntityStatus) || existing?.status || 'retired',
          fields: { ...(existing?.fields ?? {}), ...ep.fields },
        },
        activeBranch.id,
      );
      updatedEntities += 1;
    }

    // 3. Create simulated events
    const eventTitleToId = new Map<string, string>();
    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (item.proposalKind !== 'create_event' || !item.eventPayload) continue;
      const evp = item.eventPayload;
      const participantIds = evp.participantNames
        .map((n) => nameToEntityId.get(n.toLowerCase()))
        .filter((id): id is string => Boolean(id));
      const createdEv = await createEvent({
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        track: evp.track || 'main',
        title: evp.title,
        dateLabel: evp.dateLabel,
        sortOrder: evp.sortOrder,
        summary: evp.summary,
        body: evp.body,
        participantEntityIds: Array.from(new Set(participantIds)),
      });
      eventTitleToId.set(evp.title.toLowerCase(), createdEv.id);
      createdEvents += 1;
    }

    // 4. Create or update relationships strictly into activeBranch
    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      const rp = item.relationshipPayload;
      if (!rp) continue;

      if (item.proposalKind === 'update_relationship' && item.targetRelationshipId) {
        await updateRelationship(
          item.targetRelationshipId,
          {
            label: rp.label,
            sourceToTargetScore: rp.sourceToTargetScore,
            targetToSourceScore: rp.targetToSourceScore,
            notes: rp.notes,
          },
          activeBranch.id,
        );
        changedRels += 1;
      } else if (item.proposalKind === 'create_relationship') {
        const srcId = rp.sourceEntityId ?? nameToEntityId.get(rp.sourceName.toLowerCase());
        const dstId = rp.targetEntityId ?? nameToEntityId.get(rp.targetName.toLowerCase());
        if (!srcId || !dstId || srcId === dstId) continue;
        await createRelationship({
          worldId: activeWorld.id,
          branchId: activeBranch.id,
          sourceEntityId: srcId,
          targetEntityId: dstId,
          category: rp.category,
          label: rp.label,
          sourceToTargetScore: rp.sourceToTargetScore,
          targetToSourceScore: rp.targetToSourceScore,
          bloodlineFlag: rp.bloodlineFlag ?? null,
          validFromOrder: rp.validFromOrder ?? null,
          validToOrder: rp.validToOrder ?? null,
          notes: rp.notes,
        });
        changedRels += 1;
      }
    }

    // 5. Optional Competing Truth perspectives
    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (item.proposalKind !== 'create_perspective' || !item.perspectivePayload) continue;
      const pp = item.perspectivePayload;
      if (!pp.claimSummary.trim()) continue;
      const resolvedEventId = eventTitleToId.get(pp.subjectName.toLowerCase()) ?? null;
      if (!resolvedEventId) continue;
      await createPerspective({
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        subjectEntityId: null,
        subjectEventId: resolvedEventId,
        perspectiveKind: pp.perspectiveKind,
        holderEntityId:
          pp.perspectiveKind === 'objective' ? null : (pp.holderEntityId ?? null),
        claimSummary: pp.claimSummary,
        claimBody: pp.claimBody,
        confidence: pp.confidence,
      });
      createdPerspectives += 1;
    }

    await refreshAll();
    const parts: string[] = [];
    if (createdEvents > 0) parts.push(`${createdEvents} events`);
    if (createdEntities > 0) parts.push(`${createdEntities} entries`);
    if (updatedEntities > 0) parts.push(`${updatedEntities} updates`);
    if (changedRels > 0) parts.push(`${changedRels} links`);
    if (createdPerspectives > 0) parts.push(`${createdPerspectives} truths`);
    if (parts.length > 0) {
      setTruthNotice(`Applied simulation: ${parts.join(', ')}.`);
      window.setTimeout(() => setTruthNotice(null), 4000);
    }
  };

  const clearAtlasLinkFilters = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('map');
    next.delete('pin');
    next.delete('entity');
    setSearchParams(next, { replace: true });
  };

  const handleQuickCreateWorld = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingWorld) return;
    setCreatingWorld(true);
    setWorldCreateError(null);
    try {
      await createWorld({ name: quickWorldName.trim() || 'New World' });
      setQuickWorldName('');
    } catch (err) {
      setWorldCreateError(err instanceof Error ? err.message : 'Failed to create world.');
    } finally {
      setCreatingWorld(false);
    }
  };

  if (!activeWorld || !activeBranch) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <Card elevated className="space-y-4 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
            <ScrollText className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="font-literary text-xl font-semibold">The Chronicle</h2>
            <p className="text-sm text-[var(--ww-text-muted)]">
              Create or select a world below to chart eras, parallel tracks, alternate timelines, and relationships.
            </p>
          </div>
          {worldCreateError && (
            <div className="mx-auto max-w-md rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2 text-sm text-[var(--ww-danger)]">
              {worldCreateError}
            </div>
          )}
          <form
            onSubmit={(e) => void handleQuickCreateWorld(e)}
            className="mx-auto flex max-w-md flex-col gap-2.5 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              aria-label="World name"
              value={quickWorldName}
              onChange={(e) => setQuickWorldName(e.target.value)}
              placeholder="World name (e.g. The Shattered Reach)"
              disabled={creatingWorld}
              className="min-w-0 flex-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
            <Button type="submit" variant="primary" disabled={creatingWorld} className="shrink-0">
              <Plus className="h-4 w-4" />
              {creatingWorld ? 'Creating…' : 'Create World'}
            </Button>
          </form>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Top Bar: Mode Tabs + Branch / Era / Event Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-1">
          <button
            type="button"
            onClick={() => setTab('timeline')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'timeline'
                ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" /> Timeline
          </button>
          <button
            type="button"
            onClick={() => setTab('relations')}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              tab === 'relations'
                ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
            }`}
          >
            <GitFork className="h-3.5 w-3.5" /> Relations
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setBranchModalOpen(true)}
          >
            <GitBranch className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
            <span>Branches ({branches.length})</span>
          </Button>
          {tab === 'timeline' && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setSimModalOpen(true)}
                title="Advance time with the 100% offline causal history simulator"
              >
                <History className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                <span>Simulate History</span>
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditingEra(null);
                  setEraModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Era
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setEditingEvent(null);
                  setEventModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Event
              </Button>
            </>
          )}
        </div>
      </div>

      {tab === 'relations' ? (
        <RelationsView
          worldId={activeWorld.id}
          worldName={activeWorld.name}
          worldSpine={activeWorld.worldSpine}
          branchId={activeBranch.id}
          settingPackId={activeSettingPack.id}
          entities={entities.map((e) => ({
            id: e.id,
            overridesEntityId: e.overridesEntityId,
            name: e.name,
            entityType: e.entityType,
            summary: e.summary,
          }))}
          onNavigateEntity={(id) => navigate(`/wiki?entity=${id}`)}
          onEntitiesChanged={refreshAll}
        />
      ) : (
        <div className="space-y-5">
          {/* Active Atlas / Pin Filter Banner */}
          {(filterMapId || filterPinId || filterEntityId) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-surface-elevated)] px-4 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[var(--ww-text)]">Filtered from Atlas:</span>
                {filterMapId && (
                  <Badge tone="accent">
                    Map: {mapTitleById.get(filterMapId) ?? 'Selected Map'}
                  </Badge>
                )}
                {filterEntityId && (
                  <Badge tone="neutral">
                    Entry: {entityMap.get(filterEntityId)?.name ?? 'Linked Entry'}
                  </Badge>
                )}
              </div>
              <button
                type="button"
                onClick={clearAtlasLinkFilters}
                className="flex items-center gap-1 text-[var(--ww-accent)] hover:underline cursor-pointer"
              >
                <X className="h-3.5 w-3.5" /> Clear filter
              </button>
            </div>
          )}

          {/* Eras Strip */}
          {eras.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                  Eras
                </h3>
                {eraFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setEraFilter('all')}
                    className="text-xs text-[var(--ww-accent)] hover:underline cursor-pointer"
                  >
                    Show all eras
                  </button>
                )}
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {eras.map((era) => {
                  const isSelected = eraFilter === era.id;
                  return (
                    <div
                      key={era.id}
                      className={`flex items-start justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                        isSelected
                          ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/10'
                          : 'border-[var(--ww-border)] bg-[var(--ww-surface)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setEraFilter((prev) => (prev === era.id ? 'all' : era.id))
                        }
                        className="min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: era.color }}
                          />
                          <span className="truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
                            {era.name}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--ww-text-muted)]">
                          Order {era.startOrder}
                          {era.endOrder !== null ? ` – ${era.endOrder}` : ' – ongoing'}
                        </p>
                        {era.summary && (
                          <p className="mt-1 line-clamp-2 text-[11px] text-[var(--ww-text-muted)]">
                            {era.summary}
                          </p>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEra(era);
                          setEraModalOpen(true);
                        }}
                        title="Edit Era"
                        className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Two-Way Atlas Date Scrubber + Track Filter */}
          {(dateBounds || tracks.length > 1) && (
            <Card className="flex flex-wrap items-center justify-between gap-4 py-3">
              {dateBounds && scrubDateOrder !== null ? (
                <div className="flex min-w-[220px] flex-1 items-center gap-3">
                  <span className="text-xs font-medium text-[var(--ww-text-muted)]">
                    Scrub Date:
                  </span>
                  <input
                    type="range"
                    min={dateBounds.min}
                    max={dateBounds.max}
                    value={scrubDateOrder}
                    onChange={(e) => setScrubDateOrder(Number(e.target.value))}
                    className="flex-1 accent-[var(--ww-accent)]"
                  />
                  <span className="w-12 text-right font-mono text-xs font-semibold text-[var(--ww-text)]">
                    {scrubDateOrder}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate(`/atlas?date=${scrubDateOrder}`)}
                    title="Filter Atlas pins and borders at this date"
                  >
                    <Compass className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                    <span className="hidden sm:inline">Open Atlas at Date</span>
                  </Button>
                </div>
              ) : (
                <div />
              )}

              {tracks.length > 1 && (
                <div className="flex items-center gap-2 text-xs">
                  <Layers className="h-3.5 w-3.5 text-[var(--ww-text-muted)]" />
                  <select
                    aria-label="Filter by track"
                    value={trackFilter}
                    onChange={(e) => setTrackFilter(e.target.value)}
                    className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1 text-xs text-[var(--ww-text)]"
                  >
                    <option value="all">All tracks</option>
                    {tracks.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </Card>
          )}

          {/* Parallel Track Event Lanes */}
          {loading ? (
            <p className="py-8 text-center text-xs text-[var(--ww-text-muted)]">
              Loading chronicle…
            </p>
          ) : filteredEvents.length === 0 ? (
            <Card elevated className="space-y-3 py-12 text-center">
              <ScrollText className="mx-auto h-7 w-7 text-[var(--ww-accent)]" />
              <h3 className="font-literary text-lg font-semibold">
                No Chronicle Events Yet
              </h3>
              <p className="mx-auto max-w-md text-sm text-[var(--ww-text-muted)]">
                Add eras and historical events across parallel tracks, or fork an alternate timeline branch to explore &ldquo;what-if&rdquo; scenarios.
              </p>
              <div className="flex justify-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setEditingEra(null);
                    setEraModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Era
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingEvent(null);
                    setEventModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Event
                </Button>
              </div>
            </Card>
          ) : (
            <div className="space-y-5">
              {eventsByTrack.map(([trackName, trackEvents]) => (
                <section key={trackName} className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <Badge tone="neutral">{trackName}</Badge>
                    <span className="text-xs text-[var(--ww-text-muted)]">
                      {trackEvents.length} {trackEvents.length === 1 ? 'event' : 'events'}
                    </span>
                  </div>

                  <div className="space-y-2.5 border-l-2 border-[var(--ww-border)] pl-4">
                    {trackEvents.map((ev) => {
                      const era = ev.eraId ? eraById.get(ev.eraId) : undefined;
                      const mapTitle = ev.mapId ? mapTitleById.get(ev.mapId) : undefined;

                      return (
                        <div
                          key={ev.id}
                          className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-[var(--ww-accent)]">
                                  {ev.dateLabel || `#${ev.sortOrder}`}
                                </span>
                                <h4 className="font-literary text-base font-semibold text-[var(--ww-text)]">
                                  {ev.title}
                                </h4>
                                {era && <Badge tone="neutral">{era.name}</Badge>}
                                {ev.overridesEventId !== null && (
                                  <Badge tone="warning">Modified in branch</Badge>
                                )}
                              </div>
                              {ev.summary && (
                                <p className="text-sm text-[var(--ww-text)]">{ev.summary}</p>
                              )}
                              {ev.body && (
                                <p className="ww-reading-prose whitespace-pre-wrap text-xs text-[var(--ww-text-muted)]">
                                  {ev.body}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5">
                              {ev.mapId && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    navigate(`/atlas?map=${ev.mapId}&date=${ev.sortOrder}`)
                                  }
                                  title={`View on ${mapTitle ?? 'Atlas'}`}
                                >
                                  <Compass className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                                  <span className="hidden sm:inline">View on Atlas</span>
                                </Button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const canonicalEvId = ev.overridesEventId ?? ev.id;
                                  if (expandedEventPerspId === canonicalEvId) {
                                    setExpandedEventPerspId(null);
                                    setEditingPerspId(null);
                                  } else {
                                    setExpandedEventPerspId(canonicalEvId);
                                    setEditingPerspId(null);
                                    void loadEventPerspectives(canonicalEvId);
                                  }
                                }}
                                title="View competing truth perspectives for this event"
                                className={`rounded-lg p-1.5 cursor-pointer ${
                                  expandedEventPerspId === (ev.overridesEventId ?? ev.id)
                                    ? 'bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                                    : 'text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-accent)]'
                                }`}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const items = generateCompetingTruthProposals({
                                    subject: {
                                      id: ev.overridesEventId ?? ev.id,
                                      name: ev.title,
                                      kind: 'event',
                                      summary: ev.summary,
                                    },
                                    packId: activeSettingPack.id,
                                    holders: entities.map((e) => ({
                                      id: e.overridesEntityId ?? e.id,
                                      name: e.name,
                                      entityType: e.entityType,
                                      summary: e.summary,
                                      aliases: e.aliases,
                                    })),
                                    count: 4,
                                  });
                                  setTruthProposalItems(items);
                                  setTruthProposalOpen(true);
                                }}
                                title="Generate offline competing perspectives for this event"
                                className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-accent)] cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEvent(ev);
                                  setEventModalOpen(true);
                                }}
                                title="Edit event"
                                className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {expandedEventPerspId === (ev.overridesEventId ?? ev.id) && (
                            <div className="mt-3 space-y-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-3 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold uppercase tracking-wide text-[11px] text-[var(--ww-text-muted)]">
                                  Competing Truths &amp; Perspectives
                                </span>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => {
                                    const items = generateCompetingTruthProposals({
                                      subject: {
                                        id: ev.overridesEventId ?? ev.id,
                                        name: ev.title,
                                        kind: 'event',
                                        summary: ev.summary,
                                      },
                                      packId: activeSettingPack.id,
                                      holders: entities.map((e) => ({
                                        id: e.overridesEntityId ?? e.id,
                                        name: e.name,
                                        entityType: e.entityType,
                                        summary: e.summary,
                                        aliases: e.aliases,
                                      })),
                                      count: 4,
                                    });
                                    setTruthProposalItems(items);
                                    setTruthProposalOpen(true);
                                  }}
                                >
                                  Generate
                                </Button>
                              </div>
                              {eventPerspLoading ? (
                                <p className="text-[var(--ww-text-muted)]">Loading perspectives…</p>
                              ) : eventPerspectives.length === 0 ? (
                                <p className="text-[var(--ww-text-muted)]">
                                  No perspectives recorded for this event yet.
                                </p>
                              ) : (
                                <div className="space-y-2">
                                  {eventPerspectives.map((p) => {
                                    const holder = p.holderEntityId
                                      ? entityMap.get(p.holderEntityId)
                                      : undefined;
                                    const isEditingP = editingPerspId === p.id;
                                    return (
                                      <div
                                        key={p.id}
                                        className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] p-2.5 space-y-1.5"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <Badge tone="neutral">{p.perspectiveKind}</Badge>
                                            <Badge tone="accent">{p.confidence}</Badge>
                                            {holder && (
                                              <span className="font-medium text-[var(--ww-text)]">
                                                by {holder.name}
                                              </span>
                                            )}
                                          </div>
                                          <div className="flex items-center gap-1">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setEditingPerspId(p.id);
                                                setEditingPerspSummary(p.claimSummary);
                                                setEditingPerspBody(p.claimBody);
                                              }}
                                              aria-label="Edit perspective"
                                              className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
                                            >
                                              <Pencil className="h-3 w-3" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                void deletePerspective(p.id, activeBranch.id).then(
                                                  () =>
                                                    loadEventPerspectives(
                                                      ev.overridesEventId ?? ev.id,
                                                    ),
                                                );
                                              }}
                                              aria-label="Delete perspective"
                                              className="rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                                            >
                                              <Trash2 className="h-3 w-3" />
                                            </button>
                                          </div>
                                        </div>
                                        {isEditingP ? (
                                          <div className="space-y-1.5">
                                            <input
                                              type="text"
                                              value={editingPerspSummary}
                                              onChange={(e) =>
                                                setEditingPerspSummary(e.target.value)
                                              }
                                              className="w-full rounded border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-1 text-xs text-[var(--ww-text)]"
                                            />
                                            <textarea
                                              rows={2}
                                              value={editingPerspBody}
                                              onChange={(e) => setEditingPerspBody(e.target.value)}
                                              className="w-full rounded border border-[var(--ww-border)] bg-[var(--ww-bg)] p-2 text-xs text-[var(--ww-text)]"
                                            />
                                            <div className="flex justify-end gap-1">
                                              <Button
                                                size="sm"
                                                variant="ghost"
                                                onClick={() => setEditingPerspId(null)}
                                              >
                                                Cancel
                                              </Button>
                                              <Button
                                                size="sm"
                                                onClick={() => {
                                                  void updatePerspective(
                                                    p.id,
                                                    {
                                                      claimSummary: editingPerspSummary,
                                                      claimBody: editingPerspBody,
                                                    },
                                                    activeBranch.id,
                                                  ).then(async () => {
                                                    setEditingPerspId(null);
                                                    await loadEventPerspectives(
                                                      ev.overridesEventId ?? ev.id,
                                                    );
                                                  });
                                                }}
                                              >
                                                Save
                                              </Button>
                                            </div>
                                          </div>
                                        ) : (
                                          <>
                                            <p className="font-medium text-[var(--ww-text)]">
                                              {p.claimSummary}
                                            </p>
                                            {p.claimBody && (
                                              <p className="text-[var(--ww-text-muted)] whitespace-pre-wrap">
                                                {p.claimBody}
                                              </p>
                                            )}
                                          </>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}

                          {ev.participantEntityIds.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5 pt-1">
                              {ev.participantEntityIds.map((pid) => {
                                const ent = entityMap.get(pid);
                                return (
                                  <button
                                    key={pid}
                                    type="button"
                                    onClick={() => navigate(`/wiki?entity=${ent?.id ?? pid}`)}
                                    className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--ww-accent)] hover:border-[var(--ww-accent)] cursor-pointer"
                                  >
                                    {ent?.name ?? 'Unknown Entry'}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <BranchManagerModal
        open={branchModalOpen}
        worldId={activeWorld.id}
        branches={branches}
        activeBranch={activeBranch}
        defaultForkDateOrder={scrubDateOrder ?? 0}
        onClose={() => setBranchModalOpen(false)}
        onSelectBranch={selectBranch}
        onBranchesChanged={refreshBranches}
      />

      <EraModal
        open={eraModalOpen}
        worldId={activeWorld.id}
        branchId={activeBranch.id}
        editing={editingEra}
        onClose={() => setEraModalOpen(false)}
        onSave={handleSaveEra}
        onDelete={handleDeleteEra}
      />

      <EventModal
        open={eventModalOpen}
        worldId={activeWorld.id}
        branchId={activeBranch.id}
        eras={eras}
        maps={maps}
        entities={entities}
        editing={editingEvent}
        defaultMapId={filterMapId}
        defaultEntityId={filterEntityId}
        onClose={() => setEventModalOpen(false)}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
      />

      <SimulateHistoryModal
        open={simModalOpen}
        defaultStartOrder={
          events.length > 0
            ? Math.max(...events.map((ev) => ev.sortOrder))
            : 0
        }
        entityCount={entities.length}
        onClose={() => setSimModalOpen(false)}
        onRoll={(opts) => void handleRollHistory(opts)}
      />

      <ProposalSheet
        open={simProposalOpen}
        title="Review Simulated History"
        subtitle="100% offline causal history. Accept, edit, or reject every change before saving to this branch."
        items={simProposalItems}
        onClose={() => setSimProposalOpen(false)}
        onApply={applyHistoryProposals}
      />

      <ProposalSheet
        open={truthProposalOpen}
        title="Review Event Perspectives"
        subtitle="100% offline competing truths for this timeline event. Edit, accept, or reject before saving."
        items={truthProposalItems}
        onClose={() => setTruthProposalOpen(false)}
        onApply={async (resolved) => {
          const stmts: BatchStatement[] = [];
          for (const item of resolved) {
            if (item.status !== 'accepted' && item.status !== 'edited') continue;
            const pp = item.perspectivePayload;
            if (!pp || !pp.claimSummary.trim()) continue;
            stmts.push({
              sql: `INSERT INTO entity_perspectives
                    (id, world_id, branch_id, overrides_perspective_id, is_deleted, subject_entity_id, subject_event_id, perspective_kind, holder_entity_id, valid_from_order, valid_to_order, claim_summary, claim_body, confidence)
                    VALUES (?, ?, ?, NULL, 0, NULL, ?, ?, ?, NULL, NULL, ?, ?, ?)`,
              bind: [
                crypto.randomUUID(),
                activeWorld.id,
                activeBranch.id,
                pp.subjectEventId ?? item.targetEventId ?? null,
                pp.perspectiveKind,
                pp.perspectiveKind === 'objective' ? null : (pp.holderEntityId ?? null),
                pp.claimSummary.trim(),
                pp.claimBody.trim(),
                pp.confidence,
              ],
            });
          }
          if (stmts.length > 0) {
            await dbClient.batch(stmts);
            if (expandedEventPerspId) {
              await loadEventPerspectives(expandedEventPerspId);
            }
            setTruthNotice(`Saved ${stmts.length} competing truth perspective${stmts.length === 1 ? '' : 's'}.`);
            window.setTimeout(() => setTruthNotice(null), 3000);
          }
        }}
      />

      {truthNotice && (
        <div className="fixed bottom-20 right-5 z-40 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-xs text-[var(--ww-text)] shadow-lg lg:bottom-5">
          {truthNotice}
        </div>
      )}
    </div>
  );
}
