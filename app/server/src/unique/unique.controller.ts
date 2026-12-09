// docs/72 — API hồ sơ thông minh. PL-01, PL-05, PL-09, PL-11, PL-12, PL-13, PL-15, PL-17, PL-18, PL-78, PL-81, PL-83, PL-84.
// Tất cả căn cứ chưa đối chiếu bản gốc. Chỉ cảnh báo hoặc đề xuất, không chặn nghiệp vụ.
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query } from '@nestjs/common';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { can, type UserContext } from '../access/user-context.js';
import { LOCAL_RULE_PROVIDER, resolveAiProvider, type AiProvider, type DiaryProposal } from '../ai/ai-provider.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { changeNumber, noticeDueDate } from '../changes/changes-calc.js';
import { entrySights } from '../correspondence/access.js';
import { changeConfig } from '../changes/changes.controller.js';
import { deadlinesConfig } from '../deadlines/deadlines-queries.js';
import { equipmentEligibility, insuranceCoverage, latestInspections } from '../deadlines/deadlines-calc.js';
import { shiftConfig } from '../labor/labor.controller.js';
import { resolveShift, shiftWhere } from '../labor/shift-config.js';
import { LegalRulesService } from '../legal/legal-rules.service.js';
import { checkKeyPersonnel, type PersonnelFacts } from '../personnel/pl09.js';
import { keyPersonnelFacts } from '../personnel/employee-dispatch.js';
import { hrDataMentioned } from '../personnel/hr-ai-guard.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { daysBetween } from '../reminders/reminders.js';
import { computeCpm } from '../schedule/schedule-cpm.js';
import { projectCalendar } from '../schedule/schedule-queries.js';
import { forecastCapital } from './capital.js';
import { crossCheck, isConcretePour, isHeavyRainText, isMaterialLayer } from './cross-check.js';
import { DELAY_REASON_LABEL, draftExtensionLetter, type DelayReason } from './extension-letter.js';
import { handbookGap, mergeHandbookTests, type HandbookTest } from './handbook.js';
import { mapLawChanges, type ContractRegimeRow } from './law-map.js';
import { forecastDaysFromHourly, forecastUrl, rainWarnings, RAIN_LEGAL_NOTE, suggestRainCode, type ForecastDay } from './rain-schedule.js';
import { inspectionReadiness } from './readiness.js';
import { speechConfig, transcribeVietnamese } from './speech.js';
import { AI_FEATURE_VOICE_PACK, composeVoicePack, type VoicePack } from './voice-pack.js';

const INSPECTION_SOON_DAYS = 30;
const SUBMITTED = ['CHO_DUYET', 'DA_DUYET', 'DA_GUI', 'DUOC_CHAP_NHAN', 'DA_CHOT'] as const;
const REASONS = ['MUA', 'CHUA_MAT_BANG', 'CHO_BAN_VE', 'CHO_CHU_DAU_TU'] as const;

const LineInput = z.object({
  moTa: z.string().trim().min(1).max(2000),
  khoiLuong: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/u, 'Khối lượng là số, tối đa 4 chữ số lẻ.').nullable().optional(),
  donVi: z.string().trim().max(40).nullable().optional(),
  dongBoqKey: zUuid.nullable().optional(),
  hangMucId: zUuid.nullable().optional(),
});
const IncidentInput = z.object({
  loai: z.enum(['AN_TOAN', 'CHAT_LUONG', 'DUNG_THI_CONG', 'THAY_DOI_THIET_KE', 'KIEN_NGHI', 'Y_KIEN_GIAM_SAT']),
  mucDo: z.enum(['NHE', 'TRUNG_BINH', 'NANG']),
  moTa: z.string().trim().min(1).max(2000),
  hangMucId: zUuid.nullable().optional(),
});
const ResourceInput = z.object({
  ten: z.string().trim().min(1).max(200),
  soLuong: z.string().regex(/^\d{1,12}(\.\d{1,4})?$/u, 'Số lượng là số.'),
});
const SaveInput = z.object({
  deXuatId: zUuid,
  khoaDongBo: z.string().min(8).max(100),
  ngay: zDate,
  ca: z.string().trim().min(1).max(20).optional(),
  hopDongId: zUuid.nullable().optional(),
  luuPhieu: z.boolean().default(false),
  dieuKienThiCong: z.string().trim().max(2000).nullable().optional(),
  thoiTiet: z.object({ sang: z.string().trim().max(500).nullable().optional(), chieu: z.string().trim().max(500).nullable().optional(), dem: z.string().trim().max(500).nullable().optional() }).optional(),
  nhanLuc: z.array(ResourceInput).max(50).default([]),
  thietBi: z.array(ResourceInput).max(50).default([]),
  congViec: z.array(LineInput).max(50).default([]),
  suCo: z.array(IncidentInput).max(20).default([]),
  kienNghi: z.array(IncidentInput).max(20).default([]),
});
const MoneyInput = z.string().regex(/^\d{1,15}$/u, 'Số tiền là số nguyên đồng, không có dấu phẩy.').transform((value) => BigInt(value));
const PlanInput = z.object({
  nam: z.number().int().min(2000).max(2100),
  soTienVnd: MoneyInput,
  soNgayCoQuan: z.number().int().min(0).max(365).nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});
const AgencyInput = z.object({
  kyId: zUuid,
  ngayGui: zDate.nullable().optional(),
  tenCoQuan: z.string().trim().max(200).nullable().optional(),
  ngayTienVe: zDate.nullable().optional(),
  soTienVnd: MoneyInput.nullable().optional(),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
});
const ExtensionInput = z.object({
  hopDongId: zUuid,
  lyDo: z.enum(REASONS),
  tuNgay: zDate,
  denNgay: zDate,
  lapThayDoi: z.boolean().default(true),
});
const LawInput = z.object({
  ma: z.string().trim().regex(/^[A-Z0-9-]{3,40}$/u, 'Mã chỉ gồm chữ in hoa, số và gạch ngang.'),
  ten: z.string().trim().min(3).max(300),
  thayCho: z.string().trim().max(300).nullable().optional(),
  hieuLuc: zDate,
  mauBieu: z.string().trim().min(3).max(2000),
  dieuKhoanChuyenTiep: z.string().trim().max(2000).nullable().optional(),
});
const HandbookInput = z.object({
  ma: z.string().trim().min(1).max(40),
  ten: z.string().trim().min(1).max(300),
  ghiChu: z.string().trim().max(1000).nullable().optional(),
  thiNghiem: z.array(z.object({
    ten: z.string().trim().min(1).max(200),
    soLanToiThieu: z.number().int().min(0).max(100),
    saiSoGhiChu: z.string().trim().max(500).nullable().optional(),
  })).max(30),
});

