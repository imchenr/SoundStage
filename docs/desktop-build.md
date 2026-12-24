# 客户端全平台自动构建

## 构建范围

Electron 客户端同时包含控制台和背投两个本地窗口。六个任务分别在对应操作系统和 CPU 架构的 GitHub runner 上构建，每个任务都会启动打包后的客户端进行检查，再上传安装包和 SHA-256 校验文件。

| 系统    | 架构                | 产物              | GitHub runner    |
| ------- | ------------------- | ----------------- | ---------------- |
| Windows | x64                 | 向导安装 EXE、ZIP | windows-2025     |
| Windows | ARM64               | 向导安装 EXE、ZIP | windows-11-arm   |
| macOS   | Intel x64           | DMG、ZIP          | macos-15-intel   |
| macOS   | Apple Silicon ARM64 | DMG、ZIP          | macos-15         |
| Linux   | x64                 | AppImage、DEB     | ubuntu-24.04     |
| Linux   | ARM64               | AppImage、DEB     | ubuntu-24.04-arm |

全平台指以上六个桌面目标，不包含 32 位系统、Android 或 iOS。Linux 需要图形桌面。视频、音效解码和双屏输出还需在现场目标电脑试播。

安装包只包含桌面运行文件和本地网页资源。Go API、PostgreSQL、生产凭证、电脑上导入的选手照片、节目视频及音效均不进入安装包。服务端继续通过现有 Docker Compose 独立部署。

## GitHub Actions

工作流位于 `.github/workflows/desktop-build.yml`，以下事件触发六平台构建。

- 推送到 `main` 或 `master`
- 创建或更新 Pull Request
- 推送 `v*` 标签
- 在 Actions 页面手动运行 `Desktop builds`

仓库需要先提交代码并推送到 GitHub，启用 Actions，并允许使用这些 runner。当前工作区没有 Git remote，也没有已登录的 GitHub 会话，因此本次没有触发远端任务。私有仓库的 runner 可用性、构建额度和费用以仓库所属账号为准，受限制时可换成对应架构的自托管 runner。

### 默认服务端地址

在仓库 `Settings → Secrets and variables → Actions → Variables` 新增 `SOUNDSTAGE_API`，值填写评委 API 的 HTTPS 源地址，例如 `https://judge.example.com`。地址不能包含 `/api`、`/ws`、账号密码或查询参数。

手动运行时的 `api_url` 输入优先于仓库变量。两者都留空时，内置地址为 `http://127.0.0.1:4300`。这是公开的默认连接地址，不能填写 PG、COS 或操作员密钥。客户端启动时仍可配置并保存实际服务端地址。

### 构建结果

在 `Actions → Desktop builds → 某次运行 → Artifacts` 下载对应系统和架构的文件包。每个平台产物保存 30 天，名称例如 `Soundstage-win-x64`。下载解压后包含安装包和 `SHA256SUMS.txt`。

工作流先运行类型检查、打包配置测试和 Go 竞争检测，再运行六个平台的构建。打包后检查 ASAR 内容、默认地址、启动地址配置和双窗口启动。Linux 检查使用 Xvfb。任一检查失败时该任务不会上传安装包。

当前自动化只上传 Actions 构建产物，不创建 GitHub Release、不部署服务器，也不自动更新已安装客户端。Actions 及 npm 依赖均固定到已检查的提交或锁文件版本。

### 版本标签

版本取自 `package.json`。`v1.0.0` 必须对应 `"version": "1.0.0"`，不匹配会在构建前失败。发布新版本前可运行以下命令，仅更新版本文件，不自动提交或创建标签。

```sh
npm version 1.0.1 --no-git-tag-version
```

审核并提交版本改动后，再由维护者创建和推送对应标签。

## 本机构建

使用 Node.js 24，版本记录在 `.node-version`。只打包客户端不需要 Go、数据库或运行中的 API。执行完整的 `npm run build` 和业务测试时仍需 Go。

```sh
npm ci
npm run package
```

`npm run package` 默认构建当前主机系统和架构，输出到 `release/`。也提供以下命令。

```sh
npm run package:win:x64
npm run package:win:arm64
npm run package:mac:x64
npm run package:mac:arm64
npm run package:linux:x64
npm run package:linux:arm64
```

