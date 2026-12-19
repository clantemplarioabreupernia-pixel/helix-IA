export interface PrimeColorSpec {
  hueDeg: number;
  saturationPct: number;
  lightnessPct: number;
  rgb: [number, number, number];
  colorHex: string;
}

export interface CompositeColorResult extends PrimeColorSpec {
  coherence: number;
  tokenHexes: string[];
}

const GOLDEN_ANGLE_DEG = 137.50776405003785;

/**
 * Normaliza cualquier ángulo en grados al intervalo [0, 360).
 */
export function normalizeHue(deg: number): number {
  const mod = deg % 360;
  return mod < 0 ? mod + 360 : mod;
}

/**
 * Ecuación procedural por ángulo áureo sobre el primo base p:
 * H(p) = (p * 137.507764°) mod 360°
 */
export function computePrimeHueGolden(prime: number): number {
  return Number(normalizeHue(prime * GOLDEN_ANGLE_DEG).toFixed(2));
}

/**
 * Distribución espectral uniforme por índice (0..32):
 * H(i) = (i * 360 / 33) mod 360
 */
export function computeIndexHueSpectral(indexZeroBased: number, total = 33): number {
  return Number(normalizeHue((indexZeroBased * 360) / total).toFixed(2));
}

/**
 * Convierte HSL [0..360, 0..100, 0..100] a RGB [0..255, 0..255, 0..255] y #RRGGBB.
 */
export function hslToRgbHex(
  hueDeg: number,
  saturationPct: number,
  lightnessPct: number,
): { rgb: [number, number, number]; hex: string } {
  const h = normalizeHue(hueDeg) / 360;
  const s = Math.max(0, Math.min(100, saturationPct)) / 100;
  const l = Math.max(0, Math.min(100, lightnessPct)) / 100;

  let r: number;
  let g: number;
  let b: number;

  if (s === 0) {
    r = l;
    g = l;
    b = l;
  } else {
    const hue2rgb = (p: number, q: number, tInput: number): number => {
      let t = tInput;
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };

    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }

  const rByte = Math.round(r * 255);
  const gByte = Math.round(g * 255);
  const bByte = Math.round(b * 255);

  const toHex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  return {
    rgb: [rByte, gByte, bByte],
    hex: `#${toHex(rByte)}${toHex(gByte)}${toHex(bByte)}`,
  };
}

/**
 * Deriva de forma 100% procedural el color nativo de un token desde su número primo.
 * Mantiene saturación y luminosidad calibradas para legibilidad técnica sobre fondos claros.
 */
export function derivePrimeColor(
  prime: number,
  mode: 'golden' | 'spectral' = 'golden',
  indexZeroBased = 0,
): PrimeColorSpec {
  const hueDeg =
    mode === 'golden'
      ? computePrimeHueGolden(prime)
      : computeIndexHueSpectral(indexZeroBased);

  // Saturación y luminosidad acotadas para asegurar contraste legible
  const saturationPct = 72;
  const lightnessPct = 41;
  const { rgb, hex } = hslToRgbHex(hueDeg, saturationPct, lightnessPct);

  return {
    hueDeg,
    saturationPct,
    lightnessPct,
    rgb,
    colorHex: hex,
  };
}

/**
 * Síntesis cromática compuesta mediante suma vectorial circular sobre los primos participantes:
 * H_bar = atan2( sum(sin(H_k)), sum(cos(H_k)) ) mod 360
 */
export function computeCompositeColorFromPrimes(primes: number[]): CompositeColorResult {
  if (primes.length === 0) {
    return {
      hueDeg: 0,
      saturationPct: 0,
      lightnessPct: 60,
      rgb: [153, 153, 153],
      colorHex: '#94A3B8',
      coherence: 0,
      tokenHexes: [],
    };
  }

  let sumSin = 0;
  let sumCos = 0;
  const tokenHexes: string[] = [];

  for (const p of primes) {
    const spec = derivePrimeColor(p, 'golden');
    tokenHexes.push(spec.colorHex);
    const rad = (spec.hueDeg * Math.PI) / 180;
    sumSin += Math.sin(rad);
    sumCos += Math.cos(rad);
  }

  const n = primes.length;
  const coherence = Number(
    Math.min(1, Math.sqrt(sumSin * sumSin + sumCos * sumCos) / n).toFixed(3),
  );
  const rawAngleDeg = (Math.atan2(sumSin, sumCos) * 180) / Math.PI;
  const hueDeg = Number(normalizeHue(rawAngleDeg).toFixed(2));

  // Cuando vectores opuestos se cancelan (coherencia baja), la saturación decrece hacia gris neutro
  const saturationPct = Math.round(16 + 58 * coherence);
  const lightnessPct = 41;
  const { rgb, hex } = hslToRgbHex(hueDeg, saturationPct, lightnessPct);

  return {
    hueDeg,
    saturationPct,
    lightnessPct,
    rgb,
    colorHex: hex,
    coherence,
    tokenHexes,
  };
}

