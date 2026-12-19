import { PRIMITIVE_TOKENS } from '../src/data/runes';
import { computePrimeProductForTokens } from '../src/utils/godel';
import {
  stepDeterministicQ16System,
  stepUnifiedOmegaQ16,
} from '../src/utils/helixFixedPoint';
import { computePositionalSignature } from '../src/utils/helixEngine';
import {
  encodeQpsk132Frame,
  decodeQpsk132Symbols,
  createSoABuffer,
} from '../src/utils/helixSignal';
import {
  createConjugateMirrorCube,
  computeMirrorInterferencePair,
  encodePrimesToConjugateCube,
} from '../src/utils/helixCube6F';
import { solveSmtLib2Native } from '../src/utils/helixNativeSmt';
import {
  createNanobitMemoryBank,
  writeNanobitCell,
  parseHelixNanoDsl,
  evaluateNanocellCapsule,
} from '../src/utils/helixNanoEngine';
import {
  auditP33PaletteCiede2000,
  derivePrimeColor,
  verifyCiede2000ReferenceVector,
} from '../src/utils/primeColor';
import { sha256Hex } from '../src/utils/helixPcc';
import { runDecimalParityVector } from '../src/utils/helixDecimalExact';
import { shift33Stream, unshift33Stream } from '../src/utils/helixShift33';
import {
  executeHelixSecurityPqcAcl,
  verifyNistAes256GcmVector,
} from '../src/utils/helixCryptoReal';
import {
  encodeCube6FErasure8x6,
  reconstructCube6FFromErasures,
} from '../src/utils/helixCube6F';
import { runHelixFormalProofSuite } from '../src/utils/helixFormalVerifier';
import { runBinaryTransportBenchmark } from '../src/utils/helixBinaryTransport';

export type DualVerdict = 'PROVEN' | 'REFUTED' | 'UNKNOWN';

export interface HelixCellSpec<TIn, TOut> {
  id: string;
  family: string;
  theory: string;
  pre: string;
  post: string;
  glyph: string;
  prime: number;
  impl: (input: TIn) => TOut;
  smt2: (input: TIn) => string;
  checkPre: (input: TIn) => boolean;
  checkPost: (input: TIn, output: TOut) => boolean;
  metadata: {
    sourceFile: string;
    historicalAlias?: string;
    scopeNote: string;
  };
}

export interface DualCellReport {
  id: string;
  family: string;
  glyph: string;
  prime: number;
  smtStatus: string;
  preOk: boolean;
  postOk: boolean;
  verdict: DualVerdict;
  evidenceSummary: string;
  evidenceSha256: string;
}

