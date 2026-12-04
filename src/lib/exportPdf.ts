import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { jsPDF } from 'jspdf';
import type { PdfPageSize, PdfQuality, ScannedPage } from '../types/scanner';
import { loadImage } from './imageLoader';

export interface PdfQualityProfile {
  id: PdfQuality;
  label: string;
  desc: string;
  maxDimension: number;
  jpegQuality: number;
}

export const PDF_QUALITY_PROFILES: PdfQualityProfile[] = [
  {
    id: 'high',
    label: 'Alta',
    desc: 'Máxima nitidez (~300 DPI)',
    maxDimension: 2800,
    jpegQuality: 0.94,
  },
  {
    id: 'balanced',
    label: 'Equilibrada',
    desc: 'Ideal para WhatsApp y correo',
    maxDimension: 1750,
    jpegQuality: 0.78,
  },
  {
    id: 'light',
    label: 'Ligera',
    desc: 'Mínimo peso para portales',
    maxDimension: 1200,
    jpegQuality: 0.56,
  },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Re-encodes a scanned page to a target maxDimension and JPEG quality
 * for genuine PDF file-size optimization.
 */
async function reencodePageForPdf(
  page: ScannedPage,
  profile: PdfQualityProfile
): Promise<{ dataUrl: string; width: number; height: number; byteSize: number }> {
  const img = await loadImage(page.processedDataUrl);
  const srcW = img.naturalWidth || page.processedWidth || 1000;
  const srcH = img.naturalHeight || page.processedHeight || 1400;

  const scale = Math.min(1, profile.maxDimension / Math.max(srcW, srcH));
  const outW = Math.max(200, Math.round(srcW * scale));
  const outH = Math.max(200, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, outW, outH);

  const dataUrl = canvas.toDataURL('image/jpeg', profile.jpegQuality);
  const base64Len = dataUrl.length - (dataUrl.indexOf(',') + 1);
  const byteSize = Math.round((base64Len * 3) / 4);

  return { dataUrl, width: outW, height: outH, byteSize };
}

/**
 * Accurately estimates the total exported PDF file size for each quality profile.
 */
export async function estimatePdfSizes(
  pages: ScannedPage[]
): Promise<Record<PdfQuality, number>> {
  const results: Record<PdfQuality, number> = { high: 0, balanced: 0, light: 0 };
  if (pages.length === 0) return results;

  // Sample up to 3 pages and extrapolate if a document has many pages so preview stays instant
  const sampleCount = Math.min(pages.length, 3);
  const multiplier = pages.length / sampleCount;

  for (const profile of PDF_QUALITY_PROFILES) {
    let sampleBytes = 0;
    for (let i = 0; i < sampleCount; i++) {
      const encoded = await reencodePageForPdf(pages[i], profile);
      sampleBytes += encoded.byteSize;
    }
    // Add ~6 KB PDF container overhead per document + 1.5 KB per page
    results[profile.id] = Math.round(sampleBytes * multiplier + 6144 + pages.length * 1536);
  }

  return results;
}

async function shareOrSaveNativeFile(fileName: string, base64Data: string, title: string) {
  const saved = await Filesystem.writeFile({
    path: fileName,
    data: base64Data,
    directory: Directory.Cache,
  });

  await Share.share({
    title,
    url: saved.uri,
    dialogTitle: `Guardar o compartir ${fileName}`,
  });
}

/**
 * Exports all scanned pages into a single multi-page PDF document with chosen quality optimization.
 */
export async function exportPagesToPdf(
  pages: ScannedPage[],
  documentTitle: string,
  pageSize: PdfPageSize = 'a4',
  quality: PdfQuality = 'balanced'
): Promise<void> {
  if (pages.length === 0) return;

  const profile =
    PDF_QUALITY_PROFILES.find((p) => p.id === quality) ?? PDF_QUALITY_PROFILES[1];
  const safeTitle = (documentTitle.trim() || 'documento-escaneado').replace(/[<>:"/\\|?*]+/g, '-');

  let pdf: jsPDF | null = null;

  for (let index = 0; index < pages.length; index++) {
    const encoded = await reencodePageForPdf(pages[index], profile);
    const imgW = encoded.width;
    const imgH = encoded.height;
    const isLandscape = imgW > imgH;

    if (pageSize === 'fit') {
      const mmW = (imgW / 150) * 25.4;
      const mmH = (imgH / 150) * 25.4;
      if (!pdf) {
        pdf = new jsPDF({
          orientation: isLandscape ? 'landscape' : 'portrait',
          unit: 'mm',
          format: [mmW, mmH],
        });
      } else {
        pdf.addPage([mmW, mmH], isLandscape ? 'landscape' : 'portrait');
      }
      pdf.addImage(encoded.dataUrl, 'JPEG', 0, 0, mmW, mmH, undefined, 'FAST');
    } else {
      const format = pageSize === 'letter' ? 'letter' : 'a4';
      const orientation = isLandscape ? 'landscape' : 'portrait';
      if (!pdf) {
        pdf = new jsPDF({ orientation, unit: 'mm', format });
      } else {
        pdf.addPage(format, orientation);
      }

      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const margin = 6;
      const maxW = pageW - margin * 2;
      const maxH = pageH - margin * 2;
      const ratio = Math.min(maxW / imgW, maxH / imgH);
      const drawW = imgW * ratio;
      const drawH = imgH * ratio;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      pdf.addImage(encoded.dataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
    }
  }

  if (!pdf) return;

  const fileName = `${safeTitle}.pdf`;
  if (Capacitor.isNativePlatform()) {
    const dataUri = pdf.output('datauristring');
    const base64 = dataUri.split(',')[1] ?? '';
    await shareOrSaveNativeFile(fileName, base64, safeTitle);
  } else {
    pdf.save(fileName);
  }
}

/**
 * Triggers a direct download (web) or native share/save sheet (Android) for a single page.
 */
export async function downloadSingleImage(
  page: ScannedPage,
  documentTitle: string,
  pageIndex: number,
  format: 'png' | 'jpeg' = 'jpeg'
): Promise<void> {
  const safeTitle = (documentTitle.trim() || 'documento').replace(/[<>:"/\\|?*]+/g, '-');
  const fileName = `${safeTitle}-pag-${pageIndex + 1}.${format === 'png' ? 'png' : 'jpg'}`;

  if (Capacitor.isNativePlatform()) {
    const base64 = page.processedDataUrl.split(',')[1] ?? '';
    await shareOrSaveNativeFile(fileName, base64, fileName);
  } else {
    const link = document.createElement('a');
    link.href = page.processedDataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
}
