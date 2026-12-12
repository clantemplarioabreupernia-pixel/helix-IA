/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { HelixSeedProfileId } from '../utils/helixCube6F';

export interface CubeRingNodeView {
  nodeId: string;
  label: string;
  domainProfile: HelixSeedProfileId;
  summary: string;
  primes: number[];
  posFacesHex: [string, string, string, string, string, string];
  negFacesHex: [string, string, string, string, string, string];
  activePositiveBits: number;
  activeNegativeBits: number;
  godelSignature: string;
  cidSha256: string;
  prevCidSha256: string;
  helixScript: string;
  smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
  interferenceWithPrev?: {
    constructiveOverlapCount: number;
    destructiveCancellationCount: number;
    netPhasePolarity: number;
    spectralResonanceScore: number;
  } | null;
}

interface CubeRingLatticeCanvasProps {
  nodes: CubeRingNodeView[];
  selectedNodeId: string | null;
  onSelectNode?: (nodeId: string) => void;
}

const PROFILE_HEX: Record<HelixSeedProfileId, string> = {
  SEED_MASTER: '#38bdf8',
  AUDIO_DSP: '#a78bfa',
  GAME_RENDER_3D: '#f472b6',
  EMBEDDED_CONTROL: '#34d399',
};

const FACE_AXIS_LABELS = ['+X (Cara 0)', '-X (Cara 1)', '+Y (Cara 2)', '-Y (Cara 3)', '+Z (Cara 4)', '-Z (Cara 5)'];

function countHexBits(hex: string): number {
  let v = BigInt('0x' + (hex || '0'));
  let c = 0;
  while (v > 0n) {
    c += Number(v & 1n);
    v >>= 1n;
  }
  return c;
}

// Reutilizables Zero-GC para el bucle WebGL2
const _posColor = new THREE.Color('#38bdf8');
const _negColor = new THREE.Color('#f472b6');
const _neutralColor = new THREE.Color('#64748b');

