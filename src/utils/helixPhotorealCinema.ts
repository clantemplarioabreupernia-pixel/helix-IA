/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { computeCauchySpectralTriple } from './helixPhysics';

export type PbrSurfaceMaterialKind =
  | 'obsidian_slate'
  | 'brushed_titanium'
  | 'woven_suit'
  | 'dermal_micro';

export interface PhotorealCinemaLanguageSpec {
  exposureEv: number;
  keyKelvin: number;
  rimKelvin: number;
  anamorphicDispersion: number;
  vignetteStrength: number;
  filmGrainAmount: number;
  volumetricFogDensity: number;
  bloomStrength: number;
  bloomThreshold: number;
  cauchyTriple: [number, number, number];
}

/**
 * Calcula determinísticamente los parámetros ópticos y cinematográficos
 * desde el subanillo primo P₃₃ (sin azar externo ni floats inestables).
 */
export function buildPhotorealCinemaLanguageSpec(
  primes: readonly number[],
  baseFreqHz = 432,
): PhotorealCinemaLanguageSpec {
  const cauchy = computeCauchySpectralTriple();
  const p0 = primes[0] ?? 2;
  const p1 = primes[1] ?? 7;
  const harmonicOffset = ((p0 * 13 + p1 * 7 + Math.round(baseFreqHz)) % 33) / 33;

  return {
    exposureEv: Number((1.14 + harmonicOffset * 0.14).toFixed(3)),
    keyKelvin: 5400,
    rimKelvin: 8200,
    anamorphicDispersion: Number((0.0022 + harmonicOffset * 0.0011).toFixed(5)),
    vignetteStrength: 0.34,
    filmGrainAmount: 0.022,
    volumetricFogDensity: 0.036,
    bloomStrength: 0.38,
    bloomThreshold: 0.82,
    cauchyTriple: [cauchy.nRed, cauchy.nGreen, cauchy.nBlue],
  };
}

