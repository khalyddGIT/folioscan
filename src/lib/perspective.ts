import type { Corners, Point } from '../types/scanner';

/**
 * Solves an 8x8 linear system Ax = b using Gaussian elimination with partial pivoting.
 */
function solveLinearSystem(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let maxRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let row = col + 1; row < n; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxVal) {
        maxVal = val;
        maxRow = row;
      }
    }
    if (maxVal < 1e-12) {
      throw new Error('Singular matrix in homography calculation');
    }
    if (maxRow !== col) {
      [M[col], M[maxRow]] = [M[maxRow], M[col]];
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = M[row][col];
      for (let j = col; j <= n; j++) {
        M[row][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes the 3x3 homography matrix H mapping destination points (dst) -> source points (src).
 * Returned as a flat 9-element array [h0..h7, 1].
 */
function computeHomography(dst: Point[], src: Point[]): number[] {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const x = dst[i].x;
    const y = dst[i].y;
    const u = src[i].x;
    const v = src[i].y;

    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);

    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }

  const h = solveLinearSystem(A, b);
  return [...h, 1];
}

function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Estimates natural output width & height from the 4 pixel-space corners,
 * capped at maxDimension to keep browser processing snappy and crisp.
 */
export function estimateOutputDimensions(
  corners: Corners,
  srcWidth: number,
  srcHeight: number,
  maxDimension = 1800
): { width: number; height: number } {
  const tl = { x: corners.tl.x * srcWidth, y: corners.tl.y * srcHeight };
  const tr = { x: corners.tr.x * srcWidth, y: corners.tr.y * srcHeight };
  const br = { x: corners.br.x * srcWidth, y: corners.br.y * srcHeight };
  const bl = { x: corners.bl.x * srcWidth, y: corners.bl.y * srcHeight };

  const widthTop = dist(tl, tr);
  const widthBottom = dist(bl, br);
  const heightLeft = dist(tl, bl);
  const heightRight = dist(tr, br);

  let outW = Math.max(widthTop, widthBottom);
  let outH = Math.max(heightLeft, heightRight);

  outW = Math.max(200, Math.round(outW));
  outH = Math.max(200, Math.round(outH));

  if (Math.max(outW, outH) > maxDimension) {
    const scale = maxDimension / Math.max(outW, outH);
    outW = Math.max(200, Math.round(outW * scale));
    outH = Math.max(200, Math.round(outH * scale));
  }

  return { width: outW, height: outH };
}

/**
 * Performs an exact inverse perspective warp with bilinear interpolation
 * from an HTMLImageElement or HTMLCanvasElement using normalized corners.
 */
export function warpPerspective(
  source: HTMLImageElement | HTMLCanvasElement,
  corners: Corners,
  maxDimension = 1800
): HTMLCanvasElement {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight : source.height;

  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true })!;
  srcCtx.drawImage(source, 0, 0, srcW, srcH);
  const srcImgData = srcCtx.getImageData(0, 0, srcW, srcH);
  const srcData = srcImgData.data;

  const { width: outW, height: outH } = estimateOutputDimensions(corners, srcW, srcH, maxDimension);

  const dstPts: Point[] = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const srcPts: Point[] = [
    { x: corners.tl.x * (srcW - 1), y: corners.tl.y * (srcH - 1) },
    { x: corners.tr.x * (srcW - 1), y: corners.tr.y * (srcH - 1) },
    { x: corners.br.x * (srcW - 1), y: corners.br.y * (srcH - 1) },
    { x: corners.bl.x * (srcW - 1), y: corners.bl.y * (srcH - 1) },
  ];

  const H = computeHomography(dstPts, srcPts);
  const [h0, h1, h2, h3, h4, h5, h6, h7, h8] = H;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d')!;
  const outImgData = outCtx.createImageData(outW, outH);
  const outData = outImgData.data;

  const maxX = srcW - 2;
  const maxY = srcH - 2;

  for (let y = 0; y < outH; y++) {
    const rowOffset = y * outW * 4;
    const h1y_h2 = h1 * y + h2;
    const h4y_h5 = h4 * y + h5;
    const h7y_h8 = h7 * y + h8;

    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + h7y_h8;
      const sx = (h0 * x + h1y_h2) / denom;
      const sy = (h3 * x + h4y_h5) / denom;

      const idx = rowOffset + x * 4;

      if (sx < 0 || sy < 0 || sx > srcW - 1 || sy > srcH - 1) {
        outData[idx] = 255;
        outData[idx + 1] = 255;
        outData[idx + 2] = 255;
        outData[idx + 3] = 255;
        continue;
      }

      const x0 = Math.min(maxX, Math.max(0, Math.floor(sx)));
      const y0 = Math.min(maxY, Math.max(0, Math.floor(sy)));
      const dx = sx - x0;
      const dy = sy - y0;
      const w00 = (1 - dx) * (1 - dy);
      const w10 = dx * (1 - dy);
      const w01 = (1 - dx) * dy;
      const w11 = dx * dy;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = i00 + 4;
      const i01 = i00 + srcW * 4;
      const i11 = i01 + 4;

      outData[idx] =
        srcData[i00] * w00 +
        srcData[i10] * w10 +
        srcData[i01] * w01 +
        srcData[i11] * w11;
      outData[idx + 1] =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      outData[idx + 2] =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;
      outData[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImgData, 0, 0);
  return outCanvas;
}
