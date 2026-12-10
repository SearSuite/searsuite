/** Creates an independent generator of keys such as `name$` and `name$1`. */
export function createKeyGenerator(): (name: string) => string {
  const counts: Record<string, number | undefined> = Object.create(null);
  return (name: string): string => {
    const index = counts[name] ?? 0;
    counts[name] = index + 1;
    return index === 0 ? `${name}$` : `${name}$${index}`;
  };
}
