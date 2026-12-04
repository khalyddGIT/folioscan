/**
 * Generates a realistic photographed Spanish invoice lying at a slight perspective
 * angle on a dark slate desk, complete with subtle lighting gradient and stamp,
 * so users can immediately test edge detection, corner loupe, warp, and filters.
 */
export function generateSampleDocumentDataUrl(): string {
  const W = 1200;
  const H = 1500;

  // 1. Render crisp flat document on an offscreen canvas
  const docW = 780;
  const docH = 1080;
  const doc = document.createElement('canvas');
  doc.width = docW;
  doc.height = docH;
  const dctx = doc.getContext('2d')!;

  // Warm paper base
  dctx.fillStyle = '#F7F5EE';
  dctx.fillRect(0, 0, docW, docH);

  // Top header band
  dctx.fillStyle = '#152238';
  dctx.fillRect(48, 52, docW - 96, 6);

  dctx.fillStyle = '#152238';
  dctx.font = 'bold 34px sans-serif';
  dctx.fillText('TALLER ÓPTICO MERIDIANO', 48, 110);

  dctx.fillStyle = '#4B5563';
  dctx.font = '16px monospace';
  dctx.fillText('NIF: B-84920143  ·  Av. de la Industria 42, Madrid', 48, 140);
  dctx.fillText('FACTURA N.º 2026-0418   |   FECHA: 04/12/2026', 48, 166);

  // Subtle divider
  dctx.strokeStyle = '#D1D5DB';
  dctx.lineWidth = 2;
  dctx.beginPath();
  dctx.moveTo(48, 194);
  dctx.lineTo(docW - 48, 194);
  dctx.stroke();

  // Client block
  dctx.fillStyle = '#111827';
  dctx.font = 'bold 18px sans-serif';
  dctx.fillText('CLIENTE', 48, 232);
  dctx.font = '17px sans-serif';
  dctx.fillStyle = '#374151';
  dctx.fillText('Estudio Editorial Norte S.L.', 48, 260);
  dctx.fillText('C/ Velázquez 118, 3º Izq. — 28006 Madrid', 48, 286);

  // Table header
  dctx.fillStyle = '#E5E7EB';
  dctx.fillRect(48, 330, docW - 96, 40);
  dctx.fillStyle = '#111827';
  dctx.font = 'bold 16px sans-serif';
  dctx.fillText('CONCEPTO', 64, 356);
  dctx.fillText('CANT.', 450, 356);
  dctx.fillText('IMPORTE', 600, 356);

  const items = [
    ['Digitalización archivo histórico (300 DPI)', '120', '360,00 €'],
    ['Calibración óptica y perfil ICC', '1', '145,00 €'],
    ['Restauración de contraste y encuadernado', '4', '220,00 €'],
    ['Entrega en soporte PDF/A certificado', '1', '65,00 €'],
  ];

  let y = 412;
  dctx.font = '17px sans-serif';
  for (const [desc, qty, price] of items) {
    dctx.fillStyle = '#1F2937';
    dctx.fillText(desc, 64, y);
    dctx.fillText(qty, 466, y);
    dctx.fillText(price, 600, y);

    dctx.strokeStyle = '#E5E7EB';
    dctx.lineWidth = 1;
    dctx.beginPath();
    dctx.moveTo(48, y + 18);
    dctx.lineTo(docW - 48, y + 18);
    dctx.stroke();
    y += 58;
  }

  // Totals
  dctx.fillStyle = '#374151';
  dctx.font = '18px sans-serif';
  dctx.fillText('Base imponible:', 420, 700);
  dctx.fillText('790,00 €', 600, 700);
  dctx.fillText('IVA (21%):', 420, 734);
  dctx.fillText('165,90 €', 600, 734);

  dctx.fillStyle = '#152238';
  dctx.font = 'bold 24px sans-serif';
  dctx.fillText('TOTAL:', 420, 782);
  dctx.fillText('955,90 €', 586, 782);

  // Red ink rubber stamp ("PAGADO")
  dctx.save();
  dctx.translate(210, 760);
  dctx.rotate(-0.22);
  dctx.strokeStyle = 'rgba(204, 46, 38, 0.82)';
  dctx.lineWidth = 5;
  dctx.strokeRect(-92, -32, 184, 64);
  dctx.fillStyle = 'rgba(204, 46, 38, 0.82)';
  dctx.font = 'bold 30px monospace';
  dctx.fillText('PAGADO', -62, 10);
  dctx.restore();

  // Footer note
  dctx.fillStyle = '#6B7280';
  dctx.font = '14px sans-serif';
  dctx.fillText(
    'Documento de demostración generado localmente para probar recorte en perspectiva y filtros.',
    48,
    995
  );
  dctx.fillText('IBAN: ES91 2100 0418 4502 0005 1332 · Pago verificado.', 48, 1022);

  // 2. Composite onto a dark desk with realistic skew/rotation and uneven shadow
  const scene = document.createElement('canvas');
  scene.width = W;
  scene.height = H;
  const ctx = scene.getContext('2d')!;

  // Dark textured desk background
  const deskGrad = ctx.createLinearGradient(0, 0, W, H);
  deskGrad.addColorStop(0, '#2B3038');
  deskGrad.addColorStop(1, '#1A1E24');
  ctx.fillStyle = deskGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle desk grain lines
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 2;
  for (let i = 0; i < H; i += 14) {
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(W, i + 18);
    ctx.stroke();
  }

  // Draw skewed paper using affine + subtle shadow
  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.rotate(-0.085);
  ctx.transform(1, 0.045, -0.055, 0.96, 0, 0);

  // Drop shadow under paper
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetX = 16;
  ctx.shadowOffsetY = 24;

  ctx.drawImage(doc, -docW / 2, -docH / 2);
  ctx.restore();

  // Add realistic soft ambient shadow across bottom-right of photo
  const shadowGrad = ctx.createRadialGradient(W * 0.25, H * 0.2, 80, W * 0.8, H * 0.85, W * 1.15);
  shadowGrad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  shadowGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.08)');
  shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
  ctx.fillStyle = shadowGrad;
  ctx.fillRect(0, 0, W, H);

  return scene.toDataURL('image/jpeg', 0.92);
}
