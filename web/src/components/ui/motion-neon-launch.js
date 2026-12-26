// Native ES module. Import once, then use <motion-neon-launch label="…" done="…">.
const markup = `
<style>
  :host { display:inline-flex; max-width:100%; vertical-align:middle; letter-spacing:0; }
  :host([hidden]) { display:none; }
  button {
    appearance:none; position:relative; isolation:isolate; box-sizing:border-box; overflow:hidden;
    display:inline-flex; align-items:center; justify-content:center; gap:7px; max-width:100%;
    min-height:34px; padding:6px 15px; border:1px solid rgb(230 235 242 / 20%); border-radius:14px;
    background:linear-gradient(140deg,#32353a,#202226 78%); color:#f6f7fa;
    box-shadow:0 2px 5px rgb(0 0 0 / 12%); cursor:pointer; touch-action:manipulation;
    font:430 13px/1.35 system-ui,sans-serif; font-variant-numeric:tabular-nums; letter-spacing:0;
  }
  button:focus:not(:focus-visible), button[data-pointer]:focus { outline:none; }
  button:focus-visible:not([data-pointer]) { outline:2px solid var(--user-accent,#5b87cb); outline-offset:3px; }
  button:disabled { background:#44464b; color:#e7e8eb; box-shadow:none; cursor:not-allowed; }
  .rim { position:absolute; inset:0; padding:1px; border-radius:inherit; pointer-events:none; overflow:hidden;
    mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0); mask-composite:exclude; }
  .rim::before { content:""; position:absolute; top:50%; left:50%; width:150%; aspect-ratio:1;
    background:conic-gradient(from 25deg,transparent 0deg 260deg,#9ca4b144 292deg,#f8fbff 329deg,transparent 341deg);
    animation:orbit 3.2s linear infinite; }
  button:disabled .rim { visibility:hidden; }
  button:disabled .rim::before { animation-play-state:paused; }
  .icon { flex:none; position:relative; width:17px; height:17px; }
  svg { position:absolute; inset:0; width:100%; height:100%; fill:none; stroke:currentColor; stroke-width:1.55; stroke-linecap:round; stroke-linejoin:round; }
  .check { opacity:0; }
  .words { display:grid; min-width:0; text-align:center; }
  .words span { grid-area:1 / 1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; letter-spacing:0; }
  .done { visibility:hidden; }
  [data-phase=pending] .plane { transform:translate(-1px,1px) scale(.93); }
  [data-phase=flying] .plane { animation:fly 440ms cubic-bezier(.45,0,.8,.55) both; }
  [data-phase=done] .plane { opacity:0; }
  [data-phase=done] .check { opacity:1; animation:arrive 160ms ease-out both; }
  [data-phase=done] .normal { visibility:hidden; }
  [data-phase=done] .done { visibility:visible; animation:arrive 180ms ease-out both; }
  button[data-working=true][data-phase=idle] .plane { display:none; }
  button[data-working=true][data-phase=idle] .icon::after { content:""; position:absolute; inset:2px; border:1.5px solid rgb(255 255 255 / 20%); border-top-color:currentColor; border-radius:50%; animation:spin .85s linear infinite; }
  .status { position:absolute; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
  @keyframes orbit { from { transform:translate(-50%,-50%) rotate(0deg); } to { transform:translate(-50%,-50%) rotate(360deg); } }
  @keyframes spin { to { transform:rotate(360deg); } }
  @keyframes fly { 0% { transform:none; } 32% { transform:translate(-3px,2px) rotate(-8deg) scale(.9); } 100% { transform:translate(31px,-28px) rotate(6deg); } }
  @keyframes arrive { from { opacity:0; transform:translateY(3px); } to { opacity:1; transform:translateY(0); } }
  @media (prefers-reduced-motion:reduce) {
    *, *::before, *::after { animation:none !important; transform:none !important; }
    .rim::before { transform:translate(-50%,-50%) !important; }
  }
  @media (pointer:coarse) { button { min-height:44px; } }
</style>
<button type="button" data-phase="idle"><span class="rim" aria-hidden="true"></span>
  <span class="icon" aria-hidden="true">
    <svg class="plane" viewBox="0 0 24 24"><path d="m3 10 18-7-6.8 18-3.1-8-8.1-3Z M11.1 13 21 3"/></svg>
    <svg class="check" viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7"/></svg>
  </span>
  <span class="words" aria-hidden="true"><span class="normal"></span><span class="done"></span></span>
</button><span class="status" role="status"></span>`;

