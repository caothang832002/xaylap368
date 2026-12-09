// docs/70: người dùng bật email / Zalo và nhập địa chỉ; quản trị chọn vai trò được bật sẵn.
// Kênh chỉ gửi khi máy chủ có thông tin đăng nhập (xem .env.example). Không gọi dịch vụ ngoài từ đây.
import { BadRequestException, Body, Controller, ForbiddenException, Get, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { parseInput } from '../common/validation.js';
import { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CHANNEL_SETTING_KEY, channelRolesOf, channelsReady, loadChannelRoles } from './channel-opt-in.js';

const CHANNELS = ['EMAIL', 'ZALO'] as const;
const ROLE_CODES = new Set<string>(Object.values(Role));

const OptInInput = z.object({
  kenh: z.enum(CHANNELS),
  /** null = theo vai trò trong cấu hình. */
  bat: z.boolean().nullable(),
  diaChi: z.string().trim().max(200).nullable(),
});

const RolesInput = z.object({
  email: z.array(z.string()),
  zalo: z.array(z.string()),
});

function cleanAddress(channel: (typeof CHANNELS)[number], value: string | null): string | null {
  if (!value) return null;
  if (/[\r\n]/.test(value)) return null;
  if (channel === 'EMAIL') return /^[^\s@]+@[^\s@]+$/.test(value) ? value : null;
  return /^[A-Za-z0-9_+.-]{1,50}$/.test(value) ? value : null;
}

function rolesOf(values: string[], label: string): Role[] {
  const unknown = values.filter((value) => !ROLE_CODES.has(value));
  if (unknown.length) throw new BadRequestException(`Vai trò không có trong danh mục (${label}): ${unknown.join(', ')}.`);
  return [...new Set(values)] as Role[];
}

@Controller()
export class NotificationChannelsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('thong-bao/kenh')
  async mine(@CurrentUser() me: UserContext) {
    const [rows, config] = await Promise.all([
      this.prisma.notificationOptIn.findMany({ where: { userId: me.userId } }),
      loadChannelRoles(this.prisma),
    ]);
    const ready = channelsReady();
    const one = (channel: (typeof CHANNELS)[number]) => {
      const row = rows.find((item) => item.channel === channel);
      const roleOn = me.roles.some((role) => (channel === 'EMAIL' ? config.email : config.zalo).includes(role.role));
      return {
        bat: row?.enabled ?? null,
        diaChi: row?.destination ?? null,
        theoVaiTro: roleOn,
        dangBat: row ? (row.enabled ?? roleOn) && Boolean(row.destination) : false,
        mayChuSanSang: channel === 'EMAIL' ? ready.email : ready.zalo,
      };
    };
    return { email: one('EMAIL'), zalo: one('ZALO') };
  }

  @Put('thong-bao/kenh')
  async save(@CurrentUser() me: UserContext, @Body() body: unknown) {
    const input = parseInput(OptInInput, body);
    const destination = cleanAddress(input.kenh, input.diaChi);
    if (input.diaChi && !destination) {
      throw new BadRequestException(input.kenh === 'EMAIL' ? 'Địa chỉ email không hợp lệ.' : 'Mã người nhận Zalo chỉ gồm chữ, số và các dấu _ + . -.');
    }
    if (input.bat === true && !destination) throw new BadRequestException('Bật kênh thì phải nhập địa chỉ nhận.');
    const saved = await this.prisma.notificationOptIn.upsert({
      where: { userId_channel: { userId: me.userId, channel: input.kenh } },
      create: { userId: me.userId, channel: input.kenh, enabled: input.bat, destination },
      update: { enabled: input.bat, destination },
    });
    await writeAudit(this.prisma, { entityType: 'NotificationOptIn', entityId: saved.id, action: 'SUA', projectId: null, userId: me.userId, after: { kenh: input.kenh, bat: input.bat, coDiaChi: Boolean(destination) } });
    return this.mine(me);
  }

  @Get('cau-hinh/kenh-thong-bao')
  async getRoles(@CurrentUser() me: UserContext) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị xem cấu hình kênh thông báo.');
    return { ...(await loadChannelRoles(this.prisma)), mayChu: channelsReady() };
  }

  @Put('cau-hinh/kenh-thong-bao')
  async setRoles(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'NGUOI_DUNG_QUAN_LY', null)) throw new ForbiddenException('Chỉ quản trị đổi cấu hình kênh thông báo.');
    const input = parseInput(RolesInput, body);
    const value = { email: rolesOf(input.email, 'email'), zalo: rolesOf(input.zalo, 'Zalo') };
    await this.prisma.appSetting.upsert({ where: { key: CHANNEL_SETTING_KEY }, create: { key: CHANNEL_SETTING_KEY, value }, update: { value } });
    await writeAudit(this.prisma, { entityType: 'AppSetting', entityId: CHANNEL_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, after: value });
    return { ...channelRolesOf(value), mayChu: channelsReady() };
  }
}
