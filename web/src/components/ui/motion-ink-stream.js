// Import this module, then use <motion-ink-stream text="…" pace="155"></motion-ink-stream>.
const defaultText = "Under a silver sky, the quiet city slowly comes to life.";
const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "word" }) : null;
const reveal = [
    { opacity: 0, transform: "translateY(5px)", filter: "blur(3px)" },
    { opacity: 1, transform: "translateY(0)", filter: "blur(0)" },
];

function segments(text) {
    if (segmenter) return Array.from(segmenter.segment(text), (part) => part.segment);
    return text.match(/\s+|\p{Script=Han}|[\p{L}\p{M}\p{N}]+|[^\s]/gu) ?? [];
}

if (typeof window !== "undefined" && window.customElements && !customElements.get("motion-ink-stream")) {
    const template = document.createElement("template");
    template.innerHTML = `<style>
        :host { display:block; position:relative; container-type:inline-size; min-inline-size:0; }
        :host([hidden]) { display:none; }
        .line { display:block; color:var(--ink-stream-color,#333); text-align:center; white-space:pre-wrap;
            font-family:Georgia,"Songti SC","Noto Serif CJK SC",serif; font-style:italic; font-weight:inherit;
            font-size:var(--ink-stream-size,clamp(22px,6cqi,30px)); line-height:1.4; letter-spacing:0; }
        .word { display:inline-block; max-inline-size:100%; overflow-wrap:anywhere; vertical-align:baseline; }
        .waiting .word { opacity:0; }
        .accessible { position:absolute; width:1px; height:1px; clip-path:inset(50%); overflow:hidden;
            white-space:nowrap; user-select:none; }
    </style><span class="accessible"></span><span class="line" aria-hidden="true"></span>`;

    class MotionInkStream extends HTMLElement {
        static observedAttributes = ["text", "pace"];
        #line;
        #words = [];
        #animations = [];
        #observer;
        #listeners;
        #motion;
        #visible = false;
        #phase = "idle";

        constructor() {
            super();
            this.attachShadow({ mode: "open" }).append(template.content.cloneNode(true));
            this.#line = this.shadowRoot.querySelector(".line");
        }

        get text() {
            return this.getAttribute("text") ?? defaultText;
        }
        set text(value) {
            this.setAttribute("text", value);
        }
        get pace() {
            const raw = this.getAttribute("pace")?.trim();
            const value = Number(raw);
            return raw && Number.isFinite(value) && value >= 0 ? value : 155;
        }
        set pace(value) {
            this.setAttribute("pace", value);
        }

        connectedCallback() {
            this.#listeners = new AbortController();
            const options = { signal: this.#listeners.signal };
            this.#motion = window.matchMedia("(prefers-reduced-motion: reduce)");
            this.#motion.addEventListener("change", this.#reset, options);
            document.addEventListener("visibilitychange", this.#sync, options);
            this.#visible = !("IntersectionObserver" in window);
            if (!this.#visible) {
                this.#observer = new IntersectionObserver(([entry]) => {
                    this.#visible = entry.isIntersecting;
                    this.#sync();
                });
                this.#observer.observe(this);
            }
            this.#reset();
        }
        disconnectedCallback() {
            this.#listeners.abort();
            this.#observer?.disconnect();
            this.#clear();
        }
        attributeChangedCallback(name, oldValue, newValue) {
            if (oldValue !== newValue && this.isConnected && this.#listeners) this.#reset();
        }

        #clear() {
            for (const animation of this.#animations) {
                animation.onfinish = null;
                animation.cancel();
            }
            this.#animations = [];
        }

        #reset = () => {
            this.#clear();
            const text = this.text;
            this.shadowRoot.querySelector(".accessible").textContent = text;
            this.#words = [];
            const content = document.createDocumentFragment();
            for (const part of segments(text)) {
                if (part.trim()) {
                    const word = document.createElement("span");
                    word.className = "word";
                    word.textContent = part;
                    this.#words.push(word);
                    content.append(word);
                } else {
                    content.append(part);
                }
            }
            this.#line.replaceChildren(content);
            const isStatic = this.#motion.matches || !this.#words.length || !this.#line.animate;
            this.#line.classList.toggle("waiting", !isStatic);
            this.#phase = isStatic ? "static" : "idle";
            if (isStatic) this.#emit("finished");
            else this.#sync();
        };

        #sync = () => {
            if (!this.isConnected || this.#phase === "static") return;
            const active = this.#visible && !document.hidden;
            if (active && this.#phase === "idle") {
                this.#start();
            } else {
                for (const animation of this.#animations) {
                    if (!active && animation.playState === "running") animation.pause();
                    if (active && animation.playState === "paused") animation.play();
                }
            }
        };

        #emit(state) {
            this.dispatchEvent(new CustomEvent("stream-change", { bubbles: true, composed: true, detail: { state, progress: state === "playing" ? 0 : 1 } }));
        }

        #start() {
            this.#clear();
            this.#phase = "playing";
            this.#line.classList.remove("waiting");
            const pace = this.pace;
            this.#animations = this.#words.map((word, i) => word.animate(reveal, { duration: 380, delay: i * pace, easing: "cubic-bezier(.2,.7,.2,1)", fill: "both" }));
            this.#animations.at(-1).onfinish = () => {
                this.#clear();
                this.#phase = "holding";
                // Using the same pausable timeline keeps the full two-second hold offscreen as well.
                const hold = this.#line.animate([{}, {}], 2000);
                this.#animations = [hold];
                hold.onfinish = () => {
                    this.#phase = "idle";
                    this.#sync();
                };
                this.#sync();
                this.#emit("finished");
            };
            this.#emit("playing");
        }
    }
    customElements.define("motion-ink-stream", MotionInkStream);
}
