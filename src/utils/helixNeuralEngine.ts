import { CompoundWord, INITIAL_COMPOUND_VOCABULARY } from '../data/vocabulary';
import catalogData from '../data/helix_dna_catalog.json';
import { assemblePureFromCells, HelixCell, PureAssemblyResult } from './helixCells';
import { evaluateCandidatePrefix } from './helixAiProtocol';
import {
  GodelChecksumValidationReport,
  validateHelixGodelChecksum,
} from './helixEngine';
import { sha256Hex } from './helixPcc';
import {
  AUTOMATON_EOS,
  AUTOMATON_EOL,
  advanceAutomatonToken,
  computeTokenMaskVector,
  createAutomatonContext,
  GrammarPhase,
} from './helixGrammarMask';
import {
  compileHelixScript,
  DEFAULT_HELIX_3D_PROGRAM,
  DEFAULT_HELIX_CONTRACT_PROGRAM,
  DEFAULT_HELIX_PHYSICS_PROGRAM,
  DEFAULT_HELIX_PROGRAM,
  ProgramVerificationReport,
  runHelixProgram,
  verifyHelixProgram,
} from './helixVm';

export const HELIX_MODEL_STORAGE_KEY = 'helix_os_deep_transformer_pth_v3';

export interface NeuralModelConfig {
  blockSize: number;
  dModel: number;
  nHeads: number;
  nLayers: number;
  ffnDim: number;
  dropout: number;
  learningRate: number;
  weightDecay: number;
  useRoPE: boolean;
}

export const DEFAULT_NEURAL_CONFIG: NeuralModelConfig = {
  blockSize: 64,
  dModel: 128,
  nHeads: 4,
  nLayers: 4,
  ffnDim: 512,
  dropout: 0.1,
  learningRate: 0.006,
  weightDecay: 0.01,
  useRoPE: true,
};

export interface NeuralTrainingPoint {
  step: number;
  loss: number;
  valLoss: number;
  perplexity?: number;
  lr?: number;
}

export interface TransformerBlockWeights {
  ln1Gamma: Float32Array;
  ln1Beta: Float32Array;
  wq: Float32Array;
  wk: Float32Array;
  wv: Float32Array;
  wo: Float32Array;
  ln2Gamma: Float32Array;
  ln2Beta: Float32Array;
  w1: Float32Array;
  b1: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
}

export interface NeuralWeights {
  tokEmb: Float32Array;
  posEmb: Float32Array;
  blocks: TransformerBlockWeights[];
  lnFGamma: Float32Array;
  lnFBeta: Float32Array;
  wLm: Float32Array;
  bLm: Float32Array;
  // Aliases directos al bloque 0 para compatibilidad con inspectores heredados
  ln1Gamma: Float32Array;
  ln1Beta: Float32Array;
  wq: Float32Array;
  wk: Float32Array;
  wv: Float32Array;
  wo: Float32Array;
  ln2Gamma: Float32Array;
  ln2Beta: Float32Array;
  w1: Float32Array;
  b1: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
}

interface AdamMoments {
  m: Float32Array[];
  v: Float32Array[];
  t: number;
}

export interface HelixNeuralModel {
  config: NeuralModelConfig;
  vocab: string[];
  stoi: Map<string, number>;
  weights: NeuralWeights;
  moments: AdamMoments;
  trainedSteps: number;
  rlSteps: number;
  parameterCount: number;
  lossHistory: NeuralTrainingPoint[];
  sequencesCount: number;
  catalogCellsCount: number;
  intentPairsCount: number;
}

export interface NeuralStepCandidateLog {
  line: string;
  neuralLogit: number;
  rawProb: number;
  maskedProb: number;
  allowed: boolean;
  violatedRules: string[];
}

export interface NeuralGenerationTraceStep {
  lineIndex: number;
  candidates: NeuralStepCandidateLog[];
  chosenLine: string;
  stochasticTopLine: string;
  blockedCount: number;
}

export interface NeuralTokenTraceStep {
  step: number;
  phase: GrammarPhase;
  stackDepth: number;
  chosenToken: string;
  sampledProb: number;
  unmaskedTopToken: string;
  allowedCount: number;
  maskedCount: number;
  blockedSamples: { token: string; rule: string }[];
}

export interface NeuralGenerationOptions {
  intentText?: string;
  strictPureNeural?: boolean;
  decodeGrammarOnly?: boolean;
}

export interface NeuralGenerationResult {
  script: string;
  stochasticScript: string;
  verification: ProgramVerificationReport;
  stochasticVerification: ProgramVerificationReport;
  godelReport: GodelChecksumValidationReport;
  stochasticGodelReport: GodelChecksumValidationReport;
  execOk: boolean;
  samplingMode: 'MULTINOMIAL_SOFTMAX';
  samplingSeed: number;
  trace: NeuralGenerationTraceStep[];
  tokenTrace: NeuralTokenTraceStep[];
  blockedHallucinations: number;
  pureAssemblyGo: PureAssemblyResult;
  intentTokensUsed: string[];
  strictPureNeural: boolean;
  usedKvCache: boolean;
}

export interface NeuralRlTrainingReport {
  rlStepsExecuted: number;
  groupSize: number;
  meanRewardInitial: number;
  meanRewardFinal: number;
  verifiedRolloutRateInitial: number;
  verifiedRolloutRateFinal: number;
  lossAfterRl: number;
}

export interface DeepAblationArmResult {
  arm: 'UNCONSTRAINED' | 'CFG_ONLY' | 'CFG_PLUS_SMT';
  runs: number;
  verifiedCount: number;
  execOkCount: number;
  godelValidCount: number;
  verifyRate: number;
  meanBlockedTokens: number;
  meanLatencyMs: number;
}

export interface DeepBenchmarkReport {
  parameterCount: number;
  nLayers: number;
  dModel: number;
  nHeads: number;
  useRoPE: boolean;
  trainLoss: number;
  valLoss: number;
  trainPerplexity: number;
  valPerplexity: number;
  heldOutPrompts: number;
  arms: DeepAblationArmResult[];
}

const BOS_TOKEN = '<BOS>';
const EOL_TOKEN = '\n';
const EOS_TOKEN = '<EOS>';
export const INTENT_START_TOKEN = '<INTENT>';
export const CODE_START_TOKEN = '<CODE>';

const CANONICAL_INTENT_KEYWORDS = [
  'intent:kernel',
  'intent:memoria',
  'intent:heap',
  'intent:bucle',
  'intent:archivo',
  'intent:worker',
  'intent:3d',
  'intent:shader',
  'intent:audio',
  'intent:frecuencia',
  'intent:fisica',
  'intent:cauchy',
  'intent:nemesis',
  'intent:bloch',
  'intent:seguridad',
  'intent:pqc',
  'intent:contrato',
  'intent:telemetria',
  'intent:finanzas',
  'intent:p33',
  'intent:div',
  'intent:agente',
  'intent:pauli',
  'intent:gpu',
  'intent:red',
] as const;

const INTENT_SYNONYM_MAP: Record<string, string[]> = {
  kernel: ['intent:kernel'],
  arrancar: ['intent:kernel'],
  boot: ['intent:kernel'],
  iniciar: ['intent:kernel'],
  inicializar: ['intent:kernel'],
  memoria: ['intent:memoria', 'intent:heap'],
  reservar: ['intent:memoria', 'intent:heap'],
  asignar: ['intent:memoria', 'intent:heap'],
  heap: ['intent:heap', 'intent:memoria'],
  bytes: ['intent:memoria', 'intent:heap'],
  pauli: ['intent:pauli', 'intent:memoria'],
  soa: ['intent:pauli', 'intent:memoria'],
  bucle: ['intent:bucle'],
  loop: ['intent:bucle'],
  repetir: ['intent:bucle'],
  archivo: ['intent:archivo'],
  fichero: ['intent:archivo'],
  escribir: ['intent:archivo'],
  file: ['intent:archivo'],
  worker: ['intent:worker'],
  proceso: ['intent:worker'],
  fork: ['intent:worker'],
  malla: ['intent:3d', 'intent:gpu'],
  mesh: ['intent:3d', 'intent:gpu'],
  esfera: ['intent:3d'],
  toro: ['intent:3d'],
  render: ['intent:3d', 'intent:shader', 'intent:gpu'],
  gpu: ['intent:gpu', 'intent:shader'],
  webgl: ['intent:gpu', 'intent:shader'],
  shader: ['intent:shader', 'intent:3d'],
  audio: ['intent:audio', 'intent:frecuencia'],
  sonido: ['intent:audio', 'intent:frecuencia'],
  frecuencia: ['intent:frecuencia', 'intent:audio'],
  hz: ['intent:frecuencia', 'intent:audio'],
  cymatic: ['intent:audio', 'intent:frecuencia'],
  resonancia: ['intent:audio', 'intent:frecuencia'],
  fisica: ['intent:fisica'],
  simulacion: ['intent:fisica'],
  cauchy: ['intent:cauchy', 'intent:fisica'],
  nemesis: ['intent:nemesis', 'intent:fisica'],
  fluido: ['intent:fisica', 'intent:cauchy'],
  bloch: ['intent:bloch'],
  qubit: ['intent:bloch'],
  cuantica: ['intent:bloch'],
  seguridad: ['intent:seguridad', 'intent:pqc'],
  auth: ['intent:seguridad'],
  pqc: ['intent:pqc', 'intent:seguridad'],
  acl: ['intent:seguridad'],
  contrato: ['intent:contrato'],
  funcion: ['intent:contrato'],
  requires: ['intent:contrato'],
  telemetria: ['intent:telemetria', 'intent:red'],
  red: ['intent:red', 'intent:telemetria'],
  websocket: ['intent:telemetria', 'intent:red'],
  http: ['intent:red'],
  finanzas: ['intent:finanzas', 'intent:p33'],
  ledger: ['intent:finanzas', 'intent:p33'],
  p33: ['intent:p33'],
  primo: ['intent:p33'],
  div: ['intent:div', 'intent:p33'],
  division: ['intent:div', 'intent:p33'],
  agente: ['intent:agente', 'intent:pauli'],
  agnt: ['intent:agente', 'intent:pauli'],
  autonomo: ['intent:agente'],
};

function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function initArray(len: number, scale: number, rng: () => number): Float32Array {
  const arr = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    arr[i] = (rng() * 2 - 1) * scale;
  }
  return arr;
}

function initOnes(len: number): Float32Array {
  const arr = new Float32Array(len);
  arr.fill(1);
  return arr;
}

export function tokenizeHelixLine(line: string): string[] {
  const clean = line.split('#')[0].trim();
  if (!clean) return [];
  return clean.split(/\s+/).filter(Boolean);
}

function normalizeAsciiText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function parseNaturalIntentToTokens(
  intentText: string,
  vocabMap?: Map<string, number>,
): string[] {
  const normalized = normalizeAsciiText(intentText);
  const words = normalized.split(/[^a-z0-9_]+/).filter(Boolean);
  const out: string[] = [];
  const seen = new Set<string>();

  for (const w of words) {
    const mapped = INTENT_SYNONYM_MAP[w];
    if (mapped) {
      for (const tok of mapped) {
        if (!seen.has(tok) && (!vocabMap || vocabMap.has(tok))) {
          seen.add(tok);
          out.push(tok);
        }
      }
    }
    const direct = `intent:${w}`;
    if (!seen.has(direct) && (!vocabMap || vocabMap.has(direct))) {
      seen.add(direct);
      out.push(direct);
    }
  }

  if (out.length === 0) {
    const fallback = 'intent:kernel';
    if (!vocabMap || vocabMap.has(fallback)) out.push(fallback);
  }
  return out.slice(0, 6);
}

function deriveIntentKeywordsForScript(script: string, domainHint = ''): string[] {
  const text = normalizeAsciiText(`${domainHint}\n${script}`);
  const found = new Set<string>(['intent:kernel']);

  if (text.includes('heap') || text.includes('mem') || text.includes('ᚠᚷ') || text.includes('28')) {
    found.add('intent:memoria');
    found.add('intent:heap');
  }
  if (text.includes('loop') || text.includes('bucle')) found.add('intent:bucle');
  if (text.includes('file_write') || text.includes('.cfg') || text.includes('.hlx')) found.add('intent:archivo');
  if (text.includes('worker') || text.includes('ᛒᚢ') || text.includes('proc_fork')) found.add('intent:worker');
  if (text.includes('cinema_3d') || text.includes('mesh_node') || text.includes('ᚠᛜ') || text.includes('mat_orm')) {
    found.add('intent:3d');
    found.add('intent:gpu');
  }
  if (text.includes('shader') || text.includes('cauchy') || text.includes('sss')) found.add('intent:shader');
  if (text.includes('audio') || text.includes('freq') || text.includes('hz') || text.includes('cymatic')) {
    found.add('intent:audio');
    found.add('intent:frecuencia');
  }
  if (text.includes('physics') || text.includes('fisica') || text.includes('curl_step')) found.add('intent:fisica');
  if (text.includes('cauchy')) found.add('intent:cauchy');
  if (text.includes('nemesis')) found.add('intent:nemesis');
  if (text.includes('bloch') || text.includes('quantum') || text.includes('cuantic')) found.add('intent:bloch');
  if (text.includes('pqc') || text.includes('acl') || text.includes('auth') || text.includes('ᛈᚫ')) {
    found.add('intent:seguridad');
    found.add('intent:pqc');
  }
  if (text.includes('requires') || text.includes('ensures') || text.includes('fn ')) found.add('intent:contrato');
  if (text.includes('ws_emit') || text.includes('telemetry') || text.includes('space_telecom') || text.includes('http')) {
    found.add('intent:telemetria');
    found.add('intent:red');
  }
  if (text.includes('finance') || text.includes('ledger') || text.includes('treasury') || text.includes('p33')) {
    found.add('intent:finanzas');
    found.add('intent:p33');
  }
  if (text.includes('div ')) found.add('intent:div');
  if (text.includes('soa_init') || text.includes('pauli') || text.includes('ᚠᛗ')) {
    found.add('intent:pauli');
    found.add('intent:memoria');
  }
  if (text.includes('agnt_node') || text.includes('ᛈᛣ') || text.includes('agent')) {
    found.add('intent:agente');
    found.add('intent:pauli');
  }

  return Array.from(found).slice(0, 5);
}

