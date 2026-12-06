// M31-8 (docs/64 mục 4.6; kiểm thử M31 số 8): ba chỉ số tự động của đánh giá thầu phụ — mỗi chỉ số một hàm, chỉ đếm trên số của phân hệ
// gốc trong khoảng ngày của bản đánh giá, theo DỰ ÁN của hợp đồng và ĐỐI TÁC bên B. Trả về số đếm và danh sách bản ghi nguồn (để bấm số
// ra đúng danh sách; khi trình thì chụp nguyên kết quả này vào dòng đánh giá).
// - Ngày của kỳ là ngày lịch Việt Nam (UTC+7): thời điểm tạo bản ghi được so trong [00:00 ngày đầu, 00:00 ngày sau ngày cuối) giờ Việt Nam.
// - NCR_DIEM (M31-3): NCR mở trong kỳ theo mức độ có tồn tại giao cho đối tác (NCR có ghi hợp đồng thì phải là hợp đồng này); NCR quá hạn
//   chưa đóng tại cuối kỳ (hạn sửa < ngày cuối kỳ, chưa đóng hoặc đóng sau cuối kỳ); số lần bị trả lại = lần kiểm tra lại KHONG_DAT trong
//   kỳ. Tồn tại đã hủy không tính. NCR luôn "có số liệu" (không có NCR = 5 điểm).
// - MOC_TRE_DIEM (M11-3): mốc của hợp đồng có NGÀY HIỆN HÀNH (sau gia hạn đã chấp thuận, tính tại ngày cuối kỳ) rơi trong kỳ. Trễ = ngày
//   thực tế > ngày hiện hành, hoặc chưa đạt mà ngày hiện hành < cuối kỳ; số ngày trễ = (ngày thực tế, chưa có thì cuối kỳ) − ngày hiện hành.
//   Hợp đồng không có mốc, hoặc không có mốc nào rơi trong kỳ → "chưa có số liệu" (quyết định của phiên tự động: kỳ không có mốc đến hạn
//   thì không có gì để chấm tiến độ, không cho 5 điểm).
// - AN_TOAN_DIEM (M10, M23): tồn tại loại AN_TOAN giao cho đối tác mở trong kỳ; sự cố (SafetyEvent) có thầu phụ liên quan = đối tác, mức nội
//   bộ từ TRUNG_BINH trở lên, xảy ra trong kỳ (sự cố đã hủy không tính). M23 đã có nên luôn đếm cả hai. "Chưa có số liệu" khi DỰ ÁN không ghi
//   nhận gì về an toàn trong kỳ (không tồn tại an toàn, không sự cố, không phiếu kiểm tra an toàn đã gửi của bất kỳ ai) — dự án chưa dùng
//   phân hệ an toàn thì số 0 không có nghĩa là an toàn tốt (quyết định của phiên tự động, ghi ở docs/01).
import { milestoneRows } from '../changes/milestone-queries.js';
import { dayDiff } from '../changes/changes-calc.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import type { IndicatorCode } from './subcontractor-evaluation-calc.js';

export interface IndicatorRecord {
  loai: 'NCR' | 'MOC_HOP_DONG' | 'TON_TAI' | 'SU_CO';
  id: string;
  so: string;
  moTa: string;
  /** Nhóm đếm của bản ghi (ví dụ MO_TRONG_KY, QUA_HAN, TRA_LAI, MOC_TRE). */
  nhom: string;
  ngay: string | null;
  mucDo?: string | null;
  soNgayTre?: number;
}

export interface IndicatorResult {
  chiSo: IndicatorCode;
  coSoLieu: boolean;
  lyDoKhongCoSoLieu: string | null;
  soDem: Record<string, number>;
  banGhi: IndicatorRecord[];
}

export interface IndicatorScope {
  projectId: string;
  contractId: string;
  partnerId: string;
  from: Date;
  to: Date;
}

const VN_OFFSET = 7 * 3600 * 1000;
const DAY = 86_400_000;
const iso = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** [đầu ngày đầu kỳ, đầu ngày sau ngày cuối kỳ) theo giờ Việt Nam. */
export const periodInstants = (from: Date, to: Date) => ({ start: new Date(from.getTime() - VN_OFFSET), end: new Date(to.getTime() + DAY - VN_OFFSET) });

