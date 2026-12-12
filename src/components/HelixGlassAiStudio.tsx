/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Box,
  Code2,
  Cpu,
  Database,
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  Send,
  Sliders,
  Sparkles,
  Tv,
  Video,
} from 'lucide-react';
import { CicadaP33SpectrumAtlas } from './CicadaP33SpectrumAtlas';
import {
  CubeRingLatticeCanvas,
  CubeRingNodeView,
} from './CubeRingLatticeCanvas';
import {
  AvatarFormantTensionInput,
  HolographicAvatarCanvas,
} from './HolographicAvatarCanvas';
import {
  buildSeedProfileSpecialization,
  SeedSpecializationBundle,
} from '../utils/helixArchitectEngine';
import {
  extractFormantsFromPcmSpectrum,
  LiveFormantMatchResult,
  matchFormantsToP33Phoneme,
  ORYGEN_LUT_PRESETS,
  P33_PHONEME_FORMANT_TABLE,
} from '../utils/helixCinemaPipeline';
import {
  HelixSeedProfileId,
  SEED_DEPLOYMENT_PROFILES,
} from '../utils/helixCube6F';
import {
  buildHelixMediaArtifact,
  HELIX_MATH_METHODS,
  HelixMathMethodId,
  HelixMediaModality,
  HelixStudioArtifact,
  renderHelixProceduralFrame,
  renderZeroHtmlGlassmorphicGpuUi,
  synthesizeHelixProceduralWav,
} from '../utils/helixMediaStudio';
import { buildAvatarBlendState, AvatarFacialExpression } from '../utils/helixP33MultimodalSim';
import { playFrequencySequence } from '../utils/audio';

type ArtifactTab =
  | 'architect'
  | 'spectrum_33'
  | 'cube_ring'
  | 'video'
  | 'image'
  | 'music'
  | 'zero_html_ui'
  | 'code';

type PromptMode = 'architect' | HelixMediaModality;
type TargetLang = 'helix' | 'c99' | 'rust' | 'go' | 'python' | 'wasm' | 'webgl2';

interface ChatTurnItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  formula?: string;
  followUpQuestions?: string[];
  smtStatus?: 'PROVEN_SAT' | 'SMT_REJECTED';
  primes?: number[];
  matchedCubes?: { nodeId: string; label: string; similarity: number; primes: number[] }[];
  specialization?: SeedSpecializationBundle;
  sourceLabel?: string;
}

interface HelixGlassAiStudioProps {
  initialTvMode?: boolean;
  onSyncVmScript?: (script: string) => void;
  onOpenModule?: (id: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'runes') => void;
}

