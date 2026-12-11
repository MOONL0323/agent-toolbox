<div align="center">

<img src="./docs/assets/banner.svg" alt="Agent Toolbox — One governed toolbox for every AI agent" width="100%" />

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
  <b>English</b> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./docs/BENCHMARKS.md">Benchmarks</a> ·
  <a href="./docs/PRODUCT_LIFECYCLE_GUIDE.md">Full Product Guide (中文)</a>
</p>

<p>
  <a href="#-quick-start-under-60-seconds">Quick Start</a> •
  <a href="#-see-it-in-action">Live Demo</a> •
  <a href="#-measured-benchmarks">Benchmarks</a> •
  <a href="#-core-capabilities">Capabilities</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-security-model">Security</a> •
  <a href="#-roadmap">Roadmap</a>
</p>

</div>

---

> **Universal, install-and-go, self-evolving AI Agent Toolbox meta-framework.**
> Give every engineer a governed visual toolbox that works with **Antigravity, DeepSeek Harness (DSH), Claude Code, Cursor**, and any **Model Context Protocol (MCP)** client — with zero hardcoded company tools and zero cloud lock-in.

---

## Why Agent Toolbox?

When engineering teams wire dozens of CI/CD pipelines, log search APIs, wikis, CLIs, and internal scripts directly into AI agents, five failure modes appear immediately: **bloated tool schemas burning tokens every turn**, **wrong tool selection across duplicate services**, **skipped workflow steps**, **concurrent deploy collisions**, and **one-off agent scripts lost after a session ends**.

**Agent Toolbox** inserts a lightweight local control plane (`O(1)` context footprint — always 6 meta-tools regardless of catalog size) between your agents and your tools:

| Pain Point | Without Agent Toolbox | With Agent Toolbox |
| :--- | :--- | :--- |
| **Tool Schema Context Tax** | Every tool injected on every turn (`4,780 tokens/turn` at 25 tools) | Always 6 meta-tools (`1,289 tokens/turn`, **-73.0%**) |
| **Multi-Service Ambiguity** | Agent guesses among similar tools (`33.3%` Top-1 precision) | Configurable Tier Priority (`Team > Dept > Org > System > Custom`), **100%** Top-1 routing |
| **Workflow Enforcement** | Prompt-only instructions; models skip checks (`0%` block rate) | Server-side 3-mode state machine (`strict_chain` / `scoped_toolset` / `priority_only`), **100%** Step Gate |
| **Repeated Agent Scripts** | Rewrites boilerplate JS/shell every session | Self-evolving **Staging Pool → Official** auto-promotion (`-80.0%` code tokens, **8.4x** faster) |
| **Observability & Safety** | Black-box terminal output; simultaneous deploys collide | 3-level live Agent Radar, dual-view logs (**-89.2%** AI payload), `exclusive_by_service` lock |
| **Team Experience Sharing** | Manual copy-paste & Git merge conflicts | One-method-per-file **Auto Draft MR** via existing Git tools + 4-layer secret scanner (**0%** conflicts) |

---

## 🎬 See It In Action

Real recording of the standalone Control Plane UI (`http://127.0.0.1:38420`): browsing the catalog by Tier Priority → drilling into a tool → watching multi-agent concurrency live → inspecting Level 3 execution stages & dual-view logs (Human full log vs. AI trimmed summary) → Staging Pool auto-promotion & Shared SDK.

<div align="center">
  <img src="./docs/assets/demo.gif" alt="Agent Toolbox 3-Level Control Plane Demo" width="96%" />
</div>

---

## ⚡ Quick Start (Under 60 Seconds)

### Prerequisites
- **Node.js** `>= 20.18.0`
- **pnpm** `>= 9` (the installer auto-enables it via `corepack` if missing)

### 1. Clone & Install in One Command

```bash
git clone https://github.com/MOONL0323/agent-toolbox.git
cd agent-toolbox

# Pick one or more clients — builds once and wires your config automatically:
./scripts/install.sh antigravity      # Antigravity (MCP + 4 Skills + /toolbox-* commands)
./scripts/install.sh claude-code      # Claude Code (user-scoped MCP server)
./scripts/install.sh cursor           # Cursor (merges into ~/.cursor/mcp.json with .bak backup)
./scripts/install.sh dsh web          # DeepSeek Harness native sidebar plugin (profile: web)
./scripts/install.sh all              # Install for Antigravity + Claude Code + Cursor at once
```

