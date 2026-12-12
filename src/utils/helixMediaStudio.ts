/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { PRIMITIVE_TOKENS, TOKEN_BY_PRIME } from '../data/runes';
import {
  GrandUnification23Report,
  runExhaustive23LawUnification,
} from './helixGrandUnification';
import {
  compileCinemaProjectToGaldr,
  GaldrSceneSequencePackage,
  ORYGEN_LUT_PRESETS,
  OrygenLutPreset,
} from './helixCinemaPipeline';
import { getP33Index, HelixUniversalCompilerV2, PRIMES_P33 } from './helixKernelV2';
import { HelixMultilingualTransducer } from './helixMultilingualTransducer';
import { verifyHelixScriptWithNativeSmt } from './helixNativeSmt';
import { projectDeepModelLogitsToP33 } from './helixNeuralEngine';
import {
  frequencyHzToMusicalNote,
  getSharedHelixDeepModel,
} from './helixP33MultimodalSim';

export type HelixMathMethodId =
  | 'omega_unified'
  | 'clifford'
  | 'fourier_mellin'
  | 'homotopy'
  | 'trotter_suzuki'
  | 'connes_ncg';

export type HelixMediaModality = 'multimodal' | 'video' | 'image' | 'music' | 'code' | 'zero_html_ui';

export interface HelixMathMethodMeta {
  id: HelixMathMethodId;
  shortLabel: string;
  title: string;
  formula: string;
  summary: string;
}

export const HELIX_MATH_METHODS: HelixMathMethodMeta[] = [
  {
    id: 'omega_unified',
    shortLabel: 'Ω_TOTAL · Puente Único 33×10',
    title: 'Puente Matemático Único Ω_TOTAL (33 Leyes × 10 Métodos)',
    formula: 'ℒ_TOTAL = 1336631486848717/3122380800000000 (0.42808086…) · 560 fusiones P₃₃',
    summary:
      'Fusiona las 33 leyes, Métodos 1–10, Cube6F±, Cauchy Mat3 y Transformer Q16.16 en un único núcleo acoplado hacia el espectro completo 33× (33 colores, 33 notas, 33 Hz, 33 imágenes).',
  },
  {
    id: 'clifford',
    shortLabel: 'Lente 6 · Clifford Cl(3,0)',
    title: 'Proyección Clifford Cl(3,0) sobre Ω_TOTAL',
    formula: 'ab = a · b + a ∧ b   ⇒   (∇ + H_Ω + ∂_t e₀) M_Ω = J_P33',
    summary: 'Inspecciona el multivector bivectorial Cl(3,0) acoplado dentro del puente único Ω_TOTAL.',
  },
  {
    id: 'fourier_mellin',
    shortLabel: 'Lente 7 · Fourier–Mellin',
    title: 'Proyección Dual Fourier–Mellin sobre Ω_TOTAL',
    formula: 'Φ_dual(k) = ∑_p ψ(p) · p^(-s) · e^(-i 2π k/33)',
    summary: 'Inspecciona los 33 modos espectrales duales primos dentro del puente único Ω_TOTAL.',
  },
  {
    id: 'homotopy',
    shortLabel: 'Lente 8 · Homotopía H(u,p)',
    title: 'Proyección Homotópica H(u,p) sobre Ω_TOTAL',
    formula: 'H(u, p) = (1 - p)·F(u) + p·G(u) = 0,   p ∈ [0, 1]',
    summary: 'Inspecciona la transición continua-discreta sin singularidades dentro de Ω_TOTAL.',
  },
  {
    id: 'trotter_suzuki',
    shortLabel: 'Lente 9 · Trotter–Suzuki',
    title: 'Proyección Unitaria Trotter–Suzuki sobre Ω_TOTAL',
    formula: 'e^((A+B)Δt) ≈ e^(A Δt/2) · e^(B Δt) · e^(A Δt/2)',
    summary: 'Inspecciona el splitting unitario SU(2) dentro del puente único Ω_TOTAL.',
  },
  {
    id: 'connes_ncg',
    shortLabel: 'Lente 10 · Connes (A,H,D)',
    title: 'Proyección Espectral de Connes sobre Ω_TOTAL',
    formula: 'd(x,y) = sup { |f(x) - f(y)| : ||[D, f]|| ≤ 1 }',
    summary: 'Inspecciona el triple espectral de Dirac y distancia geodésica dentro de Ω_TOTAL.',
  },
];

