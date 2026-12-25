import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Input, InputNumber, Select } from "antd";
import { Play, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";

import { RemakeSources, type RemakeInput } from "./video-remake-sources";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import { captureVideoPoster } from "@/lib/video-poster";
import type { DramaModelChoice } from "@/services/api/drama";
import { uploadResourceFile } from "@/services/api/resources";
import { createVideoRemake, getVideoRemakeModels, importVideoRemake, type RemakeWork, type RemakeLayout } from "@/services/api/video-remake";
import { openDramaAssetPackage, type DramaAssetManifest } from "@/services/drama-asset-import";

type FormProps = { onCreated: (work: RemakeWork) => void; onClose: () => void };

function modelKey(choice: DramaModelChoice) {
    return choice.logicalModelId || JSON.stringify([choice.channelId, choice.modelKey]);
}

export function useRemakeOperation() {
    const pending = useRef<AbortController | null>(null);
    const [progress, setProgress] = useState("");
    const [error, setError] = useState("");
    useEffect(() => () => pending.current?.abort(), []);

    async function run(label: string, action: (signal: AbortSignal, update: (label: string) => void) => Promise<void>) {
        if (pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setError("");
        setProgress(label);
        try {
            const session = captureUserSession();
            const signal = AbortSignal.any([controller.signal, session.signal]);
            assertCurrentUserSession(session);
            await action(signal, (message) => {
                if (!signal.aborted) setProgress(message);
            });
        } catch (reason) {
            if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "操作失败，请稍后重试");
        } finally {
            pending.current = null;
            if (!controller.signal.aborted) setProgress("");
        }
    }
    return { run, progress, error, setError };
}

export function NewRemakeForm({ userId, admin, onClose, onCreated }: FormProps & { userId: string; admin: boolean }) {
    const operation = useRemakeOperation();
    const [name, setName] = useState("");
    const [files, setFiles] = useState<RemakeInput[]>([]);
    const [layout, setLayout] = useState<RemakeLayout>("auto");
    const [genre, setGenre] = useState("短剧");
    const [ratio, setRatio] = useState("9:16");
    const [seconds, setSeconds] = useState<number | null>(10);
    const [budget, setBudget] = useState<number | null>(30);
    const [model, setModel] = useState("");
    const requestId = useRef("");
    const catalog = useQuery({ queryKey: ["video-remake", userId, "models"], queryFn: ({ signal }) => getVideoRemakeModels(signal) });
    const options = catalog.data?.models ?? [];
    const choice = model ? options.find((item) => modelKey(item.choice) === model) : options[0];
    const busy = Boolean(operation.progress);
    const canSubmit = !busy && !!choice && files.length > 0 && seconds != null && seconds >= 4 && seconds <= 60 && budget != null && budget > 0 && budget <= 1_000_000;
    const change = () => {
        requestId.current = "";
    };

    const defaultName =
        files[0]?.name
            .replace(/\.[^.]+$/, "")
            .trim()
            .slice(0, 60) || "复刻作品";
    function setSources(next: RemakeInput[]) {
        change();
        setFiles(next);
        if (next.length > 1 && (layout === "whole" || layout === "single")) setLayout("episodes");
        operation.setError("");
    }

    function start() {
        if (!canSubmit || !choice || seconds == null || budget == null) return;
        void operation.run("正在准备上传…", async (signal, update) => {
            const submissionId = (requestId.current ||= crypto.randomUUID());
            const sources = [];
            for (const [index, item] of files.entries()) {
                signal.throwIfAborted();
                if ("resourceId" in item) {
                    sources.push({ resourceId: item.resourceId, name: item.name });
                    continue;
                }
                const file = item.file;
                update(`上传第 ${index + 1} 集 · 共 ${files.length} 集`);
                const url = URL.createObjectURL(file);
                try {
                    const { width, height, durationMs } = await captureVideoPoster(url, { signal, timeoutMs: 2500 });
                    const resource = await uploadResourceFile(file, "video", { signal, expectedUserId: userId, fileName: file.name, width, height, durationMs, idempotencyKey: `video-remake:${submissionId}:${index}` });
                    sources.push({ resourceId: resource.id, name: file.name.replace(/\.[^.]+$/, "") || file.name });
                } finally {
                    URL.revokeObjectURL(url);
                }
            }
            const work = await createVideoRemake({ name: name.trim() || defaultName, layout, genre, submissionId, sources, model: choice.choice, aspectRatio: ratio, segmentSeconds: seconds, budgetMicrocredits: Math.round(budget * 1_000_000) }, signal);
            signal.throwIfAborted();
            onCreated(work);
        });
    }

    return (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,1fr)]">
            <section className="min-w-0 space-y-6 rounded-2xl border border-border bg-card p-4 sm:p-6">
                <RemakeSources userId={userId} sources={files} disabled={busy} onChange={setSources} onError={operation.setError} />
                <div className="space-y-4 border-t border-border pt-5">
                    <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
                        <label className="text-sm">
                            作品名称
                            <Input
                                className="mt-1 w-full"
                                placeholder={files.length ? defaultName : "留空时使用第一个原片的文件名"}
                                value={name}
                                maxLength={60}
                                disabled={busy}
                                onChange={(event) => {
                                    change();
                                    setName(event.target.value);
                                }}
                            />
                        </label>
                        <label className="text-sm">
                            作品类型
                            <Select
                                aria-label="作品类型"
                                className="mt-1 w-full"
                                value={genre}
                                options={["短剧", "电影", "其他"].map((value) => ({ value, label: value }))}
                                disabled={busy}
                                onChange={(value) => {
                                    change();
                                    setGenre(value);
                                }}
                            />
                        </label>
                    </div>
                    <label className="block text-sm">
                        分集方式
                        <Select
                            aria-label="分集方式"
                            className="mt-1 w-full"
                            value={layout}
                            disabled={busy}
                            options={[
                                { value: "auto", label: "自动判断" },
                                { value: "whole", label: "整部一个文件", disabled: files.length > 1 },
                                { value: "single", label: "这部只有 1 集", disabled: files.length > 1 },
                                { value: "episodes", label: "每个文件一集" },
                            ]}
                            onChange={(value) => {
                                change();
                                setLayout(value);
                            }}
                        />
                    </label>
                    <p className="text-xs leading-5 text-muted-foreground">
                        {
                            {
                                auto: "多文件按列表顺序分集。单文件超过 15 分钟按整部处理，时长未知时按单集处理。",
                                whole: "全片拆镜后会停在切点确认页。可以调整每集的起始镜头，再生成分集草稿。",
                                single: "这一条原片将生成一集分镜草稿。",
                                episodes: "按上方列表顺序建集，每个文件对应一集。",
                            }[layout]
                        }
                    </p>
                </div>
            </section>
            <section className="@container min-w-0 space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6" aria-label="拆解设置">
                <h2 className="text-lg font-semibold">拆解设置</h2>
                <div className="grid grid-cols-1 gap-3 @min-[24rem]:grid-cols-3">
                    <label className="grid min-w-0 content-start gap-1 text-sm leading-5">
                        <span>成片比例</span>
                        <Select
                            aria-label="成片比例"
                            className="!w-full"
                            value={ratio}
                            disabled={busy}
                            options={["9:16", "16:9", "1:1", "3:4", "4:3"].map((value) => ({ value, label: value }))}
                            onChange={(value) => {
                                change();
                                setRatio(value);
                            }}
                        />
                    </label>
                    <label className="grid min-w-0 content-start gap-1 text-sm leading-5">
                        <span>目标段长（秒）</span>
                        <InputNumber
                            className="!w-full"
                            value={seconds}
                            min={4}
                            max={60}
                            precision={0}
                            disabled={busy}
                            onChange={(value) => {
                                change();
                                setSeconds(value);
                            }}
                        />
                    </label>
                    <label className="grid min-w-0 content-start gap-1 text-sm leading-5">
                        <span>{layout === "whole" || (layout === "auto" && files.length === 1) ? "原片预算（积分）" : "每集预算（积分）"}</span>
                        <InputNumber
                            className="!w-full"
                            value={budget}
                            min={0.000001}
                            max={1_000_000}
                            disabled={busy}
                            onChange={(value) => {
                                change();
                                setBudget(value);
                            }}
                        />
                    </label>
                </div>
                <label className="grid min-w-0 gap-1 text-sm leading-5">
                    <span>视频理解模型</span>
                    <Select
                        aria-label="视频理解模型"
                        className="!w-full"
                        value={choice ? modelKey(choice.choice) : undefined}
                        disabled={busy}
                        loading={catalog.isPending}
                        placeholder="暂无兼容模型"
                        options={options.map((option) => ({ value: modelKey(option.choice), label: [option.label, option.priceLabel].filter(Boolean).join(" · ") }))}
                        onChange={(value) => {
                            change();
                            setModel(value);
                        }}
                    />
                </label>
                {catalog.isError ? (
                    <Alert type="error" message={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>重试</Button>} />
                ) : catalog.isSuccess && !options.length ? (
                    <Alert type="info" showIcon message="开始拆解前需要启用支持视频输入的文本模型。" action={admin ? <Link to="/admin/channels">配置模型</Link> : undefined} />
                ) : null}
                {operation.progress && <p role="status">{operation.progress}</p>}
                {operation.error && <Alert type="error" showIcon message={operation.error} />}
                <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
                    <Button onClick={onClose}>{busy ? "离开" : "取消"}</Button>
                    <Button type="primary" icon={<Play className="size-4" />} disabled={!canSubmit} loading={busy} onClick={start}>
                        开始拆解
                    </Button>
                </div>
            </section>
        </div>
    );
}

