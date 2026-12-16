import { folderPathName, type TreeFolder } from './folderTree'

type Named = TreeFolder & { name: string }
export type FolderLookup<F> = { found: F } | { none: true } | { several: string[] }

/**
 * What a person or an AI app typed for a folder: its id; else a path written with "/" ("Acme/Project 1", any case,
 * spaces around the slashes don't count); else a name. A name two folders share (Project 1 under Acme and under Beta)
 * is not guessed: the answer lists their paths so the caller can write one.
 */
export function lookupFolder<F extends Named>(folders: readonly F[], want: string): FolderLookup<F> {
  const byId = folders.find(f => f.id === want)
  if (byId) return { found: byId }
  const pick = (hits: F[]): FolderLookup<F> => hits.length === 1 ? { found: hits[0] } : hits.length ? { several: hits.map(f => folderPathName(folders, f.id)) } : { none: true }
  const key = (s: string) => s.split('/').map(p => p.trim().toLowerCase()).join('/')
  if (want.includes('/')) {
    const hits = folders.filter(f => key(folderPathName(folders, f.id, '/')) === key(want))
    if (hits.length) return pick(hits)
  }
  return pick(folders.filter(f => f.name.toLowerCase() === want.toLowerCase()))
}
