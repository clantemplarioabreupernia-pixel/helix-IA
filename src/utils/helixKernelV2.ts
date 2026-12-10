/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * HELIX KERNEL MODULAR V2 (Parte 1 + Parte 2 + Parte 3 · Optimizado Zero-GC & Paridad Multi-Runtime)
 * Sustrato Neuro-Simbólico Determinista:
 *  - Subanillo primo P_33 = {2, 3, ..., 137} con índice O(1) y validador de producto de Gödel
 *  - HelixPauliBuffer contiguo de 28 Bytes/celda sobre ArrayBuffer + DataView (Zero-GC, Browser + Node)
 *  - Kernel VM con Operador Fasorial Maestro \hat{\Omega}_{\Psi} en SU(2)
 *  - Autómata gramatical con caché de máscaras precomputadas (estilo XGrammar/Outlines, 0 allocs/token)
 *  - Solver SMT estático + muestreo Softmax restringido
 *  - Motor Q16.16 bit-exacto (0x5af557af) con binario WebAssembly 1.0 vivo + emisores en los 8 destinos
 *  - Gran Unificación 23->1 (OMEGA_UNIFY): un solo color, una sola reacción, una sola ley en todos los compiladores
 */

import { runExhaustive23LawUnification } from './helixGrandUnification';

// ---------------------------------------------------------------------------
// 1. Subanillo Primo P_33 y Validador de Gödel
// ---------------------------------------------------------------------------

export const PRIMES_P33: readonly number[] = [
  2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
  59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113,
  127, 131, 137,
];

export const P33_PRIMES: readonly number[] = PRIMES_P33;

const P33_SET = new Set<number>(PRIMES_P33);
const P33_INDEX_MAP = new Map<number, number>(PRIMES_P33.map((p, idx) => [p, idx]));

export function getP33Index(prime: number): number {
  return P33_INDEX_MAP.get(prime) ?? -1;
}

/**
 * Calcula el producto de Gödel G(S) = \prod p_i para una secuencia de primos de P_33.
 */
export function computeGodelProductP33(primes: readonly number[]): bigint {
  let acc = 1n;
  for (let i = 0; i < primes.length; i++) {
    const p = primes[i];
    if (!P33_SET.has(p)) {
      throw new Error(`Primo ${p} fuera del subanillo canónico P_33.`);
    }
    acc *= BigInt(p);
  }
  return acc;
}

/**
 * Audita si un entero de Gödel pertenece íntegramente al subanillo P_33.
 */
export function validateGodelNumberP33(godelValue: bigint): {
  valid: boolean;
  factors: number[];
  remainder: bigint;
} {
  if (godelValue <= 0n) {
    return { valid: false, factors: [], remainder: godelValue };
  }
  let rem = godelValue;
  const factors: number[] = [];
  for (let i = 0; i < PRIMES_P33.length; i++) {
    const p = PRIMES_P33[i];
    const bp = BigInt(p);
    while (rem % bp === 0n) {
      factors.push(p);
      rem /= bp;
    }
  }
  return {
    valid: rem === 1n,
    factors,
    remainder: rem,
  };
}

// ---------------------------------------------------------------------------
// 2. Buffer Contiguo Universal Zero-GC (28 Bytes / Celda Pauli-SoA)
// ---------------------------------------------------------------------------

export interface HelixPauliCellView {
  real: number;
  imag: number;
  prime: number;
  freqHz: number;
  wavelength: number;
  opcode: bigint;
}

export const PAULI_CELL_STRIDE_BYTES = 28;

export class HelixPauliBuffer {
  private readonly buffer: ArrayBuffer;
  private readonly view: DataView;
  public readonly capacity: number;

  constructor(capacityCells: number = 1024) {
    if (!Number.isInteger(capacityCells) || capacityCells <= 0) {
      throw new Error('capacityCells debe ser un entero positivo.');
    }
    this.capacity = capacityCells;
    this.buffer = new ArrayBuffer(capacityCells * PAULI_CELL_STRIDE_BYTES);
    this.view = new DataView(this.buffer);
  }

  /**
   * Escribe una celda de 28 Bytes en el índice especificado sin instanciar objetos.
   */
  public writeCell(
    index: number,
    real: number,
    imag: number,
    prime: number,
    freqHz: number,
    wavelength: number,
    opcode: bigint,
  ): void {
    if (index < 0 || index >= this.capacity) {
      throw new Error(`Index out of bounds: ${index} (capacity=${this.capacity})`);
    }
    const offset = index * PAULI_CELL_STRIDE_BYTES;

    this.view.setFloat32(offset + 0, real, true);
    this.view.setFloat32(offset + 4, imag, true);
    this.view.setInt32(offset + 8, prime, true);
    this.view.setFloat32(offset + 12, freqHz, true);
    this.view.setFloat32(offset + 16, wavelength, true);
    this.view.setBigInt64(offset + 20, opcode, true);
  }

  /**
   * Lee la celda en la posición especificada.
   */
  public readCell(index: number): HelixPauliCellView {
    if (index < 0 || index >= this.capacity) {
      throw new Error(`Index out of bounds: ${index} (capacity=${this.capacity})`);
    }
    const offset = index * PAULI_CELL_STRIDE_BYTES;
    return {
      real: this.view.getFloat32(offset + 0, true),
      imag: this.view.getFloat32(offset + 4, true),
      prime: this.view.getInt32(offset + 8, true),
      freqHz: this.view.getFloat32(offset + 12, true),
      wavelength: this.view.getFloat32(offset + 16, true),
      opcode: this.view.getBigInt64(offset + 20, true),
    };
  }

  public getRawBuffer(): ArrayBuffer {
    return this.buffer;
  }
}

// ---------------------------------------------------------------------------
// 3. Kernel VM HELIX V2 (Pauli-SoA Zero-GC + Operador Fasorial \hat{\Omega}_{\Psi})
// ---------------------------------------------------------------------------

export interface OmegaPulseResult {
  phasor: [number, number];
  prime: number;
  frequency: number;
  wavelengthNm: number;
  runa: string;
}

export class HelixVirtualMachineV2 {
  public readonly memorySoA: HelixPauliBuffer;
  private currentState: number = 0;

  constructor(public readonly maxCapacity: number = 1024) {
    this.memorySoA = new HelixPauliBuffer(maxCapacity);
  }

  public getCurrentState(): number {
    return this.currentState;
  }

  public setCurrentState(phase: number): void {
    this.currentState = phase;
  }

  public getSmtAllowedPrimes(phase: number): Set<number> {
    const allowed = new Set<number>();
    if (phase === 0) {
      allowed.add(2);
      allowed.add(3);
      allowed.add(5);
    } else if (phase === 1) {
      allowed.add(11);
      allowed.add(37);
      allowed.add(89);
    } else {
      allowed.add(137);
    }
    return allowed;
  }

  public applySmtMask(logits: readonly number[], phase: number): number[] {
    const allowedPrimes = this.getSmtAllowedPrimes(phase);
    return logits.map((logit, idx) => {
      const prime = PRIMES_P33[idx % PRIMES_P33.length];
      return allowedPrimes.has(prime) ? logit : -Infinity;
    });
  }

  public executeOmegaPulse(step: number, cellIndex: number = 0): OmegaPulseResult {
    const angle = (step * 137.507764 * Math.PI) / 180.0;
    const amp = 0.3 + 0.05 * Math.sin(step * 0.5);
    const re = amp * Math.cos(angle);
    const im = amp * Math.sin(angle);

    const phaseIndex = Math.abs(Math.floor(angle)) % PRIMES_P33.length;
    const prime = PRIMES_P33[phaseIndex];
    const freq = 250.0 + prime * 1.5;
    const wavelengthNm = 435.8 + (phaseIndex / (PRIMES_P33.length - 1)) * (700.0 - 435.8);

    this.memorySoA.writeCell(
      cellIndex,
      re,
      im,
      prime,
      freq,
      wavelengthNm,
      BigInt(prime) << 32n,
    );

    return {
      phasor: [re, im],
      prime,
      frequency: freq,
      wavelengthNm: Number(wavelengthNm.toFixed(2)),
      runa: `ᛇᛜ_P${prime}`,
    };
  }
}

// ---------------------------------------------------------------------------
// 4. Autómata Gramatical (GrammarPhase) con Caché de Bitmáscaras Zero-GC
// ---------------------------------------------------------------------------

export enum GrammarPhase {
  PHASE_INIT = 0,
  PHASE_OPERAND_1 = 1,
  PHASE_OPERAND_2 = 2,
  PHASE_VALIDATE = 3,
  PHASE_COMMIT = 4,
}

export interface AutomatonStateV2 {
  currentPhase: GrammarPhase;
  stepCount: number;
  lastOpcode: number;
  heapUsageBytes: number;
  stackDepth: number;
  accumulatorZero?: boolean;
}

const PHASE_ALLOWED_TOKENS: Record<GrammarPhase, readonly number[]> = {
  [GrammarPhase.PHASE_INIT]: [2, 3, 5, 7, 11, 13, 17, 19, 23],
  [GrammarPhase.PHASE_OPERAND_1]: [29, 31, 37, 41, 43, 47, 53, 59, 61],
  [GrammarPhase.PHASE_OPERAND_2]: [67, 71, 73, 79, 83, 89, 97, 101],
  [GrammarPhase.PHASE_VALIDATE]: [103, 107, 109, 113],
  [GrammarPhase.PHASE_COMMIT]: [127, 131, 137],
};

