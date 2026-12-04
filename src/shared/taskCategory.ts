/** 任务模块：内容生产流程中的四个阶段 */
export type TaskCategory = 'outline' | 'script' | 'video' | 'publish'

/**
 * 按文字里出现的关键词归类。
 * 多个模块同时命中时按数组顺序取第一个：发布 > 脚本 > 大纲 > 视频。
 * 例如「发布视频」归发布，「视频脚本」归脚本。
 */
const CATEGORY_KEYWORDS: ReadonlyArray<{
  category: TaskCategory
  words: readonly string[]
}> = [
  { category: 'publish', words: ['发布', '上线', '推送', '投放'] },
  { category: 'script', words: ['脚本', '文案', '分镜', '口播'] },
  { category: 'outline', words: ['大纲', '提纲', '选题', '策划'] },
  { category: 'video', words: ['视频', '拍摄', '剪辑', '素材'] }
]

export function detectTaskCategory(text: string): TaskCategory | null {
  for (const { category, words } of CATEGORY_KEYWORDS) {
    if (words.some((word) => text.includes(word))) return category
  }
  return null
}
