/*
 * JavaScript lets functions such as Math.sin differ slightly between computers, which would make the
 * same seed give different worlds. These versions use only operations with an exactly defined result:
 * + - * / and Math.sqrt.
 *
 * exp, log, sin, cos and atan are adapted from fdlibm, which carries this notice:
 *
 *   Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.
 *
 *   Developed at SunSoft, a Sun Microsystems, Inc. business.
 *   Permission to use, copy, modify, and distribute this
 *   software is freely granted, provided that this notice
 *   is preserved.
 */

const view = new DataView(new ArrayBuffer(8));

const LN2_HIGH = 6.9314718036912381649e-1;
const LN2_LOW = 1.90821492927058770002e-10;

/** 2 to a whole power from -1022 to 1023. */
function powerOfTwo(exponent: number): number {
  view.setUint32(0, (exponent + 1023) << 20);
  view.setUint32(4, 0);
  return view.getFloat64(0);
}

export function exp(x: number): number {
  if (Number.isNaN(x)) return NaN;
  if (x > 7.09782712893383973096e2) return Infinity;
  if (x < -7.4513321910194110842e2) return 0;

  // x = k * ln(2) + r, where r is small.
  const k = Math.round(1.442695040888963387 * x);
  const high = x - k * LN2_HIGH;
  const low = k * LN2_LOW;
  const r = high - low;
  const t = r * r;
  const c =
    r -
    t *
      (1.66666666666666019037e-1 +
        t *
          (-2.77777777770155933842e-3 +
            t *
              (6.61375632143793436117e-5 +
                t * (-1.6533902205465251539e-6 + t * 4.13813679705723846039e-8))));
  const y = 1 - (low - (r * c) / (2 - c) - high);

  if (k > 1023) return y * 2 * powerOfTwo(k - 1);
  if (k < -1021) return y * powerOfTwo(k + 1000) * powerOfTwo(-1000);
  return y * powerOfTwo(k);
}

/** The natural logarithm. */
export function log(x: number): number {
  if (Number.isNaN(x) || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;

  // x = 2^k * (1 + f), where 1 + f is between sqrt(1/2) and sqrt(2).
  let k = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 0x40000000000000;
    k = -54;
  }
  view.setFloat64(0, x);
  const top = view.getUint32(0);
  k += (top >>> 20) - 1023;
  view.setUint32(0, (top & 0xfffff) | 0x3ff00000);
  let m = view.getFloat64(0);
  if (m > Math.SQRT2) {
    m /= 2;
    k += 1;
  }
  const f = m - 1;
  const s = f / (2 + f);
  const z = s * s;
  const r =
    z *
    (6.66666666666673513e-1 +
      z *
        (3.999999999940941908e-1 +
          z *
            (2.857142874366239149e-1 +
              z *
                (2.222219843214978396e-1 +
                  z *
                    (1.818357216161805012e-1 +
                      z * (1.531383769920937332e-1 + z * 1.479819860511658591e-1))))));
  const half = 0.5 * f * f;
  return k * LN2_HIGH - (half - (s * (half + r) + k * LN2_LOW) - f);
}

/**
 * `x` to the power `y`. Small whole powers use multiplication. Others use exp and log, and lose a
 * little accuracy when the result is very large or very small.
 */
export function pow(x: number, y: number): number {
  if (y === 0) return 1;
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (Number.isInteger(y) && Math.abs(y) <= 64) {
    let result = 1;
    let factor = x;
    for (let n = Math.abs(y); n > 0; n = Math.floor(n / 2)) {
      if (n % 2 === 1) result *= factor;
      factor *= factor;
    }
    return y < 0 ? 1 / result : result;
  }
  if (x < 0) {
    if (!Number.isInteger(y)) return NaN;
    const size = pow(-x, y);
    return y % 2 === 0 ? size : -size;
  }
  if (x === 1) return 1;
  return exp(y * log(x));
}

export function sin(x: number): number {
  const { quarter, high, low } = reduceAngle(x);
  if (quarter === 0) return sinNearZero(high, low);
  if (quarter === 1) return cosNearZero(high, low);
  if (quarter === 2) return -sinNearZero(high, low);
  return -cosNearZero(high, low);
}

export function cos(x: number): number {
  const { quarter, high, low } = reduceAngle(x);
  if (quarter === 0) return cosNearZero(high, low);
  if (quarter === 1) return -sinNearZero(high, low);
  if (quarter === 2) return -cosNearZero(high, low);
  return sinNearZero(high, low);
}

