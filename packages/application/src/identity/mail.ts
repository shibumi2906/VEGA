import { createConnection } from 'node:net';
import { createInterface } from 'node:readline';
export interface Mail {
  to: string;
  subject: string;
  text: string;
}
export interface MailPort {
  send(mail: Mail): Promise<void>;
}
/** Development catcher only. Cloud SMTP/TLS credentials are deliberately not inferred. */
export class LocalSmtpMail implements MailPort {
  constructor(private readonly port = 11025) {
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error('Invalid local SMTP port');
  }
  async send(mail: Mail): Promise<void> {
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u.test(mail.to) || /[\r\n]/.test(mail.subject))
      throw new Error('Invalid mail envelope');
    const socket = createConnection({ host: '127.0.0.1', port: this.port });
    const lines = createInterface({ input: socket, crlfDelay: Infinity });
    const iterator = lines[Symbol.asyncIterator]();
    socket.on('error', () => {});
    socket.setTimeout(5000, () => socket.destroy(new Error('SMTP_TIMEOUT')));
    const reply = async (expected: number) => {
      for (;;) {
        const line = await iterator.next();
        if (line.done) throw new Error('SMTP_CONNECTION_CLOSED');
        if (/^\d{3} /.test(line.value)) {
          if (Number(line.value.slice(0, 3)) !== expected) throw new Error('SMTP_REJECTED');
          return;
        }
      }
    };
    const command = async (value: string, expected: number) => {
      socket.write(value + '\r\n');
      await reply(expected);
    };
    try {
      await reply(220);
      await command('EHLO vega.test', 250);
      await command('MAIL FROM:<noreply@vega.test>', 250);
      await command(`RCPT TO:<${mail.to}>`, 250);
      await command('DATA', 354);
      const subject = Buffer.from(mail.subject).toString('base64');
      const body =
        Buffer.from(mail.text)
          .toString('base64')
          .match(/.{1,76}/g)
          ?.join('\r\n') ?? '';
      socket.write(
        `From: VEGA <noreply@vega.test>\r\nTo: <${mail.to}>\r\nSubject: =?UTF-8?B?${subject}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${body}\r\n.\r\n`,
      );
      await reply(250);
      await command('QUIT', 221);
    } finally {
      lines.close();
      socket.destroy();
    }
  }
}
