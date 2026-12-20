// Lệnh nạp dữ liệu giả lập (bộ M1, rồi bộ toàn chuỗi của việc TQ-2) vào cơ sở dữ liệu đang cấu hình (DATABASE_URL):
//   npm run build -w app/server && npm run seed:gia-lap -w app/server
//   (Docker) docker compose exec server node dist/seed/cli.js
// Chạy ứng dụng trong tiến trình, nạp dữ liệu qua chính API (đủ kiểm tra nghiệp vụ, phân quyền).
// Chỉ dùng dữ liệu GIẢ trong data/gia-lap/. Không chạy trên cơ sở dữ liệu thật.
import 'reflect-metadata';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { configureApp } from '../app.setup.js';
import { hashPassword } from '../auth/password.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { loadChainData, loadContractChanges } from './fake-chain-loader.js';
import { httpApiClient, loadFakeData, type LoadResult } from './fake-data-loader.js';
import { loadSampleTemplates } from './sample-templates.js';
import { loadQualitySamples } from './quality-plan-samples.js';
import { loadToolSamples } from './tool-samples.js';
import { COMPANY_PROGRESS_KEY, companyBudgetMs, loadCompanyStep, type CompanyProgress } from './fake-company-loader.js';
import { loadLaborAndMachines } from './fake-labor-loader.js';
import { loadScheduleAndCost } from './fake-schedule-cost-loader.js';
import { loadHrTraining } from './fake-hr-training-loader.js';
import { loadWorkKpi } from './fake-work-kpi-loader.js';
import { loadOutputData } from './fake-output-loader.js';
import { fetchSender, loadCameraWeek } from './fake-camera-loader.js';
import { loadSafetyTraining } from './fake-safety-loader.js';
import { loadBidOpportunities } from './fake-bids-loader.js';
import { replaceOldFakePhotos } from './fake-site-photos.js';
import { addFakeDiaryPhotos } from './fake-diary-photos.js';

const here = dirname(fileURLToPath(import.meta.url));
const DEFAULT_FILE = resolve(here, '../../../../data/gia-lap/m1-du-an-cau-duong.json');
const DEFAULT_CHAIN_FILE = resolve(here, '../../../../data/gia-lap/chuoi-toan-trinh.json');
const DEFAULT_COMPANY_FILE = resolve(here, '../../../../data/gia-lap/cong-ty-gia-lap.json');
const DEFAULT_HR_FILE = resolve(here, '../../../../data/gia-lap/m19-nang-luc-dao-tao.json');
const DEFAULT_WORK_FILE = resolve(here, '../../../../data/gia-lap/m20-giao-viec-kpi.json');
const DEFAULT_OUTPUT_FILE = resolve(here, '../../../../data/gia-lap/m21-san-luong-hieu-qua.json');
const DEFAULT_CAMERA_FILE = resolve(here, '../../../../data/gia-lap/m24-camera-tuan.json');
const DEFAULT_SAFETY_FILE = resolve(here, '../../../../data/gia-lap/m23-an-toan.json');
const DEFAULT_BID_FILE = resolve(here, '../../../../data/gia-lap/co-hoi-du-thau.json');


