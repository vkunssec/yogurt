import { ActionTooltip } from './ActionTooltip'
import { Tooltip } from '@base-ui/react/tooltip'
import { ActionTooltipPopup } from './ActionTooltipPopup'
import { Loading } from './Loading'
import { LoadingContent } from './LoadingContent'
import { useEffect, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowUp, Ellipsis, Folder as FolderIcon, Palette, Pencil, FolderPlus, Trash2 } from './Icons'
import { motion } from 'motion/react'
import { useReducedMotion, usePopoverPresence } from '../motion'
import type { Folder } from '../../../shared/types'
import { t } from '../../../shared/i18n'
import { folderChildren, folderDescendants, folderPath, folderRows, folderSubtreeIds, treeParent } from '../../../shared/folderTree'
import { FolderGlyph } from './FolderAppearance'
import { MEETING_DRAG, addMeetingsToFolder } from '../folders'
import { FOLDER_DRAG, dropZone, folderDrop, folderKeyMove, movedFolders, type DropZone, type FolderMove, type KeyMove } from '../folderDrop'
import { draggedMeetings } from '../meetingSelection'
import { DeleteFolder, FolderName, FolderAppearanceDialog, MoveFolderDialog } from './FolderDialogs'
import { toasts } from './TrashToast'

const sectionOpenKey = 'sidebar.foldersOpen'
/** the parents someone closed; a new parent starts open */
const closedKey = 'sidebar.foldersClosed'
const hoverOpenMs = 600
const indentLevels = 3

/** where a drag would drop: a zone of one row, or the end of the top level (the heading, the space under the rows) */
type Over = { id: string; zone: DropZone } | 'end'
const overKey = (over?: Over) => over === 'end' ? over : over ? `${over.zone}:${over.id}` : ''

const caret = <svg className="workspace-folder-caret" width="10" height="10" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
  <path d="M7.6 5 3.2 7.8V2.2Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
</svg>

function readClosed(): Set<string> {
  try {
    const ids: unknown = JSON.parse(window.localStorage.getItem(closedKey) ?? '[]')
    return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [])
  } catch { return new Set() }
}

