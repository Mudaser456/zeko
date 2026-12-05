"use client";

import React, { useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUp,
  AudioLines,
  Brain,
  Check,
  Copy,
  Download,
  Eye,
  ImagePlus,
  KeyRound,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Settings2,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import { VoiceInputControl } from "@/components/VoiceInputControl";
import { ZekoLogo } from "@/components/ZekoLogo";
import type {
  ApiKeySlot,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  ModelHealth,
  NormalizedModel,
} from "@/types/openrouter";

interface ChatStudioProps {
  sessions: ChatSession[];
  activeSession: ChatSession;
  selectedModel: NormalizedModel | null;
  quickSwitchModels: NormalizedModel[];
  allModels: NormalizedModel[];
  apiKeys: ApiKeySlot[];
  healthMap: Record<string, ModelHealth>;
  freeOnly: boolean;
  autoFailover: boolean;
  hasApiKey: boolean;
  isGenerating: boolean;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  onSystemPromptChange: (val: string) => void;
  onTemperatureChange: (val: number) => void;
  onMaxTokensChange: (val: number) => void;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onSelectModelUid: (uid: string) => void;
  onSendMessage: (content: string, attachments: ChatAttachment[]) => void;
  onStopGeneration: () => void;
  onGoToProviders: () => void;
  onGoToModels: () => void;
  onNotify: (msg: string) => void;
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const codeText = String(children ?? "").replace(/\n$/, "");
  const isBlock = Boolean(
    className?.includes("language-") || codeText.includes("\n"),
  );

  if (!isBlock) {
    return (
      <code className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 font-mono text-xs text-[var(--accent)]">
        {children}
      </code>
    );
  }

  const handleCopy = async () => {
    await navigator.clipboard.writeText(codeText);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--code-bg)] text-[var(--code-fg)]">
      <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-1.5 text-[11px] text-stone-400">
        <span className="font-mono">
          {className?.replace("language-", "") || "code"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-stone-300 transition hover:bg-white/10"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              Copy
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed">
        <code>{codeText}</code>
      </pre>
    </div>
  );
}

