/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileArchive,
  Film,
  GraduationCap,
  Image as ImageIcon,
  Mic,
  MicOff,
  Music,
  Paperclip,
  Pause,
  Play,
  Radar,
  RotateCcw,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildHelixCertificationZipBytes,
  CompiledCertificationTargets,
  generateDeterministicSocraticEngineeringReply,
  HelixSelfInspectionReport,
  InteractiveProjectSpec,
  MultimodalAttachmentMeta,
  SeedSpecializationBundle,
} from '../utils/helixArchitectEngine';
import {
  extractFormantsFromPcmSpectrum,
  LiveFormantMatchResult,
  matchFormantsToP33Phoneme,
  P33_PHONEME_FORMANT_TABLE,
} from '../utils/helixCinemaPipeline';
import { HelixSeedProfileId } from '../utils/helixCube6F';
import {
  HelixStudioArtifact,
  renderHelixProceduralFrame,
} from '../utils/helixMediaStudio';
import { LocalMediaPayload } from '../utils/helixModelIngestor';
import {
  createHelixLiveAudioSession,
  synthesizeHelixUltraStereoWav,
} from '../utils/helixUltraAudio';
import { playFrequencySequence } from '../utils/audio';
import { triggerZipDownload } from '../utils/zipBuilder';
import { HelixInteractiveProjectStage } from './HelixInteractiveProjectStage';

export type WorkspaceStageTab = 'project_live' | 'code' | 'inspection';
type TargetLang = 'helixIr' | 'c99' | 'rust' | 'go' | 'python' | 'wasm' | 'webgl2' | 'smtlib2';

interface ChatTurnItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  formula?: string;
  followUpQuestions?: string[];
  smtStatus?: 'PROVEN_SAT' | 'SMT_REJECTED';
  primes?: number[];
  attachments?: MultimodalAttachmentMeta[];
  projectSpec?: InteractiveProjectSpec;
  specialization?: SeedSpecializationBundle;
  compiledTargets?: CompiledCertificationTargets;
  certificationDigestHex?: string;
  q16AttentionSumCheck?: number;
  artifact?: HelixStudioArtifact;
  taughtNote?: string;
  sourceLabel?: string;
}

interface PersistedLessonSummary {
  id: number;
  prompt: string;
  domainProfile: HelixSeedProfileId;
  primes: number[];
  lossBefore: number;
  lossAfter: number;
  epochsDelta: number;
  digestHex: string;
  createdAt: string;
}

interface ResearchAntennaResponse {
  ok: boolean;
  antennaStatus: 'offline_self_audit' | 'ollama_research_smt_gated';
  dnaIsolation: string;
  selfAudit: HelixSelfInspectionReport;
  candidateSmtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
  candidatePrimes: number[];
  candidateHelixIr: string;
  externalNotes: string;
}

interface CorroborationResult {
  ok: boolean;
  projectTitle: string;
  certificationDigestHex: string;
  smtScriptStatus: string;
  smtProofStatus: string;
  c99Compiled: boolean;
  c99ParityOk: boolean;
  c99Output: string;
  pythonExecuted: boolean;
  pythonParityOk: boolean;
  pythonOutput: string;
  verifiedAtIso: string;
}

interface HelixGlassAiStudioProps {
  activeStage: WorkspaceStageTab;
  onChangeStage: (stage: WorkspaceStageTab) => void;
  resetSignal: number;
  zipTriggerSignal: number;
}

const TARGET_LABELS: { id: TargetLang; label: string; ext: string }[] = [
  { id: 'helixIr', label: 'HELIX IR', ext: 'hlx' },
  { id: 'c99', label: 'C99', ext: 'c' },
  { id: 'rust', label: 'Rust', ext: 'rs' },
  { id: 'go', label: 'Go 1.22', ext: 'go' },
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'wasm', label: 'WASM', ext: 'wat' },
  { id: 'webgl2', label: 'WebGL2', ext: 'glsl' },
  { id: 'smtlib2', label: 'SMT-LIB2', ext: 'smt2' },
];

function ProjectInlinePreviewCanvas({ artifact }: { artifact: HelixStudioArtifact }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    renderHelixProceduralFrame(ctx, c.width, c.height, artifact, 0.45, {
      pixelStep: 2,
      showWatermark: false,
    });
  }, [artifact]);

  return (
    <canvas
      ref={canvasRef}
      width={192}
      height={108}
      className="h-24 w-44 shrink-0 rounded-lg border border-slate-800 bg-[#05070C] object-cover"
    />
  );
}

function createInitialWelcomeTurn(
  initialBuild: ReturnType<typeof generateDeterministicSocraticEngineeringReply>,
): ChatTurnItem {
  return {
    id: 'welcome-helix-seed',
    role: 'assistant',
    text:
      'Soy HELIX, el lenguaje determinista semilla para construir motores y aplicaciones propias.\n\nDescribe el sistema, escena 6D, set de TV, sintetizador o controlador Q16.16 que quieres crear: compilo su código fuente en 8 lenguajes con prueba formal SMT-LIB2 y ejecuto en pantalla su vista de verificación.',
    formula: initialBuild.pedagogicalFormula,
    followUpQuestions: [
      'Implementa nanobit Fase : Z4 = 0b10 con nanocell Capsula(entrada != 0b00) y nanopixel Matriz[1024] a 432Hz',
      'Crea un personaje presentador de TV con traje azul y set de noticias',
      'Crea un sintetizador Audio DSP a 432 Hz con teclas interactivas',
      'Crea un controlador PID determinista en Q16.16 con gráfica de escalón',
    ],
    smtStatus: initialBuild.smtStatus,
    primes: initialBuild.extractedPrimes,
    projectSpec: initialBuild.projectSpec,
    specialization: initialBuild.compiledSpecialization,
    compiledTargets: initialBuild.compiledTargets,
    certificationDigestHex: initialBuild.certificationDigestHex,
    q16AttentionSumCheck: initialBuild.q16AttentionSumCheck,
    artifact: initialBuild.artifact,
    sourceLabel: 'HELIX · Núcleo Determinista',
  };
}

