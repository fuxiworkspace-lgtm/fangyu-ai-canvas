import { MusicIcon } from "@/components/icons/workbench-actions";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { FilePenLine, GitFork, Repeat2, WandSparkles } from "lucide-react";
import { formatCredits } from "@/constant/credits";
import { AUDIO_STEM_LABELS, type AudioStemProgress } from "@/lib/audio-stem/contracts";
import { createClientUUID } from "@/lib/client-id";
import { systemModelQuoteRequest } from "@/lib/model-pricing";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import { separateAudioLocally } from "@/services/audio-stem";
import { parseBackendGenerationResult, prepareBackendGenerationTask } from "@/services/api/generation-task";
import { quoteModel } from "@/services/api/logical-models";
import { resolveResourceUrl } from "@/services/api/resources";
import { createGenerationTask, waitForGenerationTask, type GenerationTask } from "@/services/api/task-center";
import { downloadBrowserMedia } from "@/services/browser-download";
import { getMediaBlob } from "@/services/file-storage";
import { readStudioTask } from "@/services/studio-task";
import { resolveModelChannel, type AiConfig } from "@/stores/use-config-store";
import { audioStudioModels } from "@/lib/audio-studio";
import { AudioStudioModelField } from "./audio-studio-model-field";

const actions = [
    ["generate", "生成音乐", MusicIcon],
    ["lyrics", "生成歌词", FilePenLine],
    ["extend", "音乐延伸", Repeat2],
    ["cover", "Cover 改编", WandSparkles],
    ["separate", "人声／伴奏分离", GitFork],
] as const;

export type MusicAction = (typeof actions)[number][0];

export function MusicActionPicker({ action, choose }: { action: MusicAction; choose: (value: MusicAction) => void }) {
    return (
        <div className="fz-music-actions" role="group" aria-label="音乐工具">
            {actions.map(([value, label, Icon]) => (
                <button key={value} type="button" aria-pressed={value === action} onClick={() => choose(value)}>
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                    {(value === "extend" || value === "cover") && <small>待接入</small>}
                </button>
            ))}
        </div>
    );
}