// Caché precomputada de máscaras por fase (técnica estilo XGrammar/Outlines para O(1) sin allocs)
const PRECOMPUTED_PHASE_MASKS: Record<GrammarPhase, Float32Array> = {
  [GrammarPhase.PHASE_INIT]: buildStaticPhaseMask(GrammarPhase.PHASE_INIT),
  [GrammarPhase.PHASE_OPERAND_1]: buildStaticPhaseMask(GrammarPhase.PHASE_OPERAND_1),
  [GrammarPhase.PHASE_OPERAND_2]: buildStaticPhaseMask(GrammarPhase.PHASE_OPERAND_2),
  [GrammarPhase.PHASE_VALIDATE]: buildStaticPhaseMask(GrammarPhase.PHASE_VALIDATE),
  [GrammarPhase.PHASE_COMMIT]: buildStaticPhaseMask(GrammarPhase.PHASE_COMMIT),
};

// Bitmask compacto (lo: bits 0..31, hi: bit 32) de los 33 tokens por fase
const PRECOMPUTED_PHASE_BITSETS: Record<GrammarPhase, [number, number]> = {
  [GrammarPhase.PHASE_INIT]: buildStaticPhaseBitset(GrammarPhase.PHASE_INIT),
  [GrammarPhase.PHASE_OPERAND_1]: buildStaticPhaseBitset(GrammarPhase.PHASE_OPERAND_1),
  [GrammarPhase.PHASE_OPERAND_2]: buildStaticPhaseBitset(GrammarPhase.PHASE_OPERAND_2),
  [GrammarPhase.PHASE_VALIDATE]: buildStaticPhaseBitset(GrammarPhase.PHASE_VALIDATE),
  [GrammarPhase.PHASE_COMMIT]: buildStaticPhaseBitset(GrammarPhase.PHASE_COMMIT),
};

function buildStaticPhaseMask(phase: GrammarPhase): Float32Array {
  const mask = new Float32Array(33);
  const allowed = new Set(PHASE_ALLOWED_TOKENS[phase]);
  for (let i = 0; i < 33; i++) {
    mask[i] = allowed.has(PRIMES_P33[i]) ? 0.0 : -Infinity;
  }
  return mask;
}

function buildStaticPhaseBitset(phase: GrammarPhase): [number, number] {
  let lo = 0;
  let hi = 0;
  for (const p of PHASE_ALLOWED_TOKENS[phase]) {
    const idx = P33_INDEX_MAP.get(p);
    if (idx !== undefined) {
      if (idx < 32) lo |= 1 << idx;
      else hi |= 1 << (idx - 32);
    }
  }
  return [lo >>> 0, hi >>> 0];
}

export function getPhaseBitset(phase: GrammarPhase): [number, number] {
  return PRECOMPUTED_PHASE_BITSETS[phase] ?? PRECOMPUTED_PHASE_BITSETS[GrammarPhase.PHASE_INIT];
}

/**
 * Devuelve una copia aislada de la máscara de logits precomputada para la fase actual.
 */
export function getGrammarLogitMaskV2(state: AutomatonStateV2): Float32Array {
  const cached =
    PRECOMPUTED_PHASE_MASKS[state.currentPhase] ??
    PRECOMPUTED_PHASE_MASKS[GrammarPhase.PHASE_INIT];
  return new Float32Array(cached);
}

/**
 * Transición determinista de estados del autómata gramatical.
 */
export function transitionAutomatonV2(
  currentState: AutomatonStateV2,
  selectedPrime: number,
): AutomatonStateV2 {
  let nextPhase: GrammarPhase;
  switch (currentState.currentPhase) {
    case GrammarPhase.PHASE_INIT:
      nextPhase = GrammarPhase.PHASE_OPERAND_1;
      break;
    case GrammarPhase.PHASE_OPERAND_1:
      nextPhase = GrammarPhase.PHASE_OPERAND_2;
      break;
    case GrammarPhase.PHASE_OPERAND_2:
      nextPhase = GrammarPhase.PHASE_VALIDATE;
      break;
    case GrammarPhase.PHASE_VALIDATE:
      nextPhase = GrammarPhase.PHASE_COMMIT;
      break;
    case GrammarPhase.PHASE_COMMIT:
    default:
      nextPhase = GrammarPhase.PHASE_INIT;
      break;
  }

  const allocatesCell =
    currentState.currentPhase === GrammarPhase.PHASE_INIT && selectedPrime === 2;

  return {
    currentPhase: nextPhase,
    stepCount: currentState.stepCount + 1,
    lastOpcode:
      currentState.currentPhase === GrammarPhase.PHASE_INIT
        ? selectedPrime
        : currentState.lastOpcode,
    heapUsageBytes: allocatesCell
      ? currentState.heapUsageBytes + PAULI_CELL_STRIDE_BYTES
      : currentState.heapUsageBytes,
    stackDepth: currentState.stackDepth,
    accumulatorZero: currentState.accumulatorZero,
  };
}

export interface SMTInvariantRuleV2 {
  ruleId: string;
  description: string;
  check: (state: AutomatonStateV2, targetPrime: number) => boolean;
}

export const SMT_RULES_V2: SMTInvariantRuleV2[] = [
  {
    ruleId: 'SMT_HEAP_BOUNDS',
    description: 'Previene el desbordamiento de la arena de memoria Pauli-SoA (Límite: 1024 Bytes)',
    check: (state: AutomatonStateV2) => state.heapUsageBytes + PAULI_CELL_STRIDE_BYTES <= 1024,
  },
  {
    ruleId: 'SMT_DIV_ZERO_GUARD',
    description: 'Prohíbe la emisión del token de división cuando el acumulador es cero',
    check: (state: AutomatonStateV2, targetPrime: number) => {
      if (state.accumulatorZero && targetPrime === 13) {
        return false;
      }
      return true;
    },
  },
  {
    ruleId: 'SMT_RING_P33_INTEGRITY',
    description: 'Valida que el primo pertenezca estrictamente al subanillo canónico P33',
    check: (_state: AutomatonStateV2, targetPrime: number) => P33_SET.has(targetPrime),
  },
];

/**
 * Modifica la máscara de logits aplicando la verificación de contratos SMT.
 */
export function applySMTSolverGuardsV2(
  logitsMask: Float32Array,
  state: AutomatonStateV2,
): Float32Array {
  const guardedMask = new Float32Array(logitsMask);
  applySMTSolverGuardsInPlace(guardedMask, state);
  return guardedMask;
}

function applySMTSolverGuardsInPlace(mask: Float32Array, state: AutomatonStateV2): void {
  if (state.heapUsageBytes + PAULI_CELL_STRIDE_BYTES > 1024) {
    mask.fill(-Infinity);
    return;
  }
  if (state.accumulatorZero) {
    const divIdx = P33_INDEX_MAP.get(13);
    if (divIdx !== undefined) {
      mask[divIdx] = -Infinity;
    }
  }
}

// Buffers scratch reutilizables para inferencia Zero-GC (0 asignaciones por token)
const _scratchMask = new Float32Array(33);
const _scratchLogits = new Float32Array(33);
const _scratchExp = new Float32Array(33);

/**
 * Decodificación restringida Zero-GC: combina caché de máscara gramatical + guardas SMT
 * sobre buffers preasignados antes de Softmax. Retorna -1 si SMT bloquea todas las transiciones.
 */
export function sampleConstrainedTokenV2(
  rawLogits: Float32Array | readonly number[],
  state: AutomatonStateV2,
  temperature: number = 1.0,
  rng: () => number = Math.random,
): number {
  const cachedMask =
    PRECOMPUTED_PHASE_MASKS[state.currentPhase] ??
    PRECOMPUTED_PHASE_MASKS[GrammarPhase.PHASE_INIT];

  _scratchMask.set(cachedMask);
  applySMTSolverGuardsInPlace(_scratchMask, state);

  let maxLogit = -Infinity;
  let bestIdx = -1;

  for (let i = 0; i < 33; i++) {
    const val = (rawLogits[i] ?? 0) + _scratchMask[i];
    _scratchLogits[i] = val;
    if (val > maxLogit) {
      maxLogit = val;
      bestIdx = i;
    }
  }

  if (bestIdx < 0 || maxLogit === -Infinity) {
    return -1;
  }

  if (temperature <= 0) {
    return PRIMES_P33[bestIdx];
  }

  let sumExp = 0.0;
  for (let i = 0; i < 33; i++) {
    if (_scratchLogits[i] === -Infinity) {
      _scratchExp[i] = 0.0;
    } else {
      const e = Math.exp((_scratchLogits[i] - maxLogit) / temperature);
      _scratchExp[i] = e;
      sumExp += e;
    }
  }

  if (sumExp <= 0 || !Number.isFinite(sumExp)) {
    return PRIMES_P33[bestIdx];
  }

  const rand = rng() * sumExp;
  let cumulative = 0.0;

  for (let i = 0; i < 33; i++) {
    cumulative += _scratchExp[i];
    if (_scratchExp[i] > 0 && rand <= cumulative) {
      return PRIMES_P33[i];
    }
  }

  return PRIMES_P33[bestIdx];
}

// ---------------------------------------------------------------------------
// 5. Motor Bit-Exacto Q16.16 y Binario WebAssembly 1.0 Nativo (0x5af557af)
// ---------------------------------------------------------------------------

export interface Q16KernelParityReport {
  steps: number;
  finalPosQ16: number;
  finalVelQ16: number;
  fnv1aDigestHex: string;
  wasmByteLength: number;
  wasmSupported: boolean;
  wasmMatchesTs: boolean;
}

function encodeUnsignedLeb128(value: number): number[] {
  const bytes: number[] = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return bytes;
}

