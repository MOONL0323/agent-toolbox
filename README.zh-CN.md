<div align="center">

<img src="./docs/assets/banner.svg" alt="Agent Toolbox — 面向所有 AI Agent 的统一可治理工具箱" width="100%" />

<br />

<p>
  <a href="https://github.com/MOONL0323/agent-toolbox/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/MOONL0323/agent-toolbox/ci.yml?branch=main&style=flat-square&logo=githubactions&logoColor=white&label=CI" alt="CI Status" /></a>
  <a href="https://github.com/MOONL0323/agent-toolbox/blob/main/LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Node-%3E%3D20.18-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node >= 20.18" />
  <img src="https://img.shields.io/badge/Protocol-MCP%20%2B%20DSH-7c3aed?style=flat-square" alt="MCP + DSH" />
  <img src="https://img.shields.io/badge/Version-0.2.0-0ea5e9?style=flat-square" alt="Version 0.2.0" />
  <a href="./CONTRIBUTING.md"><img src="https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square" alt="PRs Welcome" /></a>
</p>

<p>
  <a href="./README.md">English</a> ·
  <b>简体中文</b> ·
  <a href="./docs/BENCHMARKS.md">A/B 基准报告</a> ·
  <a href="./docs/PRODUCT_LIFECYCLE_GUIDE.md">完整产品效果说明书（14 场景）</a>
</p>

<p>
  <a href="#-60-秒快速开始">快速开始</a> •
  <a href="#-实机运行演示">实机演示</a> •
  <a href="#-实测-ab-效率对比">效率对比</a> •
  <a href="#-核心能力">核心能力</a> •
  <a href="#-系统架构">系统架构</a> •
  <a href="#-安全模型">安全模型</a> •
  <a href="#-路线图">路线图</a>
</p>

</div>

---

> **通用、开箱即用、可自进化的 AI Agent 工具箱元框架。**
> 为任何研发团队提供统一的可视化工具控制面，兼容 **Antigravity、DeepSeek Harness (DSH)、Claude Code、Cursor** 及所有 **MCP (Model Context Protocol)** 客户端——无任何硬编码私有工具，云端或自托管环境均可即装即用。

---

## 为什么需要 Agent 工具箱？

当研发团队把几十个 CI/CD 流水线、日志查询、Wiki、CLI 和内部脚本直接塞给 AI Agent 时，很快就会遇到五个典型痛点：**每轮对话被海量工具 Schema 撑爆上下文**、**同名/相似工具调用错乱**、**工作流步骤被模型跳过**、**多 Agent 并发发布互相撞车**，以及**AI 辛辛苦苦写的一次性脚本用完即丢**。

**Agent 工具箱**在 Agent 与真实工具之间提供一层轻量的本地治理与可视化控制面（无论接入多少工具，始终仅暴露 `6` 个元工具，上下文恒定 `O(1)`）：

| 典型痛点 | 无工具箱（基线） | 接入 Agent Toolbox 后 |
| :--- | :--- | :--- |
| **工具目录上下文税** | 25 个工具每轮全量塞入（`4,780 tokens/轮`） | 恒定 6 个元工具（`1,289 tokens/轮`，**-73.0%**） |
| **多服务路由错乱** | 模型靠猜挑选工具（Top-1 精准率 `33.3%`） | 标签优先级路由（`团队 > 部门 > 组织平台 > 系统 > 自定义`），Top-1 **100%** |
| **工作流防跳步** | 仅靠 Prompt 叮嘱，跳步拦截率 `0%` | 服务端 3 模式状态机（严格链 / 白名单圈地 / 优先级置顶），拦截率 **100%** |
| **重复脚本复用** | 每次新会话反复重写同类代码 | **临时区 → 正式方法** 跨会话达标自动晋升（代码 Token **-80.0%**，提速 **8.4x**） |
| **可观测与防撞** | 黑盒终端输出；并发发布互相覆盖 | 3 层全屏 Agent 雷达、双视图日志（AI 载荷 **-89.2%**）、同服务互斥锁 |
| **团队经验沉淀** | 手工复制粘贴，Git 频繁冲突 | 一方法一文件零冲突 **自动提草稿 MR** + 4 层脱敏扫描（合并冲突 **0%**） |

