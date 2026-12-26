import { SwitchSpaceIcon } from "@/components/icons/workbench-actions";
import { useQuery } from "@tanstack/react-query";
import { UsersRound } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation } from "react-router";
import { useSpaceCreditOverview } from "@/hooks/use-space-credit-overview";
import { teamIdFromPath, teamKeys } from "@/lib/team-query-keys";
import { listTeams } from "@/services/api/teams";
import { useUserStore } from "@/stores/use-user-store";
import { openSpaceDirectory } from "./team-space-directory";

export function TeamSpaceSwitcher({ collapsed, onNavigate, personalMark }: { collapsed: boolean; onNavigate: () => void; personalMark: ReactNode }) {
    const userId = useUserStore((state) => state.user?.id || "");
    const creditsEnabled = useUserStore((state) => state.features.creditsEnabled);
    const { pathname } = useLocation();
    const teamId = teamIdFromPath(pathname);
    const overview = useSpaceCreditOverview();
    const list = useQuery({ queryKey: teamKeys.list(userId), queryFn: ({ signal }) => listTeams(signal), enabled: Boolean(userId && teamId) && !creditsEnabled, staleTime: 15_000 });
    const team = creditsEnabled ? !overview.isError && overview.data?.spaces.find((space) => space.teamId === teamId) : !list.isError && list.data?.find((space) => space.id === teamId);
    const label = teamId ? (team && team.name) || "团队空间" : "个人空间";
    return (
        <button
            type="button"
            className="app-workspace-sidebar-brand-button min-w-0"
            aria-label={`切换空间：${label}`}
            aria-haspopup="dialog"
            title={team && team.parentName ? `${team.parentName} / ${label}` : label}
            onClick={() => {
                onNavigate();
                openSpaceDirectory();
            }}
        >
            {teamId ? (
                <span className="space-directory-icon">
                    <UsersRound strokeWidth={1.65} aria-hidden />
                </span>
            ) : (
                personalMark
            )}
            {!collapsed ? (
                <>
                    <span className="truncate font-medium">{label}</span>
                    <SwitchSpaceIcon className="ml-auto size-3.5 shrink-0 opacity-45" aria-hidden />
                </>
            ) : null}
        </button>
    );
}
