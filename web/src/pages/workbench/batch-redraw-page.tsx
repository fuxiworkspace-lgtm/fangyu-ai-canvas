import { EnqueueIcon, RetryFailedIcon } from "@/components/icons/workbench-actions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Input, InputNumber, Pagination, Radio, Select, Tag } from "antd";
import { Archive, Clapperboard, CloudUpload, FolderOpen, Layers } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { AppModal } from "@/components/ui/product/app-modal";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import { captureVideoPoster } from "@/lib/video-poster";
import { JianyingDraftPanel } from "@/pages/projects/studio/asset-transfer";
import { controlBatch, enqueueBatch, getBatchModels, getBatchQueue, type BatchAction, type BatchJob, type BatchJobStatus, type BatchSettings, type BatchView } from "@/services/api/batch-redraw";
import type { DramaCapability, DramaModelChoice, DramaModelOption } from "@/services/api/drama";
import { resourceFileUrl, uploadResourceFile } from "@/services/api/resources";
import { useUserStore } from "@/stores/use-user-store";
import "@/pages/projects/drama.css";

const initialSettings: BatchSettings = {
    series: "",
    style: "",
    region: "",
    language: "",
    aspectRatio: "9:16",
    segmentSeconds: 10,
    budgetMicrocredits: 30_000_000,
    review: "auto",
    plot: "preserve",
    dialogue: "preserve",
    exportFilm: true,
    exportDraft: false,
};
const modelNames: Record<DramaCapability, string> = { text: "视频理解模型", image: "参考图模型", video: "视频生成模型" };
const modelTypes: DramaCapability[] = ["text", "image", "video"];
const statusLabels: Record<BatchJobStatus, string> = { queued: "排队", running: "运行", review: "待检查", completed: "完成", failed: "失败" };
const stages = { analysis: "原片拆解", production: "剧集制作", render: "合成 MP4", archive: "已归档" };
const colors: Record<BatchJobStatus, string> = { queued: "default", running: "processing", review: "warning", completed: "success", failed: "error" };
const controls: Record<BatchAction, string> = { pause: "队列已暂停", resume: "队列已恢复", "retry-failed": "失败任务已重新排队", recover: "已请求后台检查并恢复可继续的任务" };
const videoTypes: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/x-m4v" };

function choiceId(choice: DramaModelChoice) {
    return choice.logicalModelId || JSON.stringify([choice.channelId, choice.modelKey]);
}

function selectOptions(options: ReadonlyArray<readonly [string, string]>) {
    return options.map(([value, label]) => ({ value, label }));
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <label className="text-sm font-medium" htmlFor={id}>
                {label}
            </label>
            {children}
        </div>
    );
}

function errorMessage(error: unknown) {
    return error instanceof Error ? error.message : "请求失败，请稍后重试";
}

function fitsVideo(option: DramaModelOption, settings: BatchSettings) {
    const duration = option.videoDuration;
    const seconds = settings.segmentSeconds;
    const fitsRatio = !option.videoRatios?.length || option.videoRatios.includes(settings.aspectRatio);
    if (!fitsRatio || (option.maxVideoSeconds && seconds > option.maxVideoSeconds)) return false;
    if (duration?.selection === "enum" && duration.values?.length) return duration.values.includes(seconds);
    if (duration?.selection === "range" && duration.min && duration.max) {
        return seconds >= duration.min && seconds <= duration.max && (seconds - duration.min) % (duration.step || 1) === 0;
    }
    return true;
}

export default function BatchRedrawPage() {
    const user = useUserStore((store) => store.user);
    return <BatchRedrawWorkspace key={user?.id} userId={user?.id || ""} admin={user?.role === "admin"} />;
}

