import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, App, Button, Input, Pagination, Select, Spin } from "antd";
import { ExternalLink, Store } from "lucide-react";
import { AdminModal } from "@/pages/admin/ui/overlays";
import { getA6MerchantListings, saveA6MerchantMark, type A6MerchantListing, type ChannelModel, type ManualMerchant } from "@/services/api/wallet";

export function a6MarketLink(upstream: string) {
    return `https://a6api.cc/?model=${encodeURIComponent(upstream)}#/market`;
}

export function isA6MarketChannel(base: string) {
    try {
        const url = new URL(base);
        return url.protocol === "https:" && ["a6api.cc", "api.a6api.cc", "www.a6api.cc"].includes(url.hostname);
    } catch {
        return false;
    }
}

function merchantName(mark: A6MerchantListing) {
    if (!mark.channel_id) return mark.supplier_name;
    return `${mark.supplier_name || "商家 #" + mark.supplier_id} · ${mark.channel_name || "渠道 #" + mark.channel_id}`;
}

export function a6MerchantSearchText(item: ChannelModel) {
    return Object.values(item.a6Marks || {})
        .map((m) => [m.model_name, m.supplier_name, m.channel_name, m.supplier_id, m.channel_id, m.listing_id, m.reference, m.source_url].join(" "))
        .join(" ");
}

export function A6MerchantMarker({ item, onSaved }: { item: ChannelModel; onSaved: () => Promise<void> }) {
    const [open, setOpen] = useState(false);
    const marks = Object.values(item.a6Marks || {});
    const label = marks.length === 0 ? "标记商家渠道" : marks.length === 1 ? merchantName(marks[0]) : `已标记 ${marks.length} 个上游型号`;
    return (
        <>
            <Button type="link" size="small" className="max-w-full px-0" icon={<Store size={13} />} title={label} onClick={() => setOpen(true)}>
                <span className="truncate">{label}</span>
            </Button>
            {open && <MerchantDialog item={item} onClose={() => setOpen(false)} onSaved={onSaved} />}
        </>
    );
}

