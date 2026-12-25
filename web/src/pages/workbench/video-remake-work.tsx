import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Select, Tag } from "antd";
import { useState } from "react";
import { Link } from "react-router";

import { PageHeader } from "@/components/layout/workspace-page";
import { generateDramaSegments, getDramaEpisode, type DramaEpisodeRow } from "@/services/api/drama";
import { resourceFileUrl } from "@/services/api/resources";
import { confirmVideoRemakeCuts, getVideoRemake, retryVideoRemake, type RemakeShot } from "@/services/api/video-remake";

import { useRemakeOperation } from "./video-remake-forms";

export const remakeLabels = { analyzing: "原片拆解中", review_cuts: "待确认切点", ready: "分镜已建档", failed: "需要处理" };
const clipStates = { queued: "排队", running: "拆解中", completed: "已拆解", failed: "失败" };

export function RemakeWorkPage({ userId, workId, redraw }: { userId: string; workId: string; redraw: boolean }) {
    const client = useQueryClient();
    const key = ["video-remake", userId, "work", workId];
    const result = useQuery({ queryKey: key, queryFn: ({ signal }) => getVideoRemake(workId, signal), refetchInterval: 3500 });
    const retry = useRemakeOperation();
    const detail = result.data;
    const work = detail?.work;
    const drama = detail?.drama;
    const projectId = work?.projectId || "";
    const isDraft = drama?.production.status === "draft";
    const doneSources = detail?.sources.filter((source) => source.status === "completed").length || 0;

    function retryFailed() {
        void retry.run("重新排队…", async (signal) => {
            const updated = await retryVideoRemake(workId, signal);
            client.setQueryData(key, updated);
            void client.invalidateQueries({ queryKey: ["video-remake", userId, "works"] });
        });
    }

    return (
        <>
            <PageHeader title={work?.name || "复刻作品"} meta={detail?.genre && <Tag>{detail.genre}</Tag>} />
            <div className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-6">
                {result.isPending && <p role="status">正在读取作品…</p>}
                {result.isError && <Alert type="error" message={result.error.message} action={<Button onClick={() => void result.refetch()}>重试</Button>} />}
                {work && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="text-sm">
                            <Tag color={work.status === "ready" ? "success" : work.status === "failed" ? "error" : "processing"}>{remakeLabels[work.status]}</Tag>{" "}
                            {work.origin === "video" ? `已拆解 ${doneSources}/${detail?.sources.length} 个原片 · ${detail?.layout === "whole" && !projectId ? "整部待分集" : `${work.episodeCount} 集`}` : `已导入 ${work.episodeCount} 集`}
                        </div>
                        {work.status === "failed" && (
                            <Button loading={!!retry.progress} onClick={retryFailed}>
                                重试失败的拆解
                            </Button>
                        )}
                    </div>
                )}
                {work?.status === "review_cuts" && detail?.sources[0]?.storyboard && (
                    <RemakeCutReview
                        shots={detail.sources[0].storyboard.shots}
                        suggested={detail.sources[0].storyboard.episodeStarts || []}
                        onConfirm={async (starts, signal) => {
                            const updated = await confirmVideoRemakeCuts(workId, starts, signal);
                            signal.throwIfAborted();
                            client.setQueryData(key, updated);
                            void client.invalidateQueries({ queryKey: ["video-remake", userId, "works"] });
                        }}
                    />
                )}
                {work?.error && <Alert type="warning" showIcon message={work.error} />}
                {retry.error && <Alert type="error" showIcon message={retry.error} />}
                {projectId && isDraft && <Alert type="info" showIcon message="分镜草稿已保存。校对分镜、选择制作模型并开工后，即可生成或重绘剧情段。" action={<Link to={`/projects/new?draft=${encodeURIComponent(projectId)}`}>校对并设置制作</Link>} />}
                {projectId && !isDraft && drama && (
                    <>
                        <div className="flex flex-wrap gap-4 text-sm">
                            <Link className="text-primary" to={`/projects/${encodeURIComponent(projectId)}`}>
                                打开短剧工作台
                            </Link>
                            <Link className="text-primary" to={`/projects/${encodeURIComponent(projectId)}?view=cast`}>
                                查看角色与场景
                            </Link>
                        </div>
                        <RemakeRedraw key={projectId} userId={userId} projectId={projectId} episodes={drama.episodes} initialOpen={redraw} />
                    </>
                )}
                {detail?.sources.length ? (
                    <section className="divide-y divide-border" aria-label="原片与分镜">
                        {detail.sources.map((source, index) => (
                            <details key={source.id} className="py-3">
                                <summary className="cursor-pointer break-all text-sm font-medium">
                                    {detail.layout === "whole" ? "整部原片" : `第 ${index + 1} 集`} · {source.title} · {clipStates[source.status]}
                                    {source.storyboard && ` · ${source.storyboard.shots.length} 镜`}
                                </summary>
                                <div className="mt-2 space-y-2 text-sm">
                                    <a className="text-primary" href={resourceFileUrl(source.sourceId)} target="_blank" rel="noreferrer">
                                        查看原片
                                    </a>
                                    {source.error && <p className="text-destructive">{source.error}</p>}
                                    {source.storyboard?.relationships?.length ? (
                                        <div>
                                            <h3 className="font-medium">人物关系</h3>
                                            <ul className="list-disc pl-5">
                                                {source.storyboard.relationships.map((line, i) => (
                                                    <li key={i} className="break-words">
                                                        {line}
                                                    </li>
                                                ))}
                                            </ul>
                                        </div>
                                    ) : null}
                                    {source.storyboard?.shots.length ? (
                                        <ol className="divide-y divide-border rounded-lg border border-border px-3">
                                            {source.storyboard.shots.map((shot, i) => (
                                                <li key={i} className="space-y-1 break-words py-2">
                                                    <p className="font-medium">
                                                        镜头 {i + 1} · {[`${shot.durationSeconds} 秒`, shot.scene, shot.shotSize, shot.camera].filter(Boolean).join(" · ")}
                                                    </p>
                                                    {shot.characters?.length ? <p className="text-muted-foreground">{shot.characters.join("、")}</p> : null}
                                                    {shot.action && <p>{shot.action}</p>}
                                                    {shot.dialogue && (
                                                        <p>
                                                            {shot.speaker ? `${shot.speaker}：` : ""}
                                                            {shot.dialogue}
                                                        </p>
                                                    )}
                                                </li>
                                            ))}
                                        </ol>
                                    ) : null}
                                </div>
                            </details>
                        ))}
                    </section>
                ) : null}
            </div>
        </>
    );
}

