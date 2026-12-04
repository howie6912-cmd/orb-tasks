import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type {
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent
} from 'react'
import {
  addDays,
  formatMonthTitle,
  formatWeekTitle,
  fromDateKey,
  getMonthGrid,
  getWeekGrid,
  toDateKey,
  todayKey
} from '../../../shared/date'
import { detectTaskCategory } from '../../../shared/taskCategory'
import type { Task } from '../../../shared/types'
import { CalendarViewSwitch } from './CalendarViewSwitch'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  GripIcon,
  MinusIcon,
  PlusIcon,
  ResizeIcon
} from './icons'
import { PanelResizeOverlay } from './PanelResizeOverlay'
import { TaskActionWheel } from './TaskActionWheel'
import { animatePanelOpening } from './openingAnimation'
import { findWeekTask, startTaskDrag } from './taskDrag'
import { useImeInput } from './useImeInput'
import { useAutoGrowTextarea } from './useAutoGrowTextarea'

const WEEKDAYS = [
  { label: '一', weekend: false },
  { label: '二', weekend: false },
  { label: '三', weekend: false },
  { label: '四', weekend: false },
  { label: '五', weekend: false },
  { label: '六', weekend: true },
  { label: '日', weekend: true }
]

const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

// 四个模块色固定留给分类任务；未分类只从粉 / 沙里取，避免撞色。
const EXTRA_TONES = ['pink', 'sand']
const noop = (): void => {}

function toneFor(task: Task): string {
  const category = detectTaskCategory(task.text)
  if (category) return category
  let hash = 0
  for (let index = 0; index < task.id.length; index += 1) {
    hash = (hash * 31 + task.id.charCodeAt(index)) | 0
  }
  return EXTRA_TONES[Math.abs(hash) % EXTRA_TONES.length]
}

interface TaskCardActions {
  startDrag: (event: ReactPointerEvent<HTMLDivElement>, task: Task) => void
  moveByDay: (task: Task, delta: number) => Promise<void>
}

type ClipMode = 'copy' | 'cut'

interface TaskClip {
  mode: ClipMode
  task: Task
}

interface TaskWheelActions {
  openId: string | null
  toggle: (task: Task) => void
  close: () => void
  copy: (task: Task) => void
  cut: (task: Task) => void
  cancel: () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.isContentEditable
  )
}

