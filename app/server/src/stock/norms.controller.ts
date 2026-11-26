// M9-2 (docs/45 mục 2, 3, 5): định mức vật tư theo dòng BOQ, nhu cầu, bảng định mức – đã dùng – còn được dùng, ngưỡng cảnh báo.
// - Định mức ghi theo phiên bản hợp đồng; phiên bản sau không ghi lại thì kế thừa phiên bản trước. Là số liệu quản trị nội bộ
//   (không phải nội dung hợp đồng) nên sửa được cả ở phiên bản đã hiệu lực, có lưu vết.
// - Nhập tay hoặc nhập từ tệp Excel (dùng bộ đọc Excel của M1). Tệp theo bố cục riêng của phần mềm: ba cột mã công việc (mã
//   dòng BOQ), mã vật tư, định mức. Luôn đọc thử trước; có lỗi ở bất kỳ dòng nào thì không ghi dòng nào.
// - Không có đơn giá, giá trị ở các API này.
import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { can, type UserContext } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { readWorkbook, UnsupportedFileError } from '../boq/excel.js';
import { normalizeText } from '../boq/readers/text.js';
import { writeAudit } from '../common/audit.js';
import { requirePermission } from '../common/guards.js';
import { parseInput, zDate, zUuid } from '../common/validation.js';
import { getContractOr404 } from '../contracts/contracts.controller.js';
import { getVersionOr404, today } from '../contracts/versioning.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { PrismaService, type ScopedPrisma } from '../prisma/prisma.service.js';
import { requestedByNormKey } from '../purchasing/purchasing-queries.js';
import { formatNormRate, normKey, normQuantity, parseNormRate } from './norm-calc.js';
import { normComparison, normSetting, normsOfVersion, scaledRate } from './norm-queries.js';
import { loadBalances, materialsById } from './stock-queries.js';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const MAX_ROWS = 5000;

const zRate = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).trim())
  .refine((v) => parseNormRate(v) !== null, 'Định mức phải là số không âm, tối đa 6 chữ số lẻ.')
  .transform((v) => parseNormRate(v)!);
const NormInput = z.object({
  nguon: z.string().trim().max(200).nullable().optional(),
  dong: z.array(z.object({ dongBoqKey: zUuid, vatTuId: zUuid, dinhMuc: zRate.nullable() })).min(1).max(MAX_ROWS),
});
const SettingInput = z
  .object({ mucCanhBaoPhanVan: z.number().int().min(1).max(100_000), mucCanDuyetPhanVan: z.number().int().min(1).max(100_000), coSo: z.enum(['NHAT_KY_XAC_NHAN', 'KHOI_LUONG_HOP_DONG']) })
  .refine((v) => v.mucCanDuyetPhanVan >= v.mucCanhBaoPhanVan, 'Mức cần duyệt không được thấp hơn mức cảnh báo.');

interface UploadedExcel {
  buffer: Buffer;
  originalname: string;
}

/** Từ khóa tiêu đề cột (đã bỏ dấu) của tệp định mức. */
const HEADER_SYNONYMS = {
  boq: ['ma hieu', 'ma cong viec', 'ma cv', 'ma dong boq', 'ma hieu cong viec', 'ma hieu don gia'],
  material: ['ma vat tu', 'ma vt', 'ma vat lieu'],
  rate: ['dinh muc', 'hao phi', 'dinh muc hao phi', 'muc hao phi'],
} as const;

type NormWrite = { lineKey: string; materialId: string; rate: bigint | null };

