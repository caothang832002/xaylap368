// Quy trình nghiệp vụ nhiều vai trò trên giao diện (docs/60 mục 15.15), dữ liệu giả lập của môi trường kiểm thử.
// Mỗi quy trình đi qua nhiều tài khoản thật như ngoài công trường: người lập làm trên điện thoại, người duyệt trên máy tính,
// rồi đối chiếu kết quả ở phía người lập và tài khoản không có quyền.
import type { Page, Response } from '@playwright/test';
import { test } from './lib/ghi-nhan';
import { BASE_URL, dangNhapApi, goiApi, nguCanhDaDangNhap } from './lib/phien';
import { choTrang, theoDoi } from './lib/trang';

const DIEN_THOAI = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const MAY_TINH = { viewport: { width: 1440, height: 900 } };

async function duAnTheoMa(tenDangNhap: string, ma: string): Promise<string> {
  const { token } = await dangNhapApi(tenDangNhap);
  const list = (await goiApi(token, '/du-an')).body as { id: string; code: string }[];
  const found = list.find((p) => p.code === ma);
  if (!found) throw new Error(`${tenDangNhap} không thấy dự án ${ma}.`);
  return found.id;
}

function isoNgay(offset: number): string {
  const d = new Date(Date.now() + 7 * 3600_000 - offset * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** Chờ phản hồi API theo phương thức và đuôi đường dẫn. */
function choApi(page: Page, method: string, tail: RegExp): Promise<Response> {
  return page.waitForResponse((r) => r.request().method() === method && tail.test(new URL(r.url()).pathname), { timeout: 20_000 });
}

test.describe('Quy trình nghiệp vụ', () => {
  test.describe.configure({ mode: 'serial' });

  test('nhật ký thi công: kỹ thuật hiện trường lập trên điện thoại → chỉ huy trưởng xác nhận; chủ đầu tư, thầu phụ, dự án khác bị giới hạn đúng', async ({ browser, batDau }, testInfo) => {
    test.skip(testInfo.project.name !== 'may-tinh', 'Quy trình tự dùng cả hai khung (điện thoại cho người lập, máy tính cho người duyệt); chạy một lần.');
    test.setTimeout(5 * 60_000);
    const MA = 'GLC-NA-01';
    const kt = 'kt.na01.gialap';
    const cht = 'cht.na01.gialap';
    const duAnId = await duAnTheoMa(kt, MA);
    const marker = `E2E-${Date.now()}`;

    // 1. Kỹ thuật hiện trường lập nhật ký trên điện thoại, gửi xác nhận.
    const g1 = batDau('KY_THUAT_HIEN_TRUONG', kt, 'quy-trinh');
    // Mỗi người, mỗi ngày, mỗi ca chỉ một nhật ký: tìm sẵn một ngày và ca còn trống của người lập (chạy lại trên cùng
    // cơ sở dữ liệu vẫn được).
    const { token: ktTok } = await dangNhapApi(kt);
    const mine = (await goiApi(ktTok, `/du-an/${duAnId}/nhat-ky?cuaToi=1&tuNgay=${isoNgay(40)}&denNgay=${isoNgay(0)}`)).body as { date: string; shiftCode?: string | null }[];
    const used = new Set((Array.isArray(mine) ? mine : []).map((d) => `${d.date.slice(0, 10)}|${d.shiftCode}`));
    const slots: { ngay: string; ca: string }[] = [];
    for (let i = 0; i <= 40 && slots.length < 4; i++) for (const ca of ['CA_3', 'CA_2', 'CA_1']) if (!used.has(`${isoNgay(i)}|${ca}`) && slots.length < 4) slots.push({ ngay: isoNgay(i), ca });
    let c1 = await nguCanhDaDangNhap(browser, kt, DIEN_THOAI);
    let p1 = await c1.newPage();
    let t1 = theoDoi(p1);
    let nhatKyId: string | null = null;
    let lyDo = '';
    // Mỗi lần thử mở ngữ cảnh mới để nháp lưu trong máy của lần trước không lẫn vào.
    for (let i = 0; i < slots.length && !nhatKyId; i++) {
      if (i > 0) {
        await c1.close();
        c1 = await nguCanhDaDangNhap(browser, kt, DIEN_THOAI);
        p1 = await c1.newPage();
        t1 = theoDoi(p1);
      }
      await p1.goto(`${BASE_URL}/#/du-an/${duAnId}/nhat-ky/lap`);
      await choTrang(p1);
      await p1.getByRole('textbox', { name: 'Ngày', exact: true }).fill(slots[i].ngay);
      await p1.getByLabel('Ca', { exact: true }).selectOption(slots[i].ca);
      await p1.getByLabel('Sáng', { exact: true }).fill('Nắng nhẹ');
      await p1.getByRole('button', { name: 'Thêm công việc' }).click();
      // Mẫu nhật ký của dự án bắt buộc vị trí từng dòng công việc (PL-01): chọn hạng mục đầu tiên.
      await p1.getByLabel('Hạng mục', { exact: true }).selectOption({ index: 1 });
      await p1.getByLabel('Mô tả công việc', { exact: true }).fill(`Đổ bê tông bản mặt cầu nhịp 2 (${marker})`);
      await p1.getByLabel('Khối lượng', { exact: true }).fill('12');
      await p1.getByLabel('Đơn vị', { exact: true }).first().fill('m3');
      await p1.getByRole('button', { name: '2. Người và máy' }).click();
      // Bước 2 có thể tự điền nhân lực, thiết bị từ chấm công; thêm một dòng nữa và điền vào dòng cuối.
      await p1.waitForTimeout(1500);
      await p1.getByRole('button', { name: 'Thêm nhân lực' }).click();
      const nl = p1.getByRole('region', { name: 'Nhân lực' }).getByRole('group').last();
      await nl.getByLabel('Loại nhân lực').fill('Công nhân bê tông');
      await nl.getByLabel('Số lượng').fill('8');
      await nl.getByLabel('Đơn vị', { exact: true }).fill('người');
      await p1.getByRole('button', { name: 'Thêm thiết bị' }).click();
      const tb = p1.getByRole('region', { name: 'Thiết bị' }).getByRole('group').last();
      await tb.getByLabel('Loại thiết bị').fill('Xe bơm bê tông');
      await tb.getByLabel('Số lượng').fill('1');
      await tb.getByLabel('Đơn vị', { exact: true }).fill('xe');
      await p1.getByRole('button', { name: '3. Ảnh và kiến nghị' }).click();
      await p1.getByLabel('Ghi chú chung', { exact: true }).fill(`Nhật ký kiểm thử tự động ${marker}.`);
      const created = choApi(p1, 'POST', /\/nhat-ky$/);
      await p1.getByRole('button', { name: 'Lưu và gửi xác nhận' }).click();
      const res = await created.catch(() => null);
      if (!res) {
        lyDo = 'Không thấy yêu cầu lập nhật ký gửi đi.';
        break;
      }
      if (res.status() >= 300) {
        lyDo = `Lập nhật ký ngày ${slots[i].ngay} ${slots[i].ca}: HTTP ${res.status()} ${(await res.text()).slice(0, 160)}`;
        continue;
      }
      const id = ((await res.json()) as { id: string }).id;
      const sent = await choApi(p1, 'POST', /\/gui-xac-nhan$/).catch(() => null);
      if (sent && sent.status() < 300) nhatKyId = id;
      else {
        lyDo = `Gửi xác nhận: HTTP ${sent?.status()} ${sent ? (await sent.text()).slice(0, 200) : ''}`;
      }
    }
    g1.ghi('Kỹ thuật hiện trường lập và gửi xác nhận nhật ký trên điện thoại', nhatKyId !== null, nhatKyId ? undefined : lyDo, nhatKyId ? undefined : await g1.chup(p1, 'loi-lap-nhat-ky'));
    g1.ghi('Không lỗi chạy trang, không lỗi máy chủ khi lập nhật ký', t1.loiTrang.length + t1.loiMayChu.length === 0, [...t1.loiTrang, ...t1.loiMayChu].join(' | '));
    if (!nhatKyId) {
      await c1.close();
      return;
    }
    await p1.goto(`${BASE_URL}/#/nhat-ky/${nhatKyId}`);
    await choTrang(p1);
    g1.ghi('Người lập thấy nhật ký ở trạng thái "Chờ xác nhận"', (await p1.locator('main').innerText()).includes('Chờ xác nhận'));
    g1.ghi('Người lập không tự xác nhận được nhật ký của mình', (await p1.getByRole('group', { name: 'Xác nhận nhật ký' }).count()) === 0);
    await g1.chup(p1, 'nhat-ky-cho-xac-nhan');
    g1.quanSat('nhatKyId', nhatKyId);

    // 2. Khi nhật ký đang chờ xác nhận (docs/46 mục M8-2): chủ đầu tư xem được nhật ký đã gửi nhưng không sửa được;
    //    thầu phụ không có quyền xác nhận; kỹ thuật dự án khác không đọc được.
    const g4 = batDau('CHU_DAU_TU', 'cdt.na01.gialap', 'quy-trinh');
    const { token: cdt } = await dangNhapApi('cdt.na01.gialap');
    const cdtRead = await goiApi(cdt, `/nhat-ky/${nhatKyId}`);
    g4.ghi('Chủ đầu tư xem được nhật ký đã gửi của dự án mình', cdtRead.status === 200, `GET /nhat-ky/:id → ${cdtRead.status}`);
    const cdtEdit = await goiApi(cdt, `/nhat-ky/${nhatKyId}`, { method: 'PUT', body: { noiDung: { ghiChu: 'chủ đầu tư sửa' } } });
    g4.ghi('Chủ đầu tư không sửa được nhật ký của nhà thầu', cdtEdit.status === 403 || cdtEdit.status === 404, `PUT /nhat-ky/:id → ${cdtEdit.status}`);
    const g6 = batDau('THAU_PHU', 'thauphu.na01.gialap', 'quy-trinh');
    const { token: tp } = await dangNhapApi('thauphu.na01.gialap');
    const tpConfirm = await goiApi(tp, `/nhat-ky/${nhatKyId}/xac-nhan`, { method: 'POST', body: {} });
    g6.ghi('Thầu phụ không xác nhận được nhật ký (không có quyền NHAT_KY_XAC_NHAN)', tpConfirm.status === 403 || tpConfirm.status === 404, `POST /nhat-ky/:id/xac-nhan → ${tpConfirm.status}`);
    const g5 = batDau('KY_THUAT_HIEN_TRUONG', 'kt.th01.gialap', 'quy-trinh');
    const { token: other } = await dangNhapApi('kt.th01.gialap');
    const otherRead = await goiApi(other, `/nhat-ky/${nhatKyId}`);
    g5.ghi('Kỹ thuật của dự án khác không đọc được nhật ký', otherRead.status === 403 || otherRead.status === 404, `GET /nhat-ky/:id → ${otherRead.status}`);

    // 3. Chỉ huy trưởng xác nhận trên máy tính.
    const g2 = batDau('CHI_HUY_TRUONG', cht, 'quy-trinh');
    const c2 = await nguCanhDaDangNhap(browser, cht, MAY_TINH);
    const p2 = await c2.newPage();
    const t2 = theoDoi(p2);
    const { token: chtTok } = await dangNhapApi(cht);
    const waiting = (await goiApi(chtTok, `/du-an/${duAnId}/nhat-ky?trangThai=CHO_XAC_NHAN`)).body as { id: string }[];
    g2.ghi('Danh sách nhật ký chờ xác nhận của dự án (phía chỉ huy trưởng) có nhật ký vừa gửi', Array.isArray(waiting) && waiting.some((d) => d.id === nhatKyId));
    await p2.goto(`${BASE_URL}/#/du-an/${duAnId}/nhat-ky`);
    await choTrang(p2);
    g2.ghi('Trang danh sách nhật ký mở được', (await p2.locator('main h1').count()) > 0);
    await p2.goto(`${BASE_URL}/#/nhat-ky/${nhatKyId}`);
    await choTrang(p2);
    const group = p2.getByRole('group', { name: 'Xác nhận nhật ký' });
    g2.ghi('Chỉ huy trưởng thấy nút xác nhận', (await group.count()) > 0);
    if (await group.count()) {
      const confirmed = choApi(p2, 'POST', /\/xac-nhan$/);
      await group.getByRole('button', { name: 'Xác nhận', exact: true }).click();
      const res = await confirmed.catch(() => null);
      g2.ghi('Xác nhận nhật ký thành công', res !== null && res.status() < 300, res ? `HTTP ${res.status()}` : 'không thấy yêu cầu gửi đi');
      await choTrang(p2);
      await p2.reload();
      await choTrang(p2);
      g2.ghi('Nhật ký chuyển sang "Đã xác nhận"', (await p2.locator('main').innerText()).includes('Đã xác nhận'));
    }
    g2.ghi('Không lỗi chạy trang, không lỗi máy chủ khi xác nhận', t2.loiTrang.length + t2.loiMayChu.length === 0, [...t2.loiTrang, ...t2.loiMayChu].join(' | '));
    await g2.chup(p2, 'nhat-ky-da-xac-nhan');

    // 4. Người lập thấy kết quả; nhật ký đã xác nhận không sửa đè được (chỉ đính chính).
    await p1.reload();
    await choTrang(p1);
    const text1 = await p1.locator('main').innerText();
    g1.ghi('Người lập thấy nhật ký đã được xác nhận', text1.includes('Đã xác nhận'));
    const sua = await goiApi(ktTok, `/nhat-ky/${nhatKyId}`, { method: 'PUT', body: { noiDung: { ghiChu: 'sửa đè sau khi xác nhận' } } });
    g1.ghi('Nhật ký đã xác nhận không sửa đè được qua API', sua.status >= 400, `PUT /nhat-ky/:id → ${sua.status}`);

    await c1.close();
    await c2.close();
  });

  test('chấm công: đội trưởng lập thẻ trên điện thoại → chỉ huy trưởng duyệt; người lập không tự duyệt, người ngoài không xem được', async ({ browser, batDau }, testInfo) => {
    test.skip(testInfo.project.name !== 'may-tinh', 'Quy trình tự dùng cả hai khung; chạy một lần.');
    test.setTimeout(5 * 60_000);
    const MA = 'GLC-NA-01';
    const dt = 'doitruong.1.gialap';
    const cht = 'cht.na01.gialap';
    const duAnId = await duAnTheoMa(dt, MA);
    const marker = `E2E-${Date.now()}`;
    const { token: dtTok } = await dangNhapApi(dt);

    // Mỗi tổ, mỗi ngày, mỗi ca một thẻ: tìm ngày và ca còn trống của tổ đội trưởng phụ trách.
    const list = (await goiApi(dtTok, `/du-an/${duAnId}/cham-cong?tuNgay=${isoNgay(30)}&denNgay=${isoNgay(0)}`)).body as { ngay: string; maCa?: string | null }[];
    const used = new Set((Array.isArray(list) ? list : []).map((t) => `${t.ngay.slice(0, 10)}|${t.maCa}`));
    const slots: { ngay: string; ca: string }[] = [];
    for (let i = 0; i <= 30 && slots.length < 3; i++) for (const ca of ['CA_3', 'CA_2', 'CA_1']) if (!used.has(`${isoNgay(i)}|${ca}`) && slots.length < 3) slots.push({ ngay: isoNgay(i), ca });

    // 1. Đội trưởng lập thẻ chấm công trên điện thoại và gửi duyệt.
    const g1 = batDau('DOI_TRUONG', dt, 'quy-trinh');
    let theId: string | null = null;
    let lyDo = slots.length ? '' : 'Không còn ngày, ca trống trong 30 ngày gần nhất.';
    let c1 = await nguCanhDaDangNhap(browser, dt, DIEN_THOAI);
    let p1 = await c1.newPage();
    let t1 = theoDoi(p1);
    for (let i = 0; i < slots.length && !theId; i++) {
      if (i > 0) {
        await c1.close();
        c1 = await nguCanhDaDangNhap(browser, dt, DIEN_THOAI);
        p1 = await c1.newPage();
        t1 = theoDoi(p1);
      }
      await p1.goto(`${BASE_URL}/#/du-an/${duAnId}/cham-cong/lap`);
      await choTrang(p1);
      await p1.getByRole('textbox', { name: /^Ngày( \*)?$/ }).fill(slots[i].ngay);
      await p1.getByLabel('Ca', { exact: true }).selectOption(slots[i].ca);
      await p1.getByLabel(/^Tổ đội( \*)?$/).selectOption({ index: 1 });
      await p1.getByRole('button', { name: 'Thêm dòng phân bổ' }).click();
      const row = p1.locator('fieldset', { has: p1.locator('legend', { hasText: 'Dòng 1' }) });
      await row.locator('select').first().selectOption({ index: 1 });
      await row.getByRole('textbox').first().fill(`Đổ bê tông bệ trụ (${marker})`);
      await p1.getByLabel('Ghi chú của thẻ').fill(`Thẻ kiểm thử tự động ${marker}`);
      const created = choApi(p1, 'POST', /\/cham-cong$/);
      await p1.getByRole('button', { name: 'Lưu và gửi duyệt' }).click();
      const res = await created.catch(() => null);
      if (!res) {
        lyDo = 'Không thấy yêu cầu lập thẻ gửi đi.';
        break;
      }
      if (res.status() >= 300) {
        lyDo = `Lập thẻ ${slots[i].ngay} ${slots[i].ca}: HTTP ${res.status()} ${(await res.text()).slice(0, 160)}`;
        continue;
      }
      const id = ((await res.json()) as { id: string }).id;
      const sent = await choApi(p1, 'POST', /\/gui-duyet$/).catch(() => null);
      if (sent && sent.status() < 300) theId = id;
      else lyDo = `Gửi duyệt: HTTP ${sent?.status()} ${sent ? (await sent.text()).slice(0, 200) : ''}`;
    }
    g1.ghi('Đội trưởng lập và gửi duyệt thẻ chấm công trên điện thoại', theId !== null, theId ? undefined : lyDo, theId ? undefined : await g1.chup(p1, 'loi-lap-the'));
    g1.ghi('Không lỗi chạy trang, không lỗi máy chủ khi lập thẻ', t1.loiTrang.length + t1.loiMayChu.length === 0, [...t1.loiTrang, ...t1.loiMayChu].join(' | '));
    if (!theId) {
      await c1.close();
      return;
    }
    await p1.goto(`${BASE_URL}/#/cham-cong/${theId}`);
    await choTrang(p1);
    g1.ghi('Người lập thấy thẻ ở trạng thái chờ duyệt', /Chờ duyệt/i.test(await p1.locator('main').innerText()));
    g1.ghi('Người lập không thấy nút "Duyệt" thẻ của mình', (await p1.getByRole('button', { name: 'Duyệt', exact: true }).count()) === 0);
    const selfApprove = await goiApi(dtTok, `/cham-cong/${theId}/duyet`, { method: 'POST', body: {} });
    g1.ghi('Người lập không tự duyệt được qua API', selfApprove.status === 403 || selfApprove.status === 404, `POST /cham-cong/:id/duyet → ${selfApprove.status}`);
    await g1.chup(p1, 'the-cho-duyet');

    // 2. Người không liên quan: thủ kho cùng dự án và tư vấn giám sát (tài khoản ngoài) không xem được thẻ chấm công.
    for (const [vaiTro, user] of [['THU_KHO', 'thukho.na01.gialap'], ['TU_VAN_GIAM_SAT', 'tvgs.na01.gialap']] as const) {
      const g = batDau(vaiTro, user, 'quy-trinh');
      const { token } = await dangNhapApi(user);
      const read = await goiApi(token, `/cham-cong/${theId}`);
      g.ghi('Không xem được thẻ chấm công (không có quyền chấm công)', read.status === 403 || read.status === 404, `GET /cham-cong/:id → ${read.status}`);
      const approve = await goiApi(token, `/cham-cong/${theId}/duyet`, { method: 'POST', body: {} });
      g.ghi('Không duyệt được thẻ chấm công', approve.status === 403 || approve.status === 404, `POST /cham-cong/:id/duyet → ${approve.status}`);
    }

    // 3. Chỉ huy trưởng duyệt trên máy tính.
    const g2 = batDau('CHI_HUY_TRUONG', cht, 'quy-trinh');
    const c2 = await nguCanhDaDangNhap(browser, cht, MAY_TINH);
    const p2 = await c2.newPage();
    const t2 = theoDoi(p2);
    await p2.goto(`${BASE_URL}/#/cham-cong/${theId}`);
    await choTrang(p2);
    const approveBtn = p2.getByRole('button', { name: 'Duyệt', exact: true });
    g2.ghi('Chỉ huy trưởng thấy nút "Duyệt"', (await approveBtn.count()) > 0);
    if (await approveBtn.count()) {
      const done = choApi(p2, 'POST', /\/duyet$/);
      await approveBtn.click();
      const res = await done.catch(() => null);
      g2.ghi('Duyệt thẻ chấm công thành công', res !== null && res.status() < 300, res ? `HTTP ${res.status()}` : 'không thấy yêu cầu gửi đi');
      await choTrang(p2);
    }
    const { token: chtTok } = await dangNhapApi(cht);
    const after = (await goiApi(chtTok, `/cham-cong/${theId}`)).body as { trangThai?: string };
    g2.bang('Thẻ chuyển sang trạng thái đã duyệt', after?.trangThai, 'DA_DUYET');
    g2.ghi('Không lỗi chạy trang, không lỗi máy chủ khi duyệt', t2.loiTrang.length + t2.loiMayChu.length === 0, [...t2.loiTrang, ...t2.loiMayChu].join(' | '));
    await g2.chup(p2, 'the-da-duyet');

    // 4. Người lập thấy kết quả.
    await p1.reload();
    await choTrang(p1);
    g1.ghi('Người lập thấy thẻ đã được duyệt', /Đã duyệt/i.test(await p1.locator('main').innerText()));
    await c1.close();
    await c2.close();
  });
});
