import type { KycStatus, PlayerAction, PlayerStatus } from './enums.js'
import { DomainError } from './errors.js'

export interface PlayerState {
  status: PlayerStatus
  kycStatus: KycStatus
  withdrawalsFrozen: boolean
  bonusesBlocked: boolean
}

export class PlayerPolicy {
  static canPlay(p: PlayerState) {
    return p.status === 'Active'
  }

  static canWithdraw(p: PlayerState) {
    return p.status === 'Active' && !p.withdrawalsFrozen && p.kycStatus !== 'Requested'
  }

  static canReceiveBonus(p: PlayerState) {
    return p.status === 'Active' && !p.bonusesBlocked
  }

  static apply(current: PlayerState, action: PlayerAction): PlayerState {
    if (current.status === 'Closed') throw new DomainError('The account is closed: no further actions allowed.')

    const next: PlayerState = {
      status: current.status,
      kycStatus: current.kycStatus,
      withdrawalsFrozen: current.withdrawalsFrozen,
      bonusesBlocked: current.bonusesBlocked,
    }

    switch (action) {
      case 'FreezeWithdrawals':
        next.withdrawalsFrozen = true
        break
      case 'UnfreezeWithdrawals':
        next.withdrawalsFrozen = false
        break
      case 'BlockBonuses':
        next.bonusesBlocked = true
        break
      case 'UnblockBonuses':
        next.bonusesBlocked = false
        break
      case 'RequestKyc':
        next.kycStatus = 'Requested'
        break
      case 'MarkKycVerified':
        next.kycStatus = 'Verified'
        break
      case 'RejectKyc':
        next.kycStatus = 'Rejected'
        break
      case 'Suspend':
        if (current.status === 'SelfExcluded') throw new DomainError('The player is already self-excluded.')
        next.status = 'Suspended'
        break
      case 'Reactivate':
        if (current.status !== 'Suspended')
          throw new DomainError('Only a suspended account can be reactivated (not a self-excluded one).')
        next.status = 'Active'
        break
      case 'SelfExclude':
        next.status = 'SelfExcluded'
        break
      case 'Close':
        next.status = 'Closed'
        next.withdrawalsFrozen = true
        break
      default: {
        // Exhaustiveness check
        const unknownAction: never = action
        throw new DomainError(`Unknown action: ${String(unknownAction)}`)
      }
    }
    return next
  }
}
