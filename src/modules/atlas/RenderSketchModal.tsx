import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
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
  buildSketchMapPrompt,
  flattenMapSketchToDataUrl,
  MAP_STYLE_PRESETS,
  SKETCH_ADHERENCE_OPTIONS,
  type MapStylePresetId,
  type SketchAdherence,
} from './sketchRender';
import type { MapLayerRecord, MapPinRecord, MapRecord, MapStrokeRecord } from './types';

export interface RenderSketchModalProps {
  open: boolean;
  worldId: string;
  worldName: string;
  worldArtStylePrompt: string;
  worldGenreTone: string;
  activeMap: MapRecord;
  baseMediaOpfsPath: string | null;
  layers: readonly MapLayerRecord[];
  strokes: readonly MapStrokeRecord[];
  pins: readonly MapPinRecord[];
  entities: readonly EntityRecord[];
  onClose: () => void;
  onCreateNewMap: (mediaId: string, title: string, width: number, height: number) => Promise<void>;
  onApplyAsBaseImage: (mediaId: string) => Promise<void>;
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
  onClose,
  onCreateNewMap,
  onApplyAsBaseImage,
}: RenderSketchModalProps): React.JSX.Element | null {
  const entitiesById = useMemo(() => new Map(entities.map((e) => [e.id, e])), [entities]);

  const [stylePresetId, setStylePresetId] = useState<MapStylePresetId>('tolkien-parchment');
  const [adherence, setAdherence] = useState<SketchAdherence>('balanced');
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

  const [renderedPreview, setRenderedPreview] = useState<{
    mediaId: string;
    previewUrl: string;
    width: number;
    height: number;
  } | null>(null);

  // Initialize modal state on open
  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmPaidOpen(false);
    setPromptEdited(false);
    setCustomInstructions('');
    setStylePresetId(worldArtStylePrompt.trim() ? 'world-default' : 'tolkien-parchment');
    setAdherence('balanced');
    setRenderedPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    const settings = getNanoGptSettings();
    setSubscriptionOnly(settings.subscriptionOnlyImages);
    setSelectedModelId(settings.defaultImageModel);
  }, [open, worldArtStylePrompt]);

  // Revoke preview URL on unmount
  useEffect(() => {
    return () => {
      if (renderedPreview) {
        URL.revokeObjectURL(renderedPreview.previewUrl);
      }
    };
  }, [renderedPreview]);

  // Flatten active sketch to image data URL
  useEffect(() => {
    if (!open) return;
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
  }, [open, activeMap.width, activeMap.height, baseMediaOpfsPath, layers, strokes]);

  // Auto-update prompt when controls change unless manually edited
  useEffect(() => {
    if (!open || promptEdited) return;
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
      }),
    );
  }, [
    open,
    promptEdited,
    activeMap.title,
    worldName,
    worldArtStylePrompt,
    worldGenreTone,
    stylePresetId,
    adherence,
    layers,
    strokes,
    pins,
    entitiesById,
    customInstructions,
  ]);

  const loadModels = async (subOnly: boolean, preferredModelId?: string) => {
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
      setModels(list);
      const compatible = list.filter((m) => m.supportsImageToImage);
      const pool =
        settings.imageProvider === 'openrouter'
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
      setError(err instanceof Error ? err.message : 'Failed to load image models.');
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const settings = getNanoGptSettings();
    if (settings.imageProvider === 'none') return;
    void loadModels(subscriptionOnly, settings.defaultImageModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, subscriptionOnly]);

  const aiSettings = getNanoGptSettings();
  const imageProvider = aiSettings.imageProvider;
  const imagePreset = getImageProviderPreset(imageProvider);
  const imageDisabled = imageProvider === 'none';
  const imageConfigReady = hasActiveImageAiConfig(aiSettings);
  const isNanoGptImage = imageProvider === 'nanogpt';
  const isOpenRouterImage = imageProvider === 'openrouter';

  const displayedModels = useMemo(() => {
    if (!img2imgOnly) return models;
    const compatible = models.filter((m) => m.supportsImageToImage);
    // For OpenRouter, strictly filter to models that support input_references (do not fall back to incompatible models).
    if (imageProvider === 'openrouter') return compatible;
    return compatible.length > 0 ? compatible : models;
  }, [models, img2imgOnly, imageProvider]);

  if (!open) return null;

  const selectedModel =
    displayedModels.find((m) => m.id === selectedModelId) ??
    models.find((m) => m.id === selectedModelId);
  const selectedLacksImg2Img =
    isOpenRouterImage && Boolean(selectedModel && !selectedModel.supportsImageToImage);
  const adherenceConfig =
    SKETCH_ADHERENCE_OPTIONS.find((a) => a.id === adherence) ?? SKETCH_ADHERENCE_OPTIONS[1]!;

  const runGeneration = async () => {
    if (!sketchDataUrl) {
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

    setGenerating(true);
    setConfirmPaidOpen(false);
    setError(null);

    try {
      const result = await nanoGptClient.generateImage({
        prompt: prompt.trim(),
        model: selectedModelId,
        imageDataUrl: sketchDataUrl,
        strength: adherenceConfig.strength,
        supportedParameters: selectedModel?.supportedParameters,
        supportsImageToImage: selectedModel?.supportsImageToImage,
        inputModalities: selectedModel?.inputModalities,
      });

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

      const previewUrl = URL.createObjectURL(result.blob);
      setRenderedPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return {
          mediaId: stored.asset.id,
          previewUrl,
          width: dims.width,
          height: dims.height,
        };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sketch rendering failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateClick = () => {
    if (selectedModel?.isPaid) {
      setConfirmPaidOpen(true);
      return;
    }
    void runGeneration();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Render Sketch to Illustrated Map"
    >
      <button
        type="button"
        aria-label="Close render sketch modal"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Render Sketch</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Turn rough strokes &amp; labels on “{activeMap.title}” into an illustrated map (non-destructive)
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
          {imageDisabled ? (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-3 text-sm text-[var(--ww-text-muted)]">
              Image generation is currently turned off. Open{' '}
              <strong className="font-medium text-[var(--ww-text)]">Settings → Image Provider</strong>{' '}
              and choose NanoGPT or OpenRouter to render sketches into illustrated maps.
            </div>
          ) : !imageConfigReady ? (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-2.5 text-xs text-[var(--ww-text-muted)]">
              Add your {imagePreset.label} API key under{' '}
              <strong className="font-medium text-[var(--ww-text)]">Settings → Image Provider</strong>{' '}
              to render sketches into illustrated maps.
            </div>
          ) : null}

          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2.5 text-sm text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          {/* Reference Sketch + Rendered Preview */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[var(--ww-text-muted)]">
                Reference Sketch (Current Canvas)
              </span>
              <div className="flex h-44 items-center justify-center overflow-hidden rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]">
                {sketchLoading ? (
                  <span className="text-xs text-[var(--ww-text-muted)]">Flattening sketch…</span>
                ) : sketchDataUrl ? (
                  <img
                    src={sketchDataUrl}
                    alt="Flattened map sketch"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--ww-text-muted)]">No sketch preview</span>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-[var(--ww-text-muted)]">
                Rendered Illustration
              </span>
              <div className="flex h-44 items-center justify-center overflow-hidden rounded-xl border border-[var(--ww-border)] bg-[var(--ww-bg)]">
                {generating ? (
                  <span className="text-xs text-[var(--ww-accent)]">Rendering illustrated map…</span>
                ) : renderedPreview ? (
                  <img
                    src={renderedPreview.previewUrl}
                    alt="Rendered map illustration"
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-4 text-center text-xs text-[var(--ww-text-muted)]">
                    <ImageIcon className="h-5 w-5 opacity-60" />
                    <span>Choose a style and click Render Sketch to preview here.</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Style Preset & Sketch Adherence */}
          <div className="grid gap-4 sm:grid-cols-2">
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
          </div>

          {/* Image Model Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[var(--ww-text-muted)]">Image Model</label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-[var(--ww-text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={img2imgOnly}
                    onChange={(e) => setImg2imgOnly(e.target.checked)}
                    className="accent-[var(--ww-accent)]"
                  />
                  Img2Img compatible
                </label>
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
                      : isOpenRouterImage
                        ? 'No Img2Img-compatible OpenRouter models found'
                        : 'No matching image models found'}
                </option>
              )}
              {displayedModels.map((m) => {
                const disabledOption = isOpenRouterImage && !m.supportsImageToImage;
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
                      : isOpenRouterImage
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
                Cartography Prompt (auto-translated from sketch labels &amp; pins)
              </label>
              {promptEdited && (
                <button
                  type="button"
                  onClick={() => setPromptEdited(false)}
                  className="flex items-center gap-1 text-xs text-[var(--ww-accent)] hover:underline cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" /> Reset from sketch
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
                placeholder="e.g. Add dramatic sea monsters in the eastern ocean"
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
                    setSavingAction('new-map');
                    void onCreateNewMap(
                      renderedPreview.mediaId,
                      `${activeMap.title} — Rendered`,
                      renderedPreview.width,
                      renderedPreview.height,
                    )
                      .then(onClose)
                      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to create map.'))
                      .finally(() => setSavingAction(null));
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  {savingAction === 'new-map' ? 'Creating…' : 'Create as New Map'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={savingAction !== null}
                  onClick={() => {
                    setSavingAction('apply-base');
                    void onApplyAsBaseImage(renderedPreview.mediaId)
                      .then(onClose)
                      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to apply base image.'))
                      .finally(() => setSavingAction(null));
                  }}
                >
                  <Check className="h-3.5 w-3.5" />
                  {savingAction === 'apply-base' ? 'Applying…' : 'Apply as Base Image'}
                </Button>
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
              disabled={
                generating ||
                sketchLoading ||
                imageDisabled ||
                !imageConfigReady ||
                selectedLacksImg2Img ||
                !sketchDataUrl ||
                !selectedModelId
              }
              onClick={handleGenerateClick}
            >
              <Sparkles className="h-4 w-4" />
              {generating ? 'Rendering…' : renderedPreview ? 'Regenerate' : 'Render Sketch'}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
