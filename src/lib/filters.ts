import type { PageAdjustments } from '../types/scanner';

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/**
 * Builds a summed-area table (integral image) for fast O(1) local mean computation.
 */
function buildIntegralImage(values: Uint8Array, w: number, h: number): Float64Array {
  const integral = new Float64Array((w + 1) * (h + 1));
  const stride = w + 1;

  for (let y = 1; y <= h; y++) {
    let rowSum = 0;
    const srcRow = (y - 1) * w;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let x = 1; x <= w; x++) {
      rowSum += values[srcRow + x - 1];
      integral[dstRow + x] = integral[prevRow + x] + rowSum;
    }
  }
  return integral;
}

function getBoxMean(
  integral: Float64Array,
  w: number,
  h: number,
  x: number,
  y: number,
  radius: number
): number {
  const stride = w + 1;
  const x1 = Math.max(0, x - radius);
  const y1 = Math.max(0, y - radius);
  const x2 = Math.min(w - 1, x + radius);
  const y2 = Math.min(h - 1, y + radius);

  const count = (x2 - x1 + 1) * (y2 - y1 + 1);
  const sum =
    integral[(y2 + 1) * stride + (x2 + 1)] -
    integral[y1 * stride + (x2 + 1)] -
    integral[(y2 + 1) * stride + x1] +
    integral[y1 * stride + x1];

  return sum / count;
}

/**
 * Applies a subtle optical 3x3 Unsharp Mask (text crispness recovery after perspective warp)
 * without introducing halos or changing original colors.
 */
function applySubtleSharpen(data: Uint8ClampedArray, w: number, h: number, amount = 0.28): void {
  const copy = new Uint8ClampedArray(data);
  const stride = w * 4;

  for (let y = 1; y < h - 1; y++) {
    const row = y * stride;
    for (let x = 1; x < w - 1; x++) {
      const i = row + x * 4;
      for (let c = 0; c < 3; c++) {
        const center = copy[i + c];
        const blur =
          (copy[i - stride + c] +
            copy[i + stride + c] +
            copy[i - 4 + c] +
            copy[i + 4 + c] +
            center * 4) *
          0.125;
        const diff = center - blur;
        // Ignore tiny sensor noise (< 4) to keep paper background silky clean
        if (Math.abs(diff) > 4) {
          data[i + c] = clampByte(center + diff * amount);
        }
      }
    }
  }
}

/**
 * Applies rotation, document enhancement filter, brightness, contrast, and optical text sharpening.
 */
export function applyDocumentAdjustments(
  inputCanvas: HTMLCanvasElement,
  adjustments: PageAdjustments
): HTMLCanvasElement {
  const { filter, brightness, contrast, rotation } = adjustments;

  // Step 1: Rotate if needed
  const swapDims = rotation === 90 || rotation === 270;
  const w = swapDims ? inputCanvas.height : inputCanvas.width;
  const h = swapDims ? inputCanvas.width : inputCanvas.height;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const ctx = outCanvas.getContext('2d', { willReadFrequently: true })!;

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(inputCanvas, -inputCanvas.width / 2, -inputCanvas.height / 2);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Restore crisp text edges softened by perspective warp while keeping exact original colors
  if (filter === 'original' && brightness === 0 && contrast === 0) {
    applySubtleSharpen(data, w, h, 0.28);
    ctx.putImageData(imgData, 0, 0);
    return outCanvas;
  }
  const totalPixels = w * h;

  // Precompute grayscale luminance when needed
  let gray: Uint8Array | null = null;
  let integral: Float64Array | null = null;

  if (filter === 'bw' || filter === 'magic') {
    gray = new Uint8Array(totalPixels);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      gray[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }
    integral = buildIntegralImage(gray, w, h);
  }

  const radius = Math.max(15, Math.round(Math.min(w, h) * 0.04));

  // Brightness & contrast factors
  const bOffset = brightness * 2.2;
  const cVal = contrast * 2.55;
  const cFactor = (259 * (cVal + 255)) / (255 * (259 - cVal));

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const idx = p * 4;

      let r = data[idx];
      let g = data[idx + 1];
      let b = data[idx + 2];

      if (filter === 'grayscale') {
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        // Gentle white-point lift for cleaner paper tone
        const stretched = clampByte((lum - 18) * 1.15);
        r = g = b = stretched;
      } else if (filter === 'bw' && gray && integral) {
        const localMean = getBoxMean(integral, w, h, x, y, radius);
        const lum = gray[p];
        // Adaptive document binarization with smooth anti-aliased transition
        const threshold = localMean * 0.91 - 4;
        if (lum < threshold - 12) {
          r = g = b = 18;
        } else if (lum > threshold + 8) {
          r = g = b = 255;
        } else {
          const t = (lum - (threshold - 12)) / 20;
          const v = clampByte(18 + t * 237);
          r = g = b = v;
        }
      } else if (filter === 'magic' && gray && integral) {
        // Gentle, natural illumination leveling without harsh halos or posterization
        const localBg = Math.max(105, getBoxMean(integral, w, h, x, y, radius * 3));
        const rawScale = 246 / localBg;
        const normScale = 1 + (rawScale - 1) * 0.65;
        r = clampByte(r * normScale);
        g = clampByte(g * normScale);
        b = clampByte(b * normScale);

        // Subtle S-curve contrast lift while keeping natural paper texture and ink
        r = clampByte((r - 128) * 1.12 + 131);
        g = clampByte((g - 128) * 1.12 + 131);
        b = clampByte((b - 128) * 1.12 + 131);
      }

      // Apply user brightness & contrast sliders
      if (brightness !== 0 || contrast !== 0) {
        r = clampByte(cFactor * (r + bOffset - 128) + 128);
        g = clampByte(cFactor * (g + bOffset - 128) + 128);
        b = clampByte(cFactor * (b + bOffset - 128) + 128);
      }

      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }

  if (filter !== 'bw') {
    applySubtleSharpen(data, w, h, 0.25);
  }

  ctx.putImageData(imgData, 0, 0);
  return outCanvas;
}
