import { Button, Progress, Radio } from "antd";
import { Download, Expand, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { startBrowserDownload } from "@/services/browser-download";

export default function VideoUpscalePage() {
    const [file, setFile] = useState<File | null>(null);
    const [scale, setScale] = useState<1.5 | 2>(2);
    const [percent, setPercent] = useState(0);
    const [busy, setBusy] = useState(false);
    const [result, setResult] = useState<{ url: string; name: string } | null>(null);
    const [error, setError] = useState("");
    const running = useRef<AbortController | null>(null);

    useEffect(
        () => () => {
            const controller = running.current;
            running.current = null;
            controller?.abort();
        },
        [],
    );
    useEffect(
        () => () => {
            if (result) URL.revokeObjectURL(result.url);
        },
        [result],
    );

    const processVideo = async () => {
        if (!file || running.current) return;
        const controller = new AbortController();
        running.current = controller;
        setBusy(true);
        setPercent(0);
        setError("");
        try {
            const { resizeVideo } = await import("@/services/video-resize");
            controller.signal.throwIfAborted();
            const output = await resizeVideo(file, scale, controller.signal, setPercent);
            controller.signal.throwIfAborted();
            setResult({ url: URL.createObjectURL(output), name: output.name });
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "放大失败");
        } finally {
            if (running.current === controller) {
                running.current = null;
                setBusy(false);
            }
        }
    };

    return (
        <WorkspacePage>
            <div className="mx-auto w-full max-w-4xl">
                <PageHeader title="视频放大" description="在浏览器内提高视频分辨率，保留画幅和原音频，导出 MP4。" />
                <section className="mt-4 space-y-5 rounded-2xl border border-border bg-surface p-5 sm:p-7" aria-label="本机视频放大">
                    <label className="block rounded-xl border border-dashed border-border p-4">
                        <span className="mb-2 flex items-center gap-2 text-sm font-medium">
                            <Upload className="size-4" aria-hidden />
                            选择视频
                        </span>
                        <input
                            type="file"
                            className="block w-full text-sm"
                            aria-label="选择视频"
                            accept="video/*,.mp4,.mov,.webm"
                            disabled={busy}
                            onChange={(event) => {
                                setFile(event.target.files?.[0] ?? null);
                                setError("");
                                setResult(null);
                            }}
                        />
                    </label>
                    <Radio.Group
                        aria-label="放大倍率"
                        value={scale}
                        disabled={busy}
                        onChange={(event) => setScale(event.target.value)}
                        options={[
                            { label: "1.5 倍", value: 1.5 },
                            { label: "2 倍", value: 2 },
                        ]}
                    />
                    <p className="text-sm text-foreground/65">本机插值放大，最高 4K。视频限 160 MB、2 分钟以内。</p>
                    <div className="flex flex-wrap items-center gap-3">
                        <Button type="primary" disabled={!file || busy} icon={<Expand className="size-4" />} onClick={() => void processVideo()}>
                            开始放大
                        </Button>
                        {busy ? (
                            <Button
                                onClick={() => {
                                    running.current?.abort();
                                    setError("");
                                }}
                            >
                                取消
                            </Button>
                        ) : null}
                        {result ? (
                            <Button icon={<Download className="size-4" />} onClick={() => startBrowserDownload(result.url, result.name)}>
                                下载 MP4
                            </Button>
                        ) : null}
                    </div>
                    {busy ? <Progress aria-label={percent ? "视频放大进度" : "正在加载编码器"} percent={percent} status="active" /> : null}
                    {error ? (
                        <p role="alert" className="text-sm text-destructive">
                            {error}
                        </p>
                    ) : null}
                    {result ? <video aria-label="放大后预览" className="max-h-[55vh] w-full rounded-xl bg-black" controls playsInline src={result.url} /> : null}
                </section>
            </div>
        </WorkspacePage>
    );
}
