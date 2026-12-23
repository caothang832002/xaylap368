// GD-15 (docs/60 mục 15.9): đèn giao thông cho sức khỏe dự án — đèn tổng và 4 đèn thành phần (tiến độ, tiền, chất lượng, an toàn).
// - Máy chủ tính từ số ĐÃ CÓ của các phân hệ (dòng dự án của Tổng quan: % tiến độ M12-3, mốc quá hạn M11-7, mức chi phí M12-6, phải thu
//   quá hạn M5; NCR M31; sự cố an toàn M23). Không có công thức nghiệp vụ mới: chỉ so số đó với ngưỡng.
// - Ngưỡng chuyển vàng, đỏ là cấu hình của 368 (`denSucKhoeDuAn`), giá trị dưới đây là mặc định hợp lý, không phải quy định pháp lý.
// - Người không được xem tiền (DONG_TIEN_XEM) ở dự án: đèn tiền là null và KHÔNG góp vào đèn tổng (đèn tổng không được lộ tình trạng tiền).
//   Tương tự đèn chất lượng cần CHAT_LUONG_XEM, đèn an toàn cần AN_TOAN_XEM.
// - Màu chỉ báo trạng thái; giao diện luôn kèm biểu tượng và chữ. Mỗi đèn kèm lý do bằng chữ.
import { z } from 'zod';
import type { Money } from '../money/money.js';
import type { PrismaService, ScopedPrisma } from '../prisma/prisma.service.js';
import { can, type UserContext } from '../access/user-context.js';

export const HEALTH_SETTING_KEY = 'denSucKhoeDuAn';

export const HEALTH_COLORS = ['XANH', 'VANG', 'DO', 'CHUA_RO'] as const;
export type HealthColor = (typeof HEALTH_COLORS)[number];

const Count = z.number().int().min(0).max(1000);
const Points = z.number().int().min(0).max(100);
const Bp = z.number().int().min(0).max(1_000_000);

export const HealthConfigInput = z
  .object({
    tienDo: z.object({
      /** Chậm so kế hoạch từ bao nhiêu điểm % thì vàng, đỏ (chênh lệch % thực tế − % kế hoạch của bản tiến độ đang dùng). */
      chamVangDiem: Points,
      chamDoDiem: Points,
      /** Số mốc hợp đồng quá hạn chưa đạt từ bao nhiêu thì đỏ (0 = không xét). */
      mocQuaHanDo: Count,
    }),
    tien: z.object({
      /** Dùng mức vàng, đỏ sẵn có của báo cáo chi phí (sắp vượt, vượt dự toán — ngưỡng cấu hình ở M12-6). */
      theoMucChiPhi: z.boolean(),
      /** Phải thu quá hạn so với giá trị đã nghiệm thu, phần vạn: từ mức này thì vàng, đỏ (chỉ xét khi có nợ quá hạn). */
      noQuaHanVangPhanVan: Bp,
      noQuaHanDoPhanVan: Bp,
    }),
    chatLuong: z.object({
      /** Số NCR đang mở từ bao nhiêu thì vàng; số NCR quá hạn xử lý từ bao nhiêu thì đỏ (0 = không xét). */
      ncrMoVang: Count,
      ncrQuaHanDo: Count,
    }),
    anToan: z.object({
      /** Xét sự cố nghiêm trọng xảy ra trong bao nhiêu ngày gần nhất. */
      soNgayXet: z.number().int().min(1).max(3650),
      /** Số sự cố chưa đóng từ bao nhiêu thì vàng; số tai nạn lao động hoặc sự cố mức nghiêm trọng trở lên từ bao nhiêu thì đỏ (0 = không xét). */
      suCoMoVang: Count,
      suCoNghiemTrongDo: Count,
    }),
  })
  .superRefine((v, ctx) => {
    if (v.tienDo.chamDoDiem > 0 && v.tienDo.chamVangDiem > v.tienDo.chamDoDiem) ctx.addIssue({ code: 'custom', message: 'Ngưỡng chậm vàng không được lớn hơn ngưỡng chậm đỏ.' });
    if (v.tien.noQuaHanVangPhanVan > v.tien.noQuaHanDoPhanVan) ctx.addIssue({ code: 'custom', message: 'Ngưỡng nợ quá hạn vàng không được lớn hơn ngưỡng đỏ.' });
  });

