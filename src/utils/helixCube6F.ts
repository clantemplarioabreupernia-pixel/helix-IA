import { RUNES } from '../data/runes';
import { sha256Hex } from './helixPcc';
import { packToSoABuffer, SoAHolographicBuffer, Z4Symbol } from './helixSignal';

export type CubeFaceIndex = 0 | 1 | 2 | 3 | 4 | 5;

export const CUBE_FACE_NAMES: Record<CubeFaceIndex, string> = {
  0: 'IDENTITY_P33_TOKEN',   // Cara 0: Soberanía por dígito / primo P33 / Gödel
  1: 'MATTER_LIDAR_SOA',     // Cara 1: Coordenadas 3D / Nube LiDAR / Cauchy
  2: 'RAYCAST_INTERACTION',  // Cara 2: Colisión espacial 3D sobre lienzo
  3: 'SOLIDITY_BLOOD_TX',    // Cara 3: Smart Contract ABI / Micro-pagos y regalías
  4: 'SMT_TRUTH_PROOF',      // Cara 4: Invariantes formales y estado PCC
  5: 'IPFS_IMMUTABLE_CID',   // Cara 5: Persistencia SHA-256 / Arweave / .helix.json
};

export interface Cube6FState {
  id: string;
  /** 6 caras internas, cada una con una máscara exacta de 33 bits (0..32 -> primos P33) */
  faces33: [bigint, bigint, bigint, bigint, bigint, bigint];
  /** 99 símbolos QPSK Z4 (198 bits = 6 caras × 33 bits) */
  qpsk99Symbols: Z4Symbol[];
  /** 25 bytes contiguos empaquetados (Zero-GC) */
  packed25Bytes: Uint8Array;
  /** Tokenización atómica: lista de primos P33 soberanos activos en la Cara 0 */
  atomicPrimeTokens: number[];
  /** Producto de Gödel de los tokens soberanos */
  godelSignature: string;
  /** Último impacto de Raycasting 3D */
  lastRaycastHit: {
    hit: boolean;
    slotIndex: number;
    distance: number;
    point3D: [number, number, number];
  } | null;
  /** Última transacción de Smart Contract disparada por el cubo */
  lastSolidityCall: {
    contractMethod: string;
    abiSelectorHex: string;
    royaltyTokenUnits: bigint;
    txPayloadHex: string;
  } | null;
  /** Hash inmutable SHA-256 estilo IPFS/CIDv1 del cubo completo */
  immutableCidSha256: string;
}

const MASK_33 = (1n << 33n) - 1n;

export function createCube6F(
  id: string,
  initialFaces: [bigint, bigint, bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n, 0n, 0n],
): Cube6FState {
  const faces33: [bigint, bigint, bigint, bigint, bigint, bigint] = [
    initialFaces[0] & MASK_33,
    initialFaces[1] & MASK_33,
    initialFaces[2] & MASK_33,
    initialFaces[3] & MASK_33,
    initialFaces[4] & MASK_33,
    initialFaces[5] & MASK_33,
  ];
  return syncCube6F(id, faces33, null, null);
}

export function setCubeFaceBit33(
  cube: Cube6FState,
  face: CubeFaceIndex,
  bitIndex0to32: number,
  active: boolean,
): Cube6FState {
  if (bitIndex0to32 < 0 || bitIndex0to32 > 32) return cube;
  const nextFaces: [bigint, bigint, bigint, bigint, bigint, bigint] = [...cube.faces33];
  const bitMask = 1n << BigInt(bitIndex0to32);
  nextFaces[face] = active ? nextFaces[face] | bitMask : nextFaces[face] & ~bitMask;
  return syncCube6F(cube.id, nextFaces, cube.lastRaycastHit, cube.lastSolidityCall);
}