// ============================================================================
// CIEDE2000 (ΔE00 — Sharma, Wu & Dalal 2005) sobre la paleta P₃₃ (528 pares)
// ============================================================================

export interface LabColor {
  readonly L: number;
  readonly a: number;
  readonly b: number;
}

export function rgbToLab(rgb: readonly [number, number, number]): LabColor {
  const lin = (c: number) => {
    const s = Math.max(0, Math.min(255, c)) / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const r = lin(rgb[0]);
  const g = lin(rgb[1]);
  const b = lin(rgb[2]);

  // sRGB D65 -> XYZ (multiplicado por 100)
  const X = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) * 100;
  const Y = (r * 0.2126729 + g * 0.7151522 + b * 0.0721750) * 100;
  const Z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) * 100;

  // Blanco de referencia D65
  const xn = 95.047;
  const yn = 100.0;
  const zn = 108.883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29);

  const fx = f(X / xn);
  const fy = f(Y / yn);
  const fz = f(Z / zn);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

/**
 * Diferencia perceptual CIEDE2000 (ΔE00) estándar (kL = kC = kH = 1).
 */
export function deltaE2000(lab1: LabColor, lab2: LabColor): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const deg = (r: number) => (r * 180) / Math.PI;
  const pow7 = (x: number) => Math.pow(x, 7);

  const C1 = Math.hypot(lab1.a, lab1.b);
  const C2 = Math.hypot(lab2.a, lab2.b);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(pow7(Cbar) / (pow7(Cbar) + pow7(25))));

  const a1p = (1 + G) * lab1.a;
  const a2p = (1 + G) * lab2.a;
  const C1p = Math.hypot(a1p, lab1.b);
  const C2p = Math.hypot(a2p, lab2.b);

  const huePrime = (ap: number, b: number) => {
    if (ap === 0 && b === 0) return 0;
    const h = deg(Math.atan2(b, ap));
    return h >= 0 ? h : h + 360;
  };
  const h1p = huePrime(a1p, lab1.b);
  const h2p = huePrime(a2p, lab2.b);

  const dLp = lab2.L - lab1.L;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));

  const Lbarp = (lab1.L + lab2.L) / 2;
  const Cbarp = (C1p + C2p) / 2;

  let hbarp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;
  }

  const T =
    1 -
    0.17 * Math.cos(rad(hbarp - 30)) +
    0.24 * Math.cos(rad(2 * hbarp)) +
    0.32 * Math.cos(rad(3 * hbarp + 6)) -
    0.20 * Math.cos(rad(4 * hbarp - 63));

  const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
  const RC = 2 * Math.sqrt(pow7(Cbarp) / (pow7(Cbarp) + pow7(25)));
  const SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
  const SC = 1 + 0.045 * Cbarp;
  const SH = 1 + 0.015 * Cbarp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;

  return Math.sqrt(
    Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH),
  );
}

/**
 * Vector oficial Sharma, Wu & Dalal (2005), Tabla 1, Par #1:
 * (50.0000, 2.6772, -79.7751) vs (50.0000, 0.0000, -82.7485) -> ΔE00 = 2.0425.
 */
export function verifyCiede2000ReferenceVector(): {
  computed: number;
  expected: number;
  absError: number;
  passed: boolean;
} {
  const computed = deltaE2000(
    { L: 50.0, a: 2.6772, b: -79.7751 },
    { L: 50.0, a: 0.0, b: -82.7485 },
  );
  const expected = 2.0425;
  const absError = Math.abs(computed - expected);
  return {
    computed: Number(computed.toFixed(4)),
    expected,
    absError: Number(absError.toFixed(6)),
    passed: absError < 0.0005,
  };
}

export interface PaletteCiede2000Report {
  totalColors: number;
  pairCount: number; // C(33, 2) = 528
  minDeltaE00: number;
  medianDeltaE00: number;
  maxDeltaE00: number;
  closestPair: {
    primeA: number;
    hexA: string;
    primeB: number;
    hexB: string;
    deltaE00: number;
  };
  pairsBelowJnd2: number; // ΔE00 < 2.0 (umbral perceptible cercano)
  pairsBelowDistinct5: number; // ΔE00 < 5.0
}