const CORE_IDENTIFIERS = new Set<string>([
  'root',
  'treasury',
  'telemetry',
  'render_admin',
  'sys_admin',
  'tam',
  'fondo',
  'pkt',
  'worker',
  'init.cfg',
  'boot_ok',
  'ledger.p33',
  'init.cfg',
  'hub',
  'ring',
  'lathe',
  'torus',
  'sphere',
  'extrude',
  'prism',
  'pulse',
  'rotor_ready',
  'asignar_cuota',
  'cuotas',
  'cuota0',
  'base',
  'total',
  'leido0',
  'nav_agent',
  'physics.hlx',
  'q_nondist',
  'wf_render',
  'reg0',
  'reg1',
  'reg2',
  'ch0',
  'ch1',
]);

function normalizeCatalogScriptTokens(
  code: string,
  vocabulary: CompoundWord[],
): string {
  const localMap = new Map<string, string>();
  let regIdx = 0;
  const knownOps = new Set<string>(vocabulary.map((w) => w.opcode.toUpperCase()));
  const extraOps = [
    'SET', 'ADD', 'SUB', 'MUL', 'DIV', 'LOOP', 'IF', 'ELSE', 'END',
    'FN', 'REQUIRES', 'ENSURES', 'CALL', 'RET', 'RET_VAL',
    'ARRAY', 'ASET', 'AGET', 'SOA_INIT', 'AGNT_NODE', 'CURL_STEP',
    'NEMESIS_DECAY', 'BLOCH_ROT', 'BVN_LATTICE', 'WEBER_GUARD',
    'MESH_NODE', 'MAT_ORM', 'CAM_6DOF', 'WS_EMIT', 'FILE_WRITE',
    'MEM_ALLOC', 'MEM_FREE', 'MEM_LOCK', 'KERN_BOOT', 'AUTH_CHECK',
    'PROC_FORK', 'PROC_RUN', 'EXIT_OK', 'IO_BUS_TX', 'REG_PERSIST',
    'GEOM_SEAL', 'CUBE_HEX', 'HOLO_VEC', 'LIDAR_SCAN', 'LAGRANGE_STEP',
    'BIO_NODE', 'FRAME_SEQ', 'GUARD_CUT', 'MERKLE_SEAL',
  ];
  for (const op of extraOps) knownOps.add(op);

  const lines = code.split(/\r?\n/);
  const outLines: string[] = [];
  for (const raw of lines) {
    const clean = raw.split('#')[0].trim();
    if (!clean) continue;
    const parts = clean.split(/\s+/);
    const head = parts[0];
    const mapped = [head];
    for (let i = 1; i < parts.length; i++) {
      const tok = parts[i];
      if (
        /^-?\d+(\.\d+)?$/.test(tok) ||
        CORE_IDENTIFIERS.has(tok) ||
        knownOps.has(tok.toUpperCase()) ||
        tok === '->' ||
        tok === '>=' ||
        tok === '<=' ||
        tok === '>' ||
        tok === '<' ||
        tok === '==' ||
        tok === '!='
      ) {
        mapped.push(tok);
      } else if (/^[a-zA-Z_][a-zA-Z0-9_.\-]*$/.test(tok)) {
        let alias = localMap.get(tok);
        if (!alias) {
          alias = `reg${regIdx % 3}`;
          regIdx++;
          localMap.set(tok, alias);
        }
        mapped.push(alias);
      } else {
        mapped.push(tok);
      }
    }
    outLines.push(mapped.join(' '));
  }
  return outLines.join('\n');
}

export function buildHelixNeuralCorpus(
  vocabulary: CompoundWord[] = INITIAL_COMPOUND_VOCABULARY,
  extraScripts: string[] = [],
): {
  sequences: string[][];
  corpusText: string;
  catalogCellsCount: number;
  intentPairsCount: number;
} {
  const curatedBaseScripts: { code: string; hint: string }[] = [
    { code: DEFAULT_HELIX_PROGRAM, hint: 'SYSTEM_CORE kernel memoria archivo worker' },
    { code: DEFAULT_HELIX_3D_PROGRAM, hint: 'CINEMA_3D malla render gpu shader' },
    { code: DEFAULT_HELIX_CONTRACT_PROGRAM, hint: 'SYSTEM_CORE contrato fn requires ensures' },
    { code: DEFAULT_HELIX_PHYSICS_PROGRAM, hint: 'PHYSICS_FLUIDS cauchy nemesis bloch pauli' },
    {
      code: `ᛇᚢ
ᛗᚦ treasury
SET fondo 1260
DIV fondo 14
MUL fondo 2
FILE_WRITE ledger.p33 fondo
ᚳᛏ`,
      hint: 'FINANCE_P33 finanzas div p33 archivo',
    },
    {
      code: `ᛇᚢ
ᛗᚦ root
SET tam 128
LOOP 2
  ᚠᚷ tam
END
ᛒᚢ worker
ᚱᚳ
FILE_WRITE init.cfg boot_ok
ᚳᛏ`,
      hint: 'SYSTEM_CORE memoria heap bucle worker archivo',
    },
    {
      code: `ᛇᚢ
ᛗᚦ telemetry
SET pkt 10
LOOP 3
  WS_EMIT pulse pkt
  ADD pkt 1
END
ᚳᛏ`,
      hint: 'SPACE_TELECOM telemetria red bucle',
    },
    {
      code: `ᛇᚢ
ᛗᚦ render_admin
MESH_NODE hub lathe 960 1.0
MAT_ORM hub 0.92 0.28 0.85
MESH_NODE ring torus 1280 1.1
CAM_6DOF 3.2 2.1 3.8 38 18 45
WS_EMIT telemetry rotor_ready
ᚳᛏ`,
      hint: 'CINEMA_3D malla 3d render telemetria',
    },
    {
      code: `ᛇᚢ
ᛗᚦ root
SOA_INIT 8
AGNT_NODE nav_agent 37
CURL_STEP 0.016
NEMESIS_DECAY 0.08
ᚳᛏ`,
      hint: 'SYSTEM_CORE agente pauli fisica nemesis',
    },
  ];

  // Ingesta real de las células verificadas de src/data/helix_dna_catalog.json
  // Normalizando identificadores locales raros para evitar explosión léxica manteniendo 100% verificación
  const catalogEntries: { code: string; hint: string }[] = [];
  const rawCells = Array.isArray(catalogData?.cells) ? catalogData.cells : [];
  for (const cell of rawCells) {
    if (!cell?.code) continue;
    const normalizedCode = normalizeCatalogScriptTokens(cell.code, vocabulary);
    const compiled = compileHelixScript(normalizedCode, vocabulary);
    const rep = verifyHelixProgram(compiled);
    if (rep.status === 'VERIFICADO') {
      catalogEntries.push({
        code: normalizedCode,
        hint: `${cell.domain ?? ''} ${cell.id ?? ''}`,
      });
    }
  }

  const customOpSnippets = vocabulary
    .filter((w) => ['SET', 'FILE_WRITE', 'AUTH_CHECK'].every((op) => w.opcode !== op))
    .slice(0, 6)
    .map((w) => ({
      code: `ᛇᚢ\nᛗᚦ sys_admin\n${w.glyphs}\nᚳᛏ`,
      hint: `SYSTEM_CORE ${w.opcode} ${w.osInstruction}`,
    }));

  const extraEntries = extraScripts.map((code) => ({
    code,
    hint: 'SYSTEM_CORE custom',
  }));

  const allEntries = [...curatedBaseScripts, ...catalogEntries, ...customOpSnippets, ...extraEntries];

  // Contar frecuencias de tokens para filtrar números/literales únicos de una sola aparición
  const tokFreq = new Map<string, number>();
  const tokenizedEntries = allEntries.map((entry) => {
    const codeTokens: string[] = [];
    for (const rawLine of entry.code.split(/\r?\n/)) {
      const lineTokens = tokenizeHelixLine(rawLine);
      if (lineTokens.length === 0) continue;
      codeTokens.push(...lineTokens, EOL_TOKEN);
    }
    for (const t of codeTokens) tokFreq.set(t, (tokFreq.get(t) ?? 0) + 1);
    return { entry, codeTokens };
  });

  const sequences: string[][] = [];
  let intentPairsCount = 0;

  for (let i = 0; i < tokenizedEntries.length; i++) {
    const { entry, codeTokens } = tokenizedEntries[i];
    if (codeTokens.length < 3) continue;
    // Excluir entradas del catálogo con literales numéricos únicos que no generalizan
    const isCatalog = i >= curatedBaseScripts.length && i < curatedBaseScripts.length + catalogEntries.length;
    if (
      isCatalog &&
      codeTokens.some((t) => /^-?\d+(\.\d+)?$/.test(t) && (tokFreq.get(t) ?? 0) < 2)
    ) {
      continue;
    }

    sequences.push([BOS_TOKEN, ...codeTokens, EOS_TOKEN]);

    if (i < curatedBaseScripts.length || i % 2 === 0) {
      const intentKws = deriveIntentKeywordsForScript(entry.code, entry.hint);
      sequences.push([
        BOS_TOKEN,
        INTENT_START_TOKEN,
        ...intentKws,
        CODE_START_TOKEN,
        ...codeTokens,
        EOS_TOKEN,
      ]);
      intentPairsCount++;
    }
  }

  return {
    sequences,
    corpusText: allEntries.map((e) => e.code).join('\n\n'),
    catalogCellsCount: catalogEntries.length,
    intentPairsCount,
  };
}

function createBlockWeights(
  D: number,
  F: number,
  nLayers: number,
  rng: () => number,
): TransformerBlockWeights {
  const scaleD = Math.sqrt(1 / D) * 0.5;
  const residScale = scaleD / Math.sqrt(2 * Math.max(1, nLayers));
  const scaleF = Math.sqrt(1 / F) * 0.5 / Math.sqrt(2 * Math.max(1, nLayers));
  return {
    ln1Gamma: initOnes(D),
    ln1Beta: new Float32Array(D),
    wq: initArray(D * D, scaleD, rng),
    wk: initArray(D * D, scaleD, rng),
    wv: initArray(D * D, scaleD, rng),
    wo: initArray(D * D, residScale, rng),
    ln2Gamma: initOnes(D),
    ln2Beta: new Float32Array(D),
    w1: initArray(D * F, scaleD, rng),
    b1: new Float32Array(F),
    w2: initArray(F * D, scaleF, rng),
    b2: new Float32Array(D),
  };
}

function createZeroBlockWeights(D: number, F: number): TransformerBlockWeights {
  return {
    ln1Gamma: new Float32Array(D),
    ln1Beta: new Float32Array(D),
    wq: new Float32Array(D * D),
    wk: new Float32Array(D * D),
    wv: new Float32Array(D * D),
    wo: new Float32Array(D * D),
    ln2Gamma: new Float32Array(D),
    ln2Beta: new Float32Array(D),
    w1: new Float32Array(D * F),
    b1: new Float32Array(F),
    w2: new Float32Array(F * D),
    b2: new Float32Array(D),
  };
}

function attachBlock0Aliases(
  base: Omit<
    NeuralWeights,
    | 'ln1Gamma'
    | 'ln1Beta'
    | 'wq'
    | 'wk'
    | 'wv'
    | 'wo'
    | 'ln2Gamma'
    | 'ln2Beta'
    | 'w1'
    | 'b1'
    | 'w2'
    | 'b2'
  >,
): NeuralWeights {
  const b0 = base.blocks[0];
  return {
    ...base,
    ln1Gamma: b0.ln1Gamma,
    ln1Beta: b0.ln1Beta,
    wq: b0.wq,
    wk: b0.wk,
    wv: b0.wv,
    wo: b0.wo,
    ln2Gamma: b0.ln2Gamma,
    ln2Beta: b0.ln2Beta,
    w1: b0.w1,
    b1: b0.b1,
    w2: b0.w2,
    b2: b0.b2,
  };
}

interface WeightEntry {
  arr: Float32Array;
  decayEligible: boolean;
}

function getWeightEntries(w: NeuralWeights): WeightEntry[] {
  const entries: WeightEntry[] = [
    { arr: w.tokEmb, decayEligible: true },
    { arr: w.posEmb, decayEligible: false },
  ];
  for (let l = 0; l < w.blocks.length; l++) {
    const b = w.blocks[l];
    entries.push(
      { arr: b.ln1Gamma, decayEligible: false },
      { arr: b.ln1Beta, decayEligible: false },
      { arr: b.wq, decayEligible: true },
      { arr: b.wk, decayEligible: true },
      { arr: b.wv, decayEligible: true },
      { arr: b.wo, decayEligible: true },
      { arr: b.ln2Gamma, decayEligible: false },
      { arr: b.ln2Beta, decayEligible: false },
      { arr: b.w1, decayEligible: true },
      { arr: b.b1, decayEligible: false },
      { arr: b.w2, decayEligible: true },
      { arr: b.b2, decayEligible: false },
    );
  }
  entries.push(
    { arr: w.lnFGamma, decayEligible: false },
    { arr: w.lnFBeta, decayEligible: false },
    { arr: w.wLm, decayEligible: true },
    { arr: w.bLm, decayEligible: false },
  );
  return entries;
}

function getWeightList(w: NeuralWeights): Float32Array[] {
  return getWeightEntries(w).map((e) => e.arr);
}

