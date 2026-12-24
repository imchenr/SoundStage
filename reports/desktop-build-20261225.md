# 全平台构建验证记录

验证日期为 2026 年 12 月 25 日。

## 变更范围

- 使用 electron-builder 构建 Windows、macOS、Linux 的 x64 与 ARM64 客户端，六个 CI 任务使用原生系统和架构。
- 安装包与 SHA-256 清单上传 Actions Artifacts，保留 30 天，不自动发布 Release 或部署服务端。
- 客户端构建与 Go 服务端构建拆分，精简打包暂存区，保留原应用名称与用户数据位置。
- 默认不使用发布证书，macOS 保留 ad-hoc 签名。正式签名需另行注入证书并验证。

## 已完成验证

| 项目                      | 结果                                                                             |
| ------------------------- | -------------------------------------------------------------------------------- |
| TypeScript 类型检查       | 通过                                                                             |
| 六项打包配置测试          | 全部通过                                                                         |
| `go test -race ./...`     | 通过                                                                             |
| `npm test`                | 6 项 Node 测试通过，1 项 PG 集成测试因未设置 TEST_DATABASE_URL 跳过，Go 测试通过 |
| `npm audit`               | 0 项漏洞                                                                         |
| npm 依赖树                | 无 invalid 依赖                                                                  |
| actionlint v1.7.12        | 工作流检查通过                                                                   |
| Node.js 24.24.0           | 前端与 Electron 编译、类型检查、打包测试和包启动检查通过                         |
| macOS ARM64 ASAR 内容检查 | 包含编译后的客户端，无 node_modules、服务端源码、环境文件或现场配置              |
| macOS ARM64 客户端启动    | 服务端地址校验、模拟健康检查、配置保存恢复、双窗口、架构和权限检查通过           |
| macOS ARM64 ZIP           | 已生成并通过 unzip 完整性校验                                                    |
| macOS ad-hoc 签名         | `codesign --verify --deep --strict` 通过                                         |

启动测试使用隔离的用户目录与模拟 API，不读取或写入现场比赛数据。当前机器为 macOS ARM64，本轮没有部署生产服务端或重启用户正在使用的客户端。

## 尚未验证

当前 Git 仓库没有 remote，GitHub CLI 未登录，因此未触发 GitHub Actions。Windows x64、Windows ARM64、macOS x64、Linux x64、Linux ARM64 的实际完整构建和启动结果需由远端任务验证，六个平台的配置通过并不代表这些系统已通过真机构建。

正式证书签名、Apple 公证及各系统现场双屏、音频输出、视频编码兼容性尚未验证。PostgreSQL 集成测试本轮未重跑。

## 本机产物

本机安装包内置了现有评委服务的公开 HTTPS 地址，启动时仍可修改。自动工作流从仓库变量或手动输入取值，未配置时使用 localhost。

| 文件                                     | 大小             | SHA-256                                                            |
| ---------------------------------------- | ---------------- | ------------------------------------------------------------------ |
| `release/Soundstage-1.0.0-mac-arm64.dmg` | 126,956,156 字节 | `0649d152f1bb030908e825cf0f962af1cf67388a4d018f1030b5305cd617a80c` |
| `release/Soundstage-1.0.0-mac-arm64.zip` | 123,520,527 字节 | `97f19cff1add6176c76a2ce4a6184c33dac59cefa3d5cd0e542564f6a236779e` |

首次 DMG 构建因 GitHub 工具下载超时失败。重试时下载同一官方资源并核对 electron-builder 内置 SHA-256，缓存后完成完整构建。最终打包使用 Node.js 24.24.0，使用本机相同版本的 Electron 运行文件，无需重新下载 Electron。
