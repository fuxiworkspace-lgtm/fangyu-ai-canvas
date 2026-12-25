/**
 * 全量灵感目录的运行时加载。
 *
 * 3MB 量级的目录不打进主 JS，首页灵感大厅进入可视区域附近后按需拉取；
 * 浏览器 HTTP 缓存之外再做一层内存缓存，同一次会话只请求一遍。
 */
import { catalogIdOf, curatedInspirations, type CreationInspiration, type InspirationSourceId } from "@/lib/inspirations/catalog";
import { getPublicInspirationFeed, type InspirationFeed } from "@/services/api/inspiration-feed";
import { organizeInspirations } from "@/lib/inspirations/organize";
import { curateInspiration } from "@/lib/inspirations/curation";

/** manifest.json 里每个来源带的分类码译名表。 */
type SourceManifest = { revision?: string; count?: number; categories?: Record<string, string> };
type CatalogManifest = { generatedAt?: string; sources?: Record<string, SourceManifest> };

export type InspirationCategoryOption = {
    id: string;
    label: string;
    count: number;
};

export type InspirationCatalog = {
    /** 原创 + 全部外部来源，已按来源归并。 */
    entries: CreationInspiration[];
    /** 各来源的分类选项，只保留有条目的那些。 */
    categoriesBySource: Record<InspirationSourceId, InspirationCategoryOption[]>;
    revisions: Record<string, string>;
    loadedAt: number;
};

const CATALOG_SOURCES: { key: InspirationSourceId; file: string }[] = [
    { key: "marketing", file: "/material-library/marketing/catalog.json" },
    { key: "fangyu", file: "/material-library/fangyu-prompts.json" },
    { key: "seedance", file: "/inspirations/seedance.json" },
    { key: "haohaoxue", file: "/inspirations/haohaoxue.json" },
];

let pending: Promise<InspirationCatalog> | null = null;

async function fetchJson<T>(url: string, whenMissing?: T): Promise<T> {
    const response = await fetch(url, { headers: { Accept: "application/json" } });
    // 未导入本地资料包的部署可能返回 404，或由 SPA 返回首页。
    if (whenMissing !== undefined && (response.status === 404 || (response.ok && response.headers.get("content-type")?.includes("text/html")))) return whenMissing;
    if (!response.ok) throw new Error(`加载灵感目录失败：${url} 返回 HTTP ${response.status}`);
    return (await response.json()) as T;
}

/** 目录文件是构建期生成的，但仍然是外部数据：形状不对就抛错，不能当成空目录糊过去。 */
function readEntries(payload: unknown, file: string): CreationInspiration[] {
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error(`${file} 结构不是目录格式`);
    const entries = (payload as { entries?: unknown }).entries;
    if (!Array.isArray(entries)) throw new Error(`${file} 缺少 entries 列表`);
    return entries as CreationInspiration[];
}

const FEED_SOURCES = new Set<InspirationSourceId>(["seedance"]);

/** 上新是静态目录之外的补充：拿不到就只展示静态目录，不影响灵感大厅本身。 */
function loadFeed(): Promise<InspirationFeed | null> {
    return getPublicInspirationFeed().catch((error) => {
        console.warn("灵感上新加载失败，只展示内置目录", error);
        return null;
    });
}

function isWebLink(value: string | undefined, httpsOnly = false) {
    if (!value) return false;
    try {
        const url = new URL(value);
        return url.protocol === "https:" || (!httpsOnly && url.protocol === "http:");
    } catch {
        return false;
    }
}

