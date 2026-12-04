"use client";

import React, { useState } from "react";
import {
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { maskApiKey } from "@/lib/openrouter-helpers";
import { PROVIDER_LIST, PROVIDER_PRESETS } from "@/lib/providers";
import type {
  ApiKeySlot,
  BillingTierPreference,
  KeyStatusData,
  ProviderKind,
} from "@/types/openrouter";

interface ProvidersViewProps {
  apiKeys: ApiKeySlot[];
  envProviders: Partial<Record<ProviderKind, boolean>>;
  keyStatuses: Record<string, KeyStatusData>;
  keyErrors: Record<string, string>;
  checkingKeyId: string | null;
  modelCountsBySlot: Record<string, { free: number; paid: number }>;
  onAddKey: (slot: Omit<ApiKeySlot, "id" | "addedAt">) => void;
  onRemoveKey: (id: string) => void;
  onVerifyKey: (slot: ApiKeySlot) => void;
  onUpdateBillingMode: (id: string, mode: BillingTierPreference) => void;
  onGoToFreeModels: () => void;
}

export function ProvidersView({
  apiKeys,
  envProviders,
  keyStatuses,
  keyErrors,
  checkingKeyId,
  modelCountsBySlot,
  onAddKey,
  onRemoveKey,
  onVerifyKey,
  onUpdateBillingMode,
  onGoToFreeModels,
}: ProvidersViewProps) {
  const [selectedProvider, setSelectedProvider] =
    useState<ProviderKind>("openrouter");
  const preset = PROVIDER_PRESETS[selectedProvider];

  const [label, setLabel] = useState(preset.name);
  const [baseUrl, setBaseUrl] = useState(preset.baseUrl);
  const [rawKey, setRawKey] = useState("");
  const [billingMode, setBillingMode] = useState<BillingTierPreference>(
    preset.defaultBilling,
  );
  const [showKey, setShowKey] = useState(false);

  const handleSelectPreset = (kind: ProviderKind) => {
    const p = PROVIDER_PRESETS[kind];
    setSelectedProvider(kind);
    setLabel(p.name);
    setBaseUrl(p.baseUrl);
    setBillingMode(p.defaultBilling);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedKey = rawKey.trim();
    if (!trimmedKey) return;

    onAddKey({
      label: label.trim() || preset.name,
      provider: selectedProvider,
      baseUrl: baseUrl.trim() || preset.baseUrl,
      key: trimmedKey,
      billingMode,
    });
    setRawKey("");
  };

  const activeEnvCount = Object.values(envProviders).filter(Boolean).length;

  return (
    <div className="h-full overflow-y-auto bg-[var(--bg-app)] p-5 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              Providers &amp; API Keys
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Add keys directly in the browser or configure them securely in{" "}
              <code className="font-mono text-[var(--accent)]">.env.local</code>{" "}
              before publishing.
            </p>
          </div>
          {(apiKeys.length > 0 || activeEnvCount > 0) && (
            <button
              type="button"
              onClick={onGoToFreeModels}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              View Fetched Models
            </button>
          )}
        </div>

        {/* 2-Column Provider Selector + Configuration */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Provider List */}
          <div className="space-y-2 lg:col-span-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Select Provider
            </div>
            <div className="space-y-1.5">
              {PROVIDER_LIST.map((p) => {
                const active = selectedProvider === p.id;
                const hasEnv = Boolean(envProviders[p.id]);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectPreset(p.id)}
                    className={`flex w-full items-center justify-between rounded-2xl border p-3.5 text-left transition ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[var(--text-primary)]">
                          {p.name}
                        </span>
                        {hasEnv && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--success-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--success)]">
                            <Server className="h-2.5 w-2.5" />
                            .env
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                        {p.description}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p.defaultBilling === "free"
                          ? "bg-[var(--success-soft)] text-[var(--success)]"
                          : p.defaultBilling === "auto"
                            ? "bg-[var(--secondary-soft)] text-[var(--secondary)]"
                            : "bg-[var(--warning-soft)] text-[var(--warning)]"
                      }`}
                    >
                      {p.defaultBilling === "free"
                        ? "Free Tier"
                        : p.defaultBilling === "auto"
                          ? "Free + Paid"
                          : "Paid"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Key Form + Connected Keys */}
          <div className="space-y-5 lg:col-span-8">
            <form
              onSubmit={handleSubmit}
              className="space-y-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  Connect {preset.name}
                </div>
                <a
                  href={preset.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                >
                  Get {preset.name} Key
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Display Name
                  </label>
                  <input
                    type="text"
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder={`My ${preset.name} Key`}
                    className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    API Key
                  </label>
                  <div className="relative">
                    <input
                      type={showKey ? "text" : "password"}
                      value={rawKey}
                      onChange={(e) => setRawKey(e.target.value)}
                      placeholder={preset.keyPlaceholder}
                      className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] pl-3 pr-10 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((v) => !v)}
                      className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
                      aria-label="Toggle key visibility"
                    >
                      {showKey ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Base URL (OpenAI-compatible)
                  </label>
                  <input
                    type="url"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                    Model Classification
                  </label>
                  <CustomSelect
                    value={billingMode}
                    onChange={(val) =>
                      setBillingMode(val as BillingTierPreference)
                    }
                    ariaLabel="Model Classification"
                    buttonClassName="h-10 bg-[var(--bg-app)] px-3 text-xs"
                    options={[
                      { value: "auto", label: "Auto-Detect Free & Paid" },
                      { value: "free", label: "Treat as Free Tier Key" },
                      { value: "paid", label: "Treat as Paid Key" },
                    ]}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!rawKey.trim()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                  Save Key &amp; Fetch Models
                </button>
              </div>
            </form>

            {/* Connected Keys List */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Connected Browser Keys ({apiKeys.length})
              </div>

              {apiKeys.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 p-6 text-center">
                  <KeyRound className="mx-auto mb-2 h-5 w-5 text-[var(--text-muted)]" />
                  <p className="text-xs text-[var(--text-secondary)]">
                    No browser keys added yet
                    {activeEnvCount > 0
                      ? ` (${activeEnvCount} server .env key active)`
                      : "."}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {apiKeys.map((slot) => {
                    const status = keyStatuses[slot.id];
                    const err = keyErrors[slot.id];
                    const counts = modelCountsBySlot[slot.id];
                    const isChecking = checkingKeyId === slot.id;
                    const pName =
                      PROVIDER_PRESETS[slot.provider]?.name ?? slot.provider;

                    return (
                      <div
                        key={slot.id}
                        className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 sm:flex-row sm:items-center"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]">
                              {pName}
                            </span>
                            <span className="text-sm font-semibold text-[var(--text-primary)]">
                              {slot.label}
                            </span>
                            <span className="font-mono text-xs text-[var(--text-muted)]">
                              {maskApiKey(slot.key)}
                            </span>
                            {!err && status && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--success-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--success)]">
                                <ShieldCheck className="h-3 w-3" />
                                Active
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
                            {counts && (
                              <span className="font-medium text-[var(--success)]">
                                {counts.free} Free · {counts.paid} Paid fetched
                              </span>
                            )}
                            {status?.note && <span>{status.note}</span>}
                            {status?.limit_remaining !== undefined &&
                              status.limit_remaining !== null && (
                                <span className="text-[var(--warning)]">
                                  Remaining: ${status.limit_remaining.toFixed(4)}
                                </span>
                              )}
                          </div>

                          {err && (
                            <div className="text-xs text-[var(--danger)]">
                              {err}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {slot.provider !== "openrouter" && (
                            <CustomSelect
                              value={slot.billingMode}
                              onChange={(val) =>
                                onUpdateBillingMode(
                                  slot.id,
                                  val as BillingTierPreference,
                                )
                              }
                              ariaLabel="Free vs Paid classification"
                              className="w-28"
                              buttonClassName="h-8 bg-[var(--bg-app)] px-2.5 text-xs"
                              options={[
                                { value: "auto", label: "Auto" },
                                { value: "free", label: "Free Tier" },
                                { value: "paid", label: "Paid" },
                              ]}
                            />
                          )}

                          <button
                            type="button"
                            onClick={() => onVerifyKey(slot)}
                            disabled={isChecking}
                            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                          >
                            {isChecking ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            Verify
                          </button>

                          <button
                            type="button"
                            onClick={() => onRemoveKey(slot.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:border-[var(--danger)]/40 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            title="Remove key"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
