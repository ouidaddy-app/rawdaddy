import { useSyncExternalStore } from "react";
import { isIOS } from "./exportLut";

/** Chrome/Edge/Android fire this once, early; keep it so an Install button can use it later. */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: InstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    emit();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    emit();
  });
}

function standalone(): boolean {
  return (
    installed ||
    (typeof window !== "undefined" &&
      (window.matchMedia?.("(display-mode: standalone)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true))
  );
}

type State = { mode: "installed" | "prompt" | "ios" | "manual" };
const SERVER: State = { mode: "manual" };
let snapshot: State = { mode: "manual" };
function compute(): State {
  const mode = standalone() ? "installed" : deferred ? "prompt" : isIOS() ? "ios" : "manual";
  if (mode !== snapshot.mode) snapshot = { mode };
  return snapshot;
}

export function useInstall() {
  const state = useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    compute,
    () => SERVER,
  );
  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    emit();
  };
  return { ...state, install };
}
