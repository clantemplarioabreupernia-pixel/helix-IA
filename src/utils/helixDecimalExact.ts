/**
 * Capa de Aritmética Decimal Exacta (BigInt, escala fija 10^18, cero IEEE-754).
 *
 * Política de convivencia con Q16.16:
 * - Sustituye a Q16.16 en contabilidad/finanzas exactas, razones decimales exactas
 *   (0.1 + 0.2 === 0.3 sin error binario), contratos legales/comisiones y auditoría.
 * - Convive con Q16.16 en los bucles internos SIMD/WebGL2/WASM/SoA (28 B/celda),
 *   donde los carriles Int32 de 32 bits son obligatorios para cero asignaciones GC.
 */

export const DEC_SCALE_DIGITS = 18;
export const DEC_SCALE = 10n ** BigInt(DEC_SCALE_DIGITS);
export const Q16_SCALE = 65536n;

export type DecimalRoundingMode = 'HALF_EVEN' | 'TRUNC_ZERO' | 'FLOOR';

export interface DecimalExact {
  /** Valor entero escalado: valor_real = value / 10^18 */
  readonly value: bigint;
  readonly scaleDigits: 18;
}

export function dec(value: bigint): DecimalExact {
  return { value, scaleDigits: 18 };
}

export function decFromInt(n: number | bigint): DecimalExact {
  const bi = typeof n === 'bigint' ? n : BigInt(Math.trunc(n));
  return { value: bi * DEC_SCALE, scaleDigits: 18 };
}

export function decFromString(input: string): DecimalExact {
  const s = input.trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(s)) {
    throw new Error(`DecimalExact: formato inválido "${input}".`);
  }
  const neg = s.startsWith('-');
  const unsigned = s.replace(/^[+-]/, '');
  const [intPart, fracRaw = ''] = unsigned.split('.');
  if (fracRaw.length > DEC_SCALE_DIGITS) {
    throw new Error(
      `DecimalExact: "${input}" excede la escala máxima fija de ${DEC_SCALE_DIGITS} dígitos.`,
    );
  }
  const fracPart = fracRaw.padEnd(DEC_SCALE_DIGITS, '0');
  const mag = BigInt(intPart) * DEC_SCALE + BigInt(fracPart);
  return { value: neg && mag !== 0n ? -mag : mag, scaleDigits: 18 };
}

export function decToString(d: DecimalExact, trimTrailingZeros = true): string {
  const neg = d.value < 0n;
  const abs = neg ? -d.value : d.value;
  const intPart = abs / DEC_SCALE;
  let fracPart = (abs % DEC_SCALE).toString().padStart(DEC_SCALE_DIGITS, '0');
  if (trimTrailingZeros) {
    fracPart = fracPart.replace(/0+$/, '');
  }
  const sign = neg ? '-' : '';
  return fracPart.length > 0 ? `${sign}${intPart}.${fracPart}` : `${sign}${intPart}`;
}

function divRoundBigInt(num: bigint, den: bigint, mode: DecimalRoundingMode): bigint {
  if (den === 0n) {
    throw new Error('DecimalExact: división por cero.');
  }
  const sameSign = (num >= 0n) === (den >= 0n);
  const absNum = num < 0n ? -num : num;
  const absDen = den < 0n ? -den : den;
  const q = absNum / absDen;
  const r = absNum % absDen;

  if (r === 0n) {
    return sameSign ? q : -q;
  }

  if (mode === 'TRUNC_ZERO') {
    return sameSign ? q : -q;
  }

  if (mode === 'FLOOR') {
    return sameSign ? q : -(q + 1n);
  }

  // HALF_EVEN (redondeo bancario determinista IEEE/contable)
  const twiceR = r * 2n;
  let roundedAbs = q;
  if (twiceR > absDen) {
    roundedAbs = q + 1n;
  } else if (twiceR === absDen && (q & 1n) === 1n) {
    roundedAbs = q + 1n;
  }
  return sameSign ? roundedAbs : -roundedAbs;
}

export function decAdd(a: DecimalExact, b: DecimalExact): DecimalExact {
  return dec(a.value + b.value);
}

export function decSub(a: DecimalExact, b: DecimalExact): DecimalExact {
  return dec(a.value - b.value);
}

export function decMul(
  a: DecimalExact,
  b: DecimalExact,
  mode: DecimalRoundingMode = 'HALF_EVEN',
): DecimalExact {
  return dec(divRoundBigInt(a.value * b.value, DEC_SCALE, mode));
}

export function decDiv(
  a: DecimalExact,
  b: DecimalExact,
  mode: DecimalRoundingMode = 'HALF_EVEN',
): DecimalExact {
  return dec(divRoundBigInt(a.value * DEC_SCALE, b.value, mode));
}

/**
 * Convierte exactamente desde Q16.16 (int32: q / 65536) hacia DecimalExact (10^18).
 * Regla: d = round_mode((q * 10^18) / 65536).
 */