/** Splits an angle into quarter turns and a remainder of at most an eighth of a turn. */
function reduceAngle(x: number): { quarter: number; high: number; low: number } {
  // Beyond this the remainder loses accuracy. An angle this large is a mistake in the caller.
  if (!(Math.abs(x) <= 1_000_000)) throw new RangeError(`${x} is not a usable angle`);
  if (Math.abs(x) <= Math.PI / 4) return { quarter: 0, high: x, low: 0 };
  const n = Math.round(x * 6.36619772367581382433e-1);
  // Pi / 2 in three parts. The products with the first two are exact.
  const first = x - n * 1.57079632673412561417;
  const second = n * 6.0771005063039659766e-11;
  const r = first - second;
  const w = n * 2.02226624879595063154e-21 - (first - r - second);
  const high = r - w;
  return { quarter: n & 3, high, low: r - high - w };
}

function sinNearZero(x: number, low: number): number {
  const z = x * x;
  const v = z * x;
  const r =
    8.33333333332248946124e-3 +
    z *
      (-1.98412698298579493134e-4 +
        z *
          (2.75573137070700676789e-6 +
            z * (-2.50507602534068634195e-8 + z * 1.58969099521155010221e-10)));
  return x - (z * (0.5 * low - v * r) - low - v * -1.66666666666666324348e-1);
}

function cosNearZero(x: number, low: number): number {
  const z = x * x;
  const r =
    z *
    (4.16666666666666019037e-2 +
      z *
        (-1.38888888888741095749e-3 +
          z *
            (2.48015872894767294178e-5 +
              z *
                (-2.75573143513906633035e-7 +
                  z * (2.0875723212981748279e-9 + z * -1.13596475577881948265e-11)))));
  const half = 0.5 * z;
  const w = 1 - half;
  return w + (1 - w - half + (z * r - x * low));
}

const ATAN_HIGH = [
  4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1,
  1.570796326794896558,
] as const;
const ATAN_LOW = [
  2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17,
  6.12323399573676603587e-17,
] as const;

export function atan(x: number): number {
  if (x < 0) return -atan(-x);
  if (x < 0.4375) return x - x * atanSeries(x);
  let part: 0 | 1 | 2 | 3;
  if (x < 0.6875) {
    part = 0;
    x = (2 * x - 1) / (2 + x);
  } else if (x < 1.1875) {
    part = 1;
    x = (x - 1) / (x + 1);
  } else if (x < 2.4375) {
    part = 2;
    x = (x - 1.5) / (1 + 1.5 * x);
  } else {
    part = 3;
    x = -1 / x;
  }
  return ATAN_HIGH[part] - (x * atanSeries(x) - ATAN_LOW[part] - x);
}

function atanSeries(x: number): number {
  const z = x * x;
  return (
    z *
    (3.33333333333329318027e-1 +
      z *
        (-1.99999999998764832476e-1 +
          z *
            (1.42857142725034663711e-1 +
              z *
                (-1.1111110405462355788e-1 +
                  z *
                    (9.09088713343650656196e-2 +
                      z *
                        (-7.69187620504482999495e-2 +
                          z *
                            (6.66107313738753120669e-2 +
                              z *
                                (-5.83357013379057348645e-2 +
                                  z *
                                    (4.97687799461593236017e-2 +
                                      z *
                                        (-3.6531572744216915527e-2 +
                                          z * 1.62858201153657823623e-2))))))))))
  );
}

/** The angle from the x axis to the point (x, y), from -pi to pi. */
export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) return NaN;
  if (y === 0) return x > 0 || Object.is(x, 0) ? y : Object.is(y, 0) ? Math.PI : -Math.PI;
  const up = y > 0 ? 1 : -1;
  if (x === 0) return (up * Math.PI) / 2;
  if (Math.abs(y) === Infinity && Math.abs(x) === Infinity) {
    return (up * (x > 0 ? 1 : 3) * Math.PI) / 4;
  }
  const angle = atan(Math.abs(y / x));
  return up * (x > 0 ? angle : Math.PI - (angle - 1.2246467991473531772e-16));
}

/** The length of the vector (x, y). It is meant for map distances, not extreme values. */
export function hypot(x: number, y: number): number {
  return Math.sqrt(x * x + y * y);
}
