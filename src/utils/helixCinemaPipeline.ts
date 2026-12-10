/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PRIMITIVE_TOKENS, PrimitiveToken, TOKEN_BY_PRIME } from '../data/runes';
import { INITIAL_COMPOUND_VOCABULARY } from '../data/vocabulary';
import { runExhaustive23LawUnification } from './helixGrandUnification';
import { getP33Index, PRIMES_P33 } from './helixKernelV2';
import { HelixMultilingualTransducer } from './helixMultilingualTransducer';
import { projectDeepModelLogitsToP33 } from './helixNeuralEngine';
import { verifyHelixScriptWithNativeSmt } from './helixNativeSmt';
import { getSharedHelixDeepModel } from './helixP33MultimodalSim';
import { compileHelixScript, verifyHelixProgram } from './helixVm';

export interface PhonemeFormantSignature {
  index: number;
  glyph: string;
  osTag: string;
  phoneme: string;
  prime: number;
  frequencyHz: number;
  colorHex: string;
  f1Hz: number;
  f2Hz: number;
  f3Hz: number;
  jawOpen: number;
  lipRound: number;
  browLift: number;
  articulationType: 'vocal' | 'fricativa' | 'oclusiva' | 'nasal_liquida';
}

export interface LiveFormantMatchResult {
  f1Hz: number;
  f2Hz: number;
  f3Hz: number;
  rmsEnergy: number;
  spectralCentroidHz: number;
  matched: PhonemeFormantSignature;
  distanceHz: number;
  confidence: number;
  jawOpen: number;
  lipRound: number;
  browLift: number;
  timestampMs: number;
}

export interface OrygenLutPreset {
  id: string;
  name: string;
  exposure: number;
  contrast: number;
  saturation: number;
  tintHex: string;
  rimHex: string;
  moodNote: string;
}

export interface OrygenStoryboardShot {
  shotNumber: number;
  label: string;
  durationSec: number;
  cameraMove: string;
  lightingKey: string;
  primeP33: number;
  glyph: string;
  phoneme: string;
  frequencyHz: number;
  colorHex: string;
  voiceLine: string;
  jawPulse: number;
}

export interface GaldrSceneSequencePackage {
  schemaVersion: 'galdr-1.0';
  projectId: string;
  title: string;
  prompt: string;
  createdAtIso: string;
  sourceEngine: 'ollama_local' | 'helix_deterministic_aduana';
  ollamaModel?: string;
  smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
  vmStatus: string;
  p33Signature: number[];
  preproduction: {
    logline: string;
    aspectRatio: '16:9' | '2.39:1';
    artDirection: string;
    primaryColorHex: string;
    unifiedOmegaHex: string;
    shots: OrygenStoryboardShot[];
  };
  generation: {
    ipaTimeline: {
      tSec: number;
      phoneme: string;
      prime: number;
      glyph: string;
      f1Hz: number;
      f2Hz: number;
      f3Hz: number;
      jawOpen: number;
      lipRound: number;
    }[];
    baseFrequencyHz: number;
    harmonicLayerHz: number[];
    helixIrScript: string;
  };
  postproduction: {
    lut: OrygenLutPreset;
    targetFps: 60 | 120;
    audioMasterDb: number;
    broadcastReady: boolean;
  };
  payloadBytes: number;
}

