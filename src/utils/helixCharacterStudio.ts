/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as THREE from 'three';
import {
  buildArticulatedFiveFingerHand,
  buildHyperAnatomyLanguageSpec,
  createProceduralIrisTexture,
  createSculptedHumanHeadGeometry,
  createSubsurfaceSkinMaterial,
} from './helixHyperHumanAnatomy';
import { createProceduralPbrTextureSet } from './helixPhotorealCinema';

export type CinemaSubjectMode = 'cube_core' | 'character' | 'tv_studio';
export type CharacterArchetype = 'presenter' | 'cyber_robot' | 'sci_fi_hero';

export interface CharacterStudioSpec {
  mode: CinemaSubjectMode;
  archetype: CharacterArchetype;
  includeTvSet: boolean;
  hasMicrophone: boolean;
  hasVisor: boolean;
  primaryColorHex: string;
  secondaryColorHex: string;
  accentColorHex: string;
  skinColorHex: string;
  jointCount: number;
  label: string;
}

const COLOR_KEYWORDS: [RegExp, string][] = [
  [/\b(azul|cobalto|marino)\b/, '#1d4ed8'],
  [/\b(rojo|carmesí|carmesi|escarlata)\b/, '#b91c1c'],
  [/\b(dorado|oro|ámbar|ambar)\b/, '#d97706'],
  [/\b(verde|esmeralda)\b/, '#059669'],
  [/\b(cian|turquesa|celeste)\b/, '#0891b2'],
  [/\b(morado|violeta|púrpura|purpura)\b/, '#6d28d9'],
  [/\b(negro|obsidiana|oscuro)\b/, '#111827'],
  [/\b(blanco|marfil|nieve)\b/, '#e2e8f0'],
  [/\b(plata|plateado|gris|titanio)\b/, '#94a3b8'],
  [/\b(naranja|cobrizo)\b/, '#c2410c'],
];

/**
 * Interpreta una descripción en lenguaje natural para generar determinísticamente
 * el personaje anatómico hiperrealista (Rig24+SDF) y el set de televisión.
 */
export function parseCharacterStudioSpec(
  prompt: string,
  _primes: readonly number[],
  colorsHex: readonly string[],
): CharacterStudioSpec {
  const low = prompt.toLowerCase();

  const wantsTvSet = /\b(tv|televisión|television|noticias|noticiero|canal|set|estudio|escenario|mesa|programa|cine|orygen|película|pelicula)\b/.test(
    low,
  );
  const wantsCharacter = /\b(personaje|personajes|avatar|presentador|presentadora|conductor|robot|androide|humanoide|héroe|heroe|muñeco|actor|locutor|hiperrealista|hiperreales|fotorrealista|super)\b/.test(
    low,
  );

  let mode: CinemaSubjectMode = 'cube_core';
  if (wantsTvSet && wantsCharacter) mode = 'tv_studio';
  else if (wantsCharacter) mode = 'character';
  else if (/\b(tv|televisión|television|noticias|noticiero|canal|set)\b/.test(low)) mode = 'tv_studio';

  const archetype: CharacterArchetype = /\b(robot|androide|ciber|cyber|mecha|máquina|maquina)\b/.test(low)
    ? 'cyber_robot'
    : /\b(héroe|heroe|armadura|espacial|guerrero|sci-fi|scifi)\b/.test(low)
      ? 'sci_fi_hero'
      : 'presenter';

  let primaryColorHex = colorsHex[0] || '#1e3a8a';
  const secondaryColorHex = colorsHex[1] || '#0b1120';
  for (const [rx, hex] of COLOR_KEYWORDS) {
    if (rx.test(low)) {
      primaryColorHex = hex;
      break;
    }
  }

  const accentColorHex = /\b(dorado|oro)\b/.test(low)
    ? '#f59e0b'
    : /\b(rojo)\b/.test(low) && primaryColorHex !== '#b91c1c'
      ? '#ef4444'
      : '#06b6d4';

  const skinColorHex =
    archetype === 'cyber_robot'
      ? '#cbd5e1'
      : /\b(oscuro|moreno)\b/.test(low)
        ? '#8d5524'
        : '#d6997a';

  const hasMicrophone =
    archetype === 'presenter' ||
    wantsTvSet ||
    /\b(micrófono|microfono|mic|locutor|entrevista)\b/.test(low);
  const hasVisor =
    archetype === 'cyber_robot' || /\b(visor|visera|gafas|lentes|futurista)\b/.test(low);

  const labelMap: Record<CharacterArchetype, string> = {
    presenter: 'Humano Anatómico SDF · Rig24',
    cyber_robot: 'Androide Broadcast SDF · Rig24',
    sci_fi_hero: 'Avatar Cinemático SDF · Rig24',
  };

  return {
    mode,
    archetype,
    includeTvSet: wantsTvSet,
    hasMicrophone,
    hasVisor,
    primaryColorHex,
    secondaryColorHex,
    accentColorHex,
    skinColorHex,
    jointCount: 24,
    label: wantsTvSet ? `${labelMap[archetype]} + Set TV` : labelMap[archetype],
  };
}

