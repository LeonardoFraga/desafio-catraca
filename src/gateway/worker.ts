import type { FastifyInstance } from 'fastify'
import { deliverCharge, listDueCharges } from './charges.ts'

const INTERVAL_MS = 250

export async function gatewayWorker(app: FastifyInstance): Promise<void> {
  let stopped = false
  let timer: NodeJS.Timeout | undefined
  let round = Promise.resolve()

  async function deliverDueCharges(): Promise<void> {
    try {
      for (const charge of await listDueCharges(app.db)) {
        if (stopped) return
        try {
          await deliverCharge(app.db, charge)
        } catch (error) {
          app.log.error({ err: error, ticketId: charge.ticketId }, 'Falha ao entregar cobrança')
        }
      }
    } catch (error) {
      app.log.error(error, 'Falha ao buscar cobranças vencidas')
    }
  }

  function scheduleRound(): void {
    timer = setTimeout(() => {
      round = deliverDueCharges().then(() => {
        if (!stopped) scheduleRound()
      })
    }, INTERVAL_MS)
  }

  app.addHook('onReady', async () => scheduleRound())
  app.addHook('onClose', async () => {
    stopped = true
    clearTimeout(timer)
    await round
  })
}
