// M29-1 (docs/62 mục 4, 5): API nhắn tin. WebSocket và đẩy thật là việc sau. Tài khoản ngoài chưa được mở.
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { ChatNotifyLevel } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CALL_PROVIDERS } from './chat-config.js';
import { openObjectConversation } from './chat-groups.js';
import {
  ackNotice, addMembers, archiveGroup, createGroup, directory, getConfig, getConversation, getNotice, getNotifyPref, listConversations, listFiles, listMessages, listUpdates, markRead, muteConversation, openDirect, pinConversation, readers, recallMessage, removeMember, renameGroup, searchMessages, sendMessage, setConfig, setNotifyPref, transferAdmin,
} from './chat.service.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const zDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD.');
const zInstant = z.iso.datetime({ offset: true, error: 'Thời điểm phải có dạng ISO 8601.' }).transform((value) => new Date(value));

const ConsentInput = z.object({
  so: z.string().trim().min(1).max(100),
  ngay: zDay,
  nguoiKy: z.string().trim().min(1).max(200),
  tep: zUuid.optional(),
}).strict();

const ConfigInput = z.object({
  batNhanTin: z.boolean().optional(),
  batGoi: z.boolean().optional(),
  thoiHanThuHoiGio: z.number().int().min(1).max(720).optional(),
  thoiHanLuu: z.object({
    motMot: z.number().int().min(1).max(36_500).nullable().optional(),
    nhom: z.number().int().min(1).max(36_500).nullable().optional(),
    duAn: z.number().int().min(1).max(36_500).nullable().optional(),
    donVi: z.number().int().min(1).max(36_500).nullable().optional(),
    doiTuong: z.number().int().min(1).max(36_500).nullable().optional(),
  }).strict().optional(),
  kichThuocTepToiDaMb: z.number().int().min(1).max(500).optional(),
  nenAnh: z.object({ canhDai: z.number().int().min(100).max(8000).optional(), chatLuong: z.number().int().min(1).max(100).optional() }).strict().optional(),
  anNoiDungDay: z.boolean().optional(),
  nhaCungCapGoi: z.enum(CALL_PROVIDERS).optional(),
  diaChiMayChu: z.string().trim().max(300).nullable().optional(),
  soNguoiToiDaVideo: z.number().int().min(1).max(100).optional(),
  soNguoiToiDaThoai: z.number().int().min(1).max(200).optional(),
  choPhepGhi: z.boolean().optional(),
  vanBanDongY: ConsentInput.nullable().optional(),
  nhomTuGom: z.object({
    batNhomDuAn: z.boolean().optional(),
    batNhomPhong: z.boolean().optional(),
    vaiTroGom: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  }).strict().optional(),
  xemTinTruocKhiRoi: z.object({ nhom: z.boolean().optional(), tuGom: z.boolean().optional() }).strict().optional(),
  nguongNhacTatCa: z.number().int().min(1).max(10_000).optional(),
  thongBaoXuLy: z.string().trim().min(1).max(8000).optional(),
}).strict();

const SendInput = z.object({
  clientMessageId: zUuid,
  noiDung: z.string().trim().min(1).max(4000),
  traLoiId: zUuid.optional(),
  nhac: z.array(zUuid).max(100).optional(),
  nhacTatCa: z.boolean().optional(),
  soanLuc: zInstant.optional(),
  guiKhiMatMang: z.boolean().optional(),
}).strict();

const PrefInput = z.object({
  muc: z.enum(['TAT_CA', 'CHI_NHAC_TEN', 'TAT']),
  cuocTroChuyenId: zUuid.optional(),
  tu: z.string().regex(HHMM, 'Giờ phải có dạng HH:MM.').nullable().optional(),
  den: z.string().regex(HHMM, 'Giờ phải có dạng HH:MM.').nullable().optional(),
}).strict().superRefine((value, ctx) => {
  if ((value.tu == null) !== (value.den == null)) ctx.addIssue({ code: 'custom', message: 'Giờ yên lặng cần cả giờ bắt đầu và giờ kết thúc.' });
});

function parseSeq(value: string | undefined, label: string, fallback: number | null): number | null {
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 1_000_000_000) throw new BadRequestException(`${label} không hợp lệ.`);
  return parsed;
}