function BatchRedrawWorkspace({ userId, admin }: { userId: string; admin: boolean }) {
    const imageEnabled = useUserStore((store) => store.features.imageWorkbenchEnabled);
    const client = useQueryClient();
    const [settings, setSettings] = useState(initialSettings);
    const [files, setFiles] = useState<File[]>([]);
    const [selectedModels, setSelectedModels] = useState<Partial<Record<DramaCapability, string>>>({});
    const [view, setView] = useState<BatchView>("queue");
    const [page, setPage] = useState(1);
    const [draft, setDraft] = useState<BatchJob | null>(null);
    const [progress, setProgress] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const upload = useRef<HTMLInputElement>(null);
    const pending = useRef<AbortController | null>(null);
    const submission = useRef("");
    const queue = useQuery({ queryKey: ["batch-redraw", userId, page, view], queryFn: ({ signal }) => getBatchQueue(page, view, signal), refetchInterval: 3000 });
    const modelQuery = useQuery({ queryKey: ["batch-redraw-models", userId], queryFn: ({ signal }) => getBatchModels(signal), staleTime: 15_000 });
    const counts = queue.data?.counts || {};
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    const visibleTotal = view === "library" ? queue.data?.libraryCount || 0 : view === "archive" ? counts.completed || 0 : total;
    const chosen = (type: DramaCapability) => {
        const options = modelQuery.data?.options[type] || [];
        const selection = selectedModels[type];
        if (selection) return options.find((item) => choiceId(item.choice) === selection);
        return options.find((item) => type !== "video" || fitsVideo(item, settings));
    };
    const text = chosen("text"),
        image = chosen("image"),
        video = chosen("video");
    const ready = text && image && video && fitsVideo(video, settings);
    const paused = queue.data?.paused;
    const working = progress !== "";

    useEffect(() => () => pending.current?.abort(), []);

    function update<K extends keyof BatchSettings>(key: K, value: BatchSettings[K]) {
        submission.current = "";
        setSettings((previous) => ({ ...previous, [key]: value, ...(key === "dialogue" && value === "preserve" ? { language: "" } : {}) }));
    }

    function addFiles(incoming: FileList | null) {
        const next = [...files];
        const invalid: string[] = [];
        for (const file of Array.from(incoming || [])) {
            const mime = file.type.startsWith("video/") ? file.type : videoTypes[file.name.split(".").pop()?.toLowerCase() || ""];
            if (!file.size || !mime) {
                invalid.push(file.name);
                continue;
            }
            if (!next.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) {
                next.push(file.type === mime ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified }));
            }
        }
        setError(invalid.length ? `无法读取视频文件 ${invalid.join("、")}` : next.length > 20 ? "每批最多添加 20 条视频" : "");
        submission.current = "";
        setFiles(next.slice(0, 20));
    }

    function changeView(next: typeof view) {
        setView(next);
        setPage(1);
    }

    async function run(label: string, work: (signal: AbortSignal, session: ReturnType<typeof captureUserSession>) => Promise<void>) {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        let signal = controller.signal;
        setProgress(label);
        setError("");
        setMessage("");
        try {
            const session = captureUserSession();
            signal = AbortSignal.any([controller.signal, session.signal]);
            assertCurrentUserSession(session);
            await work(signal, session);
            assertCurrentUserSession(session);
            await client.invalidateQueries({ queryKey: ["batch-redraw", userId] });
        } catch (reason) {
            if (!signal.aborted) setError(errorMessage(reason));
        } finally {
            if (pending.current === controller) {
                pending.current = null;
                if (!signal.aborted) setProgress("");
            }
        }
    }

    function start() {
        if (!ready || !files.length || settings.budgetMicrocredits <= 0) return;
        void run("准备上传…", async (signal, session) => {
            const batchId = (submission.current ||= crypto.randomUUID());
            const sources = [];
            for (const [index, file] of files.entries()) {
                setProgress(`上传视频 ${index + 1}/${files.length}`);
                const url = URL.createObjectURL(file);
                try {
                    const { width, height, durationMs } = await captureVideoPoster(url, { signal, timeoutMs: 2500 });
                    const resource = await uploadResourceFile(file, "video", { width, height, durationMs, fileName: file.name, signal, expectedUserId: userId, idempotencyKey: `batch-redraw:${batchId}:${index}` }, (loaded, size) => {
                        if (!signal.aborted) setProgress(`上传视频 ${index + 1}/${files.length} · ${Math.round((loaded / size) * 100)}%`);
                    });
                    sources.push({ resourceId: resource.id, name: file.name.replace(/\.[^.]+$/, "") || file.name });
                } finally {
                    URL.revokeObjectURL(url);
                }
            }
            assertCurrentUserSession(session);
            const result = await enqueueBatch(batchId, sources, { ...settings, models: { text: text.choice, image: image.choice, video: video.choice } }, signal);
            setFiles([]);
            submission.current = "";
            changeView("queue");
            client.setQueryData(["batch-redraw", userId, 1, "queue"], result);
            setMessage(result.paused ? `已加入 ${sources.length} 条视频，恢复队列后开始制作` : `已加入 ${sources.length} 条视频，后台开始调度`);
        });
    }

    function act(action: BatchAction) {
        void run("更新队列…", async (signal) => {
            const result = await controlBatch(action, signal);
            client.setQueryData(["batch-redraw", userId, 1, "queue"], result);
            setMessage(action === "retry-failed" && result.paused ? "失败任务已重新排队，等待恢复队列" : controls[action]);
        });
    }

    return (
        <WorkspacePage>
            <div className="mx-auto max-w-7xl space-y-5">
                <PageHeader
                    title="批量转绘"
                    description="批量导入原视频，后台逐条完成拆解、剧集制作与归档。"
                    actions={
                        imageEnabled ? (
                            <Link className="flex items-center gap-2 text-sm text-primary" to="/batch-redraw/images">
                                <Layers className="size-4" />
                                图片批量转绘
                            </Link>
                        ) : undefined
                    }
                />
                <section className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-6" aria-label="转绘设置">
                    <div className="flex flex-wrap items-center gap-3">
                        <input
                            ref={upload}
                            type="file"
                            aria-label="批量转绘原视频"
                            accept="video/*,.mp4,.mov,.webm,.m4v"
                            multiple
                            hidden
                            onChange={(event) => {
                                addFiles(event.target.files);
                                event.target.value = "";
                            }}
                        />
                        <Button icon={<CloudUpload className="size-4" />} disabled={working} onClick={() => upload.current?.click()}>
                            选择视频
                        </Button>
                        <span className="text-sm text-muted-foreground">已选 {files.length} 个视频</span>
                        <Button
                            type="text"
                            disabled={!files.length || working}
                            onClick={() => {
                                setFiles([]);
                                submission.current = "";
                                setError("");
                            }}
                        >
                            清空
                        </Button>
                    </div>
                    {files.length > 0 && (
                        <div className="flex flex-wrap gap-2" aria-label="已选视频">
                            {files.map((file, index) => (
                                <Tag
                                    key={index}
                                    closable={!working}
                                    onClose={(event) => {
                                        event.preventDefault();
                                        submission.current = "";
                                        setFiles(files.filter((item) => item !== file));
                                    }}
                                    className="max-w-full truncate"
                                >
                                    {file.name}
                                </Tag>
                            ))}
                        </div>
                    )}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <Field id="br-series" label="剧名（用于素材分组）">
                            <Input id="br-series" maxLength={60} value={settings.series} placeholder="未填写时归为未分组" disabled={working} onChange={(event) => update("series", event.target.value)} />
                        </Field>
                        <Field id="br-style" label="风格预设">
                            <Select
                                id="br-style"
                                value={settings.style}
                                disabled={working}
                                onChange={(value) => update("style", value)}
                                options={selectOptions([
                                    ["", "沿用原片"],
                                    ["电影感写实", "电影感写实"],
                                    ["日系二维动画", "日系二维动画"],
                                    ["三维动画", "三维动画"],
                                    ["国风水墨", "国风水墨"],
                                    ["彩色漫画", "彩色漫画"],
                                ])}
                            />
                        </Field>
                        <Field id="br-region" label="地区">
                            <Select
                                id="br-region"
                                value={settings.region}
                                disabled={working}
                                onChange={(value) => update("region", value)}
                                options={selectOptions([
                                    ["", "不变"],
                                    ["中国大陆", "中国大陆"],
                                    ["北美", "北美"],
                                    ["日本", "日本"],
                                    ["韩国", "韩国"],
                                    ["东南亚", "东南亚"],
                                    ["欧洲", "欧洲"],
                                ])}
                            />
                        </Field>
                        <Field id="br-language" label="台词语言">
                            <Select
                                id="br-language"
                                value={settings.language}
                                disabled={working || settings.dialogue === "preserve"}
                                onChange={(value) => update("language", value)}
                                options={selectOptions([
                                    ["", "不变"],
                                    ["普通话", "普通话"],
                                    ["粤语", "粤语"],
                                    ["英语", "英语"],
                                    ["日语", "日语"],
                                    ["韩语", "韩语"],
                                    ["西班牙语", "西班牙语"],
                                ])}
                            />
                        </Field>
                        <Field id="br-ratio" label="成片比例">
                            <Select id="br-ratio" value={settings.aspectRatio} disabled={working} onChange={(value) => update("aspectRatio", value)} options={["9:16", "16:9", "1:1", "3:4", "4:3"].map((value) => ({ value, label: value }))} />
                        </Field>
                        <Field id="br-length" label="每段时长（秒）">
                            <InputNumber id="br-length" className="w-full" min={4} max={60} precision={0} value={settings.segmentSeconds} disabled={working} onChange={(value) => update("segmentSeconds", value ?? 0)} />
                        </Field>
                        <Field id="br-budget" label="每条费用上限（积分）">
                            <InputNumber
                                id="br-budget"
                                className="w-full"
                                min={0.000001}
                                max={1_000_000}
                                step={1}
                                value={settings.budgetMicrocredits / 1_000_000}
                                disabled={working}
                                onChange={(value) => update("budgetMicrocredits", Math.round((value ?? 0) * 1_000_000))}
                            />
                        </Field>
                        <Field id="br-check" label="剧本检查">
                            <Select
                                id="br-check"
                                value={settings.review}
                                disabled={working}
                                onChange={(value) => update("review", value)}
                                options={selectOptions([
                                    ["auto", "自动检查并修订"],
                                    ["manual", "人工确认后生成视频"],
                                    ["skip", "跳过检查"],
                                ])}
                            />
                        </Field>
                        {modelTypes.map((type) => (
                            <Field key={type} id={`br-${type}`} label={modelNames[type]}>
                                <Select
                                    id={`br-${type}`}
                                    value={chosen(type) ? choiceId(chosen(type)!.choice) : undefined}
                                    loading={modelQuery.isLoading}
                                    disabled={working}
                                    placeholder="暂无可用模型"
                                    onChange={(value) => {
                                        submission.current = "";
                                        setSelectedModels((previous) => ({ ...previous, [type]: value }));
                                    }}
                                    options={(modelQuery.data?.options[type] || []).map((option) => ({
                                        value: choiceId(option.choice),
                                        label: [option.label, option.priceLabel].filter(Boolean).join(" · "),
                                        disabled: type === "video" && !fitsVideo(option, settings),
                                    }))}
                                />
                            </Field>
                        ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">剧情</span>
                            <Radio.Group
                                aria-label="剧情"
                                value={settings.plot}
                                disabled={working}
                                onChange={(event) => update("plot", event.target.value)}
                                options={selectOptions([
                                    ["preserve", "保留原剧情"],
                                    ["adapt", "允许改编"],
                                ])}
                            />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">台词</span>
                            <Radio.Group
                                aria-label="台词"
                                value={settings.dialogue}
                                disabled={working}
                                onChange={(event) => update("dialogue", event.target.value)}
                                options={selectOptions([
                                    ["preserve", "保留原台词"],
                                    ["localize", "本地化"],
                                    ["shorten", "缩短改写"],
                                ])}
                            />
                        </div>
                        <Checkbox checked={settings.exportFilm} disabled={working} onChange={(event) => update("exportFilm", event.target.checked)}>
                            导出成片
                        </Checkbox>
                        <Checkbox checked={settings.exportDraft} disabled={working} onChange={(event) => update("exportDraft", event.target.checked)}>
                            导出剪映草稿
                        </Checkbox>
                    </div>
                    {modelQuery.isError && (
                        <Alert
                            type="error"
                            showIcon
                            message="模型目录加载失败"
                            action={
                                <Button size="small" onClick={() => void modelQuery.refetch()}>
                                    重试
                                </Button>
                            }
                        />
                    )}
                    {modelQuery.isSuccess && !ready && (
                        <Alert
                            showIcon
                            type="info"
                            message="请选择可读视频的文本模型、参考图模型和符合当前画幅与时长的视频模型。"
                            action={
                                admin ? (
                                    <Link className="text-primary" to="/admin/channels">
                                        配置模型渠道
                                    </Link>
                                ) : undefined
                            }
                        />
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                        <Button type="primary" icon={<EnqueueIcon size={16} />} disabled={!ready || !files.length || working || settings.budgetMicrocredits <= 0} onClick={start}>
                            {paused ? "加入暂停队列" : "加入队列并开始"}
                        </Button>
                        <Button disabled={working || !queue.data} onClick={() => act(paused ? "resume" : "pause")}>
                            {paused ? "恢复队列" : "暂停"}
                        </Button>
                        <Button icon={<RetryFailedIcon size={16} />} disabled={working || !counts.failed} onClick={() => act("retry-failed")}>
                            只重跑失败
                        </Button>
                        <Button disabled={working || !queue.data} title="检查后台已保存的作业及过期租约" onClick={() => act("recover")}>
                            重启解锁
                        </Button>
                        <Button icon={<Archive className="size-4" />} onClick={() => changeView("archive")}>
                            打开归档目录
                        </Button>
                        <Button icon={<FolderOpen className="size-4" />} onClick={() => changeView("library")}>
                            剧集素材库
                        </Button>
                    </div>
                    {paused && <p className="text-sm text-muted-foreground">队列已暂停。已发出的模型任务可以完成，恢复后继续后续步骤。</p>}
                    {progress && (
                        <p role="status" className="text-sm text-primary">
                            {progress}
                        </p>
                    )}
                    {message && (
                        <p role="status" className="text-sm text-primary">
                            {message}
                        </p>
                    )}
                    {error && <Alert type="error" message={error} showIcon />}
                </section>
                <section className="rounded-2xl border border-border bg-card p-4 sm:p-6" aria-label="任务和素材">
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                            <h2 className="text-lg font-semibold">{view === "queue" ? "任务队列" : view === "archive" ? "归档目录" : "剧集素材库"}</h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                                共 {visibleTotal}
                                {view === "queue" &&
                                    ` · ${Object.entries(statusLabels)
                                        .map(([key, label]) => `${label} ${counts[key as BatchJobStatus] || 0}`)
                                        .join(" · ")}`}
                            </p>
                        </div>
                        {view !== "queue" && <Button onClick={() => changeView("queue")}>返回队列</Button>}
                    </div>
                    {queue.isError && (
                        <Alert
                            type="error"
                            showIcon
                            message={errorMessage(queue.error)}
                            action={
                                <Button size="small" onClick={() => void queue.refetch()}>
                                    刷新
                                </Button>
                            }
                        />
                    )}
                    {queue.isPending && <p className="py-8 text-center text-muted-foreground">读取后台队列…</p>}
                    {queue.data && <BatchJobList jobs={queue.data.jobs} view={view} openDraft={setDraft} />}
                    {visibleTotal > 30 && <Pagination className="mt-4" current={page} pageSize={30} total={visibleTotal} showSizeChanger={false} onChange={setPage} />}
                </section>
            </div>
            <AppModal open={!!draft} onCancel={() => setDraft(null)} aria-label="剪映草稿" closable={false} footer={null} width={720} rootClassName="drama-root">
                {draft?.projectId && draft.episodeId && <JianyingDraftPanel key={draft.id} projectId={draft.projectId} episodeId={draft.episodeId} episodeLabel={draft.title} onClose={() => setDraft(null)} />}
            </AppModal>
        </WorkspacePage>
    );
}

function BatchJobList({ jobs, view, openDraft }: { jobs: BatchJob[]; view: BatchView; openDraft: (job: BatchJob) => void }) {
    if (!jobs.length)
        return (
            <div className="grid justify-items-center gap-2 py-10 text-sm text-muted-foreground">
                <Clapperboard className="size-6" />
                {view === "queue" ? "选择视频后加入队列。" : view === "archive" ? "暂无已归档任务。" : "暂无已建档剧集。"}
            </div>
        );
    return (
        <ul className="divide-y divide-border">
            {jobs.map((job, index) => {
                const project = job.projectId ? `/projects/${encodeURIComponent(job.projectId)}` : undefined;
                const episode = project && job.episodeId ? `${project}/e/${encodeURIComponent(job.episodeId)}` : project;
                return (
                    <li key={job.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
                        {view === "library" && jobs[index - 1]?.series !== job.series && <h3 className="w-full text-sm font-semibold">{job.series}</h3>}
                        <div className="min-w-0 flex-1 basis-56">
                            <div className="mb-1 flex flex-wrap items-center gap-2">
                                <strong className="break-all text-sm">{job.title}</strong>
                                <Tag color={colors[job.status]}>{statusLabels[job.status]}</Tag>
                            </div>
                            <div className="text-xs text-muted-foreground">
                                {view !== "library" && `${job.series} · `}
                                {stages[job.stage]}
                            </div>
                            {job.error && <div className="mt-1 break-words text-sm text-destructive">{job.error}</div>}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                            {episode && view !== "library" && (
                                <Link className="text-primary" to={job.status === "review" ? `${episode}?tab=script` : episode}>
                                    {job.status === "review" ? "打开剧本检查" : "查看剧集"}
                                </Link>
                            )}
                            {project && (
                                <Link className="text-primary" to={`${project}?view=cast`}>
                                    角色与场景
                                </Link>
                            )}
                            {job.finalResourceId && (
                                <a className="text-primary" href={resourceFileUrl(job.finalResourceId)} download={`${job.title}.mp4`}>
                                    下载成片
                                </a>
                            )}
                            {job.status === "completed" && job.exportDraft && (
                                <Button size="small" onClick={() => openDraft(job)}>
                                    下载剪映草稿
                                </Button>
                            )}
                        </div>
                    </li>
                );
            })}
        </ul>
    );
}