@Controller()
export class NormsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Định mức của một phiên bản theo từng dòng BOQ, kèm nhu cầu = định mức × khối lượng của dòng ở phiên bản này. */
  @Get('phien-ban/:versionId/dinh-muc')
  async list(@CurrentUser() me: UserContext, @Param('versionId') versionId: string) {
    const scoped = this.prisma.forUser(me);
    const version = await this.versionOr404(scoped, versionId);
    // Người nhập định mức (phòng hợp đồng) cũng xem được dù không có quyền xem kho.
    if (!can(me, 'KHO_DINH_MUC_SUA', version.projectId)) requirePermission(me, 'KHO_XEM', version.projectId);
    const norms = await normsOfVersion(scoped, version);
    const lines = await scoped.boqLine.findMany({ where: { versionId }, select: { lineKey: true, code: true, description: true, unit: true, quantity: true }, orderBy: { sortOrder: 'asc' } });
    const materials = await materialsById(scoped, [...norms.values()].map((n) => n.materialId));
    const byLine = new Map<string, typeof rows>();
    const rows = [...norms.values()].map((n) => {
      const m = materials.get(n.materialId);
      return { lineKey: n.lineKey, vatTuId: n.materialId, maVatTu: m?.code ?? '', tenVatTu: m?.name ?? '', donVi: m?.unit ?? '', dinhMuc: formatNormRate(n.rate), rate: n.rate, cuaPhienBanNay: n.versionId === versionId };
    });
    for (const r of rows) byLine.set(r.lineKey, [...(byLine.get(r.lineKey) ?? []), r]);
    return {
      phienBanId: versionId,
      dong: lines.map((l) => {
        const quantity = parseQuantity(l.quantity.toFixed(4)) ?? 0n;
        return {
          dongBoqKey: l.lineKey, ma: l.code, noiDung: l.description, donVi: l.unit, khoiLuong: formatQuantity(quantity),
          vatTu: (byLine.get(l.lineKey) ?? []).sort((a, b) => a.maVatTu.localeCompare(b.maVatTu)).map(({ rate, lineKey: _lineKey, ...view }) => ({ ...view, nhuCau: formatQuantity(normQuantity(rate, quantity)) })),
        };
      }),
    };
  }

  /** Ghi định mức cho phiên bản: mỗi dòng là một cặp dòng BOQ – vật tư. `dinhMuc: null` = bỏ dòng riêng của phiên bản này (về lại kế thừa); 0 = không dùng nữa. */
  @Put('phien-ban/:versionId/dinh-muc')
  async save(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    const version = await this.versionOr404(scoped, versionId);
    requirePermission(me, 'KHO_DINH_MUC_SUA', version.projectId);
    const input = parseInput(NormInput, body);
    const lineKeys = new Set((await scoped.boqLine.findMany({ where: { versionId }, select: { lineKey: true } })).map((l) => l.lineKey));
    const materials = await materialsById(scoped, input.dong.map((d) => d.vatTuId));
    const problems: string[] = [];
    const seen = new Set<string>();
    input.dong.forEach((d, i) => {
      if (!lineKeys.has(d.dongBoqKey)) problems.push(`Dòng ${i + 1}: dòng BOQ không thuộc phiên bản này.`);
      if (!materials.has(d.vatTuId)) problems.push(`Dòng ${i + 1}: không tìm thấy vật tư.`);
      const key = normKey(d.dongBoqKey, d.vatTuId);
      if (seen.has(key)) problems.push(`Dòng ${i + 1}: cặp dòng BOQ – vật tư ghi lặp.`);
      seen.add(key);
    });
    if (problems.length) throw new BadRequestException({ message: 'Định mức chưa hợp lệ.', chiTiet: problems });
    await this.write(scoped, me, version, input.dong.map((d) => ({ lineKey: d.dongBoqKey, materialId: d.vatTuId, rate: d.dinhMuc })), input.nguon || 'Nhập tay');
    return this.list(me, versionId);
  }

  /** Nhập định mức từ tệp Excel. Mặc định chỉ đọc thử; thêm `?ghi=1` để ghi khi không còn lỗi. */
  @Post('phien-ban/:versionId/dinh-muc/nhap-excel')
  @UseInterceptors(FileInterceptor('tep', { limits: { fileSize: MAX_UPLOAD_BYTES } }))
  async importExcel(@CurrentUser() me: UserContext, @Param('versionId') versionId: string, @UploadedFile() file: UploadedExcel | undefined, @Query('ghi') commit?: string) {
    const scoped = this.prisma.forUser(me);
    const version = await this.versionOr404(scoped, versionId);
    requirePermission(me, 'KHO_DINH_MUC_SUA', version.projectId);
    if (!file?.buffer) throw new BadRequestException('Chưa gửi tệp Excel (trường "tep").');
    let sheets;
    try {
      sheets = await readWorkbook(file.buffer);
    } catch (error) {
      if (error instanceof UnsupportedFileError) throw new BadRequestException(error.message);
      throw error;
    }
    const found = findNormTable(sheets);
    if (!found) throw new BadRequestException('Không tìm thấy bảng định mức: cần ba cột "Mã công việc" (hoặc "Mã hiệu"), "Mã vật tư", "Định mức" (hoặc "Hao phí").');
    const boq = await scoped.boqLine.findMany({ where: { versionId }, select: { lineKey: true, code: true } });
    const byCode = new Map<string, string[]>();
    for (const l of boq) if (l.code) byCode.set(l.code.trim().toLowerCase(), [...(byCode.get(l.code.trim().toLowerCase()) ?? []), l.lineKey]);
    const materialCodes = new Map((await scoped.material.findMany({ select: { id: true, code: true } })).map((m) => [m.code.trim().toLowerCase(), m.id]));
    const problems: string[] = [];
    const writes = new Map<string, NormWrite>();
    let rowCount = 0;
    for (const row of found.rows.slice(0, MAX_ROWS)) {
      if (row.boq === '' && row.material === '' && row.rate === '') continue;
      rowCount += 1;
      const at = `Dòng ${row.rowNumber}`;
      const lines = byCode.get(row.boq.toLowerCase());
      const materialId = materialCodes.get(row.material.toLowerCase());
      // Số trong ô Excel là số thực: lấy 6 chữ số lẻ (đây là định mức, không phải tiền).
      const rate = parseNormRate(typeof row.rawRate === 'number' ? row.rawRate.toFixed(6) : row.rate);
      if (!lines) problems.push(`${at}: không có dòng BOQ mã "${row.boq}" trong phiên bản này.`);
      if (!materialId) problems.push(`${at}: không có vật tư mã "${row.material}" trong danh mục.`);
      if (rate === null) problems.push(`${at}: định mức "${row.rate}" không hợp lệ (số không âm, tối đa 6 chữ số lẻ).`);
      if (!lines || !materialId || rate === null) continue;
      // Mã công việc lặp ở nhiều dòng BOQ (cùng công tác ở nhiều hạng mục): áp cho mọi dòng mang mã đó.
      for (const lineKey of lines) {
        const key = normKey(lineKey, materialId);
        if (writes.has(key) && writes.get(key)!.rate !== rate) problems.push(`${at}: cặp mã công việc "${row.boq}" – vật tư "${row.material}" ghi hai định mức khác nhau.`);
        writes.set(key, { lineKey, materialId, rate });
      }
    }
    if (!rowCount) problems.push('Bảng định mức không có dòng dữ liệu nào.');
    const write = commit === '1' && problems.length === 0;
    if (write) await this.write(scoped, me, version, [...writes.values()], `Tệp ${Buffer.from(file.originalname, 'latin1').toString('utf8')}`);
    return { trangTinh: found.sheetName, soDongDoc: rowCount, soCapDinhMuc: writes.size, loi: problems, daGhi: write };
  }

  /** Bảng định mức – đã dùng – còn được dùng theo dòng BOQ, và tổng theo vật tư kèm tồn kho của dự án (STK-04). */
  @Get('hop-dong/:id/dinh-muc/doi-chieu')
  async compare(@CurrentUser() me: UserContext, @Param('id') id: string, @Query('ngay') date?: string) {
    const scoped = this.prisma.forUser(me);
    const contract = await getContractOr404(scoped, id);
    requirePermission(me, 'KHO_XEM', contract.projectId);
    const at = date ? parseInput(zDate, date) : today();
    const result = await normComparison(scoped, contract, at);
    const materials = await materialsById(scoped, result.rows.map((r) => r.materialId));
    // M9-3 (STK-04): lũy kế đã đề xuất (đề xuất chờ duyệt, đã duyệt) và còn được đề xuất so với nhu cầu cả hợp đồng.
    const requested = await requestedByNormKey(scoped, contract.projectId, result.lines.map((l) => l.lineKey));
    const lineOf = new Map(result.lines.map((l) => [l.lineKey, l]));
    const warehouses = await scoped.warehouse.findMany({ where: { projectId: contract.projectId }, select: { id: true } });
    const balances = await loadBalances(scoped, warehouses.map((w) => w.id));
    const stock = new Map<string, bigint>();
    for (const [key, b] of balances) stock.set(key.split(':')[1], (stock.get(key.split(':')[1]) ?? 0n) + b.quantity);
    const totals = new Map<string, { demand: bigint; allowed: bigint; issued: bigint }>();
    for (const r of result.rows) {
      const t = totals.get(r.materialId) ?? { demand: 0n, allowed: 0n, issued: 0n };
      totals.set(r.materialId, { demand: t.demand + r.demand, allowed: t.allowed + r.allowed, issued: t.issued + r.issued });
    }
    const name = (materialId: string) => ({ vatTuId: materialId, maVatTu: materials.get(materialId)?.code ?? '', tenVatTu: materials.get(materialId)?.name ?? '', donVi: materials.get(materialId)?.unit ?? '' });
    return {
      hopDongId: contract.id,
      ngay: at,
      phienBanId: result.versionId,
      cauHinh: settingView(result.setting),
      dong: result.rows.map((r) => {
        const line = lineOf.get(r.lineKey)!;
        return {
          dongBoqKey: r.lineKey, maDong: line.code, noiDung: line.description, donViDong: line.unit, ...name(r.materialId),
          coDinhMuc: r.hasNorm, dinhMuc: r.hasNorm ? formatNormRate(r.rate) : null,
          khoiLuongHopDong: formatQuantity(r.contractQuantity), nhuCau: formatQuantity(r.demand),
          khoiLuongDaXacNhan: formatQuantity(r.doneQuantity), duocPhepDenNay: formatQuantity(r.allowedToDate),
          duocPhep: formatQuantity(r.allowed), daXuat: formatQuantity(r.issued), conDuocDung: formatQuantity(r.remaining),
          tyLePhanVan: r.usageBp, mucVuot: r.level,
          daDeXuat: formatQuantity(requested.get(normKey(r.lineKey, r.materialId)) ?? 0n),
          conDuocDeXuat: r.hasNorm ? formatQuantity(r.demand - (requested.get(normKey(r.lineKey, r.materialId)) ?? 0n)) : null,
        };
      }),
      theoVatTu: [...totals.entries()].map(([materialId, t]) => ({ ...name(materialId), nhuCau: formatQuantity(t.demand), duocPhep: formatQuantity(t.allowed), daXuat: formatQuantity(t.issued), conDuocDung: formatQuantity(t.allowed - t.issued), tonKhoDuAn: formatQuantity(stock.get(materialId) ?? 0n) })).sort((a, b) => a.maVatTu.localeCompare(b.maVatTu)),
    };
  }

  @Get('du-an/:projectId/kho/cau-hinh-dinh-muc')
  async getSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'KHO_XEM', projectId);
    return settingView(await normSetting(scoped, projectId));
  }

  /** Ngưỡng cảnh báo và cơ sở so sánh là cấu hình theo dự án (docs/45 mục 3). */
  @Put('du-an/:projectId/kho/cau-hinh-dinh-muc')
  async saveSetting(@CurrentUser() me: UserContext, @Param('projectId') projectId: string, @Body() body: unknown) {
    const scoped = this.prisma.forUser(me);
    await this.projectOr404(scoped, projectId);
    requirePermission(me, 'KHO_VUOT_DINH_MUC_DUYET', projectId);
    const input = parseInput(SettingInput, body);
    const data = { warnBp: input.mucCanhBaoPhanVan, approveBp: input.mucCanDuyetPhanVan, basis: input.coSo, updatedById: me.userId };
    await scoped.$transaction(async (tx) => {
      const before = await tx.stockNormSetting.findUnique({ where: { projectId } });
      const after = await tx.stockNormSetting.upsert({ where: { projectId }, create: { projectId, ...data }, update: data });
      await writeAudit(tx, { entityType: 'StockNormSetting', entityId: after.id, action: 'SUA', projectId, userId: me.userId, before, after });
    });
    return settingView(await normSetting(scoped, projectId));
  }

  // ---------------------------------------------------------------- Hàm dùng chung

  private async versionOr404(scoped: ScopedPrisma, versionId: string) {
    if (!zUuid.safeParse(versionId).success) throw new NotFoundException('Không tìm thấy phiên bản hợp đồng.');
    return getVersionOr404(scoped, versionId);
  }

  private async projectOr404(scoped: ScopedPrisma, projectId: string): Promise<void> {
    if (!zUuid.safeParse(projectId).success || !(await scoped.project.findUnique({ where: { id: projectId }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy dự án.');
  }

  private async write(scoped: ScopedPrisma, me: UserContext, version: { id: string; projectId: string; contractId: string }, writes: NormWrite[], source: string): Promise<void> {
    await scoped.$transaction(async (tx) => {
      const before = await tx.materialNorm.findMany({ where: { versionId: version.id, OR: writes.map((w) => ({ lineKey: w.lineKey, materialId: w.materialId })) } });
      const old = new Map(before.map((b) => [normKey(b.lineKey, b.materialId), b]));
      for (const w of writes) {
        const existing = old.get(normKey(w.lineKey, w.materialId));
        if (w.rate === null) {
          if (existing) await tx.materialNorm.delete({ where: { id: existing.id } });
        } else if (existing) {
          await tx.materialNorm.update({ where: { id: existing.id }, data: { rate: formatNormRate(w.rate), source, createdById: me.userId } });
        } else {
          await tx.materialNorm.create({ data: { projectId: version.projectId, contractId: version.contractId, versionId: version.id, lineKey: w.lineKey, materialId: w.materialId, rate: formatNormRate(w.rate), source, createdById: me.userId } });
        }
      }
      await writeAudit(tx, {
        entityType: 'MaterialNorm', entityId: version.id, action: 'GHI_DINH_MUC', projectId: version.projectId, userId: me.userId,
        before: { dong: before.map((b) => ({ lineKey: b.lineKey, materialId: b.materialId, dinhMuc: formatNormRate(scaledRate(b.rate)) })) },
        after: { nguon: source, dong: writes.map((w) => ({ lineKey: w.lineKey, materialId: w.materialId, dinhMuc: w.rate === null ? null : formatNormRate(w.rate) })) },
      });
    });
  }
}

function settingView(s: { warnBp: number; approveBp: number; basis: string; macDinh: boolean }) {
  return { mucCanhBaoPhanVan: s.warnBp, mucCanDuyetPhanVan: s.approveBp, coSo: s.basis, laMacDinh: s.macDinh };
}

interface NormFileRow {
  rowNumber: number;
  boq: string;
  material: string;
  rate: string;
  rawRate: unknown;
}

/** Tìm trang tính và dòng tiêu đề có đủ ba cột của bảng định mức (trong 40 dòng đầu mỗi trang). */
export function findNormTable(sheets: readonly { name: string; rows: readonly (readonly (string | number | null)[])[] }[]): { sheetName: string; rows: NormFileRow[] } | null {
  const columnOf = (headers: string[], synonyms: readonly string[]) => headers.findIndex((h) => synonyms.some((s) => h === s || h.startsWith(`${s} `) || h.startsWith(`${s}(`)));
  for (const sheet of sheets) {
    for (let r = 0; r < Math.min(sheet.rows.length, 40); r++) {
      const headers = sheet.rows[r].map((c) => normalizeText(c));
      const material = columnOf(headers, HEADER_SYNONYMS.material);
      const rate = columnOf(headers, HEADER_SYNONYMS.rate);
      const boq = headers.findIndex((h, i) => i !== material && HEADER_SYNONYMS.boq.some((s) => h === s || h.startsWith(`${s} `)));
      if (boq < 0 || material < 0 || rate < 0) continue;
      const text = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v).trim());
      return {
        sheetName: sheet.name,
        rows: sheet.rows.slice(r + 1).map((cells, i) => ({ rowNumber: r + 2 + i, boq: text(cells[boq]), material: text(cells[material]), rate: text(cells[rate]), rawRate: cells[rate] })),
      };
    }
  }
  return null;
}
