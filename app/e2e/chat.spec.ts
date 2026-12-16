import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { revealSidebar } from './cornerNavigation'

const main = join(import.meta.dirname, '../out/main/index.js')
const zoom = { bundleId: 'us.zoom.xos', name: 'zoom.us' }

async function launch(env: Record<string, string> = {}) {
  const userData = mkdtempSync(join(tmpdir(), 'yogurt-e2e-'))
  const app = await electron.launch({ args: [main], env: { ...process.env, YOGURT_FAKE: '1', YOGURT_USER_DATA: userData, ...env } })
  const page = await app.firstWindow()
  await expect(page.getByTestId('home')).toBeVisible()
  return { app, page }
}
const fake = <T>(app: ElectronApplication, fn: string, arg?: unknown): Promise<T> =>
  app.evaluate((_e, [fn, arg]) => (globalThis as unknown as Record<string, Record<string, (a?: unknown) => unknown>>).__fake__[fn as string](arg), [fn, arg] as const) as Promise<T>
const field = (page: Page) => page.getByTestId('ask-dock-input')
async function ask(page: Page, question: string) {
  await field(page).fill(question)
  await field(page).press('Enter')
  await expect(page.getByTestId('chat-panel')).toBeVisible()
}
const windowOf = async (app: ElectronApplication, hash: string): Promise<Page> => {
  for (let i = 0; i < 100; i++) {
    const w = app.windows().find((p) => p.url().includes(hash))
    if (w) return w
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error(`no ${hash} window`)
}

test('recording on a small Mac leaves Ask readable and explains when typing resumes', async () => {
  const { app, page } = await launch({ YOGURT_FAKE_PLATFORM: 'darwin', YOGURT_FAKE_SMALL_MAC: '1' })
  try {
    await page.getByTestId('new-note').click()
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    const id = await page.evaluate(async () => (await window.yogurt.nav.current()).slice('/note/'.length))
    await page.keyboard.press('Meta+j')
    const noteInput = field(page)
    await expect(noteInput).toBeFocused()
    await expect(noteInput).toHaveAccessibleDescription('Available after recording')
    await expect(noteInput).not.toBeEditable()
    await expect(page.getByRole('tooltip')).toHaveText('Available after recording')
    await page.getByTestId('note-title').focus()
    await noteInput.hover()
    await expect(page.getByRole('tooltip')).toBeVisible()
    await page.getByTestId('nav-chat').click()
    const homeInput = page.getByTestId('chat-page-input')
    await expect(homeInput).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Meta+k')
    await page.getByTestId('search-input').fill('What did we decide?')
    await page.keyboard.press('Meta+Enter')
    await expect(homeInput).toHaveValue('What did we decide?')
    await expect(homeInput).not.toBeEditable()
    await homeInput.press('Enter')
    await expect(page.getByTestId('chat-page-turn')).toHaveCount(0)
    await page.evaluate(id => window.yogurt.meetings.stop(id), id)
    await expect(homeInput).toBeEditable()
    await expect(homeInput).toHaveValue('What did we decide?')
    await expect(page.getByTestId('chat-page-send')).toBeEnabled()
    await expect(page.getByTestId('chat-page-turn')).toHaveCount(0)
  } finally { await app.close() }
})

test('Ask opens one contained panel from the field, keeps the note usable, and resets when closed', async () => {
  const { app, page } = await launch()
  try {
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    const trigger = field(page), panel = page.getByTestId('chat-panel'), input = page.getByTestId('chat-input')
    await expect(trigger).toBeVisible()
    await expect(input).toHaveCount(0)
    await expect(panel).toHaveCount(0)
    // the field says its shortcut
    await expect(trigger.locator('xpath=ancestor::form')).toHaveAttribute('title', /⌘J/)
    const closed = (await page.getByTestId('note-title').boundingBox())!
    await page.keyboard.press('Meta+j')
    await expect(trigger).toBeFocused()
    await expect(panel).toHaveCount(0)
    await ask(page, 'A question to come back to')
    await expect(input).toBeFocused()
    await expect(panel.getByTestId('chat-box')).toBeVisible()
    const reading = (await page.locator('.note-reading-area').boundingBox())!, panelBox = (await panel.boundingBox())!
    const composer = (await panel.locator('.chat-composer').boundingBox())!
    expect(await page.getByTestId('note-title').boundingBox()).toEqual(closed)
    // the panel's bottom edge sits where its field's does, 18px up
    expect(reading.y + reading.height - panelBox.y - panelBox.height).toBeCloseTo(18, 1)
    expect(await page.evaluate(() => innerWidth) - panelBox.x - panelBox.width).toBeCloseTo(24, 1)
    expect(panelBox.y + panelBox.height - composer.y - composer.height).toBeCloseTo(1, 1)
    // the panel opens with the question asked, not empty and not with suggestions
    await expect(page.getByTestId('chat-question')).toHaveText('A question to come back to')
    await expect(page.locator('[data-testid=chat-suggestion]:visible')).toHaveCount(0)
    await expect(page.getByText('Write a follow-up email', { exact: true })).toHaveCount(0)
    await page.getByTestId('note-title').click()
    await expect(panel).toBeVisible()
    // Command-J brings the open conversation's box back into focus
    await page.keyboard.press('Meta+j')
    await expect(input).toBeFocused()
    await input.press('Escape')
    await expect(panel).toHaveCount(0)
    // a keyboard close keeps the caret in the field, which starts over empty
    await expect(trigger).toBeFocused()
    await expect(trigger).toHaveValue('')
    // closing starts fresh: the next question is a new conversation and the old one stays in Recent
    await ask(page, 'A second question')
    await expect(page.getByTestId('chat-turn')).toHaveCount(1)
    await expect(page.getByTestId('chat-question')).toHaveText('A second question')
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  } finally { await app.close() }
})

test('a narrow chat is modal, contains keyboard focus, and keeps its draft when widened', async () => {
  const { app, page } = await launch()
  try {
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes('#'))!.setSize(720, 600))
    await ask(page, 'First question')
    const panel = page.getByTestId('chat-panel'), input = page.getByTestId('chat-input')
    await expect(panel).toHaveAttribute('aria-modal', 'true')
    expect(await panel.evaluate((el) => el.matches(':modal'))).toBe(true)
    await expect(input).toBeFocused()
    // the scope picker is disabled while the chat loads, and Tab skips a disabled button
    await expect(panel.getByRole('button', { name: 'Choose meetings or folders' })).toBeEnabled()
    await page.keyboard.press('Tab')
    await expect(panel.getByRole('button', { name: 'Choose meetings or folders' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(field(page)).toBeFocused()
    await ask(page, 'Second question')
    await expect(input).toBeFocused()
    await input.fill('Keep this draft')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((win) => !win.webContents.getURL().includes('#'))!.setSize(1100, 760))
    await expect(panel).not.toHaveAttribute('aria-modal', 'true')
    expect(await panel.evaluate((el) => el.matches(':modal'))).toBe(false)
    await expect(input).toHaveValue('Keep this draft')
    await expect(input).toBeFocused()
    const note = (await page.locator('.note-content:visible').boundingBox())!, chat = (await panel.boundingBox())!
    expect(note.x + note.width).toBeGreaterThan(chat.x)
    await input.press('Escape')
    await expect(field(page)).toBeFocused()
  } finally { await app.close() }
})

test('asking about a finished meeting streams the answer in, word by word, and it is still there after a reload', async () => {
  const { app, page } = await launch({ YOGURT_FAKE_LLM_MS: '300' })
  try {
    const id = await fake<string>(app, 'bigMeeting', 30)
    await fake(app, 'go', `/note/${id}`)
    await expect(field(page)).toHaveAttribute('placeholder', 'Ask anything')
    await ask(page, 'When does the site go live?')
    const input = page.getByTestId('chat-input')
    await expect(input).toHaveAttribute('placeholder', 'Ask anything')
    await expect(page.getByTestId('chat-follow-up')).toHaveCount(0)
    await expect(page.locator('[data-testid=chat-suggestion]:visible')).toHaveCount(0)
    const turn = page.getByTestId('chat-turn')
    await expect(page.getByTestId('chat-question')).toHaveText('When does the site go live?')
    await expect(turn).toHaveAttribute('data-status', 'answering', { timeout: 10_000 })
    // the stop button while it writes; new words fade in
    await expect(page.getByTestId('chat-stop')).toBeVisible()
    await expect(page.getByTestId('chat-stop')).toHaveAccessibleName('Stop')
    // a quiet grey stop with an ink square, so typing ahead never looks ready to send
    await expect(page.getByTestId('chat-stop')).toHaveCSS('color', 'rgb(41, 41, 41)')
    await expect(page.getByTestId('chat-answer').locator('.fw, .answer-word').first()).toBeVisible()
    await expect(turn).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    const answer = page.getByTestId('chat-answer')
    await expect(answer).toContainText('The launch plan, in short:')
    await expect(answer.locator('li')).toHaveCount(2)
    await expect(answer.locator('strong')).toHaveText('Tuesday')
    await expect(page.getByTestId('chat-stop')).toHaveCount(0)
    // the action slot stays reserved, and disabled while there is nothing new to send
    await expect(page.getByTestId('chat-send')).toBeDisabled()
    const cid = await page.evaluate(id => window.yogurt.conversations.current([{ kind: 'meeting', id }]), id)
    // a mouse close puts the field back to rest, empty and unfocused
    await page.getByTestId('chat-close').click()
    await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    await expect(field(page)).toHaveValue('')
    await expect(field(page)).not.toBeFocused()
    await ask(page, 'And who owns it?')
    await input.press('Escape')
    await expect(field(page)).toBeFocused()
    await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    await ask(page, 'And when is the review?')
    // Transcript and chat stay available together; the completed answer is announced once.
    await page.getByTestId('note-transcript-toggle').click()
    await expect(page.getByTestId('transcript-panel')).toBeVisible()
    await expect(page.getByTestId('chat-panel')).toBeVisible()
    await page.getByTestId('note-notes-tab').click()
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    await expect(page.getByTestId('chat-announce')).toContainText('The launch plan, in short:')
    await page.getByTestId('note-title').click()
    await expect(page.getByTestId('chat-panel')).toBeVisible()

    // the first conversation was saved: it opens in full after a reload
    await page.reload()
    await expect(field(page)).toBeVisible()
    await page.evaluate(cid => window.yogurt.nav.go(`/chat/${cid}`), cid)
    await expect(page.getByTestId('chat-page-turn').first()).toHaveAttribute('data-status', 'done')
    await expect(page.getByTestId('chat-page-answer').first()).toContainText('The site goes live on Tuesday.')
  } finally { await app.close() }
})

test('focusing Ask on a note reads the meeting in ahead, once, and says what it is doing until the answer starts', async () => {
  // a first word well after the 7s step tick, so a slow machine still sees each step
  const { app, page } = await launch({ YOGURT_FAKE_LLM_MS: '12000' })
  try {
    const id = await fake<string>(app, 'bigMeeting', 12)
    await fake(app, 'go', `/note/${id}`)
    const title = (await page.getByTestId('note-title').textContent())!.trim()
    const field = page.getByTestId('ask-dock-input')
    await field.focus()
    // the meeting's transcript and notes are read into the model before anything is asked, once for repeated focus
    await expect.poll(async () => (await fake<{ preloads: string[] }>(app, 'prompts')).preloads.length).toBeGreaterThan(0)
    const read = (await fake<{ preloads: string[] }>(app, 'prompts')).preloads.at(-1)!
    expect(read).toContain(`Meeting: ${title}`)
    await field.blur(); await field.focus()
    await field.fill('When does the site go live?')
    await field.press('Enter')
    const step = page.getByTestId('chat-step')
    await expect(step).toHaveText(`Reading ${title}…`)
    await expect(step).toHaveText(`Still reading ${title}…`, { timeout: 10_000 })
    expect((await fake<{ notes: string[] }>(app, 'prompts')).notes.find((p) => p.includes('When does the site go live?'))!.startsWith(read)).toBe(true)
    expect((await fake<{ preloads: string[] }>(app, 'prompts')).preloads.filter((p) => p === read)).toHaveLength(1)
    await page.getByTestId('chat-stop').click()
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'stopped')
    await expect(step).toHaveCount(0)
  } finally { await app.close() }
})