async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production' && process.env.CHO_PHEP_NAP_GIA_LAP !== 'co') {
    throw new Error('Không nạp dữ liệu giả lập khi NODE_ENV=production (đặt CHO_PHEP_NAP_GIA_LAP=co nếu là máy chạy thử).');
  }
  const file = process.env.SEED_FILE ?? DEFAULT_FILE;
  const password = process.env.SEED_PASSWORD ?? 'doi-mat-khau-gia-lap';
  const data = JSON.parse(readFileSync(file, 'utf8'));
  // Bộ toàn chuỗi (nhật ký → nghiệm thu → thanh toán → thu tiền → vật tư): đặt SEED_CHAIN=khong để chỉ nạp bộ M1.
  const chainData = process.env.SEED_CHAIN === 'khong' ? null : JSON.parse(readFileSync(process.env.SEED_CHAIN_FILE ?? DEFAULT_CHAIN_FILE, 'utf8'));

  const app = configureApp(await NestFactory.create(AppModule, { logger: ['error', 'warn'] }));
  await app.listen(0, '127.0.0.1');
  const address = app.getHttpServer().address() as { port: number };
  const prisma = app.get(PrismaService);
  try {
    // GD-21: ảnh giả lập đã nạp ở các lần trước (hình vẽ, ảnh 1×1 điểm thành ô xanh) đổi sang ảnh giống ảnh chụp thật. Chạy lại không
    // làm gì thêm. Chỉ đụng tệp do lệnh nạp giả lập tạo. SEED_THAY_ANH=khong để tắt. GD-21b: chạy đầu tiên, để phần nạp phía sau có lỗi
    // cũng không chặn bước này.
    if (process.env.SEED_THAY_ANH !== 'khong') {
      const thay = await replaceOldFakePhotos(prisma, { log: (m) => console.log(`  ${m}`) });
      if (thay.tep) console.log(`Đã đổi ${thay.tep} ảnh giả lập cũ sang ảnh công trường mới (${thay.banGhi} bản ghi đính kèm).`);
    }
    // M28-13c: nhật ký giả lập đã xác nhận chưa có ảnh nào nên tìm theo nghĩa trên demo không có ảnh để lập chỉ mục — gắn vài ảnh công
    // trường giả lập vào nhật ký mới nhất của một số dự án. Chạy lại không thêm. SEED_ANH_NHAT_KY=khong để tắt.
    if (process.env.SEED_ANH_NHAT_KY !== 'khong') {
      const anh = await addFakeDiaryPhotos(prisma, { log: (m) => console.log(`  ${m}`) });
      if (anh.anh) console.log(`Đã gắn ${anh.anh} ảnh công trường giả lập vào ${anh.nhatKy} nhật ký của ${anh.duAn} dự án (để tìm theo nghĩa có ảnh nhật ký).`);
    }
    // Tài khoản nạp dữ liệu: quản trị giả lập, tạo thẳng trong CSDL nếu chưa có.
    const adminName = 'nap-du-lieu.gialap';
    const admin =
      (await prisma.user.findUnique({ where: { username: adminName } })) ??
      (await prisma.user.create({
        data: {
          username: adminName,
          fullName: 'Tài khoản nạp dữ liệu giả lập',
          passwordHash: await hashPassword(password),
          roles: { create: { role: 'QUAN_TRI', projectId: null } },
        },
      }));
    const api = httpApiClient(`http://127.0.0.1:${address.port}/api`);
    const adminToken = await api.login(admin.username, password);
    const accounts = (list: { vaiTro: string; tenDangNhap: string }[]) => Object.fromEntries(list.map((u) => [u.vaiTro, u.tenDangNhap]));

    // 1. Bộ M1. Đã có dự án thì bỏ qua, chỉ lấy lại mã dự án và hợp đồng để nạp tiếp bộ toàn chuỗi.
    let result: LoadResult;
    const existing = await prisma.project.findUnique({ where: { code: data.duAn.ma } });
    if (existing) {
      console.log(`Dự án ${data.duAn.ma} đã có trong cơ sở dữ liệu; bỏ qua bộ M1.`);
      const contract = await prisma.contract.findFirst({ where: { projectId: existing.id, number: data.hopDongNhanThau.so } });
      if (!contract) throw new Error(`Dự án ${data.duAn.ma} đã có nhưng thiếu hợp đồng ${data.hopDongNhanThau.so}: không nạp tiếp được.`);
      result = { duAnId: existing.id, hopDongNhanThauId: contract.id, hopDongGiaoThauIds: [], baoLanhIds: [], tamUngId: '', taiKhoan: accounts(data.nguoiDung) };
    } else {
      result = await loadFakeData(api, adminToken, data, { today: new Date(), suffix: '', password });
      console.log('Đã nạp dữ liệu giả lập M1.');
    }

    // 2. Bộ toàn chuỗi (TQ-2). Dấu hiệu đã nạp: kho công trình giả lập đã có.
    let chainAccounts: Record<string, string> = {};
    if (chainData) {
      if (await prisma.warehouse.findUnique({ where: { code: chainData.kho.ma } })) {
        console.log(`Kho ${chainData.kho.ma} đã có trong cơ sở dữ liệu; bỏ qua bộ toàn chuỗi.`);
        chainAccounts = accounts(chainData.nguoiDung);
        // M11-7: cơ sở dữ liệu đã nạp bộ toàn chuỗi TRƯỚC khi có phần thay đổi hợp đồng thì nạp thêm riêng phần đó (một lần:
        // hợp đồng giả lập đã có thay đổi hoặc mốc trung gian nào thì bỏ qua).
        const contractId = result.hopDongNhanThauId;
        const hasChanges = (await prisma.contractChange.count({ where: { contractId } })) > 0 || (await prisma.contractMilestone.count({ where: { contractId, code: chainData.thayDoi?.mocTrungGian?.ma } })) > 0;
        if (chainData.thayDoi && !hasChanges) {
          const editorToken = await api.login(result.taiKhoan.PHONG_HOP_DONG, password);
          const approverToken = await api.login(result.taiKhoan.GIAM_DOC_DU_AN, password);
          const boq = (await api.call('GET', `/hop-dong/${contractId}/boq`, {}, editorToken)) as { dong: { lineKey: string; code: string | null; description: string }[] };
          const lineKeyOf = (key: string) => {
            const spec = chainData.dongBoq[key];
            const found = spec && boq.dong.find((l) => l.code === spec.maHieu && l.description.includes(spec.chua));
            if (!found) throw new Error(`Không tìm thấy dòng BOQ "${key}" của bộ giả lập trong hợp đồng.`);
            return found.lineKey;
          };
          await loadContractChanges(api, adminToken, { contractId, editorToken, approverToken, lineKeyOf }, chainData.thayDoi);
          console.log('Đã nạp thêm thay đổi hợp đồng giả lập: 1 phát sinh và 1 gia hạn chờ chấp thuận, 1 điều chỉnh giá đã chấp thuận, 1 mốc trung gian.');
        } else if (chainData.thayDoi) {
          console.log('Hợp đồng giả lập đã có thay đổi hợp đồng; bỏ qua phần này.');
        }
        // M12-7e: cơ sở dữ liệu đã nạp bộ toàn chuỗi TRƯỚC khi có phần tiến độ – chi phí thì nạp thêm riêng phần đó (một lần: dự án
        // giả lập đã có bản tiến độ hoặc dự toán nội bộ nào thì bỏ qua, để không chồng lên dữ liệu người chạy thử đã tự lập).
        const projectId = result.duAnId;
        const hasScheduleCost = (await prisma.schedule.count({ where: { projectId } })) > 0 || (await prisma.costBudget.count({ where: { projectId } })) > 0;
        if (chainData.tienDoChiPhi && !hasScheduleCost) {
          const login = (username: string | undefined) => {
            if (!username) throw new Error('Bộ dữ liệu giả lập thiếu tài khoản để nạp tiến độ – chi phí.');
            return api.login(username, password);
          };
          const tokens = { siteManager: await login(result.taiKhoan.CHI_HUY_TRUONG), projectDirector: await login(result.taiKhoan.GIAM_DOC_DU_AN), contracts: await login(result.taiKhoan.PHONG_HOP_DONG), accountant: await login(result.taiKhoan.KE_TOAN) };
          const boq = (await api.call('GET', `/hop-dong/${contractId}/boq`, {}, tokens.contracts)) as { dong: { lineKey: string; code: string | null; description: string }[] };
          const lineKeyOf = (key: string) => {
            const spec = chainData.dongBoq[key];
            const found = spec && boq.dong.find((l) => l.code === spec.maHieu && l.description.includes(spec.chua));
            if (!found) throw new Error(`Không tìm thấy dòng BOQ "${key}" của bộ giả lập trong hợp đồng.`);
            return found.lineKey;
          };
          const milestone = await prisma.contractMilestone.findFirst({ where: { contractId, code: chainData.thayDoi?.mocTrungGian?.ma }, select: { id: true } });
          await loadScheduleAndCost(api, { projectId, contractId, milestoneId: milestone?.id ?? null, lineKeyOf, tokens }, chainData.tienDoChiPhi);
          console.log('Đã nạp thêm tiến độ – chi phí giả lập: 1 bản tiến độ đang dùng có baseline 0 đã duyệt, 1 dự toán nội bộ đã duyệt, vài bút toán ghi tay.');
        } else if (chainData.tienDoChiPhi) {
          console.log('Dự án giả lập đã có bản tiến độ hoặc dự toán nội bộ; bỏ qua phần tiến độ – chi phí.');
        }
        // M13-9b: cơ sở dữ liệu đã nạp bộ toàn chuỗi TRƯỚC khi có phần nhân công – máy thì nạp thêm riêng phần đó (một lần: tổ đội
        // giả lập đầu tiên đã có thì bỏ qua).
        if (chainData.nhanCongMay && !(await prisma.crew.findUnique({ where: { code: chainData.nhanCongMay.toDoi[0].ma } }))) {
          const boq = (await api.call('GET', `/hop-dong/${contractId}/boq`, {}, adminToken)) as { dong: { lineKey: string; code: string | null; description: string; wbsNodeId?: string | null }[] };
          const lineOf = (key: string) => {
            const spec = chainData.dongBoq[key];
            const found = spec && boq.dong.find((l) => l.code === spec.maHieu && l.description.includes(spec.chua));
            if (!found) throw new Error(`Không tìm thấy dòng BOQ "${key}" của bộ giả lập trong hợp đồng.`);
            return { lineKey: found.lineKey, wbsNodeId: found.wbsNodeId ?? null };
          };
          const login = (username: string | undefined) => {
            if (!username) throw new Error('Bộ dữ liệu giả lập thiếu tài khoản để nạp nhân công – máy.');
            return api.login(username, password);
          };
          const tokens = { admin: adminToken, engineer: await login(chainAccounts.KY_THUAT_HIEN_TRUONG), siteManager: await login(result.taiKhoan.CHI_HUY_TRUONG) };
          const labor = await loadLaborAndMachines(api, { projectId, lineOf, suffix: '', tokens }, chainData.nhanCongMay);
          console.log(`Đã nạp thêm nhân công – máy giả lập: ${Object.keys(labor.toDoi).length} tổ đội, ${Object.keys(labor.congNhan).length} công nhân, ${Object.keys(labor.may).length} máy, ${labor.theChamCongIds.length} thẻ chấm công (${labor.theDaDuyetIds.length} đã duyệt, đã vào sổ chi phí).`);
        } else if (chainData.nhanCongMay) {
          console.log('Tổ đội giả lập đã có; bỏ qua phần nhân công – máy.');
        }
      } else {
        const chain = await loadChainData(api, adminToken, result, data, chainData, { suffix: '', password });
        chainAccounts = chain.taiKhoan;
        console.log(`Đã nạp dữ liệu giả lập toàn chuỗi: ${chain.nhatKyIds.length} nhật ký, ${chain.bienBanIds.length} biên bản nghiệm thu, ${chain.kyThanhToanIds.length} kỳ thanh toán, 1 hóa đơn, 1 lần thu tiền, ${chain.phieuXuatIds.length + 1} phiếu kho.`);
      }
    }
    // 3. GL-3 (docs/59): bộ công ty giả lập — nạp TỪNG PHẦN có giới hạn thời gian; lần cập nhật sau nạp tiếp. SEED_CONG_TY=khong để tắt.
    // Tiến độ nạp lưu ở AppSetting `seed.congTyGiaLap` (sổ ghi chép của lệnh nạp, không phải dữ liệu nghiệp vụ).
    if (process.env.SEED_CONG_TY !== 'khong') {
      const companyData = JSON.parse(readFileSync(process.env.SEED_CONG_TY_FILE ?? DEFAULT_COMPANY_FILE, 'utf8'));
      const store = {
        read: async () => ((await prisma.appSetting.findUnique({ where: { key: COMPANY_PROGRESS_KEY } }))?.value ?? null) as CompanyProgress | null,
        write: async (value: CompanyProgress) => {
          await prisma.appSetting.upsert({ where: { key: COMPANY_PROGRESS_KEY }, create: { key: COMPANY_PROGRESS_KEY, value: value as never }, update: { value: value as never } });
        },
      };
      // GD-21c: ghi trước khi nạp, để lượt nạp hỏng giữa chừng thì lượt sau vẫn nạp lại (xem dưới).
      if (process.env.SEED_TRANG_THAI_FILE) writeFileSync(process.env.SEED_TRANG_THAI_FILE, `dang nap (${new Date().toISOString()})\n`);
      const step = await loadCompanyStep(api, adminToken, companyData, { today: new Date(), suffix: '', password, budgetMs: companyBudgetMs(process.env.SEED_CONG_TY_GIAY), log: (m) => console.log(`  ${m}`), khoaKyQuanTri: true }, store);
      if (step.xong) console.log(step.daNapLanNay.length ? 'Đã nạp xong bộ công ty giả lập (20 dự án).' : 'Bộ công ty giả lập đã nạp đủ; bỏ qua.');
      else console.log(`Bộ công ty giả lập: lần này nạp ${step.daNapLanNay.length} phần, còn ${step.conLai.length} phần — lần cập nhật sau nạp tiếp.`);
      if (step.dangDo.length) console.log(`Cảnh báo: ${step.dangDo.length} phần dự án bị ngắt giữa chừng ở lần trước, không nạp lại: ${step.dangDo.join(', ')}.`);
      // GD-21c: tệp trạng thái cho tác vụ cập nhật trên máy chạy thử (deploy/windows/cap-nhat.ps1): còn phần chưa nạp thì ghi tệp, lượt
      // 15 phút sau (không có bản mới) nạp tiếp; nạp xong thì xóa tệp. Không đặt biến này thì không ghi gì.
      if (process.env.SEED_TRANG_THAI_FILE) {
        if (step.xong) rmSync(process.env.SEED_TRANG_THAI_FILE, { force: true });
        else writeFileSync(process.env.SEED_TRANG_THAI_FILE, `con ${step.conLai.length} phan, lan nay nap ${step.daNapLanNay.length} (${new Date().toISOString()})\n`);
      }
      // GD-10: 10 cơ hội dự thầu giả lập cho phễu Tổng quan (cần tài khoản, chủ đầu tư của bộ công ty). Cơ hội đầu tiên đã có thì bỏ qua.
      if (step.xong && process.env.SEED_DAU_THAU !== 'khong') {
        const bidData = JSON.parse(readFileSync(process.env.SEED_DAU_THAU_FILE ?? DEFAULT_BID_FILE, 'utf8'));
        const bids = await loadBidOpportunities(api, { today: new Date(), suffix: '', password, adminToken }, bidData);
        console.log(bids.boQua ? `Bỏ qua bộ cơ hội dự thầu giả lập: ${bids.lyDoBoQua}.` : `Đã nạp ${Object.keys(bids.coHoi).length} cơ hội dự thầu giả lập (${Object.entries(bids.theoTrangThai).map(([k, v]) => `${k} ${v}`).join(', ')}), chuyển ${bids.duAnDaChuyen.length} gói trúng thành dự án.`);
      }
    }
    // M19-11b: bộ nhân sự – năng lực – đào tạo (5 nhân viên GL-NS-xxx ở đơn vị có sẵn đầu tiên, hợp đồng, chấm công tháng trước đã chốt,
    // kỳ lương nháp). Mã GL-NS-001 đã có thì bỏ qua. SEED_NHAN_SU=khong để tắt.
    if (process.env.SEED_NHAN_SU !== 'khong') {
      const hrData = JSON.parse(readFileSync(process.env.SEED_NHAN_SU_FILE ?? DEFAULT_HR_FILE, 'utf8'));
      const unit = await prisma.orgUnit.findFirst({ where: { validTo: null }, orderBy: [{ createdAt: 'asc' }, { code: 'asc' }] });
      if (!unit) {
        console.log('Chưa có đơn vị nào; bỏ qua bộ nhân sự giả lập.');
      } else {
        const hr = await loadHrTraining(api, {
          today: new Date(), donViId: unit.id, suffix: '', password, adminToken,
          employeeExists: async (code) => (await prisma.employee.count({ where: { code } })) > 0,
        }, hrData);
        if (hr.boQua) console.log(`Nhân viên ${hrData.nhanVien[0].ma} đã có; bỏ qua bộ nhân sự giả lập.`);
        else {
          console.log(`Đã nạp bộ nhân sự giả lập vào đơn vị ${unit.name}: ${Object.keys(hr.nhanVien).length} nhân viên, ${hr.hopDongIds.length} hợp đồng lao động, ${hr.buoiIds.length} buổi đào tạo, ${hr.soNgayCong} ngày công tháng ${hr.thang}${hr.kyLuongId ? ', 1 kỳ lương nháp' : ''}.`);
          for (const note of hr.ghiChu) console.log(`  ${note}`);
          for (const [role, username] of Object.entries(hr.taiKhoan)) console.log(`  ${role.padEnd(20)} ${username}`);
        }
      }
    }
    // M20-7c: giao việc – báo cáo định kỳ – KPI cá nhân cho 5 nhân viên GL-NS-xxx (cần bộ nhân sự M19). Nhân viên GL-NS-001 đã nối tài khoản
    // thì bỏ qua. Cấu hình kpiCaNhan mẫu chỉ ghi khi cấu hình đang trống. SEED_GIAO_VIEC=khong để tắt.
    if (process.env.SEED_GIAO_VIEC !== 'khong') {
      const workData = JSON.parse(readFileSync(process.env.SEED_GIAO_VIEC_FILE ?? DEFAULT_WORK_FILE, 'utf8'));
      const work = await loadWorkKpi(api, {
        today: new Date(), duAnId: result.duAnId, suffix: '', password, adminToken, ghiCauHinh: true,
        employeeByCode: (code) => prisma.employee.findUnique({ where: { code }, select: { id: true, userId: true } }),
      }, workData);
      if (work.boQua) console.log(`Bỏ qua bộ giao việc – KPI giả lập: ${work.lyDoBoQua}`);
      else {
        console.log(`Đã nạp bộ giao việc – KPI giả lập: ${Object.keys(work.viecIds).length} việc, ${Object.keys(work.boKpiIds).length} bộ chỉ tiêu cá nhân quý ${work.ky.tuNgay} – ${work.ky.denNgay}, ${work.baoCaoSinhMoi} kỳ báo cáo tháng (${work.baoCaoDaNopId ? '1 đã nộp' : 'chưa nộp'}).`);
        console.log(work.cauHinh === 'DA_GHI' ? '  Đã ghi cấu hình KPI cá nhân mẫu (bảng xếp loại, phân bổ, thưởng chỉ là ví dụ; quy chế để trống).' : '  Cấu hình KPI cá nhân đã có; giữ nguyên.');
        for (const [key, username] of Object.entries(work.taiKhoan)) console.log(`  ${key.padEnd(20)} ${username}`);
      }
    }
    // M21-11c: sản lượng – hiệu quả (loại công việc, gắn dòng BOQ, định mức hao phí đã duyệt, kế hoạch sản lượng năm nay đã duyệt, mục tiêu
    // công ty, hao hụt cho phép, thuế hợp đồng) cho dự án giả lập — cần bộ toàn chuỗi (khóa dòng BOQ). Loại công việc đầu tiên của bộ đã có
    // thì bỏ qua; phần người chạy thử đã tự lập thì giữ nguyên. SEED_SAN_LUONG=khong để tắt.
    if (process.env.SEED_SAN_LUONG !== 'khong' && chainData) {
      const outputData = JSON.parse(readFileSync(process.env.SEED_SAN_LUONG_FILE ?? DEFAULT_OUTPUT_FILE, 'utf8'));
      const contractId = result.hopDongNhanThauId;
      const boq = (await api.call('GET', `/hop-dong/${contractId}/boq`, {}, adminToken)) as { dong: { lineKey: string; code: string | null; description: string }[] };
      const lineKeyOf = (key: string) => {
        const spec = chainData.dongBoq[key];
        const found = spec && boq.dong.find((l) => l.code === spec.maHieu && l.description.includes(spec.chua));
        if (!found) throw new Error(`Không tìm thấy dòng BOQ "${key}" của bộ giả lập trong hợp đồng.`);
        return found.lineKey;
      };
      const out = await loadOutputData(api, { today: new Date(), duAnId: result.duAnId, hopDongId: contractId, lineKeyOf, suffix: '', password, adminToken }, outputData);
      if (out.boQua) console.log(`Bỏ qua bộ sản lượng – hiệu quả giả lập: ${out.lyDoBoQua}`);
      else {
        console.log(`Đã nạp bộ sản lượng – hiệu quả giả lập (năm ${out.nam}): ${Object.keys(out.loaiCongViecIds).length} loại công việc, ${out.dongBoqDaGan} dòng BOQ đã gắn, ${out.dinhMucIds.length} định mức hao phí đã duyệt.`);
        console.log(out.keHoach.trangThai === 'DA_NAP' ? `  Kế hoạch sản lượng: ${out.keHoach.soDong} dòng, trạng thái ${out.keHoach.trangThaiDuyet}.` : '  Dự án đã có kế hoạch sản lượng năm này; giữ nguyên.');
        console.log(out.mucTieu.trangThai === 'DA_NAP' ? '  Mục tiêu sản lượng công ty năm: đã duyệt (ví dụ).' : '  Đã có mục tiêu sản lượng công ty năm này; giữ nguyên.');
        console.log(`  Hao hụt cho phép: ghi ${out.haoHut.daGhi} nhóm, giữ nguyên ${out.haoHut.daCo} nhóm đã có. Thuế hợp đồng: ${out.thue === 'DA_NAP' ? 'đã nhập (ví dụ)' : 'đã có, giữ nguyên'}.`);
        for (const [key, username] of Object.entries(out.taiKhoan)) console.log(`  ${key.padEnd(20)} ${username}`);
      }
    }
    // M24-8b: camera giả lập cho dự án giả lập — máy phân tích, bốn camera, vùng, lịch chụp, hồ sơ pháp lý dở dang (cảnh báo vàng) và kịch
    // bản sự kiện một tuần gửi qua cổng nhận có ký như máy thật. Máy phân tích MAY-GIA-LAP-01 đã có thì bỏ qua. SEED_CAMERA=khong để tắt.
    if (process.env.SEED_CAMERA !== 'khong') {
      const cameraData = JSON.parse(readFileSync(process.env.SEED_CAMERA_FILE ?? DEFAULT_CAMERA_FILE, 'utf8'));
      const cam = await loadCameraWeek(api, { now: new Date(), duAnId: result.duAnId, adminToken, suffix: '', send: fetchSender(`http://127.0.0.1:${address.port}`), tamNangNhanTre: true }, cameraData);
      if (cam.boQua) console.log(`Bỏ qua bộ camera giả lập: ${cam.lyDoBoQua}`);
      else {
        console.log(`Đã nạp bộ camera giả lập: ${Object.keys(cam.cameraIds).length} camera, ${Object.keys(cam.vung).length} vùng, ${cam.ngay.length} ngày sự kiện (${cam.suKienNhanMoi} sự kiện, ${cam.anhNhan} ảnh), ${cam.doiChieu} dòng đối chiếu.`);
        if (cam.nhanTreGio) console.log(`  Đã tạm nâng "nhận trễ" từ ${cam.nhanTreGio.truoc} lên ${cam.nhanTreGio.trongLucNap} giờ trong lúc nạp và trả lại như cũ.`);
        if (cam.loi.length) console.log(`  ${cam.loi.length} sự kiện bị cổng nhận từ chối (xem lý do): ${cam.loi.slice(0, 5).map((l) => `${l.eventKey}: ${l.loi}`).join('; ')}`);
        console.log('  Bí mật của máy phân tích giả lập không in ra; muốn chạy bộ giả lập dòng lệnh thì đổi khóa ở Quản trị → Camera.');
      }
    }
    // M23-10b: an toàn — huấn luyện và thẻ cho công nhân giả lập GL-CN-xx của bộ toàn chuỗi (nhóm thử A/B, yêu cầu ví dụ CHUA-DOI-CHIEU,
    // thẻ có mã QR, một thẻ sắp hết hạn, buổi họp đầu ca có phổ biến nội quy). Tài khoản cán bộ an toàn giả lập đã có thì bỏ qua.
    // SEED_AN_TOAN=khong để tắt.
    if (process.env.SEED_AN_TOAN !== 'khong') {
      const safetyData = JSON.parse(readFileSync(process.env.SEED_AN_TOAN_FILE ?? DEFAULT_SAFETY_FILE, 'utf8'));
      const safety = await loadSafetyTraining(api, {
        today: new Date(), duAnId: result.duAnId, suffix: '', password, adminToken,
        workerByCode: (code) => prisma.worker.findUnique({ where: { code }, select: { id: true } }),
      }, safetyData);
      if (safety.boQua) console.log(`Bỏ qua bộ an toàn giả lập: ${safety.lyDoBoQua}`);
      else {
        console.log(`Đã nạp bộ an toàn giả lập (huấn luyện – thẻ): ${Object.keys(safety.nhom).length} nhóm thử, ${safety.yeuCauIds.length} yêu cầu ví dụ, ${Object.keys(safety.theIds).length} thẻ (${safety.soMaQr} có mã QR), 1 buổi họp có phổ biến nội quy.`);
        if (safety.congNhanThieu.length) console.log(`  Đang thiếu (xem An toàn → Huấn luyện – Thẻ, lọc Thiếu): ${safety.congNhanThieu.join(', ')}.`);
        for (const [role, username] of Object.entries(safety.taiKhoan)) console.log(`  ${role.padEnd(20)} ${username}`);
      }
    }
    // M26-5: hai mẫu giả lập cầu và đường. Mã đã có thì bỏ qua. Chạy cả khi tắt bộ công ty.
    const mau = await loadSampleTemplates(api, adminToken);
    console.log(mau.nap.length ? `Đã nạp dự án mẫu giả lập: ${mau.nap.join(', ')}.` : `Dự án mẫu giả lập đã có; bỏ qua${mau.boQua.length ? ` (${mau.boQua.join(', ')})` : ''}.`);
    // M31-1b: bộ mẫu ví dụ kế hoạch kiểm tra – thử nghiệm (chưa đối chiếu tiêu chuẩn). Mã đã có thì bỏ qua.
    const chatLuong = await loadQualitySamples(api, adminToken);
    console.log(chatLuong.nap.length ? `Đã nạp mẫu ví dụ kế hoạch chất lượng: ${chatLuong.nap.join(', ')}.` : 'Mẫu ví dụ kế hoạch chất lượng đã có; bỏ qua.');
    // M31-12c: bộ công cụ dụng cụ giả lập (loại + nhập đầu kỳ vào dự án giả lập). Có rồi thì bỏ qua. Chỉ chạy khi có dự án giả lập.
    if (result.duAnId) {
      const congCu = await loadToolSamples(api, adminToken, result.duAnId);
      console.log(congCu.boQuaNhapDauKy ? `Dự án giả lập đã có công cụ; bỏ qua nhập đầu kỳ (thêm ${congCu.loaiNap.length} loại).` : `Đã nạp công cụ dụng cụ giả lập: ${congCu.loaiNap.length} loại, ${congCu.soDongNhap} dòng nhập đầu kỳ.`);
    }
    console.log(`Dự án: ${result.duAnId}`);
    console.log('Tài khoản (mật khẩu theo SEED_PASSWORD):');
    for (const [role, username] of Object.entries({ ...result.taiKhoan, ...chainAccounts })) console.log(`  ${role.padEnd(20)} ${username}`);
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
