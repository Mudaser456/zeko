"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Download,
  Image as ImageIcon,
  Loader2,
  Lock,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  XCircle,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { VoiceInputControl } from "@/components/VoiceInputControl";
import { formatCostPer1M } from "@/lib/openrouter-helpers";
import type {
  ApiKeySlot,
  FailoverEvent,
  GeneratedImageRecord,
  ModelHealth,
  NormalizedModel,
} from "@/types/openrouter";

interface ImageStudioProps {
  models: NormalizedModel[];
  apiKeys: ApiKeySlot[];
  healthMap: Record<string, ModelHealth>;
  freeOnly: boolean;
  autoFailover: boolean;
  preferredImageUid: string | null;
  gallery: GeneratedImageRecord[];
  onSelectImageUid: (uid: string) => void;
  onUpdateHealth: (uid: string, health: ModelHealth) => void;
  onUnlockPaidModels: () => void;
  onAddToGallery: (record: GeneratedImageRecord) => void;
  onDeleteFromGallery: (id: string) => void;
  onFailoverEvent: (event: FailoverEvent) => void;
  onGoToProviders: () => void;
  onNotify: (msg: string) => void;
}

export function ImageStudio({
  models,
  apiKeys,
  healthMap,
  freeOnly,
  autoFailover,
  preferredImageUid,
  gallery,
  onSelectImageUid,
  onUpdateHealth,
  onUnlockPaidModels,
  onAddToGallery,
  onDeleteFromGallery,
  onFailoverEvent,
  onGoToProviders,
  onNotify,
}: ImageStudioProps) {
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("auto");
  const [isGenerating, setIsGenerating] = useState(false);
  const [isTestingImages, setIsTestingImages] = useState(false);
  const [testProgress, setTestProgress] = useState({ done: 0, total: 0 });
  const stopTestRef = useRef(false);
  const [error, setError] = useState<string | null>(null);

  const keyForModel = (model: NormalizedModel): ApiKeySlot | undefined => {
    if (model.keySlotId) {
      const exact = apiKeys.find((k) => k.id === model.keySlotId);
      if (exact) return exact;
    }
    return apiKeys.find((k) => k.provider === model.provider);
  };

  const connectedProviders = useMemo(
    () => new Set(apiKeys.map((k) => k.provider)),
    [apiKeys],
  );

  const allImageModels = useMemo(
    () => models.filter((m) => m.capabilities.imageGen),
    [models],
  );

  const freeImageModels = useMemo(
    () => allImageModels.filter((m) => m.isFree),
    [allImageModels],
  );

  const workingFreeImageModels = useMemo(
    () =>
      freeImageModels
        .filter((m) => healthMap[m.uid]?.state === "healthy")
        .sort(
          (a, b) =>
            (healthMap[a.uid]?.latencyMs ?? 99999) -
            (healthMap[b.uid]?.latencyMs ?? 99999),
        ),
    [freeImageModels, healthMap],
  );

  const paidImageModels = useMemo(
    () => allImageModels.filter((m) => !m.isFree),
    [allImageModels],
  );

  const runnableModels = useMemo(() => {
    const base = freeOnly ? freeImageModels : allImageModels;
    const connected = base.filter((m) => connectedProviders.has(m.provider));
    return connected.sort((a, b) => {
      const ha = healthMap[a.uid]?.state === "healthy" ? 0 : 1;
      const hb = healthMap[b.uid]?.state === "healthy" ? 0 : 1;
      if (ha !== hb) return ha - hb;
      if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
  }, [freeOnly, freeImageModels, allImageModels, connectedProviders, healthMap]);

  const effectiveModel = useMemo(() => {
    if (runnableModels.length === 0) return null;
    return (
      runnableModels.find((m) => m.uid === preferredImageUid) ??
      runnableModels[0]
    );
  }, [runnableModels, preferredImageUid]);

  const handleTestFreeImageModels = async () => {
    const testable = freeImageModels.filter((m) =>
      connectedProviders.has(m.provider),
    );
    if (testable.length === 0 || isTestingImages) return;

    stopTestRef.current = false;
    setIsTestingImages(true);
    setTestProgress({ done: 0, total: testable.length });

    let done = 0;
    let firstHealthyUid: string | null = null;
    const queue = [...testable];

    const worker = async () => {
      while (queue.length > 0 && !stopTestRef.current) {
        const model = queue.shift();
        if (!model) break;
        const slot = keyForModel(model);
        if (!slot) continue;

        onUpdateHealth(model.uid, { state: "testing" });
        try {
          const res = await fetch("/api/providers/test-image", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-provider-key": slot.key,
            },
            body: JSON.stringify({
              provider: model.provider,
              baseUrl: slot.baseUrl,
              model: model.id,
            }),
          });
          const data = (await res.json()) as {
            ok?: boolean;
            status?: number;
            latencyMs?: number;
            error?: string;
            errorType?: string;
          };

          if (data.ok) {
            onUpdateHealth(model.uid, {
              state: "healthy",
              latencyMs: data.latencyMs,
              lastChecked: Date.now(),
              statusCode: data.status,
            });
            if (!firstHealthyUid) firstHealthyUid = model.uid;
          } else {
            onUpdateHealth(model.uid, {
              state:
                data.errorType === "rate_limit" ? "rate_limited" : "error",
              latencyMs: data.latencyMs,
              lastChecked: Date.now(),
              errorMessage: data.error,
              statusCode: data.status,
            });
          }
        } catch (err) {
          onUpdateHealth(model.uid, {
            state: "error",
            lastChecked: Date.now(),
            errorMessage: err instanceof Error ? err.message : "Test failed",
          });
        }
        done += 1;
        setTestProgress({ done, total: testable.length });
      }
    };

    await Promise.all([worker(), worker()]);
    setIsTestingImages(false);
    if (firstHealthyUid) {
      onSelectImageUid(firstHealthyUid);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveModel || !prompt.trim() || isGenerating) return;

    setIsGenerating(true);
    setError(null);

    const candidates = [
      effectiveModel,
      ...runnableModels.filter((m) => m.uid !== effectiveModel.uid),
    ];
    const maxAttempts = autoFailover ? Math.min(candidates.length, 6) : 1;
    let lastErr = "Image generation failed";
    let generated = false;

    try {
      for (let i = 0; i < maxAttempts; i++) {
        const candidate = candidates[i];
        const slot = keyForModel(candidate);
        if (!slot) continue;

        onSelectImageUid(candidate.uid);

        const res = await fetch("/api/providers/images", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-provider-key": slot.key,
          },
          body: JSON.stringify({
            provider: candidate.provider,
            baseUrl: slot.baseUrl,
            model: candidate.id,
            prompt: prompt.trim(),
            aspect_ratio: aspectRatio,
            response_format: "b64_json",
          }),
        });

        const data = (await res.json()) as {
          images?: string[];
          error?: string;
          usage?: { cost?: number };
        };

        if (res.ok && data.images && data.images.length > 0) {
          onUpdateHealth(candidate.uid, {
            state: "healthy",
            lastChecked: Date.now(),
            statusCode: 200,
          });
          onAddToGallery({
            id: `img-${Date.now()}`,
            prompt: prompt.trim(),
            modelId: candidate.id,
            modelName: candidate.name,
            providerLabel: candidate.providerLabel,
            images: data.images,
            aspectRatio,
            createdAt: Date.now(),
            cost: data.usage?.cost,
          });
          generated = true;
          break;
        }

        lastErr = data.error || `HTTP ${res.status}`;
        onUpdateHealth(candidate.uid, {
          state: res.status === 429 ? "rate_limited" : "error",
          lastChecked: Date.now(),
          errorMessage: lastErr,
          statusCode: res.status,
        });

        if (res.status === 401 || res.status === 402 || res.status === 403) {
          break;
        }

        if (autoFailover && i + 1 < maxAttempts) {
          onFailoverEvent({
            id: `img-fo-${Date.now()}-${i}`,
            timestamp: Date.now(),
            fromModel: candidate.id,
            toModel: candidates[i + 1].id,
            reason: lastErr.slice(0, 60),
            statusCode: res.status,
          });
        }
      }

      if (!generated) {
        setError(lastErr);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate image");
    } finally {
      setIsGenerating(false);
    }
  };

  const hasApiKey = apiKeys.length > 0;

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-app)] p-5 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--text-primary)]">
              <ImageIcon className="h-5 w-5 text-[var(--accent)]" />
              Image Studio
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {hasApiKey
                ? `${workingFreeImageModels.length} Working Free · ${freeImageModels.length} Total Free · ${paidImageModels.length} Paid Image Models`
                : "Connect an API key to fetch available image models"}
            </p>
          </div>

          {hasApiKey && freeImageModels.length > 0 && (
            <div>
              {isTestingImages ? (
                <button
                  type="button"
                  onClick={() => {
                    stopTestRef.current = true;
                  }}
                  className="inline-flex h-9 items-center gap-2 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-4 text-xs font-semibold text-[var(--warning)]"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  Stop Testing ({testProgress.done}/{testProgress.total})
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleTestFreeImageModels}
                  className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
                >
                  <Activity className="h-3.5 w-3.5" />
                  Test Working Free Image Models
                </button>
              )}
            </div>
          )}
        </div>

        {/* 2-Column Editorial Studio Layout */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Models & Prompt Controls */}
          <div className="space-y-4 lg:col-span-5">
            {hasApiKey && (
              <>
                {/* Working Free Image Models Card */}
                <div className="rounded-2xl border border-[var(--success)]/30 bg-[var(--success-soft)] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--success)]">
                      <CheckCircle2 className="h-4 w-4" />
                      Working Free Image Models ({workingFreeImageModels.length})
                    </span>
                    <span className="text-[10px] text-[var(--text-secondary)]">
                      Live tested
                    </span>
                  </div>
                  {workingFreeImageModels.length === 0 ? (
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      Click <strong>Test Working Free Image Models</strong> to find which free image models generate images right now.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {workingFreeImageModels.map((m) => (
                        <button
                          key={m.uid}
                          type="button"
                          onClick={() => onSelectImageUid(m.uid)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                            effectiveModel?.uid === m.uid
                              ? "border-[var(--success)] bg-[var(--bg-surface)] text-[var(--success)] shadow-sm"
                              : "border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 text-[var(--text-primary)]"
                          }`}
                        >
                          <span>{m.name}</span>
                          <span className="text-[10px] text-[var(--success)]">
                            {healthMap[m.uid]?.latencyMs
                              ? `${Math.round((healthMap[m.uid].latencyMs ?? 0) / 1000)}s`
                              : "OK"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Free vs Paid List Summary */}
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Available Catalog ({freeImageModels.length} Free · {paidImageModels.length} Paid)
                    </span>
                    {freeOnly && (
                      <button
                        type="button"
                        onClick={onUnlockPaidModels}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--warning)] hover:underline"
                      >
                        <Unlock className="h-3 w-3" />
                        Unlock Paid
                      </button>
                    )}
                  </div>
                  <div className="max-h-32 space-y-1 overflow-y-auto pr-1 text-xs">
                    {(freeOnly ? freeImageModels : allImageModels)
                      .slice(0, 15)
                      .map((m) => {
                        const h = healthMap[m.uid];
                        return (
                          <button
                            key={m.uid}
                            type="button"
                            onClick={() => onSelectImageUid(m.uid)}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left transition ${
                              effectiveModel?.uid === m.uid
                                ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                            }`}
                          >
                            <span className="truncate">
                              [{m.providerLabel}] {m.name}
                            </span>
                            <span className="ml-2 flex shrink-0 items-center gap-1.5">
                              {h?.state === "healthy" && (
                                <CheckCircle2 className="h-3 w-3 text-[var(--success)]" />
                              )}
                              {h?.state === "rate_limited" && (
                                <AlertTriangle className="h-3 w-3 text-[var(--warning)]" />
                              )}
                              {h?.state === "error" && (
                                <XCircle className="h-3 w-3 text-[var(--danger)]" />
                              )}
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  m.isFree
                                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                                    : "bg-[var(--warning-soft)] text-[var(--warning)]"
                                }`}
                              >
                                {m.isFree
                                  ? "FREE"
                                  : formatCostPer1M(m.promptCostPer1M)}
                              </span>
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </div>
              </>
            )}

            {/* Prompt Form */}
            {!hasApiKey ? (
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-center">
                <p className="text-xs text-[var(--text-secondary)]">
                  Connect an API key (OpenRouter, Gemini, OpenAI, etc.) to generate images.
                </p>
                <button
                  type="button"
                  onClick={onGoToProviders}
                  className="mt-3 inline-flex h-9 items-center rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                >
                  Go to Providers &amp; Keys
                </button>
              </div>
            ) : freeOnly && runnableModels.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--warning)]">
                  <Lock className="h-4 w-4" />
                  No Free Image Models for Connected Keys
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Free Guard is ON. Unlock Paid models to use {paidImageModels.length} paid image generators.
                </p>
                <button
                  type="button"
                  onClick={onUnlockPaidModels}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-[var(--warning)] px-3.5 text-xs font-semibold text-white"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  Unlock Paid Models
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleGenerate}
                className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm"
              >
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Selected Image Model
                    </label>
                    <CustomSelect
                      value={effectiveModel?.uid ?? ""}
                      onChange={onSelectImageUid}
                      ariaLabel="Selected Image Model"
                      buttonClassName="h-10 bg-[var(--bg-app)] px-3 text-xs font-medium"
                      options={runnableModels.map((model) => {
                        const h = healthMap[model.uid];
                        const statusTag =
                          h?.state === "healthy" ? " ✓ Working" : "";
                        return {
                          value: model.uid,
                          label: `[${model.providerLabel}] ${model.name} (${
                            model.isFree
                              ? "FREE"
                              : formatCostPer1M(model.promptCostPer1M)
                          }${statusTag})`,
                        };
                      })}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                      Aspect Ratio
                    </label>
                    <CustomSelect
                      value={aspectRatio}
                      onChange={setAspectRatio}
                      ariaLabel="Aspect Ratio"
                      buttonClassName="h-10 bg-[var(--bg-app)] px-3 text-xs font-medium"
                      options={[
                        { value: "auto", label: "Auto" },
                        { value: "1:1", label: "1:1 (Square)" },
                        { value: "16:9", label: "16:9 (Widescreen)" },
                        { value: "9:16", label: "9:16 (Portrait)" },
                        { value: "4:3", label: "4:3 (Landscape)" },
                        { value: "3:4", label: "3:4 (Vertical)" },
                      ]}
                    />
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-medium text-[var(--text-secondary)]">
                        Image Prompt (type or speak)
                      </label>
                      <VoiceInputControl
                        disabled={isGenerating}
                        apiKeys={apiKeys}
                        models={models}
                        freeOnly={freeOnly}
                        currentText={prompt}
                        onTextChange={setPrompt}
                        onError={onNotify}
                      />
                    </div>
                    <textarea
                      rows={3}
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                      placeholder="Describe the image you want Zeko to create..."
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger)]">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isGenerating || !prompt.trim() || !effectiveModel}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isGenerating ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating Image...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Generate Image
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* Right Column: Gallery Canvas */}
          <div className="space-y-3 lg:col-span-7">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Generated Gallery ({gallery.length})
            </h2>
            {gallery.length === 0 ? (
              <div className="flex min-h-[360px] flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-10 text-center">
                <ImageIcon className="mb-3 h-8 w-8 text-[var(--text-muted)]" />
                <p className="text-sm font-medium text-[var(--text-secondary)]">
                  Your generated artwork appears here
                </p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  Pick a working image model on the left and describe your scene.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {gallery.map((item) => (
                  <div
                    key={item.id}
                    className="overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm"
                  >
                    {item.images.map((src, idx) => (
                      <div key={`${item.id}-${idx}`} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={src}
                          alt={item.prompt}
                          className="aspect-square w-full object-cover"
                        />
                      </div>
                    ))}
                    <div className="space-y-2 p-3.5">
                      <p className="line-clamp-2 text-xs text-[var(--text-primary)]">
                        {item.prompt}
                      </p>
                      <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
                        <span className="truncate font-mono">
                          {item.providerLabel}: {item.modelId}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {item.images[0] && (
                            <a
                              href={item.images[0]}
                              download={`zeko-${item.id}.png`}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
                              title="Download PNG"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteFromGallery(item.id)}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            title="Delete"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
