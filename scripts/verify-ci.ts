import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { INITIAL_COMPOUND_VOCABULARY } from '../src/data/vocabulary';
import {
  stepDeterministicQ16System,
  stepUnifiedOmegaQ16,
} from '../src/utils/helixFixedPoint';
import { runExhaustive23LawUnification } from '../src/utils/helixGrandUnification';
import { buildP33IsomorphismMatrix } from '../src/utils/helixSystemReport';
import { HelixUniversalCompilerV2 } from '../src/utils/helixKernelV2';
import { buildHelixSiliconGoProject } from '../src/utils/helixGoDistribution';
import {
  runScientificAblationStudy,
  runScientificComparativeBaselines,
} from '../src/utils/helixIndustrialAudit';
import { exportScriptToSmtLib2 } from '../src/utils/helixSmtLib';
import { runHelixTestSuite } from '../src/utils/helixTests';
import { DEFAULT_HELIX_PHYSICS_PROGRAM } from '../src/utils/helixVm';

function parseArg(flag: string): string | null {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && process.argv[idx + 1]) {
    return process.argv[idx + 1];
  }
  return null;
}

function checkJsonNoBom(relPath: string): void {
  const abs = path.resolve(process.cwd(), relPath);
  const raw = fs.readFileSync(abs);
  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    throw new Error(`UTF-8 BOM detected in ${relPath}`);
  }
  JSON.parse(raw.toString('utf8'));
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

function exportGoAndSmt2(exportDir: string): void {
  const absExport = path.resolve(process.cwd(), exportDir);
  const files = buildHelixSiliconGoProject(DEFAULT_HELIX_PHYSICS_PROGRAM);
  for (const f of files) {
    const target = path.join(absExport, f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.content, 'utf8');
  }
  const smt2 = exportScriptToSmtLib2(DEFAULT_HELIX_PHYSICS_PROGRAM, 'CI_FORMAL_CHECK');
  fs.writeFileSync(path.join(absExport, 'formal_check.smt2'), smt2, 'utf8');
  console.log(`[GO + SMT2 EXPORT] Wrote ${files.length} Go files + formal_check.smt2 to ${absExport}`);
}