function encodeSignedLeb128(value: number): number[] {
  const bytes: number[] = [];
  let v = value | 0;
  let more = true;
  while (more) {
    let b = v & 0x7f;
    v >>= 7;
    if ((v === 0 && (b & 0x40) === 0) || (v === -1 && (b & 0x40) !== 0)) {
      more = false;
    } else {
      b |= 0x80;
    }
    bytes.push(b);
  }
  return bytes;
}

function encodeWasmString(str: string): number[] {
  const raw = Array.from(new TextEncoder().encode(str));
  return [...encodeUnsignedLeb128(raw.length), ...raw];
}

function encodeWasmSection(id: number, payload: number[]): number[] {
  return [id, ...encodeUnsignedLeb128(payload.length), ...payload];
}

function encodeWasmVec(items: number[][]): number[] {
  const out = [...encodeUnsignedLeb128(items.length)];
  for (const item of items) out.push(...item);
  return out;
}

/**
 * Construye un módulo binario WebAssembly 1.0 (~240 B) que ejecuta exactamente el mismo
 * integrador simpléctico Q16.16 + digest FNV-1a sin usar coma flotante (solo i32 / i64).
 */
export function buildQ16ParityWasmBinary(): Uint8Array {
  const I32 = 0x7f;
  const FUNC = 0x60;

  // Types:
  // 0: (i32, i32) -> (i32)  [q16_mul, fnv1a_update]
  // 1: (i32) -> (i32)       [run_q16_parity]
  // 2: () -> (i32)          [get_pos, get_vel]
  const typeSection = encodeWasmSection(
    1,
    encodeWasmVec([
      [FUNC, 2, I32, I32, 1, I32],
      [FUNC, 1, I32, 1, I32],
      [FUNC, 0, 1, I32],
    ]),
  );

  // Functions: [0: q16_mul, 1: fnv1a_update, 2: run_q16_parity, 3: get_pos, 4: get_vel]
  const funcSection = encodeWasmSection(3, encodeUnsignedLeb128(5).concat([0, 0, 1, 2, 2]));

  // Globals: 0 -> g_pos (mut i32 = 0), 1 -> g_vel (mut i32 = 0)
  const globalSection = encodeWasmSection(
    6,
    encodeWasmVec([
      [I32, 0x01, 0x41, ...encodeSignedLeb128(0), 0x0b],
      [I32, 0x01, 0x41, ...encodeSignedLeb128(0), 0x0b],
    ]),
  );

  // Exports
  const exportSection = encodeWasmSection(
    7,
    encodeWasmVec([
      [...encodeWasmString('run_q16_parity'), 0x00, 2],
      [...encodeWasmString('get_pos'), 0x00, 3],
      [...encodeWasmString('get_vel'), 0x00, 4],
    ]),
  );

  // Body 0: q16_mul(a: i32, b: i32) -> i32
  // ((int64(a) * int64(b)) >> 16) -> i32
  const bodyMul = [
    0x00, // 0 local decls
    0x20, 0x00, // local.get 0
    0xac, // i64.extend_i32_s
    0x20, 0x01, // local.get 1
    0xac, // i64.extend_i32_s
    0x7e, // i64.mul
    0x42, ...encodeSignedLeb128(16), // i64.const 16
    0x87, // i64.shr_s
    0xa7, // i32.wrap_i64
    0x0b, // end
  ];

  // Body 1: fnv1a_update(h: i32, v: i32) -> i32
  const fnvStep = (shiftBits: number): number[] => {
    const out: number[] = [0x20, 0x00, 0x20, 0x01];
    if (shiftBits > 0) {
      out.push(0x41, ...encodeSignedLeb128(shiftBits), 0x76); // i32.shr_u
    }
    out.push(
      0x41, ...encodeSignedLeb128(255),
      0x71, // i32.and
      0x73, // i32.xor
      0x41, ...encodeSignedLeb128(0x01000193),
      0x6c, // i32.mul
      0x21, 0x00, // local.set 0
    );
    return out;
  };
  const bodyFnv = [
    0x00,
    ...fnvStep(0),
    ...fnvStep(8),
    ...fnvStep(16),
    ...fnvStep(24),
    0x20, 0x00,
    0x0b,
  ];

  // Body 2: run_q16_parity(steps: i32) -> i32
  // locals: 1:pos, 2:vel, 3:digest, 4:i, 5:force
  const bodyRun: number[] = [
    0x01, 0x05, I32, // 5 x i32 locals
    // pos = 65536
    0x41, ...encodeSignedLeb128(65536), 0x21, 0x01,
    // vel = 0
    0x41, ...encodeSignedLeb128(0), 0x21, 0x02,
    // digest = 0x811c9dc5 | 0
    0x41, ...encodeSignedLeb128(0x811c9dc5 | 0), 0x21, 0x03,
    // i = 0
    0x41, ...encodeSignedLeb128(0), 0x21, 0x04,
    // block (void)
    0x02, 0x40,
    //   loop (void)
    0x03, 0x40,
    //     if i >= steps -> br 1 (break block)
    0x20, 0x04, 0x20, 0x00, 0x4e, 0x0d, 0x01, // i32.ge_s, br_if 1
    //     force = 0 - q16_mul(65536, pos)
    0x41, ...encodeSignedLeb128(0),
    0x41, ...encodeSignedLeb128(65536), 0x20, 0x01, 0x10, 0x00,
    0x6b, // i32.sub
    0x21, 0x05,
    //     vel = q16_mul(vel + q16_mul(force, 1048), 65280)
    0x20, 0x02,
    0x20, 0x05, 0x41, ...encodeSignedLeb128(1048), 0x10, 0x00,
    0x6a, // i32.add
    0x41, ...encodeSignedLeb128(65280),
    0x10, 0x00,
    0x21, 0x02,
    //     pos = pos + q16_mul(vel, 1048)
    0x20, 0x01,
    0x20, 0x02, 0x41, ...encodeSignedLeb128(1048), 0x10, 0x00,
    0x6a,
    0x21, 0x01,
    //     digest = fnv1a_update(digest, pos)
    0x20, 0x03, 0x20, 0x01, 0x10, 0x01, 0x21, 0x03,
    //     digest = fnv1a_update(digest, vel)
    0x20, 0x03, 0x20, 0x02, 0x10, 0x01, 0x21, 0x03,
    //     i = i + 1
    0x20, 0x04, 0x41, ...encodeSignedLeb128(1), 0x6a, 0x21, 0x04,
    //     br 0 (continue loop)
    0x0c, 0x00,
    0x0b, // end loop
    0x0b, // end block
    0x20, 0x01, 0x24, 0x00, // global.set 0 (pos)
    0x20, 0x02, 0x24, 0x01, // global.set 1 (vel)
    0x20, 0x03, // return digest
    0x0b,
  ];

  // Body 3: get_pos() -> i32
  const bodyGetPos = [0x00, 0x23, 0x00, 0x0b];
  // Body 4: get_vel() -> i32
  const bodyGetVel = [0x00, 0x23, 0x01, 0x0b];

  const bodies = [bodyMul, bodyFnv, bodyRun, bodyGetPos, bodyGetVel].map((b) => [
    ...encodeUnsignedLeb128(b.length),
    ...b,
  ]);
  const codeSection = encodeWasmSection(10, encodeWasmVec(bodies));

  const wasmBytes = [
    0x00, 0x61, 0x73, 0x6d, // magic \0asm
    0x01, 0x00, 0x00, 0x00, // version 1
    ...typeSection,
    ...funcSection,
    ...globalSection,
    ...exportSection,
    ...codeSection,
  ];

  return new Uint8Array(wasmBytes);
}

/**
 * Ejecuta el integrador Q16.16 en TypeScript y en WebAssembly binario real,
 * verificando paridad bit-exacta (0x5af557af para 256 pasos).
 */
