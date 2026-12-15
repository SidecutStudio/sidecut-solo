// Compares two decoded screenshots pixel by pixel. Pure: the caller decodes the images (a PNG
// library, a canvas) and hands over RGBA bytes. Images that can't be compared (no pixels, a
// different size) are "unknown" with the reason, never a pass or a fail. From Reference Rebuild's
// compare-images.

export interface DecodedImage {
  width: number;
  height: number;
  /** RGBA, four bytes per pixel, row by row. */
  data: Uint8Array | Uint8ClampedArray;
}

export type ImageComparison =
  | { status: 'unknown'; reason: string }
  | {
      status: 'measured';
      width: number;
      height: number;
      /** Channel difference below which a person rarely notices a change. */
      faintThreshold: number;
      /** Share of pixels that differ at all, in percent to four decimals. */
      changedPercent: number;
      /** Share of pixels that differ beyond the faint threshold. */
      beyondFaintPercent: number;
      /** Mean absolute difference per colour channel, 0 to 255. */
      meanChannelError: number;
      /** The smallest box holding every changed pixel, or null when none changed. */
      differenceBox: { left: number; top: number; right: number; bottom: number } | null;
      /** With `diff: true`: changed pixels red over a dimmed copy of the first image, as RGBA. */
      diff?: Uint8ClampedArray;
    };

export const faintThreshold = 8;

const round = (value: number) => Math.round(value * 10_000) / 10_000;

export function compareImages(
  a: DecodedImage,
  b: DecodedImage,
  options: { diff?: boolean } = {},
): ImageComparison {
  if (!a.width || !a.height || !b.width || !b.height)
    return { status: 'unknown', reason: 'an image has no pixels' };
  if (a.width !== b.width || a.height !== b.height)
    return {
      status: 'unknown',
      reason: `sizes differ: ${a.width}x${a.height} vs ${b.width}x${b.height}`,
    };
  const { width, height } = a;
  const total = width * height;
  if (a.data.length !== total * 4 || b.data.length !== total * 4)
    return { status: 'unknown', reason: 'an image has fewer bytes than its size needs' };
  const diff = options.diff ? new Uint8ClampedArray(total * 4) : undefined;
  let changed = 0;
  let beyondFaint = 0;
  let errorSum = 0;
  let box: { left: number; top: number; right: number; bottom: number } | null = null;
  for (let pixel = 0; pixel < total; pixel++) {
    const i = pixel * 4;
    const dr = Math.abs((a.data[i] ?? 0) - (b.data[i] ?? 0));
    const dg = Math.abs((a.data[i + 1] ?? 0) - (b.data[i + 1] ?? 0));
    const db = Math.abs((a.data[i + 2] ?? 0) - (b.data[i + 2] ?? 0));
    errorSum += dr + dg + db;
    const max = Math.max(dr, dg, db);
    if (diff) {
      const gray = ((a.data[i] ?? 0) + (a.data[i + 1] ?? 0) + (a.data[i + 2] ?? 0)) / 12;
      diff.set(max > 0 ? [255, 0, 0, 255] : [gray, gray, gray, 255], i);
    }
    if (max === 0) continue;
    changed++;
    if (max > faintThreshold) beyondFaint++;
    const x = pixel % width;
    const y = Math.floor(pixel / width);
    box = box
      ? {
          left: Math.min(box.left, x),
          top: Math.min(box.top, y),
          right: Math.max(box.right, x),
          bottom: Math.max(box.bottom, y),
        }
      : { left: x, top: y, right: x, bottom: y };
  }
  return {
    status: 'measured',
    width,
    height,
    faintThreshold,
    changedPercent: round((changed / total) * 100),
    beyondFaintPercent: round((beyondFaint / total) * 100),
    meanChannelError: round(errorSum / (total * 3)),
    differenceBox: box,
    ...(diff ? { diff } : {}),
  };
}
