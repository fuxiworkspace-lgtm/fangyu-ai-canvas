import type { DramaModelCatalog, DramaModels } from "@/services/api/drama";
import { http } from "@/services/api/request";

export type BatchSettings = {
    series: string;
    style: string;
    region: string;
    language: string;
    aspectRatio: string;
    segmentSeconds: number;
    budgetMicrocredits: number;
    review: string;
    plot: string;
    dialogue: string;
    exportFilm: boolean;
    exportDraft: boolean;
};

export type BatchJobStatus = "queued" | "running" | "review" | "completed" | "failed";
export type BatchJob = {
    id: string;
    title: string;
    series: string;
    status: BatchJobStatus;
    stage: "analysis" | "production" | "render" | "archive";
    error?: string;
    projectId?: string;
    episodeId?: string;
    finalResourceId?: string;
    exportDraft: boolean;
};
export type BatchQueue = { jobs: BatchJob[]; paused: boolean; counts: Partial<Record<BatchJobStatus, number>>; libraryCount?: number };
export type BatchView = "queue" | "archive" | "library";
export type BatchAction = "pause" | "resume" | "retry-failed" | "recover";

export function getBatchModels(signal?: AbortSignal) {
    return http.get<DramaModelCatalog>("/batch-redraw/models", { signal });
}

export function getBatchQueue(page: number, view: BatchView, signal?: AbortSignal) {
    return http.get<BatchQueue>("/batch-redraw/jobs", { signal, params: { page, filter: view === "queue" ? undefined : view } });
}

export function enqueueBatch(submissionId: string, sources: { resourceId: string; name: string }[], settings: BatchSettings & { models: DramaModels }, signal: AbortSignal) {
    return http.post<BatchQueue>("/batch-redraw/jobs", { submissionId, sources, settings }, { signal });
}

export function controlBatch(action: BatchAction, signal: AbortSignal) {
    return http.post<BatchQueue>(`/batch-redraw/queue/${action}`, undefined, { signal });
}
