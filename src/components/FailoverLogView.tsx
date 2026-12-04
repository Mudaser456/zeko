"use client";

import React from "react";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Cpu,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { formatCostPer1M } from "@/lib/openrouter-helpers";
import type {
  FailoverEvent,
  ModelHealth,
  NormalizedModel,
} from "@/types/openrouter";

interface FailoverLogViewProps {
  selectedModel: NormalizedModel | null;
  healthyFreeModels: NormalizedModel[];
  healthMap: Record<string, ModelHealth>;
  failoverLogs: FailoverEvent[];
  onSelectModel: (uid: string) => void;
  onClearLogs: () => void;
}

export function FailoverLogView({
  selectedModel,
  healthyFreeModels,
  healthMap,
  failoverLogs,
  onSelectModel,
  onClearLogs,
}: FailoverLogViewProps) {
  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-app)] p-5 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
            <Cpu className="h-4 w-4 text-[var(--accent)]" />
            Active Model Inspector
          </div>
          {selectedModel ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="mb-1 flex items-center gap-2">
                    <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                      {selectedModel.providerLabel}
                    </span>
                    <span className="font-mono text-xs text-[var(--text-muted)]">
                      {selectedModel.id}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    {selectedModel.name}
                  </h3>
                </div>
                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    selectedModel.isFree
                      ? "bg-[var(--success-soft)] text-[var(--success)]"
                      : "bg-[var(--warning-soft)] text-[var(--warning)]"
                  }`}
                >
                  {selectedModel.isFree
                    ? "FREE ($0 / 1M)"
                    : `${formatCostPer1M(selectedModel.promptCostPer1M)} in · ${formatCostPer1M(selectedModel.completionCostPer1M)} out`}
                </span>
              </div>

              {selectedModel.description && (
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  {selectedModel.description}
                </p>
              )}

              <div className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="text-[var(--text-muted)]">Context Window</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                    {selectedModel.contextLength > 0
                      ? `${selectedModel.contextLength.toLocaleString()} tokens`
                      : "Provider Default"}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="text-[var(--text-muted)]">Input Modalities</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                    {selectedModel.inputModalities.join(", ")}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3">
                  <div className="text-[var(--text-muted)]">Output Modalities</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
                    {selectedModel.outputModalities.join(", ")}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Select a model from Models to inspect its capabilities.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Activity className="h-4 w-4 text-[var(--success)]" />
              Healthy Free Fallback Queue ({healthyFreeModels.length})
            </div>
            <span className="text-[11px] text-[var(--text-muted)]">
              Fastest working models across connected APIs
            </span>
          </div>

          {healthyFreeModels.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Go to <strong>Models</strong> and click &quot;Test Working Free Models&quot; to build your verified live fallback queue.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {healthyFreeModels.map((model, index) => (
                <button
                  key={model.uid}
                  type="button"
                  onClick={() => onSelectModel(model.uid)}
                  className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-left transition hover:border-[var(--accent)]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--success-soft)] font-mono text-[10px] font-semibold text-[var(--success)]">
                      {index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                        [{model.providerLabel}] {model.name}
                      </div>
                      <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                        {model.id}
                      </div>
                    </div>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-[var(--success)]">
                    <CheckCircle2 className="h-3 w-3" />
                    {healthMap[model.uid]?.latencyMs ?? 0}ms
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <RotateCcw className="h-4 w-4 text-[var(--warning)]" />
              Auto-Switch Activity Log ({failoverLogs.length})
            </div>
            {failoverLogs.length > 0 && (
              <button
                type="button"
                onClick={onClearLogs}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>

          {failoverLogs.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No automatic switches triggered yet. Whenever a model hits a rate limit or error, Zeko logs the automatic rotation here.
            </p>
          ) : (
            <div className="space-y-2">
              {failoverLogs.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[var(--danger)]">
                      {ev.fromModel}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span className="font-mono text-[var(--success)]">
                      {ev.toModel}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span className="rounded bg-[var(--warning-soft)] px-1.5 py-0.5 text-[var(--warning)]">
                      {ev.reason}
                    </span>
                    <span>
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