---

## 🎬 实机运行演示

以下为独立可视化控制面（`http://127.0.0.1:38420`）的真实录屏：按标签优先级浏览目录 → 进入 Level 2 工具全屏详情 → 实时追踪多 Agent 并发执行 → 下钻 Level 3 四阶段进度条与双视图日志（人类完整日志 / AI 裁剪摘要）→ 临时区孵化池与正式公共包 SDK。

<div align="center">
  <img src="./docs/assets/demo.gif" alt="Agent Toolbox 三层下钻控制面实机演示" width="96%" />
</div>

---

## ⚡ 60 秒快速开始

### 环境要求
- **Node.js** `>= 20.18.0`
- **pnpm** `>= 9`（若未安装，脚本会自动通过 `corepack` 启用）

### 1. 克隆并一键安装到你的 Agent 客户端

```bash
git clone https://github.com/MOONL0323/agent-toolbox.git
cd agent-toolbox

# 按你使用的客户端选择其一或多个（自动构建并写入对应配置）：
./scripts/install.sh antigravity      # Antigravity（MCP + 4 个 Skill + /toolbox-* 命令）
./scripts/install.sh claude-code      # Claude Code（用户级 MCP 服务）
./scripts/install.sh cursor           # Cursor（自动合并 ~/.cursor/mcp.json 并保留 .bak 备份）
./scripts/install.sh dsh web          # DeepSeek Harness 原生左侧边栏插件（Profile: web）
./scripts/install.sh all              # 一键配置 Antigravity + Claude Code + Cursor
```

> 想先预览变更？加 `--dry-run`；已经构建过？加 `--skip-build`。

### 2. 启动独立可视化控制面

```bash
pnpm run ui
# → Control Plane listening at http://127.0.0.1:38420 (仅监听本机回环，带随机 Token 会话鉴权)
```

所有接入的客户端（Antigravity、DSH、Claude Code、Cursor 与独立 Web UI）自动共享同一份本地状态 `~/.agent-toolbox/state.json`（可通过 `AGENT_TOOLBOX_HOME` 自定义），支持跨进程 `mtime` 实时同步与只追加审计日志 `~/.agent-toolbox/audit.jsonl`。

### 3. 接入其他任意 MCP 客户端

<details>
<summary>Claude Desktop / Windsurf / Cline / Continue 等通用 MCP 配置示例</summary>

```json
{
  "mcpServers": {
    "agent-toolbox": {
      "command": "node",
      "args": ["/你的绝对路径/agent-toolbox/packages/antigravity-plugin-toolbox/lib/mcp-server.js"]
    }
  }
}
```

</details>

### 4. 立刻体验

在你的 Agent 对话框中直接输入：
- *"调用 `toolbox_discover` 查看当前按优先级排序的可用工具"*
- *"`/toolbox-doctor` — 检查工具依赖的环境变量与本机 CLI 命令"*
- *"`/toolbox-build` — 把这条 curl 接口封装成标准工具包并跑通一次任务"*
- *"`/toolbox-workflow` — 激活严格顺序发布链或只读排障白名单"*
- *"`/toolbox-share` — 匹配我的 Git 工具，将成熟方法提交为草稿 MR"*

---

## 📊 实测 A/B 效率对比

以下数据全部来自本机可复现的真实 A/B 对比实测（无工具箱 vs 有 Agent Toolbox），完整测试方法、原始遥测与代价披露详见 [`docs/BENCHMARKS.md`](./docs/BENCHMARKS.md)。

<div align="center">
  <img src="./docs/assets/benchmark.svg" alt="Agent Toolbox 实测 A/B 效率对比图" width="96%" />
