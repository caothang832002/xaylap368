// KT-VT-6 (yêu cầu bổ sung kiểm thử cho GPT): quy trình đề xuất vật tư đủ các bước TẠO, SỬA, GỬI DUYỆT, TỪ CHỐI, DUYỆT,
// THU HỒI (người lập hủy đề xuất đang chờ), và XUẤT BÁO CÁO (tồn kho ra Excel), mỗi bước thử cả người ĐƯỢC và KHÔNG được làm.
// Người làm (dữ liệu giả lập, dự án GLC-NA-01): chỉ huy trưởng lập; giám đốc dự án duyệt / từ chối; thủ kho xuất báo cáo;
// kỹ thuật hiện trường và chỉ huy trưởng dự án khác là người không được làm. Kết quả mong đợi của từng bước "được / bị chặn"
// tính từ bảng quyền máy chủ tự công bố (GET /api/toi), không viết cứng.
// Các bước bấm nút làm trên giao diện ở khung đang chạy (máy tính hoặc điện thoại); đối chiếu trạng thái trên màn hình với
// máy chủ. Chứng từ tự tạo được ghi lại để bước dọn (global-teardown.ts) hủy phần còn dở.
import { test, expect } from './lib/ghi-nhan';
import { GHI_CHU_E2E, ghiDaTao } from './lib/don-dep';
import { BASE_URL, dangNhapApi, goiApi, nguCanhDaDangNhap, type Toi } from './lib/phien';
import { coTaiDuAn } from './lib/quyen';
import { choTrang, theoDoi } from './lib/trang';
import type { Browser, Page } from '@playwright/test';

const DU_AN = 'GLC-NA-01';
const LAP = 'cht.na01.gialap';
const DUYET = 'gdda.cum1.gialap';
const THU_KHO = 'thukho.na01.gialap';
const KHONG_DUYET = 'kt.na01.gialap';
const DU_AN_KHAC = 'cht.ht01.gialap';

interface DeXuat {
  id: string;
  so: string;
  trangThai: string;
  dong: { soLuong: string }[];
}

const ngay = (d = 0) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);

async function moChiTiet(browser: Browser, user: string, use: Record<string, unknown>, projectId: string, id: string): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await nguCanhDaDangNhap(browser, user, use, projectId);
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/#/du-an/${projectId}/kho/de-xuat/${id}`);
  await choTrang(page);
  return { page, close: () => context.close() };
}

/** Nhãn trạng thái đang hiện ở thẻ chi tiết đề xuất. */
async function nhanTrangThai(page: Page, so: string): Promise<string> {
  const card = page.locator('main section, main article, main div').filter({ hasText: so }).filter({ has: page.getByRole('link', { name: 'Đóng' }) }).last();
  return (await card.innerText().catch(() => '')).replace(/\s+/g, ' ');
}

