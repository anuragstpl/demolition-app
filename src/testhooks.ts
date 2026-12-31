// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import { jobScreen, titleScreen, upgradesScreen } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 500) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()), upgrades: () => go(upgradesScreen()) },
    /** Store screenshots: open job `n` (brief), then plan it, then fire, step by step. */
    async open(n = 1) {
      go(jobScreen(n));
      return (await until(() => !!w.__job?.yard && !!document.querySelector("#btn-plan"), 60000)) ? "open" : "no job";
    },
    async plan(floor = 0) {
      const j = w.__job;
      (document.querySelector("#btn-plan") as HTMLElement | null)?.click();
      await wait(400);
      for (const c of j.yard.autoPlan(j.max())) j.yard.toggle(c, j.max());
      j.yard.setFloor(floor);
      await wait(700);
      return "planned";
    },
    fire(fast = false) {
      w.__job.yard.turbo = fast;
      void w.__job.fire();
      return "fired";
    },
    /** Opens job `n`, charges it with a tidy plan and fires. `fast` runs the physics quicker.
     * With `plan` given (column numbers), uses that plan instead. Waits for the results. */
    async auto(n = 1, fast = true, plan?: number[]) {
      go(jobScreen(n));
      // the physics engine can take a while to start on a slow phone
      if (!(await until(() => !!w.__job?.yard && !!document.querySelector("#btn-plan"), 60000))) return "no job: " + text();
      const j = w.__job;
      (document.querySelector("#btn-plan") as HTMLElement | null)?.click();
      await wait(400);
      for (const c of plan ?? j.yard.autoPlan(j.max())) j.yard.toggle(c, j.max());
      j.yard.setFloor(0);
      await wait(700);
      j.yard.turbo = fast;
      void j.fire();
      if (!(await until(() => !!document.querySelector("#btn-next"), 180000))) return "no result: " + text();
      await wait(800);
      return text();
    },
  };
}
