// M12-7e (docs/48 mục 6.4–6.6, mục 22): nạp phần TIẾN ĐỘ và CHI PHÍ của bộ dữ liệu giả lập toàn chuỗi (khóa `tienDoChiPhi` trong
// data/gia-lap/chuoi-toan-trinh.json), QUA API bằng đúng vai trò từng bước, để màn hình Tiến độ, Chi phí, Tổng quan có số khi trình diễn:
// - bản tiến độ lập tay (chỉ huy trưởng — TIEN_DO_SUA) theo đúng các công việc đã có trong nhật ký giả lập, gắn hạng mục và dòng BOQ,
//   một mốc gắn mốc hợp đồng M11; baseline 0 chỉ huy trưởng chụp, giám đốc dự án duyệt (người chụp không tự duyệt) và đặt bản đang dùng;
//   sau đó lùi một ngày kết thúc để thấy lệch so với baseline;
// - dự toán nội bộ (phòng hợp đồng lập và trình — CHI_PHI_DU_TOAN_SUA; giám đốc dự án duyệt — CHI_PHI_DU_TOAN_DUYET);
// - vài bút toán ghi tay (kế toán — CHI_PHI_GHI). Bút toán kho xuất đã tự ghi khi thủ kho ghi sổ phiếu xuất (M12-6), không ghi lại ở đây.
// Không ghi thẳng cơ sở dữ liệu, không bật quy tắc pháp lý nào. Tách riêng để máy chạy thử đã nạp bộ toàn chuỗi từ trước vẫn nạp thêm được.
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export interface ScheduleCostSeedContext {
  projectId: string;
  contractId: string;
  /** Mốc hợp đồng (M11) mà mốc tiến độ có `mocHopDong: true` gắn vào; null thì không gắn. */
  milestoneId: string | null;
  /** Khóa dòng BOQ theo tên khóa trong bộ dữ liệu (DAP_D1, …). */
  lineKeyOf: (key: string) => string;
  tokens: {
    /** Chỉ huy trưởng: lập tiến độ, chụp baseline. */
    siteManager: string;
    /** Giám đốc dự án: duyệt baseline, đặt bản đang dùng, duyệt dự toán. */
    projectDirector: string;
    /** Phòng hợp đồng: lập và trình dự toán. */
    contracts: string;
    /** Kế toán: ghi tay sổ chi phí. */
    accountant: string;
  };
}

export interface ScheduleCostResult {
  tienDoId: string;
  baselineId: string;
  congViec: Record<string, string>;
  duToanId: string;
  butToanIds: string[];
}

interface WbsNodeView {
  id: string;
  code: string;
  children: WbsNodeView[];
}

/** Ngày bắt đầu sớm nhất và kết thúc muộn nhất của các việc con (đệ quy) — cho việc tóm tắt, vì API cần ngày khi lập. */
export function summaryDates(tasks: readonly Json[], key: string): { batDau: string; ketThuc: string } {
  const own = tasks.find((t) => t.khoa === key);
  const children = tasks.filter((t) => t.cha === key);
  if (!children.length) {
    if (!own?.batDau) throw new Error(`Công việc giả lập "${key}" thiếu ngày bắt đầu.`);
    return { batDau: own.batDau, ketThuc: own.ketThuc ?? own.batDau };
  }
  const ranges = children.map((c) => summaryDates(tasks, c.khoa));
  return { batDau: ranges.map((r) => r.batDau).sort()[0], ketThuc: ranges.map((r) => r.ketThuc).sort().at(-1)! };
}