function hash2D(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);

  const n00 = hash2D(xi, yi, seed);
  const n10 = hash2D(xi + 1, yi, seed);
  const n01 = hash2D(xi, yi + 1, seed);
  const n11 = hash2D(xi + 1, yi + 1, seed);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function fbm2D(x: number, y: number, seed: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amp * smoothNoise(x * freq, y * freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return value / norm;
}

export interface ProceduralPbrMapSet {
  roughnessMap: THREE.DataTexture;
  bumpMap: THREE.DataTexture;
  dispose: () => void;
}

/**
 * Sintetiza pares deterministas (roughnessMap + bumpMap) en memoria para evitar
 * superficies lisas sintéticas y producir micro-reflexiones realistas.
 */
export function createProceduralPbrTextureSet(
  kind: PbrSurfaceMaterialKind,
  seed = 137,
  size = 256,
  repeat = 4,
): ProceduralPbrMapSet {
  const roughBytes = new Uint8Array(size * size * 4);
  const bumpBytes = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      let rVal = 0.5;
      let bVal = 0.5;

      if (kind === 'obsidian_slate') {
        const macro = fbm2D(u * 8, v * 8, seed, 4);
        const micro = fbm2D(u * 26, v * 26, seed + 17, 3);
        // Baldosas sutiles de estudio con micro-charcos especulares (baja rugosidad en zonas pulidas)
        const seamX = Math.min(u * 4 - Math.floor(u * 4), 1 - (u * 4 - Math.floor(u * 4)));
        const seamY = Math.min(v * 4 - Math.floor(v * 4), 1 - (v * 4 - Math.floor(v * 4)));
        const seam = Math.min(seamX, seamY) < 0.018 ? 0.85 : 0.0;
        rVal = Math.min(1, Math.max(0.08, 0.14 + macro * 0.34 + micro * 0.12 + seam * 0.45));
        bVal = Math.min(1, Math.max(0, 0.55 + macro * 0.25 + micro * 0.15 - seam * 0.4));
      } else if (kind === 'brushed_titanium') {
        // Rayado anisotrópico longitudinal
        const streak = fbm2D(u * 6, v * 72, seed + 5, 3);
        const fine = hash2D(x, Math.floor(y / 2), seed + 99) * 0.14;
        rVal = 0.16 + streak * 0.24 + fine;
        bVal = 0.4 + streak * 0.45 + fine * 0.5;
      } else if (kind === 'woven_suit') {
        // Trama cruzada de sastrería fina
        const warp = Math.sin(u * size * 0.85) * 0.5 + 0.5;
        const weft = Math.cos(v * size * 0.85) * 0.5 + 0.5;
        const weave = (warp * 0.5 + weft * 0.5);
        const crease = fbm2D(u * 6, v * 6, seed + 23, 3);
        rVal = 0.58 + weave * 0.22 + crease * 0.12;
        bVal = 0.35 + weave * 0.45 + crease * 0.15;
      } else {
        // Micro-relieve dérmico sutil (poros y variación orgánica)
        const pores = fbm2D(u * 42, v * 42, seed + 41, 3);
        const soft = fbm2D(u * 10, v * 10, seed + 77, 2);
        rVal = 0.36 + pores * 0.22 + soft * 0.1;
        bVal = 0.42 + pores * 0.24;
      }

      const idx = (y * size + x) * 4;
      const rByte = Math.max(0, Math.min(255, Math.round(rVal * 255)));
      const bByte = Math.max(0, Math.min(255, Math.round(bVal * 255)));
      roughBytes[idx] = rByte;
      roughBytes[idx + 1] = rByte;
      roughBytes[idx + 2] = rByte;
      roughBytes[idx + 3] = 255;

      bumpBytes[idx] = bByte;
      bumpBytes[idx + 1] = bByte;
      bumpBytes[idx + 2] = bByte;
      bumpBytes[idx + 3] = 255;
    }
  }

  const roughnessMap = new THREE.DataTexture(roughBytes, size, size, THREE.RGBAFormat);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeat, repeat);
  roughnessMap.needsUpdate = true;

  const bumpMap = new THREE.DataTexture(bumpBytes, size, size, THREE.RGBAFormat);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeat, repeat);
  bumpMap.needsUpdate = true;

  return {
    roughnessMap,
    bumpMap,
    dispose: () => {
      roughnessMap.dispose();
      bumpMap.dispose();
    },
  };
}

/**
 * Hornea un entorno HDR fotográfico real en GPU usando softboxes y ciclorama de estudio
 * a través de PMREMGenerator para reflejos nítidos sobre cristal, titanio y córnea.
 */
export function bakeCinemaLightformerEnvironment(
  renderer: THREE.WebGLRenderer,
  accentHex = '#06b6d4',
): THREE.Texture {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#040710');

  const boxMat = new THREE.MeshBasicMaterial({ color: '#060a14', side: THREE.BackSide });
  const studioShell = new THREE.Mesh(new THREE.BoxGeometry(28, 16, 28), boxMat);
  envScene.add(studioShell);

  // Softbox Principal Cálida (Key 5400K)
  const keyPanelMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.8, 4.4, 3.9) });
  const keyPanel = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 4.5), keyPanelMat);
  keyPanel.position.set(6.5, 4.8, 5.5);
  keyPanel.lookAt(0, 1.2, 0);
  envScene.add(keyPanel);

  // Softbox Rim Fría Cian/Azul (Edge separation)
  const rimCol = new THREE.Color(accentHex).multiplyScalar(3.6);
  const rimPanelMat = new THREE.MeshBasicMaterial({ color: rimCol });
  const rimPanel = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 5.5), rimPanelMat);
  rimPanel.position.set(-7.5, 3.6, -5.2);
  rimPanel.lookAt(0, 1.2, 0);
  envScene.add(rimPanel);

  // Tira Cenital Anamórfica (Overhead Hair/Rim Strip)
  const topStripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 3.6, 4.2) });
  const topStrip = new THREE.Mesh(new THREE.PlaneGeometry(9.0, 1.6), topStripMat);
  topStrip.position.set(0, 7.6, -0.5);
  topStrip.rotation.x = Math.PI / 2;
  envScene.add(topStrip);

  // Rebote Ámbar Suave (Warm Fill)
  const bounceMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.45, 0.85) });
  const bouncePanel = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 3.2), bounceMat);
  bouncePanel.position.set(-5.8, 1.8, 5.8);
  bouncePanel.lookAt(0, 1.1, 0);
  envScene.add(bouncePanel);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTarget = pmrem.fromScene(envScene, 0.025);

  boxMat.dispose();
  studioShell.geometry.dispose();
  keyPanelMat.dispose();
  keyPanel.geometry.dispose();
  rimPanelMat.dispose();
  rimPanel.geometry.dispose();
  topStripMat.dispose();
  topStrip.geometry.dispose();
  bounceMat.dispose();
  bouncePanel.geometry.dispose();
  pmrem.dispose();

  return envTarget.texture;
}

