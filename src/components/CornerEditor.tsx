import React, { useEffect, useRef, useState } from 'react';
import type { Corners, Point } from '../types/scanner';

interface CornerEditorProps {
  imageSrc: string;
  corners: Corners;
  onChange: (corners: Corners) => void;
}

type CornerKey = keyof Corners;
type EdgeKey = 'top' | 'right' | 'bottom' | 'left';

const CORNER_KEYS: CornerKey[] = ['tl', 'tr', 'br', 'bl'];

const CORNER_LABELS: Record<CornerKey, string> = {
  tl: 'Superior izquierda',
  tr: 'Superior derecha',
  br: 'Inferior derecha',
  bl: 'Inferior izquierda',
};

const EDGE_PAIRS: Record<EdgeKey, [CornerKey, CornerKey]> = {
  top: ['tl', 'tr'],
  right: ['tr', 'br'],
  bottom: ['bl', 'br'],
  left: ['tl', 'bl'],
};

function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Ensures the 4 corners always form a valid convex non-twisted quadrilateral */
function isConvexQuad(c: Corners): boolean {
  const pts = [c.tl, c.tr, c.br, c.bl];
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const cr = cross(pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]);
    if (Math.abs(cr) < 0.0005) return false;
    const s = cr > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

export const CornerEditor: React.FC<CornerEditorProps> = ({
  imageSrc,
  corners,
  onChange,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);

  const [activeKey, setActiveKey] = useState<CornerKey | null>(null);
  const [activeEdge, setActiveEdge] = useState<EdgeKey | null>(null);
  const edgeDragStartRef = useRef<{
    clientX: number;
    clientY: number;
    startCorners: Corners;
  } | null>(null);

  const [imgRect, setImgRect] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;

    const updateRect = () => {
      setImgRect({
        width: img.clientWidth,
        height: img.clientHeight,
      });
    };

    updateRect();
    const ro = new ResizeObserver(updateRect);
    ro.observe(img);
    return () => ro.disconnect();
  }, [imageSrc]);

  // Draw magnified loupe whenever dragging a corner
  useEffect(() => {
    if (!activeKey || !imgRef.current || !loupeCanvasRef.current) return;
    const img = imgRef.current;
    const canvas = loupeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx || !img.naturalWidth) return;

    const pt = corners[activeKey];
    const natX = pt.x * img.naturalWidth;
    const natY = pt.y * img.naturalHeight;

    const size = 120;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const zoom = 2.4;
    const srcSpan = Math.min(img.naturalWidth, img.naturalHeight) * (0.24 / zoom);
    const sx = natX - srcSpan / 2;
    const sy = natY - srcSpan / 2;

    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, srcSpan, srcSpan, 0, 0, size, size);
  }, [activeKey, corners]);

  const clampNorm = (v: number) => Math.max(0.005, Math.min(0.995, v));

  const updateCornerFromPointer = (key: CornerKey, clientX: number, clientY: number) => {
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const nx = clampNorm((clientX - rect.left) / rect.width);
    const ny = clampNorm((clientY - rect.top) / rect.height);

    const candidate: Corners = {
      ...corners,
      [key]: { x: nx, y: ny },
    };

    if (isConvexQuad(candidate)) {
      onChange(candidate);
    }
  };

  const handleCornerDown = (key: CornerKey) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveKey(key);
    updateCornerFromPointer(key, e.clientX, e.clientY);
  };

  const handleCornerMove = (key: CornerKey) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeKey !== key) return;
    e.preventDefault();
    updateCornerFromPointer(key, e.clientX, e.clientY);
  };

  const handleCornerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setActiveKey(null);
  };

  // Edge midpoint dragging (slides both corners of that edge smoothly)
  const handleEdgeDown = (edge: EdgeKey) => (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActiveEdge(edge);
    edgeDragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      startCorners: {
        tl: { ...corners.tl },
        tr: { ...corners.tr },
        br: { ...corners.br },
        bl: { ...corners.bl },
      },
    };
  };

  const handleEdgeMove = (edge: EdgeKey) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeEdge !== edge || !edgeDragStartRef.current || !containerRef.current) return;
    e.preventDefault();
    const rect = containerRef.current.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const { clientX, clientY, startCorners } = edgeDragStartRef.current;
    const dx = (e.clientX - clientX) / rect.width;
    const dy = (e.clientY - clientY) / rect.height;
    const [k1, k2] = EDGE_PAIRS[edge];

    const candidate: Corners = {
      ...startCorners,
      [k1]: {
        x: clampNorm(startCorners[k1].x + (edge === 'left' || edge === 'right' ? dx : 0)),
        y: clampNorm(startCorners[k1].y + (edge === 'top' || edge === 'bottom' ? dy : 0)),
      },
      [k2]: {
        x: clampNorm(startCorners[k2].x + (edge === 'left' || edge === 'right' ? dx : 0)),
        y: clampNorm(startCorners[k2].y + (edge === 'top' || edge === 'bottom' ? dy : 0)),
      },
    };

    if (isConvexQuad(candidate)) {
      onChange(candidate);
    }
  };

  const handleEdgeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setActiveEdge(null);
    edgeDragStartRef.current = null;
  };

  const toPx = (pt: Point) => ({
    x: pt.x * imgRect.width,
    y: pt.y * imgRect.height,
  });

  const pTL = toPx(corners.tl);
  const pTR = toPx(corners.tr);
  const pBR = toPx(corners.br);
  const pBL = toPx(corners.bl);

  const polygonPoints = `${pTL.x},${pTL.y} ${pTR.x},${pTR.y} ${pBR.x},${pBR.y} ${pBL.x},${pBL.y}`;

  const edgeMidpoints: { key: EdgeKey; x: number; y: number; angle: number }[] = [
    {
      key: 'top',
      x: (pTL.x + pTR.x) / 2,
      y: (pTL.y + pTR.y) / 2,
      angle: (Math.atan2(pTR.y - pTL.y, pTR.x - pTL.x) * 180) / Math.PI,
    },
    {
      key: 'right',
      x: (pTR.x + pBR.x) / 2,
      y: (pTR.y + pBR.y) / 2,
      angle: (Math.atan2(pBR.y - pTR.y, pBR.x - pTR.x) * 180) / Math.PI,
    },
    {
      key: 'bottom',
      x: (pBL.x + pBR.x) / 2,
      y: (pBL.y + pBR.y) / 2,
      angle: (Math.atan2(pBR.y - pBL.y, pBR.x - pBL.x) * 180) / Math.PI,
    },
    {
      key: 'left',
      x: (pTL.x + pBL.x) / 2,
      y: (pTL.y + pBL.y) / 2,
      angle: (Math.atan2(pBL.y - pTL.y, pBL.x - pTL.x) * 180) / Math.PI,
    },
  ];

  // Position loupe cleanly away from dragged corner (and above thumb on touch screens)
  const loupeStyle: React.CSSProperties | undefined = activeKey
    ? (() => {
        const pt = toPx(corners[activeKey]);
        const isSmallScreen = window.innerWidth <= 860;
        if (isSmallScreen) {
          const placeBelow = pt.y < 140;
          return {
            left: Math.max(4, Math.min(imgRect.width - 114, pt.x - 55)),
            top: placeBelow ? Math.min(imgRect.height - 114, pt.y + 38) : Math.max(4, pt.y - 142),
          };
        }
        const placeLeft = pt.x > imgRect.width * 0.5;
        const placeTop = pt.y > imgRect.height * 0.45;
        return {
          left: Math.max(8, Math.min(imgRect.width - 132, placeLeft ? pt.x - 150 : pt.x + 24)),
          top: Math.max(8, Math.min(imgRect.height - 132, placeTop ? pt.y - 150 : pt.y + 24)),
        };
      })()
    : undefined;

  return (
    <div ref={containerRef} className="crop-container">
      <img
        ref={imgRef}
        src={imageSrc}
        alt="Documento para ajustar perspectiva"
        className="crop-source-img"
        draggable={false}
        onLoad={() => {
          if (imgRef.current) {
            setImgRect({
              width: imgRef.current.clientWidth,
              height: imgRef.current.clientHeight,
            });
          }
        }}
      />

      {imgRect.width > 0 && imgRect.height > 0 && (
        <>
          <svg
            className="crop-svg"
            viewBox={`0 0 ${imgRect.width} ${imgRect.height}`}
            aria-hidden="true"
          >
            <defs>
              <mask id="crop-cutout-mask">
                <rect x="0" y="0" width={imgRect.width} height={imgRect.height} fill="white" />
                <polygon points={polygonPoints} fill="black" />
              </mask>
            </defs>

            {/* Dimmed outer region */}
            <rect
              x="0"
              y="0"
              width={imgRect.width}
              height={imgRect.height}
              fill="rgba(12, 15, 20, 0.58)"
              mask="url(#crop-cutout-mask)"
            />

            {/* Subtle perspective alignment grid */}
            <line
              x1={(pTL.x * 2 + pTR.x) / 3}
              y1={(pTL.y * 2 + pTR.y) / 3}
              x2={(pBL.x * 2 + pBR.x) / 3}
              y2={(pBL.y * 2 + pBR.y) / 3}
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1"
            />
            <line
              x1={(pTL.x + pTR.x * 2) / 3}
              y1={(pTL.y + pTR.y * 2) / 3}
              x2={(pBL.x + pBR.x * 2) / 3}
              y2={(pBL.y + pBR.y * 2) / 3}
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1"
            />
            <line
              x1={(pTL.x * 2 + pBL.x) / 3}
              y1={(pTL.y * 2 + pBL.y) / 3}
              x2={(pTR.x * 2 + pBR.x) / 3}
              y2={(pTR.y * 2 + pBR.y) / 3}
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1"
            />
            <line
              x1={(pTL.x + pBL.x * 2) / 3}
              y1={(pTL.y + pBL.y * 2) / 3}
              x2={(pTR.x + pBR.x * 2) / 3}
              y2={(pTR.y + pBR.y * 2) / 3}
              stroke="rgba(255,255,255,0.24)"
              strokeWidth="1"
            />

            {/* Crisp optical outline */}
            <polygon
              points={polygonPoints}
              fill="rgba(0, 87, 255, 0.05)"
              stroke="#0057FF"
              strokeWidth="2.5"
              strokeLinejoin="round"
            />
          </svg>

          {/* Draggable Edge Midpoint Bars */}
          {edgeMidpoints.map((em) => (
            <div
              key={em.key}
              className={`crop-edge-handle ${activeEdge === em.key ? 'dragging' : ''}`}
              style={{
                left: em.x,
                top: em.y,
                transform: `translate(-50%, -50%) rotate(${em.angle}deg)`,
              }}
              onPointerDown={handleEdgeDown(em.key)}
              onPointerMove={handleEdgeMove(em.key)}
              onPointerUp={handleEdgeUp}
              onPointerCancel={handleEdgeUp}
            >
              <span className="crop-edge-bar" />
            </div>
          ))}

          {/* Draggable Corner Handles with generous invisible touch target */}
          {CORNER_KEYS.map((key) => {
            const pt = toPx(corners[key]);
            return (
              <div
                key={key}
                role="slider"
                tabIndex={0}
                aria-label={`Esquina ${CORNER_LABELS[key]}`}
                aria-valuenow={Math.round(corners[key].x * 100)}
                className={`crop-handle ${activeKey === key ? 'dragging' : ''}`}
                style={{ left: pt.x, top: pt.y }}
                onPointerDown={handleCornerDown(key)}
                onPointerMove={handleCornerMove(key)}
                onPointerUp={handleCornerUp}
                onPointerCancel={handleCornerUp}
              >
                <span className="crop-handle-ring" />
              </div>
            );
          })}

          {activeKey && loupeStyle && (
            <div className="optical-loupe" style={loupeStyle} aria-hidden="true">
              <canvas ref={loupeCanvasRef} className="loupe-canvas" />
              <div className="loupe-crosshair" />
            </div>
          )}
        </>
      )}
    </div>
  );
};
