export type MsRange = readonly [min: number, max: number]

export interface Config {
  databaseUrl: string
  partnerApiKey: string
  gatewayFastMs: MsRange
  gatewaySlowMs: MsRange
}

function parseMsRange(name: string, value: string): MsRange {
  const match = /^(\d+)-(\d+)$/.exec(value)
  const min = Number(match?.[1])
  const max = Number(match?.[2])
  if (!match || min > max) {
    throw new Error(`${name} deve ter o formato min-max, em milissegundos`)
  }
  return [min, max]
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL não foi definida')
  const gateway = env.NODE_ENV === 'test' ? env : {}
  return {
    databaseUrl: env.DATABASE_URL,
    partnerApiKey: env.PARTNER_API_KEY || 'catraca-parceiro-dev',
    gatewayFastMs: parseMsRange('GATEWAY_FAST_MS', gateway.GATEWAY_FAST_MS ?? '2000-4000'),
    gatewaySlowMs: parseMsRange('GATEWAY_SLOW_MS', gateway.GATEWAY_SLOW_MS ?? '31000-38000'),
  }
}
