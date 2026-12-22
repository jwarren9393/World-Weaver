import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Dices,
  Download,
  Globe,
  History,
  Image as ImageIcon,
  Link2,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  exportEntityAsCardJson,
  exportEntityAsCardPng,
  importCardFile,
} from '../../core/cards';
import { mediaStore } from '../../core/media';
import { Badge, Button, Card, ProposalSheet, type ProposalItem } from '../../shared';
import {
  entityTypeToNameCategory,
  generateName,
  generatePersistedSpark,
  generateProfileNameBatch,
  getDefaultProfileIdForPack,
  NAME_CATEGORY_LABELS,
  NameStylePanel,
  resolveEntityCultureProfile,
  SPARK_CATEGORY_LABELS,
} from '../generators';
import { PerspectivesPanel } from '../knowledge';
import { EntityRelationsPanel, listRelationships } from '../relations';
import { WandModal, type EntityTypeOption, type WandMode } from '../wands';
import { useWorld, WorldModal } from '../worlds';
import { ArtGeneratorModal } from './ArtGeneratorModal';
import { ArtHistoryModal } from './ArtHistoryModal';
import {
  createEntity,
  createStubEntity,
  getMediaAsset,
  listBacklinks,
  listEntities,
  recordCanonProposal,
  softDeleteEntity,
  updateEntity,
  upsertMediaAssetRecord,
} from './repository';
import { ENTITY_FIELD_TEMPLATES, ENTITY_TYPE_LABELS } from './templates';
import {
  ENTITY_STATUSES,
  ENTITY_TYPES,
  type EntityRecord,
  type EntityStatus,
  type EntityType,
} from './types';
import { WikiTextRenderer } from './WikiTextRenderer';