export function CubeRingLatticeCanvas({
  nodes,
  selectedNodeId,
  onSelectNode,
}: CubeRingLatticeCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const activeNode = useMemo(() => {
    if (selectedNodeId) {
      const found = nodes.find((n) => n.nodeId === selectedNodeId);
      if (found) return found;
    }
    return nodes[0] ?? null;
  }, [nodes, selectedNodeId]);

  const faceStats = useMemo(() => {
    if (!activeNode) return [];
    return FACE_AXIS_LABELS.map((axis, idx) => {
      const posBits = countHexBits(activeNode.posFacesHex[idx] || '0');
      const negBits = countHexBits(activeNode.negFacesHex[idx] || '0');
      return { axis, posBits, negBits };
    });
  }, [activeNode]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(260, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    const domEl = renderer.domElement;
    domEl.style.width = '100%';
    domEl.style.height = '100%';
    domEl.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(domEl);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(0, 2.5, 6.2);

    const controls = new OrbitControls(camera, domEl);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 2.8;
    controls.maxDistance = 12;

    // Iluminación de 3 puntos
    const ambient = new THREE.AmbientLight('#94a3b8', 0.45);
    const keyLight = new THREE.DirectionalLight('#e0f2fe', 1.45);
    keyLight.position.set(4, 6, 5);
    const rimLight = new THREE.DirectionalLight('#f472b6', 0.95);
    rimLight.position.set(-5, -2, -4);
    scene.add(ambient, keyLight, rimLight);

    // 1. Celda Cúbica Espejo Central (6 planos internos con polaridad +/-)
    const centerGroup = new THREE.Group();
    scene.add(centerGroup);

    const wireGeo = new THREE.BoxGeometry(1.52, 1.52, 1.52);
    const wireEdges = new THREE.EdgesGeometry(wireGeo);
    const wireMat = new THREE.LineBasicMaterial({
      color: '#7dd3fc',
      transparent: true,
      opacity: 0.65,
    });
    const cubeFrame = new THREE.LineSegments(wireEdges, wireMat);
    centerGroup.add(cubeFrame);

    const planeGeo = new THREE.PlaneGeometry(1.36, 1.36);
    const faceTransforms: { pos: [number, number, number]; rot: [number, number, number] }[] = [
      { pos: [0.74, 0, 0], rot: [0, Math.PI / 2, 0] },
      { pos: [-0.74, 0, 0], rot: [0, -Math.PI / 2, 0] },
      { pos: [0, 0.74, 0], rot: [-Math.PI / 2, 0, 0] },
      { pos: [0, -0.74, 0], rot: [Math.PI / 2, 0, 0] },
      { pos: [0, 0, 0.74], rot: [0, 0, 0] },
      { pos: [0, 0, -0.74], rot: [0, Math.PI, 0] },
    ];

    const faceMaterials: THREE.MeshPhysicalMaterial[] = [];
    const faceMeshes: THREE.Mesh[] = [];
    for (let f = 0; f < 6; f++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: '#38bdf8',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.35,
        roughness: 0.14,
        metalness: 0.2,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.set(...faceTransforms[f].pos);
      mesh.rotation.set(...faceTransforms[f].rot);
      centerGroup.add(mesh);
      faceMaterials.push(mat);
      faceMeshes.push(mesh);
    }

    // Actualizar colores de las 6 caras acorde al nodo activo
    if (activeNode) {
      for (let f = 0; f < 6; f++) {
        const posBits = countHexBits(activeNode.posFacesHex[f] || '0');
        const negBits = countHexBits(activeNode.negFacesHex[f] || '0');
        const mat = faceMaterials[f];
        if (posBits > negBits) {
          mat.color.copy(_posColor);
          mat.emissive.copy(_posColor);
        } else if (negBits > posBits) {
          mat.color.copy(_negColor);
          mat.emissive.copy(_negColor);
        } else {
          mat.color.copy(_neutralColor);
          mat.emissive.copy(_neutralColor);
        }
        const totalRatio = Math.min(1, (posBits + negBits) / 14);
        mat.opacity = 0.24 + totalRatio * 0.48;
        mat.emissiveIntensity = 0.18 + totalRatio * 0.65;
      }
    }

    // 2. Anillo Geodésico exterior con todos los nodos persistentes
    const ringGroup = new THREE.Group();
    scene.add(ringGroup);

    const ringRadius = 2.65;
    const torusGeo = new THREE.TorusGeometry(ringRadius, 0.015, 12, 96);
    const torusMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.35,
    });
    const ringTrack = new THREE.Mesh(torusGeo, torusMat);
    ringTrack.rotation.x = Math.PI / 2;
    ringGroup.add(ringTrack);

    const satBoxGeo = new THREE.BoxGeometry(0.32, 0.32, 0.32);
    const satMeshes: THREE.Mesh[] = [];
    const satMaterials: THREE.MeshPhysicalMaterial[] = [];
    const count = Math.max(1, nodes.length);

    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const angle = (i / count) * Math.PI * 2;
      const isSelected = activeNode?.nodeId === node.nodeId;
      const hex = PROFILE_HEX[node.domainProfile] || '#38bdf8';
      const satMat = new THREE.MeshPhysicalMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: isSelected ? 1.15 : 0.42,
        roughness: 0.18,
        metalness: 0.3,
        clearcoat: 0.9,
      });
      const satMesh = new THREE.Mesh(satBoxGeo, satMat);
      satMesh.position.set(
        Math.cos(angle) * ringRadius,
        Math.sin(angle * 2) * 0.18,
        Math.sin(angle) * ringRadius,
      );
      satMesh.scale.setScalar(isSelected ? 1.38 : 0.92);
      ringGroup.add(satMesh);
      satMeshes.push(satMesh);
      satMaterials.push(satMat);
    }

    // 3. Nube LiDAR holográfica ecuatorial preasignada
    const lidarCount = 198;
    const lidarPositions = new Float32Array(lidarCount * 3);
    for (let i = 0; i < lidarCount; i++) {
      const phi = i * 2.399963229728653;
      const rad = 1.65 + (i % 6) * 0.19;
      lidarPositions[i * 3] = Math.cos(phi) * rad;
      lidarPositions[i * 3 + 1] = ((i % 11) - 5) * 0.085;
      lidarPositions[i * 3 + 2] = Math.sin(phi) * rad;
    }
    const lidarGeo = new THREE.BufferGeometry();
    lidarGeo.setAttribute('position', new THREE.BufferAttribute(lidarPositions, 3));
    const lidarMat = new THREE.PointsMaterial({
      color: '#7dd3fc',
      size: 0.045,
      transparent: true,
      opacity: 0.72,
    });
    const lidarPoints = new THREE.Points(lidarGeo, lidarMat);
    ringGroup.add(lidarPoints);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    domEl.addEventListener('webglcontextlost', onContextLost);
    domEl.addEventListener('webglcontextrestored', onContextRestored);

    const resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(240, Math.floor(entry.contentRect.width));
        const h = Math.max(220, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObs.observe(container);

    let rafId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let elapsed = 0;

    // Bucle de renderizado estrictamente Zero-GC
    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      elapsed += dt;

      centerGroup.rotation.y += dt * 0.42;
      centerGroup.rotation.x = Math.sin(elapsed * 0.55) * 0.18;
      ringGroup.rotation.y -= dt * 0.16;
      lidarPoints.rotation.y += dt * 0.25;

      for (let i = 0; i < satMeshes.length; i++) {
        satMeshes[i].rotation.y += dt * 0.85;
        satMeshes[i].rotation.x += dt * 0.45;
      }

      controls.update();
      renderer.render(scene, camera);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      domEl.removeEventListener('webglcontextlost', onContextLost);
      domEl.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      wireGeo.dispose();
      wireEdges.dispose();
      wireMat.dispose();
      planeGeo.dispose();
      faceMaterials.forEach((m) => m.dispose());
      torusGeo.dispose();
      torusMat.dispose();
      satBoxGeo.dispose();
      satMaterials.forEach((m) => m.dispose());
      lidarGeo.dispose();
      lidarMat.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, [nodes, activeNode]);

  return (
    <div className="space-y-3">
      <div className="relative h-72 w-full overflow-hidden rounded-xl border border-white/15 bg-[#030612]">
        <div ref={containerRef} className="h-full w-full" />
        {contextLost && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/85 text-xs text-amber-300">
            Contexto WebGL2 pausado; restaurando escena geodésica…
          </div>
        )}
        <div className="pointer-events-none absolute left-3 top-2.5 flex items-center gap-3 text-[11px] font-mono text-slate-300">
          <span className="text-sky-300">+Ψ Reflexión Directa</span>
          <span className="text-pink-300">−Ψ* Conjugada</span>
          <span className="text-slate-400">3¹⁹⁸ ≈ 2.951×10⁹⁴ estados/celda</span>
        </div>
      </div>

      {/* Selector rápido de nodos del anillo e inspección de las 6 caras espejo */}
      {nodes.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {nodes.map((n) => {
            const selected = activeNode?.nodeId === n.nodeId;
            return (
              <button
                key={n.nodeId}
                type="button"
                onClick={() => onSelectNode?.(n.nodeId)}
                className={`rounded-lg border px-2.5 py-1 text-left text-[11px] transition-colors ${
                  selected
                    ? 'border-sky-400/60 bg-sky-500/20 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/10'
                }`}
              >
                <span className="font-medium">{n.label.slice(0, 28)}</span>
                <span className="ml-1.5 font-mono text-[10px] text-sky-300">
                  +{n.activePositiveBits}/−{n.activeNegativeBits}b
                </span>
              </button>
            );
          })}
        </div>
      )}

      {activeNode && (
        <div className="helix-glass-subtle rounded-xl p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div>
              <div className="font-semibold text-white">{activeNode.label}</div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                CID {activeNode.cidSha256.slice(0, 14)}… · Primos P₃₃=[{activeNode.primes.join(',')}]
              </div>
            </div>
            {activeNode.interferenceWithPrev && (
              <div className="font-mono text-[11px] text-emerald-300">
                Interferometría anillo: +{activeNode.interferenceWithPrev.constructiveOverlapCount} / −
                {activeNode.interferenceWithPrev.destructiveCancellationCount} (ρ=
                {activeNode.interferenceWithPrev.spectralResonanceScore})
              </div>
            )}
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
            {faceStats.map((fs) => (
              <div
                key={fs.axis}
                className="rounded-lg border border-white/10 bg-black/25 px-2.5 py-1.5 font-mono text-[10px]"
              >
                <div className="text-slate-300">{fs.axis}</div>
                <div className="mt-0.5 flex items-center justify-between">
                  <span className="text-sky-300">+Ψ {fs.posBits}/33</span>
                  <span className="text-pink-300">−Ψ* {fs.negBits}/33</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
