// M19-7 (docs/52 mục 3.6, 4.7; kiểm thử M19 số 16 — phần năng lực): hàm thuần của năng lực, chứng chỉ, khoảng thiếu. Không truy cập
// cơ sở dữ liệu.
// Quyết định khi đặc tả để ngỏ (ghi lại theo docs/02):
// - Hạng chứng chỉ hành nghề: hạng I cao nhất, rồi II, III. Chứng chỉ đáp ứng "hạng tối thiểu X" khi hạng của nó bằng hoặc cao hơn X.
// - Cấp công trình: DAC_BIET cao nhất, rồi I, II, III, IV. Công trình đáp ứng "cấp tối thiểu" khi cấp bằng hoặc cao hơn; dòng không ghi
//   cấp không đáp ứng yêu cầu có cấp. Chỉ đếm dòng công trình đã làm ĐÃ XÁC NHẬN (như kho năng lực M17-1).
// - Chứng chỉ còn hạn tại ngày D: không có ngày hết hạn, hoặc ngày hết hạn ≥ D. Sắp hết hạn: còn hạn và hết hạn trong số ngày báo trước.
// - Cấp hiện tại của một năng lực = đánh giá có ngày đánh giá muộn nhất (cùng ngày thì ghi sau cùng). Chưa đánh giá = cấp 0.

export type CertificateStatus = 'CON_HAN' | 'SAP_HET_HAN' | 'HET_HAN';

const DAY_MS = 86_400_000;
const dayOf = (d: Date) => Math.floor(d.getTime() / DAY_MS);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function certificateStatus(expiry: Date | null, at: Date, warnDays: number): CertificateStatus {
  if (!expiry) return 'CON_HAN';
  const left = dayOf(expiry) - dayOf(at);
  if (left < 0) return 'HET_HAN';
  return left <= warnDays ? 'SAP_HET_HAN' : 'CON_HAN';
}

const CERT_RANK: Record<string, number> = { I: 1, II: 2, III: 3 };
const WORK_RANK: Record<string, number> = { DAC_BIET: 0, I: 1, II: 2, III: 3, IV: 4 };

/** Hạng `grade` có đáp ứng hạng tối thiểu `min` không (null min = không đòi hạng). */
export function gradeMeets(grade: string | null, min: string | null): boolean {
  if (!min) return true;
  if (!grade || !(grade in CERT_RANK) || !(min in CERT_RANK)) return false;
  return CERT_RANK[grade]! <= CERT_RANK[min]!;
}

export function workGradeMeets(grade: string | null, min: string | null): boolean {
  if (!min) return true;
  if (!grade || !(grade in WORK_RANK) || !(min in WORK_RANK)) return false;
  return WORK_RANK[grade]! <= WORK_RANK[min]!;
}

export interface AssessmentLike {
  competencyId: string;
  level: number;
  assessedOn: Date;
  createdAt: Date;
}

/** Cấp hiện tại theo năng lực (đánh giá mới nhất). */
export function currentLevels(rows: readonly AssessmentLike[]): Map<string, AssessmentLike> {
  const out = new Map<string, AssessmentLike>();
  for (const r of rows) {
    const cur = out.get(r.competencyId);
    if (!cur || r.assessedOn.getTime() > cur.assessedOn.getTime() || (r.assessedOn.getTime() === cur.assessedOn.getTime() && r.createdAt.getTime() > cur.createdAt.getTime())) out.set(r.competencyId, r);
  }
  return out;
}

export interface RequirementLike {
  id: string;
  kind: 'NANG_LUC' | 'CHUNG_CHI' | 'KINH_NGHIEM' | 'CONG_TRINH';
  competencyId: string | null;
  competencyName?: string | null;
  minLevel: number | null;
  certType: string | null;
  certTypeName?: string | null;
  minGrade: string | null;
  minMonths: number | null;
  workTypeCode: string | null;
  workGrade: string | null;
  minCount: number | null;
}

export interface ProfileLike {
  levels: Map<string, number>;
  certificates: readonly { certType: string; grade: string | null; expiryDate: Date | null }[];
  experienceMonths: number;
  history: readonly { workTypeCode: string | null; grade: string | null; confirmed: boolean }[];
}

