/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CANONICAL_OPCODE_PRIME_P33,
  CanonicalActionNode,
  CanonicalDomain,
  CanonicalIntentAST,
  CanonicalLanguage,
  CanonicalOpcode,
  CanonicalTypestate,
  compileCanonicalAstToHelixScript,
  computeAstCanonicalHash,
  FormalContractSpec,
  PhasorTargetSpec,
  SmtExpression,
} from './helixCanonicalAst';
import {
  computeGodelProductP33,
  getP33Index,
  HelixTransducerWasmResult,
  HelixVirtualMachineV2,
  OmegaPulseResult,
  PRIMES_P33,
  runHelixTransducerWasmSync,
  validateGodelNumberP33,
} from './helixKernelV2';
import { NativeSmtResult, solveSmtLib2Native } from './helixNativeSmt';
import {
  compileHelixScript,
  createInitialVmState,
  ProgramVerificationReport,
  runHelixProgram,
  verifyHelixProgram,
} from './helixVm';

export interface MultilingualInput {
  text: string;
  language: CanonicalLanguage;
  contextDomain?: CanonicalDomain;
}

export interface TransductionResult {
  detectedLanguage: Exclude<CanonicalLanguage, 'auto'>;
  ast: CanonicalIntentAST;
  smtLibV2Query: string;
  smtNativeResult: NativeSmtResult;
  compiledHelixScript: string;
  vmVerification: ProgramVerificationReport;
  vmExecution: ReturnType<typeof runHelixProgram>;
  selectedToken: number;
  blockedLogitsCount: number;
  godelValidP33: boolean;
  pulseOutput: {
    audioHz: number;
    visualPhase: number;
    wavelengthNm: number;
    real: number;
    imag: number;
    runa: string;
  };
  wasmTransducer: HelixTransducerWasmResult;
  nativeResponse: string;
}

export interface MultilingualInvarianceReport {
  allAstHashesIdentical: boolean;
  allGodelProductsIdentical: boolean;
  allSmtSat: boolean;
  allVmVerified: boolean;
  canonicalHash: string;
  godelProductP33: string;
  runs: TransductionResult[];
}

export interface MultilingualPresetGroup {
  id: string;
  label: string;
  inputs: Record<'es' | 'en' | 'de' | 'zh', string>;
}

export const MULTILINGUAL_TRANSDUCTION_PRESETS: MultilingualPresetGroup[] = [
  {
    id: 'cinema_3d_locked',
    label: 'Render 3D + Cámara (0, 2, 5) + 432 Hz + LOCKED_RO',
    inputs: {
      es: 'Inicializa el render 3D con cámara en (0, 2, 5), frecuencia 432 Hz y contrato para bloquear memoria',
      en: 'Initialize 3D render with camera at (0, 2, 5), frequency 432 Hz and contract to lock memory',
      de: 'Initialisiere 3D Render mit Kamera bei (0, 2, 5), Frequenz 432 Hz und Vertrag Speicher sperren',
      zh: '初始化 3D 渲染 相机 坐标 (0, 2, 5) 频率 432 Hz 合约 锁定 内存',
    },
  },
  {
    id: 'physics_fluids_soa',
    label: 'Simulación Física Lagrange + SoA + 256 Hz',
    inputs: {
      es: 'Ejecutar simulación de física y fluidos con Lagrange a 256 Hz en memoria Pauli-SoA',
      en: 'Run physics and fluids simulation with Lagrange at 256 Hz in Pauli-SoA memory',
      de: 'Physik und Fluid Simulation mit Lagrange bei 256 Hz im Pauli-SoA Speicher ausführen',
      zh: '执行 物理 流体 仿真 拉格朗日 256 Hz 内存',
    },
  },
  {
    id: 'agent_autonomous',
    label: 'Nodo Agente Autónomo + 528 Hz + Contrato Activo',
    inputs: {
      es: 'Desplegar nodo agente autónomo con telemetría y frecuencia 528 Hz sobre memoria verificada',
      en: 'Deploy autonomous agent node with telemetry and frequency 528 Hz over verified memory',
      de: 'Autonomen Agent Knoten mit Telemetrie und Frequenz 528 Hz über verifiziertem Speicher starten',
      zh: '部署 自主 智能体 节点 遥测 频率 528 Hz 内存',
    },
  },
];

