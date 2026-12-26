export function attach(
    svg: SVGSVGElement,
    effects: unknown,
): {
    readonly length: number;
    at(milliseconds: number): void;
    reset(): void;
};
