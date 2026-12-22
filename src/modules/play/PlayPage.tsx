import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Brain,
  ChevronLeft,
  ChevronRight,
  Feather,
  GitBranch,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  getNanoGptSettings,
  hasActiveTextAiConfig,
  NanoGptCancelledError,
  nanoGptClient,
} from '../../core/ai';
import {
  Badge,
  Button,
  Card,
  ProposalSheet,
  type ProposalItem,
  type ProposalKind,
} from '../../shared';
import { listMaps, type MapRecord } from '../atlas';
import {
  assembleDropInContext,
  runLibrarianRetrieval,
  type DropInContextPacket,
} from '../dropin';
import { listEntities, type EntityRecord } from '../entities';
import {
  createCanonProposal,
  extractCanonProposalsFromSession,
  foldLivingMemory,
  getLivingMemoryState,
  listCanonProposals,
  type CanonProposalRecord,
  type LivingMemoryRecord,
} from '../memory';
import { listRelationships, type RelationshipRecord } from '../relations';
import { listEras, type EraRecord } from '../timeline';
import { useWorld, WorldModal } from '../worlds';
import { applyPlayProposals } from './applyProposals';
import { DropInModal, type DropInDraft } from './DropInModal';
import { buildPlayMessagesPayload } from './promptBuilder';
import {
  addPlayMessageSwipe,
  appendPlayMessage,
  createPlaySession,
  deletePlayMessage,
  deletePlaySession,
  forkPlaySessionAtMessage,
  getPlaySessionMeta,
  listPlayMessages,
  listPlaySessions,
  savePlaySessionMeta,
  selectPlayMessageSwipe,
  updatePlayMessageContent,
} from './repository';
import {
  DEFAULT_PLAY_SESSION_META,
  SCENE_MOOD_LABELS,
  SCENE_MOODS,
  type PlayMessageRecord,
  type PlaySessionMeta,
  type PlaySessionRecord,
  type SceneMood,
} from './types';

function proposalRecordToItem(rec: CanonProposalRecord): ProposalItem {
  const payload = rec.payload;
  const kind = rec.proposalKind as ProposalKind;
  const base: ProposalItem = {
    id: rec.id,
    proposalKind: kind,
    title: rec.summary || kind,
    summary: rec.summary,
    status: rec.status,
  };
  if (typeof rec.targetRef['entityId'] === 'string') {
    base.targetEntityId = rec.targetRef['entityId'];
  }
  if (typeof rec.targetRef['relationshipId'] === 'string') {
    base.targetRelationshipId = rec.targetRef['relationshipId'];
  }
  if (kind === 'create_entity' || kind === 'edit_entity') {
    base.entityPayload = payload as unknown as ProposalItem['entityPayload'];
  } else if (kind === 'create_event') {
    base.eventPayload = payload as unknown as ProposalItem['eventPayload'];
  } else if (kind === 'create_relationship' || kind === 'update_relationship') {
    base.relationshipPayload = payload as unknown as ProposalItem['relationshipPayload'];
  } else if (kind === 'create_perspective') {
    base.perspectivePayload = payload as unknown as ProposalItem['perspectivePayload'];
  }
  return base;
}

