import type { Corners, Point } from '../types/scanner';

const DEFAULT_CORNERS: Corners = {
  tl: { x: 0.08, y: 0.08 },
  tr: { x: 0.92, y: 0.08 },
  br: { x: 0.92, y: 0.92 },
  bl: { x: 0.08, y: 0.92 },
};

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: Point[]): Point[] {
  if (points.length <= 3) return points;
  const pts = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function polygonArea(pts: Point[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) / 2;
}

function reduceHullToQuad(hull: Point[]): Point[] {
  if (hull.length <= 4) return hull;
  const pts = [...hull];

  while (pts.length > 4) {
    let minArea = Infinity;
    let removeIdx = 0;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const area = Math.abs(cross(prev, curr, next)) * 0.5;
      if (area < minArea) {
        minArea = area;
        removeIdx = i;
      }
    }
    pts.splice(removeIdx, 1);
  }
  return pts;
}

function orderCorners(pts: Point[]): Corners {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[bySum.length - 1];

  const remaining = pts.filter((p) => p !== tl && p !== br);
  const byDiff = remaining.sort((a, b) => a.y - a.x - (b.y - b.x));
  const tr = byDiff[0];
  const bl = byDiff[1];

  return { tl, tr, br, bl };
}

function computeOtsuThreshold(values: Uint8Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < values.length; i++) hist[values[i]]++;

  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }
  return threshold;
}

/** 3x3 morphological erosion to sever thin bridges between adjacent papers */
function erode3x3(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (
        src[i] &&
        src[i - 1] &&
        src[i + 1] &&
        src[i - w] &&
        src[i + w] &&
        src[i - w - 1] &&
        src[i - w + 1] &&
        src[i + w - 1] &&
        src[i + w + 1]
      ) {
        dst[i] = 1;
      }
    }
  }
  return dst;
}

/** 3x3 morphological dilation to restore eroded paper borders */
function dilate3x3(src: Uint8Array, w: number, h: number): Uint8Array {
  const dst = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      if (
        src[i] ||
        src[i - 1] ||
        src[i + 1] ||
        src[i - w] ||
        src[i + w] ||
        src[i - w - 1] ||
        src[i - w + 1] ||
        src[i + w - 1] ||
        src[i + w + 1]
      ) {
        dst[i] = 1;
      }
    }
  }
  return dst;
}

/**
 * Validates that a detected quadrilateral is convex and well-proportioned
 * (not collapsed, self-intersecting, or wildly skewed).
 */
export function isValidQuad(c: Corners): boolean {
  const pts = [c.tl, c.tr, c.br, c.bl];
  // Check convexity (all cross products same sign)
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const cr = cross(pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]);
    if (Math.abs(cr) < 1e-5) return false;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }

  const area = polygonArea(pts);
  if (area < 0.08 || area > 0.96) return false;

  // Reject extreme degenerate trapezoids
  const topW = Math.hypot(c.tr.x - c.tl.x, c.tr.y - c.tl.y);
  const botW = Math.hypot(c.br.x - c.bl.x, c.br.y - c.bl.y);
  const leftH = Math.hypot(c.bl.x - c.tl.x, c.bl.y - c.tl.y);
  const rightH = Math.hypot(c.br.x - c.tr.x, c.br.y - c.tr.y);
  if (Math.min(topW, botW, leftH, rightH) < 0.15) return false;

  const wRatio = Math.max(topW, botW) / Math.min(topW, botW);
  const hRatio = Math.max(leftH, rightH) / Math.min(leftH, rightH);
  if (wRatio > 2.2 || hRatio > 2.2) return false;

  return true;
}

/**
 * Automatically detects the 4 corners of a paper document.
 * Uses a saturation-penalized paper-whiteness score + morphological opening
 * + center-weighted component selection so white paper separates cleanly
 * from beige/manila folders, wooden desks, and background sheets.
 */
