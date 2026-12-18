/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * HELIX ARQUITECTURA NANO DE 3 CAPAS:
 *   Capa 1 — NANOBIT (Memoria Atómica): Empaquetamiento binario Z4 (00, 01, 10, 11)
 *            + polaridad trinaria + índice P₃₃ + punto fijo Int32 Q16.16 en SoA (Zero-GC).
 *   Capa 2 — NANOCÉLULA (Ejecución y Filtrado): Cápsulas puras sin estado oculto.
 *            Actúan como vehículo espacial (payload dirigido) y filtro espectral/lógico
 *            (absorbe estados nulos 0b00 y longitudes de onda parásitas 565–600 nm).
 *   Capa 3 — NANOPÍXEL (Renderizado Sub-Onda y Campo Físico): Matriz paralela mapeada
 *            directamente a Uint32Array RGBA8 + Float32Array (fase óptica Cauchy n(λ)
 *            y viscoelasticidad Kelvin-Voigt σ = E·ε + η·ε̇) + Shader WebGL2 GLSL.
 */

import { PRIMITIVE_TOKENS } from '../data/runes';
import { getP33Index, PRIMES_P33 } from './helixKernelV2';
import { cauchyRefractiveIndex, stepKelvinVoigt, Z4Symbol } from './helixSignal';

export type NanoPhysicalMode = 'optical_display' | 'biomedical_capsule';

export interface NanobitUnpacked {
  index: number;
  z4: Z4Symbol;
  z4BinaryLabel: '0b00' | '0b01' | '0b10' | '0b11';
  polarity: -1 | 0 | 1;
  p33Index: number;
  prime: number;
  wavelengthNm: number;
  payloadTag: number;
  phaseRad: number;
  amplitude: number;
  frequencyHz: number;
  targetCoord: [number, number, number];
}

export interface NanobitMemoryBank {
  readonly capacity: number;
  readonly bytesPerNanobit: 28;
  /** Word empaquetado 32-bit:
   * bits 0..1   : Z4 (00, 01, 10, 11)
   * bits 2..3   : Polaridad (0=>-1, 1=>0, 2=>+1)
   * bits 4..9   : Índice P₃₃ (0..32)
   * bits 10..21 : Longitud de onda cuantizada [nm] (380..780)
   * bits 22..31 : Payload tag (0..1023)
   */
  readonly packedWords: Uint32Array;
  readonly phaseQ16: Int32Array;
  readonly ampQ16: Int32Array;
  readonly freqHzQ16: Int32Array;
  /** Coordenadas destino empaquetadas [x, y, z] en Q16.16 para cápsulas biomédicas / 3D */
  readonly targetCoordQ16: Int32Array;
}

export interface NanocellFilterRule {
  capsuleName: string;
  mode: NanoPhysicalMode;
  rejectNullZ4: boolean;
  allowedZ4Mask: number; // Bitmask 4 bits: bit k => permite Z4 == k
  minWavelengthNm: number;
  maxWavelengthNm: number;
  absorbParasiticAmberBand: boolean; // Absorbe banda amarilla/ámbar parásita [565..600 nm] como NanoCell LCD 1 nm
  carrierFreqHz: number;
  targetCenter: [number, number, number];
  targetRadius: number;
}

export interface NanocellFilterResult {
  capsuleName: string;
  mode: NanoPhysicalMode;
  totalInputs: number;
  passedCount: number;
  absorbedCount: number;
  absorbedNullZ4Count: number;
  absorbedSpectralCount: number;
  absorbedOutOfTargetCount: number;
  spectralPurityPct: number;
  meanTransmittedWavelengthNm: number;
  transmittedDigestHex: string;
  /** 1 = transmitido, 0 = absorbido por la membrana de la nanocélula */
  readonly passMask: Uint8Array;
}

export interface NanopixelMatrixState {
  readonly cols: number;
  readonly rows: number;
  readonly count: number;
  readonly posX: Float32Array;
  readonly posY: Float32Array;
  readonly posZ: Float32Array;
  readonly wavelengthNm: Float32Array;
  readonly phaseRad: Float32Array;
  readonly strain: Float32Array;
  readonly strainVel: Float32Array;
  readonly cauchyN: Float32Array;
  /** Búfer RGBA8 empaquetado listo para volcado directo a ImageData / GPU sin copias intermedias */
  readonly rgbaBytes: Uint8ClampedArray;
  readonly rgbaU32: Uint32Array;
  elasticityE: number;
  dampingEta: number;
}

export interface ParsedHelixNanoProgram {
  nanobitName: string;
  initialZ4: Z4Symbol;
  nanocellName: string;
  rejectNullZ4: boolean;
  allowedZ4Mask: number;
  carrierFreqHz: number;
  nanopixelName: string;
  matrixSize: number;
  mode: NanoPhysicalMode;
  elasticityE: number;
  sourceWasDeclarativeDsl: boolean;
  canonicalNanoDsl: string;
}