export const ORYGEN_LUT_PRESETS: OrygenLutPreset[] = [
  {
    id: 'orygen_cyan_gold',
    name: 'ORYGEN Cine Cyan–Ámbar',
    exposure: 1.12,
    contrast: 1.08,
    saturation: 1.12,
    tintHex: '#38bdf8',
    rimHex: '#f59e0b',
    moodNote: 'Contraste cinematográfico anamórfico con clave fría y acento cálido.',
  },
  {
    id: 'helix_omega_singularity',
    name: 'Singularidad Solar Ω₁',
    exposure: 1.18,
    contrast: 1.1,
    saturation: 1.18,
    tintHex: '#fbbf24',
    rimHex: '#22d3ee',
    moodNote: 'Luminancia fasorial unificada derivada del colapso de las 23 leyes.',
  },
  {
    id: 'orygen_noir_p33',
    name: 'ORYGEN Noir P₃₃',
    exposure: 0.96,
    contrast: 1.24,
    saturation: 0.88,
    tintHex: '#818cf8',
    rimHex: '#38bdf8',
    moodNote: 'Bajo clave dramático con contorno especular pronunciado.',
  },
  {
    id: 'orygen_neutral_rec709',
    name: 'Rec.709 Estudio Neutro',
    exposure: 1.04,
    contrast: 1.0,
    saturation: 1.0,
    tintHex: '#7dd3fc',
    rimHex: '#e0f2fe',
    moodNote: 'Referencia calibrada de estudio sin sesgo cromático.',
  },
];

// Tabla bio-acústica exacta de los 33 fonemas AFI del alfabeto HELIX (F1, F2, F3 + cinemática facial)
const IPA_ACOUSTIC_ANCHORS: Record<
  string,
  {
    f1: number;
    f2: number;
    f3: number;
    jaw: number;
    round: number;
    brow: number;
    kind: PhonemeFormantSignature['articulationType'];
  }
> = {
  '/f/': { f1: 360, f2: 1450, f3: 2450, jaw: 0.08, round: 0.18, brow: 0.01, kind: 'fricativa' },
  '/u/': { f1: 310, f2: 870, f3: 2250, jaw: 0.12, round: 0.88, brow: 0.02, kind: 'vocal' },
  '/θ/': { f1: 390, f2: 1620, f3: 2580, jaw: 0.1, round: 0.12, brow: 0.01, kind: 'fricativa' },
  '/o/': { f1: 480, f2: 960, f3: 2380, jaw: 0.2, round: 0.78, brow: 0.02, kind: 'vocal' },
  '/r/': { f1: 420, f2: 1380, f3: 2050, jaw: 0.14, round: 0.34, brow: 0.015, kind: 'nasal_liquida' },
  '/k/': { f1: 330, f2: 1780, f3: 2640, jaw: 0.15, round: 0.1, brow: 0.02, kind: 'oclusiva' },
  '/g/': { f1: 315, f2: 1710, f3: 2560, jaw: 0.14, round: 0.12, brow: 0.01, kind: 'oclusiva' },
  '/w/': { f1: 300, f2: 760, f3: 2200, jaw: 0.11, round: 0.92, brow: 0.02, kind: 'nasal_liquida' },
  '/h/': { f1: 520, f2: 1520, f3: 2520, jaw: 0.19, round: 0.16, brow: 0.025, kind: 'fricativa' },
  '/n/': { f1: 340, f2: 1660, f3: 2680, jaw: 0.1, round: 0.14, brow: 0.01, kind: 'nasal_liquida' },
  '/i/': { f1: 280, f2: 2280, f3: 3050, jaw: 0.09, round: 0.04, brow: 0.03, kind: 'vocal' },
  '/j/': { f1: 290, f2: 2180, f3: 2940, jaw: 0.1, round: 0.08, brow: 0.025, kind: 'nasal_liquida' },
  '/ç/': { f1: 330, f2: 2090, f3: 2890, jaw: 0.11, round: 0.1, brow: 0.02, kind: 'fricativa' },
  '/p/': { f1: 350, f2: 1120, f3: 2310, jaw: 0.03, round: 0.45, brow: 0.01, kind: 'oclusiva' },
  '/ks/': { f1: 380, f2: 1940, f3: 2840, jaw: 0.12, round: 0.15, brow: 0.02, kind: 'fricativa' },
  '/s/': { f1: 340, f2: 1990, f3: 3120, jaw: 0.07, round: 0.08, brow: 0.015, kind: 'fricativa' },
  '/t/': { f1: 345, f2: 1760, f3: 2740, jaw: 0.09, round: 0.1, brow: 0.015, kind: 'oclusiva' },
  '/b/': { f1: 325, f2: 1080, f3: 2280, jaw: 0.04, round: 0.42, brow: 0.01, kind: 'oclusiva' },
  '/e/': { f1: 450, f2: 2020, f3: 2780, jaw: 0.17, round: 0.08, brow: 0.02, kind: 'vocal' },
  '/m/': { f1: 310, f2: 1040, f3: 2260, jaw: 0.02, round: 0.52, brow: 0.01, kind: 'nasal_liquida' },
  '/l/': { f1: 375, f2: 1490, f3: 2540, jaw: 0.13, round: 0.2, brow: 0.015, kind: 'nasal_liquida' },
  '/ŋ/': { f1: 365, f2: 1320, f3: 2420, jaw: 0.11, round: 0.24, brow: 0.01, kind: 'nasal_liquida' },
  '/d/': { f1: 335, f2: 1690, f3: 2660, jaw: 0.1, round: 0.12, brow: 0.015, kind: 'oclusiva' },
  '/ø/': { f1: 430, f2: 1580, f3: 2340, jaw: 0.16, round: 0.68, brow: 0.02, kind: 'vocal' },
  '/ɑ/': { f1: 740, f2: 1180, f3: 2510, jaw: 0.3, round: 0.16, brow: 0.03, kind: 'vocal' },
  '/æ/': { f1: 680, f2: 1740, f3: 2620, jaw: 0.27, round: 0.08, brow: 0.028, kind: 'vocal' },
  '/y/': { f1: 295, f2: 1860, f3: 2390, jaw: 0.1, round: 0.82, brow: 0.025, kind: 'vocal' },
  '/io/': { f1: 400, f2: 1540, f3: 2620, jaw: 0.19, round: 0.48, brow: 0.022, kind: 'vocal' },
  '/ea/': { f1: 590, f2: 1680, f3: 2690, jaw: 0.25, round: 0.18, brow: 0.025, kind: 'vocal' },
  '/kw/': { f1: 360, f2: 980, f3: 2320, jaw: 0.13, round: 0.72, brow: 0.02, kind: 'oclusiva' },
  '/kˠ/': { f1: 390, f2: 1240, f3: 2440, jaw: 0.15, round: 0.3, brow: 0.018, kind: 'oclusiva' },
  '/gˠ/': { f1: 370, f2: 1190, f3: 2410, jaw: 0.14, round: 0.32, brow: 0.018, kind: 'oclusiva' },
  '/st/': { f1: 355, f2: 1880, f3: 2980, jaw: 0.08, round: 0.1, brow: 0.02, kind: 'fricativa' },
};

