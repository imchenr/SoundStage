// The desktop connects to the judge API origin. The gateway supplies /api and /ws.
export function normalizeServerAddress(value: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 2048)
    throw Error("请输入服务端地址");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw Error("地址格式无效，请包含 https://");
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  )
    throw Error("请填写域名和端口，不要包含账号、路径、查询参数或锚点");
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname)
    )
  )
    throw Error("请使用 HTTPS，本机调试可使用 http://127.0.0.1:4300");
  return url.origin;
}
