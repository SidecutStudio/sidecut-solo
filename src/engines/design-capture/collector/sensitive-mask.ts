import type { Locator } from 'playwright-core';
import type { RawCapture } from '../contract/raw-capture';

// How much of the viewport the masked private regions cover, and whether any visible one couldn't
// be bounded (the screenshot is then withheld).

export async function measureSensitiveMask(
  locators: Locator[],
  viewportWidth: number,
  viewportHeight: number,
): Promise<RawCapture['sensitiveMask']> {
  let boxedLocatorCount = 0;
  let cannotBoundVisible = false;
  const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
  let locatorCount = 0;
  for (const locator of locators) {
    let count = 0;
    try {
      count = await locator.count();
    } catch {
      cannotBoundVisible = true;
    }
    if (count === 0) cannotBoundVisible = true;
    locatorCount += count;
    for (let index = 0; index < count; index++) {
      const item = locator.nth(index);
      const visible = await item.isVisible().catch(() => {
        cannotBoundVisible = true;
        return false;
      });
      const box = await item.boundingBox().catch(() => null);
      if (box) {
        boxedLocatorCount++;
        const left = Math.max(0, box.x);
        const top = Math.max(0, box.y);
        const right = Math.min(viewportWidth, box.x + box.width);
        const bottom = Math.min(viewportHeight, box.y + box.height);
        if (right > left && bottom > top)
          boxes.push({ x: left, y: top, width: right - left, height: bottom - top });
      } else if (visible) cannotBoundVisible = true;
    }
  }
  const maskedAreaCssPixels = unionArea(boxes);
  const viewportArea = Math.max(1, viewportWidth * viewportHeight);
  return {
    locatorCount,
    boxedLocatorCount,
    maskedAreaCssPixels,
    maskFraction: Math.min(1, maskedAreaCssPixels / viewportArea),
    withheld: cannotBoundVisible,
  };
}

function unionArea(boxes: Array<{ x: number; y: number; width: number; height: number }>): number {
  const edges = [...new Set(boxes.flatMap((box) => [box.x, box.x + box.width]))].sort(
    (a, b) => a - b,
  );
  let area = 0;
  for (let index = 0; index < edges.length - 1; index++) {
    const left = edges[index];
    const right = edges[index + 1];
    if (left === undefined || right === undefined) continue;
    const spans = boxes
      .filter((box) => box.x < right && box.x + box.width > left)
      .map((box) => [box.y, box.y + box.height] as const)
      .sort((a, b) => a[0] - b[0]);
    let covered = 0;
    let start = -Infinity;
    let end = -Infinity;
    for (const [top, bottom] of spans) {
      if (start === -Infinity) {
        start = top;
        end = bottom;
      } else if (top > end) {
        covered += end - start;
        start = top;
        end = bottom;
      } else end = Math.max(end, bottom);
    }
    if (start !== -Infinity) covered += end - start;
    area += (right - left) * covered;
  }
  return Math.round(area);
}
