import React, { useEffect, useState } from 'react';
import { AlertTriangle, Image as ImageIcon, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  getImageProviderPreset,
  getNanoGptSettings,
  hasActiveImageAiConfig,
  nanoGptClient,
  type NanoGptImageModel,
} from '../../core/ai';
import { mediaStore } from '../../core/media';
import { Badge, Button } from '../../shared';
import { upsertMediaAssetRecord } from './repository';
import { assembleEntityImagePrompt } from './templates';
import type { EntityRecord } from './types';

export interface ArtGeneratorModalProps {
  open: boolean;
  worldId: string;
  worldArtStylePrompt: string;
  entity: EntityRecord;
  onClose: () => void;
  onGenerated: (mediaId: string, setAsPortrait: boolean) => Promise<void>;
}

export function ArtGeneratorModal({
  open,
  worldId,
  worldArtStylePrompt,
  entity,
  onClose,
  onGenerated,
}: ArtGeneratorModalProps): React.JSX.Element | null {
  const [prompt, setPrompt] = useState('');
  const [models, setModels] = useState<NanoGptImageModel[]>([]);
  const [selectedModelId, setSelectedModelId] = useState('');
  const [subscriptionOnly, setSubscriptionOnly] = useState(
    () => getNanoGptSettings().subscriptionOnlyImages,
  );
  const [setAsPortrait, setSetAsPortrait] = useState(true);
  const [loadingModels, setLoadingModels] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [confirmPaidOpen, setConfirmPaidOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmPaidOpen(false);
    setPrompt(assembleEntityImagePrompt(worldArtStylePrompt, entity));
    const settings = getNanoGptSettings();
    setSubscriptionOnly(settings.subscriptionOnlyImages);
    setSelectedModelId(settings.defaultImageModel);
  }, [open, worldArtStylePrompt, entity]);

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
      setSelectedModelId((prev) => {
        const candidate = preferredModelId ?? prev;
        if (candidate && list.some((m) => m.id === candidate)) return candidate;
        return list[0]?.id ?? '';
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

  if (!open) return null;

  const aiSettings = getNanoGptSettings();
  const imageProvider = aiSettings.imageProvider;
  const imagePreset = getImageProviderPreset(imageProvider);
  const imageDisabled = imageProvider === 'none';
  const imageConfigReady = hasActiveImageAiConfig(aiSettings);
  const isNanoGptImage = imageProvider === 'nanogpt';
  const isOpenRouterImage = imageProvider === 'openrouter';
  const selectedModel = models.find((m) => m.id === selectedModelId);

  const runGeneration = async () => {
    if (!prompt.trim()) {
      setError('Please enter an image prompt.');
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
        supportedParameters: selectedModel?.supportedParameters,
        supportsImageToImage: selectedModel?.supportsImageToImage,
        inputModalities: selectedModel?.inputModalities,
      });

      const kind =
        entity.entityType === 'character' || entity.entityType === 'persona'
          ? 'portrait'
          : 'art';

      const stored = await mediaStore.put(result.blob, {
        kind,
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

      await upsertMediaAssetRecord({
        id: stored.asset.id,
        worldId,
        kind,
        mimeType: stored.asset.mimeType,
        byteSize: stored.asset.byteSize,
        width: stored.asset.width,
        height: stored.asset.height,
        opfsPath: stored.asset.opfsPath,
        thumbMediaId: stored.thumbnail?.id ?? null,
        promptUsed: prompt.trim(),
      });

      await onGenerated(stored.asset.id, setAsPortrait);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image generation failed.');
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
      aria-label="Generate Entity Art"
    >
      <button
        type="button"
        aria-label="Close art generator"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[1px]"
      />
      <div className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--ww-border)] bg-[var(--ww-surface)] shadow-2xl">
        <header className="flex items-center justify-between border-b border-[var(--ww-border)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <ImageIcon className="h-5 w-5 text-[var(--ww-accent)]" />
            <div>
              <h2 className="font-literary text-lg font-semibold">Generate Art — {entity.name}</h2>
              <p className="text-xs text-[var(--ww-text-muted)]">
                Context-plumbed from World Art Style + visual fields
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1.5 text-[var(--ww-text-muted)] hover:bg-[var(--ww-surface-elevated)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          {imageDisabled ? (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-3 text-sm text-[var(--ww-text-muted)]">
              Image generation is currently turned off. Open{' '}
              <strong className="font-medium text-[var(--ww-text)]">Settings → Image Provider</strong>{' '}
              and choose NanoGPT or OpenRouter to generate portraits and art.
            </div>
          ) : !imageConfigReady ? (
            <div className="rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-4 py-2.5 text-xs text-[var(--ww-text-muted)]">
              Add your {imagePreset.label} API key under{' '}
              <strong className="font-medium text-[var(--ww-text)]">Settings → Image Provider</strong>{' '}
              to generate art.
            </div>
          ) : null}

          {error && (
            <div className="rounded-xl border border-[var(--ww-danger)]/40 bg-[var(--ww-danger)]/10 px-4 py-2.5 text-sm text-[var(--ww-danger)]">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--ww-text-muted)]">
              Assembled Prompt (editable)
            </label>
            <textarea
              rows={4}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] p-3 text-sm text-[var(--ww-text)] focus:border-[var(--ww-accent)] focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-[var(--ww-text-muted)]">Image Model</label>
              <div className="flex items-center gap-3">
                {isNanoGptImage && (
                  <label className="flex items-center gap-1.5 text-xs text-[var(--ww-text-muted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={subscriptionOnly}
                      onChange={(e) => setSubscriptionOnly(e.target.checked)}
                    />
                    Subscription-only
                  </label>
                )}
                <button
                  type="button"
                  disabled={imageDisabled}
                  onClick={() => void loadModels(subscriptionOnly)}
                  className="inline-flex items-center gap-1 text-xs text-[var(--ww-accent)] hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" /> Refresh
                </button>
              </div>
            </div>

            <select
              value={selectedModelId}
              onChange={(e) => setSelectedModelId(e.target.value)}
              disabled={loadingModels || imageDisabled}
              className="w-full rounded-xl border border-[var(--ww-border)] bg-[var(--ww-surface-elevated)] px-3 py-2 text-sm text-[var(--ww-text)]"
            >
              {models.length === 0 && (
                <option value="">
                  {imageDisabled ? 'Image generation disabled' : 'No image models available'}
                </option>
              )}
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}{' '}
                  {m.provider === 'openrouter'
                    ? `(${m.pricingLabel ?? 'Paid credits'})`
                    : m.isPaid
                      ? '(Paid)'
                      : m.subscriptionIncluded
                        ? '(Subscription)'
                        : ''}
                  {m.supportsImageToImage ? ' · Img2Img' : ''}
                </option>
              ))}
            </select>

            {selectedModel?.isPaid && (
              <div className="flex items-center gap-2 text-xs text-[var(--ww-warning)]">
                <Badge tone="warning">{isOpenRouterImage ? 'Paid credits' : 'Paid model'}</Badge>
                <span>
                  {isOpenRouterImage
                    ? 'OpenRouter image models require a paid credit balance (no free tier).'
                    : 'Generating with this model uses pay-as-you-go balance.'}
                </span>
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-sm text-[var(--ww-text)] cursor-pointer">
            <input
              type="checkbox"
              checked={setAsPortrait}
              onChange={(e) => setSetAsPortrait(e.target.checked)}
            />
            Set as entry portrait when finished
          </label>

          {confirmPaidOpen && (
            <div className="space-y-3 rounded-xl border border-[var(--ww-warning)]/50 bg-[var(--ww-warning)]/10 p-4 text-sm">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ww-warning)]" />
                <div>
                  <p className="font-medium text-[var(--ww-text)]">
                    Confirm Paid Image Generation
                  </p>
                  <p className="text-xs text-[var(--ww-text-muted)]">
                    "{selectedModel?.name}" is a paid model and will deduct credits from your{' '}
                    {isOpenRouterImage ? 'OpenRouter' : 'NanoGPT'} balance.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setConfirmPaidOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="button" size="sm" onClick={() => void runGeneration()}>
                  Confirm &amp; Generate
                </Button>
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-end gap-2 border-t border-[var(--ww-border)] px-6 py-4">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={generating || imageDisabled || !imageConfigReady || !selectedModelId}
            onClick={handleGenerateClick}
          >
            <Sparkles className="h-4 w-4" /> {generating ? 'Generating…' : 'Generate Art'}
          </Button>
        </footer>
      </div>
    </div>
  );
}
