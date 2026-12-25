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

export function sunoSubmission(draft: SunoDraft, description: string, aladfar: boolean) {
    const { mode, instrumental } = draft;
    const options: Record<string, unknown> = { mode, instrumental };
    const lyrics = draft.lyrics.trim();
    const tempo = draft.bpm?.trim() ? `速度约 ${draft.bpm.trim()} BPM` : "";
    const tags = [draft.tags.trim(), tempo].filter(Boolean).join("，").slice(0, 1000);
    const title = draft.title.trim();
    if (mode === "advanced") {
        if (lyrics) options.lyrics = lyrics;
        if (tags) options.tags = tags;
        if (title) options.title = title;
        if (aladfar && draft.duration) options.duration = Number(draft.duration);
        if (aladfar && description) options.prompt = description;
        return { options, prompt: lyrics || (instrumental ? tags : ""), title };
    }
    if (mode === "agent") {
        if (lyrics) options.attached_lyrics = lyrics;
        if (tags) options.attached_styles = tags;
    }
    return { options, prompt: mode === "simple" && description && tempo ? `${description.slice(0, 5000 - tempo.length - 1)}\n${tempo}` : description, title: "" };
}

export function SunoMusicFields({ draft, aladfar, change, onWriteLyrics }: { draft: SunoDraft; aladfar: boolean; change: (values: Partial<SunoDraft>) => void; onWriteLyrics: () => void }) {
    return (
        <>
            <div className="fz-audio-fields">
                <label>
                    创作模式
                    <select value={draft.mode} onChange={(e) => change({ mode: e.target.value as SunoDraft["mode"] })}>
                        <option value="simple">描述创作</option>
                        <option value="advanced">填写歌词与风格</option>
                        {aladfar && <option value="agent">创作助手</option>}
                    </select>
                </label>
                <label>
                    演唱方式
                    <select value={draft.instrumental ? "instrumental" : "vocal"} onChange={(e) => change({ instrumental: e.target.value === "instrumental" })}>
                        <option value="vocal">有人声</option>
                        <option value="instrumental">纯音乐</option>
                    </select>
                </label>
            </div>
            <label>
                节拍 BPM（提示，可选）
                <input type="number" min={30} max={300} step={1} value={draft.bpm || ""} onChange={(e) => change({ bpm: e.target.value })} placeholder="自动，例如 108" />
            </label>
            {!draft.instrumental || draft.mode !== "simple" ? (
                <div className="fz-music-tool">
                    <div className="fz-audio-caption">
                        <label htmlFor="fz-song-lyrics">{draft.mode === "agent" ? "参考歌词（可选）" : draft.instrumental ? "歌词（可选）" : "歌词"}</label>
                        {!draft.instrumental && (
                            <button type="button" className="fz-music-secondary" onClick={onWriteLyrics}>
                                帮我写歌词
                            </button>
                        )}
                    </div>
                    <textarea
                        id="fz-song-lyrics"
                        maxLength={5000}
                        value={draft.lyrics}
                        placeholder={draft.mode === "simple" ? "留空即按音乐描述创作，填入歌词后进入自填歌词模式" : "[Verse]\n[Chorus]"}
                        onChange={(e) => change({ lyrics: e.target.value, ...(draft.mode === "simple" ? { mode: "advanced" } : {}) })}
                    />
                </div>
            ) : null}
            {draft.mode !== "simple" && (
                <details className="fz-music-settings" open={draft.instrumental || undefined}>
                    <summary>标题、风格与时长</summary>
                    <label>
                        {draft.mode === "agent" ? "参考风格（可选）" : "音乐风格"}
                        <input maxLength={1000} value={draft.tags} onChange={(e) => change({ tags: e.target.value })} placeholder="曲风、乐器或人声特点" />
                    </label>
                    {draft.mode === "advanced" && (
                        <div className="fz-audio-fields">
                            <label>
                                歌名（可选）
                                <input maxLength={100} value={draft.title} onChange={(e) => change({ title: e.target.value })} />
                            </label>
                            {aladfar && (
                                <label>
                                    目标时长（秒）
                                    <input type="number" min={10} max={360} step={1} placeholder="自动" value={draft.duration} onChange={(e) => change({ duration: e.target.value })} />
                                </label>
                            )}
                        </div>
                    )}
                </details>
            )}
        </>
    );
}
