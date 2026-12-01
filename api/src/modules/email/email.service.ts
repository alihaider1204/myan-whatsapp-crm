import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import * as nodemailer from 'nodemailer'
import { escapeHtml } from '../../common/utils/html.util'

export interface SendEmailOptions {
  to: string
  subject: string
  html: string
  text?: string
  attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>
  inReplyTo?: string
  references?: string
  smtpOverride?: {
    host: string
    port: number
    secure: boolean
    user: string
    pass: string
    fromEmail: string
    fromName?: string
  }
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name)
  private transporter: nodemailer.Transporter | null = null

  constructor(private config: ConfigService) {
    const host = config.get('SMTP_HOST')
    if (host) {
      const port = Number(config.get('SMTP_PORT', 587))
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: config.get('SMTP_USER') ? { user: config.get('SMTP_USER'), pass: config.get('SMTP_PASS') } : undefined,
      })
    } else {
      this.logger.warn('No SMTP configured. Emails will be logged only (development).')
    }
  }

  get isConfigured() {
    return !!this.transporter
  }

  private frontendUrl() {
    return (this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000').replace(/\/$/, '')
  }

  private layout(title: string, body: string, cta?: { label: string; url: string }) {
    const brand = escapeHtml(this.config.get('EMAIL_FROM_NAME', 'ChatFlow AI'))
    const button = cta
      ? `<p style="margin:28px 0"><a href="${escapeHtml(cta.url)}" style="background:#25D366;color:#fff;padding:12px 22px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(cta.label)}</a></p>
         <p style="font-size:12px;color:#6b7280">If the button doesn't work, copy this link into your browser:<br>${escapeHtml(cta.url)}</p>`
      : ''
    return `<!doctype html><html><body style="font-family:Inter,Arial,sans-serif;background:#f6f7f9;padding:24px">
      <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:14px;padding:32px">
        <h2 style="margin:0 0 16px;color:#111827">${escapeHtml(title)}</h2>
        <div style="color:#374151;font-size:15px;line-height:1.6">${body}</div>
        ${button}
        <p style="margin-top:32px;font-size:12px;color:#9ca3af">— ${brand}</p>
      </div></body></html>`
  }

  async send(to: string, subject: string, html: string, devLink?: string) {
    await this.sendEmail({ to, subject, html }, devLink)
  }

  async sendEmail(opts: SendEmailOptions, devLink?: string): Promise<{ messageId: string }> {
    const fromEmail = opts.smtpOverride?.fromEmail || this.config.get('EMAIL_FROM', 'noreply@example.com')
    const fromName = opts.smtpOverride?.fromName || this.config.get('EMAIL_FROM_NAME', 'ChatFlow AI')
    const from = `${fromName} <${fromEmail}>`

    const transporter = opts.smtpOverride
      ? nodemailer.createTransport({
          host: opts.smtpOverride.host,
          port: opts.smtpOverride.port,
          secure: opts.smtpOverride.secure,
          auth: { user: opts.smtpOverride.user, pass: opts.smtpOverride.pass },
        })
      : this.transporter

    if (!transporter) {
      if (this.config.get('NODE_ENV') === 'production') {
        this.logger.error(`SMTP is not configured; email "${opts.subject}" to ${opts.to} was not sent`)
        throw new ServiceUnavailableException('Email SMTP is not configured. Connect a company mailbox under Integrations.')
      }
      this.logger.log(`[DEV EMAIL] To: ${opts.to} | Subject: ${opts.subject}${opts.attachments?.length ? ` | Attachments: ${opts.attachments.map(a => a.filename).join(', ')}` : ''}${devLink ? ` | Link: ${devLink}` : ''}`)
      return { messageId: `<dev-${Date.now()}@chatflow.local>` }
    }

    const info = await transporter.sendMail({
      from,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      attachments: opts.attachments,
      inReplyTo: opts.inReplyTo,
      references: opts.references,
    })
    return { messageId: info?.messageId || `<sent-${Date.now()}@chatflow.local>` }
  }

  async sendVerificationEmail(email: string, firstName: string, token: string) {
    const url = `${this.frontendUrl()}/verify-email?token=${token}`
    await this.send(
      email,
      'Verify your email address',
      this.layout(
        'Confirm your email',
        `<p>Hi ${escapeHtml(firstName)},</p><p>Please confirm your email address to finish setting up your account. This link expires in 24 hours.</p>`,
        { label: 'Verify email', url },
      ),
      url,
    )
  }

  async sendPasswordReset(email: string, firstName: string, token: string) {
    const url = `${this.frontendUrl()}/reset-password?token=${token}`
    await this.send(
      email,
      'Reset your password',
      this.layout(
        'Reset your password',
        `<p>Hi ${escapeHtml(firstName)},</p><p>We received a request to reset your password. This link expires in 1 hour. If you didn't request it, you can ignore this email.</p>`,
        { label: 'Reset password', url },
      ),
      url,
    )
  }

  async sendInvite(email: string, orgName: string, inviterName: string, role: string, token: string) {
    const url = `${this.frontendUrl()}/accept-invite?token=${token}`
    await this.send(
      email,
      `You've been invited to join ${orgName}`,
      this.layout(
        `Join ${orgName}`,
        `<p>${escapeHtml(inviterName)} invited you to join <strong>${escapeHtml(orgName)}</strong> as ${escapeHtml(role.toLowerCase())}.</p><p>This invitation expires in 7 days.</p>`,
        { label: 'Accept invitation', url },
      ),
      url,
    )
  }
}
