import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReferenceSection, type WorkbenchReference } from "../src/pages/workbench/workbench-composer";

function renderSection(kinds: WorkbenchReference["kind"][]) {
    const noop = () => {};
    return renderToStaticMarkup(<ReferenceSection kind="video" tool={null} references={[]} unslottedLimit={kinds.length} supportedKinds={kinds} onPick={noop} onDropFiles={noop} onOpenLibrary={noop} onRemove={noop} onRoleChange={noop} onClear={noop} />);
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
