import type { Db } from '../../db/pool.ts'
import { formatReais } from '../events/format.ts'
import { html, type Html } from '../web/html.ts'
import { readPanel } from './panel.ts'

export async function panelSection(db: Db, eventId: string): Promise<Html | false> {
  const panel = await readPanel(db, eventId)
  if (!panel) return false
  return html`<h2>Painel</h2>
<dl>
<dt>Confirmados</dt><dd>${panel.confirmed}</dd>
<dt>Pendentes</dt><dd>${panel.pending}</dd>
<dt>Check-ins</dt><dd>${panel.checkedIn}</dd>
<dt>Vagas disponíveis</dt><dd>${panel.availableSeats}</dd>
<dt>Receita</dt><dd>${formatReais(panel.revenueCents)}</dd>
<dt>Estornados</dt><dd>${panel.refunded}</dd>
</dl>`
}