export function PanelApp(): JSX.Element {
  const panelRef = useRef<HTMLDivElement>(null)
  const [isMonth, setIsMonth] = useState(false)
  const [anchor, setAnchor] = useState(() => new Date())
  const [today, setToday] = useState(todayKey)
  const [tasks, setTasks] = useState<Task[]>([])
  const [composingDate, setComposingDate] = useState<string | null>(null)
  const [moveStatus, setMoveStatus] = useState({ text: '', error: false })
  const [resizing, setResizing] = useState(false)
  const [clip, setClip] = useState<TaskClip | null>(null)
  const [wheelTaskId, setWheelTaskId] = useState<string | null>(null)
  const cancelDrag = useRef<(() => void) | null>(null)
  const requestId = useRef(0)
  const pasting = useRef(false)

  const isWeek = !isMonth
  const year = anchor.getFullYear()
  const month = anchor.getMonth()
  const cells = useMemo(
    () => (isWeek ? getWeekGrid(anchor) : getMonthGrid(year, month)),
    [isWeek, anchor, year, month]
  )
  const firstCell = cells[0]
  const lastCell = cells[cells.length - 1]
  const start = firstCell.key
  const end = lastCell.key
  const periodTitle = isWeek
    ? formatWeekTitle(firstCell.date, lastCell.date)
    : formatMonthTitle(year, month)
  const previousLabel = isWeek ? '上一周' : '上个月'
  const nextLabel = isWeek ? '下一周' : '下个月'

  useLayoutEffect(() => {
    if (panelRef.current) return animatePanelOpening(panelRef.current)
  }, [])

  useEffect(() => {
    const id = ++requestId.current
    setComposingDate(null)
    window.api
      .listTasks(start, end)
      .then((list) => {
        if (id === requestId.current) setTasks(list)
      })
      .catch((error) => {
        console.error('[panel] 加载任务失败:', error)
      })
  }, [start, end])

  useEffect(() => () => cancelDrag.current?.(), [start, end])

  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayKey()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(
    () =>
      window.api.onPanelOpening(() => {
        setResizing(false)
        setClip(null)
        setWheelTaskId(null)
      }),
    []
  )

  useEffect(() => {
    setWheelTaskId(null)
  }, [start, end, isMonth])

  useEffect(() => {
    if (!wheelTaskId) return
    const task = tasks.find((item) => item.id === wheelTaskId)
    if (!task || task.done) setWheelTaskId(null)
  }, [tasks, wheelTaskId])

  const shiftPeriod = useCallback(
    (delta: number) => {
      setAnchor((prev) =>
        isWeek
          ? addDays(prev, delta * 7)
          : new Date(prev.getFullYear(), prev.getMonth() + delta, 1)
      )
    },
    [isWeek]
  )

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        if (isEditableTarget(event.target)) return
        if (wheelTaskId) setWheelTaskId(null)
        else if (clip) setClip(null)
        else if (resizing) setResizing(false)
        else window.api.closePanel()
        return
      }
      if (isEditableTarget(event.target)) return
      // 环形菜单打开时方向键归菜单，不要同时翻周 / 翻月。
      if (wheelTaskId) return
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        shiftPeriod(-1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        shiftPeriod(1)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [shiftPeriod, resizing, clip, wheelTaskId])

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const task of tasks) {
      const list = map.get(task.date)
      if (list) list.push(task)
      else map.set(task.date, [task])
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
    }
    return map
  }, [tasks])

  const goToday = (): void => {
    const now = new Date()
    setAnchor(now)
    setToday(toDateKey(now))
  }

  const addTask = useCallback(async (date: string, text: string) => {
    try {
      const task = await window.api.addTask(date, text)
      if (task) setTasks((prev) => [...prev, task])
    } catch (error) {
      console.error('[panel] 添加任务失败:', error)
    }
  }, [])

  const toggleTask = useCallback(async (task: Task) => {
    try {
      const updated = await window.api.updateTask(task.id, { done: !task.done })
      if (updated) {
        setTasks((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        )
        setClip((prev) =>
          prev?.mode === 'cut' && prev.task.id === updated.id ? null : prev
        )
      }
    } catch (error) {
      console.error('[panel] 更新任务失败:', error)
    }
  }, [])

  const saveTaskText = useCallback(async (task: Task, text: string) => {
    const next = text.trim()
    if (!next || next === task.text) return
    try {
      const updated = await window.api.updateTask(task.id, { text: next })
      if (updated) {
        setTasks((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        )
      }
    } catch (error) {
      console.error('[panel] 修改任务失败:', error)
    }
  }, [])

  const deleteTask = useCallback(async (task: Task) => {
    setWheelTaskId((prev) => (prev === task.id ? null : prev))
    setClip((prev) =>
      prev?.mode === 'cut' && prev.task.id === task.id ? null : prev
    )
    setTasks((prev) => prev.filter((item) => item.id !== task.id))
    try {
      await window.api.deleteTask(task.id)
    } catch (error) {
      console.error('[panel] 删除任务失败:', error)
    }
  }, [])

  const moveTask = async (
    task: Task,
    date: string,
    index?: number
  ): Promise<boolean> => {
    try {
      const updated = await window.api.arrangeTask(task.id, date, index)
      if (updated) {
        // Commit the new card position before the floating card animates to it.
        flushSync(() => {
          setTasks((prev) => {
            const affected = new Set([task.date, ...updated.map((item) => item.date)])
            return [...prev.filter((item) => !affected.has(item.date)), ...updated]
          })
        })
        setMoveStatus({
          text: date === task.date ? '任务顺序已更新' : `任务已移至 ${date}`,
          error: false
        })
        return true
      }
    } catch (error) {
      console.error('[panel] 移动任务失败:', error)
    }
    setMoveStatus({ text: '任务移动失败，请重试', error: true })
    return false
  }

  const closeWheel = useCallback(() => setWheelTaskId(null), [])

  const toggleWheel = useCallback((task: Task) => {
    setWheelTaskId((prev) => (prev === task.id ? null : task.id))
  }, [])

  const copyTask = useCallback((task: Task) => {
    setWheelTaskId(null)
    setClip({ mode: 'copy', task })
    setMoveStatus({ text: '已复制，点击日期加号放置', error: false })
  }, [])

  const cutTask = useCallback((task: Task) => {
    setWheelTaskId(null)
    setClip({ mode: 'cut', task })
    setMoveStatus({ text: '已剪切，点击日期加号放置', error: false })
  }, [])

  const cancelOperation = useCallback(() => {
    if (clip) setMoveStatus({ text: '已取消操作', error: false })
    setClip(null)
  }, [clip])

  const pasteClip = useCallback(
    async (date: string) => {
      if (!clip || pasting.current) return
      pasting.current = true
      setComposingDate(null)
      try {
        if (clip.mode === 'copy') {
          const added = await window.api.addTask(date, clip.task.text)
          if (!added) throw new Error('addTask returned null')
          setTasks((prev) => [...prev, added])
          setMoveStatus({ text: `已复制到 ${date}`, error: false })
        } else if (date === clip.task.date) {
          setClip(null)
          setMoveStatus({ text: '已取消剪切', error: false })
          return
        } else {
          const updated = await window.api.arrangeTask(clip.task.id, date)
          if (!updated) throw new Error('arrangeTask returned null')
          flushSync(() => {
            setTasks((prev) => {
              const affected = new Set([
                clip.task.date,
                ...updated.map((item) => item.date)
              ])
              return [...prev.filter((item) => !affected.has(item.date)), ...updated]
            })
          })
          setMoveStatus({ text: `任务已移至 ${date}`, error: false })
        }
        setClip(null)
      } catch (error) {
        console.error('[panel] 放置任务失败:', error)
        setMoveStatus({ text: '放置失败，请重试', error: true })
      } finally {
        pasting.current = false
      }
    },
    [clip]
  )

  const wheelActions: TaskWheelActions = {
    openId: wheelTaskId,
    toggle: toggleWheel,
    close: closeWheel,
    copy: copyTask,
    cut: cutTask,
    cancel: cancelOperation
  }

  const cardActions: TaskCardActions = {
    startDrag(event, task) {
      if (!event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return
      const grip = event.target.closest('.task__grip')
      if (!grip && (event.pointerType === 'touch' || event.target.closest('input, button'))) return
      setClip((prev) =>
        prev?.mode === 'cut' && prev.task.id === task.id ? null : prev
      )
      cancelDrag.current?.()
      cancelDrag.current = startTaskDrag(event.nativeEvent, event.currentTarget, task, moveTask)
    },
    async moveByDay(task, delta) {
      const date = toDateKey(addDays(fromDateKey(task.date), delta))
      if (date >= start && date <= end && await moveTask(task, date)) {
        findWeekTask(task.id)?.querySelector<HTMLButtonElement>('.task__grip')?.focus()
      }
    }
  }

  return (
    <div className={isWeek ? 'panel panel--week' : 'panel'} ref={panelRef}>
      <header className="panel__header">
        <div className="panel__heading">
          <h1 className="panel__title">{periodTitle}</h1>
          {clip && (
            <button
              type="button"
              className="clip-chip"
              title={clip.task.text}
              aria-label={`已${clip.mode === 'copy' ? '复制' : '剪切'}「${clip.task.text}」，点击取消`}
              onClick={() => setClip(null)}
            >
              <span className="clip-chip__mode">
                {clip.mode === 'copy' ? '复制' : '剪切'}
              </span>
              <span className="clip-chip__hint">点 + 放置</span>
              <CloseIcon size={10} />
            </button>
          )}
        </div>
        <div className="panel__actions">
          <CalendarViewSwitch isMonth={isMonth} onChange={setIsMonth} />
          <button
            type="button"
            className="icon-button"
            title={`${previousLabel}（←）`}
            aria-label={previousLabel}
            onClick={() => shiftPeriod(-1)}
          >
            <ChevronLeftIcon />
          </button>
          <button
            type="button"
            className="today-button"
            title="回到今天"
            onClick={goToday}
          >
            今天
          </button>
          <button
            type="button"
            className="icon-button"
            title={`${nextLabel}（→）`}
            aria-label={nextLabel}
            onClick={() => shiftPeriod(1)}
          >
            <ChevronRightIcon />
          </button>
          <button
            type="button"
            className="icon-button panel__resize"
            aria-pressed={resizing}
            title={resizing ? '完成调整（Esc）' : '调整面板大小'}
            aria-label={resizing ? '完成调整' : '调整面板大小'}
            onClick={() => setResizing((value) => !value)}
          >
            <ResizeIcon />
          </button>
          <button
            type="button"
            className="icon-button panel__close"
            title="收起日历（Esc）"
            aria-label="收起日历"
            onClick={() => window.api.closePanel()}
          >
            <CloseIcon />
          </button>
        </div>
      </header>

      <div className="weekdays" aria-hidden="true">
        {WEEKDAYS.map((day) => (
          <span
            key={day.label}
            className={`weekday${day.weekend ? ' is-weekend' : ''}`}
          >
            {day.label}
          </span>
        ))}
      </div>

      <div className={`calendar${isWeek ? ' calendar--week' : ''}`}>
        {cells.map((cell) => (
          <DayCell
            key={cell.key}
            date={cell.date}
            dateKey={cell.key}
            inMonth={isWeek || cell.date.getMonth() === month}
            isToday={cell.key === today}
            tasks={tasksByDate.get(cell.key) ?? []}
            composing={composingDate === cell.key}
            onStartCompose={() =>
              setComposingDate((prev) => (prev === cell.key ? null : cell.key))
            }
            onCloseCompose={() =>
              setComposingDate((prev) => (prev === cell.key ? null : prev))
            }
            onAdd={addTask}
            onToggle={toggleTask}
            onDelete={deleteTask}
            onSaveText={saveTaskText}
            pasteReady={Boolean(clip)}
            onPaste={() => void pasteClip(cell.key)}
            cutTaskId={clip?.mode === 'cut' ? clip.task.id : null}
            cardActions={isWeek ? cardActions : undefined}
            wheelActions={isWeek ? wheelActions : undefined}
          />
        ))}
      </div>
      <div role="status" className={moveStatus.error ? 'panel__notice' : 'sr-only'}>
        {moveStatus.text}
      </div>
      {resizing ? <PanelResizeOverlay onExit={() => setResizing(false)} /> : null}
    </div>
  )
}

interface DayCellProps {
  date: Date
  dateKey: string
  inMonth: boolean
  isToday: boolean
  tasks: Task[]
  composing: boolean
  onStartCompose: () => void
  onCloseCompose: () => void
  onAdd: (date: string, text: string) => Promise<void>
  onToggle: (task: Task) => Promise<void>
  onDelete: (task: Task) => Promise<void>
  onSaveText: (task: Task, text: string) => Promise<void>
  pasteReady: boolean
  onPaste: () => void
  cutTaskId: string | null
  cardActions?: TaskCardActions
  wheelActions?: TaskWheelActions
}

function DayCell({
  date,
  dateKey,
  inMonth,
  isToday,
  tasks,
  composing,
  onStartCompose,
  onCloseCompose,
  onAdd,
  onToggle,
  onDelete,
  onSaveText,
  pasteReady,
  onPaste,
  cutTaskId,
  cardActions,
  wheelActions
}: DayCellProps): JSX.Element {
  const label = `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${
    DAY_NAMES[date.getDay()]
  }`
  const classes = [
    'day',
    inMonth ? '' : 'is-outside',
    isToday ? 'is-today' : ''
  ]
    .filter(Boolean)
    .join(' ')
  const activeTasks = tasks.filter((task) => !task.done)
  const doneTasks = tasks.filter((task) => task.done)

  return (
    <div
      className={classes}
      data-date={dateKey}
      role="group"
      aria-label={label}
      aria-current={isToday ? 'date' : undefined}
    >
      <div className="day__head">
        <span className="day__number">{date.getDate()}</span>
        <button
          type="button"
          className={`press-button day__add${composing && !pasteReady ? ' is-active' : ''}${
            pasteReady ? ' is-paste-target' : ''
          }`}
          title={pasteReady ? '放置到此日' : composing ? '收起输入框' : '添加任务'}
          aria-label={pasteReady ? `将任务放置到 ${label}` : `在 ${label} 添加任务`}
          onClick={pasteReady ? onPaste : onStartCompose}
        >
          <PlusIcon />
        </button>
      </div>

      <div className="day__tasks">
        {activeTasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            card={Boolean(cardActions)}
            onToggle={onToggle}
            onDelete={onDelete}
            onSaveText={onSaveText}
            cutPending={cutTaskId === task.id}
            cardActions={cardActions}
            wheelActions={wheelActions}
          />
        ))}
        {composing && (
          <Composer date={dateKey} onAdd={onAdd} onClose={onCloseCompose} />
        )}
        {doneTasks.length > 0 && (
          <DonePack
            tasks={doneTasks}
            card={Boolean(cardActions)}
            onToggle={onToggle}
            onDelete={onDelete}
            onSaveText={onSaveText}
          />
        )}
      </div>
    </div>
  )
}

