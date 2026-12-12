import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createP33NativeLearner,
  SerializedP33LearnerWeights,
  serializeP33LearnerWeights,
} from '../src/utils/helixP33MultimodalSim';
import {
  encodePrimesToConjugateCube,
  HelixSeedProfileId,
} from '../src/utils/helixCube6F';

export type OperatorRole = 'admin' | 'operator' | 'auditor';

export interface OperatorIdentity {
  username: string;
  role: OperatorRole;
}

export interface PersistentAuditEntry {
  index: number;
  timestamp: string;
  operatorName: string;
  operatorRole: OperatorRole;
  label: string;
  scriptSha256: string;
  valid: boolean;
  instructionCount: number;
  totalTriangles: number;
  errors: string[];
  prevHash: string;
  entryHash: string;
}

export interface PersistentScriptRecord {
  id: number;
  name: string;
  script: string;
  pccSha256: string;
  valid: boolean;
  createdBy: string;
  updatedAt: string;
}

export interface PersistentIoDispatchRecord {
  id: number;
  protocol: string;
  targetEndpoint: string;
  payloadSummary: string;
  wireHex: string;
  roundtripVerified: boolean;
  latencyMs: number;
  operatorName: string;
  createdAt: string;
}

export interface PersistentCubeRingRecord {
  id: number;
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
  createdAt: string;
}

const SESSION_SECRET: Buffer = process.env.HELIX_SESSION_SECRET
  ? crypto.createHash('sha256').update(process.env.HELIX_SESSION_SECRET).digest()
  : crypto.randomBytes(32);

const DATA_DIR = path.resolve(process.cwd(), 'helix_data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = path.join(DATA_DIR, 'helix_industrial.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS operators (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'auditor')),
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS audit_ledger (
    idx INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    operator_name TEXT NOT NULL,
    operator_role TEXT NOT NULL,
    label TEXT NOT NULL,
    script_sha256 TEXT NOT NULL,
    valid INTEGER NOT NULL,
    instruction_count INTEGER NOT NULL,
    total_triangles INTEGER NOT NULL,
    errors_json TEXT NOT NULL,
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS industrial_scripts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    script TEXT NOT NULL,
    pcc_sha256 TEXT NOT NULL,
    valid INTEGER NOT NULL,
    created_by TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS io_dispatch_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    protocol TEXT NOT NULL,
    target_endpoint TEXT NOT NULL,
    payload_summary TEXT NOT NULL,
    wire_hex TEXT NOT NULL,
    roundtrip_verified INTEGER NOT NULL,
    latency_ms REAL NOT NULL,
    operator_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cube_ring_memory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    node_id TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    domain_profile TEXT NOT NULL,
    summary TEXT NOT NULL,
    primes_json TEXT NOT NULL,
    pos_faces_hex_json TEXT NOT NULL,
    neg_faces_hex_json TEXT NOT NULL,
    active_pos_bits INTEGER NOT NULL,
    active_neg_bits INTEGER NOT NULL,
    godel_signature TEXT NOT NULL,
    cid_sha256 TEXT NOT NULL,
    prev_cid TEXT NOT NULL,
    helix_script TEXT NOT NULL,
    smt_status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS helix_q16_weights (
    model_id TEXT PRIMARY KEY,
    dim INTEGER NOT NULL,
    vocab_size INTEGER NOT NULL,
    epochs_trained INTEGER NOT NULL,
    digest_hex TEXT NOT NULL,
    weights_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS helix_q16_lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    prompt TEXT NOT NULL,
    domain_profile TEXT NOT NULL,
    primes_json TEXT NOT NULL,
    loss_before REAL NOT NULL,
    loss_after REAL NOT NULL,
    epochs_delta INTEGER NOT NULL,
    digest_hex TEXT NOT NULL,
    smt_status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function getEnvPasscode(): string {
  return (process.env.HELIX_ADMIN_PASSCODE || '').trim();
}

export function getAuthBootstrapState(): {
  initialized: boolean;
  envPasscodeActive: boolean;
  operatorCount: number;
} {
  const envActive = getEnvPasscode().length > 0;
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM operators WHERE role = 'admin'`)
    .get() as { cnt: number };
  const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM operators`).get() as { cnt: number };
  return {
    initialized: envActive || Number(row.cnt) > 0,
    envPasscodeActive: envActive,
    operatorCount: Number(totalRow.cnt),
  };
}

export function sanitizeUsername(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32);
}

