import { CapacityIcon } from "@/components/icons/workbench-actions";
import { createElement, useCallback } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";

import "@/components/ui/motion-vapor-bloom.js";
import { useAccountFileStorageUsage } from "@/hooks/use-account-file-storage-usage";
import { accountStorageMeter, accountStorageStateMessage } from "@/lib/account-storage-usage";
import { preloadWorkspaceRoute } from "@/lib/workspace-route-modules";

export function WorkspaceSidebarStorageMeter({ collapsed }: { collapsed: boolean }) {
    const { t } = useTranslation();
    const query = useAccountFileStorageUsage();
    const { refetch } = query;
    const bindRefresh = useCallback(
        (card: (HTMLElement & { refreshUsage?: () => Promise<unknown> }) | null) => {
            if (!card) return;
            card.refreshUsage = () => refetch({ cancelRefetch: false, throwOnError: true });
            return () => {
                delete card.refreshUsage;
            };
        },
        [refetch],
    );
    const meter = accountStorageMeter(query.data);
    const usedText = query.data ? t("account.layout.storage.used", { size: meter.usedLabel }) : query.isError ? t("account.layout.storage.unavailable") : t("account.layout.storage.counting");
    const remainingText = query.data ? t("account.layout.storage.remaining", { size: meter.remainingLabel }) : "";
    const totalText = query.data ? t("account.layout.storage.total", { size: meter.totalLabel }) : "";
    const summary = query.data ? t("account.layout.storage.summary", { used: usedText, remaining: remainingText, total: totalText }) : usedText;
    const warning = meter.state === "read_only" ? t("account.layout.storage.readOnly") : meter.state === "grace" ? t("account.layout.storage.over") : meter.full ? t("account.layout.storage.full") : "";
    const stateMessage = accountStorageStateMessage(meter);
    const manage = t("account.layout.storage.manage");
    return createElement(
        "motion-vapor-bloom",
        {
            ref: bindRefresh,
            compact: collapsed ? "" : undefined,
            "has-manage": "",
            used: usedText,
            total: totalText,
            remaining: warning || remainingText,
            percent: query.data ? String(meter.percent) : undefined,
            summary: stateMessage ? t("account.layout.storage.titleWithState", { summary, state: stateMessage }) : t("account.layout.storage.title", { summary }),
            tone: meter.state === "ok" ? meter.tone : "critical",
            busy: query.isPending && !query.data ? "" : undefined,
            failed: query.isError ? "" : undefined,
            "label-idle": t("account.layout.storage.cardTitle"),
            "label-scanning": t("account.layout.storage.scanning"),
            "label-complete": t("account.layout.storage.scanDone"),
            "label-error": t("account.layout.storage.scanError"),
            "label-scan": query.isError ? t("account.layout.storage.retryLabel") : t("account.layout.storage.scan"),
            "label-reset": t("account.layout.storage.scanReset"),
        },
        <Link slot="manage" to="/assets" title={manage} aria-label={manage} onFocus={() => preloadWorkspaceRoute("/assets")} onPointerEnter={() => preloadWorkspaceRoute("/assets")}>
            <CapacityIcon size={16} aria-hidden="true" />
        </Link>,
    );
}
