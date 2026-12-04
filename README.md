# 桌面待办日历

一个常驻桌面的轻量待办工具。点击可拖拽、可贴边收起的绒布猫咪，展开日历并直接在日期格子里记录和勾选任务。单机运行，数据存本地，可打包成 Windows 一键安装包。

文档入口：[当前知识](docs/INDEX.md) · [开发入口](dev/INDEX.md) · [Agent 约束](AGENTS.md)。

## 技术栈

- Electron 44（桌面外壳、悬浮窗、托盘、开机自启）
- React 19 + TypeScript + Vite（渲染层）
- electron-vite（主进程 / preload / 渲染层构建）
- electron-builder（NSIS 安装包）
- 本地 JSON 存储（Electron `userData` 目录，无数据库、无账号、无联网）

## 已实现

- 悬浮球：绒布猫咪在待命、工作中和休眠三种状态间切换。贴边休眠时斜着探出耳朵和半边脸，悬停唤醒。展开时显示今日未完成任务角标，悬停提示显示日期和待办数量。
- 日历面板：从悬浮球所在位置展开，默认显示本周，可用周 / 月开关切换。面板默认 1180 × 820，较小屏幕会自动适配，也可拖动和调整大小；顶栏的缩放按钮可打开八点选框，拖动边角或直接输入宽高。
- 任务：按日期新增（回车保存）、勾选完成、双击编辑、删除；周视图用彩色卡片显示任务，可拖到本周另一日改期，也可在当天内拖动卡片调整顺序；已勾选的完成项自动收进格子底部的堆叠卡片组，点击可展开查看。任务文字完整换行展示，格子内独立滚动。中文输入法选字期间的回车只用于选字，选字结束后 500ms 内的回车会被拦截，避免误保存。
- 窗口：点击悬浮球展开 / 收起面板，点击面板外部或按 `Esc` 自动收起；单实例运行，常驻系统托盘。
- 数据：任务和窗口位置保存在本地 JSON，刷新、重启不丢。
- 打包：NSIS 一键安装包，安装后生成桌面 / 开始菜单入口，托盘可设置开机自启。

## 快速开始

要求：Node.js 22+、npm。

```bash
npm install
npm run dev
```

首次 `npm install` 会下载 Electron 运行时并生成图标。如果 Electron 下载慢，项目 `.npmrc` 已配置 npmmirror 镜像。

常用命令：

```bash
npm run dev        # 开发模式（HMR）
npm run typecheck  # 类型检查
npm run build      # 类型检查 + 生产构建
npm run dist       # 构建 Windows 一键安装包（release/）
npm run dist:dir   # 只产出免安装目录（release/win-unpacked/）
npm run install:local # 从安全路径启动最近一次构建的安装包
npm run icons      # 重新生成 build/icon.png 与 resources/tray.png
```

## 操作说明

- 拖动猫咪到屏幕左右边缘，松手后自动吸附。鼠标移开后猫咪收进侧边，露出耳朵和半边脸，悬停在露出的猫脸上即可唤醒。
- 单击悬浮球展开日历；再次点击、点击面板外部或按 `Esc` 收起。
- 日期格子右上角的 `+` 添加任务，`Enter` 保存并继续输入，`Esc` 或点击别处结束。
- 双击任务文字编辑，`Enter` 保存；勾选左侧方框标记完成；任务右侧的 `×` 删除。
- 点击或拖动顶部「周／月」开关切换视图。左右箭头或键盘 `←` `→` 按当前视图翻周或翻月，「今天」返回当前日期。
- 在周视图中，把卡片拖到当天列内即可改期；拖到其他卡片之间可调整当天顺序，顺序会保存。在触屏上从卡片下方的拖动手柄起拖，也可聚焦手柄后用方向键移动。
- 面板顶部可拖动，四边可直接调整大小。点击顶栏的缩放图标进入选框调整模式：拖动八个控制点，或点击尺寸胶囊输入宽高，`Esc` 退出调整模式。

## 数据与安装

- 数据文件：`%APPDATA%\desktop-calendar-todo\data.json`
- 窗口加载或渲染异常的诊断记录位于 `%APPDATA%\desktop-calendar-todo\runtime.log`。
- 卸载程序默认不会删除这份数据，重装后仍可继续使用。
- 安装包产物：`release/desktop-calendar-todo-setup-<版本>.exe`
- `npm run dist` 成功后会自动复制一份到 `%USERPROFILE%\Downloads\桌面待办日历安装包\`，请从这个副本安装。
- **不要直接在项目的 `release/` 目录双击安装包**：本机工作区的权限策略会让 NSIS 安装器中途静默中止，进度窗口却仍停在“正在安装”，看起来像卡死。请用下载目录里的副本或 `npm run install:local`。
- 安装包未做代码签名，Windows 可能提示「未知发布者」，选择仍要运行即可。
- 开机自启：安装版运行后，在系统托盘图标的右键菜单中勾选。

## 目录结构

```
├─ src/
│  ├─ main/          # 主进程：窗口、托盘、IPC、本地存储
│  │  ├─ index.ts    # 应用生命周期、单实例
│  │  ├─ windows.ts  # 悬浮球 / 日历面板、吸附与半隐藏
│  │  ├─ tray.ts     # 托盘菜单、开机自启
│  │  ├─ ipc.ts      # IPC 参数校验与路由
│  │  └─ store.ts    # 本地 JSON 存储
│  ├─ preload/       # contextBridge 暴露 window.api
│  ├─ renderer/
│  │  ├─ ball.html   # 悬浮球页面
│  │  └─ panel.html  # 日历面板页面
│  └─ shared/        # 跨进程类型与日期工具
├─ scripts/          # 图标生成、开发启动、打包封装、ProjectWiki 工具
├─ docs/             # 当前知识：需求、概述、开发规范
├─ dev/              # 开发方向与待处理事项
├─ build/            # 安装包图标（生成）
├─ resources/        # 托盘图标（生成）
├─ out/              # 构建产物（生成）
└─ release/          # 安装包产物（生成）
```

## 本机环境说明（可忽略）

这台机器的项目目录存在特殊权限策略，`node_modules/electron/dist/electron.exe` 在该目录下无法启动（Electron 直接以退出码 3 结束，其他位置复制同一份运行时正常）。因此：

- Electron 固定使用 `44.11.6`（45.x 在当前环境同样无法启动）。
- `scripts/electron-run.mjs` 会读取 `.local/electron-dist-path.txt`（已加入 `.gitignore`），把 `ELECTRON_OVERRIDE_DIST_PATH` / `ELECTRON_EXEC_PATH` 指向外部 ASCII 路径的 Electron 运行时。
- 本机该文件指向 `D:\downloads\electron-runtime\dist`；换电脑或没有该文件时，会自动走标准的 `node_modules` 运行时，不影响其他环境。
- 同一限制也会影响 `release/win-unpacked/` 里直接运行 exe；安装到系统目录（安装包默认位置）后不受影响。
- 同一限制还会影响**从 `release/` 直接运行安装包**：NSIS 会中止并把错误页藏在进度窗口后面。安装前用 `npm run install:local`（会先复制到临时目录），或手动复制到桌面 / 下载目录。
- 升级 Electron 后如需继续使用外部运行时，重新复制一份对应版本的 `dist` 并更新 `.local/electron-dist-path.txt`。

## 后续可做

见 [开发路线图](dev/roadmap.md)。当前优先级最高的是补自动化 UI 回归，拖拽、休眠唤醒和输入法保护目前都靠手工验收。
