// docs/70: quyết định có gửi một kênh ngoài cho một người hay không.
// Người dùng bật/tắt từng kênh và tự nhập địa chỉ. Chưa có dòng riêng thì theo danh sách vai trò
// trong cấu hình `kenhThongBao` (mặc định không vai trò nào). Thiếu địa chỉ thì không gửi.
import type { NotifyChannel, Role } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';

export const CHANNEL_SETTING_KEY = 'kenhThongBao';

export interface ChannelPreference {
  enabled: boolean | null;
  destination: string | null;
}

export type ChannelSkip = 'TAT' | 'CHUA_CO_DIA_CHI' | 'KHONG_DANG_KY';

export interface ChannelDecision {
  gui: boolean;
  lyDo: 'GUI' | ChannelSkip;
  diaChi: string | null;
}

/** Hàm thuần: `enabled` null nghĩa là theo vai trò. Có dòng với enabled false thì tắt dù vai trò được bật. */
export function decideChannel(preference: ChannelPreference | null, roles: readonly string[], roleOptIn: readonly string[]): ChannelDecision {
  const destination = preference?.destination?.trim() || null;
  const roleOn = roles.some((role) => roleOptIn.includes(role));
  const on = preference ? (preference.enabled ?? roleOn) : roleOn;
  if (!on) return { gui: false, lyDo: preference?.enabled === false ? 'TAT' : 'KHONG_DANG_KY', diaChi: destination };
  if (!destination) return { gui: false, lyDo: 'CHUA_CO_DIA_CHI', diaChi: null };
  return { gui: true, lyDo: 'GUI', diaChi: destination };
}

export interface ChannelRoleConfig {
  email: Role[];
  zalo: Role[];
}

export const EMPTY_CHANNEL_ROLES: ChannelRoleConfig = { email: [], zalo: [] };

export function channelRolesOf(stored: unknown): ChannelRoleConfig {
  if (!stored || typeof stored !== 'object') return EMPTY_CHANNEL_ROLES;
  const raw = stored as { email?: unknown; zalo?: unknown };
  const list = (value: unknown): Role[] => (Array.isArray(value) ? value.filter((item): item is Role => typeof item === 'string') : []);
  return { email: [...new Set(list(raw.email))], zalo: [...new Set(list(raw.zalo))] };
}

export async function loadChannelRoles(prisma: PrismaService): Promise<ChannelRoleConfig> {
  const row = await prisma.appSetting.findUnique({ where: { key: CHANNEL_SETTING_KEY } });
  return channelRolesOf(row?.value);
}

export async function decideForUser(prisma: PrismaService, userId: string, channel: NotifyChannel): Promise<ChannelDecision> {
  const [preference, roles, config] = await Promise.all([
    prisma.notificationOptIn.findUnique({ where: { userId_channel: { userId, channel } } }),
    prisma.roleAssignment.findMany({ where: { userId }, select: { role: true } }),
    loadChannelRoles(prisma),
  ]);
  const roleOptIn = channel === 'EMAIL' ? config.email : config.zalo;
  return decideChannel(
    preference ? { enabled: preference.enabled, destination: preference.destination } : null,
    roles.map((row) => row.role),
    roleOptIn,
  );
}

export function channelsReady(env: NodeJS.ProcessEnv = process.env): { email: boolean; zalo: boolean } {
  return {
    email: Boolean(env.EMAIL_SMTP_HOST?.trim() && env.EMAIL_FROM?.trim()),
    zalo: Boolean(env.ZALO_OA_ACCESS_TOKEN?.trim()),
  };
}