function MerchantDialog({ item, onClose, onSaved }: { item: ChannelModel; onClose: () => void; onSaved: () => Promise<void> }) {
    const { message } = App.useApp();
    const keys = Array.from(new Set([item.providerModelKey || item.modelKey, ...item.priceTiers.map((t) => t.providerModelKey).filter(Boolean)]));
    const [upstream, setUpstream] = useState(keys[0]);
    const [page, setPage] = useState(1);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const mark = item.a6Marks?.[upstream];
    const query = useQuery({ queryKey: ["admin-a6-merchant-listings", item.channelId, item.id, upstream, page], queryFn: () => getA6MerchantListings(item, upstream, page), retry: false, staleTime: 30_000 });
    const marketURL = a6MarketLink(upstream);
    const save = async (listing: A6MerchantListing | ManualMerchant | null) => {
        if (saving) return;
        setSaving(true);
        setSaveError("");
        try {
            await saveA6MerchantMark(item, upstream, listing, page);
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : "保存商家标记失败");
            setSaving(false);
            return;
        }
        message.success(listing ? "商家渠道标记已保存" : "商家渠道标记已清除");
        try {
            await onSaved();
        } catch {
            message.warning("标记已保存，请刷新列表查看");
        }
        onClose();
    };
    return (
        <AdminModal open title="标记商家渠道" onCancel={onClose} footer={null} width={680} closable={!saving} mask={{ closable: !saving }} keyboard={!saving}>
            <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    {keys.length > 1 ? (
                        <Select
                            aria-label="上游型号"
                            value={upstream}
                            disabled={saving}
                            options={keys.map((k) => ({ label: k, value: k }))}
                            onChange={(k) => {
                                setUpstream(k);
                                setPage(1);
                                setSaveError("");
                            }}
                        />
                    ) : (
                        <code>{upstream}</code>
                    )}
                    {item.a6Market && (
                        <a href={marketURL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">
                            查看 A6API 挂牌 <ExternalLink size={13} />
                        </a>
                    )}
                </div>
                <p className="text-xs text-foreground/65">按上游型号保存商家来源，供管理员回原站核对。实际调用渠道由网关路由决定。</p>
                {mark && (
                    <div className="rounded border p-3 text-sm">
                        <strong>当前标记 · {merchantName(mark)}</strong>
                        {mark.channel_id > 0 && (
                            <div>
                                商家 #{mark.supplier_id} · 渠道 #{mark.channel_id} · 挂牌 #{mark.listing_id}
                            </div>
                        )}
                        <div className="flex items-center gap-2 text-xs">
                            {mark.kind === "manual" ? "手动填写" : "公开挂牌"}
                            {(mark.source_url || item.a6Market) && (
                                <a href={mark.source_url || marketURL} target="_blank" rel="noopener noreferrer">
                                    打开来源链接 ↗
                                </a>
                            )}
                        </div>
                        {mark.description && <p>{mark.description}</p>}
                        <Button size="small" disabled={saving} onClick={() => void save(null)}>
                            清除标记
                        </Button>
                    </div>
                )}
                {saveError && <Alert type="error" showIcon title={saveError} />}
                {query.isPending ? (
                    <Spin />
                ) : query.isError ? (
                    <Alert
                        type="warning"
                        showIcon
                        title={query.error instanceof Error ? query.error.message : "无法加载挂牌"}
                        action={
                            <Button size="small" onClick={() => void query.refetch()}>
                                重试
                            </Button>
                        }
                    />
                ) : query.data.unsupported ? (
                    <Alert type="info" showIcon title="当前地址没有公开挂牌，可在下方手动标记。" />
                ) : (
                    <>
                        {query.data.stale && <p className="text-xs text-foreground/60">原站返回了缓存的挂牌信息。</p>}
                        {!query.data.items.length && <p>这一页暂无匹配该型号的可用挂牌。</p>}
                        <div className="max-h-[42vh] overflow-y-auto divide-y" aria-label="商家挂牌">
                            {query.data.items.map((listing) => {
                                const selected = !!mark && mark.kind !== "manual" && (listing.reference ? listing.reference === mark.reference : listing.listing_id === mark.listing_id);
                                return (
                                    <div key={listing.reference || listing.listing_id} className="flex items-start justify-between gap-3 py-2">
                                        <div className="min-w-0 text-sm">
                                            <strong>{merchantName(listing)}</strong>
                                            {listing.channel_id > 0 && (
                                                <div className="text-xs text-foreground/60">
                                                    商家 #{listing.supplier_id} · 渠道 #{listing.channel_id} · 挂牌 #{listing.listing_id}
                                                </div>
                                            )}
                                            {listing.source_url && (
                                                <a href={listing.source_url} target="_blank" rel="noopener noreferrer">
                                                    查看来源 ↗
                                                </a>
                                            )}
                                            {listing.description && <p className="break-words">{listing.description}</p>}
                                        </div>
                                        <Button size="small" disabled={saving || selected} onClick={() => void save(listing)}>
                                            {selected ? "已标记" : "标记此渠道"}
                                        </Button>
                                    </div>
                                );
                            })}
                        </div>
                        {query.data.total > 20 && <Pagination size="small" current={page} pageSize={20} total={query.data.total} showSizeChanger={false} disabled={saving} onChange={setPage} />}
                    </>
                )}
                <ManualEntry key={upstream} mark={mark} saving={saving} onSave={save} />
            </div>
        </AdminModal>
    );
}

function ManualEntry({ mark, saving, onSave }: { mark?: A6MerchantListing; saving: boolean; onSave: (value: ManualMerchant) => Promise<void> }) {
    const [name, setName] = useState(mark?.supplier_name ?? "");
    const [url, setUrl] = useState(mark?.source_url ?? "");
    return (
        <fieldset className="grid gap-2 border-t pt-3" disabled={saving}>
            <legend className="font-medium">手动标记</legend>
            <label>
                商家名称
                <Input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="原站显示的商家名称" />
            </label>
            <label>
                来源链接
                <Input type="url" value={url} maxLength={2048} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
            </label>
            <Button className="justify-self-start" disabled={saving || !name.trim() || !url.trim()} onClick={() => void onSave({ kind: "manual", merchantName: name.trim(), sourceUrl: url.trim() })}>
                保存手动标记
            </Button>
        </fieldset>
    );
}