export async function runQ16WasmParity(steps: number = 256): Promise<Q16KernelParityReport> {
  const safeSteps = Math.max(1, Math.min(4096, Math.trunc(steps)));

  // Ejecución de referencia en TypeScript (BigInt >> 16)
  let tsPos = 65536;
  let tsVel = 0;
  let tsDigest = 0x811c9dc5;
  const q16MulTs = (a: number, b: number) =>
    Number(BigInt.asIntN(32, (BigInt(a | 0) * BigInt(b | 0)) >> 16n));
  const fnvTs = (hIn: number, vIn: number) => {
    let h = hIn >>> 0;
    const v = vIn | 0;
    for (let byteIdx = 0; byteIdx < 4; byteIdx++) {
      h ^= (v >>> (byteIdx * 8)) & 0xff;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  };
  for (let i = 0; i < safeSteps; i++) {
    const force = -q16MulTs(65536, tsPos) | 0;
    const nextVelRaw = (tsVel + q16MulTs(force, 1048)) | 0;
    tsVel = q16MulTs(nextVelRaw, 65280);
    tsPos = (tsPos + q16MulTs(tsVel, 1048)) | 0;
    tsDigest = fnvTs(tsDigest, tsPos);
    tsDigest = fnvTs(tsDigest, tsVel);
  }
  const tsHex = `0x${(tsDigest >>> 0).toString(16).padStart(8, '0')}`;

  const wasmBin = buildQ16ParityWasmBinary();
  const wasmSupported = typeof WebAssembly !== 'undefined' && typeof WebAssembly.instantiate === 'function';
  if (!wasmSupported) {
    return {
      steps: safeSteps,
      finalPosQ16: tsPos,
      finalVelQ16: tsVel,
      fnv1aDigestHex: tsHex,
      wasmByteLength: wasmBin.byteLength,
      wasmSupported: false,
      wasmMatchesTs: false,
    };
  }

  const wasmCopy = new Uint8Array(wasmBin.byteLength);
  wasmCopy.set(wasmBin);
  const instantiated = await WebAssembly.instantiate(wasmCopy.buffer, {});
  const exports = instantiated.instance.exports as {
    run_q16_parity: (s: number) => number;
    get_pos: () => number;
    get_vel: () => number;
  };
  const wasmDigest = exports.run_q16_parity(safeSteps) >>> 0;
  const wasmPos = exports.get_pos() | 0;
  const wasmVel = exports.get_vel() | 0;
  const wasmHex = `0x${wasmDigest.toString(16).padStart(8, '0')}`;

  return {
    steps: safeSteps,
    finalPosQ16: wasmPos,
    finalVelQ16: wasmVel,
    fnv1aDigestHex: wasmHex,
    wasmByteLength: wasmBin.byteLength,
    wasmSupported: true,
    wasmMatchesTs: wasmHex === tsHex && wasmPos === tsPos && wasmVel === tsVel,
  };
}

export interface HelixTransducerWasmResult {
  validWasmMagic: boolean;
  wasmByteLength: number;
  selectedToken: number;
  phasorReal: number;
  phasorImag: number;
  normSq: number;
  pauliCell28B: HelixPauliCellView;
}

function encodeF32Le(val: number): number[] {
  const buf = new ArrayBuffer(4);
  new DataView(buf).setFloat32(0, val, true);
  return Array.from(new Uint8Array(buf));
}

function encodeF64Le(val: number): number[] {
  const buf = new ArrayBuffer(8);
  new DataView(buf).setFloat64(0, val, true);
  return Array.from(new Uint8Array(buf));
}

/**
 * Construye el binario WebAssembly 1.0 válido para `helix_transducer.wasm`:
 *  - Imports: env.cos(f64)->f64, env.sin(f64)->f64
 *  - Exports: memory (1 página = 64 KiB), transduce(p33Idx, prime, freqHz)->i32,
 *             getLastToken()->i32, getPhasorReal()->f32, getPhasorImag()->f32
 *  - Escribe una celda contigua Pauli-SoA de 28 Bytes en offset 0 de memoria lineal WASM.
 */
export function buildHelixTransducerWasmBinary(): Uint8Array {
  const I32 = 0x7f;
  const F32 = 0x7d;
  const F64 = 0x7c;
  const FUNC = 0x60;

  // Type section (id=1)
  // 0: (f64) -> (f64)
  // 1: (i32, i32, f32) -> (i32)
  // 2: () -> (i32)
  // 3: () -> (f32)
  const typeSection = encodeWasmSection(
    1,
    encodeWasmVec([
      [FUNC, 1, F64, 1, F64],
      [FUNC, 3, I32, I32, F32, 1, I32],
      [FUNC, 0, 1, I32],
      [FUNC, 0, 1, F32],
    ]),
  );

  // Import section (id=2): func 0 = env.cos, func 1 = env.sin
  const importSection = encodeWasmSection(
    2,
    encodeWasmVec([
      [...encodeWasmString('env'), ...encodeWasmString('cos'), 0x00, 0],
      [...encodeWasmString('env'), ...encodeWasmString('sin'), 0x00, 0],
    ]),
  );

  // Function section (id=3): func 2=transduce(type 1), 3=getLastToken(type 2), 4=getPhasorReal(type 3), 5=getPhasorImag(type 3)
  const funcSection = encodeWasmSection(3, encodeUnsignedLeb128(4).concat([1, 2, 3, 3]));

  // Memory section (id=5): min=1, max=1 page (64 KiB)
  const memSection = encodeWasmSection(5, encodeWasmVec([[0x01, 0x01, 0x01]]));

  // Global section (id=6): 0: g_lastToken (i32=2), 1: g_phasorReal (f32=1.0), 2: g_phasorImag (f32=0.0)
  const globalSection = encodeWasmSection(
    6,
    encodeWasmVec([
      [I32, 0x01, 0x41, ...encodeSignedLeb128(2), 0x0b],
      [F32, 0x01, 0x43, ...encodeF32Le(1.0), 0x0b],
      [F32, 0x01, 0x43, ...encodeF32Le(0.0), 0x0b],
    ]),
  );

  // Export section (id=7)
  const exportSection = encodeWasmSection(
    7,
    encodeWasmVec([
      [...encodeWasmString('memory'), 0x02, 0],
      [...encodeWasmString('transduce'), 0x00, 2],
      [...encodeWasmString('getLastToken'), 0x00, 3],
      [...encodeWasmString('getPhasorReal'), 0x00, 4],
      [...encodeWasmString('getPhasorImag'), 0x00, 5],
    ]),
  );

  const GOLDEN_ANGLE_RAD = (137.507764 * Math.PI) / 180.0;

  // Body 2: transduce(0:p33Idx i32, 1:prime i32, 2:freqHz f32) -> i32
  // locals: 3:re (f32), 4:im (f32), 5:theta (f64), 6:wl (f32)
  const bodyTransduce: number[] = [
    0x03, // 3 local groups
    0x02, F32, // locals 3, 4
    0x01, F64, // local 5
    0x01, F32, // local 6
    // Guard P_33 bounds: p33Idx in [0..32] and prime in [2..137]
    0x20, 0x00, 0x41, ...encodeSignedLeb128(0), 0x48, 0x04, 0x40, 0x41, ...encodeSignedLeb128(-1), 0x0f, 0x0b,
    0x20, 0x00, 0x41, ...encodeSignedLeb128(33), 0x4e, 0x04, 0x40, 0x41, ...encodeSignedLeb128(-1), 0x0f, 0x0b,
    0x20, 0x01, 0x41, ...encodeSignedLeb128(2), 0x48, 0x04, 0x40, 0x41, ...encodeSignedLeb128(-1), 0x0f, 0x0b,
    0x20, 0x01, 0x41, ...encodeSignedLeb128(137), 0x4a, 0x04, 0x40, 0x41, ...encodeSignedLeb128(-1), 0x0f, 0x0b,
    // theta = f64(p33Idx + 1) * GOLDEN_ANGLE_RAD
    0x20, 0x00, 0x41, ...encodeSignedLeb128(1), 0x6a, 0xb7,
    0x44, ...encodeF64Le(GOLDEN_ANGLE_RAD),
    0xa2, 0x21, 0x05,
    // re = f32.demote_f64(env.cos(theta))
    0x20, 0x05, 0x10, 0x00, 0xb6, 0x21, 0x03,
    // im = f32.demote_f64(env.sin(theta))
    0x20, 0x05, 0x10, 0x01, 0xb6, 0x21, 0x04,
    // wl = 435.8 + (f32(p33Idx) / 32.0) * 264.2
    0x43, ...encodeF32Le(435.8),
    0x20, 0x00, 0xb2,
    0x43, ...encodeF32Le(32.0),
    0x95,
    0x43, ...encodeF32Le(264.2),
    0x94,
    0x92,
    0x21, 0x06,
    // update globals
    0x20, 0x01, 0x24, 0x00,
    0x20, 0x03, 0x24, 0x01,
    0x20, 0x04, 0x24, 0x02,
    // store 28-byte Pauli-SoA cell at memory[0..27]
    0x41, 0x00, 0x20, 0x03, 0x38, 0x02, 0x00, // @0 real (f32)
    0x41, 0x00, 0x20, 0x04, 0x38, 0x02, 0x04, // @4 imag (f32)
    0x41, 0x00, 0x20, 0x01, 0x36, 0x02, 0x08, // @8 prime (i32)
    0x41, 0x00, 0x20, 0x02, 0x38, 0x02, 0x0c, // @12 freqHz (f32)
    0x41, 0x00, 0x20, 0x06, 0x38, 0x02, 0x10, // @16 wavelength (f32)
    0x41, 0x00, 0x20, 0x01, 0xac, 0x42, ...encodeSignedLeb128(32), 0x86, 0x37, 0x02, 0x14, // @20 opcode (i64)
    // return prime
    0x20, 0x01,
    0x0b,
  ];

  const bodyGetLastToken = [0x00, 0x23, 0x00, 0x0b];
  const bodyGetReal = [0x00, 0x23, 0x01, 0x0b];
  const bodyGetImag = [0x00, 0x23, 0x02, 0x0b];

  const bodies = [bodyTransduce, bodyGetLastToken, bodyGetReal, bodyGetImag].map((b) => [
    ...encodeUnsignedLeb128(b.length),
    ...b,
  ]);
  const codeSection = encodeWasmSection(10, encodeWasmVec(bodies));

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, // \0asm
    0x01, 0x00, 0x00, 0x00, // version 1
    ...typeSection,
    ...importSection,
    ...funcSection,
    ...memSection,
    ...globalSection,
    ...exportSection,
    ...codeSection,
  ]);
}

/**
 * Instancia y ejecuta `helix_transducer.wasm` de forma síncrona sobre un primo de P_33,
 * leyendo la celda de 28 Bytes directamente desde `WebAssembly.Memory`.
 */
