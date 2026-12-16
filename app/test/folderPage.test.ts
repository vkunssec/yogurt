import { expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Folder } from '../src/shared/types'
import { FolderPathNav, Subfolders } from '../src/renderer/src/screens/Folder'
import { FolderPicker } from '../src/renderer/src/components/FolderPicker'
import { FolderPill } from '../src/renderer/src/components/FolderAppearance'
import { WorkspaceFolders } from '../src/renderer/src/folders'

const state = vi.hoisted(() => ({ all: [] as Folder[] }))
vi.mock('../src/renderer/src/folders', async importOriginal => ({
  ...await importOriginal<typeof import('../src/renderer/src/folders')>(),
  useFolderRead: () => ({ folders: [] }), useFolders: (id?: string) => id ? [] : state.all, setMeetingsInFolder: vi.fn(),
}))
vi.mock('../src/renderer/src/components/TrashToast', () => ({ toasts: { add: vi.fn(), close: vi.fn() } }))

const f = (id: string, name: string, parentId?: string, count = 0): Folder => ({ id, name, parentId, icon: 'folder', color: 'default', count, createdAt: 1 })
const acme = f('acme', 'Acme'), p1 = f('p1', 'Project 1', 'acme', 3), other = f('other', 'Other'), p1b = f('p1b', 'Project 1', 'other', 1), deep = f('deep', 'Deep', 'p1')
const tree = [acme, other, p1, p1b, deep]

it('lists the picker as an indented tree, each child under its parent, with the path as the title of a subfolder', () => {
  state.all = tree
  const html = renderToStaticMarkup(createElement(FolderPicker, { meetingId: 'm', testId: 'picker', onNew() {} }))
  const options = [...html.matchAll(/<button[^>]*data-testid="folder-option"[^>]*>/g)].map(m => m[0])
  const names = [...html.matchAll(/class="min-w-0 flex-1 truncate">([^<]*)</g)].map(m => m[1])
  expect(names).toEqual(['Acme', 'Project 1', 'Deep', 'Other', 'Project 1'])
  expect(options.map(o => o.match(/data-depth="(\d)"/)![1])).toEqual(['0', '1', '2', '0', '1'])
  expect(options[2]).toContain('title="Acme / Project 1 / Deep"')
  expect(options[2]).toContain('padding-inline-start:44px')
  expect(options[0]).not.toContain('title=')
})

it('shows ancestors as links and the current folder only to assistive technology', () => {
  const html = renderToStaticMarkup(createElement(FolderPathNav, { trail: [acme, p1, deep] }))
  expect(html).toContain('aria-label="Folder path"')
  expect([...html.matchAll(/data-testid="folder-path-link"[^>]*>([^<]*)</g)].map(m => m[1])).toEqual(['Acme', 'Project 1'])
  expect(html).toContain('aria-current="page"')
  expect(html).not.toMatch(/<button[^>]*>Deep/)
})

it('shows no path for a top-level folder', () => {
  expect(renderToStaticMarkup(createElement(FolderPathNav, { trail: [acme] }))).toBe('')
})

it('lists the subfolders with their meeting counts and a way to add one', () => {
  const html = renderToStaticMarkup(createElement(Subfolders, { folders: [p1, deep], onNew() {} }))
  expect(html).toContain('data-testid="folder-subfolders"')
  expect(html.match(/data-testid="folder-subfolder"/g)).toHaveLength(2)
  expect(html).toContain('>3 meetings<')
  expect(html).toContain('>0 meetings<')
  expect(html).toContain('data-testid="folder-new-subfolder"')
})

it('tells two folders with the same name apart by the path in the pill title', () => {
  const pill = (id: string) => renderToStaticMarkup(createElement(WorkspaceFolders, { value: tree }, createElement(FolderPill, { folder: { ...p1, id } })))
  expect(pill('p1')).toContain('title="Acme / Project 1"')
  expect(pill('p1b')).toContain('title="Other / Project 1"')
  expect(renderToStaticMarkup(createElement(FolderPill, { folder: acme }))).toContain('title="Acme"')
})
