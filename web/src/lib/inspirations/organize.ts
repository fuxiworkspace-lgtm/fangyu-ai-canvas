import type { CreationInspiration } from "./catalog";

// Use existing curated classifications first. Infer a browsing category for unlabelled cases.
const topics: [RegExp, string][] = [
    [/分镜|镜头表|storyboard/i, "分镜与镜头设计"],
    [/产品|商品|品牌|广告|营销|product|commercial/i, "产品营销"],
    [/美食|烹饪|烘焙|料理|甜品|咖啡|food/i, "美食与饮品"],
    [/猫|宠物|动物|小狗|animal|kitten/i, "宠物与动物"],
    [/穿搭|服装|时尚|fashion/i, "时尚与穿搭"],
    [/旅行|街景|街头|城市|建筑|风景|landscape/i, "城市与风景"],
    [/机甲|太空|奇幻|科幻|魔法|fantasy/i, "科幻与奇幻"],
    [/动漫|动画|卡通|插画|anime|cartoon/i, "插画与动画"],
    [/动作|追逐|打斗|格斗|战斗/i, "动作场面"],
    [/肖像|人像|写真|自拍|特写|portrait/i, "人物与肖像"],
    [/喜剧|搞笑|幽默/i, "喜剧短片"],
    [/舞蹈|音乐|演唱|舞台/i, "舞台与表演"],
    [/剧情|角色|对白|人物|故事|短剧/i, "角色与叙事"],
];

export function inspirationCategory(item: CreationInspiration) {
    if (item.category?.trim() && !/^(?:其他|未分类|other|uncategorized)$/i.test(item.category.trim())) return item.category.trim();
    const subject = [item.title, ...(item.tags ?? []), item.description].join(" ");
    return topics.find(([match]) => match.test(subject))?.[1] ?? topics.find(([match]) => match.test(item.prompt.slice(0, 320)))?.[1] ?? { video: "视频镜头创作", image: "视觉创意", text: "文案与创作策划" }[item.mode];
}

export function isRetiredInspiration(item: CreationInspiration) {
    return /^youmind$/i.test(item.sourceId ?? "") || /^(?:youmind:|seedance:youmind-)/i.test(item.id ?? "") || /^(?:https?:\/\/)(?:[^/]+\.)?youmind\.com(?:\/|$)/i.test(item.sourceUrl ?? "");
}

// Comparison ignores layout differences. Similar titles alone are insufficient to merge distinct ideas.
function normalized(value: string) {
    return value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

export function organizeInspirations(items: CreationInspiration[]) {
    const seen = new Set<string>();
    const result: CreationInspiration[] = [];
    for (const item of items) {
        if (isRetiredInspiration(item)) continue;
        const keys = [item.prompt, item.promptZh].filter((value): value is string => Boolean(value?.trim())).map((value) => item.mode + ":" + normalized(value));
        if (keys.some((key) => seen.has(key))) continue;
        keys.forEach((key) => seen.add(key));
        const category = inspirationCategory(item);
        result.push(item.category === category ? item : { ...item, category });
    }
    return result;
}
