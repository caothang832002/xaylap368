// GL-5 (docs/59 mục 3, 4): phần TIỀN của bộ công ty giả lập — nghiệm thu, kỳ thanh toán nhiều trạng thái, hóa đơn, thu tiền (có nợ
// quá hạn) cho dự án đang thi công. Nạp QUA API bằng đúng vai trò từng bước như phần còn lại của lệnh nạp (người lập không tự duyệt,
// PL-13 phải xác nhận quy định áp dụng mới gửi được hồ sơ). Chỉ dữ liệu GIẢ; không bật quy tắc pháp lý nào.
//
// Cách dựng (phiên tự động quyết cho dữ liệu giả, ghi ở docs/01 dòng GL-5):
// - Khối lượng nghiệm thu lấy đúng từ nhật ký ĐÃ XÁC NHẬN (lũy kế theo ngày, API `hop-dong/:id/nhat-ky/luy-ke`), nên "đã thực hiện"
//   – "đã nghiệm thu" – "đã thanh toán" khớp nhau. Khoảng ngày có nhật ký đã xác nhận chia đều thành `kichBan.soKyThanhToan` đợt;
//   mỗi đợt một biên bản nghiệm thu công việc (kỹ thuật hiện trường lập, chỉ huy trưởng duyệt nội bộ) và một kỳ thanh toán.
// - Trạng thái kỳ: các kỳ trừ hai kỳ cuối đã CHỐT (có hóa đơn GTGT theo giá trị kỳ và thuế suất của kỳ); kỳ áp chót ĐÃ GỬI chờ
//   chủ đầu tư chấp nhận; kỳ cuối CHỜ DUYỆT nội bộ. Dự án chỉ có 1–2 kỳ thì kỳ 1 chốt, kỳ 2 chờ duyệt.
// - Thu tiền: dự án không nợ quá hạn thu đủ các kỳ đã chốt; dự án `kichBan.noQuaHan` thu 50% kỳ 1, các kỳ chốt sau chưa thu. Nếu
//   hạn tính từ ngày gửi hồ sơ (số ngày thanh toán của hợp đồng) chưa qua, kế toán ghi hạn theo "văn bản đề nghị thanh toán giả lập"
//   ở giữa ngày gửi và hôm nay (API hạn thanh toán ghi tay) — để tổng quan có nợ quá hạn ở đúng các dự án của kịch bản.
// - Dòng trọn gói: tỷ lệ hoàn thành lũy kế = khối lượng nhật ký đã xác nhận lũy kế ÷ khối lượng hợp đồng (phần vạn, làm tròn xuống).
//
// GL-5b: dự án KHÔNG có nhật ký (hoàn thành bảo hành, quyết toán, tạm dừng) dùng `spec.closed`: khối lượng nghiệm thu theo BOQ —
// mỗi dòng đạt `donePct`% khối lượng hợp đồng (phần vạn đơn vị, làm tròn xuống), chia đều lũy kế cho `soKyThanhToan` đợt trong khoảng
// [from, to] (đợt cuối nhận phần dư). `allClosed`: chốt hết các kỳ (bộ giả lập dùng cho cả hoàn thành, quyết toán, tạm dừng);
// không thì theo `periodStates` như dự án đang thi công. Nợ quá hạn của dự án đã đóng: các kỳ thu đủ trừ kỳ chốt cuối thu 50% (phiên tự động quyết — thu 50% kỳ 1 như dự
// án đang thi công thì dự án quyết toán 8 kỳ sẽ nợ gần hết giá trị, không giống thực tế).
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface MoneyActors {
  engineer: string;
  siteManager: string;
  director: string;
  contracts: string;
  accountant: string;
  legal: string;
}

export interface MoneyProjectSpec {
  code: string;
  projectId: string;
  periods: number;
  overdue: boolean;
  today: string;
  /** Hậu tố số biên bản, số hóa đơn (bài kiểm thử). */
  suffix: string;
  /** GL-5b: dự án không có nhật ký — khối lượng theo BOQ thay cho nhật ký đã xác nhận. */
  closed?: ClosedMoneyPlan;
}

