import { expect, test } from "bun:test";
import { audioStudioModels } from "@/lib/audio-studio";
import { systemModelQuoteRequest } from "@/lib/model-pricing";
import { listVideoProcessingModels } from "@/lib/canvas/canvas-video-processing";
import { defaultModelCapabilityConfig } from "@/lib/model-capabilities";
import { localUpscaleSize } from "@/lib/video-upscale";
import { createModelChannel, defaultConfig, encodeChannelModel, modelOptionName, type ModelChannel } from "@/stores/use-config-store";
import { prepareBackendGenerationTask } from "@/services/api/generation-task";
import { emptySunoDraft, sunoSubmission } from "@/pages/workbench/suno-music-fields";

test("Suno 只发送所选模式和型号支持的参数", () => {
    const advanced = { ...emptySunoDraft, mode: "advanced" as const, tags: "ambient", duration: "32", instrumental: true };
    expect(sunoSubmission(advanced, "可选描述", true)).toEqual({ options: { mode: "advanced", tags: "ambient", duration: 32, instrumental: true, prompt: "可选描述" }, prompt: "ambient", title: "" });
    expect(sunoSubmission(advanced, "可选描述", false).options).toEqual({ mode: "advanced", tags: "可选描述，ambient", instrumental: true });
    expect(sunoSubmission({ ...advanced, mode: "simple" }, "test", true).options).toEqual({ mode: "simple", instrumental: true });
    expect(sunoSubmission({ ...advanced, mode: "agent", instrumental: false, lyrics: "text" }, "test", true).options).toEqual({ mode: "agent", instrumental: false, attached_styles: "ambient", attached_lyrics: "text" });
    expect(sunoSubmission({ ...emptySunoDraft, bpm: "108" }, "钢琴间奏", false)).toEqual({ options: { mode: "simple", instrumental: false }, prompt: "钢琴间奏\n速度约 108 BPM", title: "" });
    expect(sunoSubmission({ ...advanced, bpm: "108" }, "", false).options).toEqual({ mode: "advanced", tags: "ambient，速度约 108 BPM", instrumental: true });
});

test("切换纯音乐保留草稿但排除歌词；跨模式保留音乐描述且超限时阻止提交", () => {
    const draft = { ...emptySunoDraft, mode: "advanced" as const, instrumental: true, lyrics: "旧稿" };
    expect(sunoSubmission(draft, "钢琴独奏", false)).toEqual({ prompt: "钢琴独奏", title: "", options: { mode: "advanced", instrumental: true, tags: "钢琴独奏" } });
    expect(sunoSubmission({ ...draft, instrumental: false }, "钢琴独奏", false).options.lyrics).toBe("旧稿");
    expect(sunoSubmission(draft, "琴".repeat(1001), false).issue).toBeTruthy();
    expect(sunoSubmission({ ...draft, mode: "agent" }, "测试", false).issue).toBeTruthy();
    expect(sunoSubmission({ ...emptySunoDraft, bpm: "120" }, "琴".repeat(5000), false).issue).toBeTruthy();
});

test("音乐草稿通过正常任务入口携带后台音乐协议参数和作品名", async () => {
    const id = "openai-fit-music";
    const upstream = "suno-aladfar";
    const channel = createModelChannel({ id: "music-test", scope: "system", interfaceType: id, models: [upstream], modelCosts: [{ model: upstream, protocol: id, capability: "audio", billingMode: "fixed_request", unitPriceMicrocredits: 1 }] });
    const model = encodeChannelModel(channel.id, upstream);
    const song = sunoSubmission({ ...emptySunoDraft, mode: "advanced", instrumental: true, title: "工作室测试", duration: "20" }, "木管", true);
    const task = await prepareBackendGenerationTask({
        mode: "audio",
        config: { ...defaultConfig, channels: [channel], model, audioModel: model, audioMode: "music", taskWorkflowProvider: "model" },
        prompt: song.prompt,
        metadata: { artifactType: "music", assetTitle: song.title, providerOptions: { [id]: song.options } },
    });
    expect(task.type).toBe("canvas_audio");
    expect(task.input).toMatchObject({ prompt: "木管", metadata: { artifactType: "music", assetTitle: "工作室测试", providerOptions: { [id]: { mode: "advanced", instrumental: true, duration: 20, tags: "木管" } } } });
});

