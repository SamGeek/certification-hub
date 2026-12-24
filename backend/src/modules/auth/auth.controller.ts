import { Body, Controller, Get, Header, HttpCode, Post, Req, Res, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import { Request, Response } from 'express';
import { EmailDto, LoginDto, RegisterDto, ResetDto, TokenDto } from './auth.dto';
import { AuthRequestGuard, cookie, digest, equal } from './auth.security';
import { AuthService } from './auth.service';

@Controller('auth')
@UsePipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }))
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  private readonly sessionName = 'ch_session';
  private readonly csrfName = 'ch_csrf';
  private options(httpOnly: boolean) {
    return { httpOnly, secure: process.env.NODE_ENV !== 'development', sameSite: 'lax' as const, path: '/api/auth' };
  }

  @Post('register') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  register(@Body() dto: RegisterDto) { return this.auth.register(dto); }

  @Post('resend-verification') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  resend(@Body() dto: EmailDto) { return this.auth.requestToken(dto.email, 'VERIFY_EMAIL'); }

  @Post('verify-email') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  async verify(@Body() dto: TokenDto) { await this.auth.consume(dto.token, 'VERIFY_EMAIL'); return { message: 'Email verified' }; }

  @Post('forgot-password') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  forgot(@Body() dto: EmailDto) { return this.auth.requestToken(dto.email, 'PASSWORD_RESET'); }

  @Post('reset-password') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  async reset(@Body() dto: ResetDto) { await this.auth.consume(dto.token, 'PASSWORD_RESET', dto.password); return { message: 'Password reset' }; }

  @Post('login') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(dto);
    res.cookie(this.sessionName, result.session, { ...this.options(true), expires: result.expires });
    res.cookie(this.csrfName, result.csrf, { ...this.options(true), expires: result.expires });
    return { csrfToken: result.csrf };
  }

  @Get('me') @Header('Cache-Control', 'no-store')
  async me(@Req() req: Request) {
    const token = cookie(req, this.sessionName);
    const session = await this.auth.session(token);
    const csrf = cookie(req, this.csrfName);
    return { ...await this.auth.me(token), ...(csrf && equal(digest(csrf), session.csrfHash) ? { csrfToken: csrf } : {}) };
  }

  @Post('logout') @HttpCode(200) @Header('Cache-Control', 'no-store') @UseGuards(AuthRequestGuard)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(cookie(req, this.sessionName), req.get('X-CSRF-Token'));
    res.clearCookie(this.sessionName, this.options(true));
    res.clearCookie(this.csrfName, this.options(true));
    return { message: 'Logged out' };
  }
}
