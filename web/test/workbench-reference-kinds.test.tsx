import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReferenceSection, type WorkbenchReference } from "../src/pages/workbench/workbench-composer";
import type { WorkbenchTool } from "../src/services/api/workbench";

function renderSection(kinds: WorkbenchReference["kind"][]) {
    const noop = () => {};
    return renderToStaticMarkup(
        <ReferenceSection kind="video" tool={null} references={[]} unslottedLimit={kinds.length} supportedKinds={kinds} onPick={noop} onDropFiles={noop} onOpenLibrary={noop} onOpenInspirations={noop} onRemove={noop} onRoleChange={noop} onClear={noop} />,
    );
}

test("video reference controls describe only the supported media", () => {
    const stillImage = renderSection(["image"]);
    expect(stillImage).toContain("图片，支持拖拽");
    expect(stillImage).not.toContain("视频 / 音频");
    const clips = renderSection(["video", "audio"]);
    expect(clips).toContain("视频 / 音频，支持拖拽");
    expect(clips).not.toContain("图片可设为首帧");
    expect(renderSection([])).not.toContain("从素材库选择");
});

test("video inspiration appears before the asset library and is available without media inputs", () => {
    const html = renderSection(["image", "video", "audio"]);
    expect(html.match(/<small>参考灵感<\/small>/g)).toHaveLength(1);
    expect(html.indexOf("上传参考素材")).toBeLessThan(html.indexOf("参考灵感"));
    expect(html.indexOf("参考灵感")).toBeLessThan(html.indexOf("从素材库选择"));
    expect(renderSection([])).toContain("参考灵感");
});

test("image inspiration is independent of upload availability and appears once across slots", () => {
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
        expect(html.match(/<small>参考灵感<\/small>/g)).toHaveLength(1);
        if (scene) expect(html.indexOf("参考灵感")).toBeLessThan(html.indexOf("从素材库选择"));
    }
});
