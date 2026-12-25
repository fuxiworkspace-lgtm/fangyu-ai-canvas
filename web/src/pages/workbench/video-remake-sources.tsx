import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Input, Pagination } from "antd";
import { ArrowDown, ArrowUp, Check, FileVideo, FolderOpen, UploadCloud, X } from "lucide-react";
import { useRef, useState } from "react";

import { resourceIdFromStorageKey } from "@/services/api/resources";
import { loadAssetLibraryPage } from "@/services/user-data-sync";

export type RemakeInput = { key: string; name: string } & ({ file: File } | { resourceId: string });
const mimeByExtension: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm", m4v: "video/mp4", mkv: "video/x-matroska" };
const tile = "flex min-h-28 flex-col items-center justify-center gap-2 rounded-xl border border-border bg-background px-3 py-4 text-sm transition hover:border-primary focus-visible:outline-primary disabled:opacity-50";

export function RemakeSources({ userId, sources, disabled, onChange, onError }: { userId: string; sources: RemakeInput[]; disabled: boolean; onChange: (value: RemakeInput[]) => void; onError: (message: string) => void }) {
    const input = useRef<HTMLInputElement>(null);
    const [library, setLibrary] = useState(false);
    const [dragging, setDragging] = useState(false);
    const [page, setPage] = useState(1);
    const [keyword, setKeyword] = useState("");
    const catalog = useQuery({
        queryKey: ["video-remake", userId, "library", page, keyword],
        queryFn: ({ signal }) => loadAssetLibraryPage({ kind: "video", status: "active", query: keyword, page, pageSize: 8, signal }),
        enabled: library,
    });

    function append(items: RemakeInput[], errors: string[] = []) {
        const keys = new Set(sources.map((source) => source.key));
        const next = [...sources];
        for (const item of items) {
            if (keys.has(item.key)) continue;
            keys.add(item.key);
            next.push(item);
        }
        if (next.length > 20) errors.push("每部作品最多添加 20 个原片");
        onChange(next.slice(0, 20));
        onError(errors.join("。"));
    }

    function addFiles(files: FileList | null) {
        if (disabled) return;
        const items: RemakeInput[] = [],
            errors: string[] = [];
        for (const file of Array.from(files ?? [])) {
            const mime = file.type.startsWith("video/") ? file.type : mimeByExtension[file.name.split(".").pop()?.toLowerCase() || ""];
            if (!mime || !file.size) {
                errors.push(`无法读取视频「${file.name}」`);
                continue;
            }
            items.push({ key: `file:${file.name}:${file.lastModified}:${file.size}`, name: file.name, file: file.type === mime ? file : new File([file], file.name, { type: mime, lastModified: file.lastModified }) });
        }
        append(items, errors);
    }

    function move(index: number, offset: number) {
        const next = [...sources];
        [next[index], next[index + offset]] = [next[index + offset], next[index]];
        onChange(next);
    }

    return (
        <section className="space-y-4" aria-label="选择原片">
            <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">原片素材</h2>
                <span className="text-xs text-muted-foreground">{sources.length} / 20</span>
            </div>
            <input
                hidden
                ref={input}
                type="file"
                aria-label="原片视频"
                multiple
                accept="video/*,.mp4,.mov,.m4v,.mkv,.webm"
                onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = "";
                }}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                    type="button"
                    className={tile + " border-dashed " + (dragging ? "border-primary bg-primary/10" : "bg-primary/5")}
                    disabled={disabled}
                    onClick={() => input.current?.click()}
                    onDragOver={(event) => {
                        event.preventDefault();
                        if (!disabled) setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                        event.preventDefault();
                        setDragging(false);
                        addFiles(event.dataTransfer.files);
                    }}
                >
                    <UploadCloud className="size-6 text-primary" />
                    <strong>上传视频</strong>
                    <span className="text-xs text-muted-foreground">点击选择或拖入原片，可多选</span>
                </button>
                <button type="button" className={tile} disabled={disabled} aria-expanded={library} onClick={() => setLibrary(!library)}>
                    <FolderOpen className="size-6 text-primary" />
                    <strong>从素材库选择</strong>
                    <span className="text-xs text-muted-foreground">使用已保存的视频</span>
                </button>
            </div>
            <p className="text-xs text-muted-foreground">可选 MP4、MOV、M4V、MKV、WebM。模型可读取的格式以所选渠道为准。</p>
            {library && (
                <section aria-label="视频素材库" className="space-y-2 rounded-xl border border-border bg-background p-3">
                    <Input
                        aria-label="搜索视频素材"
                        placeholder="搜索视频素材"
                        allowClear
                        value={keyword}
                        onChange={(event) => {
                            setKeyword(event.target.value);
                            setPage(1);
                        }}
                    />
                    {catalog.isPending && (
                        <p role="status" className="py-2 text-sm">
                            正在读取视频素材…
                        </p>
                    )}
                    {catalog.isError && <Alert type="error" message={catalog.error.message} action={<Button onClick={() => void catalog.refetch()}>重试</Button>} />}
                    {catalog.isSuccess && !catalog.data.assets.length && <p className="py-3 text-sm text-muted-foreground">{keyword ? "没有匹配的视频" : "素材库中暂无视频，可以直接上传原片。"}</p>}
                    <ul className="divide-y divide-border">
                        {catalog.data?.assets.map((asset) => {
                            if (asset.kind !== "video") return null;
                            const id = resourceIdFromStorageKey(asset.data.storageKey);
                            const picked = sources.some((source) => "resourceId" in source && source.resourceId === id);
                            return (
                                <li key={asset.id}>
                                    <button
                                        type="button"
                                        className="flex w-full items-center gap-2 py-2 text-left text-sm disabled:text-muted-foreground"
                                        disabled={disabled || picked || !id || sources.length >= 20}
                                        onClick={() => id && append([{ key: "asset:" + id, name: asset.title, resourceId: id }])}
                                    >
                                        <FileVideo className="size-4 shrink-0" />
                                        <span className="flex-1 break-all">{asset.title}</span>
                                        {picked ? <Check aria-label="已添加" className="size-4" /> : id ? "添加" : "待同步"}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    {(catalog.data?.total ?? 0) > 8 && <Pagination size="small" current={page} pageSize={8} total={catalog.data?.total} onChange={setPage} showSizeChanger={false} />}
                </section>
            )}
            {sources.length > 0 && (
                <ol aria-label="原片顺序" className="divide-y divide-border rounded-xl border border-border px-3">
                    {sources.map((source, index) => (
                        <li key={source.key} className="flex items-center gap-2 py-2 text-sm">
                            <span className="tabular-nums text-muted-foreground">{index + 1}.</span>
                            <span className="min-w-0 flex-1 break-all">{source.name}</span>
                            <Button size="small" type="text" aria-label={`上移第 ${index + 1} 集`} icon={<ArrowUp className="size-4" />} disabled={disabled || index === 0} onClick={() => move(index, -1)} />
                            <Button size="small" type="text" aria-label={`下移第 ${index + 1} 集`} icon={<ArrowDown className="size-4" />} disabled={disabled || index === sources.length - 1} onClick={() => move(index, 1)} />
                            <Button size="small" type="text" aria-label={`移除第 ${index + 1} 集`} icon={<X className="size-4" />} disabled={disabled} onClick={() => onChange(sources.filter((item) => item.key !== source.key))} />
                        </li>
                    ))}
                </ol>
            )}
        </section>
    );
}
