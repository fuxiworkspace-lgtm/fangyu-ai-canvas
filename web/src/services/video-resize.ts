import { withBrowserFFmpeg } from "./browser-ffmpeg";

export const videoResizeMaxBytes = 160 * 1024 * 1024;

export async function resizeVideo(file: File, requestedScale: 1.5 | 2, signal: AbortSignal, onProgress: (percent: number) => void) {
    if (!file.size || file.size > videoResizeMaxBytes) throw new Error("请选择 160 MB 以内的视频");
    return withBrowserFFmpeg(signal, async (encoder) => {
        const input = new Uint8Array(await file.arrayBuffer());
        signal.throwIfAborted();
        await encoder.writeFile("source", input);
        await encoder.ffprobe(["-v", "error", "-show_error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", "-o", "probe.json", "source"]);
        const probe = JSON.parse(
            await encoder
                .readFile("probe.json", "utf8")
                .then(String)
                .catch(() => "{}"),
        ) as {
            streams?: { codec_type: string; width: number; height: number }[];
            format?: { duration?: string };
        };
        const source = probe.streams?.find((stream) => stream.codec_type === "video");
        const duration = Number(probe.format?.duration);
        if (!source?.width || !source.height || !Number.isFinite(duration) || duration <= 0) throw new Error("文件没有可处理的视频轨");
        if (duration > 120) throw new Error("本机放大支持 2 分钟以内的视频，请先截取所需片段");
        const scale = Math.min(requestedScale, 3840 / Math.max(source.width, source.height), 2160 / Math.min(source.width, source.height));
        if (scale <= 1) throw new Error("源视频已达到本机放大的 4K 上限");

        let reported = 0;
        encoder.on("progress", ({ time }) => {
            const percent = Math.min(99, Math.floor((time / (duration * 1_000_000)) * 100));
            if (percent > reported) {
                reported = percent;
                onProgress(percent);
            }
        });
        const output = await encoder.exec([
            "-i",
            "source",
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-vf",
            `scale=trunc(iw*${scale}/2)*2:trunc(ih*${scale}/2)*2:flags=lanczos`,
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-threads",
            "1",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            "output.mp4",
        ]);
        if (output !== 0) throw new Error("视频编码失败，请尝试使用较短的 MP4 片段");
        signal.throwIfAborted();
        const data = await encoder.readFile("output.mp4");
        if (typeof data === "string" || !data.length) throw new Error("视频输出为空");
        onProgress(100);
        return new File([new Uint8Array(data)], `${file.name.replace(/\.[^.]+$/, "")} · 放大.mp4`, { type: "video/mp4" });
    });
}
