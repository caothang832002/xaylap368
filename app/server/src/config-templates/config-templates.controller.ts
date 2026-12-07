// M32-5 (docs/67 mục 3.3, 4.3, 5; mục 11 trả lời của 368 ngày 04/12/2026): bộ cấu hình mẫu — xem trước, nạp, lịch sử nạp; quy ước mã công trình.
// - Xem trước không ghi gì. Nạp trong MỘT giao dịch; không ghi đè dữ liệu đã có: đơn vị, vật tư trùng mã bỏ qua (BO_QUA_DA_CO); cấu hình đã có
//   giá trị khác thì chỉ ghi khi `ghiDe: true` (ghi AuditLog giá trị cũ); bảng hạn mức luôn tạo PHIÊN BẢN MỚI trạng thái NHAP, không bao giờ tự
//   HIEU_LUC — người có HAN_MUC_DUYET (khác người nạp) duyệt như mọi bảng M14. Ghi nhật ký ConfigTemplateLoad.
// - Số tiền, vai trò, việc kiểm của từng mẫu nằm trong tệp mẫu (config-templates/*.json), không có trong mã này.
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { policyProblems } from '../approvals/approval-calc.js';
import { DOC_TYPE_DEFS, type DocType } from '../approvals/approval-doc-types.js';
import { tierCreates, tiersFrom } from '../approvals/approval-policies.controller.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput } from '../common/validation.js';
import { today } from '../contracts/versioning.js';
import { treeProblem } from '../org/org-units.controller.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { findReport } from '../reports/catalog/index.js';
import { REPORT_SETTING_KEY, reportConfigOf } from '../reports/report-config.js';
import { sanitizeLayout } from '../reports/report-layout.js';
import { compilePattern, DEFAULT_PROJECT_CODE_CONVENTION, PROJECT_CODE_SETTING_KEY, ProjectCodeConventionInput, projectCodeConventionOf, sameConvention } from './project-code.js';
import { loadTemplates, PART_NAMES, partsOf, TEMPLATE_PARTS, type ConfigTemplateData, type TemplatePart } from './template-schema.js';

/** AppSetting khóa nhóm vật tư kỹ thuật (báo cáo tồn kho vật tư kỹ thuật dùng — M32-14). Trống = mọi vật tư. */
export const TECH_MATERIAL_SETTING_KEY = 'nhomVatTuKyThuat';

/** Việc sẽ làm (xem trước) / đã làm (nạp) cho một mục. */
export type PlanAction = 'TAO' | 'GHI' | 'GHI_DE' | 'BO_QUA_DA_CO' | 'CAN_GHI_DE' | 'CHUA_HO_TRO' | 'LOI';

export interface PlanItem {
  phan: TemplatePart;
  ma: string;
  ten: string;
  viec: PlanAction;
  lyDo: string | null;
  /** Giá trị cũ → mới (cấu hình), chi tiết bậc (bảng hạn mức). */
  cu?: unknown;
  moi?: unknown;
}

const LoadInput = z
  .object({
    phan: z.array(z.enum(TEMPLATE_PARTS)).min(1, 'Chọn ít nhất một phần để nạp.').optional(),
    ghiDe: z.boolean().default(false),
  })
  .strict();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Tx = any;

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Ghi cấu hình: chưa có (hoặc bằng mặc định) → GHI; giống hệt → BO_QUA_DA_CO; khác → GHI_DE nếu được phép, không thì CAN_GHI_DE. */
function settingAction(isDefault: boolean, same: boolean, overwrite: boolean): { viec: PlanAction; lyDo: string | null } {
  if (isDefault) return { viec: 'GHI', lyDo: null };
  if (same) return { viec: 'BO_QUA_DA_CO', lyDo: 'Cấu hình đã giống mẫu.' };
  return overwrite ? { viec: 'GHI_DE', lyDo: 'Ghi đè giá trị đang có (đã chọn ghi đè).' } : { viec: 'CAN_GHI_DE', lyDo: 'Cấu hình đang có giá trị khác — chọn ghi đè nếu muốn thay.' };
}