/**
 * Cono volumétrico suave GLSL para simular haces de luz atmosférica ("god rays")
 * sin coste prohibitivo de raymarching.
 */
export function createVolumetricLightCone(params: {
  colorHex: string;
  length: number;
  radius: number;
  opacity?: number;
}): { mesh: THREE.Mesh; dispose: () => void } {
  const geom = new THREE.ConeGeometry(params.radius, params.length, 32, 1, true);
  // Desplazar pivote a la punta del foco
  geom.translate(0, -params.length * 0.5, 0);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(params.colorHex) },
      uOpacity: { value: params.opacity ?? 0.14 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      void main() {
        // vUv.y = 1 en la punta superior, 0 en la base inferior
        float axialFade = smoothstep(0.0, 0.88, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
        float edgeFresnel = pow(abs(dot(normalize(vNormalView), normalize(vViewDir))), 1.65);
        float alpha = axialFade * edgeFresnel * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.Mesh(geom, mat);
  return {
    mesh,
    dispose: () => {
      geom.dispose();
      mat.dispose();
    },
  };
}

/**
 * ShaderPass anamórfico cinematográfico: dispersión radial de Cauchy en bordes,
 * viñeteado óptico calibrado y grano fílmico determinista.
 */
export const HELIX_ANAMORPHIC_LENS_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uDispersion: { value: 0.0026 },
    uVignette: { value: 0.34 },
    uGrain: { value: 0.022 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uDispersion;
    uniform float uVignette;
    uniform float uGrain;
    varying vec2 vUv;

    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);
      vec2 offset = centered * (uDispersion * (0.4 + r2 * 2.8));

      float r = texture2D(tDiffuse, vUv - offset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv + offset).b;
      vec3 col = vec3(r, g, b);

      // Sutil realce de destello horizontal anamórfico en altas luces
      vec3 streakL = texture2D(tDiffuse, vUv - vec2(0.012, 0.0)).rgb;
      vec3 streakR = texture2D(tDiffuse, vUv + vec2(0.012, 0.0)).rgb;
      float hiL = max(0.0, dot(streakL, vec3(0.3, 0.6, 0.1)) - 0.85);
      float hiR = max(0.0, dot(streakR, vec3(0.3, 0.6, 0.1)) - 0.85);
      col += vec3(0.18, 0.68, 0.95) * (hiL + hiR) * 0.22;

      // Viñeteado óptico suave de lente de cine
      float vig = 1.0 - r2 * uVignette * 1.45;
      col *= clamp(vig, 0.45, 1.0);

      // Micro-grano cinematográfico determinista
      float grain = (hash12(vUv * 820.0 + fract(uTime * 0.37)) - 0.5) * uGrain;
      col += grain;

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};