> Want to preview changes first? Pass `--dry-run`. Already built? Pass `--skip-build`.

### 2. Open the Visual Control Plane

```bash
pnpm run ui
# → Control Plane listening at http://127.0.0.1:38420 (loopback-only, session-authenticated)
```

Every connected client (Antigravity, DSH, Claude Code, Cursor, and the Web UI) shares one unified local store at `~/.agent-toolbox/state.json` (overridable via `AGENT_TOOLBOX_HOME`) with real-time cross-process sync and append-only audit logs at `~/.agent-toolbox/audit.jsonl`.

### 3. Connect Any Other MCP Client

<details>
<summary>Manual JSON snippet for Claude Desktop, Windsurf, Cline, Continue, or custom MCP hosts</summary>

```json
{
  "mcpServers": {
    "agent-toolbox": {
      "command": "node",
      "args": ["/absolute/path/to/agent-toolbox/packages/antigravity-plugin-toolbox/lib/mcp-server.js"]
    }
  }
}
```

</details>

### 4. Verify & Run Your First Command

Ask your agent:
- *"Run `toolbox_discover` to inspect available tools ranked by tier priority."*
- *"`/toolbox-doctor` — check environment variables and CLI dependencies."*
- *"`/toolbox-build` — turn this curl command into a reusable tool pack and run it."*
- *"`/toolbox-workflow` — activate a strict deployment chain or scoped read-only sandbox."*
- *"`/toolbox-share` — match my Git tool and open a Draft MR for my promoted methods."*

---

## 📊 Measured Benchmarks

All numbers below are from reproducible local A/B runs (without vs. with Agent Toolbox). Full methodology, hardware details, and raw telemetry live in [`docs/BENCHMARKS.md`](./docs/BENCHMARKS.md).

<div align="center">
  <img src="./docs/assets/benchmark.svg" alt="Agent Toolbox Measured A/B Benchmarks" width="96%" />
</div>

| Scenario | Baseline (A) | Agent Toolbox (B) | Measured Delta |
| :--- | :---: | :---: | :---: |
| **B1 · 25-Tool Catalog Context Tax** | `4,780` tokens/turn | **`1,289` tokens/turn** | **-73.03%** (`100%` Top-1 routing vs `33.3%`) |
| **B2 · 4-Step Real CLI Chain + 40KB Log** | `4` round-trips · `41,801` chars | **`1` round-trip · `4,520` chars** | **-75%** calls · **-89.18%** payload (`9.24x`) |
| **B3 · Repeat 22-Line JS Task × 5 Sessions** | `1,329` code tokens · `51.8ms` | **`266` tokens · `6.2ms`** | **-79.98%** tokens · **8.42x** warm speedup |
| **B4 · Bad Param & Concurrent Deploy Guard** | `83.4ms` (wasted HTTP) · `100%` clash | **`0.021ms` (`0` HTTP) · `0%` clash** | **3,970x** faster reject · **0%** collision |
| **B5 · Team Method Sharing & Secret Safety** | `100%` Git merge conflict · `0/5` blocked | **`0%` conflict · `5/5` blocked** | **100% → 0%** conflicts · `0%` false positive |

> **Honest overhead disclosure**: The governance wrapper is not free — a trivial single CLI call (`git --version`) adds `+6.59ms`, and a 4-step chain adds `+107.63ms` total (~27ms/step). That overhead is negligible next to multi-second LLM round-trips and 89% token savings, but ultra-high-frequency sub-millisecond local commands should stay direct.

---

## ✨ Core Capabilities

### 1. Six Autonomous Meta-Tools (`O(1)` Context Footprint)
Whether you register 5 tools or 200, your agent always sees the same 6 stable meta-tools with self-healing `protocol_hint` guidance:
- `toolbox_discover` — Rank tools by active workflow & tier priority, return Top-1 `recommended_action`, fold strictly lower-priority duplicates while preserving equal-tier sibling services.
- `toolbox_run` — Execute an official or staging method with 0ms schema validation, `exclusive_by_service` locking, and token-shaped outputs.
- `toolbox_feedback` — Agent-autonomous usefulness vote; triggers instant promotion to `official` once cross-session thresholds are met.
- `toolbox_create_method` — Author a new method or reusable `sdk.*` helper into the Staging Pool (`run_immediately=true` supported).
- `toolbox_run_adhoc` — Audited fallback for one-off JS/CLI/HTTP probes with optional `save_to_staging=true`.
- `toolbox_run_status` — Poll live progress, stage stepper, and filtered log excerpts (`log_query` + `tail_lines`).

