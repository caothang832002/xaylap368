// M17-2 (docs/51 mục M17.4 "Chuyển trúng thành dự án"; BID-03; PL-13): một lệnh, một giao dịch, KHÓA dòng cơ hội (SELECT … FOR UPDATE).
// Gửi lại lệnh không tạo dự án thứ hai: trả dự án đã tạo (kiểm thử M17 số 3).
// Tạo: dự án; gói thầu (ngày phát hành hồ sơ mời thầu, ngày đóng thầu lấy từ cơ hội — để người có quyền xác nhận quy định áp dụng PL-13 ở M1
// như cũ); hợp đồng nhận thầu NHÁP (phiên bản gốc NHAP, giá = giá trúng, liên danh theo dự kiến, giá trị thành viên chia theo tỷ lệ phần vạn).
// Hồ sơ dự thầu gốc (cơ hội, hồ sơ nộp, làm rõ) giữ nguyên; cơ hội ghi mã dự án đã tạo. Bảo lãnh dự thầu của cơ hội gắn sang dự án mới.
// Phiên tự động tự quyết (cần 368 xác nhận):
// - Chủ đầu tư của dự án và bên giao thầu của hợp đồng = bên mời thầu của cơ hội (bắt buộc có).
// - Bên nhận thầu: liên danh dự kiến có thì là thành viên đứng đầu, không thì pháp nhân 368 (đối tác isInternal).
// - Ngày ký hợp đồng nháp tạm lấy ngày quyết định trúng thầu (phiên bản còn NHAP, sửa khi ký thật).
// M17-2b (docs/51 mục 9.19; kiểm thử M17 số 3 phần BOQ, dự toán): BOQ phiên bản gốc NHÁP và dự toán nội bộ NHÁP (M12) lấy từ giá dự thầu
// của bản nộp MỚI NHẤT (BidSubmission.estimateId). Bản nộp mới nhất không ghi giá dự thầu → không dựng BOQ, dự toán (trả lý do), dự án vẫn
// tạo. Hợp đồng nháp có một phần "P1" (loại giá theo loại hợp đồng của cơ hội nếu khớp, không thì đơn giá cố định — sửa được ở M1).
// Khoản mục của dự toán theo cấu hình `dauThau.khoanMucTheoLoai`; khoản mục thiếu trong danh mục thì từ chối cả lệnh (không tạo nửa chừng).
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { writeAudit } from '../common/audit.js';
import { Prisma } from '../generated/prisma/client.js';
import { PriceType } from '../generated/prisma/enums.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { BID_SETTING_KEY, bidConfigOf, closingDay, jvPlanOf, splitJvValue, statusProblem } from './bid-calc.js';
import { handoverPlan } from './bid-handover-calc.js';
import { parseScaled } from './estimate-calc.js';
import { FULL, totalsOf } from './estimates.controller.js';

export interface ConvertOptions {
  maDuAn?: string;
  tenDuAn?: string;
  soHopDong?: string;
}

