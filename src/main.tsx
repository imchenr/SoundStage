import { Button, Input, UIProvider } from "./ui";
import type {
  AdminSnapshot,
  CommonSnapshot,
  MobileSnapshot,
  VoteChoice,
} from "../shared/types";
import type { Connection } from "./types";
import type { LucideIcon } from "lucide-react";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  AudioLines,
  Heart,
  CircleMinus,
  CheckCircle2,
  LogOut,
  LoaderCircle,
} from "lucide-react";
import {
  api,
  role,
  judgeId,
  useConnection,
  useTime,
  pad,
  native,
} from "./client";
import { Stage, WebBackground } from "./Stage";
import "./style.css";
import { DesktopConnection, openServerSettings } from "./ServerSettings";
const Console =
  import.meta.env.DEV || import.meta.env.VITE_DESKTOP === "1"
    ? React.lazy(() => import("./Console"))
    : null;
export function Brand() {
  return (
    <div className="brand">
      <AudioLines strokeWidth={2.6} size={32} />
      <strong>声场</strong>
    </div>
  );
}
function Login({ conn }: { conn: Connection<unknown> }) {
  const [busy, set] = useState(false);
  const judge = role === "judge";
  const [appearance, setAppearance] = useState<
    Pick<CommonSnapshot, "webBackdrop" | "webBackdropFit">
  >({ webBackdrop: "" });
  useEffect(() => {
    api<Pick<CommonSnapshot, "webBackdrop" | "webBackdropFit">>("appearance")
      .then(setAppearance)
      .catch(() => {});
  }, []);
  return (
    <main className="mobile">
      <WebBackground data={appearance} />
      <form
        className="card login"
        onSubmit={async (e) => {
          e.preventDefault();
          set(true);
          await conn.enter(
            new FormData(e.currentTarget).get("password") as string,
          );
          set(false);
        }}
      >
        <Brand />
        <h2>{judge ? "评委登录 · " + judgeId : "操作员登录"}</h2>
        {judge && !judgeId ? (
          <p>请扫描专属评委二维码</p>
        ) : (
          <>
            <Input
              hidden
              readOnly
              autoComplete="username"
              value={judge ? judgeId : "admin"}
            />
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              placeholder="请输入密码"
            />
            <Button className="primary" disabled={busy}>
              登录
            </Button>
          </>
        )}
        <p className="error">{conn.error}</p>
        {native && (
          <>
            <small>{native.base}</small>
            <Button
              type="button"
              buttonType="link"
              onClick={openServerSettings}
            >
              配置服务端地址
            </Button>
          </>
        )}
      </form>
    </main>
  );
}
function Mobile({
  conn: { data: d, online, logout },
}: {
  conn: Connection<MobileSnapshot>;
}) {
  const vote = role === "vote",
    p = d.program,
    now = useTime(150);
  const [message, say] = useState(""),
    [choice, pick] = useState<VoteChoice | null>(null),
    [ready, set] = useState(false),
    [audienceNo, setAudienceNo] = useState(""),
    [busy, lock] = useState(false);
  const open = vote ? d.ends > now : d.scoring;
  const pending = !vote && d.pending;
  const undoSeconds = pending
    ? Math.max(0, Math.ceil((pending.confirmsAt - now) / 1000))
    : 0;
  const locked = vote ? choice && !d.voteChange : !!d.own || !!pending;
  const disabled = !open || !online || !!locked || busy;
  useEffect(() => {
    if (!vote || !online) return;
    let dead = false,
      retry: ReturnType<typeof setTimeout>;
    set(false);
    const setup = async () => {
      const key = "soundstage.vote.";
      const register = async () => {
        const result = await api<{ token: string; number: string }>("device", {
          display: [screen.width, screen.height, screen.colorDepth].join("x"),
        });
        localStorage.setItem(key, result.token);
        return result;
      };
      const { number } = navigator.locks
        ? await navigator.locks.request("soundstage-audience", register)
        : await register();
      if (!dead) setAudienceNo(number);
      const r = await api<{ choice: VoteChoice | null }>("choice");
      if (!dead) {
        pick(r.choice);
        set(true);
        say("");
      }
    };
    const attempt = () =>
      setup().catch((e) => {
        if (dead) return;
        say(e.message + "，正在重试…");
        retry = setTimeout(attempt, 3000);
      });
    attempt();
    return () => {
      dead = true;
      clearTimeout(retry);
    };
  }, [online, p?.id, d.epoch]);
  async function cancel() {
    lock(true);
    say("");
    try {
      await api("score/cancel", {
        epoch: d.epoch,
        program: p.id,
        pending: pending.id,
      });
      say("已取消，请重新输入评分");
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  async function submit(choice: VoteChoice | null, parts?: number[]) {
    lock(true);
    say("");
    try {
      await api(vote ? "vote" : "score", {
        epoch: d.epoch,
        program: p.id,
        choice,
        parts,
        ends: d.ends,
      });
      if (vote) pick(choice);
      say(vote ? "已成功提交" : "已提交，10 秒内可取消，期满自动生效");
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  return (
    <main className={"mobile " + (vote ? "vote-mobile" : "judge-mobile")}>
      <WebBackground data={d} />
      <section className="card">
        <header>
          <Brand />
          {vote ? (
            "观众投票"
          ) : (
            <Button onClick={logout}>
              {d.judge?.name}
              <LogOut size={16} />
            </Button>
          )}
        </header>
        {vote && (
          <div className="audience-ticket" aria-live="polite">
            <small>我的观众编号</small>
            <strong>{audienceNo || "正在分配…"}</strong>
            {d.lottery?.prize?.name && (
              <p className="audience-prize">
                本轮奖品 · {d.lottery.prize.name}
              </p>
            )}
            {d.lottery?.status === "drawing" && (
              <p>{d.lottery.title} · 正在抽奖</p>
            )}
            {d.lottery?.status === "finished" && audienceNo && (
              <p
                className={
                  d.lottery.winners.includes(audienceNo) ? "winner-message" : ""
                }
              >
                {d.lottery.winners.includes(audienceNo)
                  ? `恭喜您获得「${d.lottery.title}」！请凭此编号领奖`
                  : `「${d.lottery.title}」已开奖，请关注后续抽奖`}
              </p>
            )}
          </div>
        )}
        <div className="cover" key={p?.id || "empty"}>
          <small>
            {p
              ? pad(p.order) +
                "　/　" +
                (p.type === "contest" ? "比赛节目" : "中场表演")
              : d.title}
          </small>
          <h1>{p?.name || "等待演出"}</h1>
          {p?.artist}
        </div>
        {!online ? (
          <p>网络已断开，正在重连…</p>
        ) : p?.type === "contest" ? (
          <>
            {vote ? (
              <>
                <h3>
                  {open
                    ? "投票倒计时 " + Math.ceil((d.ends - now) / 1000) + " 秒"
                    : d.ends
                      ? "本轮投票已结束"
                      : "等待投票开启"}
                </h3>
                <div className="pair">
                  {(
                    [
                      ["like", Heart, "喜欢"],
                      ["dislike", CircleMinus, "不感兴趣"],
                    ] as [VoteChoice, LucideIcon, string][]
                  ).map(([v, I, label]) => (
                    <Button
                      key={v}
                      buttonType={choice === v ? "primary" : "default"}
                      className={choice === v ? "primary" : ""}
                      disabled={disabled || !ready}
                      onClick={() => submit(v)}
                    >
                      <I />
                      {label}
                    </Button>
                  ))}
                </div>
                {choice && (
                  <p>
                    <CheckCircle2 size={16} /> 已投票
                    {open && d.voteChange ? "，截止前可改选" : ""}
                  </p>
                )}
              </>
            ) : (
              <form
                key={p.id + JSON.stringify(d.own) + (pending?.id || "")}
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(
                    null,
                    new FormData(e.currentTarget).getAll("part").map(Number),
                  );
                }}
              >
                <h3>
                  {pending
                    ? "反悔期内，暂未生效"
                    : d.own
                      ? "已提交 " + d.own.value.toFixed(d.decimals) + " 分"
                      : open
                        ? "请评分"
                        : "暂未开放评分"}
                </h3>
                {(d.dimensions.length ? d.dimensions : [{ name: "总分" }]).map(
                  (v, i) => (
                    <label key={i}>
                      {v.name} {v.weight && v.weight + "%"}
                      <Input
                        required
                        disabled={disabled}
                        defaultValue={
                          pending?.parts[i] ?? d.own?.parts[i] ?? d.own?.value
                        }
                        name="part"
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={d.scale}
                        step={10 ** -d.decimals}
                        placeholder={"0 – " + d.scale}
                      />
                    </label>
                  ),
                )}
                {pending ? (
                  <div className="undo-panel" role="status">
                    <b>
                      {undoSeconds > 0
                        ? `${undoSeconds} 秒内可取消`
                        : "正在确认成绩…"}
                    </b>
                    <p>期满后成绩生效并锁定，此前控制台与背投不会显示。</p>
                    <Button
                      type="button"
                      className="undo-score"
                      disabled={busy || !online || undoSeconds <= 0}
                      onClick={cancel}
                    >
                      取消并重新评分
                    </Button>
                  </div>
                ) : (
                  <Button className="primary" disabled={disabled}>
                    {d.own ? "已锁定" : "提交评分"}
                  </Button>
                )}
              </form>
            )}
          </>
        ) : (
          <p>{p ? "中场表演，仅供欣赏" : "请稍候"}</p>
        )}
        <p role="status">{message}</p>
      </section>
    </main>
  );
}
function App() {
  const conn = useConnection<AdminSnapshot>();
  if (conn.login) return <Login conn={conn} />;
  if (!conn.data)
    return (
      <div className="loading">
        <LoaderCircle />
        正在连接现场…
        {native && role === "admin" && (
          <Button buttonType="link" onClick={openServerSettings}>
            配置服务端地址
          </Button>
        )}
      </div>
    );
  if (role === "stage" || role === "side")
    return (
      <div className="screen">
        <Stage
          data={conn.data}
          side={role === "side"}
          output={role === "stage"}
        />
      </div>
    );
  if (role === "admin" && Console)
    return (
      <React.Suspense>
        <Console conn={conn as Connection<AdminSnapshot>} />
      </React.Suspense>
    );
  return (
    <Mobile
      key={conn.data.epoch + conn.data.program?.id}
      conn={conn as unknown as Connection<MobileSnapshot>}
    />
  );
}
createRoot(document.getElementById("root")).render(
  <UIProvider>
    <DesktopConnection>
      <App />
    </DesktopConnection>
  </UIProvider>,
);
