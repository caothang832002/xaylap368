// M31-9 (docs/64 mục 3.6, 4.6, 6.4, 6.7; kiểm thử M31 số 10, 15 — phần giao diện): kiểu dữ liệu, nhãn và hàm thuần của màn hình
// đánh giá nhà thầu phụ. QUY CHẾ NỘI BỘ CỦA 368, không phải quy định pháp luật. Giao diện không tự tính điểm, không tự chia lại trọng số,
// không tự xếp loại: mọi số do máy chủ trả (M31-8); ở đây chỉ định dạng, dựng nội dung gửi lên và vẽ xu hướng.

export const EVAL_STATUS_LABELS: Record<string, string> = { NHAP: 'Nháp', CHO_DUYET: 'Chờ duyệt', DA_DUYET: 'Đã duyệt', TRA_LAI: 'Bị trả lại' };
export const EVAL_STATUS_TONES: Record<string, 'nhap' | 'cho' | 'dat' | 'loi'> = { NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'dat', TRA_LAI: 'loi' };
export const EVAL_TYPE_LABELS: Record<string, string> = { DINH_KY: 'Định kỳ', KET_THUC_HOP_DONG: 'Khi kết thúc hợp đồng' };
export const RECOMMENDATION_LABELS: Record<string, string> = {
  TIEP_TUC_HOP_TAC: 'Tiếp tục hợp tác',
  HOP_TAC_CO_DIEU_KIEN: 'Hợp tác có điều kiện',
  HAN_CHE: 'Hạn chế hợp tác',
  KHONG_HOP_TAC: 'Không hợp tác',
};
export const CRITERION_GROUP_LABELS: Record<string, string> = { CHAT_LUONG: 'Chất lượng', TIEN_DO: 'Tiến độ', AN_TOAN: 'An toàn', HO_SO: 'Hồ sơ', KHAC: 'Khác' };
export const CRITERION_KIND_LABELS: Record<string, string> = { TU_DONG: 'Tự động', NHAP_TAY: 'Nhập tay' };
export const PERIOD_LABELS: Record<string, string> = { QUY: 'Theo quý', THANG: 'Theo tháng', NAM: 'Theo năm' };
export const INDICATOR_LABELS: Record<string, string> = { NCR_DIEM: 'NCR (chất lượng)', MOC_TRE_DIEM: 'Mốc trễ (tiến độ)', AN_TOAN_DIEM: 'An toàn' };
/** Các số đếm của từng chỉ số — khớp máy chủ (INDICATOR_COUNTS), dùng cho bảng hệ số quy đổi. */
export const INDICATOR_COUNTS: Record<string, readonly string[]> = {
  NCR_DIEM: ['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG', 'QUA_HAN', 'TRA_LAI'],
  MOC_TRE_DIEM: ['SO_MOC_TRE', 'SO_NGAY_TRE'],
  AN_TOAN_DIEM: ['TON_TAI_AN_TOAN', 'SU_CO'],
};
export const COUNT_LABELS: Record<string, string> = {
  NHE: 'NCR nhẹ',
  TRUNG_BINH: 'NCR trung bình',
  NGHIEM_TRONG: 'NCR nghiêm trọng',
  QUA_HAN: 'NCR quá hạn chưa đóng',
  TRA_LAI: 'lần bị trả lại',
  SO_MOC_TRE: 'mốc trễ',
  SO_NGAY_TRE: 'ngày trễ',
  TON_TAI_AN_TOAN: 'tồn tại an toàn',
  SU_CO: 'sự cố từ mức trung bình',
};
export const RECORD_KIND_LABELS: Record<string, string> = { NCR: 'NCR', MOC_HOP_DONG: 'Mốc hợp đồng', TON_TAI: 'Tồn tại', SU_CO: 'Sự cố' };

export const NOTE_INTERNAL = 'Quy chế đánh giá do 368 đặt, không phải quy định pháp luật. Bộ tiêu chí mặc định do phần mềm đặt để chạy thử — 368 sửa ở Quản trị → Đánh giá thầu phụ. Kết quả không tự ảnh hưởng thanh toán, tiền giữ lại hay bảo lãnh.';

export interface EvalSummary {
  id: string;
  duAnId: string;
  hopDongId: string;
  soHopDong: string | null;
  doiTacId: string;
  loai: string;
  ky: string | null;
  tuNgay: string | null;
  denNgay: string | null;
  phienBanCauHinh: number;
  trangThai: string;
  diemTong: string | null;
  xepLoai: string | null;
  nhanXet: string | null;
  deXuat: string | null;
  tuDong: boolean;
  lyDoTraLai: string | null;
  nguoiLapId: string | null;
  nguoiTrinhId: string | null;
}