export type HealthConfig = z.infer<typeof HealthConfigInput>;

export function defaultHealthConfig(): HealthConfig {
  return {
    tienDo: { chamVangDiem: 5, chamDoDiem: 10, mocQuaHanDo: 1 },
    tien: { theoMucChiPhi: true, noQuaHanVangPhanVan: 0, noQuaHanDoPhanVan: 1000 },
    chatLuong: { ncrMoVang: 1, ncrQuaHanDo: 1 },
    anToan: { soNgayXet: 30, suCoMoVang: 1, suCoNghiemTrongDo: 1 },
  };
}

/** Cấu hình hỏng hoặc chưa có thì dùng mặc định. */
export function healthConfigOf(value: unknown): HealthConfig {
  const parsed = HealthConfigInput.safeParse(value);
  return parsed.success ? parsed.data : defaultHealthConfig();
}

export async function loadHealthConfig(prisma: PrismaService): Promise<HealthConfig> {
  return healthConfigOf((await prisma.appSetting.findUnique({ where: { key: HEALTH_SETTING_KEY } }))?.value);
}

export interface HealthLight {
  mau: HealthColor;
  lyDo: string[];
}

export interface ProjectHealth {
  tong: HealthLight;
  tienDo: HealthLight;
  /** null = người xem không được xem tiền ở dự án này. */
  tien: HealthLight | null;
  /** null = người xem không được xem chất lượng ở dự án này. */
  chatLuong: HealthLight | null;
  /** null = người xem không được xem an toàn ở dự án này. */
  anToan: HealthLight | null;
}

export interface HealthInput {
  tienDo: {
    /** Dự án có bản tiến độ đang dùng. */
    coTienDo: boolean;
    chenhLechPhanVan: number | null;
    tyLeThucTePhanVan: number | null;
    tyLeKeHoachPhanVan: number | null;
    mocQuaHan: number;
  };
  /** null = không được xem tiền. Mức chi phí null khi không được xem chi phí hoặc chưa có dự toán. */
  tien: { chiPhiMuc: 'VANG' | 'DO' | null; chiPhiThucHienPhanVan: number | null; daNghiemThu368: Money; phaiThuQuaHan368: Money } | null;
  chatLuong: { ncrMo: number; ncrQuaHan: number } | null;
  anToan: { suCoMo: number; suCoNghiemTrong: number } | null;
}

const RANK: Record<HealthColor, number> = { CHUA_RO: 0, XANH: 1, VANG: 2, DO: 3 };

/** Màu xấu nhất (đỏ > vàng > xanh > chưa rõ). Danh sách rỗng là chưa rõ. */
export function worstColor(colors: readonly HealthColor[]): HealthColor {
  return colors.reduce<HealthColor>((worst, c) => (RANK[c] > RANK[worst] ? c : worst), 'CHUA_RO');
}

/** Tỷ lệ phần vạn → "12,5%". */
function pct(bp: number): string {
  const sign = bp < 0 ? '-' : '';
  const abs = Math.abs(bp);
  const frac = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
  return `${sign}${Math.trunc(abs / 100)}${frac ? `,${frac}` : ''}%`;
}
const reached = (value: number, threshold: number) => threshold > 0 && value >= threshold;