@Controller()
export class ChatController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('lien-lac/cau-hinh')
  getSettings(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return getConfig(this.prisma);
  }

  @Put('lien-lac/cau-hinh')
  setSettings(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'LIEN_LAC_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình liên lạc.');
    return setConfig(this.prisma, me, parseInput(ConfigInput, body));
  }

  @Get('lien-lac/thong-bao-xu-ly')
  notice(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return getNotice(this.prisma, me);
  }

  @Post('lien-lac/thong-bao-xu-ly/da-doc')
  @HttpCode(200)
  ack(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return ackNotice(this.prisma, me);
  }

  @Get('lien-lac/danh-ba')
  people(@CurrentUser() me: UserContext, @Query('q') q?: string) {
    this.requireUse(me);
    return directory(this.prisma, me, q);
  }

  @Get('lien-lac/cai-dat-thong-bao')
  readPref(@CurrentUser() me: UserContext, @Query('cuocTroChuyenId') conversationId?: string) {
    this.requireUse(me);
    return getNotifyPref(this.prisma, me, conversationId ? parseInput(zUuid, conversationId) : null);
  }

  @Put('lien-lac/cai-dat-thong-bao')
  writePref(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(PrefInput, body);
    return setNotifyPref(this.prisma, me, {
      muc: input.muc as ChatNotifyLevel,
      cuocTroChuyenId: input.cuocTroChuyenId ?? null,
      tu: input.tu ?? null,
      den: input.den ?? null,
    });
  }

  @Get('lien-lac/cuoc-tro-chuyen')
  list(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return listConversations(this.prisma, me);
  }

  @Post('lien-lac/mot-mot')
  @HttpCode(200)
  direct(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ nguoiId: zUuid }).strict(), body);
    return openDirect(this.prisma, me, input.nguoiId);
  }

  @Post('lien-lac/nhom')
  group(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(z.object({ ten: z.string().trim().min(1).max(120), thanhVienIds: z.array(zUuid).max(199).optional() }).strict(), body);
    return createGroup(this.prisma, me, input.ten, input.thanhVienIds ?? []);
  }

  @Post('lien-lac/doi-tuong')
  @HttpCode(200)
  async objectChat(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.requireCreate(me);
    const input = parseInput(z.object({ loai: z.string().trim().min(1).max(40), ma: zUuid, thanhVienIds: z.array(zUuid).max(199).optional() }).strict(), body);
    const id = await openObjectConversation(this.prisma, me, input.loai, input.ma, input.thanhVienIds ?? []);
    return getConversation(this.prisma, me, id);
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id')
  one(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    return getConversation(this.prisma, me, parseInput(zUuid, id));
  }

  @Put('lien-lac/cuoc-tro-chuyen/:id')
  rename(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ ten: z.string().trim().min(1).max(120) }).strict(), body);
    return renameGroup(this.prisma, me, parseInput(zUuid, id), input.ten);
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/thanh-vien')
  add(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ nguoiIds: z.array(zUuid).min(1).max(199) }).strict(), body);
    return addMembers(this.prisma, me, parseInput(zUuid, id), input.nguoiIds);
  }

  @Delete('lien-lac/cuoc-tro-chuyen/:id/thanh-vien/:userId')
  remove(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('userId') userId: string) {
    this.requireUse(me);
    return removeMember(this.prisma, me, parseInput(zUuid, id), parseInput(zUuid, userId));
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/chuyen-quan-tri')
  @HttpCode(200)
  transfer(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ nguoiId: zUuid }).strict(), body);
    return transferAdmin(this.prisma, me, parseInput(zUuid, id), input.nguoiId);
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/luu-tru')
  @HttpCode(200)
  archive(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    return archiveGroup(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/ghim')
  @HttpCode(200)
  pin(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ ghim: z.boolean() }).strict(), body);
    return pinConversation(this.prisma, me, parseInput(zUuid, id), input.ghim);
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/tat-tieng')
  @HttpCode(200)
  mute(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ den: zInstant.nullable() }).strict(), body);
    return muteConversation(this.prisma, me, parseInput(zUuid, id), input.den);
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/tin')
  messages(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('truocSeq') before?: string, @Query('gioiHan') limit?: string) {
    this.requireUse(me);
    const parsedLimit = parseSeq(limit, 'Giới hạn', 100) ?? 100;
    if (parsedLimit < 1 || parsedLimit > 200) throw new BadRequestException('Giới hạn không hợp lệ.');
    return listMessages(this.prisma, me, parseInput(zUuid, id), parseSeq(before, 'Số thứ tự', null), parsedLimit);
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/tin')
  send(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(SendInput, body);
    return sendMessage(this.prisma, me, parseInput(zUuid, id), {
      clientMessageId: input.clientMessageId,
      noiDung: input.noiDung,
      traLoiId: input.traLoiId,
      nhac: input.nhac ?? [],
      nhacTatCa: input.nhacTatCa ?? false,
      soanLuc: input.soanLuc ?? null,
      guiKhiMatMang: input.guiKhiMatMang ?? false,
    });
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/tin/:messageId/thu-hoi')
  @HttpCode(200)
  recall(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('messageId') messageId: string) {
    this.requireUse(me);
    return recallMessage(this.prisma, me, parseInput(zUuid, id), parseInput(zUuid, messageId));
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/tin/:messageId/da-xem')
  seen(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('messageId') messageId: string) {
    this.requireUse(me);
    return readers(this.prisma, me, parseInput(zUuid, id), parseInput(zUuid, messageId));
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/da-doc')
  @HttpCode(200)
  read(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(z.object({ seq: z.number().int().min(0).max(1_000_000_000) }).strict(), body);
    return markRead(this.prisma, me, parseInput(zUuid, id), input.seq);
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/tim')
  search(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('q') q?: string) {
    this.requireUse(me);
    return searchMessages(this.prisma, me, parseInput(zUuid, id), q ?? '');
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/tep')
  files(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireUse(me);
    return listFiles(this.prisma, me, parseInput(zUuid, id));
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/cap-nhat')
  updates(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('sauSeq') after?: string) {
    this.requireUse(me);
    return listUpdates(this.prisma, me, parseInput(zUuid, id), parseSeq(after, 'Số thứ tự', 0) ?? 0);
  }

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireUse(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'LIEN_LAC_DUNG')) throw new ForbiddenException('Bạn không có quyền nhắn tin.');
  }

  private requireCreate(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'LIEN_LAC_NHOM_TAO')) throw new ForbiddenException('Bạn không có quyền tạo nhóm.');
  }
}
