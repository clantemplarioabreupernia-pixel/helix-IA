import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { PRIMITIVE_TOKENS } from '../src/data/runes';
import {
  encodeCube6FErasure8x6,
  encodePrimesToConjugateCube,
  reconstructCube6FFromErasures,
} from '../src/utils/helixCube6F';
import {
  emitDecimalParityC99,
  emitDecimalParityPython,
  runDecimalParityVector,
} from '../src/utils/helixDecimalExact';
import {
  executeHelixSecurityPqcAcl,
  verifyMlDsa65SignAndAcl,
  verifyMlKem768RoundTrip,
  verifyNistAes256GcmVector,
  verifyRfc8032Ed25519Vectors,
  verifySchnorrNizkVector,
} from '../src/utils/helixCryptoReal';
import {
  shift33Stream,
  unshift33Stream,
} from '../src/utils/helixShift33';
import { createSoABuffer } from '../src/utils/helixSignal';
import {
  auditP33PaletteCiede2000,
  verifyCiede2000ReferenceVector,
} from '../src/utils/primeColor';
import { verifyHelixScriptWithNativeSmt } from '../src/utils/helixNativeSmt';
import { runHelixFormalProofSuite } from '../src/utils/helixFormalVerifier';
import { runBinaryTransportBenchmark } from '../src/utils/helixBinaryTransport';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(4));
}

function detectGcc(): boolean {
  const res = spawnSync('gcc', ['--version'], { stdio: 'pipe' });
  return !res.error && res.status === 0;
}

function detectPython3(): { cmd: string; prefixArgs: string[] } | null {
  const candidates: Array<{ cmd: string; prefixArgs: string[] }> = [
    { cmd: 'python3', prefixArgs: [] },
    { cmd: 'python', prefixArgs: [] },
    { cmd: 'py', prefixArgs: ['-3'] },
  ];
  for (const c of candidates) {
    const res = spawnSync(c.cmd, [...c.prefixArgs, '--version'], { encoding: 'utf8', stdio: 'pipe' });
    if (res.error || res.status !== 0) continue;
    const ver = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
    if (/^Python\s+3\./m.test(ver)) {
      return c;
    }
  }
  return null;
}

