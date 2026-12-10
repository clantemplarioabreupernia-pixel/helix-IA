/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * HELIX CANONICAL AST (INTERLINGUA IR — S_EN)
 * Representación Intermedia Estandarizada de Baja Ambigüedad para:
 *  - Normalización políglota (Español / Inglés / Alemán / Chino / Francés / Italiano / Japonés -> S_EN)
 *  - Exportación directa a SMT-LIBv2 y verificación estática en helixSolver
 *  - Compilación determinista hacia opcodes del subanillo primo P_33 = {2, 3, ..., 137}
 */

export type CanonicalLanguage = 'es' | 'en' | 'de' | 'zh' | 'fr' | 'it' | 'ja' | 'auto';

export type CanonicalDomain =
  | 'CINEMA_3D'
  | 'PHYSICS_FLUIDS'
  | 'BIOMED_AUDIO'
  | 'SPACE_TELECOM'
  | 'FINANCE_P33'
  | 'AGENT_RUNTIME';

export type CanonicalTypestate = 'ALLOCATED' | 'LOCKED_RO' | 'FREED';

export interface PhasorTargetSpec {
  frequencyHz: number;
  spatialCoords: [number, number, number];
  refractiveIndex: number;
  quaternionRotation: [number, number, number, number];
}

export interface SmtExpression {
  symbol: string;
  operator: '=' | '!=' | '<' | '<=' | '>' | '>=' | 'AND' | 'OR' | 'NOT';
  value: number | string;
}

export interface FormalContractSpec {
  requires: SmtExpression[];
  ensures: SmtExpression[];
  typestate: CanonicalTypestate;
}

export type CanonicalOpcode =
  | 'MEM_INIT'
  | 'TRAP_SANDBOX'
  | 'MSH_NODE'
  | 'MAT_ORM'
  | 'CAM_6DOF'
  | 'RAY_CAST'
  | 'LIDAR_SCAN'
  | 'WS_EMIT'
  | 'CHAIN_TX'
  | 'SOA_INIT'
  | 'LAGRANGE_STEP'
  | 'AGNT_NODE'
  | 'OMEGA_UNIFY'
  | 'OMEGA_PULSE';

export interface CanonicalActionNode {
  opcode: CanonicalOpcode;
  primeToken: number;
  parameters: Record<string, number>;
}

export interface CanonicalIntentAST {
  version: '2.0.0';
  sourceLanguage: Exclude<CanonicalLanguage, 'auto'>;
  domain: CanonicalDomain;
  targetPhasor: PhasorTargetSpec;
  contracts: FormalContractSpec;
  actions: CanonicalActionNode[];
  godelProductP33: string;
  astCanonicalHash: string;
}

/**
 * Mapeo biyectivo de opcodes canónicos S_EN hacia primos únicos de P_33 = {2..137}.
 */
export const CANONICAL_OPCODE_PRIME_P33: Readonly<Record<CanonicalOpcode, number>> = {
  MEM_INIT: 2,
  TRAP_SANDBOX: 3,
  MSH_NODE: 5,
  MAT_ORM: 7,
  SOA_INIT: 11,
  CAM_6DOF: 13,
  LAGRANGE_STEP: 17,
  RAY_CAST: 23,
  LIDAR_SCAN: 29,
  WS_EMIT: 31,
  AGNT_NODE: 37,
  CHAIN_TX: 43,
  OMEGA_UNIFY: 131,
  OMEGA_PULSE: 137,
};

/**
 * Calcula un digest FNV-1a de 32 bits exclusivamente sobre el núcleo canónico
 * independiente del idioma origen (domain, targetPhasor, contracts, actions, godelProductP33).
 */
