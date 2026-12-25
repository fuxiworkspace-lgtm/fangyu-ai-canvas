import type { CSSProperties } from "react";

// 启动期 HTML 使用同一格序。样式内联在 index.html，首屏无需等待脚本或外部 CSS。
const steps = [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12];

export function PixelSnake({ size }: { size?: number }) {
    return (
        <span className="fz-pixel-snake" aria-hidden="true" style={size === undefined ? undefined : ({ "--pixel-size": `${size}px` } as CSSProperties)}>
            {steps.map((step) => (
                <i key={step} style={{ "--pixel-step": step } as CSSProperties} />
            ))}
        </span>
    );
}