export function detectDocumentCorners(source: HTMLImageElement | HTMLCanvasElement): Corners {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
  if (!srcW || !srcH) return DEFAULT_CORNERS;

  const maxSide = 280;
  const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
  const w = Math.max(40, Math.round(srcW * scale));
  const h = Math.max(40, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // Paper-whiteness score: high luminance + low color saturation
  // Separates white paper cleanly from tan/manila folders and wooden desks
  const rawScore = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const val = Math.max(0, Math.min(255, Math.round(lum - sat * 1.25)));
    rawScore[p] = val;
  }

  // 3x3 box blur to suppress text/stamps inside the page
  const score = new Uint8Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x;
      score[i] = Math.round(
        (rawScore[i - w - 1] +
          rawScore[i - w] +
          rawScore[i - w + 1] +
          rawScore[i - 1] +
          rawScore[i] +
          rawScore[i + 1] +
          rawScore[i + w - 1] +
          rawScore[i + w] +
          rawScore[i + w + 1]) /
          9
      );
    }
  }

  const threshold = Math.max(70, computeOtsuThreshold(score));
  const rawMask = new Uint8Array(w * h);
  for (let i = 0; i < score.length; i++) {
    rawMask[i] = score[i] >= threshold ? 1 : 0;
  }

  // Morphological opening (erode twice, dilate twice) to disconnect touching folders/papers
  const opened = dilate3x3(dilate3x3(erode3x3(erode3x3(rawMask, w, h), w, h), w, h), w, h);

  // Find best connected component (preferring central document over border clutter)
  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  const totalArea = w * h;

  let bestPixels: number[] = [];
  let bestScore = -1;

  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const start = y * w + x;
      if (!opened[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;
      const comp: number[] = [];
      let centerHits = 0;

      while (head < tail) {
        const curr = queue[head++];
        comp.push(curr);
        const cx = curr % w;
        const cy = (curr - cx) / w;

        if (cx > w * 0.25 && cx < w * 0.75 && cy > h * 0.25 && cy < h * 0.75) {
          centerHits++;
        }

        const neighbors = [
          cx > 1 ? curr - 1 : -1,
          cx < w - 2 ? curr + 1 : -1,
          cy > 1 ? curr - w : -1,
          cy < h - 2 ? curr + w : -1,
        ];

        for (const nb of neighbors) {
          if (nb >= 0 && opened[nb] && !visited[nb]) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
      }

      const ratio = comp.length / totalArea;
      if (ratio < 0.08 || ratio > 0.92) continue;

      const centerRatio = centerHits / comp.length;
      const compScore = ratio * (0.4 + centerRatio * 2.5);
      if (compScore > bestScore) {
        bestScore = compScore;
        bestPixels = comp;
      }
    }
  }

  if (bestPixels.length < totalArea * 0.08) {
    return DEFAULT_CORNERS;
  }

  // Extract boundary of winning component
  const compSet = new Uint8Array(w * h);
  for (const idx of bestPixels) compSet[idx] = 1;

  const boundary: Point[] = [];
  for (const idx of bestPixels) {
    const x = idx % w;
    const y = (idx - x) / w;
    if (
      x <= 2 ||
      x >= w - 3 ||
      y <= 2 ||
      y >= h - 3 ||
      !compSet[idx - 1] ||
      !compSet[idx + 1] ||
      !compSet[idx - w] ||
      !compSet[idx + w]
    ) {
      boundary.push({ x, y });
    }
  }

  if (boundary.length < 16) return DEFAULT_CORNERS;

  const hull = convexHull(boundary);
  if (hull.length < 4) return DEFAULT_CORNERS;

  const quad = reduceHullToQuad(hull);
  if (quad.length !== 4) return DEFAULT_CORNERS;

  const ordered = orderCorners(quad);
  const clamp = (v: number) => Math.max(0.02, Math.min(0.98, v));

  const candidate: Corners = {
    tl: { x: clamp(ordered.tl.x / w), y: clamp(ordered.tl.y / h) },
    tr: { x: clamp(ordered.tr.x / w), y: clamp(ordered.tr.y / h) },
    br: { x: clamp(ordered.br.x / w), y: clamp(ordered.br.y / h) },
    bl: { x: clamp(ordered.bl.x / w), y: clamp(ordered.bl.y / h) },
  };

  return isValidQuad(candidate) ? candidate : DEFAULT_CORNERS;
}
