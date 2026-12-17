/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { createProceduralPbrTextureSet } from './helixPhotorealCinema';

export interface HyperAnatomyLanguageSpec {
  sculptResolution: [number, number];
  sssScatterRgb: [number, number, number];
  corneaIor: number;
  irisHex: string;
  hairStrandsCount: number;
  handFingersPerHand: number;
  blinkIntervalSec: number;
}

export function buildHyperAnatomyLanguageSpec(
  primes: readonly number[],
  accentHex = '#06b6d4',
): HyperAnatomyLanguageSpec {
  const p0 = primes[0] ?? 2;
  const irisPalette = ['#0ea5e9', '#38bdf8', '#10b981', '#d97706', '#6366f1'];
  const irisHex = accentHex.startsWith('#')
    ? accentHex
    : irisPalette[p0 % irisPalette.length];

  return {
    sculptResolution: [72, 64],
    sssScatterRgb: [0.92, 0.28, 0.16],
    corneaIor: 1.4,
    irisHex,
    hairStrandsCount: 28,
    handFingersPerHand: 5,
    blinkIntervalSec: Number((3.4 + (p0 % 7) * 0.25).toFixed(2)),
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussianKernel(dx: number, dy: number, sx: number, sy: number): number {
  return Math.exp(-((dx * dx) / (2 * sx * sx) + (dy * dy) / (2 * sy * sy)));
}

/**
 * Esculpe analíticamente una cabeza humana cinematográfica de alta densidad (72x64)
 * con bóveda craneal, cuencas orbitales, pómulos cigomáticos, puente/aletas nasales,
 * filtrum, labios con arco de Cupido y mandíbula esculpida.
 */
export function createSculptedHumanHeadGeometry(): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(0.168, 72, 64);
  const pos = geom.attributes.position as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    // Normalizar coordenadas anatómicas aproximadas [-1..1]
    const nx = x / 0.168;
    const ny = y / 0.168;
    const nz = z / 0.168;
    const frontWeight = smoothstep(0.05, 0.72, nz);

    // 1. Proporción craneal + estrechamiento mandibular inferior
    x *= 0.87;
    y *= 1.15;
    z *= 1.02;

    if (ny < 0.05) {
      const jawT = smoothstep(0.05, -0.95, ny);
      const frontChin = smoothstep(-0.1, 0.8, nz);
      // Mandíbula angular que converge hacia el mentón
      x *= 1.0 - jawT * (0.28 + frontChin * 0.2);
      z *= 1.0 - jawT * (0.14 - frontChin * 0.08);
    }

    // Estrechamiento sutil en sienes
    const temple = gaussianKernel(Math.abs(nx) - 0.72, ny - 0.25, 0.22, 0.25);
    x *= 1.0 - temple * 0.07;

    // 2. Cuencas orbitales reales para alojar globos oculares sin salirse
    if (frontWeight > 0) {
      const eyeL = gaussianKernel(nx + 0.31, ny - 0.08, 0.17, 0.13);
      const eyeR = gaussianKernel(nx - 0.31, ny - 0.08, 0.17, 0.13);
      const socketDepth = (eyeL + eyeR) * frontWeight;
      z -= socketDepth * 0.028;

      // Arco supraorbital (cejas)
      const browL = gaussianKernel(nx + 0.3, ny - 0.22, 0.18, 0.07);
      const browR = gaussianKernel(nx - 0.3, ny - 0.22, 0.18, 0.07);
      z += (browL + browR) * frontWeight * 0.015;

      // Pómulos cigomáticos esculpidos
      const cheekL = gaussianKernel(nx + 0.44, ny + 0.1, 0.2, 0.15);
      const cheekR = gaussianKernel(nx - 0.44, ny + 0.1, 0.2, 0.15);
      z += (cheekL + cheekR) * frontWeight * 0.017;
      x += Math.sign(nx) * (cheekL + cheekR) * frontWeight * 0.008;

      // Puente nasal, punta y aletas nasales
      const noseBridge = gaussianKernel(nx, ny - 0.04, 0.095, 0.22);
      const noseTip = gaussianKernel(nx, ny + 0.21, 0.11, 0.095);
      const nostrilL = gaussianKernel(nx + 0.12, ny + 0.23, 0.07, 0.055);
      const nostrilR = gaussianKernel(nx - 0.12, ny + 0.23, 0.07, 0.055);
      z += (noseBridge * 0.022 + noseTip * 0.036 + (nostrilL + nostrilR) * 0.014) * frontWeight;

      // Surco nasolabial / Filtrum + Labio superior e inferior + Hendidura bucal
      const mouthMound = gaussianKernel(nx, ny + 0.43, 0.24, 0.14);
      const upperLip = gaussianKernel(nx, ny + 0.38, 0.16, 0.042);
      const mouthCrease = gaussianKernel(nx, ny + 0.44, 0.18, 0.022);
      const lowerLip = gaussianKernel(nx, ny + 0.5, 0.15, 0.045);
      const chin = gaussianKernel(nx, ny + 0.72, 0.18, 0.13);

      z +=
        (mouthMound * 0.014 +
          upperLip * 0.014 -
          mouthCrease * 0.011 +
          lowerLip * 0.013 +
          chin * 0.022) *
        frontWeight;

      // Sutil depresión bajo el labio inferior (surco mentolabial)
      const mentoLabial = gaussianKernel(nx, ny + 0.59, 0.16, 0.05);
      z -= mentoLabial * frontWeight * 0.009;
    }

    // 3. Occipucio posterior ligeramente redondeado
    if (nz < -0.2) {
      const occiput = gaussianKernel(nx, ny - 0.05, 0.65, 0.55);
      z -= occiput * 0.018;
    }

    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geom.computeVertexNormals();
  return geom;
}

/**
 * Crea material de piel PBR con Subsurface Scattering (SSS) en GLSL inyectado,
 * sombreado wrap vascular (hemoglobina en mejillas/orejas/nariz/labios) y micro-poros.
 */
export function createSubsurfaceSkinMaterial(params: {
  baseColorHex: string;
  sssColorRgb: [number, number, number];
  isCyber: boolean;
  isSoftwareGl?: boolean;
}): { material: THREE.MeshPhysicalMaterial; dispose: () => void } {
  const skinMaps = createProceduralPbrTextureSet(
    params.isCyber ? 'brushed_titanium' : 'dermal_micro',
    89,
    256,
    3,
  );

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(params.baseColorHex),
    roughness: params.isCyber ? 0.22 : 0.42,
    metalness: params.isCyber ? 0.78 : 0.01,
    roughnessMap: skinMaps.roughnessMap,
    bumpMap: skinMaps.bumpMap,
    bumpScale: params.isCyber ? 0.006 : 0.0045,
    sheen: params.isCyber ? 0.15 : 0.52,
    sheenRoughness: 0.48,
    sheenColor: new THREE.Color('#fca5a5'),
    clearcoat: params.isCyber ? 0.55 : 0.16,
    clearcoatRoughness: 0.36,
    ior: 1.4,
    envMapIntensity: 1.2,
  });

  if (!params.isCyber) {
    const [sr, sg, sb] = params.sssColorRgb;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uSssColor = { value: new THREE.Color(sr, sg, sb) };
      shader.vertexShader =
        `varying vec3 vAnatLocalPos;\n` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>\nvAnatLocalPos = position;\n`,
        );

      shader.fragmentShader =
        `uniform vec3 uSssColor;\nvarying vec3 vAnatLocalPos;\n` +
        shader.fragmentShader.replace(
          '#include <lights_fragment_end>',
          `
          #include <lights_fragment_end>
          // Dispersión Subsuperficial (SSS) en ángulos rasantes + rubor dérmico anatómico
          float viewGrazing = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.2);
          float cheekFlush = exp(-pow((abs(vAnatLocalPos.x) - 0.068) / 0.045, 2.0) - pow((vAnatLocalPos.y + 0.015) / 0.045, 2.0));
          float lipZone = exp(-pow(vAnatLocalPos.x / 0.032, 2.0) - pow((vAnatLocalPos.y + 0.082) / 0.018, 2.0)) * smoothstep(0.06, 0.14, vAnatLocalPos.z);
          reflectedLight.directDiffuse += uSssColor * (viewGrazing * 0.18 + cheekFlush * 0.075 + lipZone * 0.16);
          `,
        );
    };
  }

  return {
    material,
    dispose: () => {
      skinMaps.dispose();
      material.dispose();
    },
  };
}

/**
 * Textura procedural de iris humano multicapa (fibras radiales, anillo limbal y pupila)
 */
export function createProceduralIrisTexture(irisHex: string): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;

    ctx.fillStyle = '#f4f0e8'; // Esclerótica natural cálida
    ctx.fillRect(0, 0, size, size);

    // Sombra suave del anillo limbal
    const outerIris = ctx.createRadialGradient(cx, cy, 18, cx, cy, 56);
    outerIris.addColorStop(0, '#090d16');
    outerIris.addColorStop(0.28, irisHex);
    outerIris.addColorStop(0.75, '#0f2942');
    outerIris.addColorStop(0.95, '#091426');
    outerIris.addColorStop(1, 'rgba(244,240,232,0)');
    ctx.fillStyle = outerIris;
    ctx.beginPath();
    ctx.arc(cx, cy, 56, 0, Math.PI * 2);
    ctx.fill();

    // Fibras radiales del estroma del iris
    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2;
      const rIn = 18 + (i % 3) * 2;
      const rOut = 48 + (i % 4) * 1.5;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(56,189,248,0.28)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn);
      ctx.lineTo(cx + Math.cos(a) * rOut, cy + Math.sin(a) * rOut);
      ctx.stroke();
    }

    // Pupila nítida + pequeño punto colimado de profundidad
    ctx.fillStyle = '#030509';
    ctx.beginPath();
    ctx.arc(cx, cy, 17, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Construye una mano anatómica articulada con palma esculpida y 5 dedos segmentados
 */
export function buildArticulatedFiveFingerHand(params: {
  side: -1 | 1;
  skinMat: THREE.Material;
  trackGeom: <T extends THREE.BufferGeometry>(g: T) => T;
}): THREE.Group {
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(
    params.trackGeom(new THREE.BoxGeometry(0.068, 0.082, 0.026)),
    params.skinMat,
  );
  palm.castShadow = true;
  palm.receiveShadow = true;
  hand.add(palm);

  const fingerSpecs = [
    { x: -0.024, len: 0.056, r: 0.0082 },
    { x: -0.008, len: 0.064, r: 0.0084 },
    { x: 0.009, len: 0.06, r: 0.008 },
    { x: 0.025, len: 0.048, r: 0.0072 },
  ];

  for (const f of fingerSpecs) {
    const finger = new THREE.Mesh(
      params.trackGeom(new THREE.CapsuleGeometry(f.r, f.len, 4, 8)),
      params.skinMat,
    );
    finger.position.set(f.x * params.side, -0.044 - f.len * 0.45, 0.005);
    finger.rotation.x = -0.18;
    finger.castShadow = true;
    hand.add(finger);
  }

  // Pulgar opuesto
  const thumb = new THREE.Mesh(
    params.trackGeom(new THREE.CapsuleGeometry(0.009, 0.044, 4, 8)),
    params.skinMat,
  );
  thumb.position.set(-0.042 * params.side, -0.022, 0.018);
  thumb.rotation.z = params.side * 0.55;
  thumb.rotation.x = -0.35;
  thumb.castShadow = true;
  hand.add(thumb);

  return hand;
}
