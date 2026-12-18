# RiskDesk playbooks (example: replace with your real procedures)

## LargeTransaction
- Deposits or withdrawals >= 2000 EUR require source of funds verification if KYC is not Verified.
- Check that the payment method belongs to the player (same name as the account).
- Close as FalsePositive only if KYC is Verified and the amount fits the player's history.

## DepositWithdrawNoPlay
- Typical money-laundering pattern: deposit, little or no play, withdrawal to a different method.
- Freeze withdrawals and request KYC plus source of funds. Escalate if amounts > 5000 EUR in 7 days.

## Structuring
- Several deposits just below the threshold within days. Review the whole 30-day history.
- If confirmed, escalate to the compliance officer: it may require a suspicious activity report.

## MultiAccount
- Accounts sharing device, card or email. Check whether they also share bonus claims.
- Shared IP alone is weak evidence (households, offices, mobile carriers).

## BonusAbuse
- Same bonus claimed by linked accounts, or withdrawal right after a bonus.
- Block bonuses for the linked accounts; close the duplicates according to the terms.

## PaymentVelocity
- Many different cards in 24 h suggests stolen cards or card testing.
- Freeze withdrawals, request proof of card ownership, and notify the payment provider.

## AccountTakeover
- Login from a new country within a short time of the previous one.
- Contact the player through a verified channel; force a password reset; freeze withdrawals meanwhile.

## SanctionsScreening
- Name similar to a sanctions or PEP entry. Never close without comparing date of birth and country.
- A confirmed match must be escalated immediately and the account frozen.

## SelfExclusionBreach
- A self-excluded player must not play. Block the session, review how access was possible, escalate.

## LossChasing
- Many deposits and high losses in 24 h. Responsible gambling contact, offer limits or a cool-off.
