import type { DramaModelChoice, DramaModelOption, DramaSummary } from "@/services/api/drama";
import { http } from "@/services/api/request";
import type { DramaAssetManifest } from "@/services/drama-asset-import";

export type RemakeWork = {
    id: string;
    name: string;
    status: "analyzing" | "review_cuts" | "ready" | "failed";
    error?: string;
    origin: "video" | "package";
    modelLabel?: string;
    episodeCount: number;
    projectId?: string;
    updatedAt: string;
};

export type RemakeShot = { scene?: string; characters?: string[]; speaker?: string; dialogue?: string; action: string; durationSeconds: number; shotSize?: string; camera?: string };
type RemakeSource = {
    id: string;
    sourceId: string;
    title: string;
    status: "queued" | "running" | "completed" | "failed";
    error?: string;
    storyboard?: { shots: RemakeShot[]; relationships?: string[]; episodeStarts?: number[] };
};

export type RemakeLayout = "auto" | "whole" | "single" | "episodes";
export type RemakeDetail = { work: RemakeWork; sources: RemakeSource[]; drama?: DramaSummary; layout?: RemakeLayout; genre?: string };

type RemakeStart = {
    layout: RemakeLayout;
    genre: string;
    name: string;
    submissionId: string;
    sources: { resourceId: string; name: string }[];
    model: DramaModelChoice;
    aspectRatio: string;
    segmentSeconds: number;
    budgetMicrocredits: number;
};

export function listVideoRemakes(page: number, signal?: AbortSignal) {
    return http.get<{ works: RemakeWork[]; total: number }>("/video-remake/works", { params: { page }, signal });
}

export function getVideoRemake(id: string, signal?: AbortSignal) {
    return http.get<RemakeDetail>(`/video-remake/works/${encodeURIComponent(id)}`, { signal });
}

export function getVideoRemakeModels(signal?: AbortSignal) {
    return http.get<{ models: DramaModelOption[] }>("/video-remake/models", { signal });
}

export function createVideoRemake(input: RemakeStart, signal: AbortSignal) {
    return http.post<RemakeWork>("/video-remake/works", input, { signal });
}

export function importVideoRemake(input: { name: string; submissionId: string; manifest: DramaAssetManifest }, signal: AbortSignal) {
    return http.post<RemakeWork>("/video-remake/import", input, { signal });
}

export function retryVideoRemake(id: string, signal: AbortSignal) {
    return http.post<RemakeDetail>(`/video-remake/works/${encodeURIComponent(id)}/retry`, undefined, { signal });
}

export function confirmVideoRemakeCuts(id: string, starts: number[], signal: AbortSignal) {
    return http.post<RemakeDetail>(`/video-remake/works/${encodeURIComponent(id)}/cuts`, { starts }, { signal });
}