test('during a recording it answers from the transcript so far, and a stop keeps what was written', async () => {
  const { app, page } = await launch({ YOGURT_FAKE_LLM_MS: '250' })
  try {
    await fake(app, 'signals', { micApps: [], events: [] })
    await fake(app, 'signals', { micApps: [zoom], events: [] })
    await (await windowOf(app, '#prompt')).getByTestId('prompt-take-notes').click()
    await expect(page.getByTestId('note-state')).toHaveAttribute('data-state', 'recording')
    await page.getByTestId('note-transcript-toggle').click()
    await expect(page.getByTestId('transcript-line').first()).toBeVisible({ timeout: 30_000 })
    const id = await page.evaluate(async () => (await window.yogurt.nav.current()).slice('/note/'.length))
    // a question that fits a meeting still going on
    await ask(page, 'What did I just miss?')
    await expect(page.getByTestId('chat-question')).toHaveText('What did I just miss?')
    await expect(page.getByTestId('chat-answer')).toContainText('So far,', { timeout: 10_000 })
    await page.getByTestId('chat-stop').click()
    await expect(page.getByTestId('chat-turn')).toHaveAttribute('data-status', 'stopped')
    await expect(page.getByTestId('chat-stop')).toHaveCount(0)
    await page.waitForTimeout(600)
    await expect(page.getByTestId('chat-answer')).not.toContainText('Wednesday')
    // stopped stays stopped
    const cid = await page.evaluate(id => window.yogurt.conversations.current([{ kind: 'meeting', id }]), id)
    await page.reload()
    await page.evaluate(cid => window.yogurt.nav.go(`/chat/${cid}`), cid)
    await expect(page.getByTestId('chat-page-turn').first()).toHaveAttribute('data-status', 'stopped')
  } finally { await app.close() }
})

