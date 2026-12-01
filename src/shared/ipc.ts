export const IPC = {
  tasksList: 'tasks:list',
  tasksAdd: 'tasks:add',
  tasksUpdate: 'tasks:update',
  tasksDelete: 'tasks:delete',
  summary: 'app:summary',
  dataChanged: 'app:data-changed',
  ballAppearance: 'ball:appearance',
  ballAppearanceChanged: 'ball:appearance-changed',
  ballPressStart: 'ball:press-start',
  ballPressEnd: 'ball:press-end',
  ballDragStart: 'ball:drag-start',
  ballDragMove: 'ball:drag-move',
  ballDragEnd: 'ball:drag-end',
  ballHover: 'ball:hover',
  panelOpening: 'panel:opening',
  panelPrepared: 'panel:prepared',
  panelClose: 'panel:close'
} as const
