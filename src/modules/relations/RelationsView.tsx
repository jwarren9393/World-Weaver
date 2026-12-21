import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, GitFork, Plus, Sparkles } from 'lucide-react';
import { nanoGptClient } from '../../core/ai';
import { Badge, Button, Card, ProposalSheet, type ProposalItem } from '../../shared';
import { createEntity, type EntityStatus, type EntityType } from '../entities';
import {
  generateLineageTree,
  generateTension,
  type LineageMode,
} from '../generators';
import type { SettingPackId } from '../worlds';
import { DiplomacyWeb } from './DiplomacyWeb';
import { FamilyTreeView } from './FamilyTreeView';
import {
  GenerateLineageModal,
  type GenerateLineageOptions,
} from './GenerateLineageModal';
import { findRelationshipGaps } from './graph';
import {
  RelationshipModal,
  type RelationshipDraft,
} from './RelationshipModal';
import {
  createRelationship,
  deleteRelationship,
  listRelationships,
  updateRelationship,
} from './repository';
import type {
  CreateRelationshipInput,
  RelationEntitySummary,
  RelationshipCategory,
  RelationshipGap,
  RelationshipRecord,
} from './types';

export interface RelationsViewProps {
  worldId: string;
  worldName: string;
  worldSpine: string;
  branchId: string;
  settingPackId?: SettingPackId;
  entities: readonly RelationEntitySummary[];
  onNavigateEntity?: (entityId: string) => void;
  onEntitiesChanged?: () => Promise<void> | void;
}

type RelationsSubTab = 'diplomacy' | 'family' | 'org' | 'all';

function canonicalId(e: RelationEntitySummary): string {
  return e.overridesEntityId ?? e.id;
}