function progressLight(input: HealthInput['tienDo'], cfg: HealthConfig['tienDo']): HealthLight {
  const reasons: { mau: HealthColor; text: string }[] = [];
  if (reached(input.mocQuaHan, cfg.mocQuaHanDo)) reasons.push({ mau: 'DO', text: `${input.mocQuaHan} mốc hợp đồng đã quá hạn mà chưa đạt.` });
  const v = input.chenhLechPhanVan;
  if (input.coTienDo && v !== null) {
    const detail = `thực tế ${input.tyLeThucTePhanVan === null ? '—' : pct(input.tyLeThucTePhanVan)}, kế hoạch ${input.tyLeKeHoachPhanVan === null ? '—' : pct(input.tyLeKeHoachPhanVan)}`;
    const late = `Chậm ${pct(-v).replace('%', ' điểm %')} so với kế hoạch (${detail}).`;
    if (cfg.chamDoDiem > 0 && v <= -cfg.chamDoDiem * 100) reasons.push({ mau: 'DO', text: late });
    else if (cfg.chamVangDiem > 0 && v <= -cfg.chamVangDiem * 100) reasons.push({ mau: 'VANG', text: late });
    else reasons.push({ mau: 'XANH', text: v < 0 ? `Chậm ${pct(-v).replace('%', ' điểm %')}, còn trong ngưỡng cho phép (${detail}).` : `Đúng hoặc nhanh hơn kế hoạch (${detail}).` });
  }
  if (reasons.length === 0) return { mau: 'CHUA_RO', lyDo: ['Dự án chưa có bản tiến độ đang dùng, không có mốc hợp đồng quá hạn.'] };
  if (!input.coTienDo) reasons.push({ mau: 'CHUA_RO', text: 'Dự án chưa có bản tiến độ đang dùng.' });
  return { mau: worstColor(reasons.map((r) => r.mau)), lyDo: reasons.map((r) => r.text) };
}

function moneyLight(input: NonNullable<HealthInput['tien']>, cfg: HealthConfig['tien']): HealthLight {
  const marks: HealthColor[] = [];
  const reasons: string[] = [];
  if (cfg.theoMucChiPhi) {
    const done = input.chiPhiThucHienPhanVan === null ? '' : ` (thực hiện ${pct(input.chiPhiThucHienPhanVan)} dự toán)`;
    if (input.chiPhiMuc === 'DO') {
      marks.push('DO');
      reasons.push(`Chi phí đã vượt hoặc dự báo vượt dự toán${done}.`);
    } else if (input.chiPhiMuc === 'VANG') {
      marks.push('VANG');
      reasons.push(`Chi phí sắp vượt dự toán${done}.`);
    } else if (input.chiPhiThucHienPhanVan !== null) {
      marks.push('XANH');
      reasons.push(`Chi phí trong dự toán${done}.`);
    }
  }
  if (input.phaiThuQuaHan368 > 0n) {
    // Tỷ lệ tính bằng số nguyên (phần vạn, làm tròn xuống). Chưa có giá trị nghiệm thu mà đã có nợ quá hạn: coi như vượt mọi ngưỡng.
    const ratio = input.daNghiemThu368 > 0n ? (input.phaiThuQuaHan368 * 10000n) / input.daNghiemThu368 : null;
    const text = ratio === null ? 'Có nợ phải thu quá hạn.' : `Phải thu quá hạn bằng ${pct(Number(ratio))} giá trị đã nghiệm thu.`;
    const over = (bp: number) => ratio === null || ratio >= BigInt(bp);
    marks.push(over(cfg.noQuaHanDoPhanVan) ? 'DO' : over(cfg.noQuaHanVangPhanVan) ? 'VANG' : 'XANH');
    reasons.push(text);
  } else {
    marks.push('XANH');
    reasons.push('Không có nợ phải thu quá hạn.');
  }
  return { mau: worstColor(marks), lyDo: reasons };
}