export function MusicLyricsTool({ config, userId, credits, initialTopic, onUse }: { config: AiConfig; userId: string; credits: boolean; initialTopic: string; onUse: (lyrics: string) => void }) {
    const [topic, setTopic] = useState(initialTopic);
    const [style, setStyle] = useState("");
    const [choice, setChoice] = useState("");
    const [lyrics, setLyrics] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const run = useRef<AbortController | null>(null);
    const attempt = useRef({ signature: "", key: "" });
    useEffect(() => () => run.current?.abort(), []);
    const models = audioStudioModels(config, "lyrics");
    const model = models.includes(choice) ? choice : models.includes(config.textModel) ? config.textModel : models[0] || "";
    const generation = {
        ...config,
        model,
        taskWorkflowProvider: "model" as const,
        systemPrompt: "你是作词助手。根据用户主题写原创歌词。可用 [Verse]、[Chorus]、[Bridge] 标注结构，直接输出歌词，不加说明、引用或 Markdown 代码块。控制在 800 字以内。",
    };
    const needsQuote = Boolean(model && credits && resolveModelChannel(config, model).scope === "system");
    const quoteRequest = needsQuote ? systemModelQuoteRequest(generation, model, "text") : undefined;
    const quote = useQuery({ queryKey: ["music-lyrics-quote", userId, quoteRequest], enabled: !!userId && !!quoteRequest, queryFn: ({ signal }) => quoteModel(quoteRequest!, signal), retry: false });
    const price = quote.data?.quote.amountMicrocredits;
    const validPrice = price !== undefined && Number.isSafeInteger(price) && price >= 0 && !quote.isError;

    async function generate() {
        if (!model || !topic.trim() || run.current || (needsQuote && !validPrice)) return;
        const controller = new AbortController();
        run.current = controller;
        const session = captureUserSession();
        const signal = AbortSignal.any([session.signal, controller.signal]);
        setBusy(true);
        setError("");
        setLyrics("");
        try {
            const prompt = style.trim() ? `主题：${topic.trim()}\n风格：${style.trim()}` : topic.trim();
            const signature = JSON.stringify([model, prompt, price]);
            if (signature !== attempt.current.signature) attempt.current = { signature, key: createClientUUID() };
            const key = attempt.current.key;
            const input = await prepareBackendGenerationTask({ mode: "text", config: generation, prompt, signal, clientOperationId: key, streamText: false, metadata: { assetTitle: "音乐工作室 · 歌词" } });
            assertCurrentUserSession(session);
            const task = await createGenerationTask({ ...input, idempotencyKey: key, ...(needsQuote && price !== undefined ? { maxChargeMicrocredits: price } : {}) });
            const done = await waitForGenerationTask(task.id, { initialTask: task, signal });
            assertCurrentUserSession(session);
            if (done.status !== "succeeded") {
                attempt.current = { signature: "", key: "" };
                throw new Error(done.error || "歌词任务未完成");
            }
            const result = parseBackendGenerationResult(done).text?.trim();
            if (!result) throw new Error("文本模型没有返回歌词");
            attempt.current = { signature: "", key: "" };
            setLyrics(result);
        } catch (reason) {
            if (!signal.aborted) setError(reason instanceof Error ? reason.message : "生成歌词失败");
        } finally {
            run.current = null;
            if (!signal.aborted) setBusy(false);
        }
    }
    return (
        <div className="fz-music-tool">
            <label>
                歌词主题
                <textarea maxLength={3000} value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="这首歌想讲怎样的故事？" />
            </label>
            <AudioStudioModelField config={config} models={models} value={model} capability="text" label="歌词文本模型" busy={busy} quote={needsQuote && validPrice ? quote.data?.quote : undefined} onChange={setChoice} />
            <details className="fz-music-settings">
                <summary>风格设置</summary>
                <label>
                    语言、曲风或情绪
                    <input maxLength={500} value={style} onChange={(event) => setStyle(event.target.value)} />
                </label>
            </details>
            {error && <p role="alert">{error}</p>}
            {needsQuote && !validPrice && (
                <small>
                    {quote.isFetching ? "正在获取文本模型报价…" : "当前无法获取文本模型报价"}{" "}
                    {quote.isError && (
                        <button type="button" onClick={() => void quote.refetch()}>
                            重新报价
                        </button>
                    )}
                </small>
            )}
            <button type="button" className="fz-audio-primary" disabled={!userId || !topic.trim() || !model || busy || (needsQuote && !validPrice)} onClick={() => void generate()}>
                <FilePenLine /> {busy ? "正在创作歌词…" : "生成歌词"}
                {needsQuote && validPrice ? ` · ${quote.data?.quote.estimated ? "预估 " : ""}${formatCredits(price)} 积分` : ""}
            </button>
            {!!lyrics && (
                <>
                    <label>
                        歌词结果
                        <textarea maxLength={5000} value={lyrics} onChange={(event) => setLyrics(event.target.value)} />
                    </label>
                    <button type="button" className="fz-music-secondary" onClick={() => onUse(lyrics.slice(0, 5000))}>
                        用这份歌词生成音乐
                    </button>
                </>
            )}
        </div>
    );
}