interface TaskRowProps {
  task: Task
  card?: boolean
  onToggle: (task: Task) => Promise<void>
  onDelete: (task: Task) => Promise<void>
  onSaveText: (task: Task, text: string) => Promise<void>
  cutPending?: boolean
  cardActions?: TaskCardActions
  wheelActions?: TaskWheelActions
}

function TaskRow({
  task,
  card = false,
  onToggle,
  onDelete,
  onSaveText,
  cutPending = false,
  cardActions,
  wheelActions
}: TaskRowProps): JSX.Element {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(task.text)
  const editingRef = useRef(false)
  const ime = useImeInput()
  const editRef = useAutoGrowTextarea(draft, { anchor: 'card', active: editing })
  const tone = card ? toneFor(task) : undefined
  const wheelOpen = wheelActions?.openId === task.id

  useEffect(() => {
    if (!editing) setDraft(task.text)
  }, [task.text, editing])

  useLayoutEffect(() => {
    if (!editing) return
    const element = editRef.current
    if (!element) return
    element.focus({ preventScroll: true })
    const end = element.value.length
    element.setSelectionRange(end, end)
  }, [editing, editRef])

  const beginEdit = (): void => {
    editingRef.current = true
    setDraft(task.text)
    setEditing(true)
  }

  const cancelEdit = (): void => {
    editingRef.current = false
    setEditing(false)
    setDraft(task.text)
  }

  const commitEdit = async (): Promise<void> => {
    if (!editingRef.current) return
    editingRef.current = false
    setEditing(false)
    const next = draft.trim()
    if (!next || next === task.text) {
      setDraft(task.text)
      return
    }
    await onSaveText(task, next)
  }

  const handleEditKeyDown = (
    event: ReactKeyboardEvent<HTMLTextAreaElement>
  ): void => {
    if (event.key === 'Enter') {
      const imeState = ime.shouldIgnoreEnter(event)
      if (imeState === 'composing') return
      event.preventDefault()
      if (imeState === 'recent') return
      void commitEdit()
    } else if (event.key === 'Escape') {
      if (ime.composing.current) return
      event.preventDefault()
      event.stopPropagation()
      cancelEdit()
    }
  }

  return (
    <div
      className={`task${card ? ' task--card' : ''}${task.done ? ' is-done' : ''}${
        cutPending ? ' is-cut-pending' : ''
      }${wheelOpen ? ' is-wheel-open' : ''}`}
      data-task-id={task.id}
      data-tone={tone}
      data-draggable={cardActions ? 'true' : undefined}
      onPointerDown={cardActions && !editing ? (event) => cardActions.startDrag(event, task) : undefined}
    >
      <button
        type="button"
        className="task__check"
        role="checkbox"
        aria-checked={task.done}
        aria-label={
          task.done ? `将「${task.text}」标记为未完成` : `完成「${task.text}」`
        }
        onClick={() => void onToggle(task)}
      >
        {task.done && <CheckIcon />}
      </button>

      {editing ? (
        <textarea
          ref={editRef}
          className="task__edit"
          value={draft}
          rows={1}
          maxLength={500}
          onChange={(event) => setDraft(event.target.value)}
          onCompositionStart={ime.compositionHandlers.onCompositionStart}
          onCompositionEnd={ime.compositionHandlers.onCompositionEnd}
          onKeyDown={handleEditKeyDown}
          onBlur={() => {
            if (!ime.composing.current) void commitEdit()
          }}
        />
      ) : (
        <span
          className="task__text"
          title="双击编辑"
          onDoubleClick={beginEdit}
        >
          {task.text}
        </span>
      )}

      {cardActions && (
        <button
          type="button"
          className="task__grip"
          title="拖动改期"
          aria-label={`移动「${task.text}」`}
          aria-description="也可用左右方向键移至本周另一日"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            event.stopPropagation()
            void cardActions.moveByDay(task, event.key === 'ArrowLeft' ? -1 : 1)
          }}
        >
          <GripIcon />
        </button>
      )}

      {cardActions ? (
        <TaskActionWheel
          task={task}
          open={wheelOpen}
          hidden={editing}
          onToggle={() => wheelActions?.toggle(task)}
          onClose={wheelActions?.close ?? noop}
          onCopy={() => wheelActions?.copy(task)}
          onCut={() => wheelActions?.cut(task)}
          onRemove={() => void onDelete(task)}
          onCancel={wheelActions?.cancel ?? noop}
        />
      ) : (
        <button
          type="button"
          className="press-button task__delete"
          title="删除任务"
          aria-label={`删除「${task.text}」`}
          onClick={() => void onDelete(task)}
        >
          <MinusIcon />
        </button>
      )}
    </div>
  )
}

