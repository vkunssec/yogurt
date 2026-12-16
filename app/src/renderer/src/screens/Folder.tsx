import { ActionTooltip } from '../components/ActionTooltip'
import { InlineError } from '../components/InlineError'
import { ChevronRight, Folder as FolderIcon, FolderPlus, Plus } from '../components/Icons'
import { LoadingContent } from '../components/LoadingContent'
import { LibraryEmpty, MeetingListLoading } from './Home'
import { Fragment, useContext, useRef, useState } from 'react'
import { FolderGlyph } from '../components/FolderAppearance'
import { FolderAppearanceDialog, FolderName } from '../components/FolderDialogs'
import { folderChildren, folderPath } from '../../../shared/folderTree'
import { WorkspaceFolders } from '../folders'
import type { Folder as FolderRow } from '../../../shared/types'
import { t } from '../../../shared/i18n'
import { useDay } from '../dates'
import { PastNotes, usePastNotes } from './Home'
import { AddMeetingsDialog } from '../components/AddMeetingsDialog'
import { keys, onMac } from '../keys'
import { toasts } from '../components/TrashToast'
import { StartRecording } from '../components/StartRecording'

const goToFolder = (id: string) => window.yogurt.nav.go(`/folder/${id}`)

/** The folders above this one, as links up the tree. The title below already names the folder, so it is only read aloud. */
export function FolderPathNav({ trail, go = goToFolder }: { trail: FolderRow[]; go?: (id: string) => void }) {
  if (trail.length < 2) return null
  return <nav data-testid="folder-path" className="folder-path" aria-label={t('Folder path')}><ol>
    {trail.map((f, i) => i < trail.length - 1
      ? <Fragment key={f.id}><li><button type="button" data-testid="folder-path-link" className="folder-path-link" title={f.name} onClick={() => go(f.id)}>{f.name}</button></li><li aria-hidden="true" className="folder-path-sep"><ChevronRight size={12} /></li></Fragment>
      : <li key={f.id} aria-current="page" className="sr-only">{f.name}</li>)}
  </ol></nav>
}

/** The folders inside this one, with how many notes each holds. */
export function Subfolders({ folders, onNew, go = goToFolder }: { folders: FolderRow[]; onNew: () => void; go?: (id: string) => void }) {
  return <section data-testid="folder-subfolders" className="folder-subfolders" aria-labelledby="folder-subfolders-title">
    <div className="folder-subfolders-head">
      <h2 id="folder-subfolders-title">{t('Subfolders')}</h2>
      <button type="button" data-testid="folder-new-subfolder" className="workspace-button" onClick={onNew}><Plus size={14} aria-hidden="true" />{t('New subfolder')}</button>
    </div>
    <ul>{folders.map(f => <li key={f.id}><button type="button" data-testid="folder-subfolder" className="folder-subfolder" onClick={() => go(f.id)}>
      <FolderGlyph appearance={f} size={16} /><span className="folder-subfolder-name" title={f.name}>{f.name}</span><small>{t('{count} meetings', { count: f.count })}</small>
    </button></li>)}</ul>
  </section>
}

