import { useRef, type ComponentPropsWithRef, type PointerEvent } from "react";

import { cn } from "@/lib/utils";
import "./pull-cord-theme-button.css";

type Props = ComponentPropsWithRef<"button"> & { dark: boolean };

// Pull Cord Lamp · UI Moments (MIT). See /licenses/pull-cord-lamp.txt.
export function PullCordThemeButton({ dark, children, className, onClick, ...props }: Props) {
    const grip = useRef<{ id: number; x: number; y: number; traveled: number } | null>(null);
    const skipPointerClick = useRef(false);

    function release(button: HTMLButtonElement) {
        grip.current = null;
        delete button.dataset.pulling;
        button.style.removeProperty("--lamp-pull");
    }

    function cancel(event: PointerEvent<HTMLButtonElement>) {
        if (grip.current?.id !== event.pointerId) return;
        skipPointerClick.current = true;
        release(event.currentTarget);
    }

    return (
        <button
            {...props}
            type="button"
            role="switch"
            aria-checked={dark}
            className={cn("fz-lamp-button", className)}
            onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                skipPointerClick.current = false;
                grip.current = { id: event.pointerId, x: event.clientX, y: event.clientY, traveled: 0 };
                event.currentTarget.setPointerCapture(event.pointerId);
                event.currentTarget.dataset.pulling = "";
            }}
            onPointerMove={(event) => {
                const start = grip.current;
                if (start?.id !== event.pointerId) return;
                const dy = event.clientY - start.y;
                start.traveled = Math.max(start.traveled, Math.hypot(event.clientX - start.x, dy));
                event.currentTarget.style.setProperty("--lamp-pull", `${Math.min(8, Math.max(0, dy * 0.45))}px`);
            }}
            onPointerUp={(event) => {
                const start = grip.current;
                if (start?.id !== event.pointerId) return;
                const dx = Math.abs(event.clientX - start.x);
                const dy = event.clientY - start.y;
                const dragged = Math.max(start.traveled, dx, Math.abs(dy)) > 5;
                release(event.currentTarget);
                // A drag is handled on release. Ignore the subsequent compatibility click.
                skipPointerClick.current = dragged;
                if (dragged && dy >= 10 && dy >= dx) event.currentTarget.click();
            }}
            onPointerCancel={cancel}
            onLostPointerCapture={(event) => {
                const start = grip.current;
                if (start?.id !== event.pointerId) return;
                // Some devices release capture before delivering a normal tap.
                skipPointerClick.current = start.traveled > 5;
                release(event.currentTarget);
            }}
            onClick={(event) => {
                if (event.detail === 0 || !skipPointerClick.current) onClick?.(event);
            }}
        >
            {children ?? (
                <span className="fz-lamp" aria-hidden="true">
                    <span className="fz-lamp-beam" />
                    <span className="fz-lamp-cord" />
                    <span className="fz-lamp-bulb" />
                    <span className="fz-lamp-shade" />
                </span>
            )}
        </button>
    );
}
