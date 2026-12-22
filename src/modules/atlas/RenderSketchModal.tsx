import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Image as ImageIcon,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  getImageProviderPreset,
  getNanoGptSettings,
  hasActiveImageAiConfig,
  nanoGptClient,
  type NanoGptImageModel,
} from '../../core/ai';
import { mediaStore } from '../../core/media';
import { upsertMediaAssetRecord, type EntityRecord } from '../entities';
import { Button } from '../../shared';
import {
  buildBaseMapPrompt,
  buildMapImageGenerationRequest,
  buildSketchMapPrompt,
  flattenMapSketchToDataUrl,
  MAP_SCALE_OPTIONS,
  MAP_STYLE_PRESETS,
  SKETCH_ADHERENCE_OPTIONS,
  type MapGenerationMode,
  type MapScaleHint,
  type MapStylePresetId,
  type SketchAdherence,
} from './sketchRender';
import {
  DEFAULT_MAP_HEIGHT,
  DEFAULT_MAP_WIDTH,
  type MapLayerRecord,
  type MapPinRecord,
  type MapRecord,
  type MapStrokeRecord,
} from './types';

export interface RenderSketchModalProps {
  open: boolean;
  worldId: string;
  worldName: string;
  worldArtStylePrompt: string;
  worldGenreTone: string;
  activeMap: MapRecord | null;
  baseMediaOpfsPath: string | null;
  layers: readonly MapLayerRecord[];
  strokes: readonly MapStrokeRecord[];
  pins: readonly MapPinRecord[];
  entities: readonly EntityRecord[];
  initialMode?: MapGenerationMode;
  defaultMapTitle?: string;
  defaultWidth?: number;
  defaultHeight?: number;
  defaultStylePresetId?: MapStylePresetId;
  onClose: () => void;
  onCreateNewMap: (mediaId: string, title: string, width: number, height: number) => Promise<void>;
  onApplyAsBaseImage?: (mediaId: string, width: number, height: number) => Promise<void>;
}

const ASPECT_PRESETS = [
  { id: 'landscape', label: 'Landscape', width: 1600, height: 1000 },
  { id: 'square', label: 'Square', width: 1024, height: 1024 },
  { id: 'portrait', label: 'Portrait', width: 1200, height: 1600 },
] as const;

type AspectPresetId = (typeof ASPECT_PRESETS)[number]['id'];
type LightboxViewMode = 'render' | 'original' | 'side-by-side';

interface RenderedPreviewData {
  mediaId: string;
  previewUrl: string;
  width: number;
  height: number;
}

interface SavedSketchDraft {
  renderedPreview: RenderedPreviewData | null;
  mode: MapGenerationMode;
  stylePresetId: MapStylePresetId;
  adherence: SketchAdherence;
  textFree: boolean;
  includePinMarkers: boolean;
  prompt: string;
  promptEdited: boolean;
  customInstructions: string;
  geographyPrompt: string;
  scaleHint: MapScaleHint;
  aspectPreset: AspectPresetId;
  newMapTitle: string;
  selectedModelId: string;
}

const savedSketchDrafts = new Map<string, SavedSketchDraft>();

export function clearSavedSketchDraft(mapId: string | null, worldId?: string): void {
  const key = mapId ?? `__new_map__:${worldId ?? 'default'}`;
  const existing = savedSketchDrafts.get(key);
  if (existing?.renderedPreview) {
    URL.revokeObjectURL(existing.renderedPreview.previewUrl);
  }
  savedSketchDrafts.delete(key);
}

function detectAspectPreset(width: number, height: number): AspectPresetId {
  const ratio = width / Math.max(1, height);
  if (ratio > 1.2) return 'landscape';
  if (ratio < 0.85) return 'portrait';
  return 'square';
}

function fallbackDimensions(): { width: number; height: number } {
  return { width: 1024, height: 1024 };
}

