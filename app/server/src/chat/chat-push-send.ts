/// <reference path="./web-push.d.ts" />
// M29-5 (docs/62 mục 3.5, 4.5): đăng ký đẩy và gửi Web Push.
// Khóa riêng VAPID chỉ đọc từ biến môi trường, không ghi nhật ký, không trả về API.
// Máy chủ day-gia-lap.test không gọi mạng. Địa chỉ thật chỉ gửi khi có đủ khóa.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { sendNotification } from 'web-push';
import type { PrismaService } from '../prisma/prisma.service.js';
import { lienLacConfig } from './chat-config.js';
import {
  blockedByQuietHours, classifyEndpoint, deviceLabelFromUserAgent, displayBody, dueIntentIds, pushText, resolveQuiet,
} from './chat-push.js';
import { nguoiDangMoCuoc } from './chat-realtime.js';
import { DEFAULT_NOTIFY_SCOPE, shouldPush, type NotifyLevel } from './chat-rules.js';

const CHAT_FILE_TYPE = 'ChatMessage';
const PUSH_TTL_SECONDS = 300;
const INTENT_BATCH = 2_000;
const DEFAULT_SUBJECT = 'mailto:thong-bao@localhost';

export interface PushDeliveryCounts {
  sent: number;
  skipped: number;
  gone: number;
  failed: number;
}

interface VapidDetails {
  subject: string;
  publicKey: string;
  privateKey: string;
}

function envTrim(name: string): string {
  return (process.env[name] ?? '').trim();
}

function vapidDetails(): VapidDetails | null {
  const publicKey = envTrim('VAPID_PUBLIC_KEY');
  const privateKey = envTrim('VAPID_PRIVATE_KEY');
  if (!publicKey || !privateKey) return null;
  const subjectRaw = envTrim('VAPID_SUBJECT');
  const subject = subjectRaw.startsWith('mailto:') || subjectRaw.startsWith('https:') ? subjectRaw : DEFAULT_SUBJECT;
  return { subject, publicKey, privateKey };
}

/** Khóa công khai cho trình duyệt. Không có khóa riêng trong kết quả. */
export function vapidPublicConfig(): { bat: boolean; khoaCongKhai: string | null } {
  const details = vapidDetails();
  if (!details) return { bat: false, khoaCongKhai: null };
  return { bat: true, khoaCongKhai: details.publicKey };
}

export function normalizePushEndpoint(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new BadRequestException('Địa chỉ nhận đẩy không hợp lệ.');
  }
  if (url.protocol !== 'https:') throw new BadRequestException('Địa chỉ nhận đẩy phải là https.');
  if (url.username || url.password) throw new BadRequestException('Địa chỉ nhận đẩy không được chứa tên đăng nhập.');
  const text = url.toString();
  if (text.length < 1 || text.length > 2000) throw new BadRequestException('Địa chỉ nhận đẩy không hợp lệ.');
  return text;
}

function present(row: { id: string; label: string; createdAt: Date; lastUsedAt: Date | null; revokedAt?: Date | null }, withRevoked: boolean) {
  const base = { id: row.id, nhan: row.label, taoLuc: row.createdAt, dungLanCuoi: row.lastUsedAt };
  return withRevoked ? { ...base, thuHoiLuc: row.revokedAt ?? null } : base;
}

export async function listPushSubscriptions(prisma: PrismaService, userId: string) {
  const rows = await prisma.pushSubscription.findMany({
    where: { userId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true, label: true, createdAt: true, lastUsedAt: true },
  });
  return rows.map((row) => present(row, false));
}

export async function registerPush(
  prisma: PrismaService,
  userId: string,
  input: { diaChi: string; khoaP256dh: string; khoaXacThuc: string; nhan?: string },
  userAgent: string | undefined,
) {
  const endpoint = normalizePushEndpoint(input.diaChi);
  const label = (input.nhan?.trim() || deviceLabelFromUserAgent(userAgent)).slice(0, 80);
  const data = { userId, p256dh: input.khoaP256dh, auth: input.khoaXacThuc, label, revokedAt: null };
  try {
    const row = await prisma.pushSubscription.upsert({
      where: { endpoint },
      create: { ...data, endpoint },
      update: data,
    });
    return present(row, true);
  } catch (error) {
    if ((error as { code?: string }).code !== 'P2002') throw error;
    const row = await prisma.pushSubscription.update({ where: { endpoint }, data });
    return present(row, true);
  }
}

export async function revokePush(prisma: PrismaService, userId: string, id: string) {
  const row = await prisma.pushSubscription.findFirst({ where: { id, userId } });
  if (!row) throw new NotFoundException('Không tìm thấy đăng ký nhận đẩy.');
  if (row.revokedAt) return present(row, true);
  const updated = await prisma.pushSubscription.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
  return present(updated, true);
}

type SendOutcome = 'sent' | 'gone' | 'failed';

async function sendOne(endpoint: string, keys: { p256dh: string; auth: string }, payload: string): Promise<SendOutcome> {
  const kind = classifyEndpoint(endpoint);
  if (kind === 'gia-lap') return 'sent';
  if (kind === 'gia-lap-het-hieu-luc') return 'gone';
  const details = vapidDetails();
  if (!details) return 'failed';
  try {
    await sendNotification({ endpoint, keys }, payload, { TTL: PUSH_TTL_SECONDS, vapidDetails: details });
    return 'sent';
  } catch (error) {
    const status = (error as { statusCode?: unknown }).statusCode;
    if (status === 404 || status === 410) return 'gone';
    return 'failed';
  }
}

function scalarText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text.length ? text : null;
}

