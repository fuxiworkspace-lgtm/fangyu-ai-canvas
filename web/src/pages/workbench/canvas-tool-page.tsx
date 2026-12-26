import { App, Button, Input } from "antd";
import { ArrowRight, AudioLines, Clapperboard, Layers, Upload } from "lucide-react";
import { nanoid } from "nanoid";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";

import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";
import { reconcileBatchCellConnections } from "@/lib/canvas/canvas-batch-references";
import { audioMetadata, imageMetadata, videoMetadata } from "@/lib/canvas/canvas-generation-task-sync";
import { createCanvasNode } from "@/lib/canvas/canvas-project-domain";
import { buildVideoRemakeDraft } from "@/lib/canvas/canvas-video-remake";
import { modelCompatibilityError, type ModelRequirements } from "@/lib/model-selection";
import { assertCurrentUserSession, captureUserSession } from "@/lib/user-scope";
import { selectableModelsByCapability, useEffectiveConfig } from "@/stores/use-config-store";
import { useUserStore } from "@/stores/use-user-store";
import { uploadMediaFile } from "@/services/file-storage";
import { uploadImage } from "@/services/image-storage";
import { createCanvasProjectWithRemoteSync, localSavedRemotePendingMessage } from "@/services/user-data-sync";
import { CanvasNodeType, type CanvasNodeData, type CanvasNodeMetadata, type CanvasConnection } from "@/types/canvas";

export type CanvasTool = "video-remake" | "batch-redraw" | "audio-studio";

const tools = {
    "video-remake": {
        title: "画布复刻",
        icon: Clapperboard,
        description: "上传原视频，把镜头拆解和参考视频生成放到同一张画布。",
        fileLabel: "原视频",
        accepted: "video/*,.mp4,.mov,.webm",
        modelHelp: "镜头拆解需要支持视频识别的文本模型。复刻视频需要支持图片和视频参考的生成模型。",
    },
    "batch-redraw": {
        title: "图片批量转绘",
        icon: Layers,
        description: "一张原图对应一行，统一设置重绘要求，再逐行检查结果。",
        fileLabel: "原图",
        accepted: "image/*,.jpg,.jpeg,.png,.webp",
        modelHelp: "转绘时请选择支持参考图的图像模型。",
    },
    "audio-studio": {
        title: "音频工作室",
        icon: AudioLines,
        description: "从配音文稿或已有音频开始，在画布里试听、配音与分离人声。",
        fileLabel: "已有音频",
        accepted: "audio/*,.mp3,.wav,.m4a,.aac,.flac,.ogg",
        modelHelp: "配音生成需要音频模型。已上传的音频可以直接试听，并使用画布的人声分离工具。",
    },
} as const;

const analysisPrompt = "按时间顺序拆解参考视频。记录人物及关系、主要情节、可辨识的台词和关键动作；逐镜头标明起止时间、景别、机位、运镜、字幕或声音，以及可用于重新生成的画面和动作描述。无法辨认的内容标为不明确。";
const analysisRequirements: ModelRequirements = {
    capability: "text",
    input: { textCount: 1, imageCount: 0, videoCount: 1, audioCount: 0, characterCount: 0 },
};
type MediaKind = "audio" | "video" | "image";
const mediaLabel: Record<MediaKind, string> = { audio: "音频", image: "图片", video: "视频" };
const mimeByExtension: Record<string, string> = {
    mp4: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif",
    wav: "audio/wav",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    flac: "audio/flac",
    ogg: "audio/ogg",
};

function checkedFiles(files: FileList | null, kind: MediaKind) {
    return Array.from(files || [], (file) => {
        const declared = file.type.toLowerCase();
        const extension = file.name.split(".").pop()?.toLowerCase() || "";
        const mime = !declared || declared === "application/octet-stream" || (kind === "audio" && extension === "m4a" && declared === "video/mp4") ? mimeByExtension[extension] : declared;
        if (!file.size || !mime?.startsWith(`${kind}/`)) throw new Error(`请选择有效的${mediaLabel[kind]}文件（${file.name}）`);
        return mime === declared ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified });
    });
}

function fileTitle(file: File) {
    return file.name.replace(/\.[^.]+$/, "").trim() || file.name;
}

function titleNode(node: CanvasNodeData, title: string) {
    node.title = title;
    return node;
}

function link(source: CanvasNodeData, target: CanvasNodeData): CanvasConnection {
    return { id: nanoid(), fromNodeId: source.id, toNodeId: target.id };
}