type Db = PrismaService;

export async function ncrIndicator(db: Db, s: IndicatorScope): Promise<IndicatorResult> {
  const { start, end } = periodInstants(s.from, s.to);
  const contractCond = { OR: [{ contractId: null }, { contractId: s.contractId }] };
  const partnerIssue = { projectId: s.projectId, responsiblePartnerId: s.partnerId, status: { not: 'HUY' as const } };
  const opened = await db.nonConformance.findMany({
    where: { projectId: s.projectId, ...contractCond, siteIssue: { ...partnerIssue, createdAt: { gte: start, lt: end } } },
    include: { siteIssue: { select: { number: true, severity: true, title: true, createdAt: true } } },
    orderBy: { seq: 'asc' },
  });
  const overdue = await db.nonConformance.findMany({
    where: { projectId: s.projectId, ...contractCond, siteIssue: { ...partnerIssue, createdAt: { lt: end }, dueDate: { lt: s.to }, OR: [{ closedAt: null }, { closedAt: { gte: end } }] } },
    include: { siteIssue: { select: { number: true, severity: true, title: true, dueDate: true } } },
    orderBy: { seq: 'asc' },
  });
  const rejected = await db.nonConformanceVerification.findMany({
    where: { projectId: s.projectId, result: 'KHONG_DAT', verifiedAt: { gte: start, lt: end }, nonConformance: { ...contractCond, siteIssue: partnerIssue } },
    include: { nonConformance: { select: { id: true, number: true, siteIssue: { select: { title: true } } } } },
    orderBy: { verifiedAt: 'asc' },
  });
  const soDem: Record<string, number> = { NHE: 0, TRUNG_BINH: 0, NGHIEM_TRONG: 0, QUA_HAN: overdue.length, TRA_LAI: rejected.length };
  for (const n of opened) soDem[n.siteIssue.severity] = (soDem[n.siteIssue.severity] ?? 0) + 1;
  const banGhi: IndicatorRecord[] = [
    ...opened.map((n) => ({ loai: 'NCR' as const, id: n.id, so: n.number, moTa: n.siteIssue.title, nhom: 'MO_TRONG_KY', ngay: iso(new Date(n.siteIssue.createdAt.getTime() + VN_OFFSET)), mucDo: n.siteIssue.severity })),
    ...overdue.map((n) => ({ loai: 'NCR' as const, id: n.id, so: n.number, moTa: n.siteIssue.title, nhom: 'QUA_HAN', ngay: iso(n.siteIssue.dueDate), mucDo: n.siteIssue.severity })),
    ...rejected.map((v) => ({ loai: 'NCR' as const, id: v.nonConformance.id, so: v.nonConformance.number, moTa: v.nonConformance.siteIssue.title, nhom: 'TRA_LAI', ngay: iso(new Date(v.verifiedAt.getTime() + VN_OFFSET)) })),
  ];
  return { chiSo: 'NCR_DIEM', coSoLieu: true, lyDoKhongCoSoLieu: null, soDem, banGhi };
}

export async function milestoneIndicator(db: Db, s: IndicatorScope): Promise<IndicatorResult> {
  const rows = await milestoneRows(db as unknown as ScopedPrisma, { contractId: s.contractId }, s.to);
  const inPeriod = rows.filter((m) => m.ngayHienHanh.getTime() >= s.from.getTime() && m.ngayHienHanh.getTime() <= s.to.getTime());
  if (!rows.length || !inPeriod.length) {
    return { chiSo: 'MOC_TRE_DIEM', coSoLieu: false, lyDoKhongCoSoLieu: rows.length ? 'Không có mốc hợp đồng nào có ngày hiện hành rơi trong kỳ.' : 'Hợp đồng chưa có mốc.', soDem: { SO_MOC_TRE: 0, SO_NGAY_TRE: 0 }, banGhi: [] };
  }
  const banGhi: IndicatorRecord[] = [];
  let late = 0;
  let days = 0;
  for (const m of inPeriod) {
    const isLate = m.ngayThucTe ? m.ngayThucTe.getTime() > m.ngayHienHanh.getTime() : m.ngayHienHanh.getTime() < s.to.getTime();
    const d = isLate ? Math.max(0, dayDiff(m.ngayHienHanh, m.ngayThucTe ?? s.to)) : 0;
    if (isLate) { late += 1; days += d; }
    banGhi.push({ loai: 'MOC_HOP_DONG', id: m.id, so: m.ma, moTa: `${m.ten} — ngày hiện hành ${iso(m.ngayHienHanh)}${m.soNgayDaGiaHan ? ` (đã gia hạn ${m.soNgayDaGiaHan} ngày)` : ''}${m.ngayThucTe ? `, đạt ${iso(m.ngayThucTe)}` : ', chưa đạt'}`, nhom: isLate ? 'MOC_TRE' : 'DUNG_HAN', ngay: iso(m.ngayHienHanh), soNgayTre: d });
  }
  return { chiSo: 'MOC_TRE_DIEM', coSoLieu: true, lyDoKhongCoSoLieu: null, soDem: { SO_MOC_TRE: late, SO_NGAY_TRE: days }, banGhi };
}