</div>

| 测试场景 | 无工具箱（基线 A） | 接入 Agent Toolbox（实验组 B） | 实测提升 |
| :--- | :---: | :---: | :---: |
| **B1 · 25 工具目录上下文税** | `4,780` tokens/轮 | **`1,289` tokens/轮** | **-73.03%**（Top-1 精准率 `33.3% → 100%`） |
| **B2 · 4 步真实 CLI 链 + 40KB 日志** | `4` 次往返 · `41,801` 字符 | **`1` 次往返 · `4,520` 字符** | 往返 **-75%** · 上下文 **-89.18%（9.24x）** |
| **B3 · 22 行 JS 重复任务 × 5 会话** | `1,329` 代码 tokens · `51.8ms` | **`266` tokens · `6.2ms`** | 代码 Token **-79.98%** · 热执行 **8.42x** |
| **B4 · 错参前置拦截 & 并发发布锁** | `83.4ms`（浪费远端请求）· `100%` 冲突 | **`0.021ms`（0 浪费）· `0%` 冲突** | 错参拦截 **3,970x** · 并发冲突 **0%** |
| **B5 · 团队协作共享 & 密钥防泄漏** | `100%` Git 合并冲突 · `0/5` 拦截 | **`0%` 冲突 · `5/5` 拦截** | 合并冲突 **100% → 0%** · 0 误报 |

> **诚实代价披露**：封装治理层存在轻微本地延迟——极小单条 CLI（`git --version`）增加 `+6.59ms`，4 步真实工具链累计封装增加 `+107.63ms`（约 27ms/步）。相比节省数秒大模型往返与 89% Token 载荷收益显著，但高频毫秒级微命令仍建议直调。

---

## ✨ 核心能力

### 1. 6 个全自治元工具（恒定 `O(1)` 上下文）
无论团队接入 5 个还是 200 个工具，AI 始终只看到 6 个稳定元工具并附带自愈引导 `protocol_hint`：
- `toolbox_discover`：按激活工作流与标签优先级硬排序，输出 Top-1 `recommended_action`，严格低优先级同名工具自动折叠，同级兄弟服务完整保留。
- `toolbox_run`：执行正式或临时区方法，内置 0ms 入参预校验、同服务互斥锁（`exclusive_by_service`）与 Token 友好摘要裁剪。
- `toolbox_feedback`：Agent 自主标记本次调用是否有效；跨会话次数达标即自动晋升为正式方法。
- `toolbox_create_method`：基于工具公共包 `sdk.*` 与万能底托原语编写新方法进临时区（支持 `run_immediately=true` 提交即跑）。
- `toolbox_run_adhoc`：全留痕自愈逃生通道，用于一次性 JS/CLI/HTTP 探查，跑通后可一键沉淀进临时区。
- `toolbox_run_status`：查询实时进度、4 阶段步进与按需过滤日志（`log_query` + `tail_lines`）。

### 2. 三大默认内置 `[系统工具]` 与 `/` 斜杠命令
| 系统工具 | 斜杠命令 | 核心用途 |
| :--- | :--- | :--- |
| **工具包孵化器 (`sys-pack-builder`)** | `/toolbox-build` | 给一份接口文档 / `curl` / 脚本 + 真实业务任务 → 自动抽离公共包 `sdk.*` 造轮子语句、建标准工具包、跑通任务并输出效果报告。 |
| **工作流编排器 (`sys-workflow-studio`)** | `/toolbox-workflow` | 3 种编排自由度：**严格顺序链**（引擎状态机防跳步 + AI 决策点）、**白名单圈地**（越权硬拦截）、**优先级置顶**（临时提权 P0）。 |
| **经验共享与 MR 中心 (`sys-git-sharer`)** | `/toolbox-share` | 直接复用工具箱内已接入的标准 **Git 平台工具**（GitHub / 自托管 GitLab / Gitea，自动匹配域名、SSH Key、API Token 环境变量与提交人身份），按一方法一文件零冲突结构**自动提草稿 MR（可配 Ready）**并支持反向 Pull 同步。 |
| **环境预检** | `/toolbox-doctor` | 一键检查全部工具声明的环境变量（`requires.env`）与本机 CLI 命令（`requires.bins`）。 |

