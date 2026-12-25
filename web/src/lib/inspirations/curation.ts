import { catalogIdOf, type CreationInspiration } from "./catalog";
import { inspirationCategory } from "./organize";

const groups = {
    商品与电商: ["产品营销", "产品静物摄影", "场景与陈列摄影", "产品结构与材质", "产品精修与布光", "电商主图与详情页", "product", "product-commercial-shotlist", "ugc-creator-review"],
    品牌与平面: ["商业广告创意", "广告海报", "版式与广告组图", "品牌标志与视觉识别", "社交推广与活动", "包装与标签设计", "poster", "brand", "social", "文案与创作策划"],
    人物与时尚: ["人物与时尚大片", "人物与肖像", "时尚与穿搭", "portrait", "fashion", "fashion-lookbook", "character-reference-lock"],
    插画与三维: ["插画与三维设计", "插画与动画", "视觉创意", "illustration", "anime", "3d", "anime-style-lock", "3d-cartoon"],
    影视与分镜: [
        "视频镜头创作",
        "分镜与镜头设计",
        "动作场面",
        "角色与叙事",
        "喜剧短片",
        "舞台与表演",
        "科幻与奇幻",
        "combat-choreography",
        "storyboard-grid-to-video",
        "time-freeze-rewind",
        "cinematic-narrative-short",
        "process-transformation-montage",
        "stop-motion-cadence",
        "epic-fantasy-scifi",
        "dialogue-performance-beats",
        "music-beat-sync-mv",
        "horror-suspense",
        "pov-continuous-take",
        "game-ui-livestream",
        "timeline-shot-script",
        "retro-found-footage",
        "meme-comedy",
    ],
    生活与场景: ["美食与饮品", "城市与风景", "宠物与动物", "japan", "handheld-ugc-vlog", "travel-city-walk", "pet-animal", "sports-extreme", "car-vehicle", "food-asmr"],
};

export const inspirationGroups = Object.keys(groups);
const groupByCategory = new Map(Object.entries(groups).flatMap(([group, categories]) => [group, ...categories].map((category) => [category, group] as const)));

export function inspirationGroup(item: CreationInspiration): string {
    return groupByCategory.get(item.category ?? "") ?? groupByCategory.get(inspirationCategory({ ...item, category: undefined })) ?? "生活与场景";
}

// CJK characters and word-based languages need different length measures. Ignore punctuation and formatting.
function hasDetailedPrompt(text = "") {
    const cjk = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
    const characters = text.match(cjk)?.length ?? 0;
    const words = text.replace(cjk, " ").match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
    return characters + words * 2 >= 80;
}

type PromptVersion = Pick<CreationInspiration, "prompt" | "promptZh">;

function detailedVersion<T extends PromptVersion>(version: T): T | undefined {
    const original = hasDetailedPrompt(version.prompt);
    const translated = hasDetailedPrompt(version.promptZh);
    if (!original && !translated) return;
    if (!original) return { ...version, prompt: version.promptZh!, promptZh: undefined };
    if (version.promptZh && !translated) return { ...version, promptZh: undefined };
    return version;
}

const noFailures = new Set<string>();
export function availablePoster(item: CreationInspiration, failed: ReadonlySet<string> = noFailures): CreationInspiration | undefined {
    const valid = (url: string) => /^(?:\/(?!\/)|https?:\/\/)/i.test(url) && !/\/(?:fz-mark\.png|(?:placeholder|no-image)(?:[.-][^/?#]*)?)(?:[?#]|$)/i.test(url) && !failed.has(url);
    const gallery = item.gallery?.filter(valid);
    const image = valid(item.image) ? item.image : gallery?.[0];
    if (!image) return;
    return image === item.image && gallery?.length === item.gallery?.length ? item : { ...item, image, gallery };
}

/** Curate platform examples before indexing. Personal drafts and source archives have their own lifecycle. */
export function curateInspiration(item: CreationInspiration): CreationInspiration | undefined {
    const covered = availablePoster(item);
    if (!covered || (covered.image.startsWith("/short-drama-styles/") && (!item.sourceId || item.sourceId === "chatgpt-prompts" || item.sourceId === "original"))) return;
    const primary = detailedVersion(covered);
    const versions = covered.variants?.flatMap((variant) => detailedVersion(variant) ?? []);
    if (primary) return versions ? { ...primary, variants: versions } : primary;
    const [first, ...rest] = versions ?? [];
    if (first) return { ...covered, ...first, promptZh: first.promptZh, id: catalogIdOf(item), variants: rest };
}