test("工作室按已公开协议和模型用途匹配，排除停用、未声明和其他处理类型", () => {
    const fixed = { billingMode: "fixed_request" as const, unitPriceMicrocredits: 0 };
    const modelCosts: NonNullable<ModelChannel["modelCosts"]> = [
        { ...fixed, model: "speech", capability: "audio", protocol: "openai-audio" },
        { ...fixed, model: "suno-v6", capability: "audio", protocol: "openai-fit-music" },
        { ...fixed, model: "composer", capability: "audio", protocol: "volcengine-ark-audio", capabilityConfig: { version: 1, audio: { studioMode: "music" } } },
        { ...fixed, model: "unknown-music", capability: "audio", protocol: "volcengine-ark-audio" },
        { ...fixed, model: "offline", capability: "audio", protocol: "openai-audio", available: false },
        { ...fixed, model: "enhance", capability: "video", protocol: "volcengine-mediakit-enhance-video", capabilityConfig: defaultModelCapabilityConfig("volcengine-mediakit-enhance-video") },
        { ...fixed, model: "depth", capability: "video", protocol: "volcengine-mediakit-depth-video", capabilityConfig: defaultModelCapabilityConfig("volcengine-mediakit-depth-video") },
    ];
    const channel = createModelChannel({ id: "fixture", scope: "system", modelCosts, models: modelCosts.map((cost) => cost.model) });
    const config = { ...defaultConfig, channels: [channel] };
    expect(audioStudioModels(config, "tts").map(modelOptionName)).toEqual(["speech"]);
    expect(audioStudioModels(config, "music").map(modelOptionName)).toEqual(["suno-v6", "composer"]);
    expect(listVideoProcessingModels(config, "enhance").map(modelOptionName)).toEqual(["enhance"]);
});

test("工作室同名音乐型号分渠道报价并提交，歌词目录只收录可用文本型号", async () => {
    const channels = ["music-a", "music-b"].map((id) =>
        createModelChannel({
            id,
            scope: "system",
            models: ["suno-v6", "lyrics", "offline"],
            modelCosts: [
                { model: "suno-v6", capability: "audio", protocol: "openai-fit-music", billingMode: "fixed_request", unitPriceMicrocredits: 1000000 },
                { model: "lyrics", capability: "text", protocol: "openai-fit-chat", billingMode: "fixed_request", unitPriceMicrocredits: 0 },
                { model: "offline", capability: "text", protocol: "openai-fit-chat", available: false, billingMode: "fixed_request", unitPriceMicrocredits: 0 },
            ],
        }),
    );
    const config = { ...defaultConfig, channels };
    expect(audioStudioModels(config, "lyrics")).toEqual(channels.map(({ id }) => encodeChannelModel(id, "lyrics")));
    const choices = audioStudioModels(config, "music");
    expect(choices).toEqual(channels.map(({ id }) => encodeChannelModel(id, "suno-v6")));
    for (const [index, value] of choices.entries()) {
        const selection = { ...config, audioModel: value, model: value, audioMode: "music" as const, taskWorkflowProvider: "model" as const };
        expect(systemModelQuoteRequest(selection, value, "audio")).toMatchObject({ channelId: channels[index].id, modelKey: "suno-v6", intent: { capability: "audio" } });
        const task = await prepareBackendGenerationTask({ mode: "audio", config: selection, prompt: "测试" });
        expect(task.input).toMatchObject({ config: { channelId: channels[index].id, model: "suno-v6" } });
    }
});

test("本机输出尺寸与编码器共用倍率和横竖屏 4K 上限", () => {
    expect(localUpscaleSize(1280, 720, 1.5)).toEqual({ width: 1920, height: 1080 });
    expect(localUpscaleSize(720, 1280, 2)).toEqual({ width: 1440, height: 2560 });
    expect(localUpscaleSize(1600, 2560, 2)).toEqual({ width: 2160, height: 3456 });
    expect(localUpscaleSize(2160, 3840, 1.5)).toBeUndefined();
});
