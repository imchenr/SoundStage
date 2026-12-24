import type { Role, AdminSnapshot } from "../shared/types";
import { useState, useEffect } from "react";
export const native = window.soundstage;
const query = new URLSearchParams(location.search);
const dev = import.meta.env.DEV;
export const role: Role =
  native?.role ||
  (dev
    ? ((location.pathname.split("/")[1] || "admin") as Role)
    : (document.documentElement.dataset.role as Role));
export const judgeId = query.get("id") || "";
const key = "soundstage." + role + "." + (role === "judge" ? judgeId : "") + (native ? "@" + native.base : "");
export const demo =
  dev &&
  !native &&
  role === "admin" &&
  ["127.0.0.1", "localhost"].includes(location.hostname);
const base = native?.base || location.origin;
export const pad = (n: number) => String(n).padStart(2, "0");
export function art(bg?: string) {
  if (!bg || bg.startsWith("#")) return "";
  if (bg.startsWith("local:"))
    return (
      native?.media(bg.slice(6)) ||
      localStorage.getItem(bg) ||
      base + "/media/" + bg.slice(6)
    );
  if (bg.startsWith("server:")) return base + "/media/" + bg.slice(7);
  return "./art/" + bg + ".webp";
}
export const movie = (bg?: string) => /\.(webm|mp4|mov)$/i.test(bg || "");
export const pickMedia = (kind: string) =>
  native.pick(kind, localStorage.getItem(key) || "");
export async function uploadMedia(file: File) {
  if (!file) return "";
  if (!/^image\/(jpeg|png|webp)$/.test(file.type))
    throw Error("仅支持 JPG、PNG、WebP 图片");
  if (file.size > 12000000) throw Error("图片不能超过 12 MB");
  const res = await fetch(base + "/api/media", {
    method: "POST",
    headers: {
      "Content-Type": file.type,
      Authorization: "Bearer " + (localStorage.getItem(key) || ""),
    },
    body: file,
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch((): null => null))?.error || "上传失败",
    );
  return (await res.json()).media;
}

export async function api<T = Record<string, unknown>>(
  path: string,
  body?: unknown,
  asFile = false,
): Promise<T> {
  const res = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + (localStorage.getItem(key) || ""),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw Error(
      (await res.json().catch((): null => null))?.error ||
        "连接失败，请稍后重试",
    );
  return (asFile ? res.blob() : res.json()) as Promise<T>;
}
let offset = 0;
export const now = () => Date.now() + offset;
export function useTime(ms = 500) {
  const [value, set] = useState(now);
  useEffect(() => {
    const id = setInterval(() => set(now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return value;
}
export function useConnection<T = AdminSnapshot>() {
  const [data, set] = useState<T | null>(null),
    [online, status] = useState(false),
    [error, warn] = useState("");
  const [token, remember] = useState(() => localStorage.getItem(key));
  const needed = ["admin", "judge"].includes(role);
  const enter = async (password: string) => {
    try {
      const result = await api<{ token: string }>("login", {
        role,
        id: judgeId,
        password,
      });
      localStorage.setItem(key, result.token);
      remember(result.token);
      warn("");
      sessionStorage.removeItem("signedOut");
    } catch (e) {
      warn(e.message);
    }
  };
  function clear() {
    localStorage.removeItem(key);
    sessionStorage.setItem("signedOut", "true");
    remember(null);
    set(null);
    status(false);
  }
  async function logout() {
    try {
      await api("logout", {});
    } finally {
      clear();
    }
  }
  useEffect(() => {
    if (demo && !token && !sessionStorage.signedOut) enter("stage2026");
  }, []);
  useEffect(() => {
    if (needed && !token) return;
    let closed = false,
      ws: WebSocket,
      timeout: ReturnType<typeof setTimeout>,
      beat: ReturnType<typeof setInterval>,
      tries = 0,
      last: number;
    function open() {
      ws = new WebSocket(
        base.replace(/^http/, "ws") + "/ws" + (role === "vote" ? "?vote" : ""),
      );
      const ping = () => {
        if (ws.readyState === 1) ws.send(JSON.stringify({ t: Date.now() }));
      };
      last = Date.now();
      ws.onopen = () => {
        ws.send(JSON.stringify({ role, token }));
        ping();
      };
      beat = setInterval(() => {
        if (Date.now() - last > 22000) ws.close();
        else ping();
      }, 8000);
      ws.onmessage = (e) => {
        if (closed) return;
        last = Date.now();
        const d = JSON.parse(e.data);
        if (d.pong) {
          offset = d.now - (last + d.pong) / 2;
          return;
        }
        tries = 0;
        set(d);
        status(true);
        warn("");
      };
      ws.onclose = (e) => {
        clearInterval(beat);
        if (closed) return;
        status(false);
        if (e.code === 4001) {
          clear();
          warn("登录失效，请重新登录");
          return;
        }
        timeout = setTimeout(open, Math.min(5000, 400 * 2 ** tries++));
      };
    }
    open();
    return () => {
      closed = true;
      clearTimeout(timeout);
      clearInterval(beat);
      ws?.close();
    };
  }, [token]);
  return { data, online, error, enter, logout, login: needed && !token };
}

export async function copyText(value: string) {
  if (native?.copy) {
    if (!(await native.copy(value))) throw Error("复制失败，请重试");
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {}
  const field = document.createElement("textarea");
  field.value = value;
  field.style.cssText = "position:fixed;left:0;top:0;opacity:0";
  document.body.appendChild(field);
  field.focus();
  field.select();
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    field.remove();
  }
  if (!copied) throw Error("浏览器未授权复制，请在链接框中选择并复制");
}
