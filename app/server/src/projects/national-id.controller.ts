// PL-48, Nghị định 212/2026: chỗ cắm mã định danh quốc gia. Chỉ lưu và xuất tệp JSON nội bộ.
// Đặc tả kết nối chưa ban hành — không gọi hệ thống nhà nước, không kết luận mã hợp lệ.
import { Controller, Get, Header, StreamableFile } from '@nestjs/common';
import type { UserContext } from '../access/user-context.js';
import { can } from '../access/user-context.js';
import { CurrentUser } from '../auth/auth.guard.js';
import { visiblePartnerIds } from '../partners/partner-visibility.js';
import { PrismaService } from '../prisma/prisma.service.js';

const NOTE = 'Chỗ cắm xuất sang hệ thống thông tin quốc gia về xây dựng (Nghị định 212/2026, PL-48). Đặc tả chưa ban hành nên tệp này không được gửi đi đâu và không khẳng định mã đúng quy cách.';

@Controller()
export class NationalIdController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('he-thong-quoc-gia/xuat')
  @Header('Content-Disposition', 'attachment; filename="ma-dinh-danh-quoc-gia.json"')
  async export(@CurrentUser() me: UserContext): Promise<StreamableFile> {
    const scoped = this.prisma.forUser(me);
    const projects = await scoped.project.findMany({ orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, stateIdCode: true } });
    const works = await scoped.wbsNode.findMany({ orderBy: { code: 'asc' }, select: { id: true, projectId: true, code: true, name: true, kind: true, stateIdCode: true } });
    const seeOrgs = can(me, 'DANH_MUC_SUA', null) || can(me, 'DU_AN_SUA', null);
    const visible = seeOrgs ? await visiblePartnerIds(this.prisma, me) : null;
    const partners = visible
      ? await this.prisma.partner.findMany({
        where: { mergedIntoId: null, ...(visible === 'ALL' ? {} : { id: { in: [...visible] } }) },
        orderBy: { code: 'asc' },
        select: { id: true, code: true, name: true, stateIdCode: true },
      })
      : [];
    const units = seeOrgs ? await this.prisma.orgUnit.findMany({ orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, type: true, stateIdCode: true } }) : [];
    const body = {
      ghiChu: NOTE,
      xuatLuc: new Date().toISOString(),
      daGuiDi: false,
      duAn: projects.map((p) => ({ id: p.id, ma: p.code, ten: p.name, maDinhDanh: p.stateIdCode })),
      congTrinh: works.map((w) => ({ id: w.id, duAnId: w.projectId, ma: w.code, ten: w.name, loai: w.kind, maDinhDanh: w.stateIdCode })),
      toChuc: [
        ...partners.map((p) => ({ loai: 'DOI_TAC', id: p.id, ma: p.code, ten: p.name, maDinhDanh: p.stateIdCode })),
        ...units.map((u) => ({ loai: 'DON_VI', id: u.id, ma: u.code, ten: u.name, kieu: u.type, maDinhDanh: u.stateIdCode })),
      ],
    };
    return new StreamableFile(Buffer.from(JSON.stringify(body, null, 2), 'utf8'), { type: 'application/json; charset=utf-8' });
  }
}
