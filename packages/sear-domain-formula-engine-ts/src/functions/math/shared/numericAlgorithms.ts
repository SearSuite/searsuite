/** Returns the factorial of a non-negative integer, or null on overflow. */
export function factorial(value: number): number | null {
  if (!Number.isInteger(value) || value < 0 || value > 170) return null;
  let result = 1;
  for (let factor = 2; factor <= value; factor++) result *= factor;
  return result;
}

/** Interpolates between finite endpoints, avoiding overflow when they have opposite signs. */
export function interpolate(lower: number, upper: number, fraction: number): number {
  const difference = upper - lower;
  return Number.isFinite(difference) ? lower + fraction * difference : lower * (1 - fraction) + upper * fraction;
}

/** Computes the selected percentile of a sample, returning null outside its domain. */
export function percentile(values: readonly number[], fraction: number | undefined, exclusive: boolean): number | null {
  if (fraction === undefined || !Number.isFinite(fraction) || fraction < 0 || fraction > 1 || values.length === 0) {
    return null;
  }
  const ordered = [...values].sort((left, right) => left - right);
  const index = exclusive ? fraction * (ordered.length + 1) - 1 : fraction * (ordered.length - 1);
  if (index < 0 || index > ordered.length - 1) return null;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  return interpolate(ordered[lower]!, ordered[upper]!, index - lower);
}