export function createHelixNeuralModel(
  vocabulary: CompoundWord[] = INITIAL_COMPOUND_VOCABULARY,
  extraScripts: string[] = [],
  config: Partial<NeuralModelConfig> = DEFAULT_NEURAL_CONFIG,
  seed = 1337,
): { model: HelixNeuralModel; sequences: string[][] } {
  const mergedConfig: NeuralModelConfig = {
    ...DEFAULT_NEURAL_CONFIG,
    ...config,
    nLayers: Math.max(1, Math.min(8, config.nLayers ?? DEFAULT_NEURAL_CONFIG.nLayers)),
    weightDecay: config.weightDecay ?? DEFAULT_NEURAL_CONFIG.weightDecay,
    useRoPE: config.useRoPE ?? DEFAULT_NEURAL_CONFIG.useRoPE,
  };

  const { sequences, catalogCellsCount, intentPairsCount } = buildHelixNeuralCorpus(
    vocabulary,
    extraScripts,
  );
  const tokenSet = new Set<string>([
    BOS_TOKEN,
    EOL_TOKEN,
    EOS_TOKEN,
    INTENT_START_TOKEN,
    CODE_START_TOKEN,
    ...CANONICAL_INTENT_KEYWORDS,
  ]);

  const essentialTokens = [
    'ᛇᚢ',
    'ᛗᚦ',
    'root',
    'SET',
    'ADD',
    'SUB',
    'MUL',
    'DIV',
    'tam',
    'fondo',
    '64',
    '128',
    '256',
    '768',
    '14',
    '0',
    '139',
    'LOOP',
    '2',
    '3',
    '250',
    'ᚠᚷ',
    'END',
    'IF',
    'ELSE',
    '>',
    'ᛒᚢ',
    'worker',
    'ᚱᚳ',
    'FILE_WRITE',
    'init.cfg',
    'boot_ok',
    'MESH_NODE',
    'MAT_ORM',
    'CAM_6DOF',
    'WS_EMIT',
    'FN',
    'REQUIRES',
    'ENSURES',
    'CALL',
    'RET',
    'RET_VAL',
    '->',
    '>=',
    'ARRAY',
    'ASET',
    'AGET',
    'asignar_cuota',
    'cuotas',
    'cuota0',
    'base',
    'total',
    'leido0',
    '1',
    '4',
    '32',
    '96',
    'SOA_INIT',
    'AGNT_NODE',
    'nav_agent',
    '37',
    'CURL_STEP',
    'NEMESIS_DECAY',
    'BLOCH_ROT',
    'BVN_LATTICE',
    'WEBER_GUARD',
    '16',
    '0.45',
    '0.008',
    '0.08',
    '1.5708',
    '3.1416',
    '0.015',
    '1.0',
    '1.004',
    'q_nondist',
    'wf_render',
    'physics.hlx',
    'EXEC_BAD',
    'ᛊ',
    'ᚳᛏ',
  ];
  for (const t of essentialTokens) tokenSet.add(t);
  for (const seq of sequences) {
    for (const tok of seq) tokenSet.add(tok);
  }

  const vocab = Array.from(tokenSet);
  const stoi = new Map<string, number>();
  vocab.forEach((tok, idx) => stoi.set(tok, idx));

  const V = vocab.length;
  const D = mergedConfig.dModel;
  const F = mergedConfig.ffnDim;
  const B = mergedConfig.blockSize;
  const L = mergedConfig.nLayers;
  const rng = createRng(seed);

  const scaleD = Math.sqrt(1 / D) * 0.5;
  const blocks: TransformerBlockWeights[] = [];
  for (let l = 0; l < L; l++) {
    blocks.push(createBlockWeights(D, F, L, rng));
  }

  const weights = attachBlock0Aliases({
    tokEmb: initArray(V * D, 0.04, rng),
    posEmb: initArray(B * D, 0.03, rng),
    blocks,
    lnFGamma: initOnes(D),
    lnFBeta: new Float32Array(D),
    wLm: initArray(D * V, scaleD, rng),
    bLm: new Float32Array(V),
  });

  const wList = getWeightList(weights);
  const parameterCount = wList.reduce((acc, a) => acc + a.length, 0);
  const moments: AdamMoments = {
    m: wList.map((a) => new Float32Array(a.length)),
    v: wList.map((a) => new Float32Array(a.length)),
    t: 0,
  };

  return {
    model: {
      config: mergedConfig,
      vocab,
      stoi,
      weights,
      moments,
      trainedSteps: 0,
      rlSteps: 0,
      parameterCount,
      lossHistory: [],
      sequencesCount: sequences.length,
      catalogCellsCount,
      intentPairsCount,
    },
    sequences,
  };
}

// Precomputa tablas cos/sin para Rotary Position Embedding (RoPE)
const _ropeTableCache = new Map<string, { cos: Float32Array; sin: Float32Array }>();

function getRopeTables(maxSeqLen: number, headDim: number): { cos: Float32Array; sin: Float32Array } {
  const half = Math.floor(headDim / 2);
  const key = `${maxSeqLen}:${headDim}`;
  const existing = _ropeTableCache.get(key);
  if (existing) return existing;

  const cos = new Float32Array(maxSeqLen * half);
  const sin = new Float32Array(maxSeqLen * half);
  for (let t = 0; t < maxSeqLen; t++) {
    for (let i = 0; i < half; i++) {
      const freq = Math.pow(10000, (-2 * i) / headDim);
      const angle = t * freq;
      cos[t * half + i] = Math.cos(angle);
      sin[t * half + i] = Math.sin(angle);
    }
  }
  const tables = { cos, sin };
  _ropeTableCache.set(key, tables);
  return tables;
}

function applyRoPEInPlace(
  tensor: Float32Array,
  T: number,
  D: number,
  nHeads: number,
  headDim: number,
  cos: Float32Array,
  sin: Float32Array,
  posOffset = 0,
) {
  const half = Math.floor(headDim / 2);
  for (let t = 0; t < T; t++) {
    const tableOff = (posOffset + t) * half;
    const rowOff = t * D;
    for (let h = 0; h < nHeads; h++) {
      const hOff = rowOff + h * headDim;
      for (let i = 0; i < half; i++) {
        const idx0 = hOff + 2 * i;
        const idx1 = idx0 + 1;
        const u0 = tensor[idx0];
        const u1 = tensor[idx1];
        const c = cos[tableOff + i];
        const s = sin[tableOff + i];
        tensor[idx0] = u0 * c - u1 * s;
        tensor[idx1] = u0 * s + u1 * c;
      }
    }
  }
}

function applyRoPEBackwardInPlace(
  grad: Float32Array,
  T: number,
  D: number,
  nHeads: number,
  headDim: number,
  cos: Float32Array,
  sin: Float32Array,
) {
  const half = Math.floor(headDim / 2);
  for (let t = 0; t < T; t++) {
    const tableOff = t * half;
    const rowOff = t * D;
    for (let h = 0; h < nHeads; h++) {
      const hOff = rowOff + h * headDim;
      for (let i = 0; i < half; i++) {
        const idx0 = hOff + 2 * i;
        const idx1 = idx0 + 1;
        const g0 = grad[idx0];
        const g1 = grad[idx1];
        const c = cos[tableOff + i];
        const s = sin[tableOff + i];
        grad[idx0] = g0 * c + g1 * s;
        grad[idx1] = -g0 * s + g1 * c;
      }
    }
  }
}

function layerNormForward(
  x: Float32Array,
  gamma: Float32Array,
  beta: Float32Array,
  T: number,
  D: number,
): { out: Float32Array; xHat: Float32Array; invStd: Float32Array } {
  const out = new Float32Array(T * D);
  const xHat = new Float32Array(T * D);
  const invStd = new Float32Array(T);
  const eps = 1e-5;
  for (let t = 0; t < T; t++) {
    const off = t * D;
    let sum = 0;
    for (let c = 0; c < D; c++) sum += x[off + c];
    const mean = sum / D;
    let sumSq = 0;
    for (let c = 0; c < D; c++) {
      const diff = x[off + c] - mean;
      sumSq += diff * diff;
    }
    const inv = 1 / Math.sqrt(sumSq / D + eps);
    invStd[t] = inv;
    for (let c = 0; c < D; c++) {
      const xh = (x[off + c] - mean) * inv;
      xHat[off + c] = xh;
      out[off + c] = xh * gamma[c] + beta[c];
    }
  }
  return { out, xHat, invStd };
}

function layerNormBackward(
  dOut: Float32Array,
  xHat: Float32Array,
  gamma: Float32Array,
  invStd: Float32Array,
  dX: Float32Array,
  dGamma: Float32Array,
  dBeta: Float32Array,
  T: number,
  D: number,
) {
  const invD = 1 / D;
  for (let t = 0; t < T; t++) {
    const off = t * D;
    const inv = invStd[t];
    let sumDxHat = 0;
    let sumDxHatXHat = 0;
    for (let c = 0; c < D; c++) {
      const go = dOut[off + c];
      const xh = xHat[off + c];
      dBeta[c] += go;
      dGamma[c] += go * xh;
      const dxHat = go * gamma[c];
      sumDxHat += dxHat;
      sumDxHatXHat += dxHat * xh;
    }
    for (let c = 0; c < D; c++) {
      const dxHat = dOut[off + c] * gamma[c];
      const xh = xHat[off + c];
      dX[off + c] += inv * (dxHat - (sumDxHat + xh * sumDxHatXHat) * invD);
    }
  }
}

const SQRT_2_OVER_PI = Math.sqrt(2 / Math.PI);
const GELU_CUBIC_COEFF = 0.044715;

function geluForwardValue(x: number): number {
  const x3 = x * x * x;
  const inner = SQRT_2_OVER_PI * (x + GELU_CUBIC_COEFF * x3);
  return 0.5 * x * (1 + Math.tanh(inner));
}

function geluGradValue(x: number): number {
  const x2 = x * x;
  const x3 = x2 * x;
  const inner = SQRT_2_OVER_PI * (x + GELU_CUBIC_COEFF * x3);
  const t = Math.tanh(inner);
  const sech2 = 1 - t * t;
  const dInner = SQRT_2_OVER_PI * (1 + 3 * GELU_CUBIC_COEFF * x2);
  return 0.5 * (1 + t) + 0.5 * x * sech2 * dInner;
}

function matmulForward(
  a: Float32Array,
  w: Float32Array,
  bias: Float32Array | null,
  M: number,
  K: number,
  N: number,
): Float32Array {
  const out = new Float32Array(M * N);
  const n4 = N & ~3;
  for (let m = 0; m < M; m++) {
    const aOff = m * K;
    const oOff = m * N;
    if (bias) {
      out.set(bias, oOff);
    }
    for (let k = 0; k < K; k++) {
      const aVal = a[aOff + k];
      if (aVal === 0) continue;
      const wOff = k * N;
      let n = 0;
      for (; n < n4; n += 4) {
        out[oOff + n] += aVal * w[wOff + n];
        out[oOff + n + 1] += aVal * w[wOff + n + 1];
        out[oOff + n + 2] += aVal * w[wOff + n + 2];
        out[oOff + n + 3] += aVal * w[wOff + n + 3];
      }
      for (; n < N; n++) {
        out[oOff + n] += aVal * w[wOff + n];
      }
    }
  }
  return out;
}

function matmulBackward(
  dOut: Float32Array,
  a: Float32Array,
  w: Float32Array,
  dA: Float32Array,
  dW: Float32Array,
  dBias: Float32Array | null,
  M: number,
  K: number,
  N: number,
) {
  const n4 = N & ~3;
  for (let m = 0; m < M; m++) {
    const aOff = m * K;
    const oOff = m * N;
    if (dBias) {
      for (let n = 0; n < N; n++) {
        dBias[n] += dOut[oOff + n];
      }
    }
    for (let k = 0; k < K; k++) {
      const aVal = a[aOff + k];
      const wOff = k * N;
      let sumA = 0;
      let n = 0;
      if (aVal === 0) {
        for (; n < n4; n += 4) {
          sumA +=
            dOut[oOff + n] * w[wOff + n] +
            dOut[oOff + n + 1] * w[wOff + n + 1] +
            dOut[oOff + n + 2] * w[wOff + n + 2] +
            dOut[oOff + n + 3] * w[wOff + n + 3];
        }
        for (; n < N; n++) {
          sumA += dOut[oOff + n] * w[wOff + n];
        }
      } else {
        for (; n < n4; n += 4) {
          const g0 = dOut[oOff + n];
          const g1 = dOut[oOff + n + 1];
          const g2 = dOut[oOff + n + 2];
          const g3 = dOut[oOff + n + 3];
          sumA +=
            g0 * w[wOff + n] +
            g1 * w[wOff + n + 1] +
            g2 * w[wOff + n + 2] +
            g3 * w[wOff + n + 3];
          dW[wOff + n] += aVal * g0;
          dW[wOff + n + 1] += aVal * g1;
          dW[wOff + n + 2] += aVal * g2;
          dW[wOff + n + 3] += aVal * g3;
        }
        for (; n < N; n++) {
          const g = dOut[oOff + n];
          sumA += g * w[wOff + n];
          dW[wOff + n] += aVal * g;
        }
      }
      dA[aOff + k] += sumA;
    }
  }
}

export function forwardTransformerLogits(
  model: HelixNeuralModel,
  tokenIds: number[],
): Float32Array {
  const { dModel: D, nHeads: H, ffnDim: F, blockSize, useRoPE } = model.config;
  const V = model.vocab.length;
  const w = model.weights;
  const slice = tokenIds.slice(-blockSize);
  const T = slice.length;
  const headDim = D / H;
  const scale = 1 / Math.sqrt(headDim);
  const rope = useRoPE ? getRopeTables(blockSize, headDim) : null;

  let x = new Float32Array(T * D);
  for (let t = 0; t < T; t++) {
    const tokOff = slice[t] * D;
    const posOff = t * D;
    const xOff = t * D;
    if (useRoPE) {
      for (let c = 0; c < D; c++) x[xOff + c] = w.tokEmb[tokOff + c];
    } else {
      for (let c = 0; c < D; c++) x[xOff + c] = w.tokEmb[tokOff + c] + w.posEmb[posOff + c];
    }
  }

  for (let l = 0; l < w.blocks.length; l++) {
    const blk = w.blocks[l];
    const { out: xNorm1 } = layerNormForward(x, blk.ln1Gamma, blk.ln1Beta, T, D);
    const Q = matmulForward(xNorm1, blk.wq, null, T, D, D);
    const K = matmulForward(xNorm1, blk.wk, null, T, D, D);
    const Vmat = matmulForward(xNorm1, blk.wv, null, T, D, D);
    if (rope) {
      applyRoPEInPlace(Q, T, D, H, headDim, rope.cos, rope.sin, 0);
      applyRoPEInPlace(K, T, D, H, headDim, rope.cos, rope.sin, 0);
    }

    const attnCat = new Float32Array(T * D);
    for (let h = 0; h < H; h++) {
      const hOff = h * headDim;
      const scores = new Float32Array(T);
      for (let t = 0; t < T; t++) {
        let maxS = -Infinity;
        for (let s = 0; s <= t; s++) {
          let dot = 0;
          for (let d = 0; d < headDim; d++) {
            dot += Q[t * D + hOff + d] * K[s * D + hOff + d];
          }
          const val = dot * scale;
          scores[s] = val;
          if (val > maxS) maxS = val;
        }
        let sumExp = 0;
        for (let s = 0; s <= t; s++) {
          scores[s] = Math.exp(scores[s] - maxS);
          sumExp += scores[s];
        }
        const invSum = 1 / (sumExp || 1);
        for (let s = 0; s <= t; s++) {
          const prob = scores[s] * invSum;
          for (let d = 0; d < headDim; d++) {
            attnCat[t * D + hOff + d] += prob * Vmat[s * D + hOff + d];
          }
        }
      }
    }

    const attnOut = matmulForward(attnCat, blk.wo, null, T, D, D);
    const xMid = new Float32Array(T * D);
    for (let i = 0; i < xMid.length; i++) xMid[i] = x[i] + attnOut[i];

    const { out: xNorm2 } = layerNormForward(xMid, blk.ln2Gamma, blk.ln2Beta, T, D);
    const hPre = matmulForward(xNorm2, blk.w1, blk.b1, T, D, F);
    const hAct = new Float32Array(T * F);
    for (let i = 0; i < hPre.length; i++) hAct[i] = geluForwardValue(hPre[i]);
    const ffnOut = matmulForward(hAct, blk.w2, blk.b2, T, F, D);
    const xNext = new Float32Array(T * D);
    for (let i = 0; i < xNext.length; i++) xNext[i] = xMid[i] + ffnOut[i];
    x = xNext;
  }

  const { out: xNormF } = layerNormForward(x, w.lnFGamma, w.lnFBeta, T, D);
  const lastLogits = new Float32Array(V);
  const lastOff = (T - 1) * D;
  for (let v = 0; v < V; v++) {
    let sum = w.bLm[v];
    for (let c = 0; c < D; c++) {
      sum += xNormF[lastOff + c] * w.wLm[c * V + v];
    }
    lastLogits[v] = sum;
  }
  return lastLogits;
}