export function FoldersNav({ folders, route, go }: { folders?: Folder[]; route: string; go: (route: string) => void }) {
  const [expanded, setExpanded] = useState(() => {
    try { return window.localStorage.getItem(sectionOpenKey) !== 'false' } catch { return true }
  })
  const setSectionOpen = (open: boolean) => {
    setExpanded(open)
    try { window.localStorage.setItem(sectionOpenKey, String(open)) } catch { /* Still works for this visit. */ }
  }
  const [naming, setNaming] = useState<{ folder?: Folder; parentId?: string }>()
  const [appearance, setAppearance] = useState<Folder>()
  const [deleting, setDeleting] = useState<Folder>()
  const [relocating, setRelocating] = useState<Folder>()
  const [pending, setPending] = useState<Folder[]>()
  const [busy, setBusy] = useState(false)
  const [closed, setClosed] = useState(readClosed)
  const [drag, setDrag] = useState<string>()
  const [over, setOver] = useState<Over>()
  const group = useRef<HTMLDivElement>(null)
  const focusAfterChange = useRef<{ id: string; created: boolean } | null>(null)
  const list = pending ?? folders ?? []
  const isOpen = (id: string) => !closed.has(id)
  const rows = folderRows(list, isOpen)
  const openFolders = (ids: string[]) => setClosed(previous => {
    if (!ids.some(id => previous.has(id))) return previous
    const next = new Set([...previous].filter(id => !ids.includes(id)))
    try { window.localStorage.setItem(closedKey, JSON.stringify([...next])) } catch { /* Still works for this visit. */ }
    return next
  })
  const toggleFolder = (id: string) => {
    if (closed.has(id)) return openFolders([id])
    const next = new Set([...closed].filter(x => list.some(f => f.id === x))).add(id)
    setClosed(next)
    try { window.localStorage.setItem(closedKey, JSON.stringify([...next])) } catch { /* Still works for this visit. */ }
  }
  useEffect(() => { if (!busy) setPending(undefined) }, [folders])
  useEffect(() => {
    const change = focusAfterChange.current
    // The list refresh can arrive before or after the dialog closes.
    if (!change || !folders || folders.some(f => f.id === change.id) !== change.created) return
    focusAfterChange.current = null
    if (change.created && route !== `/folder/${change.id}`) return
    const selector = change.created ? '[aria-current="page"]' : ':scope > .workspace-nav'
    group.current?.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true })
  }, [folders, route, naming, deleting])
  // Going to a folder shows it: its closed ancestors open.
  useEffect(() => {
    if (folders && route.startsWith('/folder/')) openFolders(folderPath(folders, route.slice('/folder/'.length)).slice(0, -1).map(f => f.id))
  }, [folders, route])
  // Holding a drag over a closed parent opens it, so the drag can go on into its subfolders.
  const hovered = over && over !== 'end' ? over.id : undefined
  useEffect(() => {
    if (!hovered || !closed.has(hovered) || !folderChildren(list, hovered).length) return
    const timer = setTimeout(() => openFolders([hovered]), hoverOpenMs)
    return () => clearTimeout(timer)
  }, [hovered, closed])
  const move = async (id: string, to: FolderMove) => {
    if (busy) return
    setPending(movedFolders(list, id, to)); setBusy(true)
    if (to.parentId) openFolders([to.parentId])
    try {
      if (!await window.yogurt.folders.move(id, to.parentId, to.beforeId)) throw new Error('Folder list changed')
    } catch {
      setPending(undefined)
      toasts.add({ type: 'error', title: t("Yogurt couldn't make that change. Try again.") })
    } finally { setBusy(false) }
  }
  const keyMove = (id: string, key: KeyMove) => {
    const to = busy ? null : folderKeyMove(list, id, key)
    return to ? () => void move(id, to) : undefined
  }
  const target = (e: DragEvent): Over | undefined => {
    const row = (e.target as Element).closest<HTMLElement>('[data-folder]')
    const id = row?.dataset.folder
    if (e.dataTransfer.types.includes(MEETING_DRAG)) return id ? { id, zone: 'inside' } : undefined
    if (!drag || !e.dataTransfer.types.includes(FOLDER_DRAG)) return undefined
    if (!row || !id) return 'end'
    const box = row.getBoundingClientRect(), zone = dropZone(e.clientY, box.top, box.height)
    return folderDrop(list, drag, id, zone, isOpen(id)) ? { id, zone } : undefined
  }
  const dragOver = (e: DragEvent) => {
    const next = target(e)
    if (next) { e.preventDefault(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes(MEETING_DRAG) ? 'link' : 'move' }
    if (overKey(next) !== overKey(over)) setOver(next)
  }
  const drop = (e: DragEvent) => {
    const at = target(e)
    setOver(undefined)
    if (!at) return
    e.preventDefault()
    if (e.dataTransfer.types.includes(MEETING_DRAG)) {
      const ids = draggedMeetings(e.dataTransfer.getData(MEETING_DRAG))
      if (ids.length && at !== 'end') void addMeetingsToFolder(at.id, ids).catch(() => toasts.add({ type: 'error', title: t("Yogurt couldn't add this note to the folder. Try again.") }))
      return
    }
    const to = at === 'end' ? { parentId: null, beforeId: null } : folderDrop(list, drag!, at.id, at.zone, isOpen(at.id))
    if (to) void move(drag!, to)
  }
  const focusRow = (id: string) => group.current?.querySelector<HTMLElement>(`[data-folder="${CSS.escape(id)}"]>.workspace-nav`)?.focus()
  const foldersLabel = t('Folders')
  const newFolderLabel = t('New folder')
  const newFolder = () => setNaming({})
  return <>
    <nav className="workspace-folders" aria-label={foldersLabel} data-testid="sidebar-folders"
      onDragOver={dragOver} onDrop={drop} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined) }}>
      <div className="workspace-folder-header">
        <h2>
          <button type="button" className="workspace-folder-toggle" data-testid="workspace-folders-toggle"
            aria-label={foldersLabel} aria-expanded={expanded}
            aria-controls="workspace-folder-panel" onClick={() => setSectionOpen(!expanded)}>
            <span>{foldersLabel}</span>
            {caret}
          </button>
        </h2>
        {list.length > 0 && <Tooltip.Root>
          <Tooltip.Trigger type="button" data-testid="folder-create" className="ghost-btn workspace-icon workspace-folder-new"
            aria-label={newFolderLabel} onClick={newFolder}><FolderPlus size={16} aria-hidden="true" /></Tooltip.Trigger>
          <ActionTooltipPopup label={newFolderLabel} />
        </Tooltip.Root>}
      </div>
      <div id="workspace-folder-panel" className="workspace-folder-panel" data-open={expanded} inert={!expanded}>
        <LoadingContent pending={!folders} skeleton={<Loading layout="folders" testId="folders-loading" />}>
          {/* Measure row positions within the list so resizing either edge never scales or slides the rows. */}
          <motion.div ref={group} layoutRoot layout="position" className="workspace-folder-list" data-testid="folder-reorder-list"
            role={rows.length ? 'list' : undefined} data-tree={rows.some(r => r.hasChildren) || undefined} data-drop-end={over === 'end' || undefined}>
            {folders?.length === 0 ? <button type="button" data-testid="folder-create" className="workspace-nav text-muted" onClick={newFolder}>
              <FolderPlus size={16} aria-hidden="true" /><span>{newFolderLabel}</span>
            </button> : rows.map(({ folder: s, depth, hasChildren }) => {
              const parent = treeParent(list, s.id), siblings = folderChildren(list, parent)
              return <FolderItem key={s.id} folder={s} depth={depth} hasChildren={hasChildren} open={isOpen(s.id)}
                position={siblings.indexOf(s) + 1} siblings={siblings.length} current={route === `/folder/${s.id}`} go={go}
                onToggle={() => toggleFolder(s.id)} onParent={parent ? () => focusRow(parent) : undefined}
                moves={{ up: keyMove(s.id, 'up'), down: keyMove(s.id, 'down'), in: keyMove(s.id, 'in'), out: keyMove(s.id, 'out') }}
                draggable={!busy && list.length > 1} dragging={drag === s.id} drop={over && over !== 'end' && over.id === s.id ? over.zone : undefined}
                onDragStart={() => setDrag(s.id)} onDragEnd={() => { setDrag(undefined); setOver(undefined) }}
                onAppearance={() => setAppearance(s)} onRename={() => setNaming({ folder: s })} onDelete={() => setDeleting(s)}
                onSubfolder={() => setNaming({ parentId: s.id })} onMoveTo={() => setRelocating(s)} />
            })}
          </motion.div>
        </LoadingContent>
      </div>
    </nav>
    {appearance && <FolderAppearanceDialog folder={appearance} onDone={() => setAppearance(undefined)} />}
    {relocating && <MoveFolderDialog folder={relocating} folders={list} onDone={parentId => {
      setRelocating(undefined)
      if (parentId) openFolders([parentId])
    }} />}
    {naming && <FolderName folder={naming.folder} parentId={naming.parentId} onDone={made => {
      setNaming(undefined)
      if (made) {
        focusAfterChange.current = { id: made.id, created: true }
        if (!expanded) setSectionOpen(true)
        if (naming.parentId) openFolders([naming.parentId])
        go(`/folder/${made.id}`)
      }
    }} />}
    {deleting && <DeleteFolder folder={deleting} subfolders={folderDescendants(list, deleting.id).length} onDone={(gone) => {
      setDeleting(undefined)
      if (gone) {
        focusAfterChange.current = { id: deleting.id, created: false }
        if (folderSubtreeIds(list, deleting.id).some(id => route === `/folder/${id}`)) go('')
      }
    }} />}
  </>
}

