"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, Loader2, Mic, Square } from "lucide-react";
import { CustomSelect } from "@/components/CustomSelect";
import type { ApiKeySlot, ChatAttachment, NormalizedModel } from "@/types/openrouter";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export type VoiceModeOption =
  | "roman_urdu_ai"
  | "urdu_ai"
  | "auto_ai"
  | "live_en_in"
  | "live_ur_pk";

interface VoiceInputControlProps {
  disabled?: boolean;
  supportsAudioModel?: boolean;
  apiKeys?: ApiKeySlot[];
  models?: NormalizedModel[];
  freeOnly?: boolean;
  stopSignal?: number;
  currentText: string;
  onTextChange: (nextText: string) => void;
  onAttachAudio?: (attachment: ChatAttachment) => void;
  onError?: (message: string) => void;
}

export function VoiceInputControl({
  disabled = false,
  supportsAudioModel = false,
  apiKeys = [],
  models = [],
  freeOnly = true,
  stopSignal = 0,
  currentText,
  onTextChange,
  onAttachAudio,
  onError,
}: VoiceInputControlProps) {
  const [voiceMode, setVoiceMode] = useState<VoiceModeOption>("roman_urdu_ai");
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isRecordingAudio, setIsRecordingAudio] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const dictateRecorderRef = useRef<MediaRecorder | null>(null);
  const dictateChunksRef = useRef<Blob[]>([]);
  const clipRecorderRef = useRef<MediaRecorder | null>(null);
  const clipChunksRef = useRef<Blob[]>([]);
  const discardDictationRef = useRef(false);
  const baseTextRef = useRef("");
  const currentTextRef = useRef(currentText);

  useEffect(() => {
    currentTextRef.current = currentText;
  }, [currentText]);

  // Automatically turn off voice & release mic when message is sent
  useEffect(() => {
    if (stopSignal <= 0) return;
    discardDictationRef.current = true;
    try {
      if (recognitionRef.current) {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
    } catch {
      // ignore
    }
    try {
      if (dictateRecorderRef.current?.state === "recording") {
        dictateRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    try {
      if (clipRecorderRef.current?.state === "recording") {
        clipRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    queueMicrotask(() => {
      setIsDictating(false);
      setIsRecordingAudio(false);
    });
  }, [stopSignal]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        dictateRecorderRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        clipRecorderRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const transcriptionCandidates = useMemo(() => {
    const list: Array<{
      provider: ApiKeySlot["provider"];
      baseUrl: string;
      key: string;
      model?: string;
      isFree?: boolean;
    }> = [];

    // 1. Google Gemini (best accuracy for Roman Urdu & Urdu+English mixed speech)
    const geminiKey = apiKeys.find((k) => k.provider === "gemini");
    if (geminiKey) {
      list.push({
        provider: "gemini",
        baseUrl: geminiKey.baseUrl,
        key: geminiKey.key,
        model: "gemini-2.5-flash",
        isFree: true,
      });
    }

    // 2. Groq Whisper (fast & free developer tier)
    const groqKey = apiKeys.find((k) => k.provider === "groq");
    if (groqKey) {
      list.push({
        provider: "groq",
        baseUrl: groqKey.baseUrl,
        key: groqKey.key,
        model: "whisper-large-v3-turbo",
        isFree: true,
      });
    }

    // 3. OpenRouter audio-capable models
    const orKey = apiKeys.find((k) => k.provider === "openrouter");
    if (orKey) {
      const orAudioModels = models
        .filter((m) => {
          if (m.provider !== "openrouter" || !m.capabilities.audioInput) {
            return false;
          }
          return freeOnly ? m.isFree : true;
        })
        .sort((a, b) => (a.isFree === b.isFree ? 0 : a.isFree ? -1 : 1));

      for (const m of orAudioModels.slice(0, 3)) {
        list.push({
          provider: "openrouter",
          baseUrl: orKey.baseUrl,
          key: orKey.key,
          model: m.id,
          isFree: m.isFree,
        });
      }
      // If Free Only has no free audio model on OpenRouter and no Gemini/Groq key, allow user to see helpful message
    }

    // 4. OpenAI transcription
    const openaiKey = apiKeys.find((k) => k.provider === "openai");
    if (openaiKey && !freeOnly) {
      list.push({
        provider: "openai",
        baseUrl: openaiKey.baseUrl,
        key: openaiKey.key,
        model: "gpt-4o-mini-transcribe",
        isFree: false,
      });
    }

    return list;
  }, [apiKeys, models, freeOnly]);

  const startBrowserSpeech = (lang: string) => {
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;

    if (!SpeechRec) {
      onError?.(
        "Browser speech recognition is unavailable here. Connect a free Gemini or Groq key for AI voice typing.",
      );
      return;
    }

    const recognition = new SpeechRec();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = lang;
    baseTextRef.current = currentTextRef.current.trim();

    recognition.onresult = (event) => {
      let finalChunk = "";
      let interimChunk = "";

      for (let i = 0; i < event.results.length; i++) {
        const res = event.results[i];
        const transcript = res[0]?.transcript ?? "";
        if (res.isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interimChunk += transcript;
        }
      }

      const spoken = `${finalChunk}${interimChunk}`.trim();
      const prefix = baseTextRef.current ? `${baseTextRef.current} ` : "";
      onTextChange(`${prefix}${spoken}`.trimStart());
    };

    recognition.onerror = (event) => {
      setIsDictating(false);
      if (event.error !== "aborted" && event.error !== "no-speech") {
        onError?.(`Microphone error: ${event.error}`);
      }
    };

    recognition.onend = () => {
      setIsDictating(false);
    };

    try {
      recognitionRef.current = recognition;
      recognition.start();
      setIsDictating(true);
    } catch (err) {
      setIsDictating(false);
      onError?.(
        err instanceof Error ? err.message : "Could not start microphone",
      );
    }
  };

  const startAiVoiceDictation = async (
    outputStyle: "roman_urdu" | "urdu" | "auto",
  ) => {
    if (transcriptionCandidates.length === 0) {
      // Fallback gracefully to browser SpeechRecognition if no AI audio key is ready
      onError?.(
        "No AI audio key ready (Gemini/Groq/Audio model) — using browser voice. Add a free Gemini or Groq key in Keys for accurate Roman Urdu.",
      );
      startBrowserSpeech(outputStyle === "urdu" ? "ur-PK" : "en-IN");
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      startBrowserSpeech(outputStyle === "urdu" ? "ur-PK" : "en-IN");
      return;
    }

    try {
      discardDictationRef.current = false;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      dictateChunksRef.current = [];
      baseTextRef.current = currentTextRef.current.trim();

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          dictateChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (discardDictationRef.current) {
          discardDictationRef.current = false;
          setIsTranscribing(false);
          return;
        }
        const mimeType = recorder.mimeType || "audio/webm";
        const format = mimeType.includes("mp4")
          ? "mp4"
          : mimeType.includes("ogg")
            ? "ogg"
            : mimeType.includes("wav")
              ? "wav"
              : "webm";

        const blob = new Blob(dictateChunksRef.current, { type: mimeType });
        if (blob.size < 250) {
          setIsTranscribing(false);
          return;
        }

        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = typeof reader.result === "string" ? reader.result : "";
          const base64 = dataUrl.split(",")[1] ?? "";
          if (!base64) {
            setIsTranscribing(false);
            return;
          }

          setIsTranscribing(true);
          try {
            const res = await fetch("/api/providers/transcribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audioBase64: base64,
                mimeType,
                format,
                outputStyle,
                candidates: transcriptionCandidates,
              }),
            });
            const data = (await res.json()) as {
              text?: string;
              error?: string;
            };
            if (!res.ok || !data.text) {
              throw new Error(data.error || "Transcription failed");
            }
            const prefix = baseTextRef.current
              ? `${baseTextRef.current} `
              : "";
            onTextChange(`${prefix}${data.text.trim()}`);
          } catch (err) {
            onError?.(
              err instanceof Error
                ? err.message
                : "Failed to transcribe voice",
            );
          } finally {
            setIsTranscribing(false);
          }
        };
        reader.readAsDataURL(blob);
      };

      dictateRecorderRef.current = recorder;
      recorder.start();
      setIsDictating(true);
    } catch (err) {
      onError?.(
        err instanceof Error
          ? err.message
          : "Microphone permission was denied",
      );
    }
  };

  const toggleDictation = () => {
    if (disabled || isTranscribing) return;

    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        if (dictateRecorderRef.current?.state === "recording") {
          dictateRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      setIsDictating(false);
      return;
    }

    if (voiceMode === "live_en_in") {
      startBrowserSpeech("en-IN");
    } else if (voiceMode === "live_ur_pk") {
      startBrowserSpeech("ur-PK");
    } else if (voiceMode === "urdu_ai") {
      void startAiVoiceDictation("urdu");
    } else if (voiceMode === "auto_ai") {
      void startAiVoiceDictation("auto");
    } else {
      void startAiVoiceDictation("roman_urdu");
    }
  };

  const toggleAudioRecording = async () => {
    if (disabled || !onAttachAudio) return;

    if (isRecordingAudio) {
      clipRecorderRef.current?.stop();
      setIsRecordingAudio(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      onError?.("Microphone audio recording is unavailable in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      clipChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          clipChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(clipChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === "string") {
            onAttachAudio({
              id: `audio-${Date.now()}`,
              kind: "audio",
              name: `voice-note-${new Date().toLocaleTimeString()}.webm`,
              mimeType: blob.type,
              dataUrl: reader.result,
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      clipRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingAudio(true);
    } catch (err) {
      onError?.(
        err instanceof Error
          ? err.message
          : "Microphone permission was denied",
      );
    }
  };

  return (
    <div className="flex items-center gap-1">
      {/* Compact Voice Mode Selector */}
      <CustomSelect
        value={voiceMode}
        onChange={(val) => setVoiceMode(val as VoiceModeOption)}
        ariaLabel="Voice recognition mode"
        className="w-36"
        buttonClassName="h-8 bg-[var(--bg-app)] px-2.5 text-[11px] font-medium"
        menuClassName="bottom-full top-auto mb-1.5 mt-0 w-40 right-0 left-auto"
        options={[
          { value: "roman_urdu_ai", label: "Roman Urdu (AI)" },
          { value: "urdu_ai", label: "اردو (AI)" },
          { value: "auto_ai", label: "Auto Mix (AI)" },
          { value: "live_en_in", label: "Live (EN-IN)" },
          { value: "live_ur_pk", label: "Live (اردو)" },
        ]}
      />

      <button
        type="button"
        onClick={toggleDictation}
        disabled={disabled || isTranscribing}
        title={
          isTranscribing
            ? "Transcribing voice..."
            : isDictating
              ? "Click to finish & transcribe"
              : "Click to speak (Roman Urdu, Urdu, or English)"
        }
        className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
          isDictating
            ? "bg-[var(--accent)] text-white shadow-sm"
            : isTranscribing
              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
              : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
        }`}
        aria-label="Voice dictation"
      >
        {isTranscribing ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="hidden sm:inline">Transcribing...</span>
          </>
        ) : isDictating ? (
          <>
            <Square className="h-3.5 w-3.5 fill-current" />
            <span className="hidden sm:inline">Done</span>
          </>
        ) : (
          <Mic className="h-4.5 w-4.5" />
        )}
      </button>

      {supportsAudioModel && onAttachAudio && (
        <button
          type="button"
          onClick={toggleAudioRecording}
          disabled={disabled}
          title={
            isRecordingAudio
              ? "Stop & attach voice clip for audio model"
              : "Attach audio clip directly to audio-capable model"
          }
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition disabled:cursor-not-allowed disabled:opacity-40 ${
            isRecordingAudio
              ? "bg-[var(--secondary)] text-white shadow-sm"
              : "text-[var(--secondary)] hover:bg-[var(--secondary-soft)]"
          }`}
          aria-label="Record audio for model"
        >
          {isRecordingAudio ? (
            <Square className="h-3.5 w-3.5 fill-current" />
          ) : (
            <AudioLines className="h-4.5 w-4.5" />
          )}
        </button>
      )}
    </div>
  );
}
