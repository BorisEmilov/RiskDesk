// What it is: the definition of the 10 rule detectors and their default parameters.
// Connection: AuthService and the seed create each operator's initial configuration from here;
// DetectorsController returns it to the dashboard (which renders the form without knowing the detectors);
// DetectorConfig uses it as the default value of each parameter.
import type { AlertCategory, DetectorType, Severity } from '../domain/enums.js'

export interface ParameterDefinition {
  key: string
  label: string
  default: number
  unit: string
}

export interface DetectorDefinition {
  type: DetectorType
  name: string
  description: string
  category: AlertCategory
  defaultSeverity: Severity
  defaultRiskPoints: number
  defaultCooldownHours: number
  parameters: readonly ParameterDefinition[]
}

export interface DefaultDetectorSetting {
  operatorId: string
  detector: DetectorType
  isEnabled: boolean
  severity: Severity
  riskPoints: number
  cooldownHours: number
  parameters: Record<string, number>
}

const p = (key: string, label: string, def: number, unit: string): ParameterDefinition => ({
  key,
  label,
  default: def,
  unit,
})

export class DetectorCatalog {
  static readonly all: readonly DetectorDefinition[] = [
    {
      type: 'MultiAccount',
      name: 'Multi-account',
      description: 'Accounts that share a device, payment method or email (and optionally IP).',
      category: 'Fraud',
      defaultSeverity: 'High',
      defaultRiskPoints: 30,
      defaultCooldownHours: 72,
      parameters: [
        p('minLinkedAccounts', 'Minimum linked accounts', 1, 'accounts'),
        p('includeIp', 'Count shared IP (0/1)', 0, '0/1'),
      ],
    },
    {
      type: 'BonusAbuse',
      name: 'Bonus abuse',
      description:
        'The same bonus claimed by linked accounts, or a withdrawal shortly after claiming a bonus.',
      category: 'Fraud',
      defaultSeverity: 'Medium',
      defaultRiskPoints: 25,
      defaultCooldownHours: 48,
      parameters: [
        p('hoursAfterBonus', 'Suspicious withdrawal if it happens within', 48, 'hours'),
        p('minLinkedClaims', 'Linked accounts with the same bonus', 1, 'accounts'),
      ],
    },
    {
      type: 'PaymentVelocity',
      name: 'Payment method velocity',
      description:
        'Many different cards in 24 h or many deposits in one hour (stolen cards, card testing).',
      category: 'Fraud',
      defaultSeverity: 'High',
      defaultRiskPoints: 30,
      defaultCooldownHours: 24,
      parameters: [
        p('maxPaymentMethods24h', 'Distinct payment methods in 24 h', 3, 'methods'),
        p('maxDepositsPerHour', 'Deposits in 1 hour', 5, 'deposits'),
      ],
    },
    {
      type: 'AccountTakeover',
      name: 'Account takeover',
      description: 'Login from a different country than the last login within a short time.',
      category: 'Fraud',
      defaultSeverity: 'High',
      defaultRiskPoints: 30,
      defaultCooldownHours: 12,
      parameters: [p('windowHours', 'Window between logins', 2, 'hours')],
    },
    {
      type: 'DepositWithdrawNoPlay',
      name: 'Deposit and withdrawal without play',
      description: 'Withdrawal after wagering only a small part of the deposited amount (possible laundering).',
      category: 'Aml',
      defaultSeverity: 'High',
      defaultRiskPoints: 35,
      defaultCooldownHours: 72,
      parameters: [
        p('windowDays', 'Window', 7, 'days'),
        p('minDeposits', 'Minimum deposits in the window', 500, 'EUR'),
        p('minWagerRatio', 'Minimum wagered over deposited', 50, '%'),
      ],
    },
    {
      type: 'Structuring',
      name: 'Structuring',
      description: 'Several deposits just below the due diligence threshold.',
      category: 'Aml',
      defaultSeverity: 'High',
      defaultRiskPoints: 35,
      defaultCooldownHours: 72,
      parameters: [
        p('threshold', 'Due diligence threshold', 2000, 'EUR'),
        p('bandPercent', 'Margin below the threshold', 10, '%'),
        p('minCount', 'Deposits in the band', 3, 'deposits'),
        p('windowDays', 'Window', 7, 'days'),
      ],
    },
    {
      type: 'LargeTransaction',
      name: 'Large transaction',
      description: 'Deposit or withdrawal equal to or above the threshold.',
      category: 'Aml',
      defaultSeverity: 'Medium',
      defaultRiskPoints: 15,
      defaultCooldownHours: 24,
      parameters: [p('threshold', 'Threshold', 2000, 'EUR')],
    },
    {
      type: 'SanctionsScreening',
      name: 'Sanctions and PEP screening',
      description: "Player's name similar to an entry on the watchlist.",
      category: 'Compliance',
      defaultSeverity: 'Critical',
      defaultRiskPoints: 60,
      defaultCooldownHours: 720,
      parameters: [p('minSimilarity', 'Minimum similarity', 85, '%')],
    },
    {
      type: 'SelfExclusionBreach',
      name: 'Self-exclusion breach',
      description: 'A self-excluded player logs in, deposits or bets.',
      category: 'Compliance',
      defaultSeverity: 'Critical',
      defaultRiskPoints: 50,
      defaultCooldownHours: 24,
      parameters: [],
    },
    {
      type: 'LossChasing',
      name: 'Loss chasing',
      description: 'Many deposits in 24 h together with high net losses.',
      category: 'ResponsibleGambling',
      defaultSeverity: 'Medium',
      defaultRiskPoints: 20,
      defaultCooldownHours: 24,
      parameters: [
        p('minDeposits24h', 'Deposits in 24 h', 4, 'deposits'),
        p('minNetLoss24h', 'Net loss in 24 h', 500, 'EUR'),
      ],
    },
  ]

  static get(type: DetectorType): DetectorDefinition {
    const def = DetectorCatalog.all.find((d) => d.type === type)
    if (!def) throw new Error(`Detector without definition: ${type}`)
    return def
  }

  static defaultParameters(def: DetectorDefinition): Record<string, number> {
    return Object.fromEntries(def.parameters.map((x) => [x.key, x.default]))
  }

  static defaultSettings(operatorId: string): DefaultDetectorSetting[] {
    return DetectorCatalog.all.map((d) => ({
      operatorId,
      detector: d.type,
      isEnabled: true,
      severity: d.defaultSeverity,
      riskPoints: d.defaultRiskPoints,
      cooldownHours: d.defaultCooldownHours,
      parameters: DetectorCatalog.defaultParameters(d),
    }))
  }
}