export async function loadScheduleAndCost(api: ApiClient, ctx: ScheduleCostSeedContext, spec: Json): Promise<ScheduleCostResult> {
  const call = (token: string, method: string, path: string, body?: unknown) => api.call(method, path, body ?? {}, token);
  const { projectId, contractId, tokens } = ctx;

  // Hạng mục WBS theo đường mã (ví dụ ["CAU-1", "M1"]).
  const tree = (await call(tokens.siteManager, 'GET', `/du-an/${projectId}/hang-muc`)) as WbsNodeView[];
  const wbsOf = (path: readonly string[] | null | undefined): string | null => {
    if (!path?.length) return null;
    let level = tree;
    let node: WbsNodeView | undefined;
    for (const code of path) {
      node = level.find((n) => n.code === code);
      if (!node) throw new Error(`Không tìm thấy hạng mục ${path.join('/')} trong dự án giả lập.`);
      level = node.children;
    }
    return node!.id;
  };

  // 1. Bản tiến độ gắn hợp đồng nhận thầu; công việc theo thứ tự trong bộ dữ liệu (cha trước con).
  const td = spec.tienDo;
  const schedule = await call(tokens.siteManager, 'POST', `/du-an/${projectId}/tien-do`, { ten: td.ten, hopDongId: contractId });
  const taskIds: Record<string, string> = {};
  for (const t of td.congViec as Json[]) {
    const dates = summaryDates(td.congViec, t.khoa);
    const created = await call(tokens.siteManager, 'POST', `/tien-do/${schedule.id}/cong-viec`, {
      ten: t.ten, ma: t.ma, chaId: t.cha ? taskIds[t.cha] : null, loai: t.loai === 'MOC' ? 'MOC' : undefined,
      batDau: dates.batDau, ketThuc: t.loai === 'MOC' ? undefined : dates.ketThuc, hangMucId: wbsOf(t.hangMuc), gang: t.gang ?? false,
      mocHopDongId: t.mocHopDong ? ctx.milestoneId : null,
    });
    taskIds[t.khoa] = created.id;
  }
  // Dòng khối lượng: một dòng BOQ chỉ gắn một công việc nên khối lượng kế hoạch mặc định bằng khối lượng BOQ hiện hành.
  for (const t of td.congViec as Json[]) {
    if (t.dongBoq?.length) await call(tokens.siteManager, 'PUT', `/cong-viec-tien-do/${taskIds[t.khoa]}/khoi-luong`, { dong: t.dongBoq.map((k: string) => ({ dongBoqKey: ctx.lineKeyOf(k) })) });
  }
  for (const d of td.phuThuoc as Json[]) {
    await call(tokens.siteManager, 'POST', `/tien-do/${schedule.id}/phu-thuoc`, { viecTruocId: taskIds[d.truoc], viecSauId: taskIds[d.sau], kieu: d.kieu, doTre: d.doTre });
  }

  // 2. Baseline 0: chỉ huy trưởng chụp, giám đốc dự án duyệt; giám đốc dự án đặt bản đang dùng.
  const baseline = await call(tokens.siteManager, 'POST', `/tien-do/${schedule.id}/baseline`, { ten: td.baseline.ten });
  await call(tokens.projectDirector, 'POST', `/baseline-tien-do/${baseline.id}/duyet`);
  await call(tokens.projectDirector, 'POST', `/tien-do/${schedule.id}/dat-dang-dung`);
  // Kế hoạch hiện tại lệch baseline: lùi ngày kết thúc một công việc (baseline đã duyệt giữ nguyên).
  if (td.doiSauBaseline) {
    const t = (td.congViec as Json[]).find((x) => x.khoa === td.doiSauBaseline.khoa);
    // M12-11: bản đang dùng đổi ngày bằng form phải có lý do (ghi vào lịch sử chỉnh).
    await call(tokens.siteManager, 'PUT', `/cong-viec-tien-do/${taskIds[t.khoa]}`, { ten: t.ten, batDau: t.batDau, ketThuc: td.doiSauBaseline.ketThuc, lyDo: td.doiSauBaseline.ghiChu ?? 'Điều chỉnh sau baseline (dữ liệu giả lập)' });
  }

  // 3. Dự toán nội bộ: phòng hợp đồng lập, ghi dòng, trình; giám đốc dự án duyệt.
  const codes = (await call(tokens.contracts, 'GET', '/khoan-muc-chi-phi')) as { id: string; ma: string }[];
  const codeOf = (ma: string) => {
    const found = codes.find((c) => c.ma === ma);
    if (!found) throw new Error(`Không tìm thấy khoản mục chi phí "${ma}".`);
    return found.id;
  };
  const dt = spec.duToan;
  const budget = await call(tokens.contracts, 'POST', `/du-an/${projectId}/chi-phi/du-toan`, { ngayHieuLuc: dt.ngayHieuLuc, ghiChu: dt.ghiChu });
  await call(tokens.contracts, 'PUT', `/du-toan-chi-phi/${budget.id}/dong`, {
    dong: (dt.dong as Json[]).map((d) => ({ hangMucId: wbsOf(d.hangMuc), khoanMucId: codeOf(d.khoanMuc), soTien: d.soTien, ghiChu: d.ghiChu ?? null })),
  });
  await call(tokens.contracts, 'POST', `/du-toan-chi-phi/${budget.id}/trinh-duyet`);
  await call(tokens.projectDirector, 'POST', `/du-toan-chi-phi/${budget.id}/duyet`);

  // 4. Bút toán ghi tay (kế toán), kèm chứng từ tham chiếu giả.
  const entryIds: string[] = [];
  for (const e of spec.soChiPhi as Json[]) {
    const entry = await call(tokens.accountant, 'POST', `/du-an/${projectId}/chi-phi/so`, { ngay: e.ngay, khoanMucId: codeOf(e.khoanMuc), hangMucId: wbsOf(e.hangMuc), soTien: e.soTien, chungTu: e.chungTu, moTa: e.moTa });
    entryIds.push(entry.id);
  }

  return { tienDoId: schedule.id, baselineId: baseline.id, congViec: taskIds, duToanId: budget.id, butToanIds: entryIds };
}