export function issueBearerToken(identity: OperatorIdentity): string {
  const exp = Date.now() + 8 * 60 * 60 * 1000;
  const payloadObj = { u: identity.username, r: identity.role, exp };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

export function verifyBearerToken(authHeader: string | undefined): OperatorIdentity | null {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const payloadB64 = token.slice(0, dotIdx);
  const sigB64 = token.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      u?: string;
      r?: OperatorRole;
      exp?: number;
    };
    if (!parsed.u || !parsed.r || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    if (!['admin', 'operator', 'auditor'].includes(parsed.r)) return null;
    return { username: parsed.u, role: parsed.r };
  } catch {
    return null;
  }
}

export function claimInitialAdmin(
  rawUsername: string,
  password: string,
): { ok: true; identity: OperatorIdentity; token: string } | { ok: false; error: string } {
  if (getEnvPasscode().length > 0) {
    return {
      ok: false,
      error: 'El acceso administrador está bloqueado por HELIX_ADMIN_PASSCODE en servidor.',
    };
  }
  const username = sanitizeUsername(rawUsername);
  if (username.length < 3) {
    return { ok: false, error: 'El usuario debe tener al menos 3 caracteres válidos.' };
  }
  if (password.length < 8) {
    return { ok: false, error: 'La contraseña debe tener al menos 8 caracteres.' };
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const existing = db
      .prepare(`SELECT COUNT(*) AS cnt FROM operators WHERE role = 'admin'`)
      .get() as { cnt: number };
    if (Number(existing.cnt) > 0) {
      db.exec('ROLLBACK');
      return { ok: false, error: 'El administrador inicial ya fue reclamado.' };
    }
    const hash = hashPasswordScrypt(password);
    db.prepare(
      `INSERT INTO operators (username, role, password_hash, created_at) VALUES (?, 'admin', ?, ?)`,
    ).run(username, hash, new Date().toISOString());
    db.exec('COMMIT');

    const identity: OperatorIdentity = { username, role: 'admin' };
    return { ok: true, identity, token: issueBearerToken(identity) };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'No se pudo inicializar el administrador.',
    };
  }
}

export function authenticateOperator(
  rawUsername: string,
  password: string,
): { ok: true; identity: OperatorIdentity; token: string } | { ok: false; error: string } {
  const username = sanitizeUsername(rawUsername);
  const envPass = getEnvPasscode();

  if (envPass.length > 0 && (username === 'admin' || username === 'root')) {
    const a = Buffer.from(password);
    const b = Buffer.from(envPass);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      const identity: OperatorIdentity = { username: 'admin', role: 'admin' };
      return { ok: true, identity, token: issueBearerToken(identity) };
    }
  }

  const row = db
    .prepare(`SELECT username, role, password_hash FROM operators WHERE username = ?`)
    .get(username) as { username: string; role: OperatorRole; password_hash: string } | undefined;

  if (!row || !verifyPasswordScrypt(password, row.password_hash)) {
    return { ok: false, error: 'Credenciales inválidas.' };
  }

  const identity: OperatorIdentity = { username: row.username, role: row.role };
  return { ok: true, identity, token: issueBearerToken(identity) };
}

export function createOperatorAccount(
  rawUsername: string,
  role: OperatorRole,
  password: string,
): { ok: true; username: string; role: OperatorRole } | { ok: false; error: string } {
  const username = sanitizeUsername(rawUsername);
  if (username.length < 3) {
    return { ok: false, error: 'Usuario inválido (mínimo 3 caracteres alfanuméricos).' };
  }
  if (!['admin', 'operator', 'auditor'].includes(role)) {
    return { ok: false, error: 'Rol no válido.' };
  }
  if (password.length < 8) {
    return { ok: false, error: 'Contraseña demasiado corta (mínimo 8 caracteres).' };
  }
  try {
    db.prepare(
      `INSERT INTO operators (username, role, password_hash, created_at) VALUES (?, ?, ?, ?)`,
    ).run(username, role, hashPasswordScrypt(password), new Date().toISOString());
    return { ok: true, username, role };
  } catch {
    return { ok: false, error: 'El operador ya existe.' };
  }
}

