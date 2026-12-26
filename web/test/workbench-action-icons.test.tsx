import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Window } from "happy-dom";
import * as icons from "../src/components/icons/workbench-actions";
import definitions from "../src/components/icons/fangyu/actions.json";
import { attach } from "../src/components/icons/fangyu/line-motion";

test("all approved workbench icons render distinct drawings, animate their own layers and reset", () => {
    const dom = new Window();
    try {
        const entries = Object.entries(icons);
        expect(entries).toHaveLength(32);
        dom.document.body.innerHTML = renderToStaticMarkup(
            <>
                {entries.map(([name, Icon]) => (
                    <Icon key={name} size={18} />
                ))}
            </>,
        );
        const rendered = Array.from(dom.document.querySelectorAll("svg"));
        expect(rendered.map((svg) => svg.getAttribute("data-fz-action-icon")).sort()).toEqual(Object.keys(definitions).sort());
        for (const svg of rendered) {
            const name = svg.getAttribute("data-fz-action-icon") as keyof typeof definitions;
            expect(svg.getAttribute("aria-hidden")).toBe("true");
            expect(svg.getAttribute("width")).toBe("18");
            const player = attach(svg as unknown as SVGSVGElement, definitions[name].fx);
            player.reset();
            const resting = svg.innerHTML;
            player.at(player.length * 0.23);
            expect(svg.innerHTML).not.toBe(resting);
            player.reset();
            expect(svg.innerHTML).toBe(resting);
        }
    } finally {
        dom.happyDOM.abort();
    }
});

test("two instances of the same drawing have independent SVG masks", () => {
    const html = renderToStaticMarkup(
        <>
            <icons.OfficialLibraryIcon />
            <icons.OfficialLibraryIcon />
        </>,
    );
    const maskIds = Array.from(html.matchAll(/<mask id="([^"]+)"/g), (match) => match[1]);
    expect(maskIds.length).toBeGreaterThanOrEqual(2);
    expect(new Set(maskIds).size).toBe(maskIds.length);
    for (const id of maskIds) expect(html).toContain("url(#" + id + ")");
    expect(html).not.toContain("__K__");
});