function RemakeCutReview({ shots, suggested, onConfirm }: { shots: RemakeShot[]; suggested: number[]; onConfirm: (starts: number[], signal: AbortSignal) => Promise<void> }) {
    const [starts, setStarts] = useState<number[]>(suggested);
    const operation = useRemakeOperation();
    return (
        <section className="space-y-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
            <h2 className="font-semibold">确认分集切点</h2>
            <p className="text-sm text-muted-foreground">勾选每集的起始镜头。第一个镜头始终为第一集开头，最多分为 20 集。</p>
            <ol className="max-h-80 space-y-2 overflow-auto">
                {shots.map((shot, i) => (
                    <li key={i}>
                        <Checkbox
                            checked={!i || starts.includes(i + 1)}
                            disabled={!i || !!operation.progress || (starts.length >= 19 && !starts.includes(i + 1))}
                            onChange={(e) => setStarts(e.target.checked ? [...starts, i + 1].sort((a, b) => a - b) : starts.filter((n) => n !== i + 1))}
                        >
                            镜头 {i + 1} · {[shot.scene, shot.action].filter(Boolean).join(" · ")}
                        </Checkbox>
                    </li>
                ))}
            </ol>
            <div className="flex flex-wrap items-center gap-3">
                <Button type="primary" loading={!!operation.progress} onClick={() => void operation.run("正在分集建档…", (signal) => onConfirm(starts, signal))}>
                    确认并建档（{starts.length + 1} 集）
                </Button>
                <Button disabled={!!operation.progress} onClick={() => setStarts(suggested)}>
                    恢复建议切点
                </Button>
            </div>
            {operation.error && <Alert type="error" showIcon message={operation.error} />}
        </section>
    );
}