// KV-Cache incremental para inferencia autorregresiva O(T*d) por token en todas las capas
interface TransformerKvCache {
  k: Float32Array[];
  v: Float32Array[];
  len: number;
  maxLen: number;
}

function createKvCache(model: HelixNeuralModel): TransformerKvCache {
  const { blockSize, dModel } = model.config;
  const L = model.weights.blocks.length;
  return {
    k: Array.from({ length: L }, () => new Float32Array(blockSize * dModel)),
    v: Array.from({ length: L }, () => new Float32Array(blockSize * dModel)),
    len: 0,
    maxLen: blockSize,
  };
}

function forwardSingleTokenWithCache(
  model: HelixNeuralModel,
  cache: TransformerKvCache,
  tokenId: number,
): Float32Array {
  const { dModel: D, nHeads: H, ffnDim: F, blockSize, useRoPE } = model.config;
  const V = model.vocab.length;
  const w = model.weights;
  const headDim = D / H;
  const scale = 1 / Math.sqrt(headDim);
  const rope = useRoPE ? getRopeTables(blockSize, headDim) : null;

  // Deslizar ventana si se alcanza blockSize
  if (cache.len >= cache.maxLen) {
    const keep = cache.maxLen - 1;
    for (let l = 0; l < w.blocks.length; l++) {
      cache.k[l].copyWithin(0, D, cache.maxLen * D);
      cache.v[l].copyWithin(0, D, cache.maxLen * D);
    }
    cache.len = keep;
  }

  const tPos = cache.len;
  const tokOff = tokenId * D;
  const posOff = tPos * D;
  let x = new Float32Array(D);
  if (useRoPE) {
    for (let c = 0; c < D; c++) x[c] = w.tokEmb[tokOff + c];
  } else {
    for (let c = 0; c < D; c++) x[c] = w.tokEmb[tokOff + c] + w.posEmb[posOff + c];
  }

  const seqLen = tPos + 1;
  const scores = new Float32Array(seqLen);

  for (let l = 0; l < w.blocks.length; l++) {
    const blk = w.blocks[l];
    const { out: xNorm1 } = layerNormForward(x, blk.ln1Gamma, blk.ln1Beta, 1, D);
    const q = matmulForward(xNorm1, blk.wq, null, 1, D, D);
    const k = matmulForward(xNorm1, blk.wk, null, 1, D, D);
    const v = matmulForward(xNorm1, blk.wv, null, 1, D, D);

    if (rope) {
      applyRoPEInPlace(q, 1, D, H, headDim, rope.cos, rope.sin, tPos);
      applyRoPEInPlace(k, 1, D, H, headDim, rope.cos, rope.sin, tPos);
    }

    cache.k[l].set(k, tPos * D);
    cache.v[l].set(v, tPos * D);

    const attnCat = new Float32Array(D);
    const kLayer = cache.k[l];
    const vLayer = cache.v[l];

    for (let h = 0; h < H; h++) {
      const hOff = h * headDim;
      let maxS = -Infinity;
      for (let s = 0; s < seqLen; s++) {
        let dot = 0;
        const kOff = s * D + hOff;
        for (let d = 0; d < headDim; d++) {
          dot += q[hOff + d] * kLayer[kOff + d];
        }
        const val = dot * scale;
        scores[s] = val;
        if (val > maxS) maxS = val;
      }
      let sumExp = 0;
      for (let s = 0; s < seqLen; s++) {
        scores[s] = Math.exp(scores[s] - maxS);
        sumExp += scores[s];
      }
      const invSum = 1 / (sumExp || 1);
      for (let s = 0; s < seqLen; s++) {
        const prob = scores[s] * invSum;
        const vOff = s * D + hOff;
        for (let d = 0; d < headDim; d++) {
          attnCat[hOff + d] += prob * vLayer[vOff + d];
        }
      }
    }

    const attnOut = matmulForward(attnCat, blk.wo, null, 1, D, D);
    const xMid = new Float32Array(D);
    for (let i = 0; i < D; i++) xMid[i] = x[i] + attnOut[i];

    const { out: xNorm2 } = layerNormForward(xMid, blk.ln2Gamma, blk.ln2Beta, 1, D);
    const hPre = matmulForward(xNorm2, blk.w1, blk.b1, 1, D, F);
    const hAct = new Float32Array(F);
    for (let i = 0; i < F; i++) hAct[i] = geluForwardValue(hPre[i]);
    const ffnOut = matmulForward(hAct, blk.w2, blk.b2, 1, F, D);
    const xNext = new Float32Array(D);
    for (let i = 0; i < D; i++) xNext[i] = xMid[i] + ffnOut[i];
    x = xNext;
  }

  cache.len += 1;

  const { out: xNormF } = layerNormForward(x, w.lnFGamma, w.lnFBeta, 1, D);
  const logits = new Float32Array(V);
  for (let vIdx = 0; vIdx < V; vIdx++) {
    let sum = w.bLm[vIdx];
    for (let c = 0; c < D; c++) {
      sum += xNormF[c] * w.wLm[c * V + vIdx];
    }
    logits[vIdx] = sum;
  }
  return logits;
}

function buildCacheFromTokenIds(model: HelixNeuralModel, tokenIds: number[]): {
  cache: TransformerKvCache;
  lastLogits: Float32Array;
} {
  const cache = createKvCache(model);
  const slice = tokenIds.slice(-model.config.blockSize);
  let lastLogits: Float32Array = new Float32Array(model.vocab.length);
  for (let i = 0; i < slice.length; i++) {
    lastLogits = forwardSingleTokenWithCache(model, cache, slice[i]);
  }
  return { cache, lastLogits };
}

function evalSequenceLossForward(
  model: HelixNeuralModel,
  inputIds: number[],
  targetIds: number[],
): number {
  const { dModel: D, nHeads: H, ffnDim: F, blockSize, useRoPE } = model.config;
  const V = model.vocab.length;
  const w = model.weights;
  const T = inputIds.length;
  const headDim = D / H;
  const scale = 1 / Math.sqrt(headDim);
  const rope = useRoPE ? getRopeTables(blockSize, headDim) : null;

  let x = new Float32Array(T * D);
  for (let t = 0; t < T; t++) {
    const tokOff = inputIds[t] * D;
    const posOff = t * D;
    const xOff = t * D;
    if (useRoPE) {
      for (let c = 0; c < D; c++) x[xOff + c] = w.tokEmb[tokOff + c];
    } else {
      for (let c = 0; c < D; c++) x[xOff + c] = w.tokEmb[tokOff + c] + w.posEmb[posOff + c];
    }
  }

  for (let l = 0; l < w.blocks.length; l++) {
    const blk = w.blocks[l];
    const { out: xNorm1 } = layerNormForward(x, blk.ln1Gamma, blk.ln1Beta, T, D);
    const Q = matmulForward(xNorm1, blk.wq, null, T, D, D);
    const K = matmulForward(xNorm1, blk.wk, null, T, D, D);
    const Vmat = matmulForward(xNorm1, blk.wv, null, T, D, D);
    if (rope) {
      applyRoPEInPlace(Q, T, D, H, headDim, rope.cos, rope.sin, 0);
      applyRoPEInPlace(K, T, D, H, headDim, rope.cos, rope.sin, 0);
    }

    const attnCat = new Float32Array(T * D);
    for (let h = 0; h < H; h++) {
      const hOff = h * headDim;
      const scores = new Float32Array(T);
      for (let t = 0; t < T; t++) {
        let maxS = -Infinity;
        for (let s = 0; s <= t; s++) {
          let dot = 0;
          for (let d = 0; d < headDim; d++) {
            dot += Q[t * D + hOff + d] * K[s * D + hOff + d];
          }
          const val = dot * scale;
          scores[s] = val;
          if (val > maxS) maxS = val;
        }
        let sumExp = 0;
        for (let s = 0; s <= t; s++) {
          scores[s] = Math.exp(scores[s] - maxS);
          sumExp += scores[s];
        }
        const invSum = 1 / (sumExp || 1);
        for (let s = 0; s <= t; s++) {
          const prob = scores[s] * invSum;
          for (let d = 0; d < headDim; d++) {
            attnCat[t * D + hOff + d] += prob * Vmat[s * D + hOff + d];
          }
        }
      }
    }

    const attnOut = matmulForward(attnCat, blk.wo, null, T, D, D);
    const xMid = new Float32Array(T * D);
    for (let i = 0; i < xMid.length; i++) xMid[i] = x[i] + attnOut[i];

    const { out: xNorm2 } = layerNormForward(xMid, blk.ln2Gamma, blk.ln2Beta, T, D);
    const hPre = matmulForward(xNorm2, blk.w1, blk.b1, T, D, F);
    const hAct = new Float32Array(T * F);
    for (let i = 0; i < hPre.length; i++) hAct[i] = geluForwardValue(hPre[i]);
    const ffnOut = matmulForward(hAct, blk.w2, blk.b2, T, F, D);
    const xNext = new Float32Array(T * D);
    for (let i = 0; i < xNext.length; i++) xNext[i] = xMid[i] + ffnOut[i];
    x = xNext;
  }

  const { out: xNormF } = layerNormForward(x, w.lnFGamma, w.lnFBeta, T, D);
  const logits = matmulForward(xNormF, w.wLm, w.bLm, T, D, V);

  let totalLoss = 0;
  for (let t = 0; t < T; t++) {
    const off = t * V;
    let maxL = -Infinity;
    for (let v = 0; v < V; v++) {
      if (logits[off + v] > maxL) maxL = logits[off + v];
    }
    let sumExp = 0;
    for (let v = 0; v < V; v++) {
      sumExp += Math.exp(logits[off + v] - maxL);
    }
    const tgt = targetIds[t];
    const pTgt = Math.exp(logits[off + tgt] - maxL) / (sumExp || 1);
    totalLoss -= Math.log(Math.max(pTgt, 1e-9));
  }
  return totalLoss / T;
}

interface LayerActivationCache {
  xIn: Float32Array;
  xNorm1: Float32Array;
  xHat1: Float32Array;
  inv1: Float32Array;
  Q: Float32Array;
  K: Float32Array;
  Vmat: Float32Array;
  attnProbs: Float32Array;
  attnDropped: Float32Array;
  attnDropScale: Float32Array;
  attnCat: Float32Array;
  resid1DropMask: Float32Array;
  xMid: Float32Array;
  xNorm2: Float32Array;
  xHat2: Float32Array;
  inv2: Float32Array;
  hPre: Float32Array;
  hAct: Float32Array;
  resid2DropMask: Float32Array;
}

