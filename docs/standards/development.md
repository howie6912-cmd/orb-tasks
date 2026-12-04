# 开发规范

范围：桌面待办日历的修改、验证、文档与协作约定。状态：当前有效。

## 修改与验证

修改前明确目标、适用约束、实现入口和验证方式。小范围修复可以复用已有任务或提交记录；新功能和行为变化更新 `docs/requirements.md` 的对应条目。边界明确、没有重要风险或契约变化时，不额外建设计和计划。

按改动范围选择验证命令。命令和运行目录只登记在 `docs/wiki.json` 的 `verify` 字段，任一命令退出码不为 0 就是失败。统一运行入口：

```bash
python scripts/wiki/wiki.py verify --root .
```

| 改动范围 | 通过条件 |
|---|---|
| 主进程、preload、shared、渲染层源码 | `verify` 中的 `typecheck` 与 `build` 通过 |
| 窗口行为、拖拽、动画、输入法 | 上述命令通过，并按对应需求条目手工验收 |
| 打包脚本、图标、CI | 上述命令通过；涉及产物时再运行 `npm run dist:dir` |
| 只改文档 | `verify` 中的 `check` 通过 |

本机注意：

- `python3` 是 WindowsApps 占位符（退出码 49），统一使用 `python`；Git 钩子会自动选择可用解释器。
- 不能直接在 `release/` 运行安装包或 `release/win-unpacked` 里的 exe；验证安装用 `npm run install:local`。
- Electron 固定 `44.11.6`，不要升级到 45.x。

## 脚本与打包

- `scripts/electron-run.mjs` 负责开发 / 预览启动；本机存在 `.local/electron-dist-path.txt` 时，把 Electron 指到外部运行时。
- `scripts/generate-icons.mjs` 生成 `build/icon.png`、`resources/tray.png` 和托盘模板图，不要手改产物。
- `scripts/package-win.mjs` 产出 NSIS 安装包，默认使用 npmmirror 镜像；`scripts/package-mac.mjs` 只能在 macOS 上生成 dmg。
- `.github/workflows/build-mac.yml` 在 `macos-15` 上构建 dmg，Windows 上不交叉打包。

已知失败要写明失败的测试或命令、复现方式和退出条件，不能以“改动前就是红的”为由一直不处理；暂不处理时登记到 `dev/inbox/`。

## 协作

- 只暂存本次工作相关的文件，不还原或清理其他人和其他 Agent 的未提交改动。
- 合并或变基时，两边都改过的文件做真正的三方合并，不默认整份采用一边。
- 本项目可能同时有多个 AI 会话在改，开始前先看 `git status` 和最近提交。

## 文档与工作记录

- 当前知识原位维护，普通修订历史交给 Git；整页不再承担当前职责时才归档。
- 新功能和行为变化在同一次改动中更新需求条目；已有设计或模块说明失实时一并更新。
- 计划、调研、报告和原始验证材料放 `dev/`；只有持续约束后续修改的结论才写回 `docs/`。
- 用户能感知的变化写进 README 的“已实现”或对应需求条目；不新建流水账。
- 验证记录写明快照、命令、结果和已知失败；命令清单只在 `docs/wiki.json` 维护。

## 写作

直接写对象、规则、依据和适用范围。区分事实、推测与待办。避免空泛评价、内部简称、翻译腔，以及未经执行的通过结论。

## 悬停与拖拽的调试入口

- 悬浮球渲染层可在开发模式按 `F12` 打开 DevTools；主进程的窗口恢复记录写到 `%APPDATA%\desktop-calendar-todo\runtime.log`。
- 拖拽逻辑集中在 `src/renderer/src/panel/taskDrag.ts`。排查落点抖动时先看 `listMetrics` 缓存是否绕过了 margin 过渡，再看松手提交是否被拆成两段布局变化。
