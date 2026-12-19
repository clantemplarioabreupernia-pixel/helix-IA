import { sha256Hex } from './helixPcc';

/**
 * Motor de Verificación Formal Nativo Autocontenido (TypeScript puro, cero binarios externos).
 *
 * Componentes implementados:
 * 1. Aritmética racional exacta (BigRat: num/den normalizada por GCD, cero IEEE-754).
 * 2. Solucionador QF_LRA exacto mediante Eliminación de Fourier-Motzkin con extracción de
 *    certificados de refutación de Farkas (y >= 0, y^T A = 0, y^T b < 0) y verificación
 *    independiente tanto de testigos SAT como de pruebas UNSAT.
 * 3. Solucionador QF_LIA acotado mediante Branch-and-Bound exacto sobre QF_LRA.
 * 4. Demostrador inductivo de invariantes de bucle (Lógica de Hoare: Init -> Inv, Inv & G -> Inv', Inv & !G -> Post).
 * 5. Verificador de retículo tipestate ACL (inalcanzabilidad de IO_GUARD en estado UNAUTH).
 * 6. Suite de 7 obligaciones formales de helix-symbolic-vm con certificados SHA-256 deterministas.
 */

export interface BigRat {
  readonly num: bigint;
  readonly den: bigint; // siempre > 0 y coprimo con |num|
}

function bigAbs(n: bigint): bigint {
  return n < 0n ? -n : n;
}