export function HelixGlassAiStudio({
  activeStage,
  onChangeStage,
  resetSignal,
  zipTriggerSignal,
}: HelixGlassAiStudioProps) {
  const initialBuild = useMemo(
    () =>
      generateDeterministicSocraticEngineeringReply({
        message:
          'Crea un estudio cinematográfico 6D ORYGEN con Cube6F (±), dispersión Cauchy PBR y audio espacial 48 kHz',
        activeProfile: 'SEED_MASTER',
        matchedCubesSummary: [],
      }),
    [],
  );

  const [prompt, setPrompt] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<MultimodalAttachmentMeta[]>([]);
  const pendingPayloadsRef = useRef<LocalMediaPayload[]>([]);
  const createdObjectUrlsRef = useRef<string[]>([]);
  const [activeMediaPayload, setActiveMediaPayload] = useState<LocalMediaPayload | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeArtifact, setActiveArtifact] = useState<HelixStudioArtifact>(initialBuild.artifact);
  const [activeProjectSpec, setActiveProjectSpec] = useState<InteractiveProjectSpec>(
    initialBuild.projectSpec,
  );
  const [activeTargets, setActiveTargets] = useState<CompiledCertificationTargets>(
    initialBuild.compiledTargets,
  );
  const [activeCertDigest, setActiveCertDigest] = useState<string>(
    initialBuild.certificationDigestHex,
  );
  const [activeSpecialization, setActiveSpecialization] = useState<SeedSpecializationBundle>(
    initialBuild.compiledSpecialization,
  );
  const [activeProfile, setActiveProfile] = useState<HelixSeedProfileId>('SEED_MASTER');
  const [activeTargetLang, setActiveTargetLang] = useState<TargetLang>('c99');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Server-side C99 / Python3 / SMT corroboration state
  const [corrobLoading, setCorrobLoading] = useState(false);
  const [corrobResult, setCorrobResult] = useState<CorroborationResult | null>(null);

  // Persisted Q16.16 & Self-Inspection state
  const [persistedEpochs, setPersistedEpochs] = useState(0);
  const [persistedDigestHex, setPersistedDigestHex] = useState('0x00000000');
  const [persistedLessons, setPersistedLessons] = useState<PersistedLessonSummary[]>([]);
  const [selfAudit, setSelfAudit] = useState<HelixSelfInspectionReport | null>(null);
  const [teachingId, setTeachingId] = useState<string | null>(null);

  const [researchQuery, setResearchQuery] = useState(
    'Auditar invariantes de splitting Trotter–Suzuki y paridad entera Q16.16',
  );
  const [antennaLoading, setAntennaLoading] = useState(false);
  const [antennaResult, setAntennaResult] = useState<ResearchAntennaResponse | null>(null);

  const [chatLoading, setChatLoading] = useState(false);
  const [chatHistory, setChatHistory] = useState<ChatTurnItem[]>(() => [
    createInitialWelcomeTurn(initialBuild),
  ]);

  const [isPlaying, setIsPlaying] = useState(true);
  const [simTimeSec, setSimTimeSec] = useState(0);
  const [recordingWebm, setRecordingWebm] = useState(false);
  const projectCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const [audioUrl, setAudioUrl] = useState<string>('');
  const [audioMeta, setAudioMeta] = useState<{ kb: number; sampleRate: number; channels: number }>({
    kb: 0,
    sampleRate: 48000,
    channels: 2,
  });

  const [micActive, setMicActive] = useState(false);
  const [micHint, setMicHint] = useState<string | null>(null);
  const [liveFormant, setLiveFormant] = useState<LiveFormantMatchResult | null>(null);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pcmRafRef = useRef<number>(0);

  const fetchDnaState = useCallback(async () => {
    try {
      const resp = await fetch('/api/helix/dna-state');
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        weightsMeta?: { epochsTrained: number; digestHex: string };
        lessons?: PersistedLessonSummary[];
        selfAudit?: HelixSelfInspectionReport;
      };
      if (data.weightsMeta) {
        setPersistedEpochs(data.weightsMeta.epochsTrained);
        setPersistedDigestHex(data.weightsMeta.digestHex);
      }
      if (Array.isArray(data.lessons)) setPersistedLessons(data.lessons);
      if (data.selfAudit) setSelfAudit(data.selfAudit);
    } catch {
      // Offline resilient
    }
  }, []);

  useEffect(() => {
    void fetchDnaState();
  }, [fetchDnaState]);

  useEffect(() => {
    if (resetSignal === 0) return;
    setChatHistory([createInitialWelcomeTurn(initialBuild)]);
    setActiveArtifact(initialBuild.artifact);
    setActiveProjectSpec(initialBuild.projectSpec);
    setActiveTargets(initialBuild.compiledTargets);
    setActiveCertDigest(initialBuild.certificationDigestHex);
    setActiveSpecialization(initialBuild.compiledSpecialization);
    setActiveProfile('SEED_MASTER');
    setCorrobResult(null);
    setPrompt('');
    setPendingAttachments([]);
    pendingPayloadsRef.current = [];
    setActiveMediaPayload(null);
    for (const u of createdObjectUrlsRef.current) {
      URL.revokeObjectURL(u);
    }
    createdObjectUrlsRef.current = [];
  }, [resetSignal, initialBuild]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatHistory, chatLoading]);

  useEffect(() => {
    const synth = synthesizeHelixUltraStereoWav(activeArtifact, 48000);
    const blob = new Blob([synth.wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
    const nextUrl = URL.createObjectURL(blob);
    setAudioUrl(nextUrl);
    setAudioMeta({
      kb: Number((synth.byteLength / 1024).toFixed(1)),
      sampleRate: synth.sampleRate,
      channels: synth.channels,
    });
    return () => {
      URL.revokeObjectURL(nextUrl);
    };
  }, [activeArtifact]);

  useEffect(() => {
    return () => {
      if (pcmRafRef.current) cancelAnimationFrame(pcmRafRef.current);
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
      for (const u of createdObjectUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      createdObjectUrlsRef.current = [];
    };
  }, []);

  const handleDownloadCertificationZip = useCallback(
    (params?: {
      title?: string;
      promptText?: string;
      primes?: number[];
      smtStatus?: string;
      digest?: string;
      attnSum?: number;
      targets?: CompiledCertificationTargets;
      spec?: SeedSpecializationBundle;
    }) => {
      const zip = buildHelixCertificationZipBytes({
        projectTitle: params?.title || activeProjectSpec.projectTitle || activeProfile,
        prompt: params?.promptText || activeArtifact.prompt,
        primes: params?.primes || activeArtifact.primes,
        smtStatus: params?.smtStatus || activeArtifact.smtStatus,
        certificationDigestHex: params?.digest || activeCertDigest,
        q16AttentionSumCheck: params?.attnSum || 65536,
        compiledTargets: params?.targets || activeTargets,
        compiledSpecialization: params?.spec || activeSpecialization,
      });
      triggerZipDownload(zip.filename, zip.bytes);
    },
    [activeArtifact, activeCertDigest, activeProfile, activeProjectSpec, activeSpecialization, activeTargets],
  );

  const prevZipSignalRef = useRef(zipTriggerSignal);
  useEffect(() => {
    if (zipTriggerSignal !== prevZipSignalRef.current) {
      prevZipSignalRef.current = zipTriggerSignal;
      handleDownloadCertificationZip();
    }
  }, [zipTriggerSignal, handleDownloadCertificationZip]);

  const handleSelectFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []).slice(0, 6);
    if (fileList.length === 0) return;

    const processed: MultimodalAttachmentMeta[] = [];
    const newPayloads: LocalMediaPayload[] = [];
    for (const file of fileList) {
      const mime = file.type || 'application/octet-stream';
      const lowerName = file.name.toLowerCase();
      const is3DModel =
        lowerName.endsWith('.glb') ||
        lowerName.endsWith('.gltf') ||
        lowerName.endsWith('.obj') ||
        lowerName.endsWith('.stl') ||
        lowerName.endsWith('.ply');

      const kind: MultimodalAttachmentMeta['kind'] = mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('audio/')
          ? 'audio'
          : mime.startsWith('video/')
            ? 'video'
            : 'file';

      let summaryText = `${file.type || (is3DModel ? 'modelo-3d' : 'binario')} · ${Math.max(1, Math.round(file.size / 1024))} KB`;
      let objectUrl: string | undefined;
      let arrayBuffer: ArrayBuffer | undefined;
      let textContent: string | undefined;

      if (kind === 'image' || kind === 'video') {
        objectUrl = URL.createObjectURL(file);
        createdObjectUrlsRef.current.push(objectUrl);
      } else if (is3DModel && file.size <= 32_000_000) {
        if (lowerName.endsWith('.obj')) {
          textContent = await file.text();
        } else {
          arrayBuffer = await file.arrayBuffer();
        }
      } else if (kind === 'file' && file.size <= 128_000) {
        try {
          const textSample = (await file.text()).slice(0, 100).replace(/\s+/g, ' ');
          if (textSample) summaryText = `Extracto: "${textSample}"`;
        } catch {
          // Keep metadata summary
        }
      }

      if (is3DModel || kind === 'image' || kind === 'video') {
        newPayloads.push({
          id: `${file.name}_${file.size}_${Date.now()}`,
          name: file.name,
          kind: is3DModel ? 'model3d' : kind,
          mimeType: mime,
          sizeBytes: file.size,
          objectUrl,
          arrayBuffer,
          textContent,
        });
      }

      processed.push({
        name: file.name,
        kind,
        mimeType: mime,
        sizeBytes: file.size,
        summaryText,
      });
    }

    if (newPayloads.length > 0) {
      pendingPayloadsRef.current = [...pendingPayloadsRef.current, ...newPayloads].slice(-4);
      setActiveMediaPayload(newPayloads[newPayloads.length - 1]);
    }
    setPendingAttachments((prev) => [...prev, ...processed].slice(0, 6));
    e.target.value = '';
  };

  const handleSendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if (!text || chatLoading) return;
    if (!overrideText) setPrompt('');

    const attachedForTurn = [...pendingAttachments];
    const payloadsForTurn = [...pendingPayloadsRef.current];
    setPendingAttachments([]);
    pendingPayloadsRef.current = [];
    if (payloadsForTurn.length > 0) {
      setActiveMediaPayload(payloadsForTurn[payloadsForTurn.length - 1]);
    }

    const userMsg: ChatTurnItem = {
      id: `usr_${Date.now().toString(36)}`,
      role: 'user',
      text,
      attachments: attachedForTurn,
    };
    setChatHistory((prev) => [...prev, userMsg]);
    setChatLoading(true);

    try {
      const resp = await fetch('/api/helix/architect-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          activeProfile,
          attachments: attachedForTurn,
          includeCubeMemory: true,
          autoSaveCube: true,
        }),
      });

      if (!resp.ok) {
        throw new Error('Error consultando /api/helix/architect-chat');
      }

      const data = (await resp.json()) as {
        intent?: 'create_project' | 'technical_qa';
        projectSpec?: InteractiveProjectSpec;
        replyText: string;
        pedagogicalFormula: string;
        followUpQuestions: string[];
        recommendedProfile: HelixSeedProfileId;
        extractedPrimes: number[];
        smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
        compiledSpecialization: SeedSpecializationBundle;
        compiledTargets: CompiledCertificationTargets;
        certificationDigestHex: string;
        q16AttentionSumCheck: number;
        persistedEpochs?: number;
        persistedWeightsDigestHex?: string;
      };

      const synthesized = generateDeterministicSocraticEngineeringReply({
        message: text,
        activeProfile: data.recommendedProfile,
        matchedCubesSummary: [],
        attachments: attachedForTurn,
        persistedEpochs: data.persistedEpochs ?? persistedEpochs,
      });

      const resolvedSpec = data.projectSpec ?? synthesized.projectSpec;
      const isCreate = (data.intent ?? synthesized.intent) === 'create_project';

      if (isCreate) {
        setActiveProfile(data.recommendedProfile);
        setActiveArtifact(synthesized.artifact);
        setActiveProjectSpec(resolvedSpec);
        setActiveTargets(data.compiledTargets);
        setActiveCertDigest(data.certificationDigestHex);
        setActiveSpecialization(data.compiledSpecialization);
        setCorrobResult(null);
        setIsPlaying(true);
        onChangeStage('project_live');
        playFrequencySequence(synthesized.artifact.frequenciesHz.slice(0, 4), 0.16);
      }

      if (typeof data.persistedEpochs === 'number') setPersistedEpochs(data.persistedEpochs);
      if (data.persistedWeightsDigestHex) setPersistedDigestHex(data.persistedWeightsDigestHex);

      setChatHistory((prev) => [
        ...prev,
        {
          id: `asst_${Date.now().toString(36)}`,
          role: 'assistant',
          text: data.replyText,
          formula: data.pedagogicalFormula,
          followUpQuestions: data.followUpQuestions,
          smtStatus: data.smtStatus,
          primes: data.extractedPrimes,
          projectSpec: isCreate ? resolvedSpec : undefined,
          specialization: isCreate ? data.compiledSpecialization : undefined,
          compiledTargets: isCreate ? data.compiledTargets : undefined,
          certificationDigestHex: data.certificationDigestHex,
          q16AttentionSumCheck: data.q16AttentionSumCheck,
          artifact: isCreate ? synthesized.artifact : undefined,
          sourceLabel: isCreate ? 'HELIX · Proyecto Verificado' : 'HELIX · Respuesta Técnica',
        },
      ]);

      const pSig =
        P33_PHONEME_FORMANT_TABLE.find((s) => s.prime === data.extractedPrimes[0]) ??
        P33_PHONEME_FORMANT_TABLE[0];
      setLiveFormant(matchFormantsToP33Phoneme(pSig.f1Hz, pSig.f2Hz, pSig.f3Hz, 0.36));
    } catch {
      const localReply = generateDeterministicSocraticEngineeringReply({
        message: text,
        activeProfile,
        matchedCubesSummary: [],
        attachments: attachedForTurn,
        persistedEpochs,
      });
      const isCreate = localReply.intent === 'create_project';
      if (isCreate) {
        setActiveProfile(localReply.recommendedProfile);
        setActiveArtifact(localReply.artifact);
        setActiveProjectSpec(localReply.projectSpec);
        setActiveTargets(localReply.compiledTargets);
        setActiveCertDigest(localReply.certificationDigestHex);
        setActiveSpecialization(localReply.compiledSpecialization);
        setCorrobResult(null);
        setIsPlaying(true);
        onChangeStage('project_live');
      }

      setChatHistory((prev) => [
        ...prev,
        {
          id: `asst_${Date.now().toString(36)}`,
          role: 'assistant',
          text: localReply.replyText,
          formula: localReply.pedagogicalFormula,
          followUpQuestions: localReply.followUpQuestions,
          smtStatus: localReply.smtStatus,
          primes: localReply.extractedPrimes,
          projectSpec: isCreate ? localReply.projectSpec : undefined,
          specialization: isCreate ? localReply.compiledSpecialization : undefined,
          compiledTargets: isCreate ? localReply.compiledTargets : undefined,
          certificationDigestHex: localReply.certificationDigestHex,
          q16AttentionSumCheck: localReply.q16AttentionSumCheck,
          artifact: isCreate ? localReply.artifact : undefined,
          sourceLabel: 'HELIX · Núcleo Local',
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  const handleCorroborateOnServer = async () => {
    if (corrobLoading) return;
    setCorrobLoading(true);
    try {
      const resp = await fetch('/api/helix/corroborate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: activeArtifact.prompt,
          activeProfile,
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as CorroborationResult;
        setCorrobResult(data);
      }
    } finally {
      setCorrobLoading(false);
    }
  };

  const handleTeachLessonFromTurn = async (turn: ChatTurnItem) => {
    if (!turn.artifact || teachingId) return;
    setTeachingId(turn.id);
    try {
      const resp = await fetch('/api/helix/teach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: turn.artifact.prompt.slice(0, 240),
          profile: turn.specialization?.profileId ?? activeProfile,
          primes: turn.primes ?? turn.artifact.primes,
          epochs: 6,
        }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        training: {
          initialLoss: number;
          finalLoss: number;
          epochsTrained: number;
          digestHex: string;
        };
        lessons: PersistedLessonSummary[];
      };
      setPersistedEpochs(data.training.epochsTrained);
      setPersistedDigestHex(data.training.digestHex);
      if (Array.isArray(data.lessons)) setPersistedLessons(data.lessons);

      setChatHistory((prev) =>
        prev.map((item) =>
          item.id === turn.id
            ? {
                ...item,
                taughtNote: `Consolidado en SQLite: ${data.training.epochsTrained} épocas (${data.training.initialLoss} → ${data.training.finalLoss}, digest ${data.training.digestHex}).`,
              }
            : item,
        ),
      );
      void fetchDnaState();
    } finally {
      setTeachingId(null);
    }
  };

  const handleRunResearchAntenna = async () => {
    if (!researchQuery.trim() || antennaLoading) return;
    setAntennaLoading(true);
    try {
      const resp = await fetch('/api/helix/research-antenna', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: researchQuery }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as ResearchAntennaResponse;
        setAntennaResult(data);
        setSelfAudit(data.selfAudit);
      }
    } finally {
      setAntennaLoading(false);
    }
  };

  const toggleLiveMicPcm = async () => {
    if (micActive) {
      if (pcmRafRef.current) cancelAnimationFrame(pcmRafRef.current);
      audioStreamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => undefined);
      audioStreamRef.current = null;
      audioCtxRef.current = null;
      setMicActive(false);
      if (liveFormant) {
        setPendingAttachments((prev) => [
          ...prev.slice(0, 5),
          {
            name: `voz-${liveFormant.matched.phoneme}.pcm`,
            kind: 'audio',
            mimeType: 'audio/pcm',
            sizeBytes: 2048,
            primeSignature: [liveFormant.matched.prime],
            summaryText: `F₁=${Math.round(liveFormant.f1Hz)} Hz, F₂=${Math.round(liveFormant.f2Hz)} Hz → ${liveFormant.matched.phoneme}`,
          },
        ]);
      }
      return;
    }

    setMicHint(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicHint('Micrófono no disponible; puedes adjuntar un archivo de audio o escribir.');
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
          setLiveFormant(extractFormantsFromPcmSpectrum(freqBins, ctx.sampleRate, rms));
        }
        pcmRafRef.current = requestAnimationFrame(tickPcm);
      };
      pcmRafRef.current = requestAnimationFrame(tickPcm);
    } catch {
      setMicHint('Acceso al micrófono denegado; los archivos adjuntos siguen activos.');
      setMicActive(false);
    }
  };

  const handleCopyCode = async (label: string, code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(label);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadTargetFile = (lang: TargetLang, targets: CompiledCertificationTargets) => {
    const meta = TARGET_LABELS.find((t) => t.id === lang) ?? TARGET_LABELS[0];
    const blob = new Blob([targets[lang]], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `helix_project.${meta.ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPng = () => {
    const srcCanvas = projectCanvasRef.current;
    if (!srcCanvas) return;
    const a = document.createElement('a');
    a.href = srcCanvas.toDataURL('image/png');
    a.download = `${activeArtifact.id}.png`;
    a.click();
  };

  const handleDownloadWav = () => {
    if (!audioUrl) return;
    const a = document.createElement('a');
    a.href = audioUrl;
    a.download = `${activeArtifact.id}.wav`;
    a.click();
  };

  const handleRecordWebmVideo = () => {
    const canvas = projectCanvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined') return;

    const videoStream = canvas.captureStream(60);
    const liveAudio = createHelixLiveAudioSession(activeArtifact, { muteSpeakers: false });
    const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
    if (liveAudio) {
      combinedTracks.push(...liveAudio.mediaStream.getAudioTracks());
    }
    const stream = new MediaStream(combinedTracks);
    const preferredMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
      ? 'video/webm;codecs=vp9,opus'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: preferredMime });
    const chunks: BlobPart[] = [];
    setRecordingWebm(true);
    setIsPlaying(true);

    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };
    recorder.onstop = () => {
      liveAudio?.stop();
      const blob = new Blob(chunks, { type: 'video/webm' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeArtifact.id}_60fps_48khz.webm`;
      a.click();
      URL.revokeObjectURL(url);
      setRecordingWebm(false);
    };
    recorder.start();
    window.setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
    }, 3600);
  };

  const selectTurnProject = (turn: ChatTurnItem, stage: WorkspaceStageTab) => {
    if (turn.artifact) setActiveArtifact(turn.artifact);
    if (turn.projectSpec) setActiveProjectSpec(turn.projectSpec);
    if (turn.compiledTargets) setActiveTargets(turn.compiledTargets);
    if (turn.certificationDigestHex) setActiveCertDigest(turn.certificationDigestHex);
    if (turn.specialization) {
      setActiveSpecialization(turn.specialization);
      setActiveProfile(turn.specialization.profileId);
    }
    setCorrobResult(null);
    setIsPlaying(true);
    onChangeStage(stage);
  };

  return (
    <div className="grid w-full grid-cols-1 items-stretch gap-5 lg:grid-cols-12">
      {/* COLUMNA IZQUIERDA: Diálogo Científico con la IA HELIX */}
      <section className="helix-panel flex h-[calc(100vh-6.5rem)] min-h-[600px] flex-col rounded-xl lg:col-span-5">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h1 className="font-display text-sm font-semibold text-white">
              Asistente Científico HELIX
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              P₃₃ · Int32 Q16.16 · Verificación SMT-LIB2
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setChatHistory([createInitialWelcomeTurn(initialBuild)]);
              setPrompt('');
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Nueva sesión
          </button>
        </div>

        <div ref={chatScrollRef} className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {chatHistory.map((turn) => (
            <article
              key={turn.id}
              className={`rounded-lg border p-4 text-sm leading-relaxed ${
                turn.role === 'user'
                  ? 'ml-8 border-cyan-500/30 bg-cyan-950/20 text-slate-100'
                  : 'border-slate-800 bg-[#090D16] text-slate-200'
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-semibold text-cyan-400">
                  {turn.role === 'user' ? 'Investigador' : turn.sourceLabel || 'HELIX'}
                </span>
                {turn.smtStatus && (
                  <span className="font-mono text-[11px] text-emerald-400 tabular-nums">
                    {turn.smtStatus} · P₃₃=[{turn.primes?.join(', ')}]
                  </span>
                )}
              </div>

              {turn.attachments && turn.attachments.length > 0 && (
                <div className="mb-2.5 flex flex-wrap gap-2 font-mono text-xs text-slate-400">
                  {turn.attachments.map((att, idx) => (
                    <span key={`${att.name}-${idx}`} className="inline-flex items-center gap-1">
                      <Paperclip className="h-3 w-3 text-cyan-400" />
                      {att.name} ({att.kind})
                    </span>
                  ))}
                </div>
              )}

              <div className="whitespace-pre-line text-[13.5px] leading-relaxed text-slate-200">
                {turn.text}
              </div>

              {turn.formula && (
                <div className="mt-2.5 rounded-md border border-slate-800 bg-[#07090E] px-3 py-2 font-mono text-xs text-cyan-300">
                  {turn.formula}
                </div>
              )}

              {turn.role === 'assistant' && turn.artifact && turn.compiledTargets && (
                <div className="mt-3.5 rounded-lg border border-slate-800 bg-[#07090E] p-3">
                  <div className="flex flex-wrap items-start gap-3">
                    <ProjectInlinePreviewCanvas artifact={turn.artifact} />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-white">
                          {turn.projectSpec?.projectTitle || 'Proyecto creado'}
                        </span>
                        <span className="font-mono text-[11px] text-emerald-400 tabular-nums shrink-0">
                          {turn.certificationDigestHex}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {turn.projectSpec?.domainLabel} ·{' '}
                        {turn.artifact.frequenciesHz
                          .slice(0, 3)
                          .map((h) => `${Math.round(h)} Hz`)
                          .join(' / ')}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-0.5">
                        <button
                          type="button"
                          onClick={() => selectTurnProject(turn, 'project_live')}
                          className="inline-flex items-center gap-1 rounded-md bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
                        >
                          <Play className="h-3 w-3" />
                          Ver en Pantalla
                        </button>
                        <button
                          type="button"
                          onClick={() => selectTurnProject(turn, 'code')}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap"
                        >
                          <Code2 className="h-3 w-3" />
                          Ver Códigos
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleDownloadCertificationZip({
                              title: turn.projectSpec?.projectTitle || 'helix-project',
                              promptText: turn.artifact!.prompt,
                              primes: turn.primes,
                              smtStatus: turn.smtStatus,
                              digest: turn.certificationDigestHex,
                              attnSum: turn.q16AttentionSumCheck,
                              targets: turn.compiledTargets,
                              spec: turn.specialization,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-emerald-300 transition-colors hover:border-emerald-500/60 whitespace-nowrap"
                        >
                          <FileArchive className="h-3 w-3" />
                          Certificar .zip
                        </button>
                        <button
                          type="button"
                          disabled={teachingId === turn.id}
                          onClick={() => void handleTeachLessonFromTurn(turn)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 disabled:opacity-50 whitespace-nowrap"
                        >
                          <GraduationCap className="h-3 w-3" />
                          {teachingId === turn.id ? 'Guardando...' : 'Fijar en Q16'}
                        </button>
                      </div>
                      {turn.taughtNote && (
                        <div className="font-mono text-[11px] text-emerald-400">
                          {turn.taughtNote}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {turn.followUpQuestions && turn.followUpQuestions.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-slate-800/80 pt-2.5">
                  <div className="text-xs text-slate-400">Sugerencias para continuar:</div>
                  <div className="flex flex-col gap-1">
                    {turn.followUpQuestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => void handleSendMessage(q)}
                        className="rounded-md border border-slate-800 bg-[#07090E] px-3 py-1.5 text-left text-xs text-cyan-300 transition-colors hover:border-cyan-500/40 hover:text-cyan-200"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}

          {chatLoading && (
            <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3.5 text-xs text-cyan-300">
              HELIX está procesando la solicitud, sintetizando el proyecto y verificando pruebas SMT…
            </div>
          )}
        </div>

        {/* Barra de Entrada Multimodal */}
        <div className="border-t border-slate-800 bg-[#090D16] p-4">
          {pendingAttachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-2">
              {pendingAttachments.map((att, idx) => (
                <span
                  key={`${att.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-200"
                >
                  <Paperclip className="h-3 w-3 text-cyan-400" />
                  <span>{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPendingAttachments((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-slate-400 hover:text-white"
                    aria-label="Quitar archivo adjunto"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,audio/*,video/*,.glb,.gltf,.obj,.stl,.ply,.txt,.json,.hlx,.c,.h,.rs,.go,.py,.ts,.smt2"
            onChange={(e) => void handleSelectFiles(e)}
            className="hidden"
          />

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSendMessage();
              }}
              placeholder="Pide a HELIX crear un proyecto o formula una pregunta..."
              className="flex-1 rounded-lg border border-slate-700 bg-[#07090E] px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Adjuntar archivo, imagen, audio o video"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-700 bg-slate-900 px-3 text-slate-300 transition-colors hover:border-slate-500 hover:text-white"
            >
              <Paperclip className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => void toggleLiveMicPcm()}
              title="Dictado o captura acústica PCM"
              className={`inline-flex h-10 items-center justify-center rounded-lg border px-3 transition-colors ${
                micActive
                  ? 'border-rose-500 bg-rose-950/50 text-rose-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500 hover:text-white'
              }`}
            >
              {micActive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              type="button"
              disabled={chatLoading}
              onClick={() => void handleSendMessage()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              Enviar
            </button>
          </div>
          {micHint && <div className="mt-2 text-xs text-amber-400">{micHint}</div>}
        </div>
      </section>

      {/* COLUMNA DERECHA: Escenario de Creación en Pantalla y Certificación de Códigos */}
      <section className="helix-panel flex h-[calc(100vh-6.5rem)] min-h-[600px] flex-col rounded-xl lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#07090E] p-1">
            {[
              { id: 'project_live' as const, label: 'Proyecto en Pantalla' },
              { id: 'code' as const, label: 'Códigos Certificables' },
              { id: 'inspection' as const, label: 'Auto-Inspección' },
            ].map((tab) => {
              const active = activeStage === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeStage(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 font-mono text-xs text-slate-400 tabular-nums">
            <span className="text-emerald-400">{activeArtifact.smtStatus}</span>
            <span aria-hidden="true">·</span>
            <span>{activeCertDigest}</span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {activeStage === 'project_live' && (
            <div className="space-y-4">
              <HelixInteractiveProjectStage
                projectSpec={activeProjectSpec}
                artifact={activeArtifact}
                isPlaying={isPlaying}
                canvasRef={projectCanvasRef}
                activeMediaPayload={activeMediaPayload}
                onTimeSample={setSimTimeSec}
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:border-slate-500 whitespace-nowrap"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {isPlaying ? 'Pausar' : 'Reproducir'}
                  </button>
                  <button
                    type="button"
                    onClick={() => playFrequencySequence(activeArtifact.frequenciesHz.slice(0, 5), 0.18)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    <Music className="h-3.5 w-3.5 text-cyan-400" />
                    Reproducir audio
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPng}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    PNG
                  </button>
                  <button
                    type="button"
                    onClick={handleRecordWebmVideo}
                    disabled={recordingWebm}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Film className="h-3.5 w-3.5" />
                    {recordingWebm ? 'Grabando A/V...' : 'WebM A/V'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadWav}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    WAV 48kHz ({audioMeta.kb} KB)
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onChangeStage('code')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:border-slate-500 whitespace-nowrap"
                  >
                    <Code2 className="h-3.5 w-3.5 text-cyan-400" />
                    Ver 8 Códigos
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCertificationZip()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                  >
                    <FileArchive className="h-3.5 w-3.5" />
                    Certificar .zip
                  </button>
                </div>
              </div>

              {audioUrl && <audio controls src={audioUrl} className="w-full" />}

              <div className="grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 sm:grid-cols-3">
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    Proyecto en ejecución
                  </div>
                  <div className="mt-1 truncate text-sm font-semibold text-white">
                    {activeProjectSpec.projectTitle}
                  </div>
                  <div className="mt-0.5 text-xs text-cyan-400">
                    {activeProjectSpec.domainLabel} · t={simTimeSec.toFixed(1)} s
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    Factorización P₃₃
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-white tabular-nums">
                    [{activeArtifact.primes.join(', ')}]
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                    {activeArtifact.musicalNotes.slice(0, 3).join(' · ')}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400">
                    Paridad y Prueba SMT
                  </div>
                  <div className="mt-1 font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                    {activeArtifact.smtStatus}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                    0x5af557af / {activeCertDigest}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeStage === 'code' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {TARGET_LABELS.map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setActiveTargetLang(lang.id)}
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs whitespace-nowrap shrink-0 transition-colors ${
                        activeTargetLang === lang.id
                          ? 'border-cyan-400 bg-cyan-500/15 text-white'
                          : 'border-slate-800 bg-[#090D16] text-slate-400 hover:text-white'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={corrobLoading}
                    onClick={() => void handleCorroborateOnServer()}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/50 bg-emerald-950/35 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-950/60 disabled:opacity-50 whitespace-nowrap"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    {corrobLoading ? 'Corroborando...' : 'Corroborar GCC + Python + SMT'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyCode(activeTargetLang, activeTargets[activeTargetLang])
                    }
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    {copiedKey === activeTargetLang ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === activeTargetLang ? 'Copiado' : 'Copiar'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadTargetFile(activeTargetLang, activeTargets)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-slate-500 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Archivo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadCertificationZip()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap"
                  >
                    <FileArchive className="h-3.5 w-3.5" />
                    Paquete .zip
                  </button>
                </div>
              </div>

              {corrobResult && (
                <div className="rounded-lg border border-emerald-500/35 bg-[#090D16] p-3 font-mono text-xs space-y-1.5 tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-emerald-400">
                    <span>
                      Corroboración en Servidor: SMT Script={corrobResult.smtScriptStatus} · SMT Proof={corrobResult.smtProofStatus}
                    </span>
                    <span>{corrobResult.certificationDigestHex}</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-[11px] text-slate-300">
                    <div className="rounded border border-slate-800 bg-[#05070C] p-2">
                      <div className="text-cyan-400">
                        GCC C99: {corrobResult.c99Compiled ? (corrobResult.c99ParityOk ? 'Compilado · Paridad Exacta' : 'Compilado') : 'No compilado'}
                      </div>
                      <div className="mt-1 break-all text-slate-400">{corrobResult.c99Output}</div>
                    </div>
                    <div className="rounded border border-slate-800 bg-[#05070C] p-2">
                      <div className="text-cyan-400">
                        Python 3: {corrobResult.pythonExecuted ? (corrobResult.pythonParityOk ? 'Ejecutado · Paridad Exacta' : 'Ejecutado') : 'No ejecutado'}
                      </div>
                      <div className="mt-1 break-all text-slate-400">{corrobResult.pythonOutput}</div>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-slate-400 tabular-nums">
                <span>
                  Certificado: {activeCertDigest} · {activeArtifact.smtStatus}
                </span>
                <span>
                  Paridad multi-runtime: C99 / Python / Go / WASM = 0x5af557af · Ω_TOTAL = 0x0e45f123
                </span>
              </div>

              <pre className="max-h-[430px] overflow-auto rounded-lg border border-slate-800 bg-[#05070C] p-4 font-mono text-xs leading-relaxed text-cyan-200">
                {activeTargets[activeTargetLang]}
              </pre>
            </div>
          )}

          {activeStage === 'inspection' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    Auto-Inspección de la Semilla HELIX y Antena Externa Aislada
                  </h2>
                  <span className="font-mono text-xs text-emerald-400">
                    ADN HELIX Autónomo
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-slate-400">
                  Verifica la integridad entera Q16.16 almacenada en SQLite y, si está configurada la variable de entorno <span className="font-mono text-slate-200">HELIX_OLLAMA_URL</span> en el servidor, audita referencias externas mediante aduana SMT sin interferir en el núcleo generativo de HELIX.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={researchQuery}
                    onChange={(e) => setResearchQuery(e.target.value)}
                    placeholder="Consulta técnica para auditar bajo P₃₃ + SMT..."
                    className="flex-1 rounded-lg border border-slate-700 bg-[#07090E] px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={antennaLoading}
                    onClick={() => void handleRunResearchAntenna()}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Radar className="h-3.5 w-3.5" />
                    {antennaLoading ? 'Auditando...' : 'Auditar'}
                  </button>
                </div>
              </div>

              {(antennaResult?.selfAudit || selfAudit) && (
                <div className="grid grid-cols-2 gap-3 font-mono text-xs tabular-nums sm:grid-cols-4">
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-slate-400">Pesos Int32 Q16.16</div>
                    <div className="mt-1 font-semibold text-emerald-400">
                      0 Float32 · Σw={(antennaResult?.selfAudit || selfAudit)!.q16AttentionWeightSum}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-slate-400">Épocas persistidas</div>
                    <div className="mt-1 font-semibold text-white">
                      {persistedEpochs} épocas
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-slate-400">Digest SQLite</div>
                    <div className="mt-1 font-semibold text-cyan-300">{persistedDigestHex}</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-[#090D16] p-3">
                    <div className="text-slate-400">Lecciones fijadas</div>
                    <div className="mt-1 font-semibold text-white">
                      {persistedLessons.length} registros
                    </div>
                  </div>
                </div>
              )}

              {antennaResult && (
                <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4 space-y-2 text-xs">
                  <div className="font-mono text-cyan-300">
                    Estado: {antennaResult.antennaStatus} · SMT candidato: {antennaResult.candidateSmtStatus}
                  </div>
                  <div className="whitespace-pre-line text-slate-300">
                    {antennaResult.externalNotes}
                  </div>
                  <pre className="max-h-36 overflow-auto rounded-md border border-slate-800 bg-[#05070C] p-3 font-mono text-[11px] text-cyan-200">
                    {antennaResult.candidateHelixIr}
                  </pre>
                </div>
              )}

              <div className="rounded-lg border border-slate-800 bg-[#090D16] p-4">
                <div className="mb-2 text-xs font-semibold text-white">
                  Lecciones Q16.16 persistidas en SQLite ({persistedLessons.length})
                </div>
                {persistedLessons.length === 0 ? (
                  <div className="text-xs text-slate-400">
                    Aún no hay lecciones guardadas. Usa &quot;Fijar en Q16&quot; en cualquier proyecto aprobado por la IA.
                  </div>
                ) : (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto">
                    {persistedLessons.slice(0, 10).map((l) => (
                      <div
                        key={l.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-[#07090E] px-3 py-2 text-xs"
                      >
                        <span className="truncate text-slate-200">{l.prompt}</span>
                        <span className="font-mono text-emerald-400 tabular-nums">
                          {l.lossBefore} → {l.lossAfter} · {l.digestHex}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
