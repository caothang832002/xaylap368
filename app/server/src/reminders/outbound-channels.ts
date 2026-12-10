// docs/70: hai kênh Notifier — email (SMTP) và Zalo (OA tin nhắn hoặc ZNS khi có mã mẫu).
// Không đăng ký vào NOTIFIERS khi thiếu thông tin đăng nhập, nên bản mặc định vẫn chỉ ghi trong ứng dụng.
import type { NotifyChannel, NotifyDeliveryStatus } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { decideForUser } from './channel-opt-in.js';
import { dueText, type Notifier, type ReminderMessage } from './notifier.js';
import { sendSmtp, smtpConfigFromEnv, type SmtpConfig } from './smtp-client.js';

export interface OutboundMessage {
  to: string;
  subject: string;
  text: string;
  trackingId: string;
}

export interface ZaloConfig {
  accessToken: string;
  templateId: string | null;
  endpointCs: string;
  endpointZns: string;
}

export function zaloConfigFromEnv(env: NodeJS.ProcessEnv): ZaloConfig | null {
  const accessToken = env.ZALO_OA_ACCESS_TOKEN?.trim();
  if (!accessToken) return null;
  return {
    accessToken,
    templateId: env.ZALO_ZNS_TEMPLATE_ID?.trim() || null,
    endpointCs: 'https://openapi.zalo.me/v3.0/oa/message/cs',
    endpointZns: 'https://business.openapi.zalo.me/message/template',
  };
}

export function reminderOutbound(tin: ReminderMessage): { subject: string; text: string } {
  // CAM-2 (docs/75): cảnh báo camera không có "hạn" — chỉ gửi nội dung và lời nhắc bấm Đã nhận trong phần mềm.
  if (tin.loai === 'CAMERA') {
    return { subject: `Cảnh báo camera Xây lắp 368: ${tin.noiDung}`.slice(0, 180), text: `${tin.noiDung}\nMở phần mềm, trang Nhắc hạn, khối "Thông báo mới", bấm "Đã nhận" để dừng báo vượt cấp.` };
  }
  const subject = `Nhắc hạn Xây lắp 368: ${tin.noiDung}`.slice(0, 180);
  const text = `${tin.noiDung}\n${dueText(tin.muc)}.\nHạn: ${tin.hetHan.toISOString().slice(0, 10)}.`;
  return { subject, text };
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** Gửi Zalo. Có mã mẫu thì gọi ZNS (địa chỉ là số người nhận tự nhập); không thì gửi tin OA theo user_id. */
export async function sendZalo(config: ZaloConfig, message: OutboundMessage, fetchImpl: FetchLike = fetch): Promise<void> {
  const text = message.text.slice(0, config.templateId ? 500 : 2000);
  const response = config.templateId
    ? await fetchImpl(config.endpointZns, {
        method: 'POST',
        headers: { access_token: config.accessToken, 'content-type': 'application/json' },
        body: JSON.stringify({ phone: message.to, template_id: config.templateId, template_data: { noi_dung: text }, tracking_id: message.trackingId.slice(0, 48) }),
      })
    : await fetchImpl(config.endpointCs, {
        method: 'POST',
        headers: { access_token: config.accessToken, 'content-type': 'application/json' },
        body: JSON.stringify({ recipient: { user_id: message.to }, message: { text } }),
      });
  if (!response.ok) throw new Error(`Zalo trả về HTTP ${response.status}.`);
  const body = await response.json().catch(() => null);
  if (body && typeof body === 'object' && 'error' in body && Number((body as { error: unknown }).error) !== 0) {
    const zaloError = (body as { error: unknown; message?: unknown }).message;
    throw new Error(`Zalo từ chối gửi (mã ${(body as { error: unknown }).error}${zaloError ? `: ${String(zaloError)}` : ''}).`);
  }
}

async function record(
  prisma: PrismaService,
  tin: ReminderMessage,
  channel: NotifyChannel,
  status: NotifyDeliveryStatus,
  detail: string | null,
): Promise<void> {
  await prisma.notificationDelivery.create({
    data: { userId: tin.nguoiNhanId, projectId: tin.duAnId, channel, reminderKey: tin.khoa, status, detail: detail?.slice(0, 500) ?? null },
  });
}

/** Kênh ngoài: hỏi opt-in rồi gọi hàm gửi (SMTP hoặc Zalo). Lỗi ghi nhật ký rồi ném lại để lớp nhắc không chặn kênh khác. */
export class OptInNotifier implements Notifier {
  constructor(
    readonly kenh: NotifyChannel,
    private readonly prisma: PrismaService,
    private readonly deliver: (message: OutboundMessage) => Promise<void>,
  ) {}

  async gui(tin: ReminderMessage): Promise<void> {
    const decision = await decideForUser(this.prisma, tin.nguoiNhanId, this.kenh);
    if (!decision.gui || !decision.diaChi) {
      await record(this.prisma, tin, this.kenh, 'BO_QUA', decision.lyDo);
      return;
    }
    const content = reminderOutbound(tin);
    try {
      await this.deliver({ to: decision.diaChi, subject: content.subject, text: content.text, trackingId: tin.khoa });
      await record(this.prisma, tin, this.kenh, 'GUI', null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await record(this.prisma, tin, this.kenh, 'LOI', message);
      throw error;
    }
  }
}

export function emailNotifierFromEnv(prisma: PrismaService, env: NodeJS.ProcessEnv, send: (config: SmtpConfig, message: OutboundMessage) => Promise<void> = (config, message) => sendSmtp(config, message)): OptInNotifier | null {
  const config = smtpConfigFromEnv(env);
  if (!config) return null;
  return new OptInNotifier('EMAIL', prisma, (message) => send(config, message));
}

export function zaloNotifierFromEnv(prisma: PrismaService, env: NodeJS.ProcessEnv, fetchImpl?: FetchLike): OptInNotifier | null {
  const config = zaloConfigFromEnv(env);
  if (!config) return null;
  return new OptInNotifier('ZALO', prisma, (message) => sendZalo(config, message, fetchImpl));
}