function syncCube6F(
  id: string,
  faces33: [bigint, bigint, bigint, bigint, bigint, bigint],
  lastRaycastHit: Cube6FState['lastRaycastHit'],
  lastSolidityCall: Cube6FState['lastSolidityCall'],
): Cube6FState {
  const bits = new Uint8Array(198);
  for (let f = 0; f < 6; f++) {
    const val = faces33[f] & MASK_33;
    for (let b = 0; b < 33; b++) {
      bits[f * 33 + b] = Number((val >> BigInt(b)) & 1n);
    }
  }

  const qpsk99Symbols: Z4Symbol[] = [];
  for (let i = 0; i < 198; i += 2) {
    qpsk99Symbols.push(((bits[i] << 1) | bits[i + 1]) as Z4Symbol);
  }

  const packed25Bytes = new Uint8Array(25);
  for (let i = 0; i < 198; i++) {
    if (bits[i] === 1) {
      packed25Bytes[i >> 3] |= 1 << (i & 7);
    }
  }

  // Cara 0: Soberanía por dígito / primo P33
  const atomicPrimeTokens: number[] = [];
  let godelProd = 1n;
  for (let b = 0; b < 33; b++) {
    if (((faces33[0] >> BigInt(b)) & 1n) === 1n) {
      const prime = RUNES[b]?.prime ?? 2;
      atomicPrimeTokens.push(prime);
      godelProd *= BigInt(prime);
    }
  }

  const hexDump = Array.from(packed25Bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const immutableCidSha256 = sha256Hex(`helix.cube6f.cid/v1|${id}|${hexDump}|${godelProd.toString()}`);

  return {
    id,
    faces33,
    qpsk99Symbols,
    packed25Bytes,
    atomicPrimeTokens,
    godelSignature: godelProd.toString(),
    lastRaycastHit,
    lastSolidityCall,
    immutableCidSha256,
  };
}

/**
 * Ingesta una nube de puntos LiDAR (x, y, z, intensidad) directo al búfer plano SoA
 * y sella la Cara 1 (MATTER_LIDAR_SOA) del cubo de 6 caras.
 */
export function ingestLidarPointsToCube(
  cube: Cube6FState,
  soa: SoAHolographicBuffer,
  points: { x: number; y: number; z: number; intensity: number }[],
): { cube: Cube6FState; ingestedCount: number } {
  const count = Math.min(soa.capacity, points.length);
  let face1Mask = cube.faces33[1];

  for (let i = 0; i < count; i++) {
    const pt = points[i];
    const quad = (i & 3) as Z4Symbol;
    packToSoABuffer(soa, i, pt.x, pt.y, pt.z, (i % 33) / 33, count > 0 ? i / count : 0, pt.intensity, quad);
    face1Mask |= 1n << BigInt(i % 33);
  }

  const nextFaces: [bigint, bigint, bigint, bigint, bigint, bigint] = [...cube.faces33];
  nextFaces[1] = face1Mask & MASK_33;

  return {
    cube: syncCube6F(cube.id, nextFaces, cube.lastRaycastHit, cube.lastSolidityCall),
    ingestedCount: count,
  };
}

/**
 * Raycasting 3D sobre la nube SoA + Disparo automático de Smart Contract Solidity
 * y anclaje en Cara 2 (Raycast), Cara 3 (Solidity) y Cara 5 (IPFS CID).
 */
export function raycastCubeAndTriggerSolidity(
  cube: Cube6FState,
  soa: SoAHolographicBuffer,
  rayOrigin: [number, number, number],
  rayDir: [number, number, number],
  hitRadius = 0.35,
  contractMethod = 'distributeRoyalty(uint256,bytes32)',
): Cube6FState {
  const len = Math.hypot(rayDir[0], rayDir[1], rayDir[2]) || 1;
  const dx = rayDir[0] / len;
  const dy = rayDir[1] / len;
  const dz = rayDir[2] / len;

  let bestSlot = -1;
  let bestDist = Infinity;

  for (let i = 0; i < soa.capacity; i++) {
    const px = soa.x[i] - rayOrigin[0];
    const py = soa.y[i] - rayOrigin[1];
    const pz = soa.z[i] - rayOrigin[2];
    const t = px * dx + py * dy + pz * dz;
    if (t < 0) continue;
    const cx = px - t * dx;
    const cy = py - t * dy;
    const cz = pz - t * dz;
    const perpDist = Math.hypot(cx, cy, cz);
    if (perpDist <= hitRadius && t < bestDist) {
      bestDist = t;
      bestSlot = i;
    }
  }

  if (bestSlot === -1) {
    return syncCube6F(
      cube.id,
      cube.faces33,
      { hit: false, slotIndex: -1, distance: -1, point3D: [0, 0, 0] },
      cube.lastSolidityCall,
    );
  }

  const primeBit = bestSlot % 33;
  const tokenPrime = BigInt(RUNES[primeBit]?.prime ?? 2);
  const selectorHex = '0x' + sha256Hex(contractMethod).slice(0, 8);
  const txPayloadHex =
    selectorHex +
    tokenPrime.toString(16).padStart(64, '0') +
    cube.immutableCidSha256;

  const nextFaces: [bigint, bigint, bigint, bigint, bigint, bigint] = [...cube.faces33];
  // Activa el bit soberano en Cara 0 (Token), Cara 2 (Raycast), Cara 3 (Solidity) y Cara 5 (IPFS)
  const bit = 1n << BigInt(primeBit);
  nextFaces[0] = (nextFaces[0] | bit) & MASK_33;
  nextFaces[2] = (nextFaces[2] | bit) & MASK_33;
  nextFaces[3] = (nextFaces[3] | bit) & MASK_33;
  nextFaces[5] = (nextFaces[5] | bit) & MASK_33;

  return syncCube6F(
    cube.id,
    nextFaces,
    {
      hit: true,
      slotIndex: bestSlot,
      distance: Number(bestDist.toFixed(4)),
      point3D: [soa.x[bestSlot], soa.y[bestSlot], soa.z[bestSlot]],
    },
    {
      contractMethod,
      abiSelectorHex: selectorHex,
      royaltyTokenUnits: tokenPrime,
      txPayloadHex,
    },
  );
}

// ============================================================================
// EXTENSIÓN TOPOLÓGICA: POLARIDAD ESPEJO (+/-), ANILLO GEODÉSICO Y SEMILLA
// ============================================================================

export type HelixSeedProfileId =
  | 'SEED_MASTER'
  | 'AUDIO_DSP'
  | 'GAME_RENDER_3D'
  | 'EMBEDDED_CONTROL';

export interface ConjugateMirrorCubeState {
  cube: Cube6FState;
  /** 6 caras de reflexión conjugada negativa Ψ* (33 bits cada una -> estado trinario {-1, 0, +1}) */
  negativeFaces33: [bigint, bigint, bigint, bigint, bigint, bigint];
  /** Conteo exacto de grados de libertad activos (+ y -) sobre las 198 posiciones */
  activePositiveBits: number;
  activeNegativeBits: number;
  /** Capacidad combinatoria formal por celda: 2^198 binario y 3^198 trinario espejo */
  combinatorialCapacity: {
    bitsPerFace: 33;
    facesCount: 6;
    totalBitsBase: 198;
    binaryStatesApprox: '4.017e+59';
    trinaryMirrorStatesApprox: '2.951e+94';
  };
  conjugateCidSha256: string;
}

export interface MirrorInterferenceResult {
  constructiveOverlapCount: number;
  destructiveCancellationCount: number;
  netPhasePolarity: number;
  spectralResonanceScore: number;
  coupledGodelNumerator: string;
  coupledGodelDenominator: string;
}

export interface GeodesicRingCubeNode {
  nodeId: string;
  label: string;
  domainProfile: HelixSeedProfileId;
  summary: string;
  primes: number[];
  conjugateCube: ConjugateMirrorCubeState;
  prevCidSha256: string;
  nextCidSha256: string;
  helixScript: string;
  smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
  createdAtIso: string;
}

export const SEED_DEPLOYMENT_PROFILES: {
  id: HelixSeedProfileId;
  title: string;
  subtitle: string;
  targetStack: string;
  description: string;
}[] = [
  {
    id: 'SEED_MASTER',
    title: 'Semilla Maestra HELIX',
    subtitle: 'Núcleo Neuro-Simbólico Completo',
    targetStack: 'IR P₃₃ + SMT + C99/Rust/Go/WASM/WebGL2',
    description:
      'Instancia madre autónoma: orquesta razonamiento formal, memoria en anillo cúbico 6×33± y compilación multi-objetivo verificada.',
  },
  {
    id: 'AUDIO_DSP',
    title: 'Subsistema Audio DSP',
    subtitle: 'Motor Acústico Determinista P₃₃',
    targetStack: 'C99 Q16.16 + Formantes AFI (F₁,F₂,F₃) + PCM WAV',
    description:
      'Especialización compacta de la semilla orientada únicamente a síntesis polifónica en Hz, filtros formánticos y audio en tiempo real.',
  },
  {
    id: 'GAME_RENDER_3D',
    title: 'Motor Render 3D / Videojuegos',
    subtitle: 'Pipeline Cauchy + Cube6F LiDAR',
    targetStack: 'WebGL2 GLSL + Pauli-SoA 28B + Raycasting 6DoF',
    description:
      'Especialización gráfica Zero-GC para mundos 3D procedurales, deformación elástica Cauchy-Kelvin-Voigt e iluminación espectral.',
  },
  {
    id: 'EMBEDDED_CONTROL',
    title: 'Controlador Embebido Q16.16',
    subtitle: 'Silicio Determinista y Telemetría',
    targetStack: 'Rust / Go Daemon + Modbus/OSC + SMT-LIB2',
    description:
      'Derivación de bajo consumo para instrumentación industrial, finanzas exactas en subanillo P₃₃ y microcontroladores sin recolector de basura.',
  },
];

function popcount33(v: bigint): number {
  let x = v & MASK_33;
  let c = 0;
  while (x > 0n) {
    c += Number(x & 1n);
    x >>= 1n;
  }
  return c;
}

/**
 * Construye una celda cúbica holográfica con 6 caras espejo de 33 bits
 * en polaridad dual (positiva Ψ y negativa conjugada Ψ*), alcanzando 3^198 estados.
 */
export function createConjugateMirrorCube(
  id: string,
  positiveFaces: [bigint, bigint, bigint, bigint, bigint, bigint],
  negativeFaces: [bigint, bigint, bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n, 0n, 0n],
): ConjugateMirrorCubeState {
  const cube = createCube6F(id, positiveFaces);
  const clampedNeg: [bigint, bigint, bigint, bigint, bigint, bigint] = [
    negativeFaces[0] & MASK_33,
    negativeFaces[1] & MASK_33,
    negativeFaces[2] & MASK_33,
    negativeFaces[3] & MASK_33,
    negativeFaces[4] & MASK_33,
    negativeFaces[5] & MASK_33,
  ];

  // Si alguna posición está simultáneamente en + y -, la polaridad conjugada anula interferencia neta
  // manteniendo ortogonalidad estricta en el registro trinario {-1, 0, +1}
  let posBits = 0;
  let negBits = 0;
  for (let f = 0; f < 6; f++) {
    posBits += popcount33(cube.faces33[f]);
    negBits += popcount33(clampedNeg[f]);
  }

  const negHex = clampedNeg.map((v) => v.toString(16).padStart(9, '0')).join('');
  const conjugateCidSha256 = sha256Hex(
    `helix.mirror6f.v2|${cube.immutableCidSha256}|${negHex}`,
  );

  return {
    cube,
    negativeFaces33: clampedNeg,
    activePositiveBits: posBits,
    activeNegativeBits: negBits,
    combinatorialCapacity: {
      bitsPerFace: 33,
      facesCount: 6,
      totalBitsBase: 198,
      binaryStatesApprox: '4.017e+59',
      trinaryMirrorStatesApprox: '2.951e+94',
    },
    conjugateCidSha256,
  };
}

/**
 * Codifica cualquier vector de primos P₃₃ en una celda cúbica espejo de 6 caras × 33 bits:
 * - Las caras 0, 2, 4 portan proyección directa (+Ψ)
 * - Las caras 1, 3, 5 portan reflexión conjugada (-Ψ*) para interferometría y recuperación O(1).
 */
export function encodePrimesToConjugateCube(
  id: string,
  primes: readonly number[],
  phasePolaritySign: 1 | -1 = 1,
): ConjugateMirrorCubeState {
  const pos: [bigint, bigint, bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n, 0n, 0n];
  const neg: [bigint, bigint, bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n, 0n, 0n];

  const primeToIndex = new Map<number, number>(RUNES.map((r, idx) => [r.prime, idx]));

  for (let i = 0; i < primes.length; i++) {
    const bitIdx = primeToIndex.get(primes[i]);
    if (bitIdx === undefined) continue;
    const bitMask = 1n << BigInt(bitIdx);
    const faceEven = ((i * 2) % 6) as CubeFaceIndex;
    const faceOdd = ((i * 2 + 1) % 6) as CubeFaceIndex;

    if (phasePolaritySign >= 0) {
      pos[0] |= bitMask;
      pos[faceEven] |= bitMask;
      neg[faceOdd] |= bitMask; // Reflexión espejo opuesta complementaria
    } else {
      neg[0] |= bitMask;
      neg[faceEven] |= bitMask;
      pos[faceOdd] |= bitMask;
    }
  }

  return createConjugateMirrorCube(id, pos, neg);
}

/**
 * Calcula la reflexión interferométrica entre dos celdas cúbicas espejo (positivo vs negativo).
 */
export function computeMirrorInterferencePair(
  a: ConjugateMirrorCubeState,
  b: ConjugateMirrorCubeState,
  faceA: CubeFaceIndex = 0,
  faceB: CubeFaceIndex = 1,
): MirrorInterferenceResult {
  const posOverlap =
    (a.cube.faces33[faceA] & b.cube.faces33[faceB]) |
    (a.negativeFaces33[faceA] & b.negativeFaces33[faceB]);
  const destrOverlap =
    (a.cube.faces33[faceA] & b.negativeFaces33[faceB]) |
    (a.negativeFaces33[faceA] & b.cube.faces33[faceB]);

  const constructive = popcount33(posOverlap);
  const destructive = popcount33(destrOverlap);

  let num = 1n;
  let den = 1n;
  for (let bit = 0; bit < 33; bit++) {
    const p = BigInt(RUNES[bit]?.prime ?? 2);
    if (((posOverlap >> BigInt(bit)) & 1n) === 1n) num *= p;
    if (((destrOverlap >> BigInt(bit)) & 1n) === 1n) den *= p;
  }

  const total = Math.max(1, constructive + destructive);
  const netPhasePolarity = Number(((constructive - destructive) / total).toFixed(4));
  const spectralResonanceScore = Number(
    Math.min(1, (constructive + 0.5) / (total + 1)).toFixed(4),
  );

  return {
    constructiveOverlapCount: constructive,
    destructiveCancellationCount: destructive,
    netPhasePolarity,
    spectralResonanceScore,
    coupledGodelNumerator: num.toString(),
    coupledGodelDenominator: den.toString(),
  };
}

/**
 * Enlaza una lista de celdas cúbicas en un Anillo Geodésico cerrado donde cada nodo
 * apunta criptográficamente (CID SHA-256) a sus vecinos anterior y siguiente.
 */
export function linkGeodesicRingTopology(
  nodes: readonly GeodesicRingCubeNode[],
): GeodesicRingCubeNode[] {
  const n = nodes.length;
  if (n === 0) return [];
  return nodes.map((node, idx) => {
    const prev = nodes[(idx - 1 + n) % n];
    const next = nodes[(idx + 1) % n];
    return {
      ...node,
      prevCidSha256: prev.conjugateCube.conjugateCidSha256,
      nextCidSha256: next.conjugateCube.conjugateCidSha256,
    };
  });
}

/**
 * Recuperación asociativa determinista sobre la biblioteca anular por coincidencia de primos P₃₃.
 */
export function queryGeodesicRingByPrimes(
  ring: readonly GeodesicRingCubeNode[],
  targetPrimes: readonly number[],
  topK = 3,
): { node: GeodesicRingCubeNode; overlapCount: number; similarity: number }[] {
  const targetSet = new Set(targetPrimes);
  return ring
    .map((node) => {
      let overlap = 0;
      for (const p of node.primes) {
        if (targetSet.has(p)) overlap++;
      }
      const denom = Math.max(1, new Set([...node.primes, ...targetPrimes]).size);
      return {
        node,
        overlapCount: overlap,
        similarity: Number((overlap / denom).toFixed(4)),
      };
    })
    .filter((entry) => entry.overlapCount > 0)
    .sort((a, b) => b.similarity - a.similarity || b.overlapCount - a.overlapCount)
    .slice(0, topK);
}

// ============================================================================
// ÁLGEBRA CÚBICA CANÓNICA UNIFICADA (HoloVoxel 8B ⇄ Cube6F± 25B ⇄ Cauchy/Pauli 28B)
// ============================================================================

export interface CanonicalUnifiedCubeEnvelope {
  id: string;
  conjugateCube: ConjugateMirrorCubeState;
  holoFaces6: [number, number, number, number, number, number];
  holoPacked8Bytes: { low32: number; high32: number };
  pauli28BytesMeta: {
    posQ16: [number, number, number];
    detFQ16: number;
    faceMaskLo32: number;
    faceMaskHi32: number;
    polarSign: 1 | -1;
  };
  activePrimesP33: number[];
  canonicalSha256: string;
}

/**
 * Proyecta un Cube6F (±) hacia las 6 caras discretas [0..33]⁶ y el par de 8 bytes (low32, high32)
 * compatible bit-a-bit con HoloVoxelGrid (helixUnifiedEngine.ts).
 */
export function projectCube6FToHoloVoxel(
  cube: Cube6FState,
  phaseQuad = 0,
): { faces6: [number, number, number, number, number, number]; low32: number; high32: number } {
  const faces6: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  let low = 0;
  for (let f = 0; f < 6; f++) {
    const count = Math.min(33, popcount33(cube.faces33[f]));
    faces6[f] = count;
    if (f < 5) {
      low |= (count & 0x3f) << (f * 6);
    }
  }
  const f5 = faces6[5] & 0x3f;
  low |= (f5 & 0x03) << 30;
  const high = ((f5 >> 2) & 0x0f) | ((phaseQuad & 0x03) << 4);
  return { faces6, low32: low >>> 0, high32: high >>> 0 };
}

/**
 * Convierte 6 caras discretas HoloVoxel [0..33]⁶ en un ConjugateMirrorCubeState Cube6F (±) completo.
 */
export function projectHoloVoxelToCube6F(
  id: string,
  faces6: readonly [number, number, number, number, number, number],
  polarSign: 1 | -1 = 1,
): ConjugateMirrorCubeState {
  const pos: [bigint, bigint, bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n, 0n, 0n];
  const neg: [bigint, bigint, bigint, bigint, bigint, bigint] = [0n, 0n, 0n, 0n, 0n, 0n];
  for (let f = 0; f < 6; f++) {
    const cnt = Math.max(0, Math.min(33, Math.floor(faces6[f] ?? 0)));
    const mask = cnt === 0 ? 0n : (1n << BigInt(cnt)) - 1n;
    if (polarSign >= 0) {
      pos[f] = mask;
      neg[f] = (~mask & MASK_33) & (1n << BigInt((f * 5 + 3) % 33));
    } else {
      neg[f] = mask;
      pos[f] = (~mask & MASK_33) & (1n << BigInt((f * 5 + 3) % 33));
    }
  }
  return createConjugateMirrorCube(id, pos, neg);
}

/**
 * Unifica las 4 representaciones cúbicas/celdas del ecosistema HELIX
 * (Cube6F± 25B, HoloVoxel 8B, Cauchy Mat3 / HybridSplat 28B y Pauli-SoA 28B)
 * en una única envolvente algebraica sobre P₃₃ y punto fijo Q16.16.
 */
export function unifyToCanonicalCube6F(params: {
  id: string;
  primes?: readonly number[];
  holoFaces6?: readonly [number, number, number, number, number, number];
  posXYZ?: readonly [number, number, number];
  detF?: number;
  polarSign?: 1 | -1;
}): CanonicalUnifiedCubeEnvelope {
  const polarSign: 1 | -1 = params.polarSign ?? 1;
  const primes =
    params.primes && params.primes.length > 0
      ? params.primes.filter((p) => RUNES.some((r) => r.prime === p))
      : params.holoFaces6
        ? params.holoFaces6.map((cnt, idx) => RUNES[Math.max(0, Math.min(32, cnt - 1 + idx))].prime)
        : [2, 3, 7, 13, 37, 137];

  const conjugateCube = params.holoFaces6
    ? projectHoloVoxelToCube6F(params.id, params.holoFaces6, polarSign)
    : encodePrimesToConjugateCube(params.id, primes, polarSign);

  const holoProj = projectCube6FToHoloVoxel(conjugateCube.cube, polarSign > 0 ? 1 : 3);
  const pos = params.posXYZ ?? [0.154312, -0.35173, 2.420532];
  const detF = Math.max(0.05, params.detF ?? 1.435696);
  const q16Scale = 65536;

  const pauli28BytesMeta = {
    posQ16: [
      Math.round(pos[0] * q16Scale),
      Math.round(pos[1] * q16Scale),
      Math.round(pos[2] * q16Scale),
    ] as [number, number, number],
    detFQ16: Math.round(detF * q16Scale),
    faceMaskLo32: holoProj.low32,
    faceMaskHi32: holoProj.high32,
    polarSign,
  };

  const canonicalSha256 = sha256Hex(
    `helix.canonical.cube6f|${conjugateCube.conjugateCidSha256}|${holoProj.low32}|${holoProj.high32}|${pauli28BytesMeta.detFQ16}`,
  );

  return {
    id: params.id,
    conjugateCube,
    holoFaces6: holoProj.faces6,
    holoPacked8Bytes: { low32: holoProj.low32, high32: holoProj.high32 },
    pauli28BytesMeta,
    activePrimesP33: [...new Set(primes)],
    canonicalSha256,
  };
}

// ============================================================================
// ERASURE CODING REED–SOLOMON (8, 6) SOBRE GF(2^8) PARA Cube6F (±) (I8)
// Tolerancia exacta a la pérdida de hasta 2 caras cualesquiera en +Ψ y -Ψ*.
// Polinomio primitivo estándar: x^8 + x^4 + x^3 + x^2 + 1 (0x11d).
// ============================================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGf256Tables() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function gfInv(a: number): number {
  if (a === 0) throw new Error('GF(2^8): inversa de cero no existe.');
  return GF_EXP[255 - GF_LOG[a]];
}

