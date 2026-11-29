// 截图标注（画布）
import type { ShotEventPayload } from './types';

const FRAME_COLOR = '#F43F5E';
const HALO_COLOR = 'rgba(255, 255, 255, 0.95)';

function roundRectPath(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// 在截图上画出目标元素框
export function drawFrame(
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D,
  p: Pick<ShotEventPayload, 'x' | 'y' | 'w' | 'h' | 'vw' | 'vh'>,
  outW: number,
  outH: number,
): void {
  const sx = outW / Math.max(1, p.vw);
  const sy = outH / Math.max(1, p.vh);
  const pad = 4;
  const w = Math.max(16, p.w) + pad * 2;
  const h = Math.max(16, p.h) + pad * 2;
  const x = Math.min(Math.max(0, (p.x - pad) * sx), Math.max(0, outW - 8));
  const y = Math.min(Math.max(0, (p.y - pad) * sy), Math.max(0, outH - 8));
  const rw = Math.min(w * sx, Math.max(1, outW - x));
  const rh = Math.min(h * sy, Math.max(1, outH - y));
  if (rw < 4 || rh < 4) return;

  const lw = Math.max(2, Math.round(outW / 520));
  const radius = Math.min(8, rw / 2, rh / 2);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = HALO_COLOR;
  ctx.lineWidth = lw * 2;
  roundRectPath(ctx, x, y, rw, rh, radius);
  ctx.stroke();
  ctx.strokeStyle = FRAME_COLOR;
  ctx.lineWidth = lw;
  roundRectPath(ctx, x, y, rw, rh, radius);
  ctx.stroke();
  ctx.restore();
}