function main(): void {
  console.log('=== HELIX Reproducible CI Verification ===');

  const exportOnlyDir = parseArg('--export-go-only');
  if (exportOnlyDir) {
    exportGoAndSmt2(exportOnlyDir);
    return;
  }

  // 1. Validate JSON catalog cleanliness (no UTF-8 BOM)
  checkJsonNoBom('package.json');
  checkJsonNoBom('metadata.json');
  checkJsonNoBom('src/data/helix_dna_catalog.json');
  checkJsonNoBom('public/helix_dna_catalog.json');
  console.log('[OK] JSON artifacts parsed cleanly without UTF-8 BOM.');

  // 2. Run full verification suite (55 tests)
  const tests = runHelixTestSuite();
  const failed = tests.filter((t) => !t.passed);
  for (const t of tests) {
    if (!t.passed) {
      console.error(`[FAIL] ${t.id}: ${t.name} -> ${t.detail}`);
    }
  }
  console.log(`[TESTS] ${tests.length - failed.length}/${tests.length} passed.`);
  if (failed.length > 0) {
    process.exit(1);
  }

  // 3. Print Q16.16 + Ω_1 Unified cross-runtime reference vectors & verify live C99/Python3 execution
  const q16Ref = stepDeterministicQ16System(256);
  const omegaRef = stepUnifiedOmegaQ16(128);
  const grandUni = runExhaustive23LawUnification();
  const { audit: p33Audit } = buildP33IsomorphismMatrix(grandUni);
  console.log('[Q16_PARITY]', JSON.stringify(q16Ref));
  console.log('[OMEGA_UNIFY_PARITY]', JSON.stringify(omegaRef));
  console.log(
    '[GRAND_UNIFICATION_23_TO_1]',
    JSON.stringify({
      lawsCount: grandUni.lawsCount,
      pairwise: grandUni.pairwiseCombinationsCount,
      hierarchical: grandUni.hierarchicalRecombinationsCount,
      totalFusions: grandUni.totalFusionsExecuted,
      remainingPairs: grandUni.remainingUnmergedPairs,
      singleColorHex: grandUni.singleColor.colorHex,
      singleColorRgb: grandUni.singleColor.rgb,
      wavelengthNm: grandUni.singleColor.effectiveWavelengthNm,
      singleFreqHz: grandUni.singleFrequencyHz,
      singleNote: grandUni.singleNoteName,
      singleReaction: grandUni.singleReaction.name,
      detF: grandUni.singleReaction.jacobianDetF,
      commutatorResidueMean: grandUni.singleReaction.commutatorResidueMean,
      lagrangianExactFraction: grandUni.singleLaw.lagrangianExactFraction,
      lagrangianExactDecimal: grandUni.singleLaw.lagrangianExactDecimal,
      denominatorInP33: grandUni.singleLaw.lagrangianDenominatorInP33,
      kaluzaPhaseRad: grandUni.singleLaw.kaluzaCompactPhaseRad,
      strongestPair: grandUni.strongestPairInteraction,
      findings: grandUni.findings,
    }),
  );
  console.log('[METHODS_6_TO_10]', JSON.stringify(grandUni.tenMethodsSummary));
  console.log('[P33_BIJECTION_COUNTS]', JSON.stringify(p33Audit));

  const compilerV2 = new HelixUniversalCompilerV2();
  const samplePrimes = [2, 3, 5, 37, 137];
  const expectedLine = `Q16_POS=${q16Ref.finalPosQ16} Q16_VEL=${q16Ref.finalVelQ16} FNV1A=${q16Ref.fnv1aDigestHex}`;
  const expectedOmegaLine = `OMEGA_Q16=(${omegaRef.finalXQ16},${omegaRef.finalYQ16},${omegaRef.finalZQ16}) OMEGA_FNV1A=${omegaRef.fnv1aDigestHex}`;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helix-parity-'));
  const hasGcc = detectGcc();
  const pyCmd = detectPython3();
  let c99ParityOk: boolean | null = null;
  let pyParityOk: boolean | null = null;

  try {
    if (hasGcc) {
      const c99Src = compilerV2.transpile(samplePrimes, { target: 'c99' });
      const cPath = path.join(tmpDir, 'helix_q16.c');
      const binPath = path.join(tmpDir, 'helix_q16');
      fs.writeFileSync(cPath, c99Src, 'utf8');
      execFileSync('gcc', ['-O2', '-std=c99', cPath, '-o', binPath], { stdio: 'pipe' });
      const cOut = execFileSync(binPath, [], { encoding: 'utf8' }).trim();
      c99ParityOk = cOut.includes(expectedLine) && cOut.includes(expectedOmegaLine);
      if (!c99ParityOk) {
        console.error(`[FAIL] C99 Q16/OMEGA parity mismatch: "${cOut}" (expected "${expectedLine}" and "${expectedOmegaLine}")`);
        process.exit(1);
      }
    } else {
      console.log('[SKIP] gcc not found in PATH — skipping live C99 parity check.');
    }

    if (pyCmd) {
      const pySrc = compilerV2.transpile(samplePrimes, { target: 'python' });
      const pyPath = path.join(tmpDir, 'helix_q16.py');
      fs.writeFileSync(pyPath, pySrc, 'utf8');
      const pyOut = execFileSync(pyCmd.cmd, [...pyCmd.prefixArgs, pyPath], { encoding: 'utf8' }).trim();
      const expectedPy = `(${q16Ref.finalPosQ16}, ${q16Ref.finalVelQ16}, '${q16Ref.fnv1aDigestHex}') (${omegaRef.finalXQ16}, ${omegaRef.finalYQ16}, ${omegaRef.finalZQ16}, '${omegaRef.fnv1aDigestHex}')`;
      pyParityOk = pyOut === expectedPy;
      if (!pyParityOk) {
        console.error(`[FAIL] Python3 Q16/OMEGA parity mismatch: "${pyOut}" !== "${expectedPy}"`);
        process.exit(1);
      }
    } else {
      console.log('[SKIP] Python 3 not available (or Windows Store stub rejected) — skipping live Python parity check.');
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  console.log('[CROSS_RUNTIME_EXEC]', JSON.stringify({ c99GccVerified: c99ParityOk, python3Verified: pyParityOk, pythonCmd: pyCmd ? [pyCmd.cmd, ...pyCmd.prefixArgs].join(' ') : null, expectedDigest: q16Ref.fnv1aDigestHex, expectedOmegaDigest: omegaRef.fnv1aDigestHex }));

  const baselines = runScientificComparativeBaselines(INITIAL_COMPOUND_VOCABULARY);
  console.log('[BASELINES]', JSON.stringify(baselines));

  const ablation = runScientificAblationStudy(30, INITIAL_COMPOUND_VOCABULARY);
  console.log('[ABLATION_30]', JSON.stringify(ablation));

  // 4. Optional Go 1.22+ & SMT-LIBv2 export for native `go test -benchmem` and `z3`
  const exportDir = parseArg('--export-go');
  if (exportDir) {
    exportGoAndSmt2(exportDir);
  }
}

main();