export async function convertWinningBid(prisma: PrismaService, me: UserContext, opportunityId: string, options: ConvertOptions) {
  return prisma.$transaction(async (tx) => {
    // Khóa dòng cơ hội: hai lệnh gửi cùng lúc thì lệnh sau chờ lệnh trước xong rồi thấy convertedProjectId.
    await tx.$queryRaw`SELECT "id" FROM "BidOpportunity" WHERE "id" = ${opportunityId}::uuid FOR UPDATE`;
    const o = await tx.bidOpportunity.findUnique({ where: { id: opportunityId } });
    if (!o) throw new NotFoundException('Không tìm thấy cơ hội dự thầu.');
    if (o.convertedProjectId) {
      const project = await tx.project.findUnique({ where: { id: o.convertedProjectId }, select: { id: true, code: true, name: true } });
      const contract = await tx.contract.findFirst({ where: { projectId: o.convertedProjectId, direction: 'NHAN_THAU' }, orderBy: { createdAt: 'asc' }, select: { id: true, number: true } });
      return { daCoTruoc: true, duAn: project, hopDong: contract };
    }
    const problem = statusProblem(o.status, 'CHUYEN_DU_AN');
    if (problem) throw new ConflictException(problem);
    if (!o.winningPrice || !o.resultDate) throw new ConflictException('Cơ hội trúng thầu chưa ghi giá trúng và ngày quyết định.');
    if (!o.inviterId) throw new BadRequestException('Cơ hội chưa ghi bên mời thầu (dùng làm chủ đầu tư, bên giao thầu của hợp đồng).');
    const members = jvPlanOf(o.jvPlan);
    let partyBId: string;
    if (members.length) {
      partyBId = members.find((m) => m.vaiTro === 'DUNG_DAU')!.doiTacId;
    } else {
      const self = await tx.partner.findFirst({ where: { isInternal: true, mergedIntoId: null }, orderBy: { code: 'asc' }, select: { id: true } });
      if (!self) throw new BadRequestException('Chưa có đối tác là pháp nhân 368 trong danh mục (đánh dấu "pháp nhân 368") để làm bên nhận thầu.');
      partyBId = self.id;
    }
    if (partyBId === o.inviterId) throw new BadRequestException('Bên mời thầu trùng bên nhận thầu.');
    const code = options.maDuAn ?? o.code;
    if (await tx.project.findUnique({ where: { code }, select: { id: true } })) throw new ConflictException(`Mã dự án "${code}" đã có. Ghi mã dự án khác.`);

    const project = await tx.project.create({
      data: { code, name: options.tenDuAn ?? o.projectName ?? o.packageName, fundingSource: o.fundingSource, investorId: o.inviterId },
    });
    const pkg = await tx.bidPackage.create({
      data: { projectId: project.id, code: o.code, name: o.packageName, selectionMethod: o.selectionMethod, hsmtIssuedDate: o.issueDate, bidClosingDate: closingDay(o.submissionDeadline) },
    });
    const contract = await tx.contract.create({
      data: {
        projectId: project.id,
        bidPackageId: pkg.id,
        direction: 'NHAN_THAU',
        number: options.soHopDong ?? `${o.code}-HD`,
        title: o.packageName,
        signedDate: o.resultDate,
        effectiveDate: null,
        partyAId: o.inviterId,
        partyBId,
        value: o.winningPrice,
        regimeFundingSource: o.fundingSource,
        createdById: me.userId,
      },
    });
    const version = await tx.contractVersion.create({
      data: { projectId: project.id, contractId: contract.id, seq: 0, kind: 'GOC', number: contract.number, status: 'NHAP', signedDate: o.resultDate, effectiveDate: o.resultDate, value: o.winningPrice, createdById: me.userId, note: `Tạo từ cơ hội dự thầu ${o.code} (trúng thầu).` },
    });
    const split = splitJvValue(o.winningPrice, members);
    for (const [i, m] of split.entries()) {
      await tx.jvMember.create({ data: { projectId: project.id, contractId: contract.id, partnerId: m.doiTacId, role: m.vaiTro, value: m.giaTri, sortOrder: i } });
    }
    const handover = await buildHandover(tx, me, o, project.id, contract.id, version.id);
    const linked = await tx.guarantee.updateMany({ where: { bidOpportunityId: o.id, projectId: null }, data: { projectId: project.id } });
    await tx.bidOpportunity.update({ where: { id: o.id }, data: { convertedProjectId: project.id, convertedAt: new Date(), convertedById: me.userId } });
    await writeAudit(tx, {
      entityType: 'BidOpportunity',
      entityId: o.id,
      action: 'CHUYEN_DU_AN',
      projectId: project.id,
      userId: me.userId,
      after: { duAnId: project.id, maDuAn: project.code, goiThauId: pkg.id, hopDongId: contract.id, giaTrung: o.winningPrice, thanhVienLienDanh: split.length, baoLanhDuThauGanDuAn: linked.count, giaDuThauId: handover.giaDuThauId, boqSoDong: handover.boq?.soDong ?? 0, duToanId: handover.duToan?.id ?? null },
    });
    return { daCoTruoc: false, duAn: { id: project.id, code: project.code, name: project.name }, hopDong: { id: contract.id, number: contract.number }, goiThauId: pkg.id, ...handover };
  });
}