export function q16ToDec(q16: number, mode: DecimalRoundingMode = 'HALF_EVEN'): DecimalExact {
  const q = BigInt(q16 | 0);
  return dec(divRoundBigInt(q * DEC_SCALE, Q16_SCALE, mode));
}

/**
 * Convierte desde DecimalExact (10^18) hacia Q16.16 (int32 saturado/acotado).
 * Regla: q = round_mode((d * 65536) / 10^18).
 */
export function decToQ16(d: DecimalExact, mode: DecimalRoundingMode = 'HALF_EVEN'): number {
  const q = divRoundBigInt(d.value * Q16_SCALE, DEC_SCALE, mode);
  const MIN_I32 = -2147483648n;
  const MAX_I32 = 2147483647n;
  if (q < MIN_I32 || q > MAX_I32) {
    throw new Error(`DecimalExact: valor ${decToString(d)} fuera de rango Int32 Q16.16.`);
  }
  return Number(q);
}

export interface DecimalParityVectorResult {
  addExactStr: string;
  mulExactStr: string;
  divExactStr: string;
  fromQ16PosStr: string;
  roundTripQ16Pos: number;
  scaledDigestHex: string;
}

/**
 * Vector canónico de paridad cruzada (TS === C99 === Python 3) sin IEEE-754:
 * - a = 0.1, b = 0.2 -> a + b === 0.3
 * - mul = (123.456789 * 987.654321) HALF_EVEN
 * - div = (1 / 3) HALF_EVEN
 * - q16Pos = -27864 -> dec -> q16 === -27864
 */
export function runDecimalParityVector(): DecimalParityVectorResult {
  const a = decFromString('0.1');
  const b = decFromString('0.2');
  const sum = decAdd(a, b);
  const mul = decMul(decFromString('123.456789'), decFromString('987.654321'), 'HALF_EVEN');
  const div = decDiv(decFromString('1'), decFromString('3'), 'HALF_EVEN');
  const posDec = q16ToDec(-27864, 'HALF_EVEN');
  const posRt = decToQ16(posDec, 'HALF_EVEN');

  // Digest FNV-1a 64-bit determinista sobre los enteros escalados como texto decimal
  const canonical = `${sum.value}|${mul.value}|${div.value}|${posDec.value}|${posRt}`;
  let h = 0xcbf29ce484222325n;
  const p64 = 0x100000001b3n;
  const mask64 = 0xffffffffffffffffn;
  for (let i = 0; i < canonical.length; i++) {
    h = ((h ^ BigInt(canonical.charCodeAt(i))) * p64) & mask64;
  }

  return {
    addExactStr: decToString(sum),
    mulExactStr: decToString(mul),
    divExactStr: decToString(div),
    fromQ16PosStr: decToString(posDec),
    roundTripQ16Pos: posRt,
    scaledDigestHex: `0x${h.toString(16).padStart(16, '0')}`,
  };
}

/**
 * Emite el programa C99 autónomo (sin float/double, usa unsigned __int128 / __int128)
 * que reproduce exactamente runDecimalParityVector().
 */
