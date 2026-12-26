import { OfficialLibraryIcon } from "@/components/icons/workbench-actions";
import { App } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { FolderOpen } from "lucide-react";
import "./asset-library-sources.css";
import { OfficialAssetCard } from "@/components/assets/official-asset-card";
import { CollectionToolbar } from "@/components/layout/collection-toolbar";
import { CollectionGrid, PaginationBar, WorkspacePage } from "@/components/layout/workspace-page";
import { WorkspaceErrorState, WorkspaceLoadingState, WorkspaceNoResultsState, WorkspaceState } from "@/components/layout/workspace-state";
import { ListSearchInput } from "@/components/ui/base/list-search-input";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { accountFileStorageUsageQueryKey } from "@/lib/account-storage-usage";
import { fetchOfficialAssets, importOfficialAssetToLibrary, officialAssetTopics, type OfficialAssetMediaType, type OfficialAssetTopic } from "@/services/api/official-assets";

export function AssetLibrarySources({ userId, official }: { userId: string; official: boolean }) {
    const { t } = useTranslation();
    const [params] = useSearchParams();
    const count = useQuery({
        queryKey: ["official-library-count", userId],
        queryFn: ({ signal }) => fetchOfficialAssets({ page: 1, pageSize: 1 }, signal),
        select: (page) => page.total,
        staleTime: 60_000,
        retry: false,
    });
    const personalParams = new URLSearchParams(params);
    personalParams.delete("source");
    const officialParams = new URLSearchParams(params);
    officialParams.set("source", "official");
    return (
        <nav aria-label={t("library.assets.official.source")} className="asset-library-sources">
            <Link to={{ search: personalParams.toString() }} aria-current={!official ? "page" : undefined}>
                <FolderOpen aria-hidden="true" size={18} />
                <span>{t("library.assets.official.personal")}</span>
            </Link>
            <Link to={{ search: officialParams.toString() }} aria-current={official ? "page" : undefined}>
                <OfficialLibraryIcon size={18} />
                <span>{t("library.assets.official.title")}</span>
                {count.data !== undefined && !count.isError ? <span className="asset-library-source-count">{count.data}</span> : null}
            </Link>
        </nav>
    );
}

const mediaTypes = ["image", "video", "audio", "entity"] as const;

function FilterRow<T extends string>({ label, options, value, onChange }: { label: string; options: { value: T; label: string; count?: number }[]; value: T; onChange: (value: T) => void }) {
    return (
        <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
            <span className="mr-2 text-xs text-foreground/65">{label}</span>
            {options.map((option) => (
                <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)} className={`assets-filter-item !w-auto ${option.value === value ? "is-active" : ""}`}>
                    {option.label}
                    {option.count !== undefined ? <span className="assets-filter-count">{option.count}</span> : null}
                </button>
            ))}
        </div>
    );
}

export function OfficialAssetsPage({ userId, sources }: { userId: string; sources: ReactNode }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const client = useQueryClient();
    const [keyword, setKeyword] = useState("");
    const q = useDebouncedValue(keyword.trim(), 250);
    const [mediaType, setMediaType] = useState<OfficialAssetMediaType | "all">("all");
    const [topic, setTopic] = useState<OfficialAssetTopic | "all">("all");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(24);
    const catalog = useQuery({
        queryKey: ["official-library", userId, mediaType, topic, q, page, pageSize],
        queryFn: ({ signal }) => fetchOfficialAssets({ mediaType, topic, q, page, pageSize }, signal),
        retry: false,
    });
    const add = useMutation({
        mutationFn: importOfficialAssetToLibrary,
        onSuccess: async () => {
            message.success(t("library.assets.official.added"));
            void client.invalidateQueries({ queryKey: accountFileStorageUsageQueryKey });
            await Promise.all(["official-library", "asset-library", "asset-picker", "official-assets-picker"].map((key) => client.invalidateQueries({ queryKey: [key, userId] })));
        },
        onError: (error) => message.error(error.message),
    });
    const counts = catalog.data?.topicCounts;
    const filtered = Boolean(keyword || mediaType !== "all" || topic !== "all");
    const clear = () => {
        setKeyword("");
        setMediaType("all");
        setTopic("all");
        setPage(1);
    };
    return (
        <WorkspacePage grid className="library-page assets-library-page canvas-library-page illustrated-library">
            <div className="studio-band assets-library-header" data-library-art="assets">
                <div className="assets-header-identity">
                    <div className="assets-header-title-row">
                        <h1>{t("library.assets.official.title")}</h1>
                        {catalog.data ? <span>{t("library.assets.page.count", { count: catalog.data.total })}</span> : null}
                    </div>
                    <p>{t("library.assets.official.hint")}</p>
                </div>
                {sources}
                <CollectionToolbar active={filtered} onReset={clear}>
                    <ListSearchInput
                        aria-label={t("library.assets.official.search")}
                        placeholder={t("library.assets.official.search")}
                        value={keyword}
                        maxLength={200}
                        onValueChange={(value) => {
                            setKeyword(value);
                            setPage(1);
                        }}
                    />
                </CollectionToolbar>
                <div className="grid gap-2">
                    <FilterRow
                        label={t("library.assets.official.topicLabel")}
                        value={topic}
                        options={[
                            { value: "all" as const, label: t("library.assets.allCategories"), count: catalog.data ? Object.values(counts ?? {}).reduce((sum, n) => sum + n, 0) : undefined },
                            ...officialAssetTopics
                                .filter((key) => key !== "other" || counts?.other || topic === "other")
                                .map((key) => ({ value: key, label: t(`library.assets.official.topics.${key}`), count: catalog.data ? (counts?.[key] ?? 0) : undefined })),
                        ]}
                        onChange={(value) => {
                            setTopic(value);
                            setPage(1);
                        }}
                    />
                    <FilterRow
                        label={t("library.assets.page.kindFilter")}
                        value={mediaType}
                        options={[{ value: "all" as const, label: t("library.assets.official.allMedia") }, ...mediaTypes.map((kind) => ({ value: kind, label: t(`library.assets.kind.${kind}`) }))]}
                        onChange={(value) => {
                            setMediaType(value);
                            setPage(1);
                        }}
                    />
                </div>
            </div>
            <section className="min-w-0" aria-label={t("library.assets.official.title")}>
                {catalog.isError ? (
                    <WorkspaceErrorState description={catalog.error.message} onRetry={() => void catalog.refetch()} />
                ) : !catalog.data ? (
                    <WorkspaceLoadingState />
                ) : catalog.data.items.length ? (
                    <CollectionGrid className="library-grid assets-library-grid">
                        {catalog.data.items.map((item) => (
                            <OfficialAssetCard
                                key={item.id}
                                item={item}
                                importing={add.isPending && add.variables === item.id}
                                disabled={item.imported || add.isPending}
                                actionLabel={t(item.imported ? "library.assets.official.added" : "library.assets.official.add")}
                                onImport={() => add.mutate(item.id)}
                            />
                        ))}
                    </CollectionGrid>
                ) : filtered ? (
                    <WorkspaceNoResultsState query={q} onClear={clear} />
                ) : (
                    <WorkspaceState title={t("library.assets.official.empty")} />
                )}
                {catalog.data && !catalog.isError ? (
                    <PaginationBar
                        current={page}
                        pageSize={pageSize}
                        total={catalog.data.total}
                        pageSizeOptions={[24, 48, 96]}
                        onChange={(next, size) => {
                            setPage(size === pageSize ? next : 1);
                            setPageSize(size);
                        }}
                    />
                ) : null}
            </section>
        </WorkspacePage>
    );
}