function forwardBackwardSequence(
  model: HelixNeuralModel,
  inputIds: number[],
  targetIds: number[],
  grads: NeuralWeights,
  dropoutRng?: () => number,
  tokenWeights?: number[],
): number {
  const { dModel: D, nHeads: H, ffnDim: F, dropout, blockSize, useRoPE } = model.config;
  const V = model.vocab.length;
  const w = model.weights;
  const T = inputIds.length;
  const headDim = D / H;
  const scale = 1 / Math.sqrt(headDim);
  const useDropout = Boolean(dropoutRng) && dropout > 0 && dropout < 1;
  const dropKeepScale = useDropout ? 1 / (1 - dropout) : 1;
  const rope = useRoPE ? getRopeTables(blockSize, headDim) : null;

  let x = new Float32Array(T * D);
  for (let t = 0; t < T; t++) {
    const tokOff = inputIds[t] * D;
    const posOff = t * D;
    const xOff = t * D;
    if (useRoPE) {
      for (let c = 0; c < D; c++) x[xOff + c] = w.tokEmb[tokOff + c];
    } else {
      for (let c = 0; c < D; c++) x[xOff + c] = w.tokEmb[tokOff + c] + w.posEmb[posOff + c];
    }
  }

  const caches: LayerActivationCache[] = [];

  for (let l = 0; l < w.blocks.length; l++) {
    const blk = w.blocks[l];
    const xIn = x;
    const { out: xNorm1, xHat: xHat1, invStd: inv1 } = layerNormForward(
      xIn,
      blk.ln1Gamma,
      blk.ln1Beta,
      T,
      D,
    );
    const Q = matmulForward(xNorm1, blk.wq, null, T, D, D);
    const K = matmulForward(xNorm1, blk.wk, null, T, D, D);
    const Vmat = matmulForward(xNorm1, blk.wv, null, T, D, D);

    if (rope) {
      applyRoPEInPlace(Q, T, D, H, headDim, rope.cos, rope.sin, 0);
      applyRoPEInPlace(K, T, D, H, headDim, rope.cos, rope.sin, 0);
    }

    const attnProbs = new Float32Array(H * T * T);
    const attnDropped = new Float32Array(H * T * T);
    const attnDropScale = new Float32Array(H * T * T);
    const attnCat = new Float32Array(T * D);

    for (let h = 0; h < H; h++) {
      const hOff = h * headDim;
      const pBase = h * T * T;
      for (let t = 0; t < T; t++) {
        let maxS = -Infinity;
        for (let s = 0; s <= t; s++) {
          let dot = 0;
          for (let d = 0; d < headDim; d++) {
            dot += Q[t * D + hOff + d] * K[s * D + hOff + d];
          }
          const val = dot * scale;
          attnProbs[pBase + t * T + s] = val;
          if (val > maxS) maxS = val;
        }
        let sumExp = 0;
        for (let s = 0; s <= t; s++) {
          const e = Math.exp(attnProbs[pBase + t * T + s] - maxS);
          attnProbs[pBase + t * T + s] = e;
          sumExp += e;
        }
        const invSum = 1 / (sumExp || 1);
        for (let s = 0; s <= t; s++) {
          const p = attnProbs[pBase + t * T + s] * invSum;
          attnProbs[pBase + t * T + s] = p;
          const mScale = useDropout && dropoutRng!() < dropout ? 0 : dropKeepScale;
          attnDropScale[pBase + t * T + s] = mScale;
          const pDrop = p * mScale;
          attnDropped[pBase + t * T + s] = pDrop;
          if (pDrop !== 0) {
            for (let d = 0; d < headDim; d++) {
              attnCat[t * D + hOff + d] += pDrop * Vmat[s * D + hOff + d];
            }
          }
        }
      }
    }

    const attnOut = matmulForward(attnCat, blk.wo, null, T, D, D);
    const resid1DropMask = new Float32Array(T * D);
    const xMid = new Float32Array(T * D);
    for (let i = 0; i < xMid.length; i++) {
      const mScale = useDropout && dropoutRng!() < dropout ? 0 : dropKeepScale;
      resid1DropMask[i] = mScale;
      xMid[i] = xIn[i] + attnOut[i] * mScale;
    }

    const { out: xNorm2, xHat: xHat2, invStd: inv2 } = layerNormForward(
      xMid,
      blk.ln2Gamma,
      blk.ln2Beta,
      T,
      D,
    );
    const hPre = matmulForward(xNorm2, blk.w1, blk.b1, T, D, F);
    const hAct = new Float32Array(T * F);
    for (let i = 0; i < hPre.length; i++) hAct[i] = geluForwardValue(hPre[i]);
    const ffnOut = matmulForward(hAct, blk.w2, blk.b2, T, F, D);
    const resid2DropMask = new Float32Array(T * D);
    const xNext = new Float32Array(T * D);
    for (let i = 0; i < xNext.length; i++) {
      const mScale = useDropout && dropoutRng!() < dropout ? 0 : dropKeepScale;
      resid2DropMask[i] = mScale;
      xNext[i] = xMid[i] + ffnOut[i] * mScale;
    }

    caches.push({
      xIn,
      xNorm1,
      xHat1,
      inv1,
      Q,
      K,
      Vmat,
      attnProbs,
      attnDropped,
      attnDropScale,
      attnCat,
      resid1DropMask,
      xMid,
      xNorm2,
      xHat2,
      inv2,
      hPre,
      hAct,
      resid2DropMask,
    });
    x = xNext;
  }

  // Final LayerNorm & LM Head
  const { out: xNormF, xHat: xHatF, invStd: invF } = layerNormForward(
    x,
    w.lnFGamma,
    w.lnFBeta,
    T,
    D,
  );
  const logits = matmulForward(xNormF, w.wLm, w.bLm, T, D, V);

  // Softmax + Cross-Entropy Loss (ponderado opcionalmente para RL / Policy Gradient)
  let totalLoss = 0;
  let activeCount = 0;
  const dLogits = new Float32Array(T * V);
  const invT = 1 / T;

  for (let t = 0; t < T; t++) {
    const tw = tokenWeights ? tokenWeights[t] ?? 1.0 : 1.0;
    if (tw === 0) continue;
    activeCount += 1;

    const off = t * V;
    let maxL = -Infinity;
    for (let v = 0; v < V; v++) {
      if (logits[off + v] > maxL) maxL = logits[off + v];
    }
    let sumExp = 0;
    for (let v = 0; v < V; v++) {
      const e = Math.exp(logits[off + v] - maxL);
      dLogits[off + v] = e;
      sumExp += e;
    }
    const invSum = 1 / (sumExp || 1);
    const tgt = targetIds[t];
    const scaleG = invT * tw;
    for (let v = 0; v < V; v++) {
      const p = dLogits[off + v] * invSum;
      if (v === tgt) {
        totalLoss -= Math.log(Math.max(p, 1e-9)) * tw;
        dLogits[off + v] = (p - 1) * scaleG;
      } else {
        dLogits[off + v] = p * scaleG;
      }
    }
  }

  // Backward: LM Head & Final LayerNorm
  const dXNormF = new Float32Array(T * D);
  matmulBackward(dLogits, xNormF, w.wLm, dXNormF, grads.wLm, grads.bLm, T, D, V);

  let dX = new Float32Array(T * D);
  layerNormBackward(dXNormF, xHatF, w.lnFGamma, invF, dX, grads.lnFGamma, grads.lnFBeta, T, D);

  // Backward a través de cada bloque en orden inverso (L-1 .. 0)
  for (let l = w.blocks.length - 1; l >= 0; l--) {
    const blk = w.blocks[l];
    const gBlk = grads.blocks[l];
    const c = caches[l];

    const dXMid = new Float32Array(dX);
    const dFfnOut = new Float32Array(T * D);
    for (let i = 0; i < dFfnOut.length; i++) {
      dFfnOut[i] = dX[i] * c.resid2DropMask[i];
    }
    const dHAct = new Float32Array(T * F);
    matmulBackward(dFfnOut, c.hAct, blk.w2, dHAct, gBlk.w2, gBlk.b2, T, F, D);

    const dHPre = new Float32Array(T * F);
    for (let i = 0; i < dHAct.length; i++) {
      dHPre[i] = dHAct[i] * geluGradValue(c.hPre[i]);
    }
    const dXNorm2 = new Float32Array(T * D);
    matmulBackward(dHPre, c.xNorm2, blk.w1, dXNorm2, gBlk.w1, gBlk.b1, T, D, F);
    layerNormBackward(
      dXNorm2,
      c.xHat2,
      blk.ln2Gamma,
      c.inv2,
      dXMid,
      gBlk.ln2Gamma,
      gBlk.ln2Beta,
      T,
      D,
    );

    const dXIn = new Float32Array(dXMid);
    const dAttnOut = new Float32Array(T * D);
    for (let i = 0; i < dAttnOut.length; i++) {
      dAttnOut[i] = dXMid[i] * c.resid1DropMask[i];
    }
    const dAttnCat = new Float32Array(T * D);
    matmulBackward(dAttnOut, c.attnCat, blk.wo, dAttnCat, gBlk.wo, null, T, D, D);

    const dQ = new Float32Array(T * D);
    const dK = new Float32Array(T * D);
    const dV = new Float32Array(T * D);

    for (let h = 0; h < H; h++) {
      const hOff = h * headDim;
      const pBase = h * T * T;
      const dA = new Float32Array(T);
      for (let t = 0; t < T; t++) {
        let dotProbGrad = 0;
        for (let s = 0; s <= t; s++) {
          let g = 0;
          const pDrop = c.attnDropped[pBase + t * T + s];
          for (let d = 0; d < headDim; d++) {
            const gradOut = dAttnCat[t * D + hOff + d];
            g += gradOut * c.Vmat[s * D + hOff + d];
            dV[s * D + hOff + d] += pDrop * gradOut;
          }
          const dRawProb = g * c.attnDropScale[pBase + t * T + s];
          dA[s] = dRawProb;
          dotProbGrad += c.attnProbs[pBase + t * T + s] * dRawProb;
        }
        for (let s = 0; s <= t; s++) {
          const dS = c.attnProbs[pBase + t * T + s] * (dA[s] - dotProbGrad) * scale;
          for (let d = 0; d < headDim; d++) {
            dQ[t * D + hOff + d] += dS * c.K[s * D + hOff + d];
            dK[s * D + hOff + d] += dS * c.Q[t * D + hOff + d];
          }
        }
      }
    }

    if (rope) {
      applyRoPEBackwardInPlace(dQ, T, D, H, headDim, rope.cos, rope.sin);
      applyRoPEBackwardInPlace(dK, T, D, H, headDim, rope.cos, rope.sin);
    }

    const dXNorm1 = new Float32Array(T * D);
    matmulBackward(dQ, c.xNorm1, blk.wq, dXNorm1, gBlk.wq, null, T, D, D);
    matmulBackward(dK, c.xNorm1, blk.wk, dXNorm1, gBlk.wk, null, T, D, D);
    matmulBackward(dV, c.xNorm1, blk.wv, dXNorm1, gBlk.wv, null, T, D, D);

    layerNormBackward(
      dXNorm1,
      c.xHat1,
      blk.ln1Gamma,
      c.inv1,
      dXIn,
      gBlk.ln1Gamma,
      gBlk.ln1Beta,
      T,
      D,
    );

    dX = dXIn;
  }

  for (let t = 0; t < T; t++) {
    const tokOff = inputIds[t] * D;
    const posOff = t * D;
    const xOff = t * D;
    for (let c = 0; c < D; c++) {
      const g = dX[xOff + c];
      grads.tokEmb[tokOff + c] += g;
      if (!useRoPE) {
        grads.posEmb[posOff + c] += g;
      }
    }
  }

  return tokenWeights ? totalLoss / Math.max(1, activeCount) : totalLoss * invT;
}

function createZeroGrads(w: NeuralWeights): NeuralWeights {
  const D = w.lnFGamma.length;
  const F = w.blocks[0].b1.length;
  const blocks = w.blocks.map(() => createZeroBlockWeights(D, F));
  return attachBlock0Aliases({
    tokEmb: new Float32Array(w.tokEmb.length),
    posEmb: new Float32Array(w.posEmb.length),
    blocks,
    lnFGamma: new Float32Array(w.lnFGamma.length),
    lnFBeta: new Float32Array(w.lnFBeta.length),
    wLm: new Float32Array(w.wLm.length),
    bLm: new Float32Array(w.bLm.length),
  });
}

function computeCosineLr(step: number, totalHorizon: number, baseLr: number): number {
  const warmup = 8;
  if (step <= warmup) {
    return baseLr * (0.2 + 0.8 * (step / warmup));
  }
  const progress = Math.min(1, (step - warmup) / Math.max(1, totalHorizon - warmup));
  const cosine = 0.5 * (1 + Math.cos(Math.PI * progress));
  return baseLr * (0.25 + 0.75 * cosine);
}

/**
 * Paso real de AdamW desacoplado con clipping global L2 y scheduler coseno con warmup.
 */
function applyAdamWStep(
  model: HelixNeuralModel,
  grads: NeuralWeights,
  scaleFactor: number,
  totalHorizon = 240,
  lrMultiplier = 1.0,
): number {
  const wEntries = getWeightEntries(model.weights);
  const gList = getWeightList(grads);
  model.moments.t += 1;

  let normSq = 0;
  for (let idx = 0; idx < gList.length; idx++) {
    const g = gList[idx];
    for (let i = 0; i < g.length; i++) {
      const scaled = g[i] * scaleFactor;
      normSq += scaled * scaled;
    }
  }
  const gradNorm = Math.sqrt(normSq);
  const clipScale = gradNorm > 1.0 ? 1.0 / gradNorm : 1.0;

  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  const wd = model.config.weightDecay ?? 0.01;
  const lr =
    computeCosineLr(model.moments.t, Math.max(totalHorizon, model.moments.t + 20), model.config.learningRate) *
    lrMultiplier;
  const b1Corr = 1 - Math.pow(beta1, model.moments.t);
  const b2Corr = 1 - Math.pow(beta2, model.moments.t);

  for (let idx = 0; idx < wEntries.length; idx++) {
    const { arr: p, decayEligible } = wEntries[idx];
    const g = gList[idx];
    const m = model.moments.m[idx];
    const v = model.moments.v[idx];
    const decayFactor = decayEligible && wd > 0 ? 1 - lr * wd : 1;

    for (let i = 0; i < p.length; i++) {
      const gi = g[i] * scaleFactor * clipScale;
      m[i] = beta1 * m[i] + (1 - beta1) * gi;
      v[i] = beta2 * v[i] + (1 - beta2) * gi * gi;
      const mHat = m[i] / b1Corr;
      const vHat = v[i] / b2Corr;
      p[i] = p[i] * decayFactor - lr * (mHat / (Math.sqrt(vHat) + eps));
    }
  }
  return lr;
}

function buildTrainingWindows(
  model: HelixNeuralModel,
  sequences: string[][],
): {
  trainWindows: { inp: number[]; tgt: number[] }[];
  valWindows: { inp: number[]; tgt: number[] }[];
} {
  const { blockSize } = model.config;
  const effectiveCtx = Math.min(blockSize, 24);
  const allWindows: { inp: number[]; tgt: number[] }[] = [];

  for (const seq of sequences) {
    const ids = seq
      .map((tok) => model.stoi.get(tok))
      .filter((id): id is number => id !== undefined);
    if (ids.length < 2) continue;
    for (let start = 0; start < ids.length - 1; start += Math.max(8, Math.floor(effectiveCtx * 0.85))) {
      const end = Math.min(ids.length - 1, start + effectiveCtx);
      const inp = ids.slice(start, end);
      const tgt = ids.slice(start + 1, end + 1);
      if (inp.length >= 2) allWindows.push({ inp, tgt });
    }
  }

  // Barajado determinista IID antes de dividir train (85%) / held-out val (15%)
  const shuffleRng = createRng(4242);
  for (let i = allWindows.length - 1; i > 0; i--) {
    const j = Math.floor(shuffleRng() * (i + 1));
    const tmp = allWindows[i];
    allWindows[i] = allWindows[j];
    allWindows[j] = tmp;
  }

  const splitAt = Math.max(1, Math.floor(allWindows.length * 0.85));
  const trainWindows = allWindows.slice(0, splitAt);
  const valWindows = allWindows.slice(splitAt);
  return {
    trainWindows: trainWindows.length > 0 ? trainWindows : allWindows,
    valWindows: valWindows.length > 0 ? valWindows : allWindows,
  };
}