test('the Ask page starters can be reached and picked with the keyboard', async () => {
  const { app, page } = await launch({ YOGURT_FAKE_LLM_MS: '20' })
  try {
    await fake<string>(app, 'bigMeeting', 10)
    await page.getByTestId('nav-chat').click()
    await expect(page.getByTestId('chat-empty')).toBeVisible()
    const starters = page.locator('[data-testid=chat-starter]:visible')
    await expect(starters.first()).toBeVisible()
    const first = (await starters.first().textContent())!.trim()
    await starters.first().focus()
    await expect(starters.first()).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('chat-page-question').first()).toHaveText(first)
    await expect(page.getByTestId('chat-page-turn').first()).toHaveAttribute('data-status', 'done', { timeout: 15_000 })
    // links an answer has are shown as plain text, never followed
    await expect(page.getByTestId('chat-page-answer').first().locator('a')).toHaveCount(0)
  } finally { await app.close() }
})

test('the composer has no follow-up shortcut and keeps its input and send action in place while asking and stopping', async () => {
  const { app, page } = await launch({ YOGURT_FAKE_LLM_MS: '250' })
  try {
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    const input = page.getByTestId('chat-input')
    const action = page.locator('[data-testid="chat-send"], [data-testid="chat-stop"]')
    await ask(page, 'Opening question')
    await expect(input).toBeVisible()
    await page.getByTestId('chat-stop').click()
    await expect(page.getByTestId('chat-turn').last()).toHaveAttribute('data-status', 'stopped')
    await expect(page.getByTestId('chat-follow-up')).toHaveCount(0)
    // the panel has just grown out of the field; measure it once it has landed
    await page.getByTestId('chat-panel').evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(a => a.finished.catch(() => {}))))
    const initialInput = (await input.boundingBox())!, initialAction = (await action.boundingBox())!
    // The send action lives inside the roomy composer, below its text area.
    expect(initialAction.y).toBeGreaterThanOrEqual(initialInput.y + initialInput.height)
    const stable = async () => {
      const nextInput = (await input.boundingBox())!
      expect(nextInput.width).toBeCloseTo(initialInput.width, 1)
      const nextAction = (await action.boundingBox())!
      expect(nextAction.x).toBeCloseTo(initialAction.x, 0)
      expect(nextAction.width).toBeCloseTo(initialAction.width, 0)
    }
    await input.fill('When does the site go live?')
    await stable()
    await input.press('Enter')
    await expect(page.getByTestId('chat-turn').last()).toHaveAttribute('data-status', 'answering')
    await stable()
    await page.getByTestId('chat-stop').click()
    await expect(page.getByTestId('chat-turn').last()).toHaveAttribute('data-status', 'stopped')
    await expect(page.getByTestId('chat-send')).toBeDisabled()
    await stable()
  } finally { await app.close() }
})

