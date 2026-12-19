import { sha256Hex } from './helixPcc';
import { shift33Stream, unshift33Stream } from './helixShift33';
import { createSoABuffer, SoAHolographicBuffer } from './helixSignal';

/**
 * Transporte Binario Determinista Zero-Overhead:
 *   (a) Permutación simbólica reversible `shift33` sobre P_33 (bloques de 33 bytes/símbolos).
 *   (b) Cuantización geométrica determinista estilo Draco (Drako-Quant Q16 + Delta + ZigZag + LEB128 Varint)
 *       sobre celdas Pauli-SoA de 28 B (7 carriles Float32: x, y, z, u, v, amp, phaseQuad).
 *       Incluye modo `EXACT_LOSSLESS` (bits IEEE-754 -> Delta -> ZigZag -> LEB128 -> shift33) para
 *       reconstrucción idéntica bit-a-bit sobre cualquier Float32Array arbitrario.
 *   (c) Empaquetamiento de Frame Binario WebSocket RFC 6455 (`WS_EMIT`, FIN=1, OPCODE=0x2)
 *       con cabecera HELIX de 16 B y paridad FNV-1a de 32 bits.
 */

export const HELIX_WS_MAGIC_0 = 0x48; // 'H'
export const HELIX_WS_MAGIC_1 = 0x58; // 'X'
export const HELIX_WS_VERSION = 0x01;
export const HELIX_WS_ENVELOPE_HEADER_BYTES = 16;

export type BinaryTransportMode = 'DRAKO_QUANT_Q16' | 'EXACT_LOSSLESS';

const MODE_FLAG_DRAKO_Q16 = 0x01;
const MODE_FLAG_EXACT_LOSSLESS = 0x02;
const MODE_FLAG_SHIFT33_APPLIED = 0x80;

const SOA_LANE_NAMES = ['x', 'y', 'z', 'u', 'v', 'amp', 'phaseQuad'] as const;