### 3. 自进化临时区与公共包 SDK
零人工等待的 Agent 自我进化闭环：
1. 优先检索 **正式方法 (Official Methods)**；
2. 找不到则检索 **临时区 (Staging Pool)**，复用成功自动累计跨会话次数 `+1`；
3. 仍无匹配则调用该工具的 **公共包 `sdk.*`** + 底托原语（`core.http`、`core.exec`、`core.callTool`）自写新方法提交临时区；
4. 跨会话达标（默认：`≥ 5` 次有效复用、`≥ 3` 个独立会话、`≥ 90%` 成功率，均可灵活配置）即**自动晋升正式方法**，并可自动触发草稿 MR 共享给团队。

### 4. 清爽 3 层全屏下钻控制面

<details open>
<summary><b>展开查看实机界面截图（直接截取自本机运行的独立 Web 控制面）</b></summary>

<table>
  <tr>
    <td width="50%">
      <b>Level 1 · 工具箱首页与标签优先级条</b><br />
      <img src="./docs/assets/home.png" alt="Level 1 工具箱首页" width="100%" />
    </td>
    <td width="50%">
      <b>Level 2 · 正在使用该工具的实时 Agent 列表</b><br />
      <img src="./docs/assets/tool-detail-live-agents.png" alt="Level 2 活跃 Agent 监控" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <b>Level 3 · 单任务 4 阶段步进与双视图日志</b><br />
      <img src="./docs/assets/task-detail.png" alt="Level 3 任务执行详情" width="100%" />
    </td>
    <td width="50%">
      <b>临时区孵化池与自动晋升进度</b><br />
      <img src="./docs/assets/staging-pool.png" alt="临时区孵化池" width="100%" />
    </td>
  </tr>
</table>

</details>

---

## 🏗️ 系统架构

```mermaid
flowchart LR
    subgraph Clients["AI Agent 客户端"]
        AG["Antigravity 插件<br/>(MCP + Skills)"]
        DSH["DeepSeek Harness<br/>(原生 Cordis 侧边栏插件)"]
        MCP["Claude Code / Cursor /<br/>任意 MCP 客户端"]
        WEB["独立 Web 控制面<br/>(127.0.0.1:38420)"]
    end

    subgraph Core["@agent-toolbox/core（零运行时依赖）"]
        ENG["ToolboxEngine<br/>6 元工具 · 优先级路由 · Step Gate"]
        SBX["受控沙箱执行器<br/>node:vm + 最小环境 core.exec"]
        GIT["Git 扫描与共享引擎<br/>原子文件 · 4 层脱敏扫描"]
        STORE[("~/.agent-toolbox/<br/>state.json + audit.jsonl")]
    end

    subgraph Targets["团队真实工具"]
        HTTP["HTTP / CI 流水线"]
        CLI["本机 CLI (gh, kubectl, rclone)"]
        EXT["下游 MCP 服务"]
    end

    AG & DSH & MCP & WEB --> ENG
    ENG <--> STORE
    ENG --> SBX & GIT
    SBX --> HTTP & CLI & EXT
```

```text
agent-toolbox/
├── packages/
│   ├── agent-toolbox-core/          # 零运行时依赖共享引擎、沙箱、工作流与 Git 共享中心
│   ├── agent-toolbox-ui/            # 宿主无关的 3 层全屏下钻 React 控制面
│   ├── dsh-plugin-toolbox/          # DeepSeek Harness (DSH) 原生插件与 /toolbox-* 命令
│   └── antigravity-plugin-toolbox/  # 通用 MCP stdio 服务、Skills 与会话鉴权独立 Web UI
├── docs/
│   ├── BENCHMARKS.md                # 可复现的 A/B 效率对比实测与诚实代价说明
│   ├── PRODUCT_LIFECYCLE_GUIDE.md   # Day 0 → Day N 完整产品效果说明书与 14 场景覆盖
│   └── assets/                      # 实机截图、交互演示 GIF 与矢量架构图
└── scripts/
    ├── install.sh                   # 一键安装脚本（支持 Antigravity / Claude Code / Cursor / DSH）
    └── secret-scan.sh               # 提交前与 CI 密钥安全扫描脚本
```

