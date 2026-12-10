/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Mic,
  MicOff,
  Music,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PRIMITIVE_TOKENS } from '../data/runes';
import { playFrequencySequence, playTone } from '../utils/audio';
import {
  AvatarFacialExpression,
  buildAvatarBlendState,
  HelixConversationalTurn,
  P33MultimodalProjection,
  P33UnifiedSimulationReport,
  processHelixConversationalTurn,
  projectP33PrimesToAllModalities,
  runP33UnifiedSimulation,
} from '../utils/helixP33MultimodalSim';
import { generateHelixMasterReport } from '../utils/helixSystemReport';
import { HolographicAvatarCanvas } from './HolographicAvatarCanvas';

interface ConversationalAvatarViewProps {
  onOpenInVm: (script: string) => void;
  onOpenIn3DStudio: (script: string) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const QUICK_PROMPTS = [
  'Generar informe completo: 10 métodos y 33 primitivas',
  'Unificar las 23 leyes con Clifford, Trotter y Connes',
  'Desplegar nodo agente autónomo con telemetría a 432 Hz',
  'Intentar operación insegura DIV 0 y SOA_INIT 1024',
];

export function ConversationalAvatarView({
  onOpenInVm,
  onOpenIn3DStudio,
}: ConversationalAvatarViewProps) {
  const [turns, setTurns] = useState<HelixConversationalTurn[]>(() => [
    {
      id: 'welcome_p33',
      role: 'assistant',
      text: 'Interfaz neuro-simbólica HELIX lista sobre el subanillo de 33 primos. Puedes hablar o escribir una orden, probar un comando prohibido para verificar el bloqueo SMT o ejecutar la simulación unificada P₃₃.',
      timestamp: new Date().toLocaleTimeString(),
      detectedLanguage: 'es',
      projection: projectP33PrimesToAllModalities([2, 3, 5, 37, 137], 'verified_smile'),
      smtStatus: 'SAT',
      vmStatus: 'VERIFICADO',
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [chordAudioEnabled, setChordAudioEnabled] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechNotice, setSpeechNotice] = useState<string | null>(null);
  const [manualExpr, setManualExpr] = useState<AvatarFacialExpression | null>(
    null,
  );
  const [simReport, setSimReport] =
    useState<P33UnifiedSimulationReport | null>(null);
  const [unifiedSingularityMode, setUnifiedSingularityMode] = useState(true);
  const [showMasterReportPanel, setShowMasterReportPanel] = useState(true);

  const masterReport = useMemo(() => generateHelixMasterReport(), []);

  const spectralCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const speakTimerRef = useRef<number | null>(null);

  // Ejecutar la simulación unificada P_33 + Gran Unificación 23->1 tras el primer pintado del visor 3D
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const initialReport = runP33UnifiedSimulation();
      setSimReport(initialReport);
    }, 120);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return () => {
      if (speakTimerRef.current) window.clearTimeout(speakTimerRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignorar al desmontar
        }
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const latestAssistantTurn =
    [...turns].reverse().find((t) => t.role === 'assistant') ?? turns[0];

  const activeGrandUni =
    latestAssistantTurn?.grandUnification ?? simReport?.grandUnification ?? null;

  const isSingularityView =
    unifiedSingularityMode &&
    activeGrandUni !== null &&
    latestAssistantTurn?.vmStatus !== 'RECHAZADO';

  const activeProjection: P33MultimodalProjection =
    latestAssistantTurn?.projection ??
    simReport?.projection ??
    projectP33PrimesToAllModalities([2, 3, 5, 37, 137], 'neutral');

  const resolvedExpression: AvatarFacialExpression = isListening
    ? 'listening'
    : manualExpr ?? activeProjection.avatarState.expression;

  const displayedColorHex = isSingularityView
    ? activeGrandUni.singleColor.colorHex
    : activeProjection.compositeColor.colorHex;

  const displayedHueDeg = isSingularityView
    ? activeGrandUni.singleColor.hueDeg
    : activeProjection.compositeColor.hueDeg;

  const activeAvatarState = buildAvatarBlendState(
    resolvedExpression,
    {
      ...activeProjection.compositeColor,
      colorHex: displayedColorHex,
      hueDeg: displayedHueDeg,
      coherence: isSingularityView
        ? activeGrandUni.singleColor.phaseCoherence
        : activeProjection.compositeColor.coherence,
    },
    isSingularityView
      ? activeGrandUni.singleColor.phaseCoherence
      : activeProjection.compositeColor.coherence,
  );

  // Dibujar imagen espectral 96x96: monocroma de 1 solo color en modo Ω_1, o multifrecuencia en P_33
  useEffect(() => {
    const canvas = spectralCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = isSingularityView
      ? activeGrandUni.singleColorFieldWidth
      : activeProjection.spectralImageWidth;
    const h = isSingularityView
      ? activeGrandUni.singleColorFieldHeight
      : activeProjection.spectralImageHeight;
    const rgbaSource = isSingularityView
      ? activeGrandUni.singleColorFieldRgba
      : activeProjection.spectralImageRgba;

    canvas.width = w;
    canvas.height = h;
    const imgData = new ImageData(new Uint8ClampedArray(rgbaSource), w, h);
    ctx.putImageData(imgData, 0, 0);
  }, [activeProjection, activeGrandUni, isSingularityView]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [turns.length]);

  const speakResponseText = (text: string, chordHz: number[]) => {
    if (chordAudioEnabled && chordHz.length > 0) {
      playFrequencySequence(chordHz.slice(0, 5), 0.16);
    }

    if (speakTimerRef.current) {
      window.clearTimeout(speakTimerRef.current);
      speakTimerRef.current = null;
    }

    if (
      voiceReplyEnabled &&
      typeof window !== 'undefined' &&
      'speechSynthesis' in window
    ) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = 'es-ES';
        utterance.rate = 1.03;
        utterance.pitch = 1.0;
        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        window.speechSynthesis.speak(utterance);
        // Salvaguarda en navegadores donde onend no dispara tras cancelar
        speakTimerRef.current = window.setTimeout(
          () => setIsSpeaking(false),
          Math.min(12000, Math.max(2400, text.length * 62)),
        );
        return;
      } catch {
        // Fallback a pulso de sincronía labial temporal sin TTS
      }
    }

    setIsSpeaking(true);
    speakTimerRef.current = window.setTimeout(() => {
      setIsSpeaking(false);
    }, 2100);
  };