推荐在对应系统和架构的主机执行。macOS 包只能在 macOS 上构建。跨系统构建可能需要 Wine 等额外工具，自动工作流已使用六个原生环境。

macOS、Linux 设置默认 API 地址的方式如下。

```sh
SOUNDSTAGE_API=https://judge.example.com npm run package
```

PowerShell 使用环境变量赋值。

```powershell
$env:SOUNDSTAGE_API = "https://judge.example.com"
npm run package
```

产物名称包含版本、系统和架构，例如 `Soundstage-1.0.0-mac-arm64.dmg`、`Soundstage-1.0.0-win-x64-setup.exe`。临时打包目录自动清理，源文件 `desktop/config.json` 不会因打包地址而改变。

`SOUNDSTAGE_HOMEPAGE` 可指定 Linux 包信息中的主页，默认沿用项目 homepage，未配置时采用本次 API 地址。请只填写可公开的地址。

### 验证与校验值

```sh
npm run test:packaging
npm run check:package
npm run package:checksums
```

`check:package` 检查当前主机架构对应的解包应用，需要图形环境。打包时设置了 `SOUNDSTAGE_API`，检查时也要传入相同值。测试使用独立目录和模拟 API，不修改现场比赛数据。

`package:checksums` 为 `release/` 顶层的所有 EXE、DMG、ZIP、AppImage、DEB 写入 `SHA256SUMS.txt`。本机目录可能保留旧版本，分发前应核对文件名和版本。CI 每次使用全新工作目录。

macOS 可用 `shasum -a 256 -c SHA256SUMS.txt`，Linux 可用 `sha256sum -c SHA256SUMS.txt`。PowerShell 可用 `Get-FileHash -Algorithm SHA256 .\安装包文件名`，与清单对应行核对。

### 用户数据兼容

应用名称继续使用 `soundstage-live`，保留旧版用户数据目录。默认位置如下，操作系统可重定向这些路径。

| 系统    | 用户数据目录                                    |
| ------- | ----------------------------------------------- |
| macOS   | `~/Library/Application Support/soundstage-live` |
| Windows | `%APPDATA%\soundstage-live`                     |
| Linux   | `${XDG_CONFIG_HOME:-~/.config}/soundstage-live` |

连接配置 `connection.json`、素材 `backgrounds/` 和音效列表 `sounds.json` 保持兼容。Windows 卸载器不主动删除用户数据。升级前仍应备份这些文件，换电脑需要单独迁移本地素材。

## 签名与分发

默认 CI 不使用发布证书。macOS 使用 ad-hoc 签名以支持本地运行，未完成 Apple 开发者签名与公证。Windows 安装包未做发布者签名。下载后可能出现 Gatekeeper 或 SmartScreen 提示，当前产物适合受控测试和内部验收。

需要正式签名时，在可信构建环境设置 `SOUNDSTAGE_SIGN=1`，并注入以下环境变量。

| 平台    | 必需变量                                                                                   |
| ------- | ------------------------------------------------------------------------------------------ |
| macOS   | `CSC_LINK`、`CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID` |
| Windows | `CSC_LINK`、`CSC_KEY_PASSWORD`                                                             |

`CSC_LINK` 指向相应平台的签名证书。macOS 开启 hardened runtime 和公证，Windows 开启可执行文件签名。变量缺失会直接报错。Linux 不使用此签名开关。当前 GitHub 工作流固定 `SOUNDSTAGE_SIGN=0`，正式签名尚未接入 CI，也未经本轮验证。

证书、密码和 Apple 凭证只能通过受限环境或 GitHub Secrets 注入，不得提交版本库。后续接入签名时应限制为可信分支或标签，禁止向外部 Pull Request 暴露密钥。

## 维护

图标沿用 `public/mark.svg` 的形状和配色，PNG、ICO、ICNS 已放在 `build/`。需要重新生成时运行 `python3 scripts/generate-icons.py`，生成器仅依赖 Python 标准库。

打包依赖由 `package-lock.json` 固定。`package.json` 对部分 minimatch、semver 和 tar 版本设置了安全修补覆盖，升级 electron-builder 或调整覆盖时，重新执行 `npm ci`、`npm audit`、打包测试和六平台完整构建。部分覆盖跨主版本，必须保留真实安装包回归。
