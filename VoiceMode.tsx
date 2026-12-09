import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Square, Volume2, VolumeX } from 'lucide-react';
import type { AccentTheme, AppSettings } from '../types';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

interface VoiceModeProps {
  assistantName: string;
  settings: AppSettings;
  isStreaming: boolean;
  latestAssistantReply: string;
  latestReplyId: string;
  onSendTranscript: (transcript: string) => void;
  onStopGeneration: () => void;
  onCloseVoiceMode: () => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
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
  abort: () => void;
}

const ACCENT_ORB_COLORS: Record<AccentTheme, { c1: string; c2: string; c3: string }> = {
  violet: { c1: '#7C6CF6', c2: '#5B8DEF', c3: '#C4B5FD' },
  sapphire: { c1: '#5B8DEF', c2: '#38BDF8', c3: '#BAE6FD' },
  ice: { c1: '#93C5FD', c2: '#C4B5FD', c3: '#F8FAFC' },
};

export function VoiceMode({
  assistantName,
  settings,
  isStreaming,
  latestAssistantReply,
  latestReplyId,
  onSendTranscript,
  onStopGeneration,
  onCloseVoiceMode,
}: VoiceModeProps) {
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [transcript, setTranscript] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [isMutedTts, setIsMutedTts] = useState(!settings.autoSpeakInVoiceMode);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const levelRef = useRef(0);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastSpokenIdRef = useRef<string>(latestReplyId);
  const finalTranscriptRef = useRef<string>('');

  const stopMicMeter = useCallback(() => {
    if (audioStreamRef.current) {
      audioStreamRef.current.getTracks().forEach((t) => t.stop());
      audioStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    levelRef.current = 0;
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (!isStreaming) {
      setVoiceState((prev) => (prev === 'speaking' ? 'idle' : prev));
    }
  }, [isStreaming]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore stop race
      }
      recognitionRef.current = null;
    }
    stopMicMeter();
  }, [stopMicMeter]);

  // Sync thinking state while AI streams
  useEffect(() => {
    if (isStreaming) {
      setVoiceState('thinking');
    } else {
      setVoiceState((prev) => (prev === 'thinking' ? 'idle' : prev));
    }
  }, [isStreaming]);

  // Speak completed assistant reply in Voice Mode (interruptible)
  useEffect(() => {
    if (isStreaming) return;
    if (!latestAssistantReply || !latestReplyId || latestReplyId === lastSpokenIdRef.current) {
      return;
    }
    lastSpokenIdRef.current = latestReplyId;

    if (isMutedTts || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }

    const cleanSpeechText = latestAssistantReply
      .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
      .replace(/[#*_`>~]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanSpeechText) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanSpeechText.slice(0, 1400));
    utterance.rate = settings.speechRate;
    utterance.pitch = settings.speechPitch;

    if (settings.voiceUri) {
      const voices = window.speechSynthesis.getVoices();
      const match = voices.find((v) => v.voiceURI === settings.voiceUri);
      if (match) utterance.voice = match;
    }

    utterance.onstart = () => setVoiceState('speaking');
    utterance.onend = () => setVoiceState('idle');
    utterance.onerror = () => setVoiceState('idle');

    window.speechSynthesis.speak(utterance);
  }, [
    isStreaming,
    latestAssistantReply,
    latestReplyId,
    isMutedTts,
    settings.speechRate,
    settings.speechPitch,
    settings.voiceUri,
  ]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopListening();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopListening]);

  // Animated JARVIS-inspired Voice Orb Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const colors = ACCENT_ORB_COLORS[settings.accentTheme] || ACCENT_ORB_COLORS.violet;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 280;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reducedMotion =
      settings.reducedMotionOverride ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 0;

    const draw = () => {
      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;

      const speed =
        voiceState === 'thinking'
          ? 0.055
          : voiceState === 'speaking'
            ? 0.042
            : voiceState === 'listening'
              ? 0.032
              : 0.012;

      if (!reducedMotion) {
        phase += speed;
      }

      const audioEnergy =
        voiceState === 'listening'
          ? Math.max(0.15, levelRef.current)
          : voiceState === 'speaking'
            ? 0.35 + Math.abs(Math.sin(phase * 3.1)) * 0.35
            : voiceState === 'thinking'
              ? 0.25 + Math.abs(Math.cos(phase * 2.2)) * 0.2
              : 0.06;

      // Ambient radial halo
      const haloRadius = 96 + audioEnergy * 28;
      const halo = ctx.createRadialGradient(cx, cy, 24, cx, cy, haloRadius);
      halo.addColorStop(0, `${colors.c1}44`);
      halo.addColorStop(0.55, `${colors.c2}1A`);
      halo.addColorStop(1, 'rgba(8, 9, 12, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Precision harmonic orbital rings
      for (let ring = 0; ring < 3; ring++) {
        const baseR = 64 + ring * 14 + audioEnergy * (8 + ring * 4);
        ctx.beginPath();
        const steps = 96;
        for (let i = 0; i <= steps; i++) {
          const theta = (i / steps) * Math.PI * 2;
          const waveAmp = (2.2 + audioEnergy * 9) * (ring === 0 ? 1 : 0.7);
          const harmonic =
            Math.sin(theta * (3 + ring) + phase * (ring % 2 === 0 ? 1.4 : -1.2)) * waveAmp +
            Math.cos(theta * (5 - ring) - phase * 0.9) * (waveAmp * 0.45);
          const r = baseR + (reducedMotion ? 0 : harmonic);
          const x = cx + Math.cos(theta) * r;
          const y = cy + Math.sin(theta) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle =
          ring === 0 ? `${colors.c3}CC` : ring === 1 ? `${colors.c1}88` : `${colors.c2}44`;
        ctx.lineWidth = ring === 0 ? 1.6 : 1.0;
        ctx.stroke();
      }

      // Inner obsidian core with crisp rim illumination
      const coreRadius = 46 + audioEnergy * 6;
      const coreGrad = ctx.createRadialGradient(cx - 12, cy - 14, 6, cx, cy, coreRadius);
      coreGrad.addColorStop(0, `${colors.c3}30`);
      coreGrad.addColorStop(0.45, `${colors.c1}26`);
      coreGrad.addColorStop(1, '#0B0D14');
      ctx.beginPath();
      ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 1;
      ctx.stroke();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();
    return () => window.cancelAnimationFrame(rafId);
  }, [voiceState, settings.accentTheme, settings.reducedMotionOverride]);

  const startListening = async () => {
    setMicError(null);
    stopSpeaking();

    const SpeechRecognitionCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike })
        .webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setMicError(
        'Speech recognition is unavailable in this browser engine. Use Chromium / Edge or NamelessAI Electron Desktop.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStreamRef.current = stream;

      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const sampleMeter = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
        const avg = sum / dataArray.length;
        levelRef.current = Math.min(1, avg / 90);
        window.requestAnimationFrame(sampleMeter);
      };
      sampleMeter();
    } catch {
      setMicError(
        'Microphone access was denied. Enable microphone permission in your browser or Settings > Microphone.'
      );
      return;
    }

    const recognition = new SpeechRecognitionCtor();
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    finalTranscriptRef.current = '';
    setTranscript('');
    setVoiceState('listening');

    recognition.onresult = (event) => {
      let interim = '';
      let finalChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          finalChunk += result[0].transcript;
        } else {
          interim += result[0].transcript;
        }
      }
      if (finalChunk) {
        finalTranscriptRef.current = `${finalTranscriptRef.current} ${finalChunk}`.trim();
      }
      setTranscript(`${finalTranscriptRef.current} ${interim}`.trim());
    };

    recognition.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        setMicError(`Voice capture error: ${event.error}`);
      }
      stopMicMeter();
      setVoiceState('idle');
    };

    recognition.onend = () => {
      stopMicMeter();
      recognitionRef.current = null;
      const captured = finalTranscriptRef.current.trim();
      if (captured) {
        setVoiceState('thinking');
        onSendTranscript(captured);
      } else {
        setVoiceState('idle');
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  const handleOrbClick = () => {
    if (voiceState === 'listening') {
      stopListening();
      return;
    }
    if (voiceState === 'speaking') {
      stopSpeaking();
      return;
    }
    if (voiceState === 'thinking') {
      onStopGeneration();
      setVoiceState('idle');
      return;
    }
    void startListening();
  };

  const stateTitle: Record<VoiceState, string> = {
    idle: `${assistantName} is standing by`,
    listening: 'Listening to your voice',
    thinking: 'Processing your request',
    speaking: `${assistantName} is speaking`,
  };

  const stateHint: Record<VoiceState, string> = {
    idle: 'Select the orb or press Start Speaking to talk naturally.',
    listening: 'Speak clearly. Release or select the orb when finished.',
    thinking: 'Streaming live response from Gemini.',
    speaking: 'Select Interrupt at any time to stop playback.',
  };

  return (
    <div className="relative z-10 flex h-full flex-col items-center justify-between px-6 py-8">
      <div className="flex w-full max-w-2xl items-center justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold text-white">Voice Interface</h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Speech-to-text · Interruptible voice playback · Shortcut Ctrl+Shift+Space
          </p>
        </div>
        <button
          type="button"
          onClick={onCloseVoiceMode}
          className="rounded-lg border border-white/[0.08] bg-[#101116] px-3.5 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:text-white whitespace-nowrap shrink-0"
        >
          Return to Chat
        </button>
      </div>

      <div className="flex flex-col items-center text-center">
        <button
          type="button"
          onClick={handleOrbClick}
          aria-label={stateTitle[voiceState]}
          className="group relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C6CF6]"
        >
          <canvas ref={canvasRef} className="block" />
          <span className="pointer-events-none absolute flex h-12 w-12 items-center justify-center rounded-full border border-white/[0.12] bg-[#0B0D14]/80 text-white transition-transform duration-150 group-hover:scale-105">
            {voiceState === 'listening' ? (
              <MicOff className="h-5 w-5 text-[#C4B5FD]" />
            ) : voiceState === 'thinking' || voiceState === 'speaking' ? (
              <Square className="h-4 w-4 text-[#93C5FD]" />
            ) : (
              <Mic className="h-5 w-5 text-white" />
            )}
          </span>
        </button>

        <h3 className="mt-5 font-display text-xl font-semibold text-white">
          {stateTitle[voiceState]}
        </h3>
        <p className="mt-1.5 max-w-md text-sm text-zinc-400">{stateHint[voiceState]}</p>

        {transcript && (
          <div className="mt-5 max-w-xl rounded-xl border border-white/[0.08] bg-[#101116]/90 px-4 py-3 text-sm text-zinc-200">
            “{transcript}”
          </div>
        )}

        {!transcript && latestAssistantReply && voiceState !== 'listening' && (
          <div className="mt-5 max-w-xl rounded-xl border border-white/[0.08] bg-[#101116]/85 px-4 py-3 text-left text-sm leading-relaxed text-zinc-300 line-clamp-4">
            {latestAssistantReply}
          </div>
        )}

        {micError && (
          <div className="mt-4 max-w-lg rounded-xl border border-rose-500/25 bg-rose-950/30 px-4 py-2.5 text-xs text-rose-200">
            {micError}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={handleOrbClick}
          className="inline-flex items-center gap-2 rounded-xl bg-[#7C6CF6] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#6D5CE8] whitespace-nowrap shrink-0"
        >
          {voiceState === 'listening' ? (
            <>
              <Square className="h-4 w-4" />
              <span>Stop Listening</span>
            </>
          ) : voiceState === 'speaking' ? (
            <>
              <Square className="h-4 w-4" />
              <span>Interrupt Speech</span>
            </>
          ) : voiceState === 'thinking' ? (
            <>
              <Square className="h-4 w-4" />
              <span>Stop Response</span>
            </>
          ) : (
            <>
              <Mic className="h-4 w-4" />
              <span>Start Speaking</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            const nextMuted = !isMutedTts;
            setIsMutedTts(nextMuted);
            if (nextMuted) stopSpeaking();
          }}
          className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#101116] px-4 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:text-white whitespace-nowrap shrink-0"
        >
          {isMutedTts ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          <span>{isMutedTts ? 'Voice Replies Muted' : 'Voice Replies On'}</span>
        </button>
      </div>
    </div>
  );
}