export interface NanoThreeLayerSnapshot {
  program: ParsedHelixNanoProgram;
  bank: NanobitMemoryBank;
  cellResult: NanocellFilterResult;
  matrix: NanopixelMatrixState;
  sampleWordsHex: string[];
}

const Q16_ONE = 65536;
const Z4_LABELS: readonly ('0b00' | '0b01' | '0b10' | '0b11')[] = [
  '0b00',
  '0b01',
  '0b10',
  '0b11',
];

function fnv1aHex(bytes: Uint8Array): string {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `0x${h.toString(16).padStart(8, '0')}`;
}

export function packNanobitWord(params: {
  z4: Z4Symbol;
  polarity: -1 | 0 | 1;
  p33Index: number;
  wavelengthNm: number;
  payloadTag: number;
}): number {
  const z4Bits = params.z4 & 0x03;
  const polBits = (params.polarity === -1 ? 0 : params.polarity === 0 ? 1 : 2) & 0x03;
  const pIdx = Math.max(0, Math.min(32, Math.floor(params.p33Index))) & 0x3f;
  const wlClamped = Math.max(380, Math.min(780, Math.round(params.wavelengthNm))) & 0xfff;
  const tag = Math.max(0, Math.min(1023, Math.floor(params.payloadTag))) & 0x3ff;

  return (
    (z4Bits |
      (polBits << 2) |
      (pIdx << 4) |
      (wlClamped << 10) |
      (tag << 22)) >>>
    0
  );
}

export function unpackNanobitWord(word: number): {
  z4: Z4Symbol;
  z4BinaryLabel: '0b00' | '0b01' | '0b10' | '0b11';
  polarity: -1 | 0 | 1;
  p33Index: number;
  prime: number;
  wavelengthNm: number;
  payloadTag: number;
} {
  const u = word >>> 0;
  const z4 = (u & 0x03) as Z4Symbol;
  const polCode = (u >>> 2) & 0x03;
  const polarity: -1 | 0 | 1 = polCode === 0 ? -1 : polCode === 1 ? 0 : 1;
  const p33Index = Math.min(32, (u >>> 4) & 0x3f);
  const wavelengthNm = (u >>> 10) & 0xfff;
  const payloadTag = (u >>> 22) & 0x3ff;

  return {
    z4,
    z4BinaryLabel: Z4_LABELS[z4],
    polarity,
    p33Index,
    prime: PRIMES_P33[p33Index] ?? 2,
    wavelengthNm,
    payloadTag,
  };
}

/**
 * Capa 1: Reserva banco contiguo de Nanobits en memoria SoA (Zero-GC).
 */
export function createNanobitMemoryBank(capacity: number = 1024): NanobitMemoryBank {
  const cap = Math.max(16, Math.min(16384, Math.floor(capacity)));
  return {
    capacity: cap,
    bytesPerNanobit: 28,
    packedWords: new Uint32Array(cap),
    phaseQ16: new Int32Array(cap),
    ampQ16: new Int32Array(cap),
    freqHzQ16: new Int32Array(cap),
    targetCoordQ16: new Int32Array(cap * 3),
  };
}

export function writeNanobitCell(
  bank: NanobitMemoryBank,
  index: number,
  params: {
    z4: Z4Symbol;
    polarity: -1 | 0 | 1;
    p33Index: number;
    wavelengthNm: number;
    payloadTag: number;
    phaseRad: number;
    amplitude: number;
    frequencyHz: number;
    targetCoord: [number, number, number];
  },
): void {
  if (index < 0 || index >= bank.capacity) return;
  bank.packedWords[index] = packNanobitWord(params);
  bank.phaseQ16[index] = Math.round(params.phaseRad * Q16_ONE) | 0;
  bank.ampQ16[index] = Math.round(Math.max(0, Math.min(2, params.amplitude)) * Q16_ONE) | 0;
  bank.freqHzQ16[index] = Math.round(Math.max(20, params.frequencyHz) * Q16_ONE) | 0;
  const off = index * 3;
  bank.targetCoordQ16[off + 0] = Math.round(params.targetCoord[0] * Q16_ONE) | 0;
  bank.targetCoordQ16[off + 1] = Math.round(params.targetCoord[1] * Q16_ONE) | 0;
  bank.targetCoordQ16[off + 2] = Math.round(params.targetCoord[2] * Q16_ONE) | 0;
}

export function readNanobitCell(bank: NanobitMemoryBank, index: number): NanobitUnpacked {
  const safeIdx = Math.max(0, Math.min(bank.capacity - 1, index));
  const core = unpackNanobitWord(bank.packedWords[safeIdx]);
  const off = safeIdx * 3;
  return {
    index: safeIdx,
    ...core,
    phaseRad: bank.phaseQ16[safeIdx] / Q16_ONE,
    amplitude: bank.ampQ16[safeIdx] / Q16_ONE,
    frequencyHz: bank.freqHzQ16[safeIdx] / Q16_ONE,
    targetCoord: [
      bank.targetCoordQ16[off + 0] / Q16_ONE,
      bank.targetCoordQ16[off + 1] / Q16_ONE,
      bank.targetCoordQ16[off + 2] / Q16_ONE,
    ],
  };
}

