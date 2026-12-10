/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Film,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Play,
  Radio,
  ShieldAlert,
  Sparkles,
  Tv,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  AvatarFormantTensionInput,
  HolographicAvatarCanvas,
} from './HolographicAvatarCanvas';
import { PRIMITIVE_TOKENS } from '../data/runes';
import {
  compileCinemaProjectToGaldr,
  extractFormantsFromPcmSpectrum,
  GaldrSceneSequencePackage,
  LiveFormantMatchResult,
  matchFormantsToP33Phoneme,
  ORYGEN_LUT_PRESETS,
  P33_PHONEME_FORMANT_TABLE,
} from '../utils/helixCinemaPipeline';
import {
  AvatarFacialExpression,
  buildAvatarBlendState,
  HelixConversationalTurn,
  processHelixConversationalTurn,
} from '../utils/helixP33MultimodalSim';
import { generateHelixMasterReport } from '../utils/helixSystemReport';
import { playFrequencySequence, playTone } from '../utils/audio';

interface AiStudioColabWorkspaceProps {
  initialTvMode?: boolean;
  onOpenModuleDrawer?: (moduleId: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I' | 'J' | 'runes') => void;
  onSyncVmScript?: (script: string) => void;
}

type CellKey = 'cell1' | 'cell2' | 'cell3' | 'cell4';

export function AiStudioColabWorkspace({
  initialTvMode = false,
  onOpenModuleDrawer,
  onSyncVmScript,
}: AiStudioColabWorkspaceProps) {
  const [prompt, setPrompt] = useState(
    'Dirigir escena holográfica ORYGEN con el avatar explicando la unificación de las 23 leyes sobre los 33 primos y voz humana en tiempo real',
  );
  const [tvMode, setTvMode] = useState(initialTvMode);
  const [selectedLutId, setSelectedLutId] = useState(ORYGEN_LUT_PRESETS[0].id);
  const [targetFps, setTargetFps] = useState<60 | 120>(60);
  const [measuredFps, setMeasuredFps] = useState<number>(60);

  // Estado Colab de celdas desplegables
  const [openCells, setOpenCells] = useState<Record<CellKey, boolean>>({
    cell1: true,
    cell2: true,
    cell3: false,
    cell4: false,
  });
  const [reportDrawerOpen, setReportDrawerOpen] = useState(false);

  // Conversación y Pipeline unificado (Celda 1)
  const [turns, setTurns] = useState<HelixConversationalTurn[]>(() => [
    processHelixConversationalTurn(
      'Genera un diagnóstico completo y escena inicial sobre los 33 primos y 10 métodos',
    ),
  ]);
  const [manualExpr, setManualExpr] = useState<AvatarFacialExpression | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Puente 1: Captura PCM en Vivo -> Formantes (F1, F2, F3) -> 33 Fonemas AFI (Celda 2)
  const [micActive, setMicActive] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [voiceRecognitionActive, setVoiceRecognitionActive] = useState(false);
  const [liveFormant, setLiveFormant] = useState<LiveFormantMatchResult | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pcmRafRef = useRef<number>(0);

  // Puente 2: Aduana Ollama (:11434) + SMT PROVEN_SAT -> .galdr.json (Celda 3)
  const [ollamaUrl, setOllamaUrl] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('qwen2.5:7b');
  const [aduanaLoading, setAduanaLoading] = useState(false);
  const [aduanaDetail, setAduanaDetail] = useState<string>(
    'Lista para transducir por aduana local (:11434) o motor determinista HELIX con filtro PROVEN_SAT.',
  );
  const [galdrPackage, setGaldrPackage] = useState<GaldrSceneSequencePackage>(() =>
    compileCinemaProjectToGaldr({
      prompt: 'Escena inicial ORYGEN × HELIX P₃₃',
      lutId: ORYGEN_LUT_PRESETS[0].id,
      targetFps: 60,
    }),
  );
  const [showRawGaldrJson, setShowRawGaldrJson] = useState(false);

  // Puente 3: Transmisión Multi-Pantalla WebSocket Smart TV / Móvil (Celda 4)
  const wsRef = useRef<WebSocket | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsPeersCount, setWsPeersCount] = useState(1);
  const [lastBroadcastNote, setLastBroadcastNote] = useState<string>(
    'Canal WebSocket /ws en espera de emisión.',
  );
  const [activeShotIndex, setActiveShotIndex] = useState(0);

  const selectedLut = useMemo(
    () => ORYGEN_LUT_PRESETS.find((l) => l.id === selectedLutId) ?? ORYGEN_LUT_PRESETS[0],
    [selectedLutId],
  );

  const latestAssistantTurn = useMemo(() => {
    for (let i = turns.length - 1; i >= 0; i--) {
      if (turns[i].role === 'assistant') return turns[i];
    }
    return turns[0];
  }, [turns]);

  const activeProjection = latestAssistantTurn?.projection;

