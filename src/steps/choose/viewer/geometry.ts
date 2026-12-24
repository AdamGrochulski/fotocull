/** Where the photo is on the canvas. All in CSS pixels:
 * screen = offset + image pixel * scale. */

export interface Size {
  w: number;
  h: number;
}

export interface View {
  scale: number;
  offsetX: number;
  offsetY: number;
  /** The scale at which the whole photo is seen. */
  fit: number;
}

/** A view independent of the photo's size: scale and normalised centre. */
export interface SharedView {
  scale: number;
  cx: number;
  cy: number;
}

export const MAX_SCALE = 8;
/** How far the photo may be moved past an edge, as a share of the canvas. */
const OVERSCROLL = 0.12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function fitScale(image: Size, box: Size): number {
  if (!image.w || !image.h) return 1;
  return Math.min(box.w / image.w, box.h / image.h);
}

export function fitView(image: Size, box: Size): View {
  const fit = fitScale(image, box);
  return { scale: fit, fit, offsetX: (box.w - image.w * fit) / 2, offsetY: (box.h - image.h * fit) / 2 };
}

/** Per axis: a photo that fits stays centred; a larger one moves until its
 * edge is a little past the canvas, so it is never lost. */
function axis(offset: number, image: number, box: number): number {
  if (image <= box) return (box - image) / 2;
  const slack = box * OVERSCROLL;
  return clamp(offset, box - image - slack, slack);
}

export function keepInside(v: View, image: Size, box: Size): View {
  return {
    ...v,
    offsetX: axis(v.offsetX, image.w * v.scale, box.w),
    offsetY: axis(v.offsetY, image.h * v.scale, box.h),
  };
}

/** Zoom by `factor`, the point (x, y) of the canvas staying where it is. */
export function zoomAt(v: View, x: number, y: number, factor: number): View {
  const scale = clamp(v.scale * factor, Math.min(v.fit, 1), MAX_SCALE);
  const k = scale / v.scale;
  return { ...v, scale, offsetX: x - (x - v.offsetX) * k, offsetY: y - (y - v.offsetY) * k };
}

export function toShared(v: View, image: Size, box: Size): SharedView {
  return {
    scale: v.scale,
    cx: (box.w / 2 - v.offsetX) / (image.w * v.scale),
    cy: (box.h / 2 - v.offsetY) / (image.h * v.scale),
  };
}

export function fromShared(s: SharedView, image: Size, box: Size): View {
  return {
    scale: s.scale,
    fit: fitScale(image, box),
    offsetX: box.w / 2 - s.cx * image.w * s.scale,
    offsetY: box.h / 2 - s.cy * image.h * s.scale,
  };
}

/** Zoomed in or out from the whole photo. */
export function isZoomed(v: View): boolean {
  return Math.abs(v.scale - v.fit) >= 1e-3;
}
