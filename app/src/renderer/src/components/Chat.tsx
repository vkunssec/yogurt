import { InlineError } from './InlineError'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LibrarySource } from '../../../shared/types'
import { t } from '../../../shared/i18n'
import { AskRecordingWait } from '../askAvailability'
import { setToastDialog } from './TrashToast'
import { AskConversation } from './AskConversation'
import { AskDock } from './AskDock'
import type { ContextTarget } from '../../../shared/askContext'
import { motion as timing } from '../motion'
import { rememberScrollPositions } from '../useScrollMemory'

/** The existing panel shell; its conversation and composer are shared with the Ask page. */
export function Ask({ context, recording, anchor, onSource }: { context: ContextTarget | null; recording: boolean; anchor: HTMLElement | null; onSource: (s: LibrarySource, match?: string) => void }) {
  const [open, setOpen] = useState(false)
  const [conversationId, setConversationId] = useState<string>()
  const [conversationVersion, setConversationVersion] = useState(0)
  const [fieldText, setFieldText] = useState('')
  const [fieldScope, setFieldScope] = useState(context)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState(false)
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 999px)').matches)
  const key = context ? `${context.kind}:${context.id}` : 'all'
  const waitReason = useContext(AskRecordingWait) ? t('Available after recording') : undefined
  const fieldForm = useRef<HTMLFormElement>(null)
  const panel = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const contents = useRef<HTMLDivElement>(null)
  const animations = useRef<Animation[]>([])
  const animateOpen = useRef(false)
  const closing = useRef(false)
  // A mouse close puts the field back to its bubble; a keyboard close keeps the caret in it.
  const pointerClose = useRef(false)
  useEffect(() => { setOpen(false); setConversationId(undefined); closing.current = false; setFieldText(''); setFieldScope(context); setSendError(false) }, [key])
  useLayoutEffect(() => { if (!open) setToastDialog(null) }, [open, key])
  useEffect(() => {
    const media = window.matchMedia('(max-width: 999px)')
    const change = () => setNarrow(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  // Asking about one meeting reads it in ahead while the person types, as the old panel did on opening.
  const warm = () => { if (fieldScope?.kind === 'meeting' && !waitReason) void window.yogurt.conversations.current([fieldScope]).then(window.yogurt.conversations.warm).catch(() => {}) }
  const sendFromField = async () => {
    const text = fieldText.trim()
    if (!text || sending || waitReason) return
    setSending(true); setSendError(false)
    try {
      const cid = await window.yogurt.conversations.current(fieldScope ? [fieldScope] : [], true)
      if (!await window.yogurt.conversations.ask(cid, text)) throw new Error('Question was not saved')
      setConversationId(cid); animateOpen.current = true; setOpen(true)
    } catch { setSendError(true) }
    finally { setSending(false) }
  }
  // Ask grows out of its button and folds back into it. The surface clips its own full-size conversation as its border moves.
  const morph = (expand: boolean, animate = true) => {
    const shell = surface.current, body = contents.current, dialog = panel.current, button = fieldForm.current
    if (!shell || !body || !dialog || !button) return
    setToastDialog(dialog, expand && !narrow, animate)
    const running = animations.current.some(animation => animation.playState === 'running')
    const style = getComputedStyle(shell)
    // Computed radii retain values like 999px; animate the radius the box can actually paint.
    const interrupted = running ? { '--ask-left': style.left, '--ask-top': style.top, width: style.width, height: style.height, borderRadius: `${Math.min(parseFloat(style.borderRadius), parseFloat(style.width) / 2, parseFloat(style.height) / 2)}px` } : undefined
    const was = { shell: style.opacity,
      dialog: getComputedStyle(dialog).opacity, body: getComputedStyle(body).opacity, button: getComputedStyle(button).opacity }
    animations.current.forEach(animation => animation.cancel()); animations.current = []
    shell.style.overflow = ''
    if (!animate) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const fade = dialog.animate([{ opacity: running ? was.dialog : expand ? 0 : 1 }, { opacity: expand ? 1 : 0 }],
        { duration: timing.micro, easing: timing.ease, fill: 'both' })
      animations.current = [fade]
      return fade
    }
    const from = button.getBoundingClientRect(), to = dialog.getBoundingClientRect()
    const buttonRadius = Math.min(parseFloat(getComputedStyle(button).borderRadius), from.width / 2, from.height / 2)
    const collapsed = { '--ask-left': `${from.x - to.x - 1}px`, '--ask-top': `${from.y - to.y - 1}px`, width: `${from.width}px`, height: `${from.height}px`, borderRadius: `${buttonRadius}px` }
    const expanded = { '--ask-left': '-1px', '--ask-top': '-1px', width: 'calc(100% + 2px)', height: 'calc(100% + 2px)', borderRadius: '12px' }
    shell.style.overflow = 'clip'
    const duration = expand ? timing.base : timing.askExit, easing = timing.ease, handoff = timing.micro
    const shape = shell.animate([
      interrupted ?? (expand ? collapsed : expanded),
      expand ? expanded : collapsed,
    ], { duration, easing, fill: 'both' })
    const content = body.animate([{ opacity: running ? was.body : expand ? 0 : 1 }, { opacity: expand ? 1 : 0 }],
      { duration: timing.micro, easing, fill: 'both' })
    // opening: the button fades as the surface appears over it; closing: the surface fades as it lands on the button
    const trade = { duration: handoff, delay: expand ? 0 : duration - handoff, easing, fill: 'both' as const }
    const cover = shell.animate([{ opacity: running ? was.shell : expand ? 0 : 1 }, { opacity: expand ? 1 : 0 }], trade)
    const label = button.animate([{ opacity: running ? was.button : expand ? 1 : 0 }, { opacity: expand ? 0 : 1 }], trade)
    animations.current = [shape, content, cover, label]
    if (expand) void shape.finished.then(() => {
      if (animations.current.includes(shape)) shell.style.overflow = ''
    }, () => {})
    return shape
  }
  useEffect(() => () => animations.current.forEach((animation) => animation.cancel()), [])
  useLayoutEffect(() => {
    if (!open || !anchor || !panel.current) return
    if (closing.current) {
      // A breakpoint change during exit must finish closing before changing the dialog mode.
      animations.current.forEach(animation => animation.finish())
      return
    }
    const dialog = panel.current
    const footer = anchor.parentElement?.querySelector<HTMLElement>('.note-footer')
    const position = () => {
      const bounds = anchor.getBoundingClientRect()
      const dock = footer?.querySelector<HTMLElement>('.transcript-player-dock')
      let bottom = innerHeight - (fieldForm.current?.getBoundingClientRect().bottom ?? innerHeight - 18)
      if (dock) {
        const player = dock.getBoundingClientRect(), pane = footer!.getBoundingClientRect(), chat = dialog.getBoundingClientRect()
        const space = (getComputedStyle(dialog).direction === 'rtl' ? pane.right - chat.right : chat.left - pane.left) - 12
        if (space >= player.width + 16) {
          dock.style.setProperty('--player-chat-start', `${Math.min((pane.width - player.width) / 2, space - player.width)}px`)
          bottom = innerHeight - player.bottom
        } else {
          // At narrow widths the full controls cannot sit side by side; keep a gap above the player.
          dock.style.removeProperty('--player-chat-start')
          bottom = innerHeight - player.top + 12
        }
      }
      dialog.style.setProperty('--chat-bottom', `${bottom}px`)
      // Meetings and folders sit beside the agenda: line the panel up with the page's edge, not the window's. A note fills the window.
      if (context?.kind !== 'meeting') dialog.style.insetInlineEnd = `${(getComputedStyle(dialog).direction === 'rtl' ? bounds.left : innerWidth - bounds.right) + 24}px`
      // Reminders and download notices must not push Ask over the recording controls.
      dialog.style.setProperty('--chat-height', `${Math.max(0, innerHeight - bottom - bounds.top - 12)}px`)
    }
    // Native modal behavior makes the covered note inert at narrow widths; desktop stays editable.
    if (narrow) dialog.showModal(); else dialog.show()
    position()
    dialog.querySelector('textarea')?.focus({ preventScroll: true })
    morph(true, animateOpen.current)
    animateOpen.current = false
    const observer = new ResizeObserver(position)
    observer.observe(anchor)
    // The player can appear or change rows while chat is open.
    const playerObserver = new MutationObserver(position)
    if (footer) playerObserver.observe(footer, { attributes: true, attributeFilter: ['style'] })
    window.addEventListener('resize', position)
    return () => {
      observer.disconnect(); playerObserver.disconnect(); window.removeEventListener('resize', position)
      footer?.querySelector<HTMLElement>('.transcript-player-dock')?.style.removeProperty('--player-chat-start')
      setToastDialog(null); dialog.close()
    }
  }, [open, narrow, anchor])
  const close = (animate = true) => {
    if (closing.current) return
    closing.current = true
    const exit = morph(false, animate)
    const done = () => {
      if (!closing.current) return
      closing.current = false
      setToastDialog(null)
      panel.current?.close(); setOpen(false)
      setConversationId(undefined); setFieldText(''); setFieldScope(context)
      const field = fieldForm.current?.querySelector('textarea')
      // Closing a <dialog> hands focus back to the field by itself, so a mouse close takes it away again.
      if (pointerClose.current) field?.blur()
      else field?.focus({ preventScroll: true })
    }
    if (exit) void exit.finished.then(done, () => {})
    else done()
  }

  const conversation = open && <dialog id="meeting-chat" ref={panel} data-testid="chat-panel" className="chat-panel no-drag"
    aria-labelledby="meeting-chat-title" aria-modal={narrow || undefined}
    onPointerDown={() => { pointerClose.current = true }}
    onKeyDownCapture={() => { pointerClose.current = false }}
    onKeyDown={event => { if (event.key === 'Escape' && !event.defaultPrevented && !panel.current?.querySelector('.citation-card:not([data-ending-style])') && !(event.target as HTMLElement).closest('[role="alertdialog"], [role="dialog"], [role="menu"]')) { event.preventDefault(); event.stopPropagation(); close() } }}
    onCancel={event => { event.preventDefault(); close() }}>
    <div className="chat-panel-viewport">
      <div ref={surface} className="chat-morph-surface">
        <div ref={contents} className="chat-panel-contents">
          <AskConversation key={`${key}/${conversationVersion}`} id={conversationId ?? ''} panel recording={recording} onSelect={next => { setConversationId(next); setConversationVersion(version => version + 1) }} onClose={() => close()}
            onExpand={conversationId ? () => { rememberScrollPositions(); close(false); window.yogurt.nav.go(`/chat/${conversationId}`) } : undefined}
            onDeleted={() => { close(false); setConversationId(undefined); window.yogurt.nav.go('/chat') }}
            onSource={(source, match) => { close(false); onSource(source, match) }} />
        </div>
      </div>
    </div>
  </dialog>
  return <>
    <div className="ask-dock" data-testid="ask-dock" data-open={open || undefined} data-filled={!!fieldText || undefined}>
      {sendError && <InlineError testId="ask-dock-error"><span>{t("Couldn't load this conversation.")}</span>
        <button className="workspace-button" onClick={() => void sendFromField()}>{t('Try again')}</button>
      </InlineError>}
      <AskDock formRef={fieldForm} text={fieldText} onText={setFieldText} scope={fieldScope} onScope={setFieldScope} screen={context} busy={sending} waitReason={waitReason} onWarm={warm} onSend={() => void sendFromField()} />
    </div>
    {anchor && createPortal(conversation, anchor)}
  </>
}