export function PlayPage(): React.JSX.Element {
  const { worlds, activeWorld, activeBranch, createWorld } = useWorld();
  const [searchParams, setSearchParams] = useSearchParams();

  const [worldModalOpen, setWorldModalOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [dropInOpen, setDropInOpen] = useState(false);

  const [initialDropIn, setInitialDropIn] = useState<{
    mapId: string | null;
    pinId: string | null;
    entityId: string | null;
    dateOrder: number | null;
  }>({ mapId: null, pinId: null, entityId: null, dateOrder: null });

  const [maps, setMaps] = useState<MapRecord[]>([]);
  const [eras, setEras] = useState<EraRecord[]>([]);
  const [entities, setEntities] = useState<EntityRecord[]>([]);
  const [relationships, setRelationships] = useState<RelationshipRecord[]>([]);

  const [sessions, setSessions] = useState<PlaySessionRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const activeSessionIdRef = useRef<string | null>(activeSessionId);
  activeSessionIdRef.current = activeSessionId;
  const [sessionMeta, setSessionMeta] = useState<PlaySessionMeta>({
    ...DEFAULT_PLAY_SESSION_META,
  });
  const [messages, setMessages] = useState<PlayMessageRecord[]>([]);
  const [contextPacket, setContextPacket] = useState<DropInContextPacket | null>(null);
  const [livingMemory, setLivingMemory] = useState<LivingMemoryRecord | null>(null);
  const [pendingProposals, setPendingProposals] = useState<CanonProposalRecord[]>([]);

  const [composerText, setComposerText] = useState('');
  const [replyMode, setReplyMode] = useState<'character' | 'narrator' | 'director'>('character');
  const [selectedSpeakerId, setSelectedSpeakerId] = useState<string>('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingRole, setStreamingRole] = useState<'assistant' | 'narrator' | 'director'>(
    'assistant',
  );
  const [playError, setPlayError] = useState<string | null>(null);
  const [memoryNote, setMemoryNote] = useState<string | null>(null);
  const [folding, setFolding] = useState(false);
  const [extracting, setExtracting] = useState(false);

  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [rewritingMsgId, setRewritingMsgId] = useState<string | null>(null);
  const [rewritePrompt, setRewritePrompt] = useState('');
  const [confirmDeleteSessionId, setConfirmDeleteSessionId] = useState<string | null>(null);

  const [proposalSheetOpen, setProposalSheetOpen] = useState(false);
  const [proposalItems, setProposalItems] = useState<ProposalItem[]>([]);
  const [persistedProposalIds, setPersistedProposalIds] = useState<Set<string>>(new Set());

  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const turnInFlightRef = useRef(false);
  const foldingSessionsRef = useRef<Set<string>>(new Set());

  // Cancel any active SSE stream on session switch or unmount (F-04)
  useEffect(() => {
    return () => {
      nanoGptClient.cancelActiveStream();
    };
  }, [activeSessionId]);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );

  const entityNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entities) {
      map.set(e.id, e.name);
      if (e.overridesEntityId) map.set(e.overridesEntityId, e.name);
    }
    return map;
  }, [entities]);

  const aiSettings = getNanoGptSettings();
  const hasAiConfig = hasActiveTextAiConfig(aiSettings);
  const hasDefaultModel = Boolean(aiSettings.defaultModel.trim());
  const aiReady = hasAiConfig && hasDefaultModel;

  // Load world-level catalogs & sessions
  const worldDataReqRef = useRef(0);
  const refreshWorldData = useCallback(async () => {
    const reqId = ++worldDataReqRef.current;
    if (!activeWorld || !activeBranch) {
      setMaps([]);
      setEras([]);
      setEntities([]);
      setRelationships([]);
      setSessions([]);
      setActiveSessionId(null);
      return;
    }
    const [loadedMaps, loadedEras, loadedEntities, loadedRels, loadedSessions] =
      await Promise.all([
        listMaps(activeWorld.id),
        listEras(activeWorld.id, activeBranch.id),
        listEntities(activeWorld.id, activeBranch.id),
        listRelationships(activeWorld.id, activeBranch.id),
        listPlaySessions(activeWorld.id, activeBranch.id),
      ]);
    if (reqId !== worldDataReqRef.current) return;
    setMaps(loadedMaps);
    setEras(loadedEras);
    setEntities(loadedEntities);
    setRelationships(loadedRels);
    setSessions(loadedSessions);
    setActiveSessionId((prev) => {
      if (prev && loadedSessions.some((s) => s.id === prev)) return prev;
      return loadedSessions[0]?.id ?? null;
    });
  }, [activeWorld, activeBranch]);

  useEffect(() => {
    void refreshWorldData();
  }, [refreshWorldData]);

  // Handle Atlas -> Play deep link (?map=&pin=&entity=&date=)
  useEffect(() => {
    const mapParam = searchParams.get('map');
    const pinParam = searchParams.get('pin');
    const entityParam = searchParams.get('entity');
    const dateParam = searchParams.get('date');
    if (mapParam || pinParam || entityParam || dateParam) {
      const parsedDate =
        dateParam !== null && dateParam.trim() !== '' && Number.isFinite(Number(dateParam))
          ? Math.round(Number(dateParam))
          : null;
      setInitialDropIn({
        mapId: mapParam,
        pinId: pinParam,
        entityId: entityParam,
        dateOrder: parsedDate,
      });
      setDropInOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Load active session state (messages, meta, 4D slice, living memory, pending proposals)
  const sessionStateReqRef = useRef(0);
  const refreshSessionState = useCallback(async () => {
    const reqId = ++sessionStateReqRef.current;
    if (!activeSession || !activeWorld) {
      setMessages([]);
      setContextPacket(null);
      setLivingMemory(null);
      setPendingProposals([]);
      return;
    }

    const [msgs, meta, packet, mem, pending] = await Promise.all([
      listPlayMessages(activeSession.id),
      getPlaySessionMeta(activeSession.id),
      assembleDropInContext({
        worldId: activeSession.worldId,
        branchId: activeSession.branchId,
        anchorMapId: activeSession.anchorMapId,
        anchorPinId: activeSession.anchorPinId,
        anchorDateOrder: activeSession.anchorDateOrder,
        castEntityIds: activeSession.castEntityIds,
        personaEntityId: activeSession.personaEntityId,
      }),
      getLivingMemoryState(activeSession.id),
      listCanonProposals(activeWorld.id, {
        sessionId: activeSession.id,
        status: 'pending',
      }),
    ]);
    if (reqId !== sessionStateReqRef.current) return;

    setMessages(msgs);
    setSessionMeta(meta);
    setContextPacket(packet);
    setLivingMemory(mem);
    setPendingProposals(pending);

    if (activeSession.castEntityIds.length > 0) {
      setSelectedSpeakerId((prev) =>
        prev && activeSession.castEntityIds.includes(prev)
          ? prev
          : (activeSession.castEntityIds[0] ?? ''),
      );
    } else {
      setSelectedSpeakerId('');
    }
  }, [activeSession, activeWorld]);

  useEffect(() => {
    void refreshSessionState();
  }, [refreshSessionState]);

  useEffect(() => {
    if (streaming) {
      streamEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [streaming, streamingText]);

  const handleCreateSession = async (draft: DropInDraft) => {
    if (!activeWorld || !activeBranch) return;
    const created = await createPlaySession(
      {
        worldId: activeWorld.id,
        branchId: activeBranch.id,
        title: draft.title,
        anchorMapId: draft.anchorMapId,
        anchorPinId: draft.anchorPinId,
        anchorDateOrder: draft.anchorDateOrder,
        castEntityIds: draft.castEntityIds,
        personaEntityId: draft.personaEntityId,
      },
      {
        sceneMood: draft.sceneMood,
        openingPremise: draft.openingPremise,
        autoFold: true,
        librarianEnabled: true,
      },
    );
    await refreshWorldData();
    setActiveSessionId(created.id);
    setPlayError(null);
    setMemoryNote(null);
  };

  const handleDeleteSession = async (sessionId: string) => {
    if (activeSessionId === sessionId) {
      nanoGptClient.cancelActiveStream();
      setActiveSessionId(null);
    }
    await deletePlaySession(sessionId);
    await refreshWorldData();
  };

  const handleChangeMood = async (mood: SceneMood) => {
    if (!activeSession) return;
    const updated = await savePlaySessionMeta(activeSession.id, { sceneMood: mood });
    setSessionMeta(updated);
  };

  const isMemoryNewerOrEqual = (
    next: LivingMemoryRecord,
    current: LivingMemoryRecord | null,
  ): boolean => {
    if (!current) return true;
    const nextOrder = next.state.coveredThroughSortOrder ?? -1;
    const currOrder = current.state.coveredThroughSortOrder ?? -1;
    if (nextOrder !== currOrder) return nextOrder > currOrder;
    return next.updatedAt >= current.updatedAt;
  };

  const triggerSilentAutoFold = useCallback(
    async (
      session: PlaySessionRecord,
      meta: PlaySessionMeta,
      latestMessages: PlayMessageRecord[],
      existingMem: LivingMemoryRecord | null,
    ) => {
      if (!meta.autoFold || !aiReady) return;
      if (foldingSessionsRef.current.has(session.id)) return;
      foldingSessionsRef.current.add(session.id);
      if (activeSessionIdRef.current === session.id) {
        setFolding(true);
      }
      try {
        const foldable = latestMessages.map((m) => ({
          id: m.id,
          role: m.role,
          speakerName: m.speakerEntityId ? (entityNameById.get(m.speakerEntityId) ?? null) : null,
          content: m.content,
          sortOrder: m.sortOrder,
        }));
        const nextMem = await foldLivingMemory({
          sessionId: session.id,
          branchId: session.branchId,
          anchorDateOrder: session.anchorDateOrder,
          messages: foldable,
          existing: existingMem,
          model: getNanoGptSettings().defaultModel,
        });
        if (nextMem && activeSessionIdRef.current === session.id) {
          setLivingMemory((prev) => (isMemoryNewerOrEqual(nextMem, prev) ? nextMem : prev));
          setMemoryNote(null);
        }
      } catch (err) {
        if (activeSessionIdRef.current === session.id) {
          setMemoryNote(
            err instanceof Error
              ? `Auto-fold paused: ${err.message}`
              : 'Auto-fold paused.',
          );
        }
      } finally {
        foldingSessionsRef.current.delete(session.id);
        if (activeSessionIdRef.current === session.id) {
          setFolding(false);
        }
      }
    },
    [aiReady, entityNameById],
  );

  const runAiTurn = async (options: {
    userContent?: string;
    rewriteTargetId?: string;
    rewriteDirection?: string;
    regenerateTargetId?: string;
  }) => {
    if (!activeSession || !contextPacket || streaming || turnInFlightRef.current) return;
    if (!aiReady) {
      setPlayError('Connect your AI API key and pick a default model in Settings first.');
      return;
    }

    const turnSessionId = activeSession.id;
    const turnSession = activeSession;
    const turnMeta = sessionMeta;
    const turnMemory = livingMemory;
    const turnPacket = contextPacket;

    turnInFlightRef.current = true;
    setPlayError(null);
    let workingMessages = [...messages];

    try {
      if (options.userContent !== undefined && options.userContent.trim()) {
        const userMsg = await appendPlayMessage({
          sessionId: turnSessionId,
          role: 'user',
          speakerEntityId: turnSession.personaEntityId,
          content: options.userContent.trim(),
        });
        workingMessages = [...workingMessages, userMsg];
        if (activeSessionIdRef.current !== turnSessionId) return;
        setMessages(workingMessages);
        setComposerText('');
      }

      const swipeTargetId = options.regenerateTargetId ?? options.rewriteTargetId;
      const targetMsg = swipeTargetId
        ? workingMessages.find((m) => m.id === swipeTargetId)
        : undefined;

      const targetRole: 'assistant' | 'narrator' | 'director' = targetMsg
        ? targetMsg.role === 'narrator' || targetMsg.role === 'director'
          ? targetMsg.role
          : 'assistant'
        : replyMode === 'narrator'
          ? 'narrator'
          : replyMode === 'director'
            ? 'director'
            : 'assistant';

      const targetResponseMode: 'character' | 'narrator' | 'director' =
        targetRole === 'narrator'
          ? 'narrator'
          : targetRole === 'director'
            ? 'director'
            : 'character';

      const speakerId = targetMsg
        ? targetMsg.speakerEntityId
        : targetRole === 'assistant' && selectedSpeakerId
          ? selectedSpeakerId
          : null;
      const speakerName = speakerId ? (entityNameById.get(speakerId) ?? null) : null;

      // Optional Librarian retrieval for extra lore (scoped per-turn, never persisted to contextPacket)
      let packetForTurn = turnPacket;
      const latestQueryText =
        options.userContent ??
        options.rewriteDirection ??
        workingMessages[workingMessages.length - 1]?.content ??
        '';

      if (turnMeta.librarianEnabled && latestQueryText.trim()) {
        const includedIds = new Set<string>();
        for (const c of turnPacket.cast) includedIds.add(c.rootId);
        for (const n of turnPacket.neighborhoodCards) includedIds.add(n.rootId);
        if (turnPacket.persona) includedIds.add(turnPacket.persona.rootId);
        if (turnPacket.anchorLocation) includedIds.add(turnPacket.anchorLocation.rootId);

        const retrieved = await runLibrarianRetrieval({
          worldId: turnSession.worldId,
          branchId: turnSession.branchId,
          queryText: latestQueryText,
          alreadyIncludedRootIds: includedIds,
          useAi: true,
          model: aiSettings.defaultModel,
        });
        if (activeSessionIdRef.current !== turnSessionId) return;
        if (retrieved.length > 0) {
          packetForTurn = { ...turnPacket, librarianCards: retrieved };
        }
      }

      // Slice history cleanly: inclusive of target for rewrite, exclusive for regenerate (F-29)
      let messagesForPrompt = workingMessages;
      if (options.rewriteTargetId) {
        const idx = workingMessages.findIndex((m) => m.id === options.rewriteTargetId);
        messagesForPrompt = idx >= 0 ? workingMessages.slice(0, idx + 1) : workingMessages;
      } else if (options.regenerateTargetId) {
        const idx = workingMessages.findIndex((m) => m.id === options.regenerateTargetId);
        messagesForPrompt = idx >= 0 ? workingMessages.slice(0, idx) : workingMessages;
      }

      const payload = buildPlayMessagesPayload({
        contextPacket: packetForTurn,
        livingMemory: turnMemory?.state ?? null,
        messages: messagesForPrompt,
        sceneMood: turnMeta.sceneMood,
        openingPremise: turnMeta.openingPremise,
        responseMode: targetResponseMode,
        targetSpeakerName: speakerName,
        entityNameById,
        rewriteInstruction: options.rewriteDirection,
      });

      if (activeSessionIdRef.current !== turnSessionId) return;
      setStreaming(true);
      setStreamingText('');
      setStreamingRole(targetRole);

      let fullText = '';
      await nanoGptClient.streamCompletion(
        {
          model: aiSettings.defaultModel,
          messages: payload,
        },
        {
          onDelta: (chunk) => {
            fullText += chunk;
            if (activeSessionIdRef.current === turnSessionId) {
              setStreamingText(fullText);
            }
          },
          onComplete: (complete) => {
            fullText = complete;
          },
        },
      );

      if (activeSessionIdRef.current !== turnSessionId) return;
      if (!fullText.trim()) return;

      let updatedList: PlayMessageRecord[];
      if (swipeTargetId) {
        const updatedMsg = await addPlayMessageSwipe(swipeTargetId, fullText.trim());
        updatedList = workingMessages.map((m) =>
          m.id === swipeTargetId && updatedMsg ? updatedMsg : m,
        );
      } else {
        const aiMsg = await appendPlayMessage({
          sessionId: turnSessionId,
          role: targetRole,
          speakerEntityId: speakerId,
          content: fullText.trim(),
        });
        updatedList = [...workingMessages, aiMsg];
      }

      if (activeSessionIdRef.current !== turnSessionId) return;
      setMessages(updatedList);
      setRewritingMsgId(null);
      setRewritePrompt('');

      void triggerSilentAutoFold(turnSession, turnMeta, updatedList, turnMemory);
    } catch (err) {
      if (
        !(err instanceof NanoGptCancelledError) &&
        activeSessionIdRef.current === turnSessionId
      ) {
        setPlayError(err instanceof Error ? err.message : 'Story generation failed.');
      }
    } finally {
      turnInFlightRef.current = false;
      if (activeSessionIdRef.current === turnSessionId) {
        setStreaming(false);
        setStreamingText('');
      }
    }
  };

  const handleManualFold = async () => {
    if (!activeSession || !aiReady) return;
    const turnSessionId = activeSession.id;
    if (foldingSessionsRef.current.has(turnSessionId)) return;
    foldingSessionsRef.current.add(turnSessionId);
    setFolding(true);
    setMemoryNote(null);
    try {
      const foldable = messages.map((m) => ({
        id: m.id,
        role: m.role,
        speakerName: m.speakerEntityId ? (entityNameById.get(m.speakerEntityId) ?? null) : null,
        content: m.content,
        sortOrder: m.sortOrder,
      }));
      const next = await foldLivingMemory({
        sessionId: turnSessionId,
        branchId: activeSession.branchId,
        anchorDateOrder: activeSession.anchorDateOrder,
        messages: foldable,
        existing: livingMemory,
        model: aiSettings.defaultModel,
        force: true,
      });
      if (activeSessionIdRef.current !== turnSessionId) return;
      if (next) {
        setLivingMemory((prev) => (isMemoryNewerOrEqual(next, prev) ? next : prev));
      } else {
        setMemoryNote('Not enough unfolded beats yet to summarize.');
      }
    } catch (err) {
      if (activeSessionIdRef.current === turnSessionId) {
        setMemoryNote(err instanceof Error ? err.message : 'Living Memory fold failed.');
      }
    } finally {
      foldingSessionsRef.current.delete(turnSessionId);
      if (activeSessionIdRef.current === turnSessionId) {
        setFolding(false);
      }
    }
  };

  const handleExtractCanon = async () => {
    if (!activeSession || !activeWorld || !activeBranch || !aiReady) return;
    const turnSessionId = activeSession.id;
    setExtracting(true);
    setPlayError(null);
    try {
      const extracted = await extractCanonProposalsFromSession({
        worldName: activeWorld.name,
        branchName: activeBranch.name,
        anchorDateOrder: activeSession.anchorDateOrder,
        memory: livingMemory?.state ?? null,
        messages: messages.map((m) => ({
          id: m.id,
          role: m.role,
          speakerName: m.speakerEntityId ? (entityNameById.get(m.speakerEntityId) ?? null) : null,
          content: m.content,
          sortOrder: m.sortOrder,
        })),
        existingEntities: entities.map((e) => ({
          id: e.id,
          name: e.name,
          entityType: e.entityType,
        })),
        model: aiSettings.defaultModel,
      });

      if (activeSessionIdRef.current !== turnSessionId) return;
      if (extracted.length === 0) {
        setMemoryNote('No major new canon changes detected in this scene yet.');
        return;
      }

      const persistedIds = new Set<string>();
      for (const item of extracted) {
        const payloadToStore = (
          item.entityPayload ??
          item.eventPayload ??
          item.relationshipPayload ??
          item.perspectivePayload ??
          {}
        ) as unknown as Record<string, unknown>;
        await createCanonProposal({
          id: item.id,
          worldId: activeWorld.id,
          branchId: activeBranch.id,
          sessionId: turnSessionId,
          proposalKind: item.proposalKind,
          targetRef: item.targetEntityId ? { entityId: item.targetEntityId } : {},
          payload: payloadToStore,
          summary: item.summary,
          status: 'pending',
        });
        persistedIds.add(item.id);
      }

      if (activeSessionIdRef.current !== turnSessionId) return;
      setPersistedProposalIds(persistedIds);
      setProposalItems(extracted);
      setProposalSheetOpen(true);
      await refreshSessionState();
    } catch (err) {
      if (activeSessionIdRef.current === turnSessionId) {
        setPlayError(err instanceof Error ? err.message : 'Canon extraction failed.');
      }
    } finally {
      if (activeSessionIdRef.current === turnSessionId) {
        setExtracting(false);
      }
    }
  };

  const handleOpenPendingProposals = () => {
    if (pendingProposals.length === 0) return;
    setPersistedProposalIds(new Set(pendingProposals.map((p) => p.id)));
    setProposalItems(pendingProposals.map(proposalRecordToItem));
    setProposalSheetOpen(true);
  };

  const handleApplyProposals = async (resolved: ProposalItem[]) => {
    if (!activeWorld || !activeBranch || !activeSession) return;
    const result = await applyPlayProposals({
      worldId: activeWorld.id,
      branchId: activeBranch.id,
      sessionId: activeSession.id,
      items: resolved,
      existingEntities: entities,
      existingRelationships: relationships,
      persistedProposalIds,
    });
    if (result.unresolvedSummaries.length > 0) {
      setPlayError(
        `Some proposals could not be matched and remain pending: ${result.unresolvedSummaries.join('; ')}`,
      );
    }
    await Promise.all([refreshWorldData(), refreshSessionState()]);
  };

  const handleSwipe = async (msgId: string, nextIndex: number) => {
    const updated = await selectPlayMessageSwipe(msgId, nextIndex);
    if (!updated) return;
    setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
  };

  const handleSaveEditMessage = async (msgId: string) => {
    const updated = await updatePlayMessageContent(msgId, editingMsgText.trim());
    if (updated) {
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
    }
    setEditingMsgId(null);
    setEditingMsgText('');
  };

  const handleForkPath = async (msgId: string) => {
    if (!activeSession) return;
    const forked = await forkPlaySessionAtMessage(activeSession.id, msgId);
    await refreshWorldData();
    setActiveSessionId(forked.id);
  };

  const handleDeleteMessage = async (msgId: string) => {
    await deletePlayMessage(msgId);
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  };

  // Empty world state
  if (worlds.length === 0 || !activeWorld || !activeBranch) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <Card elevated className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
            <Feather className="h-6 w-6" />
          </div>
          <h2 className="font-literary text-xl font-semibold">Create a World to Play</h2>
          <p className="text-sm text-[var(--ww-text-muted)]">
            Drop-In Play slices your maps, timeline, and characters into a focused story session.
          </p>
          <div className="flex justify-center">
            <Button onClick={() => setWorldModalOpen(true)}>
              <Plus className="h-4 w-4" /> New World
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
    <div className="relative flex h-[calc(100dvh-7.5rem)] min-h-[380px] gap-3">
      {/* Left Session List Sidebar (overlay on mobile, docked on md+) */}
      {sidebarOpen && (
        <>
          <button
            type="button"
            aria-label="Close sessions sidebar"
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-20 bg-black/30 md:hidden"
          />
          <aside className="absolute inset-y-0 left-0 z-30 flex w-64 max-w-[calc(100vw-2rem)] shrink-0 flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl md:static md:z-auto md:shadow-none">
          <div className="flex items-center justify-between border-b border-[var(--ww-border)] px-3.5 py-3">
            <span className="font-literary text-sm font-semibold">Play Sessions</span>
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="primary"
                onClick={() => {
                  setInitialDropIn({ mapId: null, pinId: null, entityId: null, dateOrder: null });
                  setDropInOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Drop In
              </Button>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                aria-label="Collapse sessions"
                className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto p-2">
            {sessions.length === 0 ? (
              <p className="p-3 text-xs text-[var(--ww-text-muted)]">
                No sessions in {activeBranch.name} yet.
              </p>
            ) : (
              sessions.map((sess) => {
                const isActive = sess.id === activeSessionId;
                return (
                  <div
                    key={sess.id}
                    className={`group flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                      isActive
                        ? 'bg-[var(--ww-accent)]/12 text-[var(--ww-accent)] font-medium'
                        : 'text-[var(--ww-text)] hover:bg-[var(--ww-surface-elevated)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSessionId(sess.id);
                        if (window.innerWidth < 768) setSidebarOpen(false);
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="truncate">{sess.title}</div>
                      {sess.anchorDateOrder !== null && (
                        <div className="text-[10px] text-[var(--ww-text-muted)]">
                          Date #{sess.anchorDateOrder}
                        </div>
                      )}
                    </button>
                    {confirmDeleteSessionId === sess.id ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteSessionId(null);
                            void handleDeleteSession(sess.id);
                          }}
                          aria-label={`Confirm delete ${sess.title}`}
                          className="rounded bg-[var(--ww-danger)] px-1.5 py-0.5 text-[10px] font-medium text-white cursor-pointer"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSessionId(null)}
                          aria-label={`Cancel delete ${sess.title}`}
                          className="rounded px-1 py-0.5 text-[10px] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSessionId(sess.id)}
                        aria-label={`Delete ${sess.title}`}
                        className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 rounded p-1 text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
          </aside>
        </>
      )}

      {/* Main Play Pane */}
      <section className="flex min-w-0 flex-1 flex-col rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] overflow-hidden">
        {!activeSession ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
            {!sidebarOpen && (
              <div className="mb-4">
                <Button size="sm" variant="ghost" onClick={() => setSidebarOpen(true)}>
                  <PanelLeftOpen className="h-4 w-4" /> Sessions
                </Button>
              </div>
            )}
            <div className="max-w-md space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-bg)] text-[var(--ww-accent)]">
                <Feather className="h-6 w-6" />
              </div>
              <h2 className="font-literary text-xl font-semibold">Drop-In Live Play</h2>
              <p className="text-sm text-[var(--ww-text-muted)]">
                Pick a map pin, timeline moment, and cast to drop straight into a story session—or
                click any pin on the Atlas to jump right in.
              </p>
              <Button
                onClick={() => {
                  setInitialDropIn({ mapId: null, pinId: null, entityId: null, dateOrder: null });
                  setDropInOpen(true);
                }}
              >
                <Feather className="h-4 w-4" /> New Drop-In Scene
              </Button>
            </div>
          </div>
        ) : (
          <>
            {/* Compact Header */}
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ww-border)] px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                {!sidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(true)}
                    aria-label="Open sessions"
                    className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
                  >
                    <PanelLeftOpen className="h-4 w-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h2 className="truncate font-literary text-base font-semibold">
                      {activeSession.title}
                    </h2>
                    {sessionMeta.parentSessionId && (
                      <Badge tone="accent">Branched Path</Badge>
                    )}
                    {contextPacket?.anchorPin && (
                      <Badge tone="neutral">
                        <MapPin className="mr-1 h-3 w-3" />
                        {contextPacket.anchorPin.label || 'Pin'}
                      </Badge>
                    )}
                    {activeSession.anchorDateOrder !== null && (
                      <Badge tone="neutral">
                        {contextPacket?.activeEra
                          ? `${contextPacket.activeEra.name} (#${activeSession.anchorDateOrder})`
                          : `Date #${activeSession.anchorDateOrder}`}
                      </Badge>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Scene mood"
                  value={sessionMeta.sceneMood}
                  onChange={(e) => void handleChangeMood(e.target.value as SceneMood)}
                  className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1 text-xs text-[var(--ww-text)]"
                >
                  {SCENE_MOODS.map((m) => (
                    <option key={m} value={m}>
                      Mood: {SCENE_MOOD_LABELS[m]}
                    </option>
                  ))}
                </select>

                <Button
                  type="button"
                  size="sm"
                  variant={drawerOpen ? 'primary' : 'secondary'}
                  onClick={() => setDrawerOpen((v) => !v)}
                >
                  <Brain className="h-3.5 w-3.5" /> Context & Memory
                  {pendingProposals.length > 0 && (
                    <span className="ml-1 rounded-full bg-[var(--ww-accent)] px-1.5 text-[10px] text-[var(--ww-accent-contrast)]">
                      {pendingProposals.length}
                    </span>
                  )}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={extracting || !aiReady || messages.length === 0}
                  onClick={() => void handleExtractCanon()}
                  title="Extract reviewable canon updates from this scene"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {extracting ? 'Extracting…' : 'Extract Canon'}
                </Button>
              </div>
            </header>

            {/* Missing AI key/model calm banner */}
            {!aiReady && (
              <div className="flex items-center justify-between gap-3 border-b border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-2 text-xs">
                <span className="text-[var(--ww-text-muted)]">
                  Connect your AI API key and pick a default model in Settings to stream story beats.
                </span>
                <Link
                  to="/settings"
                  className="font-medium text-[var(--ww-accent)] underline underline-offset-2"
                >
                  Open Settings
                </Link>
              </div>
            )}

            {playError && (
              <div className="flex items-center justify-between gap-2 border-b border-[var(--ww-border)] bg-[var(--ww-danger)]/10 px-4 py-2 text-xs text-[var(--ww-danger)]">
                <span>{playError}</span>
                <button
                  type="button"
                  onClick={() => setPlayError(null)}
                  className="cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Reading Stream */}
            <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-8">
              <div className="mx-auto max-w-2xl space-y-5">
                {sessionMeta.openingPremise && (
                  <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/70 px-4 py-3 text-xs text-[var(--ww-text-muted)] italic">
                    {sessionMeta.openingPremise}
                  </div>
                )}

                {messages.length === 0 && !streaming && (
                  <div className="rounded-2xl border border-dashed border-[var(--ww-border)] p-6 text-center text-sm text-[var(--ww-text-muted)]">
                    Write your opening action below, or click <strong>Continue</strong> to let the
                    storyteller open the scene.
                  </div>
                )}

                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const isNarrator = msg.role === 'narrator';
                  const isDirector = msg.role === 'director';
                  const speakerLabel =
                    msg.role === 'narrator'
                      ? 'Narrator'
                      : msg.role === 'director'
                        ? 'Director'
                        : msg.speakerEntityId
                          ? (entityNameById.get(msg.speakerEntityId) ?? (isUser ? 'You' : 'Cast'))
                          : isUser
                            ? 'You'
                            : 'Storyteller';

                  return (
                    <article
                      key={msg.id}
                      className={`group rounded-2xl border p-4 transition-colors ${
                        isUser
                          ? 'ml-6 border-[var(--ww-accent)]/30 bg-[var(--ww-accent)]/8'
                          : isDirector
                            ? 'border-[var(--ww-border)] bg-[var(--ww-bg)]/80'
                            : isNarrator
                              ? 'border-[var(--ww-border)]/70 bg-[var(--ww-surface-elevated)]/60'
                              : 'mr-4 border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]'
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[var(--ww-text)]">
                            {speakerLabel}
                          </span>
                          {(isNarrator || isDirector) && (
                            <Badge tone="neutral">{msg.role}</Badge>
                          )}
                        </div>

                        {/* Swipe counter */}
                        {msg.swipes.length > 1 && (
                          <div className="flex items-center gap-1 text-[var(--ww-text-muted)]">
                            <button
                              type="button"
                              disabled={streaming || msg.activeSwipeIndex <= 0}
                              onClick={() => void handleSwipe(msg.id, msg.activeSwipeIndex - 1)}
                              className="rounded p-0.5 hover:bg-[var(--ww-bg)] disabled:opacity-40 cursor-pointer"
                              aria-label="Previous swipe"
                            >
                              <ChevronLeft className="h-3.5 w-3.5" />
                            </button>
                            <span>
                              {msg.activeSwipeIndex + 1}/{msg.swipes.length}
                            </span>
                            <button
                              type="button"
                              disabled={streaming || msg.activeSwipeIndex >= msg.swipes.length - 1}
                              onClick={() => void handleSwipe(msg.id, msg.activeSwipeIndex + 1)}
                              className="rounded p-0.5 hover:bg-[var(--ww-bg)] disabled:opacity-40 cursor-pointer"
                              aria-label="Next swipe"
                            >
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {editingMsgId === msg.id ? (
                        <div className="space-y-2">
                          <textarea
                            rows={4}
                            value={editingMsgText}
                            onChange={(e) => setEditingMsgText(e.target.value)}
                            className="ww-reading-prose w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 text-sm text-[var(--ww-text)]"
                          />
                          <div className="flex justify-end gap-1.5">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingMsgId(null)}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => void handleSaveEditMessage(msg.id)}
                            >
                              Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="ww-reading-prose whitespace-pre-wrap text-[var(--ww-text)]">
                          {msg.content}
                        </div>
                      )}

                      {rewritingMsgId === msg.id && (
                        <div className="mt-3 flex items-center gap-2 border-t border-[var(--ww-border)] pt-2.5">
                          <input
                            type="text"
                            value={rewritePrompt}
                            onChange={(e) => setRewritePrompt(e.target.value)}
                            placeholder="Direction for rewrite (e.g. shorter, colder tone)…"
                            className="flex-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1 text-xs text-[var(--ww-text)]"
                          />
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={!rewritePrompt.trim() || streaming}
                            onClick={() =>
                              void runAiTurn({
                                rewriteTargetId: msg.id,
                                rewriteDirection: rewritePrompt,
                              })
                            }
                          >
                            Go
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setRewritingMsgId(null);
                              setRewritePrompt('');
                            }}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}

                      {/* Subtle Message Actions */}
                      <div className="mt-2 flex flex-wrap items-center gap-1 opacity-80 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100">
                        {!isUser && (
                          <>
                            <button
                              type="button"
                              disabled={streaming || !aiReady}
                              onClick={() => void runAiTurn({ regenerateTargetId: msg.id })}
                              title="Regenerate swipe"
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
                            >
                              <RefreshCw className="h-3 w-3" /> Swipe
                            </button>
                            <button
                              type="button"
                              disabled={streaming || !aiReady}
                              onClick={() => {
                                setRewritingMsgId(msg.id);
                                setRewritePrompt('');
                              }}
                              title="Rewrite with direction"
                              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] cursor-pointer"
                            >
                              <Wand2 className="h-3 w-3" /> Rewrite
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={streaming}
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditingMsgText(msg.content);
                          }}
                          title="Edit message"
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] disabled:opacity-40 cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={streaming}
                          onClick={() => void handleForkPath(msg.id)}
                          title="Branch a new story path from here"
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-text)] disabled:opacity-40 cursor-pointer"
                        >
                          <GitBranch className="h-3 w-3" /> Path
                        </button>
                        <button
                          type="button"
                          disabled={streaming}
                          onClick={() => void handleDeleteMessage(msg.id)}
                          title="Delete message"
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[var(--ww-text-muted)] hover:bg-[var(--ww-bg)] hover:text-[var(--ww-danger)] disabled:opacity-40 cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </article>
                  );
                })}

                {streaming && (
                  <article className="mr-4 rounded-2xl border border-[var(--ww-accent)]/40 bg-[var(--ww-surface-elevated)] p-4">
                    <div className="mb-1.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--ww-accent)]">
                        {streamingRole === 'narrator'
                          ? 'Narrator'
                          : streamingRole === 'director'
                            ? 'Director'
                            : selectedSpeakerId
                              ? (entityNameById.get(selectedSpeakerId) ?? 'Storyteller')
                              : 'Storyteller'}{' '}
                        (writing…)
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => nanoGptClient.cancelActiveStream()}
                      >
                        <Square className="h-3 w-3" /> Stop
                      </Button>
                    </div>
                    <div className="ww-reading-prose whitespace-pre-wrap text-[var(--ww-text)]">
                      {streamingText || '…'}
                    </div>
                  </article>
                )}

                <div ref={streamEndRef} />
              </div>
            </div>

            {/* Composer */}
            <footer className="border-t border-[var(--ww-border)] bg-[var(--ww-surface)] px-4 py-3 sm:px-8">
              <div className="mx-auto max-w-2xl space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[var(--ww-text-muted)]">Reply as:</span>
                  <div className="inline-flex rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] p-0.5">
                    {(['character', 'narrator', 'director'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setReplyMode(m)}
                        className={`rounded-md px-2.5 py-1 capitalize transition-colors cursor-pointer ${
                          replyMode === m
                            ? 'bg-[var(--ww-accent)] text-[var(--ww-accent-contrast)] font-medium'
                            : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>

                  {replyMode === 'character' && activeSession.castEntityIds.length > 0 && (
                    <select
                      aria-label="Speaking character"
                      value={selectedSpeakerId}
                      onChange={(e) => setSelectedSpeakerId(e.target.value)}
                      className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1 text-xs text-[var(--ww-text)]"
                    >
                      {activeSession.castEntityIds.map((cid) => (
                        <option key={cid} value={cid}>
                          {entityNameById.get(cid) ?? cid}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (composerText.trim() && !streaming && aiReady) {
                          void runAiTurn({ userContent: composerText });
                        }
                      }
                    }}
                    placeholder="Write your action or dialogue… (Enter to send, Shift+Enter for newline)"
                    className="ww-reading-prose flex-1 resize-none rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-3 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                  />
                  <div className="flex flex-col gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={!composerText.trim() || streaming || !aiReady}
                      onClick={() => void runAiTurn({ userContent: composerText })}
                    >
                      <Send className="h-3.5 w-3.5" /> Send
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={streaming || !aiReady}
                      onClick={() => void runAiTurn({})}
                      title="Generate next beat without adding a user message"
                    >
                      Continue
                    </Button>
                  </div>
                </div>
              </div>
            </footer>
          </>
        )}
      </section>

      {/* Right Slide-Over Context & Living Memory Drawer (overlay on < lg, docked on lg+) */}
      {drawerOpen && activeSession && (
        <>
          <button
            type="button"
            aria-label="Close context drawer"
            onClick={() => setDrawerOpen(false)}
            className="fixed inset-0 z-20 bg-black/30 lg:hidden"
          />
          <aside className="absolute inset-y-0 right-0 z-30 flex w-80 max-w-[calc(100vw-2rem)] shrink-0 flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl lg:static lg:z-auto lg:shadow-none">
          <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-4 py-3">
            <span className="font-literary text-sm font-semibold">Context & Living Memory</span>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close drawer"
              className="rounded-lg p-1 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
            {/* Pending Canon Proposals */}
            {pendingProposals.length > 0 && (
              <div className="rounded-xl border border-[var(--ww-accent)]/40 bg-[var(--ww-accent)]/10 p-3 space-y-2">
                <div className="font-medium text-[var(--ww-text)]">
                  {pendingProposals.length} Pending Canon{' '}
                  {pendingProposals.length === 1 ? 'Proposal' : 'Proposals'}
                </div>
                <Button size="sm" variant="primary" onClick={handleOpenPendingProposals}>
                  Review Pending
                </Button>
              </div>
            )}

            {/* Living Memory v2 */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold uppercase tracking-wide text-[11px] text-[var(--ww-text-muted)]">
                  Living Memory v2
                </h3>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={folding || !aiReady}
                  onClick={() => void handleManualFold()}
                >
                  {folding ? 'Folding…' : 'Fold Now'}
                </Button>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5">
                <span>Silent Auto-Fold</span>
                <input
                  type="checkbox"
                  checked={sessionMeta.autoFold}
                  onChange={(e) =>
                    void savePlaySessionMeta(activeSession.id, {
                      autoFold: e.target.checked,
                    }).then(setSessionMeta)
                  }
                />
              </div>

              {memoryNote && (
                <p className="text-[11px] text-[var(--ww-text-muted)]">{memoryNote}</p>
              )}

              {livingMemory ? (
                <div className="space-y-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/70 p-3">
                  {livingMemory.state.now && (
                    <div>
                      <div className="font-semibold text-[var(--ww-text)]">Now</div>
                      <p className="text-[var(--ww-text-muted)]">{livingMemory.state.now}</p>
                    </div>
                  )}
                  {livingMemory.state.canon.length > 0 && (
                    <div>
                      <div className="font-semibold text-[var(--ww-text)]">Session Canon</div>
                      <ul className="list-disc pl-4 text-[var(--ww-text-muted)] space-y-0.5">
                        {livingMemory.state.canon.map((c, idx) => (
                          <li key={idx}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {livingMemory.state.openThreads.length > 0 && (
                    <div>
                      <div className="font-semibold text-[var(--ww-text)]">Open Threads</div>
                      <ul className="list-disc pl-4 text-[var(--ww-text-muted)] space-y-0.5">
                        {livingMemory.state.openThreads.map((t, idx) => (
                          <li key={idx}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {livingMemory.state.episodes.length > 0 && (
                    <div>
                      <div className="font-semibold text-[var(--ww-text)]">Episodes</div>
                      <ul className="space-y-1 text-[var(--ww-text-muted)]">
                        {livingMemory.state.episodes.map((ep) => (
                          <li key={ep.id}>
                            <span className="font-medium text-[var(--ww-text)]">{ep.title}:</span>{' '}
                            {ep.summary}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-[var(--ww-text-muted)]">
                  Memory folds automatically as the scene grows.
                </p>
              )}
            </section>

            {/* 4D Slicer Readout */}
            {contextPacket && (
              <section className="space-y-2.5 border-t border-[var(--ww-border)] pt-4">
                <h3 className="font-semibold uppercase tracking-wide text-[11px] text-[var(--ww-text-muted)]">
                  4D Scene Slice
                </h3>

                <div className="flex items-center justify-between rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)] px-2.5 py-1.5">
                  <span>Librarian Lookup</span>
                  <input
                    type="checkbox"
                    checked={sessionMeta.librarianEnabled}
                    onChange={(e) =>
                      void savePlaySessionMeta(activeSession.id, {
                        librarianEnabled: e.target.checked,
                      }).then(setSessionMeta)
                    }
                  />
                </div>

                <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-2.5 space-y-1 text-[var(--ww-text-muted)]">
                  <div>
                    Branch: <strong className="text-[var(--ww-text)]">{contextPacket.branchName}</strong>
                  </div>
                  <div>
                    Excluded future items:{' '}
                    {contextPacket.excludedCounts.futureEvents +
                      contextPacket.excludedCounts.futurePins +
                      contextPacket.excludedCounts.futureRelationships}
                  </div>
                  <div>
                    Hidden secrets/perspectives:{' '}
                    {contextPacket.excludedCounts.hiddenPerspectives}
                  </div>
                </div>

                {contextPacket.cast.length > 0 && (
                  <div>
                    <div className="mb-1 font-semibold text-[var(--ww-text)]">Active Cast</div>
                    <div className="flex flex-wrap gap-1">
                      {contextPacket.cast.map((c) => (
                        <Badge key={c.id} tone="neutral">
                          {c.name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}

                {contextPacket.neighborhoodCards.length > 0 && (
                  <div>
                    <div className="mb-1 font-semibold text-[var(--ww-text)]">
                      Neighborhood Index Cards ({contextPacket.neighborhoodCards.length})
                    </div>
                    <ul className="space-y-1 text-[var(--ww-text-muted)]">
                      {contextPacket.neighborhoodCards.map((card) => (
                        <li key={card.id}>
                          <span className="font-medium text-[var(--ww-text)]">{card.name}:</span>{' '}
                          {card.summary}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {contextPacket.perspectives.length > 0 && (
                  <div>
                    <div className="mb-1 font-semibold text-[var(--ww-text)]">
                      Scoped Perspectives ({contextPacket.perspectives.length})
                    </div>
                    <ul className="space-y-1.5 text-[var(--ww-text-muted)]">
                      {contextPacket.perspectives.map((p) => (
                        <li
                          key={p.id}
                          className="rounded-lg border border-[var(--ww-border)] bg-[var(--ww-bg)]/60 p-2"
                        >
                          <div className="mb-0.5 flex items-center gap-1.5">
                            <Badge tone="accent">{p.confidence}</Badge>
                            <span className="font-medium text-[var(--ww-text)]">
                              {p.subjectName}
                            </span>
                          </div>
                          <p>{p.claimSummary}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}
          </div>
          </aside>
        </>
      )}

      {/* Drop-In Modal */}
      <DropInModal
        open={dropInOpen}
        branchId={activeBranch.id}
        branchName={activeBranch.name}
        maps={maps}
        eras={eras}
        entities={entities}
        initialMapId={initialDropIn.mapId}
        initialPinId={initialDropIn.pinId}
        initialEntityId={initialDropIn.entityId}
        initialDateOrder={initialDropIn.dateOrder}
        onClose={() => setDropInOpen(false)}
        onCreate={handleCreateSession}
      />

      {/* Reviewable Canon Proposals */}
      <ProposalSheet
        open={proposalSheetOpen}
        title="Review Session Canon Proposals"
        subtitle="Accept, edit, or reject extracted lore, events, relationships, and perspectives."
        items={proposalItems}
        allowRejectOnly
        onClose={() => setProposalSheetOpen(false)}
        onApply={handleApplyProposals}
      />
    </div>
  );
}