function RemakeRedraw({ userId, projectId, episodes, initialOpen }: { userId: string; projectId: string; episodes: DramaEpisodeRow[]; initialOpen: boolean }) {
    const client = useQueryClient();
    const operation = useRemakeOperation();
    const [open, setOpen] = useState(initialOpen);
    const [episode, setEpisode] = useState(episodes[0]?.id || "");
    const [selection, setSelection] = useState<number[]>([]);
    const [feedback, setFeedback] = useState("");
    const queryKey = ["video-remake", userId, "episode", projectId, episode];
    const detail = useQuery({ queryKey, queryFn: ({ signal }) => getDramaEpisode(projectId, episode, signal), enabled: open && !!episode, refetchInterval: 3500 });
    const segments = detail.data?.segments || [];
    const busy = !!operation.progress;
    const eligible = (segment: (typeof segments)[number]) =>
        !!segment.videoPrompt.trim() && (segment.promptStatus === "ready" || (segment.custom && segment.promptStatus === "stale")) && !["queued", "running"].includes(segment.videoStatus) && !detail.data?.episode.rewriteReviewRequired;
    const indexes = selection.filter((index) => segments.some((segment) => segment.index === index && eligible(segment)));

    function generate() {
        if (!indexes.length) return;
        void operation.run("正在提交重绘…", async (signal) => {
            const result = await generateDramaSegments(projectId, episode, { segments: indexes, onlySelected: true }, signal);
            signal.throwIfAborted();
            setFeedback(`已提交 ${result.queued} 个剧情段，后台会逐段更新状态`);
            setSelection([]);
            await client.invalidateQueries({ queryKey });
        });
    }

    if (!open) return <Button onClick={() => setOpen(true)}>重绘选段</Button>;
    return (
        <section aria-label="按段重绘" className="space-y-3 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">按段重绘</h3>
                <Select
                    aria-label="选择剧集"
                    className="min-w-40"
                    value={episode || undefined}
                    disabled={busy}
                    options={episodes.map((item) => ({ value: item.id, label: `第 ${item.number} 集 · ${item.title}` }))}
                    onChange={(id) => {
                        setEpisode(id);
                        setSelection([]);
                        setFeedback("");
                        operation.setError("");
                    }}
                />
            </div>
            {detail.isError && <Alert type="error" showIcon message={detail.error.message} />}
            {detail.isPending && episode && (
                <p role="status" className="text-sm">
                    正在读取剧情段…
                </p>
            )}
            {detail.isSuccess && !segments.length && <p className="text-sm text-muted-foreground">当前没有剧情段，请先在短剧工作台完成分镜准备。</p>}
            <ul className="max-h-60 divide-y divide-border overflow-auto">
                {segments.map((segment) => (
                    <li key={segment.id} className="space-y-1 py-2 text-sm">
                        <Checkbox disabled={busy || !eligible(segment)} checked={indexes.includes(segment.index)} onChange={(event) => setSelection(event.target.checked ? [...selection, segment.index] : selection.filter((id) => id !== segment.index))}>
                            第 {segment.index + 1} 段 · {segment.title} · {Math.round(segment.durationMs / 1000)} 秒
                        </Checkbox>
                        <div className="flex flex-wrap gap-3 pl-6 text-xs text-muted-foreground">
                            <span>
                                {segment.videoWait ||
                                    segment.videoError ||
                                    ({ queued: "已排队", running: "正在生成", ready: "视频已生成", stale: "已有旧版本" }[segment.videoStatus as "queued" | "running" | "ready" | "stale"] ?? (eligible(segment) ? "可提交" : "待校对提示词"))}
                            </span>
                            {segment.videoResourceId && (
                                <a className="text-primary" href={resourceFileUrl(segment.videoResourceId)} target="_blank" rel="noreferrer">
                                    查看现有视频
                                </a>
                            )}
                        </div>
                    </li>
                ))}
            </ul>
            {segments.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                    <Button type="primary" loading={busy} disabled={!indexes.length} onClick={generate}>
                        提交重绘
                    </Button>
                    <span className="text-xs text-muted-foreground">所选剧情段按当前视频模型计费</span>
                </div>
            )}
            {feedback && (
                <p role="status" className="text-sm text-primary">
                    {feedback}
                </p>
            )}
            {operation.error && <Alert type="error" showIcon message={operation.error} />}
        </section>
    );
}
