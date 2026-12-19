// docs/73 SX-4: tem QR vị trí. Quét mở ảnh, bản vẽ, hồ sơ và lỗi đang mở của đúng vị trí; quyền xem như trong phần mềm.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { UserContext } from '../../app/server/src/access/user-context.js';
import { assembleLocationCard } from '../../app/server/src/labels/location-tags.js';
import { api, createProject, createTestApp, createUser, hasDatabase, uniq, type TestApp, type TestUser } from './helpers/app.js';

describe.skipIf(!hasDatabase)('SX-4: tem QR vị trí (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let otherId: string;
  let engineer: TestUser;
  let accountant: TestUser;
  let commander: TestUser;
  let outsider: TestUser;
  let wbsId: string;
  let otherWbsId: string;
  let drawingId: string;
  let otherDrawingId: string;
  let foreignDrawingId: string;
  let openIssueId: string;
  let closedIssueId: string;
  let openPhotoId: string;
  let closedPhotoId: string;
  let cameraPhotoId: string;
  let pdfId: string;
  let photo360Id: string;
  let plainDocId: string;
  let secretDocId: string;
  let cancelledDocId: string;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Công trường tem vị trí giả lập');
    otherId = await createProject(t.prisma, 'Công trường khác tem vị trí giả lập');
    engineer = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId }]);
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    commander = await createUser(t.prisma, [{ role: 'CHI_HUY_TRUONG', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'KY_THUAT_HIEN_TRUONG', projectId: otherId }]);
    wbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('T12'), name: 'Trụ T12 giả lập', kind: 'TRU', chainageFromM: 12350 } })).id;
    otherWbsId = (await t.prisma.wbsNode.create({ data: { projectId, code: uniq('T13'), name: 'Trụ T13 giả lập', kind: 'TRU' } })).id;
    drawingId = (await t.prisma.drawing.create({ data: { projectId, number: uniq('MB'), title: 'Mặt bằng trụ T12 giả lập', wbsNodeId: wbsId, createdById: engineer.id } })).id;
    otherDrawingId = (await t.prisma.drawing.create({ data: { projectId, number: uniq('MB'), title: 'Mặt bằng chỗ khác giả lập', createdById: engineer.id } })).id;
    foreignDrawingId = (await t.prisma.drawing.create({ data: { projectId: otherId, number: uniq('MB'), title: 'Bản vẽ dự án khác', createdById: outsider.id } })).id;
    const revisionId = (await t.prisma.drawingRevision.create({ data: { projectId, drawingId, seq: 1, label: 'A', kind: 'THIET_KE', createdById: engineer.id } })).id;
    const due = new Date('2026-12-20T00:00:00.000Z');
    openIssueId = (await t.prisma.siteIssue.create({
      data: { projectId, seq: 1, number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NHE', title: 'Nứt đang mở giả lập', location: 'Trụ T12', responsibleName: 'Tổ giả lập', dueDate: due, status: 'MO', wbsNodeId: wbsId, createdById: engineer.id },
    })).id;
    closedIssueId = (await t.prisma.siteIssue.create({
      data: { projectId, seq: 2, number: uniq('TT'), kind: 'CHAT_LUONG', severity: 'NHE', title: 'Nứt đã đóng giả lập', location: 'Trụ T12', responsibleName: 'Tổ giả lập', dueDate: due, status: 'DONG', wbsNodeId: wbsId, createdById: engineer.id },
    })).id;
    const photo = async (entityType: string, entityId: string, fileName: string, mimeType = 'image/png') => (await t.prisma.attachment.create({
      data: { projectId, entityType, entityId, fileName, mimeType, size: 8, sha256: randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, ''), storageKey: `gia-lap/${randomUUID()}`, uploadedById: engineer.id },
    })).id;
    openPhotoId = await photo('SiteIssue', openIssueId, 'nut-mo.png');
    closedPhotoId = await photo('SiteIssueFix', closedIssueId, 'nut-dong.png');
    cameraPhotoId = await photo('CameraEvent', randomUUID(), 'mat-nguoi.jpg', 'image/jpeg');
    pdfId = await photo('SiteIssue', openIssueId, 'ghi-chu.pdf', 'application/pdf');
    photo360Id = (await t.prisma.sitePhoto360.create({
      data: { projectId, drawingId, revisionId, xBp: 1000, yBp: 2000, spotKey: 'Mép trụ giả lập', capturedOn: new Date('2026-12-01T00:00:00.000Z'), fileName: 'vong.png', storageKey: `gia-lap/${randomUUID()}`, sha256: 'c'.repeat(64), byteSize: 8, createdById: engineer.id },
    })).id;
    const folder = await t.prisma.projectFolder.create({ data: { projectId, name: 'Hồ sơ vị trí giả lập' } });
    plainDocId = (await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Biên bản thường giả lập', documentNumber: uniq('BB'), createdById: engineer.id } })).id;
    secretDocId = (await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Hồ sơ mật giả lập', documentNumber: uniq('MAT'), confidentiality: 'MAT', createdById: engineer.id } })).id;
    cancelledDocId = (await t.prisma.projectDocument.create({ data: { projectId, folderId: folder.id, name: 'Hồ sơ đã hủy giả lập', status: 'HUY', createdById: engineer.id } })).id;
  });

  afterAll(async () => {
    await t?.close();
  });

  it('kỹ thuật lập tem trụ; kế toán và người ngoài không lập được; lý trình sai thì từ chối', async () => {
    const created = (await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, {
      loai: 'TRU', ten: '  Trụ   kiểm tra ', hangMucId: wbsId, lyTrinhTu: 'Km12+350', lyTrinhDen: 'Km12+400', ghiChu: 'Mép trụ',
    }).expect(201)).body;
    expect(created.loai).toBe('VI_TRI');
    expect(created.ten).toBe('Trụ kiểm tra');
    expect(created.tenLoai).toBe('Trụ');
    expect(created.lyTrinh).toBe('Km12+350 – Km12+400');
    expect(created.lyTrinhTu).toBe('Km12+350');
    expect(created.lyTrinhDen).toBe('Km12+400');
    expect(created.tenHangMuc).toBe('Trụ T12 giả lập');
    expect(created.duongDan).toBe(`nhan-qr/${created.maQr}`);
    expect(created.maQr).not.toContain('Trụ');

    await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'TRU', ten: 'Trụ kiểm tra' }).expect(409);
    const denied = await api(t.app, accountant).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'TRU', ten: 'Tem kế toán' }).expect(403);
    expect(denied.body.message).toBe('Bạn không có quyền lập tem vị trí trên dự án này.');
    await api(t.app, outsider).get(`/du-an/${projectId}/tem-vi-tri`).expect(404);
    await api(t.app, outsider).get(`/nhan-qr/${created.maQr}`).expect(404);

    const missingChain = await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'LY_TRINH', ten: uniq('Lý trình') }).expect(400);
    expect(missingChain.body.message).toBe('Tem lý trình cần có lý trình từ.');
    const backwards = await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'NHIP', ten: uniq('Nhịp'), lyTrinhTu: 'Km2+000', lyTrinhDen: 'Km1+000' }).expect(400);
    expect(backwards.body.message).toBe('Lý trình đến phải sau lý trình từ.');
    const badForm = await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'TRU', ten: uniq('Trụ'), lyTrinhTu: 'cây số một' }).expect(400);
    expect(badForm.body.message).toBe('Lý trình phải có dạng Km1+250.');
    const toOnly = await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'TRU', ten: uniq('Trụ'), lyTrinhDen: 'Km1+250' }).expect(400);
    expect(toOnly.body.message).toBe('Lý trình đến cần có lý trình từ.');
    const foreignWbs = (await t.prisma.wbsNode.create({ data: { projectId: otherId, code: uniq('X'), name: 'Hạng mục khác', kind: 'HANG_MUC' } })).id;
    const wrongWbs = await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'TRU', ten: uniq('Trụ'), hangMucId: foreignWbs }).expect(400);
    expect(wrongWbs.body.message).toBe('Không tìm thấy hạng mục trong dự án.');
    await api(t.app, engineer).get('/tem-vi-tri/khong-phai-ma').expect(404);
  });

  it('quét mở đúng hạng mục và đúng quyền; thu hồi mã; ngừng dùng thì tem biến mất', async () => {
    const created = (await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, {
      loai: 'TRU', ten: uniq('Trụ T12'), hangMucId: wbsId, lyTrinhTu: 'Km12+350',
    }).expect(201)).body;
    const scan = (await api(t.app, engineer).get(`/nhan-qr/${created.maQr}`).expect(200)).body;
    expect(scan.loai).toBe('VI_TRI');
    expect(scan.gan).toBeUndefined();
    expect(scan.banVe.map((row: { id: string }) => row.id)).toEqual([drawingId]);
    expect(scan.loiDangMo.map((row: { id: string }) => row.id)).toEqual([openIssueId]);
    expect(scan.loiDangMo[0].tenTrangThai).toBe('Đang mở');
    expect(scan.anh.map((row: { id: string }) => row.id).sort()).toEqual([closedPhotoId, openPhotoId].sort());
    expect(scan.anh.find((row: { id: string }) => row.id === openPhotoId).duongAnh).toBe(`/anh-hien-truong/${openPhotoId}/anh`);
    expect(scan.hoSo).toEqual([]);
    expect(scan.banVe[0].duongDan).toBe(`du-an/${projectId}/ho-so/ban-ve/${drawingId}`);

    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'BAN_VE', doiTuongId: otherDrawingId }).expect(201);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'BAN_VE', doiTuongId: otherDrawingId }).expect(409);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'BAN_VE', doiTuongId: foreignDrawingId }).expect(400);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'LOI', doiTuongId: closedIssueId }).expect(201);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'ANH_360', doiTuongId: photo360Id }).expect(201);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'HO_SO', doiTuongId: plainDocId }).expect(201);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'HO_SO', doiTuongId: secretDocId }).expect(201);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'HO_SO', doiTuongId: cancelledDocId }).expect(201);
    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'ANH', doiTuongId: pdfId }).expect(400);
    const cameraDenied = await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'ANH', doiTuongId: cameraPhotoId }).expect(403);
    expect(cameraDenied.body.message).toBe('Bạn không có quyền xem ảnh này.');
    await api(t.app, commander).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'ANH', doiTuongId: cameraPhotoId }).expect(201);
    await api(t.app, accountant).post(`/tem-vi-tri/${created.id}/gan`, { loai: 'HO_SO', doiTuongId: secretDocId }).expect(403);

    const detail = (await api(t.app, engineer).get(`/tem-vi-tri/${created.id}`).expect(200)).body;
    expect(detail.banVe.map((row: { id: string }) => row.id)).toEqual(expect.arrayContaining([drawingId, otherDrawingId]));
    expect(detail.loiDangMo.map((row: { id: string }) => row.id)).toEqual([openIssueId]);
    expect(detail.hoSo.map((row: { id: string }) => row.id).sort()).toEqual([plainDocId, secretDocId].sort());
    expect(detail.anh.map((row: { id: string }) => row.id)).not.toContain(cameraPhotoId);
    expect(detail.anh.find((row: { id: string }) => row.id === photo360Id).nguon).toBe('ANH_360');
    const closedPin = detail.gan.find((row: { doiTuongId: string }) => row.doiTuongId === closedIssueId);
    expect(closedPin.hienKhiQuet).toBe(false);
    const cancelledPin = detail.gan.find((row: { doiTuongId: string }) => row.doiTuongId === cancelledDocId);
    expect(cancelledPin.hienKhiQuet).toBe(false);
    expect(detail.gan.find((row: { doiTuongId: string }) => row.doiTuongId === cameraPhotoId)).toBeUndefined();

    const commanderScan = (await api(t.app, commander).get(`/nhan-qr/${created.maQr}`).expect(200)).body;
    expect(commanderScan.anh.map((row: { id: string }) => row.id)).toContain(cameraPhotoId);
    expect(commanderScan.hoSo.map((row: { id: string }) => row.id)).toEqual([plainDocId]);
    const commanderDetail = (await api(t.app, commander).get(`/tem-vi-tri/${created.id}`).expect(200)).body;
    expect(commanderDetail.gan.find((row: { doiTuongId: string }) => row.doiTuongId === secretDocId)).toBeUndefined();
    expect(commanderDetail.gan.find((row: { doiTuongId: string }) => row.doiTuongId === cameraPhotoId).hienKhiQuet).toBe(true);

    const accountantScan = (await api(t.app, accountant).get(`/nhan-qr/${created.maQr}`).expect(200)).body;
    expect(accountantScan.hoSo.map((row: { id: string }) => row.id)).toEqual([plainDocId]);
    expect(accountantScan.anh.map((row: { id: string }) => row.id)).not.toContain(cameraPhotoId);
    expect(accountantScan.loiDangMo.map((row: { id: string }) => row.id)).toEqual([openIssueId]);
    const accountantDetail = (await api(t.app, accountant).get(`/tem-vi-tri/${created.id}`).expect(200)).body;
    expect(accountantDetail.gan.find((row: { doiTuongId: string }) => row.doiTuongId === secretDocId)).toBeUndefined();

    await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/go`, { loai: 'BAN_VE', doiTuongId: otherDrawingId }).expect(201);
    const unlinked = (await api(t.app, engineer).get(`/nhan-qr/${created.maQr}`).expect(200)).body;
    expect(unlinked.banVe.map((row: { id: string }) => row.id)).toEqual([drawingId]);
    const gone = await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/go`, { loai: 'BAN_VE', doiTuongId: otherDrawingId }).expect(404);
    expect(gone.body.message).toBe('Không thấy mục này trên tem.');

    const oldToken = created.maQr as string;
    const reissued = (await api(t.app, engineer).post(`/tem-vi-tri/${created.id}/cap-lai`, {}).expect(201)).body;
    expect(reissued.daThuHoiMaCu).toBe(true);
    expect(reissued.maQr).not.toBe(oldToken);
    expect(reissued.duongDan).toBe(`nhan-qr/${reissued.maQr}`);
    await api(t.app, engineer).get(`/nhan-qr/${oldToken}`).expect(404);
    expect((await api(t.app, engineer).get(`/nhan-qr/${reissued.maQr}`).expect(200)).body.ten).toBe(created.ten);
    const audits = await t.prisma.auditLog.findMany({ where: { entityType: 'LocationTag', entityId: created.id, action: 'DOI_MA_QR' } });
    expect(audits).toHaveLength(1);
    expect(audits[0].after).toEqual({ daThuHoiMaCu: true });
    expect(JSON.stringify(audits)).not.toContain(oldToken);
    expect(JSON.stringify(audits)).not.toContain(reissued.maQr);

    await api(t.app, engineer).put(`/tem-vi-tri/${created.id}`, { dangDung: false }).expect(200);
    await api(t.app, engineer).get(`/nhan-qr/${reissued.maQr}`).expect(404);
    const back = (await api(t.app, engineer).put(`/tem-vi-tri/${created.id}`, { dangDung: true }).expect(200)).body;
    expect(back.dangDung).toBe(true);
    expect((await api(t.app, engineer).get(`/nhan-qr/${reissued.maQr}`).expect(200)).body.loai).toBe('VI_TRI');

    const machineToken = `may-${uniq('qr')}`;
    await t.prisma.machine.create({ data: { code: uniq('MAY'), name: 'Máy giả lập', machineType: 'Cẩu', ownership: 'CUA_368', qrCode: machineToken } });
    expect((await api(t.app, engineer).get(`/nhan-qr/${machineToken}`).expect(200)).body.loai).toBe('MAY');
    await api(t.app, engineer).get(`/nhan-qr/${uniq('khong-co')}`).expect(404);
    expect(otherWbsId).toBeTruthy();
  });

  it('GY-0023b, PL-16: gắn biên bản nghiệm thu; đúng dự án, đúng quyền; bản bị thay ghi rõ; bản hủy không hiện khi quét', async () => {
    const day = new Date('2026-12-18T00:00:00.000Z');
    const contractOf = async (project: string) => {
      const owner = await t.prisma.partner.create({ data: { code: uniq('DT'), name: uniq('Chủ đầu tư giả lập') } });
      const self = await t.prisma.partner.create({ data: { code: uniq('DT'), name: uniq('Nhà thầu giả lập') } });
      return (await t.prisma.contract.create({ data: { projectId: project, direction: 'NHAN_THAU', number: uniq('HD-GY23'), signedDate: day, effectiveDate: day, partyAId: owner.id, partyBId: self.id, value: 1_000_000n } })).id;
    };
    const contractId = await contractOf(projectId);
    const otherContractId = await contractOf(otherId);
    const record = async (project: string, contract: string, number: string, patch: object = {}) => (await t.prisma.acceptanceRecord.create({
      data: { projectId: project, contractId: contract, type: 'CONG_VIEC', number, date: day, location: 'Trụ T12', authorId: engineer.id, status: 'DA_KY', conclusion: 'DAT', signedAt: day, ...patch },
    })).id;
    const signed = await record(projectId, contractId, 'NT-01');
    const waiting = await record(projectId, contractId, 'NT-02', { status: 'CHO_KY', signedAt: null, conclusion: null });
    const cancelled = await record(projectId, contractId, 'NT-03', { status: 'HUY', cancelledAt: day, cancelReason: 'Giả lập' });
    const foreign = await record(otherId, otherContractId, 'NT-01');

    const tag = (await api(t.app, engineer).post(`/du-an/${projectId}/tem-vi-tri`, { loai: 'TRU', ten: uniq('Trụ nghiệm thu'), hangMucId: wbsId }).expect(201)).body;
    expect(tag.nghiemThu).toEqual([]);
    const pin = (user: TestUser, id: string) => api(t.app, user).post(`/tem-vi-tri/${tag.id}/gan`, { loai: 'NGHIEM_THU', doiTuongId: id });
    for (const id of [signed, waiting, cancelled]) await pin(engineer, id).expect(201);
    await pin(engineer, signed).expect(409);
    const wrongProject = await pin(engineer, foreign).expect(400);
    expect(wrongProject.body.message).toBe('Không tìm thấy biên bản nghiệm thu trong dự án.');
    await pin(accountant, signed).expect(403);
    await pin(outsider, signed).expect(404);

    const scan = async (user: TestUser) => (await api(t.app, user).get(`/nhan-qr/${tag.maQr}`).expect(200)).body;
    const first = await scan(accountant);
    expect(first.nghiemThu).toEqual([
      { id: signed, so: 'NT-01', phienBan: 1, ngay: '2026-12-18', viTri: 'Trụ T12', trangThai: 'DA_KY', tenTrangThai: 'Đã ký', tenKetLuan: 'Đạt', daThayThe: false, duongDan: `nghiem-thu/${signed}` },
      { id: waiting, so: 'NT-02', phienBan: 1, ngay: '2026-12-18', viTri: 'Trụ T12', trangThai: 'CHO_KY', tenTrangThai: 'Chờ ký', tenKetLuan: null, daThayThe: false, duongDan: `nghiem-thu/${waiting}` },
    ]);
    // Quyền như khi mở biên bản trong phần mềm: người mở được tem thì mở được biên bản, người ngoài dự án thì không thấy cả hai.
    await api(t.app, accountant).get(`/nghiem-thu/bien-ban/${signed}`).expect(200);
    await api(t.app, outsider).get(`/nhan-qr/${tag.maQr}`).expect(404);
    // Nháp và nghiệm thu nội bộ: trong công ty thấy; tài khoản ngoài không thấy (như khi mở biên bản), kể cả khi sau này mở quét tem cho họ.
    const draftOnly = await record(projectId, contractId, 'NT-04', { status: 'NHAP', signedAt: null });
    const internalOnly = await record(projectId, contractId, 'NB-01', { type: 'NOI_BO' });
    for (const id of [draftOnly, internalOnly]) await pin(engineer, id).expect(201);
    expect((await scan(engineer)).nghiemThu.map((row: { id: string }) => row.id)).toEqual([signed, waiting, draftOnly, internalOnly]);
    const supervisor = await createUser(t.prisma, [{ role: 'TU_VAN_GIAM_SAT', projectId }]);
    await t.prisma.user.update({ where: { id: supervisor.id }, data: { external: true } });
    await api(t.app, supervisor).get(`/nhan-qr/${tag.maQr}`).expect(403);
    const outsideCard = async (role: 'TU_VAN_GIAM_SAT' | 'THAU_PHU') => {
      const ctx: UserContext = { userId: supervisor.id, username: 'ngoai', fullName: 'Tài khoản ngoài giả lập', roles: [{ role, projectId }], grants: [], external: true, partnerId: null, externalScope: { features: {}, ownContracts: [] } };
      return assembleLocationCard(t.prisma, ctx, await t.prisma.locationTag.findUniqueOrThrow({ where: { id: tag.id } }), true);
    };
    const supervisorCard = await outsideCard('TU_VAN_GIAM_SAT');
    expect(supervisorCard.nghiemThu.map((row) => row.id)).toEqual([signed, waiting]);
    const subcontractorCard = await outsideCard('THAU_PHU');
    expect(subcontractorCard.nghiemThu).toEqual([]);
    expect(subcontractorCard.gan?.some((row) => row.loai === 'NGHIEM_THU')).toBe(false);
    for (const id of [draftOnly, internalOnly]) await api(t.app, engineer).post(`/tem-vi-tri/${tag.id}/go`, { loai: 'NGHIEM_THU', doiTuongId: id }).expect(201);

    const draft = await record(projectId, contractId, 'NT-01', { version: 2, previousVersionId: signed, status: 'NHAP', signedAt: null });
    expect((await scan(engineer)).nghiemThu[0].daThayThe).toBe(false);
    await t.prisma.acceptanceRecord.update({ where: { id: draft }, data: { status: 'DA_KY', signedAt: day } });
    expect((await scan(engineer)).nghiemThu[0].daThayThe).toBe(true);

    const detail = (await api(t.app, engineer).get(`/tem-vi-tri/${tag.id}`).expect(200)).body;
    const pins = detail.gan.filter((row: { loai: string }) => row.loai === 'NGHIEM_THU');
    expect(pins.map((row: { ten: string; hienKhiQuet: boolean }) => [row.ten, row.hienKhiQuet])).toEqual([['NT-01', true], ['NT-02', true], ['NT-03', false]]);
    await api(t.app, engineer).post(`/tem-vi-tri/${tag.id}/go`, { loai: 'NGHIEM_THU', doiTuongId: waiting }).expect(201);
    expect((await scan(engineer)).nghiemThu.map((row: { id: string }) => row.id)).toEqual([signed]);
  });
});
