/** Computes the non-negative greatest common divisor of two safe integers. */
export function gcd(left: number, right: number): number {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) {
    throw new RangeError('GCD requires safe integers.');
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
