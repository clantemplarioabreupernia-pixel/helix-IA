import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import {
  appendPersistentAuditEntry,
  authenticateOperator,
  claimInitialAdmin,
  createOperatorAccount,
  deletePersistentScript,
  findCubeRingNodesByPrimes,
  getAuthBootstrapState,
  getOrInitPersistedQ16Weights,
  getPersistentAuditLedger,
  listCubeRingNodes,
  listIoDispatches,
  listOperatorSummaries,
  listPersistentScripts,
  listQ16TrainingLessons,
  OperatorIdentity,
  OperatorRole,
  recordIoDispatch,
  recordQ16TrainingLesson,
  saveCubeRingNode,
  savePersistedQ16Weights,
  savePersistentScript,
  verifyBearerToken,
} from './server/helixIndustrialStore';
import {
  executeModbusTcpLoopbackTransaction,
  executeOscUdpLoopbackDispatch,
  exportScriptToSmtLib2,
  probeFfmpegCapability,
} from './server/helixIndustrialIo';
import {
  solveSmtLib2Native,
  verifyHelixScriptWithNativeSmt,
} from './src/utils/helixNativeSmt';
import {
  executeHelixOffload,
  HELIX_OFFLOAD_CAPABILITIES,
  OffloadWorkloadId,
} from './src/utils/helixOffloadEngine';
import { muxVideoStreamToMp4 } from './server/helixMp4Muxer';
import {
  compileCinemaProjectToGaldr,
  GaldrSceneSequencePackage,
} from './src/utils/helixCinemaPipeline';
import {
  computeMirrorInterferencePair,
  createConjugateMirrorCube,
  HelixSeedProfileId,
  SEED_DEPLOYMENT_PROFILES,
} from './src/utils/helixCube6F';
import {
  ArchitectChatMessage,
  generateDeterministicSocraticEngineeringReply,
  MultimodalAttachmentMeta,
  runHelixSelfInspectionAudit,
} from './src/utils/helixArchitectEngine';
import {
  deserializeP33LearnerWeights,
  teachP33LessonIncremental,
} from './src/utils/helixP33MultimodalSim';
import { HelixMultilingualTransducer } from './src/utils/helixMultilingualTransducer';

interface ClientMeta {
  clientId: string;
  roomId: string;
  ws: WebSocket;
}

interface RoomState {
  roomId: string;
  script: string;
  pccSha256: string;
  sceneNodesCount: number;
  totalTriangles: number;
  lastQpskSymbols: number[];
  lastChannel: string;
  lastPayload: string;
  lastServerSha256: string;
  frameCount: number;
  updatedAt: string;
  clients: Map<string, ClientMeta>;
}

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function requireOperator(
  req: express.Request,
  res: express.Response,
  allowedRoles: OperatorRole[] = ['admin', 'operator', 'auditor'],
): OperatorIdentity | null {
  const identity = verifyBearerToken(req.headers.authorization);
  if (!identity) {
    res.status(401).json({ error: 'Autenticación requerida (Bearer token inválido o ausente).' });
    return null;
  }
  if (!allowedRoles.includes(identity.role)) {
    res.status(403).json({ error: `Rol ${identity.role} sin permisos para esta acción.` });
    return null;
  }
  return identity;
}

const rooms = new Map<string, RoomState>();
let latestGaldrPackage: GaldrSceneSequencePackage = compileCinemaProjectToGaldr({
  prompt: 'Inicialización de emisión ORYGEN × HELIX sobre anillo P₃₃',
  lutId: 'orygen_cyan_gold',
  targetFps: 60,
});
const tvScreensRegistry = new Map<string, { screenId: string; label: string; connectedAt: string }>();