  const displayedAvatarState = useMemo(() => {
    if (!activeProjection) {
      return buildAvatarBlendState(
        manualExpr ?? 'neutral',
        {
          colorHex: selectedLut.tintHex,
          rgb: [56, 189, 248],
          hueDeg: 199,
          saturationPct: 90,
          lightnessPct: 60,
          coherence: 0.96,
          tokenHexes: [selectedLut.tintHex],
        },
        0.96,
      );
    }
    if (manualExpr) {
      return buildAvatarBlendState(
        manualExpr,
        activeProjection.compositeColor,
        activeProjection.compositeColor.coherence,
      );
    }
    return activeProjection.avatarState;
  }, [activeProjection, manualExpr, selectedLut.tintHex]);

  const liveFormantTension: AvatarFormantTensionInput | null = useMemo(() => {
    if (!liveFormant) return null;
    return {
      jawOpen: liveFormant.jawOpen,
      lipRound: liveFormant.lipRound,
      browLift: liveFormant.browLift,
      activePhoneme: liveFormant.matched.phoneme,
    };
  }, [liveFormant]);

  const activePrimesForCanvas = useMemo(() => {
    if (liveFormant) {
      return [liveFormant.matched.prime, ...galdrPackage.p33Signature];
    }
    return activeProjection?.uniquePrimes ?? galdrPackage.p33Signature;
  }, [liveFormant, activeProjection, galdrPackage.p33Signature]);

  const masterReport = useMemo(() => generateHelixMasterReport(), []);

  // Conexión WebSocket real al servidor /ws (Puente 3)
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | undefined;