test.describe('Quy trình đề xuất vật tư: tạo, sửa, gửi, từ chối, duyệt, thu hồi, xuất báo cáo', () => {
  test.describe.configure({ mode: 'serial' });

  test('đủ bước, đúng người được làm và người bị chặn', async ({ browser, batDau }, testInfo) => {
    test.setTimeout(8 * 60_000);
    const use = testInfo.project.use as Record<string, unknown>;
    const g = batDau('QUY_TRINH', `${LAP} → ${DUYET}`, 'quy-trinh-de-xuat-vat-tu');
    const s = {} as Record<string, { token: string; toi: Toi }>;
    for (const u of [LAP, DUYET, THU_KHO, KHONG_DUYET, DU_AN_KHAC]) s[u] = await dangNhapApi(u);
    const duAn = ((await goiApi(s[LAP].token, '/du-an')).body as { id: string; code: string }[]).find((p) => p.code === DU_AN);
    expect(duAn, `${LAP} phải thấy dự án ${DU_AN}`).toBeTruthy();
    const pid = duAn!.id;
    const duoc = (u: string, quyen: string) => coTaiDuAn(s[u].toi, quyen, pid);
    g.ghi('Người lập có quyền lập đề xuất ở dự án', duoc(LAP, 'VAT_TU_DE_XUAT'));
    g.ghi('Người duyệt có quyền duyệt đề xuất ở dự án', duoc(DUYET, 'VAT_TU_DE_XUAT_DUYET'));
    g.ghi('Người lập không có quyền duyệt (không tự duyệt)', !duoc(LAP, 'VAT_TU_DE_XUAT_DUYET'));

    const vatTu = ((await goiApi(s[LAP].token, '/vat-tu')).body as { id: string; ma: string }[])[0];
    expect(vatTu, 'Bộ dữ liệu giả lập phải có vật tư').toBeTruthy();
    const than = (soLuong: string) => ({ ngay: ngay(), ghiChu: `${GHI_CHU_E2E} · ${testInfo.project.name}`, giaiTrinh: 'Dữ liệu thử của bộ kiểm thử tự động.', dong: [{ vatTuId: vatTu.id, soLuong, ngayCan: ngay(7) }] });
    const doc = async (id: string, u = LAP) => (await goiApi(s[u].token, `/de-xuat-vat-tu/${id}`)).body as DeXuat;

    // 1. TẠO — người không có quyền lập bị chặn; người lập tạo được (trạng thái Nháp).
    const tuChoiTao = await goiApi(s[KHONG_DUYET].token, `/du-an/${pid}/de-xuat-vat-tu`, { method: 'POST', body: than('1') });
    g.ghi(`Tạo: ${KHONG_DUYET} ${duoc(KHONG_DUYET, 'VAT_TU_DE_XUAT') ? 'được lập' : 'bị chặn (403)'}`, duoc(KHONG_DUYET, 'VAT_TU_DE_XUAT') ? tuChoiTao.status === 201 || tuChoiTao.status === 200 : tuChoiTao.status === 403, `→ ${tuChoiTao.status}`);
    if (tuChoiTao.status < 300) ghiDaTao({ loai: 'DE_XUAT_VAT_TU', id: (tuChoiTao.body as DeXuat).id, nguoiLap: KHONG_DUYET });
    const tao = await goiApi(s[LAP].token, `/du-an/${pid}/de-xuat-vat-tu`, { method: 'POST', body: than('1') });
    g.ghi('Tạo: người lập tạo được đề xuất', tao.status === 201 || tao.status === 200, `→ ${tao.status} ${JSON.stringify(tao.body).slice(0, 160)}`);
    const dx = tao.body as DeXuat;
    if (!dx?.id) return;
    ghiDaTao({ loai: 'DE_XUAT_VAT_TU', id: dx.id, nguoiLap: LAP });
    g.bang('Tạo: trạng thái Nháp', dx.trangThai, 'NHAP');
    g.quanSat('deXuat', dx.so);

    // 2. SỬA — người khác (kể cả người duyệt) không sửa được; người lập sửa được.
    const suaSai = await goiApi(s[DUYET].token, `/de-xuat-vat-tu/${dx.id}`, { method: 'PUT', body: than('5') });
    g.ghi('Sửa: người duyệt không sửa được đề xuất của người khác (403)', suaSai.status === 403, `→ ${suaSai.status}`);
    const sua = await goiApi(s[LAP].token, `/de-xuat-vat-tu/${dx.id}`, { method: 'PUT', body: than('2') });
    g.ghi('Sửa: người lập sửa được', sua.status === 200, `→ ${sua.status}`);

    // 3. GỬI DUYỆT trên giao diện — màn hình người lập: có nút Gửi duyệt, không có nút Duyệt; số lượng khớp máy chủ.
    {
      const { page, close } = await moChiTiet(browser, LAP, use, pid, dx.id);
      const td = theoDoi(page);
      const truoc = await nhanTrangThai(page, dx.so);
      g.ghi('Màn hình người lập: hiện số đề xuất và trạng thái Nháp', truoc.includes(dx.so) && truoc.includes('Nháp'), truoc.slice(0, 160));
      const sl = (await doc(dx.id)).dong[0]?.soLuong;
      g.ghi('Màn hình người lập: số lượng khớp máy chủ sau khi sửa', Boolean(sl) && truoc.includes(String(Number(sl))), `máy chủ ${sl}`);
      g.bang('Màn hình người lập: không có nút Duyệt (không tự duyệt)', await page.getByRole('button', { name: 'Duyệt', exact: true }).count(), 0);
      await page.getByRole('button', { name: 'Gửi duyệt' }).first().click();
      await expect.poll(async () => (await doc(dx.id)).trangThai, { timeout: 15_000 }).toBe('CHO_DUYET');
      await choTrang(page, 5_000);
      g.ghi('Gửi duyệt: màn hình đổi sang Chờ duyệt', (await nhanTrangThai(page, dx.so)).includes('Chờ duyệt'));
      g.ghi('Gửi duyệt: không lỗi trang/máy chủ', td.loiTrang.length + td.loiMayChu.length === 0, [...td.loiTrang, ...td.loiMayChu].join(' | ') || undefined);
      await g.chup(page, 'gui-duyet');
      await close();
    }
    const tuDuyet = await goiApi(s[LAP].token, `/de-xuat-vat-tu/${dx.id}/duyet`, { method: 'POST', body: {} });
    g.ghi('Duyệt: người lập không tự duyệt được (403)', tuDuyet.status === 403, `→ ${tuDuyet.status}`);
    const khongQuyen = await goiApi(s[KHONG_DUYET].token, `/de-xuat-vat-tu/${dx.id}/tu-choi`, { method: 'POST', body: { lyDo: 'thử' } });
    g.ghi(`Từ chối: ${KHONG_DUYET} không có quyền duyệt bị chặn`, khongQuyen.status === 403 || khongQuyen.status === 404, `→ ${khongQuyen.status}`);
    const khac = await goiApi(s[DU_AN_KHAC].token, `/de-xuat-vat-tu/${dx.id}`);
    g.ghi('Người ở dự án khác không đọc được đề xuất', khac.status === 403 || khac.status === 404, `→ ${khac.status}`);

    // 4. TỪ CHỐI trên giao diện người duyệt (hộp hỏi lý do).
    {
      const { page, close } = await moChiTiet(browser, DUYET, use, pid, dx.id);
      page.once('dialog', (d) => void d.accept('Thiếu căn cứ khối lượng (thử tự động).'));
      await page.getByRole('button', { name: 'Từ chối', exact: true }).first().click();
      await expect.poll(async () => (await doc(dx.id)).trangThai, { timeout: 15_000 }).toBe('TU_CHOI');
      await choTrang(page, 5_000);
      g.ghi('Từ chối: màn hình người duyệt đổi sang Từ chối', (await nhanTrangThai(page, dx.so)).includes('Từ chối'));
      await close();
    }

    // 5. Sửa lại và GỬI lại.
    g.bang('Sửa lại sau khi bị từ chối', (await goiApi(s[LAP].token, `/de-xuat-vat-tu/${dx.id}`, { method: 'PUT', body: than('1') })).status, 200);
    const guiLai = await goiApi(s[LAP].token, `/de-xuat-vat-tu/${dx.id}/gui`, { method: 'POST' });
    g.ghi('Gửi lại', guiLai.status === 200 || guiLai.status === 201, `→ ${guiLai.status}`);

    // 6. DUYỆT trên giao diện người duyệt (hộp xác nhận).
    {
      const { page, close } = await moChiTiet(browser, DUYET, use, pid, dx.id);
      page.on('dialog', (d) => void d.accept());
      await page.getByRole('button', { name: 'Duyệt', exact: true }).first().click();
      await expect.poll(async () => (await doc(dx.id)).trangThai, { timeout: 15_000 }).toBe('DA_DUYET');
      await choTrang(page, 5_000);
      g.ghi('Duyệt: màn hình đổi sang Đã duyệt', (await nhanTrangThai(page, dx.so)).includes('Đã duyệt'));
      await g.chup(page, 'da-duyet');
      await close();
    }
    g.bang('Đề xuất đã duyệt thì người lập không hủy được nữa (409)', (await goiApi(s[LAP].token, `/de-xuat-vat-tu/${dx.id}/huy`, { method: 'POST', body: { lyDo: 'thử' } })).status, 409);

    // 7. THU HỒI: đề xuất thứ hai, gửi rồi người lập hủy trên giao diện. Người duyệt không hủy thay được.
    const dx2 = (await goiApi(s[LAP].token, `/du-an/${pid}/de-xuat-vat-tu`, { method: 'POST', body: than('1') })).body as DeXuat;
    ghiDaTao({ loai: 'DE_XUAT_VAT_TU', id: dx2.id, nguoiLap: LAP });
    await goiApi(s[LAP].token, `/de-xuat-vat-tu/${dx2.id}/gui`, { method: 'POST' });
    g.bang('Thu hồi: người duyệt không hủy thay người lập (403)', (await goiApi(s[DUYET].token, `/de-xuat-vat-tu/${dx2.id}/huy`, { method: 'POST', body: { lyDo: 'thử' } })).status, 403);
    {
      const { page, close } = await moChiTiet(browser, LAP, use, pid, dx2.id);
      page.once('dialog', (d) => void d.accept('Rút lại để sửa (thử tự động).'));
      await page.getByRole('button', { name: 'Hủy đề xuất' }).first().click();
      await expect.poll(async () => (await doc(dx2.id)).trangThai, { timeout: 15_000 }).toBe('HUY');
      await choTrang(page, 5_000);
      g.ghi('Thu hồi: màn hình đổi sang Đã hủy', (await nhanTrangThai(page, dx2.so)).includes('Đã hủy'));
      await close();
    }

    // 8. XUẤT BÁO CÁO: thủ kho bấm "Xuất Excel" ở tồn kho; người không có quyền xem kho ở dự án bị chặn ở máy chủ.
    const kho = ((await goiApi(s[THU_KHO].token, `/kho?projectId=${pid}`)).body as { id: string; ma: string }[])[0];
    if (!kho) g.ghi('Dự án có kho công trình để xuất báo cáo', false);
    else {
      for (const u of [THU_KHO, KHONG_DUYET, DU_AN_KHAC]) {
        const res = await fetch(`${BASE_URL}/api/kho/${kho.id}/ton/xuat-excel`, { headers: { Authorization: `Bearer ${s[u].token}` } });
        const duocXem = duoc(u, 'KHO_XEM');
        g.ghi(`Xuất Excel tồn kho: ${u} ${duocXem ? 'được tải' : 'bị chặn'}`, duocXem ? res.status === 200 : res.status === 403 || res.status === 404, `→ ${res.status}`);
      }
      const context = await nguCanhDaDangNhap(browser, THU_KHO, use, pid);
      const page = await context.newPage();
      await page.goto(`${BASE_URL}/#/du-an/${pid}/kho/ton-kho`);
      await choTrang(page);
      const [file] = await Promise.all([page.waitForEvent('download', { timeout: 20_000 }).catch(() => null), page.getByRole('button', { name: 'Xuất Excel' }).first().click()]);
      g.ghi('Xuất Excel trên giao diện: tải được tệp .xlsx', Boolean(file && /\.xlsx$/.test(file.suggestedFilename())), file?.suggestedFilename());
      await context.close();
    }
  });
});