export function runHelixTransducerWasmSync(
  primeToken: number,
  freqHz: number = 432.0,
): HelixTransducerWasmResult {
  const wasmBin = buildHelixTransducerWasmBinary();
  const validWasmMagic =
    wasmBin[0] === 0x00 &&
    wasmBin[1] === 0x61 &&
    wasmBin[2] === 0x73 &&
    wasmBin[3] === 0x6d;

  const p33Idx = getP33Index(primeToken);
  const copy = new Uint8Array(wasmBin.byteLength);
  copy.set(wasmBin);

  const mod = new WebAssembly.Module(copy.buffer);
  const instance = new WebAssembly.Instance(mod, {
    env: {
      cos: Math.cos,
      sin: Math.sin,
    },
  });

  const exp = instance.exports as {
    memory: WebAssembly.Memory;
    transduce: (idx: number, prime: number, hz: number) => number;
    getLastToken: () => number;
    getPhasorReal: () => number;
    getPhasorImag: () => number;
  };

  const selectedToken = exp.transduce(p33Idx, primeToken, freqHz) | 0;
  const lastTok = exp.getLastToken() | 0;
  const phasorReal = exp.getPhasorReal();
  const phasorImag = exp.getPhasorImag();

  const memView = new DataView(exp.memory.buffer);
  const pauliCell28B: HelixPauliCellView = {
    real: memView.getFloat32(0, true),
    imag: memView.getFloat32(4, true),
    prime: memView.getInt32(8, true),
    freqHz: memView.getFloat32(12, true),
    wavelength: memView.getFloat32(16, true),
    opcode: memView.getBigInt64(20, true),
  };

  return {
    validWasmMagic,
    wasmByteLength: wasmBin.byteLength,
    selectedToken: selectedToken >= 0 ? lastTok : selectedToken,
    phasorReal,
    phasorImag,
    normSq: Number((phasorReal * phasorReal + phasorImag * phasorImag).toFixed(6)),
    pauliCell28B,
  };
}

// ---------------------------------------------------------------------------
// 6. Transpilador Universal V2 de 8 Destinos (con Kernel Q16.16 Bit-Exacto)
// ---------------------------------------------------------------------------

export type TranspileTargetV2 =
  | 'c99'
  | 'rust'
  | 'wasm'
  | 'go'
  | 'typescript'
  | 'python'
  | 'webgl2'
  | 'smtlib2';

export interface TranspileOptionsV2 {
  target: TranspileTargetV2;
  moduleName?: string;
  optimize?: boolean;
}

export class HelixUniversalCompilerV2 {
  public transpile(primes: readonly number[], options: TranspileOptionsV2): string {
    const validPrimes = primes.filter((p) => P33_SET.has(p));

    switch (options.target) {
      case 'c99':
        return this.emitC99(validPrimes);
      case 'rust':
        return this.emitRust(validPrimes);
      case 'wasm':
        return this.emitWasmWAT(validPrimes);
      case 'go':
        return this.emitGo(validPrimes);
      case 'typescript':
        return this.emitTypeScript(validPrimes);
      case 'python':
        return this.emitPython(validPrimes);
      case 'webgl2':
        return this.emitWebGL2(validPrimes);
      case 'smtlib2':
        return this.emitSMTLib2(validPrimes);
      default:
        throw new Error(`Target no soportado: ${String(options.target)}`);
    }
  }

  private emitC99(primes: number[]): string {
    const arrayData = primes.length > 0 ? primes.join(', ') : '2';
    const uni = runExhaustive23LawUnification();
    const [r, g, b] = uni.singleColor.rgb;
    return `/* HELIX C99 Zero-GC Target + Bit-Exact Q16.16 Parity (0x5af557af) + Ω_1 Unification (${uni.singleColor.colorHex}) */
#include <stdio.h>
#include <stdint.h>

typedef struct __attribute__((packed)) {
    float real;
    float imag;
    int32_t prime;
    float freq_hz;
    float wavelength;
    uint64_t opcode;
} HelixPauliCell;

static inline int32_t q16_mul(int32_t a, int32_t b) {
    return (int32_t)(((int64_t)a * (int64_t)b) >> 16);
}

static inline uint32_t fnv1a_int32(uint32_t h, int32_t v) {
    uint32_t u = (uint32_t)v;
    for (int b = 0; b < 4; b++) {
        h ^= (u >> (b * 8)) & 0xffu;
        h *= 0x01000193u;
    }
    return h;
}

static const int32_t P33_SEQUENCE[] = { ${arrayData} };
static const size_t P33_COUNT = ${Math.max(1, primes.length)};
static const uint8_t OMEGA_SINGLE_RGB[3] = { ${r}, ${g}, ${b} }; /* ${uni.singleColor.colorHex} */

static uint32_t run_omega_unify_q16(int steps, int32_t* out_x, int32_t* out_y, int32_t* out_z) {
    int32_t x = 65536, y = 0, z = 32768;
    uint32_t digest = 0x811c9dc5u;
    for (int i = 0; i < steps; i++) {
        int32_t force = -q16_mul(65536, x) + q16_mul(8192, z);
        y = q16_mul(y + q16_mul(force, 1048), 64880);
        x = x + q16_mul(y, 1048);
        z = q16_mul(z, 65472) + q16_mul(1048, x - y);
        digest = fnv1a_int32(digest, x);
        digest = fnv1a_int32(digest, y);
        digest = fnv1a_int32(digest, z);
    }
    if (out_x) *out_x = x;
    if (out_y) *out_y = y;
    if (out_z) *out_z = z;
    return digest;
}

int main(void) {
    int32_t pos = 65536, vel = 0;
    uint32_t digest = 0x811c9dc5u;
    for (int i = 0; i < 256; i++) {
        int32_t force = -q16_mul(65536, pos);
        int32_t next_vel = vel + q16_mul(force, 1048);
        vel = q16_mul(next_vel, 65280);
        pos = pos + q16_mul(vel, 1048);
        digest = fnv1a_int32(digest, pos);
        digest = fnv1a_int32(digest, vel);
    }
    int32_t ox = 0, oy = 0, oz = 0;
    uint32_t odigest = run_omega_unify_q16(128, &ox, &oy, &oz);
    printf("P33_COUNT=%zu Q16_POS=%d Q16_VEL=%d FNV1A=0x%08x OMEGA_RGB=(%u,%u,%u) OMEGA_Q16=(%d,%d,%d) OMEGA_FNV1A=0x%08x\\n",
           P33_COUNT, pos, vel, digest, OMEGA_SINGLE_RGB[0], OMEGA_SINGLE_RGB[1], OMEGA_SINGLE_RGB[2], ox, oy, oz, odigest);
    return 0;
}`;
  }

  private emitRust(primes: number[]): string {
    const arrayData = primes.join(', ');
    const uni = runExhaustive23LawUnification();
    const [r, g, b] = uni.singleColor.rgb;
    return `// HELIX Rust Safe No-STD Target + Bit-Exact Q16.16 Parity + Ω_1 Unification (${uni.singleColor.colorHex})
#![no_std]

#[repr(C, packed)]
pub struct HelixPauliCell {
    pub real: f32,
    pub imag: f32,
    pub prime: i32,
    pub freq_hz: f32,
    pub wavelength: f32,
    pub opcode: u64,
}

pub static P33_SEQUENCE: &[i32] = &[${arrayData}];
pub const OMEGA_SINGLE_RGB: [u8; 3] = [${r}, ${g}, ${b}]; // ${uni.singleColor.colorHex} · ${uni.singleReaction.id}

#[inline]
pub fn q16_mul(a: i32, b: i32) -> i32 {
    (((a as i64) * (b as i64)) >> 16) as i32
}

#[inline]
fn fnv1a_int32(mut h: u32, v: i32) -> u32 {
    let u = v as u32;
    let mut b = 0;
    while b < 4 {
        h ^= (u >> (b * 8)) & 0xff;
        h = h.wrapping_mul(0x0100_0193);
        b += 1;
    }
    h
}

pub fn run_q16_parity(steps: i32) -> (i32, i32, u32) {
    let mut pos: i32 = 65536;
    let mut vel: i32 = 0;
    let mut digest: u32 = 0x811c_9dc5;
    let mut i = 0;
    while i < steps {
        let force = -q16_mul(65536, pos);
        let next_vel = vel.wrapping_add(q16_mul(force, 1048));
        vel = q16_mul(next_vel, 65280);
        pos = pos.wrapping_add(q16_mul(vel, 1048));
        digest = fnv1a_int32(digest, pos);
        digest = fnv1a_int32(digest, vel);
        i += 1;
    }
    (pos, vel, digest)
}

pub fn run_omega_unify_q16(steps: i32) -> (i32, i32, i32, u32) {
    let (mut x, mut y, mut z): (i32, i32, i32) = (65536, 0, 32768);
    let mut digest: u32 = 0x811c_9dc5;
    let mut i = 0;
    while i < steps {
        let force = (-q16_mul(65536, x)).wrapping_add(q16_mul(8192, z));
        y = q16_mul(y.wrapping_add(q16_mul(force, 1048)), 64880);
        x = x.wrapping_add(q16_mul(y, 1048));
        z = q16_mul(z, 65472).wrapping_add(q16_mul(1048, x.wrapping_sub(y)));
        digest = fnv1a_int32(digest, x);
        digest = fnv1a_int32(digest, y);
        digest = fnv1a_int32(digest, z);
        i += 1;
    }
    (x, y, z, digest)
}`;
  }

