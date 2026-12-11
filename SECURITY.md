# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :---: |
| `0.2.x` | Yes |
| `< 0.2.0` | No |

## Security Architecture & Boundaries

Agent Toolbox is designed as a **local-first developer governance plane**:

1. **Zero Plaintext Secrets**: Tool configs store only environment variable names (`secret_ref`). Both `exportTemplatePack` and Git MR sharing execute a 4-layer scanner (credential patterns, static redlines, prompt-injection patterns, and PII checks) before writing output.
2. **Minimal-Environment Subprocess Execution**: `core.exec` strips unrelated environment variables, passing only safe runtime/XDG/proxy variables plus env vars explicitly declared in `requires.env`. Raw shell interpreters (`sh`, `bash`, `zsh`, `cmd`, `powershell`) are blocked, and stdin is closed (`stdio: ['ignore', 'pipe', 'pipe']`).
3. **Loopback-Only Authenticated Web UI**: The standalone Control Plane binds strictly to `127.0.0.1`, requires a per-session 192-bit random Bearer token, validates `Origin`, `Sec-Fetch-Site`, and `Content-Type: application/json` (returning `403` on CSRF attempts), and caps POST payloads at `1 MiB` (`AGENT_TOOLBOX_MAX_BODY_BYTES`, returning `413`).
4. **Readonly & Scoped Sandbox Enforcement**: Under `prof-readonly`, `scoped_toolset`, or `strict_sandbox`, both `toolbox_run_adhoc` and `toolbox_create_method` are hard-blocked, and nested `core.callTool` invocations cannot bypass `highRiskLock` or workflow whitelists.
5. **Known Sandbox Boundary (`node:vm`)**: JavaScript tool methods execute inside `node:vm` with `codeGeneration.strings: false` and static redline checks. `node:vm` is a **developer guardrail**, not a multi-tenant hostile OS container. Treat shared tool methods like code — review third-party MRs before merging them into your team registry.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories on [`MOONL0323/agent-toolbox`](https://github.com/MOONL0323/agent-toolbox/security/advisories). Include:
- Affected package and version
- Minimal reproduction steps or proof of concept
- Impact assessment

We aim to acknowledge reports within 48 hours and provide a fix or mitigation plan promptly.