/**
 * Siembra un banco de Nanobits determinista en rejilla 2D/3D incluyendo estados
 * activos Z4, pulsos nulos 0b00 y longitudes de onda parásitas para probar la Nanocélula.
 */
export function populateNanobitBankFromProgram(
  bank: NanobitMemoryBank,
  program: ParsedHelixNanoProgram,
  primes: readonly number[],
  injectNoiseRatio: number = 0.22,
): void {
  const cols = Math.round(Math.sqrt(bank.capacity));
  const rows = Math.max(1, Math.ceil(bank.capacity / Math.max(1, cols)));
  const activePrimes = primes.length > 0 ? primes : [2, 7, 13, 37];

  for (let i = 0; i < bank.capacity; i++) {
    const cx = i % cols;
    const cy = Math.floor(i / cols);
    const u = cols > 1 ? (cx / (cols - 1)) * 2 - 1 : 0;
    const v = rows > 1 ? (cy / (rows - 1)) * 2 - 1 : 0;
    const r = Math.hypot(u, v);

    const pIdx = Math.max(0, getP33Index(activePrimes[i % activePrimes.length]));
    const tok = PRIMITIVE_TOKENS[pIdx] ?? PRIMITIVE_TOKENS[0];

    // Cada cierto paso determinista inyectamos estados nulos 0b00 o banda ámbar 578 nm
    // para validar que la Nanocélula los absorba antes de llegar al Nanopíxel.
    const hash = ((i * 2654435761) >>> 0) % 1000;
    const isNullNoise = hash < Math.round(injectNoiseRatio * 520);
    const isAmberParasitic = !isNullNoise && hash < Math.round(injectNoiseRatio * 1000);

    const z4: Z4Symbol = isNullNoise
      ? 0
      : (((program.initialZ4 + (i % 3)) % 3) + 1) as Z4Symbol; // {1,2,3} nunca 0b00 salvo ruido

    // Banda limpia RGB P₃₃ vs banda ámbar parásita (575-592 nm)
    const cleanBands = [448, 528, 642];
    const baseWl = isAmberParasitic
      ? 572 + (i % 24)
      : cleanBands[(pIdx + Math.floor(r * 3)) % cleanBands.length];

    const polarity: -1 | 0 | 1 = z4 === 0 ? 0 : z4 === 1 ? 1 : z4 === 2 ? 1 : -1;
    const phaseRad = z4 * (Math.PI * 0.5) + r * 1.4;
    const amp = isNullNoise ? 0.08 : 0.72 + 0.25 * Math.cos(r * 2.4);

    writeNanobitCell(bank, i, {
      z4,
      polarity,
      p33Index: pIdx,
      wavelengthNm: baseWl,
      payloadTag: (tok.prime * 7 + (i & 31)) & 0x3ff,
      phaseRad,
      amplitude: amp,
      frequencyHz: program.carrierFreqHz + (tok.frequencyHz - 432) * 0.15,
      targetCoord: [u, v, Math.sin(r * Math.PI) * 0.25],
    });
  }
}

/**
 * Capa 2: Función pura determinista de Nanocélula (sin estado global oculto).
 * Filtra estados nulos (0b00), absorbe longitudes de onda parásitas (565-600 nm)
 * y en modo biomédico restringe la liberación al volumen objetivo sano/tumor.
 */
