import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReferenceSection, type WorkbenchReference } from "../src/pages/workbench/workbench-composer";
import type { WorkbenchTool } from "../src/services/api/workbench";
import { defaultModelCapabilityConfig } from "../src/lib/model-capabilities";
import { motionReferenceLimit } from "../src/pages/workbench/workbench-input";

function renderSection(kinds: WorkbenchReference["kind"][], tool: WorkbenchTool | null = null) {
    const noop = () => {};
    return renderToStaticMarkup(
        <ReferenceSection
            kind="video"
            tool={tool}
            references={[]}
            unslottedLimit={kinds.length}
            supportedKinds={kinds}
            videoLimit={kinds.includes("video") ? 1 : 0}
            videoUnavailable={kinds.includes("video") ? undefined : "当前模型不支持运动参考视频"}
            onPick={noop}
            onDropFiles={noop}
            onOpenLibrary={noop}
            onOpenInspirations={noop}
            onRemove={noop}
            onRoleChange={noop}
            onClear={noop}
        />,
    );
}

test("video reference controls describe only the supported media", () => {
    const stillImage = renderSection(["image"]);
    expect(stillImage).toContain("图片，支持拖拽");
    expect(stillImage).not.toContain("视频 / 音频");
    const clips = renderSection(["video", "audio"]);
    expect(clips).toContain("视频 / 音频，支持拖拽");
    expect(clips).not.toContain("图片可设为首帧");
    const disabled = renderSection([]);
    expect(disabled).toContain("当前模型不支持运动参考视频");
    expect(disabled).toMatch(/class="wb-drop" disabled/);
    expect(disabled).toMatch(/aria-label="从素材库选择"[^>]*disabled/);
    expect(clips).toContain("上传运动参考视频");
});

test("template video slot and model share one upload target and the lower limit", () => {
    const slot = { key: "support", name: "镜头参考视频", mediaTypes: ["video" as const], maxCount: 4, minCount: 0, required: false };
    const tool: WorkbenchTool = { id: "video", kind: "video", categoryId: "", name: "视频模板", subtitle: "", description: "", sortOrder: 0, enabled: true, presets: [], inputContract: { promptRequired: true, minTextReferences: 0, slots: [slot] } };
    const html = renderSection(["video"], tool);
    expect(html.match(/aria-label="运动参考视频"/g)).toHaveLength(1);
    expect(html).toContain("0 / 1");
    expect(html).not.toContain("0 / 4");
});

test("video input requires both reference generation and a video allowance on the same route", () => {
    const profile = defaultModelCapabilityConfig("newapi-channel-2").video!;
    expect(motionReferenceLimit({ ...profile, operations: ["extend"] })).toBe(0);
    expect(
        motionReferenceLimit(profile, [
            { version: 1, capability: "video", operations: ["extend"], inputs: { video: { min: 0, max: 4 } } },
            { version: 1, capability: "video", operations: ["reference_to_video"], inputs: { image: { min: 0, max: 2 } } },
        ]),
    ).toBe(0);
});

test("both video workbench reference rows offer inspiration before their own library", () => {
    const html = renderSection(["image", "video", "audio"]);
    const rows = html.split('class="wb-ref-row"').slice(1);
    expect(rows).toHaveLength(2);
    for (const [i, row] of rows.entries()) {
        expect(row).toContain(i === 0 ? "上传参考素材" : "上传运动参考视频");
        expect(row.match(/<small>参考灵感<\/small>/g)).toHaveLength(1);
        expect(row).toContain("从素材库选择");
        expect(row.indexOf("参考灵感")).toBeLessThan(row.indexOf("从素材库选择"));
    }
    expect(renderSection([])).toContain("参考灵感");
});

test("image inspiration is independent of upload availability and appears in each slot", () => {
    const noop = () => {};
    const slot = { key: "product", name: "商品", mediaTypes: ["image" as const], maxCount: 1, minCount: 0, required: false };
    const tool: WorkbenchTool = {
        id: "test",
        kind: "image",
        categoryId: "",
        name: "双素材",
        subtitle: "",
        description: "",
        sortOrder: 0,
        enabled: true,
        presets: [],
        inputContract: { promptRequired: true, minTextReferences: 0, slots: [slot, { ...slot, key: "scene" }] },
    };
    for (const scene of [null, tool]) {
        const html = renderToStaticMarkup(
            <ReferenceSection kind="image" tool={scene} references={[]} unslottedLimit={0} supportedKinds={[]} onPick={noop} onDropFiles={noop} onOpenLibrary={noop} onOpenInspirations={noop} onRemove={noop} onRoleChange={noop} onClear={noop} />,
        );
        expect(html.match(/<small>参考灵感<\/small>/g)).toHaveLength(scene ? scene.inputContract!.slots.length : 1);
        if (scene) expect(html.indexOf("参考灵感")).toBeLessThan(html.indexOf("从素材库选择"));
    }
});
