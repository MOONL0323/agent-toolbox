---
name: toolbox-build
description: Invoke the built-in System Tool "工具包孵化器 (sys-pack-builder)" to turn raw API docs/curls/scripts + a real task into a standardized Tool Pack, auto-extract reusable Shared SDK primitives, execute the task end-to-end, and deliver a structured effect report.
---

# /toolbox-build — 系统工具「工具包孵化器」（边干活边造包）

当用户通过 `/toolbox-build` 给出需求任务（以及可选的接口文档 / curl / 脚本）时，按以下 5 步全自治闭环执行（默认 0 人工打断）：

1. **需求解析与公共包抽离**：将鉴权、签名、基础请求、异步轮询、日志裁剪抽离为可复用的 `sdk.*` 公共包造轮子语句（附带 1 行可直接照抄的示例），并组合首批正式业务方法。
2. **注册标准工具包**：调用 `toolbox_run(tool_id="sys-pack-builder", method_name="scaffold_pack", args={...})` 自动注册到 `~/.agent-toolbox/`。
3. **以战代练跑通用户任务**：立即用刚创建的工具通过 `toolbox_run` 真实完成用户的需求任务；若报错自动修补重跑（最多 2 次熔断）。
4. **二次提炼公共包积木**：将过程中沉淀出的通用逻辑通过 `toolbox_run(tool_id="sys-pack-builder", method_name="extract_sdk_helpers", args={...})` 封装进该工具的 `sdk.*`。
5. **输出结构化效果报告**：调用 `toolbox_run(tool_id="sys-pack-builder", method_name="generate_effect_report", args={ targetToolId, taskSummary })` 并将完整报告呈现给用户。
