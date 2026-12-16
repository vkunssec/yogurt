import { describe, expect, it } from 'vitest'
import { dropZone, folderDrop, folderKeyMove, movedFolders } from '../src/renderer/src/folderDrop'

// Acme > (P1 > Deep), P2 ; Beta ; Gamma
const folders = [
  { id: 'acme' }, { id: 'p1', parentId: 'acme' }, { id: 'deep', parentId: 'p1' }, { id: 'p2', parentId: 'acme' },
  { id: 'beta' }, { id: 'gamma' },
]

describe('dropZone', () => {
  it.each([[100, 'before'], [106.9, 'before'], [107, 'inside'], [114, 'inside'], [121, 'inside'], [121.1, 'after'], [128, 'after']] as const)('reads y %s on a 28px row at 100 as %s', (y, zone) => {
    expect(dropZone(y, 100, 28)).toBe(zone)
  })
  it('keeps the edges outside the row on their side', () => {
    expect(dropZone(90, 100, 28)).toBe('before')
    expect(dropZone(140, 100, 28)).toBe('after')
  })
})

describe('folderDrop', () => {
  it('puts a folder last inside the row it is dropped in the middle of', () => {
    expect(folderDrop(folders, 'gamma', 'acme', 'inside', true)).toEqual({ parentId: 'acme', beforeId: null })
    expect(folderDrop(folders, 'gamma', 'deep', 'inside', true)).toEqual({ parentId: 'deep', beforeId: null })
    expect(folderDrop(folders, 'p2', 'beta', 'inside', false)).toEqual({ parentId: 'beta', beforeId: null })
  })
  it('puts a folder just before a row, among that row’s siblings', () => {
    expect(folderDrop(folders, 'gamma', 'beta', 'before', false)).toEqual({ parentId: null, beforeId: 'beta' })
    expect(folderDrop(folders, 'gamma', 'p2', 'before', false)).toEqual({ parentId: 'acme', beforeId: 'p2' })
    expect(folderDrop(folders, 'p2', 'acme', 'before', true)).toEqual({ parentId: null, beforeId: 'acme' })
  })
  it('puts a folder just after a row, or last when that row is the last sibling', () => {
    expect(folderDrop(folders, 'gamma', 'acme', 'after', false)).toEqual({ parentId: null, beforeId: 'beta' })
    expect(folderDrop(folders, 'beta', 'gamma', 'after', false)).toEqual({ parentId: null, beforeId: null })
    expect(folderDrop(folders, 'gamma', 'p2', 'after', false)).toEqual({ parentId: 'acme', beforeId: null })
    expect(folderDrop(folders, 'gamma', 'deep', 'after', false)).toEqual({ parentId: 'p1', beforeId: null })
  })
  it('skips the dragged folder when it is the next sibling', () => {
    expect(folderDrop(folders, 'beta', 'acme', 'after', false)).toEqual({ parentId: null, beforeId: 'gamma' })
    expect(folderDrop(folders, 'p2', 'p1', 'after', false)).toEqual({ parentId: 'acme', beforeId: null })
  })
  it('makes after an open parent its first child, where the line shows', () => {
    expect(folderDrop(folders, 'gamma', 'acme', 'after', true)).toEqual({ parentId: 'acme', beforeId: 'p1' })
    expect(folderDrop(folders, 'gamma', 'p1', 'after', true)).toEqual({ parentId: 'p1', beforeId: 'deep' })
    expect(folderDrop(folders, 'p1', 'acme', 'after', true)).toEqual({ parentId: 'acme', beforeId: 'p2' })
  })
  it('treats after an open folder without subfolders as after it', () => {
    expect(folderDrop(folders, 'gamma', 'beta', 'after', true)).toEqual({ parentId: null, beforeId: null })
  })
  it.each(['before', 'inside', 'after'] as const)('refuses %s its own row', zone => {
    expect(folderDrop(folders, 'acme', 'acme', zone, true)).toBeNull()
  })
  it.each(['before', 'inside', 'after'] as const)('refuses %s a folder below the dragged one', zone => {
    expect(folderDrop(folders, 'acme', 'p1', zone, false)).toBeNull()
    expect(folderDrop(folders, 'acme', 'deep', zone, false)).toBeNull()
    expect(folderDrop(folders, 'p1', 'deep', zone, false)).toBeNull()
  })
  it('refuses after an open parent when the dragged folder is that parent’s ancestor', () => {
    expect(folderDrop(folders, 'acme', 'p1', 'after', true)).toBeNull()
  })
  it('refuses a row that is gone or a dragged folder that is gone', () => {
    expect(folderDrop(folders, 'gamma', 'gone', 'inside', true)).toBeNull()
    expect(folderDrop(folders, 'gone', 'beta', 'inside', true)).toBeNull()
  })
})