function bigint33To5Bytes(v: bigint): Uint8Array {
  const masked = v & MASK_33;
  const out = new Uint8Array(5);
  for (let i = 0; i < 5; i++) {
    out[i] = Number((masked >> BigInt(i * 8)) & 0xffn);
  }
  return out;
}

function bytes5ToBigint33(bytes: Uint8Array): bigint {
  let out = 0n;
  for (let i = 0; i < 5; i++) {
    out |= BigInt(bytes[i]) << BigInt(i * 8);
  }
  return out & MASK_33;
}

function encodePlane6x33Rs8x6(
  faces: readonly [bigint, bigint, bigint, bigint, bigint, bigint],
): Uint8Array[] {
  const data = faces.map(bigint33To5Bytes);
  const p = new Uint8Array(5);
  const q = new Uint8Array(5);

  for (let byteIdx = 0; byteIdx < 5; byteIdx++) {
    let px = 0;
    let qx = 0;
    for (let f = 0; f < 6; f++) {
      const val = data[f][byteIdx];
      px ^= val;
      qx ^= gfMul(GF_EXP[f], val); // generador α^f con α = 2
    }
    p[byteIdx] = px;
    q[byteIdx] = qx;
  }

  return [...data, p, q]; // 8 bloques de 5 bytes (6 datos + 2 paridades)
}