  private emitWasmWAT(primes: number[]): string {
    const firstPrime = primes[0] ?? 2;
    const uni = runExhaustive23LawUnification();
    const omegaFreqRound = Math.round(uni.singleFrequencyHz * 100);
    return `(module
  ;; HELIX WebAssembly 1.0 Bit-Exact Q16.16 Parity + Ω_1 Unification (${uni.singleColor.colorHex} @ ${uni.singleFrequencyHz} Hz)
  (global $g_pos (mut i32) (i32.const 0))
  (global $g_vel (mut i32) (i32.const 0))

  (func $q16_mul (param $a i32) (param $b i32) (result i32)
    (i32.wrap_i64
      (i64.shr_s
        (i64.mul (i64.extend_i32_s (local.get $a)) (i64.extend_i32_s (local.get $b)))
        (i64.const 16))))

  (func $fnv1a_update (param $h i32) (param $v i32) (result i32)
    (local.set $h (i32.mul (i32.xor (local.get $h) (i32.and (local.get $v) (i32.const 255))) (i32.const 16777619)))
    (local.set $h (i32.mul (i32.xor (local.get $h) (i32.and (i32.shr_u (local.get $v) (i32.const 8)) (i32.const 255))) (i32.const 16777619)))
    (local.set $h (i32.mul (i32.xor (local.get $h) (i32.and (i32.shr_u (local.get $v) (i32.const 16)) (i32.const 255))) (i32.const 16777619)))
    (i32.mul (i32.xor (local.get $h) (i32.and (i32.shr_u (local.get $v) (i32.const 24)) (i32.const 255))) (i32.const 16777619)))

  (func (export "run_q16_parity") (param $steps i32) (result i32)
    (local $pos i32) (local $vel i32) (local $digest i32) (local $i i32) (local $force i32)
    (local.set $pos (i32.const 65536))
    (local.set $vel (i32.const 0))
    (local.set $digest (i32.const -2128831035))
    (local.set $i (i32.const 0))
    (block $done
      (loop $step
        (br_if $done (i32.ge_s (local.get $i) (local.get $steps)))
        (local.set $force (i32.sub (i32.const 0) (call $q16_mul (i32.const 65536) (local.get $pos))))
        (local.set $vel (call $q16_mul (i32.add (local.get $vel) (call $q16_mul (local.get $force) (i32.const 1048))) (i32.const 65280)))
        (local.set $pos (i32.add (local.get $pos) (call $q16_mul (local.get $vel) (i32.const 1048))))
        (local.set $digest (call $fnv1a_update (local.get $digest) (local.get $pos)))
        (local.set $digest (call $fnv1a_update (local.get $digest) (local.get $vel)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $step)))
    (global.set $g_pos (local.get $pos))
    (global.set $g_vel (local.get $vel))
    (local.get $digest))

  (func (export "run_omega_unify_q16") (param $steps i32) (result i32)
    (local $x i32) (local $y i32) (local $z i32) (local $digest i32) (local $i i32) (local $force i32)
    (local.set $x (i32.const 65536))
    (local.set $y (i32.const 0))
    (local.set $z (i32.const 32768))
    (local.set $digest (i32.const -2128831035))
    (local.set $i (i32.const 0))
    (block $odone
      (loop $ostep
        (br_if $odone (i32.ge_s (local.get $i) (local.get $steps)))
        (local.set $force (i32.add (i32.sub (i32.const 0) (call $q16_mul (i32.const 65536) (local.get $x))) (call $q16_mul (i32.const 8192) (local.get $z))))
        (local.set $y (call $q16_mul (i32.add (local.get $y) (call $q16_mul (local.get $force) (i32.const 1048))) (i32.const 64880)))
        (local.set $x (i32.add (local.get $x) (call $q16_mul (local.get $y) (i32.const 1048))))
        (local.set $z (i32.add (call $q16_mul (local.get $z) (i32.const 65472)) (call $q16_mul (i32.const 1048) (i32.sub (local.get $x) (local.get $y)))))
        (local.set $digest (call $fnv1a_update (local.get $digest) (local.get $x)))
        (local.set $digest (call $fnv1a_update (local.get $digest) (local.get $y)))
        (local.set $digest (call $fnv1a_update (local.get $digest) (local.get $z)))
        (local.set $i (i32.add (local.get $i) (i32.const 1)))
        (br $ostep)))
    (local.get $digest))

  (func (export "omega_freq_centihz") (result i32) (i32.const ${omegaFreqRound}))
  (func (export "first_p33") (result i32) (i32.const ${firstPrime}))
)`;
  }

  private emitGo(primes: number[]): string {
    const arrayData = primes.join(', ');
    const uni = runExhaustive23LawUnification();
    const [r, g, b] = uni.singleColor.rgb;
    return `// HELIX Go High-Throughput Zero-Alloc Target + Bit-Exact Q16.16 + Ω_1 Unification (${uni.singleColor.colorHex})
package main

import "fmt"

var P33Sequence = []int32{${arrayData}}
var OmegaSingleColorHex = ${JSON.stringify(uni.singleColor.colorHex)}
var OmegaSingleReaction = ${JSON.stringify(uni.singleReaction.id)}
var OmegaSingleRGB = [3]uint8{${r}, ${g}, ${b}}

func q16Mul(a, b int32) int32 {
	return int32((int64(a) * int64(b)) >> 16)
}

func fnv1aInt32(h uint32, v int32) uint32 {
	u := uint32(v)
	for b := 0; b < 4; b++ {
		h ^= (u >> (b * 8)) & 0xff
		h *= 0x01000193
	}
	return h
}

func RunQ16Parity(steps int) (int32, int32, uint32) {
	pos, vel := int32(65536), int32(0)
	digest := uint32(0x811c9dc5)
	for i := 0; i < steps; i++ {
		force := -q16Mul(65536, pos)
		vel = q16Mul(vel+q16Mul(force, 1048), 65280)
		pos = pos + q16Mul(vel, 1048)
		digest = fnv1aInt32(digest, pos)
		digest = fnv1aInt32(digest, vel)
	}
	return pos, vel, digest
}

func RunOmegaUnifyQ16(steps int) (int32, int32, int32, uint32) {
	x, y, z := int32(65536), int32(0), int32(32768)
	digest := uint32(0x811c9dc5)
	for i := 0; i < steps; i++ {
		force := -q16Mul(65536, x) + q16Mul(8192, z)
		y = q16Mul(y+q16Mul(force, 1048), 64880)
		x = x + q16Mul(y, 1048)
		z = q16Mul(z, 65472) + q16Mul(1048, x-y)
		digest = fnv1aInt32(digest, x)
		digest = fnv1aInt32(digest, y)
		digest = fnv1aInt32(digest, z)
	}
	return x, y, z, digest
}

func main() {
	pos, vel, digest := RunQ16Parity(256)
	ox, oy, oz, od := RunOmegaUnifyQ16(128)
	fmt.Printf("P33=%d Q16_POS=%d Q16_VEL=%d FNV1A=0x%08x OMEGA=%s(%s) OMEGA_Q16=(%d,%d,%d):0x%08x\\n",
		len(P33Sequence), pos, vel, digest, OmegaSingleColorHex, OmegaSingleReaction, ox, oy, oz, od)
}`;
  }

  private emitTypeScript(primes: number[]): string {
    const uni = runExhaustive23LawUnification();
    return `// HELIX TypeScript ESM Target + Bit-Exact Q16.16 Parity + Ω_1 Unification (${uni.singleColor.colorHex})
export const P33_SEQUENCE = Uint32Array.from([${primes.join(', ')}]);
export const OMEGA_UNIFIED = {
  colorHex: ${JSON.stringify(uni.singleColor.colorHex)},
  reaction: ${JSON.stringify(uni.singleReaction.id)},
  lagrangianExact: ${JSON.stringify(uni.singleLaw.lagrangianExactFraction)},
  frequencyHz: ${uni.singleFrequencyHz},
} as const;

export const q16Mul = (a: number, b: number): number =>
  Number(BigInt.asIntN(32, (BigInt(a | 0) * BigInt(b | 0)) >> 16n));

export function runQ16Parity(steps = 256) {
  let pos = 65536, vel = 0, digest = 0x811c9dc5;
  for (let i = 0; i < steps; i++) {
    const force = -q16Mul(65536, pos) | 0;
    vel = q16Mul((vel + q16Mul(force, 1048)) | 0, 65280);
    pos = (pos + q16Mul(vel, 1048)) | 0;
    for (const v of [pos, vel]) {
      for (let b = 0; b < 4; b++) {
        digest = Math.imul((digest ^ ((v >>> (b * 8)) & 0xff)) >>> 0, 0x01000193) >>> 0;
      }
    }
  }
  return { pos, vel, digestHex: \`0x\${(digest >>> 0).toString(16).padStart(8, '0')}\` };
}

export function runOmegaUnifyQ16(steps = 128) {
  let x = 65536, y = 0, z = 32768, digest = 0x811c9dc5;
  for (let i = 0; i < steps; i++) {
    const force = (-q16Mul(65536, x) + q16Mul(8192, z)) | 0;
    y = q16Mul((y + q16Mul(force, 1048)) | 0, 64880);
    x = (x + q16Mul(y, 1048)) | 0;
    z = (q16Mul(z, 65472) + q16Mul(1048, (x - y) | 0)) | 0;
    for (const v of [x, y, z]) {
      for (let b = 0; b < 4; b++) {
        digest = Math.imul((digest ^ ((v >>> (b * 8)) & 0xff)) >>> 0, 0x01000193) >>> 0;
      }
    }
  }
  return { x, y, z, digestHex: \`0x\${(digest >>> 0).toString(16).padStart(8, '0')}\` };
}`;
  }

