import { modelOptionName, resolveModelChannel, resolveModelRequestConfig, selectableModelsByCapability, type AiConfig } from "@/stores/use-config-store";

export type AudioStudioMode = "tts" | "music";

const speechProtocols = new Set(["openai-audio", "async-audio", "minimax-speech", "doubao-streaming-tts", "evolink-seed-audio", "evolink-qwen-audio-tts"]);

export function isStudioSpeechProtocol(protocol?: string) {
    return speechProtocols.has(protocol || "");
}

export function audioStudioMode(protocol?: string, declared?: AudioStudioMode): AudioStudioMode | undefined {
    if (isStudioSpeechProtocol(protocol)) return "tts";
    if (protocol === "openai-fit-music") return "music";
    return declared;
}

export function audioStudioModels(config: AiConfig, mode: AudioStudioMode) {
    return selectableModelsByCapability(config, "audio").filter((value) => {
        const channel = resolveModelChannel(config, value);
        const cost = channel.modelCosts?.find((entry) => entry.model === modelOptionName(value));
        const protocol = resolveModelRequestConfig(config, value).interfaceType;
        return channel.enabled !== false && cost?.available !== false && audioStudioMode(protocol, cost?.capabilityConfig?.audio?.studioMode) === mode;
    });
}