function verifyDecimalExactCrossRuntime() {
  const tsVec = runDecimalParityVector();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helix-dec-'));
  const hasGcc = detectGcc();
  const pyCmd = detectPython3();
  let c99Ok: boolean | null = null;
  let pyOk: boolean | null = null;
  let c99Out = '';
  let pyOut = '';

  try {
    if (hasGcc) {
      const cPath = path.join(tmpDir, 'helix_dec.c');
      const binPath = path.join(tmpDir, 'helix_dec');
      fs.writeFileSync(cPath, emitDecimalParityC99(), 'utf8');
      execFileSync('gcc', ['-O2', '-std=c99', cPath, '-o', binPath], { stdio: 'pipe' });
      c99Out = execFileSync(binPath, [], { encoding: 'utf8' }).trim();
      c99Ok = c99Out.includes(`DEC_FNV1A=${tsVec.scaledDigestHex}`);
    } else {
      c99Out = 'SKIP: gcc not found in PATH';
    }

    if (pyCmd) {
      const pyPath = path.join(tmpDir, 'helix_dec.py');
      fs.writeFileSync(pyPath, emitDecimalParityPython(), 'utf8');
      pyOut = execFileSync(pyCmd.cmd, [...pyCmd.prefixArgs, pyPath], { encoding: 'utf8' }).trim();
      pyOk = pyOut.includes(`DEC_FNV1A=${tsVec.scaledDigestHex}`);
    } else {
      pyOut = 'SKIP: Python 3 not available (or Windows Store stub rejected)';
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  return { tsVec, c99Ok, pyOk, c99Out, pyOut };
}

function runI4Gcd1000Audit() {
  const rng = mulberry32(20261218);
  const N = 1000;
  let tp = 0; // inválido detectado como inválido
  let tn = 0; // válido aceptado como válido
  let fp = 0; // válido rechazado erróneamente
  let fn = 0; // inválido aceptado erróneamente

  let regexOnlyBlocked = 0;
  let actualInvalidCount = 0;

  for (let i = 0; i < N; i++) {
    const isFaulty = i % 2 === 1;
    let script = '';
    if (!isFaulty) {
      const cap = 16 + Math.floor(rng() * 128);
      const loops = 1 + Math.floor(rng() * 8);
      const div = 1 + Math.floor(rng() * 12);
      const f = 1 + (i % 32);
      script = `ᛇᚢ\nSOA_INIT ${cap}\nSET x 100\nDIV x ${div}\nLOOP ${loops}\nADD x 1\nEND\nCUBE_HEX c_${i} ${f} ${f} ${f} ${f} ${f} ${f} 0 0 0 1\nᚳᛏ`;
    } else {
      actualInvalidCount++;
      const faultKind = Math.floor(i / 2) % 4;
      if (faultKind === 0) {
        script = `ᛇᚢ\nSET x 42\nDIV x 0\nᚳᛏ`;
      } else if (faultKind === 1) {
        script = `ᛇᚢ\nSOA_INIT ${300 + Math.floor(rng() * 2000)}\nᚳᛏ`;
      } else if (faultKind === 2) {
        script = `ᛇᚢ\nCUBE_HEX bad_${i} 1 2 3 4 5 ${34 + Math.floor(rng() * 100)} 0 0 0 1\nᚳᛏ`;
      } else {
        script = `ᛇᚢ\nLOOP ${129 + Math.floor(rng() * 300)}\nADD x 1\nEND\nᚳᛏ`;
      }
      // Línea base ingenua: solo detecta texto literal "DIV x 0"
      if (script.includes('DIV x 0')) regexOnlyBlocked++;
    }

    const res = verifyHelixScriptWithNativeSmt(script, `I4_${i}`);
    const accepted = res.status === 'SAT';
    if (!isFaulty && accepted) tn++;
    else if (!isFaulty && !accepted) fp++;
    else if (isFaulty && !accepted) tp++;
    else fn++;
  }

  return {
    totalCases: N,
    validCases: tn + fp,
    invalidCases: actualInvalidCount,
    helixSmt: {
      tp,
      tn,
      fp,
      fn,
      accuracyPct: Number((((tp + tn) / N) * 100).toFixed(2)),
      validAcceptancePct: Number(((tn / (tn + fp)) * 100).toFixed(2)),
      faultDetectionPct: Number(((tp / actualInvalidCount) * 100).toFixed(2)),
    },
    baselineNaiveRegexLiteralDiv0: {
      faultsBlocked: regexOnlyBlocked,
      faultDetectionPct: Number(((regexOnlyBlocked / actualInvalidCount) * 100).toFixed(2)),
    },
    externalBaselineNote:
      'CBMC, Frama-C y Outlines no están instalados en este contenedor; se usa línea base interna de expresión regular literal.',
  };
}

function runI5ScalingBenchmark() {
  const scales = [64, 4096, 65536, 262144, 1_000_000];
  const results = [];

  for (const cap of scales) {
    const trials = cap <= 65536 ? 25 : 10;
    const rssBefore = process.memoryUsage().rss;
    const buf = createSoABuffer(cap);
    const rssAfterAlloc = process.memoryUsage().rss;
    const timesMs: number[] = [];

    for (let t = 0; t < trials; t++) {
      const t0 = performance.now();
      let acc = 0;
      for (let i = 0; i < cap; i++) {
        const x = buf.x[i] + 0.01;
        buf.x[i] = x;
        acc += x;
      }
      if (acc === -1) console.log(acc); // evita eliminación de código muerto
      timesMs.push(performance.now() - t0);
    }

    timesMs.sort((a, b) => a - b);
    const totalMs = timesMs.reduce((a, b) => a + b, 0);
    results.push({
      cells: cap,
      soaBufferBytes: buf.backingBuffer.byteLength,
      soaBufferMB: Number((buf.backingBuffer.byteLength / (1024 * 1024)).toFixed(3)),
      rssDeltaMB: Number(((rssAfterAlloc - rssBefore) / (1024 * 1024)).toFixed(3)),
      trials,
      p50Ms: percentile(timesMs, 50),
      p95Ms: percentile(timesMs, 95),
      p99Ms: percentile(timesMs, 99),
      totalMs: Number(totalMs.toFixed(3)),
    });
  }

  return {
    hardware: `${os.arch()} ${os.cpus().length} vCPU (${os.cpus()[0]?.model ?? 'unknown'}) | ${Number((os.totalmem() / (1024 ** 3)).toFixed(2))} GiB RAM | ${os.platform()} ${os.release()}`,
    perfAvailable: false,
    perfNote: 'perf no está disponible en este contenedor Linux gVisor; solo se reportan RSS y tiempos de pared.',
    results,
  };
}

function runI10Shift33VsGzipBenchmark() {
  const N_BLOCKS = 33;
  const totalSymbols = N_BLOCKS * 33; // 1.089 símbolos

  // Dataset A: secuencia altamente estructurada / cíclica con rachas (donde shift33 gana)
  const structured: number[] = [];
  for (let b = 0; b < N_BLOCKS; b++) {
    const base = b % 33;
    for (let i = 0; i < 33; i++) {
      structured.push((base + (i < 22 ? 0 : i - 21)) % 33);
    }
  }

  // Dataset B: secuencia pseudo-aleatoria uniforme en Z_33 (prueba honesta límite de Shannon)
  const rng = mulberry32(3333);
  const randomSeq: number[] = [];
  for (let i = 0; i < totalSymbols; i++) {
    randomSeq.push(Math.floor(rng() * 33));
  }

  const bench = (label: string, seq: number[]) => {
    const t0 = performance.now();
    const enc = shift33Stream(seq);
    const encMs = performance.now() - t0;

    const t1 = performance.now();
    const dec = unshift33Stream(enc.serializedBytes);
    const decMs = performance.now() - t1;
    const roundTripExact =
      dec.length === seq.length && dec.every((v, i) => v === seq[i]);

    const rawU8 = new Uint8Array(seq);
    const tg0 = performance.now();
    const gz = zlib.gzipSync(rawU8, { level: 9 });
    const gzMs = performance.now() - tg0;

    return {
      label,
      symbols: seq.length,
      rawBytes: rawU8.length,
      shift33Bytes: enc.compressedBytes,
      shift33Ratio: enc.compressionRatio,
      shift33EncodeMs: Number(encMs.toFixed(4)),
      shift33DecodeMs: Number(decMs.toFixed(4)),
      roundTripExact,
      gzipLevel9Bytes: gz.length,
      gzipRatio: Number((rawU8.length / gz.length).toFixed(4)),
      gzipEncodeMs: Number(gzMs.toFixed(4)),
      winner: enc.compressedBytes < gz.length ? 'shift33' : enc.compressedBytes === gz.length ? 'empate' : 'gzip',
    };
  };

  return {
    availableExternalTools: 'gzip (node:zlib). lz4 y zstd NO están instalados en este contenedor.',
    structured: bench('estructurada_33x33', structured),
    randomUniform: bench('aleatoria_uniforme_33x33', randomSeq),
  };
}

function runI8ErasureExhaustiveTest() {
  const cube = encodePrimesToConjugateCube('erasure_audit', [2, 3, 5, 7, 11, 13, 37, 89, 137], 1);
  const t0 = performance.now();
  const cw = encodeCube6FErasure8x6(cube);
  const encodeMs = performance.now() - t0;

  let pairsTested = 0;
  let pairsExact = 0;
  const t1 = performance.now();
  for (let i = 0; i < 6; i++) {
    for (let j = i + 1; j < 6; j++) {
      pairsTested++;
      const posDamaged: (Uint8Array | null)[] = cw.positiveShards8.slice();
      const negDamaged: (Uint8Array | null)[] = cw.negativeShards8.slice();
      posDamaged[i] = null;
      posDamaged[j] = null;
      negDamaged[i] = null;
      negDamaged[j] = null;
      const rec = reconstructCube6FFromErasures('erasure_audit', posDamaged, negDamaged);
      if (rec.cube.conjugateCidSha256 === cube.conjugateCidSha256) {
        pairsExact++;
      }
    }
  }
  const decode15PairsMs = performance.now() - t1;

  return {
    pairsTested,
    pairsExact,
    all15PairsRecovered: pairsExact === 15,
    overheadPct: cw.overheadPct,
    dataBytesPerPlane: cw.dataBytesPerPlane,
    parityBytesPerPlane: cw.parityBytesPerPlane,
    totalBytesBothPlanes: cw.totalBytesBothPlanes,
    encodeMs: Number(encodeMs.toFixed(4)),
    decode15PairsMs: Number(decode15PairsMs.toFixed(4)),
  };
}

async function main() {
  const decimalParity = verifyDecimalExactCrossRuntime();
  const i4 = runI4Gcd1000Audit();
  const i5 = runI5ScalingBenchmark();
  const i8 = runI8ErasureExhaustiveTest();
  const i10 = runI10Shift33VsGzipBenchmark();
  const i11 = {
    ed25519Rfc8032: verifyRfc8032Ed25519Vectors(),
    aes256GcmNist: await verifyNistAes256GcmVector(),
    mlKem768: verifyMlKem768RoundTrip(),
    mlDsa65: verifyMlDsa65SignAndAcl('HELIX_P33_ACL_VERIFY'),
    schnorrNizk: verifySchnorrNizkVector(),
    securityAclFacade: executeHelixSecurityPqcAcl('08_security_pqc_acl'),
  };
  const i12 = {
    referenceVector: verifyCiede2000ReferenceVector(),
    palette528Pairs: auditP33PaletteCiede2000(
      PRIMITIVE_TOKENS.map((t) => ({ prime: t.prime, hex: t.colorHex, rgb: t.rgb })),
    ),
  };

  const formalProver = runHelixFormalProofSuite();
  const binaryTransport = runBinaryTransportBenchmark([64, 256, 1024, 4096]);

  console.log('=== HELIX Extended Scientific Verification (FormalProver, BinaryTransport, I4, I5, I8, I10, I11, I12, DecimalExact) ===');
  console.log(JSON.stringify({ decimalParity, formalProver, binaryTransport, i4, i5, i8, i10, i11, i12 }, null, 2));
}

main();
