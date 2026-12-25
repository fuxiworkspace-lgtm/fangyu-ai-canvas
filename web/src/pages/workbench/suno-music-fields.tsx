export type SunoDraft = {
    mode: "simple" | "advanced" | "agent";
    instrumental: boolean;
    lyrics: string;
    tags: string;
    title: string;
    duration: string;
};

export const emptySunoDraft: SunoDraft = { mode: "simple", instrumental: false, lyrics: "", tags: "", title: "", duration: "" };

export function sunoSubmission(draft: SunoDraft, description: string, aladfar: boolean) {
    const { mode, instrumental } = draft;
    const options: Record<string, unknown> = { mode, instrumental };
    const lyrics = draft.lyrics.trim();
    const tags = draft.tags.trim();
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
    return { options, prompt: description, title: "" };
}

export function SunoMusicFields({ draft, aladfar, change }: { draft: SunoDraft; aladfar: boolean; change: (values: Partial<SunoDraft>) => void }) {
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
            {draft.mode !== "simple" && (
                <>
                    <label>
                        {draft.mode === "agent" ? "参考歌词（可选）" : draft.instrumental ? "歌词（可选）" : "歌词"}
                        <textarea maxLength={5000} value={draft.lyrics} onChange={(e) => change({ lyrics: e.target.value })} />
                    </label>
                    <label>
                        {draft.mode === "agent" ? "参考风格（可选）" : "音乐风格"}
                        <input maxLength={1000} value={draft.tags} onChange={(e) => change({ tags: e.target.value })} placeholder="曲风、乐器或人声特点" />
                    </label>
                </>
            )}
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
        </>
    );
}