export function RelationsView({
  worldId,
  worldName,
  worldSpine,
  branchId,
  settingPackId = 'neutral',
  entities,
  onNavigateEntity,
  onEntitiesChanged,
}: RelationsViewProps): React.JSX.Element {
  const [relationships, setRelationships] = useState<RelationshipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<RelationsSubTab>('diplomacy');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RelationshipRecord | null>(null);
  const [draft, setDraft] = useState<RelationshipDraft | null>(null);

  const [collidingKey, setCollidingKey] = useState<string | null>(null);
  const [collideError, setCollideError] = useState<string | null>(null);
  const [lineageModalOpen, setLineageModalOpen] = useState(false);
  const [lineageDefaultMode, setLineageDefaultMode] = useState<LineageMode>('family');
  const [lineageProposalOpen, setLineageProposalOpen] = useState(false);
  const [lineageProposalItems, setLineageProposalItems] = useState<ProposalItem[]>([]);
  const [lineageNotice, setLineageNotice] = useState<string | null>(null);

  const refreshReqRef = useRef(0);
  const refresh = useCallback(async () => {
    const reqId = ++refreshReqRef.current;
    setLoading(true);
    try {
      const list = await listRelationships(worldId, branchId);
      if (reqId === refreshReqRef.current) {
        setRelationships(list);
      }
    } finally {
      if (reqId === refreshReqRef.current) {
        setLoading(false);
      }
    }
  }, [worldId, branchId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filteredRelationships = useMemo(() => {
    if (subTab === 'diplomacy') return relationships.filter((r) => r.category === 'diplomacy');
    if (subTab === 'family') return relationships.filter((r) => r.category === 'family');
    if (subTab === 'org') {
      return relationships.filter((r) => r.category === 'org' || r.category === 'personal');
    }
    return relationships;
  }, [relationships, subTab]);

  const gaps = useMemo(
    () => findRelationshipGaps(entities, relationships, 4),
    [entities, relationships],
  );

  const handleSave = async (input: CreateRelationshipInput, existingId?: string) => {
    if (existingId) {
      await updateRelationship(existingId, input, branchId);
    } else {
      await createRelationship(input);
    }
    await refresh();
  };

  const handleDelete = async (relId: string) => {
    await deleteRelationship(relId, branchId);
    await refresh();
  };

  const handleRollTension = (gap: RelationshipGap) => {
    setCollideError(null);
    const rolled = generateTension({
      packId: settingPackId,
      entityAName: gap.entityA.name,
      entityBName: gap.entityB.name,
      entityAType: gap.entityA.entityType,
      entityBType: gap.entityB.entityType,
    });
    setEditing(null);
    setDraft({
      sourceEntityId: canonicalId(gap.entityA),
      targetEntityId: canonicalId(gap.entityB),
      category: rolled.category,
      label: rolled.label,
      sourceToTargetScore: rolled.sourceToTargetScore,
      targetToSourceScore: rolled.targetToSourceScore,
      bloodlineFlag: null,
      validFromOrder: null,
      validToOrder: null,
      notes: rolled.notes,
      isOfflineDraft: true,
    });
    setModalOpen(true);
  };

  const handleCollide = async (gap: RelationshipGap) => {
    const key = `${canonicalId(gap.entityA)}::${canonicalId(gap.entityB)}`;
    setCollidingKey(key);
    setCollideError(null);

    try {
      const categoryGuess: RelationshipCategory =
        gap.entityA.entityType === 'faction' || gap.entityB.entityType === 'faction'
          ? 'diplomacy'
          : 'personal';

      const prompt = [
        `World: ${worldName}`,
        worldSpine ? `World Spine: ${worldSpine}` : '',
        `Entry A: ${gap.entityA.name} (${gap.entityA.entityType}) — ${gap.entityA.summary || 'No summary'}`,
        `Entry B: ${gap.entityB.name} (${gap.entityB.entityType}) — ${gap.entityB.summary || 'No summary'}`,
        '',
        'Suggest an interesting narrative relationship between Entry A and Entry B.',
        'Respond ONLY with valid JSON:',
        '{',
        `  "category": "${categoryGuess}",`,
        '  "label": "Short relationship role (2-4 words)",',
        '  "sourceToTargetScore": 25,',
        '  "targetToSourceScore": -15,',
        '  "notes": "1-2 sentences explaining their dynamic or tension."',
        '}',
      ]
        .filter(Boolean)
        .join('\n');

      const raw = await nanoGptClient.complete({
        messages: [
          {
            role: 'system',
            content: 'You are a concise worldbuilding assistant. Output ONLY valid JSON.',
          },
          { role: 'user', content: prompt },
        ],
      });

      const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
      const jsonStr = fenced?.[1]?.trim() ?? raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1);
      const parsed = JSON.parse(jsonStr) as Record<string, unknown>;

      const catRaw = parsed['category'];
      const category: RelationshipCategory =
        catRaw === 'diplomacy' ||
        catRaw === 'family' ||
        catRaw === 'org' ||
        catRaw === 'personal'
          ? catRaw
          : categoryGuess;

      setEditing(null);
      setDraft({
        sourceEntityId: canonicalId(gap.entityA),
        targetEntityId: canonicalId(gap.entityB),
        category,
        label: typeof parsed['label'] === 'string' ? parsed['label'].trim() : 'Uneasy Tie',
        sourceToTargetScore:
          typeof parsed['sourceToTargetScore'] === 'number'
            ? parsed['sourceToTargetScore']
            : 0,
        targetToSourceScore:
          typeof parsed['targetToSourceScore'] === 'number'
            ? parsed['targetToSourceScore']
            : 0,
        bloodlineFlag: null,
        validFromOrder: null,
        validToOrder: null,
        notes: typeof parsed['notes'] === 'string' ? parsed['notes'].trim() : '',
        isAiDraft: true,
      });
      setModalOpen(true);
    } catch (err) {
      setCollideError(
        err instanceof Error
          ? err.message
          : 'Could not draft a connection. Check your NanoGPT key in Settings or create one manually.',
      );
    } finally {
      setCollidingKey(null);
    }
  };

  const openLineageGenerator = (mode: LineageMode) => {
    setLineageDefaultMode(mode);
    setLineageModalOpen(true);
  };

  const handleGenerateLineage = (opts: GenerateLineageOptions) => {
    const anchor = opts.anchorEntityId
      ? entities.find((e) => (e.overridesEntityId ?? e.id) === opts.anchorEntityId) ?? null
      : null;
    const result = generateLineageTree({
      mode: opts.mode,
      generations: opts.generations,
      size: opts.size,
      dramaLevel: opts.dramaLevel,
      packId: settingPackId,
      anchorEntity: anchor
        ? {
            id: anchor.id,
            overridesEntityId: anchor.overridesEntityId,
            name: anchor.name,
            entityType: anchor.entityType,
          }
        : null,
      seed: opts.seed,
    });
    setLineageProposalItems(result.proposals);
    setLineageProposalOpen(true);
  };

  const applyLineageProposals = async (resolved: ProposalItem[]) => {
    const nameToId = new Map<string, string>();
    for (const ent of entities) {
      nameToId.set(ent.name.toLowerCase(), canonicalId(ent));
    }

    let createdEntities = 0;
    let createdRels = 0;

    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (item.proposalKind !== 'create_entity' || !item.entityPayload) continue;
      const ep = item.entityPayload;
      if (!ep.name.trim()) continue;
      const created = await createEntity({
        worldId,
        branchId,
        entityType: (ep.entityType as EntityType) || 'character',
        name: ep.name.trim(),
        status: (ep.status as EntityStatus) || 'draft',
        summary: ep.summary,
        body: ep.body,
        fields: ep.fields,
        tags: ep.tags,
        aliases: ep.aliases,
      });
      nameToId.set(created.name.toLowerCase(), created.overridesEntityId ?? created.id);
      createdEntities += 1;
    }

    for (const item of resolved) {
      if (item.status !== 'accepted' && item.status !== 'edited') continue;
      if (item.proposalKind !== 'create_relationship' || !item.relationshipPayload) continue;
      const rp = item.relationshipPayload;
      const srcId = rp.sourceEntityId ?? nameToId.get(rp.sourceName.toLowerCase());
      const dstId = rp.targetEntityId ?? nameToId.get(rp.targetName.toLowerCase());
      if (!srcId || !dstId || srcId === dstId) continue;
      await createRelationship({
        worldId,
        branchId,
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
      createdRels += 1;
    }

    if (createdEntities > 0 && onEntitiesChanged) {
      await onEntitiesChanged();
    }
    await refresh();
    if (createdEntities > 0 || createdRels > 0) {
      setLineageNotice(
        `Saved ${createdEntities} ${createdEntities === 1 ? 'entry' : 'entries'} and ${createdRels} ${createdRels === 1 ? 'link' : 'links'}.`,
      );
      window.setTimeout(() => setLineageNotice(null), 3500);
    }
  };

  if (entities.length < 2) {
    return (
      <>
        <Card elevated className="space-y-3 py-10 text-center">
          <GitFork className="mx-auto h-7 w-7 text-[var(--ww-accent)]" />
          <h3 className="font-literary text-lg font-semibold">Relationships &amp; Diplomacy</h3>
          <p className="mx-auto max-w-md text-sm text-[var(--ww-text-muted)]">
            Create at least two Wiki entries (characters, factions, or groups) to map diplomacy webs, family bloodlines, and rivalries — or generate a full tree offline.
          </p>
          <div className="flex justify-center pt-1">
            <Button size="sm" variant="secondary" onClick={() => openLineageGenerator('family')}>
              <GitFork className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Generate Tree
            </Button>
          </div>
        </Card>
        <GenerateLineageModal
          open={lineageModalOpen}
          defaultMode={lineageDefaultMode}
          entities={entities}
          onClose={() => setLineageModalOpen(false)}
          onGenerate={handleGenerateLineage}
        />
        <ProposalSheet
          open={lineageProposalOpen}
          title="Review Generated Tree"
          subtitle="100% offline lineage or org hierarchy. Accept, edit, or reject before saving."
          items={lineageProposalItems}
          onClose={() => setLineageProposalOpen(false)}
          onApply={applyLineageProposals}
        />
      </>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-tabs & Add button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface)] p-1">
          {(
            [
              { id: 'diplomacy', label: 'Diplomacy Web' },
              { id: 'family', label: 'Family & Bloodlines' },
              { id: 'org', label: 'Org & Personal' },
              { id: 'all', label: `All (${relationships.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                subTab === tab.id
                  ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)]'
                  : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openLineageGenerator(subTab === 'family' ? 'family' : 'org')}
          >
            <GitFork className="h-3.5 w-3.5 text-[var(--ww-accent)]" /> Generate Tree
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setEditing(null);
              setDraft(null);
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Relationship
          </Button>
        </div>
      </div>

      {loading ? (
        <p className="py-6 text-center text-xs text-[var(--ww-text-muted)]">
          Loading relationships…
        </p>
      ) : subTab === 'family' ? (
        <FamilyTreeView
          entities={entities}
          relationships={filteredRelationships}
          onEdit={(rel) => {
            setEditing(rel);
            setDraft(null);
            setModalOpen(true);
          }}
          onDelete={(id) => void handleDelete(id)}
          onNavigateEntity={onNavigateEntity}
          onGenerateTree={() => openLineageGenerator('family')}
        />
      ) : (
        <DiplomacyWeb
          entities={entities}
          relationships={filteredRelationships}
          onEdit={(rel) => {
            setEditing(rel);
            setDraft(null);
            setModalOpen(true);
          }}
          onDelete={(id) => void handleDelete(id)}
          onNavigateEntity={onNavigateEntity}
          onGenerateTree={() => openLineageGenerator('org')}
        />
      )}

      {/* Quiet Gap-Spotter */}
      {gaps.length > 0 && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-literary text-base font-semibold text-[var(--ww-text)]">
                Unconnected Pairs (Gap-Spotter)
              </h3>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Factions and characters with no recorded link yet. Connect them manually, roll an offline tension, or ask AI to suggest a dynamic.
              </p>
            </div>
          </div>

          {collideError && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-3 py-2 text-xs text-[var(--ww-danger)]">
              {collideError}
            </div>
          )}

          <div className="grid gap-2.5 sm:grid-cols-2">
            {gaps.map((gap) => {
              const key = `${canonicalId(gap.entityA)}::${canonicalId(gap.entityB)}`;
              const isColliding = collidingKey === key;
              return (
                <div
                  key={key}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-medium text-[var(--ww-text)]">
                      <span className="truncate">{gap.entityA.name}</span>
                      <span className="text-[var(--ww-text-muted)]">&amp;</span>
                      <span className="truncate">{gap.entityB.name}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[var(--ww-text-muted)]">
                      <Badge tone="neutral">{gap.entityA.entityType}</Badge>
                      <Badge tone="neutral">{gap.entityB.entityType}</Badge>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditing(null);
                        setDraft({
                          sourceEntityId: canonicalId(gap.entityA),
                          targetEntityId: canonicalId(gap.entityB),
                          category:
                            gap.entityA.entityType === 'faction' ||
                            gap.entityB.entityType === 'faction'
                              ? 'diplomacy'
                              : 'personal',
                          label: '',
                          sourceToTargetScore: 0,
                          targetToSourceScore: 0,
                          bloodlineFlag: null,
                          validFromOrder: null,
                          validToOrder: null,
                          notes: '',
                        });
                        setModalOpen(true);
                      }}
                    >
                      Connect
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleRollTension(gap)}
                      title="Roll an offline dramatic relationship tension (zero AI)"
                    >
                      <Dices className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                      Roll Tension
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isColliding}
                      onClick={() => void handleCollide(gap)}
                      title="Ask AI to suggest how these two might collide"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--ww-accent)]" />
                      {isColliding ? 'Drafting…' : 'Collide these'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <RelationshipModal
        open={modalOpen}
        worldId={worldId}
        branchId={branchId}
        entities={entities}
        editing={editing}
        initialDraft={draft}
        onClose={() => setModalOpen(false)}
        onSave={handleSave}
      />

      <GenerateLineageModal
        open={lineageModalOpen}
        defaultMode={lineageDefaultMode}
        entities={entities}
        onClose={() => setLineageModalOpen(false)}
        onGenerate={handleGenerateLineage}
      />

      <ProposalSheet
        open={lineageProposalOpen}
        title="Review Generated Tree"
        subtitle="100% offline lineage or org hierarchy. Accept, edit, or reject before saving."
        items={lineageProposalItems}
        onClose={() => setLineageProposalOpen(false)}
        onApply={applyLineageProposals}
      />

      {lineageNotice && (
        <div className="fixed bottom-20 right-5 z-40 rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-surface-elevated)] px-3.5 py-2 text-xs text-[var(--ww-text)] shadow-lg lg:bottom-5">
          {lineageNotice}
        </div>
      )}
    </div>
  );
}
