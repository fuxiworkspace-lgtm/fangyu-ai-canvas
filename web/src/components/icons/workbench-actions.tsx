import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef } from "react";
import type { LucideProps } from "lucide-react";
import definitions from "./fangyu/actions.json";
import { attach } from "./fangyu/line-motion";

// Only the approved outline drawings are bundled. The mask IDs must be unique per instance.
function actionIcon(name: keyof typeof definitions) {
    const definition = definitions[name];
    const Icon = forwardRef<SVGSVGElement, LucideProps>(function ActionIcon({ size = 24, strokeWidth: _stroke, absoluteStrokeWidth: _absolute, ...props }, ref) {
        const svg = useRef<SVGSVGElement>(null);
        const id = useId();
        const markup = useMemo(() => ({ __html: definition.svg.replaceAll("__K__", "fz-" + id.replace(/[^a-zA-Z0-9_-]/g, "")) }), [id]);
        useImperativeHandle(ref, () => svg.current!, []);
        useEffect(() => {
            const node = svg.current!;
            const control = node.closest<HTMLElement>('button,a,label,[role="button"],[role="radio"],[role="tab"],[role="option"],[tabindex="0"],.ant-select') ?? node;
            const view = node.ownerDocument.defaultView;
            if (!view?.matchMedia || !view.requestAnimationFrame) return;
            const media = view.matchMedia("(prefers-reduced-motion: reduce)");
            let frame = 0;
            let player: ReturnType<typeof attach> | undefined;
            const stop = () => {
                view.cancelAnimationFrame(frame);
                frame = 0;
                player?.reset();
            };
            const play = () => {
                if (frame || media.matches || control.matches(':disabled,[aria-disabled="true"],.ant-select-disabled') || (control.tagName === "LABEL" && control.querySelector(":disabled"))) return;
                player ??= attach(node, definition.fx);
                const start = view.performance.now();
                const step = (now: number) => {
                    const elapsed = now - start;
                    if (elapsed >= player!.length) return stop();
                    player!.at(elapsed);
                    frame = view.requestAnimationFrame(step);
                };
                frame = view.requestAnimationFrame(step);
            };
            const enter = (event: Event) => {
                if ((event as PointerEvent).pointerType === "mouse") play();
            };
            const press = (event: Event) => {
                if ((event as PointerEvent).pointerType !== "mouse") play();
            };
            const focus = (event: Event) => {
                if (event.target instanceof Element && event.target.matches(":focus-visible")) play();
            };
            control.addEventListener("pointerenter", enter);
            control.addEventListener("pointerdown", press);
            control.addEventListener("focusin", focus);
            media.addEventListener("change", stop);
            return () => {
                stop();
                control.removeEventListener("pointerenter", enter);
                control.removeEventListener("pointerdown", press);
                control.removeEventListener("focusin", focus);
                media.removeEventListener("change", stop);
            };
        }, []);
        return <svg ref={svg} width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false" {...props} data-fz-action-icon={name} dangerouslySetInnerHTML={markup} />;
    });
    Icon.displayName = "WorkbenchAction(" + name + ")";
    return Icon;
}

export const TalkIcon = actionIcon("message-square");
export const InspirationIcon = actionIcon("lightbulb");
export const UploadAssetIcon = actionIcon("upload");
export const OfficialLibraryIcon = actionIcon("library");
export const NewCanvasIcon = actionIcon("circle-plus");
export const ImportCanvasIcon = actionIcon("import");
export const MembersIcon = actionIcon("users");
export const TeamWalletIcon = actionIcon("wallet");
export const NovelIcon = actionIcon("book-open");
export const PasteScriptIcon = actionIcon("clipboard-paste");
export const EnqueueIcon = actionIcon("list-ordered");
export const RetryFailedIcon = actionIcon("rotate-ccw");
export const ShotTemplateIcon = actionIcon("clapperboard");
export const RedrawIcon = actionIcon("paintbrush");
export const ProductAssetsIcon = actionIcon("shopping-bag");
export const VisualDirectionIcon = actionIcon("palette");
export const ApprovePlanIcon = actionIcon("clipboard-check");
export const ExportWorksIcon = actionIcon("export");
export const SceneTemplateIcon = actionIcon("gallery-view");
export const MotionReferenceIcon = actionIcon("file-video");
export const SpeechIcon = actionIcon("volume");
export const MusicIcon = actionIcon("music");
export const CompareIcon = actionIcon("columns");
export const DownloadFilmIcon = actionIcon("download");
export const InstallSkillIcon = actionIcon("package");
export const FavoriteSkillIcon = actionIcon("bookmark");
export const TaskFilterIcon = actionIcon("filter");
export const DetailsIcon = actionIcon("info");
export const SourceLinkIcon = actionIcon("link");
export const DeviceIcon = actionIcon("desktop");
export const SwitchSpaceIcon = actionIcon("arrow-left-right");
export const CapacityIcon = actionIcon("hard-drive");
export const PortraitScanIcon = actionIcon("scan-face");
export const FourViewGridIcon = actionIcon("grid");
export const VoiceprintIcon = actionIcon("audio-lines");
export const EditPencilIcon = actionIcon("pencil");
