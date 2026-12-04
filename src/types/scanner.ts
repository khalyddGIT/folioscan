export interface Point {
  x: number;
  y: number;
}

/** Normalized coordinates in [0, 1] relative to the original image dimensions */
export interface Corners {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

export type FilterMode = 'original' | 'magic' | 'bw' | 'grayscale';

export type PdfPageSize = 'a4' | 'letter' | 'fit';

export type PdfQuality = 'high' | 'balanced' | 'light';

export interface PageAdjustments {
  filter: FilterMode;
  brightness: number; // -50 to 50
  contrast: number;   // -50 to 50
  rotation: 0 | 90 | 180 | 270;
}

export interface ScannedPage {
  id: string;
  name: string;
  /** Original captured/uploaded image data URL or URI */
  originalDataUrl: string;
  originalWidth: number;
  originalHeight: number;
  /** Four perspective corners in normalized [0..1] image space */
  corners: Corners;
  /** Whether perspective crop has been confirmed */
  isCropped: boolean;
  /** Current enhancement adjustments */
  adjustments: PageAdjustments;
  /** Rendered processed image data URL (warped + filtered + rotated) */
  processedDataUrl: string;
  processedWidth: number;
  processedHeight: number;
  createdAt: number;
}

export interface ProjectFolder {
  id: string;
  name: string;
  accent: string;
  createdAt: number;
  updatedAt: number;
}

export interface ScanDocument {
  id: string;
  folderId: string;
  title: string;
  pages: ScannedPage[];
  createdAt: number;
  updatedAt: number;
}
