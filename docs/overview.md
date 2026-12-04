# 项目概述

范围：整个桌面待办日历应用，包括 Electron 主进程、悬浮球、日历面板、本地数据与打包脚本。状态：当前有效。

## 目的与用户

给个人桌面提供随手可用的待办入口：平时是一颗贴边的绒布猫咪悬浮球，点开后是一张周 / 月日历，任务直接写在日期格子里。面向单机、无账号、无强制联网的轻量使用场景。

## 范围

做：

- Windows 桌面常驻，单实例、托盘、可选开机自启。
- 悬浮球拖拽、贴边吸附、休眠探出、悬停唤醒与点击展开。
- 周 / 月日历、任务新增 / 编辑 / 删除 / 完成、拖拽改期与排序、复制 / 剪切到任意日期。
- 本地 JSON 持久化和 NSIS 一键安装包。

不做（当前版本）：

- 账号登录、云同步、多人协作、联网服务。
- 任务提醒 / 系统通知、全局快捷键、自动更新。
- 移动端或网页版。

## 原则

- 本地优先：任务与设置只写本机 `userData`，不引入数据库、账号或网络依赖。
- 悬浮球是主入口：窗口、托盘和系统能力都在主进程处理，渲染层只通过 preload 暴露的 `window.api` 调用。
- 任务文字完整可读：不得用省略号、line-clamp 或横向截断；格子内放不下时纵向滚动。
- 视觉克制：参照 Linear / 苹果备忘录，留白清晰，层级用微弱色差和柔和阴影，少用硬边框。
- Windows 交互链路优先：点击 / 拖拽要容忍系统吞掉 `pointerdown`，贴边命中区域覆盖整条可见边缘。

## 设计

### 进程与入口

| 部分 | 入口 | 职责 |
|---|---|---|
| 应用生命周期 | `src/main/index.ts` | 单实例、启动顺序、Windows 遮挡判定开关 |
| 窗口与交互 | `src/main/windows.ts` | 悬浮球 / 面板创建、吸附、休眠、拖拽、缩放 |
| 本地存储 | `src/main/store.ts` | `data.json` 读写、任务排序、设置持久化 |
| IPC | `src/main/ipc.ts` | channel 参数校验与路由 |
| 桥接 | `src/preload/index.ts` | contextBridge 暴露 `window.api` |
| 悬浮球渲染 | `src/renderer/ball.html`、`src/renderer/src/ball/BallApp.tsx` | 猫咪 canvas、点击 / 拖拽、角标 |
| 面板渲染 | `src/renderer/panel.html`、`src/renderer/src/panel/PanelApp.tsx` | 日历、任务、完成堆叠、拖拽排序 |
| 跨进程契约 | `src/shared/ipc.ts`、`src/shared/types.ts`、`src/shared/date.ts` | channel 名、类型、本地日期工具 |

新增能力时同步修改四处：`src/shared/ipc.ts` 的 channel、`src/shared/types.ts` 的 `RendererApi` 类型、`src/preload/index.ts` 的暴露实现、`src/main/ipc.ts` 的参数校验与处理。

### 窗口与悬浮球

- 悬浮球是 76×76 无边框透明窗，`focusable: false`，始终置顶，不抢焦点。
- 主进程保存 `docked`、`collapsed`、`hovered` 三个状态，`getBallAppearance()` 由此得到 `sleeping` / `working` / `default`，再推给悬浮球渲染层。
- 贴边收起时窗口只露出 36px；Windows 原生命中区域覆盖整条可见边缘（`ballHitRegion`），不能缩成只命中猫脸图形。
- 面板通过 `blur` 收起；`panelHiddenAt` 用于忽略“点击悬浮球导致 blur 后紧跟的一次 click”。
- 面板关闭后重置 native shape 并把悬浮球提到最上层，避免出现“只能 hover、点不开”。
- 悬浮球渲染层对 Windows 吞事件做了兜底：`pointerup` 可当点击、`pointermove` 可恢复按压，主进程另有按压超时和拖拽循环。
- 猫咪动画由 `bot-avatars` 的 canvas 和 rAF 循环驱动；休眠时暂停，唤醒后必须能重新启动动画。Windows 上禁用了 Chromium 原生遮挡判定，避免透明置顶窗长时间闲置后被判为不可见而冻结 canvas。

### 数据

```ts
Task { id, date: 'YYYY-MM-DD', text, done, order, createdAt, updatedAt }
AppSettings { ballPosition, dockedEdge, panelSize }
```

- 数据文件：`app.getPath('userData')/data.json`，读写只经过 `src/main/store.ts`。
- `order` 是当天内排序位置，从 0 递增；旧数据按 `createdAt` 补齐，新增任务取当天最大值 +1。
- 拖动改期和拖动排序统一走 `arrangeTask`（`store.ts` + IPC `tasks:arrange`），同一天和跨日期只有这一条持久化路径。
- 日期一律按本地日期字符串处理，不做 UTC 换算。

### 任务交互

- 新增和编辑都用无边框下划线输入，`useAutoGrowTextarea.ts` 随内容增高，并让 `.day__tasks` 跟随光标滚动。
- 编辑已有卡片时用 `anchor: 'card'`：聚焦不触发原生滚动，增高后最多滚到卡片顶部贴住列表顶部，保证整卡可见。
- 中文输入法保护在 `useImeInput.ts`：选字中不提交，选字结束后 500ms 内的回车也拦截。
- 任务文字由 `src/shared/taskCategory.ts` 派生模块：发布 / 脚本 / 大纲 / 视频依次优先；未命中时从粉 / 沙两色随机，模块色固定留给四类任务。
- 已完成任务在渲染层收进当天底部的 `DonePack` 堆叠卡组，默认折叠；展开后仍显示完整任务文字。
- 周视图彩色卡片右下角是常驻柔光环形菜单：复制 / 剪切 / 移除 / 取消操作，四项在触发点上下左右四向展开。菜单通过 Portal 渲染到 body，避免被日历格子的 overflow 裁掉。
- 复制 / 剪切进入待放置状态，点任意日期加号落位；复制走 `addTask`，剪切走 `arrangeTask`，不新增直接写数据的路径。
- 周视图卡片拖拽在 `taskDrag.ts`：拖动时用固定定位的克隆卡，落点按缓存几何计算，源卡片抽走和松手归位用位移动画接住。

### 打包

- `electron-builder.yml`：`appId: com.local.desktop-calendar-todo`，NSIS oneClick。
- 图标由 `scripts/generate-icons.mjs` 生成 `build/icon.png` 与 `resources/tray.png`，不手工修改。
- Windows 安装包与免安装目录由 `scripts/package-win.mjs` 产出，默认使用 npmmirror 镜像。
- macOS dmg 通过 `.github/workflows/build-mac.yml` 在 `macos-15` 上构建。

## 已知限制

- 没有自动化测试；验证依赖 `npm run typecheck`、`npm run build` 和手工验收。
- 当前机器的项目目录有特殊权限策略：不能在 `release/` 直接运行安装包或 `release/win-unpacked` 里的 exe，验证安装要用 `npm run install:local` 或复制到桌面 / 下载目录。
- Electron 固定 `44.11.6`；45.x 在该机器上无法启动。
- 本机开发通过 `.local/electron-dist-path.txt` 指向外部 Electron 运行时，该文件不提交。
- 本机 `python3` 是 WindowsApps 占位符，执行代码会以退出码 49 结束；文档工具统一用 `python`。

## 相关入口

- 逐条需求：[需求清单](requirements.md)
- 修改与验证：[开发规范](standards/development.md)
- 方向与候选：[路线图](../dev/roadmap.md)
