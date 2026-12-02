// What it is: the effective configuration of each detector (database + default values), cached.
// Connection: DetectionEngine reads it for every event; DetectorsController calls invalidate() on save.
// The cache lives in the process memory for 30 s: the processor needs it for every event and it
// rarely changes. If the API and the worker are separate processes, the worker sees the change in <= 30 s.
import type { DetectorType, Severity } from '../domain/enums.js'
import type { Database } from '../infrastructure/database.js'
import { type DetectorDefinition, DetectorCatalog } from './DetectorCatalog.js'

export class DetectorConfig {
  constructor(
    readonly definition: DetectorDefinition,
    readonly isEnabled: boolean,
    readonly severity: Severity,
    readonly riskPoints: number,
    readonly cooldownHours: number,
    private readonly parameters: Readonly<Record<string, number>>,
  ) {}

  /** Configured value of the parameter, or its default value. */
  get(key: string): number {
    const value = this.parameters[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    const def = this.definition.parameters.find((p) => p.key === key)
    if (!def) throw new Error(`Detector ${this.definition.type} has no parameter ${key}`)
    return def.default
  }

  static defaults(definition: DetectorDefinition): DetectorConfig {
    return new DetectorConfig(
      definition,
      true,
      definition.defaultSeverity,
      definition.defaultRiskPoints,
      definition.defaultCooldownHours,
      {},
    )
  }
}

export type DetectorConfigMap = ReadonlyMap<DetectorType, DetectorConfig>

export class DetectorSettingsProvider {
  private static readonly TTL_MS = 30_000
  private readonly cache = new Map<string, { expires: number; value: Promise<DetectorConfigMap> }>()

  constructor(private readonly db: Database) {}

  get(operatorId: string): Promise<DetectorConfigMap> {
    const hit = this.cache.get(operatorId)
    if (hit && hit.expires > Date.now()) return hit.value

    // We cache the PROMISE: if 50 events arrive at once, only one query is made
    const value = this.load(operatorId)
    this.cache.set(operatorId, { expires: Date.now() + DetectorSettingsProvider.TTL_MS, value })
    value.catch(() => this.cache.delete(operatorId)) // a failure is not cached
    return value
  }

  invalidate(operatorId: string) {
    this.cache.delete(operatorId)
  }

  private async load(operatorId: string): Promise<DetectorConfigMap> {
    const rows = await this.db.client.detectorSetting.findMany({ where: { operatorId } })
    const byType = new Map(rows.map((r) => [r.detector, r]))
    const map = new Map<DetectorType, DetectorConfig>()
    for (const def of DetectorCatalog.all) {
      const s = byType.get(def.type)
      map.set(
        def.type,
        s
          ? new DetectorConfig(
              def,
              s.isEnabled,
              s.severity,
              s.riskPoints,
              s.cooldownHours,
              DetectorSettingsProvider.toParams(s.parameters),
            )
          : DetectorConfig.defaults(def),
      )
    }
    return map
  }

  /** The database JSON is "unknown" until we check it: we only accept numbers. */
  private static toParams(json: unknown): Record<string, number> {
    if (!json || typeof json !== 'object' || Array.isArray(json)) return {}
    return Object.fromEntries(Object.entries(json).filter(([, v]) => typeof v === 'number')) as Record<
      string,
      number
    >
  }
}
