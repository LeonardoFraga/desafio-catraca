export interface Charge {
  outcome: 'approved' | 'declined'
  speed: 'fast' | 'slow'
}

const chargeByEnding: Record<string, Charge> = {
  '0001': { outcome: 'approved', speed: 'fast' },
  '0002': { outcome: 'declined', speed: 'fast' },
  '0003': { outcome: 'approved', speed: 'slow' },
  '0004': { outcome: 'declined', speed: 'slow' },
}

export function parseCard(value: unknown): Charge | null {
  if (typeof value !== 'string' || !/^[0-9]{16}$/.test(value)) return null
  return chargeByEnding[value.slice(-4)] ?? { outcome: 'declined', speed: 'fast' }
}
