import { Button } from "antd";
import { Copy, ExternalLink, Heart, Pencil, Trash2, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Tooltip } from "@/components/ui/base/tooltip";
import { AppModal } from "@/components/ui/product/app-modal";
import { MediaPlaceholder } from "@/components/ui/product/media-placeholder";
import { catalogIdOf, inspirationSourceOf, type CreationInspiration } from "@/lib/inspirations/catalog";
import { isCustomInspiration } from "@/lib/inspirations/resolve";
import { inspirationGroup } from "@/lib/inspirations/curation";
import { modeLabels } from "@/pages/create/creation-types";
import { useUserStore } from "@/stores/use-user-store";

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex min-w-0 items-baseline gap-3 text-xs leading-5">
            <span className="w-12 shrink-0 text-foreground/45">{label}</span>
            <span className="min-w-0 flex-1 text-foreground/78">{children}</span>
        </div>
    );
}

export function InspirationDetailModal({
    item,
    categoryLabel,
    onPosterError,
    favorite,
    onClose,
    onUse,
    useLabel = "用这个创意创作",
    copyLabel = "复制",
    onEdit,
    onDelete,
    onToggleFavorite,
    onCopy,
}: {
    item: CreationInspiration | null;
    categoryLabel: (item: CreationInspiration) => string;
    onPosterError?: (url: string) => void;
    favorite: boolean;
    onClose: () => void;
    onUse: (item: CreationInspiration) => void;
    useLabel?: string;
    copyLabel?: string;
    onEdit: (item: CreationInspiration) => void;
    onDelete: (item: CreationInspiration) => void;
    onToggleFavorite: (item: CreationInspiration) => void;
    onCopy: (text: string, label: string) => void;
}) {
    const showSources = useUserStore((state) => state.features.inspirationSourcesVisible);
    const [versionIndex, setVersionIndex] = useState(0);
    const variant = item?.variants?.[versionIndex - 1];
    const selected = item && variant ? { ...item, ...variant, promptZh: variant.promptZh } : item;
    const [usingPrompt, setUsingPrompt] = useState(false);
    const source = item ? inspirationSourceOf(item) : null;
    const custom = item ? isCustomInspiration(catalogIdOf(item)) : false;

    return (
        <AppModal
            open={Boolean(item)}
            onCancel={onClose}
            width="min(1120px, calc(100vw - 32px))"
            title={null}
            footer={null}
            flush
            focusTriggerAfterClose={!usingPrompt}
            afterOpenChange={(visible) => {
                if (visible) setUsingPrompt(false);
                else setVersionIndex(0);
            }}
        >
            {item && selected ? (
                <div className="inspiration-detail-layout">
                    <div className="inspiration-detail-cover">
                        <DetailGallery key={catalogIdOf(item)} item={item} onPosterError={onPosterError} />
                    </div>

                    <div className="inspiration-detail-panel">
                        <div className="inspiration-detail-content">
                            <div className="inspiration-detail-heading">
                                <div className="min-w-0">
                                    <h2 className="text-[var(--fs-heading,16px)] font-semibold leading-6 text-foreground">{selected.title}</h2>
                                    {selected.description ? <p className="mt-1 text-xs leading-5 text-foreground/58">{selected.description}</p> : null}
                                </div>
                                <div className="inspiration-detail-actions flex shrink-0 items-center gap-2">
                                    <Tooltip title={favorite ? "取消收藏" : "收藏"}>
                                        <button type="button" data-icon-only className="inspiration-icon-button" aria-label={favorite ? "取消收藏灵感" : "收藏灵感"} aria-pressed={favorite} onClick={() => onToggleFavorite(item)}>
                                            <span aria-hidden="true">
                                                <Heart className="size-4" fill={favorite ? "currentColor" : "none"} />
                                            </span>
                                        </button>
                                    </Tooltip>
                                    <Tooltip title="编辑">
                                        <button type="button" data-icon-only className="inspiration-icon-button" aria-label="编辑灵感" onClick={() => onEdit(item)}>
                                            <span aria-hidden="true">
                                                <Pencil className="size-4" />
                                            </span>
                                        </button>
                                    </Tooltip>
                                    <Tooltip title={custom ? "删除" : "从库中隐藏"}>
                                        <button type="button" data-icon-only className="inspiration-icon-button" aria-label={custom ? "删除灵感" : "隐藏灵感"} onClick={() => onDelete(item)}>
                                            <span aria-hidden="true">
                                                <Trash2 className="size-4" />
                                            </span>
                                        </button>
                                    </Tooltip>
                                </div>
                            </div>

                            <div className="flex flex-col gap-2">
                                {item.variants?.length ? (
                                    <MetaRow label="提示词版本">
                                        <select aria-label="提示词版本" className="inspiration-version-select" value={versionIndex} onChange={(event) => setVersionIndex(Number(event.target.value))}>
                                            {[item, ...item.variants].map((version, index) => (
                                                <option key={index} value={index}>
                                                    {version.title}
                                                </option>
                                            ))}
                                        </select>
                                    </MetaRow>
                                ) : null}
                                {showSources || item.sourceId === "marketing" ? (
                                    <MetaRow label="来源">
                                        {source?.name ?? (item.sourceId && item.sourceId !== "original" ? (source?.label ?? "未标注来源") : "原创")}
                                        {selected.credit ? ` · ${selected.credit}` : ""}
                                    </MetaRow>
                                ) : null}
                                <MetaRow label="分类">{[...new Set([inspirationGroup(selected), categoryLabel(selected)])].join(" / ")}</MetaRow>
                                {item.sourceId === "marketing" ? <MetaRow label="使用说明">{source?.notice}</MetaRow> : null}
                                <MetaRow label="类型">
                                    {modeLabels[item.mode]}
                                    {item.ratio ? ` · ${item.ratio}` : ""}
                                </MetaRow>
                                {selected.tags?.length ? (
                                    <MetaRow label="标签">
                                        <span className="flex flex-wrap gap-2">
                                            {selected.tags.map((tag) => (
                                                <span key={tag} className="inspiration-chip">
                                                    {tag}
                                                </span>
                                            ))}
                                        </span>
                                    </MetaRow>
                                ) : null}
                                {(showSources || item.sourceId === "marketing") && item.sourceUrl ? (
                                    <MetaRow label="原页">
                                        <a className="inline-flex items-center gap-1 text-primary hover:underline" href={item.sourceUrl} target="_blank" rel="noreferrer">
                                            查看上游内容 <ExternalLink className="size-3" />
                                        </a>
                                    </MetaRow>
                                ) : null}
                            </div>

                            <PromptSection label={selected.promptZh ? "提示词 · 中文" : "提示词"} text={selected.promptZh || selected.prompt} onCopy={onCopy} copyLabel={copyLabel} />
                            {selected.promptZh && selected.prompt !== selected.promptZh ? <PromptSection label="提示词 · 原文" text={selected.prompt} onCopy={onCopy} copyLabel={copyLabel} /> : null}
                        </div>

                        <div className="inspiration-detail-footer">
                            <Button onClick={onClose}>关闭</Button>
                            <Button
                                type="primary"
                                icon={<ArrowUpRight className="size-4" />}
                                onClick={() => {
                                    setUsingPrompt(true);
                                    onClose();
                                    onUse(selected);
                                }}
                            >
                                {useLabel}
                            </Button>
                        </div>
                    </div>
                </div>
            ) : null}
        </AppModal>
    );
}