export function fnv1a32Bytes(data: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    h ^= data[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// ============================================================================
// (a) Permutación simbólica reversible shift33 sobre bytes (bloques de 33)
// ============================================================================

export function shift33PermuteBytes(input: Uint8Array, blockSeed = 7): Uint8Array {
  const out = new Uint8Array(input.length);
  const blockCount = Math.ceil(input.length / 33);
  for (let b = 0; b < blockCount; b++) {
    const start = b * 33;
    const len = Math.min(33, input.length - start);
    const shift = ((blockSeed + b * 11) % len + len) % len;
    for (let i = 0; i < len; i++) {
      // Rotación cíclica + máscara afín biyectiva en Z_256
      const srcIdx = (i + shift) % len;
      out[start + i] = (input[start + srcIdx] + ((i * 33 + b * 17) & 0xff)) & 0xff;
    }
  }
  return out;
}

export function shift33UnpermuteBytes(input: Uint8Array, blockSeed = 7): Uint8Array {
  const out = new Uint8Array(input.length);
  const blockCount = Math.ceil(input.length / 33);
  for (let b = 0; b < blockCount; b++) {
    const start = b * 33;
    const len = Math.min(33, input.length - start);
    const shift = ((blockSeed + b * 11) % len + len) % len;
    for (let i = 0; i < len; i++) {
      const srcIdx = (i + shift) % len;
      out[start + srcIdx] = (input[start + i] - ((i * 33 + b * 17) & 0xff) + 256) & 0xff;
    }
  }
  return out;
}

// ============================================================================
// (b) Drako-Quant Q16 + Delta + ZigZag + LEB128 Varint sobre Pauli-SoA 28 B
// ============================================================================

function zigzagEncode32(n: number): number {
  return ((n << 1) ^ (n >> 31)) >>> 0;
}

function zigzagDecode32(u: number): number {
  return (u >>> 1) ^ -(u & 1);
}

function writeVarintU32(buf: number[], value: number): void {
  let v = value >>> 0;
  while (v >= 0x80) {
    buf.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  buf.push(v);
}

function readVarintU32(data: Uint8Array, offset: { pos: number }): number {
  let result = 0;
  let shift = 0;
  while (offset.pos < data.length) {
    const byte = data[offset.pos++];
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) return result >>> 0;
    shift += 7;
    if (shift > 35) {
      throw new Error('Drako-Quant: varint U32 corrupto (excede 5 bytes).');
    }
  }
  throw new Error('Drako-Quant: varint U32 truncado inesperadamente.');
}

function getSoALane(soa: SoAHolographicBuffer, laneIdx: number): Float32Array {
  switch (laneIdx) {
    case 0: return soa.x;
    case 1: return soa.y;
    case 2: return soa.z;
    case 3: return soa.u;
    case 4: return soa.v;
    case 5: return soa.amp;
    default: return soa.phaseQuad;
  }
}

export interface DrakoQuantEncodedPayload {
  readonly mode: BinaryTransportMode;
  readonly cellCount: number;
  readonly rawSoABytes: number;
  readonly compressedPayload: Uint8Array;
  readonly quantizedLanesInt32: Int32Array; // Referencia exacta Q16 o bits IEEE-754
}

export function encodePauliSoADrakoQuant(
  soa: SoAHolographicBuffer,
  mode: BinaryTransportMode = 'DRAKO_QUANT_Q16',
  applyShift33Permutation = true,
): DrakoQuantEncodedPayload {
  const n = soa.capacity;
  const out: number[] = [];
  const refInts = new Int32Array(n * 7);

  for (let lane = 0; lane < 7; lane++) {
    const arr = getSoALane(soa, lane);
    const bitView =
      mode === 'EXACT_LOSSLESS'
        ? new Int32Array(arr.buffer, arr.byteOffset, n)
        : null;

    let prev = 0;
    for (let i = 0; i < n; i++) {
      let cur: number;
      if (bitView) {
        cur = bitView[i] | 0;
      } else {
        const scaled = Math.round(arr[i] * 65536);
        cur = Math.max(-2147483648, Math.min(2147483647, scaled)) | 0;
      }
      refInts[lane * n + i] = cur;
      const delta = (cur - prev) | 0;
      prev = cur;
      writeVarintU32(out, zigzagEncode32(delta));
    }
  }

  const rawStream = new Uint8Array(out);
  const payload = applyShift33Permutation ? shift33PermuteBytes(rawStream) : rawStream;

  return {
    mode,
    cellCount: n,
    rawSoABytes: n * 28,
    compressedPayload: payload,
    quantizedLanesInt32: refInts,
  };
}

export function decodePauliSoADrakoQuant(
  payload: Uint8Array,
  cellCount: number,
  mode: BinaryTransportMode,
  shift33Applied: boolean,
): { soa: SoAHolographicBuffer; decodedInts: Int32Array } {
  const rawStream = shift33Applied ? shift33UnpermuteBytes(payload) : payload;
  const soa = createSoABuffer(cellCount);
  const decodedInts = new Int32Array(cellCount * 7);
  const offset = { pos: 0 };

  for (let lane = 0; lane < 7; lane++) {
    const arr = getSoALane(soa, lane);
    const bitView =
      mode === 'EXACT_LOSSLESS'
        ? new Int32Array(arr.buffer, arr.byteOffset, cellCount)
        : null;
    let prev = 0;
    for (let i = 0; i < cellCount; i++) {
      const delta = zigzagDecode32(readVarintU32(rawStream, offset));
      const cur = (prev + delta) | 0;
      prev = cur;
      decodedInts[lane * cellCount + i] = cur;
      if (bitView) {
        bitView[i] = cur;
      } else {
        arr[i] = cur / 65536;
      }
    }
  }

  return { soa, decodedInts };
}

// ============================================================================
// (c) Frame Binario WebSocket RFC 6455 (WS_EMIT) con cabecera FNV-1a 32-bit
// ============================================================================

export interface HelixWsFrame {
  readonly frameBytes: Uint8Array;
  readonly headerBytes: number; // cabecera RFC 6455 + cabecera HELIX 16 B
  readonly payloadBytes: number;
  readonly fnv1a32: number;
  readonly fnv1aHex: string;
  readonly mode: BinaryTransportMode;
  readonly shift33Applied: boolean;
  readonly cellCount: number;
  readonly masked: boolean;
}

export function packHelixWsFrame(
  payload: Uint8Array,
  cellCount: number,
  mode: BinaryTransportMode = 'DRAKO_QUANT_Q16',
  shift33Applied = true,
  maskKey?: Uint8Array,
): HelixWsFrame {
  const fnv1a32 = fnv1a32Bytes(payload);
  const envelopeLen = HELIX_WS_ENVELOPE_HEADER_BYTES + payload.length;
  const envelope = new Uint8Array(envelopeLen);
  const envView = new DataView(envelope.buffer);

  const modeByte =
    (mode === 'DRAKO_QUANT_Q16' ? MODE_FLAG_DRAKO_Q16 : MODE_FLAG_EXACT_LOSSLESS) |
    (shift33Applied ? MODE_FLAG_SHIFT33_APPLIED : 0);

  envelope[0] = HELIX_WS_MAGIC_0;
  envelope[1] = HELIX_WS_MAGIC_1;
  envelope[2] = HELIX_WS_VERSION;
  envelope[3] = modeByte;
  envView.setUint32(4, cellCount >>> 0, false);
  envView.setUint32(8, payload.length >>> 0, false);
  envView.setUint32(12, fnv1a32 >>> 0, false);
  envelope.set(payload, HELIX_WS_ENVELOPE_HEADER_BYTES);

  // Cabecera RFC 6455 (FIN=1, OPCODE=0x2 binario)
  const useMask = Boolean(maskKey && maskKey.length === 4);
  let wsHeaderLen = 2;
  if (envelopeLen >= 126 && envelopeLen <= 0xffff) wsHeaderLen = 4;
  else if (envelopeLen > 0xffff) wsHeaderLen = 10;
  if (useMask) wsHeaderLen += 4;

  const frameBytes = new Uint8Array(wsHeaderLen + envelopeLen);
  const frameView = new DataView(frameBytes.buffer);
  frameBytes[0] = 0x82; // FIN=1 | RSV=0 | OPCODE=0x2 (binary)
  let p = 1;
  const maskBit = useMask ? 0x80 : 0x00;
  if (envelopeLen < 126) {
    frameBytes[p++] = maskBit | envelopeLen;
  } else if (envelopeLen <= 0xffff) {
    frameBytes[p++] = maskBit | 126;
    frameView.setUint16(p, envelopeLen, false);
    p += 2;
  } else {
    frameBytes[p++] = maskBit | 127;
    frameView.setUint32(p, Math.floor(envelopeLen / 0x100000000), false);
    frameView.setUint32(p + 4, envelopeLen >>> 0, false);
    p += 8;
  }

  if (useMask && maskKey) {
    frameBytes.set(maskKey, p);
    p += 4;
    for (let i = 0; i < envelopeLen; i++) {
      frameBytes[p + i] = envelope[i] ^ maskKey[i & 3];
    }
  } else {
    frameBytes.set(envelope, p);
  }

  return {
    frameBytes,
    headerBytes: wsHeaderLen + HELIX_WS_ENVELOPE_HEADER_BYTES,
    payloadBytes: payload.length,
    fnv1a32,
    fnv1aHex: `0x${fnv1a32.toString(16).padStart(8, '0')}`,
    mode,
    shift33Applied,
    cellCount,
    masked: useMask,
  };
}

export interface UnpackedHelixWsFrame {
  readonly ok: boolean;
  readonly error: string | null;
  readonly mode: BinaryTransportMode | null;
  readonly shift33Applied: boolean;
  readonly cellCount: number;
  readonly expectedFnv1aHex: string;
  readonly computedFnv1aHex: string;
  readonly payload: Uint8Array | null;
}

export function unpackHelixWsFrame(frameBytes: Uint8Array): UnpackedHelixWsFrame {
  const fail = (error: string, exp = '0x00000000', comp = '0x00000000'): UnpackedHelixWsFrame => ({
    ok: false,
    error,
    mode: null,
    shift33Applied: false,
    cellCount: 0,
    expectedFnv1aHex: exp,
    computedFnv1aHex: comp,
    payload: null,
  });

  if (frameBytes.length < 2 + HELIX_WS_ENVELOPE_HEADER_BYTES) {
    return fail('FRAME_TOO_SHORT');
  }
  if (frameBytes[0] !== 0x82) {
    return fail('INVALID_WS_OPCODE');
  }

  const masked = (frameBytes[1] & 0x80) !== 0;
  let len = frameBytes[1] & 0x7f;
  let p = 2;
  const view = new DataView(frameBytes.buffer, frameBytes.byteOffset, frameBytes.byteLength);

  if (len === 126) {
    if (frameBytes.length < p + 2) return fail('TRUNCATED_LEN_16');
    len = view.getUint16(p, false);
    p += 2;
  } else if (len === 127) {
    if (frameBytes.length < p + 8) return fail('TRUNCATED_LEN_64');
    const hi = view.getUint32(p, false);
    const lo = view.getUint32(p + 4, false);
    len = hi * 0x100000000 + lo;
    p += 8;
  }

  let maskKey: Uint8Array | null = null;
  if (masked) {
    if (frameBytes.length < p + 4) return fail('TRUNCATED_MASK_KEY');
    maskKey = frameBytes.subarray(p, p + 4);
    p += 4;
  }

  if (frameBytes.length < p + len || len < HELIX_WS_ENVELOPE_HEADER_BYTES) {
    return fail('TRUNCATED_ENVELOPE');
  }

  const envelope = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    envelope[i] = maskKey ? frameBytes[p + i] ^ maskKey[i & 3] : frameBytes[p + i];
  }

  if (
    envelope[0] !== HELIX_WS_MAGIC_0 ||
    envelope[1] !== HELIX_WS_MAGIC_1 ||
    envelope[2] !== HELIX_WS_VERSION
  ) {
    return fail('INVALID_HELIX_MAGIC_OR_VERSION');
  }

  const envView = new DataView(envelope.buffer);
  const modeByte = envelope[3];
  const mode: BinaryTransportMode =
    (modeByte & MODE_FLAG_DRAKO_Q16) !== 0 ? 'DRAKO_QUANT_Q16' : 'EXACT_LOSSLESS';
  const shift33Applied = (modeByte & MODE_FLAG_SHIFT33_APPLIED) !== 0;
  const cellCount = envView.getUint32(4, false);
  const payloadLen = envView.getUint32(8, false);
  const expectedFnv = envView.getUint32(12, false);

  if (HELIX_WS_ENVELOPE_HEADER_BYTES + payloadLen !== len) {
    return fail('ENVELOPE_LENGTH_MISMATCH');
  }

  const payload = envelope.subarray(HELIX_WS_ENVELOPE_HEADER_BYTES);
  const computedFnv = fnv1a32Bytes(payload);
  const expHex = `0x${expectedFnv.toString(16).padStart(8, '0')}`;
  const compHex = `0x${computedFnv.toString(16).padStart(8, '0')}`;

  if (expectedFnv !== computedFnv) {
    return fail('FNV1A_CHECKSUM_MISMATCH', expHex, compHex);
  }

  return {
    ok: true,
    error: null,
    mode,
    shift33Applied,
    cellCount,
    expectedFnv1aHex: expHex,
    computedFnv1aHex: compHex,
    payload,
  };
}

// ============================================================================
// Benchmark determinista completo: shift33 + Drako-Quant Q16 + WS_EMIT
// ============================================================================

export function buildDeterministicWaveSoA(cellCount: number): SoAHolographicBuffer {
  const soa = createSoABuffer(cellCount);
  for (let i = 0; i < cellCount; i++) {
    // Trayectoria geométrica coherente cuantizada suavemente en grilla física 1/1024
    const gx = Math.round(Math.sin(i * 0.04) * 512) / 1024;
    const gy = Math.round(Math.cos(i * 0.04) * 512) / 1024;
    const gz = Math.round((i % 33) * 16) / 1024;
    soa.x[i] = gx;
    soa.y[i] = gy;
    soa.z[i] = gz;
    soa.u[i] = Math.round(((i % 16) - 8) * 32) / 1024;
    soa.v[i] = Math.round(((i % 12) - 6) * 32) / 1024;
    soa.amp[i] = Math.round((512 + (i % 9) * 16)) / 1024;
    soa.phaseQuad[i] = Math.round((i % 33) * 8) / 1024;
  }
  return soa;
}

export interface BinaryTransportBenchmarkEntry {
  readonly mode: BinaryTransportMode;
  readonly cells: number;
  readonly rawSoABytes: number;
  readonly payloadBytes: number;
  readonly wsFrameBytes: number;
  readonly wsHeaderBytes: number;
  readonly compressionRatio: number; // raw / wsFrame
  readonly encodeUs: number;
  readonly decodeUs: number;
  readonly encodeMs: number;
  readonly decodeMs: number;
  readonly roundTripExact: boolean;
  readonly maxAbsQuantErrorVsFloat32: number;
  readonly fnv1aHex: string;
  readonly tamperRejected: boolean;
  readonly wsFrameSha256: string;
}

export interface BinaryTransportBenchmarkReport {
  readonly laneCount: 7;
  readonly lanes: readonly string[];
  readonly bytesPerRawCell: 28;
  readonly shift33SymbolicStreamCheck: {
    readonly symbols: number;
    readonly rawBytes: number;
    readonly compressedBytes: number;
    readonly ratio: number;
    readonly roundTripExact: boolean;
  };
  readonly entries: BinaryTransportBenchmarkEntry[];
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function runBinaryTransportBenchmark(
  cellSizes: readonly number[] = [64, 256, 1024, 4096],
): BinaryTransportBenchmarkReport {
  // Validación explícita del códec simbólico shift33 sobre P_33
  const p33Seq = Array.from({ length: 33 * 16 }, (_, i) => {
    const blk = Math.floor(i / 33);
    const k = i % 33;
    return (blk + (k < 22 ? 0 : k - 21)) % 33;
  });
  const s33Enc = shift33Stream(p33Seq);
  const s33Dec = unshift33Stream(s33Enc.serializedBytes);
  const s33Exact = s33Dec.length === p33Seq.length && s33Dec.every((v, i) => v === p33Seq[i]);

  const entries: BinaryTransportBenchmarkEntry[] = [];
  const modes: readonly BinaryTransportMode[] = ['DRAKO_QUANT_Q16', 'EXACT_LOSSLESS'];

  for (const mode of modes) {
    for (const cells of cellSizes) {
      const soa = buildDeterministicWaveSoA(cells);
      const runs = cells <= 256 ? 25 : 10;

      let lastEnc!: DrakoQuantEncodedPayload;
      let lastFrame!: HelixWsFrame;
      const tEnc0 = nowMs();
      for (let r = 0; r < runs; r++) {
        lastEnc = encodePauliSoADrakoQuant(soa, mode, true);
        lastFrame = packHelixWsFrame(lastEnc.compressedPayload, cells, mode, true);
      }
      const encAvgMs = (nowMs() - tEnc0) / runs;

      let lastUnpack!: UnpackedHelixWsFrame;
      let lastDec!: ReturnType<typeof decodePauliSoADrakoQuant>;
      const tDec0 = nowMs();
      for (let r = 0; r < runs; r++) {
        lastUnpack = unpackHelixWsFrame(lastFrame.frameBytes);
        lastDec = decodePauliSoADrakoQuant(
          lastUnpack.payload!,
          lastUnpack.cellCount,
          lastUnpack.mode!,
          lastUnpack.shift33Applied,
        );
      }
      const decAvgMs = (nowMs() - tDec0) / runs;

      let exact = lastUnpack.ok && lastDec.decodedInts.length === lastEnc.quantizedLanesInt32.length;
      if (exact) {
        for (let i = 0; i < lastEnc.quantizedLanesInt32.length; i++) {
          if (lastDec.decodedInts[i] !== lastEnc.quantizedLanesInt32[i]) {
            exact = false;
            break;
          }
        }
      }

      let maxErr = 0;
      for (let lane = 0; lane < 7; lane++) {
        const orig = getSoALane(soa, lane);
        const rec = getSoALane(lastDec.soa, lane);
        for (let i = 0; i < cells; i++) {
          const e = Math.abs(orig[i] - rec[i]);
          if (e > maxErr) maxErr = e;
        }
      }

      // Prueba de detección de corrupción: invertir 1 bit del payload del frame WS
      const tampered = new Uint8Array(lastFrame.frameBytes);
      tampered[tampered.length - 1] ^= 0x01;
      const tamperCheck = unpackHelixWsFrame(tampered);

      const frameHex = Array.from(lastFrame.frameBytes.subarray(0, Math.min(64, lastFrame.frameBytes.length)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');

      entries.push({
        mode,
        cells,
        rawSoABytes: lastEnc.rawSoABytes,
        payloadBytes: lastFrame.payloadBytes,
        wsFrameBytes: lastFrame.frameBytes.length,
        wsHeaderBytes: lastFrame.headerBytes,
        compressionRatio: Number((lastEnc.rawSoABytes / lastFrame.frameBytes.length).toFixed(4)),
        encodeUs: Number((encAvgMs * 1000).toFixed(2)),
        decodeUs: Number((decAvgMs * 1000).toFixed(2)),
        encodeMs: Number(encAvgMs.toFixed(4)),
        decodeMs: Number(decAvgMs.toFixed(4)),
        roundTripExact: exact,
        maxAbsQuantErrorVsFloat32: Number(maxErr.toFixed(8)),
        fnv1aHex: lastFrame.fnv1aHex,
        tamperRejected: !tamperCheck.ok && tamperCheck.error === 'FNV1A_CHECKSUM_MISMATCH',
        wsFrameSha256: sha256Hex(`${mode}|${cells}|${lastFrame.fnv1aHex}|${frameHex}`),
      });
    }
  }

  return {
    laneCount: 7,
    lanes: SOA_LANE_NAMES,
    bytesPerRawCell: 28,
    shift33SymbolicStreamCheck: {
      symbols: p33Seq.length,
      rawBytes: s33Enc.rawBytesBaseline,
      compressedBytes: s33Enc.compressedBytes,
      ratio: s33Enc.compressionRatio,
      roundTripExact: s33Exact,
    },
    entries,
  };
}