export function ChatStudio({
  sessions,
  activeSession,
  selectedModel,
  quickSwitchModels,
  allModels,
  apiKeys,
  healthMap,
  freeOnly,
  autoFailover,
  hasApiKey,
  isGenerating,
  systemPrompt,
  temperature,
  maxTokens,
  onSystemPromptChange,
  onTemperatureChange,
  onMaxTokensChange,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onSelectModelUid,
  onSendMessage,
  onStopGeneration,
  onGoToProviders,
  onGoToModels,
  onNotify,
}: ChatStudioProps) {
  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const [voiceStopSignal, setVoiceStopSignal] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const supportsVision = Boolean(
    selectedModel?.capabilities.vision || autoFailover,
  );
  const supportsAudio = Boolean(
    selectedModel?.capabilities.audioInput ||
      quickSwitchModels.some((m) => m.capabilities.audioInput),
  );
  const selectedHealth = selectedModel
    ? healthMap[selectedModel.uid]
    : undefined;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    Array.from(files).forEach((file) => {
      const isImage = file.type.startsWith("image/");
      const isAudio = file.type.startsWith("audio/");
      if (!isImage && !isAudio) return;

      const reader = new FileReader();
      reader.onload = () => {
        const result = reader.result;
        if (typeof result === "string") {
          setAttachments((prev) => [
            ...prev,
            {
              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              kind: isAudio ? "audio" : "image",
              name: file.name,
              mimeType: file.type,
              dataUrl: result,
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const handleSpeak = (msg: ChatMessage) => {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    if (speakingMsgId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(msg.content);
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if ((!input.trim() && attachments.length === 0) || isGenerating) return;
    setVoiceStopSignal((n) => n + 1);
    onSendMessage(input.trim(), attachments);
    setInput("");
    setAttachments([]);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="flex h-full overflow-hidden bg-[var(--bg-app)]">
      {/* Collapsible Thread Drawer */}
      {historyOpen && (
        <aside className="hidden w-64 shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-3 md:flex">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] px-3 text-xs font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Thread
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(false)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-subtle)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)]"
              title="Collapse threads"
              aria-label="Collapse threads"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          <div className="mb-1.5 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Recent Conversations
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
            {sessions.map((sess) => {
              const active = sess.id === activeSession.id;
              return (
                <div
                  key={sess.id}
                  className={`group flex items-center justify-between rounded-xl px-2.5 py-2 text-xs transition ${
                    active
                      ? "bg-[var(--accent-soft)] font-medium text-[var(--accent)]"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSession(sess.id)}
                    className="min-w-0 flex-1 truncate text-left"
                  >
                    {sess.title || "New Thread"}
                  </button>
                  {sessions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteSession(sess.id)}
                      className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition hover:text-[var(--danger)] group-hover:opacity-100"
                      aria-label="Delete thread"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Main Centered Conversation Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact Sub-Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/90 px-4 py-2 backdrop-blur-sm">
          <div className="flex items-center gap-2">
            {!historyOpen && (
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                className="hidden h-8 w-8 items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] md:inline-flex"
                title="Show threads"
                aria-label="Show threads"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onNewSession}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] md:hidden"
            >
              <Plus className="h-3.5 w-3.5" />
              New
            </button>
            <span className="truncate text-xs font-medium text-[var(--text-secondary)]">
              {activeSession.title || "New Thread"}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGoToModels}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Model Catalog</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition ${
                showSettings
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              }`}
              title="Prompt & Generation Settings"
            >
              <Settings2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Collapsible System Prompt / Temperature Strip */}
        {showSettings && (
          <div className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
            <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                  System Instructions
                </label>
                <input
                  type="text"
                  value={systemPrompt}
                  onChange={(e) => onSystemPromptChange(e.target.value)}
                  placeholder="You are Zeko, a helpful AI assistant..."
                  className="h-9 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 flex justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                  <span>Temperature</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {temperature}
                  </span>
                </label>
                <input
                  type="range"
                  min="0"
                  max="1.5"
                  step="0.1"
                  value={temperature}
                  onChange={(e) =>
                    onTemperatureChange(parseFloat(e.target.value))
                  }
                  className="mt-2 w-full accent-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1 flex justify-between text-[11px] font-medium text-[var(--text-secondary)]">
                  <span>Max Tokens</span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {maxTokens}
                  </span>
                </label>
                <input
                  type="range"
                  min="256"
                  max="8192"
                  step="256"
                  value={maxTokens}
                  onChange={(e) =>
                    onMaxTokensChange(parseInt(e.target.value, 10))
                  }
                  className="mt-2 w-full accent-[var(--accent)]"
                />
              </div>
            </div>
          </div>
        )}

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto px-4 py-6">
          {!hasApiKey ? (
            <div className="mx-auto mt-6 max-w-xl rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-8 text-center shadow-sm">
              <div className="mb-4 flex justify-center">
                <ZekoLogo size={48} showWordmark={false} />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                Welcome to Zeko
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
                Your multi-provider AI workspace. Connect{" "}
                <strong>OpenRouter</strong>, <strong>Google Gemini</strong>,{" "}
                <strong>Groq</strong>, <strong>Hugging Face</strong>, or any API key—separate Free &amp; Paid lists, speak by voice, generate images, and never hit a dead end with Auto-Switch.
              </p>

              <div className="mt-6 grid gap-2.5 text-left text-xs sm:grid-cols-3">
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5">
                  <div className="font-semibold text-[var(--accent)]">
                    1. Plug Any Key
                  </div>
                  <div className="mt-1 text-[var(--text-secondary)]">
                    Enter in UI or `.env` for publishing.
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5">
                  <div className="font-semibold text-[var(--secondary)]">
                    2. Speak or Type
                  </div>
                  <div className="mt-1 text-[var(--text-secondary)]">
                    Live voice dictation &amp; audio-model clips.
                  </div>
                </div>
                <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3.5">
                  <div className="font-semibold text-[var(--success)]">
                    3. Never Stops
                  </div>
                  <div className="mt-1 text-[var(--text-secondary)]">
                    Auto-switches to live working models.
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onGoToProviders}
                className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-semibold text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)]"
              >
                <KeyRound className="h-4 w-4" />
                Connect Provider API Key
              </button>
            </div>
          ) : activeSession.messages.length === 0 ? (
            <div className="mx-auto mt-10 max-w-2xl space-y-6 text-center">
              <div className="flex justify-center">
                <ZekoLogo size={44} showWordmark={false} />
              </div>
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  What are we building today?
                </h2>
                <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
                  {freeOnly
                    ? "Free Guard is ON — only zero-cost models will run."
                    : "Free & Paid models unlocked."}
                  {autoFailover
                    ? " Auto-Switch is protecting your workflow."
                    : ""}
                </p>
              </div>
              <div className="grid gap-2.5 text-left sm:grid-cols-3">
                {[
                  "Draft a clean Next.js API route with rate-limit handling",
                  "Compare Free vs Paid models across OpenRouter and Gemini",
                  "Write a step-by-step launch checklist before publishing",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => onSendMessage(prompt, [])}
                    className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 text-xs leading-relaxed text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--text-primary)]"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6">
              {activeSession.messages.map((msg: ChatMessage) => (
                <div
                  key={msg.id}
                  className={
                    msg.role === "user"
                      ? "flex justify-end"
                      : "flex items-start gap-3"
                  }
                >
                  {msg.role !== "user" && (
                    <div className="mt-0.5 shrink-0">
                      {msg.isError ? (
                        <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)]">
                          <ShieldAlert className="h-4 w-4" />
                        </div>
                      ) : (
                        <ZekoLogo size={30} showWordmark={false} />
                      )}
                    </div>
                  )}

                  <div
                    className={
                      msg.role === "user"
                        ? "max-w-[82%] rounded-2xl bg-[var(--bg-subtle)] px-4 py-3 text-sm text-[var(--text-primary)]"
                        : msg.isError
                          ? "min-w-0 flex-1 rounded-2xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]"
                          : "min-w-0 flex-1 text-sm text-[var(--text-primary)]"
                    }
                  >
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="mb-2.5 flex flex-wrap gap-2">
                        {msg.attachments.map((att) =>
                          att.kind === "audio" ? (
                            <audio
                              key={att.id}
                              controls
                              src={att.dataUrl}
                              className="h-9 max-w-xs"
                            />
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              key={att.id}
                              src={att.dataUrl}
                              alt={att.name}
                              className="h-28 w-28 rounded-xl border border-[var(--border-subtle)] object-cover"
                            />
                          ),
                        )}
                      </div>
                    )}

                    {msg.reasoning && (
                      <details className="mb-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-xs text-[var(--text-secondary)]">
                        <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-[var(--warning)]">
                          <Brain className="h-3.5 w-3.5" />
                          Thinking Process
                        </summary>
                        <div className="mt-2 whitespace-pre-wrap leading-relaxed">
                          {msg.reasoning}
                        </div>
                      </details>
                    )}

                    {msg.role === "user" ? (
                      <div className="whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                      </div>
                    ) : (
                      <div className="max-w-none space-y-2 leading-relaxed">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{
                            code: ({ className, children }) => (
                              <CodeBlock className={className}>
                                {children}
                              </CodeBlock>
                            ),
                          }}
                        >
                          {msg.content || (isGenerating ? "Thinking..." : "")}
                        </ReactMarkdown>
                      </div>
                    )}

                    {msg.generatedImages && msg.generatedImages.length > 0 && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {msg.generatedImages.map((src, idx) => (
                          <div
                            key={`${msg.id}-img-${idx}`}
                            className="group relative overflow-hidden rounded-2xl border border-[var(--border-subtle)]"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={src}
                              alt={`Generated ${idx + 1}`}
                              className="w-full object-cover"
                            />
                            <a
                              href={src}
                              download={`zeko-chat-${Date.now()}.png`}
                              className="absolute bottom-2 right-2 rounded-lg bg-black/75 p-1.5 text-white opacity-0 transition group-hover:opacity-100"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                          </div>
                        ))}
                      </div>
                    )}

                    {msg.role === "assistant" && msg.content && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2 text-[11px] text-[var(--text-muted)]">
                        {msg.providerUsed && (
                          <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 font-semibold text-[var(--text-secondary)]">
                            {msg.providerUsed}
                          </span>
                        )}
                        {msg.modelUsed && (
                          <span className="font-mono text-[10px]">
                            {msg.modelUsed}
                          </span>
                        )}
                        {msg.latencyMs && <span>{msg.latencyMs}ms</span>}
                        {msg.failoverChain && msg.failoverChain.length > 1 && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warning-soft)] px-2 py-0.5 text-[var(--warning)]">
                            <RotateCcw className="h-3 w-3" />
                            Auto-switched ({msg.failoverChain.length - 1})
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleSpeak(msg)}
                          className={`ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-0.5 transition hover:bg-[var(--bg-subtle)] ${
                            speakingMsgId === msg.id
                              ? "text-[var(--accent)]"
                              : "text-[var(--text-secondary)]"
                          }`}
                          title="Listen to response"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                          {speakingMsgId === msg.id ? "Stop" : "Listen"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Elevated Editorial Composer Dock */}
        <div className="px-4 pb-4 pt-2">
          <form
            onSubmit={handleSubmit}
            className="mx-auto max-w-3xl rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 shadow-sm focus-within:border-[var(--accent)]"
          >
            {/* Attachments Preview */}
            {attachments.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative flex items-center gap-2 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-1.5"
                  >
                    {att.kind === "audio" ? (
                      <div className="flex items-center gap-2 px-2 py-1 text-xs text-[var(--secondary)]">
                        <AudioLines className="h-4 w-4" />
                        <span className="max-w-36 truncate">{att.name}</span>
                      </div>
                    ) : (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="h-14 w-14 rounded-lg object-cover"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((a) => a.id !== att.id),
                        )
                      }
                      className="rounded-full bg-[var(--bg-subtle)] p-1 text-[var(--text-secondary)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      aria-label="Remove attachment"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={!hasApiKey}
              placeholder={
                hasApiKey
                  ? "Type or click the mic to speak to Zeko..."
                  : "Connect an API key in Keys to start chatting..."
              }
              className="max-h-44 min-h-[48px] w-full resize-none bg-transparent px-1 py-1 text-sm leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none disabled:cursor-not-allowed"
            />

            {/* Bottom Composer Toolbar */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2">
              <div className="flex items-center gap-2">
                {hasApiKey && quickSwitchModels.length > 0 ? (
                  <>
                    <CustomSelect
                      value={selectedModel?.uid ?? ""}
                      onChange={onSelectModelUid}
                      placeholder="Select model..."
                      ariaLabel="Active model"
                      className="w-56 sm:w-64"
                      buttonClassName="h-8 bg-[var(--bg-app)] px-2.5 text-xs font-medium"
                      menuClassName="bottom-full top-auto mb-1.5 mt-0 w-80"
                      leftAdornment={
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            selectedHealth?.state === "healthy"
                              ? "bg-[var(--success)]"
                              : selectedHealth?.state === "rate_limited"
                                ? "bg-[var(--warning)]"
                                : selectedHealth?.state === "error"
                                  ? "bg-[var(--danger)]"
                                  : "bg-[var(--text-muted)]"
                          }`}
                        />
                      }
                      options={quickSwitchModels.map((m) => {
                        const h = healthMap[m.uid];
                        const mark = h?.state === "healthy" ? "✓ " : "";
                        return {
                          value: m.uid,
                          label: `${mark}[${m.providerLabel}] ${m.name} (${m.isFree ? "FREE" : "PAID"})`,
                        };
                      })}
                    />

                    {selectedModel?.capabilities.vision && (
                      <span className="hidden items-center gap-1 rounded-lg bg-[var(--secondary-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--secondary)] sm:inline-flex">
                        <Eye className="h-3 w-3" />
                        Vision
                      </span>
                    )}
                    {selectedModel?.capabilities.audioInput && (
                      <span className="hidden items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)] sm:inline-flex">
                        <AudioLines className="h-3 w-3" />
                        Audio
                      </span>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToProviders}
                    className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Connect API key to load models
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*,audio/*"
                  multiple
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!supportsVision || !hasApiKey}
                  title="Attach image or audio file"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-secondary)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Attach media"
                >
                  <ImagePlus className="h-4.5 w-4.5" />
                </button>

                <VoiceInputControl
                  disabled={!hasApiKey}
                  supportsAudioModel={supportsAudio}
                  apiKeys={apiKeys}
                  models={allModels}
                  freeOnly={freeOnly}
                  stopSignal={voiceStopSignal}
                  currentText={input}
                  onTextChange={setInput}
                  onAttachAudio={(att) =>
                    setAttachments((prev) => [...prev, att])
                  }
                  onError={onNotify}
                />

                {isGenerating ? (
                  <button
                    type="button"
                    onClick={onStopGeneration}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--danger)] px-3 text-xs font-semibold text-white transition"
                  >
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Stop
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={
                      !hasApiKey || (!input.trim() && attachments.length === 0)
                    }
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] transition hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
                    aria-label="Send message"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