export function computeAstCanonicalHash(
  astCore: Omit<CanonicalIntentAST, 'sourceLanguage' | 'astCanonicalHash'>,
): string {
  const canonicalPayload = JSON.stringify({
    version: astCore.version,
    domain: astCore.domain,
    targetPhasor: astCore.targetPhasor,
    contracts: astCore.contracts,
    actions: astCore.actions,
    godelProductP33: astCore.godelProductP33,
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < canonicalPayload.length; i++) {
    h ^= canonicalPayload.charCodeAt(i) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `0x${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Compila un CanonicalIntentAST verificado a un script HELIX ejecutable por helixVm
 * y comprobable estáticamente por helixSolver (resultado VERIFICADO).
 */
export function compileCanonicalAstToHelixScript(ast: CanonicalIntentAST): string {
  const lines: string[] = ['ᛇᚢ', 'ᛗᚦ root'];
  const heapBlockId = 'ir_mem';
  let hasAlloc = false;
  let hasMesh = false;

  for (const act of ast.actions) {
    switch (act.opcode) {
      case 'MEM_INIT': {
        const bytes = Math.max(16, Math.min(256, Math.round(act.parameters.bytes ?? 28)));
        lines.push(`ᚠᚷ ${bytes} ${heapBlockId}`);
        hasAlloc = true;
        break;
      }
      case 'SOA_INIT': {
        const cells = Math.max(4, Math.min(32, Math.round(act.parameters.cells ?? 8)));
        lines.push(`SOA_INIT ${cells}`);
        break;
      }
      case 'TRAP_SANDBOX': {
        lines.push(`TRAP_SANDBOX 3`);
        break;
      }
      case 'MSH_NODE': {
        const tris = Math.max(120, Math.min(1800, Math.round(act.parameters.triangles ?? 720)));
        const scale = Number((act.parameters.scale ?? 1.05).toFixed(2));
        lines.push(`MESH_NODE core lathe ${tris} ${scale}`);
        hasMesh = true;
        break;
      }
      case 'MAT_ORM': {
        if (!hasMesh) {
          lines.push('MESH_NODE core lathe 640 1.0');
          hasMesh = true;
        }
        const ior = Number(Math.max(0.1, Math.min(1.0, (ast.targetPhasor.refractiveIndex - 1.0) * 1.6)).toFixed(2));
        lines.push(`MAT_ORM core ${ior} 0.22 0.88`);
        break;
      }
      case 'CAM_6DOF': {
        const [x, y, z] = ast.targetPhasor.spatialCoords;
        const fov = Math.max(25, Math.min(110, Math.round(act.parameters.fov ?? 55)));
        lines.push(`CAM_6DOF ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)} 35 18 ${fov}`);
        break;
      }
      case 'LAGRANGE_STEP': {
        lines.push('LAGRANGE_STEP 0.016 1.0 0.65 ir_lag');
        break;
      }
      case 'LIDAR_SCAN': {
        const [ox, oy, oz] = ast.targetPhasor.spatialCoords;
        lines.push(`LIDAR_SCAN 24 ${ox.toFixed(2)} ${oy.toFixed(2)} ${oz.toFixed(2)} ir_hits`);
        break;
      }
      case 'RAY_CAST': {
        const [ox, oy, oz] = ast.targetPhasor.spatialCoords;
        lines.push(`RAY_CAST ${ox.toFixed(2)} ${oy.toFixed(2)} ${oz.toFixed(2)} 0 0 1`);
        break;
      }
      case 'AGNT_NODE': {
        lines.push('AGNT_NODE ast_agent 37');
        break;
      }
      case 'OMEGA_UNIFY': {
        lines.push('OMEGA_UNIFY 128 omega_out');
        break;
      }
      case 'CHAIN_TX': {
        lines.push('CHAIN_TX anchorCanonicalAst(bytes32)');
        break;
      }
      case 'WS_EMIT': {
        lines.push(`WS_EMIT telemetry ${ast.domain.toLowerCase()}_${ast.astCanonicalHash}`);
        break;
      }
      case 'OMEGA_PULSE': {
        const theta = Number((0.45 + ((act.parameters.scale ?? 1.0) * 0.3354)).toFixed(4));
        lines.push(`BLOCH_ROT 0 1 0 ${theta} 1`);
        break;
      }
    }
  }

  if (hasAlloc) {
    if (ast.contracts.typestate === 'LOCKED_RO') {
      lines.push('MEM_LOCK');
    } else if (ast.contracts.typestate === 'FREED') {
      lines.push(`MEM_FREE ${heapBlockId}`);
    }
  }

  lines.push('ᚳᛏ');
  return lines.join('\n');
}
