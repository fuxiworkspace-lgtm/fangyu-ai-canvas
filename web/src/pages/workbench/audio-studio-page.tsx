import { MusicIcon, SpeechIcon } from "@/components/icons/workbench-actions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AudioLines, Download, FolderClock, Headphones, LayoutGrid, Play, Radio } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { WorkspacePage } from "@/components/layout/workspace-page";
import { formatCredits } from "@/constant/credits";
import { audioFormatOptionsForConfig, audioVoiceOptionsForConfig, normalizeAudioFormatForConfig, normalizeAudioVoiceForConfig } from "@/lib/audio-generation";
import { audioStudioModels, isStudioSpeechProtocol, type AudioStudioMode } from "@/lib/audio-studio";
import { createClientUUID } from "@/lib/client-id";
import { systemModelQuoteRequest } from "@/lib/model-pricing";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import { workspacePath, workspaceTeamId } from "@/lib/workspace-routes";
import { parseBackendGenerationResult, prepareBackendGenerationTask } from "@/services/api/generation-task";
import { quoteModel } from "@/services/api/logical-models";
import { http } from "@/services/api/request";
import { resolveResourceUrl } from "@/services/api/resources";
import { createGenerationTask, type GenerationTask } from "@/services/api/task-center";
import { readStudioTask } from "@/services/studio-task";
import { downloadBrowserMedia } from "@/services/browser-download";
import { modelOptionLabel, modelOptionName, resolveModelChannel, resolveModelRequestConfig, useEffectiveConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import "./audio-studio.css";
import { emptySunoDraft, SunoMusicFields, sunoSubmission, type SunoDraft } from "./suno-music-fields";
import { MusicActionPicker, MusicLyricsTool, MusicStemTool, type MusicAction } from "./music-studio-tools";

const modes = { tts: "文字转语音", music: "音乐创作" } as const;
const statuses = { queued: "排队中", running: "生成中", succeeded: "已完成", failed: "失败", cancelled: "已取消" };
const active = (task?: GenerationTask) => task?.status === "queued" || task?.status === "running";
const titleOf = (task: GenerationTask) => task.clientContext?.assetTitle || task.prompt || "音频作品";
const errorText = (error: unknown) => (error instanceof Error ? error.message : "操作失败，请重试");

export default function AudioStudioPage() {
    const userId = useUserStore((state) => state.user?.id);
    return <AudioStudio key={userId} userId={userId} />;
}

function AudioStudio({ userId }: { userId?: string }) {
    const config = useEffectiveConfig();
    const admin = useUserStore((state) => state.user?.role === "admin");
    const credits = useUserStore((state) => state.features.creditsEnabled);
    const client = useQueryClient();
    const [searchParams, setSearchParams] = useSearchParams();
    const mode: AudioStudioMode = searchParams.get("tab") === "music" ? "music" : "tts";
    const [musicAction, setMusicAction] = useState<MusicAction>("generate");
    const [drafts, setDrafts] = useState({ tts: "", music: "" });
    const [songDrafts, setSongDrafts] = useState<Record<string, SunoDraft>>({});
    const [choices, setChoices] = useState({ tts: "", music: "" });
    const [settings, setSettings] = useState<Record<string, { voice?: string; format?: string; speed?: string }>>({});
    const [selected, setSelected] = useState("");
    const [expanded, setExpanded] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [mediaError, setMediaError] = useState("");
    const lock = useRef(false);
    const attempt = useRef({ signature: "", key: "" });
    const models = audioStudioModels(config, mode);
    const model = models.includes(choices[mode]) ? choices[mode] : models[0] || "";
    const modelRequest = model ? resolveModelRequestConfig(config, model) : undefined;
    const protocol = modelRequest?.interfaceType;
    const suno = mode === "music" && protocol === "openai-fit-music";
    const showSongDraft = mode === "music" && (suno || !model);
    const aladfar = modelRequest?.model === "suno-aladfar";
    const draft = songDrafts[model] || songDrafts[""] || emptySunoDraft;
    const modelDescription = model ? resolveModelChannel(config, model).modelCosts?.find((item) => item.model === modelOptionName(model))?.description : "";
    const generationTool = mode === "tts" || musicAction === "generate";
    const speechControls = mode === "tts" && isStudioSpeechProtocol(protocol);
    const selectedConfig = { ...config, model, audioModel: model, taskWorkflowProvider: "model" as const, audioMode: mode, count: "1" };
    const params = settings[model] || {};
    const voices = speechControls ? audioVoiceOptionsForConfig(selectedConfig) : [];
    const formats = speechControls ? audioFormatOptionsForConfig(selectedConfig) : [];
    const voice = speechControls ? normalizeAudioVoiceForConfig(selectedConfig, params.voice || "") : "";
    const format = speechControls ? normalizeAudioFormatForConfig(selectedConfig, params.format || "") : "";
    const speed = params.speed || "1";
    const generation = { ...selectedConfig, audioVoice: voice, audioFormat: format, audioSpeed: speed, audioInstructions: "", audioLanguage: "", audioDialect: "" };
    const song = suno ? sunoSubmission(draft, drafts.music.trim(), aladfar) : undefined;
    const prompt = song?.prompt ?? drafts[mode].trim();
    const customVoice = protocol === "doubao-streaming-tts";
    const quoteNeeded = generationTool && !!model && credits && resolveModelChannel(config, model).scope === "system";
    const request = quoteNeeded ? systemModelQuoteRequest(generation, model, "audio") : undefined;
    const quote = useQuery({
        queryKey: ["audio-studio-quote", userId, workspaceTeamId, model, mode, request],
        enabled: !!request && !workspaceTeamId,
        queryFn: ({ signal }) => quoteModel(request!, signal),
        retry: false,
    });
    const price = quote.data?.quote.amountMicrocredits;
    const validPrice = price !== undefined && Number.isSafeInteger(price) && price >= 0;
    const ready = !!userId && !workspaceTeamId && !!model && !!prompt && !song?.issue && (!customVoice || !!voice) && (!quoteNeeded || (validPrice && !quote.isError));
    const listKey = ["audio-studio-recent", userId, workspaceTeamId];
    const recent = useQuery({
        queryKey: [...listKey, expanded],
        queryFn: ({ signal }) => http.get<GenerationTask[]>("/tasks", { params: { type: "canvas_audio", pageSize: expanded ? 100 : 8 }, signal }),
        enabled: !!userId && !workspaceTeamId,
        refetchInterval: (query) => (query.state.data?.some(active) ? 2500 : false),
    });
    const detail = useQuery({
        queryKey: ["audio-studio-task", userId, workspaceTeamId, selected],
        enabled: !!selected && !!userId && !workspaceTeamId,
        queryFn: ({ signal }) => readStudioTask(selected, signal),
        refetchInterval: (query) => (active(query.state.data) ? 2000 : false),
    });
    const task = detail.data;
    let clips: NonNullable<ReturnType<typeof parseBackendGenerationResult>["audios"]> = [];
    let parseError = "";
    if (task?.status === "succeeded" && task.resultJson) {
        try {
            const result = parseBackendGenerationResult(task);
            clips = result.audios?.length ? result.audios : result.audio ? [result.audio] : [];
        } catch (cause) {
            parseError = errorText(cause);
        }
    }
    const changeParams = (next: typeof params) => setSettings((old) => ({ ...old, [model]: { ...old[model], ...next } }));
    const selectTask = (id: string) => {
        setSelected(id);
        setMediaError("");
    };
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!generationTool || !ready || lock.current) return;
        lock.current = true;
        setBusy(true);
        setError("");
        const session = captureUserSession();
        try {
            const signature = JSON.stringify([model, mode, prompt, song?.options, voice, format, speed, price]);
            if (attempt.current.signature !== signature) attempt.current = { signature, key: createClientUUID() };
            const key = attempt.current.key;
            const input = await prepareBackendGenerationTask({
                mode: "audio",
                config: generation,
                prompt,
                signal: session.signal,
                clientOperationId: key,
                metadata: { assetTitle: song?.title || Array.from(prompt).slice(0, 42).join(""), ...(mode === "music" ? { artifactType: "music" } : {}), ...(song ? { providerOptions: { "openai-fit-music": song.options } } : {}) },
            });
            assertCurrentUserSession(session);
            const created = await createGenerationTask({ ...input, idempotencyKey: key, ...(quoteNeeded && validPrice ? { maxChargeMicrocredits: price } : {}) });
            assertCurrentUserSession(session);
            attempt.current = { signature: "", key: "" };
            selectTask(created.id);
            void client.invalidateQueries({ queryKey: listKey });
        } catch (cause) {
            if (!session.signal.aborted) setError(errorText(cause));
        } finally {
            lock.current = false;
            setBusy(false);
        }
    }
    return (
        <WorkspacePage className="fz-audio-page">
            <div className="fz-audio">
                <header className="fz-audio-heading">
                    <h1>
                        <AudioLines aria-hidden="true" />
                        音频工作室
                    </h1>
                    <Link to={workspacePath("/toolbox/audio/canvas")}>
                        <LayoutGrid />
                        音频画布
                    </Link>
                </header>
                <div className="fz-audio-grid">
                    <form className="fz-audio-card fz-audio-form" onSubmit={submit}>
                        <div className="fz-audio-tabs" role="group" aria-label="创作类型">
                            {(Object.keys(modes) as AudioStudioMode[]).map((key) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={mode === key}
                                    onClick={() => {
                                        setSearchParams((params) => {
                                            const next = new URLSearchParams(params);
                                            next.set("tab", key);
                                            return next;
                                        });
                                        setError("");
                                    }}
                                >
                                    {key === "tts" ? <SpeechIcon /> : <MusicIcon />}
                                    {modes[key]}
                                </button>
                            ))}
                        </div>
                        {generationTool && (
                            <label className={mode === "music" ? "fz-music-model" : undefined}>
                                生成模型
                                <select
                                    value={model}
                                    disabled={!models.length}
                                    onChange={(e) => {
                                        setChoices({ ...choices, [mode]: e.target.value });
                                        setError("");
                                    }}
                                >
                                    {!models.length && <option value="">暂无可用的{modes[mode]}模型</option>}
                                    {models.map((value) => (
                                        <option key={value} value={value}>
                                            {modelOptionLabel(config, value)}
                                        </option>
                                    ))}
                                </select>
                                {modelDescription && <small>{modelDescription}</small>}
                            </label>
                        )}
                        {generationTool && !models.length && !workspaceTeamId && (
                            <div className="fz-music-unavailable" role="status">
                                {mode === "music" ? "可以先填写歌曲草稿。可用模型上线后即可提交。" : "当前尚无可提交的配音模型。"}
                                {admin && (
                                    <Link className="fz-audio-settings" target="_blank" rel="noopener" to="/admin/channels?view=models&capability=audio">
                                        配置音频模型与售价 →
                                    </Link>
                                )}
                            </div>
                        )}
                        {mode === "music" && (
                            <MusicActionPicker
                                action={musicAction}
                                choose={(next) => {
                                    setError("");
                                    setMusicAction(next);
                                }}
                            />
                        )}
                        {mode === "music" && musicAction === "lyrics" && !workspaceTeamId && (
                            <MusicLyricsTool
                                config={config}
                                userId={userId || ""}
                                credits={credits}
                                initialTopic={drafts.music}
                                onUse={(lyrics) => {
                                    if (showSongDraft) setSongDrafts((current) => ({ ...current, [model]: { ...draft, mode: "advanced", lyrics, instrumental: false } }));
                                    else setDrafts((current) => ({ ...current, music: [current.music, lyrics].filter(Boolean).join("\n\n") }));
                                    setMusicAction("generate");
                                }}
                            />
                        )}
                        {mode === "music" && musicAction === "separate" && <MusicStemTool recent={recent.data || []} />}
                        {mode === "music" && (musicAction === "extend" || musicAction === "cover") && (
                            <p className="fz-music-unavailable" role="status">
                                {musicAction === "extend" ? "音乐延伸需要可接收原曲和续写起点的模型。" : "Cover 改编需要可接收原曲和目标风格的模型。"}当前尚无可用渠道。
                            </p>
                        )}
                        {!generationTool && !!workspaceTeamId && musicAction === "lyrics" && <p>请在个人空间生成歌词。</p>}
                        {generationTool && (
                            <>
                                <label>
                                    <span className="fz-audio-caption">
                                        {mode === "tts" ? "配音文案" : "音乐描述"}
                                        <small>{Array.from(drafts[mode]).length.toLocaleString()} 字</small>
                                    </span>
                                    <textarea
                                        maxLength={showSongDraft ? 5000 : undefined}
                                        value={drafts[mode]}
                                        onChange={(e) => setDrafts({ ...drafts, [mode]: e.target.value })}
                                        placeholder={mode === "tts" ? "输入角色对白或旁白文稿…" : "描述曲风、节奏、乐器，以及它将出现在哪一幕…"}
                                    />
                                </label>
                                {showSongDraft && <SunoMusicFields draft={draft} aladfar={aladfar} onWriteLyrics={() => setMusicAction("lyrics")} change={(values) => setSongDrafts((old) => ({ ...old, [model]: { ...draft, ...values } }))} />}
                                {mode === "tts" && (speechControls || !model) && (
                                    <>
                                        <div className="fz-audio-fields">
                                            {protocol !== "evolink-seed-audio" && (
                                                <label>
                                                    声音
                                                    {customVoice ? (
                                                        <>
                                                            <input list="fz-audio-voices" value={params.voice || ""} onChange={(e) => changeParams({ voice: e.target.value })} placeholder="选择或输入音色 ID" />
                                                            <datalist id="fz-audio-voices">
                                                                {voices.map((v) => (
                                                                    <option key={v.value} value={v.value}>
                                                                        {v.label}
                                                                    </option>
                                                                ))}
                                                            </datalist>
                                                        </>
                                                    ) : (
                                                        <select value={voice} disabled={!voices.length} onChange={(e) => changeParams({ voice: e.target.value })}>
                                                            {!voices.length && <option value="">等待选择模型</option>}
                                                            {voices.map((v) => (
                                                                <option key={v.value} value={v.value}>
                                                                    {v.label}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    )}
                                                </label>
                                            )}
                                            <label>
                                                输出格式
                                                <select value={format} disabled={!formats.length} onChange={(e) => changeParams({ format: e.target.value })}>
                                                    {!formats.length && <option value="">等待选择模型</option>}
                                                    {formats.map((f) => (
                                                        <option key={f.value} value={f.value}>
                                                            {f.label}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                        </div>
                                        <label>
                                            <span className="fz-audio-caption">
                                                语速<small>{Number(speed).toFixed(2)}×</small>
                                            </span>
                                            <input type="range" min="0.5" max="2" step="0.05" value={speed} disabled={!speechControls} onChange={(e) => changeParams({ speed: e.target.value })} />
                                        </label>
                                    </>
                                )}
                                <div className="fz-audio-submit">
                                    {song?.issue && <p role="status">{song.issue}</p>}
                                    {workspaceTeamId && <p>请在个人空间使用音频生成。</p>}
                                    {quoteNeeded && (!validPrice || quote.isError) && (
                                        <p>
                                            {request && quote.isFetching ? "正在获取积分报价…" : "当前无法获取该模型的报价。"}{" "}
                                            {request && quote.isError && (
                                                <button type="button" onClick={() => void quote.refetch()}>
                                                    重新报价
                                                </button>
                                            )}
                                        </p>
                                    )}
                                    {error && <p role="alert">{error}</p>}
                                    <button className="fz-audio-primary" type="submit" disabled={!ready || busy}>
                                        <Play />
                                        {busy ? "提交中…" : mode === "tts" ? "生成配音" : "生成音乐"}
                                        {quoteNeeded && validPrice && !quote.isError ? " · " + formatCredits(price) + " 积分" : ""}
                                    </button>
                                </div>
                            </>
                        )}
                    </form>
                    <div className="fz-audio-output">
                        <section className="fz-audio-card fz-audio-monitor" aria-label="作品试听">
                            <div className="fz-audio-section-head">
                                <h2>
                                    <Headphones />
                                    作品试听
                                </h2>
                            </div>
                            {!task && (
                                <div className="fz-audio-idle">
                                    <div className="fz-audio-signal" aria-hidden="true">
                                        <AudioLines />
                                    </div>
                                    <p>{detail.isError ? "作品读取失败" : selected ? "正在读取作品…" : "选择一条作品，即可在这里试听"}</p>
                                    {detail.isError && <button onClick={() => void detail.refetch()}>重新读取</button>}
                                </div>
                            )}
                            {task && (
                                <div className="fz-audio-player">
                                    <h3>{titleOf(task)}</h3>
                                    {task.status !== "succeeded" ? (
                                        <p role="status">{task.error || statuses[task.status]}</p>
                                    ) : !clips.length ? (
                                        <p>{parseError || "这条任务没有可试听的音频文件"}</p>
                                    ) : (
                                        clips.map((clip, i) => {
                                            const url = resolveResourceUrl(clip.storageKey, clip.dataUrl);
                                            return (
                                                <div className="fz-audio-clip" key={task.id + i}>
                                                    <audio controls preload="none" src={url} aria-label={"音频 " + (i + 1)} onError={() => setMediaError("浏览器无法播放此文件，可下载原文件试听。")} />
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            void downloadBrowserMedia({
                                                                storageKey: clip.storageKey,
                                                                url,
                                                                fileName:
                                                                    titleOf(task)
                                                                        .slice(0, 42)
                                                                        .replace(/[/\\:*?"<>|]/g, "_") +
                                                                    "-" +
                                                                    (i + 1) +
                                                                    "." +
                                                                    (clip.format || clip.mimeType?.split("/")[1]?.replace("mpeg", "mp3") || "audio"),
                                                            }).catch((cause) => setMediaError(errorText(cause)))
                                                        }
                                                    >
                                                        <Download />
                                                        下载
                                                    </button>
                                                </div>
                                            );
                                        })
                                    )}
                                    {mediaError && <p role="status">{mediaError}</p>}
                                </div>
                            )}
                        </section>
                        <section className="fz-audio-card fz-audio-recent">
                            <div className="fz-audio-section-head">
                                <h2>
                                    <Radio />
                                    {expanded ? "音频历史" : "最近创作"}
                                </h2>
                                <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                                    <FolderClock />
                                    {expanded ? "返回最近创作" : "历史记录"}
                                </button>
                            </div>
                            {recent.isError ? (
                                <p role="alert">
                                    读取记录失败。<button onClick={() => void recent.refetch()}>重试</button>
                                </p>
                            ) : !recent.data?.length ? (
                                <p className="fz-audio-empty">{recent.isFetching ? "正在读取记录…" : "暂无音频作品"}</p>
                            ) : (
                                <ul>
                                    {recent.data.map((item) => (
                                        <li key={item.id}>
                                            <button type="button" aria-pressed={selected === item.id} onClick={() => selectTask(item.id)}>
                                                <AudioLines />
                                                <span>
                                                    {titleOf(item)}
                                                    <small>{new Date(item.createdAt).toLocaleString("zh-CN")}</small>
                                                </span>
                                                <em>{statuses[item.status]}</em>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {expanded && recent.data?.length === 100 && <Link to={workspacePath("/tasks")}>在任务中心查看更早记录 →</Link>}
                        </section>
                    </div>
                </div>
            </div>
        </WorkspacePage>
    );
}