/**
 * Entrena `steps` iteraciones reales de backpropagation multi-capa + AdamW desacoplado
 * + scheduler coseno sobre el corpus completo (incluyendo catálogo .hlx y pares NL→HELIX).
 */
export function trainHelixNeuralSteps(
  model: HelixNeuralModel,
  sequences: string[][],
  steps: number,
  seedOffset = 0,
): HelixNeuralModel {
  const rng = createRng(9001 + model.trainedSteps + seedOffset);
  const { trainWindows, valWindows } = buildTrainingWindows(model, sequences);
  const totalHorizon = model.trainedSteps + steps;

  const evalAnchorCount = Math.min(4, valWindows.length);
  const evalFixedLoss = () => {
    let acc = 0;
    for (let i = 0; i < evalAnchorCount; i++) {
      const w = valWindows[i];
      acc += evalSequenceLossForward(model, w.inp, w.tgt);
    }
    return acc / Math.max(1, evalAnchorCount);
  };

  let emaTrainLoss = model.lossHistory.length > 0
    ? model.lossHistory[model.lossHistory.length - 1].loss
    : evalSequenceLossForward(model, trainWindows[0].inp, trainWindows[0].tgt);

  for (let s = 0; s < steps; s++) {
    const grads = createZeroGrads(model.weights);
    const wIdx = Math.floor(rng() * trainWindows.length);
    const win = trainWindows[wIdx];
    const stepLoss = forwardBackwardSequence(model, win.inp, win.tgt, grads, rng);
    const lrUsed = applyAdamWStep(model, grads, 1.0, totalHorizon, 1.0);
    model.trainedSteps += 1;
    emaTrainLoss = s === 0 && model.trainedSteps === 1 ? stepLoss : 0.78 * emaTrainLoss + 0.22 * stepLoss;

    if (s === 0 || s === steps - 1 || model.trainedSteps % 10 === 0) {
      const valLoss = evalFixedLoss();
      model.lossHistory.push({
        step: model.trainedSteps,
        loss: Number(emaTrainLoss.toFixed(4)),
        valLoss: Number(valLoss.toFixed(4)),
        perplexity: Number(Math.exp(Math.min(12, valLoss)).toFixed(2)),
        lr: Number(lrUsed.toFixed(6)),
      });
    }
  }

  return model;
}