export function RenderSketchModal({
  open,
  worldId,
  worldName,
  worldArtStylePrompt,
  worldGenreTone,
  activeMap,
  baseMediaOpfsPath,
  layers,
  strokes,
  pins,
  entities,
  initialMode,
  defaultMapTitle,
  defaultWidth,
  defaultHeight,
  defaultStylePresetId,
  onClose,
  onCreateNewMap,
  onApplyAsBaseImage,
}: RenderSketchModalProps): React.JSX.Element | null {
  const entitiesById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);
  const canUseSketchMode = activeMap !== null;

  const [mode, setMode] = useState<MapGenerationMode>(
    canUseSketchMode ? (initialMode ?? 'sketch') : 'scratch',
  );
  const [stylePresetId, setStylePresetId] = useState<MapStylePresetId>(
    defaultStylePresetId ?? 'tolkien-parchment',
  );
  const [adherence, setAdherence] = useState<SketchAdherence>('balanced');
  const [textFree, setTextFree] = useState(true);
  const [includePinMarkers, setIncludePinMarkers] = useState(false);

  // From-scratch state
  const [geographyPrompt, setGeographyPrompt] = useState('');
  const [scaleHint, setScaleHint] = useState<MapScaleHint>('region');
  const [aspectPreset, setAspectPreset] = useState<AspectPresetId>('landscape');
  const [newMapTitle, setNewMapTitle] = useState('');

  const [customInstructions, setCustomInstructions] = useState('');
  const [prompt, setPrompt] = useState('');
  const [promptEdited, setPromptEdited] = useState(false);

  const [sketchDataUrl, setSketchDataUrl] = useState<string | null>(null);
  const [sketchLoading, setSketchLoading] = useState(false);

  const [models, setModels] = useState<NanoGptImageModel[]>([]);
  const [selectedModelId, setSelectedModelId] = useState('');
  const [subscriptionOnly, setSubscriptionOnly] = useState(
    () => getNanoGptSettings().subscriptionOnlyImages,
  );
  const [img2imgOnly, setImg2imgOnly] = useState(true);
  const [loadingModels, setLoadingModels] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [confirmPaidOpen, setConfirmPaidOpen] = useState(false);
  const [savingAction, setSavingAction] = useState<'new-map' | 'apply-base' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [renderedPreview, setRenderedPreview] = useState<RenderedPreviewData | null>(null);
  const [restoredFromDraft, setRestoredFromDraft] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxView, setLightboxView] = useState<LightboxViewMode>('render');
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [lightboxPan, setLightboxPan] = useState({ x: 0, y: 0 });
  const lightboxDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  }>({ active: false, startX: 0, startY: 0, startPanX: 0, startPanY: 0 });

  const draftKey = activeMap?.id ?? `__new_map__:${worldId}`;
  const openRef = useRef(open);
  openRef.current = open;
  const activeDraftKeyRef = useRef(draftKey);
  activeDraftKeyRef.current = draftKey;
  const generationSeqRef = useRef(0);
  const modelsReqSeqRef = useRef(0);
  const lightboxViewportRef = useRef<HTMLDivElement | null>(null);
  const targetTitle = activeMap?.title ?? (newMapTitle.trim() || defaultMapTitle?.trim() || 'New Map');

  // Native non-passive wheel listener for AI Render lightbox zoom
  useEffect(() => {
    if (!lightboxOpen) return;
    const el = lightboxViewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      setLightboxZoom((z) => Math.max(0.5, Math.min(6, Number((z * factor).toFixed(3)))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [lightboxOpen]);

  // Initialize or restore modal state on open
  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmPaidOpen(false);
    setLightboxOpen(false);
    setLightboxView('render');
    setLightboxZoom(1);
    setLightboxPan({ x: 0, y: 0 });

    const settings = getNanoGptSettings();
    setSubscriptionOnly(settings.subscriptionOnlyImages);

    const draft = savedSketchDrafts.get(draftKey);
    if (draft?.renderedPreview) {
      setMode(draft.mode);
      setStylePresetId(draft.stylePresetId);
      setAdherence(draft.adherence);
      setTextFree(draft.textFree);
      setIncludePinMarkers(draft.includePinMarkers);
      setPrompt(draft.prompt);
      setPromptEdited(draft.promptEdited);
      setCustomInstructions(draft.customInstructions);
      setGeographyPrompt(draft.geographyPrompt);
      setScaleHint(draft.scaleHint);
      setAspectPreset(draft.aspectPreset);
      setNewMapTitle(draft.newMapTitle);
      setSelectedModelId(draft.selectedModelId || settings.defaultImageModel);
      setRenderedPreview(draft.renderedPreview);
      setRestoredFromDraft(true);
      return;
    }

    setRestoredFromDraft(false);
    setPromptEdited(false);
    setCustomInstructions('');
    setGeographyPrompt('');
    setScaleHint('region');
    setTextFree(true);
    setIncludePinMarkers(false);
    setMode(activeMap ? (initialMode ?? 'sketch') : 'scratch');
    setStylePresetId(
      worldArtStylePrompt.trim()
        ? 'world-default'
        : (defaultStylePresetId ?? 'tolkien-parchment'),
    );
    setAdherence('balanced');
    setAspectPreset(
      detectAspectPreset(
        activeMap?.width ?? defaultWidth ?? DEFAULT_MAP_WIDTH,
        activeMap?.height ?? defaultHeight ?? DEFAULT_MAP_HEIGHT,
      ),
    );
    setNewMapTitle(
      activeMap
        ? `${activeMap.title} — ${initialMode === 'scratch' ? 'Generated' : 'Rendered'}`
        : defaultMapTitle?.trim() || 'Generated Base Map',
    );
    setRenderedPreview(null);
    setSelectedModelId(settings.defaultImageModel);
  }, [open, draftKey, activeMap, initialMode, worldArtStylePrompt, defaultMapTitle, defaultWidth, defaultHeight, defaultStylePresetId]);

  // Keep saved draft settings in sync whenever an unsaved render exists for this map
  useEffect(() => {
    if (!open || !renderedPreview) return;
    savedSketchDrafts.set(draftKey, {
      renderedPreview,
      mode,
      stylePresetId,
      adherence,
      textFree,
      includePinMarkers,
      prompt,
      promptEdited,
      customInstructions,
      geographyPrompt,
      scaleHint,
      aspectPreset,
      newMapTitle,
      selectedModelId,
    });
  }, [
    open,
    draftKey,
    renderedPreview,
    mode,
    stylePresetId,
    adherence,
    textFree,
    includePinMarkers,
    prompt,
    promptEdited,
    customInstructions,
    geographyPrompt,
    scaleHint,
    aspectPreset,
    newMapTitle,
    selectedModelId,
  ]);

  // Flatten active sketch to image data URL (skipped in From Scratch mode)
  useEffect(() => {
    if (!open || mode !== 'sketch' || !activeMap) {
      setSketchLoading(false);
      return;
    }
    let cancelled = false;
    let baseObjectUrl: string | null = null;
    setSketchLoading(true);
    setSketchDataUrl(null);

    void (async () => {
      try {
        if (baseMediaOpfsPath) {
          baseObjectUrl = await mediaStore.getObjectUrl(baseMediaOpfsPath);
        }
        const dataUrl = await flattenMapSketchToDataUrl({
          width: activeMap.width,
          height: activeMap.height,
          baseImageUrl: baseObjectUrl,
          layers,
          strokes,
          pins,
          includePinMarkers,
        });
        if (!cancelled) {
          setSketchDataUrl(dataUrl);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to prepare sketch image.');
        }
      } finally {
        if (baseObjectUrl) URL.revokeObjectURL(baseObjectUrl);
        if (!cancelled) setSketchLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, mode, activeMap, baseMediaOpfsPath, layers, strokes, pins, includePinMarkers]);

  // Auto-update prompt when controls change unless manually edited
  useEffect(() => {
    if (!open || promptEdited) return;
    if (mode === 'scratch' || !activeMap) {
      setPrompt(
        buildBaseMapPrompt({
          mapTitle: targetTitle,
          worldName,
          worldArtStylePrompt,
          genreTone: worldGenreTone,
          stylePresetId,
          geographyPrompt,
          scaleHint,
          textFree,
          customInstructions,
        }),
      );
      return;
    }
    setPrompt(
      buildSketchMapPrompt({
        mapTitle: activeMap.title,
        worldName,
        worldArtStylePrompt,
        genreTone: worldGenreTone,
        stylePresetId,
        adherence,
        layers,
        strokes,
        pins,
        entitiesById,
        customInstructions,
        textFree,
        includePinMarkers,
      }),
    );
  }, [
    open,
    mode,
    promptEdited,
    activeMap,
    targetTitle,
    worldName,
    worldArtStylePrompt,
    worldGenreTone,
    stylePresetId,
    geographyPrompt,
    scaleHint,
    adherence,
    layers,
    strokes,
    pins,
    entitiesById,
    customInstructions,
    textFree,
    includePinMarkers,
  ]);

  const aiSettings = getNanoGptSettings();
  const imageProvider = aiSettings.imageProvider;
  const imagePreset = getImageProviderPreset(imageProvider);
  const imageDisabled = imageProvider === 'none';
  const imageConfigReady = hasActiveImageAiConfig(aiSettings);
  const isNanoGptImage = imageProvider === 'nanogpt';
  const isOpenRouterImage = imageProvider === 'openrouter';

  const displayedModels = useMemo(() => {
    if (mode === 'scratch' || !img2imgOnly) return models;
    const compatible = models.filter((m) => m.supportsImageToImage);
    // For OpenRouter, strictly filter to models that support input_references in Img2Img mode.
    if (imageProvider === 'openrouter') return compatible;
    return compatible.length > 0 ? compatible : models;
  }, [models, mode, img2imgOnly, imageProvider]);

  // Keep selected model valid when switching modes or filters
  useEffect(() => {
    if (!open || displayedModels.length === 0) return;
    if (selectedModelId && displayedModels.some((m) => m.id === selectedModelId)) return;
    setSelectedModelId(displayedModels[0]?.id ?? '');
  }, [open, displayedModels, selectedModelId]);

  const loadModels = async (subOnly: boolean, preferredModelId?: string) => {
    const seq = ++modelsReqSeqRef.current;
    const settings = getNanoGptSettings();
    if (settings.imageProvider === 'none') {
      setModels([]);
      setSelectedModelId('');
      return;
    }
    setLoadingModels(true);
    setError(null);
    try {
      const effectiveSubOnly = settings.imageProvider === 'nanogpt' ? subOnly : false;
      const list = await nanoGptClient.listImageModels({ subscriptionOnly: effectiveSubOnly });
      if (seq !== modelsReqSeqRef.current || !openRef.current) return;
      setModels(list);
      const needsImg2Img = mode === 'sketch' && img2imgOnly;
      const compatible = needsImg2Img ? list.filter((m) => m.supportsImageToImage) : list;
      const pool =
        needsImg2Img && settings.imageProvider === 'openrouter'
          ? compatible
          : compatible.length > 0
            ? compatible
            : list;
      setSelectedModelId((prev) => {
        const candidate = preferredModelId ?? prev;
        if (candidate && pool.some((m) => m.id === candidate)) return candidate;
        return pool[0]?.id ?? '';
      });
    } catch (err) {
      if (seq !== modelsReqSeqRef.current || !openRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load image models.');
    } finally {
      if (seq === modelsReqSeqRef.current) {
        setLoadingModels(false);
      }
    }
  };

  useEffect(() => {
    if (!open) return;
    const settings = getNanoGptSettings();
    if (settings.imageProvider === 'none') return;
    void loadModels(subscriptionOnly, settings.defaultImageModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, subscriptionOnly]);

  if (!open) return null;

  const isScratchMode = mode === 'scratch' || !activeMap;
  const aspectConfig =
    ASPECT_PRESETS.find((a) => a.id === aspectPreset) ?? ASPECT_PRESETS[0];
  const targetWidth = isScratchMode ? aspectConfig.width : (activeMap?.width ?? DEFAULT_MAP_WIDTH);
  const targetHeight = isScratchMode
    ? aspectConfig.height
    : (activeMap?.height ?? DEFAULT_MAP_HEIGHT);

  const selectedModel =
    displayedModels.find((m) => m.id === selectedModelId) ??
    models.find((m) => m.id === selectedModelId);
  const selectedLacksImg2Img =
    !isScratchMode &&
    isOpenRouterImage &&
    Boolean(selectedModel && !selectedModel.supportsImageToImage);
  const adherenceConfig =
    SKETCH_ADHERENCE_OPTIONS.find((a) => a.id === adherence) ?? SKETCH_ADHERENCE_OPTIONS[1]!;

  const handleSwitchMode = (nextMode: MapGenerationMode) => {
    if (nextMode === 'sketch' && !canUseSketchMode) return;
    setMode(nextMode);
    setPromptEdited(false);
    setError(null);
    setConfirmPaidOpen(false);
    if (activeMap && nextMode !== mode) {
      setNewMapTitle(
        `${activeMap.title} — ${nextMode === 'scratch' ? 'Generated' : 'Rendered'}`,
      );
    }
  };

  const runGeneration = async () => {
    if (!isScratchMode && !sketchDataUrl) {
      setError('Sketch preview is still preparing.');
      return;
    }
    if (!prompt.trim()) {
      setError('Please enter a map prompt.');
      return;
    }
    if (!selectedModelId) {
      setError('Please choose an image model.');
      return;
    }

    const requestDraftKey = draftKey;
    const seq = ++generationSeqRef.current;

    setGenerating(true);
    setConfirmPaidOpen(false);
    setError(null);

    try {
      const request = buildMapImageGenerationRequest({
        mode: isScratchMode ? 'scratch' : 'sketch',
        prompt,
        modelId: selectedModelId,
        model: selectedModel,
        targetWidth,
        targetHeight,
        sketchDataUrl: isScratchMode ? undefined : sketchDataUrl,
        strength: isScratchMode ? undefined : adherenceConfig.strength,
      });

      const result = await nanoGptClient.generateImage(request);

      const stored = await mediaStore.put(result.blob, {
        kind: 'map',
        generateThumbnail: true,
      });

      if (stored.thumbnail) {
        await upsertMediaAssetRecord({
          id: stored.thumbnail.id,
          worldId,
          kind: 'thumb',
          mimeType: stored.thumbnail.mimeType,
          byteSize: stored.thumbnail.byteSize,
          width: stored.thumbnail.width,
          height: stored.thumbnail.height,
          opfsPath: stored.thumbnail.opfsPath,
          thumbMediaId: null,
          promptUsed: '',
        });
      }

      const dims = {
        width: stored.asset.width || fallbackDimensions().width,
        height: stored.asset.height || fallbackDimensions().height,
      };

      await upsertMediaAssetRecord({
        id: stored.asset.id,
        worldId,
        kind: 'map',
        mimeType: stored.asset.mimeType,
        byteSize: stored.asset.byteSize,
        width: dims.width,
        height: dims.height,
        opfsPath: stored.asset.opfsPath,
        thumbMediaId: stored.thumbnail?.id ?? null,
        promptUsed: prompt.trim(),
      });

      const isCurrentRequest =
        openRef.current &&
        activeDraftKeyRef.current === requestDraftKey &&
        generationSeqRef.current === seq;
      if (!isCurrentRequest) {
        return;
      }

      const previewUrl = URL.createObjectURL(result.blob);
      const nextPreview: RenderedPreviewData = {
        mediaId: stored.asset.id,
        previewUrl,
        width: dims.width,
        height: dims.height,
      };
      setRenderedPreview((prev) => {
        if (prev && prev.previewUrl !== previewUrl) {
          URL.revokeObjectURL(prev.previewUrl);
        }
        return nextPreview;
      });
      setRestoredFromDraft(false);
      savedSketchDrafts.set(requestDraftKey, {
        renderedPreview: nextPreview,
        mode,
        stylePresetId,
        adherence,
        textFree,
        includePinMarkers,
        prompt,
        promptEdited,
        customInstructions,
        geographyPrompt,
        scaleHint,
        aspectPreset,
        newMapTitle,
        selectedModelId,
      });
    } catch (err) {
      if (
        openRef.current &&
        activeDraftKeyRef.current === requestDraftKey &&
        generationSeqRef.current === seq
      ) {
        setError(
          err instanceof Error
            ? err.message
            : isScratchMode
              ? 'Base map generation failed.'
              : 'Sketch rendering failed.',
        );
      }
    } finally {
      if (generationSeqRef.current === seq) {
        setGenerating(false);
      }
    }
  };

  const handleGenerateClick = () => {
    if (selectedModel?.isPaid) {
      setConfirmPaidOpen(true);
      return;
    }
    void runGeneration();
  };

  const handleDiscardDraft = () => {
    clearSavedSketchDraft(activeMap?.id ?? null, worldId);
    setRenderedPreview(null);
    setRestoredFromDraft(false);
    setLightboxOpen(false);
  };

  const openLightbox = (initialView: LightboxViewMode) => {
    setLightboxView(initialView);
    setLightboxZoom(1);
    setLightboxPan({ x: 0, y: 0 });
    setLightboxOpen(true);
  };

  const isLowerResThanBase = Boolean(
    renderedPreview &&
      activeMap &&
      (renderedPreview.width < activeMap.width || renderedPreview.height < activeMap.height),
  );

  const canCompareLightbox = Boolean(renderedPreview && sketchDataUrl);

  const generateDisabled =
    generating ||
    (!isScratchMode && (sketchLoading || !sketchDataUrl)) ||
    imageDisabled ||
    !imageConfigReady ||
    selectedLacksImg2Img ||
    !selectedModelId;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Generate or Render Map"
    >
      <button
        type="button"
        aria-label="Close map generator modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">
                {isScratchMode ? 'Generate Base Map' : 'Render Sketch'}
              </h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                {isScratchMode
                  ? 'Create a fresh top-down base map from a description (non-destructive)'
                  : `Turn rough strokes & labels on “${activeMap.title}” into an illustrated map (non-destructive)`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] hover:text-[var(--ww-text)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {/* Mode Switcher */}
          {canUseSketchMode && (
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)] p-1">
              <button
                type="button"
                onClick={() => handleSwitchMode('scratch')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  isScratchMode
                    ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                <Wand2 className="h-3.5 w-3.5" />
                From Scratch (Text-to-Image)
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode('sketch')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  !isScratchMode
                    ? 'bg-[var(--ww-surface-elevated)] text-[var(--ww-accent)] shadow-sm'
                    : 'text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Render Sketch (Img2Img)
              </button>
            </div>
          )}

          {imageDisabled ? (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-3 text-sm text-[var(--ww-text-muted)]">
              Image generation is currently turned off. Open{' '}
              <strong className="font-medium text-[var(--ww-text)]">Settings → Image Provider</strong>{' '}
              and choose NanoGPT or OpenRouter to generate or render maps.
            </div>
          ) : !imageConfigReady ? (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-2.5 text-xs text-[var(--ww-text-muted)]">
              Add your {imagePreset.label} API key under{' '}
              <strong className="font-medium text-[var(--ww-text)]">Settings → Image Provider</strong>{' '}
              to generate or render maps.
            </div>
          ) : null}

          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2.5 text-sm text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          {/* Previews */}
          {restoredFromDraft && renderedPreview && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ww-accent)]/30 bg-[var(--ww-accent)]/10 px-3.5 py-2 text-xs">
              <span className="text-[var(--ww-text)]">
                Restored unsaved render and settings from earlier in this session.
              </span>
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--ww-border)] bg-[var(--ww-surface)] px-2 py-1 text-[11px] font-medium text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
              >
                <Trash2 className="h-3 w-3" /> Discard
              </button>
            </div>
          )}

          {isScratchMode ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-medium text-[var(--ww-text-muted)]">
                  Generated Map Preview
                </span>
                {renderedPreview && (
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    className="flex items-center gap-1 text-[11px] text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" /> Discard
                  </button>
                )}
              </div>
              <div className="relative flex h-52 items-center justify-center overflow-hidden rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]">
                {generating ? (
                  <span className="text-xs text-[var(--ww-accent)]">Generating base map…</span>
                ) : renderedPreview ? (
                  <button
                    type="button"
                    onClick={() => openLightbox('render')}
                    title="Click to inspect fullscreen"
                    className="group relative flex h-full w-full items-center justify-center cursor-zoom-in"
                  >
                    <img
                      src={renderedPreview.previewUrl}
                      alt="Generated base map"
                      className="h-full w-full object-contain"
                    />
                    <span className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded-lg bg-black/65 px-2 py-1 text-[10px] font-medium text-white opacity-85 transition-opacity group-hover:opacity-100">
                      <Maximize2 className="h-3 w-3" /> Inspect Fullscreen
                    </span>
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-4 text-center text-xs text-[var(--ww-text-muted)]">
                    <ImageIcon className="h-5 w-5 opacity-60" />
                    <span>Describe your geography, pick a style, and click Generate Map.</span>
                  </div>
                )}
              </div>
              {renderedPreview && (
                <p className="text-[11px] text-[var(--ww-text-muted)]">
                  {renderedPreview.width}×{renderedPreview.height}px
                  {isLowerResThanBase && activeMap && (
                    <span className="ml-1.5 text-[var(--ww-warning,theme(colors.amber.500))]">
                      (lower res than base map {activeMap.width}×{activeMap.height})
                    </span>
                  )}
                </p>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-[var(--ww-text-muted)]">
                  Reference Sketch (Current Canvas)
                </span>
                <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]">
                  {sketchLoading ? (
                    <span className="text-xs text-[var(--ww-text-muted)]">Flattening sketch…</span>
                  ) : sketchDataUrl ? (
                    <button
                      type="button"
                      onClick={() => openLightbox('original')}
                      title="Click to inspect reference sketch fullscreen"
                      className="group relative flex h-full w-full items-center justify-center cursor-zoom-in"
                    >
                      <img
                        src={sketchDataUrl}
                        alt="Flattened map sketch"
                        className="h-full w-full object-contain"
                      />
                      <span className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded-lg bg-black/65 px-2 py-1 text-[10px] font-medium text-white opacity-85 transition-opacity group-hover:opacity-100">
                        <Maximize2 className="h-3 w-3" /> Inspect
                      </span>
                    </button>
                  ) : (
                    <span className="text-xs text-[var(--ww-text-muted)]">No sketch preview</span>
                  )}
                </div>
                {activeMap && (
                  <p className="text-[11px] text-[var(--ww-text-muted)]">
                    Base map: {activeMap.width}×{activeMap.height}px
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="block text-xs font-medium text-[var(--ww-text-muted)]">
                    Rendered Illustration
                  </span>
                  {renderedPreview && (
                    <button
                      type="button"
                      onClick={handleDiscardDraft}
                      className="flex items-center gap-1 text-[11px] text-[var(--ww-text-muted)] hover:text-[var(--ww-danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" /> Discard
                    </button>
                  )}
                </div>
                <div className="relative flex h-44 items-center justify-center overflow-hidden rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]">
                  {generating ? (
                    <span className="text-xs text-[var(--ww-accent)]">Rendering illustrated map…</span>
                  ) : renderedPreview ? (
                    <button
                      type="button"
                      onClick={() => openLightbox('render')}
                      title="Click to inspect fullscreen"
                      className="group relative flex h-full w-full items-center justify-center cursor-zoom-in"
                    >
                      <img
                        src={renderedPreview.previewUrl}
                        alt="Rendered map illustration"
                        className="h-full w-full object-contain"
                      />
                      <span className="pointer-events-none absolute right-2 bottom-2 flex items-center gap-1 rounded-lg bg-black/65 px-2 py-1 text-[10px] font-medium text-white opacity-85 transition-opacity group-hover:opacity-100">
                        <Maximize2 className="h-3 w-3" /> {canCompareLightbox ? 'Compare' : 'Inspect'}
                      </span>
                    </button>
                  ) : (
                    <div className="flex flex-col items-center gap-1.5 px-4 text-center text-xs text-[var(--ww-text-muted)]">
                      <ImageIcon className="h-5 w-5 opacity-60" />
                      <span>Choose a style and click Render Sketch to preview here.</span>
                    </div>
                  )}
                </div>
                {renderedPreview && (
                  <p className="text-[11px] text-[var(--ww-text-muted)]">
                    {renderedPreview.width}×{renderedPreview.height}px
                    {isLowerResThanBase && activeMap && (
                      <span className="ml-1.5 text-[var(--ww-warning,theme(colors.amber.500))]">
                        (lower res than base map)
                      </span>
                    )}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* From Scratch Inputs */}
          {isScratchMode && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                  Geography &amp; Features Description
                </label>
                <textarea
                  rows={3}
                  value={geographyPrompt}
                  onChange={(e) => setGeographyPrompt(e.target.value)}
                  placeholder="e.g. Island archipelago with a central volcanic peak, dense pine forests along the western coast, winding river delta, and two natural harbors"
                  className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                    Map Scale
                  </label>
                  <select
                    value={scaleHint}
                    onChange={(e) => setScaleHint(e.target.value as MapScaleHint)}
                    className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
                  >
                    {MAP_SCALE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                    Orientation / Size
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ASPECT_PRESETS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAspectPreset(opt.id)}
                        className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          aspectPreset === opt.id
                            ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                            : 'border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Style Preset & Sketch Adherence */}
          <div className={`grid gap-4 ${isScratchMode ? 'sm:grid-cols-1' : 'sm:grid-cols-2'}`}>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                Map Style Preset
              </label>
              <select
                value={stylePresetId}
                onChange={(e) => setStylePresetId(e.target.value as MapStylePresetId)}
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              >
                {MAP_STYLE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>

            {!isScratchMode && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
                  Sketch Adherence
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {SKETCH_ADHERENCE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAdherence(opt.id)}
                      className={`rounded-xl border px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                        adherence === opt.id
                          ? 'border-[var(--ww-accent)] bg-[var(--ww-accent)]/15 text-[var(--ww-accent)]'
                          : 'border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] text-[var(--ww-text-muted)] hover:text-[var(--ww-text)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Text-Free & Pin Guide Options */}
          <div className="space-y-2 rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)]/60 px-3.5 py-2.5">
            <label className="flex items-start gap-2 text-xs text-[var(--ww-text)] cursor-pointer">
              <input
                type="checkbox"
                checked={textFree}
                onChange={(e) => setTextFree(e.target.checked)}
                className="mt-0.5 accent-[var(--ww-accent)]"
              />
              <span>
                <strong className="font-medium">Text-Free / No Labels</strong>
                <span className="block text-[11px] text-[var(--ww-text-muted)]">
                  Keeps generated maps unlabeled so real interactive Atlas pins handle naming cleanly without garbled AI text.
                </span>
              </span>
            </label>

            {!isScratchMode && (
              <label className="flex items-start gap-2 border-t border-[var(--ww-border)] pt-2 text-xs text-[var(--ww-text)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePinMarkers}
                  onChange={(e) => setIncludePinMarkers(e.target.checked)}
                  className="mt-0.5 accent-[var(--ww-accent)]"
                />
                <span>
                  <strong className="font-medium">Include subtle pin guide dots on sketch</strong>
                  <span className="block text-[11px] text-[var(--ww-text-muted)]">
                    Draws small unlabeled dots at pin positions so tight renders keep settlements and landmarks aligned with your pins.
                  </span>
                </span>
              </label>
            )}
          </div>

          {/* Image Model Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--ww-text-muted)]">Image Model</label>
              <div className="flex flex-wrap items-center gap-3">
                {!isScratchMode && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--ww-text-muted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={img2imgOnly}
                      onChange={(e) => setImg2imgOnly(e.target.checked)}
                      className="accent-[var(--ww-accent)]"
                    />
                    Img2Img compatible
                  </label>
                )}
                {isNanoGptImage && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--ww-text-muted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={subscriptionOnly}
                      onChange={(e) => setSubscriptionOnly(e.target.checked)}
                      className="accent-[var(--ww-accent)]"
                    />
                    Subscription included only
                  </label>
                )}
                <button
                  type="button"
                  disabled={imageDisabled}
                  onClick={() => void loadModels(subscriptionOnly)}
                  className="flex items-center gap-1 text-xs text-[var(--ww-accent)] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`h-3 w-3 ${loadingModels ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>
            </div>

            <select
              value={selectedModelId}
              disabled={imageDisabled || loadingModels}
              onChange={(e) => {
                setSelectedModelId(e.target.value);
                setConfirmPaidOpen(false);
              }}
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            >
              {displayedModels.length === 0 && (
                <option value="">
                  {imageDisabled
                    ? 'Image generation disabled'
                    : loadingModels
                      ? 'Loading models…'
                      : !isScratchMode && isOpenRouterImage
                        ? 'No Img2Img-compatible OpenRouter models found'
                        : 'No matching image models found'}
                </option>
              )}
              {displayedModels.map((m) => {
                const disabledOption =
                  !isScratchMode && isOpenRouterImage && !m.supportsImageToImage;
                return (
                  <option key={m.id} value={m.id} disabled={disabledOption}>
                    {m.name}{' '}
                    {m.provider === 'openrouter'
                      ? `(${m.pricingLabel ?? 'Paid credits'})`
                      : m.isPaid
                        ? '(Paid)'
                        : m.subscriptionIncluded
                          ? '(Subscription)'
                          : ''}
                    {m.supportsImageToImage
                      ? ' · Img2Img'
                      : !isScratchMode && isOpenRouterImage
                        ? ' · No Img2Img'
                        : ''}
                  </option>
                );
              })}
            </select>

            {selectedModel?.isPaid && (
              <p className="flex items-center gap-1.5 text-xs text-[var(--ww-warning)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {isOpenRouterImage
                  ? 'OpenRouter image models require paid account credits (no free tier). You will be asked to confirm before generating.'
                  : 'This model is billed per-image (not covered by subscription). You will be asked to confirm before generating.'}
              </p>
            )}
          </div>

          {/* Prompt Editor */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--ww-text-muted)]">
                {isScratchMode
                  ? 'Cartography Prompt (auto-built from your description & style)'
                  : 'Cartography Prompt (auto-translated from sketch labels & pins)'}
              </label>
              {promptEdited && (
                <button
                  type="button"
                  onClick={() => setPromptEdited(false)}
                  className="flex items-center gap-1 text-xs text-[var(--ww-accent)] hover:underline cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />{' '}
                  {isScratchMode ? 'Reset prompt' : 'Reset from sketch'}
                </button>
              )}
            </div>
            <textarea
              rows={5}
              value={prompt}
              onChange={(e) => {
                setPrompt(e.target.value);
                setPromptEdited(true);
              }}
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>

          {!promptEdited && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Extra Direction (Optional)
              </label>
              <input
                type="text"
                value={customInstructions}
                onChange={(e) => setCustomInstructions(e.target.value)}
                placeholder="e.g. Subtle coastal shoals and shallow turquoise bays"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              />
            </div>
          )}

          {renderedPreview && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ww-text-muted)]">
                Title (when saving as a new map)
              </label>
              <input
                type="text"
                value={newMapTitle}
                onChange={(e) => setNewMapTitle(e.target.value)}
                placeholder="e.g. Shattered Coast"
                className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-1.5 text-xs text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
              />
            </div>
          )}

          {confirmPaidOpen && (
            <div className="rounded-xl border border-[var(--ww-warning)]/50 bg-[var(--ww-warning)]/10 p-3.5 text-xs space-y-2">
              <p className="font-medium text-[var(--ww-text)]">
                Confirm paid image generation with <span className="font-semibold">{selectedModel?.name}</span>?
              </p>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="primary" onClick={() => void runGeneration()}>
                  Yes, Generate Map
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmPaidOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--ww-border)] px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            {renderedPreview && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={savingAction !== null}
                  onClick={() => {
                    const finalTitle =
                      newMapTitle.trim() ||
                      (activeMap
                        ? `${activeMap.title} — ${isScratchMode ? 'Generated' : 'Rendered'}`
                        : 'Generated Base Map');
                    setSavingAction('new-map');
                    void onCreateNewMap(
                      renderedPreview.mediaId,
                      finalTitle,
                      renderedPreview.width,
                      renderedPreview.height,
                    )
                      .then(() => {
                        clearSavedSketchDraft(activeMap?.id ?? null, worldId);
                        setRenderedPreview(null);
                        setRestoredFromDraft(false);
                        onClose();
                      })
                      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to create map.'))
                      .finally(() => setSavingAction(null));
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {savingAction === 'new-map' ? 'Creating…' : 'Create as New Map'}
                </Button>
                {activeMap && onApplyAsBaseImage && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={savingAction !== null}
                    onClick={() => {
                      setSavingAction('apply-base');
                      void onApplyAsBaseImage(
                        renderedPreview.mediaId,
                        renderedPreview.width,
                        renderedPreview.height,
                      )
                        .then(() => {
                          clearSavedSketchDraft(activeMap?.id ?? null, worldId);
                          setRenderedPreview(null);
                          setRestoredFromDraft(false);
                          onClose();
                        })
                        .catch((err) => setError(err instanceof Error ? err.message : 'Failed to apply base image.'))
                        .finally(() => setSavingAction(null));
                    }}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {savingAction === 'apply-base' ? 'Applying…' : 'Apply as Base Image'}
                  </Button>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button
              type="button"
              variant={renderedPreview ? 'secondary' : 'primary'}
              disabled={generateDisabled}
              onClick={handleGenerateClick}
            >
              {isScratchMode ? <Wand2 className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
              {generating
                ? isScratchMode
                  ? 'Generating…'
                  : 'Rendering…'
                : renderedPreview
                  ? 'Regenerate'
                  : isScratchMode
                    ? 'Generate Map'
                    : 'Render Sketch'}
            </Button>
          </div>
        </footer>
      </div>

      {/* Fullscreen Pan/Zoom Preview Lightbox (with Before/After Compare) */}
      {lightboxOpen && (renderedPreview || sketchDataUrl) && (
        <div
          className="fixed inset-0 z-[60] flex h-dvh w-screen flex-col bg-black/92 text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen Map Preview"
        >
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/15 px-4 py-2.5">
            <div className="flex items-center gap-3 text-xs">
              <span className="font-medium">
                {lightboxView === 'side-by-side'
                  ? 'Before / After Compare'
                  : lightboxView === 'original'
                    ? 'Reference Sketch (Original)'
                    : 'AI Render Preview'}
              </span>
              {lightboxView !== 'original' && renderedPreview ? (
                <span className="text-white/60">
                  {renderedPreview.width}×{renderedPreview.height}px
                  {isLowerResThanBase && activeMap ? ` (base: ${activeMap.width}×${activeMap.height})` : ''}
                  {' · '}Drag to pan · Scroll to zoom
                </span>
              ) : activeMap ? (
                <span className="text-white/60">
                  {activeMap.width}×{activeMap.height}px · Drag to pan · Scroll to zoom
                </span>
              ) : null}
            </div>

            {canCompareLightbox && (
              <div
                className="flex items-center rounded-xl border border-white/15 bg-white/5 p-0.5 text-[11px]"
                role="tablist"
                aria-label="Compare render with original"
              >
                {(
                  [
                    { id: 'render', label: 'AI Render' },
                    { id: 'original', label: 'Original' },
                    { id: 'side-by-side', label: 'Side-by-Side' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={lightboxView === tab.id}
                    onClick={() => setLightboxView(tab.id)}
                    className={`rounded-lg px-2.5 py-1 font-medium transition-colors cursor-pointer ${
                      lightboxView === tab.id
                        ? 'bg-white/20 text-white shadow-sm'
                        : 'text-white/65 hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.max(0.5, Number((z / 1.25).toFixed(2))))}
                title="Zoom Out"
                className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20 cursor-pointer"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setLightboxZoom(1);
                  setLightboxPan({ x: 0, y: 0 });
                }}
                title="Reset Zoom"
                className="rounded-lg bg-white/10 px-2.5 py-1 text-xs font-medium hover:bg-white/20 cursor-pointer"
              >
                {Math.round(lightboxZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.min(6, Number((z * 1.25).toFixed(2))))}
                title="Zoom In"
                className="rounded-lg bg-white/10 p-1.5 hover:bg-white/20 cursor-pointer"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxOpen(false)}
                aria-label="Close fullscreen preview"
                className="ml-2 rounded-lg bg-white/10 p-1.5 hover:bg-white/20 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            ref={lightboxViewportRef}
            onPointerDown={(e) => {
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore synthetic capture failures
              }
              lightboxDragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                startPanX: lightboxPan.x,
                startPanY: lightboxPan.y,
              };
            }}
            onPointerMove={(e) => {
              if (!lightboxDragRef.current.active) return;
              setLightboxPan({
                x: lightboxDragRef.current.startPanX + (e.clientX - lightboxDragRef.current.startX),
                y: lightboxDragRef.current.startPanY + (e.clientY - lightboxDragRef.current.startY),
              });
            }}
            onPointerUp={() => {
              lightboxDragRef.current.active = false;
            }}
            onPointerCancel={() => {
              lightboxDragRef.current.active = false;
            }}
            className="flex min-h-0 flex-1 items-center justify-center overflow-hidden select-none touch-none cursor-grab active:cursor-grabbing"
          >
            {lightboxView === 'side-by-side' && canCompareLightbox && renderedPreview && sketchDataUrl ? (
              <div className="grid h-full w-full grid-cols-1 gap-2 p-3 sm:grid-cols-2">
                <div className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/40">
                  <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/90">
                    Original
                  </span>
                  <img
                    src={sketchDataUrl}
                    alt="Original reference sketch"
                    draggable={false}
                    style={{
                      transform: `translate(${lightboxPan.x}px, ${lightboxPan.y}px) scale(${lightboxZoom})`,
                      transformOrigin: 'center center',
                    }}
                    className="max-h-full max-w-full object-contain will-change-transform"
                  />
                </div>
                <div className="relative flex min-h-0 items-center justify-center overflow-hidden rounded-xl border border-white/10 bg-black/40">
                  <span className="pointer-events-none absolute top-2 left-2 z-10 rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/90">
                    AI Render
                  </span>
                  <img
                    src={renderedPreview.previewUrl}
                    alt="AI rendered map"
                    draggable={false}
                    style={{
                      transform: `translate(${lightboxPan.x}px, ${lightboxPan.y}px) scale(${lightboxZoom})`,
                      transformOrigin: 'center center',
                    }}
                    className="max-h-full max-w-full object-contain will-change-transform"
                  />
                </div>
              </div>
            ) : (
              <img
                src={
                  lightboxView === 'original' && sketchDataUrl
                    ? sketchDataUrl
                    : (renderedPreview?.previewUrl ?? sketchDataUrl ?? '')
                }
                alt={
                  lightboxView === 'original'
                    ? 'Fullscreen original reference sketch'
                    : 'Fullscreen map preview'
                }
                draggable={false}
                style={{
                  transform: `translate(${lightboxPan.x}px, ${lightboxPan.y}px) scale(${lightboxZoom})`,
                  transformOrigin: 'center center',
                }}
                className="max-h-[88dvh] max-w-[94vw] object-contain will-change-transform"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
