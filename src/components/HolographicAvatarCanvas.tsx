/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PRIMITIVE_TOKENS } from '../data/runes';
import { getP33Index } from '../utils/helixKernelV2';
import {
  AvatarFacialExpression,
  P33AvatarBlendState,
} from '../utils/helixP33MultimodalSim';

export interface AvatarFormantTensionInput {
  jawOpen: number;
  lipRound: number;
  browLift: number;
  activePhoneme: string;
}

export interface AvatarGradingLutInput {
  name?: string;
  exposure: number;
  contrast: number;
  saturation: number;
  tintHex: string;
  rimHex?: string;
}

interface HolographicAvatarCanvasProps {
  avatarState: P33AvatarBlendState;
  activePrimes: number[];
  isSpeaking: boolean;
  unifiedSingleColorHex?: string | null;
  liveFormantTension?: AvatarFormantTensionInput | null;
  gradingLut?: AvatarGradingLutInput | null;
  onFpsSample?: (fps: number) => void;
  onSelectExpression?: (expr: AvatarFacialExpression) => void;
}

const EXPRESSION_BUTTONS: { id: AvatarFacialExpression; label: string }[] = [
  { id: 'neutral', label: 'Reposo' },
  { id: 'listening', label: 'Escucha' },
  { id: 'thinking', label: 'Pensando' },
  { id: 'verified_smile', label: 'Verificado' },
  { id: 'smt_blocked_alert', label: 'Alerta SMT' },
];

// Reutilizables preasignados (Zero-GC en el bucle de renderizado)
const _scratchColorA = new THREE.Color();
const _scratchColorB = new THREE.Color();
const _scratchEmissive = new THREE.Color();

