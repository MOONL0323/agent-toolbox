#!/usr/bin/env bash
# Agent Toolbox installer — builds the repo once and wires it into one or more agent clients.
#
#   ./scripts/install.sh                 # build + print MCP config for any client
#   ./scripts/install.sh antigravity     # install as an Antigravity plugin (MCP + Skills + slash commands)
#   ./scripts/install.sh claude-code     # register the MCP server with Claude Code (user scope)
#   ./scripts/install.sh cursor          # merge into ~/.cursor/mcp.json
#   ./scripts/install.sh dsh [profile]   # link the native plugin into a DeepSeek Harness profile (default: web)
#   ./scripts/install.sh all             # antigravity + claude-code + cursor (whichever are present)
#
# Flags:  --skip-build   reuse an existing build
#         --dry-run      print what would change, write nothing
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MCP_JS="$ROOT/packages/antigravity-plugin-toolbox/lib/mcp-server.js"
AG_PKG="$ROOT/packages/antigravity-plugin-toolbox"
DSH_PKG="$ROOT/packages/dsh-plugin-toolbox"

SKIP_BUILD=0
DRY_RUN=0
TARGETS=()
DSH_PROFILE="web"
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,14p' "$0"; exit 0 ;;
    antigravity|claude-code|cursor|dsh|all|print) TARGETS+=("$arg") ;;
    *)
      if [[ " ${TARGETS[*]-} " == *" dsh "* ]]; then DSH_PROFILE="$arg"; else echo "Unknown argument: $arg" >&2; exit 2; fi ;;
  esac
