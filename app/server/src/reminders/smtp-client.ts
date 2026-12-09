// docs/70: gửi thư SMTP tối thiểu (EHLO, AUTH LOGIN, STARTTLS khi máy chủ chào, DATA).
// Chỉ chạy khi có EMAIL_SMTP_HOST và EMAIL_FROM. Bài kiểm thử dùng máy chủ SMTP giả, không gửi ra mạng.
import net from 'node:net';
import tls from 'node:tls';

export class SmtpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SmtpError';
  }
}

export interface SmtpConfig {
  host: string;
  port: number;
  /** true: TLS ngay từ đầu (thường cổng 465). false: kết nối thường, nâng STARTTLS nếu máy chủ chào. */
  secure: boolean;
  user: string | null;
  pass: string | null;
  from: string;
}

export interface SmtpMessage {
  to: string;
  subject: string;
  text: string;
}

export function smtpConfigFromEnv(env: NodeJS.ProcessEnv): SmtpConfig | null {
  const host = env.EMAIL_SMTP_HOST?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!host || !from) return null;
  const port = Number(env.EMAIL_SMTP_PORT || (env.EMAIL_SMTP_SECURE === '1' ? 465 : 587));
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  return {
    host,
    port,
    secure: env.EMAIL_SMTP_SECURE === '1',
    user: env.EMAIL_SMTP_USER?.trim() || null,
    pass: env.EMAIL_SMTP_PASS ?? null,
    from,
  };
}

const SMTP_TIMEOUT_MS = 15_000;

interface MailSocket {
  write(data: string): void;
  end(): void;
  destroy(): void;
  setTimeout(ms: number): void;
  on(event: 'data', listener: (chunk: string | Buffer) => void): void;
  on(event: 'error', listener: (error: Error) => void): void;
  on(event: 'timeout', listener: () => void): void;
  on(event: 'close', listener: () => void): void;
}

/** Đọc trả lời SMTP (một hoặc nhiều dòng) cho đến dòng `xyz `. Đóng kết nối hoặc quá hạn thì từ chối, không treo. */
class SmtpSession {
  private buffer = '';
  private waiters: { resolve: (lines: string[]) => void; reject: (error: Error) => void }[] = [];
  private failed: Error | null = null;

  constructor(private readonly socket: MailSocket) {
    socket.setTimeout(SMTP_TIMEOUT_MS);
    socket.on('data', (chunk) => {
      this.buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      this.drain();
    });
    socket.on('error', (error) => this.fail(error));
    socket.on('timeout', () => {
      this.fail(new SmtpError('Máy chủ thư không trả lời kịp.'));
      socket.destroy();
    });
    socket.on('close', () => {
      if (this.waiters.length) this.fail(new SmtpError('Máy chủ thư đóng kết nối trước khi trả lời.'));
    });
  }

  private fail(error: Error): void {
    if (!this.failed) this.failed = error;
    this.failAll(this.failed);
  }

  private drain(): void {
    while (this.waiters.length) {
      const end = this.buffer.search(/^\d{3} /m);
      if (end < 0) return;
      const lineEnd = this.buffer.indexOf('\n', end);
      if (lineEnd < 0) return;
      const block = this.buffer.slice(0, lineEnd + 1);
      this.buffer = this.buffer.slice(lineEnd + 1);
      const lines = block.split(/\r?\n/).filter((line) => line.length > 0);
      this.waiters.shift()!.resolve(lines);
    }
  }

  private failAll(error: Error): void {
    const pending = this.waiters.splice(0);
    for (const waiter of pending) waiter.reject(error);
  }

  read(): Promise<string[]> {
    if (this.failed) return Promise.reject(this.failed);
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
      this.drain();
    });
  }

  async expect(code: number): Promise<string[]> {
    const lines = await this.read();
    const last = lines.at(-1) ?? '';
    if (!last.startsWith(String(code))) throw new SmtpError(`SMTP trả về "${last}" thay vì ${code}.`);
    return lines;
  }

  async cmd(line: string, code: number): Promise<string[]> {
    this.socket.write(`${line}\r\n`);
    return this.expect(code);
  }
}

function encodeSubject(subject: string): string {
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function dotStuff(text: string): string {
  return text.replace(/\r?\n/g, '\r\n').split('\r\n').map((line) => (line.startsWith('.') ? `.${line}` : line)).join('\r\n');
}

function hasCapability(lines: string[], name: string): boolean {
  return lines.some((line) => line.slice(4).toUpperCase().startsWith(name));
}

export async function sendSmtp(config: SmtpConfig, message: SmtpMessage): Promise<void> {
  if (!/^[^\s@]+@[^\s@]+$/.test(message.to) || /[\r\n]/.test(message.to) || /[\r\n]/.test(config.from)) {
    throw new SmtpError('Địa chỉ thư không hợp lệ.');
  }
  let socket: MailSocket = config.secure
    ? tls.connect({ host: config.host, port: config.port, servername: config.host })
    : net.connect({ host: config.host, port: config.port });
  const session = () => new SmtpSession(socket);
  let talk = session();
  try {
    await talk.expect(220);
    let hello = await talk.cmd(`EHLO xaylap368.local`, 250);
    if (!config.secure && hasCapability(hello, 'STARTTLS')) {
      await talk.cmd('STARTTLS', 220);
      const secure = tls.connect({ socket: socket as net.Socket, servername: config.host });
      await new Promise<void>((resolve, reject) => {
        secure.once('secureConnect', () => resolve());
        secure.once('error', reject);
      });
      socket = secure;
      talk = session();
      hello = await talk.cmd('EHLO xaylap368.local', 250);
    }
    if (config.user) {
      if (!hasCapability(hello, 'AUTH')) throw new SmtpError('Máy chủ SMTP không chào AUTH LOGIN.');
      await talk.cmd('AUTH LOGIN', 334);
      await talk.cmd(Buffer.from(config.user, 'utf8').toString('base64'), 334);
      await talk.cmd(Buffer.from(config.pass ?? '', 'utf8').toString('base64'), 235);
    }
    await talk.cmd(`MAIL FROM:<${config.from}>`, 250);
    await talk.cmd(`RCPT TO:<${message.to}>`, 250);
    await talk.cmd('DATA', 354);
    const body = [
      `From: ${config.from}`,
      `To: ${message.to}`,
      `Subject: ${encodeSubject(message.subject)}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: 8bit',
      '',
      dotStuff(message.text),
      '.',
    ].join('\r\n');
    socket.write(`${body}\r\n`);
    await talk.expect(250);
    socket.write('QUIT\r\n');
  } finally {
    socket.end();
  }
}
