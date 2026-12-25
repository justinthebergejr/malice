import React from "react";
import ReactDOM from "react-dom/client";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

const root = ReactDOM.createRoot(document.getElementById("root") as HTMLElement);

// The mini player window loads its own small view: the main window keeps the only player.
if (isTauri() && getCurrentWindow().label === "mini") {
  void import("./views/MiniWindow").then(({ MiniWindow }) => root.render(<React.StrictMode><MiniWindow /></React.StrictMode>));
} else {
  void import("./App").then(({ default: App }) => root.render(<React.StrictMode><App /></React.StrictMode>));
}