### 2. Three Built-in `[System]` Tools & `/` Slash Commands
| System Tool | Slash Command | What It Does |
| :--- | :--- | :--- |
| **`sys-pack-builder`** | `/toolbox-build` | Feed an API doc, `curl`, or script + a real task → auto-extracts reusable `sdk.*` primitives, scaffolds the tool pack, executes your task end-to-end, and produces an effect report. |
| **`sys-workflow-studio`** | `/toolbox-workflow` | Orchestrate agents in 3 modes: **Strict Chain** (server-side Step Gate + optional AI decision checkpoints), **Scoped Toolset** (hard whitelist sandbox), or **Priority Boost** (temporary P0 promotion). |
| **`sys-git-sharer`** | `/toolbox-share` | Reuses standard **Git Platform Tools** (`tpl-git-platform`: GitHub / Self-Hosted GitLab / Gitea) registered in your toolbox (auto-matching host, `~/.ssh/config` key, API token env var, and Git author) to open **zero-conflict Draft MRs** (configurable) and pull upstream team experience. |
| **Preflight Check** | `/toolbox-doctor` | One-shot verification of declared `requires.env` variables and local `requires.bins` binaries. |

### 3. Self-Evolving Staging Pool & Shared SDK
Agents follow a zero-human-bottleneck evolution loop:
1. Search **Official Methods** first.
2. Fall back to the **Staging Pool** (each successful reuse increments cross-session usage counters).
3. If nothing fits, compose a new method using the tool's **Shared SDK (`sdk.*`)** + universal primitives (`core.http`, `core.exec`, `core.callTool`) and submit it to Staging.
4. Once configurable thresholds are met (default: `≥ 5` useful uses across `≥ 3` distinct sessions with `≥ 90%` success rate), the method **auto-promotes to Official** — and optionally triggers a Draft MR to share with your team.

### 4. Visual Control Plane (3-Level Drill-Down)

<details open>
<summary><b>Click to expand UI screenshots (captured live from the standalone Web UI)</b></summary>

<table>
  <tr>
    <td width="50%">
      <b>Level 1 · Toolbox Home &amp; Tier Priority Bar</b><br />
      <img src="./docs/assets/home.png" alt="Level 1 Toolbox Home" width="100%" />
    </td>
    <td width="50%">
      <b>Level 2 · Live Multi-Agent Concurrency View</b><br />
      <img src="./docs/assets/tool-detail-live-agents.png" alt="Level 2 Live Agents" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <b>Level 3 · 4-Stage Stepper &amp; Live Execution Logs</b><br />
      <img src="./docs/assets/task-detail.png" alt="Level 3 Task Detail" width="100%" />
    </td>
    <td width="50%">
      <b>Self-Evolving Staging Pool &amp; Promotion Progress</b><br />
      <img src="./docs/assets/staging-pool.png" alt="Staging Pool" width="100%" />
    </td>
  </tr>
</table>

</details>

---

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Clients["AI Agent Clients"]
        AG["Antigravity Plugin<br/>(MCP + Skills)"]
        DSH["DeepSeek Harness<br/>(Native Cordis Plugin)"]
        MCP["Claude Code / Cursor /<br/>Any MCP Host"]
        WEB["Standalone Web UI<br/>(127.0.0.1:38420)"]
    end

    subgraph Core["@agent-toolbox/core (Zero Runtime Deps)"]
        ENG["ToolboxEngine<br/>6 Meta-Tools · Tier Router · Step Gate"]
        SBX["Sandboxed Runner<br/>node:vm + Minimal-Env core.exec"]
        GIT["Git Scanner &amp; Sharer<br/>Atomic Files · 4-Layer Secret Scan"]
        STORE[("~/.agent-toolbox/<br/>state.json + audit.jsonl")]
    end

    subgraph Targets["Your Engineering Tools"]
        HTTP["HTTP / CI Pipelines"]
        CLI["Local CLIs (gh, kubectl, rclone)"]
        EXT["Downstream MCP Servers"]
    end

    AG & DSH & MCP & WEB --> ENG
    ENG <--> STORE
    ENG --> SBX & GIT
    SBX --> HTTP & CLI & EXT