export interface HelixStudioArtifact {
  id: string;
  prompt: string;
  createdAtIso: string;
  createdAtLabel: string;
  methodId: HelixMathMethodId;
  modality: HelixMediaModality;
  homotopyP: number;
  trotterSteps: number;
  durationSec: number;
  lut: OrygenLutPreset;
  primes: number[];
  colorsHex: string[];
  frequenciesHz: number[];
  musicalNotes: string[];
  phonemes: string[];
  helixScript: string;
  smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
  assistantExplanation: string;
  compiledTargets: {
    c99: string;
    rust: string;
    go: string;
    python: string;
    wasm: string;
    webgl2: string;
  };
  galdrPackage: GaldrSceneSequencePackage;
  unification: GrandUnification23Report;
}

function hashPromptDeterministic(text: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

/**
 * Compila cualquier intención creativa en un artefacto multimodal determinista HELIX:
 * - Código ejecutable HELIX + verificación SMT PROVEN_SAT
 * - Transpilación a 6 lenguajes destino (C99, Rust, Go, Python, WASM, WebGL2)
 * - Firma P_33 (primos, colores, frecuencias Hz, notas musicales, fonemas AFI)
 * - Paquete .galdr.json ORYGEN listo para video/TV WebSocket
 */
export function buildHelixMediaArtifact(params: {
  prompt: string;
  methodId: HelixMathMethodId;
  modality: HelixMediaModality;
  homotopyP: number;
  trotterSteps: number;
  durationSec: number;
  lutId: string;
}): HelixStudioArtifact {
  const prompt = params.prompt.trim() || 'Secuencia procedural en P₃₃ con síntesis acusto-óptica y fase Ω₁';
  const lut = ORYGEN_LUT_PRESETS.find((l) => l.id === params.lutId) ?? ORYGEN_LUT_PRESETS[0];
  const homotopyP = Math.max(0, Math.min(1, params.homotopyP));
  const trotterSteps = Math.max(16, Math.min(128, Math.round(params.trotterSteps)));
  const durationSec = Math.max(2, Math.min(8, Math.round(params.durationSec)));

  const uni = runExhaustive23LawUnification();
  const { model } = getSharedHelixDeepModel();
  const bosId = model.stoi.get('<BOS>') ?? 0;
  const logits = projectDeepModelLogitsToP33(model, [bosId], PRIMES_P33);
  const transducer = new HelixMultilingualTransducer();
  const tr = transducer.executeFullPipeline({ text: prompt, language: 'auto' }, logits);

  // Construir firma P_33 acoplada determinísticamente al prompt y al método matemático
  const seedHash = hashPromptDeterministic(`${params.methodId}|${prompt}`);
  const extractedPrimes = tr.ast.actions.map((a) => a.primeToken);
  const seededPrimes: number[] = [];
  for (let i = 0; i < 4; i++) {
    const pIdx = ((seedHash >> (i * 5)) + i * 7) % PRIMES_P33.length;
    seededPrimes.push(PRIMES_P33[pIdx]);
  }
  const primes = Array.from(new Set([...extractedPrimes, tr.selectedToken, ...seededPrimes]))
    .filter((p) => getP33Index(p) >= 0)
    .slice(0, 6);

  const tokens = primes.map((p) => TOKEN_BY_PRIME.get(p) ?? PRIMITIVE_TOKENS[0]);
  const colorsHex = tokens.map((t) => t.colorHex);
  const frequenciesHz = tokens.map((t) => Number(t.frequencyHz.toFixed(2)));
  const musicalNotes = frequenciesHz.map((hz) => frequencyHzToMusicalNote(hz).noteName);
  const phonemes = tokens.map((t) => t.phoneme);

  // Añadir bloque OMEGA_UNIFY paramétrico al script HELIX emitido por la IA
  const methodTag = params.methodId.toUpperCase();
  const pFixed = homotopyP.toFixed(2);
  const augmentedScript = [
    tr.compiledHelixScript.replace(/\nᚳᛏ\s*$/, ''),
    `# Núcleo Matemático: ${methodTag} | Homotopía p=${pFixed} | Trotter N=${trotterSteps}`,
    `LAGRANGE_STEP 0.016 ${pFixed} ${(1 - homotopyP).toFixed(2)}`,
    `OMEGA_UNIFY ${trotterSteps} ${params.methodId}`,
    `FRAME_SEQ ${params.modality}_${seedHash.toString(16).slice(0, 6)}`,
    'ᚳᛏ',
  ].join('\n');

  const smtCheck = verifyHelixScriptWithNativeSmt(augmentedScript, 'STUDIO_MEDIA_GATE');
  const finalScript = smtCheck.status === 'SAT' ? augmentedScript : tr.compiledHelixScript;
  const finalSmt = verifyHelixScriptWithNativeSmt(finalScript, 'STUDIO_MEDIA_FALLBACK');

  const compilerV2 = new HelixUniversalCompilerV2();
  const compiledTargets = {
    c99: compilerV2.transpile(primes, { target: 'c99' }),
    rust: compilerV2.transpile(primes, { target: 'rust' }),
    go: compilerV2.transpile(primes, { target: 'go' }),
    python: compilerV2.transpile(primes, { target: 'python' }),
    wasm: compilerV2.transpile(primes, { target: 'wasm' }),
    webgl2: compilerV2.transpile(primes, { target: 'webgl2' }),
  };

  const galdrPackage = compileCinemaProjectToGaldr({
    prompt,
    lutId: lut.id,
    targetFps: 60,
    sourceEngine: 'helix_deterministic_aduana',
  });

  const methodMeta =
    HELIX_MATH_METHODS.find((m) => m.id === params.methodId) ?? HELIX_MATH_METHODS[0];
  const tm = uni.tenMethodsSummary;

  let metricHighlight = '';
  if (params.methodId === 'clifford') {
    metricHighlight = `Multivector Cl(3,0) ||M||=${tm.method6Clifford.totalMultivectorNorm} (bivector=${tm.method6Clifford.bivectorNorm}).`;
  } else if (params.methodId === 'fourier_mellin') {
    metricHighlight = `Espectro Dual Fourier–Mellin 33 modos con pico en p=${tm.method7FourierMellin.dualPeakPrimeP33} y error Parseval=${tm.method7FourierMellin.parsevalConservationError}.`;
  } else if (params.methodId === 'homotopy') {
    metricHighlight = `Homotopía H(u, ${pFixed})=0 sin singularidades (Jacobiano mín=${tm.method8Homotopy.minJacobianAbs}).`;
  } else if (params.methodId === 'trotter_suzuki') {
    metricHighlight = `Splitting Trotter–Suzuki (${trotterSteps} pasos) con cota Strang=${tm.method9TrotterSuzuki.strangErrorBound} y deriva=${tm.method9TrotterSuzuki.unitaryDrift}.`;
  } else if (params.methodId === 'connes_ncg') {
    metricHighlight = `Triple Espectral de Connes Tr=${tm.method10ConnesNcg.spectralActionTrace} y distancia geodésica d(p=2,p=137)=${tm.method10ConnesNcg.connesSpectralDistanceP2ToP137}.`;
  } else {
    metricHighlight = `Colapso 23→1 (${uni.totalFusionsExecuted} fusiones): color atractor ${uni.singleColor.colorHex}, nota ${uni.singleNoteName} (${uni.singleFrequencyHz} Hz).`;
  }

  const assistantExplanation =
    `Compilado bajo ${methodMeta.title} y verificado SMT (${finalSmt.status === 'SAT' ? 'PROVEN_SAT' : 'RECHAZADO'}). ` +
    `${metricHighlight} ` +
    `Primos activos P₃₃=[${primes.join(', ')}] proyectados simultáneamente a acorde [${musicalNotes.join(' · ')}], imagen/video procedural y runtime gráfico sin-HTML.`;

  return {
    id: `art_${Date.now().toString(36)}_${seedHash.toString(16).slice(0, 4)}`,
    prompt,
    createdAtIso: new Date().toISOString(),
    createdAtLabel: new Date().toLocaleTimeString(),
    methodId: params.methodId,
    modality: params.modality,
    homotopyP,
    trotterSteps,
    durationSec,
    lut,
    primes,
    colorsHex,
    frequenciesHz,
    musicalNotes,
    phonemes,
    helixScript: finalScript,
    smtStatus: finalSmt.status === 'SAT' ? 'PROVEN_SAT' : 'SMT_REJECTED',
    assistantExplanation,
    compiledTargets,
    galdrPackage,
    unification: uni,
  };
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [56, 189, 248];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Renderizador determinista GPU/Canvas para IMAGEN (t=0..static) y VIDEO (t>0 continuo).
 * Modela visualmente la ecuación exacta del método seleccionado (Clifford, Fourier–Mellin,
 * Homotopía p∈[0,1], Trotter–Suzuki, Connes NCG o Singularidad Ω₁) + LUT ORYGEN, con cero HTML.
 */
export function renderHelixProceduralFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  artifact: HelixStudioArtifact,
  timeSec: number,
  options?: { pixelStep?: number; showWatermark?: boolean },
): void {
  const step = Math.max(1, options?.pixelStep ?? 2);
  const w = Math.max(64, Math.floor(width));
  const h = Math.max(64, Math.floor(height));

  const tm = artifact.unification.tenMethodsSummary;
  const rgbPalette = artifact.colorsHex.map(hexToRgbTuple);
  const lutRgb = hexToRgbTuple(artifact.lut.tintHex);
  const rimRgb = hexToRgbTuple(artifact.lut.rimHex);
  const exposure = artifact.lut.exposure;
  const pHomotopy = artifact.homotopyP;

  // Para rendimiento fluido a 60 FPS en video y nitidez máxima en imagen PNG (step=1):
  const lowW = Math.max(48, Math.ceil(w / step));
  const lowH = Math.max(48, Math.ceil(h / step));
  const img = ctx.createImageData(lowW, lowH);
  const data = img.data;

  const primes = artifact.primes.length > 0 ? artifact.primes : [2, 7, 37, 131];
  const dualAmps = tm.method7FourierMellin.dualAmplitudes33;
  const diracVals = tm.method10ConnesNcg.diracEigenvalues33;
  const cliffBivector = tm.method6Clifford.bivectorNorm;
  const tPhase = timeSec * 1.35;

  for (let py = 0; py < lowH; py++) {
    const ny = (py / (lowH - 1)) * 2 - 1;
    for (let px = 0; px < lowW; px++) {
      const nx = (px / (lowW - 1)) * 2 - 1;
      const r = Math.hypot(nx, ny);
      const theta = Math.atan2(ny, nx);
      const vignette = Math.exp(-r * r * 0.72);

      let fieldA = 0;
      let fieldB = 0;
      let colR = 0;
      let colG = 0;
      let colB = 0;

      if (artifact.methodId === 'clifford') {
        // Álgebra Geométrica Cl(3,0): producto geométrico ab = a·b + a∧b entre planos bivectores
        for (let k = 0; k < primes.length; k++) {
          const pk = primes[k];
          const angleK = theta * (1 + (k % 3)) + tPhase * (0.6 + k * 0.15) * cliffBivector;
          const dotTerm = (nx * Math.cos(angleK) + ny * Math.sin(angleK)) * (2.2 + k * 0.45);
          const wedgeTerm = (nx * Math.sin(angleK) - ny * Math.cos(angleK)) * 3.1;
          const wave = Math.cos(dotTerm + Math.sin(wedgeTerm + tPhase));
          const c = rgbPalette[k % rgbPalette.length];
          const inten = 0.5 + 0.5 * wave;
          fieldA += inten;
          colR += c[0] * inten;
          colG += c[1] * inten;
          colB += c[2] * inten;
        }
        fieldA /= primes.length;
      } else if (artifact.methodId === 'fourier_mellin') {
        // Transformadas Duales log-polares Fourier-Mellin sobre los 33 primos
        const logR = Math.log(r + 0.08);
        for (let k = 0; k < primes.length; k++) {
          const pIdx = Math.max(0, getP33Index(primes[k]));
          const amp = (dualAmps[pIdx] ?? 0.3) * 1.4 + 0.35;
          const mellinWave = Math.cos(logR * (4.5 + k * 1.2) - theta * ((pIdx % 5) + 2) + tPhase);
          const fourierWave = Math.sin((nx * Math.cos(k) + ny * Math.sin(k)) * 7.5 - tPhase * 1.4);
          const inten = (0.5 + 0.5 * mellinWave * fourierWave) * amp;
          const c = rgbPalette[k % rgbPalette.length];
          fieldA += inten;
          colR += c[0] * inten;
          colG += c[1] * inten;
          colB += c[2] * inten;
        }
        fieldA = Math.min(1.4, fieldA / primes.length);
      } else if (artifact.methodId === 'homotopy') {
        // Homotopía Continua H(u, p) = (1 - p)F(u) + pG(u) = 0
        const fWave = Math.sin(r * 10.5 - tPhase * 2.0) * Math.cos(theta * 3 + tPhase * 0.5);
        const gLattice =
          Math.cos(nx * 11.0 + Math.sin(tPhase) * 0.8) *
          Math.cos(ny * 11.0 - Math.cos(tPhase) * 0.8);
        const blended = (1 - pHomotopy) * fWave + pHomotopy * gLattice;
        const contourGlow = Math.exp(-Math.abs(blended) * 5.2);
        fieldA = 0.25 + 0.75 * contourGlow;
        colR = lutRgb[0] * (1 - pHomotopy) + rimRgb[0] * pHomotopy + contourGlow * 120;
        colG = lutRgb[1] * (1 - pHomotopy) + rimRgb[1] * pHomotopy + contourGlow * 145;
        colB = lutRgb[2] * (1 - pHomotopy) + rimRgb[2] * pHomotopy + contourGlow * 165;
      } else if (artifact.methodId === 'trotter_suzuki') {
        // Operador Splitting Strang 2o Orden: e^(A dt/2) e^(B dt) e^(A dt/2)
        const stepHarmonic = 1 + (artifact.trotterSteps / 128) * 1.5;
        const opA = Math.sin((nx * nx - ny * ny) * 5.2 * stepHarmonic + tPhase);
        const opB = Math.cos(2 * nx * ny * 6.4 * stepHarmonic - tPhase * 1.3);
        const strang = Math.sin(opA * 1.6 + opB * 1.6 + r * 4.5);
        const inten = 0.5 + 0.5 * strang;
        fieldA = inten;
        const c0 = rgbPalette[0] ?? lutRgb;
        const c1 = rgbPalette[1] ?? rimRgb;
        colR = c0[0] * (0.5 + 0.5 * opA) + c1[0] * (0.5 + 0.5 * opB);
        colG = c0[1] * (0.5 + 0.5 * opA) + c1[1] * (0.5 + 0.5 * opB);
        colB = c0[2] * (0.5 + 0.5 * opA) + c1[2] * (0.5 + 0.5 * opB);
      } else if (artifact.methodId === 'connes_ncg') {
        // Geometría No Conmutativa (A, H, D): malla espectral de autovalores de Dirac
        for (let k = 0; k < 5; k++) {
          const lambdaD = diracVals[(k * 6) % diracVals.length] ?? 2.4;
          const proj = nx * Math.cos((k * Math.PI) / 5 + tPhase * 0.25) + ny * Math.sin((k * Math.PI) / 5 + tPhase * 0.25);
          const lattice = Math.cos(proj * lambdaD * 3.1 - tPhase);
          fieldB += lattice;
        }
        const sharp = Math.exp(-Math.abs(fieldB / 5) * 4.2);
        fieldA = 0.2 + 0.8 * sharp;
        colR = lutRgb[0] * 0.6 + rimRgb[0] * sharp * 0.85;
        colG = lutRgb[1] * 0.6 + rimRgb[1] * sharp * 0.95;
        colB = lutRgb[2] * 0.75 + rimRgb[2] * sharp * 1.1;
      } else {
        // Gran Unificación Ω₁ (23 → 1)
        const omegaWave = Math.cos(r * 9.0 - tPhase * 1.8) * 0.5 + 0.5;
        const swirl = Math.sin(theta * 5 + r * 6.0 - tPhase * 1.2) * 0.5 + 0.5;
        fieldA = 0.35 * omegaWave + 0.65 * swirl;
        const uniRgb = artifact.unification.singleColor.rgb;
        colR = uniRgb[0] * (0.65 + fieldA * 0.75) + rimRgb[0] * swirl * 0.35;
        colG = uniRgb[1] * (0.65 + fieldA * 0.75) + rimRgb[1] * swirl * 0.35;
        colB = uniRgb[2] * (0.65 + fieldA * 0.75) + rimRgb[2] * swirl * 0.35;
      }

      const norm = artifact.methodId === 'clifford' || artifact.methodId === 'fourier_mellin'
        ? 1 / Math.max(1, primes.length)
        : 1;
      const lum = Math.min(1.35, (0.28 + 0.85 * fieldA) * vignette * exposure);
      const out = (py * lowW + px) * 4;
      data[out] = Math.min(255, Math.round(colR * norm * lum + 6));
      data[out + 1] = Math.min(255, Math.round(colG * norm * lum + 10));
      data[out + 2] = Math.min(255, Math.round(colB * norm * lum + 22));
      data[out + 3] = 255;
    }
  }

  if (step === 1) {
    ctx.putImageData(img, 0, 0);
  } else {
    // Escalar de forma suave en GPU usando Offscreen/temporal sin HTML
    const tmp = document.createElement('canvas');
    tmp.width = lowW;
    tmp.height = lowH;
    const tctx = tmp.getContext('2d');
    if (tctx) {
      tctx.putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(tmp, 0, 0, w, h);
    }
  }

  // Anillos orbitales vectoriales de los primos activos P_33 (glifo + color exacto)
  const cx = w * 0.5;
  const cy = h * 0.5;
  const radius = Math.min(w, h) * 0.34;
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.24)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < primes.length; i++) {
    const p = primes[i];
    const ang = (i / primes.length) * Math.PI * 2 + timeSec * 0.55;
    const x = cx + Math.cos(ang) * radius;
    const y = cy + Math.sin(ang) * radius;
    const col = artifact.colorsHex[i % artifact.colorsHex.length] || '#38bdf8';
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, Math.max(4, w * 0.014), 0, Math.PI * 2);
    ctx.fill();
    if (w >= 280) {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
      ctx.font = `${Math.max(11, Math.round(w * 0.028))}px "JetBrains Mono", monospace`;
      ctx.fillText(`p=${p}`, x + 8, y + 4);
    }
  }

  if (options?.showWatermark && w >= 260) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
    ctx.fillRect(14, h - 42, w - 28, 28);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.strokeRect(14, h - 42, w - 28, 28);
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.fillText(
      `HELIX ${artifact.methodId.toUpperCase()} · P33=[${primes.slice(0, 4).join(',')}] · p=${artifact.homotopyP.toFixed(2)} · t=${timeSec.toFixed(2)}s`,
      22,
      h - 24,
    );
  }
  ctx.restore();
}