export function registerMotionNeonLaunch() {
    if (typeof window === "undefined" || !window.customElements || window.customElements.get("motion-neon-launch")) return;
    const template = document.createElement("template");
    template.innerHTML = markup;

    class MotionNeonLaunch extends HTMLElement {
        static observedAttributes = ["label", "done", "disabled", "description", "working"];
        #phase = "idle";
        #timer;
        #settled;
        #button;
        #normal;
        #done;
        #status;
        #pageHide = () => this.reset();

        constructor() {
            super();
            const root = this.attachShadow({ mode: "open", delegatesFocus: true });
            root.append(template.content.cloneNode(true));
            this.#button = root.querySelector("button");
            this.#normal = root.querySelector(".normal");
            this.#done = root.querySelector(".done");
            this.#status = root.querySelector(".status");
            this.#button.addEventListener("click", () => this.launch());
            this.#button.addEventListener("pointerdown", () => this.#button.setAttribute("data-pointer", ""));
            this.#button.addEventListener("blur", () => this.#button.removeAttribute("data-pointer"));
            this.#button.addEventListener("keydown", (event) => {
                this.#button.removeAttribute("data-pointer");
                if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
            });
        }

        connectedCallback() {
            this.#render();
            window.addEventListener("pagehide", this.#pageHide);
        }
        disconnectedCallback() {
            window.removeEventListener("pagehide", this.#pageHide);
            this.reset();
        }
        attributeChangedCallback() {
            this.#render();
        }
        get label() {
            return this.getAttribute("label") ?? "Send invite";
        }
        set label(value) {
            this.setAttribute("label", value);
        }
        get done() {
            return this.getAttribute("done") ?? "Sent";
        }
        set done(value) {
            this.setAttribute("done", value);
        }

        launch() {
            if (!this.isConnected || this.hasAttribute("disabled") || this.#phase !== "idle") return;
            const label = this.label;
            this.#phase = "pending";
            this.#render();
            this.dispatchEvent(new CustomEvent("launch", { bubbles: true, composed: true, detail: { label } }));
            // In manual mode the application confirms after its own submission checks.
            if (!this.hasAttribute("manual")) void this.confirm();
        }

        confirm() {
            if (this.#phase !== "pending") return Promise.resolve();
            const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const finished = new Promise((resolve) => {
                this.#settled = resolve;
            });
            const arrive = () => {
                this.#phase = "done";
                this.#render();
                this.#status.textContent = this.done;
                this.#timer = window.setTimeout(() => this.reset(), 650);
            };
            if (reduced) arrive();
            else {
                this.#phase = "flying";
                this.#render();
                this.#timer = window.setTimeout(arrive, 440);
            }
            return finished;
        }

        reset() {
            window.clearTimeout(this.#timer);
            this.#phase = "idle";
            this.#render();
            this.#status.textContent = "";
            this.#settled?.();
            this.#settled = undefined;
        }

        #render() {
            const working = this.getAttribute("working");
            const normal = (this.#phase === "idle" && working) || this.label;
            this.#button.dataset.phase = this.#phase;
            this.#button.dataset.working = String(Boolean(working));
            this.#button.disabled = this.#phase === "idle" && this.hasAttribute("disabled");
            this.#button.setAttribute("aria-disabled", String(this.#button.disabled || this.#phase !== "idle"));
            this.#button.setAttribute("aria-label", this.#phase === "done" ? this.done : normal);
            const description = this.getAttribute("description");
            if (description) this.#button.setAttribute("aria-description", description);
            else this.#button.removeAttribute("aria-description");
            this.#normal.textContent = normal;
            this.#done.textContent = this.done;
        }
    }
    window.customElements.define("motion-neon-launch", MotionNeonLaunch);
}

registerMotionNeonLaunch();