export function auditP33PaletteCiede2000(
  entries: readonly { prime: number; hex: string; rgb: readonly [number, number, number] }[],
): PaletteCiede2000Report {
  const labs = entries.map((e) => rgbToLab(e.rgb));
  const vals: number[] = [];
  let minVal = Infinity;
  let maxVal = -Infinity;
  let closestPair = { primeA: 0, hexA: '', primeB: 0, hexB: '', deltaE00: Infinity };
  let pairsBelowJnd2 = 0;
  let pairsBelowDistinct5 = 0;

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const de = deltaE2000(labs[i], labs[j]);
      vals.push(de);
      if (de < 2.0) pairsBelowJnd2++;
      if (de < 5.0) pairsBelowDistinct5++;
      if (de < minVal) {
        minVal = de;
        closestPair = {
          primeA: entries[i].prime,
          hexA: entries[i].hex,
          primeB: entries[j].prime,
          hexB: entries[j].hex,
          deltaE00: Number(de.toFixed(4)),
        };
      }
      if (de > maxVal) maxVal = de;
    }
  }

  vals.sort((a, b) => a - b);
  const mid = Math.floor(vals.length / 2);
  const median = vals.length % 2 === 0 ? (vals[mid - 1] + vals[mid]) / 2 : vals[mid];

  return {
    totalColors: entries.length,
    pairCount: vals.length,
    minDeltaE00: Number(minVal.toFixed(4)),
    medianDeltaE00: Number(median.toFixed(4)),
    maxDeltaE00: Number(maxVal.toFixed(4)),
    closestPair,
    pairsBelowJnd2,
    pairsBelowDistinct5,
  };
}

// ============================================================================
// Optimización Perceptual Determinista Max-Min en CIELAB para P₃₃ (ΔE00 >= 5.0)
// ============================================================================

function rgbToHslSpec(rgb: readonly [number, number, number]): PrimeColorSpec {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;

  let h = 0;
  let s = 0;
  if (delta !== 0) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) h = 60 * (((g - b) / delta) % 6);
    else if (max === g) h = 60 * ((b - r) / delta + 2);
    else h = 60 * ((r - g) / delta + 4);
  }
  const toHex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  return {
    hueDeg: Number(normalizeHue(h).toFixed(2)),
    saturationPct: Math.round(s * 100),
    lightnessPct: Math.round(l * 100),
    rgb: [rgb[0], rgb[1], rgb[2]],
    colorHex: `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`,
  };
}

interface LabCandidate {
  readonly rgb: [number, number, number];
  readonly hex: string;
  readonly lab: LabColor;
}

/**
 * Construye de forma 100% determinista una paleta de `count` colores sRGB (por defecto 33)
 * maximizando la distancia mínima CIEDE2000 (muestreo farthest-point max-min en espacio CIELAB)
 * dentro de una banda legible de luminosidad (L* ∈ [18, 86]) y croma diferenciable.
 */
export function computeOptimizedP33Palette(count = 33): PrimeColorSpec[] {
  const candidates: LabCandidate[] = [];
  const levels = [0, 28, 56, 84, 112, 140, 168, 196, 224, 255];

  for (const r of levels) {
    for (const g of levels) {
      for (const b of levels) {
        const lab = rgbToLab([r, g, b]);
        if (lab.L < 18 || lab.L > 86) continue;
        const toHex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
        candidates.push({
          rgb: [r, g, b],
          hex: `#${toHex(r)}${toHex(g)}${toHex(b)}`,
          lab,
        });
      }
    }
  }

  // Semilla determinista: candidato más cercano al azul cobalto canónico (L*=40, a*=14, b*=-50)
  const seedTarget: LabColor = { L: 40, a: 14, b: -50 };
  let firstIdx = 0;
  let bestSeedDist = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const d = deltaE2000(candidates[i].lab, seedTarget);
    if (d < bestSeedDist) {
      bestSeedDist = d;
      firstIdx = i;
    }
  }

  const chosenIndices: number[] = [firstIdx];
  const used = new Uint8Array(candidates.length);
  used[firstIdx] = 1;
  const minDistToChosen = new Float64Array(candidates.length);
  for (let i = 0; i < candidates.length; i++) {
    minDistToChosen[i] = used[i]
      ? -1
      : deltaE2000(candidates[i].lab, candidates[firstIdx].lab);
  }

  while (chosenIndices.length < count && chosenIndices.length < candidates.length) {
    let bestIdx = -1;
    let bestDist = -1;
    for (let i = 0; i < candidates.length; i++) {
      if (used[i]) continue;
      if (minDistToChosen[i] > bestDist) {
        bestDist = minDistToChosen[i];
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    used[bestIdx] = 1;
    chosenIndices.push(bestIdx);
    const chosenLab = candidates[bestIdx].lab;
    for (let i = 0; i < candidates.length; i++) {
      if (used[i]) continue;
      const d = deltaE2000(candidates[i].lab, chosenLab);
      if (d < minDistToChosen[i]) minDistToChosen[i] = d;
    }
  }

  return chosenIndices.map((idx) => rgbToHslSpec(candidates[idx].rgb));
}

let cachedOptimizedP33Palette: PrimeColorSpec[] | null = null;

export function getOptimizedP33Palette(): readonly PrimeColorSpec[] {
  if (!cachedOptimizedP33Palette) {
    cachedOptimizedP33Palette = computeOptimizedP33Palette(33);
  }
  return cachedOptimizedP33Palette;
}


