import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Download, Expand, Film, FolderClock, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { formatCredits } from "@/constant/credits";
import { videoEnhanceProfile, videoEnhanceQuoteRequest, videoEnhanceResolutionShortEdge, videoEnhanceSourceError, videoEnhanceTaskInput } from "@/lib/canvas/canvas-video-enhance";
import { listVideoProcessingModels } from "@/lib/canvas/canvas-video-processing";
import { createClientUUID } from "@/lib/client-id";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import { localUpscaleSize, videoResizeMaxBytes } from "@/lib/video-upscale";
import { workspacePath, workspaceTeamId } from "@/lib/workspace-routes";
import { parseBackendGenerationResult, prepareBackendGenerationTask } from "@/services/api/generation-task";
import { quoteModel } from "@/services/api/logical-models";
import { http } from "@/services/api/request";
import { resolveResourceUrl, resourceStorageKey, uploadResourceFile } from "@/services/api/resources";
import { createGenerationTask, type GenerationTask } from "@/services/api/task-center";
import { readStudioTask } from "@/services/studio-task";
import { listRemoteAssetsPage } from "@/services/api/user-data";
import { downloadBrowserMedia } from "@/services/browser-download";
import { resolveMediaUrl, uploadMediaFile } from "@/services/file-storage";
import { saveRemoteUserDataNow } from "@/services/user-data-sync";
import { flushAssetStorePersistence, useAssetStore, type VideoAsset } from "@/stores/use-asset-store";
import { modelOptionLabel, useEffectiveConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import "./audio-studio.css";
import "./video-upscale.css";

type Source = { file: File; url: string; key: string };
type Info = { width: number; height: number; durationMs: number };
type Output = { url: string; name: string; sourceKey?: string; storageKey?: string };
const statusText = { queued: "排队中", running: "处理中", succeeded: "已完成", failed: "失败", cancelled: "已取消" };
const active = (task?: GenerationTask) => task?.status === "queued" || task?.status === "running";
const reasonText = (cause: unknown) => (cause instanceof Error ? cause.message : "处理失败，请重试");

export default function VideoUpscalePage() {
    const id = useUserStore((state) => state.user?.id);
    return <UpscaleStudio key={id} userId={id} />;
}

function UpscaleStudio({ userId }: { userId?: string }) {
    const config = useEffectiveConfig();
    const credits = useUserStore((state) => state.features.creditsEnabled);
    const admin = useUserStore((state) => state.user?.role === "admin");
    const assets = useAssetStore((state) => state.assets);
    const assetKey = ["upscale-assets", userId, workspaceTeamId];
    const archived = useQuery({ queryKey: assetKey, enabled: !!userId, queryFn: ({ signal }) => listRemoteAssetsPage({ page: 1, pageSize: 30, kind: "video", query: "本机放大", signal }) });
    const savedVideos = [...assets, ...(archived.data?.assets || [])].filter((asset): asset is VideoAsset => asset.kind === "video" && asset.source === "视频放大");
    const localHistory = [...new Map(savedVideos.map((asset) => [asset.id, asset])).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const client = useQueryClient();
    const [source, setSource] = useState<Source>();
    const [info, setInfo] = useState<Info>();
    const [engine, setEngine] = useState("local");
    const [scale, setScale] = useState<1.5 | 2>(2);
    const [tier, setTier] = useState("");
    const [requestedFps, setFps] = useState(0);
    const [result, setResult] = useState<Output>();
    const [selected, setSelected] = useState("");
    const [progress, setProgress] = useState(0);
    const [stage, setStage] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [drag, setDrag] = useState(false);
    const controller = useRef<AbortController | null>(null);
    const idempotency = useRef({ signature: "", key: "" });
    const selectionVersion = useRef(0);
    const input = useRef<HTMLInputElement>(null);
    const localUrl = useRef("");
    const busy = !!stage;
    const models = workspaceTeamId ? [] : listVideoProcessingModels(config, "enhance");
    const local = engine === "local";
    const model = models.includes(engine) ? engine : "";
    const profile = videoEnhanceProfile(config, model);
    const resolutions = profile.resolutions.filter((value) => !info || videoEnhanceResolutionShortEdge(value) > Math.min(info.width, info.height));
    const resolution = resolutions.includes(tier) ? tier : resolutions.includes(profile.defaultResolution) ? profile.defaultResolution : resolutions[0] || "";
    const allowedFps = profile.processing.fpsPolicy === "user_select" ? profile.processing.fpsOptions || [] : [];
    const fps = allowedFps.includes(requestedFps) ? requestedFps : allowedFps[0];
    const params = { model, resolution, fps };
    const target = info && localUpscaleSize(info.width, info.height, scale);
    let invalid = "";
    if (source && info) {
        if (local) invalid = info.durationMs > 120000 ? "本机放大限 120 秒以内，请先截取片段。" : !target ? "源视频已达到本机放大的 4K 上限。" : "";
        else if (model)
            invalid =
                videoEnhanceSourceError({ metadata: { content: source.url, durationMs: info.durationMs, naturalWidth: info.width, naturalHeight: info.height } }, profile.maxSourceSeconds) || (!resolution ? "此模型没有高于原片分辨率的可用档位。" : "");
    }
    const quoteTiers = !local && model && info && !invalid && credits ? resolutions : [];
    const quotes = useQueries({
        queries: quoteTiers.map((tier) => {
            const request = videoEnhanceQuoteRequest(config, { model, resolution: tier, fps }, info!.durationMs)!;
            return { queryKey: ["upscale-quote", userId, workspaceTeamId, request], queryFn: ({ signal }: { signal: AbortSignal }) => quoteModel(request, signal), retry: false };
        }),
    });
    const quote = quotes[quoteTiers.indexOf(resolution)];
    const price = quote?.data?.quote.amountMicrocredits;
    const quoteReady = !credits || (price !== undefined && Number.isSafeInteger(price) && price >= 0 && !quote?.isError);
    const ready = !!source && !!userId && !busy && !invalid && (local || (!!model && !!info && !!resolution && quoteReady));
    const listKey = ["video-upscale-history", userId, workspaceTeamId];
    const history = useQuery({
        queryKey: listKey,
        enabled: !!userId && !workspaceTeamId,
        queryFn: ({ signal }) => http.get<GenerationTask[]>("/tasks", { params: { type: "canvas_video", operation: "enhance", pageSize: 30 }, signal }),
        refetchInterval: (q) => (q.state.data?.some(active) ? 2500 : false),
    });
    const detail = useQuery({ queryKey: ["video-upscale-detail", userId, workspaceTeamId, selected], enabled: !!selected, queryFn: ({ signal }) => readStudioTask(selected, signal), refetchInterval: (q) => (active(q.state.data) ? 2000 : false) });
    const task = selected ? detail.data : undefined;
    let output = selected ? undefined : result;
    let remoteSource = "";
    let taskError = task?.error || "";
    if (task) {
        try {
            const ref = task.inputJson && JSON.parse(task.inputJson)?.referenceVideos?.[0];
            if (ref?.storageKey) remoteSource = resolveResourceUrl(ref.storageKey);
            if (task.status === "succeeded") {
                const clip = parseBackendGenerationResult(task).video;
                if (clip) output = { url: resolveResourceUrl(clip.storageKey, clip.dataUrl), storageKey: clip.storageKey, name: (task.clientContext?.assetTitle || "增强视频") + ".mp4" };
                else taskError = "任务没有返回视频文件。";
            }
        } catch (cause) {
            taskError = reasonText(cause);
        }
    }
    useEffect(
        () => () => {
            if (source) URL.revokeObjectURL(source.url);
        },
        [source],
    );
    useEffect(
        () => () => {
            controller.current?.abort();
            selectionVersion.current++;
            if (localUrl.current) URL.revokeObjectURL(localUrl.current);
        },
        [],
    );
    function accept(file?: File) {
        if (!file || controller.current) return;
        setError("");
        if (!file.size || file.size > videoResizeMaxBytes || !(/\.(mp4|m4v|mov|webm)$/i.test(file.name) || file.type.startsWith("video/"))) {
            setError("请选择 160 MB 以内的有效视频文件。");
            return;
        }
        ++selectionVersion.current;
        setMessage("");
        setSelected("");
        setResult(undefined);
        setInfo(undefined);
        setProgress(0);
        setSource({ file, url: URL.createObjectURL(file), key: createClientUUID() });
    }
    async function processVideo() {
        if (!ready || !source || controller.current) return;
        const session = captureUserSession();
        const abort = new AbortController();
        controller.current = abort;
        const stop = () => abort.abort();
        session.signal.addEventListener("abort", stop, { once: true });
        setStage(local ? "本机编码中" : "正在上传原片");
        setError("");
        setMessage("");
        setProgress(0);
        setSelected("");
        setResult(undefined);
        try {
            if (local) {
                const { resizeVideo } = await import("@/services/video-resize");
                const file = await resizeVideo(source.file, scale, abort.signal, setProgress);
                assertCurrentUserSession(session);
                abort.signal.throwIfAborted();
                if (localUrl.current) URL.revokeObjectURL(localUrl.current);
                localUrl.current = URL.createObjectURL(file);
                setResult({ url: localUrl.current, name: file.name, sourceKey: source.key });
                setStage("正在保存到资产库");
                const saved = await uploadMediaFile(file, "video", undefined, { signal: abort.signal, expectedUserId: userId });
                assertCurrentUserSession(session);
                abort.signal.throwIfAborted();
                useAssetStore
                    .getState()
                    .addAsset({
                        kind: "video",
                        title: file.name.replace(/\.mp4$/i, ""),
                        coverUrl: saved.preview?.url || "",
                        source: "视频放大",
                        tags: ["本机放大"],
                        metadata: { scale, sourceKey: source.key },
                        data: {
                            url: saved.url,
                            storageKey: saved.storageKey,
                            width: saved.width || target?.width || 0,
                            height: saved.height || target?.height || 0,
                            durationMs: saved.durationMs || info?.durationMs,
                            mimeType: "video/mp4",
                            bytes: saved.bytes,
                        },
                    });
                await flushAssetStorePersistence();
                if (!saved.pendingRemoteUpload) {
                    await saveRemoteUserDataNow([]);
                    void client.invalidateQueries({ queryKey: assetKey });
                }
                setMessage(saved.pendingRemoteUpload ? "成片已保存在本机，等待同步到资产库。" : "成片已保存到资产库。");
            } else if (info) {
                const resource = await uploadResourceFile(source.file, "video", { ...info, fileName: source.file.name, idempotencyKey: source.key, expectedUserId: userId, signal: abort.signal });
                assertCurrentUserSession(session);
                abort.signal.throwIfAborted();
                const reference = { id: resource.id, name: source.file.name, url: "", storageKey: resourceStorageKey(resource.id), type: source.file.type || "video/mp4", ...info };
                const signature = JSON.stringify([source.key, model, resolution, fps, price]);
                if (idempotency.current.signature !== signature) idempotency.current = { signature, key: createClientUUID() };
                const key = idempotency.current.key;
                const options = videoEnhanceTaskInput({ config, params, source: reference, sourceNodeId: "", projectId: "", nodeId: "", signal: abort.signal });
                const prepared = await prepareBackendGenerationTask({ ...options, clientOperationId: key, metadata: { ...options.metadata, assetTitle: source.file.name + " · " + resolution } });
                assertCurrentUserSession(session);
                abort.signal.throwIfAborted();
                setStage("提交增强任务");
                const created = await createGenerationTask({ ...prepared, idempotencyKey: key, ...(credits && price !== undefined ? { maxChargeMicrocredits: price } : {}) });
                assertCurrentUserSession(session);
                idempotency.current = { signature: "", key: "" };
                setSelected(created.id);
                void client.invalidateQueries({ queryKey: listKey });
            }
        } catch (cause) {
            if (!abort.signal.aborted) setError(reasonText(cause));
        } finally {
            session.signal.removeEventListener("abort", stop);
            if (controller.current === abort) {
                controller.current = null;
                setStage("");
            }
        }
    }
    async function selectLocal(asset: VideoAsset) {
        const version = ++selectionVersion.current;
        try {
            const url = await resolveMediaUrl(asset.data.storageKey, asset.data.url);
            if (version !== selectionVersion.current) return;
            setSelected("");
            setError("");
            setMessage("");
            setResult({ url, name: asset.title + ".mp4", storageKey: asset.data.storageKey, sourceKey: String(asset.metadata?.sourceKey || "") });
        } catch (cause) {
            if (version === selectionVersion.current) setError(reasonText(cause));
        }
    }
    const previewSource = selected ? remoteSource : !result || result.sourceKey === source?.key ? source?.url : "";
    return (
        <WorkspacePage>
            <div className="fz-audio fz-upscale">
                <header className="fz-audio-heading">
                    <h1>
                        <Expand />
                        视频高清放大
                    </h1>
                    <Link to={workspacePath("/assets")}>
                        <Film />
                        视频资产
                    </Link>
                </header>
                <div className="fz-audio-grid">
                    <section className="fz-audio-card fz-audio-form" aria-label="视频放大设置">
                        <label>源视频</label>
                        <input
                            ref={input}
                            type="file"
                            hidden
                            aria-label="选择视频"
                            accept="video/*,.mp4,.mov,.webm"
                            disabled={busy}
                            onChange={(e) => {
                                accept(e.target.files?.[0]);
                                e.target.value = "";
                            }}
                        />
                        <button
                            type="button"
                            className="fz-upscale-drop"
                            data-drag={drag}
                            disabled={busy}
                            onClick={() => input.current?.click()}
                            onDragOver={(e) => {
                                e.preventDefault();
                                setDrag(true);
                            }}
                            onDragLeave={() => setDrag(false)}
                            onDrop={(e) => {
                                e.preventDefault();
                                setDrag(false);
                                accept(e.dataTransfer.files[0]);
                            }}
                        >
                            <Upload />
                            <strong>{source?.file.name || "选择或拖入视频"}</strong>
                            <small>{source ? "点击更换原片" : "MP4、MOV、WebM · 最大 160 MB"}</small>
                        </button>
                        {source && (
                            <video
                                hidden
                                key={source.key}
                                src={source.url}
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                    const v = e.currentTarget;
                                    if (v.videoWidth && v.videoHeight && Number.isFinite(v.duration) && v.duration > 0) setInfo({ width: v.videoWidth, height: v.videoHeight, durationMs: Math.round(v.duration * 1000) });
                                }}
                                onError={() => setMessage("浏览器无法预览原片。本机编码器仍可尝试读取。")}
                            />
                        )}
                        <label>
                            处理方式
                            <select
                                disabled={busy}
                                value={engine}
                                onChange={(e) => {
                                    setEngine(e.target.value);
                                    setTier("");
                                    setFps(0);
                                    setError("");
                                }}
                            >
                                <option value="local">本机放大 · Lanczos 插值</option>
                                {models.map((value) => (
                                    <option key={value} value={value}>
                                        {modelOptionLabel(config, value)}
                                    </option>
                                ))}
                                {!models.length && (
                                    <option value="" disabled>
                                        暂无已上线的 AI 增强模型
                                    </option>
                                )}
                            </select>
                        </label>
                        {!models.length && admin && !workspaceTeamId && (
                            <Link className="fz-audio-settings" to="/admin/channels">
                                配置画质增强模型 →
                            </Link>
                        )}
                        {local ? (
                            <fieldset>
                                <legend>放大倍率</legend>
                                <div className="fz-audio-tabs">
                                    {([1.5, 2] as const).map((s) => (
                                        <button key={s} disabled={busy} aria-pressed={scale === s} onClick={() => setScale(s)}>
                                            {s}×
                                        </button>
                                    ))}
                                </div>
                            </fieldset>
                        ) : (
                            <>
                                <label>
                                    目标分辨率
                                    <select disabled={busy} value={resolution} onChange={(e) => setTier(e.target.value)}>
                                        {!resolutions.length && <option value="">没有可用档位</option>}
                                        {resolutions.map((r) => (
                                            <option key={r} value={r}>
                                                {r.toUpperCase()}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                {!!allowedFps.length && (
                                    <label>
                                        输出帧率
                                        <select disabled={busy} value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                                            {allowedFps.map((f) => (
                                                <option key={f} value={f}>
                                                    {f} fps
                                                </option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                            </>
                        )}
                        {quoteTiers.length > 0 && (
                            <fieldset>
                                <legend>各档预计积分</legend>
                                <div className="fz-upscale-tiers">
                                    {quoteTiers.map((r, i) => {
                                        const amount = quotes[i].data?.quote.amountMicrocredits;
                                        return (
                                            <button key={r} type="button" disabled={busy} aria-pressed={resolution === r} onClick={() => setTier(r)}>
                                                <b>{r.toUpperCase()}</b>
                                                <small>{amount !== undefined && !quotes[i].isError ? formatCredits(amount) + " 积分" : quotes[i].isFetching ? "报价中…" : "暂无报价"}</small>
                                            </button>
                                        );
                                    })}
                                </div>
                            </fieldset>
                        )}
                        <div className="fz-upscale-spec">
                            <span>原片规格</span>
                            <b>{info ? info.width + " × " + info.height + " · " + (info.durationMs / 1000).toFixed(1) + " 秒" : "等待读取"}</b>
                            <span>目标规格</span>
                            <b>{local ? (target ? target.width + " × " + target.height : "最高 4K") : resolution.toUpperCase() || "—"}</b>
                            <span>预计消耗</span>
                            <b>{local ? "0 积分" : !credits ? "未启用积分" : price !== undefined && !quote?.isError ? formatCredits(price) + " 积分" : quote?.isFetching ? "获取报价中…" : "等待有效报价"}</b>
                        </div>
                        {quote?.isError && !local && <button onClick={() => void quote.refetch()}>重新报价</button>}
                        <p className="fz-audio-help">{local ? "本机支持 2 分钟以内的视频，保留原片声音并导出 MP4。" : "按源视频时长和所选输出规格获取后台报价。模型可处理最长 " + profile.maxSourceSeconds + " 秒。"}</p>
                        {invalid && <p role="alert">{invalid}</p>}
                        {error && <p role="alert">{error}</p>}
                        {message && <p role="status">{message}</p>}
                        <button className="fz-audio-primary" disabled={!ready} onClick={() => void processVideo()}>
                            <ArrowUpRight />
                            {stage || "开始放大"}
                        </button>
                        {stage === "本机编码中" && (
                            <div className="fz-upscale-progress">
                                <progress value={progress} max={100} aria-label="编码进度" />
                                <button onClick={() => controller.current?.abort()}>取消编码</button>
                            </div>
                        )}
                    </section>
                    <div className="fz-audio-output">
                        <section className="fz-audio-card fz-audio-monitor">
                            <div className="fz-audio-section-head">
                                <h2>
                                    <Expand />
                                    画面对比
                                </h2>
                                {output?.url && (
                                    <button onClick={() => void downloadBrowserMedia({ storageKey: output.storageKey, url: output.url, fileName: output.name }).catch((cause) => setError(reasonText(cause)))}>
                                        <Download />
                                        下载成片
                                    </button>
                                )}
                            </div>
                            {previewSource || output?.url ? (
                                <div className="fz-upscale-compare">
                                    {previewSource && (
                                        <figure>
                                            <figcaption>原片</figcaption>
                                            <video controls playsInline preload="metadata" src={previewSource} />
                                        </figure>
                                    )}
                                    {output?.url && (
                                        <figure>
                                            <figcaption>放大后</figcaption>
                                            <video controls playsInline preload="metadata" src={output.url} />
                                        </figure>
                                    )}
                                </div>
                            ) : (
                                <div className="fz-audio-idle">
                                    <div className="fz-audio-signal">
                                        <Expand />
                                    </div>
                                    <p>{selected ? "正在读取增强任务" : "选择原片后，在这里对比放大效果"}</p>
                                </div>
                            )}
                            {task && <p role="status">{taskError || statusText[task.status]}</p>}
                            {detail.isError && <button onClick={() => void detail.refetch()}>重新读取作品</button>}
                        </section>
                        <section className="fz-audio-card fz-audio-recent">
                            <div className="fz-audio-section-head">
                                <h2>
                                    <FolderClock />
                                    放大记录
                                </h2>
                            </div>
                            {!history.data?.length && !localHistory.length && <p className="fz-audio-empty">{history.isFetching ? "读取中…" : "暂无放大记录"}</p>}
                            {archived.isError && <button onClick={() => void archived.refetch()}>重新读取已保存成片</button>}
                            {history.isError && <button onClick={() => void history.refetch()}>重新读取模型任务</button>}
                            <ul>
                                {(history.data || []).map((t) => (
                                    <li key={t.id}>
                                        <button
                                            disabled={busy}
                                            aria-pressed={selected === t.id}
                                            onClick={() => {
                                                ++selectionVersion.current;
                                                setSelected(t.id);
                                                setMessage("");
                                            }}
                                        >
                                            <Film />
                                            <span>
                                                {t.clientContext?.assetTitle || t.prompt}
                                                <small>{new Date(t.createdAt).toLocaleString()}</small>
                                            </span>
                                            <em>{statusText[t.status]}</em>
                                        </button>
                                    </li>
                                ))}
                                {localHistory.slice(0, 30).map((a) => (
                                    <li key={a.id}>
                                        <button disabled={busy} onClick={() => void selectLocal(a)}>
                                            <Film />
                                            <span>
                                                {a.title}
                                                <small>{new Date(a.createdAt).toLocaleString()}</small>
                                            </span>
                                            <em>本机放大</em>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    </div>
                </div>
            </div>
        </WorkspacePage>
    );
}