function normalizeForLexicon(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function toValidSmtLibOperator(op: SmtExpression['operator']): string {
  switch (op) {
    case 'AND':
      return 'and';
    case 'OR':
      return 'or';
    case 'NOT':
      return 'not';
    case '!=':
      return 'distinct';
    default:
      return op;
  }
}

export class HelixMultilingualTransducer {
  private readonly vmV2: HelixVirtualMachineV2;

  constructor(maxCapacity: number = 1024) {
    this.vmV2 = new HelixVirtualMachineV2(maxCapacity);
  }

  /**
   * Detecta el idioma de entrada cuando language === 'auto'.
   */
  public detectLanguage(
    text: string,
    hint: CanonicalLanguage = 'auto',
  ): Exclude<CanonicalLanguage, 'auto'> {
    if (hint !== 'auto') return hint;
    if (/[\u3040-\u30ff]/.test(text)) return 'ja';
    if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
    if (/[äöüß]|\b(und|mit|bei|kamera|speicher|sperren|vertrag|frequenz|physik|agenten)\b/i.test(text)) {
      return 'de';
    }
    if (/[áéíóúñ¿¡]|\b(inicializa|cámara|camara|frecuencia|bloquear|memoria|contrato|física|fisica|fluido|agente|renderizar)\b/i.test(text)) {
      return 'es';
    }
    if (/\b(avec|mémoire|memoire|caméra|fréquence|verrouiller|contrat|rendu)\b/i.test(text)) {
      return 'fr';
    }
    if (/\b(inizializza|telecamera|frequenza|bloccare|memoria|contratto|fisica)\b/i.test(text)) {
      return 'it';
    }
    return 'en';
  }

  /**
   * T1: Transduce una intención en idioma nativo hacia el AST Canónico en Inglés IR (S_EN).
   */
  public parseToCanonicalAST(input: MultilingualInput): CanonicalIntentAST {
    const detectedLanguage = this.detectLanguage(input.text, input.language);
    const norm = normalizeForLexicon(input.text);

    const domain = this.detectDomain(norm, input.text, input.contextDomain);
    const targetPhasor = this.extractPhasorSpec(norm, input.text);
    const contracts = this.buildContracts(norm, input.text, domain, targetPhasor);
    const actions = this.inferCanonicalActions(norm, input.text, domain, targetPhasor);
    const godelProductP33 = computeGodelProductP33(actions.map((a) => a.primeToken)).toString();

    const coreAst: Omit<CanonicalIntentAST, 'sourceLanguage' | 'astCanonicalHash'> = {
      version: '2.0.0',
      domain,
      targetPhasor,
      contracts,
      actions,
      godelProductP33,
    };

    return {
      ...coreAst,
      sourceLanguage: detectedLanguage,
      astCanonicalHash: computeAstCanonicalHash(coreAst),
    };
  }

  /**
   * T2: Exporta las restricciones del AST Canónico al formato estándar SMT-LIBv2 (QF_LIA).
   */
  public generateSmtLibQuery(ast: CanonicalIntentAST): string {
    const declared = new Set<string>(['p33_token', 'memory_state', 'freq_hz_int']);
    for (const req of ast.contracts.requires) declared.add(req.symbol);
    for (const ens of ast.contracts.ensures) declared.add(ens.symbol);

    const lines: string[] = [
      `;; =======================================================`,
      `;; HELIX SMT-LIBv2 FORMAL PROOF FOR CANONICAL AST (Domain: ${ast.domain})`,
      `;; AST Canonical Hash: ${ast.astCanonicalHash} | Godel P33: ${ast.godelProductP33}`,
      `;; =======================================================`,
      `(set-logic QF_LIA)`,
    ];

    for (const sym of declared) {
      lines.push(`(declare-const ${sym} Int)`);
    }
    lines.push('');
    lines.push(';; Subanillo Primo P_33 [2..137] e Invariante de Estado');
    lines.push('(assert (and (>= p33_token 2) (<= p33_token 137)))');
    lines.push(`(assert (= freq_hz_int ${Math.round(ast.targetPhasor.frequencyHz)}))`);

    const typestateCode =
      ast.contracts.typestate === 'FREED'
        ? 0
        : ast.contracts.typestate === 'ALLOCATED'
          ? 1
          : 2;
    lines.push(`(assert (= memory_state ${typestateCode}))`);
    lines.push('');

    lines.push(';; Preconditions (REQUIRES)');
    for (const req of ast.contracts.requires) {
      lines.push(`(assert (${toValidSmtLibOperator(req.operator)} ${req.symbol} ${req.value}))`);
    }
    lines.push('');

    lines.push(';; Postconditions (ENSURES)');
    for (const ens of ast.contracts.ensures) {
      lines.push(`(assert (${toValidSmtLibOperator(ens.operator)} ${ens.symbol} ${ens.value}))`);
    }

    lines.push('');
    lines.push('(check-sat)');
    lines.push('(get-model)');
    return lines.join('\n');
  }

  /**
   * Aplica máscara de logits exactos (-Infinity) sobre los 33 índices P_33
   * usando la biyección sin colisiones getP33Index(primeToken).
   */
  public applyAstSmtMask(
    rawLogits: Float32Array | readonly number[],
    allowedPrimes: readonly number[],
  ): { maskedLogits: Float32Array; blockedCount: number } {
    const allowedSet = new Set<number>(allowedPrimes);
    const masked = new Float32Array(PRIMES_P33.length);
    let blockedCount = 0;

    for (let i = 0; i < PRIMES_P33.length; i++) {
      const prime = PRIMES_P33[i];
      if (allowedSet.has(prime)) {
        masked[i] = Number.isFinite(rawLogits[i]) ? rawLogits[i] : 0;
      } else {
        masked[i] = -Infinity;
        blockedCount++;
      }
    }

    return { maskedLogits: masked, blockedCount };
  }

  /**
   * T3 & T4: Ejecuta el ciclo completo T1 -> T2 (SMT-LIBv2 + Máscara P33) ->
   * T3 (Omega Pulse Zero-GC + VM determinista) -> T4 (Proyección Nativa).
   */
  public executeFullPipeline(
    input: MultilingualInput,
    externalRawLogitsP33?: Float32Array | readonly number[],
  ): TransductionResult {
    // T1: Parsear entrada nativa hacia AST Canónico S_EN
    const ast = this.parseToCanonicalAST(input);

    // T2: Generar consulta SMT-LIBv2 y resolver localmente con DPLL(T)
    const smtLibV2Query = this.generateSmtLibQuery(ast);
    const smtNativeResult = solveSmtLib2Native(smtLibV2Query);

    // T2: Construir logits deterministas o provistos por el Transformer 4-capas
    const rawLogits = new Float32Array(PRIMES_P33.length);
    for (let i = 0; i < PRIMES_P33.length; i++) {
      rawLogits[i] =
        externalRawLogitsP33 && Number.isFinite(externalRawLogitsP33[i])
          ? externalRawLogitsP33[i]
          : Math.cos((i + 1) * 0.41) + Math.sin(ast.targetPhasor.frequencyHz * 0.01 + i);
    }

    const allowedPrimes = ast.actions.map((a) => a.primeToken);
    const { maskedLogits, blockedCount } = this.applyAstSmtMask(rawLogits, allowedPrimes);
    const selectedToken = this.selectTopAllowedToken(maskedLogits, allowedPrimes);

    // T3: Compilar AST -> Script HELIX -> Verificar estáticamente y ejecutar en VM
    const compiledHelixScript = compileCanonicalAstToHelixScript(ast);
    const compiledProg = compileHelixScript(compiledHelixScript);
    const vmVerification = verifyHelixProgram(compiledProg);
    const vmExecution = runHelixProgram(compiledProg, createInitialVmState());

    // T3: Ejecutar pulso fasorial Zero-GC en Kernel V2 usando índice biyectivo del token
    const tokenIdx = Math.max(0, getP33Index(selectedToken));
    const kernelPulse: OmegaPulseResult = this.vmV2.executeOmegaPulse(
      tokenIdx + 1,
      tokenIdx % 32,
    );

    // Calibrar frecuencia de salida al targetPhasor del AST y preservar fase unitaria
    const visualPhase = Math.atan2(kernelPulse.phasor[1], kernelPulse.phasor[0]);
    const godelCheck = validateGodelNumberP33(BigInt(ast.godelProductP33));

    const pulseOutput = {
      audioHz: ast.targetPhasor.frequencyHz,
      visualPhase,
      wavelengthNm: kernelPulse.wavelengthNm,
      real: kernelPulse.phasor[0],
      imag: kernelPulse.phasor[1],
      runa: kernelPulse.runa,
    };

    const wasmTransducer = runHelixTransducerWasmSync(
      selectedToken,
      ast.targetPhasor.frequencyHz,
    );

    // T4: Proyección inversa al idioma nativo
    const nativeResponse = this.projectToNativeLanguage(
      ast.sourceLanguage,
      ast,
      selectedToken,
      pulseOutput,
      smtNativeResult.status,
      vmVerification.status,
    );

    return {
      detectedLanguage: ast.sourceLanguage,
      ast,
      smtLibV2Query,
      smtNativeResult,
      compiledHelixScript,
      vmVerification,
      vmExecution,
      selectedToken,
      blockedLogitsCount: blockedCount,
      godelValidP33: godelCheck.valid,
      pulseOutput,
      wasmTransducer,
      nativeResponse,
    };
  }

  private detectDomain(
    norm: string,
    raw: string,
    override?: CanonicalDomain,
  ): CanonicalDomain {
    if (override) return override;

    if (
      /fluido|fluid|flüssig|strömung|fisica|physics|physik|lagrange|unificar|unify|23 leyes|gran unificacion|colapsar|omega_unify/.test(norm) ||
      /流体|物理|拉格朗日|流体力学/.test(raw)
    ) {
      return 'PHYSICS_FLUIDS';
    }
    if (
      /agente|agent|agnt|autonomo|autonomous|autonom/.test(norm) ||
      /智能体|自主|代理|エージェント/.test(raw)
    ) {
      return 'AGENT_RUNTIME';
    }
    if (
      /lidar|satelite|satellite|satellit|telecom|telekom|raycast|ray_cast|orbit/.test(norm) ||
      /卫星|激光雷达|雷达|射线|軌道/.test(raw)
    ) {
      return 'SPACE_TELECOM';
    }
    if (
      /finanzas|finance|finanzen|ledger|chain|tx|transaccion|transaktion|primo|primzahl/.test(norm) ||
      /金融|账本|交易|质数|ブロックチェーン/.test(raw)
    ) {
      return 'FINANCE_P33';
    }
    if (
      /audio|sonido|sound|klang|biomed|cymatic|oscilador/.test(norm) &&
      !/render|3d|camara|camera|kamera|mesh|malla|渲染|相机|三维/.test(norm + raw)
    ) {
      return 'BIOMED_AUDIO';
    }
    return 'CINEMA_3D';
  }

  private extractPhasorSpec(norm: string, raw: string): PhasorTargetSpec {
    const hzMatch = norm.match(/(\d+(?:\.\d+)?)\s*(?:hz|hertz)/) || raw.match(/(\d+(?:\.\d+)?)\s*赫兹/);
    const frequencyHz = hzMatch ? Number(parseFloat(hzMatch[1]).toFixed(3)) : 137.508;

    const coordsMatch =
      raw.match(/\(\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*\)/);
    const spatialCoords: [number, number, number] = coordsMatch
      ? [
          Number(parseFloat(coordsMatch[1]).toFixed(3)),
          Number(parseFloat(coordsMatch[2]).toFixed(3)),
          Number(parseFloat(coordsMatch[3]).toFixed(3)),
        ]
      : [0.0, 2.0, 5.0];

    return {
      frequencyHz,
      spatialCoords,
      refractiveIndex: 1.544,
      quaternionRotation: [1.0, 0.0, 0.0, 0.0],
    };
  }

  private buildContracts(
    norm: string,
    raw: string,
    domain: CanonicalDomain,
    phasor: PhasorTargetSpec,
  ): FormalContractSpec {
    const isFree = /liberar|\bfree\b|freigeben|liberer|libera/.test(norm) || /释放|解放/.test(raw);
    const isLock =
      /bloquear|\block\b|read_only|readonly|solo lectura|sperren|gesperrt|schreibgeschutzt|verrouiller|blocca/.test(
        norm,
      ) || /锁定|只读|ロック/.test(raw);

    const typestate: CanonicalTypestate = isFree
      ? 'FREED'
      : isLock
        ? 'LOCKED_RO'
        : 'ALLOCATED';

    const requires: SmtExpression[] = [
      {
        symbol: 'memory_state',
        operator: typestate === 'FREED' ? '>=' : '>=',
        value: typestate === 'FREED' ? 0 : 1,
      },
      {
        symbol: 'freq_hz_int',
        operator: '>',
        value: 0,
      },
    ];

    const ensures: SmtExpression[] = [
      { symbol: 'p33_token', operator: '>=', value: 2 },
      { symbol: 'p33_token', operator: '<=', value: 137 },
    ];

    if (domain === 'CINEMA_3D' && phasor.frequencyHz > 0) {
      ensures.push({ symbol: 'mesh_budget', operator: '<=', value: 10000 });
    }

    return { requires, ensures, typestate };
  }

  private inferCanonicalActions(
    norm: string,
    raw: string,
    domain: CanonicalDomain,
    phasor: PhasorTargetSpec,
  ): CanonicalActionNode[] {
    const mk = (opcode: CanonicalOpcode, parameters: Record<string, number>): CanonicalActionNode => ({
      opcode,
      primeToken: CANONICAL_OPCODE_PRIME_P33[opcode],
      parameters,
    });

    const actions: CanonicalActionNode[] = [mk('MEM_INIT', { bytes: 28 })];

    const mentionsSandbox = /sandbox|aislar|isolieren|isoler/.test(norm) || /沙盒|隔离/.test(raw);
    if (mentionsSandbox) {
      actions.push(mk('TRAP_SANDBOX', { active: 1 }));
    }

    switch (domain) {
      case 'CINEMA_3D':
        actions.push(mk('MSH_NODE', { triangles: 720, scale: 1.05 }));
        actions.push(mk('MAT_ORM', { iorX1000: Math.round(phasor.refractiveIndex * 1000) }));
        actions.push(mk('CAM_6DOF', { fov: 55 }));
        break;
      case 'PHYSICS_FLUIDS':
        actions.push(mk('SOA_INIT', { cells: 16 }));
        actions.push(mk('LAGRANGE_STEP', { dtMs: 16 }));
        if (/unificar|unify|23 leyes|gran unificacion|colapsar|una sola ley|omega_unify/.test(norm)) {
          actions.push(mk('OMEGA_UNIFY', { steps: 128 }));
        }
        break;
      case 'AGENT_RUNTIME':
        actions.push(mk('SOA_INIT', { cells: 8 }));
        actions.push(mk('AGNT_NODE', { anchorPrime: 37 }));
        actions.push(mk('WS_EMIT', { channel: 1 }));
        break;
      case 'SPACE_TELECOM':
        actions.push(mk('LIDAR_SCAN', { rays: 24 }));
        actions.push(mk('RAY_CAST', { active: 1 }));
        actions.push(mk('WS_EMIT', { channel: 1 }));
        break;
      case 'FINANCE_P33':
        actions.push(mk('CHAIN_TX', { p33Anchored: 1 }));
        actions.push(mk('WS_EMIT', { channel: 1 }));
        break;
      case 'BIOMED_AUDIO':
        actions.push(mk('SOA_INIT', { cells: 8 }));
        actions.push(mk('WS_EMIT', { channel: 1 }));
        break;
    }

    actions.push(
      mk('OMEGA_PULSE', {
        scale: 1.0,
        hzRounded: Math.round(phasor.frequencyHz),
      }),
    );

    return actions;
  }

  private selectTopAllowedToken(
    maskedLogits: Float32Array,
    allowedTokens: readonly number[],
  ): number {
    let maxVal = -Infinity;
    let bestToken = allowedTokens[0] ?? 2;

    for (const token of allowedTokens) {
      const idx = getP33Index(token);
      if (idx >= 0 && maskedLogits[idx] > maxVal) {
        maxVal = maskedLogits[idx];
        bestToken = token;
      }
    }

    return bestToken;
  }

  /**
   * T4: Proyección inversa de la respuesta verificada al idioma nativo del usuario.
   */
  private projectToNativeLanguage(
    lang: Exclude<CanonicalLanguage, 'auto'>,
    ast: CanonicalIntentAST,
    token: number,
    pulse: { audioHz: number; visualPhase: number },
    smtStatus: string,
    vmStatus: string,
  ): string {
    const hz = pulse.audioHz.toFixed(2);
    const phase = pulse.visualPhase.toFixed(4);
    const ts = ast.contracts.typestate;

    switch (lang) {
      case 'es':
        return `[HELIX OK] Dominio ${ast.domain} | AST ${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}. Token Primo P33=${token} (∏ Gödel=${ast.godelProductP33}). Pulso=${hz} Hz (fase=${phase} rad) · Memoria Pauli-SoA=${ts} (28 B Zero-GC).`;
      case 'de':
        return `[HELIX OK] Bereich ${ast.domain} | AST ${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}. P33-Primtoken=${token} (∏ Gödel=${ast.godelProductP33}). Puls=${hz} Hz (Phase=${phase} rad) · Pauli-SoA=${ts} (28 B Zero-GC).`;
      case 'zh':
        return `[HELIX OK] 领域 ${ast.domain} | 规范AST=${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}。P33质数令牌=${token} (哥德尔积=${ast.godelProductP33})。频率=${hz} Hz (相位=${phase} rad) · 内存状态=${ts} (28 B 零GC)。`;
      case 'fr':
        return `[HELIX OK] Domaine ${ast.domain} | AST ${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}. Jeton Premier P33=${token} (∏ Gödel=${ast.godelProductP33}). Fréquence=${hz} Hz · Typestate=${ts}.`;
      case 'it':
        return `[HELIX OK] Dominio ${ast.domain} | AST ${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}. Token Primo P33=${token} (∏ Gödel=${ast.godelProductP33}). Frequenza=${hz} Hz · Typestate=${ts}.`;
      case 'ja':
        return `[HELIX OK] ドメイン ${ast.domain} | AST ${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}。P33素数トークン=${token} (ゲーデル積=${ast.godelProductP33})。周波数=${hz} Hz · メモリ状態=${ts}。`;
      case 'en':
      default:
        return `[HELIX OK] Domain ${ast.domain} | AST ${ast.astCanonicalHash} | SMT=${smtStatus} | VM=${vmStatus}. P33 Prime Token=${token} (∏ Gödel=${ast.godelProductP33}). Pulse=${hz} Hz (phase=${phase} rad) · Pauli-SoA=${ts} (28 B Zero-GC).`;
    }
  }
}

/**
 * Audita invariancia semántica entre múltiples idiomas: verifica que todas las entradas
 * converjan al mismo astCanonicalHash, idéntico producto de Gödel en P_33, prueba SMT SAT
 * y ejecución VM VERIFICADA.
 */
export function verifyMultilingualGodelInvariance(
  inputs: MultilingualInput[],
): MultilingualInvarianceReport {
  const transducer = new HelixMultilingualTransducer();
  const runs = inputs.map((inp) => transducer.executeFullPipeline(inp));

  const firstHash = runs[0]?.ast.astCanonicalHash ?? '0x00000000';
  const firstGodel = runs[0]?.ast.godelProductP33 ?? '1';

  return {
    allAstHashesIdentical: runs.every((r) => r.ast.astCanonicalHash === firstHash),
    allGodelProductsIdentical: runs.every((r) => r.ast.godelProductP33 === firstGodel),
    allSmtSat: runs.every((r) => r.smtNativeResult.status === 'SAT'),
    allVmVerified: runs.every(
      (r) =>
        r.vmVerification.status === 'VERIFICADO' &&
        !r.vmExecution.finalState.halted &&
        r.vmExecution.finalState.logs.length > 0 &&
        r.vmExecution.finalState.logs.every((l) => l.status === 'OK') &&
        r.godelValidP33,
    ),
    canonicalHash: firstHash,
    godelProductP33: firstGodel,
    runs,
  };
}