export function ImportRemakeForm({ onClose, onCreated }: FormProps) {
    const operation = useRemakeOperation();
    const [manifest, setManifest] = useState<DramaAssetManifest>();
    const [name, setName] = useState("");
    const [fileName, setFileName] = useState("");
    const input = useRef<HTMLInputElement>(null);
    const requestId = useRef("");
    const busy = Boolean(operation.progress);

    function choose(file?: File) {
        if (!file) return;
        setManifest(undefined);
        setName("");
        setFileName("");
        requestId.current = "";
        void operation.run("验证资产清单…", async (signal) => {
            const opened = await openDramaAssetPackage(file);
            signal.throwIfAborted();
            if (!opened.manifest.episodes.length || opened.manifest.episodes.length > 20) throw new Error("请选择包含 1–20 集分镜的 FZ漫场短剧资产包");
            setManifest(opened.manifest);
            setName((opened.manifest.drama?.name || "导入的复刻作品").slice(0, 60));
            setFileName(file.name);
        });
    }

    function submit() {
        if (!manifest || !name.trim()) return;
        void operation.run("正在写入作品草稿…", async (signal) => {
            const work = await importVideoRemake({ name: name.trim(), submissionId: (requestId.current ||= crypto.randomUUID()), manifest }, signal);
            signal.throwIfAborted();
            onCreated(work);
        });
    }

    return (
        <section className="max-w-3xl space-y-4 rounded-2xl border border-border bg-card p-5">
            <p className="text-sm text-muted-foreground">选择 FZ漫场导出的短剧资产包 ZIP。导入剧集、分镜、台词、提示词和设定文本，生成可编辑的草稿。</p>
            <input
                ref={input}
                aria-label="短剧资产包"
                type="file"
                accept=".zip,application/zip"
                hidden
                onChange={(event) => {
                    choose(event.target.files?.[0]);
                    event.target.value = "";
                }}
            />
            <Button icon={<Upload className="size-4" />} disabled={busy} onClick={() => input.current?.click()}>
                选择 ZIP 数据包
            </Button>
            {manifest && (
                <>
                    <p className="break-all text-sm">
                        {fileName} · {manifest.episodes.length} 集
                    </p>
                    <label className="block text-sm">
                        作品名称
                        <Input
                            className="mt-1"
                            maxLength={60}
                            value={name}
                            disabled={busy}
                            onChange={(event) => {
                                requestId.current = "";
                                setName(event.target.value);
                            }}
                        />
                    </label>
                </>
            )}
            {operation.progress && <p role="status">{operation.progress}</p>}
            {operation.error && <Alert type="error" showIcon message={operation.error} />}
            <div className="flex justify-end gap-2 border-t border-border pt-4">
                <Button onClick={onClose}>返回作品</Button>
                <Button type="primary" onClick={submit} disabled={busy || !manifest || !name.trim()} loading={busy}>
                    导入作品
                </Button>
            </div>
        </section>
    );
}