const WAND_TYPE_OPTIONS: EntityTypeOption[] = ENTITY_TYPES.map((t) => ({
  value: t,
  label: ENTITY_TYPE_LABELS[t],
  fieldKeys: ENTITY_FIELD_TEMPLATES[t].map((f) => f.key),
}));

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function WikiPage(): React.JSX.Element {
  const { worlds, activeWorld, activeBranch, activeSettingPack, createWorld } = useWorld();
  const [searchParams, setSearchParams] = useSearchParams();

  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => searchParams.get('entity'),
  );

  const [typeFilter, setTypeFilter] = useState<EntityType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<EntityStatus | 'all'>('all');
  const [listSearch, setListSearch] = useState('');

  const [isEditing, setIsEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [backlinks, setBacklinks] = useState<EntityRecord[]>([]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modals
  const [worldModalOpen, setWorldModalOpen] = useState(false);
  const [wandOpen, setWandOpen] = useState(false);
  const [wandInitialMode, setWandInitialMode] = useState<WandMode>('create');
  const [proposalItems, setProposalItems] = useState<ProposalItem[]>([]);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [artGenOpen, setArtGenOpen] = useState(false);
  const [artHistoryOpen, setArtHistoryOpen] = useState(false);

  // Edit form state
  const [draftName, setDraftName] = useState('');
  const [draftType, setDraftType] = useState<EntityType>('character');
  const [draftAliases, setDraftAliases] = useState('');
  const [draftTags, setDraftTags] = useState('');
  const [draftSummary, setDraftSummary] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftFields, setDraftFields] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const cardInputRef = useRef<HTMLInputElement | null>(null);

  const refreshReqRef = useRef(0);
  const refreshEntities = useCallback(async () => {
    const reqId = ++refreshReqRef.current;
    if (!activeWorld || !activeBranch) {
      setEntities([]);
      return;
    }
    setLoading(true);
    try {
      const list = await listEntities(activeWorld.id, activeBranch.id);
      if (reqId === refreshReqRef.current) {
        setEntities(list);
      }
    } finally {
      if (reqId === refreshReqRef.current) {
        setLoading(false);
      }
    }
  }, [activeWorld, activeBranch]);

  useEffect(() => {
    void refreshEntities();
  }, [refreshEntities]);

  // Sync ?entity= param
  const lastRefreshedMissingIdRef = useRef<string | null>(null);
  useEffect(() => {
    const paramId = searchParams.get('entity');
    if (paramId && paramId !== selectedId) {
      setSelectedId(paramId);
      setIsEditing(false);
    }
  }, [searchParams, selectedId]);

  const selectEntity = useCallback(
    (id: string | null) => {
      const matched = id
        ? entities.find((e) => e.id === id || e.overridesEntityId === id) ?? null
        : null;
      const canonicalId = matched ? (matched.overridesEntityId ?? matched.id) : id;
      setSelectedId(canonicalId);
      setIsEditing(false);
      setConfirmDelete(false);
      if (canonicalId) {
        setSearchParams({ entity: canonicalId }, { replace: true });
      } else {
        setSearchParams({}, { replace: true });
      }
    },
    [entities, setSearchParams],
  );

  const selectedEntity = useMemo(
    () =>
      entities.find((e) => e.id === selectedId || e.overridesEntityId === selectedId) ?? null,
    [entities, selectedId],
  );

  useEffect(() => {
    if (!selectedId || loading || selectedEntity) return;
    if (lastRefreshedMissingIdRef.current === selectedId) return;
    lastRefreshedMissingIdRef.current = selectedId;
    void refreshEntities();
  }, [selectedId, loading, selectedEntity, refreshEntities]);

  const canonicalEntityId = selectedEntity
    ? (selectedEntity.overridesEntityId ?? selectedEntity.id)
    : null;

  // Hydrate edit form when selectedEntity changes
  useEffect(() => {
    if (!selectedEntity) return;
    setDraftName(selectedEntity.name);
    setDraftType(selectedEntity.entityType);
    setDraftAliases(selectedEntity.aliases.join(', '));
    setDraftTags(selectedEntity.tags.join(', '));
    setDraftSummary(selectedEntity.summary);
    setDraftBody(selectedEntity.body);
    setDraftFields({ ...selectedEntity.fields });
  }, [selectedEntity]);

  // Load backlinks
  useEffect(() => {
    if (!activeWorld || !activeBranch || !selectedEntity) {
      setBacklinks([]);
      return;
    }
    let cancelled = false;
    void listBacklinks(activeWorld.id, activeBranch.id, selectedEntity).then((rows) => {
      if (!cancelled) setBacklinks(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [activeWorld, activeBranch, selectedEntity]);

  // Load avatar object URL from OPFS
  useEffect(() => {
    let revokedUrl: string | null = null;
    let cancelled = false;

    const loadAvatar = async () => {
      if (!selectedEntity?.avatarMediaId) {
        setAvatarUrl(null);
        return;
      }
      const asset = await getMediaAsset(selectedEntity.avatarMediaId);
      if (!asset) {
        if (!cancelled) setAvatarUrl(null);
        return;
      }
      let path = asset.opfsPath;
      if (asset.thumbMediaId) {
        const thumb = await getMediaAsset(asset.thumbMediaId);
        if (thumb) path = thumb.opfsPath;
      }
      const url = await mediaStore.getObjectUrl(path);
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      revokedUrl = url;
      setAvatarUrl(url);
    };

    void loadAvatar();

    return () => {
      cancelled = true;
      if (revokedUrl) URL.revokeObjectURL(revokedUrl);
    };
  }, [selectedEntity?.avatarMediaId]);

  const filteredEntities = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return entities.filter((ent) => {
      if (typeFilter !== 'all' && ent.entityType !== typeFilter) return false;
      if (statusFilter !== 'all' && ent.status !== statusFilter) return false;
      if (!q) return true;
      return (
        ent.name.toLowerCase().includes(q) ||
        ent.summary.toLowerCase().includes(q) ||
        ent.aliases.some((a) => a.toLowerCase().includes(q))
      );
    });
  }, [entities, typeFilter, statusFilter, listSearch]);

  const handleCreateNew = async (entityType: EntityType = 'character') => {
    if (!activeWorld || !activeBranch) return;
    const created = await createEntity({
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      entityType,
      name: `New ${ENTITY_TYPE_LABELS[entityType]}`,
      status: 'spark',
    });
    await refreshEntities();
    selectEntity(created.id);
    setIsEditing(true);
  };

  const handleRollEntityName = async () => {
    const category = entityTypeToNameCategory(draftType);
    if (!activeWorld || !activeBranch || !selectedEntity) {
      setDraftName(generateName(activeSettingPack.id, category));
      return;
    }
    try {
      const canonicalId = selectedEntity.overridesEntityId ?? selectedEntity.id;
      const rels = await listRelationships(activeWorld.id, activeBranch.id);
      const linkedIds: string[] = [];
      for (const r of rels) {
        if (r.sourceEntityId === canonicalId) linkedIds.push(r.targetEntityId);
        else if (r.targetEntityId === canonicalId) linkedIds.push(r.sourceEntityId);
      }
      const culture = await resolveEntityCultureProfile(canonicalId, linkedIds);
      const batch = await generateProfileNameBatch({
        customModel: culture?.model ?? null,
        profileId: culture?.model
          ? null
          : (culture?.baseProfileId ?? getDefaultProfileIdForPack(activeSettingPack.id)),
        packId: activeSettingPack.id,
        category,
        count: 1,
      });
      setDraftName(batch[0] ?? generateName(activeSettingPack.id, category));
    } catch {
      setDraftName(generateName(activeSettingPack.id, category));
    }
  };

  const handleRollOfflineSpark = async () => {
    if (!activeWorld || !activeBranch) return;
    const spark = await generatePersistedSpark({
      packId: activeSettingPack.id,
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      bindToCanon: entities.length > 0,
    });
    const created = await createEntity({
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      entityType: spark.entityType,
      name: spark.title,
      status: 'spark',
      summary: spark.body.slice(0, 200),
      body: spark.body,
      tags: ['spark', activeSettingPack.id],
    });
    await refreshEntities();
    selectEntity(created.id);
    const linkedSuffix =
      spark.boundToCanon && spark.injectedEntities && spark.injectedEntities.length > 0
        ? ` (linked ${spark.injectedEntities.length} canon entries)`
        : '';
    setNotice(
      `Rolled offline ${activeSettingPack.shortLabel} ${SPARK_CATEGORY_LABELS[spark.category].toLowerCase()}${linkedSuffix}.`,
    );
    window.setTimeout(() => setNotice(null), 3000);
  };

  const handleSaveEdit = async () => {
    if (!selectedEntity || !activeBranch) return;
    setSaving(true);
    try {
      const updated = await updateEntity(
        selectedEntity.id,
        {
          name: draftName,
          entityType: draftType,
          aliases: draftAliases
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          tags: draftTags
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          summary: draftSummary,
          body: draftBody,
          fields: draftFields,
          isPlayerPersona: draftType === 'persona',
        },
        activeBranch.id,
      );
      await refreshEntities();
      if (updated && updated.id !== selectedEntity.id) {
        selectEntity(updated.overridesEntityId ?? updated.id);
      }
      setIsEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (status: EntityStatus) => {
    if (!selectedEntity || !activeBranch) return;
    const updated = await updateEntity(selectedEntity.id, { status }, activeBranch.id);
    await refreshEntities();
    if (updated && updated.id !== selectedEntity.id) {
      selectEntity(updated.overridesEntityId ?? updated.id);
    }
  };

  const handleDelete = async () => {
    if (!selectedEntity || !activeBranch) return;
    await softDeleteEntity(selectedEntity.id, activeBranch.id);
    selectEntity(null);
    await refreshEntities();
  };

  const handleCreateStubFromLink = async (name: string) => {
    if (!activeWorld || !activeBranch) return;
    const created = await createStubEntity(activeWorld.id, activeBranch.id, name);
    await refreshEntities();
    setNotice(`Created stub "${created.name}".`);
    window.setTimeout(() => setNotice(null), 2500);
  };

  const handleImportCardFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeWorld || !activeBranch) return;

    try {
      const imported = await importCardFile(file);
      let avatarMediaId: string | null = null;

      if (imported.imageBlob) {
        const stored = await mediaStore.put(imported.imageBlob, {
          kind: 'portrait',
          generateThumbnail: true,
        });
        if (stored.thumbnail) {
          await upsertMediaAssetRecord({
            id: stored.thumbnail.id,
            worldId: activeWorld.id,
            kind: 'thumb',
            mimeType: stored.thumbnail.mimeType,
            byteSize: stored.thumbnail.byteSize,
            width: stored.thumbnail.width,
            height: stored.thumbnail.height,
            opfsPath: stored.thumbnail.opfsPath,
            thumbMediaId: null,
          });
        }
        await upsertMediaAssetRecord({
          id: stored.asset.id,
          worldId: activeWorld.id,
          kind: 'portrait',
          mimeType: stored.asset.mimeType,
          byteSize: stored.asset.byteSize,
          width: stored.asset.width,
          height: stored.asset.height,
          opfsPath: stored.asset.opfsPath,
          thumbMediaId: stored.thumbnail?.id ?? null,
        });
        avatarMediaId = stored.asset.id;
      }

      const d = imported.card.data;
      const fields: Record<string, string> = {
        personality: d.personality,
        backstory: d.scenario,
        first_mes: d.first_mes,
        voice: d.mes_example,
        goals: d.creator_notes,
      };
      const created = await createEntity({
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        entityType: imported.entityType,
        name: d.name,
        status: 'draft',
        summary: d.description.slice(0, 220),
        body: d.description,
        fields,
        tags: d.tags,
        avatarMediaId,
        isPlayerPersona: imported.entityType === 'persona',
      });
      await refreshEntities();
      selectEntity(created.id);
      setNotice(`Imported ${imported.entityType} card "${created.name}".`);
      window.setTimeout(() => setNotice(null), 3000);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to import character card.');
    }
  };

  const handleExportJson = () => {
    if (!selectedEntity) return;
    const json = exportEntityAsCardJson({
      name: selectedEntity.name,
      entityType: selectedEntity.entityType === 'persona' ? 'persona' : 'character',
      summary: selectedEntity.summary,
      body: selectedEntity.body,
      fields: selectedEntity.fields,
      tags: selectedEntity.tags,
    });
    const slug = selectedEntity.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'character';
    triggerDownload(new Blob([json], { type: 'application/json' }), `${slug}.card.json`);
  };

  const handleExportPng = async () => {
    if (!selectedEntity) return;
    let sourcePngBytes: Uint8Array | null = null;
    if (selectedEntity.avatarMediaId) {
      const asset = await getMediaAsset(selectedEntity.avatarMediaId);
      if (asset && asset.mimeType === 'image/png') {
        const blob = await mediaStore.get(asset.opfsPath);
        if (blob) {
          sourcePngBytes = new Uint8Array(await blob.arrayBuffer());
        }
      }
    }
    const pngBlob = exportEntityAsCardPng(
      {
        name: selectedEntity.name,
        entityType: selectedEntity.entityType === 'persona' ? 'persona' : 'character',
        summary: selectedEntity.summary,
        body: selectedEntity.body,
        fields: selectedEntity.fields,
        tags: selectedEntity.tags,
      },
      sourcePngBytes,
    );
    const slug = selectedEntity.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'character';
    triggerDownload(pngBlob, `${slug}.card.png`);
  };

  const handleApplyProposals = async (resolved: ProposalItem[]) => {
    if (!activeWorld || !activeBranch) return;
    let lastCreatedId: string | null = null;

    for (const item of resolved) {
      if (item.status === 'pending') continue;
      await recordCanonProposal({
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        proposalKind: item.proposalKind,
        targetRef: item.targetEntityId ? { entityId: item.targetEntityId } : {},
        payload: item.entityPayload as unknown as Record<string, unknown>,
        summary: item.summary,
        status: item.status,
      });

      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (!item.entityPayload) continue;

      const p = item.entityPayload;
      const validType = ENTITY_TYPES.includes(p.entityType as EntityType)
        ? (p.entityType as EntityType)
        : 'concept';

      if (item.proposalKind === 'edit_entity' && item.targetEntityId) {
        const updated = await updateEntity(
          item.targetEntityId,
          {
            name: p.name,
            summary: p.summary,
            body: p.body,
            fields: p.fields,
            tags: p.tags,
            aliases: p.aliases,
          },
          activeBranch.id,
        );
        lastCreatedId = updated?.id ?? item.targetEntityId;
      } else {
        const created = await createEntity({
          worldId: activeWorld.id,
          branchId: activeBranch.id,
          entityType: validType,
          name: p.name,
          status: 'draft',
          summary: p.summary,
          body: p.body,
          fields: p.fields,
          tags: p.tags,
          aliases: p.aliases,
        });
        lastCreatedId = created.id;
      }
    }

    await refreshEntities();
    if (lastCreatedId) selectEntity(lastCreatedId);
  };

  // Empty state: No world exists yet
  if (worlds.length === 0 || !activeWorld || !activeBranch) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <Card elevated className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
            <Globe className="h-6 w-6" />
          </div>
          <h2 className="font-literary text-2xl font-semibold">Create Your First World</h2>
          <p className="ww-reading-prose mx-auto max-w-md text-sm text-[var(--ww-text-muted)]">
            Every character, place, faction, and timeline lives inside a World. Set up your world&apos;s Spine, Art Style, and Calendar to begin building your Wiki.
          </p>
          <div>
            <Button onClick={() => setWorldModalOpen(true)}>
              <Plus className="h-4 w-4" /> Create a World
            </Button>
          </div>
        </Card>

        <WorldModal
          open={worldModalOpen}
          world={null}
          onClose={() => setWorldModalOpen(false)}
          onSave={async (input) => {
            await createWorld(input);
          }}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      {notice && (
        <div className="rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-surface-elevated)] px-4 py-2 text-xs text-[var(--ww-text)]">
          {notice}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        {/* Left Sidebar: Filters & Entity List */}
        <aside className="flex flex-col gap-3 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => void handleCreateNew('character')} className="flex-1">
              <Plus className="h-4 w-4" /> New Entry
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleRollOfflineSpark()}
              title={`Roll an offline ${activeSettingPack.shortLabel} Spark prompt (zero AI)`}
            >
              <Dices className="h-4 w-4 text-[var(--ww-accent)]" /> Spark
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setWandInitialMode('create');
                setWandOpen(true);
              }}
              title="Open Universal AI Wand"
            >
              <Wand2 className="h-4 w-4 text-[var(--ww-accent)]" /> Wand
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => cardInputRef.current?.click()}
              title="Import SillyTavern / Anima JSON or PNG Card"
            >
              <Upload className="h-4 w-4" />
            </Button>
            <input
              ref={cardInputRef}
              type="file"
              accept=".json,.png,application/json,image/png"
              onChange={(e) => void handleImportCardFile(e)}
              className="hidden"
            />
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[var(--ww-text-muted)]" />
            <input
              type="text"
              value={listSearch}
              onChange={(e) => setListSearch(e.target.value)}
              placeholder="Filter entries…"
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] py-1.5 pl-8 pr-3 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`rounded-lg px-2 py-1 text-[11px] font-medium cursor-pointer ${
                typeFilter === 'all'
                  ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                  : 'bg-[var(--ww-surface-elevated)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
              }`}
            >
              All ({entities.length})
            </button>
            {ENTITY_TYPES.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium capitalize cursor-pointer ${
                  typeFilter === t
                    ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                    : 'bg-[var(--ww-surface-elevated)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[var(--ww-text-muted)]">Status</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as EntityStatus | 'all')}
              className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-2 py-1 text-xs text-[var(--ww-text)]"
            >
              <option value="all">All stages</option>
              {ENTITY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="max-h-[60dvh] space-y-1.5 overflow-y-auto pr-1">
            {loading ? (
              <p className="py-4 text-center text-xs text-[var(--ww-text-muted)]">Loading…</p>
            ) : filteredEntities.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--ww-text-muted)]">
                No entries yet. Create one or summon the AI Wand!
              </p>
            ) : (
              filteredEntities.map((ent) => {
                const active = ent.id === selectedEntity?.id;
                return (
                  <button
                    key={ent.id}
                    type="button"
                    onClick={() => selectEntity(ent.id)}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/10'
                        : 'border-transparent bg-[var(--ww-surface-elevated)] hover:border-[var(--ww-border)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-literary text-sm font-semibold text-[var(--ww-text)]">
                        {ent.name}
                      </span>
                      <span className="shrink-0 text-[10px] uppercase tracking-wider text-[var(--ww-text-muted)]">
                        {ent.status}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--ww-text-muted)]">
                      <span>{ENTITY_TYPE_LABELS[ent.entityType]}</span>
                      {ent.summary && (
                        <>
                          <span>·</span>
                          <span className="truncate">{ent.summary}</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Detail / Editor Pane */}
        <section className="min-w-0 space-y-5">
          {!selectedEntity ? (
            <Card elevated className="flex flex-col items-center justify-center py-14 text-center">
              <BookOpen className="mb-3 h-8 w-8 text-[var(--ww-accent)]" />
              <h2 className="font-literary text-xl font-semibold">
                {activeWorld.name} — Wiki
              </h2>
              <p className="mt-1 max-w-md text-sm text-[var(--ww-text-muted)]">
                Select an entry from the left, press <kbd className="rounded border border-[var(--ww-border)] px-1.5 py-0.5 text-xs">Ctrl + K</kbd> to search, or start a new character, place, or faction.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button onClick={() => void handleCreateNew('character')}>
                  <Plus className="h-4 w-4" /> New Character
                </Button>
                <Button variant="secondary" onClick={() => void handleCreateNew('location')}>
                  <Plus className="h-4 w-4" /> New Location
                </Button>
                <Button variant="secondary" onClick={() => void handleRollOfflineSpark()}>
                  <Dices className="h-4 w-4 text-[var(--ww-accent)]" /> Roll Offline Spark
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setWandInitialMode('create');
                    setWandOpen(true);
                  }}
                >
                  <Wand2 className="h-4 w-4 text-[var(--ww-accent)]" /> Brainstorm with Wand
                </Button>
              </div>
            </Card>
          ) : (
            <>
              <Card elevated className="space-y-5">
                {/* Entity Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--ww-border)] pb-4">
                  <div className="flex items-start gap-4">
                    {avatarUrl && (
                      <img
                        src={avatarUrl}
                        alt={selectedEntity.name}
                        className="h-20 w-20 shrink-0 rounded-2xl border border-[var(--ww-border)] object-cover"
                      />
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-literary text-2xl font-semibold text-[var(--ww-text)]">
                          {selectedEntity.name}
                        </h2>
                        <Badge tone="accent">{ENTITY_TYPE_LABELS[selectedEntity.entityType]}</Badge>
                        {selectedEntity.overridesEntityId !== null && (
                          <Badge tone="warning">Modified in this branch</Badge>
                        )}
                        {selectedEntity.overridesEntityId === null &&
                          selectedEntity.branchId === activeBranch.id &&
                          activeBranch.status !== 'canon' && (
                            <Badge tone="accent">Branch-only</Badge>
                          )}
                      </div>
                      {selectedEntity.aliases.length > 0 && (
                        <p className="mt-0.5 text-xs text-[var(--ww-text-muted)]">
                          Also known as: {selectedEntity.aliases.join(', ')}
                        </p>
                      )}

                      {/* Status Stepper */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-1">
                        {ENTITY_STATUSES.map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => void handleStatusChange(st)}
                            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                              selectedEntity.status === st
                                ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                                : 'bg-[var(--ww-bg)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant={isEditing ? 'primary' : 'secondary'}
                      onClick={() => {
                        if (isEditing) {
                          void handleSaveEdit();
                        } else {
                          setIsEditing(true);
                        }
                      }}
                      disabled={saving}
                    >
                      <Pencil className="h-3.5 w-3.5" />{' '}
                      {isEditing ? (saving ? 'Saving…' : 'Save & View') : 'Edit'}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setWandInitialMode('edit');
                        setWandOpen(true);
                      }}
                    >
                      <Wand2 className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Wand
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setArtGenOpen(true)}>
                      <ImageIcon className="h-3.5 w-3.5" /> Art
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setArtHistoryOpen(true)}
                      title="Art History"
                    >
                      <History className="h-3.5 w-3.5" />
                    </Button>

                    {(selectedEntity.entityType === 'character' ||
                      selectedEntity.entityType === 'persona') && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={handleExportJson}
                          title="Export SillyTavern / Anima JSON Card"
                        >
                          <Download className="h-3.5 w-3.5" /> JSON
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void handleExportPng()}
                          title="Export SillyTavern / Anima PNG Card"
                        >
                          <Download className="h-3.5 w-3.5" /> PNG
                        </Button>
                      </>
                    )}

                    {confirmDelete ? (
                      <div className="flex items-center gap-1">
                        <Button size="sm" variant="danger" onClick={() => void handleDelete()}>
                          Confirm
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmDelete(true)}
                        title="Delete entry"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[var(--ww-danger)]" />
                      </Button>
                    )}
                  </div>
                </div>

                {isEditing ? (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                          Name
                        </label>
                        <div className="relative">
                          <input
                            type="text"
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] py-2 pl-3.5 pr-10 text-sm text-[var(--ww-text)]"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRollEntityName()}
                            title={`Roll offline ${activeSettingPack.shortLabel} ${NAME_CATEGORY_LABELS[entityTypeToNameCategory(draftType)]} name (uses linked culture if trained)`}
                            aria-label="Roll offline name"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-[var(--ww-text-muted)] transition-colors hover:bg-[var(--ww-surface)] hover:text-[var(--ww-accent)] cursor-pointer"
                          >
                            <Dices className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                          Entry Type
                        </label>
                        <select
                          value={draftType}
                          onChange={(e) => setDraftType(e.target.value as EntityType)}
                          className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)]"
                        >
                          {ENTITY_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {ENTITY_TYPE_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                          Aliases (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={draftAliases}
                          onChange={(e) => setDraftAliases(e.target.value)}
                          placeholder={activeSettingPack.examples.wikiEntryName}
                          className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                          Tags (comma-separated)
                        </label>
                        <input
                          type="text"
                          value={draftTags}
                          onChange={(e) => setDraftTags(e.target.value)}
                          placeholder={activeSettingPack.examples.wikiTags}
                          className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                        Index Card Summary (2 sentences for AI context &amp; tooltips)
                      </label>
                      <input
                        type="text"
                        value={draftSummary}
                        onChange={(e) => setDraftSummary(e.target.value)}
                        placeholder="Concise summary…"
                        className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-sm text-[var(--ww-text)]"
                      />
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-medium text-[var(--ww-text-muted)]">
                          Lore &amp; Notes
                        </label>
                        <span className="text-[11px] text-[var(--ww-text-muted)]">
                          Use <code className="rounded bg-[var(--ww-bg)] px-1">[[Entry Name]]</code> to link or create stubs
                        </span>
                      </div>
                      <textarea
                        rows={7}
                        value={draftBody}
                        onChange={(e) => setDraftBody(e.target.value)}
                        className="ww-reading-prose w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3.5 text-sm text-[var(--ww-text)]"
                      />
                    </div>

                    <div className="space-y-3 border-t border-[var(--ww-border)] pt-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                        {ENTITY_TYPE_LABELS[draftType]} Details
                      </h3>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {ENTITY_FIELD_TEMPLATES[draftType].map((tpl) => (
                          <div key={tpl.key}>
                            <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                              {tpl.label}
                            </label>
                            <textarea
                              rows={3}
                              value={draftFields[tpl.key] ?? ''}
                              onChange={(e) =>
                                setDraftFields((prev) => ({
                                  ...prev,
                                  [tpl.key]: e.target.value,
                                }))
                              }
                              placeholder={tpl.placeholder}
                              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-2.5 text-sm text-[var(--ww-text)]"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-2">
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setDraftName(selectedEntity.name);
                          setDraftType(selectedEntity.entityType);
                          setDraftAliases(selectedEntity.aliases.join(', '));
                          setDraftTags(selectedEntity.tags.join(', '));
                          setDraftSummary(selectedEntity.summary);
                          setDraftBody(selectedEntity.body);
                          setDraftFields({ ...selectedEntity.fields });
                          setIsEditing(false);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button onClick={() => void handleSaveEdit()} disabled={saving}>
                        {saving ? 'Saving…' : 'Save Changes'}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {selectedEntity.summary && (
                      <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-3.5 text-sm font-medium text-[var(--ww-text)]">
                        <WikiTextRenderer
                          text={selectedEntity.summary}
                          entities={entities}
                          onSelectEntity={(id) => selectEntity(id)}
                          onCreateStub={handleCreateStubFromLink}
                        />
                      </div>
                    )}

                    <WikiTextRenderer
                      text={selectedEntity.body}
                      entities={entities}
                      onSelectEntity={(id) => selectEntity(id)}
                      onCreateStub={handleCreateStubFromLink}
                    />

                    {/* Type-Specific Fields */}
                    {ENTITY_FIELD_TEMPLATES[selectedEntity.entityType].some(
                      (tpl) => Boolean(selectedEntity.fields[tpl.key]?.trim()),
                    ) && (
                      <div className="grid gap-3 border-t border-[var(--ww-border)] pt-4 sm:grid-cols-2">
                        {ENTITY_FIELD_TEMPLATES[selectedEntity.entityType]
                          .filter((tpl) => Boolean(selectedEntity.fields[tpl.key]?.trim()))
                          .map((tpl) => (
                            <div
                              key={tpl.key}
                              className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3.5"
                            >
                              <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-[var(--ww-text-muted)]">
                                {tpl.label}
                              </div>
                              <WikiTextRenderer
                                text={selectedEntity.fields[tpl.key] ?? ''}
                                entities={entities}
                                onSelectEntity={(id) => selectEntity(id)}
                                onCreateStub={handleCreateStubFromLink}
                                className="text-sm"
                              />
                            </div>
                          ))}
                      </div>
                    )}

                    {selectedEntity.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        {selectedEntity.tags.map((tag) => (
                          <Badge key={tag} tone="neutral">
                            #{tag}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>

              {/* Culture / Markov Name Style (Factions & Locations) */}
              {(selectedEntity.entityType === 'faction' ||
                selectedEntity.entityType === 'location') && (
                <NameStylePanel
                  entityId={canonicalEntityId ?? selectedEntity.id}
                  entityName={selectedEntity.name}
                  entityType={selectedEntity.entityType}
                  settingPackId={activeSettingPack.id}
                />
              )}

              {/* Competing Truth & Perspectives */}
              <PerspectivesPanel
                worldId={activeWorld.id}
                branchId={activeBranch.id}
                subjectEntityId={canonicalEntityId ?? selectedEntity.id}
                subjectEntityName={selectedEntity.name}
                subjectEntityType={selectedEntity.entityType}
                settingPackId={activeSettingPack.id}
                availableHolders={entities.map((e) => ({
                  id: e.overridesEntityId ?? e.id,
                  overridesId: e.overridesEntityId ?? undefined,
                  name: e.name,
                  entityType: e.entityType,
                }))}
                onNavigateEntity={(id) => selectEntity(id)}
              />

              {/* Two-Way Relationships */}
              <EntityRelationsPanel
                worldId={activeWorld.id}
                branchId={activeBranch.id}
                subjectEntityId={canonicalEntityId ?? selectedEntity.id}
                availableEntities={entities.map((e) => ({
                  id: e.id,
                  overridesEntityId: e.overridesEntityId,
                  name: e.name,
                  entityType: e.entityType,
                  summary: e.summary,
                }))}
                onNavigateEntity={(id) => selectEntity(id)}
              />

              {/* Backlinks */}
              <section className="space-y-2.5 rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-5">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4 w-4 text-[var(--ww-accent)]" />
                  <h3 className="font-literary text-base font-semibold text-[var(--ww-text)]">
                    Backlinks ({backlinks.length})
                  </h3>
                </div>
                {backlinks.length === 0 ? (
                  <p className="text-xs text-[var(--ww-text-muted)]">
                    No other entries link to [[{selectedEntity.name}]] yet.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {backlinks.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => selectEntity(b.id)}
                        className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs font-medium text-[var(--ww-accent)] hover:border-[var(--ww-accent)] cursor-pointer"
                      >
                        {b.name} ({ENTITY_TYPE_LABELS[b.entityType]})
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </section>
      </div>

      {/* Modals */}
      <WandModal
        open={wandOpen}
        worldName={activeWorld.name}
        worldSpine={activeWorld.worldSpine}
        genreTone={activeWorld.genreTone}
        branchName={activeBranch.name}
        branchSummary={activeBranch.summary}
        entityTypes={WAND_TYPE_OPTIONS}
        entities={entities}
        activeEntity={selectedEntity}
        initialMode={wandInitialMode}
        onClose={() => setWandOpen(false)}
        onProposalsReady={(items) => {
          setProposalItems(items);
          setProposalOpen(true);
        }}
      />

      <ProposalSheet
        open={proposalOpen}
        items={proposalItems}
        onClose={() => setProposalOpen(false)}
        onApply={handleApplyProposals}
      />

      {selectedEntity && (
        <>
          <ArtGeneratorModal
            open={artGenOpen}
            worldId={activeWorld.id}
            worldArtStylePrompt={activeWorld.artStylePrompt}
            entity={selectedEntity}
            onClose={() => setArtGenOpen(false)}
            onGenerated={async (mediaId, setAsPortrait) => {
              if (setAsPortrait) {
                const updated = await updateEntity(
                  selectedEntity.id,
                  { avatarMediaId: mediaId },
                  activeBranch.id,
                );
                await refreshEntities();
                if (updated && updated.id !== selectedEntity.id) {
                  selectEntity(updated.id);
                }
              }
            }}
          />

          <ArtHistoryModal
            open={artHistoryOpen}
            worldId={activeWorld.id}
            currentAvatarMediaId={selectedEntity.avatarMediaId}
            onClose={() => setArtHistoryOpen(false)}
            onDeleted={() => void refreshEntities()}
            onSelectPortrait={async (mediaId) => {
              const updated = await updateEntity(
                selectedEntity.id,
                { avatarMediaId: mediaId },
                activeBranch.id,
              );
              await refreshEntities();
              if (updated && updated.id !== selectedEntity.id) {
                selectEntity(updated.id);
              }
            }}
          />
        </>
      )}
    </div>
  );
}