export interface EvalLine {
  id: string;
  ma: string;
  ten: string;
  nhom: string;
  kieu: string;
  chiSo: string | null;
  trongSoGoc: number;
  trongSoDung: number;
  coSoLieu: boolean;
  lyDoKhongCoSoLieu: string | null;
  soDem: Record<string, number> | null;
  soBanGhi: number;
  diemMayTinh: string | null;
  diemDieuChinh: string | null;
  lyDoDieuChinh: string | null;
  biDieuChinh: boolean;
  diemNhapTay: string | null;
  diemDung: string | null;
  ghiChu: string | null;
}

export interface EvalDetail extends EvalSummary {
  tenDoiTac: string | null;
  laSoChup: boolean;
  bangXepLoai: { ten: string; tuDiem: string | null }[];
  tieuChiBiBo: { ma: string; ten: string; lyDo: string | null }[];
  coDieuChinh: boolean;
  dong: EvalLine[];
}

export interface EvalRecord {
  loai: string;
  id: string;
  so: string;
  moTa: string;
  nhom: string;
  ngay: string | null;
  mucDo?: string | null;
  soNgayTre?: number;
}

export interface EvalRecords {
  chiSo: string | null;
  laSoChup: boolean;
  soDem?: Record<string, number>;
  banGhi: EvalRecord[];
}

export interface PartnerBadgeData {
  doiTacId: string;
  chuaDanhGia: boolean;
  diem: string | null;
  xepLoai: string | null;
  soBan: number;
  ngayGanNhat: string | null;
  deXuatGanNhat: string | null;
  laLoaiThap: boolean;
  canhBao: string | null;
  batBuocLyDoKhiChonLoaiThap: boolean;
}

export interface EvalCriterion {
  ma: string;
  ten: string;
  nhom: string;
  trongSoPhanVan: number;
  kieu: string;
  chiSo?: string | null;
  quyDoi?: { heSo: Record<string, number> } | null;
}

export interface EvalConfig {
  ky: string;
  danhGiaKhiKetThuc: boolean;
  soBanGanNhat: number;
  batBuocLyDoKhiChonLoaiThap: boolean;
  tieuChi: EvalCriterion[];
  /** Điểm từ tính bằng phần trăm điểm (425 = 4,25). */
  xepLoai: { ten: string; tuDiem: number }[];
}

export interface EvalConfigVersion extends EvalConfig {
  phienBan: number;
  hieuLucTu: string;
}

export interface EvalConfigBoard {
  hienHanh: EvalConfigVersion;
  phienBan: EvalConfigVersion[];
  macDinh: EvalConfigVersion;
  ghiChu: string;
}

export interface PartnerScore extends PartnerBadgeData {
  tenDoiTac: string;
  ban: EvalSummary[];
}

/** Điểm máy chủ trả dạng "4.25" → hiển thị "4,25" (dấu phẩy như cách viết ở Việt Nam). */
export function scoreText(score: string | null | undefined): string {
  return score ? score.replace('.', ',') : '—';
}

/** Phần trăm điểm (425) → "4,25". */
export function hundredthsText(h: number): string {
  return `${Math.floor(h / 100)},${String(h % 100).padStart(2, '0')}`;
}

