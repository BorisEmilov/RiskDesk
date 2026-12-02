// What it is: the session endpoints. Manages the HttpOnly refresh token cookie.
// Connection: AuthService does the work; app.ts mounts this router at /api/auth.
import { type CookieOptions, type Request, type Response, Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { parse } from '../../common/validation.js'
import { UnauthorizedError } from '../../domain/errors.js'
import { type AuthResult, type AuthService, LoginSchema, RegisterSchema } from './AuthService.js'

export class AuthController {
  static readonly COOKIE = 'rd_rt'

  constructor(
    private readonly auth: AuthService,
    private readonly secureCookies: boolean,
  ) {}

  router(): Router {
    // 10 attempts per minute and IP on login and register: slows down credential stuffing
    const limiter = rateLimit({
      windowMs: 60_000,
      limit: 10,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        status: 429,
        title: 'Demasiadas peticiones',
        detail: 'Too many attempts. Wait a minute.',
      },
    })
    const r = Router()
    r.post('/register', limiter, this.register)
    r.post('/login', limiter, this.login)
    r.post('/refresh', this.refresh)
    r.post('/logout', this.logout)
    return r
  }

  register = async (req: Request, res: Response) => {
    const input = parse(RegisterSchema, req.body)
    const result = await this.auth.register(input)
    this.setCookie(res, result)
    // The API key is shown ONCE: we only store its hash
    res.status(201).json({ ...result.response, apiKey: result.apiKey })
  }

  login = async (req: Request, res: Response) => {
    const { email, password } = parse(LoginSchema, req.body)
    const result = await this.auth.login(email, password)
    if (!result) throw new UnauthorizedError('Incorrect email or password.')
    this.setCookie(res, result)
    res.json(result.response)
  }

  refresh = async (req: Request, res: Response) => {
    const token = this.readCookie(req)
    const result = token ? await this.auth.refresh(token) : null
    if (!result) {
      res.clearCookie(AuthController.COOKIE, this.options())
      throw new UnauthorizedError('Session expired.')
    }
    this.setCookie(res, result)
    res.json(result.response)
  }

  logout = async (req: Request, res: Response) => {
    const token = this.readCookie(req)
    if (token) await this.auth.logout(token)
    res.clearCookie(AuthController.COOKIE, this.options())
    res.status(204).end()
  }

  private readCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[AuthController.COOKIE]
    return typeof value === 'string' && value.length > 0 ? value : undefined
  }

  private options(expires?: Date): CookieOptions {
    return {
      httpOnly: true, // not accessible to JavaScript: protects against XSS
      secure: this.secureCookies, // HTTPS only in production
      sameSite: 'strict', // not sent from other sites: protects against CSRF
      path: '/api/auth', // the browser only sends it to the session endpoints
      ...(expires ? { expires } : {}),
    }
  }

  private setCookie(res: Response, result: AuthResult) {
    res.cookie(AuthController.COOKIE, result.refreshToken, this.options(result.refreshExpiresAt))
  }
}
