import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera as NativeCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  Copy,
  Crop,
  Download,
  Eye,
  FileDown,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  RotateCw,
  Scan,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { CameraModal } from './components/CameraModal';
import { CornerEditor } from './components/CornerEditor';
import { detectDocumentCorners } from './lib/edgeDetect';
import { downloadSingleImage, exportPagesToPdf } from './lib/exportPdf';
import { loadImage, processPageImage, readFileAsDataUrl } from './lib/imageLoader';
import { generateSampleDocumentDataUrl } from './lib/sampleDocument';
import type {
  Corners,
  FilterMode,
  PageAdjustments,
  PdfPageSize,
  ScannedPage,
} from './types/scanner';

const FULL_FRAME_CORNERS: Corners = {
  tl: { x: 0.02, y: 0.02 },
  tr: { x: 0.98, y: 0.02 },
  br: { x: 0.98, y: 0.98 },
  bl: { x: 0.02, y: 0.98 },
};

const DEFAULT_ADJUSTMENTS: PageAdjustments = {
  filter: 'original',
  brightness: 0,
  contrast: 0,
  rotation: 0,
};

const FILTER_OPTIONS: {
  id: FilterMode;
  label: string;
  swatchClass: string;
}[] = [
  { id: 'original', label: 'Original', swatchClass: 'swatch-orig' },
  { id: 'magic', label: 'Mejorado', swatchClass: 'swatch-magic' },
  { id: 'bw', label: 'B / N', swatchClass: 'swatch-bw' },
  { id: 'grayscale', label: 'Grises', swatchClass: 'swatch-gray' },
];