done
[[ ${#TARGETS[@]} -eq 0 ]] && TARGETS=(print)

c_ok()   { printf '\033[32m✔\033[0m %s\n' "$*"; }
c_info() { printf '\033[34m›\033[0m %s\n' "$*"; }
c_warn() { printf '\033[33m!\033[0m %s\n' "$*"; }
run()    { if [[ $DRY_RUN -eq 1 ]]; then echo "  [dry-run] $*"; else "$@"; fi; }

# ---------- preflight ----------
command -v node >/dev/null || { echo "Node.js >= 20.18 is required" >&2; exit 1; }
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
[[ "$NODE_MAJOR" -ge 20 ]] || { echo "Node.js >= 20.18 is required (found $(node -v))" >&2; exit 1; }

if [[ $SKIP_BUILD -eq 0 ]]; then
  if ! command -v pnpm >/dev/null; then
    c_info "pnpm not found — enabling it through corepack"
    run corepack enable >/dev/null 2>&1 || run npm i -g pnpm@10
  fi
  c_info "Installing dependencies and building (one time)…"
  (cd "$ROOT" && run pnpm install --frozen-lockfile >/dev/null 2>&1 || run pnpm install >/dev/null)
  (cd "$ROOT" && run pnpm run build >/dev/null)
  c_ok "Build complete"
fi
[[ $DRY_RUN -eq 1 || -f "$MCP_JS" ]] || { echo "Build output missing: $MCP_JS" >&2; exit 1; }

merge_json() { # merge_json <file> <client-label>
  local file="$1" client="$2"
  run mkdir -p "$(dirname "$file")"
  if [[ $DRY_RUN -eq 1 ]]; then echo "  [dry-run] merge mcpServers.agent-toolbox into $file"; return; fi
  node - "$file" "$MCP_JS" "$client" <<'NODE'
const fs = require('fs')
const [file, mcp, client] = process.argv.slice(2)
let cfg = {}
if (fs.existsSync(file)) {
  const raw = fs.readFileSync(file, 'utf8').trim()
  if (raw) cfg = JSON.parse(raw)
  fs.copyFileSync(file, file + '.bak')
}
cfg.mcpServers = cfg.mcpServers || {}
cfg.mcpServers['agent-toolbox'] = { command: 'node', args: [mcp], env: { AGENT_TOOLBOX_CLIENT: client } }
fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n')
NODE
}

install_antigravity() {
  local dest="${GEMINI_CONFIG_DIR:-$HOME/.gemini/config}/plugins/agent-toolbox"
  c_info "Antigravity → $dest"
  run mkdir -p "$dest"
  run cp "$AG_PKG/plugin.json" "$dest/plugin.json"
  run rm -rf "$dest/skills"
  run cp -R "$AG_PKG/skills" "$dest/skills"
  if [[ $DRY_RUN -eq 0 ]]; then
    node -e '
      const fs=require("fs");const [f,m]=process.argv.slice(1);
      fs.writeFileSync(f, JSON.stringify({mcpServers:{"agent-toolbox":{command:"node",args:[m],env:{AGENT_TOOLBOX_CLIENT:"antigravity"}}}},null,2)+"\n")
    ' "$dest/mcp_config.json" "$MCP_JS"
  fi
  c_ok "Antigravity plugin installed (restart Antigravity; try /toolbox-doctor)"
}

install_claude_code() {
  if command -v claude >/dev/null; then
    c_info "Claude Code → claude mcp add (user scope)"
    run claude mcp remove agent-toolbox -s user >/dev/null 2>&1 || true
    run claude mcp add agent-toolbox -s user -e AGENT_TOOLBOX_CLIENT=claude-code -- node "$MCP_JS"
    c_ok "Claude Code MCP server registered"
  else
    c_warn "claude CLI not found — skipping Claude Code"
  fi
}

install_cursor() {
  c_info "Cursor → ~/.cursor/mcp.json"
  merge_json "$HOME/.cursor/mcp.json" cursor
  c_ok "Cursor MCP config updated (backup: ~/.cursor/mcp.json.bak)"
}

install_dsh() {
  command -v dsh >/dev/null || { c_warn "dsh not found — skipping DeepSeek Harness"; return; }
  local home="${DSH_HOME:-$HOME/.dsh}" pj
  pj="$home/profiles/$DSH_PROFILE/package.json"
  [[ -f "$pj" ]] || { c_warn "DSH profile '$DSH_PROFILE' not found at $pj (create it with: dsh $DSH_PROFILE)"; return; }
  c_info "DeepSeek Harness → profile '$DSH_PROFILE'"
  run dsh plugin --profile "$DSH_PROFILE" add "link:$DSH_PKG"
  if [[ $DRY_RUN -eq 0 ]]; then
    node -e '
      const fs=require("fs");const f=process.argv[1];const j=JSON.parse(fs.readFileSync(f,"utf8"));
      j.dsh=j.dsh||{};j.dsh.profile=j.dsh.profile||{};const b=j.dsh.profile.bundles=j.dsh.profile.bundles||[];
      if(!b.includes("dsh-plugin-toolbox"))b.push("dsh-plugin-toolbox");fs.writeFileSync(f,JSON.stringify(j,null,2)+"\n")
    ' "$pj"
  fi
  c_ok "DSH plugin linked (boot with: dsh $DSH_PROFILE — the Toolbox appears in the left sidebar)"
}

print_config() {
  cat <<EOF

Add this to any MCP client config (Antigravity, Claude Desktop, Cursor, Windsurf, Cline, Continue…):

{
  "mcpServers": {
    "agent-toolbox": {
      "command": "node",
      "args": ["$MCP_JS"]
    }
  }
}

Open the visual control plane:   pnpm --dir "$ROOT" run ui   →  http://127.0.0.1:38420
EOF
}

for t in "${TARGETS[@]}"; do
  case "$t" in
    antigravity) install_antigravity ;;
    claude-code) install_claude_code ;;
    cursor) install_cursor ;;
    dsh) install_dsh ;;
    all) install_antigravity; install_claude_code; install_cursor ;;
    print) print_config ;;
  esac
done
c_ok "Done. All clients share one store: \${AGENT_TOOLBOX_HOME:-~/.agent-toolbox}/state.json"