interface DonePackProps {
  tasks: Task[]
  card: boolean
  onToggle: (task: Task) => Promise<void>
  onDelete: (task: Task) => Promise<void>
  onSaveText: (task: Task, text: string) => Promise<void>
}

/** 已完成任务收成一摞卡片，点击展开为完整列表 */
function DonePack({
  tasks,
  card,
  onToggle,
  onDelete,
  onSaveText
}: DonePackProps): JSX.Element {
  const [open, setOpen] = useState(false)
  const previousCount = useRef(tasks.length)

  useEffect(() => {
    if (tasks.length > previousCount.current) setOpen(false)
    previousCount.current = tasks.length
  }, [tasks.length])

  const fan = tasks.slice(-3)

  return (
    <section className={`done-pack${open ? ' is-open' : ''}`}>
      <button
        type="button"
        className="done-pack__toggle"
        aria-expanded={open}
        aria-label={`${tasks.length} 条已完成任务，${open ? '收起' : '展开'}`}
        onClick={() => setOpen((value) => !value)}
      >
        <span
          className="done-pack__fan"
          data-count={fan.length}
          aria-hidden="true"
        >
          {fan.map((task) => (
            <span
              key={task.id}
              className="done-pack__chip"
              data-tone={toneFor(task)}
            >
              <CheckIcon size={8} />
            </span>
          ))}
        </span>
        <span className="done-pack__count">{tasks.length}</span>
        <span className="done-pack__label">已完成</span>
        <span className="done-pack__chevron" aria-hidden="true">
          <ChevronDownIcon size={11} />
        </span>
      </button>
      {open && (
        <div className="done-pack__list">
          {tasks.map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              card={card}
              onToggle={onToggle}
              onDelete={onDelete}
              onSaveText={onSaveText}
            />
          ))}
        </div>
      )}
    </section>
  )
}