export const P33_PHONEME_FORMANT_TABLE: PhonemeFormantSignature[] = PRIMITIVE_TOKENS.map(
  (tok: PrimitiveToken) => {
    const anchor = IPA_ACOUSTIC_ANCHORS[tok.phoneme] ?? {
      f1: 450,
      f2: 1500,
      f3: 2500,
      jaw: 0.14,
      round: 0.2,
      brow: 0.015,
      kind: 'vocal' as const,
    };
    return {
      index: tok.index,
      glyph: tok.glyph,
      osTag: tok.osTag,
      phoneme: tok.phoneme,
      prime: tok.prime,
      frequencyHz: tok.frequencyHz,
      colorHex: tok.colorHex,
      f1Hz: anchor.f1,
      f2Hz: anchor.f2,
      f3Hz: anchor.f3,
      jawOpen: anchor.jaw,
      lipRound: anchor.round,
      browLift: anchor.brow,
      articulationType: anchor.kind,
    };
  },
);

/**
 * Mapea cualquier terna de formantes vocales (F1, F2, F3) en Hz hacia el fonema AFI más cercano
 * dentro de la biyección exacta de 33 tokens P_33 y calcula la tensión facial humana del avatar.
 */
export function matchFormantsToP33Phoneme(
  f1Hz: number,
  f2Hz: number,
  f3Hz: number,
  rmsEnergy: number = 0.28,
  spectralCentroidHz: number = (f1Hz + f2Hz) * 0.5,
): LiveFormantMatchResult {
  const safeF1 = Math.max(200, Math.min(950, f1Hz));
  const safeF2 = Math.max(600, Math.min(2700, f2Hz));
  const safeF3 = Math.max(1800, Math.min(3600, f3Hz));

  let best = P33_PHONEME_FORMANT_TABLE[0];
  let bestScore = Infinity;

  for (let i = 0; i < P33_PHONEME_FORMANT_TABLE.length; i++) {
    const entry = P33_PHONEME_FORMANT_TABLE[i];
    // Ponderación perceptual Bark-like: F1 (altura mandibular) y F2 (protrusión/retracción) dominan
    const d1 = (safeF1 - entry.f1Hz) / 140;
    const d2 = (safeF2 - entry.f2Hz) / 280;
    const d3 = (safeF3 - entry.f3Hz) / 420;
    const dist = Math.sqrt(d1 * d1 * 1.45 + d2 * d2 * 1.25 + d3 * d3 * 0.55);
    if (dist < bestScore) {
      bestScore = dist;
      best = entry;
    }
  }

  const distanceHz = Number(
    Math.hypot(
      (safeF1 - best.f1Hz) * 0.7,
      (safeF2 - best.f2Hz) * 0.5,
      (safeF3 - best.f3Hz) * 0.25,
    ).toFixed(1),
  );
  const confidence = Number(Math.max(0.05, Math.min(0.99, Math.exp(-bestScore * 0.42))).toFixed(3));
  const ampScale = Math.max(0.25, Math.min(1.4, rmsEnergy * 2.6));

  return {
    f1Hz: Math.round(safeF1),
    f2Hz: Math.round(safeF2),
    f3Hz: Math.round(safeF3),
    rmsEnergy: Number(rmsEnergy.toFixed(4)),
    spectralCentroidHz: Math.round(spectralCentroidHz),
    matched: best,
    distanceHz,
    confidence,
    jawOpen: Number(Math.min(0.34, best.jawOpen * ampScale + (safeF1 - 280) * 0.00018).toFixed(3)),
    lipRound: Number(Math.min(0.95, best.lipRound).toFixed(3)),
    browLift: Number(Math.min(0.045, best.browLift * ampScale).toFixed(3)),
    timestampMs: Date.now(),
  };
}

/**
 * Extrae F1, F2, F3 desde un espectro FFT real de Web Audio (`AnalyserNode.getByteFrequencyData`)
 * y nivel RMS de muestras PCM temporales (`getFloatTimeDomainData` o `getByteTimeDomainData`).
 */
export function extractFormantsFromPcmSpectrum(
  freqBins: Uint8Array,
  sampleRateHz: number,
  rmsEnergy: number,
): LiveFormantMatchResult {
  const fftSize = freqBins.length * 2;
  const hzPerBin = sampleRateHz / Math.max(2, fftSize);

  const pickPeakHz = (minHz: number, maxHz: number, fallbackHz: number): number => {
    const startBin = Math.max(1, Math.floor(minHz / hzPerBin));
    const endBin = Math.min(freqBins.length - 1, Math.ceil(maxHz / hzPerBin));
    let maxVal = -1;
    let bestBin = startBin;

    for (let b = startBin; b <= endBin; b++) {
      const mag = freqBins[b];
      if (mag > maxVal) {
        maxVal = mag;
        bestBin = b;
      }
    }

    if (maxVal < 18) return fallbackHz;

    // Centroide parabólico local (+/- 3 bins alrededor del pico dominante para evitar arrastre de F3 en banda F2)
    let weightedSum = 0;
    let weightTotal = 0;
    const winStart = Math.max(startBin, bestBin - 3);
    const winEnd = Math.min(endBin, bestBin + 3);
    for (let b = winStart; b <= winEnd; b++) {
      const mag = freqBins[b];
      if (mag > 8) {
        weightedSum += b * hzPerBin * mag;
        weightTotal += mag;
      }
    }
    return weightTotal > 0 ? weightedSum / weightTotal : bestBin * hzPerBin;
  };

  const f1 = pickPeakHz(240, 840, 480);
  const f2 = pickPeakHz(850, 2320, 1520);
  const f3 = pickPeakHz(2330, 3550, 2580);

  let num = 0;
  let den = 0;
  for (let b = 1; b < freqBins.length; b++) {
    const mag = freqBins[b];
    if (mag > 8) {
      num += b * hzPerBin * mag;
      den += mag;
    }
  }
  const centroid = den > 0 ? num / den : (f1 + f2) * 0.5;

  return matchFormantsToP33Phoneme(f1, f2, f3, rmsEnergy, centroid);
}

