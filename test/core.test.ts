import { describe, expect, it } from 'vitest'
import { createLogger, type Context, type LogEvent, type LoggerConfig, type Transport } from '../src/index'

function setup(overrides: Partial<LoggerConfig> = {}) {
  const events: LogEvent[] = []
  const transport: Transport = { send: e => void events.push(e), flush: async () => {} }
  const log = createLogger({ app: 'test-app', env: 'dev', version: '0.0.0', platform: 'script', transport, ...overrides })
  return { log, events }
}

describe('createLogger', () => {
  it('fills the schema fields', () => {
    const { log, events } = setup()
    log.info('room.created', 'ok', { attrs: { rooms: 3 } })
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      level: 'info',
      event: 'room.created',
      msg: 'ok',
      app: 'test-app',
      env: 'dev',
      version: '0.0.0',
      platform: 'script',
      source: 'server',
      schema: 1,
      sample_rate: 1,
      attrs: { rooms: 3 },
    })
    expect(Number.isNaN(Date.parse(events[0]!._time))).toBe(false)
  })

  it('filters by minLevel', () => {
    const { log, events } = setup({ minLevel: 'warn' })
    log.info('a')
    log.warn('b')
    expect(events.map(e => e.event)).toEqual(['b'])
  })

  it('drops a level sampled at 0 and keeps whole sessions at partial rates', () => {
    const off = setup({ sample: { info: 0 } })
    off.log.info('a')
    off.log.error('b')
    expect(off.events.map(e => e.event)).toEqual(['b'])

    const half = setup({ sample: { info: 0.5 } })
    const session = half.log.child({ session_id: 's_fixed' })
    for (let i = 0; i < 20; i++) session.info('tick')
    expect([0, 20]).toContain(half.events.length)
  })

  it('sends an error once per dedupe window', () => {
    const { log, events } = setup()
    const err = new Error('boom')
    log.error('job.failed', err)
    log.error('job.failed', err)
    expect(events).toHaveLength(1)
    expect(events[0]!.err_fp).toMatch(/^[0-9a-f]{8}$/)
  })

  it('child loggers add context', () => {
    const { log, events } = setup()
    log.child({ route: '/rooms/:id' }).warn('room.slow')
    expect(events[0]!.route).toBe('/rooms/:id')
  })

  it('redacts strings and drops fields outside the schema', () => {
    const { log, events } = setup()
    const extra = { attrs: { phone: '0912345678' }, password: 'hunter2' } as unknown as Context
    log.info('user.contacted', 'mail nhat@example.com', extra)
    expect(events[0]!.msg).toBe('mail [email]')
    expect(events[0]!.attrs).toEqual({ phone: '[phone]' })
    expect(events[0]).not.toHaveProperty('password')
  })

  it('never throws when the transport throws', () => {
    const transport: Transport = {
      send: () => {
        throw new Error('transport down')
      },
      flush: async () => {},
    }
    const log = createLogger({ app: 'x', env: 'dev', version: '0', platform: 'script', transport })
    expect(() => log.error('x', new Error('y'))).not.toThrow()
  })
})

describe('axiomTransport', () => {
  it('posts to the edge ingest endpoint', async () => {
    const { axiomTransport } = await import('../src/server')
    const urls: string[] = []
    const t = axiomTransport({
      token: 't',
      dataset: 'logs-dev',
      fetch: async input => {
        urls.push(String(input))
        return new Response('{}')
      },
    })
    const log = createLogger({ app: 'a', env: 'dev', version: '0', platform: 'script', transport: t })
    log.info('x')
    await log.flush()
    expect(urls).toEqual(['https://us-east-1.aws.edge.axiom.co/v1/ingest/logs-dev'])
  })
})
