import { Button } from "antd";
import { Image as ImageIcon, Info } from "lucide-react";
import { useTranslation } from "react-i18next";

import { CachedResourceImage } from "@/components/cached-resource-image";
import { assetCategoryLabel } from "@/lib/asset-category";
import type { OfficialAsset } from "@/services/api/official-assets";
import { resourceFileUrl } from "@/services/api/resources";
import { AssetLibraryCard } from "./asset-library-card";
import { AudioWaveArt } from "./asset-rich-cover";

export function OfficialAssetCard({ item, importing, onImport, actionLabel, disabled = false }: { item: OfficialAsset; importing: boolean; onImport: () => void; actionLabel: string; disabled?: boolean }) {
    const { t } = useTranslation();
    return (
        <AssetLibraryCard className="asset-picker-card relative">
            <div className="assets-cover asset-picker-card-media">
                {item.mediaType === "audio" ? (
                    <AudioWaveArt seed={item.id} />
                ) : item.mediaType === "video" ? (
                    <video src={resourceFileUrl(item.resourceId)} aria-label={item.title} controls playsInline preload="metadata" className="size-full object-contain" />
                ) : (
                    <CachedResourceImage
                        eager
                        storageKey={item.coverStorageKey}
                        alt={item.title}
                        decoding="async"
                        fallback={
                            <div className="assets-cover-fallback">
                                <ImageIcon />
                            </div>
                        }
                    />
                )}
                <span className="assets-cover-vignette" aria-hidden="true" />
                <span className="assets-cover-badges">
                    <span className="assets-cover-badge is-kind">{t("library.assets.official.mediaLabel", { kind: t(`library.assets.kind.${item.mediaType}`) })}</span>
                </span>
            </div>
            <div className="asset-picker-card-copy">
                <strong>{item.title}</strong>
                <span>
                    {item.browseTopic ? t(`library.assets.official.topics.${item.browseTopic}`) : assetCategoryLabel(item.category)}
                    {item.sourceName ? ` · ${item.sourceName}` : ""}
                </span>
                {item.licenseNote || item.usageNote ? (
                    <span className="flex items-center gap-1">
                        <Info className="size-3" />
                        {item.licenseNote || item.usageNote}
                    </span>
                ) : null}
            </div>
            {item.mediaType === "audio" ? <audio controls preload="none" aria-label={item.title} src={resourceFileUrl(item.resourceId)} className="w-full px-2 pb-1" /> : null}
            {item.description ? (
                <details className="px-3 pb-2 text-xs">
                    <summary className="cursor-pointer">{t("library.assets.official.details")}</summary>
                    <p className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap select-text">{item.description}</p>
                </details>
            ) : null}
            <div className="flex gap-2 px-3 pb-3">
                <Button type="primary" size="small" disabled={disabled} loading={importing} onClick={onImport}>
                    {actionLabel}
                </Button>
            </div>
        </AssetLibraryCard>
    );
}