export default function App() {
  const [docTitle, setDocTitle] = useState('Documento escaneado');
  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stageMode, setStageMode] = useState<'review' | 'crop' | 'camera'>('review');
  const [draftCorners, setDraftCorners] = useState<Corners | null>(null);
  const [pdfPageSize, setPdfPageSize] = useState<PdfPageSize>('a4');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [isComparing, setIsComparing] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<'none' | 'pages' | 'adjust'>('none');
  const [toast, setToast] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const reprocessTimerRef = useRef<number | null>(null);

  const selectedPage = pages.find((p) => p.id === selectedId) ?? null;
  const selectedIndex = selectedPage ? pages.findIndex((p) => p.id === selectedPage.id) : -1;

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (reprocessTimerRef.current) window.clearTimeout(reprocessTimerRef.current);
    };
  }, []);

  const ingestImageDataUrl = useCallback(
    async (dataUrl: string, label: string, openCrop = true) => {
      setIsProcessing(true);
      try {
        const img = await loadImage(dataUrl);
        const detectedCorners = detectDocumentCorners(img);
        const processed = await processPageImage(dataUrl, detectedCorners, DEFAULT_ADJUSTMENTS);

        const newPage: ScannedPage = {
          id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: label,
          originalDataUrl: dataUrl,
          originalWidth: img.naturalWidth,
          originalHeight: img.naturalHeight,
          corners: detectedCorners,
          isCropped: !openCrop,
          adjustments: { ...DEFAULT_ADJUSTMENTS },
          processedDataUrl: processed.dataUrl,
          processedWidth: processed.width,
          processedHeight: processed.height,
          createdAt: Date.now(),
        };

        setPages((prev) => [...prev, newPage]);
        setSelectedId(newPage.id);
        setIsZoomed(false);
        setMobileSheet('none');

        if (openCrop) {
          setDraftCorners(detectedCorners);
          setStageMode('crop');
          showToast('Ajusta las esquinas y pulsa Aplicar');
        } else {
          setStageMode('review');
          showToast('Página añadida');
        }
      } catch {
        showToast('No se pudo procesar la imagen');
      } finally {
        setIsProcessing(false);
      }
    },
    [showToast]
  );

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const validFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      showToast('Selecciona imágenes JPG, PNG o WebP');
      return;
    }

    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const dataUrl = await readFileAsDataUrl(file);
      const isLast = i === validFiles.length - 1;
      await ingestImageDataUrl(dataUrl, file.name, isLast);
    }
  };

  const handleLoadSample = async () => {
    const sampleUrl = generateSampleDocumentDataUrl();
    await ingestImageDataUrl(sampleUrl, 'Factura de ejemplo', true);
  };

  const handleCameraCapture = async (dataUrl: string) => {
    setStageMode('review');
    await ingestImageDataUrl(dataUrl, `Captura ${pages.length + 1}`, true);
  };

  /** Uses the phone's real native camera on Android (full HDR + autofocus + high-res), web camera on desktop */
  const handleOpenCamera = async () => {
    setMobileSheet('none');
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await NativeCamera.getPhoto({
          source: CameraSource.Camera,
          resultType: CameraResultType.Uri,
          quality: 98,
          correctOrientation: true,
          allowEditing: false,
          saveToGallery: false,
        });
        if (photo.webPath) {
          await ingestImageDataUrl(photo.webPath, `Captura ${pages.length + 1}`, true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (!msg.includes('cancel') && !msg.includes('user')) {
          showToast('No se pudo abrir la cámara');
        }
      }
    } else {
      setStageMode('camera');
    }
  };

  const handleConfirmCrop = async () => {
    if (!selectedPage || !draftCorners) return;
    setIsProcessing(true);
    try {
      const processed = await processPageImage(
        selectedPage.originalDataUrl,
        draftCorners,
        selectedPage.adjustments
      );

      setPages((prev) =>
        prev.map((p) =>
          p.id === selectedPage.id
            ? {
                ...p,
                corners: draftCorners,
                isCropped: true,
                processedDataUrl: processed.dataUrl,
                processedWidth: processed.width,
                processedHeight: processed.height,
              }
            : p
        )
      );
      setStageMode('review');
      showToast('Documento escaneado');
    } catch {
      showToast('Revisa las esquinas e inténtalo de nuevo');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRedetectEdges = async () => {
    if (!selectedPage) return;
    const img = await loadImage(selectedPage.originalDataUrl);
    const detected = detectDocumentCorners(img);
    setDraftCorners(detected);
    showToast('Bordes detectados');
  };

  const updateSelectedAdjustments = (patch: Partial<PageAdjustments>, immediate = true) => {
    if (!selectedPage) return;
    const nextAdjustments: PageAdjustments = {
      ...selectedPage.adjustments,
      ...patch,
    };

    setPages((prev) =>
      prev.map((p) => (p.id === selectedPage.id ? { ...p, adjustments: nextAdjustments } : p))
    );

    const runRender = async () => {
      setIsProcessing(true);
      try {
        const processed = await processPageImage(
          selectedPage.originalDataUrl,
          selectedPage.corners,
          nextAdjustments
        );
        setPages((prev) =>
          prev.map((p) =>
            p.id === selectedPage.id
              ? {
                  ...p,
                  processedDataUrl: processed.dataUrl,
                  processedWidth: processed.width,
                  processedHeight: processed.height,
                }
              : p
          )
        );
      } finally {
        setIsProcessing(false);
      }
    };

    if (reprocessTimerRef.current) window.clearTimeout(reprocessTimerRef.current);
    if (immediate) {
      void runRender();
    } else {
      reprocessTimerRef.current = window.setTimeout(() => void runRender(), 140);
    }
  };

  const handleRotate = (delta: 90 | -90) => {
    if (!selectedPage) return;
    const nextRot = (((selectedPage.adjustments.rotation + delta) % 360) + 360) % 360;
    updateSelectedAdjustments({ rotation: nextRot as 0 | 90 | 180 | 270 }, true);
  };

  const handleMovePage = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= pages.length) return;
    setPages((prev) => {
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleDuplicatePage = (page: ScannedPage) => {
    const copy: ScannedPage = {
      ...page,
      id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${page.name} (copia)`,
      createdAt: Date.now(),
    };
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === page.id);
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedId(copy.id);
    showToast('Página duplicada');
  };

  const handleDeletePage = (id: string) => {
    setPages((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const next = prev.filter((p) => p.id !== id);
      if (selectedId === id) {
        const fallback = next[Math.min(idx, next.length - 1)] ?? null;
        setSelectedId(fallback ? fallback.id : null);
        setStageMode('review');
      }
      return next;
    });
    showToast('Página eliminada');
  };

  const handleExportPdf = async () => {
    if (pages.length === 0) return;
    try {
      await exportPagesToPdf(pages, docTitle, pdfPageSize);
      showToast(`PDF listo (${pages.length} ${pages.length === 1 ? 'página' : 'páginas'})`);
    } catch {
      showToast('No se pudo exportar el PDF');
    }
  };

  const handleDownloadJpg = async () => {
    if (!selectedPage) return;
    try {
      await downloadSingleImage(selectedPage, docTitle, Math.max(0, selectedIndex), 'jpeg');
      showToast('Imagen lista');
    } catch {
      showToast('No se pudo guardar la imagen');
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setIsDraggingFile(false);
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    void handleFilesSelected(e.dataTransfer.files);
  };

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Minimal Top Bar */}
      <header className="topbar">
        <div className="topbar-left">
          <div className="brand-mark" aria-hidden="true">
            <Scan size={16} strokeWidth={2.2} />
          </div>
          <span className="brand-name desktop-only">FolioScan</span>
          <span className="topbar-sep desktop-only" aria-hidden="true" />
          <input
            type="text"
            className="doc-title-input"
            value={docTitle}
            onChange={(e) => setDocTitle(e.target.value)}
            aria-label="Nombre del documento"
            placeholder="Sin título"
          />
        </div>

        {pages.length > 0 && (
          <div className="topbar-actions">
            <select
              className="select-compact desktop-only"
              value={pdfPageSize}
              onChange={(e) => setPdfPageSize(e.target.value as PdfPageSize)}
              aria-label="Tamaño de página PDF"
            >
              <option value="a4">A4</option>
              <option value="letter">Carta</option>
              <option value="fit">Ajustado</option>
            </select>

            <button
              type="button"
              className="btn btn-icon-ghost"
              disabled={!selectedPage}
              onClick={handleDownloadJpg}
              title="Guardar imagen JPG"
              aria-label="Guardar imagen JPG"
            >
              <Download size={17} />
            </button>

            <button
              type="button"
              className="btn btn-primary btn-pill"
              onClick={handleExportPdf}
            >
              <FileDown size={15} />
              <span>PDF</span>
              <span className="btn-count">{pages.length}</span>
            </button>
          </div>
        )}
      </header>

      {/* Main Workbench */}
      <div className="workbench">
        {/* Backdrop for mobile sheets */}
        {mobileSheet !== 'none' && (
          <div
            className="sheet-backdrop mobile-only"
            onClick={() => setMobileSheet('none')}
            aria-hidden="true"
          />
        )}

        {/* Left Filmstrip / Mobile Pages Sheet */}
        <aside
          className={`filmstrip ${mobileSheet === 'pages' ? 'mobile-open' : ''}`}
          aria-label="Páginas del documento"
        >
          <div className="sheet-handle mobile-only" aria-hidden="true" />
          <div className="panel-header">
            <span className="panel-title">
              Páginas {pages.length > 0 && <span className="panel-count">{pages.length}</span>}
            </span>
            <button
              type="button"
              className="mini-btn mobile-only"
              onClick={() => setMobileSheet('none')}
              aria-label="Cerrar"
            >
              <X size={17} />
            </button>
          </div>

          <div className="filmstrip-list">
            {pages.length === 0 ? (
              <div className="inspector-empty">
                Tus páginas escaneadas aparecerán aquí.
              </div>
            ) : (
              pages.map((page, idx) => (
                <div
                  key={page.id}
                  className={`page-card ${page.id === selectedId ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedId(page.id);
                    setStageMode('review');
                    setIsZoomed(false);
                    setMobileSheet('none');
                  }}
                >
                  <div className="page-thumb-wrap">
                    <img
                      src={page.processedDataUrl}
                      alt={`Página ${idx + 1}`}
                      className="page-thumb"
                    />
                    <span className="page-badge">{idx + 1}</span>
                  </div>
                  <div className="page-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={idx === 0}
                      onClick={() => handleMovePage(idx, -1)}
                      aria-label="Subir"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      disabled={idx === pages.length - 1}
                      onClick={() => handleMovePage(idx, 1)}
                      aria-label="Bajar"
                    >
                      <ArrowDown size={13} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn"
                      onClick={() => handleDuplicatePage(page)}
                      aria-label="Duplicar"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      className="mini-btn danger"
                      onClick={() => handleDeletePage(page.id)}
                      aria-label="Eliminar"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="filmstrip-footer">
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => void handleOpenCamera()}
            >
              <Camera size={15} />
              Cámara
            </button>
            <button
              type="button"
              className="btn btn-soft"
              onClick={() => {
                setMobileSheet('none');
                fileInputRef.current?.click();
              }}
            >
              <Upload size={15} />
              Galería
            </button>
          </div>
        </aside>

        {/* Center Optical Stage */}
        <main
          className={`stage ${isDraggingFile ? 'drag-over' : ''}`}
          onDragOver={onDragOver}
          onDragLeave={onDragLeave}
          onDrop={onDrop}
        >
          {isProcessing && (
            <div className="processing-pill" role="status">
              <Loader2 size={14} className="spin" />
              Procesando...
            </div>
          )}

          <div className="stage-body">
            {stageMode === 'camera' ? (
              <CameraModal
                onCapture={handleCameraCapture}
                onClose={() => setStageMode('review')}
              />
            ) : !selectedPage ? (
              <div className="empty-stage">
                <div className="empty-icon-ring">
                  <Scan size={28} strokeWidth={1.7} />
                </div>
                <h1 className="empty-title">Escanea un documento</h1>
                <p className="empty-desc">
                  Recorte automático, corrección de perspectiva y exportación a PDF al instante.
                </p>

                <div className="empty-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-lg btn-pill"
                    onClick={() => void handleOpenCamera()}
                  >
                    <Camera size={17} />
                    Abrir cámara
                  </button>
                  <div className="empty-secondary-row">
                    <button
                      type="button"
                      className="btn btn-ghost-dark btn-pill"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <ImagePlus size={15} />
                      Subir imagen
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost-dark btn-pill"
                      onClick={handleLoadSample}
                    >
                      <Sparkles size={15} />
                      Probar ejemplo
                    </button>
                  </div>
                </div>
              </div>
            ) : stageMode === 'crop' && draftCorners ? (
              <CornerEditor
                imageSrc={selectedPage.originalDataUrl}
                corners={draftCorners}
                onChange={setDraftCorners}
              />
            ) : (
              <div className="preview-frame">
                <img
                  src={isComparing ? selectedPage.originalDataUrl : selectedPage.processedDataUrl}
                  alt={selectedPage.name}
                  className={`preview-image ${isZoomed ? 'zoomed' : ''}`}
                  draggable={false}
                />
                {isComparing && <span className="compare-badge">Original</span>}
              </div>
            )}
          </div>

          {/* Floating Dock — Crop Mode */}
          {stageMode === 'crop' && selectedPage && draftCorners && (
            <div className="stage-dock">
              <button
                type="button"
                className="dock-btn"
                onClick={handleRedetectEdges}
                title="Detectar bordes"
              >
                <Sparkles size={15} />
                <span>Auto</span>
              </button>
              <button
                type="button"
                className="dock-btn"
                onClick={() => setDraftCorners(FULL_FRAME_CORNERS)}
                title="Sin recorte"
              >
                <span>Completo</span>
              </button>
              <span className="dock-divider" />
              <button
                type="button"
                className="dock-btn"
                onClick={() => setStageMode('review')}
                title="Cancelar"
              >
                <X size={16} />
              </button>
              <button
                type="button"
                className="btn btn-primary btn-pill"
                style={{ height: 34, padding: '0 14px' }}
                onClick={handleConfirmCrop}
              >
                <Check size={15} />
                Aplicar
              </button>
            </div>
          )}

          {/* Floating Dock — Review Mode */}
          {stageMode === 'review' && selectedPage && (
            <div className="stage-dock">
              <button
                type="button"
                className="dock-btn"
                onClick={() => {
                  setDraftCorners(selectedPage.corners);
                  setStageMode('crop');
                }}
              >
                <Crop size={15} />
                <span>Recortar</span>
              </button>
              <button
                type="button"
                className="dock-btn"
                onClick={() => handleRotate(90)}
              >
                <RotateCw size={15} />
                <span>Rotar</span>
              </button>
              <button
                type="button"
                className="dock-btn"
                onPointerDown={() => setIsComparing(true)}
                onPointerUp={() => setIsComparing(false)}
                onPointerLeave={() => setIsComparing(false)}
              >
                <Eye size={15} />
                <span>Original</span>
              </button>
              <button
                type="button"
                className="dock-btn desktop-only"
                onClick={() => setIsZoomed((z) => !z)}
              >
                {isZoomed ? <ZoomOut size={15} /> : <ZoomIn size={15} />}
                <span>{isZoomed ? 'Ajustar' : '100%'}</span>
              </button>
            </div>
          )}
        </main>

        {/* Right Inspector / Mobile Adjustments Sheet */}
        <aside
          className={`inspector ${mobileSheet === 'adjust' ? 'mobile-open' : ''}`}
          aria-label="Ajustes de escaneo"
        >
          <div className="sheet-handle mobile-only" aria-hidden="true" />
          <div className="panel-header">
            <span className="panel-title">Filtros y ajustes</span>
            <button
              type="button"
              className="mini-btn mobile-only"
              onClick={() => setMobileSheet('none')}
              aria-label="Cerrar"
            >
              <X size={17} />
            </button>
          </div>

          {!selectedPage ? (
            <div className="inspector-empty">
              Escanea o sube una página para aplicar filtros y ajustes.
            </div>
          ) : (
            <div className="inspector-content">
              {/* Filter Chips */}
              <section className="inspector-section">
                <div className="filter-grid">
                  {FILTER_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`filter-chip ${
                        selectedPage.adjustments.filter === opt.id ? 'active' : ''
                      }`}
                      onClick={() => updateSelectedAdjustments({ filter: opt.id }, true)}
                    >
                      <span className={`filter-swatch ${opt.swatchClass}`} />
                      <span className="filter-name">{opt.label}</span>
                    </button>
                  ))}
                </div>
              </section>

              {/* Sliders */}
              <section className="inspector-section">
                <div className="section-label-row">
                  <span className="section-label">Luz y contraste</span>
                  {(selectedPage.adjustments.brightness !== 0 ||
                    selectedPage.adjustments.contrast !== 0) && (
                    <button
                      type="button"
                      className="reset-link"
                      onClick={() =>
                        updateSelectedAdjustments({ brightness: 0, contrast: 0 }, true)
                      }
                    >
                      Restablecer
                    </button>
                  )}
                </div>

                <div className="slider-group">
                  <label className="slider-row">
                    <span className="slider-header">
                      <span>Brillo</span>
                      <span className="slider-val">
                        {selectedPage.adjustments.brightness > 0
                          ? `+${selectedPage.adjustments.brightness}`
                          : selectedPage.adjustments.brightness}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={-50}
                      max={50}
                      value={selectedPage.adjustments.brightness}
                      onChange={(e) =>
                        updateSelectedAdjustments({ brightness: Number(e.target.value) }, false)
                      }
                    />
                  </label>

                  <label className="slider-row">
                    <span className="slider-header">
                      <span>Contraste</span>
                      <span className="slider-val">
                        {selectedPage.adjustments.contrast > 0
                          ? `+${selectedPage.adjustments.contrast}`
                          : selectedPage.adjustments.contrast}
                      </span>
                    </span>
                    <input
                      type="range"
                      min={-50}
                      max={50}
                      value={selectedPage.adjustments.contrast}
                      onChange={(e) =>
                        updateSelectedAdjustments({ contrast: Number(e.target.value) }, false)
                      }
                    />
                  </label>
                </div>
              </section>

              {/* Rotation & PDF Size */}
              <section className="inspector-section" style={{ borderBottom: 'none' }}>
                <div className="geometry-row">
                  <button
                    type="button"
                    className="btn btn-soft"
                    onClick={() => handleRotate(-90)}
                  >
                    <RotateCcw size={15} />
                    -90°
                  </button>
                  <button
                    type="button"
                    className="btn btn-soft"
                    onClick={() => handleRotate(90)}
                  >
                    <RotateCw size={15} />
                    +90°
                  </button>
                  <select
                    className="select-compact mobile-only"
                    value={pdfPageSize}
                    onChange={(e) => setPdfPageSize(e.target.value as PdfPageSize)}
                    aria-label="Formato PDF"
                  >
                    <option value="a4">PDF A4</option>
                    <option value="letter">PDF Carta</option>
                    <option value="fit">Ajustado</option>
                  </select>
                </div>
              </section>
            </div>
          )}
        </aside>
      </div>

      {/* Clean Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Navegación principal">
        <button
          type="button"
          className={`mobile-nav-btn ${stageMode === 'camera' ? 'active' : ''}`}
          onClick={() => void handleOpenCamera()}
        >
          <Camera size={20} strokeWidth={1.9} />
          <span>Cámara</span>
        </button>

        <button
          type="button"
          className="mobile-nav-btn"
          onClick={() => {
            setMobileSheet('none');
            fileInputRef.current?.click();
          }}
        >
          <ImagePlus size={20} strokeWidth={1.9} />
          <span>Galería</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${mobileSheet === 'pages' ? 'active' : ''}`}
          onClick={() => setMobileSheet((s) => (s === 'pages' ? 'none' : 'pages'))}
        >
          <span className="mobile-nav-icon-wrap">
            <Layers size={20} strokeWidth={1.9} />
            {pages.length > 0 && <span className="mobile-nav-badge">{pages.length}</span>}
          </span>
          <span>Páginas</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-btn ${mobileSheet === 'adjust' ? 'active' : ''}`}
          disabled={!selectedPage}
          onClick={() => setMobileSheet((s) => (s === 'adjust' ? 'none' : 'adjust'))}
        >
          <SlidersHorizontal size={20} strokeWidth={1.9} />
          <span>Filtros</span>
        </button>
      </nav>

      {/* Subtle Toast */}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