/** Lập danh sách việc theo từng phần (dùng chung cho xem trước và nạp; chạy trong giao dịch khi nạp). */
export async function planTemplate(db: Tx, t: ConfigTemplateData, parts: readonly TemplatePart[], overwrite: boolean): Promise<PlanItem[]> {
  const items: PlanItem[] = [];
  if (parts.includes('TO_CHUC') && t.toChuc) {
    const existing = (await db.orgUnit.findMany({ select: { id: true, code: true, type: true, validTo: true } })) as { id: string; code: string; type: string; validTo: Date | null }[];
    const byCode = new Map(existing.map((u) => [u.code, u]));
    const legal = existing.find((u) => u.type === 'PHAP_NHAN' && (u.validTo === null || u.validTo >= today()));
    const typeOf = new Map<string, string>();
    for (const u of t.toChuc) {
      const base = { phan: 'TO_CHUC' as const, ma: u.ma, ten: `${u.ten} (${u.loai})` };
      const found = byCode.get(u.ma);
      if (found) {
        typeOf.set(u.ma, found.type);
        items.push({ ...base, viec: 'BO_QUA_DA_CO', lyDo: found.type === u.loai ? 'Đã có đơn vị cùng mã.' : `Đã có đơn vị cùng mã nhưng khác loại (${found.type}).` });
        continue;
      }
      if (u.loai === 'PHAP_NHAN' && u.maCha === null && legal) {
        typeOf.set(u.ma, 'PHAP_NHAN');
        items.push({ ...base, viec: 'BO_QUA_DA_CO', lyDo: `Đã có pháp nhân ${legal.code}; các đơn vị con của mẫu gắn vào pháp nhân này.` });
        continue;
      }
      const parentType = u.maCha === null ? null : (typeOf.get(u.maCha) ?? null);
      if (u.maCha !== null && parentType === null) {
        items.push({ ...base, viec: 'LOI', lyDo: `Không có đơn vị cha ${u.maCha} (cha phải đứng trước con trong mẫu, hoặc đã có trong phần mềm).` });
        continue;
      }
      const problem = treeProblem(u.loai, parentType ? { type: parentType as never } : null);
      if (problem) {
        items.push({ ...base, viec: 'LOI', lyDo: problem });
        continue;
      }
      typeOf.set(u.ma, u.loai);
      items.push({ ...base, viec: 'TAO', lyDo: null, moi: { ma: u.ma, ten: u.ten, loai: u.loai, maCha: u.maCha } });
    }
  }
  if (parts.includes('HAN_MUC') && t.hanMuc) {
    for (const p of t.hanMuc) {
      const tiers = tiersFrom(p.bac);
      const problems = policyProblems(tiers, p.loai);
      const last = await db.approvalPolicy.findFirst({ where: { docType: p.loai }, orderBy: { version: 'desc' }, select: { version: true } });
      const name = DOC_TYPE_DEFS[p.loai as DocType]?.ten ?? p.loai;
      items.push({
        phan: 'HAN_MUC',
        ma: p.loai,
        ten: `${name} — phiên bản ${(last?.version ?? 0) + 1}, bản nháp`,
        viec: problems.length ? 'LOI' : 'TAO',
        lyDo: problems.length ? problems.join(' ') : null,
        moi: { phienBan: (last?.version ?? 0) + 1, trangThai: 'NHAP', bac: tiers },
      });
    }
  }
  if (parts.includes('MA_CONG_TRINH') && t.maCongTrinh) {
    const row = await db.appSetting.findUnique({ where: { key: PROJECT_CODE_SETTING_KEY } });
    const cur = projectCodeConventionOf(row?.value);
    const act = settingAction(!row || sameConvention(cur, DEFAULT_PROJECT_CODE_CONVENTION), sameConvention(cur, t.maCongTrinh), overwrite);
    items.push({ phan: 'MA_CONG_TRINH', ma: PROJECT_CODE_SETTING_KEY, ten: 'Quy ước mã công trình', ...act, cu: row ? cur : null, moi: t.maCongTrinh });
  }
  if (parts.includes('VAT_TU') && t.vatTu) {
    const row = await db.appSetting.findUnique({ where: { key: TECH_MATERIAL_SETTING_KEY } });
    const cur = Array.isArray((row?.value as { nhom?: unknown } | undefined)?.nhom) ? ((row!.value as { nhom: string[] }).nhom) : [];
    const next = t.vatTu.nhomVatTuKyThuat;
    if (next.length) {
      const act = settingAction(cur.length === 0, sameJson(cur, next), overwrite);
      items.push({ phan: 'VAT_TU', ma: TECH_MATERIAL_SETTING_KEY, ten: 'Nhóm vật tư kỹ thuật (báo cáo tồn kho kỹ thuật)', ...act, cu: row ? cur : null, moi: next });
    }
    const codes = t.vatTu.thepTheoDuongKinh.map((s) => s.ma);
    const have = new Set(((await db.material.findMany({ where: { code: { in: codes } }, select: { code: true } })) as { code: string }[]).map((m) => m.code));
    for (const s of t.vatTu.thepTheoDuongKinh) {
      items.push({
        phan: 'VAT_TU',
        ma: s.ma,
        ten: `${s.ten} (${s.donVi}, đường kính ${s.duongKinh} mm, chưa có đơn trọng)`,
        viec: have.has(s.ma) ? 'BO_QUA_DA_CO' : 'TAO',
        lyDo: have.has(s.ma) ? 'Đã có vật tư cùng mã.' : null,
        moi: { ma: s.ma, ten: s.ten, donVi: s.donVi, nhom: t.vatTu.nhomThep, duongKinh: s.duongKinh },
      });
    }
  }
  if (parts.includes('BAO_CAO') && t.baoCao) {
    const row = await db.appSetting.findUnique({ where: { key: REPORT_SETTING_KEY } });
    const config = reportConfigOf(row?.value);
    for (const [code, layout] of Object.entries(t.baoCao.boCuc)) {
      const report = findReport(code);
      if (!report) {
        items.push({ phan: 'BAO_CAO', ma: code, ten: `Bố cục báo cáo ${code}`, viec: 'CHUA_HO_TRO', lyDo: 'Báo cáo này chưa có trong phần mềm; nạp lại mẫu sau khi báo cáo được làm.' });
        continue;
      }
      const clean = sanitizeLayout(layout, report.cot.map((c) => c.ma));
      const cur = config.boCuc[code];
      const act = settingAction(!cur, sameJson(cur, clean), overwrite);
      items.push({ phan: 'BAO_CAO', ma: code, ten: `Bố cục báo cáo ${report.ten}`, ...act, cu: cur ?? null, moi: clean });
    }
  }
  return items;
}

