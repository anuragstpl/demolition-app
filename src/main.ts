import "@fontsource/bungee/400.css";
import "@fontsource/barlow-semi-condensed/500.css";
import "@fontsource/barlow-semi-condensed/600.css";
import "@fontsource/barlow-semi-condensed/700.css";
import "./styles.css";
import { banner, setupChrome } from "./kit/native";
import { currentScreen, go, onScreenChange } from "./kit/ui";
import { titleScreen } from "./screens";
import { installTestHooks } from "./testhooks";

onScreenChange((s) => void banner(s.banner));
history.pushState({ g: 1 }, "");
window.addEventListener("popstate", () => {
  if (currentScreen()?.back?.()) history.pushState({ g: 1 }, "");
});
installTestHooks();
setupChrome("#23272E", true)
  .catch((e) => console.warn("chrome", e))
  .finally(() => go(titleScreen()));
