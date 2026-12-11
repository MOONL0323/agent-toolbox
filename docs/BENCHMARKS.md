# Benchmarks & A/B Methodology

> All figures below were measured locally against real CLIs (`gh`, `rclone`, `git`), real HTTP mocks, real `git merge` operations, and the live `@agent-toolbox/core` engine (`v0.2.0`). Zero numbers are extrapolated or fabricated.

## Test Environment

- **OS**: Linux (x86_64)
- **Runtime**: Node.js `v24.24.0` (engine floor: `>= 20.18.0`)
- **Measured Engine**: `@agent-toolbox/core@0.2.0` (zero runtime dependencies)
- **Token Estimation**: Deterministic `Math.ceil(chars / 3.5)` applied identically to both Baseline (A) and Agent Toolbox (B) payloads so relative reductions are exact and reproducible.

---

## Summary Table

| Benchmark | Metric | Baseline (A) — No Toolbox | Experiment (B) — Agent Toolbox | Delta |
| :--- | :--- | :---: | :---: | :---: |
| **B1 · 25-Tool Catalog Context Tax** | Schema tokens / turn | `4,780` | **`1,289`** | **-73.03%** |
| | 10-turn cumulative schema tokens | `47,800` | **`13,838`** | **-71.05%** |
| | Top-1 routing precision | `33.3%` | **`100%`** | **+66.7 pp** |
| | Equal-tier sibling preservation | — | **`3 / 3 (100%)`** | Zero false hiding |
| | `toolbox_discover` median latency | — | **`0.161 ms`** | Sub-millisecond |
| **B2 · 4-Step Real CLI Chain (`gh` + `rclone` + `colab` + 40KB Log)** | LLM round-trips | `4` | **`1`** | **-75.0%** |
| | LLM context payload (chars / tokens) | `41,801` / `11,944` | **`4,520` / `1,292`** | **-89.18% (9.24x)** |
| | 40KB raw log compression | `0%` | **`90.11%`** | Token-shaped output |
| | Out-of-order step-skip block rate | `0%` | **`100%`** | `0.038–0.197 ms` |
| **B3 · Repeat 22-Line JS Task × 5 Sessions** | Code tokens emitted across 5 sessions | `1,329` | **`266`** | **-79.98%** |
| | Warm execution latency (median) | `51.844 ms` (`node -e`) | **`6.159 ms`** (sandbox) | **8.42x faster** |
| | Auto-promotion trigger | Never | **Session 5 → `official`** | Zero human wait |
| **B4 · Bad Param & Concurrent Deploy Guard** | Bad param rejection (80ms RTT mock) | `83.369 ms` (`10/10` wasted HTTP) | **`0.021 ms`** (`0/10` HTTP) | **3,970x faster** |
| | Self-heal hint availability | `0%` | **`100%`** | Structured recovery |
| | Concurrent deploy collision rate | `100%` | **`0%`** (`0.388 ms` block) | `exclusive_by_service` |
| **B5 · Team Method Sharing & Secret Safety** | Concurrent `git merge` conflict rate | `100%` | **`0%`** (`0` shared files) | Atomic file layout |
| | 4-layer secret & prompt-injection catch | `0 / 5` | **`5 / 5 (100%)`** | `0.389 ms` median, `0%` FP |
| | Draft MR bundle generation (median) | Manual | **`1.606 ms`** | Auto-matched Git tool |

---

## Honest Overhead Disclosure

Governance and observability are **not zero-cost**. We explicitly measured the local wrapper overhead against raw direct CLI execution:

- **Trivial single CLI call (`git --version`)**: Direct spawn vs. wrapped `toolbox_run` adds **`+6.589 ms`**.
- **4-step real CLI workflow chain (`gh` + `rclone` + `colab` + log filter)**: Total wrapper overhead across all 4 steps is **`+107.63 ms`** (~`27 ms` per step), which covers schema validation, state persistence (`state.json`), append-only audit logging (`audit.jsonl`), and dual-view output shaping.

### When Agent Toolbox Wins vs. When to Call Directly
- **Use Agent Toolbox** for multi-tool agent workflows, CI/CD deployments, log/wiki/Git operations, anything involving credentials or approvals, and any script you expect an agent to repeat across sessions (saves seconds of LLM latency and 73–89% of token payload).
- **Stay direct** for ultra-high-frequency local micro-commands executed hundreds of times per second inside a tight loop.

---

## Scope & Planned Next Benchmarks

These measurements isolate deterministic tool-layer, protocol-layer, token-payload, and real local CLI execution costs. End-to-end multi-turn behavioral accuracy across live hosted LLM models (e.g., DeepSeek, Qwen, Claude, Gemini) is planned for `v0.3`.
