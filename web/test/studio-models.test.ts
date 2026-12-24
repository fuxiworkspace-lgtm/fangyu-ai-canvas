import { expect, test } from "bun:test";
import { audioStudioModels } from "@/lib/audio-studio";
import { listVideoProcessingModels } from "@/lib/canvas/canvas-video-processing";
import { defaultModelCapabilityConfig } from "@/lib/model-capabilities";
import { localUpscaleSize } from "@/lib/video-upscale";
import { createModelChannel, defaultConfig, modelOptionName, type ModelChannel } from "@/stores/use-config-store";

test("工作室按已公开协议和模型用途匹配，排除停用、未声明和其他处理类型", () => {
    const fixed = { billingMode: "fixed_request" as const, unitPriceMicrocredits: 0 };
    const modelCosts: NonNullable<ModelChannel["modelCosts"]> = [
        { ...fixed, model: "speech", capability: "audio", protocol: "openai-audio" },
        { ...fixed, model: "composer", capability: "audio", protocol: "volcengine-ark-audio", capabilityConfig: { version: 1, audio: { studioMode: "music" } } },
        { ...fixed, model: "unknown-music", capability: "audio", protocol: "volcengine-ark-audio" },
        { ...fixed, model: "offline", capability: "audio", protocol: "openai-audio", available: false },
        { ...fixed, model: "enhance", capability: "video", protocol: "volcengine-mediakit-enhance-video", capabilityConfig: defaultModelCapabilityConfig("volcengine-mediakit-enhance-video") },
        { ...fixed, model: "depth", capability: "video", protocol: "volcengine-mediakit-depth-video", capabilityConfig: defaultModelCapabilityConfig("volcengine-mediakit-depth-video") },
    ];
    const channel = createModelChannel({ id: "fixture", scope: "system", modelCosts, models: modelCosts.map((cost) => cost.model) });
    const config = { ...defaultConfig, channels: [channel] };
    expect(audioStudioModels(config, "tts").map(modelOptionName)).toEqual(["speech"]);
    expect(audioStudioModels(config, "music").map(modelOptionName)).toEqual(["composer"]);
    expect(listVideoProcessingModels(config, "enhance").map(modelOptionName)).toEqual(["enhance"]);
});

test("本机输出尺寸与编码器共用倍率和横竖屏 4K 上限", () => {
    expect(localUpscaleSize(1280, 720, 1.5)).toEqual({ width: 1920, height: 1080 });
    expect(localUpscaleSize(720, 1280, 2)).toEqual({ width: 1440, height: 2560 });
    expect(localUpscaleSize(1600, 2560, 2)).toEqual({ width: 2160, height: 3456 });
    expect(localUpscaleSize(2160, 3840, 1.5)).toBeUndefined();
});
