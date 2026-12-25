import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { creationFeaturedWorks, inspirationSource } from "../src/pages/create/creation-inspirations";
import { organizeInspirations } from "../src/lib/inspirations/organize";
import { availablePoster, curateInspiration, inspirationGroup, inspirationGroups } from "../src/lib/inspirations/curation";
import type { CreationInspiration } from "../src/lib/inspirations/catalog";

describe("curated creation inspirations", () => {
    const detailed = "从同一机位拍摄一只白色陶瓷水杯，先交代杯身轮廓和把手。将柔光箱置于相机左前方，背景选浅灰色，保留釉面纹理和杯口高光。最后收紧构图，杯底与投影均完整入画，右侧留出商品标题的位置。";
    const poster: CreationInspiration = { id: "case-one", title: "商品拍摄", mode: "image", description: "", image: "/cover.webp", prompt: detailed, category: "产品精修与布光" };
    test("only includes detailed public cases with an actual poster; recovers a usable gallery image", () => {
        expect(curateInspiration({ ...poster, prompt: "拍个杯子。要好看。" })).toBeUndefined();
        expect(curateInspiration({ ...poster, image: "/fz-mark.png" })).toBeUndefined();
        expect(curateInspiration({ ...poster, image: "/short-drama-styles/demo.jpg" })).toBeUndefined();
        expect(curateInspiration({ ...poster, image: "", gallery: ["/fz-mark.png", "/second.jpg"] })?.image).toBe("/second.jpg");
        expect(availablePoster({ ...poster, gallery: [poster.image, "/ok.jpg"] }, new Set([poster.image]))).toMatchObject({ image: "/ok.jpg", gallery: ["/ok.jpg"] });
        expect(availablePoster(poster, new Set([poster.image]))).toBeUndefined();
    });
    test("curates prompt versions individually and preserves favorite identity on promotion", () => {
        const version = { title: "双语案例", prompt: "too short", promptZh: detailed };
        const actual = curateInspiration({ ...poster, prompt: "原版本过短", variants: [{ title: "过短", prompt: "画一张图。" }, version] });
        expect(actual).toMatchObject({ id: poster.id, title: version.title, prompt: detailed, variants: [] });
        expect(curateInspiration({ ...poster, promptZh: "短摘要" })?.promptZh).toBeUndefined();
    });
    test("folds provider categories into six stable groups without changing the original detail category", () => {
        expect(inspirationGroups).toHaveLength(6);
        expect(inspirationGroup(poster)).toBe("商品与电商");
        expect(inspirationGroup({ ...poster, category: "storyboard-grid-to-video" })).toBe("影视与分镜");
        expect(inspirationGroup({ ...poster, category: "包装与标签设计" })).toBe("品牌与平面");
        expect(poster.category).toBe("产品精修与布光");
    });
    test("retires source content, groups unlabeled ideas and deduplicates by prompt within each mode", () => {
        const base: CreationInspiration = { title: "产品海报", image: "/example.webp", mode: "image", description: "", prompt: "灯光 环绕" };
        const entries = organizeInspirations([{ ...base, id: "youmind:old" }, base, { ...base, prompt: "灯光\n环绕" }, { ...base, prompt: "另一种构图" }, { ...base, mode: "video" }]);
        expect(entries.map((item) => item.prompt)).toEqual(["灯光 环绕", "另一种构图", "灯光 环绕"]);
        expect(entries.every((item) => item.category === "产品营销")).toBe(true);
    });
    test("all templates have unique titles, usable prompts and local cover assets", () => {
        expect(creationFeaturedWorks.length).toBe(22);
        expect(new Set(creationFeaturedWorks.map((item) => item.title)).size).toBe(22);
        for (const item of creationFeaturedWorks) {
            expect(["image", "video", "text"]).toContain(item.mode);
            expect(item.prompt.length).toBeGreaterThan(35);
            expect(existsSync(resolve(import.meta.dir, "../public", item.image.slice(1)))).toBe(true);
        }
    });
    test("adapted prompts retain provenance and the data license", () => {
        expect(creationFeaturedWorks.filter((item) => item.source).length).toBe(8);
        expect(inspirationSource.license).toBe("CC0-1.0");
        expect(inspirationSource.revision).toMatch(/^[a-f0-9]{40}$/);
        expect(inspirationSource.notice).toContain("不代表实际生成结果");
    });
});
