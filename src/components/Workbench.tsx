"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { ChatStudio } from "@/components/ChatStudio";
import { FailoverLogView } from "@/components/FailoverLogView";
import { ImageStudio } from "@/components/ImageStudio";
import { ModelsDirectoryView } from "@/components/ModelsDirectoryView";
import { ProvidersView } from "@/components/ProvidersView";
import { ZekoLogo } from "@/components/ZekoLogo";
import {
  buildOpenRouterMessages,
  getCandidateModels,
  readSseChatStream,
} from "@/lib/failover-engine";
import { PROVIDER_PRESETS } from "@/lib/providers";
import type {
  ApiKeySlot,
  BillingTierPreference,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  FailoverEvent,
  GeneratedImageRecord,
  KeyStatusData,
  ModelHealth,
  NormalizedModel,
  ProviderKind,
} from "@/types/openrouter";

type StudioTab = "workspace" | "models" | "images" | "keys" | "activity";

const STORAGE_KEYS = {
  apiKeys: "zeko_api_keys_v2",
  legacyOrKeys: "or_studio_keys_v1",
  freeOnly: "zeko_free_only_v2",
  autoFailover: "zeko_autofailover_v2",
  theme: "zeko_theme_v2",
  selectedModelUid: "zeko_selected_model_uid_v2",
  selectedImageUid: "zeko_selected_image_uid_v2",
  healthMap: "zeko_health_map_v2",
  sessions: "zeko_sessions_v2",
  systemPrompt: "zeko_system_prompt_v2",
  gallery: "zeko_gallery_v2",
};

const INITIAL_SESSION: ChatSession = {
  id: "chat-initial",
  title: "New Thread",
  messages: [],
  createdAt: 0,
  updatedAt: 0,
};