/** BOQ phiên bản gốc nháp và dự toán nội bộ nháp từ giá dự thầu của bản nộp mới nhất (M17-2b). */
async function buildHandover(tx: Prisma.TransactionClient, me: UserContext, o: { id: string; contractType: string | null; resultDate: Date | null; code: string }, projectId: string, contractId: string, versionId: string) {
  const latest = await tx.bidSubmission.findFirst({ where: { opportunityId: o.id }, orderBy: [{ submittedAt: 'desc' }, { createdAt: 'desc' }] });
  const none = (lyDo: string) => ({ giaDuThauId: latest?.estimateId ?? null, boq: null, duToan: null, lyDoKhongDung: lyDo });
  if (!latest) return none('Cơ hội chưa có bản nộp.');
  if (!latest.estimateId) return none('Bản nộp mới nhất không ghi giá dự thầu (phương án, phiên bản) nên chưa dựng BOQ, dự toán; lập ở M1, M12.');
  const est = await tx.bidEstimate.findUnique({ where: { id: latest.estimateId }, include: FULL });
  if (!est || !est.lines.length) return none('Giá dự thầu đã nộp không có dòng nào.');
  const rates = { overheadBp: est.overheadBp, contingencyBp: est.contingencyBp, profitBp: est.profitBp, vatEnabled: est.vatEnabled, vatRateBp: est.vatRateBp };
  const config = bidConfigOf((await tx.appSetting.findUnique({ where: { key: BID_SETTING_KEY } }))?.value);
  const plan = handoverPlan(
    est.lines.map((l) => ({ code: l.code, content: l.content, unit: l.unit, quantity: parseScaled(l.quantity.toFixed(4), 4)!, wbsName: l.wbsName })),
    totalsOf(est),
    rates,
    config.khoanMucTheoLoai,
  );
  const codes = await tx.costCode.findMany({ where: { code: { in: plan.costCodesNeeded }, active: true }, select: { id: true, code: true } });
  const codeId = new Map(codes.map((c) => [c.code, c.id]));
  const missing = plan.costCodesNeeded.filter((c) => !codeId.has(c));
  if (missing.length) throw new BadRequestException(`Danh mục khoản mục chi phí chưa có (hoặc đã ngừng dùng) mã ${missing.join(', ')} theo cấu hình đấu thầu "khoản mục theo loại chi phí". Thêm khoản mục hoặc sửa cấu hình rồi chuyển lại.`);

  const priceType = (Object.values(PriceType) as string[]).includes(o.contractType ?? '') ? (o.contractType as PriceType) : PriceType.DON_GIA_CO_DINH;
  const part = await tx.contractPart.create({ data: { projectId, contractId, code: 'P1', name: 'Phần chính (từ giá dự thầu)', priceType, sortOrder: 0 } });
  const keys = plan.boq.map(() => randomUUID());
  await tx.boqLine.createMany({
    data: plan.boq.map((b, i) => ({
      projectId,
      contractId,
      versionId,
      partId: part.id,
      lineKey: keys[i]!,
      code: b.code,
      description: b.description,
      unit: b.unit,
      quantity: est.lines[i]!.quantity,
      unitPrice: b.unitPrice,
      amount: b.amount,
      isSubcontract: false,
      section: b.section,
      sortOrder: b.sortOrder,
    })),
  });
  const budget = await tx.costBudget.create({
    data: {
      projectId,
      version: 0,
      status: 'NHAP',
      effectiveDate: o.resultDate ?? new Date(),
      note: `Tạo từ giá dự thầu ${o.code} — phương án ${est.option}, phiên bản ${est.version} (chi phí trực tiếp theo phân tích đơn giá).`,
      createdById: me.userId,
      lines: {
        create: plan.budget.map((b, i) => ({ projectId, wbsNodeId: null, costCodeId: codeId.get(b.costCode)!, amount: b.amount, note: b.note, boqLineKey: keys[b.boqIndex]!, quantity: est.lines[b.boqIndex]!.quantity, sortOrder: i })),
      },
    },
  });
  return {
    giaDuThauId: est.id,
    boq: { phanId: part.id, soDong: plan.boq.length, tong: plan.boqTotal },
    duToan: { id: budget.id, soDong: plan.budget.length, tong: plan.budgetTotal },
    lyDoKhongDung: null,
  };
}
