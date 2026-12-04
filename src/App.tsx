import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera as NativeCamera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  Check,
  Copy,
  Crop,
  Download,
  Eye,
  FileDown,
  FileText,
  Folder,
  FolderPlus,
  ImagePlus,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  RotateCw,
  Scan,
  Search,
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
import { ExportPdfModal } from './components/ExportPdfModal';
import { detectDocumentCorners } from './lib/edgeDetect';
import { downloadSingleImage } from './lib/exportPdf';
import { loadImage, processPageImage, readFileAsDataUrl } from './lib/imageLoader';
import { generateSampleDocumentDataUrl } from './lib/sampleDocument';
import {
  DEFAULT_FOLDER_ID,
  deleteDocument,
  deleteFolderAndDocs,
  loadLibrary,
  saveDocument,
  saveFolder,
} from './lib/storage';
import type {
  Corners,
  FilterMode,
  PageAdjustments,
  PdfPageSize,
  ProjectFolder,
  ScanDocument,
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

const FOLDER_ACCENTS = ['#0057FF', '#0D9488', '#D97706', '#E03E2D', '#6D28D9', '#374151'];

async function uriToPersistentDataUrl(uri: string): Promise<string> {
  if (uri.startsWith('data:')) return uri;
  const response = await fetch(uri);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la imagen capturada'));
    reader.readAsDataURL(blob);
  });
}

function formatShortDate(ts: number): string {
  return new Intl.DateTimeFormat('es', {
    day: '2-digit',
    month: 'short',
  }).format(new Date(ts));
}

