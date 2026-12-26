import type { AdminSnapshot, ControlRequest } from "./types";

// Capture the originating program so a later snapshot cannot redirect confirmation.
export function programSwitchConfirmation(
  d: AdminSnapshot,
  request: ControlRequest,
) {
  if (!["next", "select"].includes(request.action)) return null;
  const index = d.programs.findIndex((program) => program.id === d.current);
  const target =
    request.action === "next"
      ? d.programs[index + 1]
      : d.programs.find((program) => program.id === request.id);
  if (!target || target.id === d.current) return null;
  const playingVideo =
    d.scene === "video" && /\.(mp4|webm|mov)$/i.test(d.video || "");
  return {
    title: "切换当前节目？",
    body: [
      `即将从「${d.program?.name || "未选择节目"}」切换到「${target.name}」。`,
      playingVideo
        ? "当前正在节目视频场景，切换将立即停止视频和声音。"
        : d.scene === "video"
          ? "切换将关闭当前全屏节目图片。"
          : "切换后背投将显示新节目的背景。",
      "当前节目的投票将结束，已提交的数据保留，反悔期内的评分将在期满后生效。",
    ].join("\n"),
    action: { ...request, id: target.id, current: d.current, epoch: d.epoch },
  };
}
