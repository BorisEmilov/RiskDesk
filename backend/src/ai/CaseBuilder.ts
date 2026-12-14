import type { AlertResolution, AlertStatus, DetectorType } from '../domain/enums.js'
import { IdentifierTracker } from '../detection/Linking.js'
import { type Database, toNumber } from '../infrastructure/database.js'
import type { Pseudonymizer } from './Pseudonymizer.js'
export interface AlertCase {
    alertId: string
    operatorId: string
    playerId: string
    detector: DetectorType
    status: AlertStatus
    resolution: AlertResolution
    embeddingText: string
    text: string
}
const DAY_MS = 86_400_000
const MAX_EVENTS = 25

export class CaseBuilder {
    constructor(
        private readonly db: Database,
        private readonly pseudo: Pseudonymizer
    ) { }

    async build(alertId: string, operatorId: string): Promise<AlertCase | null> {
        const db = this.db.client;
        const alert = await db.alert.findFirst({
            where: { id: alertId, ...(operatorId ? { operatorId } : {}) },
            include: { player: true }
        });
        if (!alert) return null;

        const p = alert.player;
        const since = new Date(alert.createdAt.getTime() - 30 * DAY_MS);
        const [events, identifiers, otherAlerts, closing] = await Promise.all([
            db.casinoEvent.findMany({
                where: { playerId: p.id, occurredAt: { gte: since, lte: alert.createdAt } },
                orderBy: { occurredAt: 'desc' },
                take: MAX_EVENTS,
                select: { type: true, amount: true, currency: true, country: true, bonusCode: true, occurredAt: true }
            }),
            db.playerIdentifier.findMany({ where: { playerId: p.id }, select: { type: true, value: true } }),
            db.alert.groupBy({
                by: ['detector', 'resolution'],
                where: { playerId: p.id, id: { not: alert.id } },
                _count: true
            }),
            db.auditEntry.findFirst({
                where: { alertId: alert.id, kind: 'AlertStatusChanged', message: { contains: '-> Closed' } },
                orderBy: { id: 'desc' },
                select: { message: true }
            })
        ]);

        const linked = await IdentifierTracker.findLinked(db, alert.operatorId, p.id, identifiers);

        const scrub = (s: string) => this.pseudo.scrub(s, [p.fullName, p.email, p.externalId]);
        const sharedTypes = [...new Set(linked.flatMap((l) => l.shared.map((s) => s.split(':')[0])))];
        const evidence = JSON.stringify(this.pseudo.redact(alert.evidence)).slice(0, 1_500);

        const summary = [
            `ALERT ${alert.detector} | category ${alert.category} | severity ${alert.severity} |${alert.riskPoints} pts`,
            `Title: ${scrub(alert.title)}`,
            `Evidence: ${scrub(evidence)}`,
            `Player ${this.pseudo.token('player', p.id)}: country ${p.country ?? '?'}, status ${p.status}, ` +
            `KYC ${p.kycStatus}, risk score ${p.riskScore}, withdrawals frozen ${p.withdrawalsFrozen}`,
            `Other alerts of the player: ${otherAlerts.map((a) => `${a.detector}/${a.resolution} x${a._count}`).join(', ') || 'none'
            }`,
            `Linked accounts: ${linked.length}${sharedTypes.length ? ` (sharing ${sharedTypes.join(', ')})` :
                ''}`,
        ];

        if (alert.status === 'Closed') {
            summary.push(`Analyst decision: ${alert.resolution}. ${closing ? scrub(closing.message) : ''}`);
        }

        const eventLines = events.map(
            (e) =>
                `- ${e.occurredAt.toISOString()} ${e.type}` +
                (e.amount ? ` ${toNumber(e.amount)} ${e.currency ?? ''}` : '') +
                (e.country ? ` [${e.country}]` : '') +
                (e.bonusCode ? ` bonus=${e.bonusCode}` : ''),
        );

        const embeddingText = summary.join('\n');

        return {
            alertId: alert.id,
            operatorId: alert.operatorId,
            playerId: p.id,
            detector: alert.detector,
            status: alert.status,
            resolution: alert.resolution,
            embeddingText,
            text: `${embeddingText}\nEvents of the last 30 days (newest first):\n${eventLines.join('\n') || '-none'}`,
        }
    }
}