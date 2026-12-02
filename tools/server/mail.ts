import { LocalSmtpMail, type Mail, type MailPort } from '../../packages/application/dist/index.js';

const emailAddress = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u;

/** Transactional mail only. Uses the fixed Brevo HTTPS API; never logs mail or provider bodies. */
export class BrevoMail implements MailPort {
  constructor(
    private readonly apiKey: string,
    private readonly fromEmail: string,
    private readonly fromName: string,
    private readonly sendRequest: typeof fetch = fetch,
  ) {
    if (!apiKey || /\s/.test(apiKey)) throw new Error('BREVO_API_KEY_REQUIRED');
    if (!emailAddress.test(fromEmail)) throw new Error('BREVO_FROM_EMAIL_INVALID');
    if (!fromName.trim() || fromName.length > 100 || /[\r\n]/.test(fromName))
      throw new Error('BREVO_FROM_NAME_INVALID');
  }

  async send(mail: Mail): Promise<void> {
    if (!emailAddress.test(mail.to) || !mail.subject.trim() || /[\r\n]/.test(mail.subject))
      throw new Error('MAIL_ENVELOPE_INVALID');
    let response: Response;
    try {
      response = await this.sendRequest('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        redirect: 'error',
        headers: {
          'api-key': this.apiKey,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          sender: { email: this.fromEmail, name: this.fromName },
          to: [{ email: mail.to }],
          subject: mail.subject,
          textContent: mail.text,
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      // A timeout may occur after acceptance. Do not retry automatically and duplicate token mail.
      throw new Error('BREVO_DELIVERY_UNCONFIRMED');
    }
    await response.body?.cancel().catch(() => {});
    if (response.status !== 201) throw new Error('BREVO_DELIVERY_REJECTED');
  }
}

export function serverMail(
  env: NodeJS.ProcessEnv = process.env,
  sendRequest: typeof fetch = fetch,
): MailPort {
  switch (env.VEGA_MAIL_TRANSPORT ?? 'mailpit') {
    case 'mailpit':
      return new LocalSmtpMail();
    case 'brevo':
      return new BrevoMail(
        env.VEGA_BREVO_API_KEY ?? '',
        env.VEGA_MAIL_FROM_EMAIL ?? '',
        env.VEGA_MAIL_FROM_NAME ?? 'VEGA',
        sendRequest,
      );
    default:
      throw new Error('VEGA_MAIL_TRANSPORT must be brevo or mailpit');
  }
}
