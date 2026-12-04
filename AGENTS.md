# 项目约定（面向后续 AI / 开发者）

当前知识入口：[docs/INDEX.md](docs/INDEX.md)。开发方向与待处理：[dev/INDEX.md](dev/INDEX.md)。

## 项目是什么

桌面悬浮球 + 月历待办。Windows 优先，Electron 44 + React 19 + TypeScript，本地 JSON 存储，最终打包 NSIS 一键安装包。需求见 [docs/requirements.md](docs/requirements.md)。

## 命令

- `npm run dev`：开发模式（经 `scripts/electron-run.mjs` 启动）
- `npm run typecheck` / `npm run build`
- `npm run dist` / `npm run dist:dir`：Windows 安装包 / 免安装目录
- `npm run dist:mac` / `npm run dist:mac:dir`：macOS dmg（universal）/ 免安装 .app；必须在 macOS 上执行
- `npm run install:local`：把最近一次安装包复制到临时目录后启动（绕开本机工作区权限限制）
- `npm run icons`：重新生成安装包与托盘图标

## 架构约束

- 主进程负责所有窗口、托盘、系统能力和持久化；渲染层不直接访问 Node。
- 渲染层 → preload `window.api` → IPC → 主进程。新增能力时同步更新：
  1. `src/shared/ipc.ts` 的 channel
  2. `src/shared/types.ts` 的 `RendererApi` 类型
  3. `src/preload/index.ts` 的暴露实现
  4. `src/main/ipc.ts` 的参数校验与处理
- 数据读写统一走 `src/main/store.ts`，不要在别处直接写 `data.json`；数据文件位于 `app.getPath('userData')/data.json`。
- 窗口行为集中在 `src/main/windows.ts`。悬浮球为 76×76 无边框透明窗，`focusable: false`；拖拽用 pointer + `screen.getCursorScreenPoint()` 实现，贴边/半隐藏依赖 `docked` 与 `hovered` 状态，改动时不要破坏这条链路。
- 面板点击外部收起依赖 `blur`；`panelHiddenAt` 用于忽略“点击悬浮球导致 blur 后紧跟的一次 click”。
- Electron 固定 `44.11.6`：当前机器上 45.x 无法启动。不要随意升级。
- 本机开发通过 `.local/electron-dist-path.txt` 指向外部 Electron 运行时（该文件不提交）。

## UI 要求

- 极简方向：参照 Linear / 苹果备忘录，观感干净克制；砍掉非必要标语、提示文字和次要标签。数字统一等宽 / tabular，层级优先用微弱色差与柔和阴影，少用硬边框。
- 简洁、留白清晰；无 emoji 图标，所有图标用内联 SVG（`src/renderer/src/panel/icons.tsx`）。
- **任务文字不得使用省略号、line-clamp 或横向截断**；必须换行完整展示，超出格子时在 `.day__tasks` 内滚动。
- 输入框保持单层视觉：新增任务与编辑任务都用无边框下划线输入，不额外套框；用 `useAutoGrowTextarea.ts` 让输入框随内容增高，并让 `.day__tasks` 跟随光标滚动。
- 中文输入法回车保护在 `useImeInput.ts`，选字中不提交，选字结束后 500ms 内的回车也拦截。
- 以下元素是用户明确要求保留的视觉特征，不要按极简方向擅自移除：像素风周 / 月开关、彩色周任务卡片、黑色圆形加号按钮、任务卡右下角常驻柔光环形菜单、面板从悬浮球位置展开的缩放动画、贴边休眠时斜着探出猫耳朵和半边脸、面板顶栏的尺寸调整按钮与八点选框。
- 编辑已有任务时不要用 `autoFocus`；用 `focus({ preventScroll: true })`，自动增高后的滚动量必须夹在“卡片顶部不越过列表顶部”以内，优先保证整张卡可见。
- 今天、完成态、周末等状态要可直接辨认。
- 面板和悬浮球分属两个 HTML 入口，样式分别放在 `ball/ball.css`、`panel/panel.css`。

## 悬浮球交互