function qualityLight(input: NonNullable<HealthInput['chatLuong']>, cfg: HealthConfig['chatLuong']): HealthLight {
  if (reached(input.ncrQuaHan, cfg.ncrQuaHanDo)) return { mau: 'DO', lyDo: [`${input.ncrQuaHan} NCR quá hạn xử lý (đang mở ${input.ncrMo}).`] };
  if (reached(input.ncrMo, cfg.ncrMoVang)) return { mau: 'VANG', lyDo: [`${input.ncrMo} NCR đang mở, chưa có NCR quá hạn.`] };
  return { mau: 'XANH', lyDo: [input.ncrMo > 0 ? `${input.ncrMo} NCR đang mở, trong ngưỡng cho phép.` : 'Không có NCR đang mở.'] };
}

function safetyLight(input: NonNullable<HealthInput['anToan']>, cfg: HealthConfig['anToan']): HealthLight {
  if (reached(input.suCoNghiemTrong, cfg.suCoNghiemTrongDo)) return { mau: 'DO', lyDo: [`${input.suCoNghiemTrong} tai nạn lao động hoặc sự cố mức nghiêm trọng trở lên trong ${cfg.soNgayXet} ngày gần nhất.`] };
  if (reached(input.suCoMo, cfg.suCoMoVang)) return { mau: 'VANG', lyDo: [`${input.suCoMo} sự cố an toàn chưa đóng.`] };
  return { mau: 'XANH', lyDo: [input.suCoMo > 0 ? `${input.suCoMo} sự cố chưa đóng, trong ngưỡng cho phép.` : `Không có sự cố chưa đóng, không có sự cố nghiêm trọng trong ${cfg.soNgayXet} ngày.`] };
}

const PART_NAMES = { tienDo: 'Tiến độ', tien: 'Tiền', chatLuong: 'Chất lượng', anToan: 'An toàn' } as const;

/** Đèn tổng = màu xấu nhất trong các đèn thành phần người xem được thấy; lý do là lý do của các đèn vàng, đỏ. */
export function projectHealth(input: HealthInput, cfg: HealthConfig): ProjectHealth {
  const parts = {
    tienDo: progressLight(input.tienDo, cfg.tienDo),
    tien: input.tien ? moneyLight(input.tien, cfg.tien) : null,
    chatLuong: input.chatLuong ? qualityLight(input.chatLuong, cfg.chatLuong) : null,
    anToan: input.anToan ? safetyLight(input.anToan, cfg.anToan) : null,
  };
  const seen = (Object.keys(parts) as (keyof typeof parts)[]).filter((k) => parts[k] !== null).map((k) => [k, parts[k]!] as const);
  const mau = worstColor(seen.map(([, light]) => light.mau));
  const lyDo =
    mau === 'XANH'
      ? ['Các mặt đang theo dõi đều ổn.']
      : mau === 'CHUA_RO'
        ? ['Chưa đủ số liệu để đánh giá.']
        : seen.filter(([, l]) => l.mau === 'DO' || l.mau === 'VANG').flatMap(([k, l]) => l.lyDo.map((r) => `${PART_NAMES[k]}: ${r}`));
  return { tong: { mau, lyDo }, ...parts };
}

export type HealthCount = Record<HealthColor, number>;

/** Đếm số dự án theo màu đèn tổng (cho dải đèn ở đầu Tổng quan và từng tỉnh). */
export function countHealth(lights: readonly HealthColor[]): HealthCount {
  const out: HealthCount = { XANH: 0, VANG: 0, DO: 0, CHUA_RO: 0 };
  for (const c of lights) out[c] += 1;
  return out;
}

const OPEN_NCR = ['MO', 'DA_SUA'] as const;
const OPEN_EVENT = ['MOI', 'DA_TIEP_NHAN', 'DANG_DIEU_TRA', 'CHO_DUYET_KET_LUAN'] as const;
const SERIOUS = ['NGHIEM_TRONG', 'RAT_NGHIEM_TRONG'] as const;