function reconstructPlane6x33Rs8x6(
  shards: readonly (Uint8Array | null)[],
): {
  faces: [bigint, bigint, bigint, bigint, bigint, bigint];
  erasedIndices: number[];
} {
  if (shards.length !== 8) {
    throw new Error('RS(8,6): se requieren exactamente 8 posiciones (6 datos + P + Q).');
  }
  const erasedData: number[] = [];
  for (let f = 0; f < 6; f++) {
    if (shards[f] === null) erasedData.push(f);
  }
  const pMissing = shards[6] === null;
  const qMissing = shards[7] === null;
  const totalMissing = erasedData.length + (pMissing ? 1 : 0) + (qMissing ? 1 : 0);

  if (totalMissing > 2) {
    throw new Error(`RS(8,6): pérdida de ${totalMissing} caras excede tolerancia máxima de 2.`);
  }

  const out: Uint8Array[] = shards.slice(0, 6).map((s) => (s ? s.slice() : new Uint8Array(5)));

  if (erasedData.length === 1) {
    const x = erasedData[0];
    if (!pMissing) {
      const p = shards[6]!;
      for (let b = 0; b < 5; b++) {
        let acc = p[b];
        for (let f = 0; f < 6; f++) {
          if (f !== x) acc ^= out[f][b];
        }
        out[x][b] = acc;
      }
    } else {
      const q = shards[7]!;
      const invAlphaX = gfInv(GF_EXP[x]);
      for (let b = 0; b < 5; b++) {
        let acc = q[b];
        for (let f = 0; f < 6; f++) {
          if (f !== x) acc ^= gfMul(GF_EXP[f], out[f][b]);
        }
        out[x][b] = gfMul(acc, invAlphaX);
      }
    }
  } else if (erasedData.length === 2) {
    // Sistema lineal 2×2 sobre GF(2^8):
    //   D_x ⊕ D_y = P_res
    //   α^x D_x ⊕ α^y D_y = Q_res
    //   => D_y = (Q_res ⊕ α^x P_res) / (α^y ⊕ α^x)
    //   => D_x = P_res ⊕ D_y
    const [x, y] = erasedData;
    const p = shards[6]!;
    const q = shards[7]!;
    const ax = GF_EXP[x];
    const ay = GF_EXP[y];
    const invDenom = gfInv(ay ^ ax);

    for (let b = 0; b < 5; b++) {
      let pRes = p[b];
      let qRes = q[b];
      for (let f = 0; f < 6; f++) {
        if (f !== x && f !== y) {
          pRes ^= out[f][b];
          qRes ^= gfMul(GF_EXP[f], out[f][b]);
        }
      }
      const dy = gfMul(qRes ^ gfMul(ax, pRes), invDenom);
      const dx = pRes ^ dy;
      out[x][b] = dx;
      out[y][b] = dy;
    }
  }

  return {
    faces: [
      bytes5ToBigint33(out[0]),
      bytes5ToBigint33(out[1]),
      bytes5ToBigint33(out[2]),
      bytes5ToBigint33(out[3]),
      bytes5ToBigint33(out[4]),
      bytes5ToBigint33(out[5]),
    ],
    erasedIndices: [
      ...erasedData,
      ...(pMissing ? [6] : []),
      ...(qMissing ? [7] : []),
    ],
  };
}