```

```text
agent-toolbox/
├── packages/
│   ├── agent-toolbox-core/          # Zero-runtime-dependency engine, sandbox, workflows & Git sharer
│   ├── agent-toolbox-ui/            # Agent-agnostic 3-level drill-down React control plane
│   ├── dsh-plugin-toolbox/          # DeepSeek Harness (DSH) native sidebar plugin & /toolbox-* commands
│   └── antigravity-plugin-toolbox/  # Universal MCP stdio server, Skills & session-authenticated Web UI
├── docs/
│   ├── BENCHMARKS.md                # Reproducible A/B efficiency benchmarks & honest overhead disclosure
│   ├── PRODUCT_LIFECYCLE_GUIDE.md   # Complete Day 0 → Day N lifecycle guide & 14 scenarios (中文)
│   └── assets/                      # Live UI screenshots, demo GIF & SVG diagrams
└── scripts/
    ├── install.sh                   # One-command installer for Antigravity, Claude Code, Cursor & DSH
    └── secret-scan.sh               # Pre-commit & CI credential scanner
```

---

## ⚙️ Configuration & Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `AGENT_TOOLBOX_HOME` | `~/.agent-toolbox` | Directory for `state.json`, `audit.jsonl`, and `registry-cache`. |
| `AGENT_TOOLBOX_PORT` | `38420` | Loopback port for the standalone Web Control Plane (`pnpm run ui`). |
| `AGENT_TOOLBOX_CLIENT` | `mcp` | Attribution label shown in the Live Agent Radar (e.g., `antigravity`, `claude-code`, `cursor`). |
| `AGENT_TOOLBOX_SESSION_ID` | auto-generated | Session identifier used for cross-session promotion counting. |
| `AGENT_TOOLBOX_MAX_BODY_BYTES` | `1048576` (1 MiB) | Maximum POST payload size accepted by the standalone Web UI (returns HTTP `413` if exceeded). |

---

## 🛡️ Security Model

Security details and responsible disclosure live in [`SECURITY.md`](./SECURITY.md). Key invariants enforced at runtime:

- **Zero plaintext secrets in state or exports**: Tools reference credentials by environment variable name (`secret_ref`). Both template exports and Git MR bundles run a **4-layer scanner** (secret patterns, static redlines, prompt-injection detection, and PII checks) before writing any file.
- **Minimal-env subprocess execution**: `core.exec` passes only safe runtime/XDG/proxy variables plus env vars explicitly declared in `requires.env`, blocks raw shell interpreters, and closes stdin (`stdio: ['ignore', 'pipe', 'pipe']`).
- **Hardened loopback Web UI**: Binds strictly to `127.0.0.1`, enforces a per-session random 192-bit Bearer token, validates `Origin` / `Sec-Fetch-Site` and `application/json` (blocking CSRF with `403`), and caps POST bodies at `1 MiB` (`413`).
- **Cross-process high-risk approval**: Tools with `highRiskLock: true` pause execution in the MCP process until explicitly approved (optionally with `editedArgs`) from the Web UI or DSH sidebar.
- **Honest sandbox boundary**: `node:vm` executes tool methods with `codeGeneration.strings: false` and static redline checks as a **developer guardrail**, not a multi-tenant hostile OS container. Always review third-party shared MRs before merging.

---

## 🗺️ Roadmap

- [x] **v0.1** — Core 6-meta-tool engine, 3-level drill-down UI, DSH & Antigravity adapters
- [x] **v0.2** — Tier Priority routing, 3-mode Workflow Orchestrator, Self-Evolving Staging Pool, Git MR Experience Sharing, cross-process approval bridge, and full E2E + A/B verification
- [ ] **v0.3** — Publish `@agent-toolbox/cli` to npm (`npx agent-toolbox-ui` / `npx agent-toolbox-mcp`), English/Chinese UI language switcher, and live multi-turn LLM behavioral benchmarks
- [ ] **v0.4** — Signed team tool registries, scheduled upstream sync, and optional container-isolated runner mode

---

## 🤝 Contributing & License

Contributions are welcome — whether it's a new driver, a UI refinement, or a bug report. See [`CONTRIBUTING.md`](./CONTRIBUTING.md) for local dev commands (`pnpm run build`, `typecheck`, `test`, `secret-scan`) and PR guidelines.

Released under the [MIT License](./LICENSE).