export interface ClosedMoneyPlan {
  /** Ngày đầu, ngày cuối của khoảng thi công đã nghiệm thu (ngày cuối không quá hôm qua). */
  from: string;
  to: string;
  /** Phần trăm khối lượng hợp đồng đã thực hiện (100 cho dự án hoàn thành). */
  donePct: number;
  /** true: mọi kỳ đã chốt (hoàn thành, quyết toán). */
  allClosed: boolean;
}

/**
 * GL-5b: khối lượng theo kế hoạch làm tròn xuống 3 chữ số lẻ (bội 10 phần vạn) — đơn giá BOQ của bộ giả lập là bội 1.000 đồng nên
 * thành tiền từng kỳ không phải làm tròn, cộng các kỳ đúng bằng thành tiền hợp đồng (làm tròn từng kỳ thì 100% khối lượng có thể vượt
 * trần thanh toán vài đồng).
 */
const QTY_STEP = 10n;
const floorStep = (v: bigint) => (v / QTY_STEP) * QTY_STEP;

/** GL-5b: lũy kế khối lượng (phần vạn) của từng dòng đến hết đợt `i` (0-based) trong `n` đợt; đợt cuối đúng bằng `target`. */
export function plannedCumulative(target: bigint, i: number, n: number): bigint {
  return i >= n - 1 ? target : floorStep((target * BigInt(i + 1)) / BigInt(n));
}

/** GL-5b: khối lượng mục tiêu (phần vạn) = khối lượng hợp đồng × donePct ÷ 100, làm tròn xuống 3 chữ số lẻ (100% thì đúng bằng hợp đồng). */
export function plannedTarget(contractQty: bigint, donePct: number): bigint {
  if (contractQty <= 0n) return 0n;
  return donePct >= 100 ? contractQty : floorStep((contractQty * BigInt(donePct)) / 100n);
}

/** GL-5b: số tiền thu của kỳ chốt thứ `i` khi có nợ quá hạn ở dự án đã đóng — đủ trừ kỳ chốt cuối thu một nửa. */
export function closedOverduePaid(payable: bigint, i: number, lastClosed: number): bigint {
  return i === lastClosed ? payable / 2n : payable;
}

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00.000Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / DAY_MS);
const minDay = (a: string, b: string) => (a < b ? a : b);

/** Số lượng dạng chuỗi thập phân ↔ số nguyên phần vạn (không dùng số thực). */
export function toBp4(value: string): bigint {
  const [i, f = ''] = String(value).trim().split('.');
  const neg = i.startsWith('-');
  const v = BigInt(i.replace('-', '') || '0') * 10_000n + BigInt((f + '0000').slice(0, 4));
  return neg ? -v : v;
}
export function fromBp4(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const frac = (a % 10_000n).toString().padStart(4, '0').replace(/0+$/, '');
  return `${neg ? '-' : ''}${a / 10_000n}${frac ? `.${frac}` : ''}`;
}

/** Ngày cuối của từng đợt khi chia [from, to] thành n đợt liền nhau (đợt cuối kết thúc đúng `to`). */
export function periodEnds(from: string, to: string, n: number): string[] {
  const days = daysBetween(from, to) + 1;
  return Array.from({ length: n }, (_, i) => addDays(from, Math.max(0, Math.ceil(((i + 1) * days) / n) - 1)));
}

/** Kỳ nào ở trạng thái nào: CHOT cho các kỳ trừ hai kỳ cuối, GUI kỳ áp chót, CHO_DUYET kỳ cuối (1 kỳ: CHOT; 2 kỳ: CHOT, CHO_DUYET). */
export function periodStates(n: number): ('CHOT' | 'GUI' | 'CHO_DUYET')[] {
  if (n <= 1) return n === 1 ? ['CHOT'] : [];
  if (n === 2) return ['CHOT', 'CHO_DUYET'];
  return Array.from({ length: n }, (_, i) => (i < n - 2 ? 'CHOT' : i === n - 2 ? 'GUI' : 'CHO_DUYET'));
}