/**
 * Số NCR, sự cố của một dự án cho đèn chất lượng, an toàn — null khi người xem không có quyền xem phân hệ đó ở dự án.
 * NCR đang mở: tồn tại ở trạng thái Mở hoặc Đã sửa (chờ kiểm lại). Quá hạn: còn Mở và đã qua hạn xử lý.
 * Sự cố: chưa đóng = chưa ĐÓNG, chưa HỦY; nghiêm trọng = tai nạn lao động hoặc mức Nghiêm trọng, Rất nghiêm trọng, xảy ra trong số ngày xét.
 */
export async function qualitySafetyInput(scoped: ScopedPrisma, me: UserContext, projectId: string, at: Date, cfg: HealthConfig): Promise<Pick<HealthInput, 'chatLuong' | 'anToan'>> {
  return (await qualitySafetyInputs(scoped, me, [projectId], at, cfg)).get(projectId)!;
}

/**
 * RS-2312c: như `qualitySafetyInput` cho nhiều dự án — đọc NCR và sự cố của cả danh sách một lần rồi đếm theo từng dự án bằng đúng các
 * điều kiện trước đây (NCR mở: vấn đề hiện trường trạng thái MO, DA_SUA; quá hạn: MO và hạn trước ngày xem; sự cố mở: trạng thái mở, xảy ra
 * đến hết ngày xem; nghiêm trọng: không hủy, xảy ra trong số ngày xét, là tai nạn lao động hoặc mức nghiêm trọng trở lên).
 */
export async function qualitySafetyInputs(scoped: ScopedPrisma, me: UserContext, projectIds: readonly string[], at: Date, cfg: HealthConfig): Promise<Map<string, Pick<HealthInput, 'chatLuong' | 'anToan'>>> {
  const internal = !me.external;
  const ids = [...new Set(projectIds)];
  const qualityIds = internal ? ids.filter((id) => can(me, 'CHAT_LUONG_XEM', id)) : [];
  const safetyIds = internal ? ids.filter((id) => can(me, 'AN_TOAN_XEM', id)) : [];
  const day = startOfDay(at);
  const since = new Date(day.getTime() - (cfg.anToan.soNgayXet - 1) * 86_400_000);
  const end = new Date(day.getTime() + 86_400_000);
  const ncrs = qualityIds.length ? await scoped.nonConformance.findMany({ where: { projectId: { in: qualityIds }, siteIssue: { status: { in: [...OPEN_NCR] } } }, select: { projectId: true, siteIssue: { select: { status: true, dueDate: true } } } }) : [];
  // Mọi trạng thái mở đều khác HUY nên một lần đọc "không hủy, xảy ra trước hết ngày xem" đủ cho cả hai số.
  const events = safetyIds.length ? await scoped.safetyEvent.findMany({ where: { projectId: { in: safetyIds }, status: { not: 'HUY' }, occurredAt: { lt: end } }, select: { projectId: true, status: true, occurredAt: true, kind: true, severity: true } }) : [];
  const openEvent: readonly string[] = OPEN_EVENT;
  const serious: readonly string[] = SERIOUS;
  const out = new Map<string, Pick<HealthInput, 'chatLuong' | 'anToan'>>();
  for (const id of ids) {
    let chatLuong: HealthInput['chatLuong'] = null;
    if (qualityIds.includes(id)) {
      const own = ncrs.filter((n) => n.projectId === id);
      chatLuong = { ncrMo: own.length, ncrQuaHan: own.filter((n) => n.siteIssue.status === 'MO' && n.siteIssue.dueDate < day).length };
    }
    let anToan: HealthInput['anToan'] = null;
    if (safetyIds.includes(id)) {
      const own = events.filter((e) => e.projectId === id);
      anToan = {
        suCoMo: own.filter((e) => openEvent.includes(e.status)).length,
        suCoNghiemTrong: own.filter((e) => e.occurredAt >= since && (e.kind === 'TAI_NAN_LAO_DONG' || serious.includes(e.severity))).length,
      };
    }
    out.set(id, { chatLuong, anToan });
  }
  return out;
}

function startOfDay(d: Date): Date {
  return new Date(`${d.toISOString().slice(0, 10)}T00:00:00.000Z`);
}
