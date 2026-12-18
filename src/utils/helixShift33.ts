import { PRIMITIVE_TOKENS } from '../data/runes';

/**
 * Capa de Corrimiento Cíclico 33 en 33 (I10) sobre el alfabeto P_33 (índices 0..32).
 *
 * Estrategia de compresión sin pérdida:
 * 1. Rotación cíclica óptima por bloque de 33 símbolos (minimiza deltas mod 33 o maximiza rachas).
 * 2. Transformación delta modular en Z_33: d[i] = (rot[i] - rot[i-1] + 33) mod 33.
 * 3. Selección adaptativa de modo por bloque:
 *    - Modo 0 (RLE-6): pares (valor_6b, run_length_6b) empaquetados densamente si ahorra bits.
 *    - Modo 1 (PACK-6): empaquetamiento exacto de 33 × 6 bits (25 bytes sin cabecera de bloque).
 *    - Modo 2 (CONST): 1 solo símbolo repetido 33 veces (2 bytes).
 *
 * Nota científica honesta:
 * Los símbolos en Z_33 tienen entropía teórica máxima log2(33) ≈ 5.0444 bits/símbolo.
 * Sobre secuencias uniformemente aleatorias NO puede comprimirse por debajo de ~21 bytes
 * por bloque de 33 símbolos (límite de Shannon); gana en secuencias estructuradas/cíclicas.
 */

export const SHIFT33_BLOCK_SIZE = 33;
export const SHIFT33_PRIME_VALUES: readonly number[] = PRIMITIVE_TOKENS.map((t) => t.prime);

export type Shift33BlockMode = 0 | 1 | 2; // 0=RLE_DELTA, 1=PACK6_RAW, 2=CONST_BLOCK

export interface Shift33CompressedBlock {
  readonly mode: Shift33BlockMode;
  readonly shift: number; // rotación cíclica en [0..32]
  readonly payload: Uint8Array;
  readonly originalSymbols: 33;
  readonly rawBytesBaseline: 33; // 1 byte por símbolo P_33
  readonly compressedBytes: number; // 1 byte cabecera + payload.length
}

export interface Shift33CompressedStream {
  readonly totalSymbols: number;
  readonly padCount: number;
  readonly blockCount: number;
  readonly blocks: Shift33CompressedBlock[];
  readonly serializedBytes: Uint8Array;
  readonly rawBytesBaseline: number;
  readonly compressedBytes: number;
  readonly compressionRatio: number; // raw / compressed (>1 significa ganancia)
}

function pack6BitValues(values: readonly number[]): Uint8Array {
  const totalBits = values.length * 6;
  const out = new Uint8Array(Math.ceil(totalBits / 8));
  let bitPos = 0;
  for (const vRaw of values) {
    const v = vRaw & 0x3f;
    for (let b = 5; b >= 0; b--) {
      if (((v >> b) & 1) === 1) {
        out[bitPos >> 3] |= 1 << (7 - (bitPos & 7));
      }
      bitPos++;
    }
  }
  return out;
}

function unpack6BitValues(bytes: Uint8Array, count: number): number[] {
  const out: number[] = new Array(count);
  let bitPos = 0;
  for (let i = 0; i < count; i++) {
    let v = 0;
    for (let b = 0; b < 6; b++) {
      const bit = (bytes[bitPos >> 3] >> (7 - (bitPos & 7))) & 1;
      v = (v << 1) | bit;
      bitPos++;
    }
    out[i] = v;
  }
  return out;
}

function rotateLeft33(block: readonly number[], shift: number): number[] {
  const s = ((shift % 33) + 33) % 33;
  const out = new Array<number>(33);
  for (let i = 0; i < 33; i++) {
    out[i] = block[(i + s) % 33];
  }
  return out;
}

function rotateRight33(block: readonly number[], shift: number): number[] {
  const s = ((shift % 33) + 33) % 33;
  const out = new Array<number>(33);
  for (let i = 0; i < 33; i++) {
    out[(i + s) % 33] = block[i];
  }
  return out;
}