/**
 * Gửi các ý định đã đủ 30 giây. `userIds` rỗng nghĩa là không gửi ai.
 * Đánh dấu đã xử lý trước khi gửi, kể cả khi bỏ (đang mở cuộc, giờ yên lặng, tắt, không còn đăng ký)
 * để hết giờ yên lặng không gửi lại mẻ cũ.
 */
export async function deliverDuePushes(prisma: PrismaService, now: Date, scope?: { userIds?: string[] }): Promise<PushDeliveryCounts> {
  const counts: PushDeliveryCounts = { sent: 0, skipped: 0, gone: 0, failed: 0 };
  if (scope?.userIds && scope.userIds.length === 0) return counts;
  const pending = await prisma.chatPushIntent.findMany({
    where: { sentAt: null, ...(scope?.userIds ? { userId: { in: scope.userIds } } : {}) },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: INTENT_BATCH,
    select: { id: true, userId: true, conversationId: true, messageId: true, reason: true, createdAt: true },
  });
  const due = new Set(dueIntentIds(pending, now));
  const groups = new Map<string, typeof pending>();
  for (const row of pending) {
    if (!due.has(row.id)) continue;
    const key = `${row.userId}|${row.conversationId}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  const config = groups.size ? await lienLacConfig(prisma) : null;

  for (const rows of groups.values()) {
    const userId = rows[0].userId;
    const conversationId = rows[0].conversationId;
    const ids = rows.map((row) => row.id);
    const member = await prisma.chatMember.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { leftAt: true, mutedUntil: true },
    });
    const prefs = await prisma.chatNotificationPref.findMany({
      where: { userId, scopeKey: { in: [DEFAULT_NOTIFY_SCOPE, conversationId] } },
      select: { scopeKey: true, level: true, quietFrom: true, quietTo: true },
    });
    const level = (prefs.find((row) => row.scopeKey === conversationId)?.level
      ?? prefs.find((row) => row.scopeKey === DEFAULT_NOTIFY_SCOPE)?.level
      ?? 'TAT_CA') as NotifyLevel;
    const claimed = await prisma.chatPushIntent.updateMany({ where: { id: { in: ids }, sentAt: null }, data: { sentAt: now } });
    if (claimed.count === 0) continue;
    const owned = claimed.count === ids.length
      ? rows
      : await prisma.chatPushIntent.findMany({
        where: { id: { in: ids }, sentAt: now },
        select: { id: true, userId: true, conversationId: true, messageId: true, reason: true, createdAt: true },
      });
    if (!owned.length) continue;
    const mentioned = owned.some((row) => row.reason === 'NHAC_TEN');
    const muted = Boolean(member?.mutedUntil && member.mutedUntil > now);
    const quiet = resolveQuiet(prefs, conversationId);
    const skip = !member
      || member.leftAt != null
      || !shouldPush({ isSender: false, level, mentioned, muted })
      || nguoiDangMoCuoc(userId, conversationId)
      || blockedByQuietHours(now, quiet.from, quiet.to, mentioned);
    if (skip) {
      counts.skipped += 1;
      continue;
    }
    const subscriptions = await prisma.pushSubscription.findMany({
      where: { userId, revokedAt: null },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    if (!subscriptions.length) {
      counts.skipped += 1;
      continue;
    }
    const messageIds = [...new Set(owned.map((row) => row.messageId))];
    const messages = await prisma.chatMessage.findMany({
      where: { id: { in: messageIds } },
      orderBy: { seq: 'asc' },
      select: { senderId: true, body: true, locationLabel: true, latitude: true, longitude: true },
    });
    const senderIds = [...new Set(messages.map((row) => row.senderId).filter((id): id is string => Boolean(id)))];
    const senders = senderIds.length
      ? await prisma.user.findMany({ where: { id: { in: senderIds } }, select: { id: true, fullName: true } })
      : [];
    const nameById = new Map(senders.map((row) => [row.id, row.fullName]));
    const senderNames: string[] = [];
    for (const message of messages) {
      const name = message.senderId ? nameById.get(message.senderId)?.trim() ?? '' : '';
      if (name && !senderNames.includes(name)) senderNames.push(name);
    }
    const files = await prisma.attachment.findMany({
      where: { entityType: CHAT_FILE_TYPE, entityId: { in: messageIds } },
      select: { fileName: true },
    });
    const secrets: string[] = [];
    for (const message of messages) {
      for (const part of [message.body, message.locationLabel, scalarText(message.latitude), scalarText(message.longitude)]) {
        if (part) secrets.push(part);
      }
    }
    for (const file of files) if (file.fileName) secrets.push(file.fileName);
    const hideBody = config?.anNoiDungDay !== false;
    const bodies = hideBody
      ? []
      : messages.map((message) => displayBody(message.body, message.locationLabel, [
        scalarText(message.latitude) ?? '',
        scalarText(message.longitude) ?? '',
      ]));
    const text = pushText({ hideBody, senderNames, bodies, secrets, conversationId });
    const payload = JSON.stringify(text);
    for (const subscription of subscriptions) {
      let outcome: SendOutcome;
      try {
        outcome = await sendOne(subscription.endpoint, { p256dh: subscription.p256dh, auth: subscription.auth }, payload);
      } catch {
        outcome = 'failed';
      }
      if (outcome === 'sent') {
        await prisma.chatPushDelivery.create({
          data: {
            userId,
            conversationId,
            subscriptionId: subscription.id,
            title: text.tieuDe,
            body: text.noiDung,
            messageCount: owned.length,
            createdAt: now,
          },
        });
        await prisma.pushSubscription.update({ where: { id: subscription.id }, data: { lastUsedAt: now } });
        counts.sent += 1;
      } else if (outcome === 'gone') {
        await prisma.pushSubscription.update({ where: { id: subscription.id }, data: { revokedAt: now } });
        counts.gone += 1;
      } else {
        counts.failed += 1;
      }
    }
  }
  return counts;
}
