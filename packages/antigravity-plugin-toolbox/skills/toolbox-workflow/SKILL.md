---
name: toolbox-workflow
description: 调用默认内置系统工具「工作流编排器 (sys-workflow-studio)」：创建或激活严格顺序链（状态机防跳步）、工具白名单圈地（只用指定工具）或优先级偏好工作流。
---

# /toolbox-workflow — 工作流编排器

当用户调用 `/toolbox-workflow` 或提出“让 Agent 先调 A 再调 B / 只允许用这几个工具 / 临时把某团队或某类工具设为最优先”时，直接通过 MCP 调用默认内置系统工具 `sys-workflow-studio`：

1. **查看与激活已有工作流**：
   - 调用 `toolbox_run(tool_id="sys-workflow-studio", method_name="list_workflows", args={})`；
   - 按名称或场景调用 `toolbox_run(tool_id="sys-workflow-studio", method_name="activate_workflow", args={ workflowId, scope: "session" })`；
   - 若属于 `strict_chain`（严格顺序链），可直接调 `run_workflow` 自动顺序跑完，或在 `agentDecisionAfter` 节点按 `workflow_state.next_required_step` 逐关调用（禁止跳步）。
2. **自然语言新建工作流**：
   - 先调用 `toolbox_discover()` 确认可用工具 ID 与归属层级标签（默认优先级：`团队 > 部门 > 组织平台 > 系统 > 自定义`）；
   - 按需求选择模式：`strict_chain` / `scoped_toolset` / `priority_only`；
   - 调用 `toolbox_run(tool_id="sys-workflow-studio", method_name="create_workflow", args={ name, mode, ..., activateImmediately: true })`。
3. **退出当前工作流**：
   - 调用 `toolbox_run(tool_id="sys-workflow-studio", method_name="deactivate_workflow", args={ scope: "session" })` 恢复全局标签优先级顺序。