- 点击 / 拖拽可能遇到 Windows 吞掉 `pointerdown` 的情况：`BallApp.tsx` 里有 pointerup 兜底和 pointermove 恢复，`windows.ts` 里有主进程拖拽循环与按压超时，不要轻易删除。
- 贴边收起时的原生命中区域覆盖整条可见边缘（`ballHitRegion`，当前 36×76），不要缩回只覆盖猫脸图形。
- 面板关闭后会重置 native shape、把悬浮球提到最上层；这些是防止“只能 hover、点不开”的关键步骤。

## 数据

```ts
Task { id, date: 'YYYY-MM-DD', text, done, order, createdAt, updatedAt }
AppSettings { ballPosition, dockedEdge, panelSize }
```

- `order` 是任务在当天内的排序位置（从 0 递增），旧数据加载时会按 `createdAt` 补齐；新增任务取当天最大值 +1。
- 拖动改期和拖动排序统一走 `arrangeTask`（`src/main/store.ts` + IPC `tasks:arrange`），同一天和跨日期都只经过这一条持久化路径。
- 复制任务走 `addTask`，剪切任务走 `arrangeTask`；不要为复制/剪切另开直接写 `data.json` 的路径。模块颜色由 `src/shared/taskCategory.ts` 从文字派生，不写回任务。
- 已完成任务在渲染层收进当天底部的 `DonePack` 堆叠卡组，默认折叠；展开后仍用完整的任务文字展示，不使用省略号或行数截断。

日期一律按本地日期字符串处理，不做 UTC 换算。

## 打包

- `electron-builder.yml`：`appId: com.local.desktop-calendar-todo`，NSIS oneClick。
- 图标来自 `build/icon.png`（512×512）与 `resources/tray.png`，由 `scripts/generate-icons.mjs` 生成，不手工改。
- 打包脚本 `scripts/package-win.mjs` 默认使用 npmmirror 镜像，可用环境变量覆盖。
- **不要在 `release/` 目录直接双击安装包验证**：当前机器的工作区权限会让 NSIS 静默中止，进度条停在“正在安装”。验证安装用 `npm run install:local`，或先复制到桌面 / 下载目录。`release/win-unpacked` 的 exe 同理不能在本目录直接运行。

## 文档与知识

- 当前知识放 `docs/`，方向、计划、报告和待处理项放 `dev/`，整篇失效的放 `archive/`；历史不当作当前规范。
- 文档开发流程以 `scripts/wiki/workflow.md` 为基线；写作格式见 `scripts/wiki/formats.md`，配置与规则名在 `scripts/wiki/reference.md` 搜索。
- 开始任务时运行 `python scripts/wiki/wiki.py remind --root .`；提交钩子会再次提醒。不得用 `--no-verify` 跳过。
- 按改动范围运行 `python scripts/wiki/wiki.py verify --root .`。命令和运行目录只登记在 `docs/wiki.json` 的 `verify`，任一命令非 0 即失败；计划的验证记录用该命令生成，不手写结果。
- 新建文档前运行 `python scripts/wiki/wiki.py check-new <路径> --root .`；AI 工具默认写到 `docs/` 的计划和草稿要移到 `dev/`。
- 只暂存本次工作相关的文件，不还原或清理其他人和其他 Agent 的未提交改动。
- 本机 `python3` 是 WindowsApps 占位符（退出码 49），统一用 `python`；`scripts/wiki/hooks/` 会自动选择可用解释器。
- 需求条目的编号、状态和验收写法以 `docs/requirements.md` 为准；新功能和行为变化在同一次改动中更新对应条目。

按项目实际任务按需读取技能，不把它们作为每次任务或提交的必做步骤：

| 任务 | 本地技能路径 |
|---|---|
| 补齐未完成的 ProjectWiki 接入 | `scripts/wiki/skills/adopt-projectwiki/SKILL.md` |
| 对照实现审查指定文档 | `scripts/wiki/skills/review-docs/SKILL.md` |
| 整理指定范围的文档 | `scripts/wiki/skills/organize-docs/SKILL.md` |
| 沉淀开发经验、排障技巧或已确认结论 | `scripts/wiki/skills/capture-knowledge/SKILL.md` |
| 用户要求同步文档并提交、收尾提交 | `scripts/wiki/skills/sync-docs-and-commit/SKILL.md` |