/** Điểm nhập "4,25" hoặc "4.25" → phần trăm điểm; sai dạng hoặc ngoài thang 1–5 → null. */
export function parseScoreInput(text: string): number | null {
  const m = /^(\d)(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  return h >= 100 && h <= 500 ? h : null;
}

/** Trọng số phần vạn → phần trăm: 3500 → "35%", 1250 → "12,5%". */
export function weightText(bp: number): string {
  const whole = Math.floor(bp / 100);
  const frac = bp % 100;
  return frac === 0 ? `${whole}%` : `${whole},${String(frac).padStart(2, '0').replace(/0$/, '')}%`;
}

/** Phần trăm người dùng gõ ("35", "12,5") → phần vạn; sai dạng → null. Chỉ thao tác chuỗi và số nguyên. */
export function parseWeightInput(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  return bp >= 1 && bp <= 10_000 ? bp : null;
}

/**
 * Màu của huy hiệu xếp loại. Có bảng xếp loại thì theo vị trí (cao nhất xanh lá, thấp nhất đỏ); không có bảng thì A–D.
 * Huy hiệu luôn có chữ xếp loại, màu chỉ là phần phụ.
 */
export function gradeTone(grade: string | null | undefined, table?: { ten: string; tuDiem: number | string | null }[]): 'dat' | 'tin' | 'cho' | 'loi' | 'nhap' {
  if (!grade) return 'nhap';
  if (table && table.length > 1) {
    const num = (v: number | string | null) => (typeof v === 'number' ? v : Number(String(v ?? '0').replace(',', '.')) * 100);
    const sorted = [...table].sort((a, b) => num(b.tuDiem) - num(a.tuDiem));
    const i = sorted.findIndex((g) => g.ten === grade);
    if (i < 0) return 'nhap';
    if (i === 0) return 'dat';
    if (i === sorted.length - 1) return 'loi';
    return i === 1 ? 'tin' : 'cho';
  }
  return ({ A: 'dat', B: 'tin', C: 'cho', D: 'loi' } as Record<string, 'dat' | 'tin' | 'cho' | 'loi'>)[grade] ?? 'nhap';
}

/** Số đếm của một dòng → "2 NCR nhẹ, 1 NCR quá hạn chưa đóng"; không có số đếm khác 0 thì "Không có". */
export function countsText(counts: Record<string, number> | null | undefined): string {
  const parts = Object.entries(counts ?? {})
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${COUNT_LABELS[k] ?? k}`);
  return parts.length ? parts.join(', ') : 'Không có';
}

export interface LineDraft {
  diemNhapTay: string;
  diemDieuChinh: string;
  lyDoDieuChinh: string;
  ghiChu: string;
}

export function lineDraft(l: EvalLine): LineDraft {
  return {
    diemNhapTay: l.diemNhapTay ? scoreText(l.diemNhapTay) : '',
    diemDieuChinh: l.diemDieuChinh ? scoreText(l.diemDieuChinh) : '',
    lyDoDieuChinh: l.lyDoDieuChinh ?? '',
    ghiChu: l.ghiChu ?? '',
  };
}

/** Lỗi nhập ở máy khách (máy chủ vẫn kiểm lại): điểm nhập tay nguyên 1–5, điều chỉnh phải có lý do. Rỗng = hợp lệ. */
export function draftProblems(lines: EvalLine[], drafts: Record<string, LineDraft>): string[] {
  const out: string[] = [];
  for (const l of lines) {
    const d = drafts[l.id];
    if (!d) continue;
    if (l.kieu === 'NHAP_TAY' && d.diemNhapTay.trim()) {
      const v = parseScoreInput(d.diemNhapTay);
      if (v === null || v % 100 !== 0) out.push(`Điểm nhập tay của "${l.ten}" phải là số nguyên từ 1 đến 5.`);
    }
    if (l.kieu === 'TU_DONG' && d.diemDieuChinh.trim()) {
      if (parseScoreInput(d.diemDieuChinh) === null) out.push(`Điểm điều chỉnh của "${l.ten}" phải từ 1 đến 5, tối đa 2 chữ số lẻ.`);
      else if (!d.lyDoDieuChinh.trim()) out.push(`Điều chỉnh điểm "${l.ten}" phải ghi lý do.`);
    }
  }
  return out;
}

/** Nội dung PUT /danh-gia-thau-phu/:id — chỉ gửi dòng khác với bản máy chủ đang giữ. */
export function editPayload(detail: EvalDetail, drafts: Record<string, LineDraft>, comment: string, recommendation: string) {
  const dong: Record<string, unknown>[] = [];
  for (const l of detail.dong) {
    const d = drafts[l.id];
    if (!d) continue;
    const before = lineDraft(l);
    if (JSON.stringify(d) === JSON.stringify(before)) continue;
    const row: Record<string, unknown> = { dongId: l.id, ghiChu: d.ghiChu.trim() || null };
    if (l.kieu === 'NHAP_TAY') row.diemNhapTay = d.diemNhapTay.trim() ? String(parseScoreInput(d.diemNhapTay)! / 100) : null;
    else {
      row.diemDieuChinh = d.diemDieuChinh.trim() ? String(parseScoreInput(d.diemDieuChinh)! / 100) : null;
      row.lyDoDieuChinh = d.lyDoDieuChinh.trim() || null;
    }
    dong.push(row);
  }
  return { nhanXet: comment.trim() || null, deXuat: recommendation || null, dong };
}

export interface TrendPoint {
  label: string;
  /** Điểm theo phần trăm điểm (100–500). */
  value: number;
  grade: string | null;
}

/** Các bản đã duyệt xếp từ cũ đến mới để vẽ xu hướng. */
export function trendPoints(rows: EvalSummary[]): TrendPoint[] {
  return rows
    .filter((r) => r.trangThai === 'DA_DUYET' && r.diemTong)
    .sort((a, b) => (a.denNgay ?? '').localeCompare(b.denNgay ?? ''))
    .map((r) => ({
      label: r.ky ?? (r.denNgay ? r.denNgay.slice(0, 7) : 'Kết thúc'),
      value: Math.round(Number(r.diemTong) * 100),
      grade: r.xepLoai,
    }));
}

/** Lỗi của cấu hình ở máy khách (máy chủ kiểm đầy đủ hơn): tổng trọng số, mã trùng, bảng xếp loại. */
export function configProblems(c: EvalConfig): string[] {
  const out: string[] = [];
  const total = c.tieuChi.reduce((s, t) => s + t.trongSoPhanVan, 0);
  if (total !== 10_000) out.push(`Tổng trọng số phải bằng 100%, hiện là ${weightText(total)}.`);
  if (c.tieuChi.some((t) => !t.ma.trim() || !t.ten.trim())) out.push('Mỗi tiêu chí phải có mã và tên.');
  if (new Set(c.tieuChi.map((t) => t.ma.trim().toUpperCase())).size !== c.tieuChi.length) out.push('Mã các tiêu chí không được trùng nhau.');
  if (c.tieuChi.some((t) => t.kieu === 'TU_DONG' && !t.chiSo)) out.push('Tiêu chí tự động phải chọn chỉ số.');
  if (c.xepLoai.some((x) => !x.ten.trim())) out.push('Mỗi xếp loại phải có tên.');
  if (new Set(c.xepLoai.map((x) => x.ten.trim().toUpperCase())).size !== c.xepLoai.length) out.push('Tên các xếp loại không được trùng nhau.');
  if (new Set(c.xepLoai.map((x) => x.tuDiem)).size !== c.xepLoai.length) out.push('Điểm từ của các xếp loại không được trùng nhau.');
  if (c.xepLoai.length && Math.min(...c.xepLoai.map((x) => x.tuDiem)) > 100) out.push('Xếp loại thấp nhất phải có điểm từ không quá 1,00 để mọi điểm đều có xếp loại.');
  return out;
}

export function cloneConfig(c: EvalConfig): EvalConfig {
  return {
    ky: c.ky,
    danhGiaKhiKetThuc: c.danhGiaKhiKetThuc,
    soBanGanNhat: c.soBanGanNhat,
    batBuocLyDoKhiChonLoaiThap: c.batBuocLyDoKhiChonLoaiThap,
    tieuChi: c.tieuChi.map((t) => ({ ma: t.ma, ten: t.ten, nhom: t.nhom, trongSoPhanVan: t.trongSoPhanVan, kieu: t.kieu, chiSo: t.chiSo ?? null, quyDoi: t.quyDoi ? { heSo: { ...t.quyDoi.heSo } } : null })),
    xepLoai: c.xepLoai.map((x) => ({ ten: x.ten, tuDiem: x.tuDiem })),
  };
}

/** Nội dung PUT /cau-hinh/danh-gia-thau-phu: tiêu chí nhập tay không có chỉ số, hệ số quy đổi chỉ giữ khóa của chỉ số đang chọn. */
export function configPayload(c: EvalConfig, hieuLucTu: string) {
  return {
    hieuLucTu,
    ky: c.ky,
    danhGiaKhiKetThuc: c.danhGiaKhiKetThuc,
    soBanGanNhat: c.soBanGanNhat,
    batBuocLyDoKhiChonLoaiThap: c.batBuocLyDoKhiChonLoaiThap,
    tieuChi: c.tieuChi.map((t) => {
      const auto = t.kieu === 'TU_DONG';
      const keys = auto && t.chiSo ? INDICATOR_COUNTS[t.chiSo] ?? [] : [];
      return {
        ma: t.ma.trim(),
        ten: t.ten.trim(),
        nhom: t.nhom,
        trongSoPhanVan: t.trongSoPhanVan,
        kieu: t.kieu,
        chiSo: auto ? t.chiSo ?? null : null,
        quyDoi: auto ? { heSo: Object.fromEntries(keys.map((k) => [k, t.quyDoi?.heSo[k] ?? 0])) } : null,
      };
    }),
    xepLoai: c.xepLoai.map((x) => ({ ten: x.ten.trim(), tuDiem: x.tuDiem })),
  };
}

/** Hệ số trừ điểm người dùng gõ ("0,25", "1,5", "0") → phần trăm điểm (25, 150, 0); sai dạng hoặc quá 5 → null. */
export function parseCoefInput(text: string): number | null {
  const m = /^(\d)(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]) * 100 + Number((m[2] ?? '0').padEnd(2, '0'));
  return h <= 500 ? h : null;
}

/** Ngày hôm nay theo giờ Việt Nam (UTC+7) dạng YYYY-MM-DD — mặc định cho ngày hiệu lực của phiên bản cấu hình mới. */
export function vnTodayInput(now: Date = new Date()): string {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

export function blankCriterion(n: number): EvalCriterion {
  return { ma: `TIEU_CHI_${n}`, ten: '', nhom: 'KHAC', trongSoPhanVan: 100, kieu: 'NHAP_TAY', chiSo: null, quyDoi: null };
}
