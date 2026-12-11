---
name: toolbox-orchestrator
description: Follow the autonomous 6-meta-tool protocol (discover -> run official/staging -> self-author via Shared SDK -> auto-promote) with zero human bottlenecks.
---

# Agent 工具箱全自治标准调用规范（默认 0 人工打断）

1. **Step 1 · 一步检索**：先调用 `toolbox_discover(query/category/env)` 一次性获取匹配工具的「正式方法」、「临时区方法」和「公共包 SDK 造轮子语句」。优先调用正式方法，其次复用临时区方法，都没有再进入 Step 3。
2. **Step 2 · 执行与自主验收**：调用 `toolbox_run(tool_id, method_name, args, task_summary)`。执行成功且有效时（默认成功即自动计数 +1，也可调用 `toolbox_feedback(run_id, useful=true)`），达标后自动晋升为正式方法；连续失败 2 次自动熔断禁止死循环。
3. **Step 3 · 没找到想要的方法**：
   - 基于 `sdk.*` 与万能底托（`core.http` / `core.exec` / `core.callTool`）调 `toolbox_create_method(..., run_immediately=true, args)` 一步完成「写进临时区 + 立刻执行」；
   - 若公共包缺通用辅助函数，先调 `toolbox_create_method(target="sdk_helper")` 扩充 `sdk.staging.*`；
   - 彻底超纲或一次性探查脚本走 `toolbox_run_adhoc`，跑通后自主决定是否 `save_to_staging=true`。
4. **Step 4 · 真正无解时降级汇报**：若确属缺凭据/权限/服务宕机，立即停止循环并输出「已查路径 + 精确报错 + 缺失的外部条件」。
