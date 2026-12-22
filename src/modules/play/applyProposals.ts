import type { ProposalItem } from '../../shared';
import {
  createEntity,
  ENTITY_TYPES,
  updateEntity,
  type EntityRecord,
  type EntityType,
} from '../entities';
import { createPerspective } from '../knowledge';
import {
  createCanonProposal,
  listCanonProposals,
  updateCanonProposalStatus,
} from '../memory';
import {
  createRelationship,
  updateRelationship,
  type RelationshipRecord,
} from '../relations';
import { createEvent } from '../timeline';

export interface ApplyPlayProposalsInput {
  worldId: string;
  branchId: string;
  sessionId: string;
  items: readonly ProposalItem[];
  existingEntities: readonly EntityRecord[];
  existingRelationships: readonly RelationshipRecord[];
  persistedProposalIds?: ReadonlySet<string>;
}

export async function applyPlayProposals(
  input: ApplyPlayProposalsInput,
): Promise<{
  appliedCount: number;
  rejectedCount: number;
  skippedCount: number;
  unresolvedSummaries: string[];
}> {
  const existingProposals = await listCanonProposals(input.worldId, {
    sessionId: input.sessionId,
  });
  const alreadyResolvedIds = new Set(
    existingProposals
      .filter((p) => p.status !== 'pending')
      .map((p) => p.id),
  );
  const existingProposalIds = new Set(existingProposals.map((p) => p.id));

  const entityByName = new Map<string, EntityRecord>();
  for (const ent of input.existingEntities) {
    entityByName.set(ent.name.trim().toLowerCase(), ent);
    for (const alias of ent.aliases) {
      const k = alias.trim().toLowerCase();
      if (k && !entityByName.has(k)) entityByName.set(k, ent);
    }
  }

  const findEntityId = (name: string | undefined): string | null => {
    if (!name) return null;
    const hit = entityByName.get(name.trim().toLowerCase());
    return hit ? (hit.overridesEntityId ?? hit.id) : null;
  };

  let appliedCount = 0;
  let rejectedCount = 0;
  let skippedCount = 0;
  const unresolvedSummaries: string[] = [];

  for (const item of input.items) {
    if (alreadyResolvedIds.has(item.id)) {
      skippedCount += 1;
      continue;
    }
    const isPersisted =
      (input.persistedProposalIds?.has(item.id) ?? false) ||
      existingProposalIds.has(item.id);
    const payloadToStore = (
      item.entityPayload ??
      item.eventPayload ??
      item.relationshipPayload ??
      item.perspectivePayload ??
      {}
    ) as unknown as Record<string, unknown>;

    if (item.status === 'rejected') {
      rejectedCount += 1;
      if (isPersisted) {
        await updateCanonProposalStatus(item.id, 'rejected');
      } else {
        await createCanonProposal({
          id: item.id,
          worldId: input.worldId,
          branchId: input.branchId,
          sessionId: input.sessionId,
          proposalKind: item.proposalKind,
          targetRef: item.targetEntityId
            ? { entityId: item.targetEntityId }
            : item.targetRelationshipId
              ? { relationshipId: item.targetRelationshipId }
              : {},
          payload: payloadToStore,
          summary: item.summary,
          status: 'rejected',
        });
      }
      alreadyResolvedIds.add(item.id);
      continue;
    }
    if (item.status !== 'accepted' && item.status !== 'edited') {
      continue;
    }

    let didApply = false;
    let unresolvedLabel: string | null = null;

    if (item.proposalKind === 'create_entity' && item.entityPayload) {
      const ep = item.entityPayload;
      const validType: EntityType = ENTITY_TYPES.includes(ep.entityType as EntityType)
        ? (ep.entityType as EntityType)
        : 'character';
      const created = await createEntity({
        worldId: input.worldId,
        branchId: input.branchId,
        entityType: validType,
        name: ep.name,
        status: 'draft',
        summary: ep.summary,
        body: ep.body,
        fields: ep.fields,
        tags: ep.tags,
        aliases: ep.aliases,
      });
      entityByName.set(created.name.trim().toLowerCase(), created);
      didApply = true;
    } else if (item.proposalKind === 'edit_entity' && item.entityPayload) {
      const ep = item.entityPayload;
      const targetId = item.targetEntityId ?? findEntityId(ep.name);
      const existingEnt = targetId
        ? input.existingEntities.find((e) => e.id === targetId || e.overridesEntityId === targetId)
        : undefined;
      if (targetId) {
        await updateEntity(
          targetId,
          {
            name: ep.name,
            summary: ep.summary,
            ...(ep.body.trim() ? { body: ep.body } : {}),
            ...(Object.keys(ep.fields).length > 0
              ? { fields: { ...(existingEnt?.fields ?? {}), ...ep.fields } }
              : {}),
            ...(ep.tags.length > 0 ? { tags: ep.tags } : {}),
            ...(ep.aliases.length > 0 ? { aliases: ep.aliases } : {}),
          },
          input.branchId,
        );
        didApply = true;
      } else {
        unresolvedLabel = `Entity "${ep.name}" not found`;
      }
    } else if (item.proposalKind === 'create_event' && item.eventPayload) {
      const evp = item.eventPayload;
      const participantIds = evp.participantNames
        .map((n) => findEntityId(n))
        .filter((id): id is string => Boolean(id));
      await createEvent({
        worldId: input.worldId,
        branchId: input.branchId,
        title: evp.title,
        dateLabel: evp.dateLabel,
        sortOrder: evp.sortOrder,
        track: evp.track || 'main',
        summary: evp.summary,
        body: evp.body,
        participantEntityIds: participantIds,
      });
      didApply = true;
    } else if (
      (item.proposalKind === 'create_relationship' ||
        item.proposalKind === 'update_relationship') &&
      item.relationshipPayload
    ) {
      const rp = item.relationshipPayload;
      const srcId = rp.sourceEntityId ?? findEntityId(rp.sourceName);
      const tgtId = rp.targetEntityId ?? findEntityId(rp.targetName);
      if (srcId && tgtId) {
        const existingRel =
          (item.targetRelationshipId
            ? input.existingRelationships.find((r) => r.id === item.targetRelationshipId)
            : undefined) ??
          input.existingRelationships.find((r) => {
            const rSrc = r.sourceEntityId;
            const rTgt = r.targetEntityId;
            return (
              r.category === rp.category &&
              ((rSrc === srcId && rTgt === tgtId) || (rSrc === tgtId && rTgt === srcId))
            );
          });

        if (existingRel) {
          const isReversed =
            existingRel.sourceEntityId === tgtId && existingRel.targetEntityId === srcId;
          await updateRelationship(
            existingRel.id,
            {
              label: rp.label,
              sourceToTargetScore: isReversed ? rp.targetToSourceScore : rp.sourceToTargetScore,
              targetToSourceScore: isReversed ? rp.sourceToTargetScore : rp.targetToSourceScore,
              notes: rp.notes,
              ...(rp.bloodlineFlag !== undefined ? { bloodlineFlag: rp.bloodlineFlag } : {}),
              ...(rp.validFromOrder !== undefined ? { validFromOrder: rp.validFromOrder } : {}),
              ...(rp.validToOrder !== undefined ? { validToOrder: rp.validToOrder } : {}),
            },
            input.branchId,
          );
        } else {
          await createRelationship({
            worldId: input.worldId,
            branchId: input.branchId,
            sourceEntityId: srcId,
            targetEntityId: tgtId,
            category: rp.category,
            label: rp.label,
            sourceToTargetScore: rp.sourceToTargetScore,
            targetToSourceScore: rp.targetToSourceScore,
            notes: rp.notes,
            bloodlineFlag: rp.bloodlineFlag,
            validFromOrder: rp.validFromOrder ?? null,
            validToOrder: rp.validToOrder ?? null,
          });
        }
        didApply = true;
      } else {
        const missing = [
          !srcId ? rp.sourceName || 'source' : null,
          !tgtId ? rp.targetName || 'target' : null,
        ].filter(Boolean);
        unresolvedLabel = `Relationship endpoint not found: ${missing.join(', ')}`;
      }
    } else if (item.proposalKind === 'create_perspective' && item.perspectivePayload) {
      const pp = item.perspectivePayload;
      const subjectEntityId = pp.subjectEntityId ?? findEntityId(pp.subjectName);
      const holderEntityId =
        pp.perspectiveKind === 'objective'
          ? null
          : (pp.holderEntityId ?? findEntityId(pp.holderName));

      if (subjectEntityId || pp.subjectEventId) {
        await createPerspective({
          worldId: input.worldId,
          branchId: input.branchId,
          subjectEntityId,
          subjectEventId: pp.subjectEventId ?? null,
          perspectiveKind: pp.perspectiveKind,
          holderEntityId,
          claimSummary: pp.claimSummary,
          claimBody: pp.claimBody,
          confidence: pp.confidence,
        });
        didApply = true;
      } else {
        unresolvedLabel = `Perspective subject "${pp.subjectName || 'unknown'}" not found`;
      }
    }

    if (didApply) {
      appliedCount += 1;
      if (isPersisted) {
        await updateCanonProposalStatus(
          item.id,
          item.status,
          item.status === 'edited' ? payloadToStore : undefined,
        );
      } else {
        await createCanonProposal({
          id: item.id,
          worldId: input.worldId,
          branchId: input.branchId,
          sessionId: input.sessionId,
          proposalKind: item.proposalKind,
          targetRef: item.targetEntityId
            ? { entityId: item.targetEntityId }
            : item.targetRelationshipId
              ? { relationshipId: item.targetRelationshipId }
              : {},
          payload: payloadToStore,
          summary: item.summary,
          status: item.status,
        });
      }
      alreadyResolvedIds.add(item.id);
    } else if (unresolvedLabel) {
      unresolvedSummaries.push(unresolvedLabel);
    }
  }

  return { appliedCount, rejectedCount, skippedCount, unresolvedSummaries };
}