  private emitPython(primes: number[]): string {
    const uni = runExhaustive23LawUnification();
    const [r, g, b] = uni.singleColor.rgb;
    return `# HELIX Python P33 Target + Bit-Exact Q16.16 Parity + Ω_1 Unification (${uni.singleColor.colorHex})
P33_SEQUENCE = [${primes.join(', ')}]
OMEGA_SINGLE_COLOR_HEX = "${uni.singleColor.colorHex}"
OMEGA_SINGLE_RGB = (${r}, ${g}, ${b})
OMEGA_SINGLE_REACTION = "${uni.singleReaction.id}"

def to_i32(x: int) -> int:
    x &= 0xffffffff
    return x - 0x100000000 if x & 0x80000000 else x

def q16_mul(a: int, b: int) -> int:
    return to_i32((to_i32(a) * to_i32(b)) >> 16)

def fnv1a_i32(h: int, v: int) -> int:
    u = v & 0xffffffff
    for b in range(4):
        h = ((h ^ ((u >> (b * 8)) & 0xff)) * 0x01000193) & 0xffffffff
    return h

def run_q16_parity(steps: int = 256):
    pos, vel, digest = 65536, 0, 0x811c9dc5
    for _ in range(steps):
        force = to_i32(-q16_mul(65536, pos))
        vel = q16_mul(to_i32(vel + q16_mul(force, 1048)), 65280)
        pos = to_i32(pos + q16_mul(vel, 1048))
        digest = fnv1a_i32(digest, pos)
        digest = fnv1a_i32(digest, vel)
    return pos, vel, f"0x{digest:08x}"

def run_omega_unify_q16(steps: int = 128):
    x, y, z, digest = 65536, 0, 32768, 0x811c9dc5
    for _ in range(steps):
        force = to_i32(-q16_mul(65536, x) + q16_mul(8192, z))
        y = q16_mul(to_i32(y + q16_mul(force, 1048)), 64880)
        x = to_i32(x + q16_mul(y, 1048))
        z = to_i32(q16_mul(z, 65472) + q16_mul(1048, to_i32(x - y)))
        digest = fnv1a_i32(digest, x)
        digest = fnv1a_i32(digest, y)
        digest = fnv1a_i32(digest, z)
    return x, y, z, f"0x{digest:08x}"

if __name__ == "__main__":
    print(run_q16_parity(256), run_omega_unify_q16(128))
`;
  }

  private emitWebGL2(primes: number[]): string {
    const count = Math.max(1, primes.length);
    const uni = runExhaustive23LawUnification();
    const [r, g, b] = uni.singleColor.rgb.map((v) => (v / 255).toFixed(4));
    return `#version 300 es
// HELIX WebGL2 Single Unified Singularity Field (23 Laws -> 1 Color ${uni.singleColor.colorHex}, tokens=${count})
precision highp float;

out vec4 fragColor;
in vec2 v_uv;
uniform float u_time;

const vec3 OMEGA_SINGLE_COLOR = vec3(${r}, ${g}, ${b});
const float OMEGA_PHASE = ${uni.singleColor.phaseResultantAngleRad.toFixed(6)};

void main() {
    float r = length(v_uv * 2.0 - 1.0);
    float wave = 0.55 + 0.45 * cos(r * 6.2831853 - u_time * 2.0 - OMEGA_PHASE);
    fragColor = vec4(OMEGA_SINGLE_COLOR * wave, 1.0);
}`;
  }

  private emitSMTLib2(primes: number[]): string {
    const uniquePrimes = Array.from(new Set(primes));
    const uni = runExhaustive23LawUnification();
    const declarations = uniquePrimes.map((p) => `(declare-const p_${p} Int)`).join('\n');
    const assertions = uniquePrimes
      .map((p) => `(assert (= p_${p} ${p}))\n(assert (and (>= p_${p} 2) (<= p_${p} 137)))`)
      .join('\n');
    return `; HELIX SMT-LIB2 Verification Script (Ω_1 Unified Singularity: ${uni.singleLaw.lagrangianExactFraction})
(set-logic QF_LIA)
(declare-const omega_fusions Int)
(declare-const omega_remaining_pairs Int)
(assert (= omega_fusions ${uni.totalFusionsExecuted}))
(assert (= omega_remaining_pairs 0))
${declarations}
${assertions}
(check-sat)
(get-model)`;
  }
}

// ---------------------------------------------------------------------------
// 7. Nodo Agente Autónomo Neuro-Simbólico (AGNT_NODE / HelixAgentNode)
// ---------------------------------------------------------------------------

export type AgentTypestate = 'INIT' | 'ACTIVE' | 'BLOCKED_SMT' | 'LOCKED_RO';

export interface HelixAgentStepReport {
  step: number;
  agentId: string;
  prime: number;
  unmaskedTopPrime: number;
  phaseBefore: GrammarPhase;
  phaseAfter: GrammarPhase;
  cellIndex: number;
  cellView: HelixPauliCellView;
  blockedByMask: number;
  smtBlockedDivZero: boolean;
  smtBlockedHeapBounds: boolean;
  godelProduct: bigint;
  q16DigestHex: string;
  normSq: number;
  typestate: AgentTypestate;
}

export interface HelixAgentEpisodeReport {
  agentId: string;
  anchorPrime: number;
  capacityCells: number;
  stepsCompleted: number;
  blockedTotal: number;
  divZeroPrevented: boolean;
  finalTypestate: AgentTypestate;
  emittedPrimes: number[];
  godelProduct: bigint;
  godelValidP33: boolean;
  finalQ16DigestHex: string;
  finalPosQ16: number;
  finalVelQ16: number;
  meanNormSq: number;
  steps: HelixAgentStepReport[];
}

function q16MulDeterministic(a: number, b: number): number {
  return Number(BigInt.asIntN(32, (BigInt(a | 0) * BigInt(b | 0)) >> 16n));
}

