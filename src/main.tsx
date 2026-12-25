import React from "react";
import ReactDOM from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

// The mini player window loads its own small view: the main window keeps the only player.
if (isTauri() && getCurrentWindow().label === "mini") {
  void import("./views/MiniWindow").then(({ MiniWindow }) => root.render(<React.StrictMode><MiniWindow /></React.StrictMode>));
} else {
  void Promise.all([import("./App"), import("./views/ErrorBoundary")]).then(([{ default: App }, { ErrorBoundary }]) => root.render(<React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>));
}
