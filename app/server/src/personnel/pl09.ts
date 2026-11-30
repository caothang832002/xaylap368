// PL-09 (docs/40 mục 4.9) và PL-43 (đề xuất) — kiểm tra nhân sự chủ chốt (hàm thuần).
// Tách riêng bốn thứ: hạng chứng chỉ hành nghề; hạng năng lực đảm nhận chỉ huy trưởng (đánh giá được);
// cấp/hạng yêu cầu của công trình; người trong hồ sơ dự thầu.
// Điều kiện theo hạng lấy từ quy tắc PL-09-DIEU-KIEN-HANG (bộ quy tắc pháp lý), không viết cứng.
// Phần mềm chỉ ĐỀ XUẤT cảnh báo; kết luận DAT/KHONG_DAT do người có trách nhiệm ghi.
import { checkResult, type LegalRuleRow, type RuleCheck } from '../legal/rules.js';
import { daysBetween } from '../reminders/reminders.js';

export const PL09_CODE = 'PL-09-DIEU-KIEN-HANG';

type Grade = 'I' | 'II' | 'III';
// M19-1: PHO_THONG, KHAC thêm cho hồ sơ nhân viên; xếp hạng 0 nên không bao giờ đạt điều kiện trình độ của PL-09.
type EducationLevel = 'PHO_THONG' | 'KHAC' | 'TRUNG_CAP' | 'CAO_DANG' | 'DAI_HOC' | 'THAC_SI' | 'TIEN_SI';

const GRADE_RANK: Record<Grade, number> = { I: 3, II: 2, III: 1 };
const EDUCATION_RANK: Record<EducationLevel, number> = { PHO_THONG: 0, KHAC: 0, TRUNG_CAP: 1, CAO_DANG: 2, DAI_HOC: 3, THAC_SI: 4, TIEN_SI: 5 };

export interface PersonnelFacts {
  personName: string;
  role: string;
  education: EducationLevel | null;
  experienceMonths: number | null;
  certGrade: Grade | null;
  certExpiry: Date | null;
  assessedGrade: Grade | null;
  requiredGrade: Grade | null;
  bidPersonName: string | null;
}

interface Pl09Params {
  hang: Record<Grade, { trinhDo: EducationLevel; soNamKinhNghiem: number }[]>;
  canhBaoChungChiSapHetHanNgay: number;
}

function lower(a: Grade | null, b: Grade): boolean {
  return a === null || GRADE_RANK[a] < GRADE_RANK[b];
}

function normalizeName(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi');
}

export function checkKeyPersonnel(rule: LegalRuleRow | null, p: PersonnelFacts, today: Date): RuleCheck[] {
  const checks: RuleCheck[] = [];

  // PL-43: người được giao khác người trong hồ sơ dự thầu (so sánh dữ liệu, không phải ngưỡng pháp lý).
  if (p.bidPersonName && normalizeName(p.bidPersonName) !== normalizeName(p.personName)) {
    checks.push({
      ruleCode: 'PL-43',
      rule: null,
      outcome: 'CANH_BAO',
      message: `Người được giao (${p.personName}) khác người nêu trong hồ sơ dự thầu (${p.bidPersonName}); cần chấp thuận thay đổi nhân sự.`,
    });
  }

  if (p.role !== 'CHI_HUY_TRUONG') return checks;
  if (!rule) {
    checks.push(checkResult(PL09_CODE, null, false, 'Chưa có quy tắc điều kiện chỉ huy trưởng áp dụng tại ngày này.'));
    return checks;
  }
  const params = rule.params as Pl09Params;

  if (!p.requiredGrade) {
    checks.push(checkResult(PL09_CODE, rule, true, 'Chưa nhập hạng yêu cầu của công trình, chưa đối chiếu được năng lực chỉ huy trưởng.'));
    return checks;
  }
  const required = p.requiredGrade;

  if (lower(p.certGrade, required)) {
    checks.push(checkResult(PL09_CODE, rule, true, `Hạng chứng chỉ hành nghề (${p.certGrade ?? 'chưa có'}) thấp hơn hạng yêu cầu ${required}.`, { loai: 'HANG_CHUNG_CHI' }));
  }
  if (p.assessedGrade && lower(p.assessedGrade, required)) {
    checks.push(checkResult(PL09_CODE, rule, true, `Hạng năng lực đánh giá được (${p.assessedGrade}) thấp hơn hạng yêu cầu ${required}.`, { loai: 'HANG_NANG_LUC' }));
  }

  const options = params.hang[required] ?? [];
  const months = p.experienceMonths ?? 0;
  const satisfied = options.some((o) => p.education !== null && EDUCATION_RANK[p.education] >= EDUCATION_RANK[o.trinhDo] && months >= o.soNamKinhNghiem * 12);
  if (!satisfied) {
    const need = options.map((o) => `${o.trinhDo} và ${o.soNamKinhNghiem} năm`).join(' hoặc ');
    checks.push(
      checkResult(
        PL09_CODE,
        rule,
        true,
        `Thiếu số năm kinh nghiệm hoặc trình độ cho hạng ${required}: cần ${need}; hiện có ${p.education ?? 'chưa rõ trình độ'}, ${(months / 12).toFixed(1).replace('.', ',')} năm.`,
        { loai: 'KINH_NGHIEM_TRINH_DO' },
      ),
    );
  }

  if (!p.certExpiry) {
    checks.push(checkResult(PL09_CODE, rule, true, 'Chưa có ngày hết hạn chứng chỉ hành nghề.', { loai: 'HAN_CHUNG_CHI' }));
  } else {
    const left = daysBetween(today, p.certExpiry);
    if (left < 0) {
      checks.push(checkResult(PL09_CODE, rule, true, `Chứng chỉ hành nghề đã hết hạn ${-left} ngày.`, { loai: 'HAN_CHUNG_CHI' }));
    } else if (left <= params.canhBaoChungChiSapHetHanNgay) {
      checks.push(checkResult(PL09_CODE, rule, true, `Chứng chỉ hành nghề sắp hết hạn (còn ${left} ngày).`, { loai: 'HAN_CHUNG_CHI' }));
    }
  }

  if (checks.every((c) => c.ruleCode !== PL09_CODE)) {
    checks.push(checkResult(PL09_CODE, rule, false, `Đủ điều kiện hạng ${required} theo dữ liệu đã nhập (chờ người có trách nhiệm kết luận).`));
  }
  return checks;
}