export function evaluateNanocellCapsule(
  bank: NanobitMemoryBank,
  rule: NanocellFilterRule,
  reusePassMask?: Uint8Array,
): NanocellFilterResult {
  const passMask =
    reusePassMask && reusePassMask.length === bank.capacity
      ? reusePassMask
      : new Uint8Array(bank.capacity);

  let passedCount = 0;
  let absorbedNullZ4Count = 0;
  let absorbedSpectralCount = 0;
  let absorbedOutOfTargetCount = 0;
  let wlSum = 0;

  // Digest incremental FNV-1a exclusivamente de los payloads transmitidos
  let h = 0x811c9dc5 >>> 0;
  const cx = rule.targetCenter[0];
  const cy = rule.targetCenter[1];
  const cz = rule.targetCenter[2];
  const radSq = rule.targetRadius * rule.targetRadius;

  for (let i = 0; i < bank.capacity; i++) {
    const w = bank.packedWords[i] >>> 0;
    const z4 = (w & 0x03) as Z4Symbol;
    const wl = (w >>> 10) & 0xfff;
    const z4Allowed = ((rule.allowedZ4Mask >>> z4) & 1) === 1;

    if ((rule.rejectNullZ4 && z4 === 0) || !z4Allowed) {
      passMask[i] = 0;
      absorbedNullZ4Count++;
      continue;
    }

    const inSpectralWindow = wl >= rule.minWavelengthNm && wl <= rule.maxWavelengthNm;
    const inParasiticBand = rule.absorbParasiticAmberBand && wl >= 565 && wl <= 600;
    if (!inSpectralWindow || inParasiticBand) {
      passMask[i] = 0;
      absorbedSpectralCount++;
      continue;
    }

    if (rule.mode === 'biomedical_capsule') {
      const off = i * 3;
      const dx = bank.targetCoordQ16[off + 0] / Q16_ONE - cx;
      const dy = bank.targetCoordQ16[off + 1] / Q16_ONE - cy;
      const dz = bank.targetCoordQ16[off + 2] / Q16_ONE - cz;
      if (dx * dx + dy * dy + dz * dz > radSq) {
        passMask[i] = 0;
        absorbedOutOfTargetCount++;
        continue;
      }
    }

    passMask[i] = 1;
    passedCount++;
    wlSum += wl;
    h ^= w & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= (w >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }

  const absorbedCount = bank.capacity - passedCount;
  const totalNonNullSpectral = passedCount + absorbedSpectralCount;
  const spectralPurityPct =
    totalNonNullSpectral > 0
      ? Number(((passedCount / totalNonNullSpectral) * 100).toFixed(2))
      : 100;

  return {
    capsuleName: rule.capsuleName,
    mode: rule.mode,
    totalInputs: bank.capacity,
    passedCount,
    absorbedCount,
    absorbedNullZ4Count,
    absorbedSpectralCount,
    absorbedOutOfTargetCount,
    spectralPurityPct,
    meanTransmittedWavelengthNm:
      passedCount > 0 ? Number((wlSum / passedCount).toFixed(2)) : 0,
    transmittedDigestHex: `0x${h.toString(16).padStart(8, '0')}`,
    passMask,
  };
}

/**
 * Convierte longitud de onda visible [380..750 nm] en RGB [0..255] físicamente aproximado.
 */
export function wavelengthNmToRgb(nm: number): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;

  if (nm >= 380 && nm < 440) {
    r = -(nm - 440) / (440 - 380);
    g = 0;
    b = 1;
  } else if (nm >= 440 && nm < 490) {
    r = 0;
    g = (nm - 440) / (490 - 440);
    b = 1;
  } else if (nm >= 490 && nm < 510) {
    r = 0;
    g = 1;
    b = -(nm - 510) / (510 - 490);
  } else if (nm >= 510 && nm < 580) {
    r = (nm - 510) / (580 - 510);
    g = 1;
    b = 0;
  } else if (nm >= 580 && nm < 645) {
    r = 1;
    g = -(nm - 645) / (645 - 580);
    b = 0;
  } else if (nm >= 645 && nm <= 750) {
    r = 1;
    g = 0;
    b = 0;
  }

  let factor = 1;
  if (nm >= 380 && nm < 420) {
    factor = 0.35 + (0.65 * (nm - 380)) / (420 - 380);
  } else if (nm > 700 && nm <= 750) {
    factor = 0.35 + (0.65 * (750 - nm)) / (750 - 700);
  }

  const gamma = 0.85;
  return [
    Math.round(255 * Math.pow(Math.max(0, r * factor), gamma)),
    Math.round(255 * Math.pow(Math.max(0, g * factor), gamma)),
    Math.round(255 * Math.pow(Math.max(0, b * factor), gamma)),
  ];
}

/**
 * Capa 3: Crea matriz de Nanopíxeles con búfer directo Uint32Array RGBA8 + propiedades físicas.
 */
export function createNanopixelMatrixState(
  capacity: number = 1024,
  elasticityE: number = 22.0,
  dampingEta: number = 4.8,
): NanopixelMatrixState {
  const safeCap = Math.max(16, Math.min(16384, Math.floor(capacity)));
  const cols = Math.max(4, Math.round(Math.sqrt(safeCap)));
  const rows = Math.max(4, Math.ceil(safeCap / cols));
  const count = cols * rows;

  const rgbaBuffer = new ArrayBuffer(count * 4);
  const rgbaBytes = new Uint8ClampedArray(rgbaBuffer);
  const rgbaU32 = new Uint32Array(rgbaBuffer);

  const posX = new Float32Array(count);
  const posY = new Float32Array(count);
  const posZ = new Float32Array(count);
  const wavelengthNm = new Float32Array(count);
  const phaseRad = new Float32Array(count);
  const strain = new Float32Array(count);
  const strainVel = new Float32Array(count);
  const cauchyN = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const x = i % cols;
    const y = Math.floor(i / cols);
    posX[i] = cols > 1 ? (x / (cols - 1)) * 2 - 1 : 0;
    posY[i] = rows > 1 ? (y / (rows - 1)) * 2 - 1 : 0;
    posZ[i] = 0;
    wavelengthNm[i] = 528;
    cauchyN[i] = cauchyRefractiveIndex(528);
  }

  return {
    cols,
    rows,
    count,
    posX,
    posY,
    posZ,
    wavelengthNm,
    phaseRad,
    strain,
    strainVel,
    cauchyN,
    rgbaBytes,
    rgbaU32,
    elasticityE,
    dampingEta,
  };
}

/**
 * Modula los Nanopíxeles en paralelo sobre memoria contigua aplicando:
 *  - Filtro de membrana de la Nanocélula (si enableNanocellFilter = true)
 *  - Dispersión óptica de Cauchy n(λ)
 *  - Oscilador viscoelástico Kelvin-Voigt σ = E·ε + η·ε̇
 */
export function stepNanopixelMatrix(
  matrix: NanopixelMatrixState,
  bank: NanobitMemoryBank,
  cellResult: NanocellFilterResult,
  dt: number,
  timeSec: number,
  options: { enableNanocellFilter: boolean } = { enableNanocellFilter: true },
): { meanIntensity: number; activeNanopixels: number; meanCauchyN: number } {
  const safeDt = Math.max(0.002, Math.min(0.033, dt));
  const len = Math.min(matrix.count, bank.capacity);
  let activeNanopixels = 0;
  let intensitySum = 0;
  let nSum = 0;

  for (let i = 0; i < len; i++) {
    const word = bank.packedWords[i] >>> 0;
    const z4 = (word & 0x03) as Z4Symbol;
    const wl = (word >>> 10) & 0xfff;
    const basePhase = bank.phaseQ16[i] / Q16_ONE;
    const baseAmp = bank.ampQ16[i] / Q16_ONE;
    const freqHz = bank.freqHzQ16[i] / Q16_ONE;
    const passed = !options.enableNanocellFilter || cellResult.passMask[i] === 1;

    const n = cauchyRefractiveIndex(wl);
    matrix.wavelengthNm[i] = wl;
    matrix.cauchyN[i] = n;
    nSum += n;

    const targetStrain = passed
      ? baseAmp * Math.sin(basePhase + timeSec * (freqHz * 0.012) * n)
      : 0;

    const kv = stepKelvinVoigt(
      matrix.strain[i],
      matrix.strainVel[i],
      targetStrain,
      safeDt,
      matrix.elasticityE,
      matrix.dampingEta,
    );
    matrix.strain[i] = kv.nextStrain;
    matrix.strainVel[i] = kv.nextVelocity;

    const subWavePhase =
      basePhase +
      (2 * Math.PI * n * (Math.hypot(matrix.posX[i], matrix.posY[i]) + 0.15)) /
        Math.max(0.38, wl / 1000) +
      timeSec * 3.1;
    matrix.phaseRad[i] = subWavePhase;
    matrix.posZ[i] = kv.nextStrain * 0.18;

    let r = 6;
    let g = 10;
    let b = 18;
    if (passed) {
      activeNanopixels++;
      const [wr, wg, wb] = wavelengthNmToRgb(wl);
      const waveGain = 0.42 + 0.58 * (0.5 + 0.5 * Math.cos(subWavePhase));
      const strainBoost = Math.min(1.35, 0.72 + Math.abs(kv.nextStrain) * 0.65);
      const gain = waveGain * strainBoost;
      r = Math.min(255, Math.round(wr * gain));
      g = Math.min(255, Math.round(wg * gain));
      b = Math.min(255, Math.round(wb * gain));
      intensitySum += gain;
    } else if (!options.enableNanocellFilter) {
      // Modo diagnóstico sin filtro: resalta ruido nulo o banda parásita ámbar
      const [wr, wg, wb] = wavelengthNmToRgb(wl);
      r = z4 === 0 ? 48 : Math.round(wr * 0.7);
      g = z4 === 0 ? 18 : Math.round(wg * 0.7);
      b = z4 === 0 ? 22 : Math.round(wb * 0.45);
    }

    const byteIdx = i * 4;
    matrix.rgbaBytes[byteIdx + 0] = r;
    matrix.rgbaBytes[byteIdx + 1] = g;
    matrix.rgbaBytes[byteIdx + 2] = b;
    matrix.rgbaBytes[byteIdx + 3] = 255;
  }

  return {
    meanIntensity: len > 0 ? Number((intensitySum / len).toFixed(4)) : 0,
    activeNanopixels,
    meanCauchyN: len > 0 ? Number((nSum / len).toFixed(5)) : 1.46,
  };
}

/**
 * Parser determinista para sintaxis declarativa HELIX Nano (nanobit / nanocell / nanopixel)
 * e intenciones en lenguaje natural sobre arquitectura de 3 capas.
 */
export function parseHelixNanoDsl(prompt: string): ParsedHelixNanoProgram {
  const nanobitMatch = prompt.match(
    /nanobit\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*Z4\s*=\s*(0b[01]{2}|[0-3])/i,
  );
  const nanocellMatch = prompt.match(/nanocell\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/i);
  const nanopixelMatch = prompt.match(/nanopixel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(\d+)\s*\]/i);
  const freqMatch = prompt.match(/frecuencia\s*:\s*(\d{2,4}(?:\.\d+)?)\s*hz|(\d{2,4}(?:\.\d+)?)\s*hz/i);

  const rawZ4 = nanobitMatch?.[2]?.toLowerCase();
  const initialZ4: Z4Symbol =
    rawZ4 === '0b00' || rawZ4 === '0'
      ? 0
      : rawZ4 === '0b01' || rawZ4 === '1'
        ? 1
        : rawZ4 === '0b11' || rawZ4 === '3'
          ? 3
          : 2; // 0b10 por defecto

  const low = prompt.toLowerCase();
  const rejectNullZ4 =
    !/filter\s*\(\s*[^)]*==\s*0b00/i.test(prompt) || /!=\s*0b00/i.test(prompt);

  let allowedZ4Mask = rejectNullZ4 ? 0b1110 : 0b1111;
  const eqMatch = prompt.match(/filter\s*\(\s*[A-Za-z_][A-Za-z0-9_]*\s*==\s*(0b[01]{2})\s*\)/i);
  if (eqMatch) {
    const bitIdx = parseInt(eqMatch[1].slice(2), 2) & 0x03;
    allowedZ4Mask = 1 << bitIdx;
  }

  const mode: NanoPhysicalMode =
    /\b(biomed|fármaco|farmaco|tumor|quimioterapia|medicina|lípido|lipido|polímero|polimero|tejido)\b|c[aá]psula\s+biom[eé]dic/i.test(
      low,
    )
      ? 'biomedical_capsule'
      : 'optical_display';

  const nanobitName = nanobitMatch?.[1] || 'Fase';
  const nanocellName = nanocellMatch?.[1] || 'Capsula';
  const nanopixelName = nanopixelMatch?.[1] || 'Matriz';
  const rawSize = Number(nanopixelMatch?.[2] ?? 1024);
  const matrixSize = Math.max(64, Math.min(4096, Number.isFinite(rawSize) ? rawSize : 1024));
  const rawFreq = Number(freqMatch?.[1] ?? freqMatch?.[2] ?? 432);
  const carrierFreqHz = Math.max(40, Math.min(2400, Number.isFinite(rawFreq) ? rawFreq : 432));
  const elasticityE = /elastic/i.test(prompt) ? 24.0 : 18.0;

  const sourceWasDeclarativeDsl = Boolean(nanobitMatch || nanocellMatch || nanopixelMatch);
  const canonicalNanoDsl = [
    `// HELIX 3-Layer Nano Architecture (${mode})`,
    `nanobit ${nanobitName} : Z4 = ${Z4_LABELS[initialZ4]};`,
    ``,
    `nanocell ${nanocellName}(entrada: ${nanobitName}) {`,
    `    filter (entrada ${rejectNullZ4 ? '!= 0b00' : 'in Z4'} && band_purity != amber_565_600nm);`,
    `    payload -> transmitir(frecuencia: ${carrierFreqHz}Hz, fase: entrada, modo: ${mode});`,
    `}`,
    ``,
    `nanopixel ${nanopixelName}[${matrixSize}] <- ${nanocellName}(${nanobitName}) {`,
    `    modular_luz(longitud_onda_cauchy, elasticidad_kelvin_voigt: ${elasticityE.toFixed(1)});`,
    `}`,
  ].join('\n');

  return {
    nanobitName,
    initialZ4,
    nanocellName,
    rejectNullZ4,
    allowedZ4Mask,
    carrierFreqHz,
    nanopixelName,
    matrixSize,
    mode,
    elasticityE,
    sourceWasDeclarativeDsl,
    canonicalNanoDsl,
  };
}

export function executeNanoThreeLayerPipeline(
  prompt: string,
  primes: readonly number[],
): NanoThreeLayerSnapshot {
  const program = parseHelixNanoDsl(prompt);
  const bank = createNanobitMemoryBank(program.matrixSize);
  populateNanobitBankFromProgram(bank, program, primes, 0.24);

  const cellResult = evaluateNanocellCapsule(bank, {
    capsuleName: program.nanocellName,
    mode: program.mode,
    rejectNullZ4: program.rejectNullZ4,
    allowedZ4Mask: program.allowedZ4Mask,
    minWavelengthNm: 410,
    maxWavelengthNm: 700,
    absorbParasiticAmberBand: true,
    carrierFreqHz: program.carrierFreqHz,
    targetCenter: [0, 0, 0],
    targetRadius: program.mode === 'biomedical_capsule' ? 0.62 : 2.0,
  });

  const matrix = createNanopixelMatrixState(program.matrixSize, program.elasticityE, 4.8);
  stepNanopixelMatrix(matrix, bank, cellResult, 0.016, 0.24, {
    enableNanocellFilter: true,
  });

  const sampleWordsHex = Array.from(bank.packedWords.slice(0, 6)).map(
    (w) => `0x${(w >>> 0).toString(16).padStart(8, '0')}`,
  );

  return {
    program,
    bank,
    cellResult,
    matrix,
    sampleWordsHex,
  };
}

/**
 * Kernels GLSL WebGL2 reales para modulación paralela de Nanopíxeles sub-onda.
 */
