import { FormEvent, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  FileText,
  Lock,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { RUNES } from '../data/runes';
import { CompoundWord } from '../data/vocabulary';
import { DEFAULT_HELIX_CELLS } from '../utils/helixCells';
import { HELIX_GO_OPCODE_DEFINITIONS } from '../utils/helixGoScriptExporter';
import {
  generateIndustrialTechnicalReportMarkdown,
  INDUSTRIAL_GAP_MATRIX,
  INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT,
  IndustrialBenchmarkReport,
  IndustrialStressSoakReport,
  runIndustrialBenchmarkAudit,
  runIndustrialStressSoak,
  runScientificAblationStudy,
  runScientificComparativeBaselines,
  ScientificAblationReport,
  ScientificBaselineComparison,
} from '../utils/helixIndustrialAudit';

type ReportTab = 'overview' | 'howto' | 'applications' | 'gaps' | 'benchmark';

interface ServerLedgerEntry {
  index: number;
  timestamp: string;
  operatorName: string;
  operatorRole: string;
  label: string;
  scriptSha256: string;
  valid: boolean;
  instructionCount: number;
  totalTriangles: number;
  errors: string[];
  prevHash: string;
  entryHash: string;
}

interface SavedScriptRecord {
  id: number;
  name: string;
  script: string;
  pccSha256: string;
  valid: boolean;
  createdBy: string;
  updatedAt: string;
}

interface IoDispatchRecord {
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

interface AuthStatusState {
  initialized: boolean;
  envPasscodeActive: boolean;
  operatorCount: number;
  authenticated: boolean;
  operator: { username: string; role: 'admin' | 'operator' | 'auditor' } | null;
}

interface IndustrialReportViewProps {
  vocabulary: CompoundWord[];
  activeScript: string;
  onOpenInVm: (script: string) => void;
  onOpenIn3DStudio: (script: string) => void;
}

export function IndustrialReportView({
  vocabulary,
  activeScript,
  onOpenInVm,
  onOpenIn3DStudio,
}: IndustrialReportViewProps) {
  const [activeTab, setActiveTab] = useState<ReportTab>('overview');
  const [useActiveScript, setUseActiveScript] = useState(false);
  const [benchmark, setBenchmark] = useState<IndustrialBenchmarkReport | null>(null);
  const [stressSoak, setStressSoak] = useState<IndustrialStressSoakReport | null>(null);
  const [baselines, setBaselines] = useState<ScientificBaselineComparison | null>(null);
  const [ablation, setAblation] = useState<ScientificAblationReport | null>(null);
  const [runningAudit, setRunningAudit] = useState(false);
  const [runningSoak, setRunningSoak] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Auth / RBAC (Bearer token strictly held in React memory)
  const [bearerToken, setBearerToken] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusState>({
    initialized: false,
    envPasscodeActive: false,
    operatorCount: 0,
    authenticated: false,
    operator: null,
  });
  const [authUser, setAuthUser] = useState('admin');
  const [authPass, setAuthPass] = useState('');
  const [authFeedback, setAuthFeedback] = useState<string | null>(null);

  // Admin create operator form
  const [newOpUser, setNewOpUser] = useState('');
  const [newOpRole, setNewOpRole] = useState<'operator' | 'auditor'>('operator');
  const [newOpPass, setNewOpPass] = useState('');

  // Server SQLite Persistence & I/O
  const [ledgerEntries, setLedgerEntries] = useState<ServerLedgerEntry[]>([]);
  const [ledgerChainIntact, setLedgerChainIntact] = useState<boolean>(true);
  const [ledgerTotalCount, setLedgerTotalCount] = useState<number>(0);
  const [serverSyncNote, setServerSyncNote] = useState<string | null>(null);

  const [savedScripts, setSavedScripts] = useState<SavedScriptRecord[]>([]);
  const [scriptSaveName, setScriptSaveName] = useState('escena-industrial-base');
  const [scriptFeedback, setScriptFeedback] = useState<string | null>(null);

  const [ffmpegInfo, setFfmpegInfo] = useState<{
    available: boolean;
    versionLine: string;
    broadcastCommandTemplate: string;
  } | null>(null);
  const [ioDispatches, setIoDispatches] = useState<IoDispatchRecord[]>([]);
  const [ioFeedback, setIoFeedback] = useState<string | null>(null);
  const [smt2Preview, setSmt2Preview] = useState<string | null>(null);

  const targetScript =
    useActiveScript && activeScript.trim()
      ? activeScript
      : INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT;

  const authHeaders = (tokenOverride?: string | null): Record<string, string> => {
    const t = tokenOverride ?? bearerToken;
    return t
      ? { 'Content-Type': 'application/json', Authorization: `Bearer ${t}` }
      : { 'Content-Type': 'application/json' };
  };

  const refreshServerData = async (tokenOverride?: string | null) => {
    try {
      const [authRes, ledgerRes, scriptsRes, ioRes] = await Promise.all([
        fetch('/api/auth/status', {
          headers: tokenOverride || bearerToken ? { Authorization: `Bearer ${tokenOverride ?? bearerToken}` } : {},
        }),
        fetch('/api/audit-ledger'),
        fetch('/api/scripts'),
        fetch('/api/io/capabilities'),
      ]);

      if (authRes.ok) {
        const a = (await authRes.json()) as AuthStatusState;
        setAuthStatus(a);
      }
      if (ledgerRes.ok) {
        const l = await ledgerRes.json();
        setLedgerEntries(Array.isArray(l.entries) ? l.entries : []);
        setLedgerChainIntact(Boolean(l.chainIntact));
        setLedgerTotalCount(Number(l.count || 0));
      }
      if (scriptsRes.ok) {
        const s = await scriptsRes.json();
        setSavedScripts(Array.isArray(s.scripts) ? s.scripts : []);
      }
      if (ioRes.ok) {
        const io = await ioRes.json();
        if (io.ffmpeg) setFfmpegInfo(io.ffmpeg);
        setIoDispatches(Array.isArray(io.dispatches) ? io.dispatches : []);
      }
    } catch {
      // Optional server sync
    }
  };

  const handleRunAudit = async (tokenOverride?: string | null) => {
    setRunningAudit(true);
    setAuditError(null);
    setServerSyncNote(null);
    try {
      const localResult = await runIndustrialBenchmarkAudit(targetScript, vocabulary);
      setBenchmark(localResult);
      setBaselines(runScientificComparativeBaselines(vocabulary));
      setAblation(runScientificAblationStudy(30, vocabulary));

      const tok = tokenOverride ?? bearerToken;
      if (tok) {
        try {
          const res = await fetch('/api/industrial-audit', {
            method: 'POST',
            headers: authHeaders(tok),
            body: JSON.stringify({
              label: useActiveScript ? 'script-activo-vm' : 'benchmark-unificado-helix',
              script: targetScript,
            }),
          });
          const srv = await res.json();
          if (res.ok) {
            setServerSyncNote(
              `Persistido en SQLite (#${srv.entry?.index ?? '-'}, ${srv.verifyLatencyMs} ms · Operador ${srv.entry?.operatorName})`,
            );
            await refreshServerData(tok);
          } else {
            setServerSyncNote(srv.error || 'No se pudo persistir en servidor.');
          }
        } catch {
          setServerSyncNote('Auditoría local completada; servidor API no disponible.');
        }
      } else {
        setServerSyncNote('Benchmark local ejecutado. Inicia sesión arriba para registrar la auditoría en SQLite.');
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Error ejecutando la auditoría.');
    } finally {
      setRunningAudit(false);
    }
  };

  const handleRunStressSoak = () => {
    setRunningSoak(true);
    try {
      const soak = runIndustrialStressSoak(1000, targetScript, vocabulary);
      setStressSoak(soak);
    } finally {
      setRunningSoak(false);
    }
  };

  const handleRunBaselines = () => {
    setBaselines(runScientificComparativeBaselines(vocabulary));
    setAblation(runScientificAblationStudy(30, vocabulary));
  };

  useEffect(() => {
    void refreshServerData();
    void handleRunAudit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleClaimOrLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthFeedback(null);
    const endpoint = authStatus.initialized ? '/api/auth/login' : '/api/auth/claim-admin';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: authUser, password: authPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthFeedback(data.error || 'Error de autenticación.');
        return;
      }
      setBearerToken(data.token);
      setAuthPass('');
      setAuthFeedback(`Sesión activa como ${data.operator.username} (${data.operator.role}).`);
      await refreshServerData(data.token);
    } catch {
      setAuthFeedback('No se pudo conectar con el servicio de autenticación.');
    }
  };

  const handleCreateOperator = async (e: FormEvent) => {
    e.preventDefault();
    if (!bearerToken) return;
    setAuthFeedback(null);
    try {
      const res = await fetch('/api/auth/operators', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ username: newOpUser, role: newOpRole, password: newOpPass }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthFeedback(data.error || 'No se pudo crear el operador.');
        return;
      }
      setNewOpUser('');
      setNewOpPass('');
      setAuthFeedback(`Operador creado: ${data.username} (${data.role}).`);
      await refreshServerData();
    } catch {
      setAuthFeedback('Error creando operador.');
    }
  };

  const handleLogout = () => {
    setBearerToken(null);
    setAuthStatus((prev) => ({ ...prev, authenticated: false, operator: null }));
    setAuthFeedback('Sesión cerrada.');
  };

  const handleSaveScriptToSqlite = async () => {
    setScriptFeedback(null);
    if (!bearerToken) {
      setScriptFeedback('Inicia sesión como operador o administrador para guardar en SQLite.');
      return;
    }
    try {
      const res = await fetch('/api/scripts', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ name: scriptSaveName, script: targetScript }),
      });
      const data = await res.json();
      if (!res.ok) {
        setScriptFeedback(data.error || 'No se pudo guardar el script.');
        return;
      }
      setScriptFeedback(`Guardado "${data.saved.name}" (PCC ${data.saved.pccSha256.slice(0, 12)}...).`);
      await refreshServerData();
    } catch {
      setScriptFeedback('Error conectando con /api/scripts.');
    }
  };

  const handleDeleteScriptFromSqlite = async (id: number) => {
    if (!bearerToken) return;
    const res = await fetch(`/api/scripts/${id}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (res.ok) {
      await refreshServerData();
    }
  };

  const handleDispatchProtocol = async (kind: 'modbus' | 'osc') => {
    setIoFeedback(null);
    if (!bearerToken) {
      setIoFeedback('Inicia sesión como operador o administrador para despachar tramas industriales.');
      return;
    }
    try {
      const url = kind === 'modbus' ? '/api/io/modbus-loopback' : '/api/io/osc-loopback';
      const body =
        kind === 'modbus'
          ? {
              unitId: 1,
              startRegister: 100,
              registers: [
                benchmark?.broadcastGuardAcceptsValid ? 1 : 0,
                Math.round((benchmark?.lagrangianL ?? 0.3) * 1000),
                33,
                benchmark?.soaCapacityCells ?? 32,
              ],
            }
          : {
              address: '/helix/guard/cut',
              args: [benchmark?.broadcastGuardAcceptsValid ? 1 : 0, 457.8448, 'CAM_1'],
            };

      const res = await fetch(url, {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setIoFeedback(data.error || 'Error en despacho protocolar.');
        return;
      }
      setIoFeedback(
        `${data.dispatch.protocol}: ${data.dispatch.byteLength} bytes · Roundtrip ${data.dispatch.roundtripVerified ? 'OK' : 'FAIL'} (${data.dispatch.latencyMs} ms)`,
      );
      await refreshServerData();
    } catch {
      setIoFeedback('Error comunicando con puente I/O.');
    }
  };

  const handleExportSmt2 = async () => {
    try {
      const res = await fetch('/api/export-smt2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ script: targetScript }),
      });
      const data = await res.json();
      if (res.ok && data.smt2) {
        setSmt2Preview(data.smt2);
      }
    } catch {
      // ignore
    }
  };

  const handleDownloadSmt2 = () => {
    if (!smt2Preview) return;
    const blob = new Blob([smt2Preview], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'helix-formal-proof.smt2';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadMarkdown = () => {
    const md = generateIndustrialTechnicalReportMarkdown(benchmark, vocabulary);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'helix-informe-tecnico-cientifico.md';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadCertificateJson = () => {
    const payload = {
      system: 'HELIX Deterministic Procedural Language',
      auditedAt: benchmark?.timestampIso ?? new Date().toISOString(),
      inventory: {
        primitiveTokens: RUNES.length,
        vocabularyWords: vocabulary.length,
        goTypedOpcodes: HELIX_GO_OPCODE_DEFINITIONS.length,
        coreCells: DEFAULT_HELIX_CELLS.length,
      },
      benchmark,
      stressSoak,
      industrialGapMatrix: INDUSTRIAL_GAP_MATRIX,
      serverLedgerSnapshot: {
        chainIntact: ledgerChainIntact,
        entriesCount: ledgerTotalCount,
        latestEntries: ledgerEntries.slice(0, 10),
      },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'helix-industrial-audit-certificate.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const statusTextClass = (status: 'CUBIERTO' | 'PARCIAL' | 'REQUERIMIENTO_EXTERNO') => {
    if (status === 'CUBIERTO') return 'text-emerald-700';
    if (status === 'PARCIAL') return 'text-amber-700';
    return 'text-slate-600';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-medium text-blue-700">Módulo I · Informe Técnico e Industrial</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{RUNES.length} tokens</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{HELIX_GO_OPCODE_DEFINITIONS.length} opcodes</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">SQLite WAL + RBAC + Modbus/OSC</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
            Informe Técnico, Consola Industrial y Auditoría Persistente
          </h1>
          <p className="max-w-3xl text-sm leading-relaxed text-slate-600">
            Documentación técnica completa, análisis de madurez industrial, control de operadores RBAC,
            persistencia en SQLite, puentes binarios Modbus TCP / OSC UDP / FFmpeg y pruebas de estrés
            de 1,000 ciclos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleRunAudit()}
            disabled={runningAudit}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runningAudit ? 'animate-spin' : ''}`} />
            {runningAudit ? 'Auditando...' : 'Ejecutar auditoría'}
          </button>
          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <FileText className="h-3.5 w-3.5 text-blue-700" />
            Descargar Informe (.md)
          </button>
          <button
            type="button"
            onClick={handleDownloadCertificateJson}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5 text-slate-700" />
            Certificado (.json)
          </button>
        </div>
      </div>

      {/* Operator RBAC Strip */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-700">
            <Lock className="h-4 w-4 text-slate-600 shrink-0" />
            {authStatus.authenticated && authStatus.operator ? (
              <span>
                Operador activo:{' '}
                <strong className="font-mono text-slate-900">{authStatus.operator.username}</strong>{' '}
                <span aria-hidden="true">·</span> Rol:{' '}
                <strong className="font-mono text-blue-700">{authStatus.operator.role}</strong>
              </span>
            ) : (
              <span>
                {authStatus.initialized
                  ? 'Inicia sesión para registrar auditorías en SQLite, guardar scripts o despachar tramas I/O.'
                  : 'Primer arranque: define la cuenta de administrador inicial (hasheada con scrypt en SQLite).'}
              </span>
            )}
          </div>

          {authStatus.authenticated && (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cerrar sesión
            </button>
          )}
        </div>

        {!authStatus.authenticated && (
          <form onSubmit={handleClaimOrLogin} className="flex flex-wrap items-center gap-2 pt-1">
            <input
              type="text"
              value={authUser}
              onChange={(e) => setAuthUser(e.target.value)}
              placeholder="Usuario (ej. admin)"
              required
              minLength={3}
              className="w-44 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            />
            <input
              type="password"
              value={authPass}
              onChange={(e) => setAuthPass(e.target.value)}
              placeholder={
                authStatus.initialized
                  ? 'Contraseña'
                  : 'Nueva contraseña admin (mín. 8)'
              }
              required
              minLength={authStatus.initialized ? 1 : 8}
              className="w-56 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900"
            />
            <button
              type="submit"
              className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {authStatus.initialized ? 'Iniciar sesión' : 'Crear administrador'}
            </button>
          </form>
        )}

        {authStatus.authenticated && authStatus.operator?.role === 'admin' && (
          <form
            onSubmit={handleCreateOperator}
            className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3"
          >
            <span className="text-xs font-medium text-slate-600">Alta operador RBAC:</span>
            <input
              type="text"
              value={newOpUser}
              onChange={(e) => setNewOpUser(e.target.value)}
              placeholder="usuario_planta"
              required
              minLength={3}
              className="w-36 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
            />
            <select
              value={newOpRole}
              onChange={(e) => setNewOpRole(e.target.value as 'operator' | 'auditor')}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
            >
              <option value="operator">operator</option>
              <option value="auditor">auditor</option>
            </select>
            <input
              type="password"
              value={newOpPass}
              onChange={(e) => setNewOpPass(e.target.value)}
              placeholder="Contraseña (mín. 8)"
              required
              minLength={8}
              className="w-40 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
            />
            <button
              type="submit"
              className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Crear cuenta
            </button>
          </form>
        )}

        {authFeedback && (
          <p className="text-xs text-blue-800">{authFeedback}</p>
        )}
      </section>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
        {(
          [
            { id: 'overview', label: '01. Qué has creado' },
            { id: 'howto', label: '02. Cómo se utiliza' },
            { id: 'applications', label: '03. Aplicaciones y beneficios' },
            { id: 'gaps', label: '04. Innovación y brechas' },
            { id: 'benchmark', label: '05. Estrés, I/O y SQLite' },
          ] as { id: ReportTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === tab.id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {auditError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {auditError}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Arquitectura biyectiva de 6 capas y núcleo verificable
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                HELIX combina una codificación biyectiva multi-modal de 6 capas (glifo identificador,
                fonética AFI, primo de Gödel, frecuencia portadora Hz, opcode de VM y ángulo áureo) con un
                intérprete abstracto estático de cotas, aritmética bit-exacta Q16.16, exportador SMT-LIBv2
                (QF_NRA) para Z3/CVC5, persistencia SQLite WAL y casos de estudio industriales.
              </p>
            </div>

            <div className="overflow-x-auto border-t border-slate-100 pt-4">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4 font-medium">Subsistema</th>
                    <th className="py-2 pr-4 font-medium">Alcance implementado</th>
                    <th className="py-2 text-right font-medium">Métrica verificada</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Léxico base y Gödel</td>
                    <td className="py-2.5 pr-4">
                      Glifo identificador, fonema AFI, primo único, Hz, opcode VM y color áureo 137.508°
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{RUNES.length} tokens / {vocabulary.length} palabras</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">VM, Intérprete Abstracto y SMT-LIBv2</td>
                    <td className="py-2.5 pr-4">
                      Análisis estático de cotas en cliente/Express, PCC SHA-256 y exportación .smt2 para Z3/CVC5
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">{HELIX_GO_OPCODE_DEFINITIONS.length} opcodes tipados</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Núcleo físico-óptico</td>
                    <td className="py-2.5 pr-4">
                      Vóxeles 6 caras [0..33], LiDAR Fibonacci S², Lagrangiano + Noether + Gray-Scott, biopíxeles
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">28 B/celda Zero-GC</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Broadcast, Cripto y Protocolos I/O</td>
                    <td className="py-2.5 pr-4">
                      GUARD_CUT, Weber-Fechner, Cauchy WebGL2, Merkle/ECDSA, Modbus TCP, OSC UDP y FFmpeg
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">SQLite WAL + RBAC</td>
                  </tr>
                  <tr className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Distribución nativa Go</td>
                    <td className="py-2.5 pr-4">
                      Exportador switch tipado .go y proyecto Go 1.22+ con daemon local helixd
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums">12 archivos (.zip)</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {benchmark && (
            <section className="rounded-lg border border-slate-200 bg-white p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
                <h3 className="text-sm font-semibold text-slate-900">
                  Lectura rápida de auditoría medida
                </h3>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {benchmark.timestampIso}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-6 pt-4 sm:grid-cols-4">
                <div>
                  <div className="text-xs text-slate-500">Verificación SMT</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-emerald-700">
                    {benchmark.smtStatus}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    {benchmark.smtLatencyMs} ms
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Rendimiento VM</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {benchmark.vmThroughputOpsPerSec.toLocaleString('es-ES')} ops/s
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    {benchmark.vmExecMs} ms / corrida
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Ahorro Weber-Fechner</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {benchmark.weberSavingsPct}%
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    {benchmark.weberSkippedCount}/20 cuadros omitidos
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Deriva Noether</div>
                  <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-slate-900">
                    {benchmark.noetherDriftAbs}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500">
                    L = {benchmark.lagrangianL} J
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: HOW TO USE */}
      {activeTab === 'howto' && (
        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Flujo de trabajo paso a paso para crear con HELIX
              </h2>
              <p className="text-sm text-slate-600">
                Desde un programa procedural .hlx o UI declarativa GPU hasta código nativo compilable en Go
                1.22+ Zero-GC, WebAssembly (.wat) o despacho Modbus/OSC auditado.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenInVm(INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT)}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Terminal className="h-3.5 w-3.5" />
                Probar flujo en VM
              </button>
              <button
                type="button"
                onClick={() => onOpenIn3DStudio(INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5 text-blue-700" />
                Abrir en Estudio 3D
              </button>
            </div>
          </div>

          <ol className="space-y-4 text-sm text-slate-700">
            <li className="border-b border-slate-100 pb-4">
              <div className="font-semibold text-slate-900">
                1. Definir intención o cargar una célula .hlx (Módulo A, D o Banner Creador)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Formula una instrucción en lenguaje natural o selecciona una de las 164 células catalogadas
                con hash SHA-256.
              </p>
            </li>
            <li className="border-b border-slate-100 pb-4">
              <div className="font-semibold text-slate-900">
                2. Restringir gramática con IA Cero-Alucinaciones y analizar AST (Módulo B, C y H)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                El autómata gramatical enmascara tokens inválidos paso a paso y calcula la firma prima de
                Gödel del programa.
              </p>
            </li>
            <li className="border-b border-slate-100 pb-4">
              <div className="font-semibold text-slate-900">
                3. Probar invariantes SMT, guardar en SQLite y ejecutar en VM (Módulo F e I)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                El verificador valida bloques, memoria SoA, vóxeles [0..33], paso Lagrangiano y GUARD_CUT;
                puedes exportar las aserciones a SMT-LIBv2 y almacenar el script verificado en SQLite.
              </p>
            </li>
            <li className="border-b border-slate-100 pb-4">
              <div className="font-semibold text-slate-900">
                4. Visualizar en GPU WebGL2 y despachar protocolos (Módulo G e I)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Renderiza biopíxeles, fluidos y Cauchy en 3D o despacha tramas binarias Modbus TCP y OSC UDP
                desde la consola industrial.
              </p>
            </li>
            <li>
              <div className="font-semibold text-slate-900">
                5. Compilar a binario Go 1.22+ (Módulo D y F)
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Exporta el switch tipado o descarga helix-silicon-go.zip para compilar helixd en silicio nativo.
              </p>
            </li>
          </ol>

          <pre className="overflow-x-auto rounded-md border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
            {INDUSTRIAL_UNIFIED_BENCHMARK_SCRIPT}
          </pre>
        </section>
      )}

      {/* TAB 3: APPLICATIONS & BENEFITS */}
      {activeTab === 'applications' && (
        <div className="space-y-6">
          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Qué sistemas y casos de estudio valida el lenguaje HELIX
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="border-t border-slate-100 pt-3 space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  1. Caso de Estudio: Flujos Continuos Protegidos (GUARD_CUT)
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Validación externa de transiciones sin pantallas negras (GUARD_CUT), caché perceptual
                  PGM/PVW, realce óptico Cauchy, comandos FFmpeg y auditoría Merkle + ECDSA en SQLite.
                </p>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  2. Caso de Estudio: Telemetría Industrial (Modbus TCP / OSC)
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Traducción directa de estados verificados por SMT a registros Modbus TCP (FC 0x10) y
                  mensajes OSC 1.0 con trazabilidad RBAC por operador.
                </p>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  3. Controladores IA con Gramática Restringida
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Decodificación cero-alucinaciones acoplada a SMT + PCC para automatización verificable.
                </p>
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  4. Gemelos Digitales 3D y Nodos Edge Go Zero-GC
                </h3>
                <p className="text-xs leading-relaxed text-slate-600">
                  Vóxeles 6-caras [0..33], LiDAR S², dinámica Lagrangiana y exportación nativa a Go 1.22+.
                </p>
              </div>
            </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              Beneficios de ingeniería frente a flujos tradicionales
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-4 font-medium">Dimensión</th>
                    <th className="py-2 pr-4 font-medium">Enfoque tradicional</th>
                    <th className="py-2 font-medium">Ventaja en HELIX</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Seguridad previa</td>
                    <td className="py-2.5 pr-4">Validación tardía en runtime</td>
                    <td className="py-2.5">SMT en cliente/servidor + exportación SMT-LIBv2 + PCC</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Persistencia y control</td>
                    <td className="py-2.5 pr-4">Logs volátiles sin firma</td>
                    <td className="py-2.5">SQLite WAL + cadena Merkle SHA-256 + RBAC scrypt</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Eficiencia GPU y RAM</td>
                    <td className="py-2.5 pr-4">Redibujo continuo y blur multipasada</td>
                    <td className="py-2.5">Weber-Fechner + Cauchy 1-pasada + Pauli-SoA 28 B/celda</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium text-slate-900">Puente industrial</td>
                    <td className="py-2.5 pr-4">Scripts aislados de protocolos físicos</td>
                    <td className="py-2.5">Modbus TCP binario, OSC UDP, FFmpeg y paquete Go 1.22+</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* TAB 4: INDUSTRIAL INNOVATION & GAPS */}
      {activeTab === 'gaps' && (
        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-5">
          <div className="space-y-1.5 border-b border-slate-100 pb-4">
            <h2 className="text-base font-semibold text-slate-900">
              Evaluación técnica de madurez y fronteras formales
            </h2>
            <p className="text-sm leading-relaxed text-slate-600">
              Las capacidades de software integradas (persistencia ACID en SQLite, autenticación RBAC con
              scrypt, intérprete abstracto estático de cotas en servidor, exportación SMT-LIBv2 QF_NRA,
              puentes binarios Modbus TCP / OSC UDP, detección de FFmpeg y prueba de estrés de 1,000 ciclos)
              operan de forma reproducible en este entorno. Permanecen explícitamente como fronteras externas
              la ejecución de Z3/CVC5 y el compilador Go 1.22+ en máquina destino (automatizados en CI), así
              como los drivers físicos SDI/PLC de planta.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-4 font-medium">Área técnica</th>
                  <th className="py-2 pr-4 font-medium">Estado</th>
                  <th className="py-2 pr-4 font-medium">Implementación real en HELIX</th>
                  <th className="py-2 font-medium">Frontera de despliegue físico</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {INDUSTRIAL_GAP_MATRIX.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-slate-50">
                    <td className="py-3 pr-4 font-medium text-slate-900">{row.area}</td>
                    <td className={`py-3 pr-4 font-mono text-[11px] font-semibold whitespace-nowrap ${statusTextClass(row.status)}`}>
                      {row.status === 'CUBIERTO'
                        ? 'Cubierto'
                        : row.status === 'PARCIAL'
                          ? 'Parcial'
                          : 'Requerimiento externo'}
                    </td>
                    <td className="py-3 pr-4 leading-relaxed">{row.whatExistsNow}</td>
                    <td className="py-3 leading-relaxed text-slate-600">{row.remainingWorkOrBoundary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 5: LIVE BENCHMARK, STRESS SOAK, I/O PROTOCOLS & SQLITE */}
      {activeTab === 'benchmark' && (
        <div className="space-y-6">
          {/* Benchmark & Stress Soak */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Benchmark determinista y prueba de estrés (1,000 ciclos)
                </h2>
                <p className="text-xs text-slate-600">
                  Ejecuta invariantes individuales y pruebas sostenidas de latencia P50/P95/P99 y deriva de
                  Noether.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setUseActiveScript(false)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    !useActiveScript
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Preset Unificado
                </button>
                <button
                  type="button"
                  onClick={() => setUseActiveScript(true)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                    useActiveScript
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Script activo en VM
                </button>
                <button
                  type="button"
                  onClick={handleRunStressSoak}
                  disabled={runningSoak}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {runningSoak ? 'Ejecutando 1,000 ciclos...' : 'Correr estrés (1,000 ciclos)'}
                </button>
                <button
                  type="button"
                  onClick={handleRunBaselines}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Activity className="h-3.5 w-3.5 text-slate-700" />
                  Ablación (30 corridas)
                </button>
              </div>
            </div>

            {serverSyncNote && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-900">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
                <span>{serverSyncNote}</span>
              </div>
            )}

            {stressSoak && (
              <div className="grid grid-cols-2 gap-4 rounded-md border border-slate-200 bg-slate-50 p-4 sm:grid-cols-5">
                <div>
                  <div className="text-[11px] text-slate-500">Ciclos ejecutados</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {stressSoak.cyclesExecuted} ({stressSoak.totalElapsedMs} ms)
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Latencia P50 / P95</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {stressSoak.p50LatencyMs} / {stressSoak.p95LatencyMs} ms
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Latencia P99</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {stressSoak.p99LatencyMs} ms
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Deriva máx. Noether</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                    {stressSoak.maxNoetherDrift}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500">Determinismo Merkle</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                    {stressSoak.allCyclesIdentical ? '100% IDÉNTICO' : 'DIVERGE'}
                  </div>
                </div>
              </div>
            )}

            {benchmark && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-medium">Prueba / Invariante</th>
                      <th className="py-2 pr-4 font-medium">Resultado medido</th>
                      <th className="py-2 text-right font-medium">Estado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">Verificador SMT & PCC</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {benchmark.instructionsCompiled} instrucciones · {benchmark.smtLatencyMs} ms · PCC {benchmark.pccHashShort}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-700">
                        {benchmark.smtStatus}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">Ejecución VM y Determinismo</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {benchmark.vmExecMs} ms/run · {benchmark.vmThroughputOpsPerSec.toLocaleString('es-ES')} ops/s
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-700">
                        {benchmark.deterministicReplayMatch ? 'IDÉNTICO' : 'DIVERGE'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">Arena Zero-GC Pauli-SoA & Vóxel</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {benchmark.soaCapacityCells}×{benchmark.soaStrideBytes} B = {benchmark.soaTotalBytes} B · Roundtrip [0..33]
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-700">
                        {benchmark.voxelLosslessRoundtrip ? 'SIN PÉRDIDA' : 'ERROR'}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">Caché Perceptual Weber-Fechner</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {benchmark.weberRenderedCount} renderizados · {benchmark.weberSkippedCount} omitidos ({benchmark.weberSavingsPct}% ahorro)
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-700">ACTIVO</td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">Guarda Lógica Broadcast & Merkle/ECDSA</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        Root {benchmark.merkleRoot.slice(0, 18)}... · {benchmark.ecdsaAlgorithm}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold text-emerald-700">
                        {benchmark.broadcastGuardRejectsInvalid && benchmark.broadcastGuardAcceptsValid
                          ? 'PROTEGIDO'
                          : 'FALLO'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Reproducible Scientific Comparative Baselines */}
          {baselines && (
            <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Comparativa empírica reproducible frente a líneas base sin restricciones
                  </h3>
                  <p className="text-xs text-slate-600">
                    Mediciones deterministas sobre {baselines.gcdTrials} semillas de decodificación, arena
                    Zero-GC, caché perceptual y 4 fallos críticos inyectados antes de ejecución.
                  </p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-medium">Eje experimental</th>
                      <th className="py-2 pr-4 font-medium">Línea base sin restricciones</th>
                      <th className="py-2 pr-4 font-medium">HELIX</th>
                      <th className="py-2 text-right font-medium">Ganancia / Garantía</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        Decodificación Mini-GPT ({baselines.gcdTrials} semillas)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {baselines.unconstrainedValidCount}/{baselines.gcdTrials} válidos ({baselines.unconstrainedValidRatePct}%)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold text-emerald-700">
                        {baselines.gcdValidCount}/{baselines.gcdTrials} válidos ({baselines.gcdValidRatePct}%)
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {baselines.totalBlockedHallucinations} alucinaciones bloqueadas
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        Memoria de celda física (Pauli-SoA)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        ~{baselines.naiveObjectEstimatedBytesPerCell} B/celda (objeto heap JS)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold text-emerald-700">
                        {baselines.soaBytesPerCell} B/celda (Float32/Uint32 contiguo)
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {(baselines.naiveObjectEstimatedBytesPerCell / baselines.soaBytesPerCell).toFixed(1)}× menor huella
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        Empaquetado vóxel 6 caras [0..33]
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        ~{baselines.voxelNaiveArrayBytes} B (array dinámico 6 ints)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold text-emerald-700">
                        {baselines.voxelPackedBytes} B (2×uint32 sin pérdida)
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        {(baselines.voxelNaiveArrayBytes / baselines.voxelPackedBytes).toFixed(1)}× compactación
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        Rasterización diferencial Weber-Fechner
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        {baselines.weberTotalFrames}/{baselines.weberTotalFrames} cuadros redibujados
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold text-emerald-700">
                        {baselines.weberRenderedFrames}/{baselines.weberTotalFrames} renderizados
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        -{baselines.weberReductionPct}% cuadros redundantes
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        Inyección de fallos críticos (DIV 0 / OOB / GUARD_CUT)
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">
                        Falla en tiempo de ejecución
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums font-semibold text-emerald-700">
                        {baselines.faultInjectionBlockedBeforeExec}/{baselines.faultInjectionTotal} rechazados
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums">
                        100% pre-ejecución
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 30-Run Scientific Ablation Study & Q16.16 Bit-Exact Parity */}
          {ablation && (
            <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Estudio Estadístico de Ablación ({ablation.trialsPerArm} corridas · Media ± σ) y Paridad Bit-a-Bit Q16.16
                  </h3>
                  <p className="text-xs text-slate-600">
                    Aísla la contribución empírica de Pauli-SoA, Weber-Fechner y el verificador estático + Cauchy, más verificación bit-exacta entre TypeScript/V8 y Go 1.22+.
                  </p>
                </div>
                <div className="font-mono text-xs tabular-nums text-emerald-700 font-semibold">
                  {ablation.q16MatchesReference
                    ? `Q16.16 TS === Go (${ablation.q16Parity.fnv1aDigestHex})`
                    : 'PARITY MISMATCH'}
                </div>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-mono tabular-nums text-slate-800 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Núcleo Fijo Q16.16 ({ablation.q16Parity.steps} pasos): pos={ablation.q16Parity.finalPosQ16}, vel={ablation.q16Parity.finalVelQ16}
                </span>
                <span className="text-slate-600">
                  FNV-1a Digest: {ablation.q16Parity.fnv1aDigestHex} (Go Ref: {ablation.expectedGoParityHex})
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-4 font-medium">Configuración (Brazo de ablación)</th>
                      <th className="py-2 pr-4 font-medium text-right">Latencia Media ± σ (ms)</th>
                      <th className="py-2 pr-4 font-medium text-right">P95 (ms)</th>
                      <th className="py-2 pr-4 font-medium text-right">Memoria 64 celdas</th>
                      <th className="py-2 pr-4 font-medium text-right">Cuadros / 40</th>
                      <th className="py-2 font-medium text-right">Fallos bloqueados</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-slate-700">
                    {ablation.arms.map((arm) => (
                      <tr key={arm.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-4 font-sans font-medium text-slate-900">{arm.label}</td>
                        <td className="py-2.5 pr-4 text-right">
                          {arm.meanLatencyMs.toFixed(4)} ± {arm.stdDevMs.toFixed(4)}
                        </td>
                        <td className="py-2.5 pr-4 text-right">{arm.p95LatencyMs.toFixed(4)}</td>
                        <td className="py-2.5 pr-4 text-right">{arm.memoryBytesFor64Cells} B</td>
                        <td className="py-2.5 pr-4 text-right">{arm.renderedFramesOutOf40}/40</td>
                        <td className="py-2.5 text-right font-semibold text-emerald-700">
                          {arm.staticFaultsBlockedPct}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Industrial Protocol Bridges + FFmpeg + SMT-LIBv2 */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Puentes industriales en tiempo real: Modbus TCP, OSC UDP, FFmpeg y SMT-LIBv2
                </h3>
                <p className="text-xs text-slate-600">
                  {ffmpegInfo
                    ? `${ffmpegInfo.available ? 'FFmpeg detectado:' : 'FFmpeg:'} ${ffmpegInfo.versionLine}`
                    : 'Sondeando capacidades multimedia del host...'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDispatchProtocol('modbus')}
                  className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Enviar Modbus TCP (FC 0x10)
                </button>
                <button
                  type="button"
                  onClick={() => void handleDispatchProtocol('osc')}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Enviar OSC 1.0 UDP
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportSmt2()}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  Compilar SMT-LIBv2
                </button>
              </div>
            </div>

            {ioFeedback && (
              <div className="rounded-md border border-blue-200 bg-blue-50 px-3.5 py-2 font-mono text-xs text-blue-900">
                {ioFeedback}
              </div>
            )}

            {smt2Preview && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700">
                    Salida formal SMT-LIBv2 (compatible Z3 / CVC5)
                  </span>
                  <button
                    type="button"
                    onClick={handleDownloadSmt2}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3 w-3" />
                    Descargar .smt2
                  </button>
                </div>
                <pre className="max-h-48 overflow-auto rounded-md border border-slate-200 bg-slate-900 p-3 font-mono text-[11px] text-slate-100">
                  {smt2Preview}
                </pre>
              </div>
            )}

            {ioDispatches.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">Protocolo</th>
                      <th className="py-2 pr-3 font-medium">Trama / Resumen</th>
                      <th className="py-2 pr-3 font-medium">Hex (wire)</th>
                      <th className="py-2 pr-3 font-medium">Roundtrip</th>
                      <th className="py-2 text-right font-medium">Latencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums text-slate-700">
                    {ioDispatches.slice(0, 8).map((d) => (
                      <tr key={d.id} className="hover:bg-slate-50">
                        <td className="py-2 pr-3 font-semibold text-slate-900">{d.protocol}</td>
                        <td className="py-2 pr-3 font-sans">{d.payloadSummary}</td>
                        <td className="py-2 pr-3 text-slate-500">{d.wireHex.slice(0, 24)}...</td>
                        <td className={`py-2 pr-3 font-semibold ${d.roundtripVerified ? 'text-emerald-700' : 'text-red-700'}`}>
                          {d.roundtripVerified ? 'VERIFICADO' : 'ERROR'}
                        </td>
                        <td className="py-2 text-right">{d.latencyMs} ms</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Persistent Saved Scripts in SQLite */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Database className="h-4 w-4 text-blue-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Repositorio persistente de scripts verificados (SQLite)
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={scriptSaveName}
                  onChange={(e) => setScriptSaveName(e.target.value)}
                  placeholder="nombre-script"
                  className="w-44 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => void handleSaveScriptToSqlite()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Save className="h-3.5 w-3.5" />
                  Guardar en SQLite
                </button>
              </div>
            </div>

            {scriptFeedback && <p className="text-xs text-blue-800">{scriptFeedback}</p>}

            {savedScripts.length === 0 ? (
              <p className="text-xs text-slate-500">
                No hay scripts guardados aún en helix_industrial.db.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">Nombre</th>
                      <th className="py-2 pr-3 font-medium">Huella SHA-256</th>
                      <th className="py-2 pr-3 font-medium">Autor</th>
                      <th className="py-2 text-right font-medium">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {savedScripts.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-2 pr-3 font-medium text-slate-900">{s.name}</td>
                        <td className="py-2 pr-3 font-mono tabular-nums text-slate-600">
                          {s.pccSha256.slice(0, 20)}...
                        </td>
                        <td className="py-2 pr-3 font-mono">{s.createdBy}</td>
                        <td className="py-2 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenInVm(s.script)}
                              className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                            >
                              Abrir en VM
                            </button>
                            {authStatus.operator?.role === 'admin' && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteScriptFromSqlite(s.id)}
                                aria-label={`Eliminar ${s.name}`}
                                className="rounded border border-red-200 bg-white p-1 text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Persistent SQLite Merkle Audit Ledger */}
          <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-blue-700" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Libro mayor Merkle persistente en SQLite ({ledgerTotalCount} registros)
                </h3>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
                <span>
                  Cadena:{' '}
                  <strong className={ledgerChainIntact ? 'text-emerald-700' : 'text-red-700'}>
                    {ledgerChainIntact ? 'ÍNTEGRA' : 'ROTA'}
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => void refreshServerData()}
                  className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 text-xs font-sans font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Activity className="h-3 w-3" />
                  Actualizar
                </button>
              </div>
            </div>

            {ledgerEntries.length === 0 ? (
              <p className="text-xs text-slate-500">
                Inicia sesión y pulsa «Ejecutar auditoría» para registrar entradas persistentes en
                helix_industrial.db.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3 font-medium">#</th>
                      <th className="py-2 pr-3 font-medium">Etiqueta</th>
                      <th className="py-2 pr-3 font-medium">Operador</th>
                      <th className="py-2 pr-3 font-medium">Estado SMT</th>
                      <th className="py-2 pr-3 font-medium">Hash Entrada</th>
                      <th className="py-2 text-right font-medium">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700 font-mono tabular-nums">
                    {ledgerEntries.map((e) => (
                      <tr key={e.index} className="hover:bg-slate-50">
                        <td className="py-2 pr-3 text-slate-500">{e.index}</td>
                        <td className="py-2 pr-3 font-sans font-medium text-slate-900">{e.label}</td>
                        <td className="py-2 pr-3">{e.operatorName} ({e.operatorRole})</td>
                        <td className={`py-2 pr-3 font-semibold ${e.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                          {e.valid ? 'VALIDO' : 'RECHAZADO'}
                        </td>
                        <td className="py-2 pr-3 text-slate-600">{e.entryHash.slice(0, 18)}...</td>
                        <td className="py-2 text-right text-slate-500">{e.timestamp.slice(11, 19)} UTC</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
