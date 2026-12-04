# 开发入口

- 方向与先后：[路线图](roadmap.md)。
- 当前没有活跃计划或任务。
- 待处理项：拿不准是否要做的问题先写 `dev/inbox/<类型>/<主题>.md`，至少记录状态、来源、观察或需求、核实依据和处置去向；处理完写明去向并归档。
- 验证入口：`python scripts/wiki/wiki.py verify --root .`。结果写入对应计划，或直接引用到提交说明。
- 归档：整页失效后运行 `python scripts/wiki/wiki.py archive <路径> --root .` 预览，确认后加 `--apply` 执行。

当前知识见 [知识入口](../docs/INDEX.md)。需要接续某项工作时，先在本页登记任务来源和状态，再开始改代码。
