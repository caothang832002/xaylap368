// M29-1 (docs/62 mục 4, 5): API nhắn tin. Kênh WebSocket là M29-4. Đẩy điện thoại là M29-5.
// M29-9: tài khoản ngoài vào /lien-lac khi dự án bật cờ nhắn tin. Không gắn @ExternalAllowed.
import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, Param, Post, Put, Query, Req, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { AccessLogService } from '../access/access-log.service.js';
import { externalChatEnabled } from '../access/external-access.js';
import { can, canAnywhere, type UserContext } from '../access/user-context.js';
import { CurrentUser, Public } from '../auth/auth.guard.js';
import { parseInput, zUuid } from '../common/validation.js';
import type { ChatNotifyLevel } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CALL_PROVIDERS } from './chat-config.js';
import { CHAT_UPLOAD_CEILING_BYTES } from './chat-files.js';
import { openObjectConversation } from './chat-groups.js';
import { parseChatCursor } from './chat-realtime.js';
import { linkEvidence, listEvidenceTargets, prefillEvidence, previewEvidence } from './chat-evidence.js';
import { EVIDENCE_TARGETS } from './chat-evidence-snapshot.js';
import { listPushSubscriptions, registerPush, revokePush, vapidPublicConfig } from './chat-push-send.js';
import { coordinateText, MESSAGE_PAGE_SIZE, roundAccuracyMeters } from './chat-rules.js';
import {
  answerCall, checkCallConnection, declineCall, endCall, getCall, handleCallWebhook, issueCallToken, joinCall, leaveCall, listMyCalls, setScreenShare, startCall, startQuickMeeting,
} from './call.service.js';
import { listRecordings, startRecording, stopRecording } from './call-recording.js';
import {
  ackNotice, addMembers, archiveGroup, createGroup, directory, getConfig, getConversation, getNotice, getNotifyPref, lienLacStats, listConversations, listFiles, listMessages, listRealtimeUpdates, listUpdates, markRead, muteConversation, openDirect, pinConversation, readers, readChatFile, recallMessage, removeMember, renameGroup, searchMessages, sendChatFile, sendMessage, setConfig, setNotifyPref, transferAdmin,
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
  thoiHanMaVaoPhongPhut: z.number().int().min(1).max(60).optional(),
  tenVietTat: z.string().trim().max(20).nullable().optional(),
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

const SendShared = {
  clientMessageId: zUuid,
  traLoiId: zUuid.optional(),
  nhac: z.array(zUuid).max(100).optional(),
  nhacTatCa: z.boolean().optional(),
  soanLuc: zInstant.optional(),
  guiKhiMatMang: z.boolean().optional(),
};

function zCoord(limit: number, label: string) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = coordinateText(value, limit);
    if (text == null) {
      ctx.addIssue({ code: 'custom', message: `${label} không hợp lệ.` });
      return z.NEVER;
    }
    return text;
  });
}

const SendText = z.object({
  ...SendShared,
  loai: z.literal('VAN_BAN').optional(),
  noiDung: z.string().trim().min(1).max(4000),
}).strict();

const SendPlace = z.object({
  ...SendShared,
  loai: z.literal('VI_TRI'),
  noiDung: z.string().trim().max(4000).optional(),
  viDo: zCoord(90, 'Vĩ độ'),
  kinhDo: zCoord(180, 'Kinh độ'),
  doChinhXac: z.number().finite().min(0).max(1_000_000).optional(),
  nhan: z.string().trim().max(200).optional(),
}).strict();

const SendInput = z.union([SendPlace, SendText]);

const FileFields = z.object({
  clientMessageId: zUuid,
  noiDung: z.string().trim().max(4000).optional(),
  soanLuc: zInstant.optional(),
  guiKhiMatMang: z.union([z.boolean(), z.enum(['true', 'false', '1', '0'])]).optional(),
}).strict();