const WRITE_ACTIONS: readonly PlanAction[] = ['TAO', 'GHI', 'GHI_DE'];

/** Kết quả ghi nhật ký: DA_TAO, GHI_DE, BO_QUA_DA_CO, LOI (docs/67 mục 3.3). */
function resultOf(item: PlanItem): { phan: string; ma: string; ten: string; ketQua: string; lyDo: string | null } {
  const ketQua = item.viec === 'TAO' || item.viec === 'GHI' ? 'DA_TAO' : item.viec === 'GHI_DE' ? 'GHI_DE' : item.viec === 'LOI' ? 'LOI' : 'BO_QUA_DA_CO';
  return { phan: item.phan, ma: item.ma, ten: item.ten, ketQua, lyDo: item.lyDo };
}

@Controller()
export class ConfigTemplatesController {
  constructor(private readonly prisma: PrismaService) {}

  private templates(): ConfigTemplateData[] {
    return loadTemplates();
  }

  private find(code: string): ConfigTemplateData {
    const t = this.templates().find((x) => x.ma === code);
    if (!t) throw new NotFoundException('Không tìm thấy bộ cấu hình mẫu.');
    return t;
  }

  private async lastLoad(code: string) {
    return this.prisma.configTemplateLoad.findFirst({ where: { templateCode: code }, orderBy: { loadedAt: 'desc' } });
  }

