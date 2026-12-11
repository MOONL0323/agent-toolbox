# 🧰 Agent Toolbox（通用自进化 AI Agent 工具箱元框架）

> **无论你的团队运行在云端、自托管基础设施还是任意私有环境，安装即用、开箱复用的通用 AI Agent 工具箱、可视化监控控制面与经验共享飞轮。**

[English](./README.md) · [完整产品效果说明书与 14 场景手册](./docs/PRODUCT_LIFECYCLE_GUIDE.md)

---

## 核心特性

1. **6 个全自治元工具（极低上下文开销）**：将几十上百个零散工程工具收敛为 `toolbox_discover` / `toolbox_run` / `toolbox_feedback` / `toolbox_create_method` / `toolbox_run_adhoc` / `toolbox_run_status`，每条返回自带 `protocol_hint` 强指引。
2. **归属层级标签 + 自由优先级路由**：支持为工具标注归属层级（默认 **`P1 团队 > P2 部门 > P3 组织平台 > P4 系统 > P5 自定义`**，支持上下调序、一键切换「团队最优先 / 权威优先」及新增自定义标签）；同域严格低优工具自动折叠，同级兄弟微服务完整保留。
3. **三大默认内置 `[系统工具]` + 原生 `/` 斜杠命令**：
   - **`工具包孵化器 (sys-pack-builder)` · `/toolbox-build`**：给出接口文档/`curl`/脚本与真实业务任务，自动抽离公共包 `sdk.*` 造轮子语句、建标准工具包、跑通业务任务并输出效果报告。
   - **`工作流编排器 (sys-workflow-studio)` · `/toolbox-workflow`**：支持 3 种编排自由度——**严格顺序链**（引擎状态机防跳步 + AI 决策点）、**工具白名单圈地**（越权硬拦截）、**仅优先级偏好**（临时置顶 P0）。
   - **`经验共享与 MR 中心 (sys-git-sharer)` · `/toolbox-share`**：直接复用工具箱内已接入的标准 **Git 平台工具**（支持 GitHub / 自托管 GitLab / Gitea，按目标仓域名自动匹配 SSH Key、API Token 与提交人身份）；支持新工具或转正方法**达标自动提草稿 MR（可配置 Ready）**、**手动勾选推送**、**一方法一文件零冲突结构**、**推前 4 层安全脱敏门禁**与**反向 Pull 同步**。
   - **`/toolbox-doctor`**：一键环境预检（检查工具依赖的环境变量与本机 CLI 命令）。
4. **自进化临时区与公共包 SDK**：Agent 按「正式方法 → 临时区复用 +1 → 基于 `sdk.*` 与 `core.{http,exec,callTool}` 写新方法进临时区 → 跨会话达标自动晋升正式方法」闭环演化。
5. **清爽 3 层全屏下钻控制面**：Level 1 首页（标签优先级条 + 激活工作流条 + 工具目录）→ Level 2 全屏工具详情（使用中 Agent / 正式方法 & SDK / 临时区孵化池 / 工具配置与在线源码编辑）→ Level 3 单任务追踪（4 阶段进度条 + 人类完整日志 / AI 裁剪摘要双视图）。
6. **Agent 稳定调用 6 道工程护栏**：动态精简目录自动注入、服务端硬排序 + Top-1 强推荐、状态机防跳步 & 白名单硬拦截、0ms 入参预校验自愈、同服务并发防撞锁（`exclusive_by_service`）、日志关键词按需过滤（`log_query` + `tail_lines`）。

---

## 快速开始

```bash
# 1. 安装依赖、构建并运行全部测试与安全扫描
pnpm install
pnpm run build
pnpm run typecheck
pnpm run test
pnpm run secret-scan

# 2. 启动独立可视化控制面（仅监听 127.0.0.1，带会话随机 Token 鉴权）
pnpm run ui

# 3. 打包 DSH 离线即装插件包
pnpm run pack:dsh
# 输出 ./dist/dsh-plugin-toolbox-0.1.0.tgz
```

详见 [完整产品效果说明书与全生命周期场景手册](./docs/PRODUCT_LIFECYCLE_GUIDE.md)。

## 开源协议

[MIT](./LICENSE)
