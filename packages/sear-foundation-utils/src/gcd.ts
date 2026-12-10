import { SearError } from '@searsuite/sear-foundation-error';

/** Computes the non-negative greatest common divisor of two safe integers. */
export function gcd(left: number, right: number): number {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    throw new SearError('GCD requires safe integers.', { left, right });
  }
  left = Math.abs(left);
  right = Math.abs(right);
  while (right !== 0) {
    const remainder = left % right;
    left = right;
    right = remainder;
  }
  return left;
}
