import { openServerSettings } from "./ServerSettings";
import Switch from "antd/es/switch";
import { createPortal } from "react-dom";
import { Button } from "./ui";
import type { LucideIcon } from "lucide-react";
import type {
  AdminSnapshot,
  ControlRequest,
  OutputStatus,
} from "../shared/types";
import type { AdminProps, Connection, DialogState, Show } from "./types";
import React, { useState, useEffect, useRef } from "react";
import {
  AudioLines,
  LayoutDashboard,
  Users,
  Trophy,
  Settings,
  ChevronDown,
  Plus,
  ListMusic,
  Check,
  Ellipsis,
  Monitor,
  Maximize,
  Minimize,
  ExternalLink,
  PanelsTopLeft,
  Image,
  ClipboardPen,
  Star,
  Timer,
  MonitorOff,
  SlidersHorizontal,
  Mic2,
  SkipForward,
  Vote,
  ChevronRight,
  ScanLine,
  MonitorUp,
  SquarePen,
  History,
  CheckCircle2,
  Projector,
  Video,
} from "lucide-react";
import { api, pad, art, movie, useTime, native } from "./client";
import { Stage } from "./Stage";
import Dialog from "./Dialog";
import LotteryWinners from "./LotteryWinners";
import SoundEffects from "./SoundEffects";
const scenes: [string, LucideIcon, string][] = [
  ["main", PanelsTopLeft, "主页面"],
  ["program", Image, "节目背景"],
  ["video", Video, "节目视频"],
  ["scoring", ClipboardPen, "评分中"],
  ["score", Star, "分数揭晓"],
  ["vote", Timer, "观众投票倒计时"],
  ["ranking-judge", Trophy, "评委评分排名"],
  ["ranking-popular", Vote, "观众投票排名"],
  ["award", Trophy, "颁奖画面"],
  ["lottery", Star, "观众抽奖"],
  ["standby", MonitorOff, "待机"],
];
const nav: [string, LucideIcon, string][] = [
  ["home", LayoutDashboard, "现场控制"],
  ["programs", ListMusic, "节目管理"],
  ["judges", Users, "评委管理"],
  ["results", Trophy, "排名与导出"],
  ["winners", Star, "中奖名单"],
  ["settings", Settings, "比赛设置"],
];
function Thumb({ bg }: { bg: string }) {
  return (
    <span
      className="thumb"
      style={{ background: bg.startsWith("#") ? bg : undefined }}
    >
      {movie(bg) ? (
        <video src={art(bg)} muted />
      ) : art(bg) ? (
        <img alt="" src={art(bg)} />
      ) : null}
    </span>
  );
}
export function Programs({
  d,
  show,
  send,
}: Pick<AdminProps, "d" | "show" | "send">) {
  const selected = useRef<HTMLDivElement>(null);
  useEffect(() => {
    selected.current?.scrollIntoView({ block: "nearest" });
  }, [d.current]);
  return (
    <section className="panel playlist">
      <header>
        <Button
          className="bare"
          title="打开节目单"
          onClick={() => show("programs")}
        >
          <ListMusic />
        </Button>
        节目单<span className="count">{d.programs.length}</span>
        <Button
          className="icon"
          aria-label="添加节目"
          title="添加节目"
          onClick={() => show("edit")}
        >
          <Plus />
        </Button>
      </header>
      <div className="items">
        {d.programs.map((p, i) => (
          <div
            ref={p.id === d.current ? selected : null}
            className={"item " + (p.id === d.current ? "selected" : "")}
            key={p.id}
          >
            <Button
              className="pick"
              onClick={() =>
                p.id === d.current
                  ? show("edit", p)
                  : send({ action: "select", id: p.id })
              }
            >
              <span className="order">{pad(i + 1)}</span>
              <Thumb bg={p.bg} />
              <span className="song">
                <b>{p.name}</b>
                <small>{p.artist}</small>
              </span>
              {p.type === "intermission" ? (
                <span className="mid">中场</span>
              ) : p.id === d.current ? (
                <AudioLines className="teal" />
              ) : p.stage === "已结束" ? (
                <CheckCircle2 size={16} className="check" />
              ) : null}
            </Button>
            <Button
              className="edit"
              title={"编辑 " + p.name}
              onClick={() => show("edit", p)}
            >
              <Ellipsis size={17} />
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}
function Judging({ d, show }: Pick<AdminProps, "d" | "show">) {
  const scores = d.scores[d.current] || {};
  return (
    <section className="panel progress">
      <header>
        <Users />
        评委提交进度
        <span className="total">
          <b>{Object.keys(scores).length}</b> / {d.judges.length}
        </span>
        <div className="judge-actions">
          <Button
            buttonType="default"
            disabled={
              d.program?.type !== "contest" || !d.judges.length || d.reveal
            }
            onClick={() => show("manualScore")}
          >
            手动录分
          </Button>
          <Button buttonType="default" onClick={() => show("judges")}>
            管理评委 <ChevronRight />
          </Button>
        </div>
      </header>
      <div className="judges">
        {d.judges.map((j) => (
          <div key={j.id} className={"judge " + (scores[j.id] ? "done" : "")}>
            <CheckCircle2
              size={18}
              className={scores[j.id] ? "teal" : "pending"}
            />
            <div>
              <b>{j.name}</b>
              <small>
                {scores[j.id]
                  ? scores[j.id].value.toFixed(d.config.decimals) + " 分"
                  : "待提交"}
              </small>
            </div>
          </div>
        ))}
        {!d.judges.length && (
          <Button onClick={() => show("judges")}>添加评委</Button>
        )}
      </div>
    </section>
  );
}
export default function Console({ conn }: { conn: Connection<AdminSnapshot> }) {
  const { data: d, online, logout } = conn,
    p = d.program,
    now = useTime(250),
    voting = d.ends > now;
  const [page, setPage] = useState("home");
  const [dialog, open] = useState<DialogState | null>(null),
    [msg, set] = useState(""),
    [out, track] = useState<OutputStatus | null>(null);
  const win = useRef<Window | null>(null),
    to = useRef<ReturnType<typeof setTimeout>>(null);
  function toast(s: string) {
    set(s);
    clearTimeout(to.current);
    to.current = setTimeout(() => set(""), 3500);
  }
  const show: Show = (type, item) => open({ type, item, epoch: d.epoch });
  function output(cmd = "open") {
    if (native) return native.output(cmd);
    if (!win.current || win.current.closed)
      win.current = window.open(
        "/stage",
        "soundstage",
        "popup,width=1100,height=620",
      );
    win.current?.focus();
    if (cmd === "toggle" && win.current?.document) {
      const doc = win.current.document;
      (doc.fullscreenElement
        ? doc.exitFullscreen()
        : doc.documentElement.requestFullscreen()
      ).catch(() => toast("请在背投窗口按 F11 切换全屏"));
    }
  }
  useEffect(() => {
    if (native) return native.status(track);
    const id = setInterval(
      () => track({ opened: !!win.current && !win.current.closed }),
      800,
    );
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (dialog && dialog.epoch !== d.epoch) open(null);
  }, [d.epoch]);
  async function send(b: ControlRequest, force = false) {
    if (!online) {
      toast("网络中断，正在重连");
      return false;
    }
    if (
      !force &&
      ["next", "select"].includes(b.action) &&
      (d.pendingCount > 0 || voting)
    ) {
      show("confirm", {
        title: "切换当前节目？",
        body: "切换会结束当前节目的投票，已提交的数据保留，反悔期内的评分将在期满后生效。",
        action: b,
      });
      return false;
    }
    try {
      await api("control", { current: d.current, epoch: d.epoch, ...b });
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    }
  }
  function change(k: string) {
    if (k === "lottery") return show("lottery");
    if (k === "award") return show("awards");
    if (k === "score" && !d.reveal) return show("reveal");
    if (k.startsWith("ranking-")) {
      const kind = k.slice(8);
      if (!d.ranking || d.rankingKind !== kind) return show("results", kind);
      return send({ action: "scene", value: "ranking" });
    }
    send({ action: "scene", value: k });
  }
  const contest = p?.type === "contest",
    last = !p || p.order >= d.programs.length;
  const row = (
    action: string,
    I: LucideIcon,
    label: string,
    color: string,
    on: boolean,
    info: string,
    disabled = false,
  ) => (
    <div className="control">
      <span style={{ color }}>
        <I />
      </span>
      <div>
        {label}
        <small>{info}</small>
      </div>
      <Switch
        aria-label={label}
        className="live-switch"
        checked={on}
        disabled={disabled}
        onClick={() =>
          action === "ranking" && !on
            ? show("results")
            : action === "reveal" && !on
              ? show("reveal")
              : send({ action, on: !on })
        }
      />
    </div>
  );
  return (
    <div className="shell">
      <div className="top">
        <div className="brand">
          <AudioLines strokeWidth={2.8} />
          <strong>声场</strong>
          <span>LIVE</span>
        </div>
        <nav>
          {nav.map(([k, I, label]) => (
            <Button
              buttonType="text"
              key={k}
              className={
                k ===
                (nav.some((v) => v[0] === dialog?.type) ? dialog.type : page)
                  ? "active"
                  : ""
              }
              onClick={() => {
                if (["home", "winners"].includes(k)) {
                  setPage(k);
                  open(null);
                } else show(k);
              }}
            >
              <I />
              {label}
            </Button>
          ))}
        </nav>
        <div className="tools">
          <Button className={"mode " + d.mode} onClick={() => show("mode")}>
            <i />
            {d.mode === "live" ? "正式模式" : "彩排模式"}
            <ChevronDown />
          </Button>
          <time>{new Date(now).toTimeString().slice(0, 8)}</time>
          <Button className="bare" onClick={() => show("user")} title="操作员">
            <Settings />
          </Button>
        </div>
      </div>
      {page === "winners" ? (
        <LotteryWinners key={d.epoch} {...{ d, toast, show }} />
      ) : (
        <div className="workspace">
          <Programs {...{ d, show, send }} />
          <main className="center">
            <section className="panel preview">
              <header>
                <Monitor />
                背投预览
                <span className="live">
                  <i /> LIVE
                </span>
                <div className="buttons">
                  <Button
                    buttonType="link"
                    title="放大预览"
                    onClick={() => show("zoom")}
                  >
                    <Maximize />
                  </Button>
                  <Button
                    buttonType="link"
                    title="打开背投窗口"
                    onClick={() => output()}
                  >
                    <ExternalLink />
                  </Button>
                </div>
              </header>
              <div className="frame" onDoubleClick={() => show("zoom")}>
                <Stage data={d} />
              </div>
              <div className="caption">
                <span>
                  <i />
                  {
                    scenes.find(
                      (x) =>
                        x[0] ===
                        (d.scene === "ranking"
                          ? "ranking-" + d.rankingKind
                          : d.scene),
                    )?.[2]
                  }
                </span>
                <span>1920 × 1080　·　16:9</span>
              </div>
            </section>
            <section className="panel scenes">
              <header>
                <PanelsTopLeft />
                场景切换
                <div className="scene-tools">
                  <SoundEffects toast={toast} />
                  <Button
                    buttonType="default"
                    className={d.scene === "standby" ? "chosen" : ""}
                    onClick={() => change("standby")}
                  >
                    <MonitorOff />
                    待机
                  </Button>
                </div>
              </header>
              <div className="choices">
                {scenes
                  .filter(([key]) => key !== "standby")
                  .map(([key, I, name]) => (
                    <Button
                      buttonType="default"
                      key={key}
                      aria-label={name}
                      className={
                        d.scene === key ||
                        (d.scene === "ranking" &&
                          key === "ranking-" + d.rankingKind)
                          ? "chosen"
                          : ""
                      }
                      disabled={
                        (["score", "scoring", "vote"].includes(key) &&
                          !contest) ||
                        (key === "program" && !p) ||
                        (key === "video" && !d.video)
                      }
                      onClick={() => change(key)}
                    >
                      <I />
                      <span>
                        {key.startsWith("ranking-") ? (
                          <>
                            {name.slice(0, 4)}
                            <br />
                            排名
                          </>
                        ) : key === "vote" ? (
                          <>
                            观众投票
                            <br />
                            倒计时
                          </>
                        ) : (
                          name
                        )}
                      </span>
                    </Button>
                  ))}
              </div>
            </section>
            <Judging {...{ d, show }} />
          </main>
          <aside>
            <section className="panel current">
              <header>
                <Mic2 />
                当前节目
                <Button
                  className="bare"
                  disabled={!p}
                  onClick={() => show("edit", d.programs[p.order - 1])}
                  title="编辑当前节目"
                >
                  <SquarePen />
                </Button>
              </header>
              <div className="now">
                <span>{p ? pad(p.order) : "–"}</span>
                <div>
                  <strong>{p?.name || "暂无节目"}</strong>
                  <small>
                    {p?.artist || "请添加节目"}
                    {p?.type === "intermission" ? " · 中场表演" : ""}
                  </small>
                </div>
              </div>
              <div className="segments">
                {["候场", "演唱中", "已结束"].map((value) => (
                  <Button
                    buttonType="default"
                    disabled={!p}
                    key={value}
                    className={value === p?.stage ? "on" : ""}
                    onClick={() => send({ action: "stage", value })}
                  >
                    {value}
                  </Button>
                ))}
              </div>
              <Button
                className="primary wide"
                disabled={last}
                onClick={() => send({ action: "next" })}
              >
                <SkipForward fill="currentColor" />
                下一位
              </Button>
            </section>
            <section className="panel controls">
              <header>
                <SlidersHorizontal />
                现场开关
                <Button
                  className="bare"
                  onClick={() => show("settings")}
                  title="比赛设置"
                >
                  <Settings />
                </Button>
              </header>
              {row(
                "vote",
                Vote,
                "观众投票",
                "#65b8ff",
                voting,
                voting
                  ? "剩余 " + Math.ceil((d.ends - now) / 1000) + " 秒"
                  : d.ends
                    ? "已结束"
                    : "时长 " + d.config.duration + " 秒",
                !contest,
              )}
              {row(
                "reveal",
                Star,
                "公布分数",
                "#f6bf69",
                d.reveal,
                d.reveal
                  ? "已公布"
                  : d.avg != null
                    ? "均分 " + d.avg.toFixed(d.config.decimals)
                    : "未公布",
                !contest,
              )}
              {row(
                "ranking",
                Trophy,
                "公布排名",
                "#f492b0",
                d.ranking,
                d.ranking
                  ? d.rankingKind === "popular"
                    ? "人气投票排名"
                    : "评委评分排名"
                  : d.config.top
                    ? "Top " + d.config.top
                    : "显示全部",
              )}
            </section>
            <section className="panel output">
              <header>
                <Projector />
                输出管理
              </header>
              <Button buttonType="default" onClick={() => output()}>
                <MonitorUp />
                {out?.opened ? "显示背投窗口" : "打开背投窗口"}
                <ExternalLink />
              </Button>
              <Button buttonType="default" onClick={() => output("toggle")}>
                {out?.full ? <Minimize /> : <Maximize />}
                {out?.full ? "退出全屏" : "背投全屏"}
                <kbd>F11</kbd>
              </Button>
              {native && (
                <Button buttonType="default" onClick={openServerSettings}>
                  <Settings />
                  配置服务端地址
                </Button>
              )}
              <Button buttonType="default" onClick={() => show("side")}>
                <ScanLine />
                副屏与投票入口
                <ChevronRight />
              </Button>
            </section>
          </aside>
        </div>
      )}
      <footer>
        <span className={online ? "" : "bad"}>
          <i />
          {online ? "服务已连接" : "正在重连"}
        </span>
        <span>
          <Monitor />
          {out?.opened ? "背投已连接" : "背投窗口未打开"}
        </span>
        <span>
          <Users />
          评委 {d.judges.length} 人
        </span>
        <span
          className="audience-online"
          title="当前保持连接的观众投票页数量，同一设备多标签页分别计数"
        >
          <Vote />
          投票页在线 <b>{d.audienceOnline ?? 0}</b>　已编号观众{" "}
          {d.audienceRegistered ?? 0} 人
        </span>
        <Button buttonType="link" onClick={() => show("audit")}>
          <History />
          操作日志
        </Button>
      </footer>
      {dialog && (
        <Dialog
          key={
            dialog.type +
            ((typeof dialog.item === "object" ? dialog.item?.id : "") ||
              (typeof dialog.item === "string" ? dialog.item : ""))
          }
          {...{ d, dialog, show, send, logout, toast }}
          close={() => open(null)}
        />
      )}
      {msg &&
        createPortal(
          <div role="alert" className="toast">
            {msg}
          </div>,
          document.body,
        )}
    </div>
  );
}
