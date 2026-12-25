import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Pagination, Tag } from "antd";
import { ArrowUpRight, Clapperboard, Paintbrush, Plus, Upload } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";

import { listVideoRemakes, type RemakeWork } from "@/services/api/video-remake";
import { useUserStore } from "@/stores/use-user-store";

import { ImportRemakeForm, NewRemakeForm } from "./video-remake-forms";
import { RemakeWorkPage, remakeLabels } from "./video-remake-work";
const statusColors = { analyzing: "processing", review_cuts: "warning", ready: "success", failed: "error" };

export default function VideoRemakePage() {
    const user = useUserStore((state) => state.user);
    return <VideoRemakeWorkspace key={user?.id} userId={user?.id || ""} admin={user?.role === "admin"} />;
}

function VideoRemakeWorkspace({ userId, admin }: { userId: string; admin: boolean }) {
    const client = useQueryClient();
    const [params, setParams] = useSearchParams();
    const workId = params.get("work") || "";
    const redraw = params.get("mode") === "redraw";
    const action = params.get("view");
    const [page, setPage] = useState(1);
    const list = useQuery({ queryKey: ["video-remake", userId, "works", page], queryFn: ({ signal }) => listVideoRemakes(page, signal), enabled: !workId && (!action || action === "redraw"), refetchInterval: 3500 });
    const works = list.data?.works ?? [];
    const ready = works.filter((work) => work.status === "ready" && work.projectId);

    function showWork(id: string, forRedraw = false) {
        const next = new URLSearchParams(params);
        if (id) next.set("work", id);
        else next.delete("work");
        if (forRedraw) next.set("mode", "redraw");
        else next.delete("mode");
        next.delete("view");
        setParams(next, { replace: !!action && action !== "redraw" });
    }

    function created(work: RemakeWork) {
        setPage(1);
        void client.invalidateQueries({ queryKey: ["video-remake", userId, "works"] });
        showWork(work.id);
    }

    const listLink = () => setParams({});
    if (workId || action === "new" || action === "import" || action === "redraw") {
        const title = workId ? "作品详情" : action === "new" ? "新建复刻作品" : action === "import" ? "导入数据包" : "选择要重绘的作品";
        return (
            <WorkspacePage>
                <div className="mx-auto max-w-7xl space-y-5">
                    <nav aria-label="复刻页面导航" className="flex items-center gap-2 text-xs text-muted-foreground">
                        <Link className="hover:text-primary" to="/video-remake">
                            视频复刻
                        </Link>
                        <span aria-hidden="true">/</span>
                        <span aria-current="page">{title}</span>
                    </nav>
                    {workId ? (
                        <RemakeWorkPage key={workId + redraw} userId={userId} workId={workId} redraw={redraw} />
                    ) : (
                        <>
                            <PageHeader
                                title={title}
                                description={action === "new" ? "选好原片和理解模型，开始拆解人物关系、台词与分镜。" : undefined}
                                actions={
                                    action === "new" ? (
                                        <Link className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm hover:border-primary" to="/video-remake/canvas">
                                            <Paintbrush className="size-4" />
                                            用原片和效果参考新建重绘
                                        </Link>
                                    ) : undefined
                                }
                            />
                            {action === "new" && <NewRemakeForm userId={userId} admin={admin} onClose={listLink} onCreated={created} />}
                            {action === "import" && <ImportRemakeForm onClose={listLink} onCreated={created} />}
                            {action === "redraw" && (
                                <section className="space-y-3 rounded-xl border border-border bg-card p-4">
                                    {list.isPending && <p role="status">正在读取作品…</p>}
                                    {list.isError && <Alert type="error" message={list.error.message} action={<Button onClick={() => void list.refetch()}>重试</Button>} />}
                                    {list.isSuccess && !ready.length && <p className="text-sm text-muted-foreground">这一页暂无可重绘作品。</p>}
                                    <ul className="divide-y divide-border">
                                        {ready.map((work) => (
                                            <li key={work.id} className="flex items-center justify-between gap-3 py-3">
                                                <span className="break-all">{work.name}</span>
                                                <Button onClick={() => showWork(work.id, true)}>选择</Button>
                                            </li>
                                        ))}
                                    </ul>
                                    {(list.data?.total || 0) > 24 && <Pagination current={page} pageSize={24} total={list.data?.total} showSizeChanger={false} onChange={setPage} />}
                                </section>
                            )}
                        </>
                    )}
                </div>
            </WorkspacePage>
        );
    }
    return (
        <WorkspacePage>
            <div className="mx-auto max-w-7xl space-y-5">
                <PageHeader
                    title="视频复刻"
                    meta={list.data && <span className="text-sm text-muted-foreground">{list.data.total} 部</span>}
                    description="上传原片，拆解人物关系、台词和分镜。校对后可按剧情段重绘，也可将分镜交给短剧工作台。"
                    actions={
                        <>
                            <Button icon={<Paintbrush className="size-4" />} disabled={!list.data?.total} onClick={() => setParams({ view: "redraw" })}>
                                重绘
                            </Button>
                            <Button icon={<Upload className="size-4" />} onClick={() => setParams({ view: "import" })}>
                                导入数据包
                            </Button>
                            <Button type="primary" icon={<Plus className="size-4" />} onClick={() => setParams({ view: "new" })}>
                                新建作品
                            </Button>
                        </>
                    }
                />
                <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
                    <h2 className="text-sm font-semibold">我的复刻作品</h2>
                    <Link to="/video-remake/canvas" className="inline-flex items-center gap-1 text-sm text-primary">
                        用画布复刻 <ArrowUpRight className="size-4" />
                    </Link>
                </div>
                {list.isError && <Alert type="error" showIcon message={list.error.message} action={<Button onClick={() => void list.refetch()}>重新读取</Button>} />}
                {list.isPending && (
                    <p role="status" className="py-8 text-center text-sm text-muted-foreground">
                        正在读取作品…
                    </p>
                )}
                {list.isSuccess && !works.length && (
                    <section className="flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center">
                        <Clapperboard className="size-7 text-muted-foreground" />
                        <p className="text-sm text-muted-foreground">暂无复刻作品。可以上传视频或导入短剧资产包。</p>
                    </section>
                )}
                {works.length > 0 && (
                    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {works.map((work) => (
                            <li key={work.id}>
                                <button
                                    type="button"
                                    className="group flex h-full w-full flex-col items-start gap-3 rounded-xl border border-border bg-card p-4 text-left hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary"
                                    onClick={() => showWork(work.id)}
                                >
                                    <span className="flex w-full items-start justify-between gap-2">
                                        <strong className="min-w-0 break-all text-base">{work.name}</strong>
                                        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
                                    </span>
                                    <span className="text-sm text-muted-foreground">
                                        {work.episodeCount} 集 · {work.origin === "video" ? "原片拆解" : "数据包导入"}
                                        {work.modelLabel && ` · ${work.modelLabel}`}
                                    </span>
                                    <span className="flex w-full flex-wrap items-center justify-between gap-2">
                                        <Tag color={statusColors[work.status]}>{remakeLabels[work.status]}</Tag>
                                        <time dateTime={work.updatedAt} className="text-xs text-muted-foreground">
                                            {new Date(work.updatedAt).toLocaleString("zh-CN", { hour12: false })}
                                        </time>
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {(list.data?.total || 0) > 24 && <Pagination current={page} pageSize={24} total={list.data?.total} showSizeChanger={false} onChange={setPage} />}
            </div>
        </WorkspacePage>
    );
}
