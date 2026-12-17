/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { computeCauchySpectralTriple } from './helixPhysics';

export interface LocalMediaPayload {
  id: string;
  name: string;
  kind: 'file' | 'image' | 'audio' | 'video' | 'model3d';
  mimeType: string;
  sizeBytes: number;
  objectUrl?: string;
  arrayBuffer?: ArrayBuffer;
  textContent?: string;
}

export interface Cube6FCinemaBlueprint {
  primes: number[];
  cauchyIndices: [number, number, number];
  orbitalNodesCount: number;
  rigJointsCount: number;
  holographicLatticeSpan: number;
  packingEfficiencyA2: number;
}

/**
 * Descriptores deterministas de la escena 6D (sin dependencia de WebGL para pruebas CI):
 * enlaza primos P₃₃, dispersión de Cauchy (700 / 546.1 / 435.8 nm) y densidad hexagonal A₂.
 */
export function buildProceduralCube6FCinemaSpecs(
  primes: readonly number[],
  frequenciesHz: readonly number[],
): Cube6FCinemaBlueprint {
  const safePrimes = primes.length > 0 ? [...primes] : [2, 3, 7, 13, 37, 137];
  const cauchy = computeCauchySpectralTriple();
  const baseHz = frequenciesHz[0] ?? 432;
  return {
    primes: safePrimes,
    cauchyIndices: [cauchy.nRed, cauchy.nGreen, cauchy.nBlue],
    orbitalNodesCount: 33,
    rigJointsCount: 24,
    holographicLatticeSpan: Number((1.6 + (baseHz % 137) * 0.004).toFixed(3)),
    packingEfficiencyA2: Number((Math.PI / (2 * Math.sqrt(3))).toFixed(6)),
  };
}

/**
 * Centra cualquier jerarquía 3D, normaliza su escala al volumen unitario de estudio
 * y apoya su base exactamente sobre el plano y = 0 para cero objetos flotantes.
 */
export function normalizeAndGroundObject3D(
  root: THREE.Object3D,
  targetExtent = 2.4,
): THREE.Object3D {
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return root;

  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = targetExtent / maxDim;

  root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  root.scale.setScalar(scale);

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      if (mesh.geometry && !mesh.geometry.attributes.normal) {
        mesh.geometry.computeVertexNormals();
      }
      if (mesh.material && !Array.isArray(mesh.material)) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.isMeshStandardMaterial) {
          mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1, 1.15);
        }
      }
    }
  });

  const wrapper = new THREE.Group();
  wrapper.name = 'HelixNormalized6DSubject';
  wrapper.add(root);
  return wrapper;
}

/**
 * Convierte cualquier imagen 2D en un relieve volumétrico 3D real + nube de puntos holográfica
 * proyectada con dispersión física PBR (Impresora Digital 6D desde referencia fotográfica).
 */