function createTvBackdropTexture(accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(512, 230, 40, 512, 256, 560);
    grad.addColorStop(0, '#0f2342');
    grad.addColorStop(0.55, '#071124');
    grad.addColorStop(1, '#02050c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1024, 512);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= 1024; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 512);
      ctx.stroke();
    }
    for (let y = 0; y <= 512; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(1024, y);
      ctx.stroke();
    }

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.strokeRect(48, 44, 928, 424);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ORYGEN · HELIX CINEMA 6D', 512, 224);

    ctx.fillStyle = accentHex;
    ctx.font = '22px monospace';
    ctx.fillText('SDF ANATOMY · GLSL SSS SKIN · 48KHZ SEED', 512, 272);

    for (let i = 0; i < 33; i++) {
      const bx = 180 + i * 20;
      const bh = 16 + Math.round(Math.abs(Math.sin(i * 0.45)) * 46);
      ctx.fillStyle = i % 3 === 0 ? accentHex : '#38bdf8';
      ctx.fillRect(bx, 418 - bh, 11, bh);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface BuiltCharacterScene {
  group: THREE.Group;
  animate: (elapsedSec: number, speechEnergy: number) => void;
  dispose: () => void;
}

/**
 * Construye el personaje anatómico esculpido por SDF/armónicos (cabeza 72x64, piel GLSL SSS,
 * ojos multicapa con iris procedural y parpadeo, mechones de pelo y manos de 5 dedos),
 * opcionalmente integrado en el set televisivo PBR.
 */
export function buildArticulatedCharacterAndTvSet(
  spec: CharacterStudioSpec,
  includeSetOverride?: boolean,
  isSoftwareGl = false,
): BuiltCharacterScene {
  const showSet = includeSetOverride ?? spec.includeTvSet;
  const root = new THREE.Group();
  root.name = showSet ? 'HelixTvStudioAndHyperHuman6D' : 'HelixHyperHumanCharacter6D';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const cleanups: (() => void)[] = [];

  const suitMaps = createProceduralPbrTextureSet('woven_suit', 19, 256, 4);
  const metalMaps = createProceduralPbrTextureSet('brushed_titanium', 53, 256, 3);
  cleanups.push(() => suitMaps.dispose(), () => metalMaps.dispose());

  const anatSpec = buildHyperAnatomyLanguageSpec([2, 7, 13, 37], spec.accentColorHex);
  const skinSystem = createSubsurfaceSkinMaterial({
    baseColorHex: spec.skinColorHex,
    sssColorRgb: anatSpec.sssScatterRgb,
    isCyber: spec.archetype === 'cyber_robot',
    isSoftwareGl,
  });
  cleanups.push(() => skinSystem.dispose());

  const trackGeom = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const suitMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.primaryColorHex),
      roughness: spec.archetype === 'cyber_robot' ? 0.24 : 0.72,
      metalness: spec.archetype === 'cyber_robot' ? 0.88 : 0.08,
      roughnessMap: spec.archetype === 'cyber_robot' ? metalMaps.roughnessMap : suitMaps.roughnessMap,
      bumpMap: spec.archetype === 'cyber_robot' ? metalMaps.bumpMap : suitMaps.bumpMap,
      bumpScale: spec.archetype === 'cyber_robot' ? 0.008 : 0.006,
      sheen: spec.archetype === 'cyber_robot' ? 0 : 0.85,
      sheenRoughness: 0.45,
      sheenColor: new THREE.Color('#93c5fd'),
      anisotropy: spec.archetype === 'cyber_robot' ? 0.75 : 0.1,
      clearcoat: spec.archetype === 'cyber_robot' ? 0.65 : 0.0,
      envMapIntensity: 1.25,
    }),
  );

  const shirtMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#f1f5f9'),
      roughness: 0.65,
      sheen: 0.55,
      sheenColor: new THREE.Color('#ffffff'),
    }),
  );

  const darkTrimMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(spec.secondaryColorHex),
      roughness: 0.34,
      metalness: 0.72,
      roughnessMap: metalMaps.roughnessMap,
      bumpMap: metalMaps.bumpMap,
      bumpScale: 0.006,
      anisotropy: 0.65,
      envMapIntensity: 1.35,
    }),
  );

  const hairMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#1a1412'),
      roughness: 0.38,
      metalness: 0.08,
      sheen: 0.9,
      sheenRoughness: 0.32,
      sheenColor: new THREE.Color('#94a3b8'),
      anisotropy: 0.88,
      clearcoat: 0.25,
      clearcoatRoughness: 0.35,
    }),
  );

  const accentEmissiveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.accentColorHex),
      emissive: new THREE.Color(spec.accentColorHex),
      emissiveIntensity: 0.85,
      roughness: 0.18,
      metalness: 0.72,
    }),
  );

  const irisTex = createProceduralIrisTexture(spec.archetype === 'cyber_robot' ? spec.accentColorHex : '#0284c7');
  textures.push(irisTex);
  const eyeballMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      map: irisTex,
      roughness: 0.16,
      metalness: 0.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      ior: 1.4,
      envMapIntensity: 1.75,
    }),
  );

  const corneaMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.02,
      metalness: 0.0,
      transmission: isSoftwareGl ? 0 : 0.92,
      transparent: true,
      opacity: isSoftwareGl ? 0.26 : 1.0,
      ior: anatSpec.corneaIor,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 2.0,
    }),
  );

  const glassStageMat = trackMat(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#bae6fd'),
      roughness: 0.08,
      metalness: 0.05,
      transmission: isSoftwareGl ? 0 : 0.65,
      transparent: true,
      opacity: 0.72,
      ior: 1.52,
      thickness: 0.18,
      clearcoat: 1.0,
    }),
  );

  const makeCastShadowMesh = (geom: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geom, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };

  // === 1. JERARQUÍA DEL PERSONAJE ANATÓMICO (RIG24 + SDF + SSS, pies en y = 0) ===
  const charRoot = new THREE.Group();
  charRoot.name = 'HelixHyperHumanRig24';
  if (showSet) {
    charRoot.position.set(0, 0, -0.35);
  }
  root.add(charRoot);

  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.142, 0.88, 0);

    const thigh = makeCastShadowMesh(trackGeom(new THREE.CapsuleGeometry(0.088, 0.28, 8, 18)), darkTrimMat);
    thigh.position.y = -0.2;
    leg.add(thigh);

    const knee = makeCastShadowMesh(trackGeom(new THREE.SphereGeometry(0.082, 16, 16)), darkTrimMat);
    knee.position.y = -0.4;
    leg.add(knee);

    const shin = makeCastShadowMesh(trackGeom(new THREE.CapsuleGeometry(0.074, 0.28, 8, 18)), darkTrimMat);
    shin.position.y = -0.6;
    leg.add(shin);

    const boot = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.14, 0.1, 0.26)), darkTrimMat);
    boot.position.set(0, -0.83, 0.05);
    leg.add(boot);

    return leg;
  };
  charRoot.add(buildLeg(-1), buildLeg(1));

  // Pelvis + Torso anatómico con clavículas y sastrería
  const torsoPivot = new THREE.Group();
  torsoPivot.position.set(0, 0.92, 0);
  charRoot.add(torsoPivot);

  const pelvis = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.185, 0.165, 0.14, 28)), darkTrimMat);
  torsoPivot.add(pelvis);

  const chest = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.245, 0.175, 0.48, 32)), suitMat);
  chest.position.y = 0.29;
  torsoPivot.add(chest);

  // Pechera interior camisa + cuello camisa + corbata
  const shirtInsert = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.11, 0.07, 0.34, 20)), shirtMat);
  shirtInsert.position.set(0, 0.36, 0.145);
  torsoPivot.add(shirtInsert);

  const collarRing = makeCastShadowMesh(trackGeom(new THREE.TorusGeometry(0.086, 0.018, 10, 28)), shirtMat);
  collarRing.rotation.x = Math.PI * 0.46;
  collarRing.position.set(0, 0.54, 0.01);
  torsoPivot.add(collarRing);

  const tieStrip = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.04, 0.25, 0.025)), accentEmissiveMat);
  tieStrip.position.set(0, 0.35, 0.218);
  torsoPivot.add(tieStrip);

  for (const s of [-1, 1] as const) {
    const lapel = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.065, 0.29, 0.036)), suitMat);
    lapel.position.set(s * 0.085, 0.38, 0.195);
    lapel.rotation.z = s * -0.18;
    torsoPivot.add(lapel);
  }

  const badge = makeCastShadowMesh(trackGeom(new THREE.OctahedronGeometry(0.03, 0)), accentEmissiveMat);
  badge.position.set(-0.12, 0.41, 0.215);
  torsoPivot.add(badge);

  // === CUELLO ESCULPIDO + CABEZA SDF 72x64 + OJOS MULTICAPA + PELO EN MECHONES ===
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.56, 0);
  torsoPivot.add(headPivot);

  const neck = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.064, 0.082, 0.14, 24)), skinSystem.material);
  neck.position.y = 0.055;
  headPivot.add(neck);

  const sculptedHeadGeom = trackGeom(createSculptedHumanHeadGeometry());
  const headMesh = makeCastShadowMesh(sculptedHeadGeom, skinSystem.material);
  headMesh.position.y = 0.235;
  headPivot.add(headMesh);

  // Orejas esculpidas laterales
  for (const s of [-1, 1] as const) {
    const ear = makeCastShadowMesh(trackGeom(new THREE.TorusGeometry(0.022, 0.0085, 8, 16, Math.PI * 1.35)), skinSystem.material);
    ear.position.set(s * 0.145, 0.228, -0.01);
    ear.rotation.y = s * Math.PI * 0.45;
    ear.rotation.z = s * -0.25;
    headPivot.add(ear);
  }

  // Ojos multicapa con esclerótica, iris radial procedural, córnea húmeda y párpados animados
  const eyeBalls: THREE.Mesh[] = [];
  const upperEyelids: THREE.Mesh[] = [];

  if (spec.hasVisor) {
    const visor = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.21, 0.052, 0.095)), corneaMat);
    visor.position.set(0, 0.252, 0.13);
    headPivot.add(visor);
  } else {
    const eyeGeom = trackGeom(new THREE.SphereGeometry(0.022, 24, 24));
    const corneaGeom = trackGeom(new THREE.SphereGeometry(0.0235, 20, 20));
    const lidGeom = trackGeom(new THREE.SphereGeometry(0.0245, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.52));

    for (const s of [-1, 1] as const) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(s * 0.046, 0.252, 0.132);
      headPivot.add(eyeGroup);

      const eyeBall = new THREE.Mesh(eyeGeom, eyeballMat);
      // Orientar la textura del iris hacia +Z (la parte superior de UV Sphere o rotación en X)
      eyeBall.rotation.x = Math.PI / 2;
      eyeGroup.add(eyeBall);
      eyeBalls.push(eyeBall);

      const cornea = new THREE.Mesh(corneaGeom, corneaMat);
      eyeGroup.add(cornea);

      const lid = new THREE.Mesh(lidGeom, skinSystem.material);
      lid.rotation.x = -0.55; // Abierto en reposo; se cierra al parpadear
      eyeGroup.add(lid);
      upperEyelids.push(lid);

      // Ceja curva esculpida
      const browCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.018, 0.285, 0.155),
        new THREE.Vector3(s * 0.046, 0.292, 0.152),
        new THREE.Vector3(s * 0.076, 0.282, 0.138),
      ]);
      const browMesh = makeCastShadowMesh(
        trackGeom(new THREE.TubeGeometry(browCurve, 10, 0.0042, 6, false)),
        hairMat,
      );
      headPivot.add(browMesh);
    }
  }

  // Pelos / Mechones esculpidos con curvas Bézier (o cresta robótica)
  if (spec.archetype === 'cyber_robot') {
    const crest = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.046, 0.1, 0.22)), accentEmissiveMat);
    crest.position.set(0, 0.41, 0);
    headPivot.add(crest);
  } else {
    const hairBase = makeCastShadowMesh(
      trackGeom(new THREE.SphereGeometry(0.156, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.54)),
      hairMat,
    );
    hairBase.scale.set(0.92, 1.12, 1.05);
    hairBase.position.set(0, 0.255, -0.015);
    hairBase.rotation.x = -0.24;
    headPivot.add(hairBase);

    // 28 mechones dinámicos de pelo en curvas suaves sobre frente y sienes
    for (let i = 0; i < anatSpec.hairStrandsCount; i++) {
      const t = (i / (anatSpec.hairStrandsCount - 1)) * 2 - 1; // [-1..1]
      const xStart = t * 0.125;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(xStart * 0.55, 0.405, 0.055),
        new THREE.Vector3(xStart * 0.92 + 0.012, 0.365 - Math.abs(t) * 0.04, 0.118 - Math.abs(t) * 0.04),
        new THREE.Vector3(xStart * 1.12, 0.29 - Math.abs(t) * 0.08, -0.06 - Math.abs(t) * 0.05),
      ]);
      const strand = makeCastShadowMesh(
        trackGeom(new THREE.TubeGeometry(curve, 12, 0.011, 6, false)),
        hairMat,
      );
      headPivot.add(strand);
    }
  }

  // Mandíbula inferior articulada suave (lip-sync)
  const lowerJawMask = makeCastShadowMesh(
    trackGeom(new THREE.CapsuleGeometry(0.014, 0.036, 6, 12)),
    skinSystem.material,
  );
  lowerJawMask.rotation.z = Math.PI / 2;
  lowerJawMask.position.set(0, 0.145, 0.148);
  headPivot.add(lowerJawMask);

  // Brazos anatómicos + Manos articuladas de 5 dedos
  const buildArm = (side: -1 | 1) => {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.285, 0.48, 0);

    const shoulderCap = makeCastShadowMesh(trackGeom(new THREE.SphereGeometry(0.078, 18, 18)), suitMat);
    shoulder.add(shoulderCap);

    const upperArm = makeCastShadowMesh(trackGeom(new THREE.CapsuleGeometry(0.057, 0.22, 8, 16)), suitMat);
    upperArm.position.y = -0.15;
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.31, 0);
    shoulder.add(elbow);

    const forearm = makeCastShadowMesh(trackGeom(new THREE.CapsuleGeometry(0.049, 0.2, 8, 16)), suitMat);
    forearm.position.y = -0.14;
    elbow.add(forearm);

    const cuff = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.046, 0.046, 0.032, 16)), shirtMat);
    cuff.position.y = -0.24;
    elbow.add(cuff);

    const handGroup = buildArticulatedFiveFingerHand({
      side,
      skinMat: skinSystem.material,
      trackGeom,
    });
    handGroup.position.y = -0.285;
    elbow.add(handGroup);

    return { shoulder, elbow, handGroup };
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);
  torsoPivot.add(leftArm.shoulder, rightArm.shoulder);

  if (spec.hasMicrophone) {
    const micHandle = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.015, 0.013, 0.18, 14)), darkTrimMat);
    micHandle.position.set(0, -0.29, 0.065);
    micHandle.rotation.x = Math.PI * 0.35;
    const micHead = makeCastShadowMesh(trackGeom(new THREE.SphereGeometry(0.03, 16, 16)), accentEmissiveMat);
    micHead.position.set(0, -0.225, 0.148);
    rightArm.elbow.add(micHandle, micHead);
  }

  // === 2. SET DE TELEVISIÓN / CINE PBR (mesa curva cristalina, teleprompter y torres de luz) ===
  if (showSet) {
    const tvGroup = new THREE.Group();
    tvGroup.name = 'HelixTvBroadcastSet';
    root.add(tvGroup);

    const deskBase = makeCastShadowMesh(
      trackGeom(new THREE.CylinderGeometry(1.18, 1.28, 0.76, 48, 1, false, -0.82, 1.64)),
      darkTrimMat,
    );
    deskBase.position.set(0, 0.38, 0.2);
    tvGroup.add(deskBase);

    const deskGlassTop = makeCastShadowMesh(
      trackGeom(new THREE.CylinderGeometry(1.32, 1.32, 0.045, 48, 1, false, -0.85, 1.7)),
      glassStageMat,
    );
    deskGlassTop.position.set(0, 0.79, 0.2);
    tvGroup.add(deskGlassTop);

    const deskNeon = makeCastShadowMesh(
      trackGeom(new THREE.TorusGeometry(1.24, 0.014, 12, 56, 1.64)),
      accentEmissiveMat,
    );
    deskNeon.rotation.x = Math.PI / 2;
    deskNeon.rotation.z = Math.PI / 2 - 0.82;
    deskNeon.position.set(0, 0.74, 0.2);
    tvGroup.add(deskNeon);

    const prompterStand = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.02, 0.04, 0.92, 16)), darkTrimMat);
    prompterStand.position.set(0.85, 0.46, 0.95);
    const prompterGlass = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.42, 0.26, 0.018)), glassStageMat);
    prompterGlass.position.set(0.85, 0.98, 0.92);
    prompterGlass.rotation.y = -0.45;
    prompterGlass.rotation.x = -0.22;
    tvGroup.add(prompterStand, prompterGlass);

    const backdropTex = createTvBackdropTexture(spec.accentColorHex);
    textures.push(backdropTex);
    const wallMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: backdropTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: backdropTex,
        emissiveIntensity: 0.52,
        roughness: 0.28,
        metalness: 0.25,
        side: THREE.DoubleSide,
      }),
    );
    const ledWall = new THREE.Mesh(
      trackGeom(new THREE.CylinderGeometry(3.25, 3.25, 2.2, 56, 1, true, Math.PI - 0.85, 1.7)),
      wallMat,
    );
    ledWall.position.set(0, 1.38, 0.65);
    tvGroup.add(ledWall);

    for (const side of [-1, 1] as const) {
      const pillar = makeCastShadowMesh(trackGeom(new THREE.CylinderGeometry(0.055, 0.085, 2.65, 20)), darkTrimMat);
      pillar.position.set(side * 2.2, 1.325, -1.35);
      const lampBar = makeCastShadowMesh(trackGeom(new THREE.BoxGeometry(0.11, 1.25, 0.07)), accentEmissiveMat);
      lampBar.position.set(side * 2.14, 1.48, -1.28);
      tvGroup.add(pillar, lampBar);
    }
  }

  return {
    group: root,
    animate: (elapsedSec: number, speechEnergy: number) => {
      const breath = Math.sin(elapsedSec * 2.05);
      torsoPivot.rotation.y = Math.sin(elapsedSec * 0.62) * 0.065;
      torsoPivot.position.y = 0.92 + breath * 0.0085;

      headPivot.rotation.y = Math.sin(elapsedSec * 0.85) * 0.12;
      headPivot.rotation.x = Math.sin(elapsedSec * 1.35) * 0.045;

      // Parpadeo biológico natural cada ~3.4 s
      const blinkCycle = elapsedSec % anatSpec.blinkIntervalSec;
      const blinkClosed =
        blinkCycle < 0.16 ? Math.sin((blinkCycle / 0.16) * Math.PI) : 0;
      for (const lid of upperEyelids) {
        lid.rotation.x = -0.58 + blinkClosed * 0.88;
      }

      // Micro-sacadas oculares naturales
      const eyeYaw = Math.sin(elapsedSec * 1.9) * 0.08;
      for (const eb of eyeBalls) {
        eb.rotation.z = eyeYaw;
      }

      // Articulación mandibular sutil según fonemas P₃₃
      const jawDrop = speechEnergy * (0.004 + Math.abs(Math.sin(elapsedSec * 13.5)) * 0.011);
      lowerJawMask.position.y = 0.145 - jawDrop;

      leftArm.shoulder.rotation.z = 0.14 + Math.sin(elapsedSec * 1.65) * 0.075;
      leftArm.shoulder.rotation.x = -0.26 + Math.sin(elapsedSec * 2.1) * 0.14;
      leftArm.elbow.rotation.x = -0.6 - Math.cos(elapsedSec * 2.1) * 0.16;

      rightArm.shoulder.rotation.z = -0.14 - Math.cos(elapsedSec * 1.25) * 0.05;
      rightArm.shoulder.rotation.x = spec.hasMicrophone
        ? -0.56 + Math.sin(elapsedSec * 1.75) * 0.055
        : -0.24 + Math.cos(elapsedSec * 1.9) * 0.14;
      rightArm.elbow.rotation.x = spec.hasMicrophone ? -0.92 : -0.54;
    },
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      cleanups.forEach((fn) => fn());
    },
  };
}