function DetailGallery({ item, onPosterError }: { item: CreationInspiration; onPosterError?: (url: string) => void }) {
    const [requestedIndex, setIndex] = useState(0);
    const images = [...new Set([item.image, ...(item.gallery ?? [])])];
    const index = Math.min(requestedIndex, images.length - 1);
    return (
        <>
            <InspirationCover key={images[index]} image={images[index]} onUnavailable={onPosterError} />
            {images.length > 1 && (
                <div className="inspiration-gallery-controls" aria-label="案例配图">
                    <Button size="small" disabled={index === 0} onClick={() => setIndex(index - 1)}>
                        上一张
                    </Button>
                    <span aria-live="polite">
                        {index + 1} / {images.length}
                    </span>
                    <Button size="small" disabled={index === images.length - 1} onClick={() => setIndex(index + 1)}>
                        下一张
                    </Button>
                </div>
            )}
        </>
    );
}

export function InspirationCover({ image, defer = false, onUnavailable }: { image: string; defer?: boolean; onUnavailable?: (url: string) => void }) {
    const imgRef = useRef<HTMLImageElement>(null);
    const [nearViewport, setNearViewport] = useState(false);
    const [failed, setFailed] = useState(false);
    const shouldLoad = !defer || nearViewport || typeof IntersectionObserver === "undefined";

    useEffect(() => {
        const target = imgRef.current;
        if (shouldLoad || !target) return;
        // Assign src near the card so the browser's larger native prefetch window
        // doesn't request distant covers before the user reaches them.
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    setNearViewport(true);
                    observer.disconnect();
                }
            },
            { rootMargin: "120px 0px" },
        );
        observer.observe(target);
        return () => observer.disconnect();
    }, [shouldLoad]);

    return failed ? (
        <MediaPlaceholder failed />
    ) : (
        <img
            ref={imgRef}
            src={shouldLoad ? image : undefined}
            alt=""
            loading={defer ? "lazy" : "eager"}
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => {
                setFailed(true);
                onUnavailable?.(image);
            }}
        />
    );
}

function PromptSection({ label, text, onCopy, copyLabel }: { label: string; text: string; onCopy: (text: string, label: string) => void; copyLabel: string }) {
    return (
        <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-medium text-foreground/58">{label}</h3>
                <Button size="small" icon={<Copy className="size-3.5" />} onClick={() => onCopy(text, label)}>
                    {copyLabel}
                </Button>
            </div>
            <div className="inspiration-prompt-block">{text}</div>
        </section>
    );
}