interface ComposerProps {
  date: string
  onAdd: (date: string, text: string) => Promise<void>
  onClose: () => void
}

function Composer({ date, onAdd, onClose }: ComposerProps): JSX.Element {
  const [value, setValue] = useState('')
  const [saving, setSaving] = useState(false)
  const closedRef = useRef(false)
  const ime = useImeInput()
  const inputRef = useAutoGrowTextarea(value)

  useEffect(() => {
    inputRef.current?.focus()
  }, [inputRef])

  const close = (): void => {
    if (closedRef.current) return
    closedRef.current = true
    onClose()
  }

  const save = async (keepOpen: boolean): Promise<void> => {
    const text = value.trim()
    if (!text) {
      if (!keepOpen) close()
      return
    }
    if (saving) return
    setSaving(true)
    await onAdd(date, text)
    setSaving(false)
    setValue('')
    if (keepOpen) {
      inputRef.current?.focus()
    } else {
      close()
    }
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter') {
      const imeState = ime.shouldIgnoreEnter(event)
      if (imeState === 'composing') return
      event.preventDefault()
      if (imeState === 'recent') return
      void save(true)
    } else if (event.key === 'Escape') {
      if (ime.composing.current) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  return (
    <textarea
      ref={inputRef}
      className="composer"
      value={value}
      rows={1}
      maxLength={500}
      aria-label={`为 ${date} 添加任务`}
      onChange={(event) => setValue(event.target.value)}
      onCompositionStart={ime.compositionHandlers.onCompositionStart}
      onCompositionEnd={ime.compositionHandlers.onCompositionEnd}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        if (!ime.composing.current) void save(false)
      }}
    />
  )
}