export function emitDecimalParityC99(): string {
  return `#include <stdio.h>
#include <stdint.h>

typedef __int128 i128;
typedef unsigned __int128 u128;
static const i128 DEC_SCALE = (i128)1000000000000000000LL;
static const u128 DEC_SCALE_U = (u128)1000000000000000000ULL;
static const i128 Q16_SCALE = (i128)65536LL;

static i128 div_half_even_u128(u128 anum, u128 aden, int same) {
    u128 q = anum / aden;
    u128 r = anum % aden;
    if (r != 0) {
        u128 tr = r * 2;
        if (tr > aden || (tr == aden && (q & 1) == 1)) q += 1;
    }
    return same ? (i128)q : -(i128)q;
}

static i128 div_half_even(i128 num, i128 den) {
    int same = ((num >= 0) == (den >= 0));
    u128 anum = num < 0 ? (u128)(-(num + 1)) + 1 : (u128)num;
    u128 aden = den < 0 ? (u128)(-(den + 1)) + 1 : (u128)den;
    return div_half_even_u128(anum, aden, same);
}

/* Multiplicación exacta de 256 bits (a * b) / DEC_SCALE con redondeo HALF_EVEN */
static void mul_u128_to_u256(u128 a, u128 b, uint64_t out[4]) {
    uint64_t al[2] = { (uint64_t)a, (uint64_t)(a >> 64) };
    uint64_t bl[2] = { (uint64_t)b, (uint64_t)(b >> 64) };
    out[0] = out[1] = out[2] = out[3] = 0;
    for (int i = 0; i < 2; i++) {
        u128 carry = 0;
        for (int j = 0; j < 2; j++) {
            u128 cur = (u128)out[i + j] + (u128)al[i] * (u128)bl[j] + carry;
            out[i + j] = (uint64_t)cur;
            carry = cur >> 64;
        }
        int k = i + 2;
        while (carry > 0 && k < 4) {
            u128 cur = (u128)out[k] + carry;
            out[k] = (uint64_t)cur;
            carry = cur >> 64;
            k++;
        }
    }
}

static i128 mul_dec_half_even(i128 a, i128 b) {
    int same = ((a >= 0) == (b >= 0));
    u128 ua = a < 0 ? (u128)(-(a + 1)) + 1 : (u128)a;
    u128 ub = b < 0 ? (u128)(-(b + 1)) + 1 : (u128)b;
    uint64_t p[4];
    mul_u128_to_u256(ua, ub, p);
    /* División larga de 256 bits entre DEC_SCALE_U (60 bits < 2^64) */
    uint64_t d = (uint64_t)DEC_SCALE_U;
    uint64_t q[4] = {0, 0, 0, 0};
    u128 rem = 0;
    for (int i = 3; i >= 0; i--) {
        u128 cur = (rem << 64) | (u128)p[i];
        q[i] = (uint64_t)(cur / d);
        rem = cur % d;
    }
    u128 quot = ((u128)q[1] << 64) | (u128)q[0];
    if (rem != 0) {
        u128 tr = rem * 2;
        if (tr > d || (tr == d && (quot & 1) == 1)) quot += 1;
    }
    return same ? (i128)quot : -(i128)quot;
}

static void i128_to_str(i128 v, char *buf) {
    char tmp[64];
    int i = 0, neg = v < 0;
    if (v == 0) { buf[0] = '0'; buf[1] = '\\0'; return; }
    u128 u = neg ? (u128)(-(v + 1)) + 1 : (u128)v;
    while (u > 0) { tmp[i++] = (char)('0' + (u % 10)); u /= 10; }
    int pos = 0;
    if (neg) buf[pos++] = '-';
    while (i > 0) buf[pos++] = tmp[--i];
    buf[pos] = '\\0';
}

int main(void) {
    i128 a = (i128)100000000000000000LL;
    i128 b = (i128)200000000000000000LL;
    i128 sum = a + b;
    i128 x = (i128)123456789LL * (i128)1000000000000LL;
    i128 y = (i128)987654321LL * (i128)1000000000000LL;
    i128 mul = mul_dec_half_even(x, y);
    /* División exacta (1 / 3) * DEC_SCALE con redondeo HALF_EVEN sin desbordar __int128 */
    i128 div = div_half_even_u128(DEC_SCALE_U, 3ULL, 1);
    i128 pos_dec = div_half_even((i128)(-27864) * DEC_SCALE, Q16_SCALE);
    int32_t pos_rt = (int32_t)div_half_even(pos_dec * Q16_SCALE, DEC_SCALE);

    char s1[64], s2[64], s3[64], s4[64], canon[256];
    i128_to_str(sum, s1);
    i128_to_str(mul, s2);
    i128_to_str(div, s3);
    i128_to_str(pos_dec, s4);
    int n = snprintf(canon, sizeof(canon), "%s|%s|%s|%s|%d", s1, s2, s3, s4, pos_rt);

    uint64_t h = 0xcbf29ce484222325ULL;
    for (int i = 0; i < n; i++) {
        h ^= (uint64_t)(unsigned char)canon[i];
        h *= 0x100000001b3ULL;
    }
    printf("DEC_SUM=%s DEC_MUL=%s DEC_DIV=%s POS_DEC=%s POS_RT=%d DEC_FNV1A=0x%016llx\\n",
           s1, s2, s3, s4, pos_rt, (unsigned long long)h);
    return 0;
}
`;
}

/**
 * Emite el programa Python 3 autónomo (solo int exacto, cero float)
 * que reproduce exactamente runDecimalParityVector().
 */
export function emitDecimalParityPython(): string {
  return `DEC_SCALE = 10 ** 18
Q16_SCALE = 65536

def div_half_even(num: int, den: int) -> int:
    same = (num >= 0) == (den >= 0)
    anum, aden = abs(num), abs(den)
    q, r = divmod(anum, aden)
    if r != 0:
        tr = r * 2
        if tr > aden or (tr == aden and (q & 1) == 1):
            q += 1
    return q if same else -q

a = 100000000000000000
b = 200000000000000000
s = a + b
x = 123456789 * (10 ** 12)
y = 987654321 * (10 ** 12)
m = div_half_even(x * y, DEC_SCALE)
d = div_half_even(DEC_SCALE * DEC_SCALE, 3 * DEC_SCALE)
pos_dec = div_half_even(-27864 * DEC_SCALE, Q16_SCALE)
pos_rt = div_half_even(pos_dec * Q16_SCALE, DEC_SCALE)
canon = f"{s}|{m}|{d}|{pos_dec}|{pos_rt}"
h = 0xcbf29ce484222325
for ch in canon:
    h = ((h ^ ord(ch)) * 0x100000001b3) & 0xffffffffffffffff
print(f"DEC_SUM={s} DEC_MUL={m} DEC_DIV={d} POS_DEC={pos_dec} POS_RT={pos_rt} DEC_FNV1A=0x{h:016x}")
`;
}