/** A folder's page: its name (click to rename), its subfolders, and its own meetings, newest first, as on Meetings */
export function Folder({ folder, open, onUploaded }: { folder: FolderRow; open: (id: string) => void; onUploaded: (id: string) => void }) {
  const [appearance, setAppearance] = useState(false)
  const [picker, setPicker] = useState(false)
  const [chosen, setChosen] = useState(new Set<string>())
  const [creating, setCreating] = useState(false)
  const [naming, setNaming] = useState(false)
  const all = useContext(WorkspaceFolders)
  const trail = folderPath(all ?? [], folder.id)
  const subfolders = folderChildren(all ?? [], folder.id)
  const [emptyActions, setEmptyActions] = useState<HTMLDivElement | null>(null)
  const headerAdd = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const createPending = useRef(false)
  const add = (button: HTMLButtonElement) => { opener.current = button; setPicker(true) }
  const closePicker = (added: boolean, selection: Set<string>) => {
    setPicker(false)
    setChosen(added ? new Set<string>() : selection)
    const target = added ? headerAdd.current : opener.current
    requestAnimationFrame(() => (target?.isConnected ? target : headerAdd.current)?.focus({ preventScroll: true }))
  }
  const newNote = async () => {
    if (createPending.current) return
    createPending.current = true; setCreating(true)
    try { open(await window.yogurt.meetings.createFolderNote(folder.id)) }
    catch { toasts.add({ type: 'error', title: t("Yogurt couldn't start the notes. Try again in a moment.") }) }
    finally { createPending.current = false; setCreating(false) }
  }
  const past = usePastNotes(folder.id)
  const day = useDay()
  return <div data-testid="folder-page" className="native-folder">
    <StartRecording folderId={folder.id} onUploaded={onUploaded} emptyActions={emptyActions} />
    <div className="native-library" ref={past.setRoot} tabIndex={-1}>
      <FolderPathNav trail={trail} />
      <div className="library-page-heading flex-wrap">
        <div className="folder-heading"><ActionTooltip><button className="folder-heading-icon" data-testid="folder-heading-icon" aria-label={t('Change icon')} onClick={() => setAppearance(true)} data-folder-color={folder.color}><FolderGlyph appearance={folder} size={20} /></button></ActionTooltip><FolderTitle folder={folder} /></div>
        <div className="flex flex-wrap items-center gap-2">
          <button id="folder-new-note" disabled={creating} aria-keyshortcuts={onMac() ? 'Meta+N' : 'Control+N'} title={`${t('New note')} (${keys('⌘N')})`} className="workspace-button" onClick={() => void newNote()}>{t('New note')}</button>
          <button ref={headerAdd} aria-haspopup="dialog" className="workspace-button" onClick={e => add(e.currentTarget)}><Plus size={14} aria-hidden="true" />{t('Add meetings')}</button>
          {!subfolders.length && <ActionTooltip><button type="button" data-testid="folder-new-subfolder" className="workspace-button workspace-icon" aria-label={t('New subfolder')} onClick={() => setNaming(true)}><FolderPlus size={15} aria-hidden="true" /></button></ActionTooltip>}
        </div>
      </div>
      {!!subfolders.length && <Subfolders folders={subfolders} onNew={() => setNaming(true)} />}
      {naming && <FolderName parentId={folder.id} onDone={made => { setNaming(false); if (made) goToFolder(made.id) }} />}
      {picker && <AddMeetingsDialog folder={folder} initialChosen={chosen} onDone={closePicker} />}
      {appearance && <FolderAppearanceDialog folder={folder} onDone={() => setAppearance(false)} />}
      {past.failed && !!past.cards?.length && <InlineError testId="meetings-read-error" retry={past.retry} />}
      <LoadingContent pending={!past.cards && !past.failed} testId="meetings-loading" skeleton={<MeetingListLoading showFolders={false} />} className="library-load">{!past.cards?.length ? <LibraryEmpty testId="folder-empty" icon={<FolderIcon size={28} aria-hidden="true" />} title={t('No meetings here yet')} description={t('Notes and recordings started here are saved in this folder.')} retry={past.failed ? past.retry : undefined}>
        <div className="flex flex-wrap justify-center gap-2" ref={setEmptyActions}>
          <button aria-haspopup="dialog" className="workspace-button" onClick={e => add(e.currentTarget)}>{t('Add meetings')}</button>
          <button className="workspace-button" disabled={creating} onClick={() => void newNote()}>{t('New note')}</button>
        </div>
      </LibraryEmpty> : <PastNotes showFolders={false} cards={past.cards ?? []} day={day} more={past.more} sentinel={past.setSentinel} onOpen={open} />}</LoadingContent>
    </div>
  </div>
}

/** The folder's name as the page heading: click to rename; Return or clicking away saves, Escape keeps the old one */
function FolderTitle({ folder }: { folder: FolderRow }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(folder.name)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const cancelled = useRef(false)
  if (!editing) {
    return <h1 data-testid="folder-title"><button onClick={() => { setDraft(folder.name); setFailed(false); cancelled.current = false; setEditing(true) }} title={t('Rename')} className="note-title-btn -mx-1 max-w-full break-words rounded-lg px-1 text-start">{folder.name}</button></h1>
  }
  const done = async () => {
    if (saving.current) return
    if (cancelled.current || !draft.trim() || draft.trim() === folder.name) { setEditing(false); return }
    saving.current = true; setBusy(true); setFailed(false)
    try { await window.yogurt.folders.rename(folder.id, draft); setEditing(false) }
    catch { setFailed(true) }
    finally { saving.current = false; setBusy(false) }
  }
  return <div className="min-w-0"><h1><input data-testid="folder-title-input" aria-label={t('Folder name')} aria-invalid={failed || undefined} aria-describedby={failed ? 'folder-title-error' : undefined} autoFocus value={draft} maxLength={200} readOnly={busy}
    onFocus={(e) => e.currentTarget.select()} onChange={(e) => setDraft(e.target.value)} onBlur={() => void done()}
    onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); void done() } else if (e.key === 'Escape' && !busy) { cancelled.current = true; setEditing(false) } }}
    className="-mx-1 w-full rounded-lg bg-transparent px-1 outline-none ring-1 ring-line focus-visible:ring-accent" /></h1>
    {failed && <p id="folder-title-error" className="field-error" role="alert">{t("Couldn't rename this folder.")}</p>}
  </div>
}
