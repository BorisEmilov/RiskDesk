// What it is: the 10 rule detectors (fraud, AML, compliance and responsible gambling).
// Connection: RULE_DETECTORS registers them; DetectionEngine runs them and AlertService turns each
// Finding into an alert. Adding a detector = writing a class and adding it to the array
// (open/closed principle: the engine does not change).
import type { EventType } from '../domain/enums.js'
import {
  type DetectionContext,
  type Detector,
  type Finding,
  type WatchlistCandidate,
  daysAgo,
  hoursAgo,
  round1,
} from './DetectionContext.js'
import type { DetectorConfig } from './DetectorSettingsProvider.js'
import { IdentifierTracker } from './Linking.js'
import { NameMatcher } from './NameMatcher.js'

const fmt = (n: number) => n.toFixed(0)

export class MultiAccountDetector implements Detector {
  readonly type = 'MultiAccount' as const
  handles = (t: EventType) => t === 'Registration' || t === 'Login' || t === 'Deposit'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const includeIp = cfg.get('includeIp') >= 1
    const keys = IdentifierTracker.extract(ctx.event, ctx.player).filter((k) => includeIp || k.type !== 'Ip')
    const linked = await ctx.data.findLinked(keys)
    if (linked.length === 0 || linked.length < cfg.get('minLinkedAccounts')) return null

    return {
      title: `Linked to ${linked.length} account(s) through shared identifiers`,
      evidence: {
        linkedAccounts: linked.map((l) => l.externalId),
        sharedIdentifiers: [...new Set(linked.flatMap((l) => l.shared))],
      },
    }
  }
}

export class BonusAbuseDetector implements Detector {
  readonly type = 'BonusAbuse' as const
  handles = (t: EventType) => t === 'BonusClaim' || t === 'Withdrawal'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const ev = ctx.event
    if (ev.type === 'BonusClaim' && ev.bonusCode) {
      const linked = await ctx.data.findLinked(await ctx.data.strongIdentifiers())
      if (linked.length === 0) return null
      const claimers = await ctx.data.countClaimers(
        linked.map((l) => l.playerId),
        ev.bonusCode,
      )
      if (claimers === 0 || claimers < cfg.get('minLinkedClaims')) return null
      return {
        title: `Bonus ${ev.bonusCode} also claimed by ${claimers} linked account(s)`,
        evidence: {
          bonusCode: ev.bonusCode,
          linkedAccounts: linked.map((l) => l.externalId),
          linkedClaimers: claimers,
        },
      }
    }

    if (ev.type === 'Withdrawal') {
      const lastBonus = await ctx.data.lastEvent('BonusClaim', hoursAgo(ctx.now, cfg.get('hoursAfterBonus')))
      if (!lastBonus) return null
      const elapsed = round1((ctx.now.getTime() - lastBonus.occurredAt.getTime()) / 3_600_000)
      return {
        title: `Withdrawal ${elapsed} h after claiming bonus ${lastBonus.bonusCode ?? ''}`.trim(),
        evidence: { bonusCode: lastBonus.bonusCode, hoursSinceBonus: elapsed, withdrawalAmount: ev.amount },
      }
    }
    return null
  }
}

export class PaymentVelocityDetector implements Detector {
  readonly type = 'PaymentVelocity' as const
  handles = (t: EventType) => t === 'Deposit'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const methods = await ctx.data.distinctPaymentMethods(hoursAgo(ctx.now, 24))
    const lastHour = await ctx.data.countEvents('Deposit', hoursAgo(ctx.now, 1))
    if (methods < cfg.get('maxPaymentMethods24h') && lastHour < cfg.get('maxDepositsPerHour')) return null
    return {
      title: `${methods} payment methods in 24 h and ${lastHour} deposits in the last hour`,
      evidence: { paymentMethods24h: methods, depositsLastHour: lastHour },
    }
  }
}

export class AccountTakeoverDetector implements Detector {
  readonly type = 'AccountTakeover' as const
  handles = (t: EventType) => t === 'Login'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const { player: p, event: ev } = ctx
    // The engine updates lastLoginCountry AFTER the detectors: here we see the previous login
    if (!ev.country || !p.lastLoginCountry || !p.lastLoginAt) return null
    if (ev.country.toUpperCase() === p.lastLoginCountry.toUpperCase()) return null
    const minutes = Math.round((ctx.now.getTime() - p.lastLoginAt.getTime()) / 60_000)
    if (minutes < 0 || minutes > cfg.get('windowHours') * 60) return null

    return {
      title: `Login from ${ev.country} ${minutes} min after one from ${p.lastLoginCountry}`,
      evidence: {
        previousCountry: p.lastLoginCountry,
        newCountry: ev.country,
        minutesBetween: minutes,
        ip: ev.ip,
        device: ev.deviceId,
      },
    }
  }
}

