// Native ES module. Import once, then use <motion-vapor-bloom></motion-vapor-bloom>.
// Localized capacity labels and percent are optional. Assign refreshUsage to read fresh data.
const tag = "motion-vapor-bloom";
if (typeof window !== "undefined" && window.customElements && !customElements.get(tag)) {
    const template = document.createElement("template");
    template.innerHTML = `<style>
        :host {
            --tone-1:#191a1e; --tone-2:#77b0ff; --tone-3:#efefef; --tone-4:#24252a;
            --tone-5:#141418; --tone-6:#4130ce; --tone-7:#fa99eb;
            display:block; min-width:0; width:100%; container-type:inline-size;
            font:inherit; color:var(--user-ink,var(--tone-3)); --surface:var(--user-surface,var(--tone-1));
            --edge:var(--user-border-strong,#525365); --accent:color-mix(in srgb,var(--tone-2) 46%,var(--tone-6));
        }
        :host([hidden]), [hidden] { display:none !important }
        *, *::before, *::after { box-sizing:border-box }
        .card { position:relative; isolation:isolate; display:grid; gap:7px; padding:9px 10px 8px;
            border:1px solid color-mix(in srgb,var(--edge) 78%,var(--tone-2)); border-radius:13px;
            background:linear-gradient(118deg,color-mix(in srgb,var(--surface) 91%,var(--tone-2)),var(--surface) 64%,color-mix(in srgb,var(--surface) 94%,var(--tone-7)));
            font-variant-numeric:tabular-nums; line-height:1.3; }
        .scan { position:absolute; z-index:1; inset:0; width:100%; border:0; border-radius:inherit; padding:0;
            background:transparent; cursor:pointer; touch-action:pan-y; -webkit-tap-highlight-color:transparent }
        .scan:disabled { cursor:wait }
        .scan:focus-visible, ::slotted(a:focus-visible) { outline:2px solid var(--user-accent,var(--tone-2)); outline-offset:2px }
        .head { display:flex; align-items:center; gap:8px; min-width:0; pointer-events:none }
        :host([has-manage]) .head { padding-inline-end:24px }
        .copy { min-width:0; overflow-wrap:anywhere }
        .status { display:grid; font-size:12px; font-weight:650 }
        .status span { grid-area:1 / 1 }
        .used { font-size:11px; color:var(--user-ink-muted, #c4c5cf) }
        .meta { display:flex; justify-content:space-between; flex-wrap:wrap; gap:2px 5px; font-size:10px; color:var(--user-ink-muted,#c4c5cf) }
        .meter { height:4px; overflow:hidden; border-radius:8px; background:color-mix(in srgb,var(--edge) 35%,transparent) }
        .fill { display:block; height:100%; width:100%; transform-origin:left; transform:scaleX(var(--fraction,0));
            background:linear-gradient(90deg,var(--accent),var(--tone-2)); border-radius:inherit }
        :host([tone="warn"]) .fill { background:#bf802a }
        :host([tone="critical"]) .fill { background:#d05e57 }
        .manage { position:absolute; z-index:2; inset-block-start:3px; inset-inline-end:3px }
        ::slotted(a) { display:grid; place-items:center; height:32px; width:32px; border-radius:8px;
            color:var(--user-ink-muted,#c4c5cf); text-decoration:none }
        ::slotted(a:hover) { color:var(--user-ink,var(--tone-3)); background:color-mix(in srgb,currentColor 9%,transparent) }
        .art { position:relative; flex:none; width:40px; height:34px; transform:translate(var(--dx,0px),var(--dy,0px)); user-select:none }
        .sheet { position:absolute; inset:6px 3px 3px 2px; border-radius:6px; transform-origin:22% 85%;
            transition:transform 300ms cubic-bezier(.2,.8,.2,1); border:1px solid rgb(255 255 255 / 44%) }
        .back { background:linear-gradient(115deg,var(--tone-6),var(--tone-7)); transform:translate(3px,-4px) rotate(7deg) }
        .middle { background:linear-gradient(125deg,var(--tone-2),#7372e8); transform:translate(1px,-2px) rotate(3deg) }
        .face { display:flex; gap:2px; justify-content:center; align-items:flex-end; padding:5px 3px;
            background:linear-gradient(140deg,var(--tone-4),#2c2961 70%,var(--tone-5)); box-shadow:0 2px 3px rgb(19 19 40 / 22%) }
        .col { display:grid; gap:2px; width:3px; color:var(--tone-2); opacity:.65 }
        .col:nth-child(3n + 2) { color:#bdadff } .col:nth-child(3n) { color:var(--tone-7) }
        .col i { height:3px; border-radius:.8px; background:currentColor }
        .fleck { position:absolute; top:10px; left:22px; width:3px; height:3px; border-radius:1px; background:var(--tone-7); opacity:0 }
        .fleck:nth-last-child(even) { background:var(--tone-2) }
        .card[data-phase=scanning] .back, .card[data-phase=idle] .scan:focus-visible ~ .head .back { transform:translate(3px,-4px) rotate(24deg) }
        .card[data-phase=scanning] .middle, .card[data-phase=idle] .scan:focus-visible ~ .head .middle { transform:translate(1px,-2px) rotate(12deg) }
        @media(hover:hover){
            .card[data-phase=idle] .scan:hover ~ .head .back { transform:translate(3px,-4px) rotate(24deg) }
            .card[data-phase=idle] .scan:hover ~ .head .middle { transform:translate(1px,-2px) rotate(12deg) }
        }
        .scan:active ~ .head .face { transform:translateY(2px) scale(.97) }
        :host([compact]) .card { padding:4px 0; justify-items:center; gap:0 }
        :host([compact]) .head { padding:0; min-height:40px }
        :host([compact]) .copy { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden; white-space:nowrap }
        :host([compact]) .meta { display:none }
        :host([compact]) .meter { width:70% }
        :host([compact]) .manage { position:relative; inset:auto } :host([compact]) ::slotted(a) { height:26px; width:36px }
        @media(prefers-reduced-motion:reduce){ .sheet { transition:none } .art { transform:none } }
    </style>
    <div class="card" data-phase="idle">
      <button class="scan" type="button"></button>
      <div class="head"><div class="art" aria-hidden="true"><span class="sheet back"></span><span class="sheet middle"></span>
        <span class="sheet face">${'<span class="col"><i></i><i></i><i></i></span>'.repeat(6)}</span>${'<i class="fleck"></i>'.repeat(4)}</div>
        <div class="copy"><span class="status" aria-live="polite" aria-atomic="true"><span aria-hidden="true"></span><span></span></span><span class="used"></span></div></div>
      <div class="meter" role="progressbar"><span class="fill"></span></div>
      <div class="meta"><span></span><span></span></div>
      <span class="manage"><slot name="manage"></slot></span>
    </div>`;

    class VaporBloom extends HTMLElement {
        static observedAttributes = ["used", "total", "remaining", "percent", "summary", "busy", "failed", "label-idle", "label-scanning", "label-complete", "label-error", "label-scan", "label-reset"];
        #card;
        #scan;
        #animations = new Set();
        #listeners;
        #observer;
        #motion;
        #visible = true;
        #run = 0;
        #drag;
        #dragged = false;

        constructor() {
            super();
            this.attachShadow({ mode: "open" }).append(template.content.cloneNode(true));
            this.#card = this.shadowRoot.querySelector(".card");
            this.#scan = this.shadowRoot.querySelector(".scan");
        }
        get value() {
            return this.#card.dataset.phase;
        }
        connectedCallback() {
            this.#listeners = new AbortController();
            const options = { signal: this.#listeners.signal };
            this.#motion = matchMedia("(prefers-reduced-motion: reduce)");
            this.#motion.addEventListener("change", this.#sync, options);
            document.addEventListener("visibilitychange", this.#sync, options);
            this.#visible = !("IntersectionObserver" in window);
            if (!this.#visible) {
                this.#observer = new IntersectionObserver(([entry]) => {
                    this.#visible = entry.isIntersecting;
                    this.#sync();
                });
                this.#observer.observe(this);
            }
            this.#scan.addEventListener(
                "click",
                (event) => {
                    if (this.#dragged && (event.detail || event.pointerType)) return;
                    if (this.value === "scanning" || this.value === "complete") this.#reset();
                    else void this.#start();
                },
                options,
            );
            this.#scan.addEventListener(
                "pointerdown",
                (e) => {
                    if (!e.isPrimary || e.button !== 0) return;
                    this.#dragged = false;
                    this.#drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
                    this.#scan.setPointerCapture(e.pointerId);
                },
                options,
            );
            this.#scan.addEventListener(
                "pointermove",
                (e) => {
                    if (this.#drag?.id !== e.pointerId) return;
                    const x = e.clientX - this.#drag.x,
                        y = e.clientY - this.#drag.y;
                    if (Math.hypot(x, y) > 6) this.#dragged = true;
                    this.#card.style.setProperty("--dx", Math.max(-7, Math.min(7, x)) + "px");
                    this.#card.style.setProperty("--dy", Math.max(-4, Math.min(4, y)) + "px");
                },
                options,
            );
            for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
                this.#scan.addEventListener(
                    event,
                    (e) => {
                        if (e.pointerId === this.#drag?.id) this.#endDrag();
                    },
                    options,
                );
            }
            this.#render();
        }
        disconnectedCallback() {
            this.#run++;
            this.#listeners.abort();
            this.#observer?.disconnect();
            this.#cancelAnimations();
            this.#endDrag();
            this.#card.dataset.phase = "idle";
        }
        attributeChangedCallback() {
            if (this.isConnected) this.#render();
        }
        #endDrag() {
            this.#drag = null;
            this.#card.style.removeProperty("--dx");
            this.#card.style.removeProperty("--dy");
        }
        #sync = () => {
            for (const a of this.#animations) {
                if (this.#motion.matches) a.finish();
                else if (!this.#visible || document.hidden) a.pause();
                else a.play();
            }
        };
        #animate(node, frames, timing) {
            if (this.#motion.matches) return;
            const a = node.animate(frames, timing);
            this.#animations.add(a);
            if (!this.#visible || document.hidden) a.pause();
            a.finished.then(
                () => this.#animations.delete(a),
                () => this.#animations.delete(a),
            );
            return a;
        }
        #cancelAnimations() {
            for (const a of this.#animations) a.cancel();
            this.#animations.clear();
        }
        #phase(value) {
            this.#card.dataset.phase = value;
            this.#render();
            this.dispatchEvent(new CustomEvent("change", { detail: { value }, bubbles: true, composed: true }));
        }
        #reset() {
            this.#run++;
            this.#cancelAnimations();
            this.#phase("idle");
        }
        async #start() {
            const run = ++this.#run;
            this.#phase("scanning");
            if (run !== this.#run || !this.isConnected) return;
            const columns = [...this.#card.querySelectorAll(".col")];
            const flecks = [...this.#card.querySelectorAll(".fleck")];
            const sweeps = columns.map((col, i) => this.#animate(col, [{ opacity: 0.35 }, { opacity: 1, offset: 0.45 }, { opacity: 0.65 }], { duration: 460, delay: i * 90 }));
            const scatter = flecks.map((fleck, i) =>
                this.#animate(
                    fleck,
                    [
                        { opacity: 0, transform: "translate(0,0)" },
                        { opacity: 1, offset: 0.28 },
                        { opacity: 0, transform: `translate(${9 + i * 3}px,${(i - 2) * 6}px) rotate(70deg)` },
                    ],
                    { duration: 430, delay: 650 + i * 45, easing: "ease-out" },
                ),
            );
            try {
                await Promise.all([this.refreshUsage?.(), ...[...sweeps, ...scatter].map((a) => a?.finished)]);
                if (run === this.#run) this.#phase("complete");
            } catch {
                if (run === this.#run) {
                    this.#cancelAnimations();
                    this.#phase("error");
                }
            }
        }
        #render() {
            const attr = (name) => this.getAttribute(name) || "";
            const label = (name, fallback) => attr("label-" + name) || fallback;
            const phase = this.value;
            const failed = phase === "error" || (phase === "idle" && this.hasAttribute("failed"));
            const title = phase === "scanning" ? label("scanning", "正在扫描") : failed ? label("error", "扫描失败") : phase === "complete" ? label("complete", "扫描完成") : label("idle", "存储空间");
            const status = this.#card.querySelector(".status");
            const [old, next] = status.children;
            if (next.textContent !== title) {
                const previous = next.textContent;
                old.textContent = previous;
                old.style.opacity = 0;
                next.textContent = title;
                if (previous && this.#motion && !this.#motion.matches) {
                    for (const a of [...old.getAnimations(), ...next.getAnimations()]) a.cancel();
                    this.#animate(old, [{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-out" });
                    this.#animate(
                        next,
                        [
                            { opacity: 0, transform: "translateY(2px)" },
                            { opacity: 0, offset: 0.3 },
                            { opacity: 1, transform: "translateY(0)" },
                        ],
                        { duration: 400, easing: "ease-out" },
                    );
                }
            }
            const action = phase === "scanning" || phase === "complete" ? label("reset", "复位") : label("scan", "扫描存储空间");
            this.#scan.disabled = this.hasAttribute("busy") && phase === "idle";
            this.#scan.setAttribute("aria-label", [action, attr("summary")].filter(Boolean).join(" · "));
            this.#scan.title = this.#scan.getAttribute("aria-label");
            this.#card.querySelector(".used").textContent = attr("used");
            const meta = this.#card.querySelector(".meta");
            meta.hidden = !attr("total") && !attr("remaining");
            meta.firstElementChild.textContent = attr("total");
            meta.lastElementChild.textContent = attr("remaining");
            const meter = this.#card.querySelector(".meter");
            const p = Number(attr("percent"));
            meter.hidden = !attr("percent") || !Number.isFinite(p);
            if (!meter.hidden) {
                const percent = Math.min(100, Math.max(0, p));
                meter.setAttribute("aria-label", label("idle", "存储空间"));
                meter.setAttribute("aria-valuenow", String(percent));
                meter.setAttribute("aria-valuetext", attr("summary") || percent + "%");
                meter.style.setProperty("--fraction", String(percent / 100));
            }
        }
    }
    customElements.define(tag, VaporBloom);
}
