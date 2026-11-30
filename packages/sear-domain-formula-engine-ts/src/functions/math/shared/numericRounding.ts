export function normalizeNearInteger(value: number): number {
  const nearest = Math.round(value);
  if (nearest === 0) return value;
  return Math.abs(value - nearest) <= Number.EPSILON * Math.max(1, Math.abs(value)) * 2
    ? nearest : value;
}

export function roundHalfAwayFromZero(value: number, digits: number): number {
  const factor = 10 ** digits;
  if (factor === 0) return 0;
  if (!Number.isFinite(factor)) return value;
  if (!Number.isFinite(value * factor)) return value;
  const scaled = Math.abs(value) * factor;
  const half = Math.floor(scaled) + 0.5;
  const tolerance = Math.min(1e-10, Number.EPSILON * Math.max(1, scaled) * 2);
  const rounded = Math.abs(scaled - half) <= tolerance ? Math.round(half) : Math.round(scaled);
  return (Math.sign(value) * rounded) / factor;
}

export function roundAwayFromZero(value: number, digits: number): number {
  const factor = 10 ** digits;
  if (factor === 0) return 0;
  if (!Number.isFinite(factor)) return value;
  if (!Number.isFinite(value * factor)) return value;
  return (Math.sign(value) * Math.ceil(normalizeNearInteger(Math.abs(value) * factor))) / factor;
}

export function truncateAwayFromZero(value: number, digits: number): number {
  const factor = 10 ** digits;
  if (factor === 0) return 0;
  if (!Number.isFinite(factor)) return value;
  return (Math.sign(value) * Math.floor(Math.abs(value) * factor)) / factor;
}
