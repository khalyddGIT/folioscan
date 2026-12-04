import React, { useEffect, useRef, useState } from 'react';
import { CameraOff, RefreshCw, X } from 'lucide-react';

interface CameraModalProps {
  onCapture: (dataUrl: string) => void;
  onClose: () => void;
}

export const CameraModal: React.FC<CameraModalProps> = ({ onCapture, onClose }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [flashing, setFlashing] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const startCamera = async () => {
      setError(null);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Este navegador no permite acceso directo a la cámara. Puedes subir una foto desde tu dispositivo.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 2560 },
            height: { ideal: 1920 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.name : '';
        if (msg === 'NotAllowedError' || msg === 'PermissionDeniedError') {
          setError('Permiso de cámara denegado. Habilita el acceso a la cámara en tu navegador o sube una imagen.');
        } else if (msg === 'NotFoundError' || msg === 'DevicesNotFoundError') {
          setError('No se detectó ninguna cámara disponible en este equipo.');
        } else {
          setError('No se pudo iniciar la cámara. Verifica que no esté siendo usada por otra aplicación.');
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [facingMode]);

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    setFlashing(true);
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
    setTimeout(() => {
      setFlashing(false);
      onCapture(dataUrl);
    }, 180);
  };

  return (
    <div className="camera-view">
      <div className="camera-viewport">
        {error ? (
          <div
            style={{
              height: '100%',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <div className="camera-error">
              <CameraOff size={36} style={{ marginBottom: 12, color: '#9aa4b5' }} />
              <p style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.5 }}>{error}</p>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Volver al escáner
              </button>
            </div>
          </div>
        ) : (
          <>
            <video ref={videoRef} className="camera-video" playsInline muted autoPlay />
            <div className="camera-guide" aria-hidden="true" />
            <div className={`camera-flash ${flashing ? 'active' : ''}`} />
          </>
        )}
      </div>

      {!error && (
        <div className="stage-dock">
          <button
            type="button"
            className="btn btn-ghost-dark"
            onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
            title="Cambiar cámara"
          >
            <RefreshCw size={15} />
            Cambiar cámara
          </button>

          <button
            type="button"
            className="shutter-btn"
            onClick={handleCapture}
            aria-label="Capturar documento"
            title="Capturar documento"
          />

          <button type="button" className="btn btn-ghost-dark" onClick={onClose}>
            <X size={15} />
            Cancelar
          </button>
        </div>
      )}
    </div>
  );
};