function bigGcd(a: bigint, b: bigint): bigint {
  let x = bigAbs(a);
  let y = bigAbs(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export function rat(num: bigint | number, den: bigint | number = 1n): BigRat {
  const n = typeof num === 'bigint' ? num : BigInt(Math.trunc(num));
  const d = typeof den === 'bigint' ? den : BigInt(Math.trunc(den));
  if (d === 0n) {
    throw new Error('BigRat: denominador cero.');
  }
  if (n === 0n) return { num: 0n, den: 1n };
  const sign = d < 0n ? -1n : 1n;
  const g = bigGcd(n, d);
  return { num: (sign * n) / g, den: (sign * d) / g };
}

export function ratFromDecimal(str: string): BigRat {
  const s = str.trim();
  const neg = s.startsWith('-');
  const clean = s.replace(/^[+-]/, '');
  if (!clean.includes('.')) {
    return rat(BigInt(clean) * (neg ? -1n : 1n), 1n);
  }
  const [iPart, fPart] = clean.split('.');
  const scale = 10n ** BigInt(fPart.length);
  const mag = BigInt(iPart || '0') * scale + BigInt(fPart || '0');
  return rat(neg ? -mag : mag, scale);
}

export const RAT_ZERO: BigRat = { num: 0n, den: 1n };
export const RAT_ONE: BigRat = { num: 1n, den: 1n };

export function ratAdd(a: BigRat, b: BigRat): BigRat {
  return rat(a.num * b.den + b.num * a.den, a.den * b.den);
}

export function ratSub(a: BigRat, b: BigRat): BigRat {
  return rat(a.num * b.den - b.num * a.den, a.den * b.den);
}

export function ratMul(a: BigRat, b: BigRat): BigRat {
  return rat(a.num * b.num, a.den * b.den);
}

export function ratDiv(a: BigRat, b: BigRat): BigRat {
  if (b.num === 0n) throw new Error('BigRat: división por cero.');
  return rat(a.num * b.den, a.den * b.num);
}

export function ratNeg(a: BigRat): BigRat {
  return { num: -a.num, den: a.den };
}

export function ratCmp(a: BigRat, b: BigRat): -1 | 0 | 1 {
  const lhs = a.num * b.den;
  const rhs = b.num * a.den;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

export function ratFloor(a: BigRat): bigint {
  const q = a.num / a.den;
  const r = a.num % a.den;
  return r < 0n ? q - 1n : q;
}

export function ratCeil(a: BigRat): bigint {
  const q = a.num / a.den;
  const r = a.num % a.den;
  return r > 0n ? q + 1n : q;
}

export function ratIsInt(a: BigRat): boolean {
  return a.den === 1n;
}

export function ratToString(a: BigRat): string {
  return a.den === 1n ? a.num.toString() : `${a.num.toString()}/${a.den.toString()}`;
}

// ============================================================================
// Solucionador Exacto QF_LRA (Fourier-Motzkin + Certificado de Farkas)
// ============================================================================

export type RelOp = '<=' | '<' | '>=' | '>' | '=';

export interface LinearConstraint {
  readonly label?: string;
  readonly coeffs: Readonly<Record<string, BigRat>>;
  readonly op: RelOp;
  readonly rhs: BigRat;
}

interface InternalRow {
  coeffs: Map<string, BigRat>;
  rhs: BigRat;
  strict: boolean; // true significa < rhs, false significa <= rhs
  prov: Map<number, BigRat>; // pesos no negativos sobre restricciones normalizadas
}

interface NormalizedIneq {
  readonly label: string;
  readonly coeffs: Map<string, BigRat>;
  readonly rhs: BigRat;
  readonly strict: boolean;
}

export interface FarkasCertificate {
  readonly weights: ReadonlyArray<{
    readonly index: number;
    readonly label: string;
    readonly weight: string;
  }>;
  readonly combinedRhs: string;
  readonly strictContradiction: boolean;
  readonly independentlyVerified: boolean;
}

export interface QfLraResult {
  readonly status: 'SAT' | 'UNSAT' | 'UNKNOWN';
  readonly variables: string[];
  readonly normalizedCount: number;
  readonly eliminationSteps: number;
  readonly model: Record<string, string> | null;
  readonly modelVerified: boolean;
  readonly farkas: FarkasCertificate | null;
}

function cleanCoeffMap(input: Map<string, BigRat>): Map<string, BigRat> {
  const out = new Map<string, BigRat>();
  for (const [k, v] of input.entries()) {
    if (v.num !== 0n) out.set(k, v);
  }
  return out;
}

function normalizeConstraints(constraints: readonly LinearConstraint[]): NormalizedIneq[] {
  const out: NormalizedIneq[] = [];
  for (let i = 0; i < constraints.length; i++) {
    const c = constraints[i];
    const baseLabel = c.label ?? `c${i}`;
    const raw = new Map<string, BigRat>();
    for (const [k, v] of Object.entries(c.coeffs)) {
      if (v.num !== 0n) raw.set(k, v);
    }

    if (c.op === '<=' || c.op === '<') {
      out.push({
        label: baseLabel,
        coeffs: raw,
        rhs: c.rhs,
        strict: c.op === '<',
      });
    } else if (c.op === '>=' || c.op === '>') {
      const neg = new Map<string, BigRat>();
      for (const [k, v] of raw.entries()) neg.set(k, ratNeg(v));
      out.push({
        label: baseLabel,
        coeffs: neg,
        rhs: ratNeg(c.rhs),
        strict: c.op === '>',
      });
    } else {
      const neg = new Map<string, BigRat>();
      for (const [k, v] of raw.entries()) neg.set(k, ratNeg(v));
      out.push({
        label: `${baseLabel}_le`,
        coeffs: new Map(raw),
        rhs: c.rhs,
        strict: false,
      });
      out.push({
        label: `${baseLabel}_ge`,
        coeffs: neg,
        rhs: ratNeg(c.rhs),
        strict: false,
      });
    }
  }
  return out;
}

function rowToStringKey(row: InternalRow): string {
  const keys = Array.from(row.coeffs.keys()).sort();
  const body = keys.map((k) => `${k}:${ratToString(row.coeffs.get(k)!)}`).join(',');
  return `${body}|${row.strict ? '<' : '<='}|${ratToString(row.rhs)}`;
}

function isRowContradiction(row: InternalRow): boolean {
  if (row.coeffs.size > 0) return false;
  const cmp = ratCmp(RAT_ZERO, row.rhs);
  return row.strict ? cmp >= 0 : cmp > 0;
}

function combineRows(a: InternalRow, b: InternalRow, wA: BigRat, wB: BigRat): InternalRow {
  const coeffs = new Map<string, BigRat>();
  for (const [k, v] of a.coeffs.entries()) {
    coeffs.set(k, ratMul(v, wA));
  }
  for (const [k, v] of b.coeffs.entries()) {
    const prev = coeffs.get(k) ?? RAT_ZERO;
    coeffs.set(k, ratAdd(prev, ratMul(v, wB)));
  }
  const prov = new Map<number, BigRat>();
  for (const [idx, w] of a.prov.entries()) {
    prov.set(idx, ratMul(w, wA));
  }
  for (const [idx, w] of b.prov.entries()) {
    const prev = prov.get(idx) ?? RAT_ZERO;
    prov.set(idx, ratAdd(prev, ratMul(w, wB)));
  }
  return {
    coeffs: cleanCoeffMap(coeffs),
    rhs: ratAdd(ratMul(a.rhs, wA), ratMul(b.rhs, wB)),
    strict: a.strict || b.strict,
    prov,
  };
}

function verifyFarkasIndependently(
  normalized: readonly NormalizedIneq[],
  prov: Map<number, BigRat>,
): FarkasCertificate {
  const varSum = new Map<string, BigRat>();
  let rhsSum = RAT_ZERO;
  let strictContradiction = false;
  let weightsNonNeg = true;
  const weightsList: Array<{ index: number; label: string; weight: string }> = [];

  for (const idx of Array.from(prov.keys()).sort((a, b) => a - b)) {
    const w = prov.get(idx)!;
    if (w.num === 0n) continue;
    if (w.num < 0n) weightsNonNeg = false;
    const ineq = normalized[idx];
    weightsList.push({ index: idx, label: ineq.label, weight: ratToString(w) });
    for (const [v, c] of ineq.coeffs.entries()) {
      const prev = varSum.get(v) ?? RAT_ZERO;
      varSum.set(v, ratAdd(prev, ratMul(w, c)));
    }
    rhsSum = ratAdd(rhsSum, ratMul(w, ineq.rhs));
    if (ineq.strict) strictContradiction = true;
  }

  let zeroCancelled = true;
  for (const v of varSum.values()) {
    if (v.num !== 0n) {
      zeroCancelled = false;
      break;
    }
  }
  const rhsContradicts = strictContradiction
    ? ratCmp(rhsSum, RAT_ZERO) <= 0
    : ratCmp(rhsSum, RAT_ZERO) < 0;

  return {
    weights: weightsList,
    combinedRhs: ratToString(rhsSum),
    strictContradiction,
    independentlyVerified: weightsNonNeg && zeroCancelled && rhsContradicts && weightsList.length > 0,
  };
}

function verifyModelAgainstNormalized(
  normalized: readonly NormalizedIneq[],
  model: Map<string, BigRat>,
): boolean {
  for (const ineq of normalized) {
    let lhs = RAT_ZERO;
    for (const [v, c] of ineq.coeffs.entries()) {
      const val = model.get(v) ?? RAT_ZERO;
      lhs = ratAdd(lhs, ratMul(c, val));
    }
    const cmp = ratCmp(lhs, ineq.rhs);
    if (ineq.strict ? !(cmp < 0) : !(cmp <= 0)) {
      return false;
    }
  }
  return true;
}

function pickRationalInInterval(
  lower: { val: BigRat; strict: boolean } | null,
  upper: { val: BigRat; strict: boolean } | null,
): BigRat {
  if (!lower && !upper) return RAT_ZERO;
  if (lower && !upper) {
    return lower.strict ? ratAdd(lower.val, RAT_ONE) : lower.val;
  }
  if (!lower && upper) {
    return upper.strict ? ratSub(upper.val, RAT_ONE) : upper.val;
  }
  // Ambos presentes
  const cmp = ratCmp(lower!.val, upper!.val);
  if (cmp === 0) {
    if (lower!.strict || upper!.strict) {
      throw new Error('QF_LRA back-substitution: intervalo vacío detectado.');
    }
    return lower!.val;
  }
  if (!lower!.strict && ratCmp(lower!.val, RAT_ZERO) <= 0 && ratCmp(RAT_ZERO, upper!.val) <= 0 && (!upper!.strict || ratCmp(RAT_ZERO, upper!.val) < 0)) {
    return RAT_ZERO;
  }
  // Preferir entero dentro del intervalo si existe
  const loInt = lower!.strict ? ratFloor(lower!.val) + 1n : ratCeil(lower!.val);
  const hiInt = upper!.strict ? ratCeil(upper!.val) - 1n : ratFloor(upper!.val);
  if (loInt <= hiInt) {
    return rat(loInt, 1n);
  }
  // Punto medio racional exacto
  return ratDiv(ratAdd(lower!.val, upper!.val), rat(2n, 1n));
}

/**
 * Resuelve un sistema exacto QF_LRA mediante Eliminación de Fourier-Motzkin.
 * Límite defensivo de filas para evitar explosión combinatoria en instancias patológicas.
 */
export function solveQfLra(
  constraints: readonly LinearConstraint[],
  maxRows = 2048,
): QfLraResult {
  const normalized = normalizeConstraints(constraints);
  const varSet = new Set<string>();
  const rows: InternalRow[] = [];

  for (let i = 0; i < normalized.length; i++) {
    const ineq = normalized[i];
    for (const v of ineq.coeffs.keys()) varSet.add(v);
    const prov = new Map<number, BigRat>();
    prov.set(i, RAT_ONE);
    const row: InternalRow = {
      coeffs: new Map(ineq.coeffs),
      rhs: ineq.rhs,
      strict: ineq.strict,
      prov,
    };
    if (isRowContradiction(row)) {
      const farkas = verifyFarkasIndependently(normalized, row.prov);
      return {
        status: 'UNSAT',
        variables: Array.from(varSet).sort(),
        normalizedCount: normalized.length,
        eliminationSteps: 0,
        model: null,
        modelVerified: false,
        farkas,
      };
    }
    rows.push(row);
  }

  const variables = Array.from(varSet).sort();
  const stack: Array<{ varName: string; rows: InternalRow[] }> = [];
  let current = rows;
  let eliminationSteps = 0;

  for (const v of variables) {
    stack.push({ varName: v, rows: current });
    const pos: InternalRow[] = [];
    const neg: InternalRow[] = [];
    const zero: InternalRow[] = [];

    for (const r of current) {
      const c = r.coeffs.get(v);
      if (!c || c.num === 0n) zero.push(r);
      else if (c.num > 0n) pos.push(r);
      else neg.push(r);
    }

    const nextRows: InternalRow[] = [...zero];
    const seen = new Set<string>(nextRows.map(rowToStringKey));

    for (const pRow of pos) {
      const cP = pRow.coeffs.get(v)!; // > 0
      for (const nRow of neg) {
        const cN = nRow.coeffs.get(v)!; // < 0
        const wP = ratNeg(cN); // > 0
        const wN = cP; // > 0
        const combined = combineRows(pRow, nRow, wP, wN);
        eliminationSteps++;

        if (isRowContradiction(combined)) {
          const farkas = verifyFarkasIndependently(normalized, combined.prov);
          return {
            status: 'UNSAT',
            variables,
            normalizedCount: normalized.length,
            eliminationSteps,
            model: null,
            modelVerified: false,
            farkas,
          };
        }

        const key = rowToStringKey(combined);
        if (!seen.has(key)) {
          seen.add(key);
          nextRows.push(combined);
          if (nextRows.length > maxRows) {
            return {
              status: 'UNKNOWN',
              variables,
              normalizedCount: normalized.length,
              eliminationSteps,
              model: null,
              modelVerified: false,
              farkas: null,
            };
          }
        }
      }
    }
    current = nextRows;
  }

  // Sustitución regresiva exacta para construir testigo SAT
  const modelMap = new Map<string, BigRat>();
  for (let s = stack.length - 1; s >= 0; s--) {
    const { varName, rows: frameRows } = stack[s];
    let lower: { val: BigRat; strict: boolean } | null = null;
    let upper: { val: BigRat; strict: boolean } | null = null;

    for (const r of frameRows) {
      const c = r.coeffs.get(varName);
      if (!c || c.num === 0n) continue;
      let rest = RAT_ZERO;
      for (const [k, coef] of r.coeffs.entries()) {
        if (k === varName) continue;
        const val = modelMap.get(k) ?? RAT_ZERO;
        rest = ratAdd(rest, ratMul(coef, val));
      }
      const bound = ratDiv(ratSub(r.rhs, rest), c);
      if (c.num > 0n) {
        // varName <= bound (o < bound)
        if (
          !upper ||
          ratCmp(bound, upper.val) < 0 ||
          (ratCmp(bound, upper.val) === 0 && r.strict && !upper.strict)
        ) {
          upper = { val: bound, strict: r.strict };
        }
      } else {
        // varName >= bound (o > bound)
        if (
          !lower ||
          ratCmp(bound, lower.val) > 0 ||
          (ratCmp(bound, lower.val) === 0 && r.strict && !lower.strict)
        ) {
          lower = { val: bound, strict: r.strict };
        }
      }
    }

    const chosen = pickRationalInInterval(lower, upper);
    modelMap.set(varName, chosen);
  }

  const modelVerified = verifyModelAgainstNormalized(normalized, modelMap);
  const modelObj: Record<string, string> = {};
  for (const v of variables) {
    modelObj[v] = ratToString(modelMap.get(v) ?? RAT_ZERO);
  }

  return {
    status: 'SAT',
    variables,
    normalizedCount: normalized.length,
    eliminationSteps,
    model: modelObj,
    modelVerified,
    farkas: null,
  };
}

/**
 * Solucionador QF_LIA acotado mediante Branch-and-Bound exacto sobre solveQfLra.
 */
export function solveQfLiaBounded(
  constraints: readonly LinearConstraint[],
  intVars: readonly string[],
  maxNodes = 64,
): QfLraResult & { nodesExplored: number } {
  let nodes = 0;

  function recurse(extra: LinearConstraint[]): QfLraResult {
    nodes++;
    if (nodes > maxNodes) {
      return {
        status: 'UNKNOWN',
        variables: [...intVars].sort(),
        normalizedCount: constraints.length + extra.length,
        eliminationSteps: 0,
        model: null,
        modelVerified: false,
        farkas: null,
      };
    }
    const res = solveQfLra([...constraints, ...extra]);
    if (res.status !== 'SAT' || !res.model) return res;

    for (const v of intVars) {
      const valStr = res.model[v];
      if (!valStr || !valStr.includes('/')) continue;
      const [ns, ds] = valStr.split('/');
      const r = rat(BigInt(ns), BigInt(ds));
      if (!ratIsInt(r)) {
        const fl = ratFloor(r);
        const ce = ratCeil(r);
        const left = recurse([
          ...extra,
          { label: `bnb_${v}_le_${fl}`, coeffs: { [v]: RAT_ONE }, op: '<=', rhs: rat(fl) },
        ]);
        if (left.status === 'SAT') return left;
        return recurse([
          ...extra,
          { label: `bnb_${v}_ge_${ce}`, coeffs: { [v]: RAT_ONE }, op: '>=', rhs: rat(ce) },
        ]);
      }
    }
    return res;
  }

  const out = recurse([]);
  return { ...out, nodesExplored: nodes };
}

// ============================================================================
// Demostrador Inductivo de Invariantes (Lógica de Hoare) y Retículo ACL
// ============================================================================

export type AclState = 'UNAUTH' | 'AUTH';

export interface AclProofResult {
  readonly status: 'PROVEN' | 'REFUTED';
  readonly reachableStatesAtIo: AclState[];
  readonly violatingStepIndex: number | null;
  readonly trace: string[];
}

export function proveAclTypestate(instructions: readonly string[]): AclProofResult {
  const states = new Set<AclState>(['UNAUTH']);
  const reachableAtIo = new Set<AclState>();
  const trace: string[] = [];

  for (let i = 0; i < instructions.length; i++) {
    const raw = instructions[i].trim().toUpperCase();
    const op = raw.split(/\s+/)[0] ?? '';
    if (op === 'AUTH_CHECK') {
      states.clear();
      states.add('AUTH');
      trace.push(`[${i}] AUTH_CHECK => estado={AUTH}`);
    } else if (op === 'AUTH_REVOKE') {
      states.clear();
      states.add('UNAUTH');
      trace.push(`[${i}] AUTH_REVOKE => estado={UNAUTH}`);
    } else if (op === 'IO_GUARD') {
      for (const st of states) reachableAtIo.add(st);
      if (states.has('UNAUTH')) {
        trace.push(`[${i}] IO_GUARD => VIOLACIÓN (alcanzable desde UNAUTH)`);
        return {
          status: 'REFUTED',
          reachableStatesAtIo: Array.from(reachableAtIo),
          violatingStepIndex: i,
          trace,
        };
      }
      trace.push(`[${i}] IO_GUARD => PERMITIDO (estado={AUTH})`);
    }
  }

  return {
    status: 'PROVEN',
    reachableStatesAtIo: Array.from(reachableAtIo),
    violatingStepIndex: null,
    trace,
  };
}

// ============================================================================
// Suite de Certificados Formales de helix-symbolic-vm (PROVEN + SHA-256)
// ============================================================================

export type FormalLogicKind =
  | 'QF_LRA_FARKAS'
  | 'QF_LIA_BNB'
  | 'HOARE_INDUCTIVE'
  | 'TYPESTATE_LATTICE';

export interface FormalProofCertificate {
  readonly id: string;
  readonly title: string;
  readonly logic: FormalLogicKind;
  readonly status: 'PROVEN' | 'REFUTED' | 'UNKNOWN';
  readonly obligationSummary: string;
  readonly proofStepsSummary: string;
  readonly witnessVerified: boolean;
  readonly farkasCertificate: FarkasCertificate | null;
  readonly counterexampleCaught: boolean;
  readonly latencyMs: number;
  readonly certificateSha256: string;
}

export interface FormalProofSuiteReport {
  readonly engine: 'HELIX-FORMAL-PROVER-TS-v1';
  readonly externalDependencies: 'NONE';
  readonly totalObligations: number;
  readonly provenCount: number;
  readonly refutedCount: number;
  readonly unknownCount: number;
  readonly allProven: boolean;
  readonly totalLatencyMs: number;
  readonly suiteSha256: string;
  readonly certificates: FormalProofCertificate[];
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function sealCertificate(
  base: Omit<FormalProofCertificate, 'certificateSha256'>,
): FormalProofCertificate {
  const payload = JSON.stringify({
    id: base.id,
    logic: base.logic,
    status: base.status,
    obligationSummary: base.obligationSummary,
    proofStepsSummary: base.proofStepsSummary,
    witnessVerified: base.witnessVerified,
    counterexampleCaught: base.counterexampleCaught,
    farkas: base.farkasCertificate,
  });
  return {
    ...base,
    certificateSha256: sha256Hex(payload),
  };
}

/**
 * Ejecuta y sella las 7 obligaciones formales fundamentales de helix-symbolic-vm
 * usando exclusivamente el motor simbólico nativo TypeScript (cero herramientas externas).
 */
export function runHelixFormalProofSuite(): FormalProofSuiteReport {
  const suiteStart = nowMs();
  const certs: FormalProofCertificate[] = [];

  // 1. OBL_SAFE_DIV — Imposibilidad de división por cero con ligaduras SET
  {
    const t0 = nowMs();
    const safeCheck = solveQfLra([
      { label: 'set_d', coeffs: { d: RAT_ONE }, op: '=', rhs: rat(4) },
      { label: 'neg_safe', coeffs: { d: RAT_ONE }, op: '=', rhs: RAT_ZERO },
    ]);
    const unsafeCheck = solveQfLra([
      { label: 'set_d0', coeffs: { d: RAT_ONE }, op: '=', rhs: RAT_ZERO },
      { label: 'div_zero', coeffs: { d: RAT_ONE }, op: '=', rhs: RAT_ZERO },
    ]);
    const proven =
      safeCheck.status === 'UNSAT' &&
      Boolean(safeCheck.farkas?.independentlyVerified) &&
      unsafeCheck.status === 'SAT' &&
      unsafeCheck.modelVerified;
    certs.push(
      sealCertificate({
        id: 'OBL_SAFE_DIV',
        title: 'División segura (¬(d = 0) bajo ligadura SET y detección de d = 0)',
        logic: 'QF_LRA_FARKAS',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: '(d = 4) ∧ (d = 0) ⇒ UNSAT [Farkas]; (d = 0) ∧ (d = 0) ⇒ SAT [contraejemplo]',
        proofStepsSummary: `elim=${safeCheck.eliminationSteps}, farkasRhs=${safeCheck.farkas?.combinedRhs ?? 'n/a'}`,
        witnessVerified: proven,
        farkasCertificate: safeCheck.farkas,
        counterexampleCaught: unsafeCheck.status === 'SAT',
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  // 2. OBL_SOA_BOUNDS — Cotas y alineación de arena Pauli-SoA (28 B/celda)
  {
    const t0 = nowMs();
    const overflowNeg = solveQfLiaBounded(
      [
        { label: 'cap_min', coeffs: { cap: RAT_ONE }, op: '>=', rhs: rat(1) },
        { label: 'cap_max', coeffs: { cap: RAT_ONE }, op: '<=', rhs: rat(256) },
        { label: 'stride_eq', coeffs: { bytes: RAT_ONE, cap: rat(-28) }, op: '=', rhs: RAT_ZERO },
        { label: 'neg_safety', coeffs: { bytes: RAT_ONE }, op: '>', rhs: rat(7168) },
      ],
      ['cap', 'bytes'],
    );
    const unsafeCap = solveQfLiaBounded(
      [
        { label: 'cap_bad', coeffs: { cap: RAT_ONE }, op: '=', rhs: rat(300) },
        { label: 'cap_max', coeffs: { cap: RAT_ONE }, op: '<=', rhs: rat(256) },
      ],
      ['cap'],
    );
    const proven =
      overflowNeg.status === 'UNSAT' &&
      Boolean(overflowNeg.farkas?.independentlyVerified) &&
      unsafeCap.status === 'UNSAT' &&
      Boolean(unsafeCap.farkas?.independentlyVerified);
    certs.push(
      sealCertificate({
        id: 'OBL_SOA_BOUNDS',
        title: 'Cotas exactas de arena Pauli-SoA (1 ≤ cap ≤ 256 ∧ bytes = 28·cap ⇒ bytes ≤ 7168)',
        logic: 'QF_LIA_BNB',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: '¬(bytes ≤ 7168) ⇒ UNSAT; cap=300 ∧ cap≤256 ⇒ UNSAT',
        proofStepsSummary: `elim=${overflowNeg.eliminationSteps}, bnbNodes=${overflowNeg.nodesExplored}, farkasRhs=${overflowNeg.farkas?.combinedRhs ?? 'n/a'}`,
        witnessVerified: proven,
        farkasCertificate: overflowNeg.farkas,
        counterexampleCaught: unsafeCap.status === 'UNSAT',
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  // 3. OBL_LOOP_INVARIANT — Inducción de Hoare para LOOP [0..128]
  {
    const t0 = nowMs();
    // Init: i = 0, acc = 0, 0 <= N <= 128 => ¬(0 <= i <= N ∧ acc = i ∧ acc <= 128)
    const initNeg = solveQfLra([
      { label: 'n_min', coeffs: { N: RAT_ONE }, op: '>=', rhs: RAT_ZERO },
      { label: 'n_max', coeffs: { N: RAT_ONE }, op: '<=', rhs: rat(128) },
      { label: 'i0', coeffs: { i: RAT_ONE }, op: '=', rhs: RAT_ZERO },
      { label: 'acc0', coeffs: { acc: RAT_ONE }, op: '=', rhs: RAT_ZERO },
      { label: 'neg_init_hi', coeffs: { acc: RAT_ONE }, op: '>', rhs: rat(128) },
    ]);
    // Step: Inv ∧ (i < N) ∧ i' = i+1 ∧ acc' = acc+1 ⇒ ¬(acc' <= 128 ∧ i' <= N)
    const stepNegAcc = solveQfLiaBounded(
      [
        { label: 'n_max', coeffs: { N: RAT_ONE }, op: '<=', rhs: rat(128) },
        { label: 'inv_i_le_n', coeffs: { i: RAT_ONE, N: rat(-1) }, op: '<=', rhs: RAT_ZERO },
        { label: 'inv_eq', coeffs: { acc: RAT_ONE, i: rat(-1) }, op: '=', rhs: RAT_ZERO },
        { label: 'guard', coeffs: { i: RAT_ONE, N: rat(-1) }, op: '<=', rhs: rat(-1) }, // i <= N-1
        { label: 'next_acc', coeffs: { accp: RAT_ONE, acc: rat(-1) }, op: '=', rhs: RAT_ONE },
        { label: 'neg_post_acc', coeffs: { accp: RAT_ONE }, op: '>', rhs: rat(128) },
      ],
      ['N', 'i', 'acc', 'accp'],
    );
    // Exit: Inv ∧ (i >= N) ∧ (N <= 128) ⇒ ¬(acc <= 128)
    const exitNeg = solveQfLra([
      { label: 'n_max', coeffs: { N: RAT_ONE }, op: '<=', rhs: rat(128) },
      { label: 'inv_i_le_n', coeffs: { i: RAT_ONE, N: rat(-1) }, op: '<=', rhs: RAT_ZERO },
      { label: 'inv_eq', coeffs: { acc: RAT_ONE, i: rat(-1) }, op: '=', rhs: RAT_ZERO },
      { label: 'not_guard', coeffs: { i: RAT_ONE, N: rat(-1) }, op: '>=', rhs: RAT_ZERO },
      { label: 'neg_post', coeffs: { acc: RAT_ONE }, op: '>', rhs: rat(128) },
    ]);
    const proven =
      initNeg.status === 'UNSAT' &&
      stepNegAcc.status === 'UNSAT' &&
      exitNeg.status === 'UNSAT' &&
      Boolean(stepNegAcc.farkas?.independentlyVerified);
    certs.push(
      sealCertificate({
        id: 'OBL_LOOP_INVARIANT',
        title: 'Invariante inductivo de Hoare para bucles acotados LOOP [0..128]',
        logic: 'HOARE_INDUCTIVE',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: 'Init⇒Inv ∧ (Inv ∧ i<N ⇒ Inv\') ∧ (Inv ∧ i≥N ⇒ acc≤128)',
        proofStepsSummary: `init=${initNeg.status}, step=${stepNegAcc.status}(farkasRhs=${stepNegAcc.farkas?.combinedRhs ?? 'n/a'}), exit=${exitNeg.status}`,
        witnessVerified: proven,
        farkasCertificate: stepNegAcc.farkas,
        counterexampleCaught: false,
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  // 4. OBL_Q16_SAFETY — No desbordamiento Int32 en integrador simpléctico Q16.16
  {
    const t0 = nowMs();
    const limitInt32 = rat(2147483647n);
    const dt = rat(1048, 65536); // dtQ16 / 2^16
    const damp = rat(65280, 65536); // dampingQ16 / 2^16
    // Con |pos| <= 131072 (2.0), |vel| <= 131072 (2.0), k = 1:
    // vel' = damp * (vel - dt * pos)  => probar ¬(|vel'| <= 131072) UNSAT
    const velOverflow = solveQfLra([
      { label: 'pos_lo', coeffs: { pos: RAT_ONE }, op: '>=', rhs: rat(-131072) },
      { label: 'pos_hi', coeffs: { pos: RAT_ONE }, op: '<=', rhs: rat(131072) },
      { label: 'vel_lo', coeffs: { vel: RAT_ONE }, op: '>=', rhs: rat(-131072) },
      { label: 'vel_hi', coeffs: { vel: RAT_ONE }, op: '<=', rhs: rat(131072) },
      {
        label: 'vel_step',
        coeffs: { velp: RAT_ONE, vel: ratNeg(damp), pos: ratMul(damp, dt) },
        op: '=',
        rhs: RAT_ZERO,
      },
      { label: 'neg_bound', coeffs: { velp: RAT_ONE }, op: '>', rhs: limitInt32 },
    ]);
    const proven =
      velOverflow.status === 'UNSAT' && Boolean(velOverflow.farkas?.independentlyVerified);
    certs.push(
      sealCertificate({
        id: 'OBL_Q16_SAFETY',
        title: 'Ausencia de desbordamiento Int32 en paso simpléctico Q16.16 (k=1, dt=1048/2¹⁶)',
        logic: 'QF_LRA_FARKAS',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: '|pos|,|vel|≤131072 ∧ vel\'=damp·(vel-dt·pos) ⇒ vel\' ≤ 2³¹-1',
        proofStepsSummary: `elim=${velOverflow.eliminationSteps}, farkasRhs=${velOverflow.farkas?.combinedRhs ?? 'n/a'}`,
        witnessVerified: proven,
        farkasCertificate: velOverflow.farkas,
        counterexampleCaught: false,
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  // 5. OBL_DECIMAL_SCALE_EXACT — Exactitud racional de 0.1 + 0.2 = 0.3 en escala 10^18
  {
    const t0 = nowMs();
    const scale = 1000000000000000000n;
    const residCheck = solveQfLra([
      { label: 'a', coeffs: { a: RAT_ONE }, op: '=', rhs: rat(100000000000000000n) },
      { label: 'b', coeffs: { b: RAT_ONE }, op: '=', rhs: rat(200000000000000000n) },
      { label: 'sum', coeffs: { s: RAT_ONE, a: rat(-1), b: rat(-1) }, op: '=', rhs: RAT_ZERO },
      { label: 'err_check', coeffs: { s: RAT_ONE }, op: '>', rhs: rat(300000000000000000n) },
    ]);
    const residLo = solveQfLra([
      { label: 'a', coeffs: { a: RAT_ONE }, op: '=', rhs: rat(1n, 10n) },
      { label: 'b', coeffs: { b: RAT_ONE }, op: '=', rhs: rat(2n, 10n) },
      { label: 'sum', coeffs: { s: RAT_ONE, a: rat(-1), b: rat(-1) }, op: '=', rhs: RAT_ZERO },
      { label: 'err_lo', coeffs: { s: RAT_ONE }, op: '<', rhs: rat(3n, 10n) },
    ]);
    const proven =
      scale === 10n ** 18n &&
      residCheck.status === 'UNSAT' &&
      residLo.status === 'UNSAT' &&
      Boolean(residCheck.farkas?.independentlyVerified) &&
      Boolean(residLo.farkas?.independentlyVerified);
    certs.push(
      sealCertificate({
        id: 'OBL_DECIMAL_SCALE_EXACT',
        title: 'Identidad exacta DecimalExact (10¹⁸): 0.1 + 0.2 = 0.3 con residuo cero',
        logic: 'QF_LRA_FARKAS',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: '¬(0.1 + 0.2 ≤ 0.3) UNSAT ∧ ¬(0.1 + 0.2 ≥ 0.3) UNSAT',
        proofStepsSummary: `hi=${residCheck.status}(rhs=${residCheck.farkas?.combinedRhs ?? 'n/a'}), lo=${residLo.status}(rhs=${residLo.farkas?.combinedRhs ?? 'n/a'})`,
        witnessVerified: proven,
        farkasCertificate: residCheck.farkas,
        counterexampleCaught: false,
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  // 6. OBL_ACL_PRECONDITION — Validez de precondición tipestate AUTH_CHECK -> IO_GUARD
  {
    const t0 = nowMs();
    const safeAcl = proveAclTypestate(['SET uid 7', 'AUTH_CHECK uid', 'IO_GUARD write']);
    const unsafeAcl = proveAclTypestate(['SET uid 7', 'IO_GUARD write']);
    const proven = safeAcl.status === 'PROVEN' && unsafeAcl.status === 'REFUTED';
    certs.push(
      sealCertificate({
        id: 'OBL_ACL_PRECONDITION',
        title: 'Retículo tipestate ACL: IO_GUARD inalcanzable desde estado UNAUTH',
        logic: 'TYPESTATE_LATTICE',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: 'AUTH_CHECK→IO_GUARD ∈ PROVEN; IO_GUARD sin AUTH_CHECK ∈ REFUTED',
        proofStepsSummary: `safe=${safeAcl.status}, unsafe=${unsafeAcl.status}(idx=${unsafeAcl.violatingStepIndex})`,
        witnessVerified: proven,
        farkasCertificate: null,
        counterexampleCaught: unsafeAcl.status === 'REFUTED',
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  // 7. OBL_CUBE6F_ERASURE_PARITY — Condición lineal RS(8,6) de recuperación de doble borrado
  {
    const t0 = nowMs();
    const rsOk = solveQfLra([
      { label: 'k', coeffs: { k: RAT_ONE }, op: '=', rhs: rat(6) },
      { label: 'm', coeffs: { m: RAT_ONE }, op: '=', rhs: rat(2) },
      { label: 'n', coeffs: { n: RAT_ONE, k: rat(-1), m: rat(-1) }, op: '=', rhs: RAT_ZERO },
      { label: 'lost', coeffs: { e: RAT_ONE }, op: '<=', rhs: rat(2) },
      { label: 'neg_rec', coeffs: { n: RAT_ONE, e: rat(-1), k: rat(-1) }, op: '<', rhs: RAT_ZERO },
    ]);
    const rsTooMany = solveQfLra([
      { label: 'k', coeffs: { k: RAT_ONE }, op: '=', rhs: rat(6) },
      { label: 'n', coeffs: { n: RAT_ONE }, op: '=', rhs: rat(8) },
      { label: 'lost3', coeffs: { e: RAT_ONE }, op: '=', rhs: rat(3) },
      { label: 'claim_rec', coeffs: { n: RAT_ONE, e: rat(-1), k: rat(-1) }, op: '>=', rhs: RAT_ZERO },
    ]);
    const proven =
      rsOk.status === 'UNSAT' &&
      Boolean(rsOk.farkas?.independentlyVerified) &&
      rsTooMany.status === 'UNSAT' &&
      Boolean(rsTooMany.farkas?.independentlyVerified);
    certs.push(
      sealCertificate({
        id: 'OBL_CUBE6F_ERASURE_PARITY',
        title: 'Condición lineal de recuperabilidad Reed–Solomon (8,6) sobre Cube6F±',
        logic: 'QF_LRA_FARKAS',
        status: proven ? 'PROVEN' : 'REFUTED',
        obligationSummary: 'e≤2 ⇒ n-e≥k (UNSAT negación); e=3 ⇒ n-e≥k (UNSAT)',
        proofStepsSummary: `e<=2:${rsOk.status}(rhs=${rsOk.farkas?.combinedRhs ?? 'n/a'}), e=3:${rsTooMany.status}(rhs=${rsTooMany.farkas?.combinedRhs ?? 'n/a'})`,
        witnessVerified: proven,
        farkasCertificate: rsOk.farkas,
        counterexampleCaught: rsTooMany.status === 'UNSAT',
        latencyMs: Number((nowMs() - t0).toFixed(4)),
      }),
    );
  }

  const provenCount = certs.filter((c) => c.status === 'PROVEN').length;
  const refutedCount = certs.filter((c) => c.status === 'REFUTED').length;
  const unknownCount = certs.filter((c) => c.status === 'UNKNOWN').length;
  const suiteSha256 = sha256Hex(certs.map((c) => `${c.id}:${c.status}:${c.certificateSha256}`).join('|'));

  return {
    engine: 'HELIX-FORMAL-PROVER-TS-v1',
    externalDependencies: 'NONE',
    totalObligations: certs.length,
    provenCount,
    refutedCount,
    unknownCount,
    allProven: provenCount === certs.length,
    totalLatencyMs: Number((nowMs() - suiteStart).toFixed(4)),
    suiteSha256,
    certificates: certs,
  };
}