export function MusicStemTool({ recent }: { recent: GenerationTask[] }) {
    const [source, setSource] = useState("");
    const [variant, setVariant] = useState(0);
    const [file, setFile] = useState<File>();
    const [progress, setProgress] = useState<AudioStemProgress>();
    const [error, setError] = useState("");
    const [tracks, setTracks] = useState<{ label: string; url: string }[]>([]);
    const run = useRef<AbortController | null>(null);
    const urls = useRef<string[]>([]);
    useEffect(
        () => () => {
            run.current?.abort();
            urls.current.forEach((url) => URL.revokeObjectURL(url));
        },
        [],
    );
    const songs = recent.filter((task) => task.status === "succeeded" && (task.model?.includes("suno") || task.clientContext?.artifactType === "music"));
    const query = useQuery({
        queryKey: ["music-studio-source", source],
        enabled: !!source,
        queryFn: ({ signal }) => readStudioTask(source, signal),
        select: (task) => {
            const result = parseBackendGenerationResult(task);
            return result.audios?.length ? result.audios : result.audio ? [result.audio] : [];
        },
    });
    const clip = query.data?.[variant];
    async function separate() {
        if (run.current || (!clip && !file)) return;
        const controller = new AbortController();
        run.current = controller;
        const signal = AbortSignal.any([controller.signal, captureUserSession().signal]);
        setError("");
        urls.current.forEach((url) => URL.revokeObjectURL(url));
        urls.current = [];
        setTracks([]);
        setProgress({ phase: "reading", percent: 0 });
        try {
            let blob: Blob | undefined = source ? undefined : file;
            if (!blob && clip?.storageKey) blob = (await getMediaBlob(clip.storageKey, signal)) ?? undefined;
            if (!blob && clip) {
                const url = resolveResourceUrl(clip.storageKey, clip.dataUrl);
                if (!url) throw new Error("找不到可读取的源音乐");
                const response = await fetch(url, { signal, credentials: "same-origin" });
                if (!response.ok) throw new Error("无法读取源音乐");
                blob = await response.blob();
            }
            if (!blob) throw new Error("请添加音频文件");
            const assets = await separateAudioLocally(blob, "both", signal, setProgress);
            signal.throwIfAborted();
            const results = assets.map(({ stem, blob }) => ({ label: AUDIO_STEM_LABELS[stem], url: URL.createObjectURL(blob) }));
            urls.current = results.map((result) => result.url);
            setTracks(results);
        } catch (reason) {
            if (!signal.aborted) setError(reason instanceof Error ? reason.message : "音轨分离失败");
        } finally {
            run.current = null;
            if (!signal.aborted) setProgress(undefined);
        }
    }
    const phase = progress && { reading: "读取音频", model: "加载本机分离模型", inference: "分离音轨", saving: "保存音轨" }[progress.phase];
    return (
        <div className="fz-music-tool">
            <label>
                最近生成的音乐
                <select
                    value={source}
                    disabled={!!progress}
                    onChange={(event) => {
                        setVariant(0);
                        setSource(event.target.value);
                    }}
                >
                    <option value="">从文件选择</option>
                    {songs.map((item) => (
                        <option key={item.id} value={item.id}>
                            {item.clientContext?.assetTitle || item.prompt || item.id}
                        </option>
                    ))}
                </select>
            </label>
            {!source && (
                <label>
                    上传源音乐
                    <input type="file" accept="audio/*" disabled={!!progress} onChange={(event) => setFile(event.target.files?.[0])} />
                </label>
            )}
            {!!source && (query.data?.length ?? 0) > 1 && (
                <label>
                    选择版本
                    <select value={variant} disabled={!!progress} onChange={(event) => setVariant(Number(event.target.value))}>
                        {query.data?.map((_, index) => (
                            <option key={index} value={index}>
                                版本 {index + 1}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <small>本机分离，0 积分。支持 3 分钟以内的音频，首次使用会加载分离模型。</small>
            {(error || query.isError) && <p role="alert">{error || "无法加载这首源音乐"}</p>}
            <button type="button" className="fz-audio-primary" disabled={!!progress || !(source ? clip : file)} onClick={() => void separate()}>
                <GitFork />
                {phase ? `${phase} · ${progress?.percent}%` : "分离音轨"}
            </button>
            {tracks.map(({ label, url }) => (
                <div key={label} className="fz-music-track">
                    <audio controls preload="none" src={url} aria-label={label} />
                    <button type="button" className="fz-music-secondary" onClick={() => void downloadBrowserMedia({ url, fileName: `${label}.wav` }).catch((err) => setError(String(err)))}>
                        下载{label}
                    </button>
                </div>
            ))}
        </div>
    );
}
