// M6-2 (docs/46 mục M6; PL-06, PL-07): truy vấn dùng chung của hồ sơ vật liệu và bản vẽ.
import type { ScopedPrisma } from '../prisma/prisma.service.js';
import { formatQuantity, parseQuantity } from '../money/money.js';
import { lotStatus, lotWarnings, MATERIAL_DOC_ATTACHMENT, MATERIAL_DOC_KINDS, MATERIAL_DOC_SETTING_KEY, materialDocConfigFrom, type DocCounts, type MaterialDocConfig, type MaterialDocKind } from './records-calc.js';

/** Cấu hình toàn công ty (bảng AppSetting không thuộc dự án nên đọc qua client nào cũng được). */
export async function materialDocConfig(prisma: ScopedPrisma): Promise<MaterialDocConfig> {
  const setting = await prisma.appSetting.findUnique({ where: { key: MATERIAL_DOC_SETTING_KEY } });
  return materialDocConfigFrom(setting?.value);
}

export type LotRow = NonNullable<Awaited<ReturnType<ScopedPrisma['materialDossier']['findUnique']>>>;

const KIND_OF_ATTACHMENT = new Map<string, MaterialDocKind>(MATERIAL_DOC_KINDS.map((k) => [MATERIAL_DOC_ATTACHMENT[k], k]));

/** Số tệp theo từng loại chứng từ của các lô. */
export async function lotDocCounts(scoped: ScopedPrisma, lotIds: string[]): Promise<Map<string, DocCounts>> {
  const out = new Map<string, DocCounts>();
  if (!lotIds.length) return out;
  const rows = await scoped.attachment.groupBy({ by: ['entityId', 'entityType'], where: { entityId: { in: lotIds }, entityType: { in: [...KIND_OF_ATTACHMENT.keys()] } }, _count: { _all: true } });
  for (const r of rows) {
    const kind = KIND_OF_ATTACHMENT.get(r.entityType);
    if (kind) out.set(r.entityId, { ...(out.get(r.entityId) ?? {}), [kind]: r._count._all });
  }
  return out;
}

/** Hồ sơ lô kèm tên vật tư, nhà cung cấp, số phiếu nhập, số biên bản, chứng từ đủ hay thiếu và cảnh báo (PL-06). */
export async function lotViews(scoped: ScopedPrisma, rows: LotRow[]) {
  const config = await materialDocConfig(scoped);
  const ids = <T>(values: (T | null)[]) => [...new Set(values.filter((v): v is T => v !== null))];
  const [materials, partners, vouchers, records, counts, pendingInspections] = await Promise.all([
    scoped.material.findMany({ where: { id: { in: ids(rows.map((r) => r.materialId)) } }, select: { id: true, code: true, name: true, unit: true, conformityRequired: true } }),
    scoped.partner.findMany({ where: { id: { in: ids(rows.map((r) => r.supplierId)) } }, select: { id: true, name: true } }),
    scoped.stockVoucher.findMany({ where: { id: { in: ids(rows.map((r) => r.stockVoucherId)) } }, select: { id: true, number: true, date: true } }),
    scoped.acceptanceRecord.findMany({ where: { id: { in: ids(rows.flatMap((r) => r.acceptanceRecordIds)) } }, select: { id: true, number: true, version: true, status: true } }),
    lotDocCounts(scoped, rows.map((r) => r.id)),
    // M9-10 (docs/58 mục E.3; PL-06): dòng kiểm nhận đang CHUA_KIEM (chờ thí nghiệm) gắn với lô vật liệu hoặc phiếu nhập của lô.
    rows.length
      ? scoped.receiptInspectionLine.findMany({
          where: {
            qualityStatus: 'CHUA_KIEM',
            OR: [
              { materialDossierId: { in: rows.map((r) => r.id) } },
              ...(ids(rows.map((r) => r.stockVoucherId)).length
                ? [{ inspection: { voucherId: { in: ids(rows.map((r) => r.stockVoucherId)) } } }]
                : []),
            ],
          },
          select: { materialDossierId: true, materialId: true, inspection: { select: { number: true, voucherId: true } } },
        })
      : [],
  ]);
  const materialOf = new Map(materials.map((m) => [m.id, m]));
  const partnerOf = new Map(partners.map((p) => [p.id, p.name]));
  const voucherOf = new Map(vouchers.map((v) => [v.id, v]));
  const recordOf = new Map(records.map((r) => [r.id, r]));
  return rows.map((r) => {
    const material = materialOf.get(r.materialId);
    const status = lotStatus(config, material?.conformityRequired ?? false, counts.get(r.id) ?? {});
    const voucher = r.stockVoucherId ? voucherOf.get(r.stockVoucherId) : undefined;
    const pendingMatch =
      !r.cancelledAt && r.testResult !== 'DAT'
        ? pendingInspections.find(
            (pi) =>
              pi.materialDossierId === r.id ||
              (r.stockVoucherId !== null && pi.inspection.voucherId === r.stockVoucherId && pi.materialId === r.materialId),
          )
        : undefined;
    const baseWarnings = r.cancelledAt ? [] : lotWarnings({ number: r.number, lotNumber: r.lotNumber, materialName: material?.name ?? 'vật tư', testResult: r.testResult }, status.thieu);
    const pendingWarning = pendingMatch
      ? [`Vật liệu "${material?.name ?? 'vật tư'}" lô ${r.lotNumber} (${r.number}) đang ở trạng thái CHUA_KIEM (chờ thí nghiệm) theo biên bản kiểm nhận ${pendingMatch.inspection.number} (PL-06).`]
      : [];
    return {
      id: r.id, projectId: r.projectId, so: r.number,
      vatTu: material ? { id: material.id, ma: material.code, ten: material.name, donVi: material.unit, thuocDienHopQuy: material.conformityRequired } : null,
      soLo: r.lotNumber, nhaCungCapId: r.supplierId, tenNhaCungCap: r.supplierName ?? (r.supplierId ? (partnerOf.get(r.supplierId) ?? null) : null), nhaSanXuat: r.manufacturer,
      soLuong: r.quantity ? formatQuantity(parseQuantity(r.quantity.toFixed(4)) ?? 0n) : null, ngayNhap: r.receivedDate,
      phieuNhap: voucher ? { id: voucher.id, so: voucher.number, ngay: voucher.date } : null,
      bienBanNghiemThu: r.acceptanceRecordIds.flatMap((id) => { const rec = recordOf.get(id); return rec ? [{ id: rec.id, so: rec.number, phienBan: rec.version, trangThai: rec.status }] : []; }),
      hangMucId: r.wbsNodeId, ketQuaThiNghiem: r.testResult, ghiChuThiNghiem: r.testNote, ghiChu: r.note,
      daHuy: Boolean(r.cancelledAt), lyDoHuy: r.cancelReason, lapLuc: r.createdAt,
      trangThaiDoiChieu: config.trangThaiDoiChieu,
      ...status,
      canhBao: [...baseWarnings, ...pendingWarning],
    };
  });
}

