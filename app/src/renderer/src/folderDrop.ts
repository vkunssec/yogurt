import { canMoveFolder, folderChildren, treeParent, type TreeFolder } from '../../shared/folderTree'

/** what a dragged folder row carries: its id, under a type only Yogurt's own rows use */
export const FOLDER_DRAG = 'application/x-yogurt-folder'

export type DropZone = 'before' | 'inside' | 'after'
/** the arguments of folders.move after the id: null parentId is the top level, null beforeId is last */
export type FolderMove = { parentId: string | null; beforeId: string | null }
export type KeyMove = 'up' | 'down' | 'in' | 'out'

/** where on a row the pointer is: the top quarter drops before it, the bottom quarter after, the middle half inside */
export function dropZone(y: number, top: number, height: number): DropZone {
  const at = (y - top) / height
  return at < .25 ? 'before' : at > .75 ? 'after' : 'inside'
}

/**
 * Where dragged lands when dropped on a zone of target's row. After an open parent it lands as that parent's first
 * child, where the line shows, between the parent and its first child row. null: onto its own row, or into itself or
 * a folder below it.
 */
export function folderDrop(folders: readonly TreeFolder[], dragged: string, target: string, zone: DropZone, open: boolean): FolderMove | null {
  if (dragged === target || !folders.some(f => f.id === target)) return null
  const firstChild = zone === 'after' && open && folderChildren(folders, target).length > 0
  const parentId = zone === 'inside' || firstChild ? target : treeParent(folders, target)
  if (!canMoveFolder(folders, dragged, parentId)) return null
  if (zone === 'inside') return { parentId: target, beforeId: null }
  const siblings = folderChildren(folders, parentId).map(f => f.id).filter(id => id !== dragged)
  const beforeId = firstChild ? siblings[0] : zone === 'before' ? target : siblings[siblings.indexOf(target) + 1]
  return { parentId: parentId ?? null, beforeId: beforeId ?? null }
}

/**
 * Alt+arrows on a row: up and down swap with a sibling, in goes last inside the sibling above, out goes just after
 * its parent. null: nowhere to go.
 */
export function folderKeyMove(folders: readonly TreeFolder[], id: string, key: KeyMove): FolderMove | null {
  const parent = treeParent(folders, id)
  const siblings = folderChildren(folders, parent).map(f => f.id)
  const at = siblings.indexOf(id)
  if (at < 0) return null
  if (key === 'up') return at > 0 ? { parentId: parent ?? null, beforeId: siblings[at - 1] } : null
  if (key === 'down') return at < siblings.length - 1 ? { parentId: parent ?? null, beforeId: siblings[at + 2] ?? null } : null
  if (key === 'in') return at > 0 ? { parentId: siblings[at - 1], beforeId: null } : null
  if (parent === undefined) return null
  const grand = treeParent(folders, parent)
  const around = folderChildren(folders, grand).map(f => f.id)
  return { parentId: grand ?? null, beforeId: around[around.indexOf(parent) + 1] ?? null }
}

/** the list as main has it after folders.move, to draw the move before main answers (same rules as Store.moveFolder) */
export function movedFolders<F extends TreeFolder>(folders: readonly F[], id: string, { parentId, beforeId }: FolderMove): F[] {
  const folder = folders.find(f => f.id === id)
  if (!folder) return [...folders]
  const { parentId: _, ...rest } = folder
  const moved = (parentId ? { ...rest, parentId } : rest) as F
  const order = folders.filter(f => f.id !== id)
  const at = beforeId && treeParent(folders, beforeId) === (parentId ?? undefined) ? order.findIndex(f => f.id === beforeId) : -1
  order.splice(at < 0 ? order.length : at, 0, moved)
  return order
}