function createEmptySession(): ChatSession {
  const now = Date.now();
  return {
    id: `chat-${now}-${Math.random().toString(36).slice(2, 6)}`,
    title: "New Thread",
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function Workbench() {
  const [authLoading, setAuthLoading] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(true);
  const [authPassword, setAuthPassword] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);
  const [envProviders, setEnvProviders] = useState<
    Partial<Record<ProviderKind, boolean>>
  >({});

  const [theme, setTheme] = useState<"light" | "dark">("light");

  const [apiKeys, setApiKeys] = useState<ApiKeySlot[]>([]);
  const [keyStatuses, setKeyStatuses] = useState<Record<string, KeyStatusData>>(
    {},
  );
  const [keyErrors, setKeyErrors] = useState<Record<string, string>>({});
  const [checkingKeyId, setCheckingKeyId] = useState<string | null>(null);

  const [models, setModels] = useState<NormalizedModel[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);

  const [freeOnly, setFreeOnly] = useState(true);
  const [autoFailover, setAutoFailover] = useState(true);
  const [selectedModelUid, setSelectedModelUid] = useState<string | null>(null);
  const [selectedImageUid, setSelectedImageUid] = useState<string | null>(null);
  const [healthMap, setHealthMap] = useState<Record<string, ModelHealth>>({});

  const [isTestingBatch, setIsTestingBatch] = useState(false);
  const [testProgress, setTestProgress] = useState({ done: 0, total: 0 });
  const stopTestRef = useRef(false);

  const [activeTab, setActiveTab] = useState<StudioTab>("workspace");
  const [modelsSubMode, setModelsSubMode] = useState<"free" | "paid">("free");

  const [sessions, setSessions] = useState<ChatSession[]>([INITIAL_SESSION]);
  const [activeSessionId, setActiveSessionId] = useState<string>(
    INITIAL_SESSION.id,
  );
  const [systemPrompt, setSystemPrompt] = useState(
    "You are Zeko, a concise and helpful AI assistant.",
  );
  const [temperature, setTemperature] = useState(0.7);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [isGenerating, setIsGenerating] = useState(false);
  const chatAbortRef = useRef<AbortController | null>(null);

  const [failoverLogs, setFailoverLogs] = useState<FailoverEvent[]>([]);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const [gallery, setGallery] = useState<GeneratedImageRecord[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Check .env app auth status on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/auth", { cache: "no-store" });
        const data = (await res.json()) as {
          authRequired?: boolean;
          authenticated?: boolean;
          envProviders?: Partial<Record<ProviderKind, boolean>>;
        };
        if (cancelled) return;
        setAuthRequired(Boolean(data.authRequired));
        setAuthenticated(data.authenticated !== false);
        setEnvProviders(data.envProviders ?? {});
      } catch {
        // Fallback open if auth check fails
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Hydrate client localStorage preferences
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
        if (savedTheme === "dark" || savedTheme === "light") {
          setTheme(savedTheme);
          document.documentElement.dataset.theme = savedTheme;
        } else {
          document.documentElement.dataset.theme = "light";
        }

        const savedKeys = localStorage.getItem(STORAGE_KEYS.apiKeys);
        if (savedKeys) {
          const parsed = JSON.parse(savedKeys) as ApiKeySlot[];
          if (Array.isArray(parsed)) setApiKeys(parsed);
        } else {
          const legacy = localStorage.getItem(STORAGE_KEYS.legacyOrKeys);
          if (legacy) {
            const parsedLegacy = JSON.parse(legacy) as Array<{
              id: string;
              label: string;
              key: string;
              addedAt: number;
            }>;
            if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
              setApiKeys(
                parsedLegacy.map((k) => ({
                  id: k.id,
                  label: k.label,
                  key: k.key,
                  addedAt: k.addedAt,
                  provider: "openrouter",
                  baseUrl: PROVIDER_PRESETS.openrouter.baseUrl,
                  billingMode: "auto",
                })),
              );
            }
          }
        }

        const savedFreeOnly = localStorage.getItem(STORAGE_KEYS.freeOnly);
        if (savedFreeOnly !== null) setFreeOnly(savedFreeOnly === "true");

        const savedAutoFailover = localStorage.getItem(
          STORAGE_KEYS.autoFailover,
        );
        if (savedAutoFailover !== null) {
          setAutoFailover(savedAutoFailover === "true");
        }

        const savedModelUid = localStorage.getItem(
          STORAGE_KEYS.selectedModelUid,
        );
        if (savedModelUid) setSelectedModelUid(savedModelUid);

        const savedImgUid = localStorage.getItem(STORAGE_KEYS.selectedImageUid);
        if (savedImgUid) setSelectedImageUid(savedImgUid);

        const savedHealth = localStorage.getItem(STORAGE_KEYS.healthMap);
        if (savedHealth) {
          setHealthMap(JSON.parse(savedHealth) as Record<string, ModelHealth>);
        }

        const savedSys = localStorage.getItem(STORAGE_KEYS.systemPrompt);
        if (savedSys !== null) setSystemPrompt(savedSys);

        const savedSessions = localStorage.getItem(STORAGE_KEYS.sessions);
        if (savedSessions) {
          const parsedSessions = JSON.parse(savedSessions) as ChatSession[];
          if (Array.isArray(parsedSessions) && parsedSessions.length > 0) {
            setSessions(parsedSessions);
            setActiveSessionId(parsedSessions[0].id);
          }
        }

        const savedGallery = localStorage.getItem(STORAGE_KEYS.gallery);
        if (savedGallery) {
          const parsedGallery = JSON.parse(
            savedGallery,
          ) as GeneratedImageRecord[];
          if (Array.isArray(parsedGallery)) setGallery(parsedGallery);
        }
      } catch {
        // Ignore malformed localStorage
      } finally {
        setHydrated(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist client preferences
  useEffect(() => {
    if (!hydrated) return;
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(STORAGE_KEYS.theme, theme);
      localStorage.setItem(STORAGE_KEYS.apiKeys, JSON.stringify(apiKeys));
      localStorage.setItem(STORAGE_KEYS.freeOnly, String(freeOnly));
      localStorage.setItem(STORAGE_KEYS.autoFailover, String(autoFailover));
      if (selectedModelUid) {
        localStorage.setItem(STORAGE_KEYS.selectedModelUid, selectedModelUid);
      }
      if (selectedImageUid) {
        localStorage.setItem(STORAGE_KEYS.selectedImageUid, selectedImageUid);
      }
      localStorage.setItem(STORAGE_KEYS.healthMap, JSON.stringify(healthMap));
      localStorage.setItem(STORAGE_KEYS.systemPrompt, systemPrompt);
      localStorage.setItem(
        STORAGE_KEYS.sessions,
        JSON.stringify(sessions.slice(0, 15)),
      );
      localStorage.setItem(
        STORAGE_KEYS.gallery,
        JSON.stringify(gallery.slice(0, 12)),
      );
    } catch {
      // Ignore quota exceeded
    }
  }, [
    hydrated,
    theme,
    apiKeys,
    freeOnly,
    autoFailover,
    selectedModelUid,
    selectedImageUid,
    healthMap,
    systemPrompt,
    sessions,
    gallery,
  ]);

  const showToast = useCallback((message: string) => {
    setToastNotice(message);
    setTimeout(() => {
      setToastNotice((cur) => (cur === message ? null : cur));
    }, 5000);
  }, []);

  // Effective keys combine browser keys + any configured server .env keys
  const effectiveApiKeys = useMemo<ApiKeySlot[]>(() => {
    const merged = [...apiKeys];
    for (const [providerKey, enabled] of Object.entries(envProviders)) {
      const provider = providerKey as ProviderKind;
      if (enabled && !merged.some((k) => k.provider === provider)) {
        const preset = PROVIDER_PRESETS[provider];
        merged.push({
          id: `env-${provider}`,
          label: `${preset.name} (.env)`,
          provider,
          baseUrl: preset.baseUrl,
          key: "__ENV__",
          billingMode: preset.defaultBilling,
          addedAt: 0,
        });
      }
    }
    return merged;
  }, [apiKeys, envProviders]);

  const verifySingleKey = useCallback(async (slot: ApiKeySlot) => {
    setCheckingKeyId(slot.id);
    try {
      const res = await fetch("/api/providers/verify-key", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-provider-key": slot.key,
        },
        body: JSON.stringify({
          provider: slot.provider,
          baseUrl: slot.baseUrl,
        }),
      });
      const data = (await res.json()) as {
        data?: KeyStatusData;
        error?: string;
      };
      if (!res.ok) {
        setKeyErrors((prev) => ({
          ...prev,
          [slot.id]: data.error || "Verification failed",
        }));
      } else {
        setKeyErrors((prev) => {
          const copy = { ...prev };
          delete copy[slot.id];
          return copy;
        });
        if (data.data) {
          const verifiedData = data.data;
          setKeyStatuses((prev) => ({ ...prev, [slot.id]: verifiedData }));
        }
      }
    } catch (err) {
      setKeyErrors((prev) => ({
        ...prev,
        [slot.id]: err instanceof Error ? err.message : "Network error",
      }));
    } finally {
      setCheckingKeyId(null);
    }
  }, []);

  const fetchAllProviderModels = useCallback(async (keys: ApiKeySlot[]) => {
    setIsLoadingModels(true);
    setModelsError(null);

    try {
      const requests: Array<{
        provider: ApiKeySlot["provider"];
        baseUrl: string;
        key?: string;
        keySlotId?: string;
        billingMode: BillingTierPreference;
      }> = [];

      for (const slot of keys) {
        requests.push({
          provider: slot.provider,
          baseUrl: slot.baseUrl,
          key: slot.key,
          keySlotId: slot.id,
          billingMode: slot.billingMode,
        });
      }

      if (!keys.some((k) => k.provider === "openrouter")) {
        requests.push({
          provider: "openrouter",
          baseUrl: PROVIDER_PRESETS.openrouter.baseUrl,
          billingMode: "auto",
        });
      }

      const results = await Promise.allSettled(
        requests.map(async (req) => {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
          };
          if (req.key) headers["x-provider-key"] = req.key;
          const res = await fetch("/api/providers/models", {
            method: "POST",
            headers,
            body: JSON.stringify({
              provider: req.provider,
              baseUrl: req.baseUrl,
              keySlotId: req.keySlotId,
              billingMode: req.billingMode,
            }),
          });
          const data = (await res.json()) as {
            models?: NormalizedModel[];
            error?: string;
          };
          if (!res.ok || !data.models) {
            throw new Error(
              data.error || `Failed to load ${req.provider} models`,
            );
          }
          return data.models;
        }),
      );

      const combined: NormalizedModel[] = [];
      const seenUids = new Set<string>();
      const errors: string[] = [];

      for (const res of results) {
        if (res.status === "fulfilled") {
          for (const model of res.value) {
            if (!seenUids.has(model.uid)) {
              seenUids.add(model.uid);
              combined.push(model);
            }
          }
        } else {
          errors.push(
            res.reason instanceof Error
              ? res.reason.message
              : "Provider fetch error",
          );
        }
      }

      setModels(combined);
      if (combined.length === 0 && errors.length > 0) {
        setModelsError(errors[0]);
      }

      setSelectedModelUid((prev) => {
        if (
          prev &&
          combined.some((m) => m.uid === prev && m.capabilities.text)
        ) {
          return prev;
        }
        const preferred =
          combined.find(
            (m) =>
              m.isFree &&
              m.capabilities.text &&
              !m.capabilities.imageGen &&
              m.contextLength > 0,
          ) ?? combined.find((m) => m.isFree && m.capabilities.text);
        return preferred?.uid ?? combined[0]?.uid ?? null;
      });
    } catch (err) {
      setModelsError(
        err instanceof Error ? err.message : "Failed to load models",
      );
    } finally {
      setIsLoadingModels(false);
    }
  }, []);

  useEffect(() => {
    if (!hydrated || authLoading || !authenticated) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      void fetchAllProviderModels(effectiveApiKeys);
      for (const slot of apiKeys) {
        void verifySingleKey(slot);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    authLoading,
    authenticated,
    effectiveApiKeys,
    apiKeys,
    fetchAllProviderModels,
    verifySingleKey,
  ]);

  const connectedProviders = useMemo(
    () => new Set(effectiveApiKeys.map((k) => k.provider)),
    [effectiveApiKeys],
  );

  const keyForModel = useCallback(
    (model: NormalizedModel): ApiKeySlot | undefined => {
      if (model.keySlotId) {
        const exact = effectiveApiKeys.find((k) => k.id === model.keySlotId);
        if (exact) return exact;
      }
      return effectiveApiKeys.find((k) => k.provider === model.provider);
    },
    [effectiveApiKeys],
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: authPassword }),
      });
      const data = (await res.json()) as {
        authenticated?: boolean;
        envProviders?: Partial<Record<ProviderKind, boolean>>;
        error?: string;
      };
      if (!res.ok) {
        setAuthError(data.error || "Incorrect password");
        return;
      }
      setAuthenticated(true);
      setEnvProviders(data.envProviders ?? {});
      setAuthPassword("");
    } catch {
      setAuthError("Failed to verify password");
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth", { method: "DELETE" });
    setAuthenticated(false);
  };

  const handleAddKey = (input: Omit<ApiKeySlot, "id" | "addedAt">) => {
    const slot: ApiKeySlot = {
      ...input,
      id: `key-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      addedAt: Date.now(),
    };
    setApiKeys((prev) => [slot, ...prev]);
    showToast(`Connected ${input.label} — fetching Free & Paid models...`);
  };

  const handleRemoveKey = (id: string) => {
    setApiKeys((prev) => prev.filter((k) => k.id !== id));
  };

  const handleUpdateBillingMode = (id: string, mode: BillingTierPreference) => {
    setApiKeys((prev) =>
      prev.map((k) => (k.id === id ? { ...k, billingMode: mode } : k)),
    );
  };

  const handleToggleFreeOnly = (nextFreeOnly: boolean) => {
    setFreeOnly(nextFreeOnly);
    if (nextFreeOnly && selectedModelUid) {
      const current = models.find((m) => m.uid === selectedModelUid);
      if (current && !current.isFree) {
        const fallback =
          models.find(
            (m) =>
              m.isFree &&
              m.capabilities.text &&
              connectedProviders.has(m.provider) &&
              healthMap[m.uid]?.state === "healthy",
          ) ??
          models.find(
            (m) =>
              m.isFree &&
              m.capabilities.text &&
              connectedProviders.has(m.provider),
          ) ??
          models.find((m) => m.isFree && m.capabilities.text);
        if (fallback) {
          setSelectedModelUid(fallback.uid);
          showToast(`Free Guard ON — switched to ${fallback.name}`);
        }
      }
    }
  };

  const testSingleModel = useCallback(
    async (model: NormalizedModel): Promise<ModelHealth> => {
      const slot = keyForModel(model);
      if (!slot) {
        return { state: "error", errorMessage: "No connected key for provider" };
      }

      setHealthMap((prev) => ({
        ...prev,
        [model.uid]: { ...prev[model.uid], state: "testing" },
      }));

      try {
        const res = await fetch("/api/providers/test-model", {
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

        const nextHealth: ModelHealth = data.ok
          ? {
              state: "healthy",
              latencyMs: data.latencyMs,
              lastChecked: Date.now(),
              statusCode: data.status,
            }
          : {
              state:
                data.errorType === "rate_limit" ? "rate_limited" : "error",
              latencyMs: data.latencyMs,
              lastChecked: Date.now(),
              errorMessage: data.error,
              statusCode: data.status,
            };

        setHealthMap((prev) => ({ ...prev, [model.uid]: nextHealth }));
        return nextHealth;
      } catch (err) {
        const fail: ModelHealth = {
          state: "error",
          lastChecked: Date.now(),
          errorMessage: err instanceof Error ? err.message : "Test failed",
        };
        setHealthMap((prev) => ({ ...prev, [model.uid]: fail }));
        return fail;
      }
    },
    [keyForModel],
  );

  const handleTestFreeModels = async () => {
    if (isTestingBatch) return;
    const testableFree = models.filter(
      (m) =>
        m.isFree &&
        m.capabilities.text &&
        !m.capabilities.imageGen &&
        connectedProviders.has(m.provider),
    );
    if (testableFree.length === 0) return;

    stopTestRef.current = false;
    setIsTestingBatch(true);
    setTestProgress({ done: 0, total: testableFree.length });

    let done = 0;
    let fastestUid: string | null = null;
    let fastestMs = Number.MAX_SAFE_INTEGER;
    const queue = [...testableFree];

    const worker = async () => {
      while (queue.length > 0 && !stopTestRef.current) {
        const model = queue.shift();
        if (!model) break;
        const result = await testSingleModel(model);
        if (
          result.state === "healthy" &&
          (result.latencyMs ?? 99999) < fastestMs
        ) {
          fastestMs = result.latencyMs ?? 99999;
          fastestUid = model.uid;
        }
        done += 1;
        setTestProgress({ done, total: testableFree.length });
      }
    };

    await Promise.all([worker(), worker(), worker(), worker()]);
    setIsTestingBatch(false);

    if (fastestUid) {
      setSelectedModelUid((cur) => {
        const h = cur ? healthMap[cur]?.state : undefined;
        if (!cur || h === "error" || h === "rate_limited") return fastestUid;
        return cur;
      });
      showToast("Tested free models — fastest working model ready!");
    }
  };

  const selectedModel = useMemo(
    () => models.find((m) => m.uid === selectedModelUid) ?? null,
    [models, selectedModelUid],
  );

  const quickSwitchModels = useMemo(() => {
    return models
      .filter((m) => {
        if (freeOnly && !m.isFree) return false;
        if (!m.capabilities.text) return false;
        return (
          connectedProviders.size === 0 || connectedProviders.has(m.provider)
        );
      })
      .sort((a, b) => {
        const ha = healthMap[a.uid]?.state === "healthy" ? 0 : 1;
        const hb = healthMap[b.uid]?.state === "healthy" ? 0 : 1;
        if (ha !== hb) return ha - hb;
        if (a.isFree !== b.isFree) return a.isFree ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [models, freeOnly, connectedProviders, healthMap]);

  const counts = useMemo(() => {
    let free = 0;
    let paid = 0;
    let image = 0;
    const bySlot: Record<string, { free: number; paid: number }> = {};

    for (const m of models) {
      if (m.isFree) free += 1;
      else paid += 1;
      if (m.capabilities.imageGen) image += 1;
      if (m.keySlotId) {
        if (!bySlot[m.keySlotId]) bySlot[m.keySlotId] = { free: 0, paid: 0 };
        if (m.isFree) bySlot[m.keySlotId].free += 1;
        else bySlot[m.keySlotId].paid += 1;
      }
    }
    return { free, paid, image, bySlot };
  }, [models]);

  const healthyFreeModels = useMemo(() => {
    return models
      .filter((m) => m.isFree && healthMap[m.uid]?.state === "healthy")
      .sort(
        (a, b) =>
          (healthMap[a.uid]?.latencyMs ?? 99999) -
          (healthMap[b.uid]?.latencyMs ?? 99999),
      );
  }, [models, healthMap]);

  const activeSession = useMemo(() => {
    return (
      sessions.find((s) => s.id === activeSessionId) ??
      sessions[0] ??
      INITIAL_SESSION
    );
  }, [sessions, activeSessionId]);

  const handleNewSession = () => {
    const fresh = createEmptySession();
    setSessions((prev) => [fresh, ...prev]);
    setActiveSessionId(fresh.id);
  };

  const handleDeleteSession = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (next.length === 0) {
        const fresh = createEmptySession();
        setActiveSessionId(fresh.id);
        return [fresh];
      }
      if (activeSessionId === id) {
        setActiveSessionId(next[0].id);
      }
      return next;
    });
  };

  const handleSendMessage = async (
    content: string,
    attachments: ChatAttachment[],
  ) => {
    if (effectiveApiKeys.length === 0 || isGenerating) return;

    const targetSessionId = activeSession.id;
    const userMessage: ChatMessage = {
      id: `msg-${Date.now()}-u`,
      role: "user",
      content,
      attachments: attachments.length > 0 ? attachments : undefined,
      timestamp: Date.now(),
    };

    const assistantId = `msg-${Date.now()}-a`;
    const placeholderAssistant: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      timestamp: Date.now(),
    };

    const updatedHistory = [...activeSession.messages, userMessage];

    setSessions((prev) =>
      prev.map((sess) => {
        if (sess.id !== targetSessionId) return sess;
        const nextTitle =
          sess.messages.length === 0 && content
            ? content.slice(0, 36)
            : sess.title;
        return {
          ...sess,
          title: nextTitle,
          messages: [...sess.messages, userMessage, placeholderAssistant],
          updatedAt: Date.now(),
        };
      }),
    );

    const updateAssistant = (patch: Partial<ChatMessage>) => {
      setSessions((prev) =>
        prev.map((sess) => {
          if (sess.id !== targetSessionId) return sess;
          return {
            ...sess,
            messages: sess.messages.map((m) =>
              m.id === assistantId ? { ...m, ...patch } : m,
            ),
            updatedAt: Date.now(),
          };
        }),
      );
    };

    const hasImageAtt = attachments.some(
      (a) => (a.kind ?? "image") === "image",
    );
    const hasAudioAtt = attachments.some((a) => a.kind === "audio");

    const candidates = getCandidateModels({
      models,
      healthMap,
      preferredModelUid: selectedModelUid,
      freeOnly,
      connectedProviders,
      requireVision: hasImageAtt,
      requireAudio: hasAudioAtt,
    });

    if (candidates.length === 0) {
      updateAssistant({
        content: hasAudioAtt
          ? "No Audio-capable model is available under your current Free/Paid filter & connected providers."
          : hasImageAtt
            ? "No Vision-capable model is available under your current Free/Paid filter & connected providers."
            : "No eligible text model found for your connected providers.",
        isError: true,
      });
      return;
    }

    const maxAttempts = autoFailover ? Math.min(candidates.length, 8) : 1;
    const attemptChain: string[] = [];
    const controller = new AbortController();
    chatAbortRef.current = controller;
    setIsGenerating(true);

    let succeeded = false;
    let lastError = "All attempted models failed";

    for (let i = 0; i < maxAttempts; i++) {
      if (controller.signal.aborted) break;

      const candidate = candidates[i];
      const slot = keyForModel(candidate);
      if (!slot) continue;

      attemptChain.push(`${candidate.providerLabel}:${candidate.id}`);
      if (candidate.uid !== selectedModelUid) {
        setSelectedModelUid(candidate.uid);
      }

      const startTime = Date.now();
      updateAssistant({
        modelUsed: candidate.id,
        providerUsed: candidate.providerLabel,
        failoverChain: [...attemptChain],
      });

      try {
        const apiMessages = buildOpenRouterMessages(
          updatedHistory,
          systemPrompt,
          candidate.capabilities.vision,
          candidate.capabilities.audioInput,
        );

        const bodyPayload: Record<string, unknown> = {
          provider: candidate.provider,
          baseUrl: slot.baseUrl,
          model: candidate.id,
          messages: apiMessages,
          temperature,
          max_tokens: maxTokens,
          stream: true,
        };
        if (
          candidate.provider === "openrouter" &&
          candidate.capabilities.imageGen
        ) {
          bodyPayload.modalities = ["image", "text"];
        }

        const res = await fetch("/api/providers/chat", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-provider-key": slot.key,
          },
          signal: controller.signal,
          body: JSON.stringify(bodyPayload),
        });

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as {
            error?: string;
          };
          const errMsg = errData.error || `HTTP ${res.status}`;
          lastError = `[${candidate.providerLabel}] ${candidate.id}: ${errMsg}`;

          setHealthMap((prev) => ({
            ...prev,
            [candidate.uid]: {
              state: res.status === 429 ? "rate_limited" : "error",
              lastChecked: Date.now(),
              errorMessage: errMsg,
              statusCode: res.status,
            },
          }));

          if (autoFailover && i + 1 < maxAttempts) {
            const nextCandidate = candidates[i + 1];
            setFailoverLogs((prev) => [
              {
                id: `fo-${Date.now()}-${i}`,
                timestamp: Date.now(),
                fromModel: `${candidate.providerLabel}: ${candidate.id}`,
                toModel: `${nextCandidate.providerLabel}: ${nextCandidate.id}`,
                reason: `HTTP ${res.status}: ${errMsg.slice(0, 60)}`,
                statusCode: res.status,
              },
              ...prev.slice(0, 49),
            ]);
            showToast(
              `Auto-switched → ${nextCandidate.providerLabel}: ${nextCandidate.name}`,
            );
            continue;
          }
          break;
        }

        const result = await readSseChatStream(res, {
          onToken: (text) => updateAssistant({ content: text }),
          onReasoning: (reasoning) => updateAssistant({ reasoning }),
          onImage: (img) =>
            setSessions((prev) =>
              prev.map((sess) => {
                if (sess.id !== targetSessionId) return sess;
                return {
                  ...sess,
                  messages: sess.messages.map((m) =>
                    m.id === assistantId
                      ? {
                          ...m,
                          generatedImages: [
                            ...(m.generatedImages ?? []),
                            img,
                          ],
                        }
                      : m,
                  ),
                };
              }),
            ),
        });

        const latencyMs = Date.now() - startTime;
        setHealthMap((prev) => ({
          ...prev,
          [candidate.uid]: {
            state: "healthy",
            latencyMs,
            lastChecked: Date.now(),
            statusCode: 200,
          },
        }));

        updateAssistant({
          content: result.fullText,
          reasoning: result.fullReasoning || undefined,
          generatedImages:
            result.images.length > 0 ? result.images : undefined,
          modelUsed: candidate.id,
          providerUsed: candidate.providerLabel,
          latencyMs,
          failoverChain: [...attemptChain],
          isError: false,
        });

        succeeded = true;
        break;
      } catch (err) {
        if (controller.signal.aborted) {
          lastError = "Generation stopped by user.";
          break;
        }
        const errMsg =
          err instanceof Error ? err.message : "Stream failed unexpectedly";
        lastError = `[${candidate.providerLabel}] ${candidate.id}: ${errMsg}`;

        setHealthMap((prev) => ({
          ...prev,
          [candidate.uid]: {
            state: "error",
            lastChecked: Date.now(),
            errorMessage: errMsg,
          },
        }));

        if (autoFailover && i + 1 < maxAttempts) {
          const nextCandidate = candidates[i + 1];
          setFailoverLogs((prev) => [
            {
              id: `fo-${Date.now()}-${i}`,
              timestamp: Date.now(),
              fromModel: `${candidate.providerLabel}: ${candidate.id}`,
              toModel: `${nextCandidate.providerLabel}: ${nextCandidate.id}`,
              reason: errMsg.slice(0, 60),
            },
            ...prev.slice(0, 49),
          ]);
          showToast(
            `Auto-switched → ${nextCandidate.providerLabel}: ${nextCandidate.name}`,
          );
          continue;
        }
      }
    }

    if (!succeeded && !controller.signal.aborted) {
      updateAssistant({
        content: `All attempted models failed.\n\nLast error: ${lastError}`,
        isError: true,
        failoverChain: attemptChain,
      });
    }

    setIsGenerating(false);
    chatAbortRef.current = null;
  };

  if (authLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-[var(--bg-app)]">
        <ZekoLogo size={40} />
      </div>
    );
  }

  if (authRequired && !authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-app)] p-4">
        <form
          onSubmit={handleLogin}
          className="w-full max-w-sm space-y-5 rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 shadow-lg"
        >
          <div className="flex flex-col items-center text-center">
            <ZekoLogo size={44} showWordmark={false} />
            <h1 className="mt-4 text-xl font-bold text-[var(--text-primary)]">
              Unlock Zeko Studio
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Protected by your server <code className="font-mono">.env</code>{" "}
              access password.
            </p>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-secondary)]">
              Access Password
            </label>
            <input
              type="password"
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              placeholder="Enter password..."
              autoFocus
              className="h-10 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {authError && (
            <div className="rounded-xl bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger)]">
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={!authPassword}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] text-sm font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:opacity-40"
          >
            <Lock className="h-4 w-4" />
            Sign In
          </button>
        </form>
      </div>
    );
  }

  const navTabs: Array<{
    id: StudioTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: "workspace",
      label: "Workspace",
      icon: <MessageSquare className="h-3.5 w-3.5" />,
    },
    {
      id: "models",
      label: "Models",
      icon: <Layers className="h-3.5 w-3.5" />,
      badge: counts.free + counts.paid,
    },
    {
      id: "images",
      label: "Images",
      icon: <ImageIcon className="h-3.5 w-3.5" />,
      badge: counts.image,
    },
    {
      id: "keys",
      label: "Keys",
      icon: <KeyRound className="h-3.5 w-3.5" />,
      badge: effectiveApiKeys.length,
    },
    {
      id: "activity",
      label: "Activity",
      icon: <Activity className="h-3.5 w-3.5" />,
      badge: failoverLogs.length > 0 ? failoverLogs.length : undefined,
    },
  ];

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Editorial Top Command Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-5">
        <ZekoLogo size={30} />

        {/* Centered Pill Navigation */}
        <nav className="flex items-center gap-1 overflow-x-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1">
          {navTabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
                  active
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {tab.icon}
                <span className="hidden md:inline">{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="hidden rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.2 text-[10px] font-semibold text-[var(--text-secondary)] lg:inline">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleToggleFreeOnly(!freeOnly)}
            className={`hidden h-8 items-center rounded-xl border px-2.5 text-xs font-semibold transition sm:inline-flex ${
              freeOnly
                ? "border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]"
                : "border-[var(--warning)]/40 bg-[var(--warning-soft)] text-[var(--warning)]"
            }`}
            title="Lock to Free models or unlock Paid models"
          >
            {freeOnly ? "Free Only" : "Free + Paid"}
          </button>

          <button
            type="button"
            onClick={() => setAutoFailover((v) => !v)}
            className={`hidden h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition lg:inline-flex ${
              autoFailover
                ? "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-muted)]"
            }`}
            title="Automatically rotate to another working model if one fails"
          >
            <RotateCcw className="h-3 w-3" />
            {autoFailover ? "Auto-Switch" : "Manual"}
          </button>

          <button
            type="button"
            onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            title={`Switch to ${theme === "light" ? "Dark" : "Light"} theme`}
            aria-label="Toggle theme"
          >
            {theme === "light" ? (
              <Moon className="h-3.5 w-3.5" />
            ) : (
              <Sun className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("keys")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition ${
              effectiveApiKeys.length > 0
                ? "border-[var(--success)]/40 bg-[var(--success-soft)] text-[var(--success)]"
                : "border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)]"
            }`}
          >
            {effectiveApiKeys.length > 0 ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <KeyRound className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">
              {effectiveApiKeys.length > 0
                ? `${effectiveApiKeys.length} Connected`
                : "Add Key"}
            </span>
          </button>

          {authRequired && (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] transition hover:text-[var(--danger)]"
              title="Lock Zeko"
              aria-label="Sign out"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Toast / Error Banner */}
      {(toastNotice || modelsError) && (
        <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-1.5 text-center text-xs font-medium text-[var(--accent)]">
          {modelsError ? (
            <span className="text-[var(--danger)]">{modelsError}</span>
          ) : (
            toastNotice
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="min-h-0 flex-1 overflow-hidden">
        {activeTab === "workspace" && (
          <ChatStudio
            sessions={sessions}
            activeSession={activeSession}
            selectedModel={selectedModel}
            quickSwitchModels={quickSwitchModels}
            allModels={models}
            apiKeys={effectiveApiKeys}
            healthMap={healthMap}
            freeOnly={freeOnly}
            autoFailover={autoFailover}
            hasApiKey={effectiveApiKeys.length > 0}
            isGenerating={isGenerating}
            systemPrompt={systemPrompt}
            temperature={temperature}
            maxTokens={maxTokens}
            onSystemPromptChange={setSystemPrompt}
            onTemperatureChange={setTemperature}
            onMaxTokensChange={setMaxTokens}
            onSelectSession={setActiveSessionId}
            onNewSession={handleNewSession}
            onDeleteSession={handleDeleteSession}
            onSelectModelUid={setSelectedModelUid}
            onSendMessage={handleSendMessage}
            onStopGeneration={() => {
              chatAbortRef.current?.abort();
              setIsGenerating(false);
            }}
            onGoToProviders={() => setActiveTab("keys")}
            onGoToModels={() => setActiveTab("models")}
            onNotify={showToast}
          />
        )}

        {activeTab === "models" && (
          <ModelsDirectoryView
            mode={modelsSubMode}
            onChangeMode={setModelsSubMode}
            models={models}
            healthMap={healthMap}
            selectedModelUid={selectedModelUid}
            connectedProviders={connectedProviders}
            freeOnly={freeOnly}
            isLoadingModels={isLoadingModels}
            isTestingBatch={isTestingBatch}
            testProgress={testProgress}
            onSelectForChat={(model) => {
              if (!model.isFree && freeOnly) {
                setFreeOnly(false);
              }
              setSelectedModelUid(model.uid);
              setActiveTab("workspace");
              showToast(`Selected ${model.providerLabel}: ${model.name}`);
            }}
            onSelectForImage={(model) => {
              if (!model.isFree && freeOnly) {
                setFreeOnly(false);
              }
              setSelectedImageUid(model.uid);
              setActiveTab("images");
            }}
            onUnlockPaidModels={() => handleToggleFreeOnly(false)}
            onRefreshModels={() => fetchAllProviderModels(effectiveApiKeys)}
            onTestFreeModels={handleTestFreeModels}
            onStopTesting={() => {
              stopTestRef.current = true;
            }}
            onTestSingleModel={(model) => void testSingleModel(model)}
            onGoToProviders={() => setActiveTab("keys")}
          />
        )}

        {activeTab === "images" && (
          <ImageStudio
            models={models}
            apiKeys={effectiveApiKeys}
            healthMap={healthMap}
            freeOnly={freeOnly}
            autoFailover={autoFailover}
            preferredImageUid={selectedImageUid}
            gallery={gallery}
            onSelectImageUid={setSelectedImageUid}
            onUpdateHealth={(uid, health) =>
              setHealthMap((prev) => ({ ...prev, [uid]: health }))
            }
            onUnlockPaidModels={() => handleToggleFreeOnly(false)}
            onAddToGallery={(record) =>
              setGallery((prev) => [record, ...prev.slice(0, 11)])
            }
            onDeleteFromGallery={(id) =>
              setGallery((prev) => prev.filter((item) => item.id !== id))
            }
            onFailoverEvent={(ev) => {
              setFailoverLogs((prev) => [ev, ...prev.slice(0, 49)]);
              showToast(`Image Auto-Switched: ${ev.fromModel} → ${ev.toModel}`);
            }}
            onGoToProviders={() => setActiveTab("keys")}
            onNotify={showToast}
          />
        )}

        {activeTab === "keys" && (
          <ProvidersView
            apiKeys={apiKeys}
            envProviders={envProviders}
            keyStatuses={keyStatuses}
            keyErrors={keyErrors}
            checkingKeyId={checkingKeyId}
            modelCountsBySlot={counts.bySlot}
            onAddKey={handleAddKey}
            onRemoveKey={handleRemoveKey}
            onVerifyKey={(slot) => {
              void verifySingleKey(slot);
              void fetchAllProviderModels(effectiveApiKeys);
            }}
            onUpdateBillingMode={handleUpdateBillingMode}
            onGoToFreeModels={() => {
              setModelsSubMode("free");
              setActiveTab("models");
            }}
          />
        )}

        {activeTab === "activity" && (
          <FailoverLogView
            selectedModel={selectedModel}
            healthyFreeModels={healthyFreeModels}
            healthMap={healthMap}
            failoverLogs={failoverLogs}
            onSelectModel={(uid) => {
              setSelectedModelUid(uid);
              setActiveTab("workspace");
            }}
            onClearLogs={() => setFailoverLogs([])}
          />
        )}
      </main>
    </div>
  );
}
