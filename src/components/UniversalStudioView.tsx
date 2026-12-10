import { MouseEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Layers,
  Monitor,
  Play,
  Terminal,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BidirectionalTimelineRecorder,
  computePerspectiveViewProj,
  createHybridCellAtlas,
  createKalmanCameraState,
  createProceduralRig24,
  evaluateActSpeechEnvelope,
  evaluateSdfMorphPhase,
  HybridWebGL2Renderer,
  parseProceduralActs,
  populateHybridCellsFromLidar,
  projectRig24ToHybridAtlas,
  SdfMorphPhase,
  solveToricCameraComposition,
  stepKalmanCameraFilter,
  stepProceduralRig24,
  verifyAndClampCauchyMat3,
} from '../utils/helixCauchyProcedural';
import {
  compileHelixScript,
  DEFAULT_HELIX_PROCEDURAL_CINEMA_PROGRAM,
} from '../utils/helixVm';
import { downloadStructuredGoScript } from '../utils/helixGoScriptExporter';
import {
  BROKEN_UI_TEST_HELIX_SOURCE,
  PROCEDURAL_GPU_WEB_PRESET,
  HelixUiRenderTelemetry,
  STREAM_CASE_STUDY_WEB_PRESET,
  renderHelixUiToCanvas,
} from '../utils/helixUiCompiler';
import {
  compileUniversalHelix,
  CreationIntent,
  UniversalInputKind,
  UniversalTargetId,
} from '../utils/helixUniversalCompiler';
import { LEGACY_PRESETS } from '../utils/legacyTranspiler';
import { INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT } from '../utils/helixIndustrialAudit';
import { NativeSmtResult, solveSmtLib2Native } from '../utils/helixNativeSmt';
import {
  emitThinOffloadClient,
  executeHelixOffload,
  HELIX_OFFLOAD_CAPABILITIES,
  HostLanguage,
  OffloadExecutionResult,
  OffloadWorkloadId,
} from '../utils/helixOffloadEngine';
import {
  computeGodelProductP33,
  GrammarPhase,
  HelixAgentEpisodeReport,
  HelixUniversalCompilerV2,
  HelixVirtualMachineV2,
  PRIMES_P33,
  Q16KernelParityReport,
  runAutonomousAgentEpisode,
  runQ16WasmParity,
  sampleConstrainedTokenV2,
  TranspileTargetV2,
  transitionAutomatonV2,
  AutomatonStateV2,
} from '../utils/helixKernelV2';

interface UniversalStudioViewProps {
  activeVmScript: string;
  onOpenInVm: (script: string) => void;
  onOpenIn3DStudio: (script: string) => void;
}

const CHAPTER_EXCERPTS: Record<number, { title: string; body: string }> = {
  1: {
    title: 'Sección I · Semántica Operacional y Verificación Estática',
    body: 'Toda sentencia HELIX se valida mediante interpretación abstracta de cotas e invariantes antes de tocar el búfer de salida, delegando pruebas QF_NRA completas hacia Z3/CVC5 vía SMT-LIBv2.',
  },
  2: {
    title: 'Sección II · Paridad Determinista TS / WASM / Go Zero-GC',
    body: 'Un único IR compacto se proyecta hacia aritmética de punto fijo Q16.16 bit-exacta, arenas contiguas Pauli-SoA (28 B/celda) en Go 1.22+ y renderizado GPU por dispersión de Cauchy + Weber-Fechner.',
  },
};

const INTENT_OPTIONS: { id: CreationIntent; label: string }[] = [
  { id: 'AUTO', label: 'Auto-detectar intención' },
  { id: 'WEB_GPU_UI', label: 'Síntesis Visual GPU (sin HTML)' },
  { id: 'REALTIME_STREAM_GUARD', label: 'Caso Estudio: Flujo Protegido' },
  { id: 'WASM_EDGE', label: 'Edge WebAssembly (.wat)' },
  { id: 'NATIVE_GO_ZERO_GC', label: 'Silicio Go Zero-GC' },
  { id: 'SYSTEM_RUST', label: 'Sistemas Rust Safe' },
  { id: 'SYSTEM_C99', label: 'Embebido C99' },
  { id: 'WEB_TYPESCRIPT', label: 'TypeScript ESM' },
  { id: 'AI_PYTHON', label: 'IA / Ciencia Python' },
  { id: 'FORMAL_SMT_Z3', label: 'Prueba Formal Z3 (.smt2)' },
];

const INPUT_KINDS: { id: UniversalInputKind; label: string }[] = [
  { id: 'HELIX_UI', label: 'Helix Web UI' },
  { id: 'HELIX_VM', label: 'Helix VM' },
  { id: 'Python', label: 'Python' },
  { id: 'Go', label: 'Go' },
  { id: 'C', label: 'C' },
  { id: 'COBOL', label: 'COBOL' },
  { id: 'Pascal', label: 'Pascal' },
  { id: 'Assembler', label: 'Assembler' },
];