/** 静态目录已有的条目以静态目录为准（带人工译审和本地缩略图），上新只补目录里没有的。 */
function mergeFeed(entriesBySource: Map<InspirationSourceId, CreationInspiration[]>, feed: InspirationFeed | null, labelsOf: (sourceId: InspirationSourceId) => Record<string, string>) {
    if (!feed?.enabled) return;
    const known = new Set([...entriesBySource.values()].flat().map(catalogIdOf));
    for (const entry of feed.entries) {
        const sourceId = entry.sourceId as InspirationSourceId;
        if (!FEED_SOURCES.has(sourceId) || known.has(entry.id) || !entry.title || !entry.prompt || !isWebLink(entry.image, true)) continue;
        known.add(entry.id);
        entriesBySource.get(sourceId)?.push({
            id: entry.id,
            title: entry.title,
            // 与静态目录一致：没有中文摘要时用分类名做描述。
            description: entry.description || (entry.category ? (labelsOf(sourceId)[entry.category] ?? "") : ""),
            image: entry.image,
            mode: entry.mode,
            prompt: entry.prompt,
            sourceId,
            addedAt: entry.addedAt,
            ...(entry.category ? { category: entry.category } : {}),
            ...(entry.tags?.length ? { tags: entry.tags } : {}),
            ...(entry.credit ? { credit: entry.credit } : {}),
            ...(isWebLink(entry.sourceUrl) ? { sourceUrl: entry.sourceUrl } : {}),
            ...(entry.publishedAt ? { publishedAt: entry.publishedAt } : {}),
        });
    }
}

async function buildCatalog(): Promise<InspirationCatalog> {
    const [manifest, feed, ...packs] = await Promise.all([
        fetchJson<CatalogManifest>("/inspirations/manifest.json").catch(() => ({ sources: {} }) as CatalogManifest),
        loadFeed(),
        ...CATALOG_SOURCES.map((source) => fetchJson<unknown>(source.file, source.file.startsWith("/material-library/") ? { entries: [] } : undefined).then((payload) => readEntries(payload, source.file))),
    ]);

    const entriesBySource = new Map<InspirationSourceId, CreationInspiration[]>();
    CATALOG_SOURCES.forEach((source, index) => entriesBySource.set(source.key, [...packs[index]]));
    entriesBySource.set("original", curatedInspirations);
    // 静态目录的分类名优先，上游新增的分类码再用上新接口带回的名称。
    const labelsOf = (sourceId: InspirationSourceId) => ({ ...(feed?.categories?.[sourceId] ?? {}), ...(manifest.sources?.[sourceId]?.categories ?? {}) });
    mergeFeed(entriesBySource, feed, labelsOf);
    const entries = organizeInspirations([...entriesBySource.values()].flat().flatMap((item) => curateInspiration(item) ?? []));

    const categoriesBySource = {} as Record<InspirationSourceId, InspirationCategoryOption[]>;
    const revisions: Record<string, string> = {};
    for (const sourceId of entriesBySource.keys()) {
        if (manifest.sources?.[sourceId]?.revision) revisions[sourceId] = manifest.sources[sourceId]!.revision!;
        const labels = labelsOf(sourceId);
        const counts = new Map<string, number>();
        for (const entry of entries.filter((item) => (item.sourceId ?? "original") === sourceId)) {
            const category = entry.category?.trim();
            if (category) counts.set(category, (counts.get(category) ?? 0) + 1);
        }
        categoriesBySource[sourceId] = [...counts.entries()].map(([id, count]) => ({ id, label: labels[id] ?? id, count })).sort((left, right) => right.count - left.count || left.label.localeCompare(right.label, "zh-Hans-CN"));
    }

    return {
        entries,
        categoriesBySource,
        revisions,
        loadedAt: Date.now(),
    };
}

/** 管理员改了上新开关或刚同步完，下次进入灵感大厅重新拉取。 */
export function invalidateInspirationCatalog() {
    pending = null;
}

/** 同一次会话只拉一遍；失败后清空缓存，下次进入页面还能重试。 */
export function loadInspirationCatalog(): Promise<InspirationCatalog> {
    if (!pending) {
        pending = buildCatalog().catch((error) => {
            pending = null;
            throw error;
        });
    }
    return pending;
}