function computeDeltaMod33(rotated: readonly number[]): number[] {
  const deltas = new Array<number>(33);
  deltas[0] = rotated[0];
  for (let i = 1; i < 33; i++) {
    deltas[i] = (rotated[i] - rotated[i - 1] + 33) % 33;
  }
  return deltas;
}

function invertDeltaMod33(deltas: readonly number[]): number[] {
  const out = new Array<number>(33);
  out[0] = deltas[0];
  for (let i = 1; i < 33; i++) {
    out[i] = (out[i - 1] + deltas[i]) % 33;
  }
  return out;
}

function rleEncodeDeltas(deltas: readonly number[]): number[] {
  // Cada par: (run_length - 1) [0..32], delta [0..32]
  const pairs: number[] = [];
  let i = 0;
  while (i < deltas.length) {
    const val = deltas[i];
    let run = 1;
    while (i + run < deltas.length && deltas[i + run] === val && run < 33) {
      run++;
    }
    pairs.push(run - 1, val);
    i += run;
  }
  return pairs;
}

function rleDecodeDeltas(pairs: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    const run = pairs[i] + 1;
    const val = pairs[i + 1];
    for (let k = 0; k < run && out.length < 33; k++) {
      out.push(val);
    }
  }
  return out;
}

function validateBlock33(block: readonly number[]): void {
  if (block.length !== SHIFT33_BLOCK_SIZE) {
    throw new Error(`shift33 requiere exactamente 33 símbolos (recibidos ${block.length}).`);
  }
  for (let i = 0; i < 33; i++) {
    const v = block[i];
    if (!Number.isInteger(v) || v < 0 || v >= 33) {
      throw new Error(`shift33: símbolo fuera de Z_33 [0..32] en índice ${i}: ${v}`);
    }
  }
}

/**
 * Busca la rotación cíclica s ∈ [0..32] que minimiza el tamaño RLE-delta del bloque
 * y escoge el modo más compacto entre CONST (2 B), RLE-DELTA y PACK-6 (26 B).
 */
export function shift33(block: readonly number[], forcedShift?: number): Shift33CompressedBlock {
  validateBlock33(block);

  // Detección inmediata de bloque constante (2 bytes totales: cabecera + valor)
  const first = block[0];
  let allSame = true;
  for (let i = 1; i < 33; i++) {
    if (block[i] !== first) {
      allSame = false;
      break;
    }
  }
  if (allSame) {
    return {
      mode: 2,
      shift: 0,
      payload: new Uint8Array([first & 0x3f]),
      originalSymbols: 33,
      rawBytesBaseline: 33,
      compressedBytes: 2,
    };
  }

  let bestShift = 0;
  let bestPairs: number[] | null = null;

  const startS = forcedShift !== undefined ? ((forcedShift % 33) + 33) % 33 : 0;
  const endS = forcedShift !== undefined ? startS : 32;

  for (let s = startS; s <= endS; s++) {
    const rot = rotateLeft33(block, s);
    const deltas = computeDeltaMod33(rot);
    const pairs = rleEncodeDeltas(deltas);
    if (bestPairs === null || pairs.length < bestPairs.length) {
      bestPairs = pairs;
      bestShift = s;
    }
  }

  const rlePayload = pack6BitValues(bestPairs ?? []);
  const rawPackPayload = pack6BitValues(rotateLeft33(block, bestShift));

  if (rlePayload.length + 1 < rawPackPayload.length) {
    // Modo 0: 1 byte de conteo de pares + RLE delta empaquetado a 6 bits
    const withLen = new Uint8Array(1 + rlePayload.length);
    withLen[0] = (bestPairs!.length / 2) & 0xff;
    withLen.set(rlePayload, 1);
    return {
      mode: 0,
      shift: bestShift,
      payload: withLen,
      originalSymbols: 33,
      rawBytesBaseline: 33,
      compressedBytes: 1 + withLen.length,
    };
  }

  return {
    mode: 1,
    shift: bestShift,
    payload: rawPackPayload,
    originalSymbols: 33,
    rawBytesBaseline: 33,
    compressedBytes: 1 + rawPackPayload.length,
  };
}

/**
 * Inversa exacta de shift33(): recupera bit-a-bit los 33 símbolos originales.
 */
