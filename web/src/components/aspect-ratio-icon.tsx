import "./image-size-picker.css";

export function AspectRatioIcon({ width, height }: { width: number; height: number }) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
    const scale = 24 / Math.max(width, height);
    return <span aria-hidden="true" className="image-size-ratio-icon" style={{ width: width * scale, height: height * scale }} />;
}
