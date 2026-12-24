import { contextBridge, ipcRenderer } from "electron";
import type { NativeBridge, OutputStatus, Role } from "../shared/types";

const arg = (name: string) =>
  process.argv
    .find((v) => v.startsWith("--" + name + "="))
    ?.slice(name.length + 3);
const query = new URLSearchParams(location.search);
const bridge: NativeBridge = {
  role: arg("role") as Role,
  base: query.get("api") || arg("api"),
  configureServer: query.get("setup") === "1",
  configurationError: query.get("configError") || "",
  server: (action, address) => ipcRenderer.invoke("server", action, address),
  media: (id) =>
    /^[a-f0-9-]{36}\.(mp4|webm|jpg|mov|webp|png|mp3|wav|ogg|m4a|aac|flac)$/.test(
      id,
    )
      ? arg("media") + id
      : "",
  output: (cmd) => ipcRenderer.invoke("output", cmd),
  pick: (kind, token) => ipcRenderer.invoke("pick", kind, token),
  sounds: (action, id) => ipcRenderer.invoke("sounds", action, id),
  copy: (value) => ipcRenderer.invoke("copy", value),
  status: (cb) => {
    const handler = (_: Electron.IpcRendererEvent, state: OutputStatus) =>
      cb(state);
    ipcRenderer.on("status", handler);
    ipcRenderer.send("status");
    return () => ipcRenderer.removeListener("status", handler);
  },
};
contextBridge.exposeInMainWorld("soundstage", bridge);
window.addEventListener(
  "keydown",
  (event) => {
    if (
      !event.repeat &&
      (event.key === "F11" ||
        (arg("role") === "stage" && event.key === "Escape"))
    ) {
      event.preventDefault();
      ipcRenderer.send("shortcut", event.key);
    }
  },
  true,
);
