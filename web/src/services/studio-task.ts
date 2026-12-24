import { queryGenerationTask } from "@/services/api/task-center";

/** Both studios use the same idempotent asset registration as the canvas. */
export async function readStudioTask(id: string, signal: AbortSignal) {
    const task = await queryGenerationTask(id, { signal });
    if (task.status !== "succeeded") return task;
    const { materializeGenerationTaskAssets } = await import("@/services/project-asset-sync");
    return materializeGenerationTaskAssets(task, signal);
}