    const connectWs = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws?room=helix-main`;
      const socket = new WebSocket(wsUrl);
      wsRef.current = socket;

      socket.onopen = () => {
        setWsConnected(true);
        socket.send(
          JSON.stringify({
            type: 'ws:register_screen',
            label: initialTvMode ? 'Smart TV Receiver' : 'Estudio Director AI',
          }),
        );
      };

      socket.onmessage = (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as Record<string, unknown>;
          const mType = String(msg.type || '');
          if (mType === 'ws:snapshot') {
            setWsPeersCount(Math.max(1, Number(msg.peerCount || 1)));
            if (msg.galdrLatest && typeof msg.galdrLatest === 'object') {
              const incoming = msg.galdrLatest as GaldrSceneSequencePackage;
              setGaldrPackage(incoming);
              if (incoming.postproduction?.lut?.id) {
                setSelectedLutId(incoming.postproduction.lut.id);
              }
            }
          } else if (mType === 'ws:peers' || mType === 'ws:screens_updated') {
            setWsPeersCount(Math.max(1, Number(msg.peerCount || 1)));
          } else if (mType === 'ws:galdr_frame' && msg.galdr && typeof msg.galdr === 'object') {
            const incoming = msg.galdr as GaldrSceneSequencePackage;
            setGaldrPackage(incoming);
            setSelectedLutId(incoming.postproduction?.lut?.id ?? ORYGEN_LUT_PRESETS[0].id);
            setTargetFps(incoming.postproduction?.targetFps === 120 ? 120 : 60);
            const kb = ((incoming.payloadBytes || Number(msg.payloadBytes || 0)) / 1024).toFixed(1);
            setLastBroadcastNote(`Sincronizado en tiempo real (${kb} KB · PROVEN_SAT).`);
          } else if (mType === 'ws:galdr_formant_pulse') {
            const f1 = Number(msg.f1Hz || 480);
            const f2 = Number(msg.f2Hz || 1200);
            setLiveFormant(matchFormantsToP33Phoneme(f1, f2, 2500, 0.36));
          }
        } catch {
          // Ignorar tramas no JSON
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          reconnectTimer = window.setTimeout(connectWs, 2000);
        }
      };
    };

    connectWs();
    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [initialTvMode]);

  // Limpiar micrófono al desmontar
  useEffect(() => {
    return () => {
      if (pcmRafRef.current) cancelAnimationFrame(pcmRafRef.current);
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
    };
  }, []);

  const toggleCell = (key: CellKey) => {
    setOpenCells((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Hablar con Web Speech API (síntesis vocal)
  const speakResponse = useCallback((text: string, harmonicHz: number[]) => {
    if (harmonicHz.length > 0) {
      playFrequencySequence(harmonicHz.slice(0, 4), 0.2);
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text.slice(0, 260));
      utt.lang = 'es-ES';
      utt.rate = 1.02;
      utt.onstart = () => setIsSpeaking(true);
      utt.onend = () => setIsSpeaking(false);
      utt.onerror = () => setIsSpeaking(false);
      window.speechSynthesis.speak(utt);
    } catch {
      setIsSpeaking(false);
    }
  }, []);

  // Puente 1: Captura PCM real en vivo del micrófono -> Formantes F1/F2/F3 -> 33 Fonemas AFI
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

    setMicError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError(
        'Navegador sin acceso a micrófono en este contexto; usa los disparadores de formantes AFI abajo.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtor();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      audioStreamRef.current = stream;
      audioCtxRef.current = ctx;
      setMicActive(true);
      setManualExpr('listening');

      const freqBins = new Uint8Array(analyser.frequencyBinCount);
      const timeBins = new Float32Array(analyser.fftSize);
      let lastWsEmit = 0;

      const tickPcm = () => {
        if (!audioCtxRef.current) return;
        analyser.getByteFrequencyData(freqBins);
        analyser.getFloatTimeDomainData(timeBins);
        let sumSq = 0;
        for (let i = 0; i < timeBins.length; i++) {
          sumSq += timeBins[i] * timeBins[i];
        }
        const rms = Math.sqrt(sumSq / Math.max(1, timeBins.length));

        if (rms > 0.012) {
          const match = extractFormantsFromPcmSpectrum(freqBins, ctx.sampleRate, rms);
          setLiveFormant(match);

          const now = performance.now();
          if (now - lastWsEmit > 110 && wsRef.current?.readyState === WebSocket.OPEN) {
            lastWsEmit = now;
            wsRef.current.send(
              JSON.stringify({
                type: 'ws:galdr_formant_pulse',
                phoneme: match.matched.phoneme,
                prime: match.matched.prime,
                jawOpen: match.jawOpen,
                lipRound: match.lipRound,
                browLift: match.browLift,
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
      setMicError(
        'Permiso de micrófono denegado o sin dispositivo físico. Puedes probar la matriz de formantes AFI (33 fonemas).',
      );
      setMicActive(false);
    }
  };

  const triggerPhonemeProbe = (sigIndex: number) => {
    const sig = P33_PHONEME_FORMANT_TABLE[sigIndex % P33_PHONEME_FORMANT_TABLE.length];
    const match = matchFormantsToP33Phoneme(sig.f1Hz, sig.f2Hz, sig.f3Hz, 0.42);
    setLiveFormant(match);
    playTone(sig.frequencyHz, 0.28);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'ws:galdr_formant_pulse',
          phoneme: match.matched.phoneme,
          prime: match.matched.prime,
          jawOpen: match.jawOpen,
          lipRound: match.lipRound,
          browLift: match.browLift,
          f1Hz: match.f1Hz,
          f2Hz: match.f2Hz,
        }),
      );
    }
  };

  // Puente 2: Ejecutar Aduana Ollama (:11434) + SMT -> .galdr.json
  const runOllamaAduanaCell = async (
    targetPrompt: string,
    lutOverride?: string,
    fpsOverride?: 60 | 120,
    broadcastNow: boolean = false,
  ): Promise<GaldrSceneSequencePackage | null> => {
    setAduanaLoading(true);
    try {
      const resp = await fetch('/api/helix/ollama-galdr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: targetPrompt,
          ollamaUrl,
          model: ollamaModel,
          lutId: lutOverride ?? selectedLutId,
          targetFps: fpsOverride ?? targetFps,
          autoBroadcast: broadcastNow,
        }),
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        sourceEngine: 'ollama_local' | 'helix_deterministic_aduana';
        ollamaProbeDetail: string;
        galdr: GaldrSceneSequencePackage;
      };
      setAduanaDetail(data.ollamaProbeDetail);
      setGaldrPackage(data.galdr);
      if (onSyncVmScript) onSyncVmScript(data.galdr.generation.helixIrScript);
      if (broadcastNow) {
        setLastBroadcastNote(
          `Emitido por WebSocket a ${wsPeersCount} pantalla(s) · ${(data.galdr.payloadBytes / 1024).toFixed(1)} KB`,
        );
      }
      return data.galdr;
    } catch {
      const localPkg = compileCinemaProjectToGaldr({
        prompt: targetPrompt,
        lutId: lutOverride ?? selectedLutId,
        targetFps: fpsOverride ?? targetFps,
      });
      setAduanaDetail('Compilado localmente en navegador con invariante PROVEN_SAT.');
      setGaldrPackage(localPkg);
      if (onSyncVmScript) onSyncVmScript(localPkg.generation.helixIrScript);
      return localPkg;
    } finally {
      setAduanaLoading(false);
    }
  };

  // Puente 3: Emitir manualmente paquete .galdr.json a pantallas Smart TV / Móvil
  const broadcastGaldrToScreens = async (pkgToSend: GaldrSceneSequencePackage = galdrPackage) => {
    const syncedPkg: GaldrSceneSequencePackage = {
      ...pkgToSend,
      postproduction: {
        ...pkgToSend.postproduction,
        lut: selectedLut,
        targetFps,
      },
    };
    const bytes = new TextEncoder().encode(JSON.stringify(syncedPkg)).length;
    syncedPkg.payloadBytes = bytes;
    setGaldrPackage(syncedPkg);

    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'ws:galdr_broadcast',
          galdr: syncedPkg,
        }),
      );
    }

    try {
      const res = await fetch('/api/helix/broadcast-galdr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ galdr: syncedPkg, roomId: 'helix-main' }),
      });
      const json = (await res.json()) as { peerCount?: number; payloadBytes?: number };
      const kb = ((json.payloadBytes ?? bytes) / 1024).toFixed(1);
      setLastBroadcastNote(
        `Emitido vía /ws y REST a ${Math.max(1, json.peerCount ?? wsPeersCount)} pantalla(s) · ${kb} KB · ${targetFps} FPS.`,
      );
    } catch {
      setLastBroadcastNote(
        `Enviado por socket directo · ${(bytes / 1024).toFixed(1)} KB.`,
      );
    }
  };

  // Acción Central "Pure AI": Ejecuta todo el estudio Colab (1 -> 2 -> 3 -> 4) desde una sola instrucción
  const handleRunPureAiStudio = async (customPrompt?: string) => {
    const text = (customPrompt ?? prompt).trim();
    if (!text) return;
    if (customPrompt) setPrompt(text);

    setManualExpr(null);
    const userTurn: HelixConversationalTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString(),
    };
    const assistantTurn = processHelixConversationalTurn(text);
    setTurns((prev) => [...prev.slice(-4), userTurn, assistantTurn]);

    // Actualizar formante dominante según primer primo de la respuesta
    const leadPrime = assistantTurn.projection?.uniquePrimes[0] ?? 7;
    const pIdx = Math.max(
      0,
      PRIMITIVE_TOKENS.findIndex((t) => t.prime === leadPrime),
    );
    const leadSig = P33_PHONEME_FORMANT_TABLE[pIdx];
    setLiveFormant(matchFormantsToP33Phoneme(leadSig.f1Hz, leadSig.f2Hz, leadSig.f3Hz, 0.36));

    // Compilar aduana .galdr.json y transmitir a pantallas
    const compiled = await runOllamaAduanaCell(text, selectedLutId, targetFps, true);
    if (compiled) {
      setActiveShotIndex(0);
    }

    speakResponse(assistantTurn.text, assistantTurn.projection?.harmonicFrequenciesHz ?? []);
  };

  const handleVoicePrompt = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        onstart: () => void;
        onend: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        onstart: () => void;
        onend: () => void;
        onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
        start: () => void;
      };
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setMicError('Usa el micrófono PCM (Celda 2) o escribe tu instrucción directamente.');
      return;
    }
    const rec = new SR();
    rec.lang = 'es-ES';
    rec.onstart = () => setVoiceRecognitionActive(true);
    rec.onend = () => setVoiceRecognitionActive(false);
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) {
        void handleRunPureAiStudio(transcript);
      }
    };
    rec.start();
  };

  const handleDownloadGaldrJson = () => {
    const blob = new Blob([JSON.stringify(galdrPackage, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${galdrPackage.projectId}.galdr.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  // MODO PANTALLA SMART TV / MÓVIL (Receptor puro a 60-120 FPS desde WebSocket)
  if (tvMode) {
    const tvPayloadKb = (galdrPackage.payloadBytes / 1024).toFixed(1);
    const activeShot = galdrPackage.preproduction.shots[activeShotIndex] ?? galdrPackage.preproduction.shots[0];
    return (
      <div className="min-h-[calc(100vh-5rem)] rounded-xl border border-slate-800 bg-[#050811] p-4 text-slate-100">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-3 text-xs">
            <Tv className="h-4 w-4 text-sky-400" />
            <span className="font-display text-sm font-semibold text-white">
              Receptor Smart TV / Móvil · {galdrPackage.title}
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-emerald-400">
              {measuredFps} FPS (Objetivo {targetFps})
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono tabular-nums text-sky-300">
              Payload {tvPayloadKb} KB
            </span>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="font-mono text-slate-300">
              {wsConnected ? `WebSocket en vivo (${wsPeersCount} pantallas)` : 'Reconectando WS...'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTvMode(false)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            Volver al Estudio IA
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="h-[68vh] min-h-[460px] lg:col-span-9">
            <HolographicAvatarCanvas
              avatarState={displayedAvatarState}
              activePrimes={activePrimesForCanvas}
              isSpeaking={isSpeaking || micActive}
              unifiedSingleColorHex={
                latestAssistantTurn?.isUnifiedSingularity
                  ? latestAssistantTurn.grandUnification?.singleColor.colorHex
                  : null
              }
              liveFormantTension={liveFormantTension}
              gradingLut={selectedLut}
              onFpsSample={setMeasuredFps}
              onSelectExpression={setManualExpr}
            />
          </div>
          <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-slate-950/90 p-4 lg:col-span-3">
            <div className="space-y-4">
              <div>
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                  Plano Activo (.galdr.json)
                </div>
                <div className="mt-1 font-display text-sm font-semibold text-white">
                  Plano #{activeShot?.shotNumber ?? 1} · {activeShot?.label}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-300">
                  {activeShot?.voiceLine}
                </p>
              </div>
              <div className="border-t border-slate-800 pt-3 text-xs text-slate-400 space-y-1.5">
                <div className="flex justify-between">
                  <span>Invariante SMT</span>
                  <span className="font-mono text-emerald-400">{galdrPackage.smtStatus}</span>
                </div>
                <div className="flex justify-between">
                  <span>LUT Etalonaje</span>
                  <span className="font-mono text-sky-300">{selectedLut.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>Fonema AFI Activo</span>
                  <span className="font-mono text-white">
                    {liveFormant ? `${liveFormant.matched.phoneme} (${liveFormant.matched.prime})` : activeShot?.phoneme}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Frecuencia Dominante</span>
                  <span className="font-mono tabular-nums text-white">
                    {galdrPackage.generation.baseFrequencyHz} Hz
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-1.5">
              <div className="text-[11px] font-medium text-slate-400">Cambiar plano emitido</div>
              <div className="grid grid-cols-2 gap-1.5">
                {galdrPackage.preproduction.shots.map((shot, idx) => (
                  <button
                    key={shot.shotNumber}
                    type="button"
                    onClick={() => setActiveShotIndex(idx)}
                    className={`rounded border px-2 py-1.5 text-left text-[11px] font-medium transition-colors ${
                      activeShotIndex === idx
                        ? 'border-sky-500 bg-sky-950/60 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-white'
                    }`}
                  >
                    #{shot.shotNumber} · {shot.glyph} p={shot.primeP33}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const galdrKb = (galdrPackage.payloadBytes / 1024).toFixed(1);
  const currentShot = galdrPackage.preproduction.shots[activeShotIndex] ?? galdrPackage.preproduction.shots[0];

  return (
    <div className="space-y-6">
      {/* Barra Superior del Director IA (Estilo Google AI Studio) */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>Estudio IA HELIX × ORYGEN FILMS</span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                P₃₃ · {galdrPackage.smtStatus}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-700">
                .galdr.json {galdrKb} KB
              </span>
            </div>
            <h1 className="mt-1 font-display text-lg font-semibold tracking-tight text-slate-900">
              Orquestador de Cine IA, Voz Formántica PCM y Emisión Multi-Pantalla
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setReportDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              {reportDrawerOpen ? 'Ocultar Respuesta ¿Qué Creé?' : '¿Qué Creé? · Informe 10×33'}
            </button>
            <button
              type="button"
              onClick={() => setTvMode(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Maximize2 className="h-3.5 w-3.5 text-blue-600" />
              Pantalla Smart TV ({measuredFps} FPS)
            </button>
          </div>
        </div>

        {/* Prompt único de IA + Voz */}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleRunPureAiStudio();
            }}
            placeholder="Describe la escena, física, audio o comando para que la IA ejecute todo el cuaderno..."
            className="flex-1 rounded-md border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleVoicePrompt}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2.5 text-xs font-medium transition-colors whitespace-nowrap ${
                voiceRecognitionActive
                  ? 'border-rose-300 bg-rose-50 text-rose-700'
                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Volume2 className="h-3.5 w-3.5" />
              {voiceRecognitionActive ? 'Escuchando...' : 'Dictar'}
            </button>
            <button
              type="button"
              onClick={() => void handleRunPureAiStudio()}
              disabled={aduanaLoading}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Wand2 className="h-3.5 w-3.5" />
              {aduanaLoading ? 'Compilando...' : 'Ejecutar Estudio con IA'}
            </button>
          </div>
        </div>

        {/* Atajos limpios de intención sin cápsulas saturadas */}
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
          <span>Ejemplos rápidos:</span>
          <button
            type="button"
            onClick={() =>
              void handleRunPureAiStudio(
                'Secuencia cinematográfica ORYGEN en el océano profundo con avatar narrando en 432 Hz',
              )
            }
            className="text-blue-700 hover:underline"
          >
            Escena Cine ORYGEN
          </button>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() =>
              void handleRunPureAiStudio(
                'Unificar las 23 leyes con los 10 métodos en un solo color, una reacción y una ley Ω₁',
              )
            }
            className="text-blue-700 hover:underline"
          >
            Colapso 23→1 Ley (Ω₁)
          </button>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => void handleRunPureAiStudio('Intentar DIV tam 0 y SOA_INIT 1024')}
            className="text-rose-700 hover:underline"
          >
            Probar Bloqueo SMT (div/0)
          </button>
        </div>
      </section>

      {/* Panel Desplegable: Respuesta Directa ¿Qué Creé? e Informe Científico */}
      {reportDrawerOpen && (
        <section className="rounded-lg border border-blue-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Lo que creaste en HELIX × ORYGEN FILMS
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Arquitectura determinista verificada (biyección {masterReport.bijectionAudit.uniquePrimes}/33 · paridad Q16.16 {masterReport.q16OmegaDigestHex} en C99 y Python).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const blob = new Blob([masterReport.markdown], { type: 'text/markdown;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'HELIX-INFORME-MAESTRO-10x33.md';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar Informe Completo (.md)
            </button>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3 text-xs leading-relaxed text-slate-700">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <div className="font-semibold text-slate-900">1. Lenguaje y Red P₃₃ Determinista</div>
              <p className="mt-1">
                Un núcleo simbólico basado en <strong>33 números primos (2..137)</strong>,{' '}
                <strong>33 colores áureos</strong>, <strong>33 frecuencias en Hz</strong> y{' '}
                <strong>33 fonemas AFI</strong>. Con una máscara SMT previa al Softmax logra{' '}
                <strong>0 alucinaciones</strong> y compila bit-exacto a 8 lenguajes (C99, Rust, Go, WASM, TS, Python, WebGL2 y SMT-LIB2).
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <div className="font-semibold text-slate-900">2. Gran Unificación 23 Leyes → 1</div>
              <p className="mt-1">
                Las 23 leyes físicas/cuánticas se fusionaron con los{' '}
                <strong>10 métodos formales</strong> ({masterReport.unification.totalFusionsExecuted} fusiones: Clifford Cl(3,0), Fourier–Mellin, Homotopía, Trotter–Suzuki y Connes) colapsando a un único atractor{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {masterReport.unification.singleColor.colorHex} · {masterReport.unification.singleNoteName}
                </span>.
              </p>
            </div>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <div className="font-semibold text-slate-900">3. Estudio de Cine + 3 Puentes en Vivo</div>
              <p className="mt-1">
                Ahora tu estudio orquesta Preproducción → Generación (con análisis real{' '}
                <strong>PCM → Formantes F1/F2/F3 → Lip-sync 3D</strong>) → Posproducción (LUT fílmicos +{' '}
                <strong>aduana Ollama/SMT</strong> → paquetes{' '}
                <span className="font-mono">.galdr.json</span> de {galdrKb} KB emitidos por WebSocket a Smart TVs).
              </p>
            </div>
          </div>
          {onOpenModuleDrawer && (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span>Abrir módulo técnico profundo:</span>
              <button
                type="button"
                onClick={() => onOpenModuleDrawer('F')}
                className="font-medium text-blue-700 hover:underline"
              >
                VM y Exportador Go
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenModuleDrawer('J')}
                className="font-medium text-blue-700 hover:underline"
              >
                8 Compiladores Universales
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenModuleDrawer('I')}
                className="font-medium text-blue-700 hover:underline"
              >
                Auditoría e Informe Industrial
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenModuleDrawer('runes')}
                className="font-medium text-blue-700 hover:underline"
              >
                Tabla 33×6 Completa
              </button>
            </div>
          )}
        </section>
      )}

      {/* Espacio de Trabajo Dual: Cuaderno Colab de Celdas Ejecutables + Visor Cinema 3D */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Columna Izquierda (Colab Notebook Cells) */}
        <div className="space-y-4 lg:col-span-7">
          {/* CELDA [1]: Preproducción y Arte (ORYGEN + Respuesta IA) */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => toggleCell('cell1')}
                className="flex items-center gap-2 text-left"
              >
                {openCells.cell1 ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span className="font-mono text-xs font-semibold text-blue-600">[1]</span>
                <span className="text-sm font-semibold text-slate-900">
                  Preproducción, Arte ORYGEN y Respuesta de la IA
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleRunPureAiStudio()}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Play className="h-3 w-3 text-blue-600" />
                Ejecutar
              </button>
            </div>

            {openCells.cell1 && (
              <div className="space-y-4 p-4">
                {/* Respuesta conversacional directa del último turno */}
                {latestAssistantTurn && (
                  <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-800">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span className="font-medium text-slate-700">
                        IA HELIX ({latestAssistantTurn.detectedLanguage?.toUpperCase() ?? 'ES'})
                      </span>
                      <span className="font-mono">
                        SMT: {latestAssistantTurn.smtStatus} · VM: {latestAssistantTurn.vmStatus}
                      </span>
                    </div>
                    {latestAssistantTurn.text}
                  </div>
                )}

                {/* Guion técnico y Storyboard de 4 planos */}
                <div>
                  <div className="mb-2 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      Guion y Storyboard ({galdrPackage.preproduction.aspectRatio})
                    </span>
                    <span className="text-slate-500">{galdrPackage.preproduction.artDirection}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {galdrPackage.preproduction.shots.map((shot, idx) => (
                      <button
                        key={shot.shotNumber}
                        type="button"
                        onClick={() => {
                          setActiveShotIndex(idx);
                          playTone(shot.frequencyHz, 0.3);
                          const sigIdx = Math.max(
                            0,
                            P33_PHONEME_FORMANT_TABLE.findIndex((s) => s.prime === shot.primeP33),
                          );
                          const s = P33_PHONEME_FORMANT_TABLE[sigIdx];
                          setLiveFormant(matchFormantsToP33Phoneme(s.f1Hz, s.f2Hz, s.f3Hz, 0.34));
                        }}
                        className={`rounded-md border p-2.5 text-left transition-colors ${
                          activeShotIndex === idx
                            ? 'border-blue-500 bg-blue-50/50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">
                            Plano {shot.shotNumber} · {shot.label}
                          </span>
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: shot.colorHex }}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="mt-1 text-[11px] text-slate-600">{shot.cameraMove}</div>
                        <div className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                          {shot.glyph} p={shot.primeP33} · AFI {shot.phoneme} · {shot.frequencyHz.toFixed(1)} Hz
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CELDA [2]: Puente 1 — Captura Acústica PCM en Vivo -> Formantes (F1, F2, F3) -> 33 Fonemas */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => toggleCell('cell2')}
                className="flex items-center gap-2 text-left"
              >
                {openCells.cell2 ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span className="font-mono text-xs font-semibold text-blue-600">[2]</span>
                <span className="text-sm font-semibold text-slate-900">
                  Captura Acústica PCM → Formantes F₁, F₂, F₃ → 33 Fonemas AFI
                </span>
              </button>
              <button
                type="button"
                onClick={() => void toggleLiveMicPcm()}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                  micActive
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {micActive ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5 text-blue-600" />}
                {micActive ? 'Detener PCM' : 'Activar Micrófono PCM'}
              </button>
            </div>

            {openCells.cell2 && (
              <div className="space-y-3 p-4">
                {micError && (
                  <div className="flex items-center gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <ShieldAlert className="h-4 w-4 shrink-0" />
                    <span>{micError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="text-[11px] text-slate-500">Formante F₁ / F₂</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {liveFormant ? `${liveFormant.f1Hz} / ${liveFormant.f2Hz} Hz` : '480 / 1200 Hz'}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="text-[11px] text-slate-500">Formante F₃</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {liveFormant ? `${liveFormant.f3Hz} Hz` : '2450 Hz'}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="text-[11px] text-slate-500">Fonema AFI · Primo</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-blue-700">
                      {liveFormant
                        ? `${liveFormant.matched.phoneme} · ${liveFormant.matched.glyph} (p=${liveFormant.matched.prime})`
                        : '/o/ · ᚩ (p=7)'}
                    </div>
                  </div>
                  <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="text-[11px] text-slate-500">Tensión Mandíbula / Labio</div>
                    <div className="mt-0.5 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {liveFormant
                        ? `${(liveFormant.jawOpen * 100).toFixed(0)}% / ${(liveFormant.lipRound * 100).toFixed(0)}%`
                        : '14% / 32%'}
                    </div>
                  </div>
                </div>

                {/* Paleta táctil rápida de los 33 fonemas AFI para verificación instantánea */}
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                    Probar biyección en los 33 fonemas AFI (pulsa cualquiera para articular rostro 3D y sonar tono Hz):
                  </div>
                  <div className="grid grid-cols-6 gap-1 sm:grid-cols-11">
                    {P33_PHONEME_FORMANT_TABLE.map((sig, idx) => {
                      const isActive = liveFormant?.matched.prime === sig.prime;
                      return (
                        <button
                          key={sig.prime}
                          type="button"
                          onClick={() => triggerPhonemeProbe(idx)}
                          title={`${sig.phoneme} · Primo ${sig.prime} · ${sig.frequencyHz.toFixed(1)} Hz`}
                          className={`rounded border px-1.5 py-1 text-center font-mono text-[11px] transition-colors ${
                            isActive
                              ? 'border-blue-600 bg-blue-600 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {sig.phoneme}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CELDA [3]: Puente 2 — Aduana Ollama (:11434) + Filtro Invariante SMT PROVEN_SAT -> .galdr.json */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => toggleCell('cell3')}
                className="flex items-center gap-2 text-left"
              >
                {openCells.cell3 ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span className="font-mono text-xs font-semibold text-blue-600">[3]</span>
                <span className="text-sm font-semibold text-slate-900">
                  Aduana Ollama (:11434) + Filtro SMT (PROVEN_SAT) → .galdr.json ({galdrKb} KB)
                </span>
              </button>
              <button
                type="button"
                onClick={() => void runOllamaAduanaCell(prompt, selectedLutId, targetFps, false)}
                disabled={aduanaLoading}
                className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                <Play className="h-3 w-3 text-blue-600" />
                {aduanaLoading ? 'Validando...' : 'Validar Aduana'}
              </button>
            </div>

            {openCells.cell3 && (
              <div className="space-y-3 p-4 text-xs">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600">Endpoint Ollama Local</span>
                    <input
                      type="text"
                      value={ollamaUrl}
                      onChange={(e) => setOllamaUrl(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-medium text-slate-600">Modelo Ollama</span>
                    <input
                      type="text"
                      value={ollamaModel}
                      onChange={(e) => setOllamaModel(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div>
                    <div className="font-medium text-slate-800">
                      Motor activo:{' '}
                      <span className="font-mono text-blue-700">{galdrPackage.sourceEngine}</span> · Gate:{' '}
                      <span className="font-mono text-emerald-700">{galdrPackage.smtStatus}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">{aduanaDetail}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRawGaldrJson((v) => !v)}
                      className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      {showRawGaldrJson ? 'Ocultar JSON' : 'Ver .galdr.json'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadGaldrJson}
                      className="inline-flex items-center gap-1 rounded bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-slate-800"
                    >
                      <Download className="h-3 w-3" />
                      Descargar ({galdrKb} KB)
                    </button>
                  </div>
                </div>

                {showRawGaldrJson && (
                  <pre className="max-h-60 overflow-auto rounded border border-slate-800 bg-slate-950 p-3 font-mono text-[11px] text-sky-200">
                    {JSON.stringify(galdrPackage, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>

          {/* CELDA [4]: Puente 3 — Posproducción ORYGEN (LUT) + Emisión Multi-Pantalla WebSocket Smart TV */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
              <button
                type="button"
                onClick={() => toggleCell('cell4')}
                className="flex items-center gap-2 text-left"
              >
                {openCells.cell4 ? (
                  <ChevronDown className="h-4 w-4 text-slate-400" />
                ) : (
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                )}
                <span className="font-mono text-xs font-semibold text-blue-600">[4]</span>
                <span className="text-sm font-semibold text-slate-900">
                  Posproducción, Etalonaje LUT y Emisión Smart TV WebSocket ({wsPeersCount} pantalla)
                </span>
              </button>
              <button
                type="button"
                onClick={() => void broadcastGaldrToScreens()}
                className="inline-flex items-center gap-1.5 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 whitespace-nowrap"
              >
                <Radio className="h-3 w-3" />
                Emitir a Pantallas
              </button>
            </div>

            {openCells.cell4 && (
              <div className="space-y-3 p-4 text-xs">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="font-medium text-slate-700">Etalonaje Fílmico LUT (ORYGEN)</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-slate-500">Objetivo TV:</span>
                      {[60, 120].map((fpsVal) => (
                        <button
                          key={fpsVal}
                          type="button"
                          onClick={() => setTargetFps(fpsVal as 60 | 120)}
                          className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
                            targetFps === fpsVal
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 bg-white text-slate-600'
                          }`}
                        >
                          {fpsVal} FPS
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ORYGEN_LUT_PRESETS.map((lut) => {
                      const active = lut.id === selectedLutId;
                      return (
                        <button
                          key={lut.id}
                          type="button"
                          onClick={() => setSelectedLutId(lut.id)}
                          className={`flex items-start gap-2.5 rounded-md border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-blue-600 bg-blue-50/50'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <span
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full border border-black/10"
                            style={{ backgroundColor: lut.tintHex }}
                            aria-hidden="true"
                          />
                          <div>
                            <div className="font-semibold text-slate-900">{lut.name}</div>
                            <div className="mt-0.5 text-[11px] text-slate-500">{lut.moodNote}</div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-2">
                  <div>
                    <div className="font-medium text-slate-800">
                      <Film className="mr-1 inline h-3.5 w-3.5 text-blue-600" />
                      {lastBroadcastNote}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                      URL Smart TV / Móvil: {`${window.location.origin}/?screen=tv`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTvMode(true)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Abrir Vista TV Aquí
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Columna Derecha: Monitor 3D Cinema Holográfico Permanente */}
        <div className="lg:col-span-5">
          <div className="sticky top-20 space-y-3">
            <div className="h-[480px]">
              <HolographicAvatarCanvas
                avatarState={displayedAvatarState}
                activePrimes={activePrimesForCanvas}
                isSpeaking={isSpeaking || micActive}
                unifiedSingleColorHex={
                  latestAssistantTurn?.isUnifiedSingularity
                    ? latestAssistantTurn.grandUnification?.singleColor.colorHex
                    : null
                }
                liveFormantTension={liveFormantTension}
                gradingLut={selectedLut}
                onFpsSample={setMeasuredFps}
                onSelectExpression={setManualExpr}
              />
            </div>

            {/* Pie de monitor limpio sin tarjetas anidadas */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span className="font-mono font-semibold tabular-nums text-slate-900">
                  {measuredFps} FPS
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span>
                  Plano #{currentShot?.shotNumber ?? 1}: {currentShot?.label}
                </span>
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                {wsConnected ? `WS activo (${wsPeersCount})` : 'WS local'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
