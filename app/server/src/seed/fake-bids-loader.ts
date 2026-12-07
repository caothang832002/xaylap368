// GD-10 (docs/60 mục 15.6): nạp 10 cơ hội dự thầu GIẢ LẬP (data/gia-lap/co-hoi-du-thau.json) cho phễu cơ hội → nộp → trúng → ký của
// Tổng quan. Đi qua đúng API M17-2 bằng đúng vai trò: phòng kế hoạch (toàn công ty) lập, trình quyết định tham gia, lưu hồ sơ nộp, ghi
// kết quả; ban giám đốc duyệt quyết định tham gia và chuyển gói trúng thành dự án. Không có thông tin thật; tệp hồ sơ nộp là văn bản ghi
// "tài liệu giả lập". Cần bộ công ty giả lập (tài khoản kehoach.dauthau.gialap, tgd.cty.gialap và chủ đầu tư GLC-CDT-xx).
// Chạy lại: cơ hội đầu tiên của tệp đã có thì bỏ qua cả bộ.
import type { ApiClient } from './fake-data-loader.js';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export type BidEndState = 'THEO_DOI' | 'CHO_QUYET_DINH' | 'THAM_GIA' | 'DA_NOP' | 'TRUNG' | 'TRUOT';

export interface BidLoadOptions {
  today: Date;
  /** Hậu tố mã và tên đăng nhập (kiểm thử dùng để không trùng dữ liệu bài khác); máy chạy thử để trống. */
  suffix: string;
  password: string;
  adminToken: string;
}

export interface BidLoadResult {
  boQua: boolean;
  lyDoBoQua: string | null;
  coHoi: Record<string, string>;
  theoTrangThai: Record<string, number>;
  duAnDaChuyen: string[];
}

const DAY_MS = 86_400_000;

/** Ngày "HOM_NAY±n" theo ngày nạp (giờ UTC của máy, giống các bộ giả lập khác); ngày cụ thể giữ nguyên. */
export function bidDay(value: string, today: Date): string {
  const m = /^HOM_NAY([+-]\d+)?$/.exec(value);
  if (!m) return value;
  const base = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return new Date(base + Number(m[1] ?? 0) * DAY_MS).toISOString().slice(0, 10);
}

/** Hạn nộp 09:00 giờ Việt Nam (02:00 UTC) của ngày đã tính. */
export function bidDeadline(value: string, today: Date): string {
  return `${bidDay(value, today)}T02:00:00.000Z`;
}

/** Các bước API cần đi qua để tới trạng thái cuối (dùng cả cho kiểm thử thuần). */
export function bidSteps(end: BidEndState): ('TRINH' | 'DUYET' | 'NOP' | 'KET_QUA')[] {
  const order: Record<BidEndState, number> = { THEO_DOI: 0, CHO_QUYET_DINH: 1, THAM_GIA: 2, DA_NOP: 3, TRUNG: 4, TRUOT: 4 };
  return (['TRINH', 'DUYET', 'NOP', 'KET_QUA'] as const).slice(0, order[end]);
}