export function UniversalStudioView({
  activeVmScript,
  onOpenInVm,
  onOpenIn3DStudio,
}: UniversalStudioViewProps) {
  const [inputKind, setInputKind] = useState<UniversalInputKind>('HELIX_UI');
  const [intent, setIntent] = useState<CreationIntent>('AUTO');
  const [source, setSource] = useState<string>(PROCEDURAL_GPU_WEB_PRESET);
  const [viewportWidth, setViewportWidth] = useState<number>(960);
  const [useCauchyGpu, setUseCauchyGpu] = useState<boolean>(true);

  const [activeScene, setActiveScene] = useState<string>('curl_vortex');
  const [activeChapter, setActiveChapter] = useState<number>(1);
  const [activeFreqHz, setActiveFreqHz] = useState<number>(432.0);
  const [lastInteractionNote, setLastInteractionNote] = useState<string>(
    'Haz clic directamente sobre cualquier tarjeta o botón dentro del lienzo GPU.',
  );
  const [audioMuted, setAudioMuted] = useState<boolean>(true);
  const [selectedTargetId, setSelectedTargetId] = useState<UniversalTargetId>('WEBGL2_ZERO_HTML');
  const [copiedTarget, setCopiedTarget] = useState<boolean>(false);

  // Native HELIX-SMT & Heavy-Offload Coprocessor State
  const [offloadWorkload, setOffloadWorkload] = useState<OffloadWorkloadId>('native_smt_verify');
  const [offloadHostLang, setOffloadHostLang] = useState<HostLanguage>('Python');
  const [nativeSmtResult, setNativeSmtResult] = useState<NativeSmtResult | null>(null);
  const [offloadResult, setOffloadResult] = useState<OffloadExecutionResult | null>(null);

  // Kernel Modular V2 State (Zero-GC Pauli-SoA + Real WASM Q16.16 Parity + Constrained FSM)
  const [wasmParity, setWasmParity] = useState<Q16KernelParityReport | null>(null);
  const [v2Step, setV2Step] = useState<number>(1);
  const [v2Target, setV2Target] = useState<TranspileTargetV2>('wasm');
  const [v2PulseLog, setV2PulseLog] = useState<{
    prime: number;
    freqHz: number;
    wavelengthNm: number;
    godelHex: string;
    sequence: number[];
    blockedDivZero: boolean;
  } | null>(null);
  const [agentEpisode, setAgentEpisode] = useState<HelixAgentEpisodeReport | null>(null);

  const [telemetry, setTelemetry] = useState<HelixUiRenderTelemetry>({
    cauchyIndexes: { r: 1.46556, g: 1.47076, b: 1.47886 },
    weberDecision: 'RENDER_FRAME',
    webgl2Active: false,
    renderedBoxes: 0,
  });

  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const splatCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const metricRef = useRef<number>(0.5);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Cauchy Mat3 + Hybrid Splat 28B + Rig-24 + Toric/Kalman + Timeline/MP4 State
  const [choreoScript, setChoreoScript] = useState<string>(
    '[contemplative] Condensacion inicial de atractores en esfera de Fibonacci\n[epic] Expansion de tensor Cauchy con determinante positivo\n[dynamic] Marcha biomecanica de veinticuatro huesos y camara torica',
  );
  const [sdfPhase, setSdfPhase] = useState<SdfMorphPhase>('transition');
  const [sdfRho, setSdfRho] = useState<number>(0.78);
  const [timelineSec, setTimelineSec] = useState<number>(0.0);
  const [timelinePlaying, setTimelinePlaying] = useState<boolean>(true);
  const [splatWebglReady, setSplatWebglReady] = useState<boolean>(false);
  const [mp4MuxStatus, setMp4MuxStatus] = useState<string | null>(null);
  const [isMuxing, setIsMuxing] = useState<boolean>(false);

  const parsedActs = useMemo(() => parseProceduralActs(choreoScript), [choreoScript]);
  const totalTimelineSec = useMemo(
    () => Math.max(2.0, parsedActs.reduce((acc, a) => acc + a.durationSec, 0)),
    [parsedActs],
  );

  const timelineRecorder = useMemo(() => {
    const rec = new BidirectionalTimelineRecorder();
    let tCursor = 0;
    let kalman = createKalmanCameraState();
    for (const act of parsedActs) {
      const toric = solveToricCameraComposition(
        [-0.55, 0.92, 0],
        [0.55, 1.0, 0],
        0.4 + act.actIndex * 0.65,
        42,
        1.75,
      );
      kalman = stepKalmanCameraFilter(
        kalman,
        [toric.position[0], toric.position[1], toric.position[2], toric.yawDeg, toric.pitchDeg, toric.fov],
        toric.target,
      );
      rec.captureKeyframe(tCursor, `act_${act.actIndex}`, act.targetF, kalman.viewMatrix, 0.35 + 0.55 * ((act.actIndex + 1) / Math.max(1, parsedActs.length)), act.actIndex * 1.4);
      tCursor += act.durationSec;
    }
    const lastAct = parsedActs[parsedActs.length - 1];
    rec.captureKeyframe(tCursor, 'act_end', lastAct.targetF, kalman.viewMatrix, 1.0, tCursor * 1.5);
    return rec;
  }, [parsedActs]);

  const activeTimelineSeek = useMemo(
    () => timelineRecorder.seekBidirectional(timelineSec),
    [timelineRecorder, timelineSec],
  );

  const compiled = useMemo(
    () => compileUniversalHelix(source, inputKind, intent, viewportWidth),
    [source, inputKind, intent, viewportWidth],
  );

  // Sync recommended target when intent or input changes
  useEffect(() => {
    setSelectedTargetId(compiled.recommendedTargetId);
  }, [compiled.recommendedTargetId]);

  const activeTarget = useMemo(
    () =>
      compiled.targets.find((t) => t.id === selectedTargetId) ?? compiled.targets[0],
    [compiled.targets, selectedTargetId],
  );

  // GPU / Canvas animation loop (only runs when a UI document is active)
  useEffect(() => {
    if (!compiled.uiReport) return;
    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement('canvas');
    }
    let rafId = 0;
    const startMs = performance.now();

    const frame = () => {
      const srcCanvas = offscreenCanvasRef.current;
      const dstCanvas = webglCanvasRef.current;
      if (srcCanvas && compiled.uiReport) {
        const res = renderHelixUiToCanvas(
          srcCanvas,
          compiled.uiReport,
          {
            activeScene,
            activeChapter,
            activeFreqHz,
            timeSec: (performance.now() - startMs) / 1000,
            prevSignatureMetric: metricRef.current,
            useCauchyGpu,
          },
          useCauchyGpu ? dstCanvas : null,
        );
        metricRef.current = res.nextMetric;

        if (!useCauchyGpu && dstCanvas) {
          if (dstCanvas.width !== srcCanvas.width) dstCanvas.width = srcCanvas.width;
          if (dstCanvas.height !== srcCanvas.height) dstCanvas.height = srcCanvas.height;
          const ctx2d = dstCanvas.getContext('2d');
          if (ctx2d) ctx2d.drawImage(srcCanvas, 0, 0);
        }
        setTelemetry(res.telemetry);
      }
      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [
    compiled.uiReport,
    activeScene,
    activeChapter,
    activeFreqHz,
    useCauchyGpu,
  ]);

  // Real-time 60 FPS WebGL2 Hybrid Splat (28B/cell) + Rig-24 + Toric/Kalman + SDF Morph preview
  useEffect(() => {
    const canvas = splatCanvasRef.current;
    if (!canvas) return;
    const renderer = new HybridWebGL2Renderer(canvas);
    setSplatWebglReady(Boolean(renderer.gl));

    const atlas = createHybridCellAtlas(120);
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    const lidarPts = Array.from({ length: 120 }, (_, i) => {
      const y = 1 - (i / 119) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y)) * 0.95;
      const th = goldenAngle * i;
      return {
        x: Math.cos(th) * r,
        y: y * 0.85 + 0.95,
        z: Math.sin(th) * r,
        intensity: 0.45 + 0.55 * ((i % 9) / 8),
      };
    });
    populateHybridCellsFromLidar(atlas, lidarPts);
    const rig = createProceduralRig24(1.45, 0.48);

    let rafId = 0;
    let lastMs = performance.now();
    const startMs = lastMs;

    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (nowMs - lastMs) / 1000));
      lastMs = nowMs;
      const elapsedSec = (nowMs - startMs) / 1000;

      const evalTime = timelinePlaying ? elapsedSec % totalTimelineSec : timelineSec;
      const sought = timelineRecorder.seekBidirectional(evalTime);
      const act = parsedActs[Math.min(parsedActs.length - 1, Math.floor((evalTime / totalTimelineSec) * parsedActs.length))] ?? parsedActs[0];
      const speechEnv = evaluateActSpeechEnvelope(act, evalTime % Math.max(0.5, act.durationSec));
      rig.walkSpeed = act.gaitSpeed;
      rig.vocalEnergy = speechEnv.vocalEnergy;
      rig.vocalFormant = speechEnv.vocalFormant;
      stepProceduralRig24(rig, dt);
      projectRig24ToHybridAtlas(rig, atlas);

      const morph = evaluateSdfMorphPhase(sdfPhase, sdfRho, sought?.cauchyF ?? act.targetF);
      atlas.cauchyF = morph.cauchyF;

      if (sought && renderer.gl) {
        const viewProj = computePerspectiveViewProj(sought.viewMatrix, 42, canvas.width / Math.max(1, canvas.height));
        renderer.render(atlas, viewProj, elapsedSec, morph.hermiteBlend);
      } else {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#090d16';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#38bdf8';
          for (let i = 0; i < 24; i++) {
            const bx = canvas.width * 0.5 + rig.bonePositions[i * 3] * 140;
            const by = canvas.height * 0.85 - rig.bonePositions[i * 3 + 1] * 110;
            ctx.beginPath();
            ctx.arc(bx, by, i === 6 ? 4 + rig.jawOpenAngle * 45 : 3.2, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      renderer.dispose();
    };
  }, [parsedActs, sdfPhase, sdfRho, timelinePlaying, timelineRecorder, timelineSec, totalTimelineSec]);

  const playHarmonicTone = (freqHz: number) => {
    try {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqHz, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.65);
      setAudioMuted(false);
    } catch {
      // AudioContext blocked or unavailable
    }
  };

  const handleCanvasClick = (e: MouseEvent<HTMLCanvasElement>) => {
    const canvas = webglCanvasRef.current;
    const report = compiled.uiReport;
    if (!canvas || !report) return;

    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / Math.max(1, rect.width);
    const scaleY = canvas.height / Math.max(1, rect.height);
    const mx = (e.clientX - rect.left) * scaleX;
    const my = (e.clientY - rect.top) * scaleY;

    // Reverse iteration so nested inner cards match before outer panel
    for (let i = report.layoutBoxes.length - 1; i >= 0; i--) {
      const box = report.layoutBoxes[i];
      if (
        box.action &&
        mx >= box.x &&
        mx <= box.x + box.w &&
        my >= box.y &&
        my <= box.y + box.h
      ) {
        if (!box.action.valid) {
          setLastInteractionNote(`Bloqueado por SMT UI: acción inválida ${box.action.raw}`);
          return;
        }
        if (box.action.fn === 'PLAY_SCENE') {
          const nextScene = box.action.arg || 'curl_vortex';
          setActiveScene(nextScene);
          setLastInteractionNote(`Escena procedural activa en GPU: ${nextScene}`);
        } else if (box.action.fn === 'PLAY_AUDIO') {
          const hz = parseFloat(box.action.arg) || 432.0;
          setActiveFreqHz(hz);
          playHarmonicTone(hz);
          setLastInteractionNote(`Frecuencia armónica activa: ${hz.toFixed(2)} Hz`);
        } else if (box.action.fn === 'OPEN_CHAPTER') {
          const ch = Math.max(1, Math.min(2, parseInt(box.action.arg, 10) || 1));
          setActiveChapter(ch);
          setLastInteractionNote(`Sección técnica activa: #${ch}`);
        } else if (box.action.fn === 'GUARD_CUT') {
          setLastInteractionNote(`GUARD_CUT verificado para ${box.action.arg || 'CAM_1'} (caso de estudio).`);
        } else if (box.action.fn === 'MODBUS_SYNC') {
          setLastInteractionNote(`Trama Modbus preparada para ${box.action.arg || 'registro_100'} (caso de estudio).`);
        } else if (box.action.fn === 'SUBMIT_FORM') {
          setLastInteractionNote(`Parámetros verificados enviados (${box.action.arg || 'registro'}).`);
        }
        return;
      }
    }
  };

  const handleSelectInputKind = (kind: UniversalInputKind) => {
    setInputKind(kind);
    if (kind === 'HELIX_UI') {
      setSource(PROCEDURAL_GPU_WEB_PRESET);
    } else if (kind === 'HELIX_VM') {
      setSource(activeVmScript || INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT);
    } else {
      setSource(LEGACY_PRESETS[kind]);
    }
  };

  const handleCopyTarget = async () => {
    await navigator.clipboard.writeText(activeTarget.code);
    setCopiedTarget(true);
    setTimeout(() => setCopiedTarget(false), 1600);
  };

  const handleDownloadTarget = () => {
    const blob = new Blob([activeTarget.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${compiled.uiDocument?.webTarget || 'helix-universal'}.${activeTarget.extension}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleTestMp4Mux = async () => {
    setIsMuxing(true);
    setMp4MuxStatus(null);
    try {
      const samplePayload = btoa('HELIX_WEBCODECS_ANNEXB_CALIBRATION_FRAME');
      const res = await fetch('/api/mp4-mux', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: 'helix_procedural_capture',
          fps: 30,
          videoFormat: 'h264',
          videoBase64: samplePayload,
        }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        ffmpegAvailable?: boolean;
        byteLength?: number;
        fallbackReason?: string;
        error?: string;
      };
      if (json.ok) {
        setMp4MuxStatus(`MP4 generado en servidor (${json.byteLength ?? 0} B, faststart).`);
      } else {
        setMp4MuxStatus(json.fallbackReason ?? json.error ?? 'Bridge MP4 verificado en modo fallback.');
      }
    } catch (err) {
      setMp4MuxStatus(err instanceof Error ? err.message : 'Error consultando /api/mp4-mux.');
    } finally {
      setIsMuxing(false);
    }
  };

  const chapterData = CHAPTER_EXCERPTS[activeChapter] ?? CHAPTER_EXCERPTS[1];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-blue-700">Módulo J · Web GPU sin HTML y Compilador Universal</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">Cauchy WebGL2 + Weber-Fechner</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">8 destinos multi-lenguaje</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Motor Visual sin HTML/CSS y Traductor-Compilador Universal
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
            Escribe interfaces completas con directivas declarativas (.hlx) o código en 8 lenguajes; el
            compilador valida contraste WCAG, límites de pantalla y seguridad antes de dibujar directo en
            GPU o emitir código ligero en WebGL2, WebAssembly, Go, Rust, C99, TypeScript, Python o SMT-LIBv2.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenInVm(compiled.normalizedHelixScript)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Terminal className="h-3.5 w-3.5 text-slate-700" />
            Abrir en VM
          </button>
          <button
            type="button"
            onClick={() => onOpenIn3DStudio(compiled.normalizedHelixScript)}
            className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            Abrir en Estudio 3D
          </button>
        </div>
      </div>

      {/* Input Dialect, Presets & Creation Intent Bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {INPUT_KINDS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => handleSelectInputKind(k.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  inputKind === k.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {k.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="intent-select" className="text-xs font-medium text-slate-600 whitespace-nowrap">
              Intención:
            </label>
            <select
              id="intent-select"
              value={intent}
              onChange={(e) => setIntent(e.target.value as CreationIntent)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              {INTENT_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {inputKind === 'HELIX_UI' && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">Presets Web sin HTML:</span>
            <button
              type="button"
              onClick={() => setSource(PROCEDURAL_GPU_WEB_PRESET)}
              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Síntesis Procedural GPU
            </button>
            <button
              type="button"
              onClick={() => setSource(STREAM_CASE_STUDY_WEB_PRESET)}
              className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Caso Estudio: Telemetría y Guarda
            </button>
            <button
              type="button"
              onClick={() => setSource(BROKEN_UI_TEST_HELIX_SOURCE)}
              className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              Probar Rechazo SMT Visual
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="xl:col-span-5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="universal-source" className="font-medium text-slate-700">
                Código fuente ({inputKind})
              </label>
              <span className="font-mono tabular-nums text-slate-500">
                {compiled.sourceBytes} B fuente · {compiled.helixIrBytes} B Helix IR
              </span>
            </div>
            <textarea
              id="universal-source"
              rows={15}
              value={source}
              onChange={(e) => setSource(e.target.value)}
              spellCheck={false}
              className="w-full rounded-md border border-slate-300 bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-blue-600 focus:outline-none"
            />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums">
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  compiled.smtStatus === 'VERIFICADO' ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {compiled.smtStatus === 'VERIFICADO' ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5" />
                )}
                {compiled.smtSummary}
              </span>
            </div>
          </div>

          {/* Interactive GPU / Canvas Zero-HTML Preview */}
          <div className="xl:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-800">
                <Monitor className="h-4 w-4 text-blue-700" />
                <span>Lienzo Matemático GPU (Cero HTML/CSS en pantalla)</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { w: 390, label: 'Móvil 390px' },
                  { w: 960, label: 'Desktop 960px' },
                  { w: 1280, label: 'TV 1280px' },
                ].map((vp) => (
                  <button
                    key={vp.w}
                    type="button"
                    onClick={() => setViewportWidth(vp.w)}
                    className={`rounded px-2 py-1 text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 ${
                      viewportWidth === vp.w
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {vp.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setUseCauchyGpu((prev) => !prev)}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    useCauchyGpu
                      ? 'bg-blue-700 text-white'
                      : 'border border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  Cauchy WebGL2: {useCauchyGpu ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (audioMuted) {
                      playHarmonicTone(activeFreqHz);
                    } else {
                      setAudioMuted(true);
                    }
                  }}
                  aria-label="Alternar audio armónico"
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {audioMuted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3 text-blue-700" />}
                  <span className="font-mono tabular-nums">{activeFreqHz.toFixed(0)} Hz</span>
                </button>
              </div>
            </div>

            {compiled.uiReport ? (
              <>
                {compiled.uiReport.findings.length > 0 && (
                  <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-1">
                    <div className="font-semibold">
                      Bloqueo SMT previo a renderizado ({compiled.uiReport.findings.length} hallazgos):
                    </div>
                    {compiled.uiReport.findings.map((f, idx) => (
                      <div key={`${f.nodeId}_${idx}`} className="font-mono text-[11px]">
                        L{f.lineNumber} [{f.rule}] {f.detail}
                      </div>
                    ))}
                  </div>
                )}

                <div className="overflow-hidden rounded-md border border-slate-300 bg-slate-950 flex justify-center">
                  <canvas
                    ref={webglCanvasRef}
                    onClick={handleCanvasClick}
                    className="max-w-full h-auto cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 border-t border-slate-100 pt-2 text-xs">
                  <div className="text-slate-700">
                    <span className="font-semibold text-slate-900">Interacción en lienzo: </span>
                    {lastInteractionNote}
                  </div>
                  <div className="font-mono tabular-nums text-slate-500 sm:text-right">
                    Cauchy R/G/B: {telemetry.cauchyIndexes.r}/{telemetry.cauchyIndexes.g}/{telemetry.cauchyIndexes.b} · Weber: {telemetry.weberDecision}
                  </div>
                </div>

                <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700">
                  <span className="font-semibold text-slate-900">{chapterData.title}: </span>
                  {chapterData.body}
                </div>
              </>
            ) : (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-6 text-xs text-slate-600 space-y-2">
                <div className="font-semibold text-slate-900">
                  Modo traducción lógica ({inputKind} → {compiled.recommendedTargetId})
                </div>
                <p>
                  El código fuente de entrada fue normalizado al IR determinista de HELIX ({compiled.helixIrBytes} B,
                  firma Gödel {compiled.godelProduct.slice(0, 18)}...) y re-emitido abajo en los 8 lenguajes destino.
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Universal Multi-Target Compiler Output & Footprint Comparison */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-700" />
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Salida Universal Multi-Lenguaje · Intención detectada: {compiled.resolvedIntent}
              </h2>
              <p className="text-xs text-slate-600">
                Objetivo recomendado: <strong className="font-mono text-slate-900">{compiled.recommendedTargetId}</strong> · Huella compacta sin dependencias externas.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyTarget()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedTarget ? <Check className="h-3.5 w-3.5 text-emerald-700" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedTarget ? 'Copiado' : 'Copiar salida'}
            </button>
            <button
              type="button"
              onClick={handleDownloadTarget}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Descargar .{activeTarget.extension}
            </button>
          </div>
        </div>

        {/* Target Language Selector Tabs */}
        <div className="flex flex-wrap items-center gap-1.5">
          {compiled.targets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSelectedTargetId(t.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedTargetId === t.id
                  ? 'bg-blue-700 text-white'
                  : t.recommendedForIntent
                    ? 'border border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t.label} ({(t.bytes / 1024).toFixed(1)} KB)
            </button>
          ))}
        </div>

        {/* Compactness & Footprint Table */}
        <div className="grid grid-cols-2 gap-4 rounded-md border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-slate-500">Tamaño generado</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-700">
              {activeTarget.bytes.toLocaleString('es-ES')} B
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Stack tradicional equivalente</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
              ~{(activeTarget.baselineComparisonBytes / 1024).toFixed(0)} KB
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Factor de ligereza</div>
            <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-blue-700">
              {activeTarget.lightweightRatio}× más compacto
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Dependencias externas</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900">
              0 (Autónomo)
            </div>
          </div>
        </div>

        <pre className="max-h-80 overflow-auto rounded-md border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
          {activeTarget.code}
        </pre>
      </section>

      {/* Native HELIX-SMT Solver + Heavy-Offload Coprocessor for Thin Clients */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Motor Nativo HELIX-SMT (Sin Z3 externo) y Coprocesador Ligero para Otros Lenguajes
            </h2>
            <p className="text-xs text-slate-600">
              HELIX sostiene las cargas pesadas (SMT DPLL(T)+QF_NRA, Pauli-SoA Q16.16, Cauchy GPU, Cube6F LiDAR+Solidity y GCD) para que Python, TS, Go, Rust y C99 operen con 0 librerías pesadas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const smtTarget = compiled.targets.find((t) => t.id === 'SMT_LIB2');
                if (smtTarget) {
                  setNativeSmtResult(solveSmtLib2Native(smtTarget.code));
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Resolver con HELIX-SMT Nativo
            </button>
            <button
              type="button"
              onClick={() => setOffloadResult(executeHelixOffload(offloadWorkload))}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              Ejecutar Offload en Motor HELIX
            </button>
          </div>
        </div>

        {nativeSmtResult && (
          <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-900">
                Resultado {nativeSmtResult.engine}:{' '}
                <strong className={nativeSmtResult.status === 'SAT' ? 'text-emerald-700' : 'text-red-700'}>
                  {nativeSmtResult.status}
                </strong>
              </span>
              <span className="font-mono tabular-nums text-slate-600">
                {nativeSmtResult.latencyMs} ms · {nativeSmtResult.assertionsCount} aserciones · {nativeSmtResult.propagations} propagaciones · {nativeSmtResult.intervalSplits} bisecciones
              </span>
            </div>
            {nativeSmtResult.model.length > 0 && (
              <div className="font-mono text-[11px] text-slate-700">
                Modelo testigo: {nativeSmtResult.model.map((m) => `${m.name}=${m.value}`).join(', ')}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-3">
            <div className="text-xs font-semibold text-slate-900">
              1. Carga pesada sostenida por HELIX ({HELIX_OFFLOAD_CAPABILITIES.reduce((a, b) => a + b.estimatedHostMbSaved, 0)} MB ahorrados en total)
            </div>
            <div className="space-y-2">
              {HELIX_OFFLOAD_CAPABILITIES.map((cap) => (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => setOffloadWorkload(cap.id)}
                  className={`w-full text-left rounded-md border p-3 transition-colors ${
                    offloadWorkload === cap.id
                      ? 'border-blue-600 bg-blue-50'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                    <span>{cap.title}</span>
                    <span className="font-mono tabular-nums text-emerald-700 whitespace-nowrap shrink-0">
                      -{cap.estimatedHostMbSaved} MB
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-600">
                    Reemplaza: {cap.heavyStackReplaced}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900">
                2. Cliente ligero (0 dependencias pesadas) hacia POST /api/helix-engine/offload
              </span>
              <div className="flex flex-wrap gap-1">
                {(['Python', 'TypeScript', 'Go', 'Rust', 'C99'] as HostLanguage[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setOffloadHostLang(lang)}
                    className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                      offloadHostLang === lang
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>

            <pre className="max-h-56 overflow-auto rounded-md border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {emitThinOffloadClient(offloadHostLang, offloadWorkload)}
            </pre>

            {offloadResult && (
              <pre className="max-h-48 overflow-auto rounded-md border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-800">
                {JSON.stringify(offloadResult, null, 2)}
              </pre>
            )}
          </div>
        </div>
      </section>

      {/* Cauchy Mat3 + Hybrid Splat 28B + Rig-24 + Toric/Kalman + Bidirectional Timeline & MP4 */}
      <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Pipeline Procedural 3D: Cauchy Mat3, Splat Híbrido 28B, Rig-24 y Timeline Bidireccional
            </h2>
            <p className="text-xs text-slate-600">
              Celdas R32UI de 28 B (Light Field base-34 + cuaternión Smallest-Three), péndulo invertido de 24 huesos, cámara tórica Kalman, morfología C∞ y keyframes de 116 B sin vídeo en RAM.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenInVm(DEFAULT_HELIX_PROCEDURAL_CINEMA_PROGRAM)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Terminal className="h-3.5 w-3.5" />
              Ejecutar en VM
            </button>
            <button
              type="button"
              onClick={() => downloadStructuredGoScript(compileHelixScript(DEFAULT_HELIX_PROCEDURAL_CINEMA_PROGRAM))}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar Go Zero-GC
            </button>
            <button
              type="button"
              onClick={() => void handleTestMp4Mux()}
              disabled={isMuxing}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Video className="h-3.5 w-3.5" />
              {isMuxing ? 'Verificando muxer...' : 'Probar Mux MP4'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-3">
            <div className="overflow-hidden rounded-md border border-slate-300 bg-slate-950">
              <canvas
                ref={splatCanvasRef}
                width={560}
                height={300}
                className="w-full h-auto block"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
              <div className="space-y-1">
                <div className="flex items-center justify-between font-medium text-slate-700">
                  <span>Morfología SDF ({sdfPhase})</span>
                  <span className="font-mono tabular-nums">ρ={sdfRho.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={sdfRho}
                  onChange={(e) => setSdfRho(Number(e.target.value))}
                  className="w-full"
                />
                <div className="flex gap-1">
                  {(['condense', 'transition', 'dissolve'] as SdfMorphPhase[]).map((ph) => (
                    <button
                      key={ph}
                      type="button"
                      onClick={() => setSdfPhase(ph)}
                      className={`flex-1 rounded px-2 py-1 text-[11px] font-medium ${
                        sdfPhase === ph ? 'bg-blue-700 text-white' : 'border border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {ph}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between font-medium text-slate-700">
                  <span>Timeline Bidireccional</span>
                  <span className="font-mono tabular-nums">{timelineSec.toFixed(2)}s / {totalTimelineSec.toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={totalTimelineSec}
                  step={0.05}
                  value={timelineSec}
                  onChange={(e) => {
                    setTimelinePlaying(false);
                    setTimelineSec(Number(e.target.value));
                  }}
                  className="w-full"
                />
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                  <button
                    type="button"
                    onClick={() => setTimelinePlaying((p) => !p)}
                    className="rounded border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-800 hover:bg-slate-50"
                  >
                    {timelinePlaying ? 'Pausar scrub' : 'Reproducir ciclo'}
                  </button>
                  <span className="font-mono tabular-nums">
                    {timelineRecorder.payloadBytesEstimate} B ({timelineRecorder.keyframes.length} keys) · {splatWebglReady ? 'R32UI' : '2D'}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-3">
            <label htmlFor="choreo-acts" className="block text-xs font-medium text-slate-700">
              Coreografía de Actos Procedurales (ACT_CHOREO · verificación SMT det(F)&gt;0)
            </label>
            <textarea
              id="choreo-acts"
              rows={5}
              value={choreoScript}
              onChange={(e) => setChoreoScript(e.target.value)}
              spellCheck={false}
              className="w-full rounded-md border border-slate-300 bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100 focus:border-blue-600 focus:outline-none"
            />
            <div className="space-y-1.5 text-xs">
              {parsedActs.map((act) => (
                <div
                  key={act.actIndex}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-3 py-1.5"
                >
                  <span className="font-medium text-slate-900">
                    Acto #{act.actIndex + 1} · {act.mood} ({act.durationSec}s)
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-600">
                    det(F)={act.detF} · {act.syllables} síl · {act.harmonicFreqHz} Hz · {act.smtValid ? 'SMT OK' : 'CLAMP'}
                  </span>
                </div>
              ))}
              {activeTimelineSeek && (
                <div className="font-mono text-[11px] text-slate-600">
                  Key activo: {activeTimelineSeek.sceneId} · det(F)={verifyAndClampCauchyMat3(activeTimelineSeek.cauchyF).detF.toFixed(4)}
                </div>
              )}
              {mp4MuxStatus && (
                <div className="rounded border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-800">
                  {mp4MuxStatus}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Kernel Modular V2: Zero-GC Pauli-SoA 28B + Real WASM Q16.16 Parity + FSM/SMT Zero-Alloc */}
      <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Kernel Modular V2 · Pauli-SoA 28 B + WebAssembly Q16.16 Real + GCD Zero-Alloc
            </h2>
            <p className="text-xs text-slate-600">
              Ejecuta el binario WebAssembly 1.0 nativo (315 B, solo i32/i64) para verificar paridad bit-exacta
              <span className="font-mono"> 0x5af557af </span>
              junto al muestreador FSM/SMT con caché de bitmáscaras sin asignaciones.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void runQ16WasmParity(256).then((rep) => setWasmParity(rep));
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Play className="h-3.5 w-3.5" />
              Verificar WASM Q16.16 (256 pasos)
            </button>
            <button
              type="button"
              onClick={() => {
                const vm = new HelixVirtualMachineV2(16);
                const pulse = vm.executeOmegaPulse(v2Step, 0);
                const cell = vm.memorySoA.readCell(0);
                let st: AutomatonStateV2 = {
                  currentPhase: GrammarPhase.PHASE_INIT,
                  stepCount: 0,
                  lastOpcode: 0,
                  heapUsageBytes: 0,
                  stackDepth: 0,
                  accumulatorZero: true,
                };
                const seq: number[] = [];
                const logits = Float32Array.from({ length: 33 }, (_, i) => (i === 5 ? 9.5 : 1.0 + (i % 4) * 0.2));
                const divCheck = sampleConstrainedTokenV2(logits, st, 0.0);
                const blockedDivZero = divCheck !== 13;
                for (let k = 0; k < 5; k++) {
                  const tok = sampleConstrainedTokenV2(logits, st, 0.8);
                  if (tok > 0) {
                    seq.push(tok);
                    st = transitionAutomatonV2(st, tok);
                  }
                }
                const godel = computeGodelProductP33(seq);
                setV2Step((s) => s + 1);
                setV2PulseLog({
                  prime: cell.prime,
                  freqHz: Number(cell.freqHz.toFixed(2)),
                  wavelengthNm: Number(pulse.wavelengthNm.toFixed(2)),
                  godelHex: `∏=${godel.toString()}`,
                  sequence: seq,
                  blockedDivZero,
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-100"
            >
              <Layers className="h-3.5 w-3.5" />
              Pulso ΩΨ + Ciclo FSM/SMT
            </button>
            <button
              type="button"
              onClick={() => {
                const ep = runAutonomousAgentEpisode('nav_agent', 37, 5, 0.75, 2025 + v2Step);
                setAgentEpisode(ep);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100"
            >
              <Play className="h-3.5 w-3.5" />
              Episodio AGNT_NODE (28 B Zero-GC)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-3 text-xs">
            {wasmParity ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 space-y-1">
                <div className="font-semibold text-emerald-900">
                  Paridad Real TypeScript ≡ WebAssembly 1.0: {wasmParity.wasmMatchesTs ? 'BIT-EXACTA' : 'FALLO'}
                </div>
                <div className="font-mono text-[11px] text-emerald-800 tabular-nums">
                  digest={wasmParity.fnv1aDigestHex} · pos={wasmParity.finalPosQ16} · vel={wasmParity.finalVelQ16} · bin={wasmParity.wasmByteLength} B
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-slate-600">
                Pulsa <span className="font-semibold">Verificar WASM Q16.16</span> para compilar e instanciar en vivo el módulo binario WebAssembly de 315 bytes y compararlo bit a bit contra TypeScript.
              </div>
            )}

            {v2PulseLog && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                <div className="font-semibold text-slate-900">
                  Celda Pauli-SoA #0 (28 B) · Primo P{v2PulseLog.prime}
                </div>
                <div className="font-mono text-[11px] text-slate-700">
                  {v2PulseLog.freqHz} Hz · λ={v2PulseLog.wavelengthNm} nm · Div/0 bloqueado={String(v2PulseLog.blockedDivZero)}
                </div>
                <div className="font-mono text-[11px] text-blue-800">
                  Secuencia FSM 5-fases: [{v2PulseLog.sequence.join(', ')}] · {v2PulseLog.godelHex}
                </div>
              </div>
            )}

            {agentEpisode && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50/60 p-3 space-y-1.5">
                <div className="font-semibold text-emerald-950">
                  HelixAgentNode ({agentEpisode.agentId} · P{agentEpisode.anchorPrime} · Typestate={agentEpisode.finalTypestate})
                </div>
                <div className="font-mono text-[11px] text-emerald-900 tabular-nums">
                  Pasos={agentEpisode.stepsCompleted} · Mask(-∞)={agentEpisode.blockedTotal} · Div/0 evitado={String(agentEpisode.divZeroPrevented)} · ||ψ||²={agentEpisode.meanNormSq}
                </div>
                <div className="font-mono text-[11px] text-slate-800 truncate">
                  P33=[{agentEpisode.emittedPrimes.join(', ')}] · Q16={agentEpisode.finalQ16DigestHex} · GödelOK={String(agentEpisode.godelValidP33)}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700">
                Emisor Kernel V2 (8 destinos con integrador Q16.16 bit-exacto)
              </span>
              <div className="flex flex-wrap gap-1">
                {(['c99', 'rust', 'wasm', 'go', 'typescript', 'python', 'webgl2', 'smtlib2'] as TranspileTargetV2[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setV2Target(t)}
                    className={`rounded px-2 py-1 font-mono text-[11px] font-medium ${
                      v2Target === t
                        ? 'bg-slate-900 text-white'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <pre className="max-h-52 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
              {new HelixUniversalCompilerV2().transpile(
                v2PulseLog?.sequence ?? PRIMES_P33.slice(0, 6),
                { target: v2Target },
              )}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