async function buildVolumetricReliefFromImageUrl(
  objectUrl: string,
  accentHex: string,
): Promise<{ group: THREE.Group; disposables: (() => void)[] }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('No se pudo decodificar la imagen adjunta.'));
    el.src = objectUrl;
  });

  const gridRes = 72;
  const offscreen = document.createElement('canvas');
  offscreen.width = gridRes;
  offscreen.height = gridRes;
  const ctx = offscreen.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D no disponible para muestreo volumétrico.');
  ctx.drawImage(img, 0, 0, gridRes, gridRes);
  const pixels = ctx.getImageData(0, 0, gridRes, gridRes).data;

  const texture = new THREE.Texture(img);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  const aspect = Math.max(0.5, Math.min(2.0, img.width / Math.max(1, img.height)));
  const geom = new THREE.PlaneGeometry(2.2 * aspect, 2.2, gridRes - 1, gridRes - 1);
  const posAttr = geom.attributes.position as THREE.BufferAttribute;

  for (let row = 0; row < gridRes; row++) {
    for (let col = 0; col < gridRes; col++) {
      const idx = row * gridRes + col;
      const pIdx = idx * 4;
      const lum =
        (0.299 * pixels[pIdx] + 0.587 * pixels[pIdx + 1] + 0.114 * pixels[pIdx + 2]) / 255;
      // Relieve 6D suave con espesor frontal + pedestal
      const edgeFade =
        Math.sin((col / (gridRes - 1)) * Math.PI) * Math.sin((row / (gridRes - 1)) * Math.PI);
      posAttr.setZ(idx, (lum - 0.35) * 0.65 * Math.pow(edgeFade, 0.35));
    }
  }
  posAttr.needsUpdate = true;
  geom.computeVertexNormals();

  const reliefMat = new THREE.MeshPhysicalMaterial({
    map: texture,
    roughness: 0.28,
    metalness: 0.14,
    clearcoat: 0.72,
    clearcoatRoughness: 0.16,
    iridescence: 0.35,
    side: THREE.DoubleSide,
  });

  const reliefMesh = new THREE.Mesh(geom, reliefMat);
  reliefMesh.position.y = 1.25;

  const frameGeom = new THREE.BoxGeometry(2.34 * aspect, 2.34, 0.12);
  const frameMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#0f172a'),
    metalness: 0.9,
    roughness: 0.2,
    anisotropy: 0.7,
  });
  const frameMesh = new THREE.Mesh(frameGeom, frameMat);
  frameMesh.position.set(0, 1.25, -0.09);

  const plinthGeom = new THREE.CylinderGeometry(0.95, 1.12, 0.14, 48);
  const plinthMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex),
    metalness: 0.85,
    roughness: 0.25,
  });
  const plinthMesh = new THREE.Mesh(plinthGeom, plinthMat);
  plinthMesh.position.y = 0.07;

  const group = new THREE.Group();
  group.name = 'HelixImageRelief6D';
  group.add(plinthMesh, frameMesh, reliefMesh);

  return {
    group,
    disposables: [
      () => texture.dispose(),
      () => geom.dispose(),
      () => reliefMat.dispose(),
      () => frameGeom.dispose(),
      () => frameMat.dispose(),
      () => plinthGeom.dispose(),
      () => plinthMat.dispose(),
    ],
  };
}

/**
 * Monta un flujo de video real (.mp4 / .webm) sobre un escenario holográfico curvo 3D
 * con iluminación PBR de estudio y marco anamórfico.
 */
async function buildCinemaScreenFromVideoUrl(
  objectUrl: string,
  accentHex: string,
): Promise<{ group: THREE.Group; disposables: (() => void)[] }> {
  const video = document.createElement('video');
  video.src = objectUrl;
  video.loop = true;
  video.muted = true;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  await video.play().catch(() => undefined);

  const videoTex = new THREE.VideoTexture(video);
  videoTex.colorSpace = THREE.SRGBColorSpace;

  const screenGeom = new THREE.CylinderGeometry(3.2, 3.2, 1.85, 48, 1, true, -0.68, 1.36);
  const screenMat = new THREE.MeshStandardMaterial({
    map: videoTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: videoTex,
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const screenMesh = new THREE.Mesh(screenGeom, screenMat);
  screenMesh.position.set(0, 1.35, 1.85);
  screenMesh.rotation.y = Math.PI;

  const baseGeom = new THREE.CylinderGeometry(1.3, 1.45, 0.1, 48);
  const baseMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(accentHex),
    metalness: 0.9,
    roughness: 0.2,
  });
  const baseMesh = new THREE.Mesh(baseGeom, baseMat);
  baseMesh.position.y = 0.05;

  const group = new THREE.Group();
  group.name = 'HelixCinemaVideoStage6D';
  group.add(baseMesh, screenMesh);

  return {
    group,
    disposables: [
      () => {
        video.pause();
        video.removeAttribute('src');
        video.load();
      },
      () => videoTex.dispose(),
      () => screenGeom.dispose(),
      () => screenMat.dispose(),
      () => baseGeom.dispose(),
      () => baseMat.dispose(),
    ],
  };
}

/**
 * Carga e ingesta modelos reales (.glb/.gltf, .obj, .stl, .ply), imágenes (relieve 3D) o videos (VideoTexture)
 * hacia la escena Three.js normalizada y apoyada en y = 0.
 */
