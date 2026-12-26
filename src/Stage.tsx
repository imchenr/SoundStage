import type {
  StageSnapshot,
  CommonSnapshot,
  BackgroundFit,
  RankingRow,
  Award,
  LotteryRound,
  BackgroundEffect,
} from "../shared/types";
import React, { useEffect, useState, useRef } from "react";
import QRCode from "qrcode";
import { Trophy } from "lucide-react";
import { art, movie, pad, useTime } from "./client";
export function QR({ text }: { text: string }) {
  const [src, set] = useState("");
  useEffect(() => {
    QRCode.toDataURL(text, {
      width: 640,
      margin: 3,
      errorCorrectionLevel: "M",
    }).then(set);
  }, [text]);
  return src ? <img className="qr" src={src} alt="扫码进入" /> : null;
}
function BackgroundEffects({ effect }: { effect: BackgroundEffect }) {
  if (effect === "none") return null;
  return (
    <div className={"stage-effects effect-" + effect} aria-hidden="true">
      {effect === "particles" ? (
        Array.from({ length: 24 }, (_, i) => (
          <i
            key={i}
            style={{
              left: `${(i * 41 + 7) % 100}%`,
              top: `${(i * 29 + 13) % 100}%`,
              width: `${0.12 + (i % 3) * 0.08}cqw`,
              height: `${0.12 + (i % 3) * 0.08}cqw`,
              animationDelay: `${-i * 1.7}s`,
              animationDuration: `${12 + (i % 5) * 3}s`,
            }}
          />
        ))
      ) : (
        <>
          <i />
          <i />
          <i />
        </>
      )}
    </div>
  );
}
export function Backdrop({
  bg,
  contain = false,
  fit,
}: {
  bg?: string;
  contain?: boolean;
  fit?: BackgroundFit;
}) {
  const mode = fit || (contain ? "contain" : undefined);
  const [layers, update] = useState([bg]);
  const [visible, show] = useState(bg);
  const [failed, fail] = useState(false);
  useEffect(() => {
    fail(false);
    if (!bg || bg[0] === "#" || (!art(bg) && bg.startsWith("local:"))) {
      show(bg);
    }
    update((arr) => [...new Set([visible, bg])]);
  }, [bg]);
  useEffect(() => {
    if (visible !== bg) return;
    const t = setTimeout(() => update([bg]), 650);
    return () => clearTimeout(t);
  }, [visible, bg]);
  return (
    <>
      {mode && bg && !bg.startsWith("#") && art(bg) && (
        <img className="bg ambient show" src={art(bg)} alt="" />
      )}
      {layers.map((k) => {
        const props = {
          className:
            "bg " +
            (visible === k ? "show" : "") +
            (mode && k && !k.startsWith("#") ? " fit-" + mode : ""),
          onError: () => k === bg && fail(true),
        };
        if (!k || k[0] === "#")
          return (
            <div
              key={k || "empty"}
              {...props}
              style={{ background: k || "#000" }}
            />
          );
        return movie(k) ? (
          <video
            key={k}
            {...props}
            muted
            loop
            playsInline
            autoPlay
            preload="auto"
            src={art(k)}
            onLoadedData={() => k === bg && show(k)}
          />
        ) : (
          <img
            key={k}
            {...props}
            alt=""
            src={art(k) || undefined}
            onLoad={() => k === bg && show(k)}
          />
        );
      })}
      {failed && <div className="bg show" style={{ background: "#101522" }} />}
    </>
  );
}
export function WebImages({
  data,
  stage = false,
}: {
  data: Pick<
    CommonSnapshot,
    "webLeftImage" | "webRightImage" | "webBottomImage"
  >;
  stage?: boolean;
}) {
  return (
    <div
      className={"web-images" + (stage ? " stage-images" : "")}
      aria-hidden="true"
    >
      {(["Left", "Right", "Bottom"] as const).map((position) => {
        const image = data[`web${position}Image`];
        return image && art(image) ? (
          <img
            key={position}
            className={"web-image-" + position.toLowerCase()}
            src={art(image)}
            alt=""
          />
        ) : null;
      })}
    </div>
  );
}
export function WebBackground({
  data,
}: {
  data: Pick<
    CommonSnapshot,
    | "webBackdrop"
    | "webBackdropFit"
    | "webLeftImage"
    | "webRightImage"
    | "webBottomImage"
  >;
}) {
  return (
    <>
      {data.webBackdrop && (
        <div className="web-backdrop">
          <Backdrop
            bg={data.webBackdrop}
            fit={data.webBackdropFit || "contain"}
          />
        </div>
      )}
      <WebImages data={data} />
    </>
  );
}
function Leaders({
  rows = [],
  decimals,
  kind,
}: {
  rows?: RankingRow[];
  decimals?: number;
  kind?: string;
}) {
  const time = useTime(1000);
  const start = useRef(time);
  const page =
    Math.floor((time - start.current) / 8000) %
    Math.max(1, Math.ceil(rows.length / 5));
  const trophy = (rank: number) => {
    if (kind === "popular" && rank === 1) return "gold";
    if (kind === "judge" && rank <= 3)
      return ["gold", "silver", "bronze"][rank - 1];
    return "";
  };
  return (
    <section
      className="leaders"
      style={
        {
          "--rank-digits": `${Math.max(2, ...rows.map((row) => String(row.rank).length))}ch`,
        } as React.CSSProperties
      }
    >
      <h1>
        {kind === "popular"
          ? "人气投票排名"
          : kind === "configured"
            ? "综合排名"
            : "评委评分排名"}
      </h1>
      {rows.slice(page * 5, page * 5 + 5).map((r) => (
        <div key={r.id}>
          <b className="rank-badge" aria-label={`第 ${r.rank} 名`}>
            <span className="rank-icon" aria-hidden="true">
              {trophy(r.rank) && (
                <Trophy className={"rank-trophy " + trophy(r.rank)} />
              )}
            </span>
            <span className="rank-number">{pad(r.rank)}</span>
          </b>
          {r.photo && art(r.photo) && (
            <img className="leader-photo" src={art(r.photo)} alt="" />
          )}
          <span>
            {r.name} · {r.artist}
          </span>
          <strong>
            {kind === "popular" ? r.value + " 票" : r.value.toFixed(decimals)}
          </strong>
        </div>
      ))}
    </section>
  );
}
function FinalScore({ value, decimals }: { value: number; decimals: number }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      return;
    }
    setDisplay(0);
    let frame: number;
    const start = performance.now() + 450;
    const update = (now: number) => {
      const progress = Math.max(0, Math.min(1, (now - start) / 1200));
      setDisplay(value * (1 - Math.pow(1 - progress, 3)));
      if (progress < 1) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return (
    <strong
      className="final-score-value"
      aria-label={`最终得分 ${value.toFixed(decimals)}`}
    >
      <span aria-hidden="true">{display.toFixed(decimals)}</span>
    </strong>
  );
}
function ScoreOrbit({
  values = [],
  decimals,
  active,
}: {
  values?: number[];
  decimals?: number;
  active?: boolean;
}) {
  return (
    <div className="score-orbit">
      <div className="orbit-track">
        <div className="orbit-spin">
          {values.map((value, i) => (
            <div
              className="orbit-position"
              key={i}
              style={{ transform: `rotate(${(i * 360) / values.length}deg)` }}
            >
              <div className="orbit-offset">
                <div
                  style={{
                    transform: `rotate(${(-i * 360) / values.length}deg)`,
                  }}
                >
                  <span className="orbit-value">{value.toFixed(decimals)}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="orbit-center">
        <h1>
          {active ? "评委评分中" : values.length ? "评分已结束" : "等待评分"}
        </h1>
        <p>
          {values.length
            ? `已收到 ${values.length} 份评分`
            : "等待评委确认提交"}
        </p>
      </div>
    </div>
  );
}
function AwardScene({ award }: { award?: Award }) {
  const time = useTime(1000);
  const start = useRef(time);
  if (!award) return null;
  const rows = award.rows || [];
  const page =
    Math.floor((time - start.current) / 8000) %
    Math.max(1, Math.ceil(rows.length / 10));
  const multi = rows.length > 1;
  const pageRows = rows.slice(page * 10, page * 10 + 10);
  return (
    <section
      className={
        "award-stage " +
        (multi ? "multiple" : "single") +
        (rows.length > 1 && rows.length <= 3 ? " compact" : "")
      }
    >
      <div className="award-kicker award-title-in">荣耀时刻 · AWARDS</div>
      <h1 className="award-title-in">{award.title}</h1>
      <div
        className="award-winners award-winners-in"
        key={page}
        style={
          multi
            ? {
                gridTemplateColumns: `repeat(${Math.min(10, pageRows.length)}, minmax(0, 1fr))`,
                width: `${Math.min(96, Math.max(36, pageRows.length * 18))}%`,
              }
            : undefined
        }
      >
        {pageRows.map((r, i) => (
          <article key={r.id} style={{ animationDelay: `${1.15 + i * 0.08}s` }}>
            {r.photo && art(r.photo) && <img src={art(r.photo)} alt="" />}
            <h2>{r.artist}</h2>
            {r.name && <p>{r.name}</p>}
          </article>
        ))}
      </div>
      <div className="award-bottom">
        {multi ? "星光相聚 · 荣耀同行" : "以热爱赴舞台，以歌声留荣光"}
      </div>
    </section>
  );
}
function LotteryScene({
  lottery,
  voteUrl,
}: {
  lottery?: LotteryRound;
  voteUrl: string;
}) {
  const time = useTime(70);
  const drawing = lottery?.status === "drawing";
  const count = lottery?.count || 1;
  const page =
    lottery?.status === "finished"
      ? Math.floor(
          Math.max(0, time - (lottery.finishedAt || lottery.startedAt)) / 8000,
        ) % Math.max(1, Math.ceil(count / 10))
      : 0;
  const slots = drawing
    ? Array.from({ length: Math.min(10, count) }, () => "")
    : (lottery?.winners || []).slice(page * 10, page * 10 + 10);
  return (
    <section className={"lottery-stage " + (drawing ? "drawing" : "")}>
      <div className="award-kicker">幸运时刻 · LUCKY DRAW</div>
      <h1 className="award-title-in">{lottery?.title || "观众幸运抽奖"}</h1>
      {lottery ? (
        <>
          {lottery.prize && (
            <div className="stage-lottery-prize">
              {lottery.prize.image && (
                <img src={art(lottery.prize.image)} alt={lottery.prize.name} />
              )}
              <span>{lottery.prize.name}</span>
            </div>
          )}
          <p>{drawing ? "幸运编号抽取中…" : "恭喜以下观众中奖"}</p>
          <div className="lottery-numbers" key={lottery.status + page}>
            {slots.map((number, i) => (
              <strong key={i}>
                {drawing
                  ? String(
                      (Math.floor(time / 70) * 7919 + i * 104729) % 1000000,
                    ).padStart(6, "0")
                  : number}
              </strong>
            ))}
          </div>
          <div className="lottery-caption">
            {drawing ? "敬请期待" : "请凭观众投票页上的编号领奖"}
            {count > 10
              ? ` · 共 ${count} 位${drawing ? "" : ` · 第 ${page + 1} 页`}`
              : ""}
          </div>
        </>
      ) : (
        <div className="lottery-entry">
          <QR text={voteUrl} />
          <p>扫码领取您的专属观众编号</p>
        </div>
      )}
    </section>
  );
}
export function Stage({
  data: d,
  side = false,
  output = false,
}: {
  data: StageSnapshot;
  side?: boolean;
  output?: boolean;
}) {
  const time = useTime(150),
    p = d.program,
    voting = d.ends > time;
  const scene = side
    ? d.main || ["award", "lottery"].includes(d.scene)
      ? "main"
      : voting || d.voteScene || d.scoring
        ? "vote"
        : "program"
    : d.scene;
  const bg =
    scene === "standby"
      ? "#000000"
      : scene === "main" ||
          scene === "ranking" ||
          scene === "award" ||
          scene === "lottery" ||
          side
        ? side
          ? (d.webBackdrop ?? d.backdrop)
          : d.backdrop
        : d.bg || d.backdrop;
  const final = d.reveal && d.avg != null;
  const values = d.submitted || [];
  const portrait = !side && d.photo && art(d.photo);
  return (
    <div className="stage">
      {scene === "video" ? (
        movie(d.video) ? (
          <video
            className="performance-video"
            key={p?.id + d.video}
            src={art(d.video)}
            autoPlay
            playsInline
            preload="auto"
            muted={!output}
          />
        ) : (
          <img
            className="performance-image"
            key={p?.id + d.video}
            src={art(d.video)}
            alt=""
          />
        )
      ) : (
        <Backdrop
          bg={bg}
          fit={side ? d.webBackdropFit || "contain" : undefined}
        />
      )}
      {["main", "program"].includes(scene) && (
        <BackgroundEffects effect={d.backgroundEffect || "glow"} />
      )}
      {side && <WebImages data={d} stage />}
      {scene !== "video" && (
        <div
          className={
            "overlay " +
            scene +
            (portrait &&
            (scene === "program" ||
              (["scoring", "score"].includes(scene) && final))
              ? " with-photo"
              : "")
          }
          key={
            scene +
            "-" +
            (p?.id || "") +
            "-" +
            (d.rankingKind || "") +
            "-" +
            (d.award?.id || "") +
            "-" +
            (d.lottery?.id || "")
          }
        >
          {scene === "main" && (
            <>
              <div className="main-left">
                {!side && d.mainLeftImage && art(d.mainLeftImage) && (
                  <img src={art(d.mainLeftImage)} alt="" />
                )}{" "}
                {d.mainLeft}
              </div>
              <div className="main-right">
                {!side && d.mainRightImage && art(d.mainRightImage) && (
                  <img src={art(d.mainRightImage)} alt="" />
                )}{" "}
                {d.mainRight}
              </div>
              <div className="main-heading">
                {d.mainTitle && (
                  <div
                    className="main-title"
                    style={{
                      fontSize: Math.min(2.8, 100 / d.mainTitle.length) + "cqw",
                    }}
                  >
                    {d.mainTitle}
                  </div>
                )}
                <h1
                  style={{
                    fontSize:
                      Math.min(9, 82 / Math.max(1, d.title.length)) + "cqw",
                  }}
                >
                  {d.title}
                </h1>
                {d.subtitle && <div className="artist">{d.subtitle}</div>}
              </div>
              <div className="main-bottom">
                {!side && d.mainBottomImage && art(d.mainBottomImage) && (
                  <img src={art(d.mainBottomImage)} alt="" />
                )}{" "}
                {d.mainBottom}
              </div>
            </>
          )}
          {scene === "program" && p && (
            <div className="program-layout">
              <div className="program-copy">
                {p.type === "intermission" && <em>嘉 宾 表 演</em>}
                <h1
                  style={{
                    fontSize:
                      Math.min(
                        portrait ? 7 : 10.4,
                        (portrait ? 56 : 86) / p.name.length,
                      ) + "cqw",
                  }}
                >
                  {p.name}
                </h1>
                <div className="artist">{p.artist}</div>
              </div>
              {portrait && (
                <img
                  className="contestant-photo"
                  src={portrait}
                  alt={p.artist}
                />
              )}
            </div>
          )}
          {["scoring", "score"].includes(scene) && (
            <>
              {final ? (
                <div className="score-layout">
                  <div className="score-copy">
                    <div className="score-program">
                      {p?.name} · {p?.artist}
                    </div>
                    <div className="final-score">
                      <small>最终得分</small>
                      <FinalScore
                        key={p?.id + ":" + d.avg + ":" + d.decimals}
                        value={d.avg}
                        decimals={d.decimals}
                      />
                    </div>
                  </div>
                  {portrait && (
                    <img
                      className="contestant-photo"
                      src={portrait}
                      alt={p?.artist}
                    />
                  )}
                </div>
              ) : (
                <>
                  <div className="scoring-program">
                    {p?.name} · {p?.artist}
                  </div>
                  <ScoreOrbit
                    values={values}
                    decimals={d.decimals}
                    active={d.scoring}
                  />
                </>
              )}
            </>
          )}
          {scene === "lottery" && (
            <LotteryScene lottery={d.lottery} voteUrl={d.voteUrl} />
          )}
          {scene === "award" && (
            <AwardScene award={d.award} key={d.award?.id} />
          )}
          {scene === "vote" && (
            <div className="audience">
              <QR text={d.voteUrl} />
              <div>
                <div>{p?.name}</div>
                <h1>
                  {voting ? "扫码投票" : d.ends ? "投票已结束" : "等待投票"}
                </h1>
                {voting && <b>{Math.ceil((d.ends - time) / 1000)} s</b>}
              </div>
            </div>
          )}
          {scene === "ranking" && (
            <Leaders
              rows={d.leaders}
              decimals={d.decimals}
              kind={d.rankingKind}
              key={d.rankingKind}
            />
          )}
        </div>
      )}
    </div>
  );
}