export function listOperatorSummaries(): { username: string; role: OperatorRole; createdAt: string }[] {
  const rows = db
    .prepare(`SELECT username, role, created_at FROM operators ORDER BY id ASC`)
    .all() as { username: string; role: OperatorRole; created_at: string }[];
  return rows.map((r) => ({ username: r.username, role: r.role, createdAt: r.created_at }));
}

function computeAuditHash(
  index: number,
  timestamp: string,
  label: string,
  scriptSha256: string,
  valid: boolean,
  prevHash: string,
): string {
  return crypto
    .createHash('sha256')
    .update(`${index}|${timestamp}|${label}|${scriptSha256}|${valid ? '1' : '0'}|${prevHash}`)
    .digest('hex');
}

export function appendPersistentAuditEntry(params: {
  operator: OperatorIdentity;
  label: string;
  scriptSha256: string;
  valid: boolean;
  instructionCount: number;
  totalTriangles: number;
  errors: string[];
}): { entry: PersistentAuditEntry; chainIntact: boolean } {
  const timestamp = new Date().toISOString();
  const errorsJson = JSON.stringify(params.errors);

  db.exec('BEGIN IMMEDIATE');
  try {
    const last = db
      .prepare(`SELECT idx, entry_hash FROM audit_ledger ORDER BY idx DESC LIMIT 1`)
      .get() as { idx: number; entry_hash: string } | undefined;

    const nextIdx = last ? Number(last.idx) + 1 : 1;
    const prevHash = last ? last.entry_hash : '0'.repeat(64);
    const entryHash = computeAuditHash(
      nextIdx,
      timestamp,
      params.label,
      params.scriptSha256,
      params.valid,
      prevHash,
    );

    db.prepare(
      `INSERT INTO audit_ledger (
        idx, timestamp, operator_name, operator_role, label, script_sha256,
        valid, instruction_count, total_triangles, errors_json, prev_hash, entry_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      nextIdx,
      timestamp,
      params.operator.username,
      params.operator.role,
      params.label,
      params.scriptSha256,
      params.valid ? 1 : 0,
      params.instructionCount,
      params.totalTriangles,
      errorsJson,
      prevHash,
      entryHash,
    );

    db.exec('COMMIT');

    return {
      entry: {
        index: nextIdx,
        timestamp,
        operatorName: params.operator.username,
        operatorRole: params.operator.role,
        label: params.label,
        scriptSha256: params.scriptSha256,
        valid: params.valid,
        instructionCount: params.instructionCount,
        totalTriangles: params.totalTriangles,
        errors: params.errors,
        prevHash,
        entryHash,
      },
      chainIntact: verifyPersistentAuditChain(),
    };
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }
}

export function verifyPersistentAuditChain(): boolean {
  const rows = db
    .prepare(
      `SELECT idx, timestamp, label, script_sha256, valid, prev_hash, entry_hash
       FROM audit_ledger ORDER BY idx ASC`,
    )
    .all() as {
    idx: number;
    timestamp: string;
    label: string;
    script_sha256: string;
    valid: number;
    prev_hash: string;
    entry_hash: string;
  }[];

  let expectedPrev = '0'.repeat(64);
  for (const r of rows) {
    if (r.prev_hash !== expectedPrev) return false;
    const recomputed = computeAuditHash(
      Number(r.idx),
      r.timestamp,
      r.label,
      r.script_sha256,
      Boolean(r.valid),
      r.prev_hash,
    );
    if (recomputed !== r.entry_hash) return false;
    expectedPrev = r.entry_hash;
  }
  return true;
}

export function getPersistentAuditLedger(limit = 50): {
  count: number;
  chainIntact: boolean;
  entries: PersistentAuditEntry[];
} {
  const countRow = db.prepare(`SELECT COUNT(*) AS cnt FROM audit_ledger`).get() as { cnt: number };
  const rows = db
    .prepare(
      `SELECT idx, timestamp, operator_name, operator_role, label, script_sha256,
              valid, instruction_count, total_triangles, errors_json, prev_hash, entry_hash
       FROM audit_ledger ORDER BY idx DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(200, limit))) as {
    idx: number;
    timestamp: string;
    operator_name: string;
    operator_role: OperatorRole;
    label: string;
    script_sha256: string;
    valid: number;
    instruction_count: number;
    total_triangles: number;
    errors_json: string;
    prev_hash: string;
    entry_hash: string;
  }[];

  return {
    count: Number(countRow.cnt),
    chainIntact: verifyPersistentAuditChain(),
    entries: rows.map((r) => ({
      index: Number(r.idx),
      timestamp: r.timestamp,
      operatorName: r.operator_name,
      operatorRole: r.operator_role,
      label: r.label,
      scriptSha256: r.script_sha256,
      valid: Boolean(r.valid),
      instructionCount: Number(r.instruction_count),
      totalTriangles: Number(r.total_triangles),
      errors: JSON.parse(r.errors_json) as string[],
      prevHash: r.prev_hash,
      entryHash: r.entry_hash,
    })),
  };
}