describe('folderKeyMove', () => {
  it('swaps with the sibling above or below, staying in the parent', () => {
    expect(folderKeyMove(folders, 'p2', 'up')).toEqual({ parentId: 'acme', beforeId: 'p1' })
    expect(folderKeyMove(folders, 'p1', 'down')).toEqual({ parentId: 'acme', beforeId: null })
    expect(folderKeyMove(folders, 'acme', 'down')).toEqual({ parentId: null, beforeId: 'gamma' })
    expect(folderKeyMove(folders, 'beta', 'down')).toEqual({ parentId: null, beforeId: null })
  })
  it('stops at the first and last sibling', () => {
    expect(folderKeyMove(folders, 'p1', 'up')).toBeNull()
    expect(folderKeyMove(folders, 'p2', 'down')).toBeNull()
    expect(folderKeyMove(folders, 'deep', 'up')).toBeNull()
    expect(folderKeyMove(folders, 'deep', 'down')).toBeNull()
  })
  it('goes last into the sibling above', () => {
    expect(folderKeyMove(folders, 'p2', 'in')).toEqual({ parentId: 'p1', beforeId: null })
    expect(folderKeyMove(folders, 'beta', 'in')).toEqual({ parentId: 'acme', beforeId: null })
    expect(folderKeyMove(folders, 'acme', 'in')).toBeNull()
  })
  it('goes out to just after its parent', () => {
    expect(folderKeyMove(folders, 'deep', 'out')).toEqual({ parentId: 'acme', beforeId: 'p2' })
    expect(folderKeyMove(folders, 'p2', 'out')).toEqual({ parentId: null, beforeId: 'beta' })
    expect(folderKeyMove(folders, 'gamma', 'out')).toBeNull()
  })
  it('knows no folder that is gone', () => {
    expect(folderKeyMove(folders, 'gone', 'up')).toBeNull()
  })
})

describe('movedFolders', () => {
  const ids = (list: { id: string; parentId?: string }[]) => list.map(f => `${f.id}${f.parentId ? `<${f.parentId}` : ''}`)
  it('puts the folder before beforeId in the one order, under its new parent', () => {
    expect(ids(movedFolders(folders, 'gamma', { parentId: 'acme', beforeId: 'p1' }))).toEqual(['acme', 'gamma<acme', 'p1<acme', 'deep<p1', 'p2<acme', 'beta'])
  })
  it('puts it last when beforeId is null or not a sibling there, and drops parentId at the top level', () => {
    expect(ids(movedFolders(folders, 'p1', { parentId: null, beforeId: null }))).toEqual(['acme', 'deep<p1', 'p2<acme', 'beta', 'gamma', 'p1'])
    expect(ids(movedFolders(folders, 'beta', { parentId: 'acme', beforeId: 'gamma' }))).toEqual(['acme', 'p1<acme', 'deep<p1', 'p2<acme', 'gamma', 'beta<acme'])
  })
  it('agrees with folderDrop and folderKeyMove', () => {
    const drop = folderDrop(folders, 'gamma', 'acme', 'after', true)!
    expect(ids(movedFolders(folders, 'gamma', drop)).slice(0, 3)).toEqual(['acme', 'gamma<acme', 'p1<acme'])
    const out = folderKeyMove(folders, 'deep', 'out')!
    expect(ids(movedFolders(folders, 'deep', out))).toEqual(['acme', 'p1<acme', 'deep<acme', 'p2<acme', 'beta', 'gamma'])
  })
  it('leaves the list alone for a folder that is gone', () => {
    expect(movedFolders(folders, 'gone', { parentId: null, beforeId: null })).toEqual(folders)
  })
})