export class DepositWithdrawNoPlayDetector implements Detector {
  readonly type = 'DepositWithdrawNoPlay' as const
  handles = (t: EventType) => t === 'Withdrawal'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const since = daysAgo(ctx.now, cfg.get('windowDays'))
    const deposited = await ctx.data.sumAmount('Deposit', since)
    if (deposited <= 0 || deposited < cfg.get('minDeposits')) return null
    const wagered = await ctx.data.sumAmount('Bet', since)
    const ratio = round1((wagered / deposited) * 100)
    if (ratio >= cfg.get('minWagerRatio')) return null

    return {
      title: `Withdrawal after wagering only ${ratio} % of the deposited amount`,
      evidence: { deposited, wagered, wagerRatioPercent: ratio, withdrawalAmount: ctx.event.amount },
    }
  }
}

export class StructuringDetector implements Detector {
  readonly type = 'Structuring' as const
  handles = (t: EventType) => t === 'Deposit'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const threshold = cfg.get('threshold')
    const lower = threshold * (1 - cfg.get('bandPercent') / 100)
    const amounts = await ctx.data.amountsBetween(
      'Deposit',
      daysAgo(ctx.now, cfg.get('windowDays')),
      lower,
      threshold,
    )
    if (amounts.length === 0 || amounts.length < cfg.get('minCount')) return null

    return {
      title: `${amounts.length} deposits between ${fmt(lower)} and ${fmt(threshold)} EUR`,
      evidence: { amounts, total: amounts.reduce((a, b) => a + b, 0), threshold },
    }
  }
}

export class LargeTransactionDetector implements Detector {
  readonly type = 'LargeTransaction' as const
  handles = (t: EventType) => t === 'Deposit' || t === 'Withdrawal'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const amount = ctx.event.amount ?? 0
    const threshold = cfg.get('threshold')
    if (amount < threshold) return null
    const kind = ctx.event.type === 'Deposit' ? 'Deposit' : 'Withdrawal'
    return {
      title: `${kind} of ${amount.toFixed(2)} ${ctx.event.currency ?? 'EUR'} (threshold ${fmt(threshold)})`,
      evidence: { amount, type: ctx.event.type, kycStatus: ctx.player.kycStatus },
    }
  }
}

export class SanctionsScreeningDetector implements Detector {
  readonly type = 'SanctionsScreening' as const
  handles = (t: EventType) => t === 'Registration'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    if (!ctx.player.fullName?.trim()) return null
    const name = NameMatcher.normalize(ctx.player.fullName)

    let best: { entry: WatchlistCandidate; score: number } | null = null
    for (const entry of await ctx.data.watchlist()) {
      const score = NameMatcher.similarity(name, entry.normalizedName)
      if (!best || score > best.score) best = { entry, score }
    }
    if (!best || best.score * 100 < cfg.get('minSimilarity')) return null

    const percent = round1(best.score * 100)
    return {
      title: `${percent} % match with ${best.entry.fullName} (${best.entry.category})`,
      evidence: {
        playerName: ctx.player.fullName,
        matchedName: best.entry.fullName,
        category: best.entry.category,
        source: best.entry.source,
        similarityPercent: percent,
      },
    }
  }
}

export class SelfExclusionBreachDetector implements Detector {
  readonly type = 'SelfExclusionBreach' as const
  handles = (t: EventType) => t === 'Login' || t === 'Deposit' || t === 'Bet'

  async evaluate(ctx: DetectionContext): Promise<Finding | null> {
    if (ctx.player.status !== 'SelfExcluded') return null
    return {
      title: `Self-excluded player performed: ${ctx.event.type}`,
      evidence: { eventType: ctx.event.type, amount: ctx.event.amount },
    }
  }
}

export class LossChasingDetector implements Detector {
  readonly type = 'LossChasing' as const
  handles = (t: EventType) => t === 'Deposit'

  async evaluate(ctx: DetectionContext, cfg: DetectorConfig): Promise<Finding | null> {
    const since = hoursAgo(ctx.now, 24)
    const deposits = await ctx.data.countEvents('Deposit', since)
    if (deposits < cfg.get('minDeposits24h')) return null
    const wagered = await ctx.data.sumAmount('Bet', since)
    const won = await ctx.data.sumAmount('Win', since)
    const netLoss = round1(wagered - won)
    if (netLoss < cfg.get('minNetLoss24h')) return null

    return {
      title: `${deposits} deposits and ${fmt(netLoss)} EUR net loss in 24 h`,
      evidence: { deposits24h: deposits, wagered24h: wagered, won24h: won, netLoss24h: netLoss },
    }
  }
}

/** Registry of the rule detectors. They are stateless classes: one instance for the whole process. */
export const RULE_DETECTORS: readonly Detector[] = [
  new MultiAccountDetector(),
  new BonusAbuseDetector(),
  new PaymentVelocityDetector(),
  new AccountTakeoverDetector(),
  new DepositWithdrawNoPlayDetector(),
  new StructuringDetector(),
  new LargeTransactionDetector(),
  new SanctionsScreeningDetector(),
  new SelfExclusionBreachDetector(),
  new LossChasingDetector(),
]