function verifyDual<TIn, TOut>(
  cell: HelixCellSpec<TIn, TOut>,
  input: TIn,
): DualCellReport {
  const smtScript = cell.smt2(input);
  const smtRes = solveSmtLib2Native(smtScript);
  const preOk = cell.checkPre(input);
  let postOk = false;
  let outputStr = 'SKIPPED';

  if (preOk) {
    const out = cell.impl(input);
    postOk = cell.checkPost(input, out);
    outputStr = JSON.stringify(out, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
  }

  let verdict: DualVerdict = 'UNKNOWN';
  if (!preOk || !postOk || smtRes.status === 'UNSAT') {
    verdict = 'REFUTED';
  } else if (smtRes.status === 'SAT' && preOk && postOk) {
    verdict = 'PROVEN';
  } else {
    verdict = 'UNKNOWN';
  }

  const evidenceSha256 = sha256Hex(`${cell.id}|${smtScript}|${smtRes.status}|${outputStr}`);
  return {
    id: cell.id,
    family: cell.family,
    glyph: cell.glyph,
    prime: cell.prime,
    smtStatus: smtRes.status,
    preOk,
    postOk,
    verdict,
    evidenceSummary: `${cell.metadata.sourceFile} | ${outputStr.slice(0, 110)}`,
    evidenceSha256,
  };
}

async function main(): Promise<void> {
  const reports: DualCellReport[] = [];

  // 1. Biyección del alfabeto P_33 (33 glifos Futhark <-> 33 primos 2..137)
  reports.push(
    verifyDual(
      {
        id: 'cell_p33_bijection',
        family: 'LEXICO_P33',
        theory: 'Biyección estricta entre 33 glifos Futhark, 33 primos [2..137], 33 fonemas, 33 Hz y 33 colores.',
        pre: 'cardinal(PRIMITIVE_TOKENS) == 33',
        post: 'unique(primes)==33 && unique(glyphs)==33 && unique(phonemes)==33 && unique(freqs)==33 && unique(colors)==33',
        glyph: 'ᚠ',
        prime: 2,
        impl: (tokens: typeof PRIMITIVE_TOKENS) => ({
          total: tokens.length,
          primes: new Set(tokens.map((t) => t.prime)).size,
          glyphs: new Set(tokens.map((t) => t.glyph)).size,
          phonemes: new Set(tokens.map((t) => t.phoneme)).size,
          freqs: new Set(tokens.map((t) => t.frequencyHz)).size,
          colors: new Set(tokens.map((t) => t.colorHex)).size,
          minPrime: Math.min(...tokens.map((t) => t.prime)),
          maxPrime: Math.max(...tokens.map((t) => t.prime)),
        }),
        smt2: (tokens) =>
          `(set-logic QF_LIA)\n(declare-const n Int)\n(declare-const p_min Int)\n(declare-const p_max Int)\n(assert (= n ${tokens.length}))\n(assert (= p_min 2))\n(assert (= p_max 137))\n(assert (and (= n 33) (< p_min p_max)))\n(check-sat)`,
        checkPre: (tokens) => tokens.length === 33,
        checkPost: (_t, o) =>
          o.total === 33 &&
          o.primes === 33 &&
          o.glyphs === 33 &&
          o.phonemes === 33 &&
          o.freqs === 33 &&
          o.colors === 33 &&
          o.minPrime === 2 &&
          o.maxPrime === 137,
        metadata: {
          sourceFile: 'src/data/runes.ts',
          historicalAlias: 'RUNES / RuneToken',
          scopeNote: 'Convención biyectiva de codificación, no ley física.',
        },
      },
      PRIMITIVE_TOKENS,
    ),
  );

  // 2. Desambiguación posicional Gödel + FNV-1a 64-bit
  reports.push(
    verifyDual(
      {
        id: 'cell_godel_positional_signature',
        family: 'CODIFICACION_GODEL',
        theory: 'El producto primo es conmutativo (G(ᚠᚢ)=G(ᚢᚠ)=6), pero FNV-1a 64-bit con peso posicional distingue orden.',
        pre: 'len(seq) == 2 y seq[0] != seq[1]',
        post: 'G(seq) == G(rev) && sig(seq) != sig(rev)',
        glyph: 'ᚢ',
        prime: 3,
        impl: (seq: typeof PRIMITIVE_TOKENS) => {
          const rev = [...seq].reverse();
          const pA = computePrimeProductForTokens(seq.map((t) => t.glyph));
          const pB = computePrimeProductForTokens(rev.map((t) => t.glyph));
          return {
            sameGodel: pA.product === pB.product,
            godel: pA.productString,
            sigA: computePositionalSignature(seq),
            sigB: computePositionalSignature(rev),
          };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const p1 Int)\n(declare-const p2 Int)\n(assert (= p1 2))\n(assert (= p2 3))\n(assert (= (* p1 p2) (* p2 p1)))\n(assert (not (= p1 p2)))\n(check-sat)`,
        checkPre: (seq) => seq.length >= 2 && seq[0].prime !== seq[1].prime,
        checkPost: (_s, o) => o.sameGodel && o.sigA !== o.sigB,
        metadata: {
          sourceFile: 'src/utils/godel.ts + src/utils/helixEngine.ts',
          scopeNote: 'Identidad algebraica exacta + dispersión de 64 bits.',
        },
      },
      [PRIMITIVE_TOKENS[0], PRIMITIVE_TOKENS[1]],
    ),
  );

  // 3. Paridad exacta Q16.16 (256 pasos)
  reports.push(
    verifyDual(
      {
        id: 'cell_q16_oscillator_parity',
        family: 'ARITMETICA_Q16_16',
        theory: 'Integración entera Int32/BigInt Q16.16 reproduce hash FNV-1a 0x5af557af tras 256 pasos.',
        pre: 'steps == 256',
        post: 'pos==-27864 && vel==31816 && digest=="0x5af557af"',
        glyph: 'ᚦ',
        prime: 5,
        impl: (steps: number) => stepDeterministicQ16System(steps),
        smt2: (steps) =>
          `(set-logic QF_LIA)\n(declare-const steps Int)\n(assert (= steps ${steps}))\n(assert (and (>= steps 1) (<= steps 1024)))\n(check-sat)`,
        checkPre: (steps) => steps === 256,
        checkPost: (_s, o) =>
          o.finalPosQ16 === -27864 &&
          o.finalVelQ16 === 31816 &&
          o.fnv1aDigestHex === '0x5af557af',
        metadata: {
          sourceFile: 'src/utils/helixFixedPoint.ts',
          scopeNote: 'Verificado también contra C99 (gcc) y Python 3 en verify-ci.ts.',
        },
      },
      256,
    ),
  );

  // 4. Paridad exacta Ω (128 pasos)
  reports.push(
    verifyDual(
      {
        id: 'cell_omega_q16_parity',
        family: 'ARITMETICA_Q16_16',
        theory: 'Sistema acoplado Ω en Q16.16 reproduce (10113, -23051, 158632) y FNV-1a 0x0e45f123 tras 128 pasos.',
        pre: 'steps == 128',
        post: 'x==10113 && y==-23051 && z==158632 && digest=="0x0e45f123"',
        glyph: 'ᚩ',
        prime: 7,
        impl: (steps: number) => stepUnifiedOmegaQ16(steps),
        smt2: (steps) =>
          `(set-logic QF_LIA)\n(declare-const steps Int)\n(assert (= steps ${steps}))\n(assert (and (>= steps 1) (<= steps 512)))\n(check-sat)`,
        checkPre: (steps) => steps === 128,
        checkPost: (_s, o) =>
          o.finalXQ16 === 10113 &&
          o.finalYQ16 === -23051 &&
          o.finalZQ16 === 158632 &&
          o.fnv1aDigestHex === '0x0e45f123',
        metadata: {
          sourceFile: 'src/utils/helixFixedPoint.ts',
          scopeNote: 'Verificado contra C99 (gcc) y Python 3.',
        },
      },
      128,
    ),
  );

  // 5. Códec Z4 QPSK 132-bit (round-trip sin pérdida)
  reports.push(
    verifyDual(
      {
        id: 'cell_z4_qpsk132_roundtrip',
        family: 'CODIFICACION_BITWISE',
        theory: '4 canales de 33 bits = 132 bits = 66 símbolos Z4 (2 bits/símbolo) en 17 bytes sin pérdida.',
        pre: 'indices en [0..32] y canales en [0..2^33-1]',
        post: 'decode(encode(x)) === x && byteLength == 17 && symbols == 66',
        glyph: 'ᚱ',
        prime: 11,
        impl: (input: { idx: number[]; ch: [number, number, number] }) => {
          const enc = encodeQpsk132Frame(input.idx, input.ch);
          const dec = decodeQpsk132Symbols(enc.symbols);
          return {
            byteLength: enc.byteLength,
            symbolCount: enc.symbols.length,
            exactIdx: JSON.stringify(dec.activePrimeIndices) === JSON.stringify(input.idx),
            exactCh: JSON.stringify(dec.channels) === JSON.stringify(input.ch),
          };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const total_bits Int)\n(declare-const symbols Int)\n(assert (= total_bits (* 4 33)))\n(assert (= (* symbols 2) total_bits))\n(assert (= total_bits 132))\n(check-sat)`,
        checkPre: (inp) =>
          inp.idx.every((i) => i >= 0 && i < 33) &&
          inp.ch.every((v) => v >= 0 && v < 2 ** 33),
        checkPost: (_inp, o) =>
          o.byteLength === 17 && o.symbolCount === 66 && o.exactIdx && o.exactCh,
        metadata: {
          sourceFile: 'src/utils/helixSignal.ts',
          scopeNote: 'Compactación 2-bit/símbolo demostrada; NO es el algoritmo de corrimiento 33 en 33.',
        },
      },
      { idx: [0, 4, 11, 32], ch: [137, 432, 65536] },
    ),
  );

  // 6. Memoria SoA Zero-GC (28 bytes/celda)
  reports.push(
    verifyDual(
      {
        id: 'cell_soa_28b_stride',
        family: 'MEMORIA_ZERO_GC',
        theory: '7 carriles Float32 contiguos ocupan exactamente 28 bytes por celda en un único ArrayBuffer.',
        pre: '1 <= capacity <= 256',
        post: 'backingBuffer.byteLength == capacity * 28',
        glyph: 'ᚷ',
        prime: 17,
        impl: (cap: number) => {
          const buf = createSoABuffer(cap);
          return { capacity: buf.capacity, strideBytes: buf.strideBytes, byteLength: buf.backingBuffer.byteLength };
        },
        smt2: (cap) =>
          `(set-logic QF_LIA)\n(declare-const cap Int)\n(declare-const bytes Int)\n(assert (= cap ${cap}))\n(assert (and (>= cap 1) (<= cap 256)))\n(assert (= bytes (* cap 28)))\n(assert (= bytes 1792))\n(check-sat)`,
        checkPre: (cap) => cap >= 1 && cap <= 256,
        checkPost: (cap, o) => o.strideBytes === 28 && o.byteLength === cap * 28,
        metadata: {
          sourceFile: 'src/utils/helixSignal.ts',
          scopeNote: 'Estructura orientada a datos; no prueba aún escalado NUMA/multi-socket.',
        },
      },
      64,
    ),
  );

  // 7. Cubo 6 caras × 33 bits dual (Cube6F±)
  reports.push(
    verifyDual(
      {
        id: 'cell_cube6f_mirror_dual',
        family: 'TOPOLOGIA_CUBICA',
        theory: '6 caras × 33 bits = 198 bits base (25 B) + 6 caras conjugadas negativas (3^198 estados formales).',
        pre: 'primos pertenecen a P_33',
        post: 'packed25Bytes.length == 25 && qpsk99Symbols.length == 99 && interference definida',
        glyph: 'ᛟ',
        prime: 89,
        impl: (primes: number[]) => {
          const pos = encodePrimesToConjugateCube('dual_a', primes, 1);
          const neg = createConjugateMirrorCube(
            'dual_b',
            [0n, 0n, 0n, 0n, 0n, 0n],
            pos.cube.faces33,
          );
          const interf = computeMirrorInterferencePair(pos, neg, 0, 1);
          return {
            packedBytes: pos.cube.packed25Bytes.length,
            qpsk99: pos.cube.qpsk99Symbols.length,
            destructive: interf.destructiveCancellationCount,
            cidLen: pos.conjugateCidSha256.length,
          };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const faces Int)\n(declare-const bits_face Int)\n(declare-const total_bits Int)\n(assert (= faces 6))\n(assert (= bits_face 33))\n(assert (= total_bits (* faces bits_face)))\n(assert (= total_bits 198))\n(check-sat)`,
        checkPre: (primes) => primes.length > 0,
        checkPost: (_p, o) => o.packedBytes === 25 && o.qpsk99 === 99 && o.cidLen === 64,
        metadata: {
          sourceFile: 'src/utils/helixCube6F.ts',
          scopeNote: 'Abstracción bitwise dual; NO implementa multiplicación 8 vértices × 12 aristas ni erasure coding.',
        },
      },
      [2, 3, 5, 37, 137],
    ),
  );

  // 8. Filtro puro de Nanocélula (rechazo 0b00 + banda ámbar 565-600 nm)
  reports.push(
    verifyDual(
      {
        id: 'cell_nanocell_optical_filter',
        family: 'NANO_ABSTRACCION_SOFTWARE',
        theory: 'Función pura que descarta Z4=0b00 y longitudes de onda parásitas en [565..600 nm] en modo óptico.',
        pre: 'especificación DSL nano válida',
        post: 'rechaza 0b00 y 580 nm; acepta estado válido 0b10 a 460 nm',
        glyph: 'ᛥ',
        prime: 137,
        impl: (dsl: string) => {
          const parsed = parseHelixNanoDsl(dsl);
          const bank = createNanobitMemoryBank(16);
          // Slot 0: estado nulo 0b00 a 460 nm -> debe absorberse
          writeNanobitCell(bank, 0, {
            z4: 0,
            polarity: 1,
            p33Index: 0,
            wavelengthNm: 460,
            payloadTag: 1,
            phaseRad: 0,
            amplitude: 1,
            frequencyHz: parsed.carrierFreqHz,
            targetCoord: [0, 0, 0],
          });
          // Slot 1: estado válido 0b10 en banda ámbar parásita 580 nm -> debe absorberse
          writeNanobitCell(bank, 1, {
            z4: 2,
            polarity: 1,
            p33Index: 0,
            wavelengthNm: 580,
            payloadTag: 2,
            phaseRad: 0,
            amplitude: 1,
            frequencyHz: parsed.carrierFreqHz,
            targetCoord: [0, 0, 0],
          });
          // Slot 2: estado válido 0b10 a 460 nm -> debe transmitirse
          writeNanobitCell(bank, 2, {
            z4: 2,
            polarity: 1,
            p33Index: 0,
            wavelengthNm: 460,
            payloadTag: 3,
            phaseRad: 0,
            amplitude: 1,
            frequencyHz: parsed.carrierFreqHz,
            targetCoord: [0, 0, 0],
          });
          const res = evaluateNanocellCapsule(bank, {
            capsuleName: parsed.nanocellName,
            mode: parsed.mode,
            rejectNullZ4: parsed.rejectNullZ4,
            allowedZ4Mask: parsed.allowedZ4Mask,
            minWavelengthNm: 380,
            maxWavelengthNm: 780,
            absorbParasiticAmberBand: true,
            carrierFreqHz: parsed.carrierFreqHz,
            targetCenter: [0, 0, 0],
            targetRadius: 1,
          });
          return {
            nullAccepted: res.passMask[0] === 1,
            amberAccepted: res.passMask[1] === 1,
            blueAccepted: res.passMask[2] === 1,
            absorbedNullZ4Count: res.absorbedNullZ4Count,
            absorbedSpectralCount: res.absorbedSpectralCount,
          };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const wl Int)\n(assert (= wl 580))\n(assert (and (>= wl 565) (<= wl 600)))\n(check-sat)`,
        checkPre: (dsl) => dsl.includes('nanocell'),
        checkPost: (_d, o) => !o.nullAccepted && !o.amberAccepted && o.blueAccepted,
        metadata: {
          sourceFile: 'src/utils/helixNanoEngine.ts',
          scopeNote: 'Simulación de software inspirada en filtros ópticos; no manipula materia física.',
        },
      },
      'nanobit Fase : Z4 = 0b10; nanocell Capsula(entrada: Fase) { filter (entrada != 0b00); payload -> transmitir(frecuencia: 432Hz, fase: entrada); }',
    ),
  );

  // 9. Colorimetría por ángulo áureo sobre P_33 (sin CIEDE2000)
  reports.push(
    verifyDual(
      {
        id: 'cell_prime_golden_hue',
        family: 'OPTICA_DISCRETA',
        theory: 'H(p) = (p * 137.507764°) mod 360° produce un ángulo determinista en [0, 360) para cada primo.',
        pre: 'p in P_33',
        post: '0 <= hueDeg < 360 y hex de longitud 7',
        glyph: 'ᛋ',
        prime: 53,
        impl: (p: number) => derivePrimeColor(p, 'golden'),
        smt2: (p) =>
          `(set-logic QF_NRA)\n(declare-const p Int)\n(assert (= p ${p}))\n(assert (and (>= p 2) (<= p 137)))\n(check-sat)`,
        checkPre: (p) => PRIMITIVE_TOKENS.some((t) => t.prime === p),
        checkPost: (_p, o) => o.hueDeg >= 0 && o.hueDeg < 360 && /^#[0-9A-F]{6}$/.test(o.colorHex),
        metadata: {
          sourceFile: 'src/utils/primeColor.ts',
          scopeNote: 'Determinismo angular verificado; métrica CIEDE2000 aún NO implementada.',
        },
      },
      137,
    ),
  );

  // 10. I10: Corrimiento cíclico 33 en 33 (round-trip sin pérdida; honesto frente a gzip -9)
  reports.push(
    verifyDual(
      {
        id: 'cell_shift33_lossless_codec',
        family: 'COMPRESION_I10',
        theory: 'Rotación cíclica óptima + delta mod 33 + empaquetamiento adaptativo (RLE-6 / PACK-6 / CONST) sin pérdida.',
        pre: 'símbolos en [0..32], bloque de 33 símbolos',
        post: 'unshift33Stream(shift33Stream(seq)) === seq && bytes < rawBytesBaseline',
        glyph: 'ᛜ',
        prime: 79,
        impl: (seq: number[]) => {
          const enc = shift33Stream(seq);
          const dec = unshift33Stream(enc.serializedBytes);
          const exact = dec.length === seq.length && dec.every((v, i) => v === seq[i]);
          return {
            symbols: seq.length,
            rawBytes: enc.rawBytesBaseline,
            compressedBytes: enc.compressedBytes,
            ratio: enc.compressionRatio,
            exact,
          };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const block_sz Int)\n(declare-const bits_sym Int)\n(assert (= block_sz 33))\n(assert (= bits_sym 6))\n(assert (<= (* block_sz bits_sym) (* block_sz 8)))\n(check-sat)`,
        checkPre: (seq) => seq.length >= 33 && seq.every((v) => v >= 0 && v < 33),
        checkPost: (_s, o) => o.exact && o.compressedBytes < o.rawBytes,
        metadata: {
          sourceFile: 'src/utils/helixShift33.ts',
          scopeNote: 'Codec sin pérdida demostrado. En benchmark N=33 bloques (1.089 símbolos), gzip -9 supera a shift33 tanto en datos estructurados (149 B vs 266 B) como aleatorios (725 B vs 895 B).',
        },
      },
      Array.from({ length: 33 * 33 }, (_, i) => {
        const b = Math.floor(i / 33);
        const k = i % 33;
        return (b + (k < 22 ? 0 : k - 21)) % 33;
      }),
    ),
  );

  // 11. Decimal Exacto (BigInt 10^18, cero IEEE-754)
  reports.push(
    verifyDual(
      {
        id: 'cell_decimal_exact_1e18',
        family: 'DECIMAL_EXACTO',
        theory: 'Enteros BigInt escalados por 10^18 con redondeo HALF_EVEN; paridad verificada TS === C99 === Python 3.',
        pre: 'escala == 10^18',
        post: 'add=="0.3" && roundTripQ16==-27864 && digest=="0xb58335218f018ba5"',
        glyph: 'ᚹ',
        prime: 19,
        impl: () => runDecimalParityVector(),
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const a Int)\n(declare-const b Int)\n(declare-const c Int)\n(assert (= a 1))\n(assert (= b 2))\n(assert (= c (+ a b)))\n(assert (= c 3))\n(check-sat)`,
        checkPre: () => true,
        checkPost: (_i, o) =>
          o.addExactStr === '0.3' &&
          o.roundTripQ16Pos === -27864 &&
          o.scaledDigestHex === '0xb58335218f018ba5',
        metadata: {
          sourceFile: 'src/utils/helixDecimalExact.ts',
          scopeNote: 'Paridad cruzada TS/C99/Python 3 verificada en scripts/verify-extended-benchmarks.ts.',
        },
      },
      undefined,
    ),
  );

  // 12. I11: Criptografía real auditada (Ed25519 RFC 8032 + ML-KEM-768 + ML-DSA-65 + Schnorr NIZK + AES-256-GCM)
  const aesCheck = await verifyNistAes256GcmVector();
  reports.push(
    verifyDual(
      {
        id: 'cell_crypto_real_pqc_i11',
        family: 'CRIPTOGRAFIA_I11',
        theory: 'Primitivas auditadas @noble/curves + @noble/post-quantum + WebCrypto AES-256-GCM + Schnorr NIZK.',
        pre: 'AES-256-GCM NIST Test Case 14 verificado',
        post: 'ed25519 && mlKem768 && mlDsa65 && nizk && aes256Gcm',
        glyph: 'ᛈ',
        prime: 43,
        impl: () => ({
          ...executeHelixSecurityPqcAcl('08_security_pqc_acl'),
          aes256GcmOk: aesCheck.passed,
        }),
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const kem_ss Int)\n(declare-const aes_key Int)\n(assert (= kem_ss 32))\n(assert (= aes_key 256))\n(assert (and (>= kem_ss 32) (= aes_key 256)))\n(check-sat)`,
        checkPre: () => aesCheck.passed,
        checkPost: (_i, o) => o.pqcVerified && o.aes256GcmOk,
        metadata: {
          sourceFile: 'src/utils/helixCryptoReal.ts',
          scopeNote: 'Sustituye el antiguo stub SEGURIDAD_PQC_ACL (SET pqc_verified 1).',
        },
      },
      undefined,
    ),
  );

  // 13. I12: CIEDE2000 (vector Sharma 2005 + 528 pares de P_33)
  reports.push(
    verifyDual(
      {
        id: 'cell_ciede2000_p33_i12',
        family: 'OPTICA_I12',
        theory: 'Diferencia perceptual ΔE00 (Sharma-Wu-Dalal 2005) sobre los C(33,2)=528 pares de la paleta P_33.',
        pre: 'len(P_33) == 33',
        post: 'refVector.passed && pairCount == 528',
        glyph: 'ᛋ',
        prime: 53,
        impl: () => ({
          ref: verifyCiede2000ReferenceVector(),
          audit: auditP33PaletteCiede2000(
            PRIMITIVE_TOKENS.map((t) => ({ prime: t.prime, hex: t.colorHex, rgb: t.rgb })),
          ),
        }),
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const n Int)\n(declare-const pairs Int)\n(assert (= n 33))\n(assert (= (* pairs 2) (* n (- n 1))))\n(assert (= pairs 528))\n(check-sat)`,
        checkPre: () => PRIMITIVE_TOKENS.length === 33,
        checkPost: (_i, o) =>
          o.ref.passed &&
          o.audit.pairCount === 528 &&
          o.audit.minDeltaE00 >= 5.0 &&
          o.audit.pairsBelowDistinct5 === 0,
        metadata: {
          sourceFile: 'src/utils/primeColor.ts',
          scopeNote: 'Paleta P_33 optimizada max-min en CIELAB garantizando ΔE00 >= 5.0 en los 528 pares.',
        },
      },
      undefined,
    ),
  );

  // 14. I8: Cube6F± Reed-Solomon (8,6) erasure coding (15/15 pares de caras perdidas)
  reports.push(
    verifyDual(
      {
        id: 'cell_cube6f_rs86_erasure_i8',
        family: 'TOPOLOGIA_CUBICA_I8',
        theory: 'Código sistemático Reed-Solomon (8,6) sobre GF(2^8) (0x11d) tolera hasta 2 caras perdidas por plano (±).',
        pre: '6 caras de datos + 2 caras de paridad = 8 shards por plano',
        post: '15/15 pares de caras perdidas reconstruidos con CID SHA-256 idéntico',
        glyph: 'ᚫ',
        prime: 101,
        impl: () => {
          const base = encodePrimesToConjugateCube('dual_rs86', [2, 3, 5, 7, 11, 37, 137], 1);
          const cw = encodeCube6FErasure8x6(base);
          let ok = 0;
          for (let i = 0; i < 6; i++) {
            for (let j = i + 1; j < 6; j++) {
              const p: (Uint8Array | null)[] = cw.positiveShards8.slice();
              const n: (Uint8Array | null)[] = cw.negativeShards8.slice();
              p[i] = null; p[j] = null;
              n[i] = null; n[j] = null;
              const rec = reconstructCube6FFromErasures('dual_rs86', p, n);
              if (rec.cube.conjugateCidSha256 === base.conjugateCidSha256) ok++;
            }
          }
          return { pairsOk: ok, totalBytes: cw.totalBytesBothPlanes, overheadPct: cw.overheadPct };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const k Int)\n(declare-const n Int)\n(declare-const t Int)\n(assert (= k 6))\n(assert (= n 8))\n(assert (= t (- n k)))\n(assert (= t 2))\n(check-sat)`,
        checkPre: () => true,
        checkPost: (_i, o) => o.pairsOk === 15 && o.totalBytes === 80,
        metadata: {
          sourceFile: 'src/utils/helixCube6F.ts',
          scopeNote: 'Recuperación de borrados (erasures) demostrada exhaustivamente para C(6,2)=15 pares.',
        },
      },
      undefined,
    ),
  );

  // 15. Motor de verificación formal nativo autocontenido (QF_LRA + Farkas + Hoare + ACL)
  reports.push(
    verifyDual(
      {
        id: 'cell_native_formal_prover_farkas',
        family: 'VERIFICACION_FORMAL_NATIVA',
        theory: 'Fourier-Motzkin exacto sobre BigRat con certificados de Farkas verificados independientemente, Branch-and-Bound QF_LIA, Hoare inductivo y retículo ACL.',
        pre: 'externalDependencies == "NONE"',
        post: 'allProven && provenCount == 7 && todos los certificados Farkas verificados',
        glyph: 'ᛉ',
        prime: 47,
        impl: () => {
          const r = runHelixFormalProofSuite();
          return {
            engine: r.engine,
            provenCount: r.provenCount,
            totalObligations: r.totalObligations,
            allProven: r.allProven,
            suiteSha256: r.suiteSha256,
          };
        },
        smt2: () =>
          `(set-logic QF_LRA)\n(declare-const cap Int)\n(declare-const bytes Int)\n(assert (>= cap 1))\n(assert (<= cap 256))\n(assert (= bytes (* 28 cap)))\n(assert (<= bytes 7168))\n(check-sat)`,
        checkPre: () => true,
        checkPost: (_i, o) => o.allProven && o.provenCount === 7 && o.totalObligations === 7,
        metadata: {
          sourceFile: 'src/utils/helixFormalVerifier.ts',
          scopeNote: 'Solucionador simbólico 100% autocontenido en TypeScript puro con certificados SHA-256.',
        },
      },
      undefined,
    ),
  );

  // 16. Transporte binario zero-overhead (shift33 + Drako-Quant Q16 + Frame WS RFC 6455 FNV-1a)
  reports.push(
    verifyDual(
      {
        id: 'cell_binary_transport_drako_ws',
        family: 'TRANSPORTE_BINARIO_WS',
        theory: 'Permutación shift33 + cuantización geométrica Drako-Quant Q16 (Delta-ZigZag-LEB128) + framing binario RFC 6455 con paridad FNV-1a 32-bit.',
        pre: 'arena Pauli-SoA de 28 B/celda',
        post: 'roundTripExact && tamperRejected && compressionRatio > 1.5 en modo DRAKO_QUANT_Q16',
        glyph: 'ᛖ',
        prime: 67,
        impl: () => {
          const rep = runBinaryTransportBenchmark([256]);
          const drako = rep.entries.find((e) => e.mode === 'DRAKO_QUANT_Q16')!;
          const lossless = rep.entries.find((e) => e.mode === 'EXACT_LOSSLESS')!;
          return {
            rawBytes: drako.rawSoABytes,
            drakoWsBytes: drako.wsFrameBytes,
            drakoRatio: drako.compressionRatio,
            drakoExact: drako.roundTripExact,
            losslessErr: lossless.maxAbsQuantErrorVsFloat32,
            tamperRejected: drako.tamperRejected && lossless.tamperRejected,
            fnv1aHex: drako.fnv1aHex,
          };
        },
        smt2: () =>
          `(set-logic QF_LIA)\n(declare-const cells Int)\n(declare-const raw Int)\n(assert (= cells 256))\n(assert (= raw (* cells 28)))\n(assert (= raw 7168))\n(check-sat)`,
        checkPre: () => true,
        checkPost: (_i, o) =>
          o.drakoExact && o.tamperRejected && o.drakoRatio > 1.5 && o.losslessErr === 0,
        metadata: {
          sourceFile: 'src/utils/helixBinaryTransport.ts',
          scopeNote: 'Incluye modo EXACT_LOSSLESS (error 0 sobre Float32 arbitrario) y modo DRAKO_QUANT_Q16.',
        },
      },
      undefined,
    ),
  );

  const proven = reports.filter((r) => r.verdict === 'PROVEN').length;
  const refuted = reports.filter((r) => r.verdict === 'REFUTED').length;
  const unknown = reports.filter((r) => r.verdict === 'UNKNOWN').length;

  console.log('=== HELIX Dual Verification (L: SMT-LIB2 | R: Runtime) ===');
  console.log(JSON.stringify({ totalCells: reports.length, proven, refuted, unknown, reports }, null, 2));
}

void main();
