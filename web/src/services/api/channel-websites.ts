import { http } from "./request";
import type { MerchantPage } from "./wallet";
import type { ChannelHeader } from "@/stores/use-config-store";

export type ChannelWebsite = {
    id: string;
    name: string;
    sourceLabel?: string;
    baseUrl: string;
    apiFormat: "openai" | "gemini";
    proxyUrl: string;
    headers: ChannelHeader[];
    keyCount: number;
    createdAt: string;
    updatedAt: string;
};

export type ChannelWebsiteInput = Pick<ChannelWebsite, "name" | "sourceLabel" | "baseUrl" | "apiFormat" | "proxyUrl" | "headers"> & { expectedUpdatedAt?: string };

export function listAdminChannelWebsites() {
    return http.get<{ websites: ChannelWebsite[] }>("/admin/channel-websites");
}

export function saveAdminChannelWebsite(id: string | undefined, input: ChannelWebsiteInput) {
    return id ? http.patch<{ website: ChannelWebsite }>(`/admin/channel-websites/${encodeURIComponent(id)}`, input) : http.post<{ website: ChannelWebsite }>("/admin/channel-websites", input);
}

export function deleteAdminChannelWebsite(id: string) {
    return http.delete<{ ok: boolean }>(`/admin/channel-websites/${encodeURIComponent(id)}`);
}

const merchantConfigPath = (id: string) => `/admin/channel-websites/${encodeURIComponent(id)}/merchant-catalog`;
export function getWebsiteMerchantConfig(id: string) {
    return http.get<{ endpoint: string }>(merchantConfigPath(id));
}
export function saveWebsiteMerchantConfig(id: string, endpoint: string) {
    return http.put<{ endpoint: string }>(merchantConfigPath(id), { endpoint });
}
export function testWebsiteMerchantCatalog(id: string, upstream: string) {
    return http.get<MerchantPage>(`${merchantConfigPath(id)}/test?${new URLSearchParams({ upstream })}`);
}
