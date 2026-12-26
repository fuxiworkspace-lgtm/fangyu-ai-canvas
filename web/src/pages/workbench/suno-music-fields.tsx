export type SunoDraft = {
    mode: "simple" | "advanced" | "agent";
    instrumental: boolean;
    lyrics: string;
    tags: string;
    title: string;
    duration: string;
    bpm?: string;
};

export const emptySunoDraft: SunoDraft = { mode: "simple", instrumental: false, lyrics: "", tags: "", title: "", duration: "" };

export function sunoSubmission(draft: SunoDraft, description: string, aladfar: boolean): { options: Record<string, unknown>; prompt: string; title: string; issue?: string } {
    const { mode, instrumental } = draft;
    const options: Record<string, unknown> = { mode, instrumental };
    const lyrics = instrumental ? "" : draft.lyrics.trim();
    const tempo = draft.bpm?.trim() ? `速度约 ${draft.bpm.trim()} BPM` : "";
    const descriptionAsStyle = mode === "advanced" && (!aladfar || (instrumental && !draft.tags.trim()));
    const tags = [descriptionAsStyle ? description : "", draft.tags.trim(), tempo].filter(Boolean).join("，");
    const title = draft.title.trim();
    if (mode !== "simple" && Array.from(tags).length > 1000) return { options, prompt: "", title, issue: "风格内容超过 1000 字，请缩短描述、风格或节拍提示。" };
    if (mode === "agent" && !aladfar) return { options, prompt: "", title, issue: "当前型号不支持创作助手，请切换创作模式。" };
    if (mode === "advanced") {
        if (lyrics) options.lyrics = lyrics;
        if (tags) options.tags = tags;
        if (title) options.title = title;
        if (aladfar && draft.duration) options.duration = Number(draft.duration);
        if (aladfar && description) options.prompt = description;
        const prompt = lyrics || (instrumental ? tags : "");
        return { options, prompt, title, ...(!prompt ? { issue: instrumental ? "请填写音乐风格。" : "自填歌词模式需要歌词，也可以切换到描述创作。" } : {}) };
    }
    if (mode === "agent") {
        if (lyrics) options.attached_lyrics = lyrics;
        if (tags) options.attached_styles = tags;
    }
    const simpleDescription = [description, draft.tags.trim()].filter(Boolean).join("\n");
    const prompt = mode === "simple" && simpleDescription ? [simpleDescription, tempo].filter(Boolean).join("\n") : description;
    if (Array.from(prompt).length > 5000) return { options, prompt: "", title: "", issue: "音乐描述和节拍提示合计最多 5000 字。" };
    return { options, prompt, title: mode === "simple" ? title : "" };
}

export function SunoMusicFields({ draft, aladfar, change, onWriteLyrics }: { draft: SunoDraft; aladfar: boolean; change: (values: Partial<SunoDraft>) => void; onWriteLyrics: () => void }) {
    return (
        <>
            {!draft.instrumental && (
                <div className="fz-music-tool">
                    <div className="fz-audio-caption">
                        <label htmlFor="fz-song-lyrics">{draft.mode === "agent" ? "参考歌词（可选）" : "歌词"}</label>
                        {!draft.instrumental && (
                            <button type="button" className="fz-music-secondary" onClick={onWriteLyrics}>
                                帮我写歌词
                            </button>
                        )}
                    </div>
                    <textarea
                        id="fz-song-lyrics"
                        maxLength={5000}
                        value={draft.mode === "simple" ? "" : draft.lyrics}
                        placeholder={draft.mode === "simple" ? "留空即按音乐描述创作，填入歌词后进入自填歌词模式" : "[Verse]\n[Chorus]"}
                        onChange={(e) => change({ lyrics: e.target.value, ...(draft.mode === "simple" ? { mode: "advanced" } : {}) })}
                    />
                </div>
            )}
            <label className="fz-music-instrumental">
                纯音乐
                <input type="checkbox" role="switch" checked={draft.instrumental} onChange={(e) => change({ instrumental: e.target.checked })} />
            </label>
            <div className="fz-audio-fields">
                <label>
                    节拍 BPM（风格提示）
                    <input type="number" min={30} max={300} step={1} value={draft.bpm || ""} onChange={(e) => change({ bpm: e.target.value })} placeholder="自动，例如 108" />
                </label>
                <label>
                    目标时长（秒）
                    <input
                        type="number"
                        min={10}
                        max={360}
                        step={1}
                        disabled={!aladfar || (draft.mode !== "advanced" && !draft.instrumental)}
                        placeholder={!aladfar ? "由模型决定" : draft.mode === "advanced" || draft.instrumental ? "自动，10–360 秒" : "自填歌词或纯音乐可选"}
                        value={aladfar && draft.mode === "advanced" ? draft.duration : ""}
                        onChange={(e) => change({ duration: e.target.value, mode: "advanced" })}
                    />
                </label>
            </div>
            <details className="fz-music-settings">
                <summary>创作模式、标题与风格</summary>
                <label>
                    创作模式
                    <select value={draft.mode} onChange={(e) => change({ mode: e.target.value as SunoDraft["mode"] })}>
                        <option value="simple">描述创作</option>
                        <option value="advanced">填写歌词与风格</option>
                        {aladfar && <option value="agent">创作助手</option>}
                    </select>
                </label>
                <label>
                    {draft.mode === "agent" ? "参考风格（可选）" : "音乐风格"}
                    <input maxLength={1000} value={draft.tags} onChange={(e) => change({ tags: e.target.value })} placeholder="曲风、乐器或人声特点" />
                </label>
                {draft.mode !== "agent" && (
                    <label>
                        {draft.mode === "simple" ? "作品名称（保存到本次创作）" : "歌名（可选）"}
                        <input maxLength={100} value={draft.title} onChange={(e) => change({ title: e.target.value })} />
                    </label>
                )}
            </details>
        </>
    );
}