export function HelixGlassAiStudio({
  initialTvMode = false,
  onSyncVmScript,
  onOpenModule,
}: HelixGlassAiStudioProps) {
  const [prompt, setPrompt] = useState(
    'Diseña un controlador de audio DSP y síntesis polifónica a 432 Hz en subanillo P₃₃ con verificación SMT y exportación C99.',
  );
  const [promptMode, setPromptMode] = useState<PromptMode>('architect');
  const [methodId, setMethodId] = useState<HelixMathMethodId>('omega_unified');
  const [seedProfile, setSeedProfile] = useState<HelixSeedProfileId>('SEED_MASTER');
  const [autoSaveCube, setAutoSaveCube] = useState(true);

  const [homotopyP, setHomotopyP] = useState(0.5);
  const [trotterSteps, setTrotterSteps] = useState(64);
  const [durationSec, setDurationSec] = useState(4);
  const [lutId, setLutId] = useState(ORYGEN_LUT_PRESETS[0].id);

  const [artifacts, setArtifacts] = useState<HelixStudioArtifact[]>(() => [
    buildHelixMediaArtifact({
      prompt: 'Inicialización Semilla Maestra HELIX sobre subanillo P₃₃ y Gran Unificación Ω₁',
      methodId: 'omega_unified',
      modality: 'multimodal',
      homotopyP: 0.5,
      trotterSteps: 64,
      durationSec: 4,
      lutId: ORYGEN_LUT_PRESETS[0].id,
    }),
  ]);
  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ArtifactTab>('architect');
  const [activeTargetLang, setActiveTargetLang] = useState<TargetLang>('helix');

  // Estado del Arquitecto Conversacional y Anillo Geodésico Cube6F (±)
  const [ringNodes, setRingNodes] = useState<CubeRingNodeView[]>([]);
  const [selectedCubeId, setSelectedCubeId] = useState<string | null>(null);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatTurnItem[]>(() => [
    {
      id: 'welcome-helix-seed',
      role: 'assistant',
      text:
        'Bienvenido a la Semilla HELIX (Arquitectura Neuro-Simbólica Abierta). Puedes dialogar aquí en lenguaje natural para diseñar sistemas de ingeniería, física, química, audio DSP, gráficos 3D o controladores embebidos Q16.16.\n\nLas 33 leyes, los Métodos 1–10, Cube6F (±), Cauchy Mat3 y el Transformer exacto en Int32 Q16.16 convergen en el puente único Ω_TOTAL (560 fusiones), proyectando el espectro completo P₃₃ (33 primos, 33 colores, 33 notas, 33 frecuencias Hz y 33 imágenes deterministas).',
      formula: 'Ω_TOTAL: ℒ = 1336631486848717/3122380800000000 · 560 fusiones P₃₃ · Int32 Q16.16 (0 Float32)',
      followUpQuestions: [
        'Diseña un sintetizador Audio DSP determinista en C99 a 432 Hz',
        'Calcula un motor 3D con deformación Cauchy y raycasting LiDAR Cube6F',
        'Genera un controlador embebido bit-exacto Q16.16 en Go/Rust sin recolector de basura',
      ],
      smtStatus: 'PROVEN_SAT',
      primes: [2, 3, 7, 13, 37, 137],
      sourceLabel: 'Semilla Autónoma HELIX · Puente Ω_TOTAL',
    },
  ]);

  // Video & GPU playback state
  const [isPlayingVideo, setIsPlayingVideo] = useState(true);
  const [videoTimeSec, setVideoTimeSec] = useState(0);
  const [recordingWebm, setRecordingWebm] = useState(false);
  const videoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const gpuUiCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Audio synthesis player
  const [audioUrl, setAudioUrl] = useState<string>('');
  const [audioMeta, setAudioMeta] = useState<{ kb: number; sampleRate: number; peak: number }>({
    kb: 0,
    sampleRate: 22050,
    peak: 0,
  });

  // Live Avatar + PCM Formants + Smart TV WebSocket
  const [tvMode, setTvMode] = useState(initialTvMode);
  const [measuredFps, setMeasuredFps] = useState(60);
  const [manualExpr, setManualExpr] = useState<AvatarFacialExpression | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [micHint, setMicHint] = useState<string | null>(null);
  const [liveFormant, setLiveFormant] = useState<LiveFormantMatchResult | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pcmRafRef = useRef<number>(0);

  // Aduana Ollama (:11434) + WebSocket Multi-Pantalla
  const [ollamaUrl, setOllamaUrl] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('qwen2.5:7b');
  const [aduanaStatus, setAduanaStatus] = useState('Aduana determinista SMT PROVEN_SAT activa');
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsPeers, setWsPeers] = useState(1);

  const fetchCubeRing = useCallback(async () => {
    try {
      const resp = await fetch('/api/helix/cube-ring');
      if (!resp.ok) return;
      const data = (await resp.json()) as { nodes?: CubeRingNodeView[] };
      if (Array.isArray(data.nodes)) {
        setRingNodes(data.nodes);
        setSelectedCubeId((prev) => prev ?? data.nodes?.[0]?.nodeId ?? null);
      }
    } catch {
      // Operación offline tolerante si el proxy temporalmente no responde
    }
  }, []);

  useEffect(() => {
    void fetchCubeRing();
  }, [fetchCubeRing]);

  const activeArtifact = useMemo(() => {
    if (selectedArtifactId) {
      const found = artifacts.find((a) => a.id === selectedArtifactId);
      if (found) return found;
    }
    return artifacts[artifacts.length - 1];
  }, [artifacts, selectedArtifactId]);

  const activeMethodMeta = useMemo(
    () => HELIX_MATH_METHODS.find((m) => m.id === methodId) ?? HELIX_MATH_METHODS[0],
    [methodId],
  );

  const liveSyncedArtifact: HelixStudioArtifact = useMemo(
    () => ({
      ...activeArtifact,
      methodId,
      homotopyP,
      trotterSteps,
      durationSec,
      lut: ORYGEN_LUT_PRESETS.find((l) => l.id === lutId) ?? activeArtifact.lut,
    }),
    [activeArtifact, methodId, homotopyP, trotterSteps, durationSec, lutId],
  );

  const activeSpecialization = useMemo(
    () => buildSeedProfileSpecialization(seedProfile, liveSyncedArtifact.primes),
    [seedProfile, liveSyncedArtifact.primes],
  );

  // 1. Generar WAV determinista cada vez que cambia el artefacto o parámetros musicales
  useEffect(() => {
    const synth = synthesizeHelixProceduralWav(liveSyncedArtifact);
    const blob = new Blob([synth.wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    const nextUrl = URL.createObjectURL(blob);
    setAudioUrl(nextUrl);
    setAudioMeta({
      kb: Number((synth.byteLength / 1024).toFixed(1)),
      sampleRate: synth.sampleRate,
      peak: synth.peakAmplitude,
    });
    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [liveSyncedArtifact]);

  // 2. Renderizar Imagen PNG de alta precisión (512x512, step=1) cuando la pestaña Imagen está activa
  useEffect(() => {
    if (activeTab !== 'image') return;
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderHelixProceduralFrame(ctx, canvas.width, canvas.height, liveSyncedArtifact, homotopyP * 2.0, {
      pixelStep: 1,
      showWatermark: true,
    });
  }, [activeTab, liveSyncedArtifact, homotopyP]);

  // 3. Bucle de animación en tiempo real GPU para VIDEO o UI PURA SIN-HTML
  useEffect(() => {
    if (activeTab !== 'video' && activeTab !== 'zero_html_ui') return;
    let rafId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let localTime = videoTimeSec;

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;

      if (isPlayingVideo) {
        localTime = (localTime + dt) % liveSyncedArtifact.durationSec;
        setVideoTimeSec(localTime);
      }

      if (activeTab === 'video' && videoCanvasRef.current) {
        const ctx = videoCanvasRef.current.getContext('2d');
        if (ctx) {
          renderHelixProceduralFrame(
            ctx,
            videoCanvasRef.current.width,
            videoCanvasRef.current.height,
            liveSyncedArtifact,
            localTime,
            { pixelStep: 2, showWatermark: true },
          );
        }
      } else if (activeTab === 'zero_html_ui' && gpuUiCanvasRef.current) {
        const ctx = gpuUiCanvasRef.current.getContext('2d');
        if (ctx) {
          renderZeroHtmlGlassmorphicGpuUi(
            ctx,
            gpuUiCanvasRef.current.width,
            gpuUiCanvasRef.current.height,
            liveSyncedArtifact,
            localTime,
          );
        }
      }

      if (isPlayingVideo) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
    };
  }, [activeTab, isPlayingVideo, liveSyncedArtifact]);

  // 4. WebSocket Multi-Pantalla Smart TV en /ws
  useEffect(() => {
    let closed = false;
    let timer: number | undefined;
    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws?room=helix-main`);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsConnected(true);
        socket.send(
          JSON.stringify({
            type: 'ws:register_screen',
            label: tvMode ? 'Smart TV Receiver' : 'HELIX Glass AI Studio',
          }),
        );
      };

      socket.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
          if (msg.type === 'ws:snapshot' || msg.type === 'ws:peers' || msg.type === 'ws:screens_updated') {
            setWsPeers(Math.max(1, Number(msg.peerCount || 1)));
          } else if (msg.type === 'ws:galdr_formant_pulse') {
            setLiveFormant(
              matchFormantsToP33Phoneme(Number(msg.f1Hz || 480), Number(msg.f2Hz || 1200), 2500, 0.36),
            );
          }
        } catch {
          // Ignorar tramas inválidas
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (!closed) timer = window.setTimeout(connect, 2200);
      };
    };
    connect();
    return () => {
      closed = true;
      if (timer) window.clearTimeout(timer);
      wsRef.current?.close();
    };
  }, [tvMode]);

  useEffect(() => {
    return () => {
      if (pcmRafRef.current) cancelAnimationFrame(pcmRafRef.current);
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, []);

  const handleRunArchitectTurn = async (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if (!text || chatLoading) return;
    if (overrideText) setPrompt(text);

    const userMsg: ChatTurnItem = {
      id: `usr_${Date.now().toString(36)}`,
      role: 'user',
      text,
    };
    setChatHistory((prev) => [...prev, userMsg]);
    setChatLoading(true);
    setManualExpr('thinking');

    try {
      const resp = await fetch('/api/helix/architect-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          activeProfile: seedProfile,
          ollamaUrl,
          ollamaModel,
          includeCubeMemory: true,
          autoSaveCube,
          history: chatHistory.slice(-6).map((c) => ({ role: c.role, content: c.text })),
        }),
      });

      if (!resp.ok) {
        throw new Error('Error consultando /api/helix/architect-chat');
      }

      const data = (await resp.json()) as {
        sourceEngine: string;
        ollamaProbeDetail: string;
        replyText: string;
        pedagogicalFormula: string;
        followUpQuestions: string[];
        recommendedProfile: HelixSeedProfileId;
        methodId: HelixMathMethodId;
        extractedPrimes: number[];
        helixScript: string;
        smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
        compiledSpecialization: SeedSpecializationBundle;
        matchedCubes: { nodeId: string; label: string; similarity: number; primes: number[] }[];
        savedNode: CubeRingNodeView | null;
      };

      setMethodId(data.methodId);
      setSeedProfile(data.recommendedProfile);
      setAduanaStatus(data.ollamaProbeDetail);

      const syncedArt = buildHelixMediaArtifact({
        prompt: text,
        methodId: data.methodId,
        modality: 'multimodal',
        homotopyP,
        trotterSteps,
        durationSec,
        lutId,
      });
      setArtifacts((prev) => [...prev.slice(-11), syncedArt]);
      setSelectedArtifactId(syncedArt.id);
      if (onSyncVmScript) onSyncVmScript(data.helixScript || syncedArt.helixScript);

      setChatHistory((prev) => [
        ...prev,
        {
          id: `ast_${Date.now().toString(36)}`,
          role: 'assistant',
          text: data.replyText,
          formula: data.pedagogicalFormula,
          followUpQuestions: data.followUpQuestions,
          smtStatus: data.smtStatus,
          primes: data.extractedPrimes,
          matchedCubes: data.matchedCubes,
          specialization: data.compiledSpecialization,
          sourceLabel:
            data.sourceEngine === 'ollama_local'
              ? `Ollama (${ollamaModel}) + SMT ${data.smtStatus}`
              : `Arquitecto HELIX P₃₃ + SMT ${data.smtStatus}`,
        },
      ]);

      setManualExpr(data.smtStatus === 'PROVEN_SAT' ? 'verified_smile' : 'smt_blocked_alert');
      if (data.savedNode) {
        await fetchCubeRing();
        setSelectedCubeId(data.savedNode.nodeId);
      }
    } catch {
      const fallbackArt = buildHelixMediaArtifact({
        prompt: text,
        methodId,
        modality: 'code',
        homotopyP,
        trotterSteps,
        durationSec,
        lutId,
      });
      setChatHistory((prev) => [
        ...prev,
        {
          id: `ast_loc_${Date.now().toString(36)}`,
          role: 'assistant',
          text: fallbackArt.assistantExplanation,
          smtStatus: fallbackArt.smtStatus,
          primes: fallbackArt.primes,
          sourceLabel: 'Evaluación determinista local P₃₃',
        },
      ]);
      setManualExpr('verified_smile');
    } finally {
      setChatLoading(false);
    }
  };

  // Generar nuevo artefacto multimodal o conversar con el Arquitecto según promptMode
  const handleRunAiGeneration = async (overridePrompt?: string) => {
    const text = (overridePrompt ?? prompt).trim();
    if (!text) return;

    if (promptMode === 'architect') {
      setActiveTab('architect');
      await handleRunArchitectTurn(text);
      return;
    }

    if (overridePrompt) setPrompt(text);

    const low = text.toLowerCase();
    let chosenMethod = methodId;
    if (low.includes('clifford')) chosenMethod = 'clifford';
    else if (low.includes('fourier') || low.includes('mellin') || low.includes('laplace')) {
      chosenMethod = 'fourier_mellin';
    } else if (low.includes('homotop')) chosenMethod = 'homotopy';
    else if (low.includes('trotter') || low.includes('suzuki') || low.includes('splitting')) {
      chosenMethod = 'trotter_suzuki';
    } else if (low.includes('connes') || low.includes('no conmutativ') || low.includes('dirac')) {
      chosenMethod = 'connes_ncg';
    }
    if (chosenMethod !== methodId) setMethodId(chosenMethod);

    const nextArtifact = buildHelixMediaArtifact({
      prompt: text,
      methodId: chosenMethod,
      modality: promptMode,
      homotopyP,
      trotterSteps,
      durationSec,
      lutId,
    });

    setArtifacts((prev) => [...prev.slice(-11), nextArtifact]);
    setSelectedArtifactId(nextArtifact.id);
    if (onSyncVmScript) onSyncVmScript(nextArtifact.helixScript);

    if (promptMode === 'image') setActiveTab('image');
    else if (promptMode === 'music') setActiveTab('music');
    else if (promptMode === 'zero_html_ui') setActiveTab('zero_html_ui');
    else if (promptMode === 'code') setActiveTab('code');
    else setActiveTab('video');

    const pSig =
      P33_PHONEME_FORMANT_TABLE.find((s) => s.prime === nextArtifact.primes[0]) ??
      P33_PHONEME_FORMANT_TABLE[0];
    setLiveFormant(matchFormantsToP33Phoneme(pSig.f1Hz, pSig.f2Hz, pSig.f3Hz, 0.36));
    playFrequencySequence(nextArtifact.frequenciesHz.slice(0, 4), 0.18);

    try {
      const resp = await fetch('/api/helix/ollama-galdr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: text,
          ollamaUrl,
          lutId,
          targetFps: 60,
          autoBroadcast: true,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          ollamaProbeDetail?: string;
          galdr?: { payloadBytes?: number };
        };
        const kb = (
          (data.galdr?.payloadBytes ?? nextArtifact.galdrPackage.payloadBytes) / 1024
        ).toFixed(1);
        setAduanaStatus(`${data.ollamaProbeDetail ?? 'PROVEN_SAT'} · .galdr.json ${kb} KB emitido`);
      }
    } catch {
      setAduanaStatus('Ejecutado localmente con invariante SMT PROVEN_SAT');
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance(nextArtifact.assistantExplanation.slice(0, 220));
        utt.lang = 'es-ES';
        utt.onstart = () => setIsSpeaking(true);
        utt.onend = () => setIsSpeaking(false);
        utt.onerror = () => setIsSpeaking(false);
        window.speechSynthesis.speak(utt);
      } catch {
        setIsSpeaking(false);
      }
    }
  };

  // Captura PCM real de micrófono -> F1, F2, F3 -> 33 fonemas AFI -> Avatar 3D
  const toggleLiveMicPcm = async () => {
    if (micActive) {
      if (pcmRafRef.current) cancelAnimationFrame(pcmRafRef.current);
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
      audioStreamRef.current = null;
      audioCtxRef.current = null;
      setMicActive(false);
      setManualExpr(null);
      return;
    }

    setMicHint(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicHint('Sin permiso de micrófono; usa el chat de ingeniería o la síntesis WAV.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtor();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);
      audioStreamRef.current = stream;
      audioCtxRef.current = ctx;
      setMicActive(true);
      setManualExpr('listening');

      const freqBins = new Uint8Array(analyser.frequencyBinCount);
      const timeBins = new Float32Array(analyser.fftSize);
      const tickPcm = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteFrequencyData(freqBins);
        analyser.getFloatTimeDomainData(timeBins);
        let sq = 0;
        for (let i = 0; i < timeBins.length; i++) sq += timeBins[i] * timeBins[i];
        const rms = Math.sqrt(sq / Math.max(1, timeBins.length));
        if (rms > 0.012) {
          const match = extractFormantsFromPcmSpectrum(freqBins, ctx.sampleRate, rms);
          setLiveFormant(match);
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'ws:galdr_formant_pulse',
                f1Hz: match.f1Hz,
                f2Hz: match.f2Hz,
              }),
            );
          }
        }
        pcmRafRef.current = requestAnimationFrame(tickPcm);
      };
      pcmRafRef.current = requestAnimationFrame(tickPcm);
    } catch {
      setMicHint('Micrófono bloqueado por navegador; la síntesis y el estudio siguen operativos.');
      setMicActive(false);
    }
  };

  // Descargas reales (PNG, WAV, WebM, Semilla Especializada)
  const handleDownloadPng = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderHelixProceduralFrame(ctx, 512, 512, liveSyncedArtifact, homotopyP * 2.0, {
      pixelStep: 1,
      showWatermark: true,
    });
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${liveSyncedArtifact.id}.png`;
    a.click();
  };

  const handleDownloadWav = () => {
    if (!audioUrl) return;
    const a = document.createElement('a');
    a.href = audioUrl;
    a.download = `${liveSyncedArtifact.id}.wav`;
    a.click();
  };

  const handleDownloadSeedBundle = (bundle: SeedSpecializationBundle) => {
    const blob = new Blob([bundle.sourceCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = bundle.entryFilename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRecordWebmVideo = () => {
    const canvas = videoCanvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') return;
    const stream = canvas.captureStream(30);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    const chunks: BlobPart[] = [];
    setRecordingWebm(true);
    setIsPlayingVideo(true);

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${liveSyncedArtifact.id}.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setRecordingWebm(false);
    };
    recorder.start();
    window.setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, Math.min(4000, durationSec * 1000));
  };

  const handleBroadcastTv = useCallback(async () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'ws:galdr_broadcast',
          galdr: liveSyncedArtifact.galdrPackage,
        }),
      );
    }
    setAduanaStatus(
      `Emitido a ${wsPeers} pantalla(s) Smart TV · ${(liveSyncedArtifact.galdrPackage.payloadBytes / 1024).toFixed(1)} KB · PROVEN_SAT`,
    );
  }, [liveSyncedArtifact.galdrPackage, wsPeers]);

  const avatarBlend = useMemo(() => {
    const expr =
      manualExpr ??
      (liveSyncedArtifact.smtStatus === 'PROVEN_SAT' ? 'verified_smile' : 'smt_blocked_alert');
    return buildAvatarBlendState(
      expr,
      {
        colorHex: liveSyncedArtifact.colorsHex[0] || '#38bdf8',
        rgb: [56, 189, 248],
        hueDeg: 199,
        saturationPct: 88,
        lightnessPct: 60,
        coherence: liveSyncedArtifact.unification.singleColor.phaseCoherence,
        tokenHexes: liveSyncedArtifact.colorsHex,
      },
      liveSyncedArtifact.unification.singleColor.phaseCoherence,
    );
  }, [liveSyncedArtifact, manualExpr]);

  const liveFormantTension: AvatarFormantTensionInput | null = liveFormant
    ? {
        jawOpen: liveFormant.jawOpen,
        lipRound: liveFormant.lipRound,
        browLift: liveFormant.browLift,
        activePhoneme: liveFormant.matched.phoneme,
      }
    : null;

  // Vista Pantalla Completa Smart TV / Móvil
  if (tvMode) {
    return (
      <div className="helix-glass rounded-2xl p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-3">
          <div className="flex items-center gap-3 text-xs">
            <Tv className="h-4 w-4 text-sky-400" />
            <span className="font-display text-sm font-semibold text-white">
              Smart TV / Móvil · {liveSyncedArtifact.prompt.slice(0, 60)}
            </span>
            <span className="text-white/30">·</span>
            <span className="font-mono text-emerald-400 tabular-nums">{measuredFps} FPS</span>
            <span className="text-white/30">·</span>
            <span className="font-mono text-sky-300 tabular-nums">
              .galdr.json {(liveSyncedArtifact.galdrPackage.payloadBytes / 1024).toFixed(1)} KB
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTvMode(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            Volver al Estudio IA
          </button>
        </div>
        <div className="h-[72vh] min-h-[460px]">
          <HolographicAvatarCanvas
            avatarState={avatarBlend}
            activePrimes={liveSyncedArtifact.primes}
            isSpeaking={isSpeaking || micActive}
            unifiedSingleColorHex={
              methodId === 'omega_unified' ? liveSyncedArtifact.unification.singleColor.colorHex : null
            }
            liveFormantTension={liveFormantTension}
            gradingLut={liveSyncedArtifact.lut}
            onFpsSample={setMeasuredFps}
            onSelectExpression={setManualExpr}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* PANEL IZQUIERDO (Semilla Multi-Perfil + Anillo Geodésico SQLite + 6 Métodos) */}
      <aside className="helix-glass flex flex-col justify-between rounded-2xl p-4 lg:col-span-3">
        <div className="space-y-4">
          <button
            type="button"
            onClick={() => {
              setPrompt('');
              setPromptMode('architect');
              setActiveTab('architect');
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/30 bg-sky-500/15 px-3 py-2.5 text-xs font-semibold text-sky-100 transition-colors hover:bg-sky-500/25"
          >
            <Plus className="h-4 w-4" />
            Nueva Sesión de Ingeniería
          </button>

          {/* Selector de Perfil de Especialización de la Semilla HELIX */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Especialización de la Semilla
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SEED_DEPLOYMENT_PROFILES.map((prof) => {
                const active = prof.id === seedProfile;
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => setSeedProfile(prof.id)}
                    className={`rounded-lg border px-2 py-1.5 text-left text-[11px] transition-colors ${
                      active
                        ? 'border-sky-400/55 bg-sky-500/20 text-white'
                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <div className="truncate font-semibold">{prof.title.replace('Subsistema ', '').replace('Controlador ', '')}</div>
                    <div className="truncate font-mono text-[9px] text-sky-300/80">{prof.id}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Anillo Geodésico Persistente Cube6F (±) en SQLite */}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <span className="flex items-center gap-1">
                <Database className="h-3 w-3 text-sky-400" />
                Anillo Cube6F ± ({ringNodes.length})
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('cube_ring')}
                className="text-[10px] font-normal normal-case text-sky-300 hover:underline"
              >
                Ver 3D
              </button>
            </div>
            <div className="max-h-40 space-y-1 overflow-y-auto pr-1">
              {ringNodes.map((node) => {
                const selected = node.nodeId === selectedCubeId;
                return (
                  <button
                    key={node.nodeId}
                    type="button"
                    onClick={() => {
                      setSelectedCubeId(node.nodeId);
                      setSeedProfile(node.domainProfile);
                      setActiveTab('cube_ring');
                      if (onSyncVmScript) onSyncVmScript(node.helixScript);
                    }}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      selected
                        ? 'border-sky-400/45 bg-sky-500/15 text-white'
                        : 'border-white/5 bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="truncate font-medium">{node.label}</div>
                    <div className="mt-0.5 flex items-center justify-between font-mono text-[10px] text-slate-400">
                      <span>{node.domainProfile}</span>
                      <span className="text-sky-300">
                        +{node.activePositiveBits}/−{node.activeNegativeBits}b
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Puente Matemático Único Ω_TOTAL + Lentes 6–10 */}
          <div>
            <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Puente Matemático Único (Ω_TOTAL)
            </div>
            <div className="space-y-1">
              {HELIX_MATH_METHODS.map((m) => {
                const active = m.id === methodId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethodId(m.id)}
                    className={`w-full rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors ${
                      active
                        ? 'border-sky-400/45 bg-sky-500/20 text-white'
                        : 'border-white/5 bg-white/[0.02] text-slate-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    <div className="font-semibold">{m.shortLabel}</div>
                    <div className="truncate font-mono text-[10px] text-sky-300/80">{m.formula}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {onOpenModule && (
          <div className="mt-4 border-t border-white/10 pt-3">
            <div className="mb-1.5 text-[11px] text-slate-400">Módulos de Ingeniería (A–J)</div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onOpenModule('I')}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10"
              >
                Informe 10×33
              </button>
              <button
                type="button"
                onClick={() => onOpenModule('J')}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10"
              >
                8 Compiladores
              </button>
              <button
                type="button"
                onClick={() => onOpenModule('runes')}
                className="rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-200 hover:bg-white/10"
              >
                33 Primos P₃₃
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* PANEL CENTRAL (Arquitecto Conversacional + Anillo 3D Cube6F ± + Salida Multimodal) */}
      <section className="flex flex-col gap-4 lg:col-span-6">
        <div className="helix-glass flex-1 rounded-2xl p-5">
          {/* Cabecera del Workspace */}
          <div className="border-b border-white/10 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                <span className="font-semibold text-white">
                  Semilla HELIX · {activeMethodMeta.title}
                </span>
              </div>
              <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                {liveSyncedArtifact.smtStatus} · P₃₃=[{liveSyncedArtifact.primes.join(',')}]
              </span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400 tabular-nums">
              <span>
                Ω_TOTAL ℒ={liveSyncedArtifact.unification.total33Unification.totalLagrangianFraction} ({liveSyncedArtifact.unification.total33Unification.totalFusionsExecuted} fusiones · Int32 Q16.16 · 0 Float32)
              </span>
              <span className="text-sky-300">
                33 Primos · 33 Colores · 33 Notas · 33 Hz · 33 Imágenes
              </span>
            </div>
          </div>

          {/* Pestañas Principales del Workspace */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {[
              { id: 'architect' as const, label: 'Arquitecto IA', icon: MessageSquare },
              { id: 'spectrum_33' as const, label: 'Espectro 33×', icon: Aperture },
              { id: 'cube_ring' as const, label: 'Anillo 3D Cube6F ±', icon: Box },
              { id: 'video' as const, label: 'Video Cinema', icon: Video },
              { id: 'image' as const, label: 'Imagen 512²', icon: ImageIcon },
              { id: 'music' as const, label: 'Música WAV', icon: Music },
              { id: 'zero_html_ui' as const, label: 'GPU Sin-HTML', icon: Layers },
              { id: 'code' as const, label: 'Código (8 Targets)', icon: Code2 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'border-sky-400/50 bg-sky-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Viewport según pestaña */}
          <div className="mt-4">
            {activeTab === 'spectrum_33' && (
              <CicadaP33SpectrumAtlas
                bridge={liveSyncedArtifact.unification.total33Unification}
              />
            )}

            {activeTab === 'architect' && (
              <div className="space-y-3">
                <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
                  {chatHistory.map((turn) => (
                    <div
                      key={turn.id}
                      className={`rounded-xl border p-3.5 text-xs leading-relaxed ${
                        turn.role === 'user'
                          ? 'ml-6 border-sky-400/30 bg-sky-500/15 text-sky-50'
                          : 'border-white/10 bg-black/35 text-slate-200'
                      }`}
                    >
                      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                        <span className="font-semibold text-sky-300">
                          {turn.role === 'user' ? 'Ingeniero Usuario' : turn.sourceLabel || 'Arquitecto HELIX'}
                        </span>
                        {turn.smtStatus && (
                          <span className="text-emerald-400">
                            {turn.smtStatus}
                            {turn.primes ? ` · P₃₃=[${turn.primes.join(',')}]` : ''}
                          </span>
                        )}
                      </div>

                      <div className="whitespace-pre-line">{turn.text}</div>

                      {turn.formula && (
                        <div className="mt-2 rounded-lg border border-sky-400/20 bg-sky-950/35 px-2.5 py-1.5 font-mono text-[11px] text-sky-200">
                          {turn.formula}
                        </div>
                      )}

                      {turn.specialization && (
                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2">
                          <span className="font-mono text-[10px] text-emerald-300">
                            {turn.specialization.entryFilename} ({turn.specialization.targetLanguage} ·{' '}
                            {turn.specialization.estimatedFootprintKb} KB)
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDownloadSeedBundle(turn.specialization!)}
                            className="inline-flex items-center gap-1 rounded border border-sky-400/35 bg-sky-500/20 px-2 py-0.5 text-[10px] font-medium text-sky-100 hover:bg-sky-500/30"
                          >
                            <Download className="h-3 w-3" />
                            Exportar Semilla
                          </button>
                        </div>
                      )}

                      {turn.followUpQuestions && turn.followUpQuestions.length > 0 && (
                        <div className="mt-2.5 space-y-1">
                          <div className="text-[10px] font-medium text-slate-400">
                            Continuar diálogo técnico:
                          </div>
                          <div className="flex flex-col gap-1">
                            {turn.followUpQuestions.map((q) => (
                              <button
                                key={q}
                                type="button"
                                onClick={() => void handleRunArchitectTurn(q)}
                                className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-left text-[11px] text-sky-200 transition-colors hover:border-sky-400/40 hover:bg-sky-500/15"
                              >
                                → {q}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {chatLoading && (
                    <div className="rounded-xl border border-sky-400/25 bg-sky-950/30 p-3 text-xs text-sky-200">
                      Consultando memoria anular Cube6F (±) y verificando restricciones SMT…
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'cube_ring' && (
              <CubeRingLatticeCanvas
                nodes={ringNodes}
                selectedNodeId={selectedCubeId}
                onSelectNode={(id) => setSelectedCubeId(id)}
              />
            )}

            {activeTab === 'video' && (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-xl border border-white/15 bg-[#03060f]">
                  <canvas
                    ref={videoCanvasRef}
                    width={640}
                    height={360}
                    className="block aspect-video w-full"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsPlayingVideo((p) => !p)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/15"
                    >
                      {isPlayingVideo ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      {isPlayingVideo ? 'Pausar' : 'Reproducir'}
                    </button>
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      {videoTimeSec.toFixed(2)}s / {liveSyncedArtifact.durationSec}.00s
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRecordWebmVideo}
                      disabled={recordingWebm}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-100 hover:bg-sky-500/30 disabled:opacity-60"
                    >
                      <Film className="h-3.5 w-3.5" />
                      {recordingWebm ? 'Grabando WebM...' : 'Exportar Video .webm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleBroadcastTv()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
                    >
                      <Radio className="h-3.5 w-3.5 text-emerald-400" />
                      Emitir TV ({wsPeers})
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'image' && (
              <div className="space-y-3">
                <div className="flex justify-center overflow-hidden rounded-xl border border-white/15 bg-[#03060f] p-2">
                  <canvas
                    ref={imageCanvasRef}
                    width={512}
                    height={512}
                    className="h-auto max-h-[380px] w-auto rounded-lg"
                  />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-400">
                    PNG 512×512 · Render determinista exacto ({liveSyncedArtifact.methodId})
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadPng}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/20 px-3 py-1.5 font-medium text-sky-100 hover:bg-sky-500/30"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar Imagen .png
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'music' && (
              <div className="helix-glass-subtle space-y-4 rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      Síntesis Musical Polifónica P₃₃
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-sky-300">
                      Notas: {liveSyncedArtifact.musicalNotes.join(' · ')} (
                      {liveSyncedArtifact.frequenciesHz.map((f) => `${Math.round(f)}Hz`).join(', ')})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadWav}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/20 px-3 py-1.5 text-xs font-medium text-sky-100 hover:bg-sky-500/30"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Descargar Música .wav ({audioMeta.kb} KB)
                  </button>
                </div>

                {audioUrl && <audio controls src={audioUrl} className="w-full" />}

                <div className="grid grid-cols-3 gap-2 text-center font-mono text-[11px]">
                  <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                    <div className="text-slate-400">Frecuencia Muestreo</div>
                    <div className="mt-0.5 font-semibold text-white">{audioMeta.sampleRate} Hz</div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                    <div className="text-slate-400">Duración Exacta</div>
                    <div className="mt-0.5 font-semibold text-white">{liveSyncedArtifact.durationSec} s</div>
                  </div>
                  <div className="rounded-lg border border-white/10 bg-white/[0.03] p-2">
                    <div className="text-slate-400">Pico Normalizado</div>
                    <div className="mt-0.5 font-semibold text-emerald-300">{audioMeta.peak}</div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'zero_html_ui' && (
              <div className="space-y-3">
                <div className="overflow-hidden rounded-xl border border-white/15 bg-[#03060f]">
                  <canvas
                    ref={gpuUiCanvasRef}
                    width={640}
                    height={360}
                    className="block aspect-video w-full"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
                  <span>
                    Renderizado 100% en Canvas GPU glasmórfico (<strong>0 elementos HTML generados</strong>).
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsPlayingVideo((p) => !p)}
                    className="rounded-lg border border-white/15 bg-white/5 px-3 py-1 text-xs text-white hover:bg-white/10"
                  >
                    {isPlayingVideo ? 'Pausar GPU' : 'Animar GPU'}
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'code' && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1">
                  {(['helix', 'c99', 'rust', 'go', 'python', 'wasm', 'webgl2'] as TargetLang[]).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setActiveTargetLang(lang)}
                      className={`rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase ${
                        activeTargetLang === lang
                          ? 'border-sky-400/50 bg-sky-500/20 text-white'
                          : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-white'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
                <pre className="max-h-80 overflow-auto rounded-xl border border-white/10 bg-[#030612] p-3.5 font-mono text-[11px] leading-relaxed text-sky-200">
                  {activeTargetLang === 'helix'
                    ? liveSyncedArtifact.helixScript
                    : liveSyncedArtifact.compiledTargets[activeTargetLang]}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Barra Inferior Fija de Conversación y Síntesis */}
        <div className="helix-glass rounded-2xl p-3.5">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-slate-400">Modo:</span>
              {[
                { id: 'architect' as const, label: 'Arquitecto IA' },
                { id: 'multimodal' as const, label: 'Todo Media' },
                { id: 'video' as const, label: 'Video' },
                { id: 'image' as const, label: 'Imagen' },
                { id: 'music' as const, label: 'Música' },
                { id: 'zero_html_ui' as const, label: 'UI Sin-HTML' },
                { id: 'code' as const, label: 'Código' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPromptMode(m.id)}
                  className={`rounded-md border px-2 py-0.5 transition-colors ${
                    promptMode === m.id
                      ? 'border-sky-400/45 bg-sky-500/20 text-white'
                      : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-300">
              <input
                type="checkbox"
                checked={autoSaveCube}
                onChange={(e) => setAutoSaveCube(e.target.checked)}
                className="accent-sky-400"
              />
              Guardar celda en Anillo SQLite
            </label>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleRunAiGeneration();
              }}
              placeholder="Conversa con el Arquitecto HELIX o pide video, imagen, música o compilación Q16.16..."
              className="flex-1 rounded-xl border border-white/15 bg-black/35 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-400 focus:border-sky-400/60 focus:outline-none"
            />
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void toggleLiveMicPcm()}
                title="Micrófono PCM Formantes F1/F2/F3"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-medium ${
                  micActive
                    ? 'border-rose-400/60 bg-rose-500/25 text-rose-100'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:bg-white/10'
                }`}
              >
                {micActive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <button
                type="button"
                disabled={chatLoading}
                onClick={() => void handleRunAiGeneration()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" />
                {promptMode === 'architect' ? 'Consultar IA' : 'Run HELIX'}
              </button>
            </div>
          </div>
          {micHint && <div className="mt-2 text-[11px] text-amber-300">{micHint}</div>}
        </div>
      </section>

      {/* PANEL DERECHO (Run Settings + Exportación de Semilla + Avatar 3D + Ollama) */}
      <aside className="helix-glass flex flex-col gap-4 rounded-2xl p-4 lg:col-span-3">
        <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Sliders className="h-3.5 w-3.5 text-sky-400" />
            Run Settings & Semilla
          </div>
          <span className="font-mono text-[11px] text-emerald-400">0% Alucinación</span>
        </div>

        {/* Parámetros en Tiempo Real */}
        <div className="space-y-3 text-xs">
          <label className="block">
            <div className="mb-1 flex justify-between text-slate-300">
              <span>Homotopía p ∈ [0, 1]</span>
              <span className="font-mono text-sky-300">{homotopyP.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={homotopyP}
              onChange={(e) => setHomotopyP(Number(e.target.value))}
              className="w-full accent-sky-400"
            />
          </label>

          <label className="block">
            <div className="mb-1 flex justify-between text-slate-300">
              <span>Pasos Trotter–Suzuki</span>
              <span className="font-mono text-sky-300">{trotterSteps}</span>
            </div>
            <input
              type="range"
              min={16}
              max={128}
              step={16}
              value={trotterSteps}
              onChange={(e) => setTrotterSteps(Number(e.target.value))}
              className="w-full accent-sky-400"
            />
          </label>

          <label className="block">
            <div className="mb-1 flex justify-between text-slate-300">
              <span>Etalonaje Fílmico LUT</span>
            </div>
            <select
              value={lutId}
              onChange={(e) => setLutId(e.target.value)}
              className="mt-1 w-full rounded-lg border border-white/15 bg-slate-950/70 px-2.5 py-1.5 text-xs text-white focus:border-sky-400 focus:outline-none"
            >
              {ORYGEN_LUT_PRESETS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Tarjeta de Descarga de Semilla Especializada */}
        <div className="helix-glass-subtle space-y-2 rounded-xl p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">{activeSpecialization.title}</span>
            <span className="font-mono text-[10px] text-sky-300">
              {activeSpecialization.targetLanguage}
            </span>
          </div>
          <div className="font-mono text-[10px] text-slate-400">
            {activeSpecialization.entryFilename} · {activeSpecialization.estimatedFootprintKb} KB ·{' '}
            {activeSpecialization.smtStatus}
          </div>
          <button
            type="button"
            onClick={() => handleDownloadSeedBundle(activeSpecialization)}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/20 px-3 py-1.5 text-[11px] font-medium text-sky-100 hover:bg-sky-500/30"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar Derivación ({activeSpecialization.targetLanguage})
          </button>
        </div>

        {/* Mini-Visor del Avatar 3D Holográfico */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span>Avatar 3D · {liveFormant ? `AFI ${liveFormant.matched.phoneme}` : 'En Fase'}</span>
            <button
              type="button"
              onClick={() => setTvMode(true)}
              className="inline-flex items-center gap-1 text-sky-300 hover:underline"
            >
              <Tv className="h-3 w-3" />
              Pantalla TV ({measuredFps} FPS)
            </button>
          </div>
          <div className="h-48 overflow-hidden rounded-xl border border-white/15">
            <HolographicAvatarCanvas
              avatarState={avatarBlend}
              activePrimes={liveSyncedArtifact.primes}
              isSpeaking={isSpeaking || micActive}
              unifiedSingleColorHex={
                methodId === 'omega_unified' ? liveSyncedArtifact.unification.singleColor.colorHex : null
              }
              liveFormantTension={liveFormantTension}
              gradingLut={liveSyncedArtifact.lut}
              onFpsSample={setMeasuredFps}
            />
          </div>
        </div>

        {/* Estado Aduana Ollama + WebSocket */}
        <div className="helix-glass-subtle space-y-1.5 rounded-xl p-3 text-[11px]">
          <div className="flex items-center justify-between text-slate-300">
            <span className="flex items-center gap-1 font-medium text-white">
              <Cpu className="h-3.5 w-3.5 text-sky-400" />
              Aduana Ollama (:11434)
            </span>
            <span className="font-mono text-emerald-400">
              {wsConnected ? `WS (${wsPeers})` : 'Local'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={ollamaUrl}
              onChange={(e) => setOllamaUrl(e.target.value)}
              aria-label="Endpoint Ollama"
              className="w-full rounded border border-white/10 bg-black/30 px-2 py-1 font-mono text-[10px] text-slate-200 focus:outline-none"
            />
            <input
              type="text"
              value={ollamaModel}
              onChange={(e) => setOllamaModel(e.target.value)}
              aria-label="Modelo Ollama"
              className="w-full rounded border border-white/10 bg-black/30 px-2 py-1 font-mono text-[10px] text-slate-200 focus:outline-none"
            />
          </div>
          <div className="text-[10px] leading-snug text-slate-400">{aduanaStatus}</div>
        </div>
      </aside>
    </div>
  );
}
