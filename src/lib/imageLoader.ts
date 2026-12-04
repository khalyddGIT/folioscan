import type { Corners, PageAdjustments } from '../types/scanner';
import { applyDocumentAdjustments } from './filters';
import { warpPerspective } from './perspective';

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.readAsDataURL(file);
  });
}

export async function processPageImage(
  originalDataUrl: string,
  corners: Corners,
  adjustments: PageAdjustments,
  maxDimension = 3000
): Promise<{ dataUrl: string; width: number; height: number }> {
  const img = await loadImage(originalDataUrl);
  const warped = warpPerspective(img, corners, maxDimension);
  const enhanced = applyDocumentAdjustments(warped, adjustments);
  return {
    dataUrl: enhanced.toDataURL('image/jpeg', 0.98),
    width: enhanced.width,
    height: enhanced.height,
  };
}