  const handleSendMessage = (rawMessage: string) => {
    const clean = rawMessage.trim();
    if (!clean) return;

    setManualExpr(null);
    setSpeechNotice(null);

    const userTurn: HelixConversationalTurn = {
      id: `usr_${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: new Date().toLocaleTimeString(),
    };

    const replyTurn = processHelixConversationalTurn(clean);
    if (replyTurn.isUnifiedSingularity) {
      setUnifiedSingularityMode(true);
    }
    setTurns((prev) => [...prev, userTurn, replyTurn]);
    setInputText('');

    speakResponseText(
      replyTurn.text,
      replyTurn.isUnifiedSingularity && replyTurn.grandUnification
        ? [replyTurn.grandUnification.singleFrequencyHz]
        : replyTurn.projection?.harmonicFrequenciesHz ?? [261.63, 392.44],
    );
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    handleSendMessage(inputText);
  };

  const handleToggleMic = () => {
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    if (typeof window === 'undefined') return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const RecCtor = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!RecCtor) {
      setSpeechNotice(
        'El micrófono Web Speech no está disponible en este navegador; usa el campo de texto.',
      );
      return;
    }

    try {
      const rec = new RecCtor();
      rec.lang = 'es-ES';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          handleSendMessage(transcript);
        }
      };
      rec.onerror = () => {
        setIsListening(false);
        setSpeechNotice(
          'No se pudo capturar audio del micrófono; puedes escribir tu mensaje directamente.',
        );
      };
      rec.onend = () => {
        setIsListening(false);
      };
      recognitionRef.current = rec;
      setSpeechNotice(null);
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setSpeechNotice('No fue posible iniciar el reconocimiento de voz.');
    }
  };

  const handleRunUnifiedSimulation = () => {
    setManualExpr('thinking');
    const report = runP33UnifiedSimulation(
      inputText.trim() || undefined,
    );
    setSimReport(report);
    setManualExpr(null);

    const summaryTurn: HelixConversationalTurn = {
      id: `sim_${Date.now()}`,
      role: 'assistant',
      text: `Simulación P₃₃ completada en ${report.elapsedMs} ms (${report.compilesEndToEnd ? 'COMPILA DE EXTREMO A EXTREMO' : 'CON OBSERVACIONES'}). El aprendiz neuronal en 33 primos redujo pérdida de ${report.p33NeuralModel.initialCrossEntropyLoss} a ${report.p33NeuralModel.finalCrossEntropyLoss} (-${report.p33NeuralModel.lossReductionPct}%). La factorización Gödel BigInt recuperó el ${report.godelRoundTripMatchRatePct}% de los factores primos y proyectó color ${report.projection.compositeColor.colorHex}, notas musicales, imagen 96×96 y WASM ||ψ||²=${report.wasmTransducer.normSq}.`,
      timestamp: new Date().toLocaleTimeString(),
      detectedLanguage: 'es',
      compiledScript: report.compiledSampleScript,
      projection: report.projection,
      smtStatus: report.smtNativeStatus,
      vmStatus: report.vmVerificationStatus,
    };

    setTurns((prev) => [...prev, summaryTurn]);
    speakResponseText(
      summaryTurn.text,
      report.projection.harmonicFrequenciesHz,
    );
  };

  const handleCollapse23Laws = () => {
    setUnifiedSingularityMode(true);
    handleSendMessage('Unificar las 23 leyes con Clifford, Trotter y Connes');
  };

  const handleDownloadMasterReport = () => {
    const blob = new Blob([masterReport.markdown], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'HELIX_Informe_10Metodos_33Primitivas.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const activeSet = new Set<number>(activeProjection.uniquePrimes);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Avatar Holográfico HELIX · 10 Métodos × 23 Leyes × 33 Primitivas P₃₃
          </h1>
          <p className="text-sm text-slate-600">
            Fusión exhaustiva de las 23 leyes (505 fusiones → 0 parejas restantes) mediante 10 métodos formales,
            acoplada a los 33 primos, 33 colores, 33 frecuencias Hz, 33 fonemas, 33 números y 33 notas musicales.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowMasterReportPanel((v) => !v)}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5 text-slate-600" />
            {showMasterReportPanel ? 'Ocultar Informe y Tabla 33' : 'Ver Informe y Tabla 33'}
          </button>
          <button
            type="button"
            onClick={handleDownloadMasterReport}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-blue-600" />
            Descargar Informe (.md)
          </button>
          <button
            type="button"
            onClick={handleCollapse23Laws}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Unificar 10 Métodos (Ω₁)
          </button>
          <button
            type="button"
            onClick={handleRunUnifiedSimulation}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            Simulación P₃₃ + Ω₁
          </button>
        </div>
      </div>

      {/* Área Principal: Avatar 3D + Proyección P33 / Singularidad a la izquierda | Chat + Resultados a la derecha */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Columna Izquierda: Avatar 3D y Singularidad Unificada / Proyección P33 */}
        <div className="space-y-5 lg:col-span-7">
          <div className="h-[430px] sm:h-[470px]">
            <HolographicAvatarCanvas
              avatarState={activeAvatarState}
              activePrimes={activeProjection.uniquePrimes}
              isSpeaking={isSpeaking}
              unifiedSingleColorHex={
                isSingularityView ? activeGrandUni.singleColor.colorHex : null
              }
              onSelectExpression={(expr) => setManualExpr(expr)}
            />
          </div>

          {/* Proyección Simultánea: Singularidad Única 23->1 vs Espectro 33 Primos */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  {isSingularityView
                    ? 'Singularidad Colapsada 23 → 1 (Un Color · Una Reacción · Una Ley)'
                    : 'Proyección Multimodal desde Factorización Prima P₃₃'}
                </h2>
                <p className="text-xs text-slate-500">
                  {isSingularityView
                    ? `${activeGrandUni.totalFusionsExecuted} fusiones (${activeGrandUni.pairwiseCombinationsCount} pares + ${activeGrandUni.hierarchicalRecombinationsCount} recombinaciones) · ${activeGrandUni.remainingUnmergedPairs} parejas restantes.`
                    : 'Un mismo producto de Gödel genera color compuesto, acorde musical Hz e imagen RGBA.'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {activeGrandUni && (
                  <button
                    type="button"
                    onClick={() => setUnifiedSingularityMode((v) => !v)}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
                  >
                    {unifiedSingularityMode ? 'Ver Espectro 33 Primos' : 'Colapsar a 1 Color (Ω₁)'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    isSingularityView
                      ? playTone(activeGrandUni.singleFrequencyHz, 0.45)
                      : playFrequencySequence(
                          activeProjection.harmonicFrequenciesHz,
                          0.22,
                        )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap"
                >
                  <Music className="h-3.5 w-3.5 text-blue-600" />
                  {isSingularityView
                    ? `Oír Tono Único (${activeGrandUni.singleFrequencyHz} Hz)`
                    : 'Escuchar Acorde P₃₃'}
                </button>
              </div>
            </div>

            {isSingularityView ? (
              <div className="mt-4 space-y-4">
                {/* Único Color + Única Reacción + Única Ley */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="flex items-center gap-3.5 sm:col-span-5">
                    <canvas
                      ref={spectralCanvasRef}
                      width={96}
                      height={96}
                      className="h-24 w-24 shrink-0 rounded-md border border-slate-200 bg-slate-950"
                      aria-label="Campo estacionario monocromático único de la Gran Unificación"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        1. Único Color Resultante
                      </div>
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-4 w-4 rounded-sm border border-slate-300 shrink-0"
                          style={{ backgroundColor: activeGrandUni.singleColor.colorHex }}
                        />
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {activeGrandUni.singleColor.colorHex}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-600">
                        RGB({activeGrandUni.singleColor.rgb.join(', ')}) ·{' '}
                        {activeGrandUni.singleColor.effectiveWavelengthNm} nm
                      </div>
                      <div className="font-mono text-[11px] text-slate-600">
                        Tono único: {activeGrandUni.singleNoteName} (
                        {activeGrandUni.singleFrequencyHz} Hz)
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 sm:col-span-7">
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        2. Única Reacción Resultante
                      </div>
                      <div className="mt-0.5 text-xs font-semibold text-slate-900">
                        {activeGrandUni.singleReaction.name}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                        {activeGrandUni.singleReaction.mechanism}
                      </p>
                      <div className="mt-1.5 font-mono text-[11px] text-slate-700">
                        det(F)={activeGrandUni.singleReaction.jacobianDetF} · Residuo [Hᵢ,Hⱼ]=
                        {activeGrandUni.singleReaction.commutatorResidueMean}
                      </div>
                    </div>

                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        3. Única Ley Unificada (BigInt P₃₃ + Q16.16)
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-semibold text-slate-900 break-words">
                        {activeGrandUni.singleLaw.unifiedEquation}
                      </div>
                      <div className="mt-1 font-mono text-[11px] text-slate-700">
                        L = {activeGrandUni.singleLaw.lagrangianExactFraction} ={' '}
                        {activeGrandUni.singleLaw.lagrangianExactDecimal}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-600">
                        Q16={activeGrandUni.singleLaw.q16Parity.fnv1aDigestHex} (
                        {activeGrandUni.singleLaw.q16Parity.finalXQ16},{' '}
                        {activeGrandUni.singleLaw.q16Parity.finalYQ16},{' '}
                        {activeGrandUni.singleLaw.q16Parity.finalZQ16})
                      </div>
                    </div>
                  </div>
                </div>

                {/* ¿Qué encontramos al mezclar las 23 leyes? */}
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs font-semibold text-slate-900">
                    ¿Qué emergió tras agotar las 505 fusiones de las 23 leyes?
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-slate-700">
                    {activeGrandUni.findings.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-12">
                  {/* Imagen Espectral 96x96 generada en memoria */}
                  <div className="flex items-center gap-3.5 sm:col-span-5">
                    <canvas
                      ref={spectralCanvasRef}
                      width={96}
                      height={96}
                      className="h-24 w-24 shrink-0 rounded-md border border-slate-200 bg-slate-950"
                      aria-label="Imagen espectral de interferencia sintetizada desde primos P33"
                    />
                    <div className="min-w-0 space-y-1">
                      <div className="text-xs font-semibold text-slate-900">
                        Imagen Espectral 96×96
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 truncate">
                        ∏ Gödel = {activeProjection.godelProductStr}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {activeProjection.godelBitLength} bits ·{' '}
                        {activeProjection.godelRoundTripValid
                          ? 'Factorización inversa exacta'
                          : 'Error de factorización'}
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <span
                          className="inline-block h-3.5 w-3.5 rounded-sm border border-slate-300"
                          style={{
                            backgroundColor: activeProjection.compositeColor.colorHex,
                          }}
                        />
                        <span className="font-mono text-[11px] font-medium text-slate-800">
                          {activeProjection.compositeColor.colorHex} ·{' '}
                          {activeProjection.compositeColor.hueDeg}°
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Notas musicales activas */}
                  <div className="sm:col-span-7">
                    <div className="mb-1.5 text-xs font-semibold text-slate-900">
                      Notas Musicales y Frecuencias Activas
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {activeProjection.musicalNotes.slice(0, 6).map((note) => (
                        <button
                          key={note.prime}
                          type="button"
                          onClick={() => playTone(note.frequencyHz, 0.32)}
                          className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-100"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: note.colorHex }}
                              />
                              <span className="font-mono text-xs font-semibold text-slate-900">
                                {note.noteName}
                              </span>
                            </div>
                            <div className="font-mono text-[10px] text-slate-500">
                              p={note.prime} · {note.frequencyHz.toFixed(1)} Hz
                            </div>
                          </div>
                          <span className="font-serif text-sm text-slate-700">
                            {note.glyph}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Matriz Completa de 33 Primos, 33 Colores y 33 Frecuencias */}
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500">
                    <span>Subanillo completo P₃₃ (33 primos · 33 colores · 33 tonos)</span>
                    <span>Pulsa cualquier primo para oír su tono</span>
                  </div>
                  <div className="grid grid-cols-11 gap-1 sm:grid-cols-11">
                    {PRIMITIVE_TOKENS.map((tok) => {
                      const isActive = activeSet.has(tok.prime);
                      return (
                        <button
                          key={tok.prime}
                          type="button"
                          onClick={() => playTone(tok.frequencyHz, 0.28)}
                          title={`${tok.glyph} (${tok.osTag}) · Primo ${tok.prime} · ${tok.frequencyHz.toFixed(1)} Hz · ${tok.colorHex}`}
                          className={`flex flex-col items-center rounded border py-1 text-center transition-transform hover:scale-105 ${
                            isActive
                              ? 'border-slate-900 ring-1 ring-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
                          }`}
                        >
                          <span
                            className="mb-0.5 block h-1.5 w-4 rounded-sm"
                            style={{ backgroundColor: tok.colorHex }}
                          />
                          <span className="font-mono text-[10px] font-semibold leading-none">
                            {tok.prime}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        {/* Columna Derecha: Conversación Voz/Texto + Resultados de la Simulación */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* Panel de Conversación */}
          <section className="flex flex-col rounded-lg border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Conversación Directa con HELIX
                </h2>
                <p className="text-xs text-slate-500">
                  Habla o escribe órdenes en lenguaje natural.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const next = !voiceReplyEnabled;
                    setVoiceReplyEnabled(next);
                    if (!next && typeof window !== 'undefined' && 'speechSynthesis' in window) {
                      window.speechSynthesis.cancel();
                      setIsSpeaking(false);
                    }
                  }}
                  title={voiceReplyEnabled ? 'Silenciar voz' : 'Activar voz'}
                  className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    voiceReplyEnabled
                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {voiceReplyEnabled ? (
                    <Volume2 className="h-3.5 w-3.5" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                  Voz
                </button>
                <button
                  type="button"
                  onClick={() => setChordAudioEnabled((v) => !v)}
                  title="Acordes P33 por respuesta"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors ${
                    chordAudioEnabled
                      ? 'border-blue-200 bg-blue-50 text-blue-800'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  <Music className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Mensajes */}
            <div className="max-h-[290px] space-y-3 overflow-y-auto p-4">
              {turns.map((turn) => {
                const isUser = turn.role === 'user';
                const blocked = turn.vmStatus === 'RECHAZADO';
                return (
                  <div
                    key={turn.id}
                    className={`rounded-lg border p-3 text-xs leading-relaxed ${
                      isUser
                        ? 'ml-8 border-blue-200 bg-blue-50 text-slate-900'
                        : blocked
                          ? 'mr-2 border-red-200 bg-red-50 text-slate-900'
                          : 'mr-2 border-slate-200 bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500">
                      <span>{isUser ? 'Tú' : 'HELIX IA'}</span>
                      <span className="font-mono">{turn.timestamp}</span>
                    </div>
                    <p>{turn.text}</p>

                    {!isUser && turn.compiledScript && (
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 pt-2">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold">
                          {blocked ? (
                            <ShieldAlert className="h-3.5 w-3.5 text-red-600" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                          )}
                          {turn.smtStatus} · {turn.vmStatus}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenInVm(turn.compiledScript!)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                          >
                            Abrir en VM
                            <ExternalLink className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenIn3DStudio(turn.compiledScript!)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-700 hover:underline"
                          >
                            Ver 3D
                            <ExternalLink className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={chatEndRef} />
            </div>

            {/* Sugerencias rápidas */}
            <div className="border-t border-slate-100 px-4 py-2">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSendMessage(q)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 text-left"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            {/* Barra de entrada texto + micrófono */}
            <form
              onSubmit={handleSubmitForm}
              className="border-t border-slate-200 p-3"
            >
              {speechNotice && (
                <p className="mb-2 text-[11px] text-amber-700">{speechNotice}</p>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleToggleMic}
                  title={isListening ? 'Detener micrófono' : 'Hablar por micrófono'}
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border transition-colors ${
                    isListening
                      ? 'border-red-500 bg-red-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {isListening ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={
                    isListening
                      ? 'Escuchando voz en español...'
                      : 'Pídele algo a HELIX (ej. física 432 Hz)...'
                  }
                  className="h-9 min-w-0 flex-1 rounded-md border border-slate-300 px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-slate-900 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
                >
                  <Send className="h-3.5 w-3.5" />
                  Enviar
                </button>
              </div>
            </form>
          </section>

          {/* Resultados Experimentales de la Simulación Unificada P33 */}
          {simReport && (
            <section className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-blue-600 shrink-0" />
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    {simReport.scientificVerdict.title}
                  </h2>
                </div>
                <span
                  className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    simReport.compilesEndToEnd
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-amber-50 text-amber-700'
                  }`}
                >
                  {simReport.compilesEndToEnd ? 'COMPILADO OK' : 'REVISAR'}
                </span>
              </div>

              {/* Cifras medidas reales de la simulación */}
              <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-md bg-slate-50 p-2.5">
                  <div className="text-[11px] text-slate-500">
                    Red P₃₃ (Entropía Cruzada)
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">
                    {simReport.p33NeuralModel.initialCrossEntropyLoss} →{' '}
                    {simReport.p33NeuralModel.finalCrossEntropyLoss} (-
                    {simReport.p33NeuralModel.lossReductionPct}%)
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-2.5">
                  <div className="text-[11px] text-slate-500">
                    Validez SMT P₃₃ vs Libre
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">
                    {simReport.p33NeuralModel.smtConstrainedValidityPct}% vs{' '}
                    {simReport.p33NeuralModel.unconstrainedPrimeValidityPct}%
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-2.5">
                  <div className="text-[11px] text-slate-500">
                    Transformer 4-Capas
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">
                    CFG+SMT {simReport.deepTransformerCfgSmtRate} · Libre{' '}
                    {simReport.deepTransformerFreeRate}
                  </div>
                </div>
                <div className="rounded-md bg-slate-50 p-2.5">
                  <div className="text-[11px] text-slate-500">
                    WASM + Q16.16 + Pauli-SoA
                  </div>
                  <div className="mt-0.5 font-mono font-semibold text-slate-900">
                    {simReport.wasmTransducer.wasmByteLength} B ·{' '}
                    {simReport.q16ParityDigestHex}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-2 text-xs text-slate-700">
                <div>
                  <div className="font-semibold text-slate-900">
                    Comprobado en ejecución real ({simReport.elapsedMs} ms):
                  </div>
                  <ul className="mt-1 list-disc space-y-1 pl-4">
                    {simReport.scientificVerdict.confirmedCapabilities.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="font-semibold text-slate-900">
                    Límites matemáticos observados:
                  </div>
                  <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-600">
                    {simReport.scientificVerdict.observedBoundaries.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Informe Científico-Técnico Completo: Qué Creamos + Métodos 6-10 + Matriz Biyectiva 33 Primitivas */}
      {showMasterReportPanel && (
        <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                {masterReport.title}
              </h2>
              <p className="text-xs text-slate-600">
                Biyección verificada: {masterReport.bijectionAudit.uniqueNumbers} números ·{' '}
                {masterReport.bijectionAudit.uniquePrimes} primos P₃₃ ·{' '}
                {masterReport.bijectionAudit.uniqueColors} colores ·{' '}
                {masterReport.bijectionAudit.uniqueFrequencies} frecuencias Hz ·{' '}
                {masterReport.bijectionAudit.uniquePhonemes} fonemas ·{' '}
                {masterReport.bijectionAudit.mappedMusicalNotes} notas musicales.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadMasterReport}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar Informe (.md)
            </button>
          </div>

          {/* 1. Inventario de Qué Hemos Creado */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {masterReport.architectureModules.map((mod) => (
              <div
                key={mod.moduleName}
                className="rounded-md border border-slate-200 bg-slate-50 p-3"
              >
                <div className="text-xs font-semibold text-slate-900">
                  {mod.moduleName}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600">
                  {mod.role}
                </p>
                <div className="mt-2 font-mono text-[10px] font-medium text-blue-700">
                  {mod.metric}
                </div>
              </div>
            ))}
          </div>

          {/* 2. Métodos Avanzados 6 a 10 Medidos */}
          <div>
            <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-700">
              Resultados de los Métodos Avanzados 6–10 (Clifford · Fourier–Mellin · Homotopía · Trotter–Suzuki · Connes)
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
                <div className="font-semibold text-slate-900">6. Álgebra de Clifford Cl(3,0)</div>
                <div className="mt-1 font-mono text-[11px] text-slate-700">
                  ||M|| = {masterReport.unification.tenMethodsSummary.method6Clifford.totalMultivectorNorm}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  escalar={masterReport.unification.tenMethodsSummary.method6Clifford.scalarGrade0} · ||B||=
                  {masterReport.unification.tenMethodsSummary.method6Clifford.bivectorNorm}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
                <div className="font-semibold text-slate-900">7. Dual Fourier–Mellin P₃₃</div>
                <div className="mt-1 font-mono text-[11px] text-slate-700">
                  Pico en p = {masterReport.unification.tenMethodsSummary.method7FourierMellin.dualPeakPrimeP33}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  Parseval err={masterReport.unification.tenMethodsSummary.method7FourierMellin.parsevalConservationError}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
                <div className="font-semibold text-slate-900">8. Homotopía p∈[0,1]</div>
                <div className="mt-1 font-mono text-[11px] text-slate-700">
                  Puente continuo: {masterReport.unification.tenMethodsSummary.method8Homotopy.continuousBridgeNoSingularity ? 'Sin singularidad' : 'Revisar'}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  res máx={masterReport.unification.tenMethodsSummary.method8Homotopy.maxResidual}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
                <div className="font-semibold text-slate-900">9. Splitting Trotter–Suzuki</div>
                <div className="mt-1 font-mono text-[11px] text-slate-700">
                  ||Ψ|| = {masterReport.unification.tenMethodsSummary.method9TrotterSuzuki.finalStateNorm}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  [A,B]={masterReport.unification.tenMethodsSummary.method9TrotterSuzuki.commutatorABNorm} · err=
                  {masterReport.unification.tenMethodsSummary.method9TrotterSuzuki.unitaryDrift}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
                <div className="font-semibold text-slate-900">10. Triple Espectral Connes</div>
                <div className="mt-1 font-mono text-[11px] text-slate-700">
                  Tr(f(D/Λ)) = {masterReport.unification.tenMethodsSummary.method10ConnesNcg.spectralActionTrace}
                </div>
                <div className="font-mono text-[10px] text-slate-500">
                  d(2,137) = {masterReport.unification.tenMethodsSummary.method10ConnesNcg.connesSpectralDistanceP2ToP137}
                </div>
              </div>
            </div>
          </div>

          {/* 3. Tabla Completa de las 33 Primitivas: Números, Primos, Colores, Frecuencias, Fonemas y Notas */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                Base Completa de 33 Primitivas P₃₃ (33 Números · 33 Primos · 33 Colores · 33 Frecuencias · 33 Fonemas · 33 Notas)
              </h3>
              <span className="text-[11px] text-slate-500">
                Haz clic en cualquier fila para escuchar su frecuencia en Hz
              </span>
            </div>
            <div className="max-h-80 overflow-auto rounded-md border border-slate-200">
              <table className="min-w-full divide-y divide-slate-200 text-left text-[11px]">
                <thead className="sticky top-0 bg-slate-100 text-[10px] font-semibold uppercase tracking-wide text-slate-600">
                  <tr>
                    <th className="px-2.5 py-2">#</th>
                    <th className="px-2.5 py-2">Primo</th>
                    <th className="px-2.5 py-2">Runa / Tag</th>
                    <th className="px-2.5 py-2">Fonema</th>
                    <th className="px-2.5 py-2">Color</th>
                    <th className="px-2.5 py-2">Frecuencia</th>
                    <th className="px-2.5 py-2">Nota Musical</th>
                    <th className="px-2.5 py-2">Dual M7</th>
                    <th className="px-2.5 py-2">Dirac D (M10)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {masterReport.matrix33.map((row) => (
                    <tr
                      key={row.primeP33}
                      onClick={() => playTone(row.frequencyHz, 0.3)}
                      className="cursor-pointer transition-colors hover:bg-blue-50/60"
                    >
                      <td className="px-2.5 py-1.5 font-mono text-slate-500">
                        {row.numberIndex}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono font-bold text-slate-900">
                        {row.primeP33}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-700">
                        <span className="font-serif text-sm">{row.glyph}</span>{' '}
                        {row.osTag}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-indigo-700">
                        {row.phoneme}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-700">
                        <span className="inline-flex items-center gap-1.5">
                          <span
                            className="inline-block h-3 w-3 rounded-sm border border-slate-300"
                            style={{ backgroundColor: row.colorHex }}
                          />
                          {row.colorHex} ({row.hueDeg}°)
                        </span>
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-800">
                        {row.frequencyHz.toFixed(2)} Hz
                      </td>
                      <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900">
                        {row.musicalNote}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-600">
                        {row.dualSpectralAmplitude.toFixed(4)}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-slate-600">
                        {row.connesDiracEigenvalue.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