export default function CanvasToolPage({ kind }: { kind: CanvasTool }) {
    const definition = tools[kind];
    const Icon = definition.icon;
    const { message } = App.useApp();
    const navigate = useNavigate();
    const config = useEffectiveConfig();
    const user = useUserStore((state) => state.user);
    const [files, setFiles] = useState<File[]>([]);
    const [reference, setReference] = useState<File | null>(null);
    const [prompt, setPrompt] = useState("");
    const [phase, setPhase] = useState<"uploading" | "saving" | null>(null);
    const [uploadedCount, setUploadedCount] = useState(0);
    const [fileError, setFileError] = useState("");
    const running = useRef<AbortController | null>(null);
    const uploaded = useRef(new WeakMap<File, { scope: string; version: number; metadata: CanvasNodeMetadata }>());
    const working = phase !== null;
    const isBatch = kind === "batch-redraw";
    const isRemake = kind === "video-remake";
    const canCreate = !working && (files.length > 0 || (kind === "audio-studio" && !!prompt.trim())) && (!isBatch || !!prompt.trim());

    useEffect(
        () => () => {
            const controller = running.current;
            running.current = null;
            controller?.abort();
        },
        [],
    );

    const selectFiles = (input: HTMLInputElement, media: MediaKind, update: (value: File[]) => void) => {
        try {
            update(checkedFiles(input.files, media));
            setFileError("");
        } catch (error) {
            input.value = "";
            update([]);
            setFileError(error instanceof Error ? error.message : "文件类型错误");
        }
    };

    const openCanvas = async () => {
        if (!canCreate || running.current) return;
        const controller = new AbortController();
        running.current = controller;
        setPhase("uploading");
        setUploadedCount(0);
        try {
            const session = captureUserSession();
            const signal = AbortSignal.any([controller.signal, session.signal]);
            const loadMedia = async (file: File, media: MediaKind) => {
                signal.throwIfAborted();
                assertCurrentUserSession(session);
                const previous = uploaded.current.get(file);
                if (previous?.scope === session.scope && previous.version === session.version) return previous.metadata;
                const options = { signal, expectedUserId: session.scope };
                let metadata: CanvasNodeMetadata;
                if (media === "image") metadata = imageMetadata(await uploadImage(file, undefined, undefined, options));
                else {
                    const result = await uploadMediaFile(file, media, undefined, options);
                    metadata = media === "video" ? videoMetadata(result) : audioMetadata(result);
                }
                signal.throwIfAborted();
                assertCurrentUserSession(session);
                uploaded.current.set(file, { scope: session.scope, version: session.version, metadata });
                return metadata;
            };
            let nodes: CanvasNodeData[];
            let connections: CanvasConnection[] = [];
            if (isRemake) {
                const original = files[0];
                const source = titleNode(createCanvasNode(CanvasNodeType.Video, { x: 418, y: 274 }, await loadMedia(original, "video")), fileTitle(original));
                const models = selectableModelsByCapability(config, "text").filter((model) => !modelCompatibilityError(config, model, analysisRequirements));
                const model = models.includes(config.textModel) ? config.textModel : models[0];
                const analyst = titleNode(createCanvasNode(CanvasNodeType.Text, { x: 1040, y: 232 }, { model, listMode: true, prompt: analysisPrompt, composerContent: analysisPrompt }), "镜头与分镜拆解");
                const draft = buildVideoRemakeDraft(source.id, [source, analyst], [link(source, analyst)], config);
                if (reference) {
                    const metadata = await loadMedia(reference, "image");
                    const slot = draft.nodes.find((node) => node.type === CanvasNodeType.Image);
                    if (slot) Object.assign(slot, { title: fileTitle(reference), metadata });
                }
                nodes = draft.nodes;
                connections = draft.connections;
            } else if (isBatch) {
                const originals: CanvasNodeData[] = [];
                for (const [index, file] of files.entries()) {
                    originals.push(titleNode(createCanvasNode(CanvasNodeType.Image, { x: 416, y: 276 + index * 465 }, await loadMedia(file, "image")), fileTitle(file)));
                    setUploadedCount(index + 1);
                }
                const table = titleNode(
                    createCanvasNode(
                        CanvasNodeType.BatchTable,
                        { x: 1540, y: 342 },
                        {
                            batchTable: {
                                operation: "creative",
                                concurrency: 3,
                                referenceMode: "cells",
                                globalPrompt: prompt.trim(),
                                referenceColumns: [{ id: "reference-1", label: "原图" }],
                                rows: originals.map((source) => ({ id: nanoid(), enabled: true, inputNodeIds: [source.id], referenceOverrides: ["reference-1"], prompt: "" })),
                            },
                        },
                    ),
                    "批量转绘表",
                );
                nodes = [...originals, table];
                connections = reconcileBatchCellConnections(nodes, []);
            } else {
                nodes = [];
                if (files[0]) {
                    nodes.push(titleNode(createCanvasNode(CanvasNodeType.Audio, { x: 360, y: 184 }, await loadMedia(files[0], "audio")), fileTitle(files[0])));
                }
                if (prompt.trim())
                    nodes.push(
                        titleNode(
                            createCanvasNode(
                                CanvasNodeType.Audio,
                                { x: nodes.length ? 790 : 360, y: 184 },
                                {
                                    generationMode: "audio",
                                    audioMode: "tts",
                                    prompt: prompt.trim(),
                                    composerContent: prompt.trim(),
                                },
                            ),
                            "配音草稿",
                        ),
                    );
            }
            signal.throwIfAborted();
            assertCurrentUserSession(session);
            setPhase("saving");
            const name = files[0] && !isBatch ? `${definition.title} · ${fileTitle(files[0])}` : definition.title;
            const { id, syncError } = await createCanvasProjectWithRemoteSync(name, undefined, { nodes, connections });
            if (signal.aborted) return;
            if (syncError) message.warning(localSavedRemotePendingMessage("画布已保存到本机", syncError));
            navigate(`/canvas/${encodeURIComponent(id)}`);
        } catch (error) {
            if (!controller.signal.aborted) message.error(error instanceof Error ? error.message : "创建画布失败");
        } finally {
            if (running.current === controller) {
                running.current = null;
                setPhase(null);
            }
        }
    };

    return (
        <WorkspacePage>
            <div className="mx-auto w-full max-w-4xl">
                <PageHeader title={definition.title} description={definition.description} />
                <section className="mt-4 space-y-5 rounded-2xl border border-border bg-surface p-5 sm:p-7" data-canvas-tool={kind} aria-label={definition.title}>
                    <div className="flex items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-foreground/5">
                            <Icon className="size-5" aria-hidden />
                        </span>
                        <h2 className="text-base font-semibold">准备素材</h2>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label className="block rounded-xl border border-dashed border-border p-4">
                            <span className="mb-2 flex items-center gap-2 text-sm font-medium">
                                <Upload className="size-4" aria-hidden />
                                {definition.fileLabel}
                            </span>
                            <input
                                type="file"
                                className="block w-full text-sm"
                                aria-label={definition.fileLabel}
                                accept={definition.accepted}
                                multiple={isBatch}
                                disabled={working}
                                onChange={(event) => selectFiles(event.currentTarget, isRemake ? "video" : isBatch ? "image" : "audio", setFiles)}
                            />
                            {isBatch && files.length > 0 ? <span className="mt-2 block text-xs text-foreground/60">已选 {files.length} 张</span> : null}
                        </label>
                        {isRemake ? (
                            <label className="block rounded-xl border border-dashed border-border p-4">
                                <span className="mb-2 block text-sm font-medium">角色或风格参考图（选填）</span>
                                <input
                                    type="file"
                                    className="block w-full text-sm"
                                    aria-label="角色或风格参考图"
                                    accept="image/*,.jpg,.jpeg,.png,.webp"
                                    disabled={working}
                                    onChange={(event) => selectFiles(event.currentTarget, "image", (values) => setReference(values[0] ?? null))}
                                />
                            </label>
                        ) : null}
                    </div>
                    {fileError ? (
                        <p role="alert" className="text-sm text-destructive">
                            {fileError}
                        </p>
                    ) : null}
                    {!isRemake ? (
                        <label className="block text-sm">
                            <span className="mb-2 block font-medium">{isBatch ? "统一转绘要求" : "配音文稿"}</span>
                            <Input.TextArea
                                disabled={working}
                                rows={4}
                                maxLength={12000}
                                value={prompt}
                                onChange={(event) => setPrompt(event.target.value)}
                                placeholder={isBatch ? "例如：改为水墨漫剧风格，保留原图人物、构图和动作" : "输入要朗读的台词或旁白，也可以只上传已有音频"}
                            />
                        </label>
                    ) : null}
                    <p className="text-sm leading-relaxed text-foreground/65">
                        {definition.modelHelp}{" "}
                        <Link to={user?.role === "admin" ? "/admin/channels" : "/settings?section=models"} className="underline underline-offset-4">
                            模型设置
                        </Link>
                    </p>
                    <div className="flex flex-wrap gap-3">
                        <Button type="primary" loading={working} disabled={!canCreate} icon={<ArrowRight className="size-4" />} onClick={() => void openCanvas()}>
                            创建并打开画布
                        </Button>
                        {phase === "uploading" ? <Button onClick={() => running.current?.abort()}>取消上传</Button> : null}
                    </div>
                    {working && isBatch ? (
                        <p role="status" className="text-sm text-foreground/65">
                            已读取 {uploadedCount} / {files.length} 张原图
                        </p>
                    ) : null}
                </section>
            </div>
        </WorkspacePage>
    );
}
