export const videoResizeMaxBytes = 160 * 1024 * 1024;

export function localUpscaleFactor(width: number, height: number, requested: 1.5 | 2) {
    const scale = Math.min(requested, 3840 / Math.max(width, height), 2160 / Math.min(width, height));
    if (width <= 0 || height <= 0 || scale <= 1) return undefined;
    return scale;
}

export function localUpscaleSize(width: number, height: number, requested: 1.5 | 2) {
    const scale = localUpscaleFactor(width, height, requested);
    if (!scale) return undefined;
    return { width: Math.floor((width * scale) / 2) * 2, height: Math.floor((height * scale) / 2) * 2 };
}
