import Modal from "antd/es/modal";
import { Button, Input, Select, TextArea } from "./ui";
import type { AdminProps, DialogState, DialogItem, Toast } from "./types";
import type {
  Configuration,
  WebAppearance,
  ControlRequest,
  AwardConfig,
  AuditRow,
  AwardRow,
  RankingKind,
} from "../shared/types";
type Submit = (request: ControlRequest, back?: string) => Promise<void>;
import Lottery from "./Lottery";
import React, { useState, useEffect } from "react";
import {
  X,
  Plus,
  Trash2,
  SquarePen,
  QrCode,
  Download,
  Upload,
  LogOut,
  Copy,
} from "lucide-react";
import {
  api,
  pad,
  native,
  art,
  movie,
  copyText,
  uploadMedia,
  pickMedia,
} from "./client";
import { Stage, QR } from "./Stage";
const titles: Record<string, string> = {
  programs: "节目单管理",
  reveal: "分数揭晓",
  manualScore: "手动录入评委分数",
  edit: "节目编辑",
  settings: "比赛设置",
  awards: "颁奖画面与配置",
  lottery: "观众抽奖",
  judges: "评委管理",
  judge: "编辑评委",
  results: "排名与导出",
  votes: "票数管理",
  adjustVotes: "修改票数",
  side: "副屏与投票入口",
  audit: "操作日志",
  mode: "切换比赛模式",
  user: "操作员",
  qr: "评委专属入口",
  zoom: "背投预览",
};
const labels: Record<string, string> = {
  mode: "切换模式",
  program: "维护节目",
  delete: "删除节目",
  next: "下一位",
  select: "切换节目",
  stage: "节目阶段",
  scene: "场景切换",
  scoring: "评委评分",
  vote: "观众投票",
  adjustVotes: "修改票数",
  ranking: "公布排名",
  reveal: "公布分数",
  config: "比赛设置",
  reset: "重置数据",
  judge: "维护评委",
  removeJudge: "移除评委",
  score: "提交评分",
  scorePending: "评分进入反悔期",
  scoreCancel: "取消评分",
  scoreConfirm: "评分生效",
  manualScore: "手动录入评委分数",
  uploadMedia: "上传图片",
  award: "展示颁奖",
  awardConfig: "奖项配置",
  lotteryStart: "开始观众抽奖",
  lotteryStop: "观众抽奖开奖",
  lotteryCancel: "取消观众抽奖",
  lotteryPrizeSave: "维护抽奖奖品",
  lotteryPrizeDelete: "删除抽奖奖品",
  export: "导出",
  login: "登录",
  loginFail: "登录失败",
};
async function importMedia(kind: string, file?: File) {
  if (native) return pickMedia(kind);
  if (!file) return;
  if (kind === "video" && !file.type.startsWith("image/"))
    throw Error("节目视频请使用 Electron 桌面端导入，图片可直接上传");
  return uploadMedia(file);
}
function LocalMedia({
  kind,
  value,
  onChange,
  toast,
}: {
  kind: string;
  value: string;
  onChange(value: string): void;
  toast: Toast;
}) {
  const label = kind === "photo" ? "上传选手照片" : "导入节目视频或图片";
  async function choose(
    e?:
      React.ChangeEvent<HTMLInputElement> | React.MouseEvent<HTMLButtonElement>,
  ) {
    try {
      const v = await importMedia(
        kind,
        (e?.target as HTMLInputElement)?.files?.[0],
      );
      if (v) onChange(v);
    } catch (error) {
      toast(error.message);
    }
  }
  return (
    <div className="local-media">
      {value &&
        (!movie(value) ? (
          <img
            src={art(value)}
            alt={kind === "photo" ? "选手照片预览" : "节目图片预览"}
          />
        ) : (
          <video src={art(value)} muted controls preload="metadata" />
        ))}
      {native ? (
        <Button type="button" onClick={choose}>
          <Upload />
          {label}
        </Button>
      ) : (
        <label className="button">
          <Upload />
          {label}
          <Input
            hidden
            type="file"
            accept={
              kind === "photo"
                ? ".jpg,.jpeg,.png,.webp"
                : ".mp4,.webm,.mov,.jpg,.jpeg,.png,.webp"
            }
            onChange={choose}
          />
        </label>
      )}
      {value && (
        <Button type="button" onClick={() => onChange("")}>
          移除{kind === "photo" ? "照片" : "素材"}
        </Button>
      )}
    </div>
  );
}
function Background({
  value,
  onChange,
  local = false,
  toast,
}: {
  value: string;
  onChange(value: string): void;
  local?: boolean;
  toast: Toast;
}) {
  return (
    <div className="field">
      背景素材
      <div className="gallery">
        {[
          "sky",
          "sea",
          "dawn",
          "city",
          "grove",
          "hills",
          "lake",
          "road",
          "mist",
          "stars",
          "sunset",
          "band",
        ].map((bg) => (
          <Button
            buttonType="default"
            type="button"
            key={bg}
            className={bg === value ? "outline" : ""}
            onClick={() => onChange(bg)}
          >
            <img src={art(bg)} alt={bg} />
          </Button>
        ))}
      </div>
      <div className="line">
        <label>
          纯色
          <Input
            type="color"
            value={value.startsWith("#") ? value : "#163453"}
            onChange={(e) => onChange(e.target.value)}
          />
        </label>
        {local &&
          (native ? (
            <Button
              buttonType="default"
              type="button"
              onClick={async () => {
                try {
                  const v = await importMedia("background");
                  if (v) onChange(v);
                } catch (e) {
                  toast(e.message);
                }
              }}
            >
              <Upload />
              上传背景图片
            </Button>
          ) : (
            <label className="button">
              <Upload />
              上传背景图片
              <Input
                hidden
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={async (e) => {
                  try {
                    const v = await importMedia(
                      "background",
                      e.target.files[0],
                    );
                    if (v) onChange(v);
                  } catch (e) {
                    toast(e.message);
                  }
                }}
              />
            </label>
          ))}
        {(value.startsWith("local:") || value.startsWith("server:")) &&
          (movie(value) ? (
            <video src={art(value)} muted width="64" />
          ) : (
            <img src={art(value)} width="64" />
          ))}
      </div>
    </div>
  );
}
function Settings({
  d,
  submit,
  show,
  toast,
}: Pick<AdminProps, "d" | "show" | "toast"> & { submit: Submit }) {
  const [c, set] = useState(d.config);
  const assign = <K extends keyof Configuration>(k: K, v: Configuration[K]) =>
    set((old) => ({ ...old, [k]: v }));
  async function chooseImage(
    key: keyof Configuration,
    e?: React.ChangeEvent<HTMLInputElement>,
  ) {
    try {
      const file = (e?.target as HTMLInputElement)?.files?.[0];
      if (!native && !file) return;
      const value = native
        ? await pickMedia("background")
        : await uploadMedia(file);
      if (value)
        assign(
          key,
          key === "webBackdrop" ? value.replace(/^local:/, "server:") : value,
        );
    } catch (error) {
      toast(error.message);
    }
  }
  const imageField = (
    key: "mainLeftImage" | "mainRightImage" | "mainBottomImage" | "webBackdrop",
    label: string,
  ) => (
    <div className="main-image-field">
      {native ? (
        <Button
          buttonType="default"
          type="button"
          onClick={() => chooseImage(key)}
        >
          <Upload />
          {label}
        </Button>
      ) : (
        <label className="button">
          <Upload />
          {label}
          <Input
            hidden
            type="file"
            accept=".jpg,.jpeg,.png,.webp"
            onChange={(e) => chooseImage(key, e)}
          />
        </label>
      )}
      {c[key] && (
        <>
          <img src={art(c[key] as string)} alt={label} />
          <Button
            buttonType="default"
            type="button"
            onClick={() => assign(key, "")}
          >
            移除图片
          </Button>
        </>
      )}
    </div>
  );
  type AppearanceKey = "sideAppearance" | "voteAppearance" | "judgeAppearance";
  const appearance = (key: AppearanceKey): WebAppearance =>
    c[key] ?? {
      backdrop: (c.webBackdrop || c.backdrop).replace(/^local:/, "server:"),
      fit: "contain",
      leftImage:
        key === "sideAppearance"
          ? (c.mainLeftImage || "").replace(/^local:/, "server:")
          : "",
      rightImage:
        key === "sideAppearance"
          ? (c.mainRightImage || "").replace(/^local:/, "server:")
          : "",
      bottomImage:
        key === "sideAppearance"
          ? (c.mainBottomImage || "").replace(/^local:/, "server:")
          : "",
    };
  function changeAppearance(
    key: AppearanceKey,
    field: keyof WebAppearance,
    value: string,
  ) {
    assign(key, { ...appearance(key), [field]: value });
  }
  async function chooseWebImage(
    key: AppearanceKey,
    field: keyof WebAppearance,
    e?: React.ChangeEvent<HTMLInputElement>,
  ) {
    try {
      const file = e?.target.files?.[0];
      if (!native && !file) return;
      const value = native
        ? await pickMedia("background")
        : await uploadMedia(file);
      if (value)
        changeAppearance(key, field, value.replace(/^local:/, "server:"));
    } catch (error) {
      toast(error.message);
    } finally {
      if (e?.target) e.target.value = "";
    }
  }
  const webImageField = (
    key: AppearanceKey,
    field: keyof WebAppearance,
    label: string,
  ) => {
    const value = appearance(key)[field];
    return (
      <div className="web-image-field" key={field}>
        <span>{label}</span>
        <div className="web-image-actions">
          {native ? (
            <Button
              buttonType="default"
              type="button"
              onClick={() => chooseWebImage(key, field)}
            >
              <Upload />
              上传图片
            </Button>
          ) : (
            <label className="button">
              <Upload />
              上传图片
              <Input
                hidden
                type="file"
                accept=".jpg,.jpeg,.png,.webp"
                onChange={(e) => chooseWebImage(key, field, e)}
              />
            </label>
          )}
          {value && (
            <Button
              buttonType="link"
              type="button"
              onClick={() => changeAppearance(key, field, "")}
            >
              移除
            </Button>
          )}
        </div>
        {value && <img src={art(value)} alt={label} />}
      </div>
    );
  };
  const webAppearanceFields = (key: AppearanceKey, label: string) => (
    <details
      className="web-appearance-settings"
      open={key === "voteAppearance"}
    >
      <summary>{label}</summary>
      {webImageField(key, "backdrop", "背景图片")}
      <label>
        背景填充方式
        <Select
          value={appearance(key).fit}
          onChange={(e) => changeAppearance(key, "fit", e.target.value)}
        >
          <option value="width">按宽度填充（等比缩放）</option>
          <option value="height">按高度填充（等比缩放）</option>
          <option value="contain">完整显示（等比缩放）</option>
        </Select>
      </label>
      {key !== "judgeAppearance" && (
        <div className="web-decoration-fields">
          {webImageField(key, "leftImage", "左上角图片")}
          {webImageField(key, "rightImage", "右上角图片")}
          {webImageField(key, "bottomImage", "底部图片")}
        </div>
      )}
    </details>
  );
  const toggle = (
    k: "voteChange" | "single" | "trim" | "detail",
    t: string,
  ) => (
    <label className="toggle">
      {t}
      <Input
        type="checkbox"
        checked={c[k]}
        onChange={(e) => assign(k, e.target.checked)}
      />
    </label>
  );
  const number = (
    k: "duration" | "scale" | "decimals" | "top" | "weight",
    t: string,
    min: number,
    max: number,
  ) => (
    <label>
      {t}
      <Input
        type="number"
        min={min}
        max={max}
        required
        value={c[k] ?? ""}
        onChange={(e) =>
          assign(k, e.target.value === "" ? null : Number(e.target.value))
        }
      />
    </label>
  );
  const select = (
    k: "basis" | "ties",
    t: string,
    map: Record<string, string>,
  ) => (
    <label>
      {t}
      <Select
        value={c[k]}
        onChange={(e) => assign(k, e.target.value as Configuration[typeof k])}
      >
        {Object.entries(map).map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </Select>
    </label>
  );
  const dims = c.dimensions;
  function dim(i: number, k: string, v: string | number) {
    assign(
      "dimensions",
      dims.map((a, n) => (i === n ? { ...a, [k]: v } : a)),
    );
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit({ action: "config", config: c });
      }}
    >
      <div className="settings-columns">
        <div>
          <label>
            主标题（比赛名称上方）
            <Input
              maxLength={100}
              value={c.mainTitle || ""}
              onChange={(e) => assign("mainTitle", e.target.value)}
              placeholder="留空隐藏主标题"
            />
          </label>
          <label>
            比赛名称
            <Input
              required
              maxLength={40}
              value={c.title}
              onChange={(e) => assign("title", e.target.value)}
            />
          </label>
          <h3>主页面文案与图片</h3>
          <p>
            左上角、右上角和底部可同时显示文字和图片，留空即隐藏。此处配置背投主页面，副屏和观众端图片单独配置，图片最大
            12 MB。
          </p>
          {(["mainLeft", "mainRight", "mainBottom"] as const).map((k, i) => (
            <div className="main-label-field" key={k}>
              <label>
                {["左上角", "右上角", "底部"][i]}
                <Input
                  maxLength={100}
                  value={c[k] || ""}
                  onChange={(e) => assign(k, e.target.value)}
                />
              </label>
              {imageField(`${k}Image`, "配置图片")}
            </div>
          ))}
          <label>
            副标题
            <Input
              maxLength={100}
              value={c.subtitle || ""}
              onChange={(e) => assign("subtitle", e.target.value)}
            />
          </label>
        </div>
        <div>
          <h3>背投背景</h3>
          <Background
            value={c.backdrop}
            onChange={(v) => assign("backdrop", v)}
            local
            toast={toast}
          />
          <label>
            主页面与节目背景特效
            <Select
              value={c.backgroundEffect || "glow"}
              onChange={(e) =>
                assign(
                  "backgroundEffect",
                  e.target.value as Configuration["backgroundEffect"],
                )
              }
            >
              <option value="glow">流动柔光</option>
              <option value="particles">星光粒子</option>
              <option value="none">关闭特效</option>
            </Select>
          </label>
          <p>仅在主页面和节目背景页显示，节目视频和全屏图片保持原始画面。</p>
          <h3>网页端背景与图片</h3>
          <p>
            各端独立上传到服务器，图片最大 12
            MB。背景等比缩放，超出区域居中裁切，留白区域使用同图模糊铺底。顶部和底部图片留空即隐藏。
          </p>
          {webAppearanceFields("sideAppearance", "副屏")}
          {webAppearanceFields("voteAppearance", "观众端")}
          {webAppearanceFields("judgeAppearance", "评委端")}
        </div>
        <div>
          <h3>观众投票</h3>
          <div className="pair">
            {number("duration", "时长（秒）", 5, 60)}
            {toggle("voteChange", "允许改选")}
          </div>
          <h3>评委评分</h3>
          <div className="pair">
            {number("scale", "满分", 1, 1000)}
            {number("decimals", "小数位数", 0, 3)}
          </div>
          {toggle("single", "限制单设备登录")}
          <p>评分提交后有 10 秒反悔期，期满自动生效并锁定。</p>
          {toggle("trim", "至少 3 份评分时去掉一个最高分和最低分")}
          {toggle("detail", "公布分数时显示评委明细")}
          <div className="line">
            评分方式
            <Button
              type="button"
              onClick={() =>
                assign(
                  "dimensions",
                  dims.length
                    ? []
                    : [
                        { name: "演唱技巧", weight: 60 },
                        { name: "舞台表现", weight: 40 },
                      ],
                )
              }
            >
              {dims.length ? "切换为单一总分" : "切换为多维加权"}
            </Button>
          </div>
          {dims.map((v, i) => (
            <div className="line" key={i}>
              <Input
                required
                placeholder="维度"
                value={v.name}
                onChange={(e) => dim(i, "name", e.target.value)}
              />
              <Input
                type="number"
                required
                min="1"
                max="100"
                value={v.weight || ""}
                onChange={(e) => dim(i, "weight", +e.target.value)}
              />
              %
              <Button
                type="button"
                onClick={() =>
                  assign(
                    "dimensions",
                    dims.filter((_, n) => i !== n),
                  )
                }
              >
                <X />
              </Button>
            </div>
          ))}
          {!!dims.length && (
            <Button
              type="button"
              onClick={() =>
                assign("dimensions", [...dims, { name: "", weight: 0 }])
              }
            >
              ＋ 添加维度（权重合计 100%）
            </Button>
          )}
          <h3>最终排名</h3>
          <div className="pair">
            {select("basis", "排名依据", {
              judge: "评委平均分",
              mixed: "综合分",
            })}
            {number("top", "展示前 N 名（0 为全部）", 0, 10000)}
          </div>
          {c.basis === "mixed" && (
            <>
              {number("weight", "评委权重（%）", 0, 100)}
              <p>
                观众权重 {100 - c.weight}%，按喜欢率折算至满分，零票计 0 分。
              </p>
            </>
          )}
          {select("ties", "同分处理", {
            shared: "并列同名次",
            order: "出场顺序优先",
            score: "评委分高者优先，再按出场顺序",
          })}
          <h3>颁奖画面</h3>
          <p>设置奖项名称、获奖来源、名次范围和集体奖名单。</p>
          <Button type="button" onClick={() => show("awards")}>
            打开颁奖画面与配置
          </Button>
        </div>
      </div>
      <div className="actions">
        <Button
          type="button"
          className="danger"
          onClick={() =>
            show("confirm", {
              title: "重置本场比赛？",
              body:
                "清除" +
                (d.mode === "live" ? "正式" : "彩排") +
                "场的评分、投票、抽奖参与名单、中奖记录及节目进度，保留观众设备编号、奖品配置、节目单、评委与配置。此操作无法撤回。",
              action: { action: "reset", confirm: d.mode },
            })
          }
        >
          重置本场数据
        </Button>
        <Button className="primary">保存设置</Button>
      </div>
    </form>
  );
}
function ManualScore({
  d,
  submit,
  busy,
}: Pick<AdminProps, "d"> & { submit: Submit; busy: boolean }) {
  const [id, select] = useState(d.judges[0]?.id || "");
  const [saved] = useState(() => ({
    current: d.current,
    epoch: d.epoch,
    program: d.program,
    scores: d.scores[d.current] || {},
    pending: d.pendingIds || {},
  }));
  const existing = saved.scores[id] || null;
  const pending = saved.pending[id] || null;
  const [parts, setParts] = useState(
    existing?.parts || Array(d.config.dimensions.length || 1).fill(""),
  );
  const [confirmed, confirm] = useState(false);
  function choose(value: string) {
    select(value);
    setParts(
      saved.scores[value]?.parts ||
        Array(d.config.dimensions.length || 1).fill(""),
    );
    confirm(false);
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit({
          action: "manualScore",
          current: saved.current,
          epoch: saved.epoch,
          judge: id,
          parts: parts.map(Number),
          expected: existing,
          pending,
          overwrite: confirmed,
        });
      }}
    >
      <h3>
        {saved.program?.name} · {saved.program?.artist}
      </h3>
      <p>
        操作员代评委录入，提交后立即生效，不经过 10
        秒反悔期。分数会同步到该评委端，操作将记入日志。
      </p>
      <label>
        选择评委
        <Select required value={id} onChange={(e) => choose(e.target.value)}>
          {d.judges.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name} · {j.id}
            </option>
          ))}
        </Select>
      </label>
      {(d.config.dimensions.length
        ? d.config.dimensions
        : [{ name: "总分", weight: 100 }]
      ).map((dim, i) => (
        <label key={id + i}>
          {dim.name}
          {d.config.dimensions.length ? `（权重 ${dim.weight}%）` : ""}
          <Input
            type="number"
            required
            min="0"
            max={d.config.scale}
            step={1 / 10 ** d.config.decimals}
            value={parts[i]}
            onChange={(e) =>
              setParts(parts.map((v, n) => (n === i ? e.target.value : v)))
            }
          />
        </label>
      ))}
      {(existing || pending) && (
        <label className="toggle">
          {pending
            ? "确认替换反悔期中的评分"
            : `确认覆盖已生效评分 ${existing.value.toFixed(d.config.decimals)}`}
          <Input
            type="checkbox"
            required
            checked={confirmed}
            onChange={(e) => confirm(e.target.checked)}
          />
        </label>
      )}
      {d.reveal && (
        <p className="error">分数已公布，无法录入。需先关闭公布分数。</p>
      )}
      <div className="actions">
        <Button
          className="primary"
          disabled={busy || !id || d.reveal || d.program?.type !== "contest"}
        >
          确认录入
        </Button>
      </div>
    </form>
  );
}
function Awards({
  d,
  send,
  toast,
  close,
}: Pick<AdminProps, "d" | "send" | "toast"> & { close(): void }) {
  const configuredAwards = Array.isArray(d.config?.awards)
    ? d.config.awards
    : [];
  const [items, set] = useState(configuredAwards);
  const [busy, lock] = useState(false);
  const [tab, select] = useState("show");
  const change = (
    id: string,
    k: keyof AwardConfig,
    v: string | number | boolean,
  ) => set(items.map((a) => (a.id === id ? { ...a, [k]: v } : a)));
  const dirty = JSON.stringify(items) !== JSON.stringify(configuredAwards);
  async function save() {
    lock(true);
    const ok = await send({ action: "awardConfig", awards: items }, true);
    lock(false);
    if (ok) {
      toast("奖项配置已保存");
      select("show");
    }
  }
  if (!Array.isArray(d.config?.awards) || !Array.isArray(d.awards))
    return (
      <>
        <p role="alert">
          当前服务未提供奖项数据，请更新并重启服务后重新打开。已有比赛数据不受影响。
        </p>
        <Button onClick={close}>返回控制台</Button>
      </>
    );
  return (
    <>
      <div className="segments">
        <Button
          buttonType="default"
          className={tab === "show" ? "on" : ""}
          onClick={() => select("show")}
        >
          预览与展示
        </Button>
        <Button
          buttonType="default"
          className={tab === "config" ? "on" : ""}
          onClick={() => select("config")}
        >
          奖项配置
        </Button>
      </div>
      {tab === "show" ? (
        <>
          <p>
            自动奖项实时读取已生效成绩或喜欢票数，遵循同分规则。集体奖使用配置名单。
          </p>
          <div className="awards-grid">
            {(Array.isArray(d.awards)
              ? d.awards
              : configuredAwards.map((a) => ({ ...a, rows: [] as AwardRow[] }))
            )
              .filter((a) => a.enabled)
              .map((a) => (
                <section className="award-preview" key={a.id}>
                  <h3>{a.title}</h3>
                  <small>
                    {a.source === "manual"
                      ? "手动名单"
                      : a.source === "popular"
                        ? "人气投票榜"
                        : "评委评分榜"}
                  </small>
                  <p>
                    {(a.rows || []).map((r) => r.artist).join("、") ||
                      "暂无获奖名单"}
                  </p>
                  <Button
                    className="primary"
                    disabled={busy || !(a.rows || []).length}
                    onClick={async () => {
                      lock(true);
                      if (await send({ action: "award", id: a.id }, true))
                        close();
                      lock(false);
                    }}
                  >
                    展示{a.title}
                  </Button>
                </section>
              ))}
          </div>
        </>
      ) : (
        <>
          <p>
            自动来源按名次范围选取，含边界并列选手。手动名单每行一个获奖集体。
          </p>
          <div className="award-configs">
            {items.map((a) => (
              <section className="award-config" key={a.id}>
                <div className="line">
                  <label className="toggle">
                    启用
                    <Input
                      type="checkbox"
                      checked={a.enabled}
                      onChange={(e) =>
                        change(a.id, "enabled", e.target.checked)
                      }
                    />
                  </label>
                  <Button
                    onClick={() => set(items.filter((x) => x.id !== a.id))}
                  >
                    删除奖项
                  </Button>
                </div>
                <div className="pair">
                  <label>
                    奖项名称
                    <Input
                      maxLength={40}
                      value={a.title}
                      onChange={(e) => change(a.id, "title", e.target.value)}
                    />
                  </label>
                  <label>
                    获奖来源
                    <Select
                      value={a.source}
                      onChange={(e) => change(a.id, "source", e.target.value)}
                    >
                      <option value="judge">评委评分榜</option>
                      <option value="popular">人气投票榜</option>
                      <option value="manual">手动配置名单</option>
                    </Select>
                  </label>
                </div>
                {a.source === "manual" ? (
                  <label>
                    获奖集体（每行一个）
                    <TextArea
                      rows={4}
                      maxLength={5000}
                      value={a.names}
                      onChange={(e) => change(a.id, "names", e.target.value)}
                    />
                  </label>
                ) : (
                  <div className="pair">
                    <label>
                      起始名次
                      <Input
                        type="number"
                        min="1"
                        max="1000"
                        value={a.from}
                        onChange={(e) => change(a.id, "from", +e.target.value)}
                      />
                    </label>
                    <label>
                      名次数量
                      <Input
                        type="number"
                        min="1"
                        max="1000"
                        value={a.count}
                        onChange={(e) => change(a.id, "count", +e.target.value)}
                      />
                    </label>
                  </div>
                )}
              </section>
            ))}
          </div>
          <div className="actions">
            <Button
              onClick={() =>
                set([
                  ...items,
                  {
                    id: crypto.randomUUID(),
                    title: "新增奖项",
                    source: "manual",
                    from: 1,
                    count: 1,
                    enabled: true,
                    names: "",
                  },
                ])
              }
            >
              添加奖项
            </Button>
            <Button
              className="primary"
              disabled={busy || !dirty}
              onClick={save}
            >
              保存奖项配置
            </Button>
          </div>
        </>
      )}
    </>
  );
}
function Entry({
  url,
  title,
  toast,
}: {
  url: string;
  title: string;
  toast: Toast;
}) {
  return (
    <section className="entry">
      <h3>{title}</h3>
      <QR text={url} />
      <Input
        className="entry-url"
        aria-label={title + "链接"}
        readOnly
        value={url}
        onFocus={(e) => e.target.select()}
      />
      <Button
        onClick={async () => {
          try {
            await copyText(url);
            toast("链接已复制");
          } catch (e) {
            toast(e.message);
          }
        }}
      >
        <Copy />
        复制链接
      </Button>
    </section>
  );
}
function Audit() {
  const [rows, set] = useState<AuditRow[]>([]);
  useEffect(() => {
    api<AuditRow[]>("audit")
      .then(set)
      .catch(() => set([]));
  }, []);
  return rows.map((r) => (
    <div className="line" key={r.seq}>
      <small>
        {new Date(r.ts).toLocaleString("zh-CN", { hour12: false })} ·{" "}
        {r.mode === "live" ? "正式" : "彩排"}
      </small>
      <span>{labels[r.action] || r.action}</span>
      <span>{r.detail}</span>
    </div>
  ));
}
export default function Dialog({
  d,
  dialog: { type, item },
  show,
  send,
  close,
  logout,
  toast,
}: AdminProps & {
  dialog: DialogState;
  close(): void;
  logout(): Promise<void>;
}) {
  const q = (typeof item === "object" ? item : undefined) as DialogItem;
  const [bg, setBg] = useState(q?.bg || "sky");
  const [photo, setPhoto] = useState(q?.photo || "");
  const [video, setVideo] = useState(q?.video || "");
  const [kind, setKind] = useState(
    typeof item === "string" &&
      ["judge", "popular", "configured"].includes(item)
      ? (item as RankingKind)
      : d.rankingKind || "judge",
  );
  const ranks = d.rankings?.[kind] || [];
  const [busy, lock] = useState(false);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  async function submit(b: ControlRequest, back?: string) {
    if (busy) return;
    lock(true);
    if (await send(b, true)) {
      back ? show(back) : close();
      toast("操作已完成");
    }
    lock(false);
  }
  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (type === "edit")
      submit(
        {
          ...data,
          action: "program",
          id: q?.id,
          bg,
          photo,
          video,
          order: +data.order,
        },
        "programs",
      );
    else if (type === "adjustVotes")
      submit(
        {
          action: "adjustVotes",
          id: q.id,
          likes: +data.likes,
          dislikes: +data.dislikes,
          expected: q.expected,
        },
        "votes",
      );
    else submit({ ...data, action: "judge" }, "judges");
  }
  async function download(type: string) {
    try {
      const blob = await api<Blob>(
        "export/" + type + "?epoch=" + d.epoch,
        null,
        true,
      );
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = d.mode + "-" + type + ".csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 5000);
    } catch (e) {
      toast(e.message);
    }
  }
  const live = d.mode === "live";
  return (
    <Modal
      open
      centered
      footer={null}
      closable={false}
      onCancel={close}
      width="fit-content"
      className="dialog-host"
      wrapClassName="shade"
      styles={{
        container: { padding: 0, background: "transparent", boxShadow: "none" },
        body: { padding: 0 },
      }}
    >
      <section
        className={"dialog dialog-" + type}
        aria-label={titles[type] || q?.title || "现场操作"}
      >
        <header>
          {type === "confirm"
            ? q.title
            : type === "edit" && !q
              ? "添加节目"
              : type === "judge" && !q
                ? "添加评委"
                : titles[type]}
          <Button className="bare" onClick={close} title="关闭">
            <X />
          </Button>
        </header>
        <div className="body">
          {type === "edit" && (
            <form onSubmit={save}>
              <div className="edit-columns">
                <div>
                  <div className="pair">
                    <label>
                      节目名称
                      <Input
                        name="name"
                        required
                        maxLength={40}
                        defaultValue={q?.name}
                      />
                    </label>
                    <label>
                      选手 / 表演者
                      <Input
                        required
                        name="artist"
                        maxLength={40}
                        defaultValue={q?.artist}
                      />
                    </label>
                  </div>
                  <div className="pair">
                    <label>
                      出场序号
                      <Input
                        type="number"
                        name="order"
                        required
                        min="1"
                        max={d.programs.length + Number(!q)}
                        defaultValue={
                          q
                            ? d.programs.findIndex((p) => p.id === q.id) + 1
                            : d.programs.length + 1
                        }
                      />
                    </label>
                    <label>
                      节目类型
                      <Select name="type" defaultValue={q?.type}>
                        <option value="contest">比赛节目</option>
                        <option value="intermission">嘉宾表演</option>
                      </Select>
                    </label>
                  </div>
                  <h3>选手照片</h3>
                  <LocalMedia
                    kind="photo"
                    value={photo}
                    onChange={setPhoto}
                    toast={toast}
                  />
                  <h3>节目背景</h3>
                  <Background value={bg} onChange={setBg} local toast={toast} />
                </div>
                <div className="video-column">
                  <h3>节目视频 / 图片</h3>
                  <p>
                    通过“节目视频 /
                    图片”场景展示。视频背投有声，结束后停留在最后一帧。图片保持静态显示，两者均无文字与特效遮挡。本地图片和视频请随客户端素材一并备份。
                  </p>
                  <LocalMedia
                    kind="video"
                    value={video}
                    onChange={setVideo}
                    toast={toast}
                  />
                </div>
              </div>
              <div className="actions">
                {q && (
                  <Button
                    type="button"
                    className="danger"
                    onClick={() =>
                      show("confirm", {
                        title: "删除节目？",
                        body: q.name,
                        action: { action: "delete", id: q.id },
                      })
                    }
                  >
                    <Trash2 />
                    删除
                  </Button>
                )}
                <Button className="primary">保存节目</Button>
              </div>
            </form>
          )}
          {type === "manualScore" && <ManualScore {...{ d, submit, busy }} />}
          {type === "lottery" && <Lottery {...{ d, send, toast, download }} />}
          {type === "awards" && <Awards {...{ d, send, toast, close }} />}
          {type === "settings" && <Settings {...{ d, submit, show, toast }} />}
          {type === "judges" && (
            <>
              {d.judges.map((j) => (
                <div key={j.id} className="line">
                  <span>
                    {j.id}　{j.name}
                  </span>
                  <Button onClick={() => show("qr", j)}>
                    <QrCode />
                    二维码
                  </Button>
                  <Button onClick={() => show("judge", j)}>
                    <SquarePen />
                    编辑
                  </Button>
                </div>
              ))}
              <Button className="primary" onClick={() => show("judge")}>
                <Plus />
                添加评委
              </Button>
            </>
          )}
          {type === "judge" && (
            <form onSubmit={save}>
              <label>
                评委编号
                <Input
                  required
                  name="id"
                  readOnly={!!q}
                  defaultValue={q?.id}
                  pattern="[a-zA-Z0-9_\-]+"
                />
              </label>
              <label>
                评委姓名
                <Input required name="name" defaultValue={q?.name} />
              </label>
              <label>
                {q ? "重置密码（留空保留原密码）" : "登录密码"}
                <Input
                  type="password"
                  autoComplete="new-password"
                  minLength={6}
                  required={!q}
                  name="password"
                />
              </label>
              <div className="actions">
                {q && (
                  <Button
                    type="button"
                    className="danger"
                    onClick={() =>
                      show("confirm", {
                        title: "移除评委？",
                        body: q.name,
                        action: { action: "removeJudge", id: q.id },
                      })
                    }
                  >
                    移除评委
                  </Button>
                )}
                <Button className="primary">保存评委</Button>
              </div>
            </form>
          )}
          {type === "qr" && (
            <Entry
              title={q.name + " · " + q.id}
              url={d.judgeUrl + "?id=" + encodeURIComponent(q.id)}
              toast={toast}
            />
          )}
          {type === "side" && (
            <div className="pair">
              <Entry title="副屏页面" url={d.sideUrl} toast={toast} />
              <Entry title="观众投票" url={d.voteUrl} toast={toast} />
            </div>
          )}
          {type === "programs" && (
            <>
              <div className="actions">
                <Button className="primary" onClick={() => show("edit")}>
                  <Plus />
                  添加节目
                </Button>
              </div>
              <div className="program-table">
                {d.programs.map((p, i) => (
                  <div className="line" key={p.id}>
                    <span>{pad(i + 1)}</span>
                    {p.photo && (
                      <img className="list-photo" src={art(p.photo)} alt="" />
                    )}
                    <span className="program-label">
                      <b>{p.name}</b>
                      <small>
                        {p.artist} ·{" "}
                        {p.type === "intermission" ? "嘉宾表演" : "比赛节目"}
                      </small>
                    </span>
                    <Button
                      disabled={d.current === p.id}
                      onClick={async () => {
                        if (await send({ action: "select", id: p.id })) close();
                      }}
                    >
                      {d.current === p.id ? "当前节目" : "设为当前"}
                    </Button>
                    <Button onClick={() => show("edit", p)}>
                      <SquarePen />
                      编辑
                    </Button>
                  </div>
                ))}
              </div>
              {!d.programs.length && <p>暂无节目，请添加。</p>}
            </>
          )}
          {type === "reveal" && (
            <>
              <h3>
                {d.program?.name} · {d.program?.artist}
              </h3>
              <p>
                已生效 {Object.keys(d.scores[d.current] || {}).length} /{" "}
                {d.judges.length} 份评分
                {d.pendingCount ? `，${d.pendingCount} 份仍处于反悔期` : ""}
              </p>
              <div className="reveal-value">
                {d.avg?.toFixed(d.config.decimals) ?? "暂无已生效评分"}
              </div>
              <div className="actions">
                <Button
                  className="primary"
                  disabled={d.avg == null || !!d.pendingCount}
                  onClick={() => {
                    const missing = d.judges.filter(
                      (j) => !d.scores[d.current]?.[j.id],
                    );
                    missing.length
                      ? show("confirm", {
                          title: "仍有评委未完成评分",
                          body: `${missing.map((j) => j.name).join("、")} 尚未提交。确认按已有的 ${Object.keys(d.scores[d.current] || {}).length} 份有效成绩公布最终分数？公布后本节目停止评分。`,
                          action: { action: "reveal", on: true, force: true },
                        })
                      : submit({ action: "reveal", on: true });
                  }}
                >
                  公布分数
                </Button>
              </div>
            </>
          )}
          {type === "results" && (
            <>
              <div className="segments ranking-kinds">
                {[
                  ["judge", "评委评分排名"],
                  ["popular", "人气投票排名"],
                  ...(d.config.basis === "mixed"
                    ? [["configured", "综合排名"]]
                    : []),
                ].map(([k, label]) => (
                  <Button
                    buttonType="default"
                    key={k}
                    className={kind === k ? "on" : ""}
                    onClick={() => setKind(k as RankingKind)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <p>
                {kind === "popular"
                  ? "按喜欢票数排序，背投同步显示喜欢票数。"
                  : kind === "judge"
                    ? "按评委平均分排序，应用去最高最低分配置。"
                    : "按比赛设置中的评委与观众权重排序。"}
              </p>
              {kind === "popular" && (
                <Button onClick={() => show("votes")}>管理与修改票数</Button>
              )}
              <div className="line">
                <h3>
                  排名预览 · {d.config.top ? `Top ${d.config.top}` : "全部"}
                </h3>
                <Button onClick={() => show("settings")}>设置显示数量</Button>
              </div>
              <table>
                <thead>
                  <tr>
                    {[
                      "名次",
                      "节目",
                      "选手",
                      kind === "popular" ? "喜欢票数" : "得分",
                    ].map((k) => (
                      <th key={k}>{k}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ranks.map((r) => (
                    <tr key={r.id}>
                      <td>{pad(r.rank)}</td>
                      <td>{r.name}</td>
                      <td>{r.artist}</td>
                      <td>
                        {kind === "popular"
                          ? r.value
                          : r.value.toFixed(d.config.decimals)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!ranks.length && <p>暂无记录</p>}
              <div className="actions">
                <Button onClick={() => download("scores")}>
                  <Download />
                  成绩 CSV
                </Button>
                <Button onClick={() => download("votes")}>
                  <Download />
                  投票 CSV
                </Button>
                <Button
                  className="primary"
                  disabled={!ranks.length}
                  onClick={() =>
                    submit({
                      action: "ranking",
                      on: !(d.ranking && d.rankingKind === kind),
                      kind,
                    })
                  }
                >
                  {d.ranking && d.rankingKind === kind
                    ? "关闭排名"
                    : "公布当前排名"}
                </Button>
              </div>
            </>
          )}
          {type === "votes" && (
            <>
              <p>
                修改后的票数用于人气排名、综合分和导出，原始投票记录保留。修改后新增的投票继续累计。
              </p>
              <table>
                <thead>
                  <tr>
                    {["节目", "选手", "喜欢", "不感兴趣", "操作"].map((t) => (
                      <th key={t}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {d.programs
                    .filter((p) => p.type === "contest")
                    .map((p) => {
                      const v = d.voteTotals?.[p.id] || { likes: 0, total: 0 };
                      return (
                        <tr key={p.id}>
                          <td>{p.name}</td>
                          <td>{p.artist}</td>
                          <td>{v.likes}</td>
                          <td>{v.total - v.likes}</td>
                          <td>
                            <Button
                              onClick={() =>
                                show("adjustVotes", {
                                  ...p,
                                  expected: {
                                    likes: v.likes,
                                    dislikes: v.total - v.likes,
                                  },
                                })
                              }
                            >
                              修改票数
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </>
          )}
          {type === "adjustVotes" && (
            <form onSubmit={save}>
              <h3>
                {q.name} · {q.artist}
              </h3>
              <p>保存后立即更新排名，操作日志会记录修改前后的票数。</p>
              <div className="pair">
                <label>
                  喜欢票数
                  <Input
                    name="likes"
                    type="number"
                    min="0"
                    max="1000000000"
                    step="1"
                    required
                    defaultValue={q.expected.likes}
                  />
                </label>
                <label>
                  不感兴趣票数
                  <Input
                    name="dislikes"
                    type="number"
                    min="0"
                    max="1000000000"
                    step="1"
                    required
                    defaultValue={q.expected.dislikes}
                  />
                </label>
              </div>
              <div className="actions">
                <Button type="button" onClick={() => show("votes")}>
                  返回
                </Button>
                <Button className="primary" disabled={busy}>
                  保存票数
                </Button>
              </div>
            </form>
          )}
          {type === "audit" && <Audit />}
          {type === "user" && (
            <>
              <p>{d.title}</p>
              <Button onClick={() => show("settings")}>比赛设置</Button>　
              <Button onClick={logout}>
                <LogOut />
                退出登录
              </Button>
            </>
          )}
          {type === "zoom" && <Stage data={d} />}
          {type === "mode" && (
            <>
              <p>
                切换到{live ? "彩排" : "正式"}
                模式后，将结束当前评分与投票，并载入独立的节目、评委与比赛数据。评委需要重新登录。
              </p>
              <Button
                className="primary"
                onClick={() =>
                  submit({ action: "mode", value: live ? "rehearsal" : "live" })
                }
              >
                切换到{live ? "彩排" : "正式"}模式
              </Button>
            </>
          )}
          {type === "confirm" && (
            <>
              <p className="confirmation-body">{q.body}</p>
              <div className="actions">
                <Button onClick={close}>取消</Button>
                <Button
                  className="primary"
                  disabled={busy}
                  onClick={() => submit(q.action)}
                >
                  确认
                </Button>
              </div>
            </>
          )}
        </div>
      </section>
    </Modal>
  );
}