/**
 * PL-06: cảnh báo ở biên bản nghiệm thu về các lô vật liệu gắn với biên bản — vật tư thuộc diện hợp quy thiếu chứng nhận,
 * thiếu chứng từ bắt buộc, kết quả thí nghiệm không đạt, hoặc dòng kiểm nhận chất lượng CHUA_KIEM (chờ thí nghiệm, M9-10).
 * Chỉ cảnh báo, KHÔNG chặn ký biên bản.
 */
export async function materialWarningsForRecord(
  scoped: ScopedPrisma,
  record: { id: string; projectId: string; lines?: readonly { boqLineKey: string }[] },
): Promise<string[]> {
  const lots = await scoped.materialDossier.findMany({ where: { projectId: record.projectId, cancelledAt: null, acceptanceRecordIds: { has: record.id } }, orderBy: { seq: 'asc' } });
  const warnings = lots.length ? (await lotViews(scoped, lots)).flatMap((l) => l.canhBao) : [];

  // M9-10 (docs/58 mục E.3; PL-06): vật tư đã xuất kho cho các dòng BOQ của biên bản nghiệm thu mà có lô nhập kho đang CHUA_KIEM (chờ thí nghiệm).
  const boqKeys = [...new Set((record.lines ?? []).map((l) => l.boqLineKey))];
  if (!boqKeys.length) return warnings;
  const issuedLines = await scoped.stockVoucherLine.findMany({
    where: {
      projectId: record.projectId,
      boqLineKey: { in: boqKeys },
      voucher: { kind: 'PHIEU_XUAT', status: 'DA_GHI_SO' },
    },
    select: { materialId: true },
  });
  const issuedMaterialIds = [...new Set(issuedLines.map((l) => l.materialId))];
  if (!issuedMaterialIds.length) return warnings;

  const pendingLines = await scoped.receiptInspectionLine.findMany({
    where: {
      projectId: record.projectId,
      materialId: { in: issuedMaterialIds },
      qualityStatus: 'CHUA_KIEM',
      acceptedQuantity: { gt: 0 },
    },
    include: { inspection: { select: { number: true, voucherId: true } } },
  });
  if (!pendingLines.length) return warnings;
  const postedVoucherIds = new Set(
    (await scoped.stockVoucher.findMany({ where: { id: { in: [...new Set(pendingLines.map((l) => l.inspection.voucherId))] }, status: 'DA_GHI_SO' }, select: { id: true } })).map((v) => v.id),
  );
  const postedPending = pendingLines.filter((l) => postedVoucherIds.has(l.inspection.voucherId));
  if (!postedPending.length) return warnings;

  const dossierIds = postedPending.map((l) => l.materialDossierId).filter((v): v is string => Boolean(v));
  const passedDossiers = new Set(
    dossierIds.length
      ? (await scoped.materialDossier.findMany({ where: { id: { in: dossierIds }, cancelledAt: null, testResult: 'DAT' }, select: { id: true } })).map((d) => d.id)
      : [],
  );
  const unresolved = postedPending.filter((l) => !l.materialDossierId || !passedDossiers.has(l.materialDossierId));
  if (!unresolved.length) return warnings;

  const mats = new Map(
    (await scoped.material.findMany({ where: { id: { in: [...new Set(unresolved.map((l) => l.materialId))] } }, select: { id: true, code: true, name: true } })).map((m) => [m.id, m]),
  );
  const seen = new Set<string>(warnings);
  for (const l of unresolved) {
    const m = mats.get(l.materialId);
    const msg = `Vật tư "${m?.name ?? 'vật tư'}" (${m?.code ?? ''}) đã xuất dùng cho hạng mục nghiệm thu nhưng lô nhập theo biên bản kiểm nhận ${l.inspection.number} đang ở trạng thái CHUA_KIEM (chờ thí nghiệm, PL-06).`;
    if (!seen.has(msg)) {
      seen.add(msg);
      warnings.push(msg);
    }
  }
  return warnings;
}
