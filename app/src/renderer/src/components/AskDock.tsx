import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { Menu } from '@base-ui/react/menu'
import { Tooltip } from '@base-ui/react/tooltip'
import { t } from '../../../shared/i18n'
import type { ContextTarget } from '../../../shared/askContext'
import { attachAskTracer } from '../askTracer'
import { useFolders } from '../folders'
import { keys, onMac } from '../keys'
import { AskBubble, Check, Globe } from './Icons'
import { FolderGlyph } from './FolderAppearance'
import { ContextIcon, chipTitle } from './AskContext'

const valueOf = (scope: ContextTarget | null) => scope ? `${scope.kind}:${scope.id}` : 'all'

/** The floating question field on Meetings, folders and notes: a bubble that opens into a field, with the scope it asks in. */
export function AskDock({ formRef, text, onText, scope, onScope, screen, busy, waitReason, onWarm, onSend }: {
  formRef: RefObject<HTMLFormElement | null>; text: string; onText: (text: string) => void; scope: ContextTarget | null; onScope: (scope: ContextTarget | null) => void
  /** what the screen is about; a meeting screen offers that meeting as a scope */
  screen: ContextTarget | null; busy: boolean; waitReason?: string; onWarm: () => void; onSend: () => void
}) {
  const folders = useFolders()
  // The tracer laps once when attached, so it is attached each time the field opens, like the Ask page's composer.
  const field = useRef<HTMLTextAreaElement>(null)
  const tracer = useRef<ReturnType<typeof attachAskTracer>>(undefined)
  const sync = () => requestAnimationFrame(() => {
    const form = formRef.current
    const opened = !!form && (!!form.closest('[data-filled]') || form.matches(':hover, :focus-within, :has([aria-expanded=true])'))
    if (opened && !tracer.current) tracer.current = attachAskTracer(form!)
    else if (!opened && tracer.current) { tracer.current.dispose(); tracer.current = undefined }
  })
  useEffect(() => { sync() }, [text])
  useEffect(() => () => tracer.current?.dispose(), [])
  const pick = (value: string) => {
    const folder = folders?.find(f => `folder:${f.id}` === value)
    onScope(value === 'all' ? null : value === valueOf(screen) ? screen : folder ? { kind: 'folder', id: folder.id, title: folder.name } : scope)
  }
  const item = (value: string, icon: ReactNode, name: string) => <Menu.RadioItem key={value} value={value} closeOnClick data-testid="ask-dock-option" className="flex items-center gap-2">
    {icon}<span className="flex-1 truncate">{name}</span><Menu.RadioItemIndicator><Check size={14} aria-hidden="true" /></Menu.RadioItemIndicator>
  </Menu.RadioItem>
  return <form ref={formRef} className="ask-box ask-dock-box" title={onMac() ? t('Ask Yogurt (⌘J)') : `${t('Ask Yogurt')} (${keys('⌘J')})`} onSubmit={e => { e.preventDefault(); onSend() }}
    onPointerEnter={sync} onPointerLeave={sync} onFocus={sync} onBlur={sync}>
    <Tooltip.Root disabled={!waitReason}>
      <Tooltip.Trigger render={<div className="ask-dock-field" />} closeOnClick={false}>
        <textarea ref={field} id="ask-question" data-testid="ask-dock-input" rows={1} maxLength={4000} value={text} readOnly={busy || !!waitReason}
          aria-label={t('Ask Yogurt')} aria-description={waitReason} placeholder={t('Ask anything')} onFocus={onWarm} onChange={e => onText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && text.trim() && !waitReason) { e.preventDefault(); onSend() } }} />
      </Tooltip.Trigger>
      {waitReason && <Tooltip.Portal>
        <Tooltip.Positioner positionMethod="fixed" side="top" sideOffset={6} collisionPadding={12} className="z-[80]">
          <Tooltip.Popup role="tooltip" className="rounded-md border border-line bg-float px-2 py-1 text-xs text-ink shadow-[var(--shadow)]">{waitReason}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>}
    </Tooltip.Root>
    <AskBubble className="ask-dock-bubble" size={16} aria-hidden="true" />
    <Menu.Root modal={false}>
      <Menu.Trigger data-testid="ask-dock-scope" className="ask-dock-scope" aria-label={t('Choose meetings or folders')} disabled={busy}>
        {scope ? <ContextIcon target={scope} /> : <Globe size={14} aria-hidden="true" />}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="end" sideOffset={8} className="z-[80]">
          {/* After a pick the question is next, so the keyboard goes back to the field. */}
          <Menu.Popup className="menu-entry" aria-label={t('Choose meetings or folders')} finalFocus={field} onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation() }}>
            <Menu.RadioGroup value={valueOf(scope)} onValueChange={value => pick(String(value))}>
              {screen?.kind === 'meeting' && item(valueOf(screen), <ContextIcon target={screen} />, chipTitle(screen))}
              {item('all', <Globe size={14} aria-hidden="true" />, t('All meetings'))}
              {folders?.map(f => item(`folder:${f.id}`, <FolderGlyph appearance={f} size={14} />, f.name))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  </form>
}