export const SAFETY_EVENT_COUNTED = ['TRUNG_BINH', 'NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'] as const;

export async function safetyIndicator(db: Db, s: IndicatorScope): Promise<IndicatorResult> {
  const { start, end } = periodInstants(s.from, s.to);
  const issues = await db.siteIssue.findMany({
    where: { projectId: s.projectId, kind: 'AN_TOAN', responsiblePartnerId: s.partnerId, status: { not: 'HUY' }, createdAt: { gte: start, lt: end } },
    select: { id: true, number: true, title: true, severity: true, createdAt: true },
    orderBy: { seq: 'asc' },
  });
  const events = await db.safetyEvent.findMany({
    where: { projectId: s.projectId, partnerId: s.partnerId, severity: { in: [...SAFETY_EVENT_COUNTED] }, status: { not: 'HUY' }, occurredAt: { gte: start, lt: end } },
    select: { id: true, number: true, description: true, severity: true, occurredAt: true },
    orderBy: { seq: 'asc' },
  });
  const soDem = { TON_TAI_AN_TOAN: issues.length, SU_CO: events.length };
  if (!issues.length && !events.length) {
    const [anyIssue, anyEvent, anyInspection] = await Promise.all([
      db.siteIssue.count({ where: { projectId: s.projectId, kind: 'AN_TOAN', createdAt: { gte: start, lt: end } } }),
      db.safetyEvent.count({ where: { projectId: s.projectId, occurredAt: { gte: start, lt: end } } }),
      db.fieldInspection.count({ where: { projectId: s.projectId, domain: 'AN_TOAN', status: 'DA_GUI', inspectedAt: { gte: start, lt: end } } }),
    ]);
    if (!anyIssue && !anyEvent && !anyInspection) {
      return { chiSo: 'AN_TOAN_DIEM', coSoLieu: false, lyDoKhongCoSoLieu: 'Dự án không ghi nhận tồn tại an toàn, sự cố hay phiếu kiểm tra an toàn nào trong kỳ.', soDem, banGhi: [] };
    }
  }
  const banGhi: IndicatorRecord[] = [
    ...issues.map((i) => ({ loai: 'TON_TAI' as const, id: i.id, so: i.number, moTa: i.title, nhom: 'TON_TAI_AN_TOAN', ngay: iso(new Date(i.createdAt.getTime() + VN_OFFSET)), mucDo: i.severity })),
    ...events.map((e) => ({ loai: 'SU_CO' as const, id: e.id, so: e.number, moTa: e.description.slice(0, 200), nhom: 'SU_CO', ngay: iso(new Date(e.occurredAt.getTime() + VN_OFFSET)), mucDo: e.severity })),
  ];
  return { chiSo: 'AN_TOAN_DIEM', coSoLieu: true, lyDoKhongCoSoLieu: null, soDem, banGhi };
}

export function computeIndicator(db: Db, code: IndicatorCode, s: IndicatorScope): Promise<IndicatorResult> {
  switch (code) {
    case 'NCR_DIEM':
      return ncrIndicator(db, s);
    case 'MOC_TRE_DIEM':
      return milestoneIndicator(db, s);
    case 'AN_TOAN_DIEM':
      return safetyIndicator(db, s);
  }
}
