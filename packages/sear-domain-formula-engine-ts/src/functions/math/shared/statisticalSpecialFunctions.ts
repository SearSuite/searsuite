import { factorial } from './numericAlgorithms';

const PI2 = Math.PI * 2;
const EPSILON = 1e-12;

/** Computes the natural logarithm of the beta function. */
export function betaLog(a: number, b: number): number {
  const smallInteger =
    Number.isInteger(a) && a >= 1 && a <= 16 ? a : Number.isInteger(b) && b >= 1 && b <= 16 ? b : undefined;
  if (smallInteger !== undefined) {
    const other = smallInteger === a ? b : a;
    let result = 0;
    for (let index = 2; index < smallInteger; index++) result += Math.log(index);
    for (let index = 0; index < smallInteger; index++) result -= Math.log(other + index);
    return result;
  }
  return logGamma(a) + logGamma(b) - logGamma(a + b);
}

/** Computes the natural logarithm of gamma on its numeric domain. */
export function logGamma(value: number): number {
  if (value <= 0 && Math.abs(value - Math.round(value)) < EPSILON) return Number.POSITIVE_INFINITY;
  if (value < 0.5) return Math.log(Math.PI) - Math.log(Math.sin(Math.PI * value)) - logGamma(1 - value);
  const coefficients = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
    -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
  ];
  let x = 0.9999999999998099;
  const shifted = value - 1;
  for (let index = 0; index < coefficients.length; index++) x += coefficients[index]! / (shifted + index + 1);
  const t = shifted + coefficients.length - 0.5;
  return 0.5 * Math.log(PI2) + (shifted + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Computes gamma, returning null when the result is invalid or unrepresentable. */
export function gamma(value: number): number | null {
  if (value <= 0 && Number.isInteger(value)) return null;
  if (Number.isInteger(value) && value <= 171) {
    return factorial(value - 1);
  }
  const nearestInteger = Math.round(value);
  const sinPi = Math.sin(Math.PI * (value - nearestInteger)) * (nearestInteger % 2 === 0 ? 1 : -1);
  const result = value < 0 ? Math.PI / (sinPi * Math.exp(logGamma(1 - value))) : Math.exp(logGamma(value));
  return Number.isFinite(result) ? result : null;
}

function logGammaSeriesFactor(shape: number, value: number): number {
  if (shape < 128) return -value + shape * Math.log(value) - logGamma(shape);
  const relative = (value - shape) / shape;
  let log1pmx = Math.log1p(relative) - relative;
  if (Math.abs(relative) < 0.1) {
    log1pmx = 0;
    let term = (-relative * relative) / 2;
    for (let order = 2; order < 64; order++) {
      log1pmx += term;
      if (Math.abs(term) < 1e-19) break;
      term *= (-relative * order) / (order + 1);
    }
  }
  const reciprocal = 1 / shape;
  const correction = reciprocal / 12 - reciprocal ** 3 / 360 + reciprocal ** 5 / 1260;
  return shape * log1pmx + 0.5 * Math.log(shape / PI2) - correction;
}

/** Computes the lower regularized incomplete gamma function. */
export function regularizedGammaP(shape: number, value: number): number {
  if (value <= 0) return 0;
  if (value >= shape + 1) return 1 - regularizedGammaQ(shape, value);
  let sum = 1 / shape;
  let term = sum;
  for (let index = 1; index < 10000; index++) {
    term *= value / (shape + index);
    sum += term;
    if (Math.abs(term) < Math.abs(sum) * 1e-14) break;
  }
  return sum * Math.exp(logGammaSeriesFactor(shape, value));
}

/** Computes the upper regularized incomplete gamma function. */
export function regularizedGammaQ(shape: number, value: number): number {
  if (value <= 0) return 1;
  if (value < shape + 1) return 1 - regularizedGammaP(shape, value);
  let b = value + 1 - shape;
  let c = 1 / 1e-300;
  let d = 1 / b;
  let h = d;
  for (let index = 1; index < 1000; index++) {
    const an = -index * (index - shape);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 1e-14) break;
  }
  return Math.exp(logGammaSeriesFactor(shape, value)) * h;
}

function betaContinuedFraction(a: number, b: number, x: number): number {
  const maxIterations = 200;
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < tiny) d = tiny;
  d = 1 / d;
  let h = d;
  for (let index = 1; index <= maxIterations; index++) {
    const m2 = 2 * index;
    let numerator = (index * (b - index) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + numerator * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + numerator / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    h *= d * c;
    numerator = (-(a + index) * (a + b + index) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + numerator * d;
    if (Math.abs(d) < tiny) d = tiny;
    c = 1 + numerator / c;
    if (Math.abs(c) < tiny) c = tiny;
    d = 1 / d;
    const delta = d * c;
    h *= delta;
    if (Math.abs(delta - 1) < 3e-14) break;
  }
  return h;
}

/** Computes the regularized incomplete beta function. */
export function regularizedBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(a * Math.log(x) + b * Math.log1p(-x) - betaLog(a, b));
  if (x < (a + 1) / (a + b + 2)) return (front * betaContinuedFraction(a, b, x)) / a;
  return 1 - (front * betaContinuedFraction(b, a, 1 - x)) / b;
}
