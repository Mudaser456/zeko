"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  AudioLines,
  Brain,
  CheckCircle2,
  DollarSign,
  Eye,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Unlock,
  Wrench,
  XCircle,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { formatCostPer1M } from "@/lib/openrouter-helpers";
import type { ModelHealth, NormalizedModel } from "@/types/openrouter";

export type DirectoryCapFilter =
  | "all"
  | "text"
  | "vision"
  | "audioInput"
  | "imageGen"
  | "reasoning"
  | "tools";

interface ModelsDirectoryViewProps {
  mode: "free" | "paid";
  onChangeMode: (mode: "free" | "paid") => void;
  models: NormalizedModel[];
  healthMap: Record<string, ModelHealth>;
  selectedModelUid: string | null;
  connectedProviders: Set<string>;
  freeOnly: boolean;
  isLoadingModels: boolean;
  isTestingBatch: boolean;
  testProgress: { done: number; total: number };
  onSelectForChat: (model: NormalizedModel) => void;
  onSelectForImage: (model: NormalizedModel) => void;
  onUnlockPaidModels: () => void;
  onRefreshModels: () => void;
  onTestFreeModels: () => void;
  onStopTesting: () => void;
  onTestSingleModel: (model: NormalizedModel) => void;
  onGoToProviders: () => void;
}

