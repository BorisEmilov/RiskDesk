// What it is: password hashing and verification with bcrypt (bcryptjs implementation: pure JavaScript,
// no native modules to compile, ideal for Docker alpine).
// Connection: AuthService (login/registration), SettingsController (user creation) and the seed.
import bcrypt from 'bcryptjs'

export class PasswordService {
  // Cost 11: ~2^11 rounds. Slow on purpose: it slows down brute-force attacks
  private static readonly COST = 11
  // Hash of an arbitrary password to equalize the response time when the email doesn't exist
  private static readonly DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', PasswordService.COST)

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, PasswordService.COST)
  }

  verify(password: string, hash: string | null | undefined): Promise<boolean> {
    // If the user doesn't exist we compare anyway: so an attacker can't find out which
    // emails are registered by measuring how long the response takes
    return bcrypt.compare(password, hash ?? PasswordService.DUMMY_HASH).then((ok) => ok && !!hash)
  }
}