/**
 * Compila una intención creativa cinematográfica (ORYGEN FILMS 3-Phase Pipeline) en un paquete
 * `.galdr.json` compacto (< 50 KB), verificado por SMT (`PROVEN_SAT`) y VM HELIX.
 */
export function compileCinemaProjectToGaldr(params: {
  prompt: string;
  lutId?: string;
  targetFps?: 60 | 120;
  sourceEngine?: 'ollama_local' | 'helix_deterministic_aduana';
  ollamaModel?: string;
  externalHelixLines?: string[];
}): GaldrSceneSequencePackage {
  const prompt = params.prompt.trim() || 'Escena cinematográfica holográfica en P₃₃ con voz humana y coherencia Ω₁';
  const lut = ORYGEN_LUT_PRESETS.find((l) => l.id === params.lutId) ?? ORYGEN_LUT_PRESETS[0];
  const targetFps: 60 | 120 = params.targetFps === 120 ? 120 : 60;

  const { model } = getSharedHelixDeepModel();
  const bosId = model.stoi.get('<BOS>') ?? 0;
  const neuralLogits = projectDeepModelLogitsToP33(model, [bosId], PRIMES_P33);

  const transducer = new HelixMultilingualTransducer();
  const tr = transducer.executeFullPipeline({ text: prompt, language: 'auto' }, neuralLogits);
  const uni = runExhaustive23LawUnification();

  // Usar líneas opcionales propuestas por Ollama local SOLO si pasan el verificador SMT nativo;
  // en caso contrario aplicar el pipeline determinista certificado.
  let candidateScript = tr.compiledHelixScript;
  if (params.externalHelixLines && params.externalHelixLines.length > 0) {
    const joined = ['ᛇᚢ', 'ᛗᚦ root', ...params.externalHelixLines, 'ᚳᛏ'].join('\n');
    const extSmt = verifyHelixScriptWithNativeSmt(joined, 'OLLAMA_ADUANA_SMT');
    if (extSmt.status === 'SAT') {
      candidateScript = joined;
    }
  }

  const smtCheck = verifyHelixScriptWithNativeSmt(candidateScript, 'ORYGEN_GALDR_GATE');
  const compiledVm = compileHelixScript(candidateScript, INITIAL_COMPOUND_VOCABULARY);
  const vmCheck = verifyHelixProgram(compiledVm);

  const actionPrimes = tr.ast.actions.map((a) => a.primeToken);
  const basePrimes = actionPrimes.length >= 3 ? actionPrimes : [2, 7, 37, 131];
  const p33Signature = Array.from(new Set([...basePrimes, tr.selectedToken])).filter(
    (p) => getP33Index(p) >= 0,
  );

  const cameraMoves = [
    'Travelling orbital lento +12° en eje Y',
    'Plano medio estático con dolly-in 35mm',
    'Plano detalle iris P₃₃ + seguimiento de mirada',
    'Plano abierto holográfico con barrido Ω₁',
  ];
  const lightingKeys = [
    `Key ${lut.tintHex} 5600K · Rim ${lut.rimHex}`,
    `Clave baja especular + halo ${uni.singleColor.colorHex}`,
    `Luz volumétrica f/1.8 con acento ${lut.tintHex}`,
    `Equilibrio Rec.709 / LUT ${lut.name}`,
  ];
  const voiceLines = [
    `Inicializando núcleo ORYGEN sobre subanillo primo ${p33Signature[0] ?? 2}.`,
    `Invariantes SMT validados: trayectoria acústica ${prompt.slice(0, 64)}.`,
    `Síntesis facial en fase con color ${uni.singleColor.colorHex} y tono ${uni.singleNoteName}.`,
    `Master .galdr.json listo para emisión multipantalla a ${targetFps} FPS.`,
  ];

  const shots: OrygenStoryboardShot[] = [0, 1, 2, 3].map((idx) => {
    const p = p33Signature[idx % p33Signature.length] ?? PRIMES_P33[idx];
    const tok = TOKEN_BY_PRIME.get(p) ?? PRIMITIVE_TOKENS[idx];
    return {
      shotNumber: idx + 1,
      label: ['Apertura / Hook Visual', 'Desarrollo / Tensión P₃₃', 'Clímax Holográfico', 'Cierre y Emisión'][idx],
      durationSec: idx === 2 ? 3.5 : 2.5,
      cameraMove: cameraMoves[idx],
      lightingKey: lightingKeys[idx],
      primeP33: tok.prime,
      glyph: tok.glyph,
      phoneme: tok.phoneme,
      frequencyHz: tok.frequencyHz,
      colorHex: tok.colorHex,
      voiceLine: voiceLines[idx],
      jawPulse: Number((0.12 + (idx % 3) * 0.05).toFixed(2)),
    };
  });

  // Generar timeline de fonemas AFI sincronizado con la línea temporal de 11 s
  const ipaTimeline = Array.from({ length: 12 }, (_, step) => {
    const p = p33Signature[step % p33Signature.length] ?? PRIMES_P33[step % 33];
    const tok = TOKEN_BY_PRIME.get(p) ?? PRIMITIVE_TOKENS[step % PRIMITIVE_TOKENS.length];
    const sig =
      P33_PHONEME_FORMANT_TABLE.find((x) => x.prime === tok.prime) ??
      P33_PHONEME_FORMANT_TABLE[0];
    return {
      tSec: Number((step * 0.9).toFixed(2)),
      phoneme: sig.phoneme,
      prime: sig.prime,
      glyph: sig.glyph,
      f1Hz: sig.f1Hz,
      f2Hz: sig.f2Hz,
      f3Hz: sig.f3Hz,
      jawOpen: sig.jawOpen,
      lipRound: sig.lipRound,
    };
  });

  const basePkg: GaldrSceneSequencePackage = {
    schemaVersion: 'galdr-1.0',
    projectId: `galdr_${Date.now().toString(36)}`,
    title: `ORYGEN × HELIX · ${tr.ast.domain}`,
    prompt,
    createdAtIso: new Date().toISOString(),
    sourceEngine: params.sourceEngine ?? 'helix_deterministic_aduana',
    ollamaModel: params.ollamaModel,
    smtStatus: smtCheck.status === 'SAT' && vmCheck.status === 'VERIFICADO' ? 'PROVEN_SAT' : 'SMT_REJECTED',
    vmStatus: vmCheck.status,
    p33Signature,
    preproduction: {
      logline: `Secuencia audiovisual determinista generada para "${prompt.slice(0, 96)}" bajo geometría P₃₃ y cierre SMT.`,
      aspectRatio: '16:9',
      artDirection: `${lut.name} · ${lut.moodNote}`,
      primaryColorHex: shots[0]?.colorHex ?? '#38bdf8',
      unifiedOmegaHex: uni.singleColor.colorHex,
      shots,
    },
    generation: {
      ipaTimeline,
      baseFrequencyHz: uni.singleFrequencyHz,
      harmonicLayerHz: p33Signature.map(
        (p) => Number(((TOKEN_BY_PRIME.get(p) ?? PRIMITIVE_TOKENS[0]).frequencyHz).toFixed(2)),
      ),
      helixIrScript: candidateScript,
    },
    postproduction: {
      lut,
      targetFps,
      audioMasterDb: -1.0,
      broadcastReady: smtCheck.status === 'SAT',
    },
    payloadBytes: 0,
  };

  const jsonStr = JSON.stringify(basePkg);
  basePkg.payloadBytes = new TextEncoder().encode(jsonStr).length;
  return basePkg;
}
