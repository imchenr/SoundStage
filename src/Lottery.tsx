import { Button, Input, Select } from "./ui";
import type { ControlRequest, Prize } from "../shared/types";
import type { AdminProps } from "./types";
type LotteryAction = (
  action: string,
  options?: Omit<ControlRequest, "action">,
) => Promise<boolean>;
import React, { useEffect, useState } from "react";
import { Plus, Upload } from "lucide-react";
import { art, native, pickMedia, uploadMedia } from "./client";
import { QR } from "./Stage";

function PrizeSettings({
  d,
  act,
  busy,
  toast,
}: Pick<AdminProps, "d" | "toast"> & { act: LotteryAction; busy: boolean }) {
  const [editing, edit] = useState<Prize | null>(null);
  const [title, setTitle] = useState("");
  const [name, setName] = useState("");
  const [image, setImage] = useState("");
  const [count, setCount] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [removing, remove] = useState<Prize | null>(null);
  const prizes = d.lotteryPrizes || [];
  function select(prize?: Prize) {
    edit(prize);
    setTitle(prize?.title || "");
    setName(prize?.name || "");
    setImage(prize?.image || "");
    setCount(prize?.count || 1);
    remove(null);
  }
  async function choose(event?: React.ChangeEvent<HTMLInputElement>) {
    setUploading(true);
    try {
      const file = event?.target?.files?.[0];
      if (!native && !file) return;
      const media = native ? await pickMedia("prize") : await uploadMedia(file);
      if (media) setImage(media.replace(/^local:/, "server:"));
    } catch (e) {
      toast(e.message);
    } finally {
      setUploading(false);
      if (event?.target) event.target.value = "";
    }
  }
  return (
    <div className="lottery-prize-config">
      <div className="prize-library">
        <div className="line">
          <h3>已配置奖品</h3>
          <Button disabled={busy || uploading} onClick={() => select(null)}>
            <Plus size={16} />
            新增奖品
          </Button>
        </div>
        {!prizes.length && (
          <p>请提前添加奖项、奖品名称及图片，保存后即可用于抽奖。</p>
        )}
        {prizes.map((p) => (
          <article
            className={
              "prize-library-item " + (editing?.id === p.id ? "selected" : "")
            }
            key={p.id}
          >
            {p.image && <img src={art(p.image)} alt={p.name} />}
            <div>
              <b>{p.title}</b>
              <span>{p.name}</span>
              <small>默认每轮 {p.count} 人</small>
            </div>
            <Button disabled={busy || uploading} onClick={() => select(p)}>
              编辑
            </Button>
            <Button
              className="danger"
              disabled={busy || uploading}
              onClick={() => remove(p)}
            >
              删除
            </Button>
          </article>
        ))}
        {removing && (
          <div className="prize-delete-confirm">
            <p>
              确认删除「{removing.title} · {removing.name}
              」？已开奖记录与图片快照保留。
            </p>
            <Button
              className="danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await act("lotteryPrizeDelete", {
                    id: removing.id,
                    expected: removing,
                  })
                ) {
                  if (editing?.id === removing.id) select(null);
                  remove(null);
                }
              }}
            >
              确认删除奖品
            </Button>
            <Button disabled={busy} onClick={() => remove(null)}>
              取消
            </Button>
          </div>
        )}
      </div>
      <form
        className="prize-editor"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await act("lotteryPrizeSave", {
              id: editing?.id,
              expected: editing,
              prize: { title, name, image, count },
            })
          )
            select(null);
        }}
      >
        <h3>{editing ? "编辑奖品" : "新增奖品"}</h3>
        <fieldset disabled={busy || uploading}>
          <label>
            奖项名称
            <Input
              required
              maxLength={40}
              value={title}
              placeholder="例如 一等奖"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            奖品名称
            <Input
              required
              maxLength={80}
              value={name}
              placeholder="例如 无线耳机"
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            默认每轮人数
            <Input
              type="number"
              required
              min="1"
              max="100"
              step="1"
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
            />
          </label>
          <div className="prize-image-field">
            {image && (
              <img
                className="prize-image-preview"
                src={art(image)}
                alt="奖品图片预览"
              />
            )}
            {native ? (
              <Button type="button" onClick={() => choose()}>
                <Upload size={16} />
                上传奖品图片
              </Button>
            ) : (
              <label className="button">
                <Upload size={16} />
                上传奖品图片
                <Input
                  hidden
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp"
                  onChange={choose}
                />
              </label>
            )}
            {image && (
              <Button type="button" onClick={() => setImage("")}>
                移除图片
              </Button>
            )}
          </div>
          <small>支持 JPG、PNG、WebP，最大 12 MB，图片同步保存到服务器。</small>
        </fieldset>
        <div className="actions">
          <Button className="primary" disabled={busy || uploading}>
            {uploading ? "正在上传…" : "保存奖品"}
          </Button>
          {editing && (
            <Button
              type="button"
              disabled={busy || uploading}
              onClick={() => select(null)}
            >
              取消编辑
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}

export default function Lottery({
  d,
  send,
  toast,
}: Pick<AdminProps, "d" | "send" | "toast">) {
  const prizes = d.lotteryPrizes || [];
  const [tab, setTab] = useState("draw");
  const [prizeId, setPrizeId] = useState(
    d.lottery?.prize?.id || prizes[0]?.id || "",
  );
  const [count, setCount] = useState(d.lottery?.count || prizes[0]?.count || 1);
  const [repeat, setRepeat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelConfirm, confirmCancel] = useState(false);
  const round = d.lottery;
  const drawing = round?.status === "drawing";
  const selected = prizes.find((p) => p.id === prizeId);
  useEffect(() => {
    if (drawing) {
      setPrizeId(round.prize?.id || "");
      setCount(round.count);
      return;
    }
    if (!prizes.some((p) => p.id === prizeId)) {
      setPrizeId(prizes[0]?.id || "");
      setCount(prizes[0]?.count || 1);
    }
  }, [prizes, drawing, round?.id]);
  const history = d.lotteryHistory || [];
  const won = new Set(history.flatMap((r) => r.winners)).size;
  const available = Math.max(
    0,
    (d.audienceRegistered || 0) - (repeat ? 0 : won),
  );
  async function act(
    action: string,
    options: Omit<ControlRequest, "action"> = {},
  ) {
    if (busy) return false;
    setBusy(true);
    try {
      const ok = await send({ action, ...options });
      if (ok) {
        confirmCancel(false);
        toast("操作已完成");
      }
      return ok;
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="lottery-control">
      <div className="segments lottery-tabs">
        <Button
          buttonType="default"
          className={tab === "draw" ? "on" : ""}
          onClick={() => setTab("draw")}
        >
          现场抽奖
        </Button>
        <Button
          buttonType="default"
          className={tab === "prizes" ? "on" : ""}
          onClick={() => setTab("prizes")}
        >
          奖品配置
        </Button>
      </div>
      {tab === "prizes" ? (
        <PrizeSettings {...{ d, act, busy, toast }} />
      ) : (
        <>
          <div className="lottery-summary">
            <div>
              <small>本场已扫码</small>
              <strong>{d.audienceRegistered || 0}</strong>
              <span>人</span>
            </div>
            <div>
              <small>当前可抽取</small>
              <strong>{available}</strong>
              <span>人</span>
            </div>
            <div>
              <small>已中奖</small>
              <strong>{won}</strong>
              <span>人</span>
            </div>
          </div>
          <p>
            当前场次已打开观众页并领取编号即可参与，无需投票。抽奖开始时固定参与名单，随后进入的观众参加下一轮。关闭页面的观众仍可中奖。
          </p>
          <div className="lottery-config">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act("lotteryStart", { prize: prizeId, count, repeat });
              }}
            >
              <label>
                本轮奖品
                <Select
                  required
                  value={prizeId}
                  disabled={drawing || busy}
                  onChange={(e) => {
                    setPrizeId(e.target.value);
                    setCount(
                      prizes.find((p) => p.id === e.target.value)?.count || 1,
                    );
                  }}
                >
                  <option value="" disabled>
                    请选择已配置奖品
                  </option>
                  {prizes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} · {p.name}
                    </option>
                  ))}
                </Select>
              </label>
              {!prizes.length && (
                <p>
                  还没有配置奖品。
                  <Button type="button" onClick={() => setTab("prizes")}>
                    去配置奖品
                  </Button>
                </p>
              )}
              {selected && (
                <div className="prize-selected">
                  {selected.image && (
                    <img src={art(selected.image)} alt={selected.name} />
                  )}
                  <div>
                    <b>{selected.title}</b>
                    <p>{selected.name}</p>
                  </div>
                </div>
              )}
              <label>
                本轮人数
                <Input
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  required
                  value={count}
                  disabled={drawing || busy}
                  onChange={(e) => setCount(Number(e.target.value))}
                />
              </label>
              <label className="lottery-repeat">
                <Input
                  type="checkbox"
                  checked={repeat}
                  disabled={drawing || busy}
                  onChange={(e) => setRepeat(e.target.checked)}
                />
                允许往轮中奖观众再次中奖
              </label>
              <small>同一轮内始终不重复，默认排除本场已中奖观众。</small>
              <div className="actions">
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => act("scene", { value: "lottery" })}
                >
                  显示抽奖画面
                </Button>
                {!drawing && (
                  <Button
                    className="primary"
                    disabled={
                      busy || !selected || available < count || count < 1
                    }
                  >
                    开始抽奖
                  </Button>
                )}
                {drawing && (
                  <Button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => act("lotteryStop", { id: round.id })}
                  >
                    停止并开奖
                  </Button>
                )}
              </div>
              {drawing && (
                <div className="lottery-cancel">
                  {cancelConfirm ? (
                    <>
                      <p>
                        取消本轮后不产生中奖记录，参与观众仍可参加后续抽奖。
                      </p>
                      <Button
                        type="button"
                        className="danger"
                        disabled={busy}
                        onClick={() => act("lotteryCancel", { id: round.id })}
                      >
                        确认取消本轮
                      </Button>
                      <Button
                        type="button"
                        onClick={() => confirmCancel(false)}
                      >
                        继续抽奖
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      disabled={busy}
                      onClick={() => confirmCancel(true)}
                    >
                      取消本轮
                    </Button>
                  )}
                </div>
              )}
            </form>
            <div className="lottery-join">
              <QR text={d.voteUrl} />
              <small>清除浏览器数据或更换浏览器会获得新编号。</small>
            </div>
          </div>
          {round && (
            <section className="lottery-current" aria-live="polite">
              <h3>
                {round.title} · {drawing ? "抽取中" : "已开奖"}
              </h3>
              {round.prize?.name && <p>{round.prize.name}</p>}
              <p>
                本轮 {round.count} 人 · 候选 {round.eligible} 人
              </p>
              {!drawing && (
                <div className="lottery-result">
                  {round.winners.map((n) => (
                    <b key={n}>{n}</b>
                  ))}
                </div>
              )}
            </section>
          )}
          <p className="muted">
            全部中奖记录可在顶部「中奖名单」页面查看和导出。彩排与正式场次的参与名单和记录独立。
          </p>
        </>
      )}
    </div>
  );
}