---

## ⚙️ 配置与环境变量

| 环境变量 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `AGENT_TOOLBOX_HOME` | `~/.agent-toolbox` | `state.json`、`audit.jsonl` 与 `registry-cache` 存放目录。 |
| `AGENT_TOOLBOX_PORT` | `38420` | 独立 Web 控制面（`pnpm run ui`）监听的本机端口。 |
| `AGENT_TOOLBOX_CLIENT` | `mcp` | 活跃 Agent 雷达中展示的客户端标识（如 `antigravity`、`claude-code`、`cursor`）。 |
| `AGENT_TOOLBOX_SESSION_ID` | 自动生成 | 跨会话复用统计与自动晋升所用的会话 ID。 |
| `AGENT_TOOLBOX_MAX_BODY_BYTES` | `1048576` (1 MiB) | 独立 Web UI 允许的最大 POST 请求体字节数（超限返回 HTTP `413`）。 |

---

## 🛡️ 安全模型

完整威胁模型与漏洞披露流程见 [`SECURITY.md`](./SECURITY.md)。核心运行时安全约束：

- **配置与导出零明文密钥**：工具仅保存凭据的环境变量名（`secret_ref`）。模板导出与 Git MR 生成前强制运行 **4 层安全扫描**（密钥正则、静态红线、Prompt 注入检测与敏感信息拦截）。
- **最小环境变量子进程执行**：`core.exec` 仅透传必要运行环境变量与该工具显式声明的 `requires.env`，禁止裸 Shell 解释器，并关闭标准输入防止挂起。
- **加固的本机回环 Web 控制面**：严格仅监听 `127.0.0.1`，强制校验每会话随机 192-bit Bearer Token、`Origin`/`Sec-Fetch-Site`、`application/json`（防 CSRF 返回 `403`）及 `1 MiB` 请求体上限（`413`）。
- **跨进程高危审批桥接**：开启 `highRiskLock: true` 的工具在 MCP 进程执行时自动暂停，支持在独立 Web UI 或 DSH 侧边栏点击批准（含 `editedArgs` 参数微调）后秒级恢复执行。
- **诚实沙箱边界说明**：`node:vm` 配合 `codeGeneration.strings: false` 与静态红线检查属于**研发防误操作护栏**，而非多租户对抗级 OS 容器隔离；合入第三方共享 MR 前请务必正常 Code Review。

---

## 🗺️ 路线图

- [x] **v0.1** — 6 元工具核心引擎、3 层下钻可视化控制面、DSH 与 Antigravity 双端适配
- [x] **v0.2** — 标签优先级路由、3 模式工作流编排器、自进化临时区、Git 经验共享 MR 中心、跨进程审批桥接与完整端到端 + A/B 验收
- [ ] **v0.3** — 发布 `@agent-toolbox/cli` 至 npm（`npx agent-toolbox-ui` / `npx agent-toolbox-mcp`）、中英文 UI 切换、接入真实多轮大模型端到端行为基准测试
- [ ] **v0.4** — 签名化团队工具注册表、定时远端经验同步与可选容器隔离 Runner

---

## 🤝 参与贡献与开源协议

欢迎任何形式的贡献（新驱动、UI 改进、文档或 Bug 修复），本地开发与提交流程请查阅 [`CONTRIBUTING.md`](./CONTRIBUTING.md)。

本项目基于 [MIT License](./LICENSE) 开源。
