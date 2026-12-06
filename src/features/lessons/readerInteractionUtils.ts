export const READER_MIN_ZOOM = 50;
export const READER_MAX_ZOOM = 250;
export const READER_ZOOM_STEP = 25;

export interface StrokePoint {
  x: number;
  y: number;
}

export interface ReaderStroke {
  tool: 'pen' | 'highlighter' | 'eraser' | string;
  color?: string;
  width?: number;
  points: StrokePoint[];
}

export function clampZoom(zoom: number): number {
  const num = Number(zoom);
  if (!Number.isFinite(num)) return 100;
  return Math.max(READER_MIN_ZOOM, Math.min(READER_MAX_ZOOM, Math.round(num)));
}

export function stepZoom(currentZoom: number, direction: 1 | -1): number {
  const safe = clampZoom(currentZoom);
  if (direction > 0) {
    const nextGrid = Math.floor(safe / READER_ZOOM_STEP) * READER_ZOOM_STEP + READER_ZOOM_STEP;
    return clampZoom(nextGrid);
  }
  const prevGrid = Math.ceil(safe / READER_ZOOM_STEP) * READER_ZOOM_STEP - READER_ZOOM_STEP;
  return clampZoom(prevGrid);
}

export function computePanScrollTarget(params: {
  startScrollLeft: number;
  startScrollTop: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
}): { scrollLeft: number; scrollTop: number } {
  const dx = params.currentX - params.startX;
  const dy = params.currentY - params.startY;
  return {
    scrollLeft: Math.max(0, Math.round(params.startScrollLeft - dx)),
    scrollTop: Math.max(0, Math.round(params.startScrollTop - dy)),
  };
}

export function computePinchZoom(
  initialZoom: number,
  initialDistance: number,
  currentDistance: number
): number {
  if (!Number.isFinite(initialDistance) || initialDistance <= 1 || !Number.isFinite(currentDistance)) {
    return clampZoom(initialZoom);
  }
  const ratio = currentDistance / initialDistance;
  return clampZoom(initialZoom * ratio);
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  const ex = px - projX;
  const ey = py - projY;
  return ex * ex + ey * ey;
}

/**
 * Checks whether a normalized pointer coordinate (nx, ny in [0..1]) intersects
 * a drawn vector stroke within a normalized tolerance radius.
 */
export function hitTestStroke(
  stroke: ReaderStroke | null | undefined,
  nx: number,
  ny: number,
  tolerance = 0.025
): boolean {
  const pts = stroke?.points;
  if (!Array.isArray(pts) || pts.length === 0) return false;
  const tolSq = tolerance * tolerance;
  if (pts.length === 1) {
    const dx = nx - pts[0].x;
    const dy = ny - pts[0].y;
    return dx * dx + dy * dy <= tolSq;
  }
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1];
    const b = pts[i];
    if (pointToSegmentDistSq(nx, ny, a.x, a.y, b.x, b.y) <= tolSq) {
      return true;
    }
  }
  return false;
}

export function eraseStrokesAtPoint(
  strokes: ReaderStroke[],
  nx: number,
  ny: number,
  tolerance = 0.025
): { nextStrokes: ReaderStroke[]; removedCount: number } {
  if (!Array.isArray(strokes) || strokes.length === 0) {
    return { nextStrokes: [], removedCount: 0 };
  }
  const nextStrokes = strokes.filter((stroke) => !hitTestStroke(stroke, nx, ny, tolerance));
  return {
    nextStrokes,
    removedCount: strokes.length - nextStrokes.length,
  };
}