function todayIso(): string {
  return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
}
function asDay(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}
function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
function vnDay(date: Date): string {
  return new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}
function addDays(value: string, days: number): string {
  const date = asDay(value);
  date.setUTCDate(date.getUTCDate() + days);
  return iso(date);
}
function blank(value: string | null | undefined): string | null {
  const text = value?.trim() ?? '';
  return text.length ? text : null;
}

@Controller()
export class UniqueController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly legal: LegalRulesService,
  ) {}

  private async projectOr404(scoped: ScopedPrisma, projectId: string) {
    if (!zUuid.safeParse(projectId).success) throw new NotFoundException('Không tìm thấy dự án.');
    const project = await scoped.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Không tìm thấy dự án.');
    return project;
  }

  // ---------------------------------------------------------------- Nói một lần

  @Post('du-an/:projectId/nhat-ky/goi-giay')
  async propose(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const input = parseInput(z.object({
      vanBan: z.string().trim().max(5000).optional(),
      amThanh: z.string().max(1_500_000).optional(),
      kieuAmThanh: z.string().trim().max(80).optional(),
      hopDongId: zUuid.nullable().optional(),
      ngay: zDate.optional(),
    }), body);

    const setting = await scoped.projectAiSetting.findUnique({ where: { projectId } });
    const allowExternal = setting?.allowExternal ?? false;
    let vanBan = input.vanBan?.trim() ?? '';
    let nhanDang = { vanBan: vanBan || null, loi: null as string | null, daGoiDichVu: false };
    if (!vanBan && input.amThanh) {
      // PL-17: âm thanh chỉ rời máy chủ khi dự án đã bật gửi dữ liệu ra ngoài. Không có cờ thì không gọi dịch vụ.
      if (!allowExternal || !speechConfig()) {
        nhanDang = {
          vanBan: null,
          loi: allowExternal
            ? 'Chưa cấu hình dịch vụ nhận dạng giọng nói. Hãy dùng micro của trình duyệt hoặc dán chữ.'
            : 'Dự án chưa bật cho phép gửi dữ liệu ra ngoài (PL-17). Hãy dùng micro của trình duyệt hoặc dán chữ, không gửi âm thanh.',
          daGoiDichVu: false,
        };
      } else {
        nhanDang = await transcribeVietnamese(input.amThanh, input.kieuAmThanh || 'audio/webm');
        vanBan = nhanDang.vanBan ?? '';
      }
    }
    if (!vanBan) {
      return { deXuatId: null, goi: null, nhanDang, daCauHinhNhanDang: speechConfig() !== null };
    }

    let boqLines: { lineKey: string; code: string | null; description: string; unit: string | null }[] = [];
    if (input.hopDongId) {
      const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId }, select: { projectId: true } });
      if (contract?.projectId === projectId) {
        const version = await scoped.contractVersion.findFirst({ where: { contractId: input.hopDongId, status: 'HIEU_LUC' }, orderBy: { seq: 'desc' }, select: { id: true } });
        if (version) {
          boqLines = (await scoped.boqLine.findMany({ where: { versionId: version.id }, select: { lineKey: true, code: true, description: true, unit: true } })).map((line) => ({
            lineKey: line.lineKey, code: line.code, description: line.description, unit: line.unit,
          }));
        }
      }
    }
    const wbsNodes = await scoped.wbsNode.findMany({ where: { projectId }, select: { id: true, name: true } });
    const coDuLieuNhanSu = allowExternal ? await hrDataMentioned(this.prisma, vanBan) : false;
    let provider: AiProvider = resolveAiProvider(allowExternal, { coDuLieuNhanSu });
    let proposal: DiaryProposal;
    let ghiChuAi: string | null = coDuLieuNhanSu ? 'Nội dung có dữ liệu hồ sơ nhân viên nên không gửi ra dịch vụ ngoài.' : null;
    try {
      proposal = await provider.proposeDiary(vanBan, { boqLines, wbsNodes });
    } catch {
      ghiChuAi = 'Không gọi được dịch vụ sắp chữ. Đã dùng quy tắc trên máy chủ.';
      provider = LOCAL_RULE_PROVIDER;
      proposal = await provider.proposeDiary(vanBan, { boqLines, wbsNodes });
    }
    const goi = composeVoicePack(vanBan, { boqLines, wbsNodes }, proposal);
    const saved = await scoped.aiProposal.create({
      data: {
        projectId,
        feature: AI_FEATURE_VOICE_PACK,
        providerCode: provider.code,
        external: provider.external || nhanDang.daGoiDichVu,
        requestedById: me.userId,
        inputText: vanBan,
        output: JSON.parse(JSON.stringify(goi)),
      },
    });
    await writeAudit(this.prisma, { entityType: 'AiProposal', entityId: saved.id, action: 'AI_DE_XUAT', projectId, userId: me.userId, after: { chucNang: AI_FEATURE_VOICE_PACK, nhaCungCap: provider.code, goiRaNgoai: provider.external || nhanDang.daGoiDichVu } });
    return { deXuatId: saved.id, goi, nhanDang, ghiChuAi, daCauHinhNhanDang: speechConfig() !== null, nhaCungCap: { ma: provider.code, ten: provider.name, goiRaNgoai: provider.external } };
  }

  @Post('du-an/:projectId/nhat-ky/goi-giay/luu')
  async savePack(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'NHAT_KY_LAP', projectId);
    const input = parseInput(SaveInput, body);
    if (input.ngay > asDay(todayIso())) throw new BadRequestException('Không lập nhật ký cho ngày chưa đến.');
    const proposal = await scoped.aiProposal.findUnique({ where: { id: input.deXuatId } });
    if (!proposal || proposal.projectId !== projectId || proposal.feature !== AI_FEATURE_VOICE_PACK || proposal.requestedById !== me.userId) {
      throw new NotFoundException('Không tìm thấy lần soạn giấy của bạn.');
    }
    if (input.luuPhieu) {
      requirePermission(me, 'NGHIEM_THU_LAP', projectId);
      if (!input.hopDongId) throw new BadRequestException('Cần chọn hợp đồng để lập phiếu yêu cầu nghiệm thu.');
      if (!input.congViec.length) throw new BadRequestException('Phiếu yêu cầu cần ít nhất một dòng công việc.');
    }
    if (input.hopDongId) {
      const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId }, select: { projectId: true } });
      if (contract?.projectId !== projectId) throw new BadRequestException('Hợp đồng không thuộc dự án này.');
    }
    const shifts = await shiftConfig(this.prisma);
    const ca = resolveShift(shifts, input.ca ?? 'CA_NGAY');
    const duplicate = await scoped.siteDiary.findFirst({ where: { projectId, date: input.ngay, ...shiftWhere(shifts, ca.shiftCode), authorId: me.userId, correctsDiaryId: null }, select: { id: true } });
    if (duplicate) throw new ConflictException({ message: 'Bạn đã có nhật ký cho ngày và ca này. Hãy mở nhật ký đó để sửa.', nhatKyDaCoId: duplicate.id });

    const wbsIds = [...new Set([...input.congViec, ...input.suCo, ...input.kienNghi].map((row) => row.hangMucId).filter((id): id is string => Boolean(id)))];
    const knownWbs = new Set(wbsIds.length ? (await scoped.wbsNode.findMany({ where: { projectId, id: { in: wbsIds } }, select: { id: true } })).map((row) => row.id) : []);
    const lineKeys = [...new Set(input.congViec.map((row) => row.dongBoqKey).filter((id): id is string => Boolean(id)))];
    const knownKeys = new Set(input.hopDongId && lineKeys.length
      ? (await scoped.boqLine.findMany({ where: { contractId: input.hopDongId, lineKey: { in: lineKeys } }, select: { lineKey: true }, distinct: ['lineKey'] })).map((row) => row.lineKey)
      : []);
    const keepWbs = (id: string | null | undefined) => (id && knownWbs.has(id) ? id : null);
    const keepKey = (id: string | null | undefined) => (id && knownKeys.has(id) ? id : null);

    const incidents = [...input.suCo, ...input.kienNghi];
    const result = await scoped.$transaction(async (tx) => {
      const diary = await tx.siteDiary.create({
        data: {
          projectId,
          contractId: input.hopDongId ?? null,
          date: input.ngay,
          shift: ca.shift,
          shiftCode: ca.shiftCode,
          authorId: me.userId,
          syncKey: input.khoaDongBo,
          weatherMorning: blank(input.thoiTiet?.sang) ?? (blank(input.thoiTiet?.chieu) || blank(input.thoiTiet?.dem) ? null : blank(input.dieuKienThiCong)),
          weatherAfternoon: blank(input.thoiTiet?.chieu),
          weatherNight: blank(input.thoiTiet?.dem),
          generalNote: 'Soạn từ lời nói. Cần người lập xem lại từng dòng trước khi gửi xác nhận. CHUA-DOI-CHIEU Phụ lục IIa Nghị định 207/2026.',
          workLines: { create: input.congViec.map((line, index) => ({ projectId, description: line.moTa, quantity: line.khoiLuong ?? null, unit: blank(line.donVi), boqLineKey: keepKey(line.dongBoqKey), wbsNodeId: keepWbs(line.hangMucId), aiProposalId: proposal.id, aiStatus: 'DE_XUAT', sortOrder: index })) },
          resources: {
            create: [
              ...input.nhanLuc.map((row, index) => ({ projectId, kind: 'NHAN_LUC' as const, name: row.ten, quantity: row.soLuong, unit: 'người', sortOrder: index })),
              ...input.thietBi.map((row, index) => ({ projectId, kind: 'THIET_BI' as const, name: row.ten, quantity: row.soLuong, unit: 'cái', sortOrder: index })),
            ],
          },
          incidents: { create: incidents.map((row, index) => ({ projectId, type: row.loai, severity: row.mucDo, description: row.moTa, wbsNodeId: keepWbs(row.hangMucId), aiProposalId: proposal.id, aiStatus: 'DE_XUAT' as const, sortOrder: index })) },
        },
      });
      let yeuCauId: string | null = null;
      if (input.luuPhieu && input.hopDongId) {
        const first = input.congViec.find((line) => line.khoiLuong) ?? input.congViec[0]!;
        const request = await tx.acceptanceRequest.create({
          data: {
            projectId,
            contractId: input.hopDongId,
            type: 'CONG_VIEC',
            wbsNodeId: keepWbs(first.hangMucId),
            location: keepWbs(first.hangMucId) ? null : first.moTa.slice(0, 300),
            requestedDate: input.ngay,
            requestedById: me.userId,
            note: `Phiếu nháp từ lời nói (${proposal.id}). CHUA-DOI-CHIEU: cần người lập đối chiếu trước khi lập biên bản. ${first.moTa}`,
          },
        });
        yeuCauId = request.id;
      }
      await tx.aiProposal.update({ where: { id: proposal.id }, data: { diaryId: diary.id } });
      await writeAudit(tx, { entityType: 'SiteDiary', entityId: diary.id, action: 'TAO', projectId, userId: me.userId, after: { nguon: 'GOI_GIAY', deXuatId: proposal.id, yeuCauId } });
      return { nhatKyId: diary.id, yeuCauId };
    });
    return {
      ...result,
      nhan: 'Đã lưu nháp. Các dòng còn nhãn AI đề xuất, cần chấp nhận hoặc sửa trên nhật ký trước khi gửi xác nhận (PL-18).',
      ghiChuPhapLy: 'CHUA-DOI-CHIEU. Khối lượng chưa ghi thẳng vào tiến độ: tiến độ lấy từ nhật ký đã xác nhận.',
    };
  }

  // ---------------------------------------------------------------- Soi hồ sơ

  @Get('du-an/:projectId/soi-ho-so')
  async cross(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    const records = await scoped.acceptanceRecord.findMany({
      where: { projectId, cancelledAt: null },
      select: { id: true, number: true, date: true, status: true, round: true, wbsNodeId: true, location: true, basisMaterialCerts: true, signatures: { select: { round: true, decision: true, onBehalf: true, userId: true, signerName: true } } },
      orderBy: { date: 'desc' },
    });
    const recordDays = [...new Set(records.map((row) => row.date))];
    const signerIds = [...new Set(records.flatMap((row) => row.signatures.filter((sign) => sign.decision === 'KY' && !sign.onBehalf && sign.round === row.round).map((sign) => sign.userId)))];
    const diaries = await scoped.siteDiary.findMany({
      where: { projectId },
      select: { id: true, date: true, weatherMorning: true, weatherAfternoon: true, weatherNight: true, workLines: { select: { description: true } } },
    });
    const wbsIds = [...new Set(records.map((row) => row.wbsNodeId).filter((id): id is string => Boolean(id)))];
    const tests = wbsIds.length
      ? await scoped.qualityTest.findMany({
        where: { projectId, status: { not: 'HUY' }, wbsNodeId: { in: wbsIds } },
        select: { id: true, number: true, wbsNodeId: true, sampledOn: true, results: { select: { resultDate: true, supersededAt: true } } },
      })
      : [];
    const checkCount = await scoped.siteCheckIn.count({ where: { projectId } });
    const earliest = recordDays.reduce<Date | null>((min, day) => (!min || day < min ? day : min), null);
    const latest = recordDays.reduce<Date | null>((max, day) => (!max || day > max ? day : max), null);
    const checks = checkCount && signerIds.length && earliest && latest
      ? await scoped.siteCheckIn.findMany({
        where: { projectId, kind: 'VAO', userId: { in: signerIds }, at: { gte: new Date(earliest.getTime() - 24 * 3600_000), lt: new Date(latest.getTime() + 48 * 3600_000) } },
        select: { userId: true, at: true, outsideRadius: true, overrideAt: true },
      })
      : [];
    const [noteMin, ticketIssueMin, ticketReceivedMin] = await Promise.all([
      scoped.deliveryNote.aggregate({ where: { projectId, status: 'DA_XAC_NHAN' }, _min: { date: true } }),
      scoped.deliveryTicket.aggregate({ where: { projectId, status: { not: 'HUY' } }, _min: { issueDay: true } }),
      scoped.deliveryTicket.aggregate({ where: { projectId, status: { not: 'HUY' }, receivedDay: { not: null } }, _min: { receivedDay: true } }),
    ]);
    const ngayCoGiao = [noteMin._min.date, ticketIssueMin._min.issueDay, ticketReceivedMin._min.receivedDay].filter((day): day is Date => day !== null).map(iso);
    const result = crossCheck({
      bienBan: records.map((row) => ({
        id: row.id,
        so: row.number,
        ngay: iso(row.date),
        daHuy: false,
        laNhap: row.status === 'NHAP',
        hangMucId: row.wbsNodeId,
        laLopVatLieu: isMaterialLayer(`${row.location ?? ''} ${row.basisMaterialCerts ?? ''}`),
        nguoiTuKy: row.signatures.filter((sign) => sign.decision === 'KY' && !sign.onBehalf && sign.round === row.round).map((sign) => ({ userId: sign.userId, ten: sign.signerName })),
      })),
      nhatKy: diaries.map((row) => {
        const thoiTiet = [row.weatherMorning, row.weatherAfternoon, row.weatherNight].filter(Boolean).join('. ');
        return { id: row.id, ngay: iso(row.date), thoiTiet, doBeTong: row.workLines.some((line) => isConcretePour(line.description)) };
      }),
      thiNghiem: tests.flatMap((row) => {
        const dates = row.results.filter((item) => !item.supersededAt && item.resultDate).map((item) => item.resultDate as Date);
        const when = dates.sort((a, b) => b.getTime() - a.getTime())[0] ?? row.sampledOn;
        return [{ id: row.id, so: row.number, ngay: iso(when), hangMucId: row.wbsNodeId }];
      }),
      coMat: checks.filter((row) => !row.outsideRadius || row.overrideAt).map((row) => ({ ngay: vnDay(row.at), userId: row.userId })),
      coChamCongViTri: checkCount > 0,
      ngayCoGiao,
    });
    return { ...result, soDo: result.phatHien.filter((row) => row.muc === 'DO').length, soVang: result.phatHien.filter((row) => row.muc === 'VANG').length };
  }

  // ---------------------------------------------------------------- Đèn sẵn sàng kiểm tra

  @Get('du-an/:projectId/san-sang-kiem-tra')
  async readiness(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    const project = await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    const at = asDay(todayIso());
    const leaves = await scoped.completionItem.findMany({ where: { projectId, isGroup: false, required: true }, select: { status: true } });
    const chiefs = await scoped.keyPersonnel.findMany({ where: { projectId, role: 'CHI_HUY_TRUONG' } });
    const rule = await this.legal.findRule('PL-09-DIEU-KIEN-HANG', { date: at, fundingSource: project.fundingSource });
    const chiefWarnings: string[] = [];
    for (const chief of chiefs) {
      const facts = await keyPersonnelFacts(this.prisma, chief, at);
      const checks = checkKeyPersonnel(rule, facts as PersonnelFacts, at).filter((row) => row.outcome === 'CANH_BAO');
      chiefWarnings.push(...checks.map((row) => `${facts.personName}: ${row.message}`));
    }
    const equipment = await scoped.equipment.findMany({ where: { projectId, status: 'DANG_DUNG' }, include: { inspections: true } });
    const thietBiKhongDu: { ten: string; lyDo: string }[] = [];
    const thietBiSapHetHan: { ten: string; soNgay: number }[] = [];
    for (const item of equipment) {
      const view = equipmentEligibility(item, item.inspections, at);
      if (!view.duDieuKienSuDung) {
        thietBiKhongDu.push({ ten: item.name, lyDo: view.lyDo.join(' ') });
        continue;
      }
      for (const inspection of latestInspections(item.inspections)) {
        const left = daysBetween(at, inspection.expiryDate);
        if (left >= 0 && left <= INSPECTION_SOON_DAYS) thietBiSapHetHan.push({ ten: item.name, soNgay: left });
      }
    }
    const config = await deadlinesConfig(this.prisma);
    const policies = await scoped.insurancePolicy.findMany({ where: { projectId } });
    const coverage = insuranceCoverage(config.loaiBaoHiem, policies, at);
    const cross = await this.cross(me, projectId);
    return inspectionReadiness({
      hoSoBatBuoc: leaves.length,
      hoSoThieu: leaves.filter((row) => row.status !== 'DU' && row.status !== 'KHONG_AP_DUNG').length,
      coChiHuy: chiefs.length > 0,
      canhBaoChiHuy: chiefWarnings,
      thietBiKhongDu,
      thietBiSapHetHan,
      baoHiemThieu: coverage.filter((row) => row.thieu).map((row) => row.ten),
      soiDo: cross.soDo,
      soiVang: cross.soVang,
    });
  }

  // ---------------------------------------------------------------- Vốn nhà nước

  @Get('du-an/:projectId/von-nam')
  async capital(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('nam') nam?: string) {
    const scoped = this.prisma.forUser(me);
    const project = await this.projectOr404(scoped, projectId);
    if (!can(me, 'DONG_TIEN_XEM', projectId)) throw new ForbiddenException('Bạn không có quyền xem dòng tiền của dự án này.');
    const year = nam ? parseInput(z.coerce.number().int().min(2000).max(2100), Number(nam)) : Number(todayIso().slice(0, 4));
    const from = asDay(`${year}-01-01`);
    const to = asDay(`${year}-12-31`);
    const plan = await scoped.publicCapitalPlan.findUnique({ where: { projectId_fiscalYear: { projectId, fiscalYear: year } } });
    const contracts = await scoped.contract.findMany({ where: { projectId, direction: 'NHAN_THAU' }, select: { id: true } });
    const contractIds = contracts.map((row) => row.id);
    const events = contractIds.length
      ? await scoped.acceptanceEvent.findMany({ where: { projectId, contractId: { in: contractIds }, supersededAt: null, acceptedDate: { gte: from, lte: to } }, select: { amount: true } })
      : [];
    const periods = contractIds.length
      ? await scoped.paymentPeriod.findMany({ where: { projectId, contractId: { in: contractIds }, status: { in: [...SUBMITTED] }, toDate: { gte: from, lte: to } }, select: { id: true, acceptedAmount: true, proposedAmount: true } })
      : [];
    const marks = await scoped.agencyPaymentMark.findMany({ where: { projectId, paymentPeriodId: { in: periods.map((row) => row.id) } } });
    const markByPeriod = new Map(marks.map((row) => [row.paymentPeriodId, row]));
    const receipts = contractIds.length
      ? await scoped.cashEntry.findMany({ where: { projectId, contractId: { in: contractIds }, direction: 'THU', cancelledAt: null, date: { gte: from, lte: to } }, select: { amount: true } })
      : [];
    const sum = (values: bigint[]) => values.reduce((total, value) => total + value, 0n);
    const periodMoney = (row: { acceptedAmount: bigint | null; proposedAmount: bigint | null }) => row.acceptedAmount ?? row.proposedAmount ?? 0n;
    const sent = periods.filter((row) => {
      const mark = markByPeriod.get(row.id);
      return mark?.sentToAgencyOn && mark.sentToAgencyOn >= from && mark.sentToAgencyOn <= to;
    });
    const forecast = forecastCapital({
      nam: year,
      keHoachVnd: plan?.amountVnd ?? null,
      daNghiemThuVnd: sum(events.map((row) => row.amount)),
      daLapHoSoVnd: sum(periods.map(periodMoney)),
      daGuiCoQuanVnd: sum(sent.map((row) => markByPeriod.get(row.id)?.amountVnd ?? periodMoney(row))),
      daVeVnd: sum(receipts.map((row) => row.amount)),
      hoSoChoTienVe: sent.filter((row) => !markByPeriod.get(row.id)?.moneyBackOn).length,
      homNay: todayIso(),
      soNgayCoQuan: plan?.agencyDays ?? null,
    });
    const canhBao = project.fundingSource === 'DAU_TU_CONG' ? forecast.canhBao : ['Dự án không ghi nguồn vốn đầu tư công. Số dưới đây chỉ để theo dõi khi có vốn nhà nước.', ...forecast.canhBao];
    return {
      nam: year,
      nguonVon: project.fundingSource,
      keHoachVnd: plan ? plan.amountVnd.toString() : null,
      soNgayCoQuan: plan?.agencyDays ?? null,
      ghiChuKeHoach: plan?.note ?? null,
      ...forecast,
      canhBao,
      moc: marks.map((row) => ({ kyId: row.paymentPeriodId, ngayGui: row.sentToAgencyOn ? iso(row.sentToAgencyOn) : null, tenCoQuan: row.agencyName, ngayTienVe: row.moneyBackOn ? iso(row.moneyBackOn) : null, soTienVnd: row.amountVnd?.toString() ?? null, ghiChu: row.note })),
    };
  }

  @Put('du-an/:projectId/von-nam')
  async savePlan(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DONG_TIEN_SUA', projectId);
    const input = parseInput(PlanInput, body);
    const saved = await scoped.publicCapitalPlan.upsert({
      where: { projectId_fiscalYear: { projectId, fiscalYear: input.nam } },
      create: { projectId, fiscalYear: input.nam, amountVnd: input.soTienVnd, agencyDays: input.soNgayCoQuan ?? null, note: blank(input.ghiChu), updatedById: me.userId },
      update: { amountVnd: input.soTienVnd, agencyDays: input.soNgayCoQuan ?? null, note: blank(input.ghiChu), updatedById: me.userId },
    });
    await writeAudit(this.prisma, { entityType: 'PublicCapitalPlan', entityId: saved.id, action: 'SUA', projectId, userId: me.userId, after: { nam: input.nam, soTienVnd: input.soTienVnd.toString() } });
    return { id: saved.id, nam: saved.fiscalYear, soTienVnd: saved.amountVnd.toString(), soNgayCoQuan: saved.agencyDays };
  }

  @Put('du-an/:projectId/von-nam/moc-co-quan')
  async saveAgency(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DONG_TIEN_SUA', projectId);
    const input = parseInput(AgencyInput, body);
    const period = await scoped.paymentPeriod.findUnique({ where: { id: input.kyId }, select: { projectId: true } });
    if (!period || period.projectId !== projectId) throw new NotFoundException('Không tìm thấy kỳ thanh toán của dự án này.');
    const saved = await scoped.agencyPaymentMark.upsert({
      where: { paymentPeriodId: input.kyId },
      create: { projectId, paymentPeriodId: input.kyId, sentToAgencyOn: input.ngayGui ?? null, agencyName: blank(input.tenCoQuan), moneyBackOn: input.ngayTienVe ?? null, amountVnd: input.soTienVnd ?? null, note: blank(input.ghiChu), updatedById: me.userId },
      update: { sentToAgencyOn: input.ngayGui ?? null, agencyName: blank(input.tenCoQuan), moneyBackOn: input.ngayTienVe ?? null, amountVnd: input.soTienVnd ?? null, note: blank(input.ghiChu), updatedById: me.userId },
    });
    return { id: saved.id, kyId: saved.paymentPeriodId };
  }

  // ---------------------------------------------------------------- Gia hạn

  private async extensionEvidence(scoped: ScopedPrisma, me: UserContext, projectId: string, reason: DelayReason, from: Date, to: Date) {
    const diaries = await scoped.siteDiary.findMany({
      where: { projectId, date: { gte: from, lte: to } },
      select: { id: true, date: true, generalNote: true, weatherMorning: true, weatherAfternoon: true, weatherNight: true, incidents: { select: { id: true, type: true, description: true } } },
      take: 200,
    });
    const photoCount = diaries.length
      ? await scoped.attachment.count({ where: { projectId, entityType: 'SiteDiary', entityId: { in: diaries.map((row) => row.id) }, capturedAt: { not: null } } })
      : 0;
    const letters = await scoped.correspondence.findMany({
      where: { projectId, OR: [{ documentDate: { gte: from, lte: to } }, { receivedDate: { gte: from, lte: to } }, { issuedDate: { gte: from, lte: to } }] },
      select: { id: true, scope: true, projectId: true, orgUnitId: true, documentId: true, createdById: true, confidentiality: true, documentDate: true, receivedDate: true, issuedDate: true, reference: true, summary: true, direction: true },
    });
    const sights = await entrySights(this.prisma, me, letters);
    const visibleLetters = letters.flatMap((row) => {
      const sight = sights.get(row.id);
      if (!sight) return [];
      return [{ ...row, summary: sight.level === 'HAN_CHE' ? 'Văn bản mật' : row.summary }];
    });
    // Hết ngày theo giờ Việt Nam (UTC+7): mốc 00:00 UTC của cột ngày là 07:00 giờ Việt Nam, nên cửa sổ phải lùi 7 giờ.
    const periodEnd = new Date(to.getTime() + 17 * 3600_000);
    const rfis = await scoped.rfi.findMany({
      where: { projectId, status: 'CHO_TRA_LOI', createdAt: { lt: periodEnd } },
      select: { id: true, number: true, subject: true, dueDate: true },
    });
    const schedule = await scoped.schedule.findFirst({ where: { projectId, status: 'DANG_DUNG' }, orderBy: { activatedAt: 'desc' } });
    let critical: { ten: string; batDau: string; ketThuc: string }[] = [];
    if (schedule) {
      const { calendar } = await projectCalendar(this.prisma, scoped, projectId);
      const [tasks, links] = await Promise.all([
        scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id } }),
        scoped.scheduleDependency.findMany({ where: { scheduleId: schedule.id } }),
      ]);
      const cpm = computeCpm(calendar, tasks.map((task) => ({ id: task.id, kind: task.kind, parentId: task.parentId, plannedStart: task.plannedStart, plannedEnd: task.plannedEnd })), links.map((link) => ({ predecessorId: link.predecessorId, successorId: link.successorId, kind: link.kind, lagDays: link.lagDays })));
      critical = tasks.filter((task) => {
        const overlaps = task.plannedStart <= to && task.plannedEnd >= from;
        const onPath = task.critical || (!cpm.cycle && (cpm.byId.get(task.id)?.critical ?? false));
        return overlaps && onPath && task.kind !== 'TOM_TAT';
      }).map((task) => ({ ten: task.name, batDau: iso(task.plannedStart), ketThuc: iso(task.plannedEnd) }));
    }
    const rainy = reason === 'MUA'
      ? diaries.filter((row) => isHeavyRainText([row.weatherMorning, row.weatherAfternoon, row.weatherNight].filter(Boolean).join(' '))).map((row) => iso(row.date))
      : [];
    return {
      nhatKy: diaries.map((row) => ({ ngay: iso(row.date), tomTat: blank(row.generalNote) ?? 'Có nhật ký' })),
      ngayMua: rainy,
      soAnh: photoCount,
      vanThu: visibleLetters.map((row) => ({ ngay: iso(row.documentDate ?? row.receivedDate ?? row.issuedDate ?? from), so: row.reference, trichYeu: row.summary, chieu: row.direction })),
      hoiDapChuaTraLoi: rfis.map((row) => ({ id: row.id, so: row.number, tieuDe: row.subject, han: iso(row.dueDate) })),
      viecGang: critical,
      suViecIds: diaries.flatMap((row) => row.incidents.map((item) => item.id)).slice(0, 10),
      hoiDapIds: rfis.map((row) => row.id),
    };
  }

  @Get('du-an/:projectId/gia-han/xem')
  async previewExtension(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('hopDongId') hopDongId?: string, @Query('lyDo') lyDo?: string, @Query('tuNgay') tuNgay?: string, @Query('denNgay') denNgay?: string) {
    const scoped = this.prisma.forUser(me);
    const project = await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    const input = parseInput(ExtensionInput.omit({ lapThayDoi: true }), { hopDongId, lyDo, tuNgay, denNgay });
    if (input.denNgay < input.tuNgay) throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');
    const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId }, select: { id: true, projectId: true, number: true } });
    if (!contract || contract.projectId !== projectId) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const evidence = await this.extensionEvidence(scoped, me, projectId, input.lyDo, input.tuNgay, input.denNgay);
    const letter = draftExtensionLetter({ ...evidence, lyDo: input.lyDo, tuNgay: iso(input.tuNgay), denNgay: iso(input.denNgay), tenDuAn: project.name, soHopDong: contract.number, hoiDapChuaTraLoi: evidence.hoiDapChuaTraLoi });
    return { ...letter, lyDo: DELAY_REASON_LABEL[input.lyDo] };
  }

  @Post('du-an/:projectId/gia-han')
  async saveExtension(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const project = await this.projectOr404(scoped, projectId);
    if (!can(me, 'THAY_DOI_LAP', projectId) && !can(me, 'THAY_DOI_LAP_NHAP', projectId)) throw new ForbiddenException('Bạn không có quyền lập thay đổi hợp đồng.');
    const input = parseInput(ExtensionInput, body);
    if (input.denNgay < input.tuNgay) throw new BadRequestException('Ngày kết thúc không được trước ngày bắt đầu.');
    const contract = await scoped.contract.findUnique({ where: { id: input.hopDongId } });
    if (!contract || contract.projectId !== projectId) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const evidence = await this.extensionEvidence(scoped, me, projectId, input.lyDo, input.tuNgay, input.denNgay);
    const letter = draftExtensionLetter({ ...evidence, lyDo: input.lyDo, tuNgay: iso(input.tuNgay), denNgay: iso(input.denNgay), tenDuAn: project.name, soHopDong: contract.number, hoiDapChuaTraLoi: evidence.hoiDapChuaTraLoi });
    const origin = input.lyDo === 'MUA' ? 'BAT_KHA_KHANG' : input.lyDo === 'CHO_BAN_VE' ? 'THAY_DOI_THIET_KE' : input.lyDo === 'CHO_CHU_DAU_TU' ? 'CDT_YEU_CAU' : 'DIEU_KIEN_HIEN_TRUONG';
    const saved = await scoped.$transaction(async (tx) => {
      let changeId: string | null = null;
      if (input.lapThayDoi) {
        await tx.$queryRaw`SELECT id FROM "Contract" WHERE id = ${contract.id}::uuid FOR UPDATE`;
        const seq = ((await tx.contractChange.aggregate({ where: { contractId: contract.id }, _max: { seq: true } }))._max.seq ?? 0) + 1;
        const config = await changeConfig(this.prisma);
        const change = await tx.contractChange.create({
          data: {
            projectId,
            contractId: contract.id,
            seq,
            number: changeNumber(config, 'GIA_HAN', seq),
            kind: 'GIA_HAN',
            title: `Đề nghị gia hạn do ${DELAY_REASON_LABEL[input.lyDo]}`,
            description: letter.vanBan,
            origin,
            eventDate: input.tuNgay,
            noticeDueDate: noticeDueDate(input.tuNgay, contract.noticeDays),
            status: 'NHAP',
            isSubcontract: contract.direction === 'GIAO_THAU',
            proposedDays: 0,
            createdById: me.userId,
            sources: {
              create: [
                ...evidence.suViecIds.map((id) => ({ projectId, kind: 'SU_VIEC_NHAT_KY' as const, sourceId: id })),
                ...evidence.hoiDapIds.map((id) => ({ projectId, kind: 'RFI' as const, sourceId: id })),
              ],
            },
          },
        });
        changeId = change.id;
      }
      const bundle = await tx.extensionBundle.create({
        data: { projectId, contractId: contract.id, reason: input.lyDo, fromDate: input.tuNgay, toDate: input.denNgay, draftText: letter.vanBan, evidence: JSON.parse(JSON.stringify({ ...letter, viecGang: evidence.viecGang })), changeId, createdById: me.userId },
      });
      return { id: bundle.id, thayDoiId: changeId };
    });
    return { ...saved, vanBan: letter.vanBan, ghiChu: 'Đã lập nháp. Số ngày gia hạn trên thay đổi hợp đồng vẫn là 0 cho đến khi phòng hợp đồng chọn mốc. CHUA-DOI-CHIEU.' };
  }

  // ---------------------------------------------------------------- Luật đổi

  @Get('chuyen-tiep-luat')
  async lawMap(@CurrentUser() me: UserContext, @Query('duAnId') duAnId?: string) {
    const scoped = this.prisma.forUser(me);
    if (duAnId) await this.projectOr404(scoped, duAnId);
    const changes = await this.prisma.lawTransition.findMany({ orderBy: { effectiveOn: 'asc' } });
    const contracts = await scoped.contract.findMany({
      where: duAnId ? { projectId: duAnId } : {},
      select: { id: true, number: true, signedDate: true, regimeStatus: true, regimeChoice: true, regimeFundingSource: true, project: { select: { fundingSource: true } } },
      take: 500,
    });
    const rows: ContractRegimeRow[] = contracts.map((row) => ({
      hopDongId: row.id,
      soHopDong: row.number,
      ngayKy: iso(row.signedDate),
      nguonVon: row.regimeFundingSource ?? row.project.fundingSource,
      trangThai: row.regimeStatus,
      quyDinh: row.regimeChoice,
    }));
    const mapped = mapLawChanges(changes.map((row) => ({ ma: row.code, ten: row.title, thayCho: row.replacesTitle, hieuLuc: iso(row.effectiveOn), mauBieu: row.formNotes, dieuKhoanChuyenTiep: row.transitionNote })), rows);
    return { ...mapped, vanBanGoc: changes.map((row) => ({ id: row.id, ma: row.code, trangThaiPhapLy: row.legalStatus })) };
  }

  @Post('chuyen-tiep-luat')
  async addLaw(@CurrentUser() me: UserContext, @Body() body: unknown) {
    if (!can(me, 'QUY_TAC_PHAP_LY_SUA', null)) throw new ForbiddenException('Chỉ pháp chế toàn công ty được nhập văn bản mới.');
    const input = parseInput(LawInput, body);
    try {
      const saved = await this.prisma.lawTransition.create({
        data: { code: input.ma, title: input.ten, replacesTitle: blank(input.thayCho), effectiveOn: input.hieuLuc, formNotes: input.mauBieu, transitionNote: blank(input.dieuKhoanChuyenTiep) ?? 'Chưa nhập điều khoản chuyển tiếp. Cần luật sư đối chiếu.', legalStatus: 'CHUA_DOI_CHIEU', updatedById: me.userId },
      });
      return { id: saved.id, ma: saved.code, trangThaiPhapLy: saved.legalStatus };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Đã có văn bản với mã này.');
      throw error;
    }
  }

  // ---------------------------------------------------------------- Lịch mưa

  @Get('du-an/:projectId/lich-mua')
  async rain(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('soNgay') soNgay?: string) {
    const scoped = this.prisma.forUser(me);
    const project = await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    const days = Math.min(14, Math.max(7, soNgay ? Number(soNgay) : 7));
    const from = todayIso();
    const to = addDays(from, Number.isFinite(days) ? days - 1 : 6);
    const schedule = await scoped.schedule.findFirst({ where: { projectId, status: 'DANG_DUNG' }, orderBy: { activatedAt: 'desc' } });
    const tasks = schedule ? await scoped.scheduleTask.findMany({ where: { scheduleId: schedule.id, kind: 'CONG_VIEC' } }) : [];
    const marks = await scoped.rainWorkMark.findMany({ where: { projectId } });
    const markOf = new Map(marks.map((row) => [row.taskId, row.sensitive]));
    const latitude = project.siteLatitude === null ? null : Number(project.siteLatitude);
    const longitude = project.siteLongitude === null ? null : Number(project.siteLongitude);
    let forecast: ForecastDay[] = [];
    let loi: string | null = null;
    if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      loi = 'Dự án chưa có tọa độ công trường nên chưa lấy được dự báo. Vẫn liệt kê việc có vẻ sợ mưa.';
    } else {
      try {
        const response = await fetch(forecastUrl(latitude, longitude, from, to), { signal: AbortSignal.timeout(8000) });
        if (!response.ok) loi = 'Không lấy được dự báo thời tiết. Không đổi ngày tiến độ.';
        else {
          const body = (await response.json()) as { hourly?: { time?: unknown; weather_code?: unknown } };
          forecast = forecastDaysFromHourly(body.hourly, from, to);
          if (!forecast.length) loi = 'Nguồn dự báo không có số liệu cho các ngày này.';
        }
      } catch {
        loi = 'Không lấy được dự báo thời tiết. Không đổi ngày tiến độ.';
      }
    }
    const rainTasks = tasks.map((task) => ({ id: task.id, ten: task.name, batDau: iso(task.plannedStart), ketThuc: iso(task.plannedEnd), soMua: markOf.has(task.id) ? markOf.get(task.id)! : null }));
    return {
      tuNgay: from,
      denNgay: to,
      loi,
      ghiChu: RAIN_LEGAL_NOTE,
      duBao: forecast,
      canhBao: rainWarnings(rainTasks, forecast),
      viec: rainTasks.filter((task) => task.soMua === true || (task.soMua === null && suggestRainCode(task.ten))).map((task) => ({ ...task, goiY: task.soMua === null ? suggestRainCode(task.ten) : null })),
    };
  }

  @Put('du-an/:projectId/lich-mua/viec/:taskId')
  async markRain(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Param('taskId') taskId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'TIEN_DO_SUA', projectId);
    if (!zUuid.safeParse(taskId).success) throw new NotFoundException('Không tìm thấy công việc.');
    const task = await scoped.scheduleTask.findUnique({ where: { id: taskId }, select: { projectId: true } });
    if (!task || task.projectId !== projectId) throw new NotFoundException('Không tìm thấy công việc.');
    const input = parseInput(z.object({ soMua: z.boolean() }), body);
    await scoped.rainWorkMark.upsert({
      where: { taskId },
      create: { taskId, projectId, sensitive: input.soMua, updatedById: me.userId },
      update: { sensitive: input.soMua, updatedById: me.userId },
    });
    return { viecId: taskId, soMua: input.soMua };
  }

  // ---------------------------------------------------------------- Sổ tay nghiệm thu

  @Get('du-an/:projectId/so-tay-nghiem-thu')
  async handbook(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Query('ma') ma?: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'DU_AN_XEM', projectId);
    const rules = await scoped.acceptanceHandbookRule.findMany({ where: { projectId }, orderBy: { workName: 'asc' } });
    const tests = await scoped.qualityTest.findMany({ where: { projectId, status: { not: 'HUY' } }, select: { testTypeId: true }, take: 500 });
    const typeIds = [...new Set(tests.map((row) => row.testTypeId))];
    const types = typeIds.length ? await this.prisma.qualityTestType.findMany({ where: { id: { in: typeIds } }, select: { id: true, name: true } }) : [];
    const nameOf = new Map(types.map((row) => [row.id, row.name]));
    const done = tests.map((row) => ({ ten: nameOf.get(row.testTypeId) ?? '' })).filter((row) => row.ten);
    const asTests = (value: unknown): HandbookTest[] => Array.isArray(value)
      ? value.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const row = item as { ten?: unknown; soLanToiThieu?: unknown; saiSoGhiChu?: unknown };
        return typeof row.ten === 'string' ? [{ ten: row.ten, soLanToiThieu: typeof row.soLanToiThieu === 'number' ? row.soLanToiThieu : 0, saiSoGhiChu: typeof row.saiSoGhiChu === 'string' ? row.saiSoGhiChu : null }] : [];
      })
      : [];
    const picked = ma ? rules.filter((row) => row.workCode === ma) : rules;
    return {
      ghiChuPhapLy: 'CHUA-DOI-CHIEU. Bảng tra do kỹ sư nhập, không có số tiêu chuẩn viết sẵn trong phần mềm (PL-78).',
      quyTac: rules.map((row) => ({ ma: row.workCode, ten: row.workName, ghiChu: row.note, thiNghiem: asTests(row.tests) })),
      doiChieu: picked.map((row) => ({ ma: row.workCode, ten: row.workName, ...handbookGap(asTests(row.tests), done) })),
    };
  }

  @Put('du-an/:projectId/so-tay-nghiem-thu')
  async saveHandbook(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    if (!can(me, 'CHAT_LUONG_LAP', projectId) && !can(me, 'CHAT_LUONG_KE_HOACH', projectId)) throw new ForbiddenException('Bạn không có quyền sửa sổ tay nghiệm thu.');
    const input = parseInput(HandbookInput, body);
    const current = await scoped.acceptanceHandbookRule.findUnique({ where: { projectId_workCode: { projectId, workCode: input.ma } } });
    const existing: HandbookTest[] = Array.isArray(current?.tests)
      ? current.tests.flatMap((item) => {
        if (!item || typeof item !== 'object') return [];
        const row = item as { ten?: unknown; soLanToiThieu?: unknown; saiSoGhiChu?: unknown };
        return typeof row.ten === 'string' ? [{ ten: row.ten, soLanToiThieu: typeof row.soLanToiThieu === 'number' ? row.soLanToiThieu : 0, saiSoGhiChu: typeof row.saiSoGhiChu === 'string' ? row.saiSoGhiChu : null }] : [];
      })
      : [];
    const incoming = input.thiNghiem.map((row) => ({ ten: row.ten, soLanToiThieu: row.soLanToiThieu, saiSoGhiChu: blank(row.saiSoGhiChu) }));
    const tests = JSON.parse(JSON.stringify(mergeHandbookTests(existing, incoming))) as Prisma.InputJsonValue;
    const saved = await scoped.acceptanceHandbookRule.upsert({
      where: { projectId_workCode: { projectId, workCode: input.ma } },
      create: { projectId, workCode: input.ma, workName: input.ten, tests, note: blank(input.ghiChu), legalStatus: 'CHUA_DOI_CHIEU', updatedById: me.userId },
      update: { workName: input.ten, tests, note: blank(input.ghiChu), updatedById: me.userId },
    });
    return { id: saved.id, ma: saved.workCode, trangThaiPhapLy: saved.legalStatus };
  }
}

export type { VoicePack };