  private parts(t: ConfigTemplateData, asked: TemplatePart[] | undefined): TemplatePart[] {
    const available = partsOf(t);
    const parts = asked ?? available;
    const missing = parts.filter((p) => !available.includes(p));
    if (missing.length) throw new BadRequestException(`Mẫu không có phần: ${missing.map((p) => PART_NAMES[p]).join(', ')}.`);
    return parts;
  }

  private requireLoad(me: UserContext, parts: readonly TemplatePart[]) {
    requirePermission(me, 'CAU_HINH_MAU_NAP', null);
    // Bảng hạn mức nháp: người nạp cần cả quyền lập bảng hạn mức (như lập bảng tay ở M14).
    if (parts.includes('HAN_MUC')) requirePermission(me, 'HAN_MUC_CAU_HINH', null);
  }

  private warning(last: { loadedAt: Date } | null): string | null {
    return last ? `Mẫu này đã nạp lúc ${last.loadedAt.toISOString()}. Nạp lại sẽ tạo thêm bảng hạn mức nháp mới, không sửa bảng đã có.` : null;
  }

  /** Danh sách mẫu có sẵn. */
  @Get('cau-hinh-mau')
  async list(@CurrentUser() me: UserContext) {
    requirePermission(me, 'CAU_HINH_MAU_NAP', null);
    const out = [];
    for (const t of this.templates()) {
      const last = await this.lastLoad(t.ma);
      out.push({ ma: t.ma, ten: t.ten, phienBan: t.phienBan, nguon: t.nguon, ghiChu: t.ghiChu, phan: partsOf(t).map((p) => ({ ma: p, ten: PART_NAMES[p] })), napLanCuoi: last?.loadedAt ?? null, loiNhac: 'Nạp xong là bản nháp — bảng hạn mức cần trình và duyệt mới có hiệu lực.' });
    }
    return out;
  }

  /** Xem trước: việc sẽ làm theo từng phần. Không ghi gì. */
  @Post('cau-hinh-mau/:ma/xem-truoc')
  async preview(@CurrentUser() me: UserContext, @Param('ma') code: string, @Body() body: unknown) {
    const t = this.find(code);
    const input = parseInput(LoadInput, body ?? {});
    const parts = this.parts(t, input.phan);
    this.requireLoad(me, parts);
    const items = await planTemplate(this.prisma, t, parts, input.ghiDe);
    return { mau: { ma: t.ma, ten: t.ten, phienBan: t.phienBan, nguon: t.nguon }, phan: parts, ghiDe: input.ghiDe, canhBao: this.warning(await this.lastLoad(t.ma)), viec: items };
  }