test('an unacknowledged question cannot be sent twice, and a rejected request keeps it ready to retry', async () => {
  const { app, page } = await launch()
  try {
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    await app.evaluate(({ ipcMain }) => {
      const state = { calls: 0, reject: () => {} }
      ;(globalThis as unknown as { __chatRequestTest: typeof state }).__chatRequestTest = state
      ipcMain.removeHandler('conversations:ask')
      ipcMain.handle('conversations:ask', () => {
        state.calls++
        return new Promise((_resolve, reject) => { state.reject = () => reject(new Error('request failed')) })
      })
    })
    const input = field(page), send = page.getByTestId('chat-send')
    await input.fill('Who owns the release notes?')
    await input.press('Enter')
    await expect(input).toHaveValue('Who owns the release notes?')
    await expect(input).not.toBeEditable()
    await expect(input).toBeFocused()
    await input.press('Enter')
    await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __chatRequestTest: { calls: number } }).__chatRequestTest.calls)).toBe(1)
    await app.evaluate(() => (globalThis as unknown as { __chatRequestTest: { reject(): void } }).__chatRequestTest.reject())
    await expect(page.getByTestId('ask-dock-error')).toBeVisible()
    await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    await expect(input).toHaveValue('Who owns the release notes?')
    await expect(input).toBeEditable()
    const current = await page.evaluate(async id => window.yogurt.conversations.get(await window.yogurt.conversations.current([{ kind: 'meeting', id }])), id)
    await app.evaluate(({ ipcMain, BrowserWindow }, current) => {
      let view: unknown
      ipcMain.removeHandler('conversations:ask')
      ipcMain.handle('conversations:ask', (_event, id: string, question: string) => {
        view = { ...current, id, draft: '', turns: [{ id: 1, question, answer: 'Bo owns the release notes.', status: 'done', sources: [] }], waitsForMeeting: false, waitsForModel: false }
        for (const window of BrowserWindow.getAllWindows()) window.webContents.send('conversations:changed', view)
        return id
      })
      ipcMain.removeHandler('conversations:get')
      ipcMain.handle('conversations:get', () => view ?? current)
    }, current)
    await page.getByTestId('ask-dock-error').getByRole('button').click()
    await expect(page.getByTestId('chat-panel')).toBeVisible()
    await expect(page.getByTestId('ask-dock-error')).toHaveCount(0)
    await expect(page.getByTestId('chat-answer')).toHaveText('Bo owns the release notes.')
    await expect(send).toBeDisabled()
    await expect(page.getByTestId('chat-follow-up')).toHaveCount(0)
  } finally { await app.close() }
})

