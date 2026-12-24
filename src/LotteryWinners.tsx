import { Button, Input, Select } from "./ui";
import type { AdminProps } from "./types";
import React, { useState } from "react";
import { Download, Gift, Search, Star } from "lucide-react";
import { api, art } from "./client";

export default function LotteryWinners({
  d,
  toast,
  show,
}: Pick<AdminProps, "d" | "toast" | "show">) {
  const [query, setQuery] = useState("");
  const [prize, setPrize] = useState("");
  const history = d.lotteryHistory || [];
  const all = [...history]
    .reverse()
    .flatMap((r) => r.winners.map((n) => ({ ...r, number: n })));
  const rows = all.filter(
    (r) =>
      (!prize || (r.prize?.id || r.title) === prize) &&
      [r.title, r.prize?.name || "", r.number].some((v) =>
        v.includes(query.trim()),
      ),
  );
  const options = [
    ...new Map(
      history.map((r) => [
        r.prize?.id || r.title,
        r.prize ? `${r.title} · ${r.prize.name}` : r.title,
      ]),
    ).entries(),
  ];
  async function download() {
    try {
      const blob = await api<Blob>(
        "export/lottery?epoch=" + d.epoch,
        null,
        true,
      );
      const url = URL.createObjectURL(blob),
        link = document.createElement("a");
      link.href = url;
      link.download = d.mode + "-lottery.csv";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (e) {
      toast(e.message);
    }
  }
  return (
    <main className="winners-page" key={d.epoch}>
      <header className="winners-heading">
        <div>
          <h1>
            <Gift />
            中奖名单
          </h1>
          <p>
            {d.mode === "live" ? "正式" : "彩排"}场次 · 共 {history.length} 轮 ·{" "}
            {all.length} 人次 · {new Set(all.map((r) => r.number)).size} 位观众
          </p>
        </div>
        <div className="actions">
          <Button onClick={() => show("lottery")}>
            <Star size={18} />
            打开观众抽奖
          </Button>
          <Button
            className="primary"
            disabled={!history.length}
            onClick={download}
          >
            <Download size={18} />
            导出中奖 CSV
          </Button>
        </div>
      </header>
      <section className="panel winners-panel">
        <div className="winners-filters">
          <label>
            <Search size={17} />
            <Input
              aria-label="搜索中奖名单"
              placeholder="搜索观众编号、奖项或奖品"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <Select
            aria-label="按奖品筛选"
            value={prize}
            onChange={(e) => setPrize(e.target.value)}
          >
            <option value="">全部奖品</option>
            {options.map(([id, text]) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </Select>
          <span>显示 {rows.length} 条</span>
        </div>
        <div className="winners-table">
          <table>
            <thead>
              <tr>
                <th>奖项</th>
                <th>奖品</th>
                <th>中奖编号</th>
                <th>开奖时间</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id + r.number}>
                  <td>{r.title}</td>
                  <td>
                    <div className="winner-prize">
                      {r.prize?.image && (
                        <img src={art(r.prize.image)} alt={r.prize.name} />
                      )}
                      <span>{r.prize?.name || "—"}</span>
                    </div>
                  </td>
                  <td>
                    <strong className="winner-number">{r.number}</strong>
                  </td>
                  <td>{new Date(r.finishedAt).toLocaleString("zh-CN")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows.length && (
            <div className="winners-empty">
              <Gift size={36} />
              <h3>{history.length ? "没有匹配的中奖记录" : "暂无中奖记录"}</h3>
              <p>
                {history.length
                  ? "请调整搜索或筛选条件"
                  : "完成观众抽奖后，中奖名单会实时显示在这里"}
              </p>
            </div>
          )}
        </div>
      </section>
      <p className="muted">
        记录保留开奖时的奖项、奖品和图片。后续修改或删除奖品配置不会改变已有记录。
      </p>
    </main>
  );
}