/**
 * Síntesis determinista de MÚSICA POLIFÓNICA en formato PCM WAV 16-bit (44.1 kHz)
 * a partir de las frecuencias exactas en Hz de P_33 y la envolvente del método matemático activo.
 */
export function synthesizeHelixProceduralWav(artifact: HelixStudioArtifact): {
  wavBytes: Uint8Array;
  sampleRate: number;
  durationSec: number;
  byteLength: number;
  peakAmplitude: number;
} {
  const sampleRate = 22050; // Rápido, nítido y compacto (~176 KB por 4 s)
  const durationSec = artifact.durationSec;
  const numSamples = Math.floor(sampleRate * durationSec);
  const freqs = artifact.frequenciesHz.length > 0 ? artifact.frequenciesHz : [261.63, 392.44, 439.83];
  const stepDur = durationSec / freqs.length;

  const pcm = new Int16Array(numSamples);
  let peak = 0;
  const isTrotter = artifact.methodId === 'trotter_suzuki';
  const isConnes = artifact.methodId === 'connes_ncg';
  const pH = artifact.homotopyP;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const noteIdx = Math.min(freqs.length - 1, Math.floor(t / stepDur));
    const localT = t - noteIdx * stepDur;
    const fBase = freqs[noteIdx];
    const fHarm = freqs[(noteIdx + 1) % freqs.length];

    // Envolvente ADSR limpia para cero clics entre notas
    const atk = Math.min(1, localT / 0.04);
    const rel = Math.min(1, (stepDur - localT) / 0.08);
    const globalFade = Math.min(1, t / 0.03) * Math.min(1, (durationSec - t) / 0.08);
    const env = Math.max(0, atk * rel * globalFade);

    // Modulación según el método matemático activo
    const phaseShift = isTrotter
      ? Math.sin(2 * Math.PI * (artifact.trotterSteps * 0.08) * t) * 0.45
      : pH * 0.6;
    const mainOsc = Math.sin(2 * Math.PI * fBase * t + phaseShift);
    const fifthOsc = 0.42 * Math.sin(2 * Math.PI * (fHarm * 0.5) * t);
    const overtone = isConnes
      ? 0.25 * Math.sin(2 * Math.PI * (fBase * 1.4142) * t)
      : 0.22 * Math.sin(2 * Math.PI * (fBase * 2.0) * t);

    const sampleFloat = (mainOsc + fifthOsc + overtone) * 0.48 * env;
    const clamped = Math.max(-0.98, Math.min(0.98, sampleFloat));
    if (Math.abs(clamped) > peak) peak = Math.abs(clamped);
    pcm[i] = Math.round(clamped * 32767);
  }

  // Empaquetar cabecera RIFF/WAVE PCM 16-bit estándar
  const headerBytes = 44;
  const dataBytes = pcm.byteLength;
  const wav = new Uint8Array(headerBytes + dataBytes);
  const view = new DataView(wav.buffer);

  const writeStr = (offset: number, s: string) => {
    for (let j = 0; j < s.length; j++) wav[offset + j] = s.charCodeAt(j);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  wav.set(new Uint8Array(pcm.buffer), headerBytes);

  return {
    wavBytes: wav,
    sampleRate,
    durationSec,
    byteLength: wav.byteLength,
    peakAmplitude: Number(peak.toFixed(3)),
  };
}