test('Ask grows from its field, and folds back into it', async () => {
  const { app, page } = await launch()
  try {
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const trigger = page.locator('form.ask-dock-box')
    await field(page).fill('Grow from here')
    // the filled field settles at its own width before it opens
    let triggerWidth = 0
    await expect.poll(async () => { const before = triggerWidth; triggerWidth = (await trigger.boundingBox())!.width; return triggerWidth === before }).toBe(true)
    await ask(page, 'Grow from here')
    const panel = page.getByTestId('chat-panel')
    const surface = page.locator('.chat-morph-surface')
    const motion = await surface.evaluate(el => el.getAnimations().map(a => ({ duration: a.effect!.getTiming().duration, easing: a.effect!.getTiming().easing, frames: (a.effect as KeyframeEffect).getKeyframes() })).filter(a => a.frames.some(f => f.width)))
    expect(motion).toHaveLength(1)
    expect(motion[0].duration).toBe(180)
    expect(motion[0].easing).toBe('cubic-bezier(0.23, 1, 0.32, 1)')
    expect(parseFloat(String(motion[0].frames[0].width))).toBeCloseTo(triggerWidth)
    expect(String(motion[0].frames.at(-1)!.width)).toContain('100%')
    expect(motion[0].frames.every(frame => !frame.transform)).toBe(true)
    // Sample the opening itself, including the frame where the shell is still on the button.
    const insets = await surface.evaluate(el => {
      const shape = el.getAnimations().find(a => (a.effect as KeyframeEffect).getKeyframes().some(f => f.width))!
      const dialog = el.closest('dialog')!.getBoundingClientRect()
      const body = el.querySelector('.chat-panel-contents')!, composer = body.querySelector('.chat-composer')!
      shape.pause()
      const samples = [0, 45, 90, 180].map(ms => {
        shape.currentTime = ms
        const bounds = body.getBoundingClientRect()
        return [bounds.left - dialog.left, bounds.top - dialog.top, dialog.right - bounds.right, dialog.bottom - composer.getBoundingClientRect().bottom]
      })
      shape.finish()
      return samples
    })
    for (const sample of insets) for (const inset of sample) expect(inset).toBeCloseTo(1, 1)
    await expect(page.getByTestId('chat-input')).toBeFocused()
    await expect(page.locator('.chat-panel-contents')).toHaveCSS('transform', 'none')
    await expect(page.locator('.chat-panel-contents')).toHaveCSS('filter', 'none')
    await page.getByTestId('chat-close').click()
    await expect(page.getByTestId('chat-panel')).toHaveCount(0)
    // a mouse close folds back into an empty field that is no longer focused
    await expect(field(page)).toHaveValue('')
    await expect(field(page)).not.toBeFocused()
    await page.keyboard.press('Meta+j')
    await expect(field(page)).toBeFocused()
    await field(page).fill('Grow again')
    await field(page).press('Enter')
    await expect(page.getByTestId('chat-input')).toBeFocused()
    expect(await surface.evaluate(el => el.getAnimations().map(a => a.effect!.getTiming().duration))).toEqual([180, 120])
    await page.keyboard.press('Escape')
    await expect(field(page)).toBeFocused()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await field(page).fill('Grow without motion')
    await field(page).press('Enter')
    await expect(page.getByTestId('chat-input')).toBeFocused()
    await expect(panel).toHaveCSS('transform', 'none')
    expect(await panel.evaluate(el => el.getAnimations().map(a => a.effect!.getTiming().duration))).toEqual([120])
    await page.keyboard.press('Escape')
    await expect(field(page)).toBeFocused()
  } finally { await app.close() }
})

