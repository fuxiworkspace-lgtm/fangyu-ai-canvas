import { FFmpeg } from "@ffmpeg/ffmpeg";
import workerUrl from "@ffmpeg/ffmpeg/worker?worker&url";
import coreUrl from "@ffmpeg/core?url";
import wasmUrl from "@ffmpeg/core/wasm?url";

export async function withBrowserFFmpeg<T>(signal: AbortSignal, work: (encoder: FFmpeg) => Promise<T>) {
    signal.throwIfAborted();
    const encoder = new FFmpeg();
    let cancel!: () => void;
    const cancelled = new Promise<never>((_resolve, reject) => {
        cancel = () => {
            reject(signal.reason);
            encoder.terminate();
        };
        signal.addEventListener("abort", cancel, { once: true });
    });
    try {
        const run = encoder.load({ classWorkerURL: workerUrl, coreURL: coreUrl, wasmURL: wasmUrl }).then(() => {
            signal.throwIfAborted();
            return work(encoder);
        });
        const output = await Promise.race([cancelled, run]);
        signal.throwIfAborted();
        return output;
    } finally {
        signal.removeEventListener("abort", cancel);
        if (!signal.aborted) encoder.terminate();
    }
}