export async function loadBidOpportunities(api: ApiClient, opts: BidLoadOptions, data: Json): Promise<BidLoadResult> {
  const sfx = opts.suffix;
  const result: BidLoadResult = { boQua: false, lyDoBoQua: null, coHoi: {}, theoTrangThai: {}, duAnDaChuyen: [] };
  const planner = await api.login(`${data.taiKhoan.lap}${sfx}`, opts.password);
  const existing = (await api.call('GET', '/dau-thau/co-hoi', {}, planner)) as { ma: string }[];
  const first = `${data.coHoi[0].ma}${sfx}`;
  if (existing.some((o) => o.ma === first)) return { ...result, boQua: true, lyDoBoQua: `cơ hội ${first} đã có` };

  const board = await api.login(`${data.taiKhoan.duyet}${sfx}`, opts.password);
  const partners = (await api.call('GET', '/doi-tac', {}, opts.adminToken)) as { id: string; code: string }[];
  const partnerId = (code: string) => {
    const found = partners.find((p) => p.code === `${code}${sfx}`);
    if (!found) throw new Error(`Chưa có chủ đầu tư giả lập ${code}${sfx} (cần nạp bộ công ty giả lập trước).`);
    return found.id;
  };

  for (const c of data.coHoi as Json[]) {
    const deadline = bidDeadline(c.hanNop, opts.today);
    const created = await api.call('POST', '/dau-thau/co-hoi', {
      ma: `${c.ma}${sfx}`, tenGoiThau: c.tenGoiThau, tenDuAn: c.tenDuAn, benMoiThauId: partnerId(c.benMoiThau), nguonTin: 'Hệ thống mạng đấu thầu (giả lập)',
      nguonVon: c.nguonVon, hinhThucLuaChon: 'Đấu thầu rộng rãi', loaiHopDong: 'Đơn giá cố định', giaGoiThau: c.giaGoiThau,
      ngayPhatHanh: new Date(Date.parse(`${bidDay(c.hanNop, opts.today)}T00:00:00.000Z`) - 20 * DAY_MS).toISOString().slice(0, 10), // phát hành 20 ngày trước hạn nộp
      hanNop: deadline, hieuLucHoSoNgay: 120,
    }, planner);
    result.coHoi[c.ma] = created.id;
    const end = c.ketThuc as BidEndState;
    for (const step of bidSteps(end)) {
      if (step === 'TRINH') await api.call('POST', `/dau-thau/co-hoi/${created.id}/trinh-quyet-dinh`, { ghiChu: 'Đề nghị tham gia (giả lập)' }, planner);
      else if (step === 'DUYET') await api.call('POST', `/dau-thau/co-hoi/${created.id}/quyet-dinh`, { quyetDinh: 'DUYET', yKien: 'Đồng ý tham gia (giả lập)' }, board);
      else if (step === 'NOP') {
        if (!api.upload) throw new Error('Bộ nạp cần API gửi tệp để lưu hồ sơ nộp.');
        const nopLuc = new Date(Date.parse(deadline) - 3 * 3_600_000).toISOString(); // 3 giờ trước hạn nộp
        await api.upload(`/dau-thau/co-hoi/${created.id}/ho-so-nop`, { nopLuc, giaDuThau: c.giaDuThau, phuongAn: 'Phương án chính (giả lập)', bienNhan: 'Biên nhận nộp hồ sơ giả lập' }, {
          name: `ho-so-du-thau-${c.ma}.txt`, type: 'text/plain', content: `Hồ sơ dự thầu ${c.ma} — tài liệu giả lập, không phải hồ sơ thật.`,
        }, planner);
      } else {
        await api.call('POST', `/dau-thau/co-hoi/${created.id}/ket-qua`, {
          ketQua: end, ngayQuyetDinh: bidDay(c.ngayKetQua, opts.today),
          ...(end === 'TRUNG' ? { giaTrung: c.giaTrung } : { nhomLyDo: c.nhomLyDo, nhaThauTrung: c.nhaThauTrung ?? null, giaNhaThauTrung: c.giaNhaThauTrung ?? null }),
          ghiChu: 'Kết quả giả lập',
        }, planner);
      }
    }
    if (end === 'TRUNG' && c.chuyenDuAn) {
      const converted = await api.call('POST', `/dau-thau/co-hoi/${created.id}/chuyen-du-an`, { maDuAn: `${c.chuyenDuAn.maDuAn}${sfx}`, soHopDong: `${c.chuyenDuAn.soHopDong}${sfx}` }, board);
      result.duAnDaChuyen.push(converted.duAn.id);
    }
    result.theoTrangThai[end] = (result.theoTrangThai[end] ?? 0) + 1;
  }
  return result;
}
