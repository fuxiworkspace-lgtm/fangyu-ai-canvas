import { RedrawIcon, ShotTemplateIcon } from "@/components/icons/workbench-actions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Alert, Button, Pagination, Tag } from "antd";
import { ArrowRight, ArrowUpRight, Clapperboard, Paintbrush, Upload } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";

import { PageHeader, WorkspacePage } from "@/components/layout/workspace-page";

import { listVideoRemakes, type RemakeWork } from "@/services/api/video-remake";
import { useUserStore } from "@/stores/use-user-store";

import { ImportRemakeForm, NewRemakeForm } from "./video-remake-forms";
import { RemakeWorkPage, remakeLabels } from "./video-remake-work";
const statusColors = { analyzing: "processing", review_cuts: "warning", ready: "success", failed: "error" };
const entrances = [
    {
        title: "新建复刻作品",
        description: "把原片拆成人物、台词与分镜，校对后继续制作。",
        action: "开始拆镜",
        href: "/video-remake?view=new",
        cover: "/studio-covers/novel-to-film.webp",
        icon: ShotTemplateIcon,
    },
    {
        title: "光影重绘",
        description: "从原片开始，可添加角色或风格参考图，在画布里重绘镜头。",
        action: "进入重绘画布",
        href: "/video-remake/canvas",
        cover: "/short-drama-styles/ink-narrative.jpg",
        icon: RedrawIcon,
    },
];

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
                                            光影重绘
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
            <div className="@container mx-auto max-w-[90rem] space-y-5">
                <PageHeader title="视频复刻" description="从原片拆出分镜，或用新的角色与画风重新演绎。" />
                <div className="grid gap-4 @4xl:grid-cols-3">
                    <nav aria-label="视频复刻创作入口" className="grid min-w-0 gap-4 @xl:grid-cols-2 @4xl:col-span-2">
                        {entrances.map(({ title, description, action: label, href, cover, icon: Icon }) => (
                            <Link
                                key={href}
                                to={href}
                                aria-label={`${title} · ${label}`}
                                className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            >
                                <img src={cover} alt="" className="aspect-[16/9] w-full object-cover" />
                                <div className="flex flex-1 flex-col items-start gap-3 bg-linear-to-br from-surface to-surface-secondary p-5 sm:p-6">
                                    <h2 className="flex items-center gap-2 text-xl font-semibold">
                                        <Icon aria-hidden className="size-5 text-primary" />
                                        {title}
                                    </h2>
                                    <p className="text-sm leading-6 text-muted-foreground">{description}</p>
                                    <span className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-semibold text-primary">
                                        {label}
                                        <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" />
                                    </span>
                                </div>
                            </Link>
                        ))}
                    </nav>
                    <aside aria-label="我的复刻作品" className="flex min-w-0 flex-col gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5 @4xl:overflow-y-auto @4xl:[contain:size]">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-lg font-semibold">我的复刻作品</h2>
                            {list.data && <span className="text-xs text-muted-foreground">{list.data.total} 部</span>}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            <Button size="small" icon={<Upload className="size-3.5" />} onClick={() => setParams({ view: "import" })}>
                                导入数据包
                            </Button>
                            <Button size="small" icon={<Paintbrush className="size-3.5" />} disabled={!list.data?.total} onClick={() => setParams({ view: "redraw" })}>
                                按剧情段重绘
                            </Button>
                        </div>
                        {list.isError && <Alert type="error" showIcon message={list.error.message} action={<Button onClick={() => void list.refetch()}>重新读取</Button>} />}
                        {list.isPending && (
                            <p role="status" className="py-8 text-center text-sm text-muted-foreground">
                                正在读取作品…
                            </p>
                        )}
                        {list.isSuccess && !works.length && (
                            <section className="flex min-h-48 flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border p-8 text-center">
                                <Clapperboard className="size-7 text-muted-foreground" />
                                <p className="text-sm text-muted-foreground">新建或导入的复刻作品会显示在这里。</p>
                            </section>
                        )}
                        {works.length > 0 && (
                            <ul className="grid min-h-0 content-start gap-3 @4xl:flex-1 @4xl:overflow-y-auto">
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
                        {(list.data?.total || 0) > 24 && <Pagination size="small" simple current={page} pageSize={24} total={list.data?.total} showSizeChanger={false} onChange={setPage} />}
                    </aside>
                </div>
            </div>
        </WorkspacePage>
    );
}