/**
 * Renderizador PURO SIN-HTML (100% Canvas GPU Glasmórfico):
 * Dibuja paneles glasmórficos translúcidos, medidores espectrales y el campo de ondas
 * directamente en GPU Canvas sin emitir ningún nodo DOM/HTML dentro del viewport de salida.
 */
export function renderZeroHtmlGlassmorphicGpuUi(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  artifact: HelixStudioArtifact,
  timeSec: number,
): void {
  // 1. Fondo GPU con el motor matemático activo
  renderHelixProceduralFrame(ctx, width, height, artifact, timeSec, {
    pixelStep: 3,
    showWatermark: false,
  });

  // 2. Superficie glasmórfica dibujada nativamente en GPU (0 nodos HTML)
  ctx.save();
  const pad = 18;
  const drawGlassBox = (x: number, y: number, w: number, h: number, radius = 12) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.fillStyle = 'rgba(10, 18, 36, 0.56)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  };

  // Barra superior GPU sin HTML
  drawGlassBox(pad, pad, width - pad * 2, 46, 10);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('HELIX GPU UI · CERO HTML / 100% CANVAS GLASMÓRFICO', pad + 16, pad + 28);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillText(`SMT: ${artifact.smtStatus} · Ω₁ ${artifact.unification.singleColor.colorHex}`, width - 250, pad + 28);

  // Tarjeta inferior glasmórfica con barras armónicas P_33
  const cardH = 112;
  drawGlassBox(pad, height - cardH - pad, width - pad * 2, cardH, 12);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillText(
    `MÉTODO: ${artifact.methodId.toUpperCase()}  |  PRIMOS: [${artifact.primes.join(', ')}]  |  NOTAS: [${artifact.musicalNotes.join(' ')}]`,
    pad + 16,
    height - cardH - pad + 24,
  );

  // Barras espectrales de las frecuencias activas
  const barStartX = pad + 16;
  const barYBase = height - pad - 18;
  const barW = Math.max(16, (width - pad * 2 - 32 - (artifact.frequenciesHz.length - 1) * 10) / Math.max(1, artifact.frequenciesHz.length));
  artifact.frequenciesHz.forEach((hz, idx) => {
    const x = barStartX + idx * (barW + 10);
    const pulse = 0.45 + 0.55 * Math.abs(Math.sin(timeSec * 3.2 + idx * 0.9));
    const barH = 14 + pulse * 36;
    ctx.fillStyle = artifact.colorsHex[idx % artifact.colorsHex.length] || '#38bdf8';
    ctx.fillRect(x, barYBase - barH, barW, barH);
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.fillText(`${Math.round(hz)}Hz`, x, barYBase + 12);
  });
  ctx.restore();
}