export interface MoneyResult {
  bienBan: number;
  ky: { id: string; trangThai: string }[];
  hoaDon: number;
  thuTien: number;
}

/**
 * Nạp phần tiền của một dự án. Gọi khi hợp đồng nhận thầu CHƯA có kỳ thanh toán, biên bản nghiệm thu nào (người gọi kiểm).
 * Không có nhật ký đã xác nhận thì không làm gì (trả về số 0).
 */
export async function loadProjectMoney(api: ApiClient, actors: MoneyActors, spec: MoneyProjectSpec, contractId: string, termDays: number): Promise<MoneyResult> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const result: MoneyResult = { bienBan: 0, ky: [], hoaDon: 0, thuTien: 0 };
  let first: string;
  let last: string;
  let planRows: Json[] | null = null;
  if (spec.closed) {
    first = spec.closed.from;
    last = minDay(spec.closed.to, addDays(spec.today, -1));
    if (spec.periods < 1 || last < first) return result;
    planRows = ((await call(actors.siteManager, 'GET', `/hop-dong/${contractId}/nhat-ky/luy-ke?denNgay=${last}`)).dong as Json[]).filter((r) => toBp4(r.khoiLuongHopDong) > 0n);
  } else {
    const diaries = (await call(actors.siteManager, 'GET', `/du-an/${spec.projectId}/nhat-ky?trangThai=DA_XAC_NHAN`)) as { date: string }[];
    if (!diaries.length || spec.periods < 1) return result;
    const dates = diaries.map((d) => String(d.date).slice(0, 10)).sort();
    first = dates[0];
    last = dates.at(-1)!;
  }
  const n = Math.min(spec.periods, daysBetween(first, last) + 1);
  const ends = periodEnds(first, last, n);
  const states: ('CHOT' | 'GUI' | 'CHO_DUYET')[] = spec.closed?.allClosed ? Array.from({ length: n }, () => 'CHOT' as const) : periodStates(n);
  const targets = planRows ? new Map(planRows.map((r) => [r.lineKey as string, plannedTarget(toBp4(r.khoiLuongHopDong), spec.closed!.donePct)])) : null;

  // 1. PL-13: quy định áp dụng của hợp đồng — phòng hợp đồng đề xuất theo gợi ý của phần mềm, pháp chế xác nhận (khác người).
  const regime = await call(actors.contracts, 'GET', `/hop-dong/${contractId}/quy-dinh-ap-dung`);
  if (regime.trangThai !== 'DA_XAC_NHAN') {
    const choice = regime.goiY?.goiY && regime.goiY.goiY !== 'CAN_XEM_XET' ? regime.goiY.goiY : 'QUY_DINH_TU_MOC_CHUYEN_TIEP';
    await call(actors.contracts, 'PUT', `/hop-dong/${contractId}/quy-dinh-ap-dung`, { quyDinhChon: choice, canCu: 'Biên bản thống nhất quy định áp dụng của hợp đồng (giả lập)' });
    await call(actors.legal, 'POST', `/hop-dong/${contractId}/quy-dinh-ap-dung/xac-nhan`);
  }
  // Thành phần ký nghiệm thu công việc: chỉ huy trưởng duyệt nội bộ (tư vấn, chủ đầu tư ký ngoài phần mềm — giả lập).
  await call(actors.siteManager, 'PUT', `/du-an/${spec.projectId}/nghiem-thu/cau-hinh`, { vaiTroKy: { CONG_VIEC: ['CHI_HUY_TRUONG'] } });

  // 2. Nghiệm thu và kỳ thanh toán xen kẽ (kỳ lập sau biên bản của đợt đó).
  let previous = new Map<string, bigint>();
  const periodBodies: Json[] = [];
  for (let i = 0; i < n; i++) {
    const end = ends[i];
    const from = i === 0 ? first : addDays(ends[i - 1], 1);
    // Dự án có nhật ký: lũy kế nhật ký đã xác nhận đến ngày cuối đợt; dự án đã đóng (GL-5b): lũy kế theo kế hoạch chia đều.
    const cumulative = planRows ? { dong: planRows } : await call(actors.siteManager, 'GET', `/hop-dong/${contractId}/nhat-ky/luy-ke?denNgay=${end}`);
    const now = targets
      ? new Map<string, bigint>([...targets].map(([k, t]) => [k, plannedCumulative(t, i, n)]))
      : new Map<string, bigint>((cumulative.dong as Json[]).map((r) => [r.lineKey, toBp4(r.luyKe)]));
    const lines = (cumulative.dong as Json[])
      .map((r) => ({ lineKey: r.lineKey as string, qty: (now.get(r.lineKey) ?? 0n) - (previous.get(r.lineKey) ?? 0n) }))
      .filter((l) => l.qty > 0n);
    // Biên bản ghi ngày cuối đợt: kỳ thanh toán chỉ lấy khối lượng nghiệm thu có ngày biên bản trong kỳ (đến ngày cuối kỳ).
    const recordDay = minDay(end, spec.today);
    if (lines.length) {
      const record = await call(actors.engineer, 'POST', `/du-an/${spec.projectId}/nghiem-thu/bien-ban`, {
        hopDongId: contractId, loai: 'CONG_VIEC', so: `NT-${spec.code}-${String(i + 1).padStart(2, '0')}${spec.suffix}`, ngay: recordDay,
        viTri: `Khối lượng thực hiện từ ${from} đến ${end} ${planRows ? 'theo bảng khối lượng hợp đồng' : 'theo nhật ký đã xác nhận'} (giả lập)`, ketLuan: 'DAT', tonTai: null,
        dong: lines.map((l) => ({ dongBoqKey: l.lineKey, khoiLuong: fromBp4(l.qty) })),
      });
      await call(actors.engineer, 'POST', `/nghiem-thu/bien-ban/${record.id}/trinh-ky`);
      await call(actors.siteManager, 'POST', `/nghiem-thu/bien-ban/${record.id}/ky`, { hinhThuc: 'DUYET_NOI_BO' });
      result.bienBan += 1;
    }
    previous = now;

    const period = await call(actors.contracts, 'POST', `/hop-dong/${contractId}/thanh-toan/ky`, { tuNgay: from, denNgay: end });
    // Dòng trọn gói: tỷ lệ lũy kế theo nhật ký đã xác nhận; dòng theo khối lượng giữ phần máy chủ đã lấy từ nghiệm thu.
    const lumpRows = (period.dong as Json[]).filter((r) => r.cachTinh === 'TY_LE');
    if (lumpRows.length) {
      const info = new Map<string, Json>((cumulative.dong as Json[]).map((r) => [r.lineKey, r]));
      const lump = lumpRows
        .map((r) => {
          const row = info.get(r.lineKey);
          const total = row ? toBp4(row.khoiLuongHopDong) : 0n;
          const done = now.get(r.lineKey) ?? 0n;
          const bp = total > 0n ? (done >= total ? 10_000n : (done * 10_000n) / total) : 0n;
          return { dongBoqKey: r.lineKey, tyLeLuyKe: Number(bp), truoc: Number(r.tyLeKyTruoc ?? 0) };
        })
        // Chỉ dòng có tỷ lệ tăng so với kỳ trước (dòng đã 100% hoặc không đổi thì không đưa vào kỳ).
        .filter((r) => r.tyLeLuyKe > r.truoc)
        .map(({ dongBoqKey, tyLeLuyKe }) => ({ dongBoqKey, tyLeLuyKe }));
      const qtyRows = (period.dong as Json[]).filter((r) => r.coTrongKy && r.cachTinh === 'KHOI_LUONG').map((r) => ({ dongBoqKey: r.lineKey, khoiLuong: r.khoiLuongKyNay }));
      await call(actors.contracts, 'PUT', `/thanh-toan/ky/${period.id}`, { dong: [...qtyRows, ...lump] });
    }
    await call(actors.contracts, 'POST', `/thanh-toan/ky/${period.id}/trinh-duyet`);
    let latest: Json = null;
    if (states[i] !== 'CHO_DUYET') {
      await call(actors.director, 'POST', `/thanh-toan/ky/${period.id}/duyet`, { dongY: true });
      latest = await call(actors.contracts, 'POST', `/thanh-toan/ky/${period.id}/gui`, { ngayGui: minDay(addDays(end, 2), spec.today) });
      if (states[i] === 'CHOT') {
        await call(actors.accountant, 'POST', `/thanh-toan/ky/${period.id}/chap-nhan`, { giaTriDuocChapNhan: latest.tongHop.giaTriDeNghi });
        latest = await call(actors.accountant, 'POST', `/thanh-toan/ky/${period.id}/chot`);
      }
    }
    result.ky.push({ id: period.id, trangThai: states[i] });
    periodBodies.push(latest);
  }

  // 3. Hóa đơn GTGT cho kỳ đã chốt (giá trị kỳ, thuế suất của kỳ), rồi thu tiền phân bổ vào kỳ.
  const lastClosed = states.lastIndexOf('CHOT');
  for (let i = 0; i < n; i++) {
    if (states[i] !== 'CHOT') continue;
    const body = periodBodies[i];
    const sent = String(body.ngayGui ?? body.sentDate ?? addDays(ends[i], 2)).slice(0, 10);
    const invoiceDay = minDay(addDays(sent, 1), spec.today);
    const value = BigInt(body.tongHop.giaTriKy);
    if (value > 0n) {
      await call(actors.accountant, 'POST', `/hop-dong/${contractId}/hoa-don`, {
        so: `${String(i + 1).padStart(7, '0')}`, kyHieu: `1C26T${spec.code.replace(/[^A-Z0-9]/g, '').slice(-5)}${spec.suffix ? spec.suffix.replace(/[^A-Za-z0-9]/g, '').slice(-6) : ''}`,
        ngay: invoiceDay, giaTriTruocThue: value.toString(), thueSuatPhanVan: body.tongHop.thueSuatPhanVan ?? null, kyThanhToanId: result.ky[i].id,
      });
      result.hoaDon += 1;
    }
    const payable = BigInt(body.tongHop.giaTriDuocChapNhan ?? body.tongHop.giaTriDeNghi);
    if (payable <= 0n) continue;
    const paid = !spec.overdue ? payable : spec.closed ? closedOverduePaid(payable, i, lastClosed) : i === 0 ? payable / 2n : 0n;
    if (paid > 0n) {
      const day = minDay(addDays(sent, Math.min(20, Math.max(1, daysBetween(sent, spec.today) - 1))), spec.today);
      await call(actors.accountant, 'POST', `/hop-dong/${contractId}/thu-chi`, {
        ngay: day, soTien: paid.toString(), chungTu: `Báo có giả lập ${spec.code}-${i + 1}`, phanBo: [{ kyThanhToanId: result.ky[i].id, soTien: paid.toString() }],
      });
      result.thuTien += 1;
    }
    // Nợ quá hạn của kịch bản: hạn theo số ngày thanh toán của hợp đồng chưa qua thì ghi hạn theo văn bản đề nghị giả lập.
    if (spec.overdue && daysBetween(sent, spec.today) <= termDays && daysBetween(sent, spec.today) >= 2) {
      await call(actors.accountant, 'PUT', `/thanh-toan/ky/${result.ky[i].id}/han-thanh-toan`, {
        hanThanhToan: addDays(sent, Math.floor(daysBetween(sent, spec.today) / 2)), ghiChu: 'Hạn theo văn bản đề nghị thanh toán của chủ đầu tư (giả lập)',
      });
    }
  }
  return result;
}