export function savePersistentScript(params: {
  name: string;
  script: string;
  pccSha256: string;
  valid: boolean;
  createdBy: string;
}): PersistentScriptRecord {
  const safeName = params.name.replace(/[^a-zA-Z0-9._ -]/g, '').trim().slice(0, 64) || 'helix-script';
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO industrial_scripts (name, script, pcc_sha256, valid, created_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET
       script = excluded.script,
       pcc_sha256 = excluded.pcc_sha256,
       valid = excluded.valid,
       created_by = excluded.created_by,
       updated_at = excluded.updated_at`,
  ).run(safeName, params.script, params.pccSha256, params.valid ? 1 : 0, params.createdBy, now);

  const row = db
    .prepare(
      `SELECT id, name, script, pcc_sha256, valid, created_by, updated_at
       FROM industrial_scripts WHERE name = ?`,
    )
    .get(safeName) as {
    id: number;
    name: string;
    script: string;
    pcc_sha256: string;
    valid: number;
    created_by: string;
    updated_at: string;
  };

  return {
    id: Number(row.id),
    name: row.name,
    script: row.script,
    pccSha256: row.pcc_sha256,
    valid: Boolean(row.valid),
    createdBy: row.created_by,
    updatedAt: row.updated_at,
  };
}

export function listPersistentScripts(): PersistentScriptRecord[] {
  const rows = db
    .prepare(
      `SELECT id, name, script, pcc_sha256, valid, created_by, updated_at
       FROM industrial_scripts ORDER BY updated_at DESC LIMIT 100`,
    )
    .all() as {
    id: number;
    name: string;
    script: string;
    pcc_sha256: string;
    valid: number;
    created_by: string;
    updated_at: string;
  }[];

  return rows.map((r) => ({
    id: Number(r.id),
    name: r.name,
    script: r.script,
    pccSha256: r.pcc_sha256,
    valid: Boolean(r.valid),
    createdBy: r.created_by,
    updatedAt: r.updated_at,
  }));
}

export function deletePersistentScript(id: number): boolean {
  const res = db.prepare(`DELETE FROM industrial_scripts WHERE id = ?`).run(id);
  return Number(res.changes) > 0;
}

export function recordIoDispatch(params: {
  protocol: string;
  targetEndpoint: string;
  payloadSummary: string;
  wireHex: string;
  roundtripVerified: boolean;
  latencyMs: number;
  operatorName: string;
}): PersistentIoDispatchRecord {
  const now = new Date().toISOString();
  const res = db
    .prepare(
      `INSERT INTO io_dispatch_log (
        protocol, target_endpoint, payload_summary, wire_hex,
        roundtrip_verified, latency_ms, operator_name, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      params.protocol,
      params.targetEndpoint,
      params.payloadSummary,
      params.wireHex,
      params.roundtripVerified ? 1 : 0,
      params.latencyMs,
      params.operatorName,
      now,
    );

  return {
    id: Number(res.lastInsertRowid),
    protocol: params.protocol,
    targetEndpoint: params.targetEndpoint,
    payloadSummary: params.payloadSummary,
    wireHex: params.wireHex,
    roundtripVerified: params.roundtripVerified,
    latencyMs: params.latencyMs,
    operatorName: params.operatorName,
    createdAt: now,
  };
}

export function listIoDispatches(limit = 30): PersistentIoDispatchRecord[] {
  const rows = db
    .prepare(
      `SELECT id, protocol, target_endpoint, payload_summary, wire_hex,
              roundtrip_verified, latency_ms, operator_name, created_at
       FROM io_dispatch_log ORDER BY id DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(100, limit))) as {
    id: number;
    protocol: string;
    target_endpoint: string;
    payload_summary: string;
    wire_hex: string;
    roundtrip_verified: number;
    latency_ms: number;
    operator_name: string;
    created_at: string;
  }[];

  return rows.map((r) => ({
    id: Number(r.id),
    protocol: r.protocol,
    targetEndpoint: r.target_endpoint,
    payloadSummary: r.payload_summary,
    wireHex: r.wire_hex,
    roundtripVerified: Boolean(r.roundtrip_verified),
    latencyMs: Number(r.latency_ms),
    operatorName: r.operator_name,
    createdAt: r.created_at,
  }));
}

// ============================================================================
// ANILLO GEODÉSICO DE CELDAS CÚBICAS (CUBE6F ±) EN SQLITE PERSISTENTE
// ============================================================================

interface RawCubeRingRow {
  id: number;
  node_id: string;
  label: string;
  domain_profile: string;
  summary: string;
  primes_json: string;
  pos_faces_hex_json: string;
  neg_faces_hex_json: string;
  active_pos_bits: number;
  active_neg_bits: number;
  godel_signature: string;
  cid_sha256: string;
  prev_cid: string;
  helix_script: string;
  smt_status: string;
  created_at: string;
}

function hydrateCubeRingRow(row: RawCubeRingRow): PersistentCubeRingRecord {
  const posArr = JSON.parse(row.pos_faces_hex_json) as string[];
  const negArr = JSON.parse(row.neg_faces_hex_json) as string[];
  const profile = (
    ['SEED_MASTER', 'AUDIO_DSP', 'GAME_RENDER_3D', 'EMBEDDED_CONTROL'].includes(row.domain_profile)
      ? row.domain_profile
      : 'SEED_MASTER'
  ) as HelixSeedProfileId;

  return {
    id: Number(row.id),
    nodeId: row.node_id,
    label: row.label,
    domainProfile: profile,
    summary: row.summary,
    primes: JSON.parse(row.primes_json) as number[],
    posFacesHex: [
      posArr[0] || '0',
      posArr[1] || '0',
      posArr[2] || '0',
      posArr[3] || '0',
      posArr[4] || '0',
      posArr[5] || '0',
    ],
    negFacesHex: [
      negArr[0] || '0',
      negArr[1] || '0',
      negArr[2] || '0',
      negArr[3] || '0',
      negArr[4] || '0',
      negArr[5] || '0',
    ],
    activePositiveBits: Number(row.active_pos_bits),
    activeNegativeBits: Number(row.active_neg_bits),
    godelSignature: row.godel_signature,
    cidSha256: row.cid_sha256,
    prevCidSha256: row.prev_cid,
    helixScript: row.helix_script,
    smtStatus: row.smt_status === 'PROVEN_SAT' ? 'PROVEN_SAT' : 'SMT_REJECTED',
    createdAt: row.created_at,
  };
}

export function saveCubeRingNode(params: {
  nodeId: string;
  label: string;
  domainProfile: HelixSeedProfileId;
  summary: string;
  primes: number[];
  posFacesHex?: [string, string, string, string, string, string];
  negFacesHex?: [string, string, string, string, string, string];
  phasePolarity?: 1 | -1;
  helixScript: string;
  smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
}): PersistentCubeRingRecord {
  const cleanNodeId =
    params.nodeId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64) ||
    `cube_${Date.now().toString(36)}`;
  const cleanLabel = params.label.trim().slice(0, 96) || cleanNodeId;
  const cleanSummary = params.summary.trim().slice(0, 600);
  const safePrimes = Array.from(new Set(params.primes.filter((p) => Number.isInteger(p) && p >= 2))).slice(0, 33);
  const encoded = encodePrimesToConjugateCube(cleanNodeId, safePrimes, params.phasePolarity ?? 1);

  const posFacesHex =
    params.posFacesHex ??
    ([
      encoded.cube.faces33[0].toString(16),
      encoded.cube.faces33[1].toString(16),
      encoded.cube.faces33[2].toString(16),
      encoded.cube.faces33[3].toString(16),
      encoded.cube.faces33[4].toString(16),
      encoded.cube.faces33[5].toString(16),
    ] as [string, string, string, string, string, string]);

  const negFacesHex =
    params.negFacesHex ??
    ([
      encoded.negativeFaces33[0].toString(16),
      encoded.negativeFaces33[1].toString(16),
      encoded.negativeFaces33[2].toString(16),
      encoded.negativeFaces33[3].toString(16),
      encoded.negativeFaces33[4].toString(16),
      encoded.negativeFaces33[5].toString(16),
    ] as [string, string, string, string, string, string]);

  const prevRow = db
    .prepare(`SELECT cid_sha256 FROM cube_ring_memory ORDER BY id DESC LIMIT 1`)
    .get() as { cid_sha256: string } | undefined;
  const prevCid = prevRow?.cid_sha256 ?? '0'.repeat(64);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO cube_ring_memory (
      node_id, label, domain_profile, summary, primes_json,
      pos_faces_hex_json, neg_faces_hex_json, active_pos_bits, active_neg_bits,
      godel_signature, cid_sha256, prev_cid, helix_script, smt_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(node_id) DO UPDATE SET
      label = excluded.label,
      domain_profile = excluded.domain_profile,
      summary = excluded.summary,
      primes_json = excluded.primes_json,
      pos_faces_hex_json = excluded.pos_faces_hex_json,
      neg_faces_hex_json = excluded.neg_faces_hex_json,
      active_pos_bits = excluded.active_pos_bits,
      active_neg_bits = excluded.active_neg_bits,
      godel_signature = excluded.godel_signature,
      cid_sha256 = excluded.cid_sha256,
      helix_script = excluded.helix_script,
      smt_status = excluded.smt_status,
      created_at = excluded.created_at`,
  ).run(
    cleanNodeId,
    cleanLabel,
    params.domainProfile,
    cleanSummary,
    JSON.stringify(safePrimes),
    JSON.stringify(posFacesHex),
    JSON.stringify(negFacesHex),
    encoded.activePositiveBits,
    encoded.activeNegativeBits,
    encoded.cube.godelSignature,
    encoded.conjugateCidSha256,
    prevCid,
    params.helixScript,
    params.smtStatus,
    now,
  );

  const saved = db
    .prepare(`SELECT * FROM cube_ring_memory WHERE node_id = ?`)
    .get(cleanNodeId) as unknown as RawCubeRingRow;

  return hydrateCubeRingRow(saved);
}

function ensureBaselineCubeRingSeeded(): void {
  const cntRow = db.prepare(`SELECT COUNT(*) AS cnt FROM cube_ring_memory`).get() as { cnt: number };
  if (Number(cntRow.cnt) > 0) return;

  const baselines: Parameters<typeof saveCubeRingNode>[0][] = [
    {
      nodeId: 'cube_seed_master_omega1',
      label: 'Núcleo Semilla Ω₁ (Clifford + Connes)',
      domainProfile: 'SEED_MASTER',
      summary:
        'Celda raíz de la arquitectura neuro-simbólica HELIX: unificación lagrangiana de 23 leyes en subanillo P₃₃ con verificación SMT.',
      primes: [2, 3, 7, 13, 37, 137],
      phasePolarity: 1,
      helixScript: [
        'ᛇᚢ 1024',
        'SOA_INIT 16',
        'AGNT_NODE seed_master 37',
        'LAGRANGE_STEP 0.016 0.50 0.50',
        'GEOM_SEAL ICOSAHEDRON PHI_FIBONACCI 432',
        'ᚳᛏ',
      ].join('\n'),
      smtStatus: 'PROVEN_SAT',
    },
    {
      nodeId: 'cube_audio_dsp_formant33',
      label: 'Subsistema Audio DSP (Formantes AFI + 432 Hz)',
      domainProfile: 'AUDIO_DSP',
      summary:
        'Síntesis polifónica determinista en punto fijo Q16.16 acoplada al catálogo de 33 fonemas AFI (F₁, F₂, F₃).',
      primes: [5, 11, 19, 41, 73, 109],
      phasePolarity: 1,
      helixScript: [
        'ᛇᚢ 512',
        'SOA_INIT 16',
        'AGNT_NODE audio_dsp 41',
        'FRAME_SEQ pcm_formant_synth',
        'ᚳᛏ',
      ].join('\n'),
      smtStatus: 'PROVEN_SAT',
    },
    {
      nodeId: 'cube_game_render_cauchy3d',
      label: 'Motor 3D Cauchy + LiDAR Cube6F',
      domainProfile: 'GAME_RENDER_3D',
      summary:
        'Pipeline Zero-GC de 28 B por partícula Pauli-SoA con deformación Cauchy-Kelvin-Voigt y raycasting LiDAR 6DoF.',
      primes: [3, 17, 29, 53, 89, 127],
      phasePolarity: -1,
      helixScript: [
        'ᛇᚢ 2048',
        'SOA_INIT 32',
        'CUBE_HEX render_lattice 3 17 29 53 89 127',
        'LIDAR_SCAN 64',
        'CAUCHY_MAT 1.05 0.02 0 0 0.98 0.01 0 0 1.02',
        'ᚳᛏ',
      ].join('\n'),
      smtStatus: 'PROVEN_SAT',
    },
    {
      nodeId: 'cube_embedded_q16_control',
      label: 'Controlador Embebido Q16.16 / Telemetría',
      domainProfile: 'EMBEDDED_CONTROL',
      summary:
        'Núcleo determinista bit-exacto (0x5af557af) para instrumentación industrial, finanzas exactas y runtime Rust/Go sin GC.',
      primes: [2, 23, 31, 61, 97, 131],
      phasePolarity: 1,
      helixScript: [
        'ᛇᚢ 256',
        'SOA_INIT 8',
        'AGNT_NODE ctrl_q16 31',
        'LAGRANGE_STEP 0.016 0.25 0.75',
        'ᚳᛏ',
      ].join('\n'),
      smtStatus: 'PROVEN_SAT',
    },
  ];

  for (const b of baselines) {
    saveCubeRingNode(b);
  }
}

export function listCubeRingNodes(limit = 60): PersistentCubeRingRecord[] {
  ensureBaselineCubeRingSeeded();
  const rows = db
    .prepare(`SELECT * FROM cube_ring_memory ORDER BY id ASC LIMIT ?`)
    .all(Math.max(1, Math.min(200, limit))) as unknown as RawCubeRingRow[];
  return rows.map(hydrateCubeRingRow);
}

export function findCubeRingNodesByPrimes(
  targetPrimes: readonly number[],
  topK = 3,
): { record: PersistentCubeRingRecord; overlapCount: number; similarity: number }[] {
  const all = listCubeRingNodes(200);
  const targetSet = new Set(targetPrimes);
  return all
    .map((record) => {
      let overlap = 0;
      for (const p of record.primes) {
        if (targetSet.has(p)) overlap++;
      }
      const denom = Math.max(1, new Set([...record.primes, ...targetPrimes]).size);
      return {
        record,
        overlapCount: overlap,
        similarity: Number((overlap / denom).toFixed(4)),
      };
    })
    .sort((a, b) => b.similarity - a.similarity || b.overlapCount - a.overlapCount)
    .slice(0, topK);
}

export interface PersistedQ16LessonRecord {
  id: number;
  prompt: string;
  domainProfile: HelixSeedProfileId;
  primes: number[];
  lossBefore: number;
  lossAfter: number;
  epochsDelta: number;
  digestHex: string;
  smtStatus: string;
  createdAt: string;
}

export function getOrInitPersistedQ16Weights(): SerializedP33LearnerWeights & { updatedAt: string } {
  const row = db
    .prepare(
      `SELECT dim, vocab_size, epochs_trained, digest_hex, weights_json, updated_at
       FROM helix_q16_weights WHERE model_id = ?`,
    )
    .get('helix_p33_q16_primary') as
    | {
        dim: number;
        vocab_size: number;
        epochs_trained: number;
        digest_hex: string;
        weights_json: string;
        updated_at: string;
      }
    | undefined;

  if (row) {
    try {
      const parsed = JSON.parse(row.weights_json) as SerializedP33LearnerWeights;
      return {
        ...parsed,
        dim: Number(row.dim),
        vocabSize: Number(row.vocab_size),
        epochsTrained: Number(row.epochs_trained),
        digestHex: String(row.digest_hex),
        updatedAt: String(row.updated_at),
      };
    } catch {
      // Fallback below if malformed
    }
  }

  const net = createP33NativeLearner(36);
  const serialized = serializeP33LearnerWeights(net, 0);
  const now = new Date().toISOString();
  savePersistedQ16Weights(serialized);
  return { ...serialized, updatedAt: now };
}

export function savePersistedQ16Weights(
  weights: SerializedP33LearnerWeights,
): SerializedP33LearnerWeights & { updatedAt: string } {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO helix_q16_weights (
      model_id, dim, vocab_size, epochs_trained, digest_hex, weights_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(model_id) DO UPDATE SET
      dim = excluded.dim,
      vocab_size = excluded.vocab_size,
      epochs_trained = excluded.epochs_trained,
      digest_hex = excluded.digest_hex,
      weights_json = excluded.weights_json,
      updated_at = excluded.updated_at`,
  ).run(
    'helix_p33_q16_primary',
    weights.dim,
    weights.vocabSize,
    weights.epochsTrained,
    weights.digestHex,
    JSON.stringify(weights),
    now,
  );
  return { ...weights, updatedAt: now };
}

export function recordQ16TrainingLesson(params: {
  prompt: string;
  domainProfile: HelixSeedProfileId;
  primes: readonly number[];
  lossBefore: number;
  lossAfter: number;
  epochsDelta: number;
  digestHex: string;
  smtStatus: 'PROVEN_SAT' | 'SMT_REJECTED';
}): PersistedQ16LessonRecord {
  const cleanPrompt = params.prompt.trim().slice(0, 400);
  const safePrimes = Array.from(
    new Set(params.primes.filter((p) => Number.isInteger(p) && p >= 2)),
  ).slice(0, 33);
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO helix_q16_lessons (
        prompt, domain_profile, primes_json, loss_before, loss_after, epochs_delta, digest_hex, smt_status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cleanPrompt,
      params.domainProfile,
      JSON.stringify(safePrimes),
      params.lossBefore,
      params.lossAfter,
      params.epochsDelta,
      params.digestHex,
      params.smtStatus,
      now,
    );

  return {
    id: Number(info.lastInsertRowid),
    prompt: cleanPrompt,
    domainProfile: params.domainProfile,
    primes: safePrimes,
    lossBefore: params.lossBefore,
    lossAfter: params.lossAfter,
    epochsDelta: params.epochsDelta,
    digestHex: params.digestHex,
    smtStatus: params.smtStatus,
    createdAt: now,
  };
}

export function listQ16TrainingLessons(limit = 40): PersistedQ16LessonRecord[] {
  const rows = db
    .prepare(
      `SELECT id, prompt, domain_profile, primes_json, loss_before, loss_after, epochs_delta, digest_hex, smt_status, created_at
       FROM helix_q16_lessons ORDER BY id DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(200, limit))) as unknown as {
    id: number;
    prompt: string;
    domain_profile: HelixSeedProfileId;
    primes_json: string;
    loss_before: number;
    loss_after: number;
    epochs_delta: number;
    digest_hex: string;
    smt_status: string;
    created_at: string;
  }[];

  return rows.map((r) => {
    let primes: number[] = [];
    try {
      const parsed = JSON.parse(r.primes_json);
      if (Array.isArray(parsed)) primes = parsed.map((n) => Number(n));
    } catch {
      primes = [2, 3, 7];
    }
    return {
      id: Number(r.id),
      prompt: String(r.prompt),
      domainProfile: r.domain_profile,
      primes,
      lossBefore: Number(r.loss_before),
      lossAfter: Number(r.loss_after),
      epochsDelta: Number(r.epochs_delta),
      digestHex: String(r.digest_hex),
      smtStatus: String(r.smt_status),
      createdAt: String(r.created_at),
    };
  });
}