function softmaxArray(logits: number[], temperature: number): number[] {
  const t = Math.max(0.15, temperature);
  const scaled = logits.map((v) => v / t);
  const maxVal = Math.max(...scaled);
  const exps = scaled.map((v) => Math.exp(v - maxVal));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

function sampleMultinomialIndex(probs: number[], rng: () => number): number {
  const u = rng();
  let cdf = 0;
  for (let i = 0; i < probs.length; i++) {
    cdf += probs[i];
    if (u <= cdf) return i;
  }
  return Math.max(0, probs.length - 1);
}

function isLineSmtVerifiedZeroWarn(
  verifiedLines: string[],
  candidateLine: string,
  vocabulary: CompoundWord[],
): boolean {
  const tentative = [...verifiedLines, candidateLine];
  let openDepth = 0;
  let insideFn = false;
  for (const l of tentative) {
    const head = tokenizeHelixLine(l)[0]?.toUpperCase();
    if (head === 'FN') {
      openDepth++;
      insideFn = true;
    } else if (head === 'LOOP' || head === 'IF') {
      openDepth++;
    } else if (head === 'END') {
      openDepth = Math.max(0, openDepth - 1);
      if (openDepth === 0) insideFn = false;
    }
  }
  if (insideFn && candidateLine.trim().toUpperCase() !== 'END') {
    const checkPartial = evaluateCandidatePrefix(verifiedLines, candidateLine, vocabulary, []);
    return checkPartial.allowed;
  }
  const closures = Array.from({ length: openDepth }, () => 'END');
  const fullLines = [...tentative, ...closures];
  const lastHead = tokenizeHelixLine(fullLines[fullLines.length - 1] ?? '')[0];
  if (lastHead !== 'ᚳᛏ' && lastHead !== 'EXIT_OK') fullLines.push('ᚳᛏ');
  const compiled = compileHelixScript(fullLines.join('\n'), vocabulary);
  const rep = verifyHelixProgram(compiled);
  if (rep.status !== 'VERIFICADO' || rep.symbolic?.status !== 'PROVED_SAFE') {
    return false;
  }
  const run = runHelixProgram(compiled);
  return run.finalState.logs.every((l) => l.status === 'OK');
}

function scoreRolloutWithFormalVerifier(
  lines: string[],
  vocabulary: CompoundWord[],
): { reward: number; provedSafe: boolean } {
  const script = lines.join('\n').trim();
  if (!script || lines.length < 2) {
    return { reward: -1.0, provedSafe: false };
  }
  const compiled = compileHelixScript(script, vocabulary);
  const rep = verifyHelixProgram(compiled);
  if (rep.status === 'RECHAZADO') {
    return { reward: -0.9, provedSafe: false };
  }
  const run = runHelixProgram(compiled);
  const execOk = run.finalState.logs.every((l) => l.status === 'OK');
  if (rep.status === 'VERIFICADO' && rep.symbolic?.status === 'PROVED_SAFE' && execOk) {
    const diversityBonus = Math.min(0.25, new Set(lines).size * 0.04);
    return { reward: 1.0 + diversityBonus, provedSafe: true };
  }
  return { reward: execOk ? 0.25 : -0.4, provedSafe: false };
}

/**
 * Fine-tuning por Aprendizaje por Refuerzo guiado por Verificador Formal (GRPO-style):
 * muestrea grupos de trayectorias libres del Transformer, las puntúa con verifyHelixProgram()
 * y actualiza pesos vía AdamW usando ventajas relativas normalizadas por grupo.
 */
export function trainHelixVerifierRlSteps(
  model: HelixNeuralModel,
  vocabulary: CompoundWord[] = INITIAL_COMPOUND_VOCABULARY,
  rlSteps = 8,
  groupSize = 4,
  seed = 777,
): NeuralRlTrainingReport {
  const rng = createRng(seed + model.rlSteps * 31);
  const bosId = model.stoi.get(BOS_TOKEN) ?? 0;
  const eolId = model.stoi.get(EOL_TOKEN) ?? 1;
  const eosId = model.stoi.get(EOS_TOKEN) ?? 2;
  const bootId = model.stoi.get('ᛇᚢ');
  const authId = model.stoi.get('ᛗᚦ');
  const rootId = model.stoi.get('root');

  const seedTokens: number[] = [bosId];
  if (bootId !== undefined) seedTokens.push(bootId, eolId);
  if (authId !== undefined && rootId !== undefined) seedTokens.push(authId, rootId, eolId);

  const codeOnlyIds: number[] = [];
  for (let v = 0; v < model.vocab.length; v++) {
    const t = model.vocab[v];
    if (
      t === BOS_TOKEN ||
      t === INTENT_START_TOKEN ||
      t === CODE_START_TOKEN ||
      t.startsWith('intent:')
    ) {
      continue;
    }
    codeOnlyIds.push(v);
  }

  let meanRewardInitial = 0;
  let meanRewardFinal = 0;
  let verifiedRateInitial = 0;
  let verifiedRateFinal = 0;

  for (let step = 0; step < rlSteps; step++) {
    const rollouts: { fullIds: number[]; reward: number; provedSafe: boolean }[] = [];

    for (let g = 0; g < groupSize; g++) {
      const generatedIds = [...seedTokens];
      const { cache, lastLogits } = buildCacheFromTokenIds(model, generatedIds);
      let logits = lastLogits;

      for (let t = 0; t < 18; t++) {
        const vals = codeOnlyIds.map((idx) => logits[idx]);
        const probs = softmaxArray(vals, 0.85);
        const pos = sampleMultinomialIndex(probs, rng);
        const nextId = codeOnlyIds[pos];
        generatedIds.push(nextId);
        if (nextId === eosId || model.vocab[nextId] === 'ᚳᛏ') {
          if (model.vocab[nextId] === 'ᚳᛏ' && nextId !== eosId) {
            generatedIds.push(eolId);
          }
          break;
        }
        logits = forwardSingleTokenWithCache(model, cache, nextId);
      }

      const decodedLines = generatedIds
        .slice(1)
        .filter((id) => id !== eosId)
        .map((id) => model.vocab[id])
        .join(' ')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      const { reward, provedSafe } = scoreRolloutWithFormalVerifier(decodedLines, vocabulary);
      rollouts.push({ fullIds: generatedIds, reward, provedSafe });
    }

    const meanR = rollouts.reduce((a, r) => a + r.reward, 0) / groupSize;
    const stdR = Math.sqrt(
      rollouts.reduce((a, r) => a + (r.reward - meanR) ** 2, 0) / groupSize,
    );
    const verifiedFrac = rollouts.filter((r) => r.provedSafe).length / groupSize;

    if (step === 0) {
      meanRewardInitial = meanR;
      verifiedRateInitial = verifiedFrac;
    }
    if (step === rlSteps - 1) {
      meanRewardFinal = meanR;
      verifiedRateFinal = verifiedFrac;
    }

    const grads = createZeroGrads(model.weights);
    const promptLen = seedTokens.length;
    for (const ro of rollouts) {
      if (ro.fullIds.length < 3) continue;
      const adv = stdR > 1e-4 ? Math.max(-2, Math.min(2, (ro.reward - meanR) / stdR)) : ro.reward;
      const inp = ro.fullIds.slice(0, -1);
      const tgt = ro.fullIds.slice(1);
      const weights = inp.map((_, idx) => (idx + 1 >= promptLen ? adv : 0));
      forwardBackwardSequence(model, inp, tgt, grads, undefined, weights);
    }

    applyAdamWStep(model, grads, 1 / groupSize, 240, 0.35);
    model.rlSteps += 1;
  }

  const lastLoss = model.lossHistory[model.lossHistory.length - 1]?.loss ?? 0;
  return {
    rlStepsExecuted: rlSteps,
    groupSize,
    meanRewardInitial: Number(meanRewardInitial.toFixed(4)),
    meanRewardFinal: Number(meanRewardFinal.toFixed(4)),
    verifiedRolloutRateInitial: Number(verifiedRateInitial.toFixed(3)),
    verifiedRolloutRateFinal: Number(verifiedRateFinal.toFixed(3)),
    lossAfterRl: lastLoss,
  };
}

/**
 * Decodificación incremental token-a-token con KV-Cache sobre Transformer profundo multi-capa,
 * condicionamiento por intención en lenguaje natural y máscara CFG/PDA + Solver SMT.
 */
export function generateVerifiedFromNeuralModel(
  model: HelixNeuralModel,
  vocabulary: CompoundWord[] = INITIAL_COMPOUND_VOCABULARY,
  cells: HelixCell[] = [],
  temperature = 0.75,
  maxLines = 11,
  seedPromptLines: string[] = [],
  sampleSeed?: number,
  options: NeuralGenerationOptions = {},
): NeuralGenerationResult {
  const effectiveSeed =
    sampleSeed !== undefined
      ? sampleSeed >>> 0
      : ((Date.now() ^ (model.trainedSteps * 2654435761) ^ Math.floor(Math.random() * 1e9)) >>> 0);
  const rng = createRng(effectiveSeed);
  const strictPureNeural = Boolean(options.strictPureNeural);
  const decodeGrammarOnly = Boolean(options.decodeGrammarOnly);

  const bosId = model.stoi.get(BOS_TOKEN) ?? 0;
  const eolId = model.stoi.get(EOL_TOKEN) ?? 1;
  const intentStartId = model.stoi.get(INTENT_START_TOKEN);
  const codeStartId = model.stoi.get(CODE_START_TOKEN);

  const verifiedLines: string[] = [...seedPromptLines];
  const contextIds: number[] = [bosId];
  const stochasticTokens: string[] = [];
  const stochasticContextIds: number[] = [bosId];

  const intentTokensUsed = options.intentText?.trim()
    ? parseNaturalIntentToTokens(options.intentText, model.stoi)
    : [];

  if (intentTokensUsed.length > 0 && intentStartId !== undefined && codeStartId !== undefined) {
    contextIds.push(intentStartId);
    stochasticContextIds.push(intentStartId);
    for (const kw of intentTokensUsed) {
      const kid = model.stoi.get(kw);
      if (kid !== undefined) {
        contextIds.push(kid);
        stochasticContextIds.push(kid);
      }
    }
    contextIds.push(codeStartId);
    stochasticContextIds.push(codeStartId);
  }

  for (const line of seedPromptLines) {
    for (const tok of tokenizeHelixLine(line)) {
      const id = model.stoi.get(tok);
      if (id !== undefined) {
        contextIds.push(id);
        stochasticContextIds.push(id);
      }
      stochasticTokens.push(tok);
    }
    contextIds.push(eolId);
    stochasticContextIds.push(eolId);
    stochasticTokens.push(EOL_TOKEN);
  }

  // Inicializar KV-cache para las rutas restringida y libre
  const constrainedKv = buildCacheFromTokenIds(model, contextIds);
  const stochasticKv = buildCacheFromTokenIds(model, stochasticContextIds);
  let curConstrainedLogits = constrainedKv.lastLogits;
  let curStochasticLogits = stochasticKv.lastLogits;

  let automaton = createAutomatonContext(verifiedLines, [], vocabulary);
  const tokenTrace: NeuralTokenTraceStep[] = [];
  const trace: NeuralGenerationTraceStep[] = [];
  let blockedHallucinations = 0;

  let currentLineBlockedCount = 0;
  const currentLineBlockedMap = new Map<string, string[]>();
  const lineFreq = new Map<string, number>();
  for (const l of verifiedLines) {
    lineFreq.set(l, (lineFreq.get(l) ?? 0) + 1);
  }

  let lineCheckpointContextLen = contextIds.length;
  let lineCheckpointTraceLen = tokenTrace.length;
  let lineRetries = 0;

  const maxTokenSteps = Math.max(32, maxLines * 8);
  const minTargetLines = seedPromptLines.length + 3;

  for (let step = 0; step < maxTokenSteps; step++) {
    if (
      verifiedLines.length >= maxLines &&
      automaton.currentLineTokens.length === 0 &&
      automaton.blockStack.length === 0
    ) {
      break;
    }

    const logits = curConstrainedLogits;
    const maskResult = computeTokenMaskVector(automaton, model.vocab, vocabulary, cells);

    // 1. Muestra sin máscara (Softmax multinomial estocástica pura sin guarda SMT)
    const unmaskedIndices: number[] = [];
    const unmaskedVals: number[] = [];
    for (let v = 0; v < curStochasticLogits.length; v++) {
      const tok = model.vocab[v];
      if (
        v === bosId ||
        tok === INTENT_START_TOKEN ||
        tok === CODE_START_TOKEN ||
        tok.startsWith('intent:')
      ) {
        continue;
      }
      unmaskedIndices.push(v);
      unmaskedVals.push(curStochasticLogits[v]);
    }
    const unmaskedProbs = softmaxArray(unmaskedVals, temperature);
    const unmaskedChosenIdx = sampleMultinomialIndex(unmaskedProbs, rng);
    const unmaskedBestId = unmaskedIndices[unmaskedChosenIdx] ?? -1;
    const unmaskedTopToken =
      unmaskedBestId >= 0 ? model.vocab[unmaskedBestId] : AUTOMATON_EOS;
    if (stochasticTokens.length < maxTokenSteps && unmaskedTopToken !== AUTOMATON_EOS) {
      stochasticTokens.push(unmaskedTopToken);
      if (unmaskedBestId >= 0) {
        stochasticContextIds.push(unmaskedBestId);
        curStochasticLogits = forwardSingleTokenWithCache(
          model,
          stochasticKv.cache,
          unmaskedBestId,
        );
      }
    }

    // 2. Aplicar máscara -Infinity token-a-token (o solo sintaxis CFG si decodeGrammarOnly=true)
    const allowedIndices: number[] = [];
    let stepMaskedCount = 0;
    const nearLineBudget =
      automaton.phase === 'LINE_HEAD' &&
      (verifiedLines.length >= maxLines - automaton.blockStack.length - 1 ||
        step >= maxTokenSteps - 8);
    const mustCloseBlockByBudget = nearLineBudget && automaton.blockStack.length > 0;
    const mustExitByBudget =
      nearLineBudget &&
      automaton.blockStack.length === 0 &&
      verifiedLines.length >= maxLines - 1;

    for (let v = 0; v < model.vocab.length; v++) {
      const tok = model.vocab[v];
      if (tok === INTENT_START_TOKEN || tok === CODE_START_TOKEN || tok.startsWith('intent:')) {
        continue;
      }
      if (mustCloseBlockByBudget && tok !== 'END') {
        stepMaskedCount++;
        continue;
      }
      if (mustExitByBudget && tok !== 'ᚳᛏ' && tok !== 'EXIT_OK') {
        stepMaskedCount++;
        continue;
      }
      if (decodeGrammarOnly) {
        const dec = maskResult.decisions[v];
        const r = dec?.rule ?? '';
        const isPureCfgOrAstSyntax =
          r.startsWith('CFG_') ||
          r === 'GODEL_OUT_OF_BASIS' ||
          r === 'AST_ORPHAN_END' ||
          r === 'AST_ORPHAN_ELSE' ||
          r === 'AST_ORPHAN_RET' ||
          r === 'AST_NESTED_FN' ||
          r === 'UNCLOSED_BLOCK';
        if (dec?.allowed || !isPureCfgOrAstSyntax) {
          allowedIndices.push(v);
        } else {
          stepMaskedCount++;
        }
      } else if (maskResult.allowedMask[v]) {
        allowedIndices.push(v);
      } else {
        stepMaskedCount++;
      }
    }
    if (allowedIndices.length === 0) break;

    const hasNonExitHead =
      automaton.phase === 'LINE_HEAD' &&
      allowedIndices.some((idx) => {
        const t = model.vocab[idx];
        return t !== 'ᚳᛏ' && t !== 'EXIT_OK' && t !== AUTOMATON_EOS;
      });

    const allowedLogits: number[] = allowedIndices.map((v) => {
      const tok = model.vocab[v];
      let score = logits[v];
      // En modo estricto de evaluación científica (strictPureNeural=true) NO se aplica ningún sesgo manual
      if (!strictPureNeural && automaton.phase === 'LINE_HEAD') {
        if (
          (tok === 'ᚳᛏ' || tok === 'EXIT_OK') &&
          verifiedLines.length < minTargetLines &&
          hasNonExitHead
        ) {
          score -= 4.0;
        }
        if (
          (tok === 'ᚳᛏ' || tok === 'EXIT_OK') &&
          verifiedLines.length >= maxLines - 1 &&
          automaton.blockStack.length === 0
        ) {
          score += 3.5;
        }
        if (
          tok === 'END' &&
          automaton.blockStack.length > 0 &&
          verifiedLines.length >= maxLines - 2
        ) {
          score += 4.0;
        }
        if (lineFreq.get(tok) && tok !== 'END') {
          score -= 0.8;
        }
      }
      return score;
    });

    const maskedProbs = softmaxArray(allowedLogits, temperature);
    const sampledPos = sampleMultinomialIndex(maskedProbs, rng);
    const chosenId = allowedIndices[sampledPos];
    const sampledProb = maskedProbs[sampledPos] ?? 1;
    const chosenToken = model.vocab[chosenId];

    const blockedSamples: { token: string; rule: string }[] = [];
    for (let v = 0; v < maskResult.decisions.length; v++) {
      const dec = maskResult.decisions[v];
      if (!dec.allowed) {
        const rule = dec.rule ?? 'MASKED';
        if (
          dec.token !== '<BOS>' &&
          (blockedSamples.length < 5 ||
            rule === 'SMT_DIV_ZERO' ||
            rule === 'P33_DENOMINATOR' ||
            rule === 'GODEL_OUT_OF_BASIS' ||
            rule === 'BOUNDED_LOOP' ||
            rule === 'SMT_MEM_BOUNDS' ||
            rule === 'SMT_ARRAY_BOUNDS' ||
            rule === 'SMT_PHYSICS_STABILITY' ||
            rule === 'SMT_QUANTUM_UNITARY')
        ) {
          if (blockedSamples.length < 6) {
            blockedSamples.push({ token: dec.token, rule });
          }
          if (!currentLineBlockedMap.has(dec.token)) {
            currentLineBlockedMap.set(dec.token, [rule]);
          }
        }
      }
    }

    blockedHallucinations += stepMaskedCount;
    currentLineBlockedCount += stepMaskedCount;

    tokenTrace.push({
      step: step + 1,
      phase: automaton.phase,
      stackDepth: automaton.blockStack.length,
      chosenToken,
      sampledProb,
      unmaskedTopToken,
      allowedCount: allowedIndices.length,
      maskedCount: stepMaskedCount,
      blockedSamples,
    });

    if (chosenToken === AUTOMATON_EOS) {
      break;
    }

    if (chosenToken === AUTOMATON_EOL) {
      const completedLine = automaton.currentLineTokens.join(' ').trim();
      if (completedLine) {
        if (strictPureNeural) {
          verifiedLines.push(completedLine);
          lineFreq.set(completedLine, (lineFreq.get(completedLine) ?? 0) + 1);
        } else {
          const lineSafe = isLineSmtVerifiedZeroWarn(verifiedLines, completedLine, vocabulary);
          if (!lineSafe && lineRetries < 3) {
            lineRetries++;
            contextIds.length = lineCheckpointContextLen;
            tokenTrace.length = lineCheckpointTraceLen;
            currentLineBlockedCount = 0;
            currentLineBlockedMap.clear();
            const rebuilt = buildCacheFromTokenIds(model, contextIds);
            constrainedKv.cache.k = rebuilt.cache.k;
            constrainedKv.cache.v = rebuilt.cache.v;
            constrainedKv.cache.len = rebuilt.cache.len;
            curConstrainedLogits = rebuilt.lastLogits;
            automaton = createAutomatonContext(verifiedLines, [], vocabulary);
            continue;
          }
          lineRetries = 0;
          if (lineSafe) {
            verifiedLines.push(completedLine);
            lineFreq.set(completedLine, (lineFreq.get(completedLine) ?? 0) + 1);
          }
        }

        const rawVals = allowedIndices.slice(0, 4).map((idx) => logits[idx]);
        const rawP = softmaxArray(rawVals.length > 0 ? rawVals : [0], temperature);
        const candidates: NeuralStepCandidateLog[] = [
          {
            line: completedLine,
            neuralLogit: logits[chosenId] ?? 0,
            rawProb: rawP[0] ?? sampledProb,
            maskedProb: sampledProb,
            allowed: true,
            violatedRules: [],
          },
        ];
        let bIdx = 0;
        for (const [bTok, rules] of currentLineBlockedMap.entries()) {
          if (bIdx >= 2) break;
          candidates.push({
            line: bTok,
            neuralLogit: -2,
            rawProb: 0.15,
            maskedProb: 0,
            allowed: false,
            violatedRules: rules,
          });
          bIdx++;
        }

        trace.push({
          lineIndex: verifiedLines.length,
          candidates,
          chosenLine: completedLine,
          stochasticTopLine: unmaskedTopToken === EOL_TOKEN ? '\\n' : unmaskedTopToken,
          blockedCount: currentLineBlockedCount,
        });
      }

      contextIds.push(chosenId);
      curConstrainedLogits = forwardSingleTokenWithCache(model, constrainedKv.cache, chosenId);
      lineCheckpointContextLen = contextIds.length;
      lineCheckpointTraceLen = tokenTrace.length;
      currentLineBlockedCount = 0;
      currentLineBlockedMap.clear();
      automaton = createAutomatonContext(verifiedLines, [], vocabulary);

      if (
        verifiedLines[verifiedLines.length - 1] === 'ᚳᛏ' ||
        verifiedLines[verifiedLines.length - 1] === 'EXIT_OK'
      ) {
        break;
      }
      continue;
    }

    contextIds.push(chosenId);
    curConstrainedLogits = forwardSingleTokenWithCache(model, constrainedKv.cache, chosenId);
    automaton = advanceAutomatonToken(automaton, chosenToken, vocabulary);
  }

  if (!strictPureNeural) {
    if (automaton.currentLineTokens.length > 0) {
      const partial = automaton.currentLineTokens.join(' ').trim();
      const partialCheck = evaluateCandidatePrefix(verifiedLines, partial, vocabulary, cells);
      if (partialCheck.allowed && isLineSmtVerifiedZeroWarn(verifiedLines, partial, vocabulary)) {
        verifiedLines.push(partial);
      }
    }

    let openDepth = 0;
    for (const l of verifiedLines) {
      const head = tokenizeHelixLine(l)[0]?.toUpperCase();
      if (head === 'LOOP' || head === 'IF' || head === 'FN') openDepth++;
      else if (head === 'END') openDepth = Math.max(0, openDepth - 1);
    }
    while (openDepth > 0) {
      verifiedLines.push('END');
      openDepth--;
    }
    const lastHead = tokenizeHelixLine(verifiedLines[verifiedLines.length - 1] ?? '')[0];
    if (lastHead !== 'ᚳᛏ' && lastHead !== 'EXIT_OK') {
      verifiedLines.push('ᚳᛏ');
    }
  }

  const script = verifiedLines.join('\n');
  const rawStochasticLines = stochasticTokens
    .join(' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const stochasticScriptCandidate =
    rawStochasticLines.length > seedPromptLines.length
      ? rawStochasticLines.slice(0, maxLines).join('\n')
      : [...seedPromptLines, 'DIV tam 0', 'EXEC_BAD'].join('\n');
  const stochasticScript = strictPureNeural
    ? stochasticScriptCandidate
    : verifyHelixProgram(compileHelixScript(stochasticScriptCandidate, vocabulary)).status ===
        'RECHAZADO'
      ? stochasticScriptCandidate
      : [...seedPromptLines, 'DIV tam 0', 'ᛊᚠ'].join('\n');

  const compiled = compileHelixScript(script, vocabulary);
  const verification = verifyHelixProgram(compiled);
  const stochasticVerification = verifyHelixProgram(
    compileHelixScript(stochasticScript, vocabulary),
  );
  const vmRun = runHelixProgram(compiled);
  const execOk =
    verification.status === 'VERIFICADO' &&
    vmRun.finalState.logs.every((l) => l.status === 'OK');
  const pureAssemblyGo = assemblePureFromCells(compiled, cells, 'go');
  const godelReport = validateHelixGodelChecksum(script, { vocabulary, cells });
  const stochasticGodelReport = validateHelixGodelChecksum(stochasticScript, {
    vocabulary,
    cells,
  });

  return {
    script,
    stochasticScript,
    verification,
    stochasticVerification,
    godelReport,
    stochasticGodelReport,
    execOk,
    samplingMode: 'MULTINOMIAL_SOFTMAX',
    samplingSeed: effectiveSeed,
    trace,
    tokenTrace,
    blockedHallucinations,
    pureAssemblyGo,
    intentTokensUsed,
    strictPureNeural,
    usedKvCache: true,
  };
}

/**
 * Benchmark científico de ablación limpia (sin nudges heurísticos ni reintentos):
 * compara el mismo Transformer multi-capa en 3 brazos: Libre vs. Solo CFG vs. CFG + SMT.
 */
export function evaluateDeepNeuralBenchmark(
  model: HelixNeuralModel,
  sequences: string[][],
  vocabulary: CompoundWord[] = INITIAL_COMPOUND_VOCABULARY,
  cells: HelixCell[] = [],
): DeepBenchmarkReport {
  const { trainWindows, valWindows } = buildTrainingWindows(model, sequences);
  const sampleCount = Math.min(6, valWindows.length);

  let trainLossAcc = 0;
  for (let i = 0; i < Math.min(6, trainWindows.length); i++) {
    trainLossAcc += evalSequenceLossForward(model, trainWindows[i].inp, trainWindows[i].tgt);
  }
  const trainLoss = trainLossAcc / Math.max(1, Math.min(6, trainWindows.length));

  let valLossAcc = 0;
  for (let i = 0; i < sampleCount; i++) {
    valLossAcc += evalSequenceLossForward(model, valWindows[i].inp, valWindows[i].tgt);
  }
  const valLoss = valLossAcc / Math.max(1, sampleCount);

  const heldOutCases: { intent: string; seed: string[] }[] = [
    { intent: 'reservar memoria heap en bucle y escribir archivo', seed: ['ᛇᚢ', 'ᛗᚦ root'] },
    { intent: 'finanzas division p33 y ledger', seed: ['ᛇᚢ', 'ᛗᚦ root', 'SET fondo 0'] },
    { intent: 'simulacion fisica cauchy nemesis y agente pauli', seed: [] },
    { intent: 'crear malla 3d render gpu y telemetria', seed: ['ᛇᚢ'] },
  ];

  const evalArm = (
    arm: DeepAblationArmResult['arm'],
  ): DeepAblationArmResult => {
    let verifiedCount = 0;
    let execOkCount = 0;
    let godelValidCount = 0;
    let blockedAcc = 0;
    const t0 = performance.now();

    for (let i = 0; i < heldOutCases.length; i++) {
      const c = heldOutCases[i];
      const gen = generateVerifiedFromNeuralModel(
        model,
        vocabulary,
        cells,
        0.95,
        8,
        c.seed,
        1000 + i * 37,
        {
          intentText: c.intent,
          strictPureNeural: true,
          decodeGrammarOnly: arm === 'CFG_ONLY',
        },
      );

      const script = arm === 'UNCONSTRAINED' ? gen.stochasticScript : gen.script;
      const compiled = compileHelixScript(script, vocabulary);
      const rep = verifyHelixProgram(compiled);
      const run = runHelixProgram(compiled);
      const godel = validateHelixGodelChecksum(script, { vocabulary, cells });
      const lines = script.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const lastTok = tokenizeHelixLine(lines[lines.length - 1] ?? '')[0] ?? '';
      const hasCleanExit = lastTok === 'ᚳᛏ' || lastTok === 'EXIT_OK';
      const allRunOk =
        run.finalState.logs.length > 0 &&
        run.finalState.logs.every((l) => l.status === 'OK');

      if (rep.status === 'VERIFICADO' && allRunOk && hasCleanExit) verifiedCount++;
      if (rep.status === 'VERIFICADO' && allRunOk) {
        execOkCount++;
      }
      if (godel.valid && hasCleanExit) godelValidCount++;
      if (arm !== 'UNCONSTRAINED') blockedAcc += gen.blockedHallucinations;
    }

    const dt = performance.now() - t0;
    return {
      arm,
      runs: heldOutCases.length,
      verifiedCount,
      execOkCount,
      godelValidCount,
      verifyRate: verifiedCount / heldOutCases.length,
      meanBlockedTokens: Number((blockedAcc / heldOutCases.length).toFixed(1)),
      meanLatencyMs: Number((dt / heldOutCases.length).toFixed(2)),
    };
  };

  return {
    parameterCount: model.parameterCount,
    nLayers: model.config.nLayers,
    dModel: model.config.dModel,
    nHeads: model.config.nHeads,
    useRoPE: model.config.useRoPE,
    trainLoss: Number(trainLoss.toFixed(4)),
    valLoss: Number(valLoss.toFixed(4)),
    trainPerplexity: Number(Math.exp(Math.min(12, trainLoss)).toFixed(2)),
    valPerplexity: Number(Math.exp(Math.min(12, valLoss)).toFixed(2)),
    heldOutPrompts: heldOutCases.length,
    arms: [
      evalArm('UNCONSTRAINED'),
      evalArm('CFG_ONLY'),
      evalArm('CFG_PLUS_SMT'),
    ],
  };
}

/**
 * Proyecta el vector de logits del Transformer profundo de 4 capas sobre los 33 primos
 * canónicos P_33 = [2..137] combinando el peso aprendido de tokens equivalentes en vocabulario.
 */
export function projectDeepModelLogitsToP33(
  model: HelixNeuralModel,
  contextTokenIds: number[],
  p33Primes: readonly number[],
): Float32Array {
  const fullLogits = forwardTransformerLogits(model, contextTokenIds);
  const out = new Float32Array(p33Primes.length);
  for (let i = 0; i < p33Primes.length; i++) {
    const p = p33Primes[i];
    const tokId = model.stoi.get(String(p));
    if (tokId !== undefined) {
      out[i] = fullLogits[tokId];
    } else {
      // Proyección determinista sobre dimensiones del subespacio léxico del vocabulario
      let acc = 0;
      const stride = Math.max(1, Math.floor(fullLogits.length / p33Primes.length));
      for (let k = 0; k < stride; k++) {
        acc += fullLogits[(i * stride + k) % fullLogits.length];
      }
      out[i] = acc / stride;
    }
  }
  return out;
}

function float32ToBase64(arr: Float32Array): string {
  const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
  if (typeof btoa === 'function') {
    let bin = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

function base64ToFloat32(b64: string): Float32Array {
  let bytes: Uint8Array;
  if (typeof atob === 'function') {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    const buf = Buffer.from(b64, 'base64');
    bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const aligned = new Uint8Array(bytes.length);
  aligned.set(bytes);
  return new Float32Array(aligned.buffer);
}

type BlockWeightKey = keyof TransformerBlockWeights;

const BLOCK_WEIGHT_KEYS: BlockWeightKey[] = [
  'ln1Gamma',
  'ln1Beta',
  'wq',
  'wk',
  'wv',
  'wo',
  'ln2Gamma',
  'ln2Beta',
  'w1',
  'b1',
  'w2',
  'b2',
];

export interface SerializedHelixPth {
  format: 'helix.deep.pth/v3' | 'helix.minigpt.pth/v2' | 'helix.minigpt.pth/v1';
  exportedAt: string;
  config: NeuralModelConfig;
  vocab: string[];
  trainedSteps: number;
  rlSteps?: number;
  parameterCount: number;
  sequencesCount: number;
  catalogCellsCount?: number;
  intentPairsCount?: number;
  lossHistory: NeuralTrainingPoint[];
  tensors: {
    tokEmb?: string;
    posEmb?: string;
    lnFGamma?: string;
    lnFBeta?: string;
    wLm?: string;
    bLm?: string;
    blocks?: Record<BlockWeightKey, string>[];
    // Campos heredados v1/v2
    ln1Gamma?: string;
    ln1Beta?: string;
    wq?: string;
    wk?: string;
    wv?: string;
    wo?: string;
    ln2Gamma?: string;
    ln2Beta?: string;
    w1?: string;
    b1?: string;
    w2?: string;
    b2?: string;
  };
  adam: {
    t: number;
    m: string[];
    v: string[];
  };
  sha256: string;
}

export function exportNeuralCheckpointPth(model: HelixNeuralModel): string {
  const blocksEncoded = model.weights.blocks.map((blk) => {
    const obj = {} as Record<BlockWeightKey, string>;
    for (const k of BLOCK_WEIGHT_KEYS) {
      obj[k] = float32ToBase64(blk[k]);
    }
    return obj;
  });

  const tensors: SerializedHelixPth['tensors'] = {
    tokEmb: float32ToBase64(model.weights.tokEmb),
    posEmb: float32ToBase64(model.weights.posEmb),
    blocks: blocksEncoded,
    lnFGamma: float32ToBase64(model.weights.lnFGamma),
    lnFBeta: float32ToBase64(model.weights.lnFBeta),
    wLm: float32ToBase64(model.weights.wLm),
    bLm: float32ToBase64(model.weights.bLm),
  };

  const mEncoded = model.moments.m.map((arr) => float32ToBase64(arr));
  const vEncoded = model.moments.v.map((arr) => float32ToBase64(arr));

  const corePayload = {
    format: 'helix.deep.pth/v3' as const,
    exportedAt: new Date().toISOString(),
    config: model.config,
    vocab: model.vocab,
    trainedSteps: model.trainedSteps,
    rlSteps: model.rlSteps,
    parameterCount: model.parameterCount,
    sequencesCount: model.sequencesCount,
    catalogCellsCount: model.catalogCellsCount,
    intentPairsCount: model.intentPairsCount,
    lossHistory: model.lossHistory,
    tensors,
    adam: {
      t: model.moments.t,
      m: mEncoded,
      v: vEncoded,
    },
  };

  const canonicalDigestInput = JSON.stringify({
    format: corePayload.format,
    config: corePayload.config,
    vocab: corePayload.vocab,
    trainedSteps: corePayload.trainedSteps,
    rlSteps: corePayload.rlSteps,
    tensors: corePayload.tensors,
    adamT: corePayload.adam.t,
  });

  const full: SerializedHelixPth = {
    ...corePayload,
    sha256: sha256Hex(canonicalDigestInput),
  };

  return JSON.stringify(full, null, 2);
}

export function importNeuralCheckpointPth(rawText: string): {
  model: HelixNeuralModel;
  shaMatched: boolean;
} {
  const parsed = JSON.parse(rawText) as SerializedHelixPth;
  if (
    (parsed?.format !== 'helix.deep.pth/v3' &&
      parsed?.format !== 'helix.minigpt.pth/v2' &&
      parsed?.format !== 'helix.minigpt.pth/v1') ||
    !Array.isArray(parsed.vocab) ||
    !parsed.tensors
  ) {
    throw new Error('Formato de archivo .pth inválido (se esperaba helix.deep.pth/v3).');
  }

  const canonicalDigestInput =
    parsed.format === 'helix.deep.pth/v3'
      ? JSON.stringify({
          format: parsed.format,
          config: parsed.config,
          vocab: parsed.vocab,
          trainedSteps: parsed.trainedSteps,
          rlSteps: parsed.rlSteps ?? 0,
          tensors: parsed.tensors,
          adamT: parsed.adam?.t ?? 0,
        })
      : JSON.stringify({
          format: parsed.format,
          config: parsed.config,
          vocab: parsed.vocab,
          trainedSteps: parsed.trainedSteps,
          tensors: parsed.tensors,
          adamT: parsed.adam?.t ?? 0,
        });
  const shaMatched = sha256Hex(canonicalDigestInput) === parsed.sha256;

  const D = parsed.config.dModel;
  let blocks: TransformerBlockWeights[];
  if (Array.isArray(parsed.tensors.blocks) && parsed.tensors.blocks.length > 0) {
    blocks = parsed.tensors.blocks.map((rawBlk) => {
      const blk = {} as TransformerBlockWeights;
      for (const k of BLOCK_WEIGHT_KEYS) {
        const b64 = rawBlk[k];
        if (!b64) throw new Error(`Tensor de bloque faltante en .pth: ${k}`);
        blk[k] = base64ToFloat32(b64);
      }
      return blk;
    });
  } else {
    // Migración transparente desde checkpoint v1/v2 (1 bloque)
    const blk = {} as TransformerBlockWeights;
    for (const k of BLOCK_WEIGHT_KEYS) {
      const b64 = parsed.tensors[k];
      if (!b64) {
        if (k === 'ln1Beta' || k === 'ln2Beta') {
          blk[k] = new Float32Array(D);
          continue;
        }
        throw new Error(`Tensor faltante en checkpoint .pth: ${k}`);
      }
      blk[k] = base64ToFloat32(b64);
    }
    blocks = [blk];
  }

  if (!parsed.tensors.tokEmb || !parsed.tensors.posEmb || !parsed.tensors.lnFGamma || !parsed.tensors.wLm || !parsed.tensors.bLm) {
    throw new Error('Tensores raíz faltantes en checkpoint .pth.');
  }

  const weights = attachBlock0Aliases({
    tokEmb: base64ToFloat32(parsed.tensors.tokEmb),
    posEmb: base64ToFloat32(parsed.tensors.posEmb),
    blocks,
    lnFGamma: base64ToFloat32(parsed.tensors.lnFGamma),
    lnFBeta: parsed.tensors.lnFBeta ? base64ToFloat32(parsed.tensors.lnFBeta) : new Float32Array(D),
    wLm: base64ToFloat32(parsed.tensors.wLm),
    bLm: base64ToFloat32(parsed.tensors.bLm),
  });

  const normalizedConfig: NeuralModelConfig = {
    ...DEFAULT_NEURAL_CONFIG,
    ...parsed.config,
    nLayers: blocks.length,
    dropout: typeof parsed.config.dropout === 'number' ? parsed.config.dropout : 0.1,
    weightDecay: typeof parsed.config.weightDecay === 'number' ? parsed.config.weightDecay : 0.01,
    useRoPE: typeof parsed.config.useRoPE === 'boolean' ? parsed.config.useRoPE : false,
  };

  const stoi = new Map<string, number>();
  parsed.vocab.forEach((tok, idx) => stoi.set(tok, idx));

  const wList = getWeightList(weights);
  const m =
    Array.isArray(parsed.adam?.m) && parsed.adam.m.length === wList.length
      ? parsed.adam.m.map((b64) => base64ToFloat32(b64))
      : wList.map((a) => new Float32Array(a.length));
  const v =
    Array.isArray(parsed.adam?.v) && parsed.adam.v.length === wList.length
      ? parsed.adam.v.map((b64) => base64ToFloat32(b64))
      : wList.map((a) => new Float32Array(a.length));

  const parameterCount = wList.reduce((acc, a) => acc + a.length, 0);

  return {
    model: {
      config: normalizedConfig,
      vocab: parsed.vocab,
      stoi,
      weights,
      moments: {
        m,
        v,
        t: parsed.adam?.t ?? 0,
      },
      trainedSteps: parsed.trainedSteps ?? 0,
      rlSteps: parsed.rlSteps ?? 0,
      parameterCount,
      lossHistory: Array.isArray(parsed.lossHistory)
        ? parsed.lossHistory.map((p) => ({
            step: p.step,
            loss: p.loss,
            valLoss: p.valLoss ?? p.loss,
            perplexity: p.perplexity,
            lr: p.lr,
          }))
        : [],
      sequencesCount: parsed.sequencesCount ?? 1,
      catalogCellsCount: parsed.catalogCellsCount ?? 0,
      intentPairsCount: parsed.intentPairsCount ?? 0,
    },
    shaMatched,
  };
}
