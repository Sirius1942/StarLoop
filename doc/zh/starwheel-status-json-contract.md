# 星轮状态 JSON 契约

`./bin/ralph-loop.mjs status` 向 stdout 输出单个 JSON 对象。本文档是阶段 2 私有团队消费者的稳定控制平面契约。

## 顶层键

| 键 | 类型 | 说明 |
|---|---|---|
| `schemaVersion` | `string` | 破坏性变更时递增，当前为 `"1"` |
| `rootDir` | `string` | 队列仓库根目录的绝对路径 |
| `assignee` | `string\|null` | `--assignee` 标志的值；缺失时为 `null` |
| `queue` | `object` | 队列元数据（见下文） |
| `counts` | `object` | 票据总计（见下文） |
| `tickets` | `array` | 稳定的票据行（见下文）*（向后兼容）* |
| `nextTicket` | `string\|null` | 下一张可操作票据的相对路径，或 null *（向后兼容）* |
| `auditLog` | `string` | JSONL 审计日志的相对路径 *（向后兼容）* |
| `generatedAt` | `string` | 输出生成时的 ISO 8601 时间戳 |

### `queue` 对象

```json
{ "name": "starloop" }
```

`name` 从 `package.json` 读取，不可用时回退为 `"unknown"`。

### `counts` 对象

```json
{ "total": 49, "open": 1, "done": 47, "other": 1 }
```

`other` 捕获既非 `open` 也非 `done` 的任何状态（如 `blocked`）。

### 票据行字段

`tickets` 中每条条目具有稳定字段：
`id`、`status`、`priority`、`assignee`、`lockOwner`、`lockedAt`、`lockStale`、`path`。

## 示例输出

```json
{
  "schemaVersion": "1",
  "rootDir": "/path/to/your/workspace/starloop",
  "assignee": null,
  "queue": { "name": "starloop" },
  "counts": { "total": 49, "open": 1, "done": 47, "other": 1 },
  "tickets": [
    {
      "id": "049",
      "status": "open",
      "priority": 10,
      "assignee": null,
      "lockOwner": null,
      "lockedAt": null,
      "lockStale": false,
      "path": "doc/tickets/049-standardize-starwheel-status-json-contract.md"
    }
  ],
  "nextTicket": "doc/tickets/049-standardize-starwheel-status-json-contract.md",
  "auditLog": "logs/ralph-loop.audit.jsonl",
  "generatedAt": "2026-06-21T12:00:00.000Z"
}
```

## 控制平面消费指南

未来的控制平面应当：

1. 解析 `./bin/ralph-loop.mjs status [--assignee=<id>]` 的 stdout 中的 JSON。
2. 优先读取 `schemaVersion`。若不为 `"1"`，将其视为未知载荷并跳过处理。
3. 使用 `counts` 进行仪表盘聚合 — 不要从 `tickets` 重新计数。
4. 使用 `nextTicket` 调度工作 — 它已应用 assignee 锁定过滤。
5. 使用 `auditLog` 定位 JSONL 文件以获取运行后证据（`claude-finish.exitCode`）。
6. 不要依赖票据行内键的顺序；使用字段名。
