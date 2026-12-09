// PL-66 (CHUA-DOI-CHIEU, Issue #37): đọc XML hóa đơn điện tử đầu vào, xem trước, chỉ lưu khi xác nhận.
// Mẫu dưới đây là hóa đơn giả, không phải hóa đơn thật.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseEInvoiceXml, parseVnd } from '../../app/server/src/einvoice/tt78-parser.js';
import { api, createProject, createTestApp, createUser, hasDatabase, type TestApp, type TestUser } from './helpers/app.js';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<HDon>
  <DLHDon Id="DL-GL">
    <TTChung>
      <PBan>2.0.1</PBan>
      <KHMSHDon>1</KHMSHDon>
      <KHHDon>C26TGL</KHHDon>
      <SHDon>0000001</SHDon>
      <NLap>2026-11-15</NLap>
      <DVTTe>VND</DVTTe>
    </TTChung>
    <NDHDon>
      <NBan><Ten>Công ty Vật tư Giả lập</Ten><MST>0100000001</MST><DChi>Khu công nghiệp giả lập</DChi></NBan>
      <NMua><Ten>Công ty CP Xây lắp 368 (giả lập)</Ten><MST>0100000368</MST></NMua>
      <DSHHDVu>
        <HHDVu><STT>1</STT><THHDVu>Xi măng PCB40 giả lập</THHDVu><DVTinh>tấn</DVTinh><SLuong>10</SLuong><DGia>1500000</DGia><ThTien>15000000</ThTien><TSuat>10%</TSuat></HHDVu>
      </DSHHDVu>
      <TToan>
        <TgTCThue>15000000</TgTCThue>
        <TgTThue>1500000</TgTThue>
        <TgTTTBSo>16500000</TgTTTBSo>
        <TgTTTBChu>Mười sáu triệu năm trăm nghìn đồng chẵn</TgTTTBChu>
      </TToan>
    </NDHDon>
  </DLHDon>
  <DSCKS></DSCKS>
  <MCCQT>M1-26-GL-00000001</MCCQT>
</HDon>`;

describe('PL-66: bộ đọc XML hóa đơn', () => {
  it('tiền làm tròn nửa lên; tệp có DOCTYPE bị từ chối', () => {
    expect(parseVnd('1500000')).toEqual({ dong: 1500000n, lamTron: false });
    expect(parseVnd('10.5')).toEqual({ dong: 11n, lamTron: true });
    expect(parseVnd('10.4')).toEqual({ dong: 10n, lamTron: true });
    const blocked = parseEInvoiceXml('<!DOCTYPE foo [<!ENTITY x "a">]><HDon/>');
    expect(blocked.hopLe).toBe(false);
    expect(blocked.loi[0]).toMatch(/DOCTYPE/);
    expect(blocked.trangThaiPhapLy).toBe('CHUA-DOI-CHIEU');
  });

  it('mẫu giả lập hợp lệ; lệch tổng thì không hợp lệ và vẫn kèm cảnh báo chưa đối chiếu', () => {
    const parsed = parseEInvoiceXml(XML);
    expect(parsed.hopLe).toBe(true);
    expect(parsed.hoaDon).toMatchObject({
      kyHieu: '1C26TGL',
      so: '0000001',
      ngay: '2026-11-15',
      tienHang: '15000000',
      tienThue: '1500000',
      tongTien: '16500000',
      nguoiBan: { ten: 'Công ty Vật tư Giả lập', mst: '0100000001' },
    });
    expect(parsed.canhBao.join(' ')).toMatch(/PL-66/);
    expect(parsed.hoaDon?.dong[0]).toMatchObject({ ten: 'Xi măng PCB40 giả lập', soLuong: '10.0000', thanhTien: '15000000' });
    const bad = parseEInvoiceXml(XML.replace('16500000', '1'));
    expect(bad.hopLe).toBe(false);
    expect(bad.loi.join(' ')).toMatch(/Tổng thanh toán/);
    const attributed = XML
      .replace('<Ten>Công ty Vật tư Giả lập</Ten>', '<Ten Id="nb">Công ty Vật tư Giả lập</Ten>')
      .replace('<SHDon>0000001</SHDon>', '<SHDon Id="so">0000002</SHDon>')
      .replace('<MCCQT>M1-26-GL-00000001</MCCQT>', '<MCCQT Id="m">M1-26-GL-00000001</MCCQT>');
    const withAttrs = parseEInvoiceXml(attributed);
    expect(withAttrs.hopLe).toBe(true);
    expect(withAttrs.hoaDon).toMatchObject({ so: '0000002', nguoiBan: { ten: 'Công ty Vật tư Giả lập' }, maCoQuanThue: 'M1-26-GL-00000001' });
  });
});

describe.skipIf(!hasDatabase)('PL-66: xem trước rồi mới lưu (PostgreSQL)', () => {
  let t: TestApp;
  let projectId: string;
  let accountant: TestUser;
  let outsider: TestUser;

  beforeAll(async () => {
    t = await createTestApp();
    projectId = await createProject(t.prisma, 'Dự án hóa đơn điện tử giả lập');
    accountant = await createUser(t.prisma, [{ role: 'KE_TOAN', projectId }]);
    outsider = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }]);
  });

  afterAll(async () => {
    await t?.close();
  });

  it('xem trước không ghi; lưu khi xác nhận; lưu lại cùng số thì từ chối; người không có quyền không lưu', async () => {
    const so = String(1000000 + Math.floor(Math.random() * 8000000));
    const xml = XML.replace('<SHDon>0000001</SHDon>', `<SHDon>${so}</SHDon>`);
    const preview = (await api(t.app, accountant).post('/hoa-don-dien-tu/xem-truoc', { noiDungXml: xml }).expect(201)).body;
    expect(preview.hopLe).toBe(true);
    expect(await t.prisma.inboundEInvoice.count({ where: { sellerTaxCode: '0100000001', number: so } })).toBe(0);
    await api(t.app, accountant).post(`/du-an/${projectId}/hoa-don-dien-tu`, { noiDungXml: xml, xacNhan: false }).expect(400);
    const saved = (await api(t.app, accountant).post(`/du-an/${projectId}/hoa-don-dien-tu`, { noiDungXml: xml, xacNhan: true }).expect(201)).body;
    expect(saved).toMatchObject({ so, tongTien: '16500000', trangThaiPhapLy: 'CHUA-DOI-CHIEU', mstNguoiBan: '0100000001' });
    await api(t.app, accountant).post(`/du-an/${projectId}/hoa-don-dien-tu`, { noiDungXml: xml, xacNhan: true }).expect(409);
    await api(t.app, outsider).post(`/du-an/${projectId}/hoa-don-dien-tu`, { noiDungXml: XML, xacNhan: true }).expect(403);
    const granted = await createUser(t.prisma, [{ role: 'DOI_TRUONG', projectId }], [{ projectId, permission: 'CONG_NO_NCC_XEM' }]);
    expect((await api(t.app, granted).post('/hoa-don-dien-tu/xem-truoc', { noiDungXml: XML }).expect(201)).body.hopLe).toBe(true);
    const list = (await api(t.app, accountant).get(`/du-an/${projectId}/hoa-don-dien-tu`).expect(200)).body as { id: string }[];
    expect(list.map((row) => row.id)).toEqual([saved.id]);
  });
});
