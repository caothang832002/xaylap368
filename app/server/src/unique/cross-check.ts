// docs/72 — soi ngày tháng hồ sơ với nhật ký, thời tiết, chấm công vị trí và vé giao.
// PL-81 — CHUA-DOI-CHIEU: Nghị định 207/2026 được đề xuất là căn cứ "hồ sơ phải khớp thời gian thực tế",
// nhưng chưa xác định số điều và chưa có bản gốc trong docs/van-ban-goc/. Chỉ CẢNH BÁO, không chặn trình hồ sơ.
// Cần luật sư và phòng kỹ thuật 368 duyệt danh sách quy tắc trước khi coi là danh mục kiểm tra chính thức.

export const CROSS_CHECK_LEGAL_NOTE =
  'Đối chiếu ngày theo quy tắc vận hành trong docs/72 (PL-81). CHUA-DOI-CHIEU: chưa ghi số điều Nghị định 207/2026. Chỉ cảnh báo, không chặn. Cần luật sư xem lại.';

export type CrossLevel = 'DO' | 'VANG';
export type CrossCode = 'KHONG_CO_NHAT_KY' | 'THI_NGHIEM_SAU_NGHIEM_THU' | 'DO_BE_TONG_NGAY_MUA' | 'NGUOI_KY_KHONG_CO_MAT' | 'NGHIEM_THU_CHUA_CO_VE_GIAO';

export interface CrossFinding {
  ma: CrossCode;
  muc: CrossLevel;
  ngay: string;
  moTa: string;
  chungTuId: string;
  chungTuSo: string | null;
}

export interface CrossRecord {
  id: string;
  so: string;
  ngay: string;
  daHuy: boolean;
  laNhap: boolean;
  hangMucId: string | null;
  laLopVatLieu: boolean;
  /** Người tự ký trên phần mềm (không phải người trong công ty ghi nhận chữ ký hộ bên ngoài). */
  nguoiTuKy: { userId: string; ten: string }[];
}

export interface CrossDiary {
  id: string;
  ngay: string;
  thoiTiet: string;
  doBeTong: boolean;
}

export interface CrossTest {
  id: string;
  so: string;
  ngay: string;
  hangMucId: string | null;
}

export interface CrossPresence {
  ngay: string;
  userId: string;
}

export interface CrossCheckInput {
  bienBan: readonly CrossRecord[];
  nhatKy: readonly CrossDiary[];
  thiNghiem: readonly CrossTest[];
  coMat: readonly CrossPresence[];
  /** Dự án đã có ít nhất một lần chấm công vị trí. Chưa có thì không kết luận ai vắng mặt. */
  coChamCongViTri: boolean;
  /** Ngày có phiếu giao hoặc vé giao bê tông (đã xác nhận hoặc đã xuất, chưa hủy). */
  ngayCoGiao: readonly string[];
}

const HEAVY_RAIN = /mưa rất to|mưa to|mưa lớn|mưa rào|dông|mưa đá/iu;
const NEGATED_RAIN = /(?:không có|không|chưa|chẳng)\s+(?:mưa rất to|mưa to|mưa lớn|mưa rào|mưa đá|dông)/giu;
const CONCRETE = /đổ\s+bê\s*tông|đổ\s+bt(?![\p{L}\d])/iu;

/** "không mưa to" không tính là mưa. Câu còn chỗ mưa thật (sau khi bỏ cụm phủ định) thì vẫn tính. */
export function isHeavyRainText(text: string): boolean {
  return HEAVY_RAIN.test(text.replace(NEGATED_RAIN, ' '));
}

export function isConcretePour(text: string): boolean {
  return CONCRETE.test(text);
}

export function isMaterialLayer(text: string): boolean {
  return /lớp|cấp phối|bê tông|thảm|nhựa|đá dăm/iu.test(text);
}

function push(list: CrossFinding[], finding: CrossFinding) {
  list.push(finding);
}

/** So các mốc ngày. Không đọc cơ sở dữ liệu. */
export function crossCheck(input: CrossCheckInput): { phatHien: CrossFinding[]; ghiChu: string[] } {
  const phatHien: CrossFinding[] = [];
  const ghiChu: string[] = [CROSS_CHECK_LEGAL_NOTE];
  const diaryDays = new Set(input.nhatKy.map((row) => row.ngay));
  const present = new Set(input.coMat.map((row) => `${row.ngay}:${row.userId}`));
  const deliveries = [...input.ngayCoGiao].sort();

  if (!input.coChamCongViTri) {
    ghiChu.push('Chưa có chấm công theo vị trí nên chưa đối chiếu người ký có mặt ở công trường hay không.');
  }

  for (const record of input.bienBan) {
    if (record.daHuy) continue;
    const level: CrossLevel = record.laNhap ? 'VANG' : 'DO';
    if (!diaryDays.has(record.ngay)) {
      push(phatHien, {
        ma: 'KHONG_CO_NHAT_KY',
        muc: level,
        ngay: record.ngay,
        moTa: `Biên bản ${record.so} ngày ${record.ngay} nhưng không có nhật ký ngày đó.`,
        chungTuId: record.id,
        chungTuSo: record.so,
      });
    }
    if (input.coChamCongViTri) {
      for (const signer of record.nguoiTuKy) {
        if (present.has(`${record.ngay}:${signer.userId}`)) continue;
        push(phatHien, {
          ma: 'NGUOI_KY_KHONG_CO_MAT',
          muc: level,
          ngay: record.ngay,
          moTa: `${signer.ten} ký biên bản ${record.so} nhưng không có lần chấm vào trong phạm vi công trường ngày ${record.ngay}.`,
          chungTuId: record.id,
          chungTuSo: record.so,
        });
      }
    }
    if (record.laLopVatLieu && !deliveries.some((day) => day <= record.ngay)) {
      push(phatHien, {
        ma: 'NGHIEM_THU_CHUA_CO_VE_GIAO',
        muc: 'VANG',
        ngay: record.ngay,
        moTa: `Biên bản ${record.so} giống nghiệm thu lớp vật liệu nhưng chưa thấy phiếu giao hoặc vé giao nào đến ngày ${record.ngay}. Cần người kiểm tra — máy không tự kết luận thiếu vé của đúng loại vật liệu.`,
        chungTuId: record.id,
        chungTuSo: record.so,
      });
    }
    for (const test of input.thiNghiem) {
      if (!record.hangMucId || test.hangMucId !== record.hangMucId) continue;
      if (test.ngay <= record.ngay) continue;
      push(phatHien, {
        ma: 'THI_NGHIEM_SAU_NGHIEM_THU',
        muc: level,
        ngay: record.ngay,
        moTa: `Phiếu thí nghiệm ${test.so} ngày ${test.ngay} sau ngày nghiệm thu ${record.so} (${record.ngay}) cùng hạng mục.`,
        chungTuId: record.id,
        chungTuSo: record.so,
      });
    }
  }

  for (const diary of input.nhatKy) {
    if (!diary.doBeTong || !isHeavyRainText(diary.thoiTiet)) continue;
    push(phatHien, {
      ma: 'DO_BE_TONG_NGAY_MUA',
      muc: 'DO',
      ngay: diary.ngay,
      moTa: `Nhật ký ngày ${diary.ngay} ghi đổ bê tông trong lúc thời tiết là mưa to, mưa rào hoặc dông (${diary.thoiTiet}).`,
      chungTuId: diary.id,
      chungTuSo: null,
    });
  }

  return { phatHien, ghiChu };
}
