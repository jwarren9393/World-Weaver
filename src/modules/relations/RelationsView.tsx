import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dices, GitFork, Plus, Sparkles } from 'lucide-react';
import { nanoGptClient } from '../../core/ai';
import { Badge, Button, Card } from '../../shared';
import { generateTension } from '../generators';
import type { SettingPackId } from '../worlds';
import { DiplomacyWeb } from './DiplomacyWeb';
import { FamilyTreeView } from './FamilyTreeView';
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
}: RelationsViewProps): React.JSX.Element {
  const [relationships, setRelationships] = useState<RelationshipRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<RelationsSubTab>('diplomacy');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RelationshipRecord | null>(null);
  const [draft, setDraft] = useState<RelationshipDraft | null>(null);

  const [collidingKey, setCollidingKey] = useState<string | null>(null);
  const [collideError, setCollideError] = useState<string | null>(null);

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

  if (entities.length < 2) {
    return (
      <Card elevated className="space-y-2 py-10 text-center">
        <GitFork className="mx-auto h-7 w-7 text-[var(--ww-accent)]" />
        <h3 className="font-literary text-lg font-semibold">Relationships &amp; Diplomacy</h3>
        <p className="mx-auto max-w-md text-sm text-[var(--ww-text-muted)]">
          Create at least two Wiki entries (characters, factions, or groups) to map diplomacy webs, family bloodlines, and rivalries.
        </p>
      </Card>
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
    </div>
  );
}
