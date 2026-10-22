export type ImageOperation =
  | { type: 'crop'; x: number; y: number; width: number; height: number }
  | { type: 'scale'; width: number; height: number }
  | { type: 'mask'; x: number; y: number; radius: number; value: number }
  | { type: 'brush'; x: number; y: number; radius: number; color: string }
  | { type: 'color'; brightness: number; saturation: number }
  | { type: 'layer'; assetVersionId: string; x: number; y: number; opacity: number };
export interface ImageEditSpec {
  schemaVersion: 1;
  ppi: number;
  operations: ImageOperation[];
}
export function validateImageSpec(s: ImageEditSpec) {
  if (
    s.schemaVersion !== 1 ||
    !Number.isFinite(s.ppi) ||
    s.ppi < 36 ||
    s.ppi > 2400 ||
    !Array.isArray(s.operations) ||
    s.operations.length > 200
  )
    throw new Error('IMAGE_SPEC_INVALID');
  const integer = (n: number, min = 0, max = 8192) =>
    Number.isSafeInteger(n) && n >= min && n <= max;
  for (const op of s.operations) {
    if (['crop', 'scale'].includes(op.type)) {
      const o = op as Extract<ImageOperation, { type: 'crop' | 'scale' }>;
      if (!integer(o.width, 1) || !integer(o.height, 1) || o.width * o.height > 4000000)
        throw new Error('IMAGE_SIZE_INVALID');
    }
    if (op.type === 'crop' && (!integer(op.x) || !integer(op.y)))
      throw new Error('IMAGE_CROP_INVALID');
    if (op.type === 'mask' || op.type === 'brush') {
      if (!integer(op.x) || !integer(op.y) || !integer(op.radius, 1, 1024))
        throw new Error('IMAGE_BRUSH_INVALID');
      if (op.type === 'mask' && !integer(op.value, 0, 255)) throw new Error('IMAGE_MASK_INVALID');
      if (op.type === 'brush' && !/^#[a-f0-9]{6}(?:[a-f0-9]{2})?$/i.test(op.color))
        throw new Error('IMAGE_COLOR_INVALID');
    }
    if (
      op.type === 'color' &&
      (!Number.isFinite(op.brightness) ||
        op.brightness < -1 ||
        op.brightness > 1 ||
        !Number.isFinite(op.saturation) ||
        op.saturation < 0 ||
        op.saturation > 2)
    )
      throw new Error('IMAGE_COLOR_INVALID');
    if (
      op.type === 'layer' &&
      (!/^[a-f0-9-]{36}$/i.test(op.assetVersionId) ||
        !integer(op.x) ||
        !integer(op.y) ||
        !Number.isFinite(op.opacity) ||
        op.opacity < 0 ||
        op.opacity > 1)
    )
      throw new Error('IMAGE_LAYER_INVALID');
    if (!['crop', 'scale', 'mask', 'brush', 'color', 'layer'].includes(op.type))
      throw new Error('IMAGE_OPERATION_INVALID');
  }
}
