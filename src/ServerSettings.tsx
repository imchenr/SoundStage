import React, { useEffect, useState } from "react";
import { AudioLines, Server, CheckCircle2 } from "lucide-react";
import { Button, Input } from "./ui";
import { native } from "./client";
import { normalizeServerAddress } from "../shared/server-address";

export const openServerSettings = () =>
  window.dispatchEvent(new Event("server-settings"));

export function DesktopConnection({ children }: React.PropsWithChildren) {
  const [open, show] = useState(
    native?.role === "admin" && !!native?.configureServer,
  );
  const startup = native?.role === "admin" && !!native?.configureServer;
  useEffect(() => {
    const handle = () => show(true);
    window.addEventListener("server-settings", handle);
    return () => window.removeEventListener("server-settings", handle);
  }, []);
  return (
    <>
      {!startup && children}
      {native && open && (
        <ServerSettings startup={startup} close={() => show(false)} />
      )}
    </>
  );
}
function ServerSettings({
  startup,
  close,
}: {
  startup: boolean;
  close(): void;
}) {
  const [address, setAddress] = useState(native.base);
  const [busy, setBusy] = useState("");
  const [message, say] = useState(native.configurationError || "");
  const [passed, setPassed] = useState(false);
  async function run(action: "test" | "save") {
    setBusy(action);
    say("");
    setPassed(false);
    try {
      const origin = normalizeServerAddress(address);
      const result = await native.server(action, origin);
      setAddress(result.address);
      setPassed(true);
      say(
        action === "test"
          ? "连接成功，评委服务可用"
          : "已保存，正在连接服务端…",
      );
    } catch (error) {
      say(
        error.message.replace(
          /^Error invoking remote method '[^']+': (Error: )?/,
          "",
        ),
      );
    } finally {
      setBusy("");
    }
  }
  return (
    <div
      className="server-settings"
      role="dialog"
      aria-modal="true"
      aria-labelledby="server-heading"
    >
      <form
        className="card server-card"
        onSubmit={(event) => {
          event.preventDefault();
          void run("save");
        }}
      >
        <div className="brand">
          <AudioLines />
          <strong>声场</strong>
        </div>
        <h2 id="server-heading">
          <Server size={24} />
          服务端地址
        </h2>
        <p>填写评委端对应的服务地址，控制台和背投将连接同一个服务端。</p>
        <label htmlFor="server-address">服务端地址</label>
        <Input
          id="server-address"
          name="server-address"
          autoFocus
          autoComplete="url"
          spellCheck={false}
          required
          value={address}
          disabled={!!busy}
          placeholder="https://judge.example.com"
          onChange={(event) => {
            setAddress(event.target.value);
            say("");
            setPassed(false);
          }}
        />
        <small>
          使用 HTTPS，可带端口。请勿包含 /judge、/api 或 /ws 路径。本机调试可用
          http://127.0.0.1:4300。
        </small>
        {!startup && (
          <p className="server-warning">
            保存后将重新连接控制台和背投，并登录对应服务端。请避开现场操作时段。
          </p>
        )}
        <div className="server-message" role="status" data-success={passed}>
          {passed && <CheckCircle2 size={16} />}
          {message}
        </div>
        <div className="server-actions">
          {!startup && (
            <Button
              type="button"
              buttonType="text"
              disabled={!!busy}
              onClick={close}
            >
              取消
            </Button>
          )}
          <Button
            type="button"
            buttonType="default"
            disabled={!!busy}
            onClick={() => void run("test")}
          >
            {busy === "test" ? "测试中…" : "测试连接"}
          </Button>
          <Button className="primary" disabled={!!busy}>
            {busy === "save" ? "保存中…" : "保存并进入"}
          </Button>
        </div>
        <small>地址仅保存在这台电脑，下次打开时自动填入。</small>
      </form>
    </div>
  );
}