export interface GapLine {
  yeuCauId: string;
  loai: RequirementLike['kind'];
  canCo: string;
  hienCo: string;
  moTa: string;
  nangLucId: string | null;
}

/** Khoảng thiếu của một người theo yêu cầu của chức danh tại ngày `at` (chỉ trả dòng còn thiếu). */
export function competencyGaps(requirements: readonly RequirementLike[], profile: ProfileLike, at: Date): GapLine[] {
  const out: GapLine[] = [];
  for (const r of requirements) {
    if (r.kind === 'NANG_LUC' && r.competencyId) {
      const need = r.minLevel ?? 1;
      const has = profile.levels.get(r.competencyId) ?? 0;
      if (has < need) {
        const name = r.competencyName ?? r.competencyId;
        out.push({ yeuCauId: r.id, loai: r.kind, canCo: `cấp ${need}`, hienCo: has ? `cấp ${has}` : 'chưa đánh giá', moTa: `Năng lực "${name}": cần cấp ${need}, hiện ${has ? `cấp ${has}` : 'chưa đánh giá'}.`, nangLucId: r.competencyId });
      }
    } else if (r.kind === 'CHUNG_CHI' && r.certType) {
      const same = profile.certificates.filter((c) => c.certType === r.certType);
      const valid = same.filter((c) => !c.expiryDate || dayOf(c.expiryDate) >= dayOf(at));
      const ok = valid.some((c) => gradeMeets(c.grade, r.minGrade));
      if (!ok) {
        const name = r.certTypeName ?? r.certType;
        const need = `${name}${r.minGrade ? ` hạng ${r.minGrade} trở lên` : ''} còn hạn`;
        const has = !same.length ? 'chưa có' : !valid.length ? 'đã hết hạn' : `hạng ${valid.map((c) => c.grade ?? '—').join(', ')}`;
        out.push({ yeuCauId: r.id, loai: r.kind, canCo: need, hienCo: has, moTa: `Chứng chỉ: cần ${need}, hiện ${has}.`, nangLucId: null });
      }
    } else if (r.kind === 'KINH_NGHIEM' && r.minMonths !== null) {
      if (profile.experienceMonths < r.minMonths) {
        out.push({ yeuCauId: r.id, loai: r.kind, canCo: `${r.minMonths} tháng`, hienCo: `${profile.experienceMonths} tháng`, moTa: `Kinh nghiệm: cần ${r.minMonths} tháng, hiện ${profile.experienceMonths} tháng.`, nangLucId: null });
      }
    } else if (r.kind === 'CONG_TRINH') {
      const need = r.minCount ?? 1;
      const count = profile.history.filter((h) => h.confirmed && (!r.workTypeCode || h.workTypeCode === r.workTypeCode) && workGradeMeets(h.grade, r.workGrade)).length;
      if (count < need) {
        const what = `${need} công trình${r.workTypeCode ? ` loại ${r.workTypeCode}` : ''}${r.workGrade ? ` cấp ${r.workGrade} trở lên` : ''}`;
        out.push({ yeuCauId: r.id, loai: r.kind, canCo: what, hienCo: `${count} công trình đã xác nhận`, moTa: `Công trình tương tự: cần ${what}, hiện ${count} công trình đã xác nhận.`, nangLucId: null });
      }
    }
  }
  return out;
}

/** Lỗi của một đánh giá năng lực (rỗng = hợp lệ): cấp trong khung, cấp từ ngưỡng trở lên phải có thực chứng. */
export function assessmentProblems(input: { level: number; evidenceCount: number }, competency: { levels: number; name: string }, evidenceThreshold: number): string[] {
  const out: string[] = [];
  if (!Number.isInteger(input.level) || input.level < 1 || input.level > competency.levels) out.push(`Cấp đạt phải từ 1 đến ${competency.levels} (khung của năng lực "${competency.name}").`);
  if (input.level >= evidenceThreshold && input.evidenceCount < 1) out.push(`Cấp ${input.level} trở lên (từ cấp ${evidenceThreshold}) phải có ít nhất một thực chứng.`);
  return out;
}

export const certificateDay = iso;
