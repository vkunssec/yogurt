import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { DEFAULT_FOLDER_APPEARANCE, type FolderAppearance } from '../../../shared/folderAppearance'
import { FolderChoices, FolderGlyph } from './FolderAppearance'
import type { Folder } from '../../../shared/types'
import { t } from '../../../shared/i18n'
import { Modal, ModalClose } from './Modal'
import { Check, PanelLeft } from './Icons'
import { folderRows, folderSubtreeIds, treeParent } from '../../../shared/folderTree'

/**
 * Naming a folder: a new one (then onDone gets it, so a note can go straight in), or renaming one. Return saves,
 * Escape or Cancel keeps things as they were. parentId makes the new one a subfolder of that folder.
 */
export function FolderName({ folder, parentId, onDone }: { folder?: Folder; parentId?: string; onDone: (made?: Folder) => void }) {
  const [appearance, setAppearance] = useState<FolderAppearance>(folder ?? DEFAULT_FOLDER_APPEARANCE)
  const [name, setName] = useState(folder?.name ?? '')
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = async () => {
    if (!name.trim() || busy) return
    setBusy(true); setFailed(false)
    try {
      if (folder) { await window.yogurt.folders.rename(folder.id, name); onDone() }
      else {
        const made = await window.yogurt.folders.create(name, appearance, parentId)
        if (!made) throw new Error('Folder not created')
        onDone(made)
      }
    } catch { setFailed(true); setBusy(false) }
  }
  return (
    <Modal testId="folder-name" title={folder ? t('Rename folder') : parentId ? t('New subfolder') : t('New folder')}
      description={folder ? undefined : t('A meeting can be in more than one folder.')}
      onCancel={() => onDone()} busy={busy}>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <div className="people-add-field mx-5 mb-4 flex h-9 items-center gap-2 rounded-md border border-line bg-card px-2.5">
          <FolderGlyph appearance={appearance} size={15} />
          <input data-dialog-focus data-testid="folder-name-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={200}
            placeholder={t('Folder name')} aria-label={t('Folder name')}
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted" />
        </div>
        {!folder && <FolderChoices value={appearance} onChange={setAppearance} disabled={busy} />}
        {failed && <p className="modal-error" role="alert">{folder ? t("Couldn't rename this folder.") : t("Couldn't create this folder.")}</p>}
        <div className="modal-actions">
          <button data-testid="folder-name-save" type="submit" disabled={busy || !name.trim()} className="modal-button primary">{folder ? t('Rename') : t('Create folder')}</button>
          <ModalClose data-testid="folder-name-cancel" type="button" data-dialog-cancel disabled={busy} className="workspace-button">{t('Cancel')}</ModalClose>
        </div>
      </form>
    </Modal>
  )
}