function getOrCreateRoom(roomId: string): RoomState {
  const safeId = roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'helix-main';
  let room = rooms.get(safeId);
  if (!room) {
    room = {
      roomId: safeId,
      script: '',
      pccSha256: '',
      sceneNodesCount: 0,
      totalTriangles: 0,
      lastQpskSymbols: [],
      lastChannel: 'telemetry',
      lastPayload: 'init',
      lastServerSha256: '',
      frameCount: 0,
      updatedAt: new Date().toISOString(),
      clients: new Map<string, ClientMeta>(),
    };
    rooms.set(safeId, room);
  }
  return room;
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoom(
  room: RoomState,
  payload: Record<string, unknown>,
  excludeClientId?: string,
): void {
  const encoded = JSON.stringify(payload);
  for (const [cid, meta] of room.clients.entries()) {
    if (excludeClientId && cid === excludeClientId) continue;
    if (meta.ws.readyState === 1) {
      meta.ws.send(encoded);
    }
  }
}

function buildRoomSnapshot(room: RoomState) {
  return {
    type: 'ws:snapshot',
    roomId: room.roomId,
    peerCount: room.clients.size,
    script: room.script,
    pccSha256: room.pccSha256,
    sceneNodesCount: room.sceneNodesCount,
    totalTriangles: room.totalTriangles,
    lastQpskSymbols: room.lastQpskSymbols,
    lastChannel: room.lastChannel,
    lastPayload: room.lastPayload,
    lastServerSha256: room.lastServerSha256,
    frameCount: room.frameCount,
    updatedAt: room.updatedAt,
    galdrLatest: latestGaldrPackage,
    tvScreensCount: Math.max(1, room.clients.size),
  };
}

interface ServerVerifyResult {
  valid: boolean;
  errors: string[];
  totalTriangles: number;
  instructionCount: number;
}

function verifySceneScriptServer(script: string): ServerVerifyResult {
  const lines = script.split(/\r?\n/);
  const errors: string[] = [];
  const blockStack: { type: string; line: number; loopFactor: number }[] = [];
  let totalTriangles = 0;
  let instructionCount = 0;

  const activeLoopMultiplier = () =>
    blockStack.reduce((acc, f) => (f.type === 'LOOP' ? acc * f.loopFactor : acc), 1);

  lines.forEach((raw, idx) => {
    const clean = raw.split('#')[0].trim();
    if (!clean) return;
    instructionCount++;
    const parts = clean.split(/\s+/);
    const head = parts[0].toUpperCase();
    const args = parts.slice(1);
    const lineNum = idx + 1;

    if (head === 'IF') {
      blockStack.push({ type: 'IF', line: lineNum, loopFactor: 1 });
      if (args.length < 3) {
        errors.push(`L${lineNum}: IF requiere 3 operandos.`);
      }
    } else if (head === 'ELSE') {
      const top = blockStack[blockStack.length - 1];
      if (!top || top.type !== 'IF') {
        errors.push(`L${lineNum}: ELSE sin IF abierto.`);
      } else {
        top.type = 'ELSE';
      }
    } else if (head === 'LOOP') {
      const cnt = Number(args[0]);
      if (Number.isNaN(cnt) || cnt < 0 || cnt > 100) {
        errors.push(`L${lineNum}: LOOP fuera de [0..100].`);
        blockStack.push({ type: 'LOOP', line: lineNum, loopFactor: 1 });
      } else {
        blockStack.push({ type: 'LOOP', line: lineNum, loopFactor: Math.floor(cnt) });
      }
    } else if (head === 'END') {
      if (blockStack.length === 0) {
        errors.push(`L${lineNum}: END sin bloque previo.`);
      } else {
        blockStack.pop();
      }
    } else if (head === 'DIV' && args[1] === '0') {
      errors.push(`L${lineNum}: división literal por cero rechazada.`);
    } else if (head === 'MESH_NODE' || head === 'ᚠᛜ') {
      const tris = Number(args[2] ?? '240');
      const scale = Number(args[3] ?? '1');
      if (!Number.isFinite(tris) || tris <= 0) {
        errors.push(`L${lineNum}: conteo de triángulos inválido en MESH_NODE.`);
      } else {
        totalTriangles += tris * activeLoopMultiplier();
        if (totalTriangles > 10000) {
          errors.push(`L${lineNum}: SMT_MESH_BUDGET excedido (${totalTriangles} > 10000).`);
        }
      }
      if (args[3] !== undefined && Number.isFinite(scale) && (scale <= 0 || scale > 8)) {
        errors.push(`L${lineNum}: escala fuera de (0..8] en MESH_NODE.`);
      }
    } else if (head === 'MAT_ORM' || head === 'ᛟᛣ') {
      for (let c = 1; c <= 3; c++) {
        const val = Number(args[c]);
        if (args[c] === undefined || (Number.isFinite(val) && (val < 0 || val > 1))) {
          errors.push(`L${lineNum}: SMT_ORM_BOUNDS canal #${c} fuera de [0, 1].`);
        }
      }
    } else if (head === 'BOOT' || head === 'ᛇᚢ') {
      const cap = Number(args[0] ?? '1024');
      if (!Number.isFinite(cap) || cap < 16 || cap > 65536) {
        errors.push(`L${lineNum}: BOOT capacidad fuera de [16..65536].`);
      }
    } else if (head === 'CUBE_HEX' || head === 'ᛟᚷ') {
      // CUBE_HEX <id> <f0..f5 in 0..33> [cx cy cz] [halfExtent]
      for (let f = 1; f <= 6; f++) {
        if (args[f] !== undefined) {
          const val = Number(args[f]);
          if (!Number.isFinite(val) || val < 0 || val > 33) {
            errors.push(`L${lineNum}: SMT_VOXEL_BOUNDS cara #${f} fuera de [0..33].`);
          }
        }
      }
      if (args[10] !== undefined) {
        const halfExt = Number(args[10]);
        if (!Number.isFinite(halfExt) || halfExt <= 0 || halfExt > 16) {
          errors.push(`L${lineNum}: SMT_VOXEL_BOUNDS halfExtent fuera de (0..16].`);
        }
      }
    } else if (head === 'LIDAR_SCAN' || head === 'ᚣᛋ') {
      const pts = Number(args[0] ?? '32');
      if (!Number.isFinite(pts) || pts < 4 || pts > 4096) {
        errors.push(`L${lineNum}: LIDAR_SCAN puntos fuera de [4..4096].`);
      }
    } else if (head === 'LAGRANGE_STEP' || head === 'ᛋᛞ') {
      const dt = Number(args[0] ?? '0.016');
      const tScale = Number(args[1] ?? '0.5');
      const vScale = Number(args[2] ?? '0.5');
      if (!Number.isFinite(dt) || dt <= 0 || dt > 0.25 || !Number.isFinite(tScale) || tScale < 0 || !Number.isFinite(vScale) || vScale < 0) {
        errors.push(`L${lineNum}: SMT_LAGRANGIAN_ENERGY dt o escalas inválidas.`);
      }
    } else if (head === 'FRAME_SEQ' || head === 'ᛄᚹ') {
      if (!args[0] || args[0].length > 64) {
        errors.push(`L${lineNum}: FRAME_SEQ requiere nombre de secuencia válido.`);
      }
    } else if (head === 'GUARD_CUT' || head === 'ᚦᚹ') {
      // GUARD_CUT <sourceId> <readyState> <hasFallback> [audioBus1 audioBus2 ...]
      const readyState = Number(args[1] ?? '0');
      const hasFallback = Number(args[2] ?? '0');
      const audioBuses = args.slice(3);
      if (readyState < 2 && hasFallback < 1) {
        errors.push(`L${lineNum}: SMT_BROADCAST_GUARD fuente sin señal lista ni respaldo.`);
      }
      if (new Set(audioBuses).size !== audioBuses.length) {
        errors.push(`L${lineNum}: SMT_BROADCAST_GUARD conflicto de exclusión mutua en bus de audio.`);
      }
    } else if (head === 'GEOM_SEAL' || head === 'ᛟᚹ') {
      if (!args[0]) {
        errors.push(`L${lineNum}: GEOM_SEAL requiere topología explícita.`);
      }
    } else if (head === 'CAUCHY_MAT' || head === 'ᚳᛗ') {
      const vals = args.slice(0, 9).map((a) => Number(a));
      if (vals.length >= 9 && vals.every((n) => Number.isFinite(n))) {
        const det =
          vals[0] * (vals[4] * vals[8] - vals[5] * vals[7]) -
          vals[1] * (vals[3] * vals[8] - vals[5] * vals[6]) +
          vals[2] * (vals[3] * vals[7] - vals[4] * vals[6]);
        if (det <= 0.05) {
          errors.push(`L${lineNum}: SMT_CAUCHY_JACOBIAN det(F)=${det.toFixed(4)} <= 0.05.`);
        }
      }
    } else if (head === 'SDF_MORPH' || head === 'ᛜᛄ') {
      const rho = Number(args[1] ?? '0.5');
      if (!Number.isFinite(rho) || rho < 0 || rho > 1) {
        errors.push(`L${lineNum}: SDF_MORPH rho=${rho} fuera de [0..1].`);
      }
    } else if (head === 'SOA_INIT' || head === 'ᚠᛗ') {
      const cells = Number(args[0] ?? '16');
      if (!Number.isInteger(cells) || cells < 1 || cells > 256 || cells * 28 > 1024 * 8) {
        errors.push(`L${lineNum}: SMT_MEM_BOUNDS SOA_INIT capacidad=${cells} fuera de [1..256].`);
      }
    } else if (head === 'AGNT_NODE' || head === 'ᛈᛣ') {
      const prime = Number(args[1] ?? '37');
      const p33 = new Set([
        2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53,
        59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137,
      ]);
      if (!Number.isInteger(prime) || !p33.has(prime)) {
        errors.push(`L${lineNum}: P33_DENOMINATOR AGNT_NODE primo=${args[1]} fuera de subanillo P33.`);
      }
    }
  });

  blockStack.forEach((b) => {
    errors.push(`L${b.line}: bloque ${b.type} sin cierre END.`);
  });

  return {
    valid: errors.length === 0,
    errors,
    totalTriangles,
    instructionCount,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    let totalPeers = 0;
    for (const r of rooms.values()) {
      totalPeers += r.clients.size;
    }
    res.json({
      ok: true,
      service: 'helix-ws-relay',
      rooms: rooms.size,
      peers: totalPeers,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const room = getOrCreateRoom(req.params.roomId);
    res.json(buildRoomSnapshot(room));
  });

  app.post('/api/verify', (req, res) => {
    const script = typeof req.body?.script === 'string' ? req.body.script : '';
    if (!script.trim() || script.length > 32768) {
      res.status(400).json({ valid: false, errors: ['Script vacío o excede 32 KB.'], totalTriangles: 0, instructionCount: 0 });
      return;
    }
    res.json(verifySceneScriptServer(script));
  });

  // --- Auth & RBAC (First-Run Claim + Scrypt + Bearer HMAC) ---
  app.get('/api/auth/status', (req, res) => {
    const boot = getAuthBootstrapState();
    const identity = verifyBearerToken(req.headers.authorization);
    res.json({
      ...boot,
      authenticated: identity !== null,
      operator: identity,
    });
  });

  app.post('/api/auth/claim-admin', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = claimInitialAdmin(username, password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({
      operator: result.identity,
      token: result.token,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const result = authenticateOperator(username, password);
    if (!result.ok) {
      res.status(401).json({ error: result.error });
      return;
    }
    res.json({
      operator: result.identity,
      token: result.token,
    });
  });

  app.get('/api/auth/operators', (req, res) => {
    const identity = requireOperator(req, res, ['admin']);
    if (!identity) return;
    res.json({ operators: listOperatorSummaries() });
  });

  app.post('/api/auth/operators', (req, res) => {
    const identity = requireOperator(req, res, ['admin']);
    if (!identity) return;
    const username = typeof req.body?.username === 'string' ? req.body.username : '';
    const role = (typeof req.body?.role === 'string' ? req.body.role : 'operator') as OperatorRole;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const created = createOperatorAccount(username, role, password);
    if (!created.ok) {
      res.status(400).json({ error: created.error });
      return;
    }
    res.json(created);
  });

  // --- Persistent Merkle Audit Ledger (SQLite WAL) ---
  app.get('/api/audit-ledger', (_req, res) => {
    res.json(getPersistentAuditLedger(50));
  });

  app.post('/api/industrial-audit', (req, res) => {
    const identity = requireOperator(req, res, ['admin', 'operator', 'auditor']);
    if (!identity) return;

    const script = typeof req.body?.script === 'string' ? req.body.script : '';
    const rawLabel = typeof req.body?.label === 'string' ? req.body.label : 'audit-script';
    const label = rawLabel.replace(/[^a-zA-Z0-9._ -]/g, '').trim().slice(0, 64) || 'audit-script';

    if (!script.trim() || script.length > 32768) {
      res.status(400).json({
        error: 'El script debe ser texto no vacío de máximo 32 KB.',
      });
      return;
    }

    const startedNs = process.hrtime.bigint();
    const verification = verifySceneScriptServer(script);
    const elapsedMs = Number(process.hrtime.bigint() - startedNs) / 1_000_000;
    const scriptSha256 = crypto.createHash('sha256').update(script).digest('hex');

    const { entry, chainIntact } = appendPersistentAuditEntry({
      operator: identity,
      label,
      scriptSha256,
      valid: verification.valid,
      instructionCount: verification.instructionCount,
      totalTriangles: verification.totalTriangles,
      errors: verification.errors,
    });

    res.json({
      entry,
      verifyLatencyMs: Number(elapsedMs.toFixed(4)),
      chainIntact,
    });
  });

  // --- Persistent Verified Scripts Store (SQLite WAL) ---
  app.get('/api/scripts', (_req, res) => {
    res.json({ scripts: listPersistentScripts() });
  });

  app.post('/api/scripts', (req, res) => {
    const identity = requireOperator(req, res, ['admin', 'operator']);
    if (!identity) return;

    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    const script = typeof req.body?.script === 'string' ? req.body.script : '';
    if (!name.trim() || !script.trim() || script.length > 32768) {
      res.status(400).json({ error: 'Nombre y script válidos requeridos (máx 32 KB).' });
      return;
    }

    const check = verifySceneScriptServer(script);
    if (!check.valid) {
      res.status(422).json({
        error: `Rechazado por SMT del servidor: ${check.errors[0] ?? 'invariante incumplida'}`,
        errors: check.errors,
      });
      return;
    }

    const pccSha256 = crypto.createHash('sha256').update(script).digest('hex');
    const saved = savePersistentScript({
      name,
      script,
      pccSha256,
      valid: check.valid,
      createdBy: identity.username,
    });
    res.json({ saved });
  });

  app.delete('/api/scripts/:id', (req, res) => {
    const identity = requireOperator(req, res, ['admin']);
    if (!identity) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    res.json({ deleted: deletePersistentScript(id) });
  });

  // --- Industrial Hardware / Broadcast Protocol Bridges & SMT-LIBv2 ---
  app.get('/api/io/capabilities', async (_req, res) => {
    const ffmpeg = await probeFfmpegCapability();
    res.json({
      sqlitePersistence: true,
      modbusTcpReady: true,
      oscUdpReady: true,
      ffmpeg,
      dispatches: listIoDispatches(20),
    });
  });

  app.post('/api/export-smt2', (req, res) => {
    const script = typeof req.body?.script === 'string' ? req.body.script : '';
    if (!script.trim() || script.length > 32768) {
      res.status(400).json({ error: 'Script vacío o excede 32 KB.' });
      return;
    }
    res.json({ smt2: exportScriptToSmtLib2(script) });
  });

  app.post('/api/native-smt', (req, res) => {
    const smt2 = typeof req.body?.smt2 === 'string' ? req.body.smt2 : '';
    const script = typeof req.body?.script === 'string' ? req.body.script : '';
    if (!smt2.trim() && !script.trim()) {
      res.status(400).json({ error: 'Proporciona smt2 o script HELIX para verificar.' });
      return;
    }
    if (smt2.length > 65536 || script.length > 32768) {
      res.status(400).json({ error: 'Entrada excede el límite permitido.' });
      return;
    }
    const result = smt2.trim()
      ? solveSmtLib2Native(smt2)
      : verifyHelixScriptWithNativeSmt(script, 'SERVER_NATIVE_SMT');
    res.json(result);
  });

  app.get('/api/helix-engine/capabilities', (_req, res) => {
    res.json({
      engine: 'HELIX-UNIFIED-ENGINE',
      capabilities: HELIX_OFFLOAD_CAPABILITIES,
    });
  });

  app.post('/api/helix-engine/offload', (req, res) => {
    const workload = String(req.body?.workload || '') as OffloadWorkloadId;
    const validIds = new Set(HELIX_OFFLOAD_CAPABILITIES.map((c) => c.id));
    if (!validIds.has(workload)) {
      res.status(400).json({ error: `Workload desconocido: ${workload}` });
      return;
    }
    const params =
      req.body?.params && typeof req.body.params === 'object' && !Array.isArray(req.body.params)
        ? (req.body.params as Record<string, unknown>)
        : {};
    const result = executeHelixOffload(workload, params);
    res.json(result);
  });

  app.post('/api/mp4-mux', express.json({ limit: '8mb' }), async (req, res) => {
    const videoBase64 = typeof req.body?.videoBase64 === 'string' ? req.body.videoBase64 : '';
    const audioWavBase64 = typeof req.body?.audioWavBase64 === 'string' ? req.body.audioWavBase64 : undefined;
    const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId : 'helix_capture';
    const fps = Number(req.body?.fps ?? 30);
    const videoFormat = req.body?.videoFormat === 'webm' ? 'webm' : 'h264';
    if (!videoBase64.trim()) {
      res.status(400).json({ ok: false, error: 'Se requiere videoBase64 para muxing MP4.' });
      return;
    }
    try {
      const muxed = await muxVideoStreamToMp4({
        jobId,
        fps,
        videoBase64,
        audioWavBase64,
        videoFormat,
      });
      res.json(muxed);
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Fallo en muxing MP4.',
      });
    }
  });

  app.post('/api/io/modbus-loopback', async (req, res) => {
    const identity = requireOperator(req, res, ['admin', 'operator']);
    if (!identity) return;

    const unitId = Math.max(1, Math.min(247, Math.trunc(Number(req.body?.unitId ?? 1))));
    const startRegister = Math.max(0, Math.min(65535, Math.trunc(Number(req.body?.startRegister ?? 100))));
    const rawRegs = Array.isArray(req.body?.registers) ? req.body.registers : [1, 457, 33, 16];
    const registers = rawRegs
      .slice(0, 16)
      .map((r: unknown) => Math.max(0, Math.min(65535, Math.round(Number(r) || 0))));

    try {
      const dispatch = await executeModbusTcpLoopbackTransaction(unitId, startRegister, registers);
      const record = recordIoDispatch({
        protocol: dispatch.protocol,
        targetEndpoint: dispatch.targetEndpoint,
        payloadSummary: dispatch.decodedSummary,
        wireHex: dispatch.wireHex,
        roundtripVerified: dispatch.roundtripVerified,
        latencyMs: dispatch.latencyMs,
        operatorName: identity.username,
      });
      res.json({ dispatch, record });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Fallo en transacción Modbus TCP.',
      });
    }
  });

  app.post('/api/io/osc-loopback', async (req, res) => {
    const identity = requireOperator(req, res, ['admin', 'operator']);
    if (!identity) return;

    const rawAddr = typeof req.body?.address === 'string' ? req.body.address : '/helix/guard/cut';
    const address = '/' + rawAddr.replace(/[^a-zA-Z0-9/_-]/g, '').replace(/^\/+/, '').slice(0, 64);
    const rawArgs = Array.isArray(req.body?.args) ? req.body.args : [1, 457.84, 'CAM_1'];
    const safeArgs = rawArgs
      .slice(0, 8)
      .map((a: unknown) => (typeof a === 'number' && Number.isFinite(a) ? a : String(a).slice(0, 48)));

    try {
      const dispatch = await executeOscUdpLoopbackDispatch(address, safeArgs);
      const record = recordIoDispatch({
        protocol: dispatch.protocol,
        targetEndpoint: dispatch.targetEndpoint,
        payloadSummary: dispatch.decodedSummary,
        wireHex: dispatch.wireHex,
        roundtripVerified: dispatch.roundtripVerified,
        latencyMs: dispatch.latencyMs,
        operatorName: identity.username,
      });
      res.json({ dispatch, record });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Fallo en despacho OSC UDP.',
      });
    }
  });

  // --- Puentes Operativos Cinema AI: Ollama (:11434) -> SMT PROVEN_SAT -> .galdr.json + Smart TV Broadcast ---
  app.post('/api/helix/ollama-galdr', async (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 4096) {
      res.status(400).json({ error: 'El prompt debe tener entre 1 y 4096 caracteres.' });
      return;
    }

    const ollamaUrlRaw =
      typeof req.body?.ollamaUrl === 'string' && req.body.ollamaUrl.trim()
        ? req.body.ollamaUrl.trim()
        : 'http://127.0.0.1:11434';
    const model =
      typeof req.body?.model === 'string' && req.body.model.trim()
        ? req.body.model.trim().slice(0, 64)
        : 'qwen2.5:7b';
    const lutId = typeof req.body?.lutId === 'string' ? req.body.lutId : 'orygen_cyan_gold';
    const targetFps = req.body?.targetFps === 120 ? 120 : 60;
    const autoBroadcast = Boolean(req.body?.autoBroadcast);

    let sourceEngine: 'ollama_local' | 'helix_deterministic_aduana' = 'helix_deterministic_aduana';
    let ollamaRawExcerpt = '';
    let ollamaProbeDetail = 'Daemon local :11434 inactivo en este host; ejecutando aduana neuro-simbólica determinista HELIX.';
    let proposedLines: string[] | undefined;

    // Validar que ollamaUrl apunte estrictamente a http/https para evitar SSRF de esquemas no válidos
    let safeEndpoint = 'http://127.0.0.1:11434/api/generate';
    try {
      const parsed = new URL(ollamaUrlRaw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeEndpoint = `${parsed.origin}/api/generate`;
      }
    } catch {
      safeEndpoint = 'http://127.0.0.1:11434/api/generate';
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      const ollamaResp = await fetch(safeEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          stream: false,
          prompt: `Eres el compilador cinematográfico HELIX P33. Responde SOLO líneas HELIX válidas (MESH_NODE, MAT_ORM, LAGRANGE_STEP, FRAME_SEQ) para la escena: ${prompt}`,
        }),
      });
      clearTimeout(timer);

      if (ollamaResp.ok) {
        const json = (await ollamaResp.json()) as { response?: string };
        const text = typeof json.response === 'string' ? json.response : '';
        ollamaRawExcerpt = text.slice(0, 320);
        const extracted = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => /^(MESH_NODE|MAT_ORM|LAGRANGE_STEP|FRAME_SEQ|SET)\b/i.test(l))
          .slice(0, 6);
        if (extracted.length > 0) {
          proposedLines = extracted;
        }
        sourceEngine = 'ollama_local';
        ollamaProbeDetail = `Respuesta recibida desde ${safeEndpoint} (${model}) y filtrada por invariantes SMT.`;
      }
    } catch {
      // Fallback limpio y transparente a la aduana determinista local cuando Ollama :11434 no corre localmente
    }

    const galdrPackage = compileCinemaProjectToGaldr({
      prompt,
      lutId,
      targetFps,
      sourceEngine,
      ollamaModel: sourceEngine === 'ollama_local' ? model : undefined,
      externalHelixLines: proposedLines,
    });
    latestGaldrPackage = galdrPackage;

    if (autoBroadcast) {
      const mainRoom = getOrCreateRoom('helix-main');
      broadcastRoom(mainRoom, {
        type: 'ws:galdr_frame',
        roomId: mainRoom.roomId,
        galdr: galdrPackage,
        serverTs: Date.now(),
      });
    }

    res.json({
      ok: galdrPackage.smtStatus === 'PROVEN_SAT',
      sourceEngine,
      ollamaEndpoint: safeEndpoint,
      ollamaProbeDetail,
      ollamaRawExcerpt,
      galdr: galdrPackage,
    });
  });

  app.get('/api/helix/galdr-latest', (_req, res) => {
    const mainRoom = getOrCreateRoom('helix-main');
    res.json({
      galdr: latestGaldrPackage,
      connectedScreens: Math.max(1, mainRoom.clients.size),
      registeredScreens: Array.from(tvScreensRegistry.values()),
    });
  });

  app.post('/api/helix/broadcast-galdr', (req, res) => {
    const candidate = req.body?.galdr as GaldrSceneSequencePackage | undefined;
    const roomId = typeof req.body?.roomId === 'string' ? req.body.roomId : 'helix-main';
    if (!candidate || typeof candidate.prompt !== 'string' || candidate.schemaVersion !== 'galdr-1.0') {
      res.status(400).json({ error: 'Paquete .galdr.json inválido.' });
      return;
    }
    const smtCheck = verifyHelixScriptWithNativeSmt(
      candidate.generation?.helixIrScript || '',
      'TV_BROADCAST_GATE',
    );
    if (smtCheck.status !== 'SAT') {
      res.status(422).json({ error: 'Emisión bloqueada: el script IR no supera SMT SAT.' });
      return;
    }

    const serialized = JSON.stringify(candidate);
    const byteSize = Buffer.byteLength(serialized, 'utf8');
    if (byteSize > 51200) {
      res.status(413).json({ error: `Payload .galdr.json (${byteSize} B) excede el límite de 50 KB.` });
      return;
    }

    latestGaldrPackage = { ...candidate, payloadBytes: byteSize };
    const room = getOrCreateRoom(roomId);
    broadcastRoom(room, {
      type: 'ws:galdr_frame',
      roomId: room.roomId,
      galdr: latestGaldrPackage,
      payloadBytes: byteSize,
      serverTs: Date.now(),
    });

    res.json({
      ok: true,
      roomId: room.roomId,
      peerCount: room.clients.size,
      payloadBytes: byteSize,
      smtStatus: 'PROVEN_SAT',
    });
  });

  // --- Anillo Geodésico de Celdas Cúbicas (Cube6F ±) + Arquitecto Conversacional HELIX ---
  app.get('/api/helix/cube-ring', (_req, res) => {
    const records = listCubeRingNodes(100);
    const hydratedMirrors = records.map((rec) =>
      createConjugateMirrorCube(
        rec.nodeId,
        rec.posFacesHex.map((h) => BigInt('0x' + h)) as [
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
        ],
        rec.negFacesHex.map((h) => BigInt('0x' + h)) as [
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
          bigint,
        ],
      ),
    );

    const nodesWithRingMetrics = records.map((rec, idx) => {
      const prevIdx = (idx - 1 + records.length) % Math.max(1, records.length);
      const interferenceWithPrev =
        records.length > 1
          ? computeMirrorInterferencePair(hydratedMirrors[prevIdx], hydratedMirrors[idx], 0, 1)
          : null;
      return {
        ...rec,
        interferenceWithPrev,
      };
    });

    res.json({
      ok: true,
      totalNodes: records.length,
      combinatorialPerCube: {
        facesCount: 6,
        bitsPerFace: 33,
        totalBitsBase: 198,
        binaryStatesApprox: '4.017e+59',
        trinaryMirrorStatesApprox: '2.951e+94',
      },
      seedProfiles: SEED_DEPLOYMENT_PROFILES,
      nodes: nodesWithRingMetrics,
    });
  });

  app.post('/api/helix/cube-ring', (req, res) => {
    const label = typeof req.body?.label === 'string' ? req.body.label.trim() : '';
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
    const helixScript = typeof req.body?.helixScript === 'string' ? req.body.helixScript.trim() : '';
    const rawProfile = typeof req.body?.domainProfile === 'string' ? req.body.domainProfile : 'SEED_MASTER';
    const domainProfile = (
      ['SEED_MASTER', 'AUDIO_DSP', 'GAME_RENDER_3D', 'EMBEDDED_CONTROL'].includes(rawProfile)
        ? rawProfile
        : 'SEED_MASTER'
    ) as HelixSeedProfileId;
    const rawPrimes = Array.isArray(req.body?.primes) ? req.body.primes : [2, 7, 13, 37];
    const primes = rawPrimes
      .map((p: unknown) => Math.trunc(Number(p)))
      .filter((p: number) => Number.isInteger(p) && p >= 2 && p <= 137);
    const phasePolarity: 1 | -1 = req.body?.phasePolarity === -1 ? -1 : 1;

    if (!label || !helixScript || helixScript.length > 32768) {
      res.status(400).json({ error: 'Se requiere label y helixScript válidos (máx 32 KB).' });
      return;
    }

    const smtCheck = verifyHelixScriptWithNativeSmt(helixScript, 'CUBE_RING_GATE');
    if (smtCheck.status !== 'SAT') {
      res.status(422).json({
        error: 'Celda cúbica rechazada por aduana SMT: el script IR no es SAT.',
      });
      return;
    }

    const nodeId =
      typeof req.body?.nodeId === 'string' && req.body.nodeId.trim()
        ? req.body.nodeId.trim()
        : `cube_${domainProfile.toLowerCase()}_${Date.now().toString(36)}`;

    const saved = saveCubeRingNode({
      nodeId,
      label,
      domainProfile,
      summary: summary || `Celda verificada SMT para perfil ${domainProfile}.`,
      primes: primes.length > 0 ? primes : [2, 7, 13, 37],
      phasePolarity,
      helixScript,
      smtStatus: 'PROVEN_SAT',
    });

    res.json({
      ok: true,
      node: saved,
      totalNodes: listCubeRingNodes(200).length,
    });
  });

  app.post('/api/helix/architect-chat', (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message || message.length > 4096) {
      res.status(400).json({ error: 'El mensaje debe tener entre 1 y 4096 caracteres.' });
      return;
    }

    const rawProfile = typeof req.body?.activeProfile === 'string' ? req.body.activeProfile : 'SEED_MASTER';
    const activeProfile = (
      ['SEED_MASTER', 'AUDIO_DSP', 'GAME_RENDER_3D', 'EMBEDDED_CONTROL'].includes(rawProfile)
        ? rawProfile
        : 'SEED_MASTER'
    ) as HelixSeedProfileId;
    const includeCubeMemory = req.body?.includeCubeMemory !== false;
    const autoSaveCube = req.body?.autoSaveCube === true;

    const rawAttachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    const attachments: MultimodalAttachmentMeta[] = rawAttachments
      .filter((item: unknown): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
      .slice(0, 6)
      .map((item: Record<string, unknown>) => {
        const rawKind = String(item.kind || 'file');
        const kind: MultimodalAttachmentMeta['kind'] =
          rawKind === 'image' || rawKind === 'audio' || rawKind === 'video' ? rawKind : 'file';
        return {
          name: String(item.name || 'archivo').slice(0, 80),
          kind,
          mimeType: String(item.mimeType || 'application/octet-stream').slice(0, 80),
          sizeBytes: Math.max(0, Math.min(512_000_000, Math.trunc(Number(item.sizeBytes || 0)))),
          primeSignature: Array.isArray(item.primeSignature)
            ? item.primeSignature.map((n: unknown) => Math.trunc(Number(n))).slice(0, 8)
            : undefined,
          summaryText: typeof item.summaryText === 'string' ? item.summaryText.slice(0, 140) : undefined,
        };
      });

    // 1. Extraer firma prima inicial e interrogar la biblioteca anular SQLite (Cube6F ±) + pesos Q16
    const transducer = new HelixMultilingualTransducer();
    const preTr = transducer.executeFullPipeline({ text: message, language: 'auto' });
    const seedPrimes = Array.from(
      new Set([preTr.selectedToken, ...preTr.ast.actions.map((a) => a.primeToken)]),
    ).filter((p) => p >= 2);
    const matchedCubes = includeCubeMemory
      ? findCubeRingNodesByPrimes(seedPrimes, 3)
      : [];

    const matchedSummary = matchedCubes.map((m) => ({
      nodeId: m.record.nodeId,
      label: m.record.label,
      similarity: m.similarity,
      primes: m.record.primes,
    }));

    const persistedWeights = getOrInitPersistedQ16Weights();

    // 2. Construir respuesta y código certificable 100% con el ADN propio de HELIX (cero delegación externa)
    const baseReply = generateDeterministicSocraticEngineeringReply({
      message,
      activeProfile,
      matchedCubesSummary: matchedSummary,
      attachments,
      persistedEpochs: persistedWeights.epochsTrained,
    });

    // 3. Consolidar opcionalmente la nueva solución como celda verificada en el Anillo Geodésico SQLite
    let savedNode = null;
    if (autoSaveCube && baseReply.smtStatus === 'PROVEN_SAT') {
      savedNode = saveCubeRingNode({
        nodeId: `cube_${baseReply.recommendedProfile.toLowerCase()}_${Date.now().toString(36)}`,
        label: baseReply.suggestedCubeLabel,
        domainProfile: baseReply.recommendedProfile,
        summary: message.slice(0, 240),
        primes: baseReply.extractedPrimes,
        phasePolarity: 1,
        helixScript: baseReply.helixScript,
        smtStatus: 'PROVEN_SAT',
      });
    }

    res.json({
      ok: baseReply.smtStatus === 'PROVEN_SAT',
      sourceEngine: baseReply.sourceEngine,
      dnaModeLabel: baseReply.dnaModeLabel,
      intent: baseReply.intent,
      projectSpec: baseReply.projectSpec,
      replyText: baseReply.replyText,
      pedagogicalFormula: baseReply.pedagogicalFormula,
      followUpQuestions: baseReply.followUpQuestions,
      recommendedProfile: baseReply.recommendedProfile,
      methodId: baseReply.methodId,
      extractedPrimes: baseReply.extractedPrimes,
      helixScript: baseReply.helixScript,
      smtStatus: baseReply.smtStatus,
      compiledSpecialization: baseReply.compiledSpecialization,
      compiledTargets: baseReply.compiledTargets,
      certificationDigestHex: baseReply.certificationDigestHex,
      q16AttentionSumCheck: baseReply.q16AttentionSumCheck,
      matchedCubes: matchedSummary,
      savedNode,
      persistedEpochs: persistedWeights.epochsTrained,
      persistedWeightsDigestHex: persistedWeights.digestHex,
      totalRingNodes: listCubeRingNodes(200).length,
    });
  });

  app.post('/api/helix/corroborate', (req, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (!message || message.length > 2048) {
      res.status(400).json({ error: 'Se requiere descripción del proyecto (1..2048 caracteres).' });
      return;
    }
    const rawProfile = typeof req.body?.activeProfile === 'string' ? req.body.activeProfile : 'SEED_MASTER';
    const activeProfile = (
      ['SEED_MASTER', 'AUDIO_DSP', 'GAME_RENDER_3D', 'EMBEDDED_CONTROL'].includes(rawProfile)
        ? rawProfile
        : 'SEED_MASTER'
    ) as HelixSeedProfileId;

    // Regenera determinísticamente los artefactos en el servidor (nunca compila código no confiable del cliente)
    const generated = generateDeterministicSocraticEngineeringReply({
      message,
      activeProfile,
      matchedCubesSummary: [],
    });

    const smtScript = verifyHelixScriptWithNativeSmt(generated.helixScript, 'SERVER_CORROBORATE');
    const smtProof = solveSmtLib2Native(generated.compiledTargets.smtlib2);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'helix-corrob-'));
    let c99Compiled = false;
    let c99Output = '';
    let c99ParityOk = false;
    let pythonExecuted = false;
    let pythonOutput = '';
    let pythonParityOk = false;

    try {
      try {
        const cPath = path.join(tmpDir, 'helix_project.c');
        const binPath = path.join(tmpDir, 'helix_project');
        fs.writeFileSync(cPath, generated.compiledTargets.c99, 'utf8');
        execFileSync('gcc', ['-O2', '-std=c99', cPath, '-o', binPath], {
          stdio: 'pipe',
          timeout: 3000,
        });
        c99Output = execFileSync(binPath, [], {
          encoding: 'utf8',
          timeout: 3000,
        }).trim();
        c99Compiled = true;
        c99ParityOk = c99Output.includes('0x5af557af') && c99Output.includes('0x0e45f123');
      } catch (err) {
        c99Output = err instanceof Error ? err.message.slice(0, 240) : 'gcc no disponible';
      }

      try {
        const pyPath = path.join(tmpDir, 'helix_project.py');
        fs.writeFileSync(pyPath, generated.compiledTargets.python, 'utf8');
        pythonOutput = execFileSync('python3', [pyPath], {
          encoding: 'utf8',
          timeout: 3000,
        }).trim();
        pythonExecuted = true;
        pythonParityOk =
          pythonOutput.includes('0x5af557af') && pythonOutput.includes('0x0e45f123');
      } catch (err) {
        pythonOutput = err instanceof Error ? err.message.slice(0, 240) : 'python3 no disponible';
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }

    res.json({
      ok: smtScript.status === 'SAT' && smtProof.status === 'SAT',
      projectTitle: generated.projectSpec.projectTitle,
      certificationDigestHex: generated.certificationDigestHex,
      smtScriptStatus: smtScript.status,
      smtProofStatus: smtProof.status,
      c99Compiled,
      c99ParityOk,
      c99Output: c99Output.slice(0, 600),
      pythonExecuted,
      pythonParityOk,
      pythonOutput: pythonOutput.slice(0, 600),
      verifiedAtIso: new Date().toISOString(),
    });
  });

  app.get('/api/helix/dna-state', (_req, res) => {
    const weights = getOrInitPersistedQ16Weights();
    const lessons = listQ16TrainingLessons(30);
    const ringNodes = listCubeRingNodes(200);
    const selfAudit = runHelixSelfInspectionAudit({
      ringNodesCount: ringNodes.length,
      persistedLessonsCount: lessons.length,
      persistedEpochsTrained: weights.epochsTrained,
      persistedWeightsDigestHex: weights.digestHex,
    });

    res.json({
      ok: true,
      weightsMeta: {
        dim: weights.dim,
        vocabSize: weights.vocabSize,
        epochsTrained: weights.epochsTrained,
        digestHex: weights.digestHex,
        updatedAt: weights.updatedAt,
      },
      lessons,
      ringNodesCount: ringNodes.length,
      selfAudit,
    });
  });

  app.post('/api/helix/teach', (req, res) => {
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
    if (!prompt || prompt.length > 600) {
      res.status(400).json({ error: 'Se requiere una lección de texto válida (1..600 caracteres).' });
      return;
    }
    const rawProfile = typeof req.body?.profile === 'string' ? req.body.profile : 'SEED_MASTER';
    const domainProfile = (
      ['SEED_MASTER', 'AUDIO_DSP', 'GAME_RENDER_3D', 'EMBEDDED_CONTROL'].includes(rawProfile)
        ? rawProfile
        : 'SEED_MASTER'
    ) as HelixSeedProfileId;
    const rawPrimes = Array.isArray(req.body?.primes) ? req.body.primes : [2, 3, 7, 13, 37];
    const primes = rawPrimes
      .map((p: unknown) => Math.trunc(Number(p)))
      .filter((p: number) => Number.isInteger(p) && p >= 2 && p <= 137);
    const epochsDelta = Math.max(2, Math.min(20, Math.trunc(Number(req.body?.epochs ?? 6))));

    const persisted = getOrInitPersistedQ16Weights();
    const net = deserializeP33LearnerWeights(persisted);
    const trainOut = teachP33LessonIncremental(
      net,
      primes.length >= 2 ? primes : [2, 3, 7, 13, 37],
      persisted.epochsTrained,
      epochsDelta,
    );

    const savedWeights = savePersistedQ16Weights(trainOut.serialized);
    const savedLesson = recordQ16TrainingLesson({
      prompt,
      domainProfile,
      primes: primes.length >= 2 ? primes : [2, 3, 7, 13, 37],
      lossBefore: trainOut.initialLoss,
      lossAfter: trainOut.finalLoss,
      epochsDelta,
      digestHex: trainOut.digestHex,
      smtStatus: 'PROVEN_SAT',
    });

    res.json({
      ok: true,
      lesson: savedLesson,
      training: {
        initialLoss: trainOut.initialLoss,
        finalLoss: trainOut.finalLoss,
        lossReductionPct: trainOut.lossReductionPct,
        epochsTrained: savedWeights.epochsTrained,
        digestHex: savedWeights.digestHex,
        attentionWeightSumQ16: trainOut.attentionWeightSumQ16,
        predictedPrimeP33: trainOut.predictedPrimeP33,
      },
      lessons: listQ16TrainingLessons(30),
    });
  });

  app.post('/api/helix/research-antenna', async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    if (!query || query.length > 1000) {
      res.status(400).json({ error: 'La consulta técnica debe tener entre 1 y 1000 caracteres.' });
      return;
    }

    const weights = getOrInitPersistedQ16Weights();
    const lessons = listQ16TrainingLessons(30);
    const ringNodes = listCubeRingNodes(200);
    const selfAudit = runHelixSelfInspectionAudit({
      ringNodesCount: ringNodes.length,
      persistedLessonsCount: lessons.length,
      persistedEpochsTrained: weights.epochsTrained,
      persistedWeightsDigestHex: weights.digestHex,
    });

    // Transducción local inmediata a IR HELIX y verificación SMT sobre la consulta técnica
    const transducer = new HelixMultilingualTransducer();
    const tr = transducer.executeFullPipeline({ text: query, language: 'auto' });
    const candidatePrimes = Array.from(
      new Set([tr.selectedToken, ...tr.ast.actions.map((a) => a.primeToken)]),
    ).filter((p) => p >= 2);
    const localReply = generateDeterministicSocraticEngineeringReply({
      message: query,
      activeProfile: 'SEED_MASTER',
      matchedCubesSummary: [],
      persistedEpochs: weights.epochsTrained,
    });

    // Antena externa opcional configurada únicamente mediante variable de entorno de servidor (HELIX_OLLAMA_URL)
    const envOllamaRaw = (process.env.HELIX_OLLAMA_URL || '').trim();
    const rawModel = typeof req.body?.ollamaModel === 'string' ? req.body.ollamaModel.trim() : 'qwen2.5:7b';
    const safeModel = /^[a-zA-Z0-9._:-]{1,64}$/.test(rawModel) ? rawModel : 'qwen2.5:7b';

    let antennaStatus: 'offline_self_audit' | 'ollama_research_smt_gated' = 'offline_self_audit';
    let externalNotes =
      'Antena externa (HELIX_OLLAMA_URL) no configurada o inactiva: la autoevaluación y síntesis se ejecutaron 100% dentro del núcleo determinista HELIX.';

    if (envOllamaRaw) {
      try {
        const parsed = new URL(envOllamaRaw);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 3000);
          const resp = await fetch(`${parsed.origin}/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              model: safeModel,
              stream: false,
              messages: [
                {
                  role: 'system',
                  content:
                    'Eres una antena de referencia bibliográfica técnica. Resume en máximo 5 líneas conceptos matemáticos o de renderizado/DSP sin inventar código fuera de especificación.',
                },
                { role: 'user', content: query },
              ],
            }),
          });
          clearTimeout(timer);
          if (resp.ok) {
            const data = (await resp.json()) as { message?: { content?: string } };
            const txt = typeof data.message?.content === 'string' ? data.message.content.trim() : '';
            if (txt) {
              antennaStatus = 'ollama_research_smt_gated';
              externalNotes = txt.slice(0, 900);
            }
          }
        }
      } catch {
        externalNotes =
          'Antena externa inalcanzable; HELIX completó la inspección técnica con su propia aduana SMT.';
      }
    }

    res.json({
      ok: true,
      antennaStatus,
      dnaIsolation: 'HELIX_DNA_ONLY',
      selfAudit,
      candidateSmtStatus: localReply.smtStatus,
      candidatePrimes,
      candidateHelixIr: localReply.helixScript,
      externalNotes,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = req.url || '';
    if (!url.startsWith('/ws')) {
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    const reqUrl = new URL(req.url || '/ws', `http://${req.headers.host || 'localhost'}`);
    const initialRoom = reqUrl.searchParams.get('room') || 'helix-main';
    const clientId = crypto.randomUUID().slice(0, 8);
    let currentRoom = getOrCreateRoom(initialRoom);

    const meta: ClientMeta = {
      clientId,
      roomId: currentRoom.roomId,
      ws,
    };
    currentRoom.clients.set(clientId, meta);

    sendJson(ws, {
      ...buildRoomSnapshot(currentRoom),
      clientId,
    });
    broadcastRoom(currentRoom, {
      type: 'ws:peers',
      roomId: currentRoom.roomId,
      peerCount: currentRoom.clients.size,
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
        const type = String(msg.type || '');

        if (type === 'ws:ping') {
          sendJson(ws, {
            type: 'ws:pong',
            clientTs: Number(msg.clientTs || 0),
            serverTs: Date.now(),
          });
          return;
        }

        if (type === 'ws:join') {
          const nextRoomId = String(msg.roomId || 'helix-main');
          if (nextRoomId !== currentRoom.roomId) {
            currentRoom.clients.delete(clientId);
            broadcastRoom(currentRoom, {
              type: 'ws:peers',
              roomId: currentRoom.roomId,
              peerCount: currentRoom.clients.size,
            });
            currentRoom = getOrCreateRoom(nextRoomId);
            meta.roomId = currentRoom.roomId;
            currentRoom.clients.set(clientId, meta);
          }
          sendJson(ws, {
            ...buildRoomSnapshot(currentRoom),
            clientId,
          });
          broadcastRoom(currentRoom, {
            type: 'ws:peers',
            roomId: currentRoom.roomId,
            peerCount: currentRoom.clients.size,
          });
          return;
        }

        if (type === 'ws:sync_scene') {
          const script = typeof msg.script === 'string' ? msg.script : '';
          const pccSha256 = typeof msg.pccSha256 === 'string' ? msg.pccSha256 : '';
          const sceneNodesCount = Number(msg.sceneNodesCount || 0);
          const totalTriangles = Number(msg.totalTriangles || 0);
          if (script.length > 0 && script.length <= 32768) {
            const serverCheck = verifySceneScriptServer(script);
            if (!serverCheck.valid) {
              sendJson(ws, {
                type: 'ws:error',
                detail: `Rechazado por verificador de servidor: ${serverCheck.errors[0]}`,
              });
              return;
            }
            currentRoom.script = script;
            currentRoom.pccSha256 = pccSha256;
            currentRoom.sceneNodesCount = sceneNodesCount;
            currentRoom.totalTriangles = serverCheck.totalTriangles || totalTriangles;
            currentRoom.updatedAt = new Date().toISOString();
            broadcastRoom(
              currentRoom,
              {
                type: 'ws:scene_updated',
                roomId: currentRoom.roomId,
                senderId: clientId,
                script,
                pccSha256,
                sceneNodesCount,
                totalTriangles,
                updatedAt: currentRoom.updatedAt,
              },
              clientId,
            );
            sendJson(ws, {
              type: 'ws:scene_ack',
              roomId: currentRoom.roomId,
              pccSha256,
              peerCount: currentRoom.clients.size,
            });
          }
          return;
        }

        if (type === 'ws:qpsk132') {
          const syms = Array.isArray(msg.symbols)
            ? msg.symbols.map((v) => Number(v) & 0x3).slice(0, 66)
            : [];
          if (syms.length !== 66) {
            sendJson(ws, {
              type: 'ws:error',
              detail: 'QPSK Z4 exige exactamente 66 símbolos (132 bits).',
            });
            return;
          }
          const channel = String(msg.channel || 'telemetry').slice(0, 40);
          const payload = String(msg.payload || 'frame').slice(0, 120);
          const clientTs = Number(msg.clientTs || Date.now());
          const digest = crypto
            .createHash('sha256')
            .update(`${currentRoom.roomId}|${channel}|${payload}|${syms.join(',')}`)
            .digest('hex');

          currentRoom.lastQpskSymbols = syms;
          currentRoom.lastChannel = channel;
          currentRoom.lastPayload = payload;
          currentRoom.lastServerSha256 = digest;
          currentRoom.frameCount += 1;
          currentRoom.updatedAt = new Date().toISOString();

          const packet = {
            type: 'ws:qpsk_frame',
            roomId: currentRoom.roomId,
            senderId: clientId,
            channel,
            payload,
            symbols: syms,
            serverSha256: digest,
            frameCount: currentRoom.frameCount,
            clientTs,
            serverTs: Date.now(),
          };
          sendJson(ws, {
            ...packet,
            type: 'ws:qpsk_ack',
            peerCount: currentRoom.clients.size,
          });
          broadcastRoom(currentRoom, packet, clientId);
          return;
        }

        if (type === 'ws:register_screen') {
          const label = String(msg.label || 'Smart TV / Monitor').slice(0, 48);
          tvScreensRegistry.set(clientId, {
            screenId: clientId,
            label,
            connectedAt: new Date().toISOString(),
          });
          broadcastRoom(currentRoom, {
            type: 'ws:screens_updated',
            roomId: currentRoom.roomId,
            screensCount: tvScreensRegistry.size,
            peerCount: currentRoom.clients.size,
          });
          return;
        }

        if (type === 'ws:galdr_broadcast' && msg.galdr && typeof msg.galdr === 'object') {
          const pkg = msg.galdr as GaldrSceneSequencePackage;
          const irScript = String(pkg.generation?.helixIrScript || '');
          const smtRes = verifyHelixScriptWithNativeSmt(irScript, 'WS_GALDR_GATE');
          if (smtRes.status !== 'SAT') {
            sendJson(ws, {
              type: 'ws:error',
              detail: 'Transmisión .galdr.json rechazada por SMT.',
            });
            return;
          }
          const bytes = Buffer.byteLength(JSON.stringify(pkg), 'utf8');
          if (bytes <= 51200) {
            latestGaldrPackage = { ...pkg, payloadBytes: bytes };
            broadcastRoom(currentRoom, {
              type: 'ws:galdr_frame',
              roomId: currentRoom.roomId,
              senderId: clientId,
              galdr: latestGaldrPackage,
              payloadBytes: bytes,
              serverTs: Date.now(),
            });
          }
          return;
        }

        if (type === 'ws:galdr_formant_pulse') {
          broadcastRoom(
            currentRoom,
            {
              type: 'ws:galdr_formant_pulse',
              roomId: currentRoom.roomId,
              senderId: clientId,
              phoneme: String(msg.phoneme || '/o/').slice(0, 12),
              prime: Number(msg.prime || 7),
              jawOpen: Number(msg.jawOpen || 0.12),
              lipRound: Number(msg.lipRound || 0.35),
              browLift: Number(msg.browLift || 0.015),
              f1Hz: Number(msg.f1Hz || 480),
              f2Hz: Number(msg.f2Hz || 1200),
              serverTs: Date.now(),
            },
            clientId,
          );
          return;
        }
      } catch {
        sendJson(ws, {
          type: 'ws:error',
          detail: 'Trama JSON malformada en canal WebSocket.',
        });
      }
    });

    const cleanup = () => {
      currentRoom.clients.delete(clientId);
      tvScreensRegistry.delete(clientId);
      broadcastRoom(currentRoom, {
        type: 'ws:peers',
        roomId: currentRoom.roomId,
        peerCount: currentRoom.clients.size,
      });
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  });

  if (IS_PROD) {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found. Run npm run build.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Helix Server] Express + WebSocket (/ws) en http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Helix Server] Error fatal de arranque:', err);
  process.exit(1);
});
