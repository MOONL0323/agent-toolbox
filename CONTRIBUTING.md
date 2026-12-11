# Contributing to Agent Toolbox

Thanks for your interest in contributing! Whether you are fixing a bug, adding a new driver, improving UI ergonomics, or refining documentation, we welcome pull requests of all sizes.

## Local Development Setup

### Prerequisites
- **Node.js** `>= 20.18.0`
- **pnpm** `>= 9`

### Commands

```bash
pnpm install
pnpm run build        # Build all 4 workspace packages
pnpm run typecheck    # Strict TypeScript check across all packages
pnpm run test         # Run unit & integration test suites
pnpm run secret-scan  # Verify zero secrets or credentials in tracked files
```

### Launching the Standalone UI Locally

```bash
pnpm run ui
# Opens http://127.0.0.1:38420 (session-authenticated, loopback-only)
```

To test against a clean state directory without touching your personal `~/.agent-toolbox`:

```bash
AGENT_TOOLBOX_HOME=$(mktemp -d) pnpm run ui
```

## Repository Layout

| Package | Responsibility |
| :--- | :--- |
| `packages/agent-toolbox-core` | Zero-runtime-dependency core engine, 6 meta-tools, tier priority router, 3-mode workflow state machine, sandbox runner, and Git experience sharer. |
| `packages/agent-toolbox-ui` | Agent-agnostic 3-level drill-down React control plane. |
| `packages/dsh-plugin-toolbox` | DeepSeek Harness (DSH) native Cordis plugin + `/toolbox-*` slash commands. |
| `packages/antigravity-plugin-toolbox` | Universal MCP stdio server, Antigravity Skills, and standalone session-authenticated Web UI server. |

## Pull Request Guidelines

1. **Keep the framework universal**: Never commit organization-specific URLs, private hostnames, or hardcoded internal tools.
2. **Zero plaintext secrets**: All credentials must be referenced via `secret_ref` environment variable names. Always run `pnpm run secret-scan` before opening a PR.
3. **Verify before pushing**: Ensure `pnpm run build`, `pnpm run typecheck`, `pnpm run test`, and `pnpm run secret-scan` all pass locally (these are the exact checks enforced by GitHub Actions CI).
4. **Add regression tests** for any bug fix or security hardening in the corresponding package's `test/` directory.
