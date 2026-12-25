import { useState } from "react";
import { ModelTags } from "@/components/model-tags";
import { AppModal } from "@/components/ui/product/app-modal";
import type { ChannelModel } from "@/services/api/wallet";

export function ChannelModelDetailsCell({ modelKey, description, upstreamDetails, tags = [] }: Pick<ChannelModel, "modelKey" | "description" | "upstreamDetails" | "tags">) {
    const [open, setOpen] = useState(false);
    if (!description && !upstreamDetails && !tags.length) return <span className="text-foreground/45">—</span>;

    return (
        <>
            <div className="admin-channel-model-details">
                {description && <div className="line-clamp-2 text-xs text-foreground/65">{description}</div>}
                {tags.length > 0 && (
                    <div className="flex min-w-0 items-center gap-1">
                        <ModelTags tags={tags.slice(0, 2)} />
                        {tags.length > 2 && <span className="shrink-0 text-xs text-foreground/55">+{tags.length - 2}</span>}
                    </div>
                )}
                <button type="button" className="admin-channel-model-details-link" onClick={() => setOpen(true)} aria-label={`查看 ${modelKey} 的完整说明`}>
                    查看完整说明
                </button>
            </div>
            {open && (
                <AppModal open centered title={`模型说明 · ${modelKey}`} width={760} footer={null} onCancel={() => setOpen(false)} rootClassName="admin-modal-root">
                    <section className="admin-channel-model-detail-document" aria-label="模型说明正文" tabIndex={0}>
                        {description && <p>{description}</p>}
                        <ModelTags tags={tags} />
                        {upstreamDetails && (
                            <>
                                <h3>上游规格与调用资料</h3>
                                <div className="whitespace-pre-wrap">{upstreamDetails}</div>
                            </>
                        )}
                    </section>
                </AppModal>
            )}
        </>
    );
}
