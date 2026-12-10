// SX-13 (docs/73): dấu vết theo hồ sơ — chỉ đọc nhật ký hệ thống, không lộ tiền, mã băm, mã người dùng.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { actionLabel, groupOf, summarizeChange, TRAIL_CAP } from '../../app/server/src/audit/dossier-trail.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

const MONEY = '999888777666';
const HASH = 'ma-bam-khong-hien-sx13';
const SECRET = 'bi-mat-khong-hien-sx13';
const UNKNOWN_USER = '00000000-0000-4000-8000-000000000099';

describe('SX-13: nhóm việc và câu tóm tắt', () => {
  it('ký xét trước duyệt; hủy chốt là duyệt; chỉ định và giữ hồ sơ vẫn là khác', () => {
    expect(groupOf('TRINH_KY')).toBe('KY');
    expect(groupOf('KIEM_CHU_KY')).toBe('KY');
    expect(groupOf('XUAT_PDF')).toBe('KY');
    expect(groupOf('TAI_PDF_DA_KY')).toBe('KY');
    expect(groupOf('GHI_NHAN_KY')).toBe('KY');
    expect(groupOf('KY')).toBe('KY');
    expect(groupOf('KY_NGOAI')).toBe('KY');
    expect(groupOf('TRA_LAI_DE_NGHI_HUY')).toBe('DUYET');
    expect(groupOf('DE_NGHI_HUY')).toBe('DUYET');
    expect(groupOf('LAP_VA_TRINH')).toBe('DUYET');
    expect(groupOf('HUY_CHOT')).toBe('DUYET');
    expect(groupOf('DUYET')).toBe('DUYET');
    expect(groupOf('TRINH')).toBe('DUYET');
    expect(groupOf('XAC_NHAN')).toBe('DUYET');
    expect(groupOf('TU_CHOI')).toBe('DUYET');
    expect(groupOf('TU_QUYET')).toBe('DUYET');
    expect(groupOf('CHOT')).toBe('DUYET');
    expect(groupOf('TAO')).toBe('SUA');
    expect(groupOf('SUA_SAU_BAN_HANH')).toBe('SUA');
    expect(groupOf('TAI_LEN')).toBe('SUA');
    expect(groupOf('HUY_TEP')).toBe('SUA');
    expect(groupOf('CO_BAN_DINH_CHINH')).toBe('SUA');
    expect(groupOf('XOA_NHAP')).toBe('SUA');
    expect(groupOf('TAO_PHU_LUC')).toBe('SUA');
    expect(groupOf('CHI_DINH_XEM')).toBe('KHAC');
    expect(groupOf('THU_HOI_CHI_DINH')).toBe('KHAC');
    expect(groupOf('CHIA_SE_NGOAI')).toBe('KHAC');
    expect(groupOf('THU_HOI_CHIA_SE')).toBe('KHAC');
    expect(groupOf('GIU_HO_SO')).toBe('KHAC');
    expect(groupOf('GO_GIU_HO_SO')).toBe('KHAC');
    expect(groupOf('DEN_HAN_LUU_TRU')).toBe('KHAC');
    expect(groupOf('TINH_LAI_HAN_LUU')).toBe('KHAC');
    expect(actionLabel('TAO')).toBe('Tạo');
    expect(actionLabel('KIEM_CHU_KY')).toBe('Kiểm chữ ký');
    expect(actionLabel('KHONG_CO')).toBe('Thao tác KHONG_CO');
    expect(actionLabel(MONEY)).toBe('Thao tác khác');
  });

  it('tóm tắt lấy trạng thái và ý kiến, bỏ tiền, mã băm và khóa lạ', () => {
    const text = summarizeChange(
      { trangThai: 'NHAP', giaTri: MONEY },
      {
        trangThai: 'DA_DUYET',
        yKien: 'Đồng ý giả lập',
        giaTri: MONEY,
        donGia: '111222333444',
        luong: '555666777888',
        soTien: '123123123123',
        amount: 444,
        maBam: HASH,
        biMat: SECRET,
        lyDo: MONEY,
        nguoiDungId: UNKNOWN_USER,
      },
    );
    expect(text).toContain('Trạng thái: Nháp → Đã duyệt');
    expect(text).toContain('Ý kiến: Đồng ý giả lập');
    expect(text).not.toContain(MONEY);
    expect(text).not.toContain(HASH);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain(UNKNOWN_USER);
    expect(text).not.toContain('111222333444');
    expect(summarizeChange(null, { lyDo: MONEY, so: '12' })).toBe('Số: 12');
    expect(summarizeChange(null, { so: '1234' })).toBeNull();
    expect(summarizeChange(null, { hinhThuc: 'KY_DIEN_TU', vaiTro: 'CHI_HUY_TRUONG' })).toBe('Vai trò: Chỉ huy trưởng. Hình thức: Ký điện tử');
  });
});

