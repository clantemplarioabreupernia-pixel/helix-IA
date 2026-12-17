/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MutableRefObject, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { InteractiveProjectSpec } from '../utils/helixArchitectEngine';
import {
  buildArticulatedCharacterAndTvSet,
  BuiltCharacterScene,
  CinemaSubjectMode,
  parseCharacterStudioSpec,
} from '../utils/helixCharacterStudio';
import { HelixStudioArtifact } from '../utils/helixMediaStudio';
import {
  buildProceduralCube6FCinemaSpecs,
  exportThreeObjectToGlbBlob,
  exportThreeObjectToStlBlob,
  ingestLocalMediaIntoThreeScene,
  LocalMediaPayload,
} from '../utils/helixModelIngestor';
import {
  bakeCinemaLightformerEnvironment,
  buildPhotorealCinemaLanguageSpec,
  createProceduralPbrTextureSet,
  createVolumetricLightCone,
  HELIX_ANAMORPHIC_LENS_SHADER,
} from '../utils/helixPhotorealCinema';

type CameraPresetId = 'wide_24' | 'studio_50' | 'macro_85' | 'zenith' | 'cine_dolly';
type RenderModeId = 'pbr_cauchy' | 'holo_splat' | 'lidar_wire';

interface HelixCinema6DViewportProps {
  projectSpec: InteractiveProjectSpec;
  artifact: HelixStudioArtifact;
  isPlaying: boolean;
  canvasRef: MutableRefObject<HTMLCanvasElement | null>;
  activeMediaPayload?: LocalMediaPayload | null;
  onTimeSample?: (tSec: number) => void;
}

const CAMERA_PRESETS: Record<
  CameraPresetId,
  { label: string; pos: [number, number, number]; target: [number, number, number]; fov: number }
> = {
  wide_24: { label: '24mm Cine', pos: [4.5, 2.25, 5.0], target: [0, 1.15, 0], fov: 44 },
  studio_50: { label: '50mm Retrato', pos: [2.85, 1.68, 3.45], target: [0, 1.18, 0], fov: 35 },
  macro_85: { label: '85mm Macro', pos: [1.6, 1.46, 2.08], target: [0, 1.24, 0], fov: 26 },
  zenith: { label: '6DoF Cenital', pos: [0.05, 5.3, 2.35], target: [0, 1.0, 0], fov: 40 },
  cine_dolly: { label: 'Secuencia Cine', pos: [3.2, 1.72, 3.8], target: [0, 1.18, 0], fov: 36 },
};

// Vectores y matrices reutilizables a nivel de módulo (Cero GC en bucle 60 FPS)
const _scratchMat4 = new THREE.Matrix4();
const _scratchPos = new THREE.Vector3();
const _scratchQuat = new THREE.Quaternion();
const _scratchEuler = new THREE.Euler();
const _scratchScale = new THREE.Vector3(1, 1, 1);
const _scratchColor = new THREE.Color();

function createRadialContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 126);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
    grad.addColorStop(0.5, 'rgba(2, 6, 18, 0.4)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createStudioGridTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#050811';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 512; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(1, 1, 510, 510);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  return tex;
}