/** Deleting a folder, Cancel first: the folder and its subfolders go, their meetings stay in Meetings */
export function DeleteFolder({ folder, subfolders = 0, onDone }: { folder: Folder; subfolders?: number; onDone: (deleted: boolean) => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const yes = async () => {
    setBusy(true); setFailed(false)
    try { await window.yogurt.folders.delete(folder.id); onDone(true) } catch { setFailed(true); setBusy(false) }
  }
  return (
    <Modal testId="folder-delete-confirm" role="alertdialog" title={t('Delete “{name}”?', { name: folder.name })}
      description={subfolders ? t('Its {count} subfolders are deleted too. Every meeting stays in Meetings.', { count: subfolders }) : t('Only the folder is deleted. Its meetings stay in Meetings.')} onCancel={() => onDone(false)} busy={busy}>
      {failed && <p className="modal-error" role="alert">{t("Couldn't delete this folder.")}</p>}
      <div className="modal-actions">
        <button data-testid="folder-delete-yes" onClick={() => void yes()} disabled={busy} className="modal-button danger">{t('Delete folder')}</button>
        <ModalClose data-testid="folder-delete-cancel" data-dialog-cancel disabled={busy} className="workspace-button">{t('Cancel')}</ModalClose>
      </div>
    </Modal>
  )
}

export function FolderAppearanceDialog({ folder, onDone }: { folder: Folder; onDone: () => void }) {
  const [appearance, setAppearance] = useState<FolderAppearance>({ icon: folder.icon, color: folder.color })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const save = async () => {
    if (busy) return
    setBusy(true); setFailed(false)
    try {
      if (!await window.yogurt.folders.appearance(folder.id, appearance)) throw new Error('Folder not saved')
      onDone()
    } catch { setFailed(true); setBusy(false) }
  }
  return <Modal testId="folder-appearance" title={t('Change icon')} onCancel={onDone} busy={busy}>
    <div className="folder-appearance-preview"><span className="folder-preview-tile" data-folder-color={appearance.color}><FolderGlyph appearance={appearance} size={23} /></span><strong>{folder.name}</strong></div>
    <FolderChoices value={appearance} onChange={setAppearance} disabled={busy} />
    {failed && <p className="modal-error" role="alert">{t("Couldn't change this folder's icon.")}</p>}
    <div className="modal-actions">
      <button data-testid="folder-appearance-save" onClick={() => void save()} disabled={busy} className="modal-button primary">{t('Save')}</button>
      <ModalClose data-dialog-cancel disabled={busy} className="workspace-button">{t('Cancel')}</ModalClose>
    </div>
  </Modal>
}

/** Moving a folder to the top level or into another folder, last there; never into itself or a folder below it */
export function MoveFolderDialog({ folder, folders, onDone }: { folder: Folder; folders: Folder[]; onDone: (parentId?: string | null) => void }) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const here = treeParent(folders, folder.id) ?? null
  const below = new Set(folderSubtreeIds(folders, folder.id))
  const targets = [{ id: null, name: t('Top level'), depth: 0, appearance: undefined },
    ...folderRows(folders).filter(r => !below.has(r.folder.id)).map(r => ({ id: r.folder.id, name: r.folder.name, depth: r.depth, appearance: r.folder }))]
  const first = targets.findIndex(x => x.id !== here)
  const pick = async (parentId: string | null) => {
    if (busy) return
    setBusy(true); setFailed(false)
    try {
      if (!await window.yogurt.folders.move(folder.id, parentId, null)) throw new Error('Folder not moved')
      onDone(parentId)
    } catch { setFailed(true); setBusy(false) }
  }
  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    items[Math.max(0, Math.min(at + (e.key === 'ArrowDown' ? 1 : -1), items.length - 1))]?.focus()
  }
  return <Modal testId="folder-move-dialog" title={t('Move “{name}” to…', { name: folder.name })} onCancel={() => onDone()} busy={busy}>
    <div role="group" aria-label={t('Folders')} className="folder-meeting-choices folder-move-targets" onKeyDown={arrows}>
      {targets.map((target, i) => <button key={target.id ?? ''} type="button" data-testid="folder-move-target" data-folder={target.id ?? ''} data-dialog-focus={i === first || undefined}
        className="folder-meeting-choice folder-move-target" disabled={busy || target.id === here} aria-current={target.id === here ? 'location' : undefined}
        style={{ '--folder-depth': Math.min(target.depth, 3) } as CSSProperties} onClick={() => void pick(target.id)}>
        {target.appearance ? <FolderGlyph appearance={target.appearance} /> : <PanelLeft size={16} aria-hidden="true" className="text-muted" />}
        <span className="min-w-0 flex-1 truncate" title={target.name}>{target.name}</span>
        {target.id === here && <Check size={15} aria-hidden="true" className="text-muted" />}
      </button>)}
    </div>
    {failed && <p className="modal-error" role="alert">{t("Couldn't move this folder.")}</p>}
    <div className="modal-actions">
      <ModalClose data-dialog-cancel disabled={busy} className="workspace-button">{t('Cancel')}</ModalClose>
    </div>
  </Modal>
}