for (const width of [1100, 720]) test(`Command-J reaches the Ask field or the open panel from any focus at ${width}px and still opens the Ask page's field`, async () => {
  const { app, page } = await launch()
  try {
    await app.evaluate(({ BrowserWindow }, width) => BrowserWindow.getAllWindows()[0].setSize(width, 760), width)
    const id = await fake<string>(app, 'bigMeeting', 10)
    await fake(app, 'go', `/note/${id}`)
    const trigger = field(page), panel = page.getByTestId('chat-panel'), input = page.getByTestId('chat-input')
    await expect(trigger).toBeVisible()
    await page.getByTestId('note-title').click()
    await page.keyboard.press('Meta+j')
    await expect(trigger).toBeFocused()
    await expect(panel).toHaveCount(0)
    await ask(page, 'Keep my question')
    await expect(input).toBeFocused()
    await page.getByTestId('chat-menu').focus()
    await page.keyboard.press('Meta+j')
    await expect(input).toBeFocused()
    await expect(panel).toBeVisible()
    if (width === 1100) {
      await page.getByTestId('note-title').click()
      await page.keyboard.press('Meta+j')
      await expect(input).toBeFocused()
    }
    await page.keyboard.press('Escape')
    await expect(panel).toHaveCount(0)
    await expect(trigger).toBeFocused()
    await fake(app, 'go', '')
    await expect(page.getByTestId('home')).toBeVisible()
    await page.keyboard.press('Meta+j')
    // on the Meetings list it reaches that screen's own field instead of leaving for the Ask page
    await expect(trigger).toBeFocused()
    expect(await page.evaluate(() => window.yogurt.nav.current())).not.toMatch(/^\/chat/)

    await revealSidebar(page)
    await page.getByTestId('nav-chat').click()
    await expect(page.getByTestId('chat-empty')).toBeVisible()
    const libraryField = page.locator('textarea#library-question')
    await libraryField.fill('Keep this draft')
    await libraryField.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 9))
    for (const invoke of [() => page.keyboard.press('Meta+j'), () => fake(app, 'trayClick', 'ask')]) {
      await page.getByTestId('chat-recent').focus()
      await invoke()
      await expect(libraryField).toBeFocused()
      await page.keyboard.press('Meta+j')
      await expect(libraryField).toHaveValue('Keep this draft')
      expect(await libraryField.evaluate((el: HTMLTextAreaElement) => [el.selectionStart, el.selectionEnd])).toEqual([5, 9])
      expect(await page.evaluate(() => window.yogurt.nav.current())).toBe('/chat')
    }
  } finally { await app.close() }
})
