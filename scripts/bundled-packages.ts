// The packages an esbuild bundle inlined, read from its metafile's input paths. Used by
// scripts/build-capture.ts to put each package's licence at the top of capture-styles.cjs.

/**
 * The packages a bundle inlined, by name, with the folder each was read from. Paths may use either
 * separator, so a build on Windows finds the same packages.
 */
export function packagesOf(inputs: string[]): Map<string, string> {
  const found = new Map<string, string>();
  for (const path of inputs) {
    const last = [...path.matchAll(/node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)[\\/]/g)].at(-1);
    const name = last?.[1]?.replaceAll('\\', '/');
    if (last && name && !found.has(name))
      found.set(name, path.slice(0, (last.index ?? 0) + last[0].length));
  }
  return new Map([...found].sort(([a], [b]) => a.localeCompare(b)));
}
