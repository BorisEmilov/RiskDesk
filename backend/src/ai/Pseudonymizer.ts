
import { createHash } from 'node:crypto'

const SENSITIVE_KEY = /(name|email|phone|address|^ip$|device|card|fingerprint|iban|document)/i;

export class Pseudonymizer {

    constructor(private readonly salt: string){}

    token(kind: string, value: string): string {
        const hash = createHash('sha256').update(`${this.salt}|${value}`).digest('hex').slice(0, 8);
        return `${kind}#${hash}`
    }

    redact(value: unknown): unknown {
        if(Array.isArray(value)) return value.map(v => this.redact(v));
        if(value && typeof value === 'object'){
            return Object.fromEntries(
                Object.entries(value).map(([k, v]) => [
                    k,
                    SENSITIVE_KEY.test(k) && typeof v === 'string' ? this.token(k.toLowerCase(), v) : this.redact(v), 
                ])
            )
        }
        return value;
    }

    scrub(text: string, secrets: readonly (string | null)[]): string {
        let out = text;
        for(const s of secrets){
            if(s && s.length > 3) out = out.split(s).join(this.token('pii', s.toLowerCase()))
        }
        return out;
    }
}