// Rà soát 23/12: giai đoạn dự án là danh mục cấu hình (GET /cau-hinh-khoi-tao-du-an) nhưng danh sách và trang dự án hiện thẳng mã
// (CHUAN_BI, THI_CONG). Nhãn lấy tên trong danh mục; chưa tải được danh mục thì dùng tên mặc định của bốn giai đoạn có sẵn.
import { api } from '../api';
import { useLoad } from '../components/common';
import { StatusBadge } from '../components/ui';

const DEFAULT_NAMES: Readonly<Record<string, string>> = { CHUAN_BI: 'Chuẩn bị', THI_CONG: 'Thi công', BAO_HANH: 'Bảo hành', DA_DONG: 'Đã đóng' };
const TONES = { CHUAN_BI: 'tin', THI_CONG: 'dat', BAO_HANH: 'cho', DA_DONG: 'nhap' } as const;

export type PhaseNames = ReadonlyMap<string, string>;

export function usePhaseNames(): PhaseNames {
  const setup = useLoad(() => api.get<{ danhMuc?: { giaiDoan?: { ma: string; ten: string }[] } } | null>('/cau-hinh-khoi-tao-du-an').catch(() => null), []);
  return new Map((setup.data?.danhMuc?.giaiDoan ?? []).map((x) => [x.ma, x.ten]));
}

export function PhaseBadge({ code, names }: { code: string; names: PhaseNames }) {
  return <StatusBadge tone={TONES[code as keyof typeof TONES] ?? 'tin'}>{names.get(code) ?? DEFAULT_NAMES[code] ?? code}</StatusBadge>;
}
