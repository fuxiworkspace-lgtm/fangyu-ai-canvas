import { App } from "antd";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { OfficialAssetCard } from "@/components/assets/official-asset-card";
import { CollectionToolbar } from "@/components/layout/collection-toolbar";
import { CollectionGrid, PaginationBar, WorkspacePage } from "@/components/layout/workspace-page";
import { WorkspaceErrorState, WorkspaceLoadingState, WorkspaceNoResultsState, WorkspaceState } from "@/components/layout/workspace-state";
import { ListSearchInput } from "@/components/ui/base/list-search-input";
import { Select } from "@/components/ui/base/select";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { ASSET_ASSIGNABLE_CATEGORY_OPTIONS, type AssetCategory } from "@/lib/asset-category";
import { fetchOfficialAssets, importOfficialAssetToLibrary, type OfficialAssetMediaType } from "@/services/api/official-assets";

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
        <nav aria-label={t("library.assets.official.source")} className="flex flex-wrap gap-2">
            <Link to={{ search: personalParams.toString() }} className={`assets-filter-item !w-auto ${!official ? "is-active" : ""}`} aria-current={!official ? "page" : undefined}>
                {t("library.assets.official.personal")}
            </Link>
            <Link to={{ search: officialParams.toString() }} className={`assets-filter-item !w-auto ${official ? "is-active" : ""}`} aria-current={official ? "page" : undefined}>
                {t("library.assets.official.title")}
                {count.data !== undefined && !count.isError ? <span className="assets-filter-count">{count.data}</span> : null}
            </Link>
        </nav>
    );
}

const mediaTypes = ["image", "video", "audio", "entity"] as const;

export function OfficialAssetsPage({ userId, sources }: { userId: string; sources: ReactNode }) {
    const { t } = useTranslation();
    const { message } = App.useApp();
    const client = useQueryClient();
    const [keyword, setKeyword] = useState("");
    const q = useDebouncedValue(keyword.trim(), 250);
    const [mediaType, setMediaType] = useState<OfficialAssetMediaType | "all">("all");
    const [category, setCategory] = useState<AssetCategory | "all">("all");
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(24);
    const catalog = useQuery({
        queryKey: ["official-library", userId, mediaType, category, q, page, pageSize],
        queryFn: ({ signal }) => fetchOfficialAssets({ mediaType, category, q, page, pageSize }, signal),
        retry: false,
    });
    const add = useMutation({
        mutationFn: importOfficialAssetToLibrary,
        onSuccess: async () => {
            message.success(t("library.assets.official.added"));
            await Promise.all(["official-library", "asset-library", "asset-picker", "official-assets-picker"].map((key) => client.invalidateQueries({ queryKey: [key, userId] })));
        },
        onError: (error) => message.error(error.message),
    });
    const filtered = Boolean(keyword || mediaType !== "all" || category !== "all");
    const clear = () => {
        setKeyword("");
        setMediaType("all");
        setCategory("all");
        setPage(1);
    };
    return (
        <WorkspacePage grid className="library-page assets-library-page canvas-library-page">
            <div className="studio-band assets-library-header">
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
                    <label className="sr-only" htmlFor="official-library-media">
                        {t("library.assets.page.kindFilter")}
                    </label>
                    <Select
                        id="official-library-media"
                        aria-label={t("library.assets.page.kindFilter")}
                        value={mediaType}
                        options={[{ label: t("library.assets.official.allMedia"), value: "all" as const }, ...mediaTypes.map((kind) => ({ label: t(`library.assets.kind.${kind}`), value: kind }))]}
                        onChange={(value) => {
                            setMediaType(value);
                            setPage(1);
                        }}
                    />
                    <label className="sr-only" htmlFor="official-library-category">
                        {t("library.assets.page.filters")}
                    </label>
                    <Select
                        id="official-library-category"
                        aria-label={t("library.assets.page.filters")}
                        value={category}
                        options={[{ label: t("library.assets.allCategories"), value: "all" as const }, ...ASSET_ASSIGNABLE_CATEGORY_OPTIONS]}
                        onChange={(value) => {
                            setCategory(value);
                            setPage(1);
                        }}
                    />
                </CollectionToolbar>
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