describe.skipIf(!hasDatabase)('SX-13: màn dấu vết hồ sơ (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherProjectId: string;
  let chief: TestUser;
  let author: TestUser;
  let approver: TestUser;
  let doiTruong: TestUser;
  let phapChe: TestUser;
  let outsider: TestUser;
  let externalUser: TestUser;
  let recordId: string;
  let recordNumber: string;
  let capRecordId: string;
  let plainDocId: string;
  let secretDocId: string;
  let companyDocId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường dấu vết giả lập');
    otherProjectId = await createProject(t.prisma, 'Công trường khác dấu vết giả lập');
    chief = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    author = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    approver = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    doiTruong = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
    phapChe = await createUser(t.prisma, [{ role: 'PHAP_CHE', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId: otherProjectId }]);
    externalUser = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    await t.prisma.user.update({ where: { id: author.id }, data: { fullName: 'Người lập giả lập' } });
    await t.prisma.user.update({ where: { id: approver.id }, data: { fullName: 'Người duyệt giả lập' } });
    await t.prisma.user.update({ where: { id: externalUser.id }, data: { external: true } });

    const investor = await t.prisma.partner.create({ data: { code: uniq('CDT'), name: 'Chủ đầu tư giả lập SX-13', roles: ['CHU_DAU_TU'] } });
    const self = await t.prisma.partner.create({ data: { code: uniq('368'), name: 'Pháp nhân giả lập SX-13', roles: ['THANH_VIEN_LIEN_DANH'], isInternal: true } });
    const contract = await t.prisma.contract.create({
      data: { projectId, direction: 'NHAN_THAU', number: uniq('HD'), signedDate: new Date('2026-10-01T00:00:00.000Z'), partyAId: investor.id, partyBId: self.id, value: 1_000_000n },
    });
    recordNumber = uniq('BB');
    recordId = (await t.prisma.acceptanceRecord.create({
      data: { projectId, contractId: contract.id, type: 'CONG_VIEC', number: recordNumber, date: new Date('2026-10-05T00:00:00.000Z'), authorId: author.id },
    })).id;
    capRecordId = (await t.prisma.acceptanceRecord.create({
      data: { projectId, contractId: contract.id, type: 'CONG_VIEC', number: uniq('BB'), date: new Date('2026-10-06T00:00:00.000Z'), authorId: author.id },
    })).id;

    const at = (hour: number) => new Date(Date.UTC(2026, 9, 5, hour, 0, 0));
    await t.prisma.auditLog.create({
      data: { entityType: 'AcceptanceRecord', entityId: recordId, action: 'TAO', projectId, userId: null, at: at(1), after: { ghiChu: 'Tạo giả lập' } },
    });
    await t.prisma.auditLog.create({
      data: {
        entityType: 'AcceptanceRecord', entityId: recordId, action: 'SUA', projectId, userId: author.id, at: at(2),
        after: { ghiChu: 'Sửa giả lập', giaTri: MONEY, nguoiDungId: author.id, biMat: SECRET },
      },
    });
    const request = await t.prisma.approvalRequest.create({
      data: {
        docType: 'NGHIEM_THU', docId: recordId, round: 1, projectId, values: { giaTri: MONEY }, policyVersion: 0, tierSeq: 1, levels: [],
        levelStartedAt: at(3), submittedById: author.id, submittedDate: new Date('2026-10-05T00:00:00.000Z'),
      },
    });
    await t.prisma.auditLog.create({
      data: {
        entityType: 'ApprovalRequest', entityId: request.id, action: 'DUYET', projectId, userId: approver.id, at: at(3),
        before: { trangThai: 'NHAP', giaTri: MONEY },
        after: { trangThai: 'DA_DUYET', yKien: 'Đồng ý giả lập', giaTri: MONEY, donGia: '111222333444', amount: 444, maBam: HASH, biMat: SECRET, lyDo: MONEY, nguoiDungId: approver.id },
      },
    });
    const otherRequest = await t.prisma.approvalRequest.create({
      data: {
        docType: 'NGHIEM_THU', docId: recordId, round: 2, projectId: otherProjectId, values: {}, policyVersion: 0, tierSeq: 1, levels: [],
        levelStartedAt: at(4), submittedById: author.id, submittedDate: new Date('2026-10-05T00:00:00.000Z'),
      },
    });
    await t.prisma.auditLog.create({
      data: {
        entityType: 'ApprovalRequest', entityId: otherRequest.id, action: 'DUYET', projectId: otherProjectId, userId: approver.id, at: at(4),
        after: { yKien: 'khong-lo-phien-khac', giaTri: MONEY },
      },
    });
    await t.prisma.auditLog.create({
      data: {
        entityType: 'SignatureCheck', entityId: randomUUID(), action: 'KIEM_CHU_KY', projectId, userId: UNKNOWN_USER, at: at(5),
        after: { loai: 'NGHIEM_THU', doiTuongId: recordId, maBam: HASH, yKien: 'Đã kiểm giả lập' },
      },
    });
    await t.prisma.auditLog.create({
      data: {
        entityType: 'SignatureCheck', entityId: randomUUID(), action: 'KIEM_CHU_KY', projectId: otherProjectId, userId: null, at: at(6),
        after: { loai: 'NGHIEM_THU', doiTuongId: recordId, maBam: 'ma-bam-du-an-khac', yKien: 'khong-lo-du-an-khac' },
      },
    });
    await t.prisma.auditLog.createMany({
      data: Array.from({ length: TRAIL_CAP + 1 }, (_, index) => ({
        entityType: 'AcceptanceRecord',
        entityId: capRecordId,
        action: 'SUA',
        projectId,
        userId: null,
        at: new Date(Date.UTC(2026, 0, 1) + index * 1000),
        after: { ghiChu: `moc ${index}` },
      })),
    });

    const folder = await t.prisma.projectFolder.create({ data: { projectId, name: 'Thư mục dấu vết giả lập' } });
    plainDocId = (await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Biên bản thường giả lập SX-13', createdById: chief.id } })).id;
    secretDocId = (await t.prisma.projectDocument.create({
      data: { projectId, folderId: folder.id, name: 'Hồ sơ hạn chế giả lập SX-13', confidentiality: 'HAN_CHE', createdById: chief.id },
    })).id;
    await t.prisma.auditLog.create({
      data: { entityType: 'ProjectDocument', entityId: plainDocId, action: 'TAI_LEN', projectId, userId: chief.id, at: at(1), after: { ghiChu: 'Tải lên giả lập', giaTri: MONEY } },
    });
    const grant = await t.prisma.documentAccessGrant.create({ data: { documentId: plainDocId, userId: doiTruong.id, level: 'XEM', reason: 'Chỉ định giả lập', grantedById: chief.id } });
    await t.prisma.auditLog.create({
      data: { entityType: 'DocumentAccessGrant', entityId: grant.id, action: 'CHI_DINH_XEM', projectId, userId: chief.id, at: at(2), after: { quyen: 'XEM', lyDo: 'Cho xem giả lập', nguoiDungId: doiTruong.id } },
    });
    const otherDoc = await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Tài liệu khác giả lập SX-13', createdById: chief.id } });
    const otherGrant = await t.prisma.documentAccessGrant.create({ data: { documentId: otherDoc.id, userId: chief.id, level: 'XEM', reason: 'Chỉ định khác giả lập', grantedById: chief.id } });
    await t.prisma.auditLog.create({
      data: { entityType: 'DocumentAccessGrant', entityId: otherGrant.id, action: 'CHI_DINH_XEM', projectId, userId: chief.id, at: at(3), after: { ghiChu: 'khong-lo-chi-dinh-khac' } },
    });

    const companyFolder = await t.prisma.projectFolder.create({ data: { scope: 'CONG_TY', name: 'Thư mục công ty dấu vết giả lập' } });
    companyDocId = (await t.prisma.projectDocument.create({
      data: { scope: 'CONG_TY', folderId: companyFolder.id, name: 'Quyết định công ty giả lập SX-13', createdById: chief.id },
    })).id;
    const companyRequest = await t.prisma.approvalRequest.create({
      data: {
        docType: 'TAI_LIEU', docId: companyDocId, round: 1, projectId: null, values: {}, policyVersion: 0, tierSeq: 1, levels: [],
        levelStartedAt: at(2), submittedById: chief.id, submittedDate: new Date('2026-10-05T00:00:00.000Z'),
      },
    });
    await t.prisma.auditLog.create({
      data: { entityType: 'ApprovalRequest', entityId: companyRequest.id, action: 'DUYET', projectId: null, userId: chief.id, at: at(2), after: { yKien: 'Duyệt hồ sơ công ty giả lập', giaTri: MONEY } },
    });
    const foreignCompany = await t.prisma.approvalRequest.create({
      data: {
        docType: 'TAI_LIEU', docId: companyDocId, round: 2, projectId: otherProjectId, values: {}, policyVersion: 0, tierSeq: 1, levels: [],
        levelStartedAt: at(3), submittedById: chief.id, submittedDate: new Date('2026-10-05T00:00:00.000Z'),
      },
    });
    await t.prisma.auditLog.create({
      data: { entityType: 'ApprovalRequest', entityId: foreignCompany.id, action: 'DUYET', projectId: otherProjectId, userId: chief.id, at: at(3), after: { yKien: 'khong-lo-cong-ty-khac' } },
    });
  });

  afterAll(async () => {
    await t?.close();
  });

  it('hiện sửa, duyệt, ký theo thời điểm thực và không lộ tiền, mã băm, mã người', async () => {
    const res = await api(t.app, chief).get(`/dau-vet-ho-so/nghiem-thu/${recordId}`).expect(200);
    const body = res.body as {
      loai: string;
      tieuDe: string;
      chiXem: boolean;
      conNua: boolean;
      dong: { luc: string; nguoi: string; nhom: string; hanhDong: string; moTa: string | null }[];
    };
    expect(body.loai).toBe('nghiem-thu');
    expect(body.tieuDe).toBe(`Biên bản nghiệm thu ${recordNumber}`);
    expect(body.chiXem).toBe(true);
    expect(body.conNua).toBe(false);
    const times = body.dong.map((row) => row.luc);
    expect(times).toEqual([...times].sort((a, b) => a.localeCompare(b)));
    const byAction = Object.fromEntries(body.dong.map((row) => [row.hanhDong, row]));
    expect(byAction.TAO).toMatchObject({ nhom: 'SUA', nguoi: 'Hệ thống' });
    expect(byAction.SUA).toMatchObject({ nhom: 'SUA', nguoi: 'Người lập giả lập' });
    expect(byAction.SUA.moTa).toContain('Sửa giả lập');
    expect(byAction.DUYET).toMatchObject({ nhom: 'DUYET', nguoi: 'Người duyệt giả lập' });
    expect(byAction.DUYET.moTa).toContain('Đồng ý giả lập');
    expect(byAction.DUYET.moTa).toContain('Đã duyệt');
    expect(byAction.KIEM_CHU_KY).toMatchObject({ nhom: 'KY', nguoi: 'Không rõ người' });
    expect(byAction.KIEM_CHU_KY.moTa).toContain('Đã kiểm giả lập');
    const packed = JSON.stringify(body);
    for (const hidden of [MONEY, HASH, SECRET, '111222333444', 'khong-lo-phien-khac', 'khong-lo-du-an-khac', 'ma-bam-du-an-khac', author.id, approver.id, UNKNOWN_USER]) {
      expect(packed).not.toContain(hidden);
    }
    expect(packed).not.toContain('"before"');
    expect(packed).not.toContain('"after"');
    expect(packed).not.toContain('"userId"');
  });

  it('người dự án khác, mã sai và đường ghi đều không mở; tài khoản ngoài bị từ chối', async () => {
    expect((await api(t.app, outsider).get(`/dau-vet-ho-so/nghiem-thu/${recordId}`).expect(404)).body.message).toBe('Không tìm thấy hồ sơ.');
    expect((await api(t.app, chief).get(`/dau-vet-ho-so/khong-co/${recordId}`).expect(404)).body.message).toBe('Không tìm thấy hồ sơ.');
    expect((await api(t.app, chief).get('/dau-vet-ho-so/nghiem-thu/khong-phai-uuid').expect(404)).body.message).toBe('Không tìm thấy hồ sơ.');
    expect((await api(t.app, externalUser).get(`/dau-vet-ho-so/nghiem-thu/${recordId}`).expect(403)).body.message).toBe('Tài khoản ngoài không được dùng chức năng này.');
    expect((await api(t.app, externalUser).get('/dau-vet-ho-so/khong-co/khong-phai-uuid').expect(403)).body.message).toBe('Tài khoản ngoài không được dùng chức năng này.');
    await api(t.app, chief).post(`/dau-vet-ho-so/nghiem-thu/${recordId}`, { at: '2020-01-01' }).expect(404);
  });

  it('cắt 500 dòng đầu theo thời điểm ghi, không kéo dòng sau lên trước', async () => {
    const res = await api(t.app, chief).get(`/dau-vet-ho-so/nghiem-thu/${capRecordId}`).expect(200);
    const body = res.body as { conNua: boolean; dong: { moTa: string | null }[] };
    expect(body.conNua).toBe(true);
    expect(body.dong).toHaveLength(TRAIL_CAP);
    expect(body.dong[0].moTa).toContain('moc 0');
    expect(body.dong[TRAIL_CAP - 1].moTa).toContain(`moc ${TRAIL_CAP - 1}`);
    expect(JSON.stringify(body)).not.toContain(`moc ${TRAIL_CAP}`);
  });

  it('tài liệu thường kèm chỉ định; hạn chế theo đúng quyền xem; hồ sơ công ty không kéo duyệt của dự án khác', async () => {
    const plain = await api(t.app, doiTruong).get(`/dau-vet-ho-so/tai-lieu/${plainDocId}`).expect(200);
    const plainBody = plain.body as { tieuDe: string; chiXem: boolean; dong: { hanhDong: string; nhom: string; moTa: string | null }[] };
    expect(plainBody.tieuDe).toBe('Biên bản thường giả lập SX-13');
    expect(plainBody.chiXem).toBe(true);
    const plainActions = Object.fromEntries(plainBody.dong.map((row) => [row.hanhDong, row]));
    expect(plainActions.TAI_LEN.nhom).toBe('SUA');
    expect(plainActions.CHI_DINH_XEM.nhom).toBe('KHAC');
    expect(plainActions.CHI_DINH_XEM.moTa).toContain('Cho xem giả lập');
    const plainPacked = JSON.stringify(plainBody);
    expect(plainPacked).not.toContain(MONEY);
    expect(plainPacked).not.toContain('khong-lo-chi-dinh-khac');
    expect(plainPacked).not.toContain(doiTruong.id);
    expect(await t.prisma.accessLog.count({ where: { path: `/api/dau-vet-ho-so/tai-lieu/${plainDocId}`, category: 'HO_SO_MAT' } })).toBe(0);

    expect((await api(t.app, doiTruong).get(`/dau-vet-ho-so/tai-lieu/${secretDocId}`).expect(404)).body.message).toBe('Không tìm thấy hồ sơ.');
    const secret = await api(t.app, phapChe).get(`/dau-vet-ho-so/tai-lieu/${secretDocId}`).expect(200);
    expect(secret.body.tieuDe).toBe('Hồ sơ hạn chế giả lập SX-13');
    expect(await t.prisma.accessLog.count({ where: { userId: phapChe.id, path: `/api/dau-vet-ho-so/tai-lieu/${secretDocId}`, category: 'HO_SO_MAT' } })).toBe(1);

    const company = await api(t.app, doiTruong).get(`/dau-vet-ho-so/tai-lieu/${companyDocId}`).expect(200);
    const packed = JSON.stringify(company.body);
    expect(packed).toContain('Duyệt hồ sơ công ty giả lập');
    expect(packed).not.toContain('khong-lo-cong-ty-khac');
    expect(packed).not.toContain(MONEY);
  });
});