export default function App() {
  // Library state (persisted in IndexedDB)
  const [folders, setFolders] = useState<ProjectFolder[]>([]);
  const [documents, setDocuments] = useState<ScanDocument[]>([]);
  const [isLibraryReady, setIsLibraryReady] = useState(false);

  // Navigation: home (project folders) -> folder (documents in folder) -> editor (scanner)
  const [view, setView] = useState<'home' | 'folder' | 'editor'>('home');
  const [activeFolderId, setActiveFolderId] = useState<string>(DEFAULT_FOLDER_ID);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Folder create/rename dialog
  const [folderDialog, setFolderDialog] = useState<{
    mode: 'create' | 'rename';
    folderId?: string;
    name: string;
    accent: string;
  } | null>(null);

  // Export PDF Modal
  const [exportModal, setExportModal] = useState<{
    title: string;
    pages: ScannedPage[];
  } | null>(null);

  // Editor state
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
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

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // Load persisted library on startup
  useEffect(() => {
    loadLibrary()
      .then(({ folders: loadedFolders, documents: loadedDocs }) => {
        setFolders(loadedFolders);
        setDocuments(loadedDocs);
        if (loadedFolders.length > 0) {
          setActiveFolderId(loadedFolders[0].id);
        }
      })
      .finally(() => setIsLibraryReady(true));

    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (reprocessTimerRef.current) window.clearTimeout(reprocessTimerRef.current);
    };
  }, []);

  const activeFolder = useMemo(
    () => folders.find((f) => f.id === activeFolderId) ?? folders[0] ?? null,
    [folders, activeFolderId]
  );

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? null,
    [documents, activeDocId]
  );

  const pages = activeDoc?.pages ?? [];
  const selectedPage = pages.find((p) => p.id === selectedPageId) ?? null;
  const selectedIndex = selectedPage ? pages.findIndex((p) => p.id === selectedPage.id) : -1;

  /** Persists a document update cleanly to React state + IndexedDB */
  const commitDocument = useCallback((updatedDoc: ScanDocument) => {
    setDocuments((prev) => {
      const exists = prev.some((d) => d.id === updatedDoc.id);
      const next = exists
        ? prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d))
        : [updatedDoc, ...prev];
      return next.sort((a, b) => b.updatedAt - a.updatedAt);
    });
    void saveDocument(updatedDoc);

    // Bump folder's updatedAt
    setFolders((prev) =>
      prev.map((f) => {
        if (f.id !== updatedDoc.folderId) return f;
        const bumped = { ...f, updatedAt: Date.now() };
        void saveFolder(bumped);
        return bumped;
      })
    );
  }, []);

  /** Creates a new document inside a given folder and enters the editor */
  const createAndOpenDocument = useCallback(
    (folderId: string, openCameraImmediately = false) => {
      const folderDocsCount = documents.filter((d) => d.folderId === folderId).length;
      const newDoc: ScanDocument = {
        id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        folderId,
        title: `Documento ${folderDocsCount + 1}`,
        pages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      commitDocument(newDoc);
      setActiveFolderId(folderId);
      setActiveDocId(newDoc.id);
      setSelectedPageId(null);
      setStageMode('review');
      setMobileSheet('none');
      setView('editor');

      if (openCameraImmediately) {
        // Trigger camera right after mounting editor
        setTimeout(() => {
          void openCameraForDoc(newDoc);
        }, 60);
      }
      return newDoc;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [documents, commitDocument]
  );

  /** Adds a new page into targetDoc (or activeDoc), auto-detects edges, and opens crop mode */
  const ingestImageForDoc = useCallback(
    async (targetDoc: ScanDocument, rawSrc: string, label: string, openCrop = true) => {
      setIsProcessing(true);
      try {
        const persistentDataUrl = await uriToPersistentDataUrl(rawSrc);
        const img = await loadImage(persistentDataUrl);
        const detectedCorners = detectDocumentCorners(img);
        const processed = await processPageImage(
          persistentDataUrl,
          detectedCorners,
          DEFAULT_ADJUSTMENTS
        );

        const newPage: ScannedPage = {
          id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: label,
          originalDataUrl: persistentDataUrl,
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

        const updatedDoc: ScanDocument = {
          ...targetDoc,
          pages: [...targetDoc.pages, newPage],
          updatedAt: Date.now(),
        };
        commitDocument(updatedDoc);
        setSelectedPageId(newPage.id);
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
        return updatedDoc;
      } catch {
        showToast('No se pudo procesar la imagen');
        return targetDoc;
      } finally {
        setIsProcessing(false);
      }
    },
    [commitDocument, showToast]
  );

  const openCameraForDoc = async (docOverride?: ScanDocument) => {
    const target = docOverride ?? activeDoc;
    if (!target) return;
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
          await ingestImageForDoc(target, photo.webPath, `Captura ${target.pages.length + 1}`, true);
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

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !activeDoc) return;
    const validFiles = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (validFiles.length === 0) {
      showToast('Selecciona imágenes JPG, PNG o WebP');
      return;
    }

    let currentDoc = activeDoc;
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const dataUrl = await readFileAsDataUrl(file);
      const isLast = i === validFiles.length - 1;
      currentDoc = await ingestImageForDoc(currentDoc, dataUrl, file.name, isLast);
    }
  };

  const handleLoadSample = async () => {
    if (!activeDoc) return;
    const sampleUrl = generateSampleDocumentDataUrl();
    await ingestImageForDoc(activeDoc, sampleUrl, 'Factura de ejemplo', true);
  };

  const handleCameraCapture = async (dataUrl: string) => {
    setStageMode('review');
    if (!activeDoc) return;
    await ingestImageForDoc(activeDoc, dataUrl, `Captura ${activeDoc.pages.length + 1}`, true);
  };

  const handleConfirmCrop = async () => {
    if (!activeDoc || !selectedPage || !draftCorners) return;
    setIsProcessing(true);
    try {
      const processed = await processPageImage(
        selectedPage.originalDataUrl,
        draftCorners,
        selectedPage.adjustments
      );

      const updatedDoc: ScanDocument = {
        ...activeDoc,
        pages: activeDoc.pages.map((p) =>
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
        ),
        updatedAt: Date.now(),
      };
      commitDocument(updatedDoc);
      setStageMode('review');
      showToast('Documento guardado');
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
    if (!activeDoc || !selectedPage) return;
    const nextAdjustments: PageAdjustments = {
      ...selectedPage.adjustments,
      ...patch,
    };

    const docSnapshot = activeDoc;
    const pageSnapshot = selectedPage;

    // Optimistic UI update
    setDocuments((prev) =>
      prev.map((d) =>
        d.id === docSnapshot.id
          ? {
              ...d,
              pages: d.pages.map((p) =>
                p.id === pageSnapshot.id ? { ...p, adjustments: nextAdjustments } : p
              ),
            }
          : d
      )
    );

    const runRender = async () => {
      setIsProcessing(true);
      try {
        const processed = await processPageImage(
          pageSnapshot.originalDataUrl,
          pageSnapshot.corners,
          nextAdjustments
        );
        const updatedDoc: ScanDocument = {
          ...docSnapshot,
          pages: docSnapshot.pages.map((p) =>
            p.id === pageSnapshot.id
              ? {
                  ...p,
                  adjustments: nextAdjustments,
                  processedDataUrl: processed.dataUrl,
                  processedWidth: processed.width,
                  processedHeight: processed.height,
                }
              : p
          ),
          updatedAt: Date.now(),
        };
        commitDocument(updatedDoc);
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
    if (!activeDoc) return;
    const target = index + direction;
    if (target < 0 || target >= activeDoc.pages.length) return;
    const nextPages = [...activeDoc.pages];
    [nextPages[index], nextPages[target]] = [nextPages[target], nextPages[index]];
    commitDocument({ ...activeDoc, pages: nextPages, updatedAt: Date.now() });
  };

  const handleDuplicatePage = (page: ScannedPage) => {
    if (!activeDoc) return;
    const copy: ScannedPage = {
      ...page,
      id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: `${page.name} (copia)`,
      createdAt: Date.now(),
    };
    const idx = activeDoc.pages.findIndex((p) => p.id === page.id);
    const nextPages = [...activeDoc.pages];
    nextPages.splice(idx + 1, 0, copy);
    commitDocument({ ...activeDoc, pages: nextPages, updatedAt: Date.now() });
    setSelectedPageId(copy.id);
    showToast('Página duplicada');
  };

  const handleDeletePage = (pageId: string) => {
    if (!activeDoc) return;
    const idx = activeDoc.pages.findIndex((p) => p.id === pageId);
    const nextPages = activeDoc.pages.filter((p) => p.id !== pageId);
    commitDocument({ ...activeDoc, pages: nextPages, updatedAt: Date.now() });
    if (selectedPageId === pageId) {
      const fallback = nextPages[Math.min(idx, nextPages.length - 1)] ?? null;
      setSelectedPageId(fallback ? fallback.id : null);
      setStageMode('review');
    }
    showToast('Página eliminada');
  };

  const handleDownloadJpg = async () => {
    if (!selectedPage || !activeDoc) return;
    try {
      await downloadSingleImage(selectedPage, activeDoc.title, Math.max(0, selectedIndex), 'jpeg');
      showToast('Imagen lista');
    } catch {
      showToast('No se pudo guardar la imagen');
    }
  };

  // Folder CRUD
  const handleSaveFolderDialog = async () => {
    if (!folderDialog) return;
    const cleanName = folderDialog.name.trim();
    if (!cleanName) return;

    if (folderDialog.mode === 'create') {
      const newFolder: ProjectFolder = {
        id: `folder-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        accent: folderDialog.accent,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setFolders((prev) => [newFolder, ...prev]);
      await saveFolder(newFolder);
      setActiveFolderId(newFolder.id);
      setView('folder');
      showToast(`Proyecto «${cleanName}» creado`);
    } else if (folderDialog.folderId) {
      const target = folders.find((f) => f.id === folderDialog.folderId);
      if (target) {
        const updated: ProjectFolder = {
          ...target,
          name: cleanName,
          accent: folderDialog.accent,
          updatedAt: Date.now(),
        };
        setFolders((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        await saveFolder(updated);
        showToast('Proyecto actualizado');
      }
    }
    setFolderDialog(null);
  };

  const handleDeleteFolder = async (folder: ProjectFolder) => {
    if (folders.length <= 1) {
      showToast('Debe existir al menos una carpeta');
      return;
    }
    await deleteFolderAndDocs(folder.id);
    setDocuments((prev) => prev.filter((d) => d.folderId !== folder.id));
    setFolders((prev) => {
      const remaining = prev.filter((f) => f.id !== folder.id);
      if (activeFolderId === folder.id && remaining[0]) {
        setActiveFolderId(remaining[0].id);
      }
      return remaining;
    });
    if (view === 'folder' && activeFolderId === folder.id) {
      setView('home');
    }
    showToast(`Proyecto «${folder.name}» eliminado`);
  };

  const handleDeleteDoc = async (doc: ScanDocument) => {
    await deleteDocument(doc.id);
    setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    if (activeDocId === doc.id) {
      setActiveDocId(null);
      setView('folder');
    }
    showToast('Documento eliminado');
  };

  const handleMoveDocToFolder = (doc: ScanDocument, newFolderId: string) => {
    if (doc.folderId === newFolderId) return;
    commitDocument({ ...doc, folderId: newFolderId, updatedAt: Date.now() });
    const targetFolder = folders.find((f) => f.id === newFolderId);
    showToast(`Movido a «${targetFolder?.name ?? 'Carpeta'}»`);
  };

  const handleExitEditor = () => {
    // Clean up empty unsaved document if user created it and took 0 pages
    if (activeDoc && activeDoc.pages.length === 0) {
      void deleteDocument(activeDoc.id);
      setDocuments((prev) => prev.filter((d) => d.id !== activeDoc.id));
    }
    setStageMode('review');
    setMobileSheet('none');
    setView('folder');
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

  // Filtered lists for search
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleFolders = useMemo(() => {
    if (!normalizedQuery) return folders;
    return folders.filter((f) => {
      if (f.name.toLowerCase().includes(normalizedQuery)) return true;
      return documents.some(
        (d) => d.folderId === f.id && d.title.toLowerCase().includes(normalizedQuery)
      );
    });
  }, [folders, documents, normalizedQuery]);

  const folderDocuments = useMemo(
    () => documents.filter((d) => d.folderId === activeFolder?.id),
    [documents, activeFolder]
  );

  const folderMergedPages = useMemo(
    () => folderDocuments.flatMap((d) => d.pages),
    [folderDocuments]
  );

  // Loading state while IndexedDB hydrates (<30ms)
  if (!isLibraryReady) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <Loader2 size={24} className="spin" style={{ color: 'var(--accent-optical)' }} />
      </div>
    );
  }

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

      {/* ===================== VIEW 1: HOME (PROJECT FOLDERS) ===================== */}
      {view === 'home' && (
        <>
          <header className="topbar">
            <div className="topbar-left">
              <div className="brand-mark" aria-hidden="true">
                <Scan size={16} strokeWidth={2.2} />
              </div>
              <span className="brand-name">FolioScan</span>
            </div>

            <div className="topbar-actions">
              <button
                type="button"
                className="btn btn-soft btn-pill"
                onClick={() =>
                  setFolderDialog({
                    mode: 'create',
                    name: '',
                    accent: FOLDER_ACCENTS[folders.length % FOLDER_ACCENTS.length],
                  })
                }
              >
                <FolderPlus size={16} />
                <span>Nuevo proyecto</span>
              </button>
            </div>
          </header>

          <main className="library-main">
            <div className="library-container">
              <div className="library-hero-row">
                <div>
                  <h1 className="library-heading">Proyectos</h1>
                  <p className="library-sub">
                    {folders.length} {folders.length === 1 ? 'carpeta' : 'carpetas'} ·{' '}
                    {documents.length} {documents.length === 1 ? 'documento' : 'documentos'}
                  </p>
                </div>

                {(folders.length > 2 || documents.length > 2) && (
                  <div className="search-box">
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Buscar proyecto o documento..."
                      className="search-input"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        className="mini-btn"
                        onClick={() => setSearchQuery('')}
                        aria-label="Limpiar búsqueda"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="folder-grid">
                {visibleFolders.map((folder) => {
                  const docs = documents.filter((d) => d.folderId === folder.id);
                  const allPages = docs.flatMap((d) => d.pages);
                  const coverThumb = allPages[0]?.processedDataUrl ?? null;

                  return (
                    <div
                      key={folder.id}
                      className="folder-card"
                      onClick={() => {
                        setActiveFolderId(folder.id);
                        setView('folder');
                      }}
                    >
                      <div className="folder-cover">
                        {coverThumb ? (
                          <img src={coverThumb} alt={folder.name} className="folder-cover-img" />
                        ) : (
                          <div className="folder-cover-empty">
                            <Folder size={28} style={{ color: folder.accent, opacity: 0.7 }} />
                          </div>
                        )}
                        <span
                          className="folder-accent-dot"
                          style={{ background: folder.accent }}
                        />
                      </div>

                      <div className="folder-card-body">
                        <div className="folder-card-title">{folder.name}</div>
                        <div className="folder-card-meta">
                          {docs.length} {docs.length === 1 ? 'doc' : 'docs'} · {allPages.length}{' '}
                          {allPages.length === 1 ? 'pág.' : 'págs.'}
                        </div>
                      </div>

                      <div
                        className="folder-card-actions"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {allPages.length > 0 && (
                          <button
                            type="button"
                            className="mini-btn"
                            title="Exportar todo el proyecto en 1 PDF"
                            aria-label="Exportar proyecto en PDF"
                            onClick={() =>
                              setExportModal({ title: folder.name, pages: allPages })
                            }
                          >
                            <FileDown size={15} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="mini-btn"
                          title="Renombrar proyecto"
                          aria-label="Renombrar proyecto"
                          onClick={() =>
                            setFolderDialog({
                              mode: 'rename',
                              folderId: folder.id,
                              name: folder.name,
                              accent: folder.accent,
                            })
                          }
                        >
                          <Pencil size={14} />
                        </button>
                        {folders.length > 1 && (
                          <button
                            type="button"
                            className="mini-btn danger"
                            title="Eliminar proyecto"
                            aria-label="Eliminar proyecto"
                            onClick={() => void handleDeleteFolder(folder)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </main>

          {/* Primary Quick Scan Floating CTA */}
          <div className="fab-bar">
            <button
              type="button"
              className="btn btn-primary btn-lg btn-pill fab-btn"
              onClick={() =>
                createAndOpenDocument(activeFolder?.id ?? DEFAULT_FOLDER_ID, true)
              }
            >
              <Camera size={18} />
              Nuevo escaneo
            </button>
          </div>
        </>
      )}

      {/* ===================== VIEW 2: FOLDER DETAIL (DOCUMENTS) ===================== */}
      {view === 'folder' && activeFolder && (
        <>
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="btn btn-icon-ghost"
                onClick={() => setView('home')}
                aria-label="Volver a proyectos"
              >
                <ArrowLeft size={19} />
              </button>
              <span
                className="folder-inline-dot"
                style={{ background: activeFolder.accent }}
              />
              <span className="folder-header-title">{activeFolder.name}</span>
            </div>

            <div className="topbar-actions">
              {folderMergedPages.length > 0 && (
                <button
                  type="button"
                  className="btn btn-primary btn-pill"
                  onClick={() =>
                    setExportModal({
                      title: activeFolder.name,
                      pages: folderMergedPages,
                    })
                  }
                >
                  <FileDown size={15} />
                  <span>Unir PDF</span>
                  <span className="btn-count">{folderMergedPages.length}</span>
                </button>
              )}
            </div>
          </header>

          <main className="library-main">
            <div className="library-container">
              {folderDocuments.length === 0 ? (
                <div className="folder-empty-state">
                  <div className="folder-empty-icon">
                    <FileText size={28} />
                  </div>
                  <h2 className="folder-empty-title">Carpeta vacía</h2>
                  <p className="folder-empty-desc">
                    Escanea o sube documentos aquí. Luego podrás exportarlos por separado o
                    unir todo el proyecto en un solo PDF optimizado.
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-lg btn-pill"
                    onClick={() => createAndOpenDocument(activeFolder.id, true)}
                  >
                    <Camera size={17} />
                    Escanear primer documento
                  </button>
                </div>
              ) : (
                <div className="doc-list">
                  {folderDocuments.map((doc) => {
                    const thumb = doc.pages[0]?.processedDataUrl ?? null;
                    return (
                      <div
                        key={doc.id}
                        className="doc-row"
                        onClick={() => {
                          setActiveDocId(doc.id);
                          setSelectedPageId(doc.pages[0]?.id ?? null);
                          setStageMode('review');
                          setView('editor');
                        }}
                      >
                        <div className="doc-row-thumb">
                          {thumb ? (
                            <img src={thumb} alt={doc.title} />
                          ) : (
                            <FileText size={20} style={{ color: 'var(--ink-muted)' }} />
                          )}
                        </div>

                        <div className="doc-row-info">
                          <div className="doc-row-title">{doc.title}</div>
                          <div className="doc-row-meta">
                            {doc.pages.length} {doc.pages.length === 1 ? 'página' : 'páginas'} ·{' '}
                            {formatShortDate(doc.updatedAt)}
                          </div>
                        </div>

                        <div
                          className="doc-row-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {folders.length > 1 && (
                            <select
                              className="select-mini"
                              value={doc.folderId}
                              onChange={(e) => handleMoveDocToFolder(doc, e.target.value)}
                              aria-label="Mover a otro proyecto"
                              title="Mover a otro proyecto"
                            >
                              {folders.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.name}
                                </option>
                              ))}
                            </select>
                          )}
                          {doc.pages.length > 0 && (
                            <button
                              type="button"
                              className="mini-btn"
                              title="Exportar PDF"
                              aria-label="Exportar PDF"
                              onClick={() =>
                                setExportModal({ title: doc.title, pages: doc.pages })
                              }
                            >
                              <FileDown size={16} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="mini-btn danger"
                            title="Eliminar documento"
                            aria-label="Eliminar documento"
                            onClick={() => void handleDeleteDoc(doc)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </main>

          <div className="fab-bar">
            <button
              type="button"
              className="btn btn-primary btn-lg btn-pill fab-btn"
              onClick={() => createAndOpenDocument(activeFolder.id, false)}
            >
              <Plus size={18} />
              Nuevo documento
            </button>
          </div>
        </>
      )}

      {/* ===================== VIEW 3: DOCUMENT SCANNER EDITOR ===================== */}
      {view === 'editor' && activeDoc && (
        <>
          <header className="topbar">
            <div className="topbar-left">
              <button
                type="button"
                className="btn btn-icon-ghost"
                onClick={handleExitEditor}
                aria-label="Volver al proyecto"
              >
                <ArrowLeft size={19} />
              </button>
              <input
                type="text"
                className="doc-title-input"
                value={activeDoc.title}
                onChange={(e) =>
                  commitDocument({
                    ...activeDoc,
                    title: e.target.value,
                    updatedAt: Date.now(),
                  })
                }
                aria-label="Nombre del documento"
                placeholder="Sin título"
              />
            </div>

            {pages.length > 0 && (
              <div className="topbar-actions">
                <button
                  type="button"
                  className="btn btn-icon-ghost"
                  disabled={!selectedPage}
                  onClick={() => void handleDownloadJpg()}
                  title="Guardar imagen JPG"
                  aria-label="Guardar imagen JPG"
                >
                  <Download size={17} />
                </button>

                <button
                  type="button"
                  className="btn btn-primary btn-pill"
                  onClick={() => setExportModal({ title: activeDoc.title, pages })}
                >
                  <FileDown size={15} />
                  <span>PDF</span>
                  <span className="btn-count">{pages.length}</span>
                </button>
              </div>
            )}
          </header>

          <div className="workbench">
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
                      className={`page-card ${page.id === selectedPageId ? 'active' : ''}`}
                      onClick={() => {
                        setSelectedPageId(page.id);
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
                  onClick={() => void openCameraForDoc()}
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
                    <h1 className="empty-title">Añade tu primera página</h1>
                    <p className="empty-desc">
                      Se guardará automáticamente en «{activeFolder?.name ?? 'General'}».
                    </p>

                    <div className="empty-actions">
                      <button
                        type="button"
                        className="btn btn-primary btn-lg btn-pill"
                        onClick={() => void openCameraForDoc()}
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
                          onClick={() => void handleLoadSample()}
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
                      src={
                        isComparing ? selectedPage.originalDataUrl : selectedPage.processedDataUrl
                      }
                      alt={selectedPage.name}
                      className={`preview-image ${isZoomed ? 'zoomed' : ''}`}
                      draggable={false}
                    />
                    {isComparing && <span className="compare-badge">Original</span>}
                  </div>
                )}
              </div>

              {stageMode === 'crop' && selectedPage && draftCorners && (
                <div className="stage-dock">
                  <button
                    type="button"
                    className="dock-btn"
                    onClick={() => void handleRedetectEdges()}
                  >
                    <Sparkles size={15} />
                    <span>Auto</span>
                  </button>
                  <button
                    type="button"
                    className="dock-btn"
                    onClick={() => setDraftCorners(FULL_FRAME_CORNERS)}
                  >
                    <span>Completo</span>
                  </button>
                  <span className="dock-divider" />
                  <button
                    type="button"
                    className="dock-btn"
                    onClick={() => setStageMode('review')}
                    aria-label="Cancelar recorte"
                  >
                    <X size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-pill"
                    style={{ height: 34, padding: '0 14px' }}
                    onClick={() => void handleConfirmCrop()}
                  >
                    <Check size={15} />
                    Aplicar
                  </button>
                </div>
              )}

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

            {/* Right Inspector / Mobile Filters Sheet */}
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
                        className="select-compact"
                        value={pdfPageSize}
                        onChange={(e) => setPdfPageSize(e.target.value as PdfPageSize)}
                        aria-label="Formato PDF"
                      >
                        <option value="a4">A4</option>
                        <option value="letter">Carta</option>
                        <option value="fit">Ajustado</option>
                      </select>
                    </div>
                  </section>
                </div>
              )}
            </aside>
          </div>

          {/* Mobile Bottom Navigation in Editor */}
          <nav className="mobile-bottom-nav" aria-label="Navegación del escáner">
            <button
              type="button"
              className={`mobile-nav-btn ${stageMode === 'camera' ? 'active' : ''}`}
              onClick={() => void openCameraForDoc()}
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
        </>
      )}

      {/* ===================== CREATE / RENAME PROJECT FOLDER MODAL ===================== */}
      {folderDialog && (
        <div
          className="modal-overlay"
          onClick={() => setFolderDialog(null)}
          role="dialog"
          aria-modal="true"
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">
                {folderDialog.mode === 'create' ? 'Nuevo proyecto' : 'Editar proyecto'}
              </h2>
              <button
                type="button"
                className="mini-btn"
                onClick={() => setFolderDialog(null)}
                aria-label="Cerrar"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <label className="modal-section-label" htmlFor="folder-name-input">
                Nombre de la carpeta
              </label>
              <input
                id="folder-name-input"
                type="text"
                autoFocus
                className="modal-input"
                placeholder="Ej. Prácticas ELP, Facturas 2026..."
                value={folderDialog.name}
                onChange={(e) =>
                  setFolderDialog({ ...folderDialog, name: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveFolderDialog();
                }}
              />

              <div className="modal-section-label" style={{ marginTop: 16 }}>
                Color identificador
              </div>
              <div className="color-dot-row">
                {FOLDER_ACCENTS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`color-dot-btn ${folderDialog.accent === hex ? 'active' : ''}`}
                    style={{ background: hex }}
                    onClick={() => setFolderDialog({ ...folderDialog, accent: hex })}
                    aria-label={`Color ${hex}`}
                  />
                ))}
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-primary btn-pill"
                style={{ width: '100%', height: 42 }}
                disabled={!folderDialog.name.trim()}
                onClick={() => void handleSaveFolderDialog()}
              >
                {folderDialog.mode === 'create' ? 'Crear proyecto' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== EXPORT PDF OPTIMIZER MODAL ===================== */}
      {exportModal && (
        <ExportPdfModal
          title={exportModal.title}
          pages={exportModal.pages}
          initialPageSize={pdfPageSize}
          onClose={() => setExportModal(null)}
          onExported={(msg) => showToast(msg)}
        />
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