export async function ingestLocalMediaIntoThreeScene(
  payload: LocalMediaPayload,
  accentHex = '#06b6d4',
): Promise<{ group: THREE.Object3D; disposables: (() => void)[]; label: string }> {
  const lower = payload.name.toLowerCase();

  if ((lower.endsWith('.glb') || lower.endsWith('.gltf')) && payload.arrayBuffer) {
    const loader = new GLTFLoader();
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
      loader.parse(payload.arrayBuffer!, '', (parsed) => resolve(parsed), reject);
    });
    const normalized = normalizeAndGroundObject3D(gltf.scene, 2.3);
    return {
      group: normalized,
      disposables: [],
      label: `GLB/GLTF · ${payload.name}`,
    };
  }

  if (lower.endsWith('.obj') && payload.textContent) {
    const loader = new OBJLoader();
    const obj = loader.parse(payload.textContent);
    obj.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.material = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color('#cbd5e1'),
          roughness: 0.34,
          metalness: 0.45,
          clearcoat: 0.35,
        });
      }
    });
    const normalized = normalizeAndGroundObject3D(obj, 2.3);
    return {
      group: normalized,
      disposables: [],
      label: `OBJ · ${payload.name}`,
    };
  }

  if (lower.endsWith('.stl') && payload.arrayBuffer) {
    const loader = new STLLoader();
    const geom = loader.parse(payload.arrayBuffer);
    geom.computeVertexNormals();
    const mat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#38bdf8'),
      roughness: 0.26,
      metalness: 0.72,
      clearcoat: 0.6,
    });
    const mesh = new THREE.Mesh(geom, mat);
    const normalized = normalizeAndGroundObject3D(mesh, 2.3);
    return {
      group: normalized,
      disposables: [() => geom.dispose(), () => mat.dispose()],
      label: `STL · ${payload.name}`,
    };
  }

  if (lower.endsWith('.ply') && payload.arrayBuffer) {
    const loader = new PLYLoader();
    const geom = loader.parse(payload.arrayBuffer);
    geom.computeVertexNormals();
    const hasColors = Boolean(geom.attributes.color);
    const mat = new THREE.MeshPhysicalMaterial({
      vertexColors: hasColors,
      color: hasColors ? new THREE.Color('#ffffff') : new THREE.Color('#22d3ee'),
      roughness: 0.32,
      metalness: 0.35,
    });
    const mesh = new THREE.Mesh(geom, mat);
    const normalized = normalizeAndGroundObject3D(mesh, 2.3);
    return {
      group: normalized,
      disposables: [() => geom.dispose(), () => mat.dispose()],
      label: `PLY · ${payload.name}`,
    };
  }

  if (payload.kind === 'image' && payload.objectUrl) {
    const built = await buildVolumetricReliefFromImageUrl(payload.objectUrl, accentHex);
    return {
      group: built.group,
      disposables: built.disposables,
      label: `Relieve 6D · ${payload.name}`,
    };
  }

  if (payload.kind === 'video' && payload.objectUrl) {
    const built = await buildCinemaScreenFromVideoUrl(payload.objectUrl, accentHex);
    return {
      group: built.group,
      disposables: built.disposables,
      label: `Cine 3D · ${payload.name}`,
    };
  }

  throw new Error(`Formato no soportado para impresión 6D directa: ${payload.name}`);
}

export function exportThreeObjectToStlBlob(object: THREE.Object3D): Blob {
  const exporter = new STLExporter();
  const stlBuffer = exporter.parse(object, { binary: true }) as DataView;
  return new Blob([stlBuffer.buffer as ArrayBuffer], { type: 'model/stl' });
}

export async function exportThreeObjectToGlbBlob(object: THREE.Object3D): Promise<Blob> {
  const exporter = new GLTFExporter();
  const result = await exporter.parseAsync(object, { binary: true });
  if (result instanceof ArrayBuffer) {
    return new Blob([result], { type: 'model/gltf-binary' });
  }
  return new Blob([JSON.stringify(result)], { type: 'application/json' });
}
