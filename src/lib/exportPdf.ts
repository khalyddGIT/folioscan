import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { jsPDF } from 'jspdf';
import type { PdfPageSize, ScannedPage } from '../types/scanner';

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
 * Exports all scanned pages into a single multi-page PDF document.
 * On Android (Capacitor), writes to cache and opens the native Share/Save sheet.
 */
export async function exportPagesToPdf(
  pages: ScannedPage[],
  documentTitle: string,
  pageSize: PdfPageSize = 'a4'
): Promise<void> {
  if (pages.length === 0) return;

  const safeTitle = (documentTitle.trim() || 'documento-escaneado').replace(/[<>:"/\\|?*]+/g, '-');

  let pdf: jsPDF | null = null;

  for (let index = 0; index < pages.length; index++) {
    const page = pages[index];
    const imgW = page.processedWidth || page.originalWidth || 1000;
    const imgH = page.processedHeight || page.originalHeight || 1400;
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
      pdf.addImage(page.processedDataUrl, 'JPEG', 0, 0, mmW, mmH, undefined, 'FAST');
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

      pdf.addImage(page.processedDataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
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
