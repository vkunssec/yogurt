/**
 * Folders nest: a folder's parentId names the folder it sits in, none for the top level. The list comes in sidebar
 * order and the tree keeps that order among siblings. A parent that isn't in the list (a backup merged without it,
 * a deleted one) counts as none, and so does a loop, so a broken row still shows, at the top level.
 */
export type TreeFolder = { id: string; parentId?: string }
export type FolderRow<F extends TreeFolder> = { folder: F; depth: number; hasChildren: boolean }

/** each folder's parent as the tree sees it (none at the top level), worked out once for the whole list */
function parents<F extends TreeFolder>(folders: readonly F[]): Map<string, string | undefined> {
  const byId = new Map(folders.map(f => [f.id, f]))
  const out = new Map<string, string | undefined>()
  for (const f of folders) {
    let parent = f.parentId && byId.has(f.parentId) ? f.parentId : undefined
    const seen = new Set([f.id])
    for (let at = parent; at; at = byId.get(at)?.parentId) {
      if (seen.has(at)) { parent = undefined; break }
      if (!byId.has(at)) break
      seen.add(at)
    }
    out.set(f.id, parent)
  }
  return out
}
/** children by parent id ('' for the top level), each list in list order */
function childrenOf<F extends TreeFolder>(folders: readonly F[]): Map<string, F[]> {
  const parent = parents(folders)
  const out = new Map<string, F[]>()
  for (const f of folders) {
    const key = parent.get(f.id) ?? ''
    const list = out.get(key)
    if (list) list.push(f); else out.set(key, [f])
  }
  return out
}

/** the parent as the tree sees it: undefined at the top level */
export function treeParent<F extends TreeFolder>(folders: readonly F[], id: string): string | undefined {
  return parents(folders).get(id)
}

/** the folders directly inside parentId (undefined: the top level), in list order */
export function folderChildren<F extends TreeFolder>(folders: readonly F[], parentId?: string): F[] {
  return childrenOf(folders).get(parentId ?? '') ?? []
}

/** every folder below id, at any depth, parents before their children */
export function folderDescendants<F extends TreeFolder>(folders: readonly F[], id: string): F[] {
  const kids = childrenOf(folders)
  const out: F[] = []
  const walk = (at: string) => { for (const c of kids.get(at) ?? []) { out.push(c); walk(c.id) } }
  walk(id)
  return out
}

/** id and every folder below it: what "this folder" means to Ask and search */
export function folderSubtreeIds(folders: readonly TreeFolder[], id: string): string[] {
  return [id, ...folderDescendants(folders, id).map(f => f.id)]
}

/** from the top-level folder down to id itself; empty when id isn't in the list */
export function folderPath<F extends TreeFolder>(folders: readonly F[], id: string): F[] {
  const byId = new Map(folders.map(f => [f.id, f]))
  const parent = parents(folders)
  const out: F[] = []
  for (let at: string | undefined = id; at && byId.has(at); at = parent.get(at)) out.unshift(byId.get(at)!)
  return out
}

/** "Acme / Project 1": a name that tells apart two folders with the same name under different parents */
export function folderPathName<F extends TreeFolder & { name: string }>(folders: readonly F[], id: string, separator = ' / '): string {
  return folderPath(folders, id).map(f => f.name).join(separator)
}

/** whether id can go inside parentId (undefined: the top level): never into itself or a folder below it */
export function canMoveFolder(folders: readonly TreeFolder[], id: string, parentId?: string): boolean {
  if (!folders.some(f => f.id === id)) return false
  if (parentId === undefined) return true
  if (!folders.some(f => f.id === parentId)) return false
  return !folderSubtreeIds(folders, id).includes(parentId)
}

/**
 * The tree as rows to draw, depth first in list order. isOpen(id) false leaves that folder's children out (a closed
 * parent in the sidebar); left out, every folder shows.
 */
export function folderRows<F extends TreeFolder>(folders: readonly F[], isOpen: (id: string) => boolean = () => true): FolderRow<F>[] {
  const kids = childrenOf(folders)
  const out: FolderRow<F>[] = []
  const walk = (parentId: string, depth: number) => {
    for (const folder of kids.get(parentId) ?? []) {
      const hasChildren = kids.has(folder.id)
      out.push({ folder, depth, hasChildren })
      if (hasChildren && isOpen(folder.id)) walk(folder.id, depth + 1)
    }
  }
  walk('', 0)
  return out
}