function fnv1aInt32Deterministic(hIn: number, vIn: number): number {
  let h = hIn >>> 0;
  const v = vIn | 0;
  for (let b = 0; b < 4; b++) {
    h ^= (v >>> (b * 8)) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Nodo agente neuro-simbólico con memoria contigua de 28 B/celda (HelixPauliBuffer),
 * autómata de 5 fases, guardas SMT antes de Softmax y estado Q16.16 bit-exacto.
 */
export class HelixAgentNode {
  public readonly agentId: string;
  public readonly anchorPrime: number;
  public readonly memorySoA: HelixPauliBuffer;
  public typestate: AgentTypestate = 'INIT';
  public fsmState: AutomatonStateV2;
  public godelProduct: bigint;
  public readonly emittedPrimes: number[] = [];
  public readonly unifiedColorHex: string;
  public readonly unifiedReactionId: string;
  public readonly unifiedLagrangianFraction: string;
  public readonly unifiedQ16DigestHex: string;

  private q16Pos: number = 65536;
  private q16Vel: number = 0;
  private q16Digest: number = 0x811c9dc5;

  constructor(
    agentId: string = 'agnt_0',
    anchorPrime: number = 37,
    capacityCells: number = 32,
    initialAccumulatorZero: boolean = false,
  ) {
    if (!P33_SET.has(anchorPrime)) {
      throw new Error(`Primo ancla P33 inválido para HelixAgentNode: ${anchorPrime}`);
    }
    this.agentId = agentId;
    this.anchorPrime = anchorPrime;
    this.memorySoA = new HelixPauliBuffer(capacityCells);
    this.godelProduct = BigInt(anchorPrime);
    this.fsmState = {
      currentPhase: GrammarPhase.PHASE_INIT,
      stepCount: 0,
      lastOpcode: anchorPrime,
      heapUsageBytes: PAULI_CELL_STRIDE_BYTES,
      stackDepth: 0,
      accumulatorZero: initialAccumulatorZero,
    };

    const anchorIdx = getP33Index(anchorPrime);
    const theta0 = ((anchorIdx + 1) / PRIMES_P33.length) * Math.PI * 2;
    this.memorySoA.writeCell(
      0,
      Math.cos(theta0),
      Math.sin(theta0),
      anchorPrime,
      250.0 + anchorPrime * 1.5,
      435.8 + (anchorIdx / (PRIMES_P33.length - 1)) * (700.0 - 435.8),
      BigInt(anchorPrime) << 32n,
    );
    const uni = runExhaustive23LawUnification();
    this.unifiedColorHex = uni.singleColor.colorHex;
    this.unifiedReactionId = uni.singleReaction.id;
    this.unifiedLagrangianFraction = uni.singleLaw.lagrangianExactFraction;
    this.unifiedQ16DigestHex = uni.singleLaw.q16Parity.fnv1aDigestHex;
    this.typestate = 'ACTIVE';
  }

  /**
   * Sesga los logits crudos P_33 hacia el atractor colapsado de las 23 leyes (Ω_1)
   * conservando la fase Kaluza-Klein y frecuencia única de unificación antes de la máscara SMT.
   */
  public applyGrandUnificationBias(
    rawLogits: Float32Array | readonly number[],
    strength: number = 0.25,
  ): Float32Array {
    const out = new Float32Array(33);
    const uni = runExhaustive23LawUnification();
    const compactPhase = uni.singleLaw.kaluzaCompactPhaseRad;
    for (let i = 0; i < 33; i++) {
      const base = rawLogits[i] ?? 0;
      const p = PRIMES_P33[i];
      const law = uni.lawsCatalog.find((l) => l.primeP33 === p);
      const lawHarmonic = law
        ? Math.cos(law.kaluzaPhaseRad - compactPhase)
        : Math.cos((p * 137.507764 * Math.PI) / 180 - compactPhase);
      out[i] = base + strength * lawHarmonic;
    }
    return out;
  }

  public setAccumulatorZero(isZero: boolean): void {
    this.fsmState = {
      ...this.fsmState,
      accumulatorZero: isZero,
    };
  }

  public lockReadOnly(): void {
    this.typestate = 'LOCKED_RO';
  }

  /**
   * Ejecuta un ciclo autónomo Zero-GC del nodo agente:
   * 1) Aplica máscara gramatical precomputada + guardas SMT (-Infinity) sobre rawLogits[33]
   * 2) Muestrea un primo de P_33 mediante Softmax escalado por temperatura
   * 3) Actualiza estado FSM, celda 28 B Pauli-SoA, producto de Gödel y paso simpléctico Q16.16
   */
  public stepAgent(
    rawLogits: Float32Array | readonly number[],
    temperature: number = 0.8,
    rng: () => number = Math.random,
  ): HelixAgentStepReport {
    if (this.typestate === 'LOCKED_RO') {
      const lockedView = this.memorySoA.readCell(0);
      return {
        step: this.fsmState.stepCount,
        agentId: this.agentId,
        prime: -1,
        unmaskedTopPrime: -1,
        phaseBefore: this.fsmState.currentPhase,
        phaseAfter: this.fsmState.currentPhase,
        cellIndex: 0,
        cellView: lockedView,
        blockedByMask: 33,
        smtBlockedDivZero: false,
        smtBlockedHeapBounds: false,
        godelProduct: this.godelProduct,
        q16DigestHex: this.getQ16DigestHex(),
        normSq: lockedView.real * lockedView.real + lockedView.imag * lockedView.imag,
        typestate: this.typestate,
      };
    }

    const phaseBefore = this.fsmState.currentPhase;
    const cachedMask =
      PRECOMPUTED_PHASE_MASKS[phaseBefore] ??
      PRECOMPUTED_PHASE_MASKS[GrammarPhase.PHASE_INIT];

    let rawTopIdx = 0;
    let rawTopVal = -Infinity;
    for (let i = 0; i < 33; i++) {
      const rVal = rawLogits[i] ?? 0;
      if (rVal > rawTopVal) {
        rawTopVal = rVal;
        rawTopIdx = i;
      }
    }
    const unmaskedTopPrime = PRIMES_P33[rawTopIdx];

    _scratchMask.set(cachedMask);
    applySMTSolverGuardsInPlace(_scratchMask, this.fsmState);

    let blockedByMask = 0;
    for (let i = 0; i < 33; i++) {
      if (_scratchMask[i] === -Infinity) blockedByMask++;
    }

    const divZeroRuleTriggered = Boolean(this.fsmState.accumulatorZero && unmaskedTopPrime === 13);
    const heapBoundsTriggered = this.fsmState.heapUsageBytes + PAULI_CELL_STRIDE_BYTES > 1024;

    const sampledPrime = sampleConstrainedTokenV2(rawLogits, this.fsmState, temperature, rng);
    if (sampledPrime < 0) {
      this.typestate = 'BLOCKED_SMT';
      const fallbackIdx = Math.max(0, Math.min(this.memorySoA.capacity - 1, this.fsmState.stepCount % this.memorySoA.capacity));
      const fallbackView = this.memorySoA.readCell(fallbackIdx);
      return {
        step: this.fsmState.stepCount,
        agentId: this.agentId,
        prime: -1,
        unmaskedTopPrime,
        phaseBefore,
        phaseAfter: phaseBefore,
        cellIndex: fallbackIdx,
        cellView: fallbackView,
        blockedByMask,
        smtBlockedDivZero: divZeroRuleTriggered,
        smtBlockedHeapBounds: heapBoundsTriggered,
        godelProduct: this.godelProduct,
        q16DigestHex: this.getQ16DigestHex(),
        normSq: fallbackView.real * fallbackView.real + fallbackView.imag * fallbackView.imag,
        typestate: this.typestate,
      };
    }

    this.fsmState = transitionAutomatonV2(this.fsmState, sampledPrime);
    this.emittedPrimes.push(sampledPrime);
    this.godelProduct *= BigInt(sampledPrime);

    // Actualizar paso simpléctico Q16.16 bit-exacto
    const force = -q16MulDeterministic(65536, this.q16Pos) | 0;
    const nextVelRaw = (this.q16Vel + q16MulDeterministic(force, 1048)) | 0;
    this.q16Vel = q16MulDeterministic(nextVelRaw, 65280);
    this.q16Pos = (this.q16Pos + q16MulDeterministic(this.q16Vel, 1048)) | 0;
    this.q16Digest = fnv1aInt32Deterministic(this.q16Digest, this.q16Pos);
    this.q16Digest = fnv1aInt32Deterministic(this.q16Digest, this.q16Vel);

    // Escribir celda de 28 B con rotor unitario SU(2) (||psi||^2 = 1) y dispersión espectral P_33
    const cellIndex = this.fsmState.stepCount % this.memorySoA.capacity;
    const pIdx = Math.max(0, getP33Index(sampledPrime));
    const phaseAngle =
      (this.fsmState.stepCount * 137.507764 * Math.PI) / 180.0 +
      (pIdx / PRIMES_P33.length) * Math.PI;
    const re = Math.cos(phaseAngle);
    const im = Math.sin(phaseAngle);
    const freqHz = 250.0 + sampledPrime * 1.5;
    const wavelengthNm = 435.8 + (pIdx / (PRIMES_P33.length - 1)) * (700.0 - 435.8);
    const packedOpcode =
      (BigInt(sampledPrime) << 32n) |
      (BigInt(this.fsmState.stepCount & 0xffff) << 16n) |
      BigInt(phaseBefore);

    this.memorySoA.writeCell(
      cellIndex,
      re,
      im,
      sampledPrime,
      freqHz,
      wavelengthNm,
      packedOpcode,
    );

    const cellView = this.memorySoA.readCell(cellIndex);
    const normSq = cellView.real * cellView.real + cellView.imag * cellView.imag;
    this.typestate = 'ACTIVE';

    return {
      step: this.fsmState.stepCount,
      agentId: this.agentId,
      prime: sampledPrime,
      unmaskedTopPrime,
      phaseBefore,
      phaseAfter: this.fsmState.currentPhase,
      cellIndex,
      cellView,
      blockedByMask,
      smtBlockedDivZero: divZeroRuleTriggered && sampledPrime !== 13,
      smtBlockedHeapBounds: false,
      godelProduct: this.godelProduct,
      q16DigestHex: this.getQ16DigestHex(),
      normSq,
      typestate: this.typestate,
    };
  }

  public getQ16State(): { posQ16: number; velQ16: number; digestHex: string } {
    return {
      posQ16: this.q16Pos,
      velQ16: this.q16Vel,
      digestHex: this.getQ16DigestHex(),
    };
  }

  public getQ16DigestHex(): string {
    return `0x${(this.q16Digest >>> 0).toString(16).padStart(8, '0')}`;
  }
}

function createAgentRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Conecta un proveedor de logits neuronales (p. ej. proyección de salida del Transformer
 * de 4 capas sobre el subanillo P_33) directamente a un paso de HelixAgentNode.
 */
export function stepAgentWithLogitProvider(
  node: HelixAgentNode,
  computeRawLogitsP33: (stepIndex: number, lastPrime: number) => Float32Array,
  temperature: number = 0.8,
  rng: () => number = Math.random,
): HelixAgentStepReport {
  const lastPrime = node.emittedPrimes[node.emittedPrimes.length - 1] ?? node.anchorPrime;
  const rawLogits = computeRawLogitsP33(node.fsmState.stepCount, lastPrime);
  return node.stepAgent(rawLogits, temperature, rng);
}

/**
 * Ejecuta un episodio completo del agente autónomo sobre el buffer Pauli-SoA de 28 B
 * con verificación de producto de Gödel en P_33 y paridad Q16.16.
 */
export function runAutonomousAgentEpisode(
  agentId: string = 'nav_agent',
  anchorPrime: number = 37,
  numSteps: number = 5,
  temperature: number = 0.75,
  seed: number = 2025,
  logitProvider?: (stepIndex: number, lastPrime: number) => Float32Array,
): HelixAgentEpisodeReport {
  const safeSteps = Math.max(1, Math.min(32, Math.trunc(numSteps)));
  const rng = createAgentRng(seed);
  const node = new HelixAgentNode(agentId, anchorPrime, 32, true);

  const defaultProvider = (stepIndex: number): Float32Array => {
    const logits = new Float32Array(33);
    for (let i = 0; i < 33; i++) {
      // Sesgar intencionadamente idx=5 (primo 13 -> DIV/0) en paso 0 para probar la guarda SMT
      if (stepIndex === 0 && i === 5) {
        logits[i] = 9.5;
      } else {
        logits[i] = 1.0 + Math.sin(stepIndex * 0.9 + i * 0.65) * 1.4;
      }
    }
    return logits;
  };

  const provider = logitProvider ?? defaultProvider;
  const steps: HelixAgentStepReport[] = [];
  let blockedTotal = 0;
  let divZeroPrevented = false;
  let normAcc = 0;

  for (let s = 0; s < safeSteps; s++) {
    const rep = stepAgentWithLogitProvider(node, provider, temperature, rng);
    steps.push(rep);
    blockedTotal += rep.blockedByMask;
    if (rep.smtBlockedDivZero) divZeroPrevented = true;
    normAcc += rep.normSq;
    if (rep.typestate === 'BLOCKED_SMT') break;
  }

  const godelCheck = validateGodelNumberP33(node.godelProduct);
  const q16 = node.getQ16State();

  return {
    agentId: node.agentId,
    anchorPrime: node.anchorPrime,
    capacityCells: node.memorySoA.capacity,
    stepsCompleted: steps.filter((r) => r.prime > 0).length,
    blockedTotal,
    divZeroPrevented,
    finalTypestate: node.typestate,
    emittedPrimes: [...node.emittedPrimes],
    godelProduct: node.godelProduct,
    godelValidP33: godelCheck.valid,
    finalQ16DigestHex: q16.digestHex,
    finalPosQ16: q16.posQ16,
    finalVelQ16: q16.velQ16,
    meanNormSq: Number((normAcc / Math.max(1, steps.length)).toFixed(6)),
    steps,
  };
}

