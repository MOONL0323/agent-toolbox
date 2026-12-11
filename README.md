# 🧰 Agent Toolbox

> **A universal, install-and-go, self-evolving AI Agent Toolbox meta-framework — built for any engineering team, in any environment (cloud, self-hosted, or private deployments).**

[简体中文](./README.zh-CN.md) · [Full Product Lifecycle Guide (中文)](./docs/PRODUCT_LIFECYCLE_GUIDE.md)

---

## Why Agent Toolbox?

Modern engineering teams wire dozens of scattered CI/CD pipelines, log platforms, wikis, CLIs, and APIs into AI Agents (DeepSeek Harness / DSH, Antigravity, Cursor, Claude Code, or any MCP client). Without a structured control plane, agents suffer from **context bloat, wrong tool selection, skipped workflow steps, concurrent deploy collisions, and lost one-off scripts**.

**Agent Toolbox** solves this at the framework layer — with **zero hardcoded company tools**:

- **6 Autonomous Meta-Tools (`O(1)` Context Footprint)**: Collapses 50+ tools into `toolbox_discover`, `toolbox_run`, `toolbox_feedback`, `toolbox_create_method`, `toolbox_run_adhoc`, and `toolbox_run_status` with self-healing `protocol_hint` responses.
- **Configurable Organizational Tier Priority Routing**: Tag every tool (`Team > Dept > Platform/Org > System > Custom` by default, freely reorderable & extensible). `toolbox_discover` hard-ranks results, surfaces a Top-1 `recommended_action`, and folds strictly lower-priority duplicates without hiding equal-tier sibling services.
- **3 Built-in System Tools + Native `/` Slash Commands**:
  - **`sys-pack-builder` (`/toolbox-build`)** — Tool-Pack Incubator: feed an API doc / `curl` / script + a real task; the agent abstracts reusable `sdk.*` primitives, scaffolds the tool, runs your task end-to-end, and outputs an effect report.
  - **`sys-workflow-studio` (`/toolbox-workflow`)** — 3-Mode Workflow Orchestrator:
    1. **Strict Chain (`strict_chain`)**: Server-side state machine (Step Gate) prevents models from skipping steps, with optional `agentDecisionAfter` checkpoints.
    2. **Scoped Toolset (`scoped_toolset`)**: Hard whitelist sandbox blocking out-of-scope calls.
    3. **Priority Boost (`priority_only`)**: Temporarily promotes target tools/tiers to `P0` without disabling fallbacks.
  - **`sys-git-sharer` (`/toolbox-share`)** — Git Experience Sharing & Auto-MR Center: Reuses standard **Git Platform Tools** (`tpl-git-platform`: GitHub / Self-Hosted GitLab / Gitea) registered in your toolbox (matching host, `~/.ssh/config` key, API token env var, and chosen Git author). Supports **auto-triggered Draft MRs (configurable)** when new tools or promoted methods cross usage thresholds, **manual multi-select sharing**, **zero-conflict atomic files** (`methods/<name>.js` + `.meta.json`), **4-layer pre-MR secret scanning**, and **provenance-aware Pull sync**.
  - **`/toolbox-doctor`**: Instant environment preflight checking declared `env` vars and local CLI binaries.
- **Self-Evolving Staging Pool & Shared SDK**: Agents search `Official Methods → Staging Pool (reuse +1) → Compose new method using sdk.* + core.{http,exec,callTool} → Auto-promote to Official` once configurable cross-session thresholds are met.
- **Clean 3-Level Drill-Down UI**:
  - **Level 1**: Toolbox Home (Tier Priority bar, Active Workflow banner, Categorized catalog).
  - **Level 2**: Full-screen Tool Detail (`Active Agents`, `Official Methods & SDK`, `Staging Pool`, `Config` with inline code editor & optional `highRiskLock`).
  - **Level 3**: Full-screen Agent Task Execution Detail (4-stage stepper + dual-view logs: full human logs vs. token-shaped AI summary).
- **6 Engineering Guardrails**: Compact dynamic catalog prompt injection, hard priority ranking + collision folding, Step Gate & whitelist hard-blocking, 0ms parameter pre-validation + `self_heal_hint`, service-level concurrency lock (`exclusive_by_service`), and filtered log retrieval (`log_query` + `tail_lines`).

---

## Architecture

```text
agent-toolbox/
├── packages/
│   ├── agent-toolbox-core/          # Zero-runtime-dependency shared engine (~/.agent-toolbox/state.json)
│   ├── agent-toolbox-ui/            # Agent-agnostic 3-level drill-down React control plane
│   ├── dsh-plugin-toolbox/          # DeepSeek Harness (DSH) native plugin bundle + /toolbox-* commands
│   └── antigravity-plugin-toolbox/  # Universal MCP server + session-authenticated standalone Web UI + Skills
├── docs/
│   └── PRODUCT_LIFECYCLE_GUIDE.md   # Complete Day 0 -> Day N product guide & 14 scenarios
└── scripts/
    └── secret-scan.sh               # Pre-commit & CI credential scanner
```

All adapters (DSH, Antigravity, generic MCP clients, and standalone Web UI) share the same local store at `~/.agent-toolbox/state.json` (with cross-process `mtime` sync and append-only `~/.agent-toolbox/audit.jsonl`).

---

## Quick Start

### Prerequisites
- Node.js `>= 20.18.0`
- `pnpm` (`>= 9`)

### Build & Test
```bash
pnpm install
pnpm run build
pnpm run typecheck
pnpm run test
pnpm run secret-scan
```

### Launch Standalone Control Plane UI (Universal / MCP)
```bash
pnpm run ui
# Opens loopback-only, session-authenticated UI at http://127.0.0.1:38420
```

### Build Offline DSH Plugin Tarball
```bash
pnpm run pack:dsh
# Produces ./dist/dsh-plugin-toolbox-0.1.0.tgz
```

### Connect Any MCP Client (Antigravity / Cursor / Claude Code)
Point your MCP config to the built stdio server:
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

---

## Security Model

- **Zero plaintext secrets in config or exports**: Tools reference credentials by environment variable name (`secret_ref`). `exportTemplatePack` and V4 MR sharing run a 4-layer secret/redline/prompt-injection scanner before writing anything.
- **Minimal-env subprocess execution**: `core.exec` passes only `PATH`, `HOME`, `LANG`, and env vars explicitly declared on the tool instance (`requires.env`), blocking raw shell interpreters.
- **Authenticated loopback Web UI**: The standalone Web Control Plane binds strictly to `127.0.0.1` and enforces a per-session random Bearer token, `Origin`/`Sec-Fetch-Site` validation, and `application/json` checks.
- **Note on JS Method Sandbox**: `node:vm` executes tool methods with `codeGeneration.strings: false` and static redline checks as a developer guardrail, not a multi-tenant hostile OS container. Always review third-party shared MRs before merging.

---

## License

[MIT](./LICENSE)