export function HelixCinema6DViewport({
  projectSpec,
  artifact,
  isPlaying,
  canvasRef,
  activeMediaPayload,
  onTimeSample,
}: HelixCinema6DViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>('studio_50');
  const [renderMode, setRenderMode] = useState<RenderModeId>('pbr_cauchy');
  const [dockVisible, setDockVisible] = useState(true);
  const [subjectLabel, setSubjectLabel] = useState('Núcleo Cube6F (±) · Cauchy PBR');
  const [ingestingMsg, setIngestingMsg] = useState<string | null>(null);
  const [simClockLabel, setSimClockLabel] = useState('0.00');
  const [webglError, setWebglError] = useState<string | null>(null);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const renderModeRef = useRef(renderMode);
  renderModeRef.current = renderMode;

  const cameraPresetRef = useRef(cameraPreset);
  cameraPresetRef.current = cameraPreset;

  const onTimeSampleRef = useRef(onTimeSample);
  onTimeSampleRef.current = onTimeSample;

  const charSpec = parseCharacterStudioSpec(artifact.prompt, artifact.primes, artifact.colorsHex);
  const [subjectMode, setSubjectMode] = useState<CinemaSubjectMode>(charSpec.mode);
  const subjectModeRef = useRef<CinemaSubjectMode>(subjectMode);
  subjectModeRef.current = subjectMode;

  useEffect(() => {
    const next = parseCharacterStudioSpec(artifact.prompt, artifact.primes, artifact.colorsHex);
    setSubjectMode(next.mode);
  }, [artifact.prompt, artifact.primes, artifact.colorsHex]);

  const subjectGroupRef = useRef<THREE.Group | null>(null);
  const customAssetSlotRef = useRef<THREE.Group | null>(null);
  const proceduralRigRef = useRef<THREE.Group | null>(null);
  const characterSlotRef = useRef<THREE.Group | null>(null);
  const builtCharRef = useRef<BuiltCharacterScene | null>(null);
  const isSoftwareGlRef = useRef(false);
  const transitionActiveRef = useRef(false);

  const blueprint = buildProceduralCube6FCinemaSpecs(artifact.primes, artifact.frequenciesHz);
  const opticsSpec = buildPhotorealCinemaLanguageSpec(
    artifact.primes,
    artifact.frequenciesHz[0] ?? 432,
  );

  // Inicialización estable del motor WebGL2 Cinematográfico
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();
    isSoftwareGlRef.current = isSoftwareGl;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglError('WebGL2 no disponible en este entorno.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = opticsSpec.exposureEv;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.className = 'block h-full w-full outline-none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    canvasRef.current = renderer.domElement;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#04070E');
    scene.fog = new THREE.FogExp2('#04070E', opticsSpec.volumetricFogDensity);

    // Entorno HDR fotográfico horneado con softboxes de estudio en GPU
    const accentColor = artifact.colorsHex[0] || '#06b6d4';
    const envTexture = bakeCinemaLightformerEnvironment(renderer, accentColor);
    scene.environment = envTexture;

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 80);
    camera.position.set(2.85, 1.68, 3.45);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 1.18, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.25;
    controls.maxDistance = 12;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.addEventListener('start', () => {
      transitionActiveRef.current = false;
      if (cameraPresetRef.current === 'cine_dolly') {
        setCameraPreset('studio_50');
      }
    });

    // === ILUMINACIÓN DE CINE DE 3 PUNTOS + CONOS VOLUMÉTRICOS ===
    const hemi = new THREE.HemisphereLight('#93c5fd', '#0b1120', 0.42);
    scene.add(hemi);

    const keyLight = new THREE.SpotLight('#fff6eb', 58, 22, Math.PI * 0.28, 0.55, 1.45);
    keyLight.position.set(4.2, 6.0, 3.6);
    keyLight.target.position.set(0, 1.1, 0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 512 : 2048, isSoftwareGl ? 512 : 2048);
    keyLight.shadow.camera.near = 1.5;
    keyLight.shadow.camera.far = 16;
    keyLight.shadow.bias = -0.00035;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight, keyLight.target);

    const rimLight = new THREE.SpotLight(accentColor, 46, 20, Math.PI * 0.3, 0.65, 1.5);
    rimLight.position.set(-4.4, 4.1, -3.8);
    rimLight.target.position.set(0, 1.2, 0);
    scene.add(rimLight, rimLight.target);

    const warmBounce = new THREE.PointLight('#fb923c', 4.5, 10, 1.8);
    warmBounce.position.set(-2.6, 0.9, 3.1);
    scene.add(warmBounce);

    const keyCone = createVolumetricLightCone({
      colorHex: '#ffedd5',
      length: 6.8,
      radius: 1.95,
      opacity: 0.065,
    });
    keyCone.mesh.position.copy(keyLight.position);
    keyCone.mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, -1, 0),
      keyLight.target.position.clone().sub(keyLight.position).normalize(),
    );
    scene.add(keyCone.mesh);

    const rimCone = createVolumetricLightCone({
      colorHex: accentColor,
      length: 6.2,
      radius: 1.75,
      opacity: 0.085,
    });
    rimCone.mesh.position.copy(rimLight.position);
    rimCone.mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, -1, 0),
      rimLight.target.position.clone().sub(rimLight.position).normalize(),
    );
    scene.add(rimCone.mesh);

    // === SUELO PIZARRA REFLECTANTE CON MICRO-RELIEVE Y TEXTURA DE ESTUDIO ===
    const floorPbrMaps = createProceduralPbrTextureSet('obsidian_slate', 137, 256, 6);
    const metalPbrMaps = createProceduralPbrTextureSet('brushed_titanium', 73, 256, 3);
    const gridTex = createStudioGridTexture();
    gridTex.anisotropy = renderer.capabilities.getMaxAnisotropy();

    const floorGeom = new THREE.CircleGeometry(14, 72);
    const floorMat = new THREE.MeshPhysicalMaterial({
      map: gridTex,
      roughnessMap: floorPbrMaps.roughnessMap,
      bumpMap: floorPbrMaps.bumpMap,
      bumpScale: 0.008,
      roughness: 0.56,
      metalness: 0.35,
      clearcoat: 0.42,
      clearcoatRoughness: 0.24,
      envMapIntensity: 1.45,
    });
    const floor = new THREE.Mesh(floorGeom, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const shadowTex = createRadialContactShadowTexture();
    const contactMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.68,
    });
    const contactPlane = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5), contactMat);
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = 0.006;
    scene.add(contactPlane);

    // === SUJETO 6D COMPUESTO ===
    const subjectRoot = new THREE.Group();
    subjectRoot.name = 'HelixSubjectRoot';
    scene.add(subjectRoot);
    subjectGroupRef.current = subjectRoot;

    const customSlot = new THREE.Group();
    customSlot.name = 'CustomImported6DAsset';
    subjectRoot.add(customSlot);
    customAssetSlotRef.current = customSlot;

    const charSlot = new THREE.Group();
    charSlot.name = 'ParametricCharacterTvSlot';
    subjectRoot.add(charSlot);
    characterSlotRef.current = charSlot;

    const procRig = new THREE.Group();
    procRig.name = 'HelixCube6FProceduralCinemaRig';
    subjectRoot.add(procRig);
    proceduralRigRef.current = procRig;

    // 1. Pedestal titanio cepillado apoyado en y = 0
    const baseMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0f172a'),
      metalness: 0.94,
      roughness: 0.26,
      roughnessMap: metalPbrMaps.roughnessMap,
      bumpMap: metalPbrMaps.bumpMap,
      bumpScale: 0.005,
      anisotropy: 0.85,
      clearcoat: 0.35,
      envMapIntensity: 1.45,
    });
    const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.34, 0.14, 64), baseMat);
    baseDisc.position.y = 0.07;
    baseDisc.receiveShadow = true;
    baseDisc.castShadow = true;

    const collarMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentColor),
      metalness: 0.88,
      roughness: 0.16,
      emissive: new THREE.Color(accentColor),
      emissiveIntensity: 0.55,
    });
    const collarRing = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.024, 18, 72), collarMat);
    collarRing.rotation.x = Math.PI / 2;
    collarRing.position.y = 0.15;

    // 2. Núcleo óptico Cauchy PBR (cristal dispersivo con shader GLSL)
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(accentColor),
      metalness: 0.04,
      roughness: 0.04,
      transmission: isSoftwareGl ? 0 : 0.92,
      transparent: true,
      opacity: isSoftwareGl ? 0.65 : 1,
      ior: opticsSpec.cauchyTriple[1],
      thickness: 1.65,
      attenuationDistance: 1.8,
      attenuationColor: new THREE.Color(accentColor),
      iridescence: 1.0,
      iridescenceIOR: 1.46,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.9,
    });
    const coreShaderUniforms = { uHelixTime: { value: 0 }, uDeformGain: { value: 0.042 } };
    crystalMat.onBeforeCompile = (shader) => {
      shader.uniforms.uHelixTime = coreShaderUniforms.uHelixTime;
      shader.uniforms.uDeformGain = coreShaderUniforms.uDeformGain;
      shader.vertexShader =
        `uniform float uHelixTime;\nuniform float uDeformGain;\n` + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float wave = sin(position.x * 5.0 + uHelixTime * 2.1) * cos(position.y * 5.0 - uHelixTime * 1.7);
        transformed += normal * (wave * uDeformGain);
        `,
      );
    };
    const coreCrystal = new THREE.Mesh(new THREE.IcosahedronGeometry(0.62, 5), crystalMat);
    coreCrystal.position.y = 1.25;
    coreCrystal.castShadow = true;

    // 3. Jaula cúbica espejo Cube6F (±) interna
    const cageMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e2e8f0'),
      metalness: 0.96,
      roughness: 0.15,
      wireframe: true,
    });
    const cubeCage = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.18, 1.18, 3, 3, 3), cageMat);
    cubeCage.position.y = 1.25;

    // 4. Anillos giroscópicos titanio/oro cepillado
    const gimbalMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f59e0b'),
      metalness: 0.94,
      roughness: 0.2,
      roughnessMap: metalPbrMaps.roughnessMap,
      anisotropy: 0.9,
      clearcoat: 0.45,
      envMapIntensity: 1.6,
    });
    const gimbalOuter = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.022, 18, 84), gimbalMat);
    gimbalOuter.position.y = 1.25;
    gimbalOuter.castShadow = true;
    const gimbalInner = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.018, 18, 72), collarMat);
    gimbalInner.position.y = 1.25;
    gimbalInner.rotation.y = Math.PI / 2;

    // 5. Halo Fresnel volumétrico
    const haloMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color(accentColor) },
        uColorB: { value: new THREE.Color(artifact.colorsHex[1] || '#f59e0b') },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float fresnel = pow(1.0 - max(0.0, dot(normalize(vViewPos), normalize(vNormal))), 3.4);
          float pulse = 0.55 + 0.45 * sin(uTime * 2.4 + vNormal.y * 6.0);
          vec3 col = mix(uColorA, uColorB, pulse);
          gl_FragColor = vec4(col * 1.45, fresnel * 0.46);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const haloSphere = new THREE.Mesh(new THREE.SphereGeometry(0.76, 36, 36), haloMat);
    haloSphere.position.y = 1.25;

    // 6. InstancedMesh de los 33 nodos orbitales P₃₃
    const nodeGeom = new THREE.OctahedronGeometry(0.048, 0);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      metalness: 0.82,
      roughness: 0.14,
      clearcoat: 0.9,
      emissive: new THREE.Color(accentColor),
      emissiveIntensity: 0.52,
    });
    const primeNodesMesh = new THREE.InstancedMesh(nodeGeom, nodeMat, 33);
    primeNodesMesh.frustumCulled = false;
    for (let i = 0; i < 33; i++) {
      const hex = artifact.colorsHex[i % Math.max(1, artifact.colorsHex.length)] || '#22d3ee';
      _scratchColor.set(hex);
      primeNodesMesh.setColorAt(i, _scratchColor);
    }
    if (primeNodesMesh.instanceColor) primeNodesMesh.instanceColor.needsUpdate = true;

    procRig.add(
      baseDisc,
      collarRing,
      coreCrystal,
      cubeCage,
      gimbalOuter,
      gimbalInner,
      haloSphere,
      primeNodesMesh,
    );

    // === CADENA DE POST-PROCESADO ÓPTICO (Solo Hardware GPU; Software WebGL sin stalls) ===
    let composer: EffectComposer | null = null;
    let anamorphicPass: ShaderPass | null = null;
    if (!isSoftwareGl) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      composer.addPass(
        new UnrealBloomPass(
          new THREE.Vector2(width, height),
          opticsSpec.bloomStrength,
          0.42,
          opticsSpec.bloomThreshold,
        ),
      );
      anamorphicPass = new ShaderPass(HELIX_ANAMORPHIC_LENS_SHADER);
      anamorphicPass.uniforms.uDispersion.value = opticsSpec.anamorphicDispersion;
      anamorphicPass.uniforms.uVignette.value = opticsSpec.vignetteStrength;
      anamorphicPass.uniforms.uGrain.value = opticsSpec.filmGrainAmount;
      composer.addPass(anamorphicPass);
      composer.addPass(new OutputPass());
    }

    let rafId = 0;
    let disposed = false;
    let lastTs = performance.now();
    let elapsed = 0;
    let lastUiReport = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          rafId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          rafId = window.setTimeout(cb, 80);
        }
      };
      rafId = window.setTimeout(poll, 5);
    }

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTs) / 1000));
      lastTs = now;
      if (isPlayingRef.current) elapsed += dt;

      // Secuencia Dolly de Cine automática o transición suave hacia preset de lente
      if (cameraPresetRef.current === 'cine_dolly') {
        const angle = elapsed * 0.28 + 0.55;
        const radius = 3.65 + Math.sin(elapsed * 0.22) * 0.55;
        const targetX = Math.sin(angle) * radius;
        const targetZ = Math.cos(angle) * radius;
        const targetY = 1.56 + Math.sin(elapsed * 0.35) * 0.28;
        const targetFov = 36 + Math.sin(elapsed * 0.3) * 3.5;

        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetX, 3.2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetY, 3.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetZ, 3.2, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, 0, 4.0, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, 1.18, 4.0, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, 0, 4.0, dt);
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 3.2, dt);
        camera.updateProjectionMatrix();
      } else if (transitionActiveRef.current) {
        const targetCfg = CAMERA_PRESETS[cameraPresetRef.current];
        camera.position.x = THREE.MathUtils.damp(camera.position.x, targetCfg.pos[0], 5.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, targetCfg.pos[1], 5.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCfg.pos[2], 5.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, targetCfg.target[0], 5.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, targetCfg.target[1], 5.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, targetCfg.target[2], 5.5, dt);
        camera.fov = THREE.MathUtils.damp(camera.fov, targetCfg.fov, 5.5, dt);
        camera.updateProjectionMatrix();

        if (
          Math.hypot(
            camera.position.x - targetCfg.pos[0],
            camera.position.y - targetCfg.pos[1],
            camera.position.z - targetCfg.pos[2],
          ) < 0.02
        ) {
          transitionActiveRef.current = false;
        }
      }

      controls.update();

      const mode = renderModeRef.current;
      crystalMat.wireframe = mode === 'lidar_wire';
      coreCrystal.visible = mode !== 'holo_splat';
      haloSphere.visible = mode !== 'lidar_wire';
      coreShaderUniforms.uHelixTime.value = elapsed;
      coreShaderUniforms.uDeformGain.value = mode === 'holo_splat' ? 0.08 : 0.042;
      haloMat.uniforms.uTime.value = elapsed;
      if (anamorphicPass) {
        anamorphicPass.uniforms.uTime.value = elapsed;
      }

      coreCrystal.rotation.y = elapsed * 0.42;
      coreCrystal.rotation.x = Math.sin(elapsed * 0.6) * 0.18;
      cubeCage.rotation.y = -elapsed * 0.25;
      cubeCage.rotation.z = elapsed * 0.14;
      gimbalOuter.rotation.x = elapsed * 0.55;
      gimbalOuter.rotation.y = elapsed * 0.35;
      gimbalInner.rotation.z = -elapsed * 0.48;

      for (let i = 0; i < 33; i++) {
        const theta = (i / 33) * Math.PI * 2 + elapsed * (0.45 + (i % 4) * 0.08);
        const radius = 1.32 + Math.sin(elapsed * 1.8 + i) * 0.14;
        const yOff = 1.25 + Math.cos(theta * 2 + elapsed) * 0.42;
        _scratchPos.set(Math.cos(theta) * radius, yOff, Math.sin(theta) * radius);
        _scratchEuler.set(elapsed + i, theta, 0);
        _scratchQuat.setFromEuler(_scratchEuler);
        const sc = mode === 'holo_splat' ? 1.45 : 1.0;
        _scratchScale.set(sc, sc, sc);
        _scratchMat4.compose(_scratchPos, _scratchQuat, _scratchScale);
        primeNodesMesh.setMatrixAt(i, _scratchMat4);
      }
      primeNodesMesh.instanceMatrix.needsUpdate = true;

      if (builtCharRef.current && characterSlotRef.current?.visible) {
        const speechEnergy = isPlayingRef.current
          ? 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 4.2 + (artifact.primes[0] ?? 2)))
          : 0.05;
        builtCharRef.current.animate(elapsed, speechEnergy);
      }

      if (customAssetSlotRef.current && customAssetSlotRef.current.children.length > 0) {
        customAssetSlotRef.current.rotation.y = elapsed * 0.24;
      }

      if (composer) composer.render();
      else renderer.render(scene, camera);

      if (isPlayingRef.current && now - lastUiReport > 120) {
        lastUiReport = now;
        setSimClockLabel(elapsed.toFixed(2));
        if (onTimeSampleRef.current) onTimeSampleRef.current(elapsed);
      }

      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer?.setSize(w, h);
    };

    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contexto WebGL2 suspendido; recuperando superficie…');
    };
    const onContextRestored = () => setWebglError(null);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      controls.dispose();
      envTexture.dispose();
      floorPbrMaps.dispose();
      metalPbrMaps.dispose();
      keyCone.dispose();
      rimCone.dispose();
      gridTex.dispose();
      shadowTex.dispose();
      floorGeom.dispose();
      floorMat.dispose();
      contactMat.dispose();
      baseMat.dispose();
      collarMat.dispose();
      crystalMat.dispose();
      cageMat.dispose();
      gimbalMat.dispose();
      haloMat.dispose();
      nodeGeom.dispose();
      nodeMat.dispose();
      composer?.dispose();
      renderer.dispose();
    };
  }, [artifact, canvasRef, opticsSpec.anamorphicDispersion, opticsSpec.bloomStrength, opticsSpec.bloomThreshold, opticsSpec.cauchyTriple, opticsSpec.exposureEv, opticsSpec.filmGrainAmount, opticsSpec.vignetteStrength, opticsSpec.volumetricFogDensity]);

  // Montar personaje articulado / set TV o activo adjunto según subjectMode y activeMediaPayload
  useEffect(() => {
    const customSlot = customAssetSlotRef.current;
    const procRig = proceduralRigRef.current;
    const charSlot = characterSlotRef.current;
    if (!customSlot || !procRig || !charSlot) return;

    let cancelled = false;
    let cleanupFns: (() => void)[] = [];

    while (customSlot.children.length > 0) {
      customSlot.remove(customSlot.children[0]);
    }
    while (charSlot.children.length > 0) {
      charSlot.remove(charSlot.children[0]);
    }
    if (builtCharRef.current) {
      builtCharRef.current.dispose();
      builtCharRef.current = null;
    }

    if (!activeMediaPayload) {
      if (subjectMode === 'character' || subjectMode === 'tv_studio') {
        const spec = parseCharacterStudioSpec(artifact.prompt, artifact.primes, artifact.colorsHex);
        const built = buildArticulatedCharacterAndTvSet(
          spec,
          subjectMode === 'tv_studio',
          isSoftwareGlRef.current,
        );
        builtCharRef.current = built;
        charSlot.add(built.group);
        charSlot.visible = true;
        procRig.visible = false;
        setSubjectLabel(
          subjectMode === 'tv_studio'
            ? `${spec.label} · SSS+EV ${opticsSpec.exposureEv}`
            : `${spec.label} · SDF+SSS`,
        );
      } else {
        charSlot.visible = false;
        procRig.visible = true;
        setSubjectLabel(`Cube6F (±) · Cauchy [${blueprint.cauchyIndices.join(' / ')}]`);
      }
      setIngestingMsg(null);
      return () => {
        if (builtCharRef.current) {
          builtCharRef.current.dispose();
          builtCharRef.current = null;
        }
      };
    }

    charSlot.visible = false;
    setIngestingMsg(`Materializando 6D: ${activeMediaPayload.name}…`);
    void ingestLocalMediaIntoThreeScene(
      activeMediaPayload,
      artifact.colorsHex[0] || '#06b6d4',
    )
      .then((loaded) => {
        if (cancelled) {
          loaded.disposables.forEach((fn) => fn());
          return;
        }
        cleanupFns = loaded.disposables;
        customSlot.add(loaded.group);
        procRig.visible = false;
        setSubjectLabel(loaded.label);
        setIngestingMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        procRig.visible = true;
        setIngestingMsg(err instanceof Error ? err.message : 'Error al procesar archivo.');
      });

    return () => {
      cancelled = true;
      cleanupFns.forEach((fn) => fn());
      if (builtCharRef.current) {
        builtCharRef.current.dispose();
        builtCharRef.current = null;
      }
    };
  }, [activeMediaPayload, artifact.prompt, artifact.primes, artifact.colorsHex, blueprint.cauchyIndices, opticsSpec.exposureEv, subjectMode]);

  const handleCameraSelect = (id: CameraPresetId) => {
    setCameraPreset(id);
    transitionActiveRef.current = id !== 'cine_dolly';
  };

  const getActiveExportTarget = () => {
    if (customAssetSlotRef.current && customAssetSlotRef.current.children.length > 0) {
      return customAssetSlotRef.current;
    }
    if (characterSlotRef.current && characterSlotRef.current.visible) {
      return characterSlotRef.current;
    }
    return proceduralRigRef.current ?? subjectGroupRef.current;
  };

  const handleExportStl = () => {
    const target = getActiveExportTarget();
    if (!target) return;
    const blob = exportThreeObjectToStlBlob(target);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectSpec.kind}_${subjectMode}_helix.stl`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportGlb = async () => {
    const target = getActiveExportTarget();
    if (!target) return;
    const blob = await exportThreeObjectToGlbBlob(target);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectSpec.kind}_${subjectMode}_helix.glb`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-2.5">
      <div className="relative h-[400px] w-full overflow-hidden rounded-lg border border-slate-800 bg-[#04070E]">
        <div ref={mountRef} className="h-full w-full" />

        {webglError && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#04070E] p-6 text-center text-xs text-slate-300">
            {webglError}
          </div>
        )}

        <div className="pointer-events-none absolute left-3 top-3 rounded border border-slate-800 bg-[#07090E]/90 px-2.5 py-1 font-mono text-[11px] text-slate-200 tabular-nums">
          {subjectLabel} · t={simClockLabel} s
        </div>

        {ingestingMsg && (
          <div className="pointer-events-none absolute right-3 top-3 rounded border border-cyan-500/40 bg-[#07090E]/95 px-2.5 py-1 font-mono text-[11px] text-cyan-300">
            {ingestingMsg}
          </div>
        )}

        <div className="absolute bottom-3 left-1/2 z-10 flex w-[96%] max-w-[820px] -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => setDockVisible((v) => !v)}
            className="mb-1.5 rounded border border-slate-700 bg-[#090D16]/95 px-2.5 py-0.5 text-[11px] font-medium text-slate-300 hover:text-white"
          >
            {dockVisible ? 'Ocultar controles' : 'Mostrar controles'}
          </button>

          {dockVisible && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-[#090D16]/95 px-3 py-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1">
                {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((presetKey) => (
                  <button
                    key={presetKey}
                    type="button"
                    onClick={() => handleCameraSelect(presetKey)}
                    className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                      cameraPreset === presetKey
                        ? 'bg-cyan-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {CAMERA_PRESETS[presetKey].label}
                  </button>
                ))}
              </div>

              {!activeMediaPayload && (
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'cube_core', label: 'Cube6F' },
                      { id: 'character', label: 'Personaje' },
                      { id: 'tv_studio', label: 'Set TV' },
                    ] as const
                  ).map((subj) => (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => setSubjectMode(subj.id)}
                      className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        subjectMode === subj.id
                          ? 'bg-amber-400 text-slate-950'
                          : 'bg-slate-800 text-slate-300 hover:text-white'
                      }`}
                    >
                      {subj.label}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'pbr_cauchy', label: 'PBR Cauchy' },
                    { id: 'holo_splat', label: 'Holografía' },
                    { id: 'lidar_wire', label: 'Malla LiDAR' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setRenderMode(mode.id)}
                    className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                      renderMode === mode.id
                        ? 'bg-slate-200 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleExportStl}
                  className="rounded border border-slate-600 bg-slate-900 px-2 py-1 font-mono text-cyan-300 hover:border-cyan-400 whitespace-nowrap"
                >
                  .STL
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportGlb()}
                  className="rounded border border-slate-600 bg-slate-900 px-2 py-1 font-mono text-cyan-300 hover:border-cyan-400 whitespace-nowrap"
                >
                  .GLB
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-slate-400">{projectSpec.interactionHint}</p>
    </div>
  );
}
