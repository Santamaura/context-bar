// Test fixtures stub only the fields the mod reads; the full engine types are not needed here.
// @ts-nocheck
import { expect, test } from 'claude-code/testing'

const BAND = {
  plugin: 'context-bar',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false },
} as const

const usage = (tokens: number) => ({
  value: {
    startedAt: 0,
    rateLimits: [],
    context: {
      tokens,
      window: 200_000,
      percent: Math.round((tokens / 200_000) * 100),
      breakdown: { autoCompactThreshold: 160_000, isAutoCompactEnabled: true, totalTokens: tokens },
    },
  },
})

test('the bar shows fill and the auto-compact point, then compaction', async ($, on) => {
  let tokens = 84_000
  let toasts: string[] = []
  on('session.usage', () => usage(tokens))
  on('ui.toast', (_, e: any) => {
    toasts.push(String(e.text ?? e))
    return { value: undefined }
  })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  on('ui.status', () => ({ value: undefined }))
  on('session.surfaces', () => ({ value: [] }))   // Cowork: nothing attached draws the band
  on('clock.now', () => ({ value: 1_790_000_000_000 }))
  on('session.compact', () => ({ messages: [{ role: 'user', text: 'summary', toolUses: [] }] as any, tokensBefore: 150_000, tokensAfter: 20_000 }))

  await $.session.measure({ context: { tokens, window: 200_000 }, rateLimits: [], changed: ['context'] })
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const line = await ui.find({ type: 'Text', text: /auto-compacts at 160K/ })
  expect(line?.text).toContain('42% · 84K / 200K')
  await ui.unmount()

  tokens = 150_000
  await $.session.measure({ context: { tokens, window: 200_000 }, rateLimits: [], changed: ['context'] })
  expect(toasts.some(t => /auto-compact/.test(t))).toBe(true)

  const sent: any = await $.prompt.submit({ text: 'next task' })
  expect(sent.text).toBe('next task')
  expect(sent.context.join('\n')).toContain('/session-handoff:handoff')
  expect(sent.context.join('\n')).toContain('75% · 150K / 200K · auto-compacts at 160K')
  expect(sent.context.join('\n')).toMatch(/█{23}░┃░{5}/)

  await $.session.compact({ trigger: 'auto', messages: [{ role: 'user', text: 'hi', toolUses: [] }] } as any)
  expect(toasts.some(t => /Compacted 150K → 20K/.test(t))).toBe(true)
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /last compacted/ }))?.text).toContain('150K → 20K')
  await ui.unmount()

  const after: any = await $.prompt.submit({ text: 'and then' })
  expect(after.context.join('\n')).toContain('compacted at')
  expect(after.context.join('\n')).not.toContain('/session-handoff:handoff')
  const again: any = await $.prompt.submit({ text: 'once more' })
  expect(again.context.join('\n')).not.toContain('compacted at')
})

test('no reply footer where an attached surface already shows the band', async ($, on) => {
  let attached: string[] = ['desktop']
  let statusCalls = 0
  on('session.usage', () => usage(84_000))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => {
    statusCalls += 1
    return { value: undefined }
  })
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.surfaces', () => ({ value: attached }))
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))

  await $.session.measure({ context: { tokens: 84_000, window: 200_000 }, rateLimits: [], changed: ['context'] })

  // Before any band is drawn, the footer is still sent (the band may never show).
  const first: any = await $.prompt.submit({ text: 'one' })
  expect((first.context ?? []).join('\n')).toContain('42% · 84K / 200K')

  // Claude Code desktop draws the band: the footer would only repeat it.
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /auto-compacts at 160K/ }))?.text).toContain('42%')
  await ui.unmount()
  const second: any = await $.prompt.submit({ text: 'two' })
  expect((second.context ?? []).join('\n')).not.toContain('[context-bar] End your reply')

  // The person collapses the band: the footer comes back.
  ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, isCollapsed: true }, surface: 'desktop' })
  await ui.unmount()
  const third: any = await $.prompt.submit({ text: 'three' })
  expect((third.context ?? []).join('\n')).toContain('42% · 84K / 200K')

  // Only a phone is attached now, and it has not drawn the band: footer stays.
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.unmount()
  attached = ['mobile']
  const fourth: any = await $.prompt.submit({ text: 'four' })
  expect((fourth.context ?? []).join('\n')).toContain('42% · 84K / 200K')

  // No duplicate status-line entry any more.
  expect(statusCalls).toBe(0)
})
