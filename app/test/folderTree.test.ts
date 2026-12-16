import { describe, expect, it } from 'vitest'
import { canMoveFolder, folderChildren, folderDescendants, folderPath, folderPathName, folderRows, folderSubtreeIds, treeParent } from '../src/shared/folderTree'

const f = (id: string, parentId?: string) => ({ id, name: id.toUpperCase(), ...(parentId ? { parentId } : {}) })
// acme > (p1 > deep), s2 ; beta > p1b ; solo
const tree = [f('acme'), f('p1', 'acme'), f('beta'), f('s2', 'acme'), f('deep', 'p1'), f('p1b', 'beta'), f('solo')]

describe('folder tree', () => {
  it('keeps list order among siblings', () => {
    expect(folderChildren(tree).map(x => x.id)).toEqual(['acme', 'beta', 'solo'])
    expect(folderChildren(tree, 'acme').map(x => x.id)).toEqual(['p1', 's2'])
  })

  it('finds every folder below, parents first', () => {
    expect(folderDescendants(tree, 'acme').map(x => x.id)).toEqual(['p1', 'deep', 's2'])
    expect(folderSubtreeIds(tree, 'p1')).toEqual(['p1', 'deep'])
    expect(folderSubtreeIds(tree, 'solo')).toEqual(['solo'])
  })

  it('names a folder by its path', () => {
    expect(folderPath(tree, 'deep').map(x => x.id)).toEqual(['acme', 'p1', 'deep'])
    expect(folderPathName(tree, 'deep')).toBe('ACME / P1 / DEEP')
    expect(folderPath(tree, 'missing')).toEqual([])
  })

  it('never moves a folder into itself or below itself', () => {
    expect(canMoveFolder(tree, 'acme', 'deep')).toBe(false)
    expect(canMoveFolder(tree, 'acme', 'acme')).toBe(false)
    expect(canMoveFolder(tree, 'p1', 'beta')).toBe(true)
    expect(canMoveFolder(tree, 'p1')).toBe(true)
    expect(canMoveFolder(tree, 'p1', 'missing')).toBe(false)
    expect(canMoveFolder(tree, 'missing')).toBe(false)
  })

  it('draws rows depth first and leaves out a closed parent’s children', () => {
    expect(folderRows(tree).map(r => `${r.depth}:${r.folder.id}${r.hasChildren ? '+' : ''}`))
      .toEqual(['0:acme+', '1:p1+', '2:deep', '1:s2', '0:beta+', '1:p1b', '0:solo'])
    expect(folderRows(tree, id => id !== 'acme').map(r => r.folder.id)).toEqual(['acme', 'beta', 'p1b', 'solo'])
  })

  it('shows a folder whose parent is gone, or in a loop, at the top level', () => {
    const broken = [f('orphan', 'gone'), f('a', 'b'), f('b', 'a')]
    expect(treeParent(broken, 'orphan')).toBeUndefined()
    expect(treeParent(broken, 'a')).toBeUndefined()
    expect(folderRows(broken).map(r => r.folder.id)).toEqual(['orphan', 'a', 'b'])
  })
})