export function unshift33(compressed: Shift33CompressedBlock): number[] {
  if (compressed.mode === 2) {
    const val = compressed.payload[0] & 0x3f;
    return new Array<number>(33).fill(val);
  }
  if (compressed.mode === 0) {
    const pairCount = compressed.payload[0];
    const pairs = unpack6BitValues(compressed.payload.subarray(1), pairCount * 2);
    const deltas = rleDecodeDeltas(pairs);
    const rot = invertDeltaMod33(deltas);
    return rotateRight33(rot, compressed.shift);
  }
  const rot = unpack6BitValues(compressed.payload, 33);
  return rotateRight33(rot, compressed.shift);
}

/**
 * Comprime una secuencia arbitraria de símbolos P_33 en bloques de 33.
 */
export function shift33Stream(symbols: readonly number[]): Shift33CompressedStream {
  const totalSymbols = symbols.length;
  const padCount = totalSymbols % 33 === 0 ? 0 : 33 - (totalSymbols % 33);
  const padded = symbols.slice();
  for (let i = 0; i < padCount; i++) padded.push(0);

  const blocks: Shift33CompressedBlock[] = [];
  const chunks: number[] = [
    (totalSymbols >>> 24) & 0xff,
    (totalSymbols >>> 16) & 0xff,
    (totalSymbols >>> 8) & 0xff,
    totalSymbols & 0xff,
  ];

  for (let offset = 0; offset < padded.length; offset += 33) {
    const block = shift33(padded.slice(offset, offset + 33));
    blocks.push(block);
    const header = ((block.mode & 0x03) << 6) | (block.shift & 0x3f);
    chunks.push(header, block.payload.length & 0xff);
    for (let j = 0; j < block.payload.length; j++) chunks.push(block.payload[j]);
  }

  const serializedBytes = new Uint8Array(chunks);
  const rawBytesBaseline = Math.max(1, totalSymbols);
  const compressedBytes = serializedBytes.length;

  return {
    totalSymbols,
    padCount,
    blockCount: blocks.length,
    blocks,
    serializedBytes,
    rawBytesBaseline: totalSymbols,
    compressedBytes,
    compressionRatio: Number((rawBytesBaseline / Math.max(1, compressedBytes)).toFixed(4)),
  };
}

/**
 * Descomprime la representación serializada de shift33Stream() de forma exacta.
 */
export function unshift33Stream(serializedBytes: Uint8Array): number[] {
  if (serializedBytes.length < 4) return [];
  const totalSymbols =
    ((serializedBytes[0] << 24) |
      (serializedBytes[1] << 16) |
      (serializedBytes[2] << 8) |
      serializedBytes[3]) >>>
    0;

  const out: number[] = [];
  let cursor = 4;
  while (cursor + 1 < serializedBytes.length) {
    const header = serializedBytes[cursor++];
    const pLen = serializedBytes[cursor++];
    const mode = ((header >>> 6) & 0x03) as Shift33BlockMode;
    const shift = header & 0x3f;
    const payload = serializedBytes.subarray(cursor, cursor + pLen);
    cursor += pLen;
    const decoded = unshift33({
      mode,
      shift,
      payload,
      originalSymbols: 33,
      rawBytesBaseline: 33,
      compressedBytes: 1 + payload.length,
    });
    for (let i = 0; i < decoded.length; i++) out.push(decoded[i]);
  }

  return out.slice(0, totalSymbols);
}

/** Convierte índices P_33 (0..32) a sus primos reales (2..137). */
export function shift33IndicesToPrimes(indices: readonly number[]): number[] {
  return indices.map((i) => SHIFT33_PRIME_VALUES[i]);
}

/** Convierte primos reales P_33 (2..137) a índices (0..32). */
export function shift33PrimesToIndices(primes: readonly number[]): number[] {
  const m = new Map<number, number>(SHIFT33_PRIME_VALUES.map((p, idx) => [p, idx]));
  return primes.map((p) => {
    const idx = m.get(p);
    if (idx === undefined) throw new Error(`Primo ${p} fuera de la base P_33 [2..137].`);
    return idx;
  });
}