export function HolographicAvatarCanvas({
  avatarState,
  activePrimes,
  isSpeaking,
  unifiedSingleColorHex = null,
  liveFormantTension = null,
  gradingLut = null,
  onFpsSample,
  onSelectExpression,
}: HolographicAvatarCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const liveStateRef = useRef({
    avatarState,
    activePrimesSet: new Set<number>(activePrimes),
    isSpeaking,
    unifiedSingleColorHex,
    liveFormantTension,
    gradingLut,
    onFpsSample,
    pointerX: 0,
    pointerY: 0,
  });

  useEffect(() => {
    liveStateRef.current.avatarState = avatarState;
    liveStateRef.current.activePrimesSet = new Set<number>(activePrimes);
    liveStateRef.current.isSpeaking = isSpeaking;
    liveStateRef.current.unifiedSingleColorHex = unifiedSingleColorHex;
    liveStateRef.current.liveFormantTension = liveFormantTension;
    liveStateRef.current.gradingLut = gradingLut;
    liveStateRef.current.onFpsSample = onFpsSample;
  }, [
    avatarState,
    activePrimes,
    isSpeaking,
    unifiedSingleColorHex,
    liveFormantTension,
    gradingLut,
    onFpsSample,
  ]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setContextLost(true);
      return;
    }

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = debugInfo
      ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER));
    const isSoftwareGl = /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(
      rendererStr,
    );

    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    );
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = false;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x060b16);
    scene.fog = new THREE.FogExp2(0x060b16, 0.055);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const rect = canvas.getBoundingClientRect();
    const initW = Math.max(300, rect.width || 640);
    const initH = Math.max(300, rect.height || 460);
    renderer.setSize(initW, initH, false);

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 40);
    camera.position.set(0, 0.22, 2.85);

    const controls = new OrbitControls(camera, canvas);
    controls.target.set(0, 0.12, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minDistance = 1.75;
    controls.maxDistance = 4.8;
    controls.minPolarAngle = Math.PI * 0.28;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.minAzimuthAngle = -Math.PI * 0.45;
    controls.maxAzimuthAngle = Math.PI * 0.45;
    controls.update();

    // Iluminación de estudio de 3 puntos + luz hemisférica
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xe0f2fe, 1.7);
    keyLight.position.set(2.2, 2.5, 3.0);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
    fillLight.position.set(-2.5, 0.6, 2.2);
    scene.add(fillLight);

    const rimLight = new THREE.PointLight(0x22d3ee, 2.2, 8, 2);
    rimLight.position.set(0, 1.1, -1.9);
    scene.add(rimLight);

    const holoAuraLight = new THREE.PointLight(0x38bdf8, 1.5, 5, 2);
    holoAuraLight.position.set(0, -0.55, 0.85);
    scene.add(holoAuraLight);

    // Materiales holográficos PBR + seguimiento de geometría para dispose()
    const disposables: { dispose: () => void }[] = [envTarget];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      disposables.push(m);
      return m;
    };

    const skinHoloMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x0f2744,
        emissive: 0x0c4a6e,
        emissiveIntensity: 0.48,
        roughness: 0.24,
        metalness: 0.18,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
        iridescence: 0.7,
        iridescenceIOR: 1.32,
        transparent: true,
        opacity: 0.86,
      }),
    );

    const latticeMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        wireframe: true,
        transparent: true,
        opacity: 0.18,
      }),
    );

    const contourMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7dd3fc,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.85,
        roughness: 0.2,
        metalness: 0.6,
      }),
    );

    const lipMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.95,
        roughness: 0.18,
        metalness: 0.35,
      }),
    );

    const scleraMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xe0f2fe,
        emissive: 0x082f49,
        emissiveIntensity: 0.28,
        roughness: 0.12,
        metalness: 0.05,
        clearcoat: 1.0,
      }),
    );

    const irisMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 1.4,
        roughness: 0.15,
        metalness: 0.4,
      }),
    );

    const pupilMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0x020617,
      }),
    );

    const eyelidMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x16385e,
        emissive: 0x075985,
        emissiveIntensity: 0.36,
        roughness: 0.28,
        metalness: 0.25,
        transparent: true,
        opacity: 0.92,
      }),
    );

    const browMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xbae6fd,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.0,
        roughness: 0.25,
        metalness: 0.5,
      }),
    );

    // Raíz del Avatar Holográfico
    const avatarRoot = new THREE.Group();
    scene.add(avatarRoot);

    // 1. Pedestal emisor inferior + anillos de proyección holográfica
    const plinthBase = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.72, 0.88, 0.09, 48)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          emissive: 0x082f49,
          emissiveIntensity: 0.35,
          roughness: 0.3,
          metalness: 0.78,
        }),
      ),
    );
    plinthBase.position.y = -0.82;
    avatarRoot.add(plinthBase);

    const emitterRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.68, 0.014, 16, 64)),
      contourMat,
    );
    emitterRing.rotation.x = Math.PI / 2;
    emitterRing.position.y = -0.76;
    avatarRoot.add(emitterRing);

    // 2. Cuello y hombros claviculares estilizados
    const neck = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.21, 0.26, 0.44, 32)),
      skinHoloMat,
    );
    neck.position.set(0, -0.45, -0.04);
    avatarRoot.add(neck);

    const collarArc = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.46, 0.024, 16, 48, Math.PI * 1.25)),
      contourMat,
    );
    collarArc.rotation.x = Math.PI * 0.45;
    collarArc.rotation.z = -Math.PI * 0.12;
    collarArc.position.set(0, -0.64, 0.02);
    avatarRoot.add(collarArc);

    const shoulderLeft = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.11, 0.34, 8, 16)),
      skinHoloMat,
    );
    shoulderLeft.rotation.z = Math.PI * 0.42;
    shoulderLeft.position.set(-0.34, -0.67, -0.04);
    avatarRoot.add(shoulderLeft);

    const shoulderRight = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.11, 0.34, 8, 16)),
      skinHoloMat,
    );
    shoulderRight.rotation.z = -Math.PI * 0.42;
    shoulderRight.position.set(0.34, -0.67, -0.04);
    avatarRoot.add(shoulderRight);

    // 3. Cabeza y Cráneo Compuesto (con deformación anatómica sutil para pómulos y frente)
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.14, 0);
    avatarRoot.add(headPivot);

    const craniumGeo = trackGeo(new THREE.SphereGeometry(0.49, 36, 28));
    const posAttr = craniumGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      let x = posAttr.getX(i);
      let y = posAttr.getY(i);
      let z = posAttr.getZ(i);
      // Proporciones craneofaciales: más alto que ancho, frente definida y pómulos esculpidos
      x *= 0.87;
      y *= 1.12;
      z *= 0.94;
      if (y < -0.15 && z > 0.05) {
        // Estrechar suavemente hacia la parte baja del rostro
        const t = Math.min(1, (-0.15 - y) / 0.35);
        x *= 1 - t * 0.22;
      }
      if (Math.abs(x) > 0.18 && Math.abs(x) < 0.34 && y > -0.1 && y < 0.08 && z > 0.18) {
        // Pómulos suaves
        z += 0.032;
      }
      posAttr.setXYZ(i, x, y, z);
    }
    craniumGeo.computeVertexNormals();

    const craniumMesh = new THREE.Mesh(craniumGeo, skinHoloMat);
    headPivot.add(craniumMesh);

    const craniumLattice = new THREE.Mesh(craniumGeo, latticeMat);
    craniumLattice.scale.setScalar(1.012);
    headPivot.add(craniumLattice);

    // Sienes / Auriculares de fase laterales
    const earGeo = trackGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.045, 24));
    const leftEar = new THREE.Mesh(earGeo, contourMat);
    leftEar.rotation.z = Math.PI / 2;
    leftEar.position.set(-0.44, 0.02, -0.04);
    headPivot.add(leftEar);

    const rightEar = new THREE.Mesh(earGeo, contourMat);
    rightEar.rotation.z = Math.PI / 2;
    rightEar.position.set(0.44, 0.02, -0.04);
    headPivot.add(rightEar);

    // Puente nasal y punta nasal refinados
    const noseBridge = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.032, 0.14, 8, 12)),
      skinHoloMat,
    );
    noseBridge.position.set(0, -0.01, 0.455);
    noseBridge.rotation.x = -0.22;
    headPivot.add(noseBridge);

    const noseTip = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.036, 16, 12)),
      contourMat,
    );
    noseTip.scale.set(1.0, 0.8, 0.9);
    noseTip.position.set(0, -0.095, 0.49);
    headPivot.add(noseTip);

    // 4. Mandíbula articulada + Mentón
    const jawPivot = new THREE.Group();
    jawPivot.position.set(0, -0.18, 0.06);
    headPivot.add(jawPivot);

    const chinMesh = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.24, 24, 18)),
      skinHoloMat,
    );
    chinMesh.scale.set(1.05, 0.85, 0.95);
    chinMesh.position.set(0, -0.17, 0.21);
    jawPivot.add(chinMesh);

    const jawRim = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.27, 0.01, 12, 36, Math.PI * 0.95)),
      contourMat,
    );
    jawRim.rotation.x = Math.PI * 0.56;
    jawRim.rotation.z = -Math.PI * 0.025;
    jawRim.position.set(0, -0.19, 0.13);
    jawPivot.add(jawRim);

    // 5. Labios superior e inferior articulados + comisuras para expresiones de sonrisa/alerta
    const upperLipGroup = new THREE.Group();
    upperLipGroup.position.set(0, -0.19, 0.435);
    headPivot.add(upperLipGroup);

    const upperLip = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.016, 0.125, 8, 14)),
      lipMat,
    );
    upperLip.rotation.z = Math.PI / 2;
    upperLipGroup.add(upperLip);

    const lowerLipGroup = new THREE.Group();
    lowerLipGroup.position.set(0, -0.042, 0.365);
    jawPivot.add(lowerLipGroup);

    const lowerLip = new THREE.Mesh(
      trackGeo(new THREE.CapsuleGeometry(0.017, 0.11, 8, 14)),
      lipMat,
    );
    lowerLip.rotation.z = Math.PI / 2;
    lowerLipGroup.add(lowerLip);

    const cornerGeo = trackGeo(new THREE.SphereGeometry(0.016, 12, 10));
    const mouthCornerLeft = new THREE.Mesh(cornerGeo, lipMat);
    mouthCornerLeft.position.set(-0.088, -0.205, 0.41);
    headPivot.add(mouthCornerLeft);

    const mouthCornerRight = new THREE.Mesh(cornerGeo, lipMat);
    mouthCornerRight.position.set(0.088, -0.205, 0.41);
    headPivot.add(mouthCornerRight);

    // 6. Ojos con Iris P_33, Pupilas, Seguimiento Visual y Párpados para Parpadeo
    interface EyeRig {
      root: THREE.Group;
      gazePivot: THREE.Group;
      upperLid: THREE.Mesh;
      lowerLid: THREE.Mesh;
    }

    const buildEyeRig = (xOffset: number): EyeRig => {
      const root = new THREE.Group();
      root.position.set(xOffset, 0.09, 0.385);
      headPivot.add(root);

      const gazePivot = new THREE.Group();
      root.add(gazePivot);

      const sclera = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.068, 22, 18)),
        scleraMat,
      );
      gazePivot.add(sclera);

      const iris = new THREE.Mesh(
        trackGeo(new THREE.TorusGeometry(0.032, 0.011, 12, 28)),
        irisMat,
      );
      iris.position.z = 0.056;
      gazePivot.add(iris);

      const pupil = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.022, 16, 12)),
        pupilMat,
      );
      pupil.position.z = 0.055;
      gazePivot.add(pupil);

      const upperLid = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)),
        eyelidMat,
      );
      upperLid.rotation.x = -0.95; // Abierto en reposo
      root.add(upperLid);

      const lowerLid = new THREE.Mesh(
        trackGeo(
          new THREE.SphereGeometry(
            0.074,
            20,
            12,
            0,
            Math.PI * 2,
            Math.PI * 0.5,
            Math.PI * 0.5,
          ),
        ),
        eyelidMat,
      );
      lowerLid.rotation.x = 0.85;
      root.add(lowerLid);

      return { root, gazePivot, upperLid, lowerLid };
    };

    const leftEye = buildEyeRig(-0.165);
    const rightEye = buildEyeRig(0.165);

    // 7. Cejas Articuladas
    const browGeo = trackGeo(new THREE.CapsuleGeometry(0.014, 0.13, 6, 12));
    const leftBrow = new THREE.Mesh(browGeo, browMat);
    leftBrow.rotation.z = Math.PI / 2 - 0.08;
    leftBrow.position.set(-0.165, 0.21, 0.42);
    headPivot.add(leftBrow);

    const rightBrow = new THREE.Mesh(browGeo, browMat);
    rightBrow.rotation.z = Math.PI / 2 + 0.08;
    rightBrow.position.set(0.165, 0.21, 0.42);
    headPivot.add(rightBrow);

    // 8. Halo Orbital de los 33 Primos (P_33) alrededor de la cabeza holográfica
    const orbitalGroup = new THREE.Group();
    orbitalGroup.position.set(0, 0.14, 0);
    avatarRoot.add(orbitalGroup);

    const haloTrack = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(0.84, 0.006, 10, 80)),
      trackMat(
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          transparent: true,
          opacity: 0.35,
        }),
      ),
    );
    haloTrack.rotation.x = Math.PI * 0.44;
    orbitalGroup.add(haloTrack);

    const primeNodeGeo = trackGeo(new THREE.OctahedronGeometry(0.026, 0));
    const primeNodes: {
      mesh: THREE.Mesh;
      mat: THREE.MeshStandardMaterial;
      prime: number;
      baseAngle: number;
      baseColor: THREE.Color;
    }[] = [];

    for (let i = 0; i < PRIMITIVE_TOKENS.length; i++) {
      const tok = PRIMITIVE_TOKENS[i];
      const baseAngle = (i / PRIMITIVE_TOKENS.length) * Math.PI * 2;
      const nodeMat = trackMat(
        new THREE.MeshStandardMaterial({
          color: tok.colorHex,
          emissive: tok.colorHex,
          emissiveIntensity: 0.45,
          roughness: 0.2,
          metalness: 0.5,
        }),
      );
      const nodeMesh = new THREE.Mesh(primeNodeGeo, nodeMat);
      nodeMesh.position.set(
        Math.cos(baseAngle) * 0.84,
        Math.sin(baseAngle) * 0.16,
        Math.sin(baseAngle) * 0.84,
      );
      orbitalGroup.add(nodeMesh);
      primeNodes.push({
        mesh: nodeMesh,
        mat: nodeMat,
        prime: tok.prime,
        baseAngle,
        baseColor: new THREE.Color(tok.colorHex),
      });
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Seguimiento de puntero para mirada humana natural
    const onPointerMove = (e: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) return;
      const nx = ((e.clientX - box.left) / box.width) * 2 - 1;
      const ny = -(((e.clientY - box.top) / box.height) * 2 - 1);
      liveStateRef.current.pointerX = THREE.MathUtils.clamp(nx, -1, 1);
      liveStateRef.current.pointerY = THREE.MathUtils.clamp(ny, -1, 1);
    };
    canvas.addEventListener('pointermove', onPointerMove);

    const handleResize = () => {
      const r = canvas.getBoundingClientRect();
      const w = Math.max(280, Math.round(r.width));
      const h = Math.max(280, Math.round(r.height));
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(canvas);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    // Estado cinemático suavizado por cuadro (Zero-GC)
    let smoothJaw = 0.02;
    let smoothLipRound = 0.15;
    let smoothSmile = 0.14;
    let smoothBrowTilt = 0;
    let smoothSquint = 0.05;
    let blinkTimer = 0;
    let nextBlinkIn = 3.2;

    let rafId = 0;
    let timeoutId = 0;
    let disposed = false;
    let lastTs = performance.now();
    const startTs = lastTs;
    let fpsCounter = 0;
    let fpsWindowStart = lastTs;

    const afterDraw = (cb: () => void) => {
      const gl2 = gl as WebGL2RenderingContext;
      if (typeof gl2.fenceSync === 'function') {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl2.flush();
        const poll = () => {
          if (disposed) {
            if (sync) gl2.deleteSync(sync);
            return;
          }
          const st = sync
            ? gl2.getSyncParameter(sync, gl2.SYNC_STATUS)
            : gl2.SIGNALED;
          if (st === gl2.UNSIGNALED) {
            timeoutId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl2.deleteSync(sync);
            timeoutId = window.setTimeout(cb, 80);
          }
        };
        timeoutId = window.setTimeout(poll, 5);
      } else {
        timeoutId = window.setTimeout(cb, 80);
      }
    };

    const scheduleNext = () => {
      if (disposed) return;
      if (isSoftwareGl) {
        afterDraw(() => {
          if (!disposed) renderTick(performance.now());
        });
      } else {
        rafId = requestAnimationFrame(renderTick);
      }
    };

    const renderTick = (now: number) => {
      if (disposed) return;
      rafId = 0;
      timeoutId = 0;

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      lastTs = now;
      const elapsed = (now - startTs) / 1000;

      const {
        avatarState: st,
        activePrimesSet,
        isSpeaking: speaking,
        unifiedSingleColorHex: unifiedHex,
        liveFormantTension: formant,
        gradingLut: lut,
        onFpsSample: reportFps,
        pointerX,
        pointerY,
      } = liveStateRef.current;

      // Etalonaje fílmico ORYGEN en tiempo real sobre exposición y luz de contorno
      const targetExposure = lut ? lut.exposure : 1.08;
      renderer.toneMappingExposure = THREE.MathUtils.damp(
        renderer.toneMappingExposure,
        targetExposure,
        6,
        dt,
      );
      if (lut?.rimHex) {
        _scratchColorB.set(lut.rimHex);
        rimLight.color.lerp(_scratchColorB, Math.min(1, dt * 5));
      }

      // Medidor real de FPS cada 500ms
      fpsCounter += 1;
      if (now - fpsWindowStart >= 500) {
        const measuredFps = Math.round((fpsCounter * 1000) / Math.max(1, now - fpsWindowStart));
        if (reportFps) reportFps(measuredFps);
        fpsCounter = 0;
        fpsWindowStart = now;
      }

      // Oscilación labial armónica o tensión directa por formantes PCM (F1, F2, F3)
      const speechPulse = speaking
        ? 0.08 +
          Math.abs(Math.sin(elapsed * 14.5)) * 0.15 +
          Math.abs(Math.sin(elapsed * 23.0)) * 0.06
        : 0;
      const formantJawBoost = formant ? formant.jawOpen : 0;
      const targetJaw = THREE.MathUtils.clamp(
        Math.max(st.jawOpenTarget + speechPulse, formantJawBoost),
        0,
        0.34,
      );
      const targetLipRound = formant ? formant.lipRound : 0.14;

      smoothJaw = THREE.MathUtils.damp(smoothJaw, targetJaw, 14, dt);
      smoothLipRound = THREE.MathUtils.damp(smoothLipRound, targetLipRound, 12, dt);
      smoothSmile = THREE.MathUtils.damp(smoothSmile, st.smileCurve, 6, dt);
      smoothBrowTilt = THREE.MathUtils.damp(smoothBrowTilt, st.browTiltRad, 6, dt);
      smoothSquint = THREE.MathUtils.damp(smoothSquint, st.eyeSquint, 6, dt);

      // Parpadeo natural orgánico
      blinkTimer += dt;
      let blinkFactor = 0;
      if (blinkTimer >= nextBlinkIn) {
        const blinkPhase = (blinkTimer - nextBlinkIn) / 0.16;
        if (blinkPhase <= 1) {
          blinkFactor = Math.sin(blinkPhase * Math.PI);
        } else {
          blinkTimer = 0;
          nextBlinkIn = 2.6 + ((Math.sin(elapsed * 1.7) + 1) * 1.1);
        }
      }

      // Color cromático dinámico P_33 (o colapso único Ω_1 / LUT activo) hacia iris, contornos y luz de aura
      const resolvedHex = unifiedHex || lut?.tintHex || st.auraColorHex || '#38bdf8';
      _scratchColorA.set(resolvedHex);
      _scratchColorB.set('#e0f2fe').lerp(_scratchColorA, 0.68);
      irisMat.color.lerp(_scratchColorA, Math.min(1, dt * 6));
      irisMat.emissive.lerp(_scratchColorA, Math.min(1, dt * 6));
      holoAuraLight.color.lerp(_scratchColorA, Math.min(1, dt * 5));
      _scratchEmissive.copy(_scratchColorA).multiplyScalar(unifiedHex ? 0.85 : 0.55);
      contourMat.emissive.lerp(_scratchEmissive, Math.min(1, dt * 5));
      lipMat.emissive.lerp(_scratchColorA, Math.min(1, dt * 5));
      browMat.emissive.lerp(_scratchColorA, Math.min(1, dt * 5));

      // Respiración sutil y orientación orgánica de la cabeza
      const thinkNod = st.expression === 'thinking' ? Math.sin(elapsed * 2.2) * 0.05 : 0;
      const listenTilt = st.expression === 'listening' ? 0.08 : 0;
      const headTargetYaw = pointerX * 0.18 + Math.sin(elapsed * 0.65) * 0.04;
      const headTargetPitch = -pointerY * 0.1 + thinkNod;
      headPivot.rotation.y = THREE.MathUtils.damp(headPivot.rotation.y, headTargetYaw, 4.5, dt);
      headPivot.rotation.x = THREE.MathUtils.damp(headPivot.rotation.x, headTargetPitch, 4.5, dt);
      headPivot.rotation.z = THREE.MathUtils.damp(headPivot.rotation.z, listenTilt, 4.5, dt);
      headPivot.position.y = 0.14 + Math.sin(elapsed * 1.4) * 0.012;

      // Seguimiento ocular (ojos más rápidos que la cabeza)
      const eyeYaw = THREE.MathUtils.clamp(pointerX * 0.28, -0.26, 0.26);
      const eyePitch = THREE.MathUtils.clamp(-pointerY * 0.2, -0.18, 0.18);
      leftEye.gazePivot.rotation.y = THREE.MathUtils.damp(leftEye.gazePivot.rotation.y, eyeYaw, 11, dt);
      leftEye.gazePivot.rotation.x = THREE.MathUtils.damp(leftEye.gazePivot.rotation.x, eyePitch, 11, dt);
      rightEye.gazePivot.rotation.y = leftEye.gazePivot.rotation.y;
      rightEye.gazePivot.rotation.x = leftEye.gazePivot.rotation.x;

      // Párpados (apertura base + entrecerrado de sonrisa/alerta + parpadeo)
      const upperTargetRot = -0.98 + smoothSquint * 0.72 + blinkFactor * 0.92;
      const lowerTargetRot = 0.92 - smoothSquint * 0.48 - blinkFactor * 0.45;
      leftEye.upperLid.rotation.x = upperTargetRot;
      rightEye.upperLid.rotation.x = upperTargetRot;
      leftEye.lowerLid.rotation.x = lowerTargetRot;
      rightEye.lowerLid.rotation.x = lowerTargetRot;

      // Cejas (altura + elevación por formantes acústicos en vivo)
      const formantBrowBoost = formant ? formant.browLift : 0;
      const browLift =
        formantBrowBoost +
        (st.expression === 'listening'
          ? 0.028
          : st.expression === 'thinking'
            ? 0.018
            : st.expression === 'smt_blocked_alert'
              ? -0.022
              : 0.008);
      leftBrow.position.y = 0.21 + browLift + (st.expression === 'thinking' ? 0.012 : 0);
      rightBrow.position.y = 0.21 + browLift;
      leftBrow.rotation.z = Math.PI / 2 - 0.08 + smoothBrowTilt;
      rightBrow.rotation.z = Math.PI / 2 + 0.08 - smoothBrowTilt;

      // Mandíbula y labios (apertura labial, redondeo vocálico F2 y comisuras)
      jawPivot.rotation.x = smoothJaw * 1.15;
      jawPivot.position.y = -0.18 - smoothJaw * 0.04;
      const cornerLift = smoothSmile * 0.032;
      const roundContract = smoothLipRound * 0.024;
      const cornerSpread = smoothSmile * 0.016 - roundContract;
      const lipProtrude = smoothLipRound * 0.022;
      mouthCornerLeft.position.set(-0.088 - cornerSpread, -0.205 + cornerLift, 0.41 + lipProtrude);
      mouthCornerRight.position.set(0.088 + cornerSpread, -0.205 + cornerLift, 0.41 + lipProtrude);
      upperLipGroup.position.z = 0.435 + lipProtrude;
      lowerLipGroup.position.z = 0.365 + lipProtrude * 0.85;
      const lipWidthScale = Math.max(0.72, 1 + Math.max(0, smoothSmile) * 0.18 - smoothLipRound * 0.24);
      upperLip.scale.y = lipWidthScale;
      lowerLip.scale.y = lipWidthScale;

      // Órbita de 33 primos: en modo Ω_1 todos los nodos colapsan hacia UN SOLO color coherente
      orbitalGroup.rotation.y = elapsed * (unifiedHex ? 0.42 : 0.24);
      const colorBlendAlpha = Math.min(1, dt * 6);
      for (let i = 0; i < primeNodes.length; i++) {
        const pn = primeNodes[i];
        if (unifiedHex) {
          pn.mat.color.lerp(_scratchColorA, colorBlendAlpha);
          pn.mat.emissive.lerp(_scratchColorA, colorBlendAlpha);
          const unifiedScale = 1.18 + Math.sin(elapsed * 3.2) * 0.12;
          pn.mesh.scale.setScalar(THREE.MathUtils.damp(pn.mesh.scale.x, unifiedScale, 8, dt));
          pn.mat.emissiveIntensity = 1.45;
          pn.mesh.position.set(
            Math.cos(pn.baseAngle) * 0.84,
            Math.sin(elapsed * 2.4) * 0.05,
            Math.sin(pn.baseAngle) * 0.84,
          );
        } else {
          pn.mat.color.lerp(pn.baseColor, colorBlendAlpha);
          pn.mat.emissive.lerp(pn.baseColor, colorBlendAlpha);
          const isActive = activePrimesSet.has(pn.prime);
          const targetScale = isActive
            ? 1.55 + Math.sin(elapsed * 5 + i) * 0.22
            : 0.72;
          pn.mesh.scale.setScalar(
            THREE.MathUtils.damp(pn.mesh.scale.x, targetScale, 8, dt),
          );
          pn.mat.emissiveIntensity = isActive ? 1.85 : 0.35;
          const idxNorm = getP33Index(pn.prime) / 32;
          pn.mesh.position.set(
            Math.cos(pn.baseAngle) * 0.84,
            Math.sin(pn.baseAngle * 2 + elapsed * 1.4) * (isActive ? 0.16 : 0.08) +
              (idxNorm - 0.5) * 0.22,
            Math.sin(pn.baseAngle) * 0.84,
          );
        }
      }

      controls.update();
      renderer.render(scene, camera);
      scheduleNext();
    };

    renderTick(performance.now());

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (timeoutId) clearTimeout(timeoutId);
      ro.disconnect();
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg border border-slate-800 bg-[#060b16]">
      {contextLost ? (
        <div className="flex h-full min-h-[380px] flex-col items-center justify-center p-6 text-center text-slate-300">
          <div className="text-sm font-semibold text-white">
            Contexto WebGL2 pausado o no disponible
          </div>
          <p className="mt-1 max-w-sm text-xs text-slate-400">
            El núcleo neuro-simbólico P₃₃ y la conversación siguen operativos.
          </p>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className="block h-full w-full cursor-grab active:cursor-grabbing"
          aria-label="Avatar holográfico 3D interactivo HELIX con expresiones faciales"
        />
      )}

      {/* Encabezado limpio sobre el visor */}
      <div className="pointer-events-none absolute left-4 top-3 right-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs text-slate-200">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: unifiedSingleColorHex || gradingLut?.tintHex || avatarState.auraColorHex }}
            aria-hidden="true"
          />
          <span className="font-medium tracking-tight">
            {unifiedSingleColorHex
              ? 'Singularidad Ω₁ (23→1)'
              : gradingLut?.name
                ? `${avatarState.expressionLabel} · ${gradingLut.name}`
                : avatarState.expressionLabel}
          </span>
          <span className="text-slate-500" aria-hidden="true">·</span>
          <span className="font-mono text-[11px] text-slate-300 tabular-nums">
            Coherencia {(avatarState.coherence * 100).toFixed(0)}%
          </span>
        </div>

        <span className="font-mono text-[11px] text-slate-400">
          {liveFormantTension
            ? `AFI ${liveFormantTension.activePhoneme} · Lip-sync PCM`
            : isSpeaking
              ? 'Sincronía labial activa'
              : 'Arrastra para rotar'}
        </span>
      </div>

      {/* Selector inferior sutil de expresiones faciales */}
      {onSelectExpression && (
        <div className="pointer-events-auto absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-md border border-white/10 bg-slate-950/90 p-1">
          {EXPRESSION_BUTTONS.map((btn) => {
            const active = avatarState.expression === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => onSelectExpression(btn.id)}
                className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
