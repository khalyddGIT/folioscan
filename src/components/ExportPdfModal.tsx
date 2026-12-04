import React, { useEffect, useState } from 'react';
import { Check, FileDown, Loader2, X } from 'lucide-react';
import {
  estimatePdfSizes,
  exportPagesToPdf,
  formatBytes,
  PDF_QUALITY_PROFILES,
} from '../lib/exportPdf';
import type { PdfPageSize, PdfQuality, ScannedPage } from '../types/scanner';

interface ExportPdfModalProps {
  title: string;
  pages: ScannedPage[];
  initialPageSize: PdfPageSize;
  onClose: () => void;
  onExported: (message: string) => void;
}

export const ExportPdfModal: React.FC<ExportPdfModalProps> = ({
  title,
  pages,
  initialPageSize,
  onClose,
  onExported,
}) => {
  const [quality, setQuality] = useState<PdfQuality>('balanced');
  const [pageSize, setPageSize] = useState<PdfPageSize>(initialPageSize);
  const [sizes, setSizes] = useState<Record<PdfQuality, number> | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setSizes(null);
    estimatePdfSizes(pages)
      .then((res) => {
        if (!cancelled) setSizes(res);
      })
      .catch(() => {
        if (!cancelled) setSizes(null);
      });
    return () => {
      cancelled = true;
    };
  }, [pages]);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      await exportPagesToPdf(pages, title, pageSize, quality);
      const sizeLabel = sizes ? ` · ~${formatBytes(sizes[quality])}` : '';
      onExported(`PDF exportado (${pages.length} ${pages.length === 1 ? 'pág.' : 'págs.'}${sizeLabel})`);
      onClose();
    } catch {
      onExported('No se pudo exportar el PDF');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="Exportar PDF">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 className="modal-title">Exportar PDF</h2>
            <p className="modal-subtitle">
              {title || 'Documento'} · {pages.length} {pages.length === 1 ? 'página' : 'páginas'}
            </p>
          </div>
          <button type="button" className="mini-btn" onClick={onClose} aria-label="Cerrar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="modal-section-label">Tamaño y calidad</div>
          <div className="quality-list">
            {PDF_QUALITY_PROFILES.map((profile) => {
              const selected = quality === profile.id;
              const estBytes = sizes ? sizes[profile.id] : null;
              return (
                <button
                  key={profile.id}
                  type="button"
                  className={`quality-option ${selected ? 'active' : ''}`}
                  onClick={() => setQuality(profile.id)}
                >
                  <div className="quality-option-main">
                    <span className="quality-name">{profile.label}</span>
                    <span className="quality-desc">{profile.desc}</span>
                  </div>
                  <div className="quality-option-right">
                    <span className="quality-size">
                      {estBytes ? `~${formatBytes(estBytes)}` : '...'}
                    </span>
                    <span className={`quality-radio ${selected ? 'checked' : ''}`}>
                      {selected && <Check size={12} strokeWidth={3} />}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="modal-section-label" style={{ marginTop: 16 }}>
            Formato de hoja
          </div>
          <div className="segmented-row">
            {(
              [
                ['a4', 'A4'],
                ['letter', 'Carta'],
                ['fit', 'Ajustado'],
              ] as [PdfPageSize, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`segmented-btn ${pageSize === val ? 'active' : ''}`}
                onClick={() => setPageSize(val)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-primary btn-pill"
            style={{ width: '100%', height: 44, fontSize: 14 }}
            disabled={isExporting || pages.length === 0}
            onClick={() => void handleExport()}
          >
            {isExporting ? (
              <>
                <Loader2 size={16} className="spin" />
                Optimizando PDF...
              </>
            ) : (
              <>
                <FileDown size={16} />
                Exportar PDF {sizes ? `(~${formatBytes(sizes[quality])})` : ''}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
