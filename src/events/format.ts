const timeZone = 'America/Sao_Paulo'
const parts = {
  timeZone,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
} as const
const screenDate = new Intl.DateTimeFormat('pt-BR', parts)
const inputDate = new Intl.DateTimeFormat('sv-SE', parts)
const amount = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

const reaisPattern =
  /^(?:R\$\s*)?(?:(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?|(\d+)\.(\d{1,2}))$/
const localInputPattern = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::00)?$/

export function formatAmount(cents: number): string {
  return amount.format(cents / 100)
}

export function formatReais(cents: number): string {
  return `R$ ${formatAmount(cents)}`
}

export function parseReais(text: string): number | null {
  const match = reaisPattern.exec(text)
  if (!match) return null
  const reais = (match[1] ?? match[3] ?? '').replaceAll('.', '')
  const cents = (match[2] ?? match[4] ?? '').padEnd(2, '0')
  return Number(reais + cents)
}

export function formatDateTime(date: Date): string {
  return screenDate.format(date)
}

export function toLocalInput(date: Date): string {
  return inputDate.format(date).replace(' ', 'T')
}

export function parseLocalInput(text: string): Date | null {
  const local = localInputPattern.exec(text)?.[1]
  if (!local) return null
  // O JavaScript aceita 30 de fevereiro e avança para março.
  const calendar = new Date(`${local}:00Z`)
  if (Number.isNaN(calendar.getTime()) || !calendar.toISOString().startsWith(local)) return null
  return new Date(`${local}:00-03:00`)
}
