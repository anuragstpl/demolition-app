// Screens: the title (the next building on its lot), a job (plan the charges floor by floor,
// fire them, watch it come down, the results and a slow-motion replay), upgrades, the list
// of jobs, and settings.
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { boom, sfx, vibrate } from "./kit/sound";
import { go, h, toast, wait, type Screen } from "./kit/ui";
import { Loop } from "./kit/loop";
import { initPhysics, Yard, type JobDef, type Outcome } from "./yard";

const S = (d: string, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ic = {
  star: `<svg width="40" height="40" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.5L12 17.2 6.1 20.4l1.3-6.5L2.5 9.3l6.6-.8z" fill="currentColor" stroke="#6b4a00" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  coin: `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#FFC531" stroke="#B8860B" stroke-width="1.6"/><path d="M12 7v10M9.5 9.5h4a1.5 1.5 0 0 1 0 3h-3a1.5 1.5 0 0 0 0 3h4" stroke="#8a5a00" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>`,
  charge: `<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="8" width="14" height="13" rx="2.5" fill="#E6402A" stroke="#7a1a0c" stroke-width="1.4"/><path d="M8 12h8M8 16h8" stroke="#ffd0c4" stroke-width="1.4"/><path d="M12 8V5c0-1.5 1.5-2.5 3-2" stroke="#2b2f36" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="16" cy="3" r="1.6" fill="#FFC629"/></svg>`,
  up: S('<path d="M12 19V5M5 12l7-7 7 7"/>', 20),
  jobs: S('<path d="M4 21V8l5-3v16M9 21V3l7 4v14M16 21v-9l4 2v7M2 21h20"/>', 20),
  replay: S('<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M10 9l5 3-5 3z" fill="currentColor"/>', 20),
  ok: S('<path d="M5 12l5 5 9-10"/>', 18),
  no: S('<path d="M6 6l12 12M18 6L6 18"/>', 18),
  boom: S('<path d="M12 2l2 6 6-3-3 6 5 3-6 1 1 7-5-5-4 5v-7l-6-1 5-3-3-6 6 3z"/>', 22),
};

const PRIVACY = "https://anuragstpl.github.io/demolition/privacy/";

interface UpgradeInfo {
  what: "extra" | "mats" | "crew";
  have: number;
  max: number;
  price: number | null;
}
interface State {
  level: number;
  stars: number;
  starsByLevel: number[];
  coins: number;
  upgrades: UpgradeInfo[];
  jobs: number;
  tonnes: number;
  clean: number;
  canDouble: boolean;
}

function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

const coinRow = (n: number) => h("span", { class: "coins" }, h("span", { html: ic.coin }), h("b", { id: "coin-n" }, String(n)));
const backRow = (title: string, back: () => void, extra?: HTMLElement) =>
  h("div", { class: "row", style: { marginBottom: "14px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: icon.back, onclick: back }), h("h2", { class: "grow" }, title), extra ?? null);

// ---- title --------------------------------------------------------------------------------

export function titleScreen(): Screen {
  let yard: Yard | null = null;
  let loop: Loop | null = null;
  let gone = false;
  return {
    banner: true,
    render() {
      return h("div", { class: "screen title" },
        h("div", { class: "title-stage" }, h("canvas", { id: "demo" })),
        h("div", { class: "title-top" }, h("div", { id: "coins-top" }), h("div", { class: "grow" }), h("button", { class: "icon-btn glass", "aria-label": "Settings", html: icon.gear, onclick: () => go(settings()) })),
        h("div", { class: "spacer" }),
        h("div", { class: "title-card" },
          h("div", { class: "logo" }, h("span", { class: "l1" }, "Demolition"), h("span", { class: "l2" }, "Crew")),
          h("p", { class: "tag" }, "Bring it down. Keep it in the lot."),
          h("div", { class: "col", id: "title-buttons" }),
        ),
      );
    },
    async mounted(root) {
      const st = await core<State>("state");
      const job = await core<JobDef>("job", { n: st.level });
      root.querySelector("#coins-top")!.append(coinRow(st.coins));
      root.querySelector("#title-buttons")!.append(
        h("button", { class: "btn primary wide big", id: "btn-play", onclick: () => go(jobScreen(st.level)) }, h("span", { html: icon.play }), h("span", { class: "two" }, h("b", {}, `Job ${st.level}`), h("small", {}, job.name))),
        h("div", { class: "row" },
          h("button", { class: "btn wide", id: "btn-upgrades", onclick: () => go(upgradesScreen()) }, h("span", { html: ic.up }), " Upgrades"),
          st.level > 1 ? h("button", { class: "btn wide", onclick: () => go(jobsScreen(st)) }, h("span", { html: ic.jobs }), " Jobs") : null,
        ),
        h("div", { class: "row stats" },
          h("span", {}, h("b", {}, String(st.jobs)), st.jobs === 1 ? " building down" : " buildings down"),
          h("span", {}, h("b", {}, st.tonnes.toLocaleString()), " t"),
          h("span", {}, h("b", {}, String(st.stars)), " stars"),
        ),
      );
      if (!webglOk()) return;
      await initPhysics();
      if (gone) return;
      yard = new Yard(root.querySelector<HTMLCanvasElement>("#demo")!, { boom() {}, hit() {}, settled() {} });
      yard.idle = true;
      yard.load({ ...job, time: "golden" });
      yard.pitch = 0.3;
      loop = new Loop((dt) => yard?.step(dt));
      loop.start();
    },
    leave() {
      gone = true;
      loop?.stop();
      yard?.dispose();
    },
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Demolition Crew. Plan the charges floor by floor, fire them in order and bring each old building down inside its lot without touching the neighbours. Made by AIPATH DIGINEXT.",
    privacy: PRIVACY,
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

function jobsScreen(st: State): Screen {
  return {
    banner: true,
    render() {
      const grid = h("div", { class: "levels" });
      for (let n = st.level; n >= 1; n--) {
        const s = st.starsByLevel[n - 1] ?? 0;
        grid.append(h("button", { class: `lvl ${n === st.level ? "now" : ""}`, onclick: () => go(jobScreen(n)) }, h("b", {}, String(n)), h("span", { class: "st" }, "★".repeat(s) + "☆".repeat(n === st.level ? 0 : 3 - s))));
      }
      return h("div", { class: "screen" }, backRow("Jobs", () => go(titleScreen())), grid);
    },
    back: () => (go(titleScreen()), true),
  };
}

// ---- upgrades -----------------------------------------------------------------------------

const UP_TEXT = {
  extra: { name: "Extra charge", note: "One more charge on every job" },
  mats: { name: "Blast mats", note: "Debris flies out less far" },
  crew: { name: "Clean-up crew", note: "A quarter more coins from every job" },
};

export function upgradesScreen(back: () => void = () => go(titleScreen())): Screen {
  let root: HTMLElement;
  const draw = async () => {
    const st = await core<State>("state");
    root.replaceChildren(
      backRow("Upgrades", back, coinRow(st.coins)),
      ...st.upgrades.map((u) =>
        h("div", { class: "up-card" },
          h("div", { class: "grow" }, h("b", {}, UP_TEXT[u.what].name), h("small", {}, UP_TEXT[u.what].note), h("div", { class: "pips" }, Array.from({ length: u.max }, (_, i) => h("i", { class: i < u.have ? "on" : "" })))),
          u.price === null
            ? h("span", { class: "maxed" }, "Max")
            : h("button", {
                class: `btn ${st.coins >= u.price ? "primary" : ""}`,
                id: `up-${u.what}`,
                onclick: async () => {
                  try {
                    await core("upgrade", { what: u.what });
                    sfx.coin();
                    void draw();
                  } catch (e) {
                    sfx.bad();
                    toast(String((e as Error).message || e));
                  }
                },
              }, h("span", { html: ic.coin }), ` ${u.price}`),
        ),
      ),
      h("p", { class: "muted", style: { marginTop: "10px", fontSize: "15px" } }, "Coins come from every building you bring down: more for a clean drop, for rubble kept in the lot and for charges you didn't need."),
    );
  };
  return {
    banner: true,
    render() {
      root = h("div", { class: "screen" });
      return root;
    },
    mounted: () => void draw(),
    back: () => (back(), true),
  };
}

// ---- a job --------------------------------------------------------------------------------

const floorName = (f: number) => (f === 0 ? "G" : String(f));

export function jobScreen(n: number): Screen {
  let yard: Yard | null = null;
  let loop: Loop | null = null;
  let job: JobDef;
  let root: HTMLElement;
  let bonus = 0;
  let firing = false;
  let gone = false;
  let result: any = null;
  let outcome: Outcome | null = null;
  const max = () => job.charges + bonus;

  const pop = (x: number, y: number, text: string, cls = "") => {
    const el = h("div", { class: `pop ${cls}`, style: { left: `${x}px`, top: `${y}px` } }, text);
    root.append(el);
    setTimeout(() => el.remove(), 1200);
  };

  const hud = () => {
    if (!yard) return;
    root.querySelector("#left")!.textContent = `${max() - yard.charges.length}`;
    const fire = root.querySelector<HTMLButtonElement>("#btn-fire");
    if (fire) fire.disabled = !yard.charges.length;
    drawPlan();
  };

  function drawPlan(): void {
    if (!yard) return;
    const bar = root.querySelector("#plan")!;
    const tabs = h("div", { class: "floors" },
      h("button", { class: `ftab ${yard.floor < 0 ? "on" : ""}`, onclick: () => (yard!.setFloor(-1), hud()) }, "All"),
      Array.from({ length: job.floors }, (_, f) => {
        const count = yard!.charges.filter((c) => Math.floor(c / yard!.columns) === f).length;
        return h("button", { class: `ftab ${yard!.floor === f ? "on" : ""}`, id: `floor-${f}`, onclick: () => (yard!.setFloor(f), sfx.tap(), hud()) }, floorName(f), count ? h("i", {}, String(count)) : null);
      }),
    );
    const f = yard.floor;
    const grid = f < 0
      ? h("p", { class: "plan-hint" }, "Pick a floor to see its columns, then tap the columns to charge them. They fire in the order you place them.")
      : h("div", { class: "grid-wrap" },
          h("small", {}, "back"),
          h("div", { class: "cgrid", style: { gridTemplateColumns: `repeat(${job.nx}, 34px)` } },
            Array.from({ length: job.nz }, (_, iz) =>
              Array.from({ length: job.nx }, (_, ix) => {
                const c = yard!.colIndex(f, ix, iz);
                const k = yard!.charges.indexOf(c);
                return h("button", { class: `cdot ${k >= 0 ? "on" : ""}`, id: `col-${f}-${ix}-${iz}`, "aria-label": `Column ${ix + 1}, row ${iz + 1}`, onclick: () => tap(c) }, k >= 0 ? String(k + 1) : "");
              }),
            ),
          ),
          h("small", {}, "street"),
        );
    const out = yard.charges.length >= max();
    bar.replaceChildren(
      tabs,
      h("div", { class: "plan-row" },
        grid,
        h("div", { class: "col plan-actions" },
          out && !bonus && rewardedReady()
            ? h("button", { class: "btn reward", id: "btn-more", onclick: moreCharge }, h("span", { html: icon.ad }), " +1 charge")
            : null,
          yard.charges.length ? h("button", { class: "btn ghost small", id: "btn-clear", onclick: () => (yard!.clear(), sfx.soft(), hud()) }, "Clear") : null,
          h("button", { class: "btn fire", id: "btn-fire", disabled: !yard.charges.length, onclick: fire }, h("span", { html: ic.boom }), " Fire"),
        ),
      ),
    );
  }

  function tap(c: number): void {
    if (!yard || firing) return;
    const had = yard.charges.includes(c);
    if (!yard.toggle(c, max())) {
      sfx.bad();
      toast(bonus || !rewardedReady() ? "No charges left: take one off first" : "No charges left: take one off, or get one more");
      return;
    }
    if (had) sfx.soft();
    else {
      sfx.tick();
      vibrate(10);
    }
    hud();
  }

  async function moreCharge(): Promise<void> {
    if (!(await showRewarded())) return toast("The video didn't finish, so no extra charge this time");
    bonus = 1;
    sfx.good();
    hud();
  }

  async function fire(): Promise<void> {
    if (!yard || firing || !yard.charges.length) return;
    firing = true;
    root.querySelector("#plan")!.classList.add("off");
    root.querySelector("#brief")?.remove();
    yard.setFloor(-1);
    const big = h("div", { class: "count" });
    root.append(big);
    for (const k of ["3", "2", "1"]) {
      big.textContent = k;
      big.classList.remove("go");
      void big.offsetWidth;
      big.classList.add("go");
      sfx.tick();
      await wait(gone ? 0 : 650);
    }
    big.remove();
    if (gone) return;
    sfx.horn();
    yard.detonate();
  }

  async function settled(o: Outcome): Promise<void> {
    if (!yard || gone) return;
    outcome = o;
    try {
      result = await core("finish", { n, height: o.height, inLot: o.inLot, hits: o.hits, used: yard.charges.length, bonus });
    } catch (e) {
      toast(String((e as Error).message || e));
      return;
    }
    if (result.passed) {
      sfx.great();
      vibrate(40);
    } else sfx.whistle();
    await wait(1600);
    if (gone) return;
    await afterRound();
    if (result.stars === 3) noteGoodMoment(1);
    showResult();
  }

  function showResult(): void {
    const r = result;
    const o = outcome!;
    root.querySelector(".result")?.remove();
    const stars = h("div", { class: "stars" }, [0, 1, 2].map((i) => h("span", { class: `s ${i < r.stars ? "on" : ""}`, style: { animationDelay: `${0.15 + i * 0.18}s` }, html: ic.star })));
    const line = (ok: boolean, text: string) => h("li", { class: ok ? "ok" : "no" }, h("span", { html: ok ? ic.ok : ic.no }), text);
    const pct = Math.round(o.inLot * 100);
    const facts = h("ul", { class: "facts" },
      line(r.passed, r.passed ? "Down to a rubble pile" : `Still standing at ${Math.round(o.height * 100)}% of its height`),
      line(r.hits === 0, r.hits === 0 ? "Neighbours untouched" : r.hits === 1 ? "One neighbour hit" : `${r.hits} hits on the neighbours`),
      line(o.inLot >= r.target, `${pct}% of the rubble in the lot (${Math.round(r.target * 100)}% wanted)`),
    );
    const coinsLine = h("p", { class: "coins-line" }, h("span", { html: ic.coin }), h("b", { id: "won" }, ` +${r.coins}`), " coins", r.used < r.charges ? h("small", {}, ` · ${r.charges - r.used} charge${r.charges - r.used > 1 ? "s" : ""} spare`) : null);
    const dbl = r.coins > 5 && rewardedReady()
      ? h("button", {
          class: "btn reward wide",
          id: "btn-double",
          onclick: async () => {
            if (!(await showRewarded())) return toast("The video didn't finish, so no bonus this time");
            await core("double");
            sfx.coin();
            r.coins *= 2;
            (root.querySelector("#won") as HTMLElement).textContent = ` +${r.coins}`;
            dbl!.remove();
          },
        }, h("span", { html: icon.ad }), " Double coins")
      : null;
    const headline = !r.passed ? "Still standing" : r.stars === 3 ? "Clean drop!" : r.hits ? "Down, but messy" : "Down it comes!";
    const next = r.passed
      ? h("button", { class: "btn primary wide", id: "btn-next", onclick: () => go(jobScreen(r.next)) }, `Next · Job ${r.next}`)
      : h("button", { class: "btn primary wide", id: "btn-next", onclick: () => go(jobScreen(n)) }, "Try again");
    const card = h("div", { class: "result on" },
      h("div", { class: "result-card" },
        stars,
        h("h2", {}, headline),
        facts,
        coinsLine,
        h("div", { class: "col", style: { marginTop: "10px" } },
          dbl,
          next,
          h("div", { class: "row" },
            h("button", {
              class: "btn wide",
              id: "btn-replay",
              onclick: () => {
                card.remove();
                yard?.replay(() => !gone && showResult());
              },
            }, h("span", { html: ic.replay }), " Replay"),
            r.passed ? h("button", { class: "btn wide", onclick: () => go(jobScreen(n)) }, "Again") : null,
            h("button", { class: "btn wide ghost", onclick: () => go(titleScreen()) }, "Menu"),
          ),
        ),
      ),
    );
    root.append(card);
    sfx.coin();
    askIfDue(4);
  }

  // dragging turns the camera; a short tap charges a column
  let down: { x: number; y: number; moved: boolean } | null = null;
  const pdown = (e: PointerEvent) => {
    if ((e.target as HTMLElement).id !== "stage") return;
    down = { x: e.clientX, y: e.clientY, moved: false };
  };
  const pmove = (e: PointerEvent) => {
    if (!down || !yard) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) < 8) return;
    down.moved = true;
    yard.orbit(dx, dy);
    down.x = e.clientX;
    down.y = e.clientY;
  };
  const pup = (e: PointerEvent) => {
    if (!down || !yard) return;
    const tapped = !down.moved;
    down = null;
    if (!tapped || firing) return;
    const c = yard.pick(e.clientX, e.clientY);
    if (c >= 0) tap(c);
  };

  return {
    banner: false,
    render() {
      root = h("div", { class: "screen play game" },
        h("canvas", { id: "stage" }),
        h("div", { class: "hud" },
          h("button", { class: "icon-btn glass", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }),
          h("div", { class: "grow center" }, h("div", { class: "job-pill", id: "job-pill" }, `Job ${n}`)),
          h("div", { class: "charges-pill" }, h("span", { html: ic.charge }), h("b", { id: "left" }, "0")),
        ),
        h("div", { class: "plan off", id: "plan" }),
      );
      root.addEventListener("pointerdown", pdown);
      root.addEventListener("pointermove", pmove);
      root.addEventListener("pointerup", pup);
      root.addEventListener("pointercancel", () => (down = null));
      return root;
    },
    async mounted() {
      keepAwake(true);
      if (!webglOk()) {
        root.append(h("div", { class: "result on" }, h("div", { class: "result-card" }, h("h2", {}, "3D isn't available"), h("p", {}, "This phone can't draw 3D right now. Try restarting the app."))));
        return;
      }
      try {
        [job] = await Promise.all([core<JobDef>("job", { n }), initPhysics()]);
      } catch (e) {
        toast(String((e as Error).message || e));
        return go(titleScreen());
      }
      if (gone) return;
      yard = new Yard(root.querySelector<HTMLCanvasElement>("#stage")!, {
        boom(order, x, y) {
          boom(order);
          vibrate(order === 0 ? 80 : 40);
          pop(x, y, "BOOM", "boom");
          root.querySelector("#left")!.textContent = `${Math.max(0, max() - yard!.charges.length)}`;
        },
        hit(x, y) {
          sfx.bad();
          vibrate(60);
          pop(x, y, "Neighbour hit!", "lost");
        },
        settled(o) {
          void settled(o);
        },
      });
      yard.load(job);
      root.querySelector("#job-pill")!.replaceChildren(h("b", {}, `Job ${n}`), h("span", {}, job.name));
      const brief = h("div", { class: "brief", id: "brief" },
        h("h3", {}, job.tower ? "Fell the tower backward" : `${job.floors} floors to bring down`),
        h("p", {}, job.tower
          ? "There's a long lot behind it. Cut the back columns so it falls that way, not onto the street."
          : `Keep ${Math.round(job.in_lot * 100)}% of the rubble inside the orange line${job.left_floors || job.right_floors ? " and don't touch the neighbours" : ""}.`),
        h("button", { class: "btn primary wide", id: "btn-plan", onclick: () => {
          brief.remove();
          root.querySelector("#plan")!.classList.remove("off");
          yard!.setFloor(0);
          sfx.tap();
          hud();
        } }, h("span", { html: ic.charge }), ` Plan ${job.charges} charges`),
      );
      root.append(brief);
      (window as any).__job = { yard, job, fire, get result() { return result; }, max };
      hud();
      loop = new Loop((dt) => yard?.step(dt));
      loop.start();
    },
    leave() {
      gone = true;
      keepAwake(false);
      loop?.stop();
      yard?.dispose();
      yard = null;
      (window as any).__job = null;
    },
    back: () => (go(titleScreen()), true),
  };
}