const B64URL = /^[A-Za-z0-9_-]+$/;
const RegisterPushInput = z.object({
  diaChi: z.string().trim().min(1).max(2000),
  khoaP256dh: z.string().regex(B64URL).min(16).max(200),
  khoaXacThuc: z.string().regex(B64URL).min(8).max(200),
  nhan: z.string().trim().min(1).max(80).optional(),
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

function parseIdList(value: string | undefined): string[] {
  const ids = (value ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  if (ids.length < 1 || ids.length > 20) throw new BadRequestException('Chỉ gắn từ 1 đến 20 tin một lần.');
  return ids.map((id) => parseInput(zUuid, id));
}

@Controller()
export class ChatController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accessLog: AccessLogService,
  ) {}

  @Get('lien-lac/cau-hinh')
  getSettings(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    this.requireUse(me);
    return getConfig(this.prisma);
  }

  @Put('lien-lac/cau-hinh')
  setSettings(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    if (!can(me, 'LIEN_LAC_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình liên lạc.');
    return setConfig(this.prisma, me, parseInput(ConfigInput, body));
  }

  @Post('lien-lac/cau-hinh/kiem-tra-ket-noi')
  @HttpCode(200)
  checkConnection(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    if (!can(me, 'LIEN_LAC_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình liên lạc.');
    return checkCallConnection(this.prisma);
  }

  @Get('lien-lac/so-lieu')
  stats(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    if (!can(me, 'LIEN_LAC_CAU_HINH', null)) throw new ForbiddenException('Bạn không có quyền cấu hình liên lạc.');
    return lienLacStats(this.prisma);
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

  @Get('lien-lac/khoa-day')
  pushKey(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    this.requireUse(me);
    return vapidPublicConfig();
  }

  @Get('lien-lac/dang-ky-day')
  pushList(@CurrentUser() me: UserContext) {
    this.denyExternal(me);
    this.requireUse(me);
    return listPushSubscriptions(this.prisma, me.userId);
  }

  @Post('lien-lac/dang-ky-day')
  @HttpCode(200)
  pushRegister(@CurrentUser() me: UserContext, @Body() body: unknown, @Headers('user-agent') userAgent?: string | string[]) {
    this.denyExternal(me);
    this.requireUse(me);
    const input = parseInput(RegisterPushInput, body);
    const agent = Array.isArray(userAgent) ? userAgent[0] : userAgent;
    return registerPush(this.prisma, me.userId, input, agent);
  }

  @Delete('lien-lac/dang-ky-day/:id')
  @HttpCode(200)
  pushRevoke(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.denyExternal(me);
    this.requireUse(me);
    return revokePush(this.prisma, me.userId, parseInput(zUuid, id));
  }

  @Get('lien-lac/cuoc-tro-chuyen')
  list(@CurrentUser() me: UserContext) {
    this.requireUse(me);
    return listConversations(this.prisma, me);
  }

  @Get('lien-lac/cap-nhat')
  feed(@CurrentUser() me: UserContext, @Query('sau') after?: string) {
    this.requireUse(me);
    return listRealtimeUpdates(this.prisma, me, parseChatCursor(after));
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
    const input = parseInput(z.object({
      ten: z.string().trim().min(1).max(120),
      thanhVienIds: z.array(zUuid).max(199).optional(),
      duAnId: zUuid.optional(),
    }).strict(), body);
    return createGroup(this.prisma, me, input.ten, input.thanhVienIds ?? [], input.duAnId ?? null);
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
    const parsedLimit = parseSeq(limit, 'Giới hạn', MESSAGE_PAGE_SIZE) ?? MESSAGE_PAGE_SIZE;
    if (parsedLimit < 1 || parsedLimit > 200) throw new BadRequestException('Giới hạn không hợp lệ.');
    return listMessages(this.prisma, me, parseInput(zUuid, id), parseSeq(before, 'Số thứ tự', null), parsedLimit);
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/tin')
  send(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireUse(me);
    const input = parseInput(SendInput, body);
    const shared = {
      clientMessageId: input.clientMessageId,
      traLoiId: input.traLoiId,
      nhac: input.nhac ?? [],
      nhacTatCa: input.nhacTatCa ?? false,
      soanLuc: input.soanLuc ?? null,
      guiKhiMatMang: input.guiKhiMatMang ?? false,
    };
    if (input.loai === 'VI_TRI') {
      return sendMessage(this.prisma, me, parseInput(zUuid, id), {
        ...shared,
        kind: 'VI_TRI',
        noiDung: input.noiDung?.trim() ? input.noiDung : null,
        viDo: input.viDo,
        kinhDo: input.kinhDo,
        doChinhXac: input.doChinhXac == null ? null : roundAccuracyMeters(input.doChinhXac),
        nhan: input.nhan?.trim() ? input.nhan : null,
      });
    }
    return sendMessage(this.prisma, me, parseInput(zUuid, id), {
      ...shared,
      kind: 'VAN_BAN',
      noiDung: input.noiDung,
      viDo: null,
      kinhDo: null,
      doChinhXac: null,
      nhan: null,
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

  @Post('lien-lac/cuoc-tro-chuyen/:id/tep')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: CHAT_UPLOAD_CEILING_BYTES } }))
  sendFile(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @UploadedFile() file: { buffer?: Buffer; originalname?: string } | undefined,
    @Body() body: unknown,
  ) {
    this.requireUse(me);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp (trường "tep").');
    const input = parseInput(FileFields, body);
    const flag = input.guiKhiMatMang;
    return sendChatFile(this.prisma, me, parseInput(zUuid, id), file.buffer, file.originalname ?? 'tep', {
      clientMessageId: input.clientMessageId,
      noiDung: input.noiDung?.trim() ? input.noiDung : null,
      soanLuc: input.soanLuc ?? null,
      guiKhiMatMang: flag === true || flag === 'true' || flag === '1',
    });
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/tep/:fileId/thu-nho')
  thumbnail(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('fileId') fileId: string) {
    return this.bytes(me, id, fileId, true);
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/tep/:fileId')
  download(@CurrentUser() me: UserContext, @Param('id') id: string, @Param('fileId') fileId: string) {
    return this.bytes(me, id, fileId, false);
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/cap-nhat')
  updates(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('sauSeq') after?: string) {
    this.requireUse(me);
    return listUpdates(this.prisma, me, parseInput(zUuid, id), parseSeq(after, 'Số thứ tự', 0) ?? 0);
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/can-cu/doi-tuong')
  evidenceTargets(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('loai') loai?: string, @Query('tim') tim?: string) {
    this.denyExternal(me);
    this.requireUse(me);
    return listEvidenceTargets(this.prisma, me, parseInput(zUuid, id), loai ?? '', (tim ?? '').trim());
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/can-cu/xem-truoc')
  evidencePreview(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('tinIds') tinIds?: string) {
    this.denyExternal(me);
    this.requireUse(me);
    return previewEvidence(this.prisma, me, parseInput(zUuid, id), parseIdList(tinIds));
  }

  @Get('lien-lac/cuoc-tro-chuyen/:id/can-cu/lap-moi')
  evidencePrefill(
    @CurrentUser() me: UserContext,
    @Param('id') id: string,
    @Query('loai') loai?: string,
    @Query('tinIds') tinIds?: string,
    @Query('duAnId') duAnId?: string,
  ) {
    this.denyExternal(me);
    this.requireUse(me);
    return prefillEvidence(this.prisma, me, parseInput(zUuid, id), loai ?? '', parseIdList(tinIds), duAnId ? parseInput(zUuid, duAnId) : null);
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/can-cu')
  @HttpCode(201)
  evidenceLink(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.denyExternal(me);
    this.requireUse(me);
    const input = parseInput(z.object({
      tinIds: z.array(zUuid).min(1).max(20),
      loai: z.enum(EVIDENCE_TARGETS),
      doiTuongId: zUuid,
      ghiChu: z.string().trim().max(1000).optional(),
    }).strict(), body);
    return linkEvidence(this.prisma, me, parseInput(zUuid, id), {
      tinIds: input.tinIds,
      loai: input.loai,
      doiTuongId: input.doiTuongId,
      ghiChu: input.ghiChu?.trim() ? input.ghiChu.trim() : null,
    });
  }

  @Post('lien-lac/cuoc-tro-chuyen/:id/goi')
  @HttpCode(200)
  call(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCall(me);
    const input = parseInput(z.object({ loai: z.enum(['THOAI', 'VIDEO']) }).strict(), body);
    return startCall(this.prisma, me, parseInput(zUuid, id), input.loai);
  }

  @Get('lien-lac/cuoc-goi-cua-toi')
  myCalls(@CurrentUser() me: UserContext) {
    this.requireCall(me);
    return listMyCalls(this.prisma, me);
  }

  @Get('lien-lac/cuoc-goi/:id')
  callOne(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return getCall(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/nghe')
  @HttpCode(200)
  answer(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return answerCall(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/tu-choi')
  @HttpCode(200)
  decline(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return declineCall(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/vao')
  @HttpCode(200)
  join(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return joinCall(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/roi')
  @HttpCode(200)
  leave(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return leaveCall(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/ket-thuc')
  @HttpCode(200)
  finish(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return endCall(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/ma-vao-phong')
  @HttpCode(200)
  joinToken(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return issueCallToken(this.prisma, me, parseInput(zUuid, id));
  }

  @Post('lien-lac/cuoc-goi/:id/chia-se-man-hinh')
  @HttpCode(200)
  screen(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCall(me);
    const input = parseInput(z.object({ bat: z.boolean() }).strict(), body);
    return setScreenShare(this.prisma, me, parseInput(zUuid, id), input.bat);
  }

  /** M29-11: bật ghi âm (AM_THANH) hoặc ghi hình (HINH_VA_TIENG). Báo mọi người trước khi gửi lệnh ghi. */
  @Post('lien-lac/cuoc-goi/:id/ghi')
  @HttpCode(200)
  record(@CurrentUser() me: UserContext, @Param('id') id: string, @Body() body: unknown) {
    this.requireCall(me);
    const input = parseInput(z.object({ loai: z.enum(['AM_THANH', 'HINH_VA_TIENG']).optional() }).strict(), body ?? {});
    return startRecording(this.prisma, me, parseInput(zUuid, id), input.loai ?? 'AM_THANH');
  }

  @Post('lien-lac/cuoc-goi/:id/dung-ghi')
  @HttpCode(200)
  stopRecord(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    return stopRecording(this.prisma, me, parseInput(zUuid, id));
  }

  /** M29-11: các lần ghi của cuộc gọi. Mỗi lượt xem ghi nhật ký truy cập (nhóm GHI_AM_CUOC_GOI). */
  @Get('lien-lac/cuoc-goi/:id/ban-ghi')
  async recordings(@CurrentUser() me: UserContext, @Param('id') id: string) {
    this.requireCall(me);
    const sessionId = parseInput(zUuid, id);
    const rows = await listRecordings(this.prisma, me, sessionId);
    await this.accessLog.record({
      kind: 'XEM_NHAY_CAM', userId: me.userId, username: me.username, category: 'GHI_AM_CUOC_GOI', projectId: null,
      method: 'GET', path: `lien-lac/cuoc-goi/${sessionId}/ban-ghi`, detail: { phienId: sessionId, soBanGhi: rows.length },
    });
    return rows;
  }

  @Post('lien-lac/hop-nhanh')
  @HttpCode(200)
  quick(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.denyExternal(me);
    this.requireCall(me);
    const input = parseInput(z.object({
      loai: z.string().trim().min(1).max(40),
      ma: zUuid,
      loaiGoi: z.enum(['THOAI', 'VIDEO']).optional(),
      thanhVienIds: z.array(zUuid).max(199).optional(),
    }).strict(), body);
    return startQuickMeeting(this.prisma, me, input.loai, input.ma, input.loaiGoi ?? 'THOAI', input.thanhVienIds ?? []);
  }

  /** Nhà cung cấp không có mã đăng nhập. Chữ ký kiểm trên đúng byte thân yêu cầu. */
  @Public()
  @Post('lien-lac/goi/webhook')
  @HttpCode(200)
  webhook(@Req() req: { rawBody?: Buffer; header(name: string): string | undefined }) {
    return handleCallWebhook(this.prisma, req.rawBody, req.header('x-goi-chu-ky') ?? req.header('authorize'));
  }

  private async bytes(me: UserContext, conversationId: string, fileId: string, thumbnail: boolean): Promise<StreamableFile> {
    this.requireUse(me);
    const payload = await readChatFile(this.prisma, me, parseInput(zUuid, conversationId), parseInput(zUuid, fileId), thumbnail);
    return new StreamableFile(payload.buffer, {
      type: payload.mimeType,
      disposition: thumbnail ? 'inline' : `attachment; filename*=UTF-8''${encodeURIComponent(payload.fileName)}`,
    });
  }

  private denyExternal(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
  }

  private requireUse(me: UserContext): void {
    if (me.external) {
      if (!externalChatEnabled(me)) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
      return;
    }
    if (!canAnywhere(me, 'LIEN_LAC_DUNG')) throw new ForbiddenException('Bạn không có quyền nhắn tin.');
  }

  private requireCall(me: UserContext): void {
    if (me.external) {
      if (!externalChatEnabled(me)) throw new ForbiddenException('Tài khoản ngoài không được dùng chức năng này.');
      return;
    }
    if (!canAnywhere(me, 'LIEN_LAC_DUNG') || !canAnywhere(me, 'LIEN_LAC_GOI')) {
      throw new ForbiddenException('Bạn không có quyền gọi.');
    }
  }

  private requireCreate(me: UserContext): void {
    this.denyExternal(me);
    if (!canAnywhere(me, 'LIEN_LAC_NHOM_TAO')) throw new ForbiddenException('Bạn không có quyền tạo nhóm.');
  }
}