export function ModelsDirectoryView({
  mode,
  onChangeMode,
  models,
  healthMap,
  selectedModelUid,
  connectedProviders,
  freeOnly,
  isLoadingModels,
  isTestingBatch,
  testProgress,
  onSelectForChat,
  onSelectForImage,
  onUnlockPaidModels,
  onRefreshModels,
  onTestFreeModels,
  onStopTesting,
  onTestSingleModel,
  onGoToProviders,
}: ModelsDirectoryViewProps) {
  const [search, setSearch] = useState("");
  const [providerFilter, setProviderFilter] = useState<string>("all");
  const [capFilter, setCapFilter] = useState<DirectoryCapFilter>("all");

  const freeCount = useMemo(
    () => models.filter((m) => m.isFree).length,
    [models],
  );
  const paidCount = models.length - freeCount;

  const tierModels = useMemo(() => {
    return models.filter((m) => (mode === "free" ? m.isFree : !m.isFree));
  }, [models, mode]);

  const providersAvailable = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of tierModels) {
      map.set(m.provider, m.providerLabel);
    }
    return Array.from(map.entries());
  }, [tierModels]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tierModels.filter((m) => {
      if (providerFilter !== "all" && m.provider !== providerFilter) {
        return false;
      }
      if (capFilter !== "all" && !m.capabilities[capFilter]) {
        return false;
      }
      if (q) {
        return (
          m.name.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q) ||
          m.providerLabel.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [tierModels, providerFilter, capFilter, search]);

  const workingModels = useMemo(() => {
    return filtered
      .filter((m) => healthMap[m.uid]?.state === "healthy")
      .sort(
        (a, b) =>
          (healthMap[a.uid]?.latencyMs ?? 99999) -
          (healthMap[b.uid]?.latencyMs ?? 99999),
      );
  }, [filtered, healthMap]);

  const otherModels = useMemo(() => {
    return filtered.filter((m) => healthMap[m.uid]?.state !== "healthy");
  }, [filtered, healthMap]);

  const hasAnyConnectedKey = connectedProviders.size > 0;

  const renderModelCard = (model: NormalizedModel) => {
    const health = healthMap[model.uid];
    const isSelected = model.uid === selectedModelUid;
    const hasKeyForModel = connectedProviders.has(model.provider);

    return (
      <div
        key={model.uid}
        className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
          isSelected
            ? "border-[var(--accent)] bg-[var(--accent-soft)]"
            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                  {model.providerLabel}
                </span>
                {model.isFree ? (
                  <span className="rounded-md bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]">
                    FREE
                  </span>
                ) : (
                  <span className="rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warning)]">
                    {formatCostPer1M(model.promptCostPer1M)}
                  </span>
                )}
              </div>
              <h3 className="mt-1.5 truncate text-sm font-semibold text-[var(--text-primary)]">
                {model.name}
              </h3>
              <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                {model.id}
              </p>
            </div>

            <div className="shrink-0">
              {health?.state === "healthy" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]">
                  <CheckCircle2 className="h-3 w-3" />
                  {health.latencyMs ? `${health.latencyMs}ms` : "Working"}
                </span>
              ) : health?.state === "testing" ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--secondary-soft)] px-2 py-0.5 text-[10px] text-[var(--secondary)]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Testing
                </span>
              ) : health?.state === "rate_limited" ? (
                <span
                  title={health.errorMessage}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--warning-soft)] px-2 py-0.5 text-[10px] text-[var(--warning)]"
                >
                  <AlertTriangle className="h-3 w-3" />
                  429 Limit
                </span>
              ) : health?.state === "error" ? (
                <span
                  title={health.errorMessage}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] text-[var(--danger)]"
                >
                  <XCircle className="h-3 w-3" />
                  Failed
                </span>
              ) : (
                <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] text-[var(--text-muted)]">
                  Untested
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
            {model.capabilities.text && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5">
                <MessageSquare className="h-2.5 w-2.5 text-[var(--success)]" />
                Chat
              </span>
            )}
            {model.capabilities.vision && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5">
                <Eye className="h-2.5 w-2.5 text-[var(--secondary)]" />
                Vision
              </span>
            )}
            {model.capabilities.audioInput && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5">
                <AudioLines className="h-2.5 w-2.5 text-[var(--accent)]" />
                Voice/Audio
              </span>
            )}
            {model.capabilities.imageGen && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5">
                <ImageIcon className="h-2.5 w-2.5 text-[var(--accent)]" />
                Image Gen
              </span>
            )}
            {model.capabilities.reasoning && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5">
                <Brain className="h-2.5 w-2.5 text-[var(--warning)]" />
                Reasoning
              </span>
            )}
            {model.capabilities.tools && (
              <span className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-2 py-0.5">
                <Wrench className="h-2.5 w-2.5" />
                Tools
              </span>
            )}
            {model.contextLength > 0 && (
              <span className="ml-auto font-mono text-[var(--text-muted)]">
                {Math.round(model.contextLength / 1000)}k
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
          {model.capabilities.text && (
            <button
              type="button"
              onClick={() => onSelectForChat(model)}
              className="inline-flex h-8 flex-1 items-center justify-center rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
            >
              Use in Chat
            </button>
          )}
          {model.capabilities.imageGen && (
            <button
              type="button"
              onClick={() => onSelectForImage(model)}
              className="inline-flex h-8 flex-1 items-center justify-center rounded-xl bg-[var(--secondary)] px-3 text-xs font-semibold text-white transition hover:opacity-90"
            >
              Image Studio
            </button>
          )}
          {hasKeyForModel && model.capabilities.text && (
            <button
              type="button"
              onClick={() => onTestSingleModel(model)}
              className="inline-flex h-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)]"
            >
              Test
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-app)] p-5 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Header + Free vs Paid Segmented Switch */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
              <button
                type="button"
                onClick={() => onChangeMode("free")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition ${
                  mode === "free"
                    ? "bg-[var(--success-soft)] text-[var(--success)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Free Models ({freeCount})
              </button>
              <button
                type="button"
                onClick={() => onChangeMode("paid")}
                className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition ${
                  mode === "paid"
                    ? "bg-[var(--warning-soft)] text-[var(--warning)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <DollarSign className="h-3.5 w-3.5" />
                Paid Models ({paidCount})
              </button>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {mode === "free"
                ? "Zero-cost models fetched across your connected APIs. Test live availability below."
                : "Commercial and pay-per-token models fetched across your connected APIs."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onRefreshModels}
              disabled={isLoadingModels}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isLoadingModels ? "animate-spin" : ""}`}
              />
              Refresh Catalog
            </button>

            {mode === "free" && (
              <>
                {isTestingBatch ? (
                  <button
                    type="button"
                    onClick={onStopTesting}
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-4 text-xs font-semibold text-[var(--warning)]"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop Testing ({testProgress.done}/{testProgress.total})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onTestFreeModels}
                    disabled={!hasAnyConnectedKey}
                    className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Activity className="h-3.5 w-3.5" />
                    Test Working Free Models
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {!hasAnyConnectedKey ? (
          <div className="rounded-3xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)] p-10 text-center">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              No API Key Connected
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-[var(--text-secondary)]">
              Models stay hidden until you integrate an API key. Connect OpenRouter, Google Gemini, Groq, Hugging Face, OpenAI, or a custom endpoint in Keys to fetch your Free &amp; Paid models.
            </p>
            <button
              type="button"
              onClick={onGoToProviders}
              className="mt-5 inline-flex h-9 items-center rounded-xl bg-[var(--accent)] px-5 text-xs font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              Connect API Key
            </button>
          </div>
        ) : (
          <>
            {mode === "paid" && freeOnly && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--warning)]/30 bg-[var(--warning-soft)] p-4">
                <p className="text-xs text-[var(--warning)]">
                  <strong>Free Guard</strong> is ON. Selecting any Paid model will unlock Paid access, or unlock it now.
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
            )}

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
              <div className="relative min-w-[220px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search models by name, ID, or provider..."
                  className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] pl-9 pr-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <CustomSelect
                value={providerFilter}
                onChange={setProviderFilter}
                ariaLabel="Filter by provider"
                className="w-44 shrink-0"
                buttonClassName="h-9 bg-[var(--bg-app)] px-3 text-xs font-medium"
                options={[
                  { value: "all", label: "All Providers" },
                  ...providersAvailable.map(([id, label]) => ({
                    value: id,
                    label,
                  })),
                ]}
              />

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "text", label: "Chat" },
                    { id: "vision", label: "Vision" },
                    { id: "audioInput", label: "Voice/Audio" },
                    { id: "imageGen", label: "Image Gen" },
                    { id: "reasoning", label: "Reasoning" },
                    { id: "tools", label: "Tools" },
                  ] as Array<{ id: DirectoryCapFilter; label: string }>
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setCapFilter(chip.id)}
                    className={`inline-flex h-9 items-center rounded-xl px-3 text-xs font-medium transition ${
                      capFilter === chip.id
                        ? "bg-[var(--accent-soft)] text-[var(--accent)] ring-1 ring-[var(--accent)]/40"
                        : "bg-[var(--bg-app)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Section 1: Working & Tested Models */}
            {workingModels.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--success)]">
                  <CheckCircle2 className="h-4 w-4" />
                  Working Right Now ({workingModels.length})
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {workingModels.map(renderModelCard)}
                </div>
              </div>
            )}

            {/* Section 2: All Remaining Models */}
            <div className="space-y-3">
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                {workingModels.length > 0
                  ? `Other ${mode === "free" ? "Free" : "Paid"} Models (${otherModels.length})`
                  : `${mode === "free" ? "All Free" : "All Paid"} Models (${otherModels.length})`}
              </div>
              {otherModels.length === 0 && workingModels.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] p-10 text-center text-sm text-[var(--text-muted)]">
                  No {mode} models match your filters.
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {otherModels.map(renderModelCard)}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
