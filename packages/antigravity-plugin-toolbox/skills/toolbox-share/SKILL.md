---
name: toolbox-share
description: 调用默认内置系统工具「经验共享与 MR 中心 (sys-git-sharer)」：自动匹配工具箱中的 Git 平台工具，将成熟工具或新增方法提为标准化 MR（默认草稿可配）并支持反向拉取同步。
---

# /toolbox-share — 经验共享与自动 MR 沉淀

当用户调用 `/toolbox-share` 或希望把新写的工具/成熟方法沉淀至团队共享仓库时，调用内置系统工具 `sys-git-sharer`：

1. **自动匹配 Git 平台工具**：调用 `toolbox_run(tool_id="sys-git-sharer", method_name="match_git_tool", args={})` 查看目标仓库已匹配上的工具箱 Git 平台工具（平台域名、SSH Key、API Token 变量与选定的提交人身份）。
2. **4 层安全脱敏并提交 MR**：调用 `toolbox_run(tool_id="sys-git-sharer", method_name="share_to_mr", args={ instanceId, shareType, methodNames, mrState, valueSummary })`；引擎以一方法一文件原子结构提交，自动触发默认 Draft 草稿 MR（可配 Ready），正文写清价值、复用次数、触发方式与标签级别。
3. **拉取同步团队经验**：调用 `pull_registry_updates` 安全合并团队中央仓新增工具与正式方法，不覆盖个人本地配置。