export const HELIX_NANOPIXEL_VERTEX_SHADER = `#version 300 es
precision highp float;
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() {
  vUv = aUv;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

export const HELIX_NANOPIXEL_FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
uniform float uTimeSec;
uniform float uCarrierHz;
uniform float uElasticityE;
uniform float uFilterActive;
uniform vec3 uCauchyAbc;
out vec4 fragColor;

float cauchyIndex(float wlNm) {
  float lUm = max(0.35, wlNm / 1000.0);
  float l2 = lUm * lUm;
  return uCauchyAbc.x + uCauchyAbc.y / l2 + uCauchyAbc.z / (l2 * l2);
}

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float band = fract((vUv.x * 16.0 + vUv.y * 16.0) * 0.5);
  float wlNm = mix(448.0, 642.0, step(0.5, band));
  float n = cauchyIndex(wlNm);
  float subWave = cos(6.2831853 * n * r * 6.0 - uTimeSec * (uCarrierHz * 0.02));
  float kvAmp = 0.5 + 0.5 * sin(uElasticityE * 0.15 * r - uTimeSec * 3.0);
  float purity = mix(0.65, 1.0, uFilterActive);
  vec3 col = mix(vec3(0.04, 0.45, 0.92), vec3(0.92, 0.18, 0.24), step(0.5, band));
  fragColor = vec4(col * (0.35 + 0.65 * subWave * kvAmp) * purity, 1.0);
}`;

/**
 * Emite implementaciones nativas de la arquitectura Nanobit -> Nanocell -> Nanopixel
 * listas para acoplarse a los 8 destinos certificables de HELIX (manteniendo paridad Q16/GCC).
 */
