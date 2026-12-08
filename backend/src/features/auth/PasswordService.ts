import bcrypt from 'bcryptjs'

export class PasswordService {
  private static readonly COST = 11
  private static readonly DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', PasswordService.COST)

  hash(password: string): Promise<string> {
    return bcrypt.hash(password, PasswordService.COST)
  }

  verify(password: string, hash: string | null | undefined): Promise<boolean> {
    // Compare anyway so timing doesn't reveal whether the email exists
    return bcrypt.compare(password, hash ?? PasswordService.DUMMY_HASH).then((ok) => ok && !!hash)
  }
}
