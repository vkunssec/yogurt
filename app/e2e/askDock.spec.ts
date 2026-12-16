import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const main = join(import.meta.dirname, '../out/main/index.js')

async function launch(env: Record<string, string> = {}) {
  const userData = mkdtempSync(join(tmpdir(), 'yogurt-e2e-'))
  const app = await electron.launch({ args: [main], env: { ...process.env, YOGURT_FAKE: '1', YOGURT_USER_DATA: userData, ...env } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page }
}
const fake = <T>(app: ElectronApplication, fn: string, arg?: unknown): Promise<T> =>
  app.evaluate((_e, [fn, arg]) => (globalThis as unknown as Record<string, Record<string, (a?: unknown) => unknown>>).__fake__[fn as string](arg), [fn, arg] as const) as Promise<T>
/** a purple Roadmap with a rocket and a plain Archive; the page opens on Roadmap */
async function twoFolders(app: ElectronApplication, page: Page) {
  const ids = await page.evaluate(async () => {
    const roadmap = await window.yogurt.folders.create('Roadmap', { icon: 'rocket', color: 'violet' })
    const archive = await window.yogurt.folders.create('Archive')
    if (!roadmap || !archive) throw new Error('Could not create fixture folders')
    return [roadmap.id, archive.id] as string[]
  })
  await fake(app, 'go', `/folder/${ids[0]}`)
  await expect(page.getByTestId('folder-title')).toHaveText('Roadmap')
  return ids
}
const glyph = (page: Page) => page.getByTestId('ask-dock-scope').locator('.folder-glyph')

test('a folder page has an Ask field whose folder button shows the page folder, and the folder can be changed', async () => {
  const { app, page } = await launch()
  try {
    await twoFolders(app, page)
    await expect(page.getByTestId('ask-dock-input')).toHaveAccessibleName('Ask Yogurt')
    await expect(page.getByTestId('ask-dock-input')).toHaveAttribute('placeholder', 'Ask anything')
    // collapsed it is a bubble; the folder button appears when the field opens
    await page.getByTestId('ask-dock-input').focus()
    const button = page.getByTestId('ask-dock-scope')
    await expect(button).toHaveAccessibleName('Choose meetings or folders')
    await expect(glyph(page)).toHaveAttribute('data-folder-icon', 'rocket')

    await button.click()
    await expect(page.getByTestId('ask-dock-option')).toHaveCount(3)
    await expect(page.getByRole('menuitemradio', { name: 'Roadmap' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('ask-dock-option')).toHaveCount(0)
    await expect(page.getByTestId('ask-dock-input')).toBeFocused()
    await expect(glyph(page)).toHaveAttribute('data-folder-icon', 'rocket')

    await button.click()
    await page.getByTestId('ask-dock-option').filter({ hasText: 'Archive' }).click()
    await expect(glyph(page)).toHaveAttribute('data-folder-icon', 'folder')
    // the question comes next, so the keyboard is back in the field
    await expect(page.getByTestId('ask-dock-input')).toBeFocused()
  } finally { await app.close() }
})

test('asking from a folder page opens the panel on the chosen folder, close resets, and Expand lands on the Ask page', async () => {
  const { app, page } = await launch()
  try {
    const [roadmap, archive] = await twoFolders(app, page)
    const input = page.getByTestId('ask-dock-input')
    await input.focus()
    await page.getByTestId('ask-dock-scope').click()
    await page.getByTestId('ask-dock-option').filter({ hasText: 'Archive' }).click()
    await input.fill('What is next?')
    await expect(page.getByTestId('ask-dock')).toHaveAttribute('data-filled')
    await input.press('Enter')

    const panel = page.getByTestId('chat-panel')
    await expect(panel).toBeVisible()
    await expect(panel.getByTestId('chat-question')).toHaveText('What is next?')
    await expect(panel.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    await expect(panel.getByTestId('chat-answer')).not.toBeEmpty()
    const chips = await page.evaluate(async () => JSON.stringify(await window.yogurt.conversations.get((await window.yogurt.conversations.list())[0].id)))
    expect(chips).toContain(archive)
    expect(chips).not.toContain(roadmap)

    await panel.getByTestId('chat-close').click()
    await expect(panel).toHaveCount(0)
    await expect(input).toHaveValue('')
    // a mouse close puts the field back to its bubble
    await expect(input).not.toBeFocused()
    await expect(page.getByTestId('ask-dock')).not.toHaveAttribute('data-filled')
    await expect(glyph(page)).toHaveAttribute('data-folder-icon', 'rocket')
    expect(await page.evaluate(() => window.yogurt.nav.current())).toBe(`/folder/${roadmap}`)

    await page.getByTestId('nav-chat').click()
    await page.getByTestId('chat-recent').click()
    await expect(page.getByTestId('chat-history-item').filter({ hasText: 'What is next?' })).toHaveCount(1)

    await fake(app, 'go', `/folder/${roadmap}`)
    await input.fill('And after that?')
    await input.press('Enter')
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    await page.getByTestId('chat-expand').click()
    await expect.poll(() => page.evaluate(() => window.yogurt.nav.current())).toMatch(/^\/chat\/./)
    await expect(page.getByTestId('chat-page-question')).toHaveText('And after that?')
    await expect(page.getByTestId('ask-scope')).toContainText('Roadmap')
  } finally { await app.close() }
})

test('Meta+J on a folder page focuses its Ask field', async () => {
  const { app, page } = await launch()
  try {
    await twoFolders(app, page)
    await page.keyboard.press('Meta+j')
    await expect(page.getByTestId('ask-dock-input')).toBeFocused()
  } finally { await app.close() }
})

test('the Meetings list asks across all meetings, and a folder can be picked instead', async () => {
  const { app, page } = await launch()
  try {
    const [roadmap] = await twoFolders(app, page)
    await page.getByTestId('nav-home').click()
    await expect(page.getByTestId('home')).toBeVisible()
    const input = page.getByTestId('ask-dock-input')
    await input.focus()
    await page.getByTestId('ask-dock-scope').click()
    await expect(page.getByRole('menuitemradio', { name: 'All meetings' })).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await input.fill('Anything new?')
    await input.press('Enter')
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    const first = await page.evaluate(async () => (await window.yogurt.conversations.get((await window.yogurt.conversations.list())[0].id))?.chips)
    expect(first).toEqual([])
    await page.getByTestId('chat-close').click()
    await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    await input.focus()
    await page.getByTestId('ask-dock-scope').click()
    await page.getByTestId('ask-dock-option').filter({ hasText: 'Roadmap' }).click()
    await input.fill('And in Roadmap?')
    await input.press('Enter')
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    const second = await page.evaluate(async () => (await window.yogurt.conversations.get((await window.yogurt.conversations.list())[0].id))?.chips)
    expect(second?.map(c => c.id)).toEqual([roadmap])
  } finally { await app.close() }
})

test('a note asks about its meeting, can widen to all meetings, and has no folder-only control left over', async () => {
  const { app, page } = await launch()
  try {
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    await expect(page.getByTestId('chat-open')).toHaveCount(0)
    const input = page.getByTestId('ask-dock-input')
    await page.keyboard.press('Meta+j')
    await expect(input).toBeFocused()
    await page.getByTestId('ask-dock-scope').click()
    await expect(page.getByTestId('ask-dock-option')).toHaveCount(2)
    await expect(page.getByTestId('ask-dock-option').first()).toHaveAttribute('aria-checked', 'true')
    await page.keyboard.press('Escape')
    await input.fill('What was decided?')
    await input.press('Enter')
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    const chips = await page.evaluate(async () => (await window.yogurt.conversations.get((await window.yogurt.conversations.list())[0].id))?.chips)
    expect(chips?.map(c => c.id)).toEqual([id])
    // Escape closes and leaves the caret in the empty field for the next question
    await page.getByTestId('chat-input').press('Escape')
    await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    await expect(input).toBeFocused()
    await expect(input).toHaveValue('')
    await page.getByTestId('ask-dock-scope').click()
    await page.getByRole('menuitemradio', { name: 'All meetings' }).click()
    await input.fill('Across everything?')
    await input.press('Enter')
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    const wide = await page.evaluate(async () => (await window.yogurt.conversations.get((await window.yogurt.conversations.list())[0].id))?.chips)
    expect(wide).toEqual([])
  } finally { await app.close() }
})

test('the folder button is named in the app language', async () => {
  const { app, page } = await launch({ YOGURT_SYSTEM_LANGUAGES: 'pt-BR' })
  try {
    await twoFolders(app, page)
    await page.getByTestId('ask-dock-input').focus()
    await expect(page.getByTestId('ask-dock-scope')).toHaveAccessibleName('Escolher reuniões ou pastas')
  } finally { await app.close() }
})
