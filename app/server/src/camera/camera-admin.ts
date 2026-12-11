// M24-8 (docs/57 mục 4.5, 4.9, 6.2; PL-17, PL-18, PL-44, PL-70 — CHUA-DOI-CHIEU): hàm thuần cho màn hình Quản trị → Camera.
// - Cảnh báo pháp lý theo dự án: thiếu hồ sơ đánh giá tác động (PL-44), thiếu thông báo người lao động, quy chế, biển báo (PL-70).
//   Mọi cảnh báo mức CANH_BAO (vàng), KHÔNG chặn bật camera; quy tắc pháp lý của M24 không có mức CHAN.
// - Độ chính xác: bảng theo camera × loại cảnh báo × mô hình. M24-5: số xác nhận, báo sai lấy từ quan sát an toàn M23 của sự kiện đầu;
//   tỷ lệ báo sai = báo sai / (xác nhận + báo sai), chưa có lượt nào được xử lý thì null (không đặt ra số).

export const CAMERA_SAFETY_KINDS = ['KHONG_MU', 'KHONG_AO_PHAN_QUANG', 'VAO_VUNG_CAM', 'NGUOI_NGOAI_GIO', 'KHOI_LUA'] as const;

export interface LegalState {
  dpiaDate: string | null;
  dpiaFiles: number;
  workerNoticeDate: string | null;
  regulationRef: string | null;
  regulationFiles: number;
  signageConfirmed: boolean;
}

export interface LegalWarning {
  ma: 'PL-44' | 'PL-70';
  muc: 'CANH_BAO';
  noiDung: string;
}

/** Cảnh báo vàng khi thiếu hồ sơ. Dự án chưa có dòng hồ sơ nào thì coi như thiếu tất cả. */
export function legalWarnings(state: LegalState | null): LegalWarning[] {
  const s: LegalState = state ?? { dpiaDate: null, dpiaFiles: 0, workerNoticeDate: null, regulationRef: null, regulationFiles: 0, signageConfirmed: false };
  const out: LegalWarning[] = [];
  if (!s.dpiaDate || s.dpiaFiles === 0) {
    out.push({ ma: 'PL-44', muc: 'CANH_BAO', noiDung: 'Chưa có hồ sơ đánh giá tác động xử lý dữ liệu cá nhân (cần ngày lập và tệp hồ sơ do pháp chế 368 lập).' });
  }
  if (!s.workerNoticeDate) out.push({ ma: 'PL-70', muc: 'CANH_BAO', noiDung: 'Chưa ghi ngày thông báo cho người lao động về việc giám sát bằng camera.' });
  if (!s.regulationRef && s.regulationFiles === 0) out.push({ ma: 'PL-70', muc: 'CANH_BAO', noiDung: 'Chưa có nội quy hoặc quy chế về giám sát bằng camera.' });
  if (!s.signageConfirmed) out.push({ ma: 'PL-70', muc: 'CANH_BAO', noiDung: 'Chưa xác nhận đã đặt biển báo khu vực có camera.' });
  return out;
}

export interface AccuracyEvent {
  cameraId: string;
  kind: string;
  modelName: string | null;
  modelVersion: string | null;
  confidenceBp: number | null;
  status: string;
  occurrenceCount: number;
  /** M24-5: trạng thái quan sát M23 của sự kiện (CHO_XAC_NHAN, XAC_NHAN, BAO_SAI) hoặc null khi chưa chuyển. */
  observationStatus?: string | null;
}

export interface AccuracyRow {
  cameraId: string;
  loai: string;
  moHinh: string;
  soCanhBao: number;
  soLanPhatHien: number;
  doTinCayTrungBinhBp: number | null;
  daChuyenM23: number;
  /** M24-5: số cảnh báo người phụ trách đã xác nhận / báo sai ở M23. */
  soXacNhan: number;
  soBaoSai: number;
  /** Báo sai / (xác nhận + báo sai), phần vạn, làm tròn xuống; chưa có lượt nào được xử lý thì null. */
  tyLeBaoSaiBp: number | null;
}

export const modelLabel = (name: string | null, version: string | null): string => (name ? (version ? `${name} ${version}` : name) : 'Không khai báo mô hình');

/** Gom các cảnh báo an toàn (sự kiện đầu của mỗi nhóm gộp, không tính sự kiện bị bỏ qua) theo camera × loại × mô hình. */
export function accuracyRows(events: readonly AccuracyEvent[]): AccuracyRow[] {
  const groups = new Map<string, AccuracyRow & { sumConf: number; nConf: number }>();
  for (const e of events) {
    if (!(CAMERA_SAFETY_KINDS as readonly string[]).includes(e.kind) || e.status === 'BO_QUA') continue;
    const moHinh = modelLabel(e.modelName, e.modelVersion);
    const key = `${e.cameraId}|${e.kind}|${moHinh}`;
    let g = groups.get(key);
    if (!g) {
      g = { cameraId: e.cameraId, loai: e.kind, moHinh, soCanhBao: 0, soLanPhatHien: 0, doTinCayTrungBinhBp: null, daChuyenM23: 0, soXacNhan: 0, soBaoSai: 0, tyLeBaoSaiBp: null, sumConf: 0, nConf: 0 };
      groups.set(key, g);
    }
    g.soCanhBao++;
    g.soLanPhatHien += Math.max(1, e.occurrenceCount);
    if (e.status === 'DA_CHUYEN_M23') g.daChuyenM23++;
    if (e.observationStatus === 'XAC_NHAN') g.soXacNhan++;
    if (e.observationStatus === 'BAO_SAI') g.soBaoSai++;
    if (e.confidenceBp !== null) {
      g.sumConf += e.confidenceBp;
      g.nConf++;
    }
  }
  return [...groups.values()]
    .map(({ sumConf, nConf, ...g }) => {
      const decided = g.soXacNhan + g.soBaoSai;
      return { ...g, doTinCayTrungBinhBp: nConf ? Math.floor(sumConf / nConf) : null, tyLeBaoSaiBp: decided ? Math.floor((g.soBaoSai * 10_000) / decided) : null };
    })
    .sort((a, b) => a.cameraId.localeCompare(b.cameraId) || a.loai.localeCompare(b.loai) || a.moHinh.localeCompare(b.moHinh));
}