function FolderItem({ folder, depth, hasChildren, open, position, siblings, current, go, onToggle, onParent, moves, draggable, dragging, drop, onDragStart, onDragEnd, onRename, onDelete, onAppearance, onSubfolder, onMoveTo }: {
  folder: Folder; depth: number; hasChildren: boolean; open: boolean; position: number; siblings: number; current: boolean; go: (route: string) => void
  onToggle: () => void; onParent?: () => void; moves: Partial<Record<KeyMove, () => void>>
  draggable: boolean; dragging: boolean; drop?: DropZone; onDragStart: () => void; onDragEnd: () => void
  onAppearance: () => void; onRename: () => void; onDelete: () => void; onSubfolder: () => void; onMoveTo: () => void
}) {
  const reduced = useReducedMotion()
  const [menu, setMenu] = useState<'pointer' | 'keyboard'>()
  const presence = usePopoverPresence(menu)
  const more = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!menu) return
    list.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    const away = (e: MouseEvent) => { if (!list.current?.contains(e.target as Node) && !more.current?.contains(e.target as Node)) setMenu(undefined) }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [menu])
  const key = (e: KeyboardEvent) => {
    const items = Array.from(list.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])
    const at = items.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMenu(undefined); more.current?.focus() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(at + 1) % items.length]?.focus() }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(at - 1 + items.length) % items.length]?.focus() }
    else if (e.key === 'Tab') setMenu(undefined)
  }
  const rowKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10') { e.preventDefault(); setMenu('keyboard'); return }
    const rtl = e.currentTarget.matches(':dir(rtl)')
    const step: KeyMove | undefined = e.key === 'ArrowUp' ? 'up' : e.key === 'ArrowDown' ? 'down'
      : e.key === (rtl ? 'ArrowLeft' : 'ArrowRight') ? 'in' : e.key === (rtl ? 'ArrowRight' : 'ArrowLeft') ? 'out' : undefined
    if (!step) return
    if (e.altKey) { e.preventDefault(); moves[step]?.(); return }
    if (e.metaKey || e.ctrlKey || e.shiftKey) return
    // Plain arrows across the row open and close it, like a tree; out of a closed one goes to its parent.
    if (step === 'in' && hasChildren && !open) { e.preventDefault(); onToggle() }
    else if (step === 'out' && hasChildren && open) { e.preventDefault(); onToggle() }
    else if (step === 'out' && onParent) { e.preventDefault(); onParent() }
  }
  const run = (fn: () => void) => { setMenu(undefined); more.current?.focus(); fn() }
  const lineDepth = drop === 'after' && hasChildren && open ? depth + 1 : depth
  return <motion.div layout="position" className="workspace-folder-item" data-testid="sidebar-folder" data-folder={folder.id} data-moving={dragging}
    role="listitem" aria-level={depth + 1} aria-posinset={position} aria-setsize={siblings}
    data-drop-line={drop === 'before' || drop === 'after' ? drop : undefined}
    style={{ '--folder-depth': Math.min(depth, indentLevels), '--drop-depth': Math.min(lineDepth, indentLevels) } as CSSProperties}
    transition={reduced ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 42 }}>
    {hasChildren && <button type="button" className="workspace-folder-disclosure" data-testid="sidebar-folder-toggle" aria-expanded={open}
      aria-label={t('Subfolders of “{name}”', { name: folder.name })} onClick={onToggle}>{caret}</button>}
    <button className="workspace-nav" data-sidebar="menu-button" aria-label={folder.name} title={folder.name} data-testid="sidebar-folder-open" data-drop={drop === 'inside'} aria-current={current ? 'page' : undefined}
      aria-expanded={hasChildren ? open : undefined}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight" draggable={draggable}
      onDragStart={e => { e.dataTransfer.setData(FOLDER_DRAG, folder.id); e.dataTransfer.effectAllowed = 'move'; setMenu(undefined); onDragStart() }}
      onDragEnd={onDragEnd}
      onClick={() => go(`/folder/${folder.id}`)}
      onContextMenu={e => { e.preventDefault(); setMenu('pointer') }}
      onKeyDown={rowKey}>
      <FolderGlyph appearance={folder} />
      <span>{folder.name}</span>
    </button>
    <ActionTooltip><button ref={more} data-testid="sidebar-folder-more" className="ghost-btn workspace-icon workspace-folder-more" aria-haspopup="menu" aria-expanded={!!menu}
      aria-label={t('More for “{name}”', { name: folder.name })} onClick={e => { if (menu) setMenu(undefined); else setMenu(e.detail ? 'pointer' : 'keyboard') }}>
      <Ellipsis size={16} aria-hidden="true" />
    </button></ActionTooltip>
    {presence.value && <div ref={list} data-testid="sidebar-folder-menu" role="menu" aria-label={folder.name} {...presence.props} data-anchor="start" onKeyDown={key}
      className="menu-entry workspace-folder-menu z-[70] rounded-xl border border-line bg-float p-1.5 shadow-[var(--shadow)]">
      <button role="menuitem" data-testid="sidebar-folder-new-subfolder" onClick={() => run(onSubfolder)} className="flex w-full items-center gap-2.5 text-start">
        <FolderPlus size={15} aria-hidden="true" className="text-muted" />{t('New subfolder')}
      </button>
      <button role="menuitem" data-testid="sidebar-folder-appearance" onClick={() => run(onAppearance)} className="flex w-full items-center gap-2.5 text-start">
        <Palette size={15} aria-hidden="true" className="text-muted" />{t('Change icon')}
      </button>
      <button role="menuitem" data-testid="sidebar-folder-rename" onClick={() => run(onRename)} className="flex w-full items-center gap-2.5 text-start">
        <Pencil size={15} aria-hidden="true" className="text-muted" />{t('Rename')}
      </button>
      <button role="menuitem" data-testid="sidebar-folder-move" onClick={() => run(onMoveTo)} className="flex w-full items-center gap-2.5 text-start">
        <FolderIcon size={15} aria-hidden="true" className="text-muted" />{t('Move to…')}
      </button>
      <button role="menuitem" data-testid="sidebar-folder-up" disabled={!moves.up} onClick={() => moves.up && run(moves.up)} className="flex w-full items-center gap-2.5 text-start">
        <ArrowUp size={15} aria-hidden="true" className="text-muted" />{t('Move up')}
      </button>
      <button role="menuitem" data-testid="sidebar-folder-down" disabled={!moves.down} onClick={() => moves.down && run(moves.down)} className="flex w-full items-center gap-2.5 text-start">
        <ArrowDown size={15} aria-hidden="true" className="text-muted" />{t('Move down')}
      </button>
      <button role="menuitem" data-testid="sidebar-folder-delete" onClick={() => run(onDelete)} className="flex w-full items-center gap-2.5 text-start text-danger">
        <Trash2 size={15} aria-hidden="true" />{t('Delete folder')}
      </button>
    </div>}
  </motion.div>
}