export function buildNanoTargetsPayload(snap: NanoThreeLayerSnapshot): {
  irHeader: string;
  c99Prelude: string;
  rustPrelude: string;
  goCommentAndDefs: string;
  pythonPrelude: string;
  webgl2Code: string;
  smtAssertions: string;
  wasmComment: string;
} {
  const { program, cellResult, matrix } = snap;
  const irHeader = [
    `; NANO_ARCH_3LAYERS z4=${Z4_LABELS[program.initialZ4]} mode=${program.mode} matrix=${matrix.count}`,
    `; NANOBIT ${program.nanobitName}:Z4=${Z4_LABELS[program.initialZ4]} word0=${snap.sampleWordsHex[0] ?? '0x0'} bytes_per_cell=28`,
    `; NANOCELL ${program.nanocellName} reject_null=${program.rejectNullZ4} passed=${cellResult.passedCount}/${cellResult.totalInputs} purity=${cellResult.spectralPurityPct}% digest=${cellResult.transmittedDigestHex}`,
    `; NANOPIXEL ${program.nanopixelName}[${matrix.count}] cols=${matrix.cols} rows=${matrix.rows} freq=${program.carrierFreqHz}Hz kv_E=${program.elasticityE}`,
  ].join('\n');

  const c99Prelude = [
    `/* HELIX 3-Layer Nano Architecture (Nanobit -> Nanocell -> Nanopixel) */`,
    `#include <stdint.h>`,
    `typedef struct {`,
    `  uint32_t packed_word; /* bits 0..1=Z4, 2..3=pol, 4..9=P33, 10..21=lambda_nm, 22..31=tag */`,
    `  int32_t phase_q16;`,
    `  int32_t amp_q16;`,
    `  int32_t freq_q16;`,
    `} HelixNanobit;`,
    `static inline uint32_t helix_nanobit_z4(const HelixNanobit* nb) { return nb->packed_word & 0x3u; }`,
    `static inline uint32_t helix_nanobit_wl(const HelixNanobit* nb) { return (nb->packed_word >> 10) & 0xFFFu; }`,
    `static inline int helix_nanocell_${program.nanocellName.toLowerCase()}_filter(const HelixNanobit* nb) {`,
    `  uint32_t z4 = helix_nanobit_z4(nb);`,
    `  uint32_t wl = helix_nanobit_wl(nb);`,
    `  if (${program.rejectNullZ4 ? 'z4 == 0u' : '0'}) return 0; /* Absorbe estado nulo 0b00 */`,
    `  if (wl < 410u || wl > 700u || (wl >= 565u && wl <= 600u)) return 0; /* Filtro NanoCell 1nm */`,
    `  return 1;`,
    `}`,
    `static inline uint32_t helix_nanopixel_modulate(const HelixNanobit* nb, int32_t dt_q16) {`,
    `  if (!helix_nanocell_${program.nanocellName.toLowerCase()}_filter(nb)) return 0xFF060A12u;`,
    `  int32_t mod = (int32_t)(((int64_t)nb->phase_q16 * (int64_t)dt_q16) >> 16);`,
    `  uint32_t wl = helix_nanobit_wl(nb);`,
    `  uint32_t r = (wl > 590u) ? 235u : 28u;`,
    `  uint32_t g = (wl >= 490u && wl <= 564u) ? 228u : 86u;`,
    `  uint32_t b = (wl < 490u) ? 245u : 48u;`,
    `  uint32_t pulse = (uint32_t)((mod & 0x1F) + 210);`,
    `  return 0xFF000000u | ((b * pulse >> 8) << 16) | ((g * pulse >> 8) << 8) | (r * pulse >> 8);`,
    `}`,
    `#define HELIX_NANO_MATRIX_LEN ${matrix.count}`,
    `#define HELIX_NANO_PASSED_COUNT ${cellResult.passedCount}`,
  ].join('\n');

  const rustPrelude = [
    `// HELIX 3-Layer Nano Architecture (Zero-GC SoA)`,
    `#[repr(C)]`,
    `#[derive(Clone, Copy)]`,
    `pub struct HelixNanobit {`,
    `    pub packed_word: u32,`,
    `    pub phase_q16: i32,`,
    `    pub amp_q16: i32,`,
    `    pub freq_q16: i32,`,
    `}`,
    `pub const HELIX_NANO_MATRIX_LEN: usize = ${matrix.count};`,
    `pub const HELIX_NANO_CARRIER_HZ: u32 = ${Math.round(program.carrierFreqHz)};`,
    `#[inline]`,
    `pub fn nanocell_filter(nb: &HelixNanobit) -> bool {`,
    `    let z4 = nb.packed_word & 0x3;`,
    `    let wl = (nb.packed_word >> 10) & 0xFFF;`,
    `    (${!program.rejectNullZ4} || z4 != 0) && (410..=700).contains(&wl) && !(565..=600).contains(&wl)`,
    `}`,
    `#[inline]`,
    `pub fn nanopixel_modulate(nb: &HelixNanobit, dt_q16: i32) -> u32 {`,
    `    if !nanocell_filter(nb) { return 0xFF06_0A12; }`,
    `    let _phase = ((nb.phase_q16 as i64 * dt_q16 as i64) >> 16) as i32;`,
    `    let wl = (nb.packed_word >> 10) & 0xFFF;`,
    `    if wl > 590 { 0xFF30_3CEB } else if wl >= 490 { 0xFF30_E41C } else { 0xFFF5_561C }`,
    `}`,
  ].join('\n');

  const goCommentAndDefs = [
    `// HELIX 3-Layer Nano SoA: ${program.nanobitName}(Z4=${Z4_LABELS[program.initialZ4]}) -> ${program.nanocellName} -> ${program.nanopixelName}[${matrix.count}]`,
    `// Pureza espectral=${cellResult.spectralPurityPct}% | Transmitidos=${cellResult.passedCount}/${cellResult.totalInputs} | Digest=${cellResult.transmittedDigestHex}`,
  ].join('\n');

  const pythonPrelude = [
    `# HELIX 3-Layer Nano Architecture (Nanobit -> Nanocell -> Nanopixel)`,
    `HELIX_NANO_MATRIX_LEN = ${matrix.count}`,
    `HELIX_NANO_CARRIER_HZ = ${program.carrierFreqHz}`,
    `HELIX_NANO_PURITY_PCT = ${cellResult.spectralPurityPct}`,
    `def nanocell_filter(packed_word: int) -> bool:`,
    `    z4 = packed_word & 0x3`,
    `    wl = (packed_word >> 10) & 0xFFF`,
    `    return (${program.rejectNullZ4 ? 'z4 != 0' : 'True'}) and (410 <= wl <= 700) and not (565 <= wl <= 600)`,
    `def nanopixel_rgba_u32(packed_word: int) -> int:`,
    `    if not nanocell_filter(packed_word): return 0xFF060A12`,
    `    wl = (packed_word >> 10) & 0xFFF`,
    `    return 0xFF303CEB if wl > 590 else (0xFF30E41C if wl >= 490 else 0xFFF5561C)`,
  ].join('\n');

  const webgl2Code = [
    `// HELIX Nanopixel Sub-Wavelength Parallel Shader (${program.nanopixelName}[${matrix.count}])`,
    HELIX_NANOPIXEL_FRAGMENT_SHADER,
  ].join('\n');

  const smtAssertions = [
    `; === OBLIGACIONES FORMALES NANOBIT -> NANOCELL -> NANOPIXEL ===`,
    `(declare-const nb_z4 Int)`,
    `(declare-const nb_wl_nm Int)`,
    `(declare-const np_matrix_idx Int)`,
    `(assert (and (>= nb_z4 1) (<= nb_z4 3))) ; Nanocell absorbe 0b00`,
    `(assert (and (>= nb_wl_nm 410) (<= nb_wl_nm 700) (or (< nb_wl_nm 565) (> nb_wl_nm 600)))) ; Filtro espectral NanoCell`,
    `(assert (and (>= np_matrix_idx 0) (< np_matrix_idx ${matrix.count})))`,
  ].join('\n');

  const wasmComment = `;; NANO_3LAYERS matrix=${matrix.count} z4=${Z4_LABELS[program.initialZ4]} purity=${cellResult.spectralPurityPct}% digest=${cellResult.transmittedDigestHex}`;

  return {
    irHeader,
    c99Prelude,
    rustPrelude,
    goCommentAndDefs,
    pythonPrelude,
    webgl2Code,
    smtAssertions,
    wasmComment,
  };
}

export function getNanoWordsDigestHex(bank: NanobitMemoryBank): string {
  return fnv1aHex(new Uint8Array(bank.packedWords.buffer, bank.packedWords.byteOffset, bank.packedWords.byteLength));
}