  /** Nạp các phần đã chọn trong một giao dịch. */
  @Post('cau-hinh-mau/:ma/nap')
  async load(@CurrentUser() me: UserContext, @Param('ma') code: string, @Body() body: unknown) {
    const t = this.find(code);
    const input = parseInput(LoadInput, body ?? {});
    const parts = this.parts(t, input.phan);
    this.requireLoad(me, parts);
    const warning = this.warning(await this.lastLoad(t.ma));
    const at = today();
    const source = `Nạp từ mẫu ${t.ma} phiên bản ${t.phienBan}. ${t.nguon}`;
    const saved = await this.prisma.$transaction(async (tx: Tx) => {
      const items = await planTemplate(tx, t, parts, input.ghiDe);
      const policyIds: string[] = [];
      const unitIds = new Map<string, string>();
      for (const u of (await tx.orgUnit.findMany({ select: { id: true, code: true, type: true, validTo: true } })) as { id: string; code: string; type: string; validTo: Date | null }[]) unitIds.set(u.code, u.id);
      const legal = (await tx.orgUnit.findFirst({ where: { type: 'PHAP_NHAN', OR: [{ validTo: null }, { validTo: { gte: at } }] }, orderBy: { createdAt: 'asc' } })) as { id: string } | null;
      for (const item of items) {
        if (item.phan === 'TO_CHUC') {
          const spec = t.toChuc!.find((u) => u.ma === item.ma)!;
          if (item.viec === 'BO_QUA_DA_CO' && !unitIds.has(spec.ma) && spec.loai === 'PHAP_NHAN' && legal) unitIds.set(spec.ma, legal.id);
          if (item.viec !== 'TAO') continue;
          const created = await tx.orgUnit.create({ data: { code: spec.ma, name: spec.ten, type: spec.loai, parentId: spec.maCha ? unitIds.get(spec.maCha)! : null, validFrom: at } });
          unitIds.set(spec.ma, created.id);
          await writeAudit(tx, { entityType: 'OrgUnit', entityId: created.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...created, nguon: source } });
        } else if (item.phan === 'HAN_MUC' && item.viec === 'TAO') {
          const spec = t.hanMuc!.find((p) => p.loai === item.ma)!;
          const last = await tx.approvalPolicy.findFirst({ where: { docType: spec.loai }, orderBy: { version: 'desc' }, select: { version: true } });
          const note = [spec.ghiChu, `Nạp từ mẫu ${t.ma} phiên bản ${t.phienBan} — bản nháp, cần trình và duyệt mới có hiệu lực.`].filter(Boolean).join(' ');
          const p = await tx.approvalPolicy.create({
            data: { docType: spec.loai, version: (last?.version ?? 0) + 1, status: 'NHAP', effectiveFrom: at, basisNumber: null, basisNote: spec.canCu ?? t.nguon, note, createdById: me.userId, tiers: { create: tierCreates(tiersFrom(spec.bac)) } },
          });
          policyIds.push(p.id);
          await writeAudit(tx, { entityType: 'ApprovalPolicy', entityId: p.id, action: 'TAO', projectId: null, userId: me.userId, after: { loai: p.docType, phienBan: p.version, trangThai: p.status, nguon: source } });
        } else if (item.phan === 'MA_CONG_TRINH' && WRITE_ACTIONS.includes(item.viec)) {
          await this.writeSetting(tx, me, PROJECT_CODE_SETTING_KEY, item.cu, t.maCongTrinh, source);
        } else if (item.phan === 'VAT_TU' && item.ma === TECH_MATERIAL_SETTING_KEY && WRITE_ACTIONS.includes(item.viec)) {
          await this.writeSetting(tx, me, TECH_MATERIAL_SETTING_KEY, item.cu, { nhom: t.vatTu!.nhomVatTuKyThuat }, source);
        } else if (item.phan === 'VAT_TU' && item.viec === 'TAO') {
          const s = item.moi as { ma: string; ten: string; donVi: string; nhom: string };
          const m = await tx.material.create({ data: { code: s.ma, name: s.ten, unit: s.donVi, group: s.nhom, createdById: me.userId } });
          await writeAudit(tx, { entityType: 'Material', entityId: m.id, action: 'TAO', projectId: null, userId: me.userId, after: { ...m, nguon: source } });
        } else if (item.phan === 'BAO_CAO' && WRITE_ACTIONS.includes(item.viec)) {
          const row = await tx.appSetting.findUnique({ where: { key: REPORT_SETTING_KEY } });
          const config = reportConfigOf(row?.value);
          const next = { ...config, boCuc: { ...config.boCuc, [item.ma]: item.moi } };
          await this.writeSetting(tx, me, REPORT_SETTING_KEY, row ? config : null, next, source);
        }
      }
      const results = items.map(resultOf);
      const log = await tx.configTemplateLoad.create({ data: { templateCode: t.ma, templateVersion: t.phienBan, loadedById: me.userId, parts: [...parts], overwrite: input.ghiDe, results, policyIds } });
      return { log, items };
    });
    return { id: saved.log.id, napLuc: saved.log.loadedAt, canhBao: warning, phan: parts, ketQua: saved.log.results, bangHanMucNhap: saved.log.policyIds, loiNhac: 'Bảng hạn mức vừa tạo là bản nháp: người có quyền cấu hình xem, sửa, trình; người có quyền duyệt (khác người nạp) duyệt mới có hiệu lực.' };
  }

  private async writeSetting(tx: Tx, me: UserContext, key: string, before: unknown, value: unknown, source: string) {
    await tx.appSetting.upsert({ where: { key }, create: { key, value: value as object }, update: { value: value as object } });
    await writeAudit(tx, { entityType: 'AppSetting', entityId: key, action: 'SUA', projectId: null, userId: me.userId, before: before ?? null, after: { giaTri: value, nguon: source } });
  }

  /** Lịch sử nạp (mới nhất trước). */
  @Get('cau-hinh-mau-lich-su')
  async history(@CurrentUser() me: UserContext) {
    requirePermission(me, 'CAU_HINH_MAU_NAP', null);
    const rows = await this.prisma.configTemplateLoad.findMany({ orderBy: { loadedAt: 'desc' }, take: 100 });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.loadedById))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return rows.map((r) => ({ id: r.id, mau: r.templateCode, phienBanMau: r.templateVersion, nguoiNap: { id: r.loadedById, hoTen: names.get(r.loadedById) ?? null }, napLuc: r.loadedAt, phan: r.parts, ghiDe: r.overwrite, ketQua: r.results, bangHanMucNhap: r.policyIds }));
  }

  // ---------------------------------------------------------------- Quy ước mã công trình (docs/67 mục 3.3.1, 4.3 điểm 5)

  @Get('cau-hinh/ma-cong-trinh')
  async getProjectCode(@CurrentUser() me: UserContext) {
    requirePermission(me, 'CAU_HINH_MAU_NAP', null);
    const conv = projectCodeConventionOf((await this.prisma.appSetting.findUnique({ where: { key: PROJECT_CODE_SETTING_KEY } }))?.value);
    const re = conv.mauRegex ? compilePattern(conv.mauRegex) : null;
    // Mã cũ không theo quy ước không bị sửa; trang quản trị liệt kê để người dùng biết.
    const projects = re ? (await this.prisma.project.findMany({ select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } })).filter((p) => !re.test(p.code)) : [];
    return { ...conv, duAnChuaTheoQuyUoc: projects.map((p) => ({ id: p.id, ma: p.code, ten: p.name })) };
  }

  /**
   * M32-6 (docs/67 mục 6.6): quy ước mã cho form dự án — để ô mã hiện cảnh báo vàng ngay khi gõ. Chỉ trả quy ước (không có danh sách
   * dự án); người lập dự án (DU_AN_SUA toàn công ty) hoặc người cấu hình mẫu đọc được. Máy chủ vẫn kiểm lại khi lưu (POST /du-an).
   */
  @Get('cau-hinh/ma-cong-trinh/quy-uoc')
  async projectCodeRule(@CurrentUser() me: UserContext) {
    if (!can(me, 'DU_AN_SUA', null) && !can(me, 'CAU_HINH_MAU_NAP', null)) throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này (cần quyền DU_AN_SUA).');
    return projectCodeConventionOf((await this.prisma.appSetting.findUnique({ where: { key: PROJECT_CODE_SETTING_KEY } }))?.value);
  }

  @Put('cau-hinh/ma-cong-trinh')
  async putProjectCode(@CurrentUser() me: UserContext, @Body() body: unknown) {
    requirePermission(me, 'CAU_HINH_MAU_NAP', null);
    const value = parseInput(ProjectCodeConventionInput, body ?? {});
    const row = await this.prisma.appSetting.findUnique({ where: { key: PROJECT_CODE_SETTING_KEY } });
    await this.prisma.$transaction(async (tx) => {
      await tx.appSetting.upsert({ where: { key: PROJECT_CODE_SETTING_KEY }, create: { key: PROJECT_CODE_SETTING_KEY, value }, update: { value } });
      await writeAudit(tx, { entityType: 'AppSetting', entityId: PROJECT_CODE_SETTING_KEY, action: 'SUA', projectId: null, userId: me.userId, before: row?.value ?? null, after: value });
    });
    return value;
  }
}
