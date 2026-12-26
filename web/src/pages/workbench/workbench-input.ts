import type { VideoCapabilityConfig } from "@/lib/model-capabilities";
import type { CapabilitySpec } from "@/services/api/logical-models";
import type { WorkbenchTool, WorkbenchReferenceSlot } from "@/services/api/workbench";

export type WorkbenchReferenceTarget = { slotKey?: string; mediaTypes: WorkbenchReferenceSlot["mediaTypes"] };

export function motionReferenceLimit(profile: VideoCapabilityConfig | undefined, specs?: CapabilitySpec[]) {
    if (specs?.length) {
        return Math.max(0, ...specs.filter((spec) => spec.capability === "video" && (!spec.operations?.length || spec.operations.includes("reference_to_video"))).map((spec) => spec.inputs?.video?.max ?? 0));
    }
    return profile?.operations.includes("reference_to_video") ? profile.references.maxVideos : 0;
}

export function toolAllowsMotionReference(tool: WorkbenchTool | null) {
    let capability = tool?.capability;
    if (typeof capability === "string") {
        try {
            capability = JSON.parse(capability);
        } catch {
            return false;
        }
    }
    const kinds = typeof capability === "object" && capability?.referenceKinds;
    return !Array.isArray(kinds) || !kinds.length || kinds.includes("video");
}

export function workbenchVideoOperation(references: ReadonlyArray<{ kind: string; role?: string }>) {
    if (references.some((reference) => reference.kind === "video" || (reference.kind === "image" && reference.role !== "first_frame" && reference.role !== "last_frame"))) return "reference_to_video";
    if (references.some((reference) => reference.kind === "image")) return "image_to_video";
    if (references.some((reference) => reference.kind === "audio")) return "audio_to_video";
    return "text_to_video";
}

export function workbenchPromptRequired(tool: WorkbenchTool | null) {
    return !tool || tool.inputContract?.promptRequired !== false || (tool.inputContract?.minTextReferences || 0) > 0;
}

export function missingWorkbenchInput(tool: WorkbenchTool | null, references: Array<{ slotKey?: string; resourceId?: string; uploading?: boolean; error?: string }>) {
    return tool?.inputContract?.slots.find((slot) => references.filter((reference) => reference.slotKey === slot.key && reference.resourceId && !reference.uploading && !reference.error).length < Math.max(slot.minCount, slot.required ? 1 : 0));
}