export interface Cube6FErasureCodeword {
  readonly id: string;
  readonly positiveShards8: Uint8Array[]; // 6 caras + P + Q (5 B cada una = 40 B)
  readonly negativeShards8: Uint8Array[]; // 6 caras + P + Q (5 B cada una = 40 B)
  readonly dataBytesPerPlane: 30;
  readonly parityBytesPerPlane: 10;
  readonly totalBytesBothPlanes: 80;
  readonly overheadPct: 33.33; // 2 caras paridad / 6 caras datos
  readonly maxToleratedLostFaces: 2;
}

export function encodeCube6FErasure8x6(
  mirrorCube: ConjugateMirrorCubeState,
): Cube6FErasureCodeword {
  return {
    id: mirrorCube.cube.id,
    positiveShards8: encodePlane6x33Rs8x6(mirrorCube.cube.faces33),
    negativeShards8: encodePlane6x33Rs8x6(mirrorCube.negativeFaces33),
    dataBytesPerPlane: 30,
    parityBytesPerPlane: 10,
    totalBytesBothPlanes: 80,
    overheadPct: 33.33,
    maxToleratedLostFaces: 2,
  };
}

export function reconstructCube6FFromErasures(
  id: string,
  posShardsWithNulls: readonly (Uint8Array | null)[],
  negShardsWithNulls: readonly (Uint8Array | null)[],
): {
  cube: ConjugateMirrorCubeState;
  posErasedIndices: number[];
  negErasedIndices: number[];
} {
  const pos = reconstructPlane6x33Rs8x6(posShardsWithNulls);
  const neg = reconstructPlane6x33Rs8x6(negShardsWithNulls);
  return {
    cube: createConjugateMirrorCube(id, pos.faces, neg.faces),
    posErasedIndices: pos.erasedIndices,
    negErasedIndices: neg.erasedIndices,
  };
}



