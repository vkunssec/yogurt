import { expectFolderCount } from './folderCount'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const main = join(import.meta.dirname, '../out/main/index.js')

async function launch() {
  const userData = mkdtempSync(join(tmpdir(), 'yogurt-e2e-'))
  const app = await electron.launch({ args: [main], env: { ...process.env, YOGURT_FAKE: '1', YOGURT_USER_DATA: userData } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page }
}
const fake = <T>(app: ElectronApplication, fn: string, arg?: unknown): Promise<T> =>
  app.evaluate((_e, [fn, arg]) => (globalThis as unknown as Record<string, Record<string, (a?: unknown) => unknown>>).__fake__[fn as string](arg), [fn, arg] as const) as Promise<T>
/** four finished meetings, newest first: Budget review, Weekly sync, Customer call with Acme, Design crit */
async function withMeetings(app: ElectronApplication, page: Page) {
  await fake(app, 'manyMeetings', { n: 4, clean: true })
  await page.reload()
  await expect(page.getByTestId('past-note')).toHaveCount(4)
}
/** a sidebar row by its exact name (the row's own button is named after the folder) */
const folder = (page: Page, name: string) => page.getByTestId('sidebar-folder').filter({ has: page.getByRole('button', { name, exact: true }) })
const row = (page: Page, name: string) => folder(page, name).getByTestId('sidebar-folder-open')
const labels = (page: Page) => page.getByTestId('sidebar-folder-open')
async function nameIt(page: Page, name: string) {
  await expect(page.getByTestId('folder-name-input')).toBeFocused()
  await page.keyboard.type(name)
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('folder-title')).toHaveText(name)
}
async function newFolder(page: Page, name: string) {
  await page.getByTestId('folder-create').click()
  await nameIt(page, name)
}
async function menu(page: Page, name: string, item: string) {
  await folder(page, name).hover()
  await folder(page, name).getByTestId('sidebar-folder-more').click()
  await folder(page, name).getByTestId(item).click()
}
async function newSubfolder(page: Page, parent: string, name: string) {
  await menu(page, parent, 'sidebar-folder-new-subfolder')
  await nameIt(page, name)
}
const level = (page: Page, name: string, depth: number) => expect(folder(page, name)).toHaveAttribute('aria-level', String(depth))

test('subfolders are made from the folder menu and the folder page, sit under their parent, and the parent closes and stays closed', async () => {
  const { app, page } = await launch()
  try {
    await newFolder(page, 'Acme')
    await newSubfolder(page, 'Acme', 'Roadmap')
    await expect(labels(page)).toHaveText(['Acme', 'Roadmap'])
    await level(page, 'Acme', 1)
    await level(page, 'Roadmap', 2)
    await expect(row(page, 'Roadmap')).toHaveAttribute('aria-current', 'page')

    // a folder with no subfolders offers New subfolder in its heading
    await page.getByRole('button', { name: 'New subfolder', exact: true }).click()
    await nameIt(page, 'Q3')
    await level(page, 'Q3', 3)
    // a folder with subfolders offers it in its Subfolders section
    await row(page, 'Acme').click()
    await expect(page.getByTestId('folder-title')).toHaveText('Acme')
    await page.getByTestId('folder-subfolders').getByTestId('folder-new-subfolder').click()
    await nameIt(page, 'Hiring')
    // siblings no one has reordered yet go by name
    await expect(labels(page)).toHaveText(['Acme', 'Hiring', 'Roadmap', 'Q3'])
    await level(page, 'Hiring', 2)

    await page.getByTestId('nav-home').click()
    const toggle = folder(page, 'Acme').getByTestId('sidebar-folder-toggle')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(labels(page)).toHaveText(['Acme'])
    await page.reload()
    await expect(labels(page)).toHaveText(['Acme'])
    await folder(page, 'Acme').getByTestId('sidebar-folder-toggle').click()
    await expect(labels(page)).toHaveText(['Acme', 'Hiring', 'Roadmap', 'Q3'])
    // closing a subfolder hides only what is under it
    await folder(page, 'Roadmap').getByTestId('sidebar-folder-toggle').click()
    await expect(labels(page)).toHaveText(['Acme', 'Hiring', 'Roadmap'])
    await page.reload()
    await expect(labels(page)).toHaveText(['Acme', 'Hiring', 'Roadmap'])
    await expect(folder(page, 'Acme').getByTestId('sidebar-folder-toggle')).toHaveAttribute('aria-expanded', 'true')
  } finally { await app.close() }
})

test('a meeting dragged onto a subfolder goes into it; the parent lists the subfolder, the path leads back, and ⌘K on the parent finds it', async () => {
  const { app, page } = await launch()
  try {
    await withMeetings(app, page)
    await newFolder(page, 'Acme')
    await newSubfolder(page, 'Acme', 'Roadmap')
    await page.getByTestId('nav-home').click()
    await page.getByTestId('past-note').filter({ hasText: 'Weekly sync' }).dragTo(row(page, 'Roadmap'))
    await expectFolderCount(page, 'Roadmap', 1)
    await expectFolderCount(page, 'Acme', 0)

    await row(page, 'Acme').click()
    const sub = page.getByTestId('folder-subfolders').getByTestId('folder-subfolder')
    await expect(sub).toHaveText([/Roadmap.*1 meeting/])
    await sub.click()
    await expect(page.getByTestId('folder-title')).toHaveText('Roadmap')
    await expect(page.getByTestId('folder-page').getByTestId('past-note')).toHaveText([/Weekly sync/])
    await expect(page.getByTestId('folder-path-link')).toHaveText(['Acme'])
    await page.getByTestId('folder-path-link').click()
    await expect(page.getByTestId('folder-title')).toHaveText('Acme')
    await expect(page.getByTestId('folder-path')).toHaveCount(0)

    // the parent's search covers its subfolders
    await page.keyboard.press('Meta+k')
    await expect(page.getByTestId('search-scope')).toHaveText('Acme')
    await page.keyboard.type('weekly')
    await expect(page.getByTestId('search-result')).toHaveCount(1)
    await expect(page.getByTestId('search-result')).toContainText('Weekly sync')
    await page.getByTestId('search-input').fill('budget')
    await expect(page.getByTestId('search-result')).toHaveCount(0)
  } finally { await app.close() }
})

test('folders drag into, before and out of each other, never into their own subfolder', async () => {
  const { app, page } = await launch()
  try {
    for (const name of ['Alpha', 'Bravo', 'Charlie']) await newFolder(page, name)
    await page.getByTestId('nav-home').click()

    // the middle of a row: inside it
    await row(page, 'Charlie').dragTo(folder(page, 'Alpha'))
    await expect(labels(page)).toHaveText(['Alpha', 'Charlie', 'Bravo'])
    await level(page, 'Charlie', 2)
    // the top edge of a row: before it
    await row(page, 'Bravo').dragTo(folder(page, 'Alpha'), { targetPosition: { x: 40, y: 2 } })
    await expect(labels(page)).toHaveText(['Bravo', 'Alpha', 'Charlie'])
    await level(page, 'Bravo', 1)
    await page.reload()
    await expect(labels(page)).toHaveText(['Bravo', 'Alpha', 'Charlie'])
    await level(page, 'Charlie', 2)

    // the Folders heading, outside every row: last at the top level
    await row(page, 'Charlie').dragTo(page.getByTestId('workspace-folders-toggle'))
    await expect(labels(page)).toHaveText(['Bravo', 'Alpha', 'Charlie'])
    await level(page, 'Charlie', 1)

    // Alpha into Charlie, then Charlie onto Alpha, its own subfolder: refused
    await row(page, 'Alpha').dragTo(folder(page, 'Charlie'))
    await expect(labels(page)).toHaveText(['Bravo', 'Charlie', 'Alpha'])
    await level(page, 'Alpha', 2)
    await row(page, 'Charlie').dragTo(folder(page, 'Alpha'))
    await page.reload()
    await expect(labels(page)).toHaveText(['Bravo', 'Charlie', 'Alpha'])
    await level(page, 'Charlie', 1)
    await level(page, 'Alpha', 2)
  } finally { await app.close() }
})

test('Alt+arrows move a focused folder into the one above, out to its parent\'s level, and down among its siblings', async () => {
  const { app, page } = await launch()
  try {
    for (const name of ['Alpha', 'Bravo', 'Charlie']) await newFolder(page, name)
    await page.getByTestId('nav-home').click()
    await row(page, 'Bravo').focus()
    await page.keyboard.press('Alt+ArrowRight')
    await level(page, 'Bravo', 2)
    await expect(labels(page)).toHaveText(['Alpha', 'Bravo', 'Charlie'])
    await expect(row(page, 'Bravo')).toBeFocused()

    await page.keyboard.press('Alt+ArrowLeft')
    await level(page, 'Bravo', 1)
    await expect(labels(page)).toHaveText(['Alpha', 'Bravo', 'Charlie'])
    await expect(row(page, 'Bravo')).toBeFocused()

    await page.keyboard.press('Alt+ArrowDown')
    await expect(labels(page)).toHaveText(['Alpha', 'Charlie', 'Bravo'])
    await expect(row(page, 'Bravo')).toBeFocused()
    await page.reload()
    await expect(labels(page)).toHaveText(['Alpha', 'Charlie', 'Bravo'])
    await level(page, 'Bravo', 1)
  } finally { await app.close() }
})

test('Move to… puts a folder in another one or back at the top level, and never offers the folder or its subfolders', async () => {
  const { app, page } = await launch()
  try {
    for (const name of ['Alpha', 'Bravo', 'Charlie']) await newFolder(page, name)
    const dialog = page.getByTestId('folder-move-dialog')
    const targets = dialog.getByTestId('folder-move-target')

    await menu(page, 'Bravo', 'sidebar-folder-move')
    await expect(targets).toHaveText(['Top level', 'Alpha', 'Charlie'])
    await expect(targets.filter({ hasText: 'Top level' })).toBeDisabled()
    await targets.filter({ hasText: 'Alpha' }).click()
    await expect(dialog).toHaveCount(0)
    await level(page, 'Bravo', 2)

    await menu(page, 'Charlie', 'sidebar-folder-move')
    await targets.filter({ hasText: 'Bravo' }).click()
    await expect(labels(page)).toHaveText(['Alpha', 'Bravo', 'Charlie'])
    await level(page, 'Charlie', 3)

    await menu(page, 'Bravo', 'sidebar-folder-move')
    await expect(targets).toHaveText(['Top level', 'Alpha'])
    await expect(targets.filter({ hasText: 'Alpha' })).toBeDisabled()
    await targets.filter({ hasText: 'Top level' }).click()
    await expect(dialog).toHaveCount(0)
    await level(page, 'Bravo', 1)
    await level(page, 'Charlie', 2)
    await expect(labels(page)).toHaveText(['Alpha', 'Bravo', 'Charlie'])
  } finally { await app.close() }
})

test('deleting a folder says how many subfolders go with it, and keeps every meeting', async () => {
  const { app, page } = await launch()
  try {
    await withMeetings(app, page)
    await newFolder(page, 'Other')
    await newFolder(page, 'Acme')
    await newSubfolder(page, 'Acme', 'Roadmap')
    await newSubfolder(page, 'Roadmap', 'Q3')
    await page.getByTestId('nav-home').click()
    await page.getByTestId('past-note').filter({ hasText: 'Weekly sync' }).dragTo(row(page, 'Q3'))
    await expectFolderCount(page, 'Q3', 1)

    await row(page, 'Q3').click()
    await menu(page, 'Acme', 'sidebar-folder-delete')
    const confirm = page.getByTestId('folder-delete-confirm')
    await expect(confirm).toContainText('Its 2 subfolders are deleted too. Every meeting stays in Meetings.')
    await page.getByTestId('folder-delete-yes').click()
    await expect(confirm).toHaveCount(0)
    await expect(labels(page)).toHaveText(['Other'])
    // Q3 was open: back to Meetings, where every meeting still is
    await expect(page.getByTestId('home')).toBeVisible()
    await expect(page.getByTestId('past-note')).toHaveCount(4)
  } finally { await app.close() }
})
