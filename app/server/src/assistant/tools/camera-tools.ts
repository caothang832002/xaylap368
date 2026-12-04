// M24-5 (docs/57 mục 4.8, 11; docs/55 mục 3.2; PL-17): công cụ CHỈ ĐỌC số đếm và đối chiếu camera cho trợ lý M22.
// Không có công cụ nào đọc ảnh camera, sự kiện thô hay quan sát an toàn: ảnh camera không bao giờ gửi vào lớp AI hay trợ lý.
// Đọc bảng CameraReconciliation (số đếm tổng hợp, không có dữ liệu cá nhân) theo quyền CAMERA_XEM và phạm vi dự án của người hỏi.
import type { ToolDefinition } from '../types.js';
import { asOf, inScope } from './common.js';

const KIND_LABELS: Record<string, string> = { XE_KHO: 'Xe – kho', NGUOI_CHAM_CONG: 'Người – chấm công', MAY_CA_MAY: 'Máy – ca máy' };
const STATUS_LABELS: Record<string, string> = { KHOP: 'Khớp', CHO_XEM: 'Chờ xem', DA_GIAI_THICH: 'Đã giải thích', BO_QUA: 'Bỏ qua' };
const DAY_MS = 86_400_000;
const MAX_ROWS = 30;

export const CAMERA_TOOLS: ToolDefinition[] = [
  {
    ma: 'DOI_CHIEU_CAMERA',
    moTa: 'Đối chiếu số camera (tham khảo) với phiếu kho, chấm công, ca máy theo ngày: số camera, số hệ thống, lệch, trạng thái (M24). Không có ảnh camera.',
    phanHe: 'M24 — Camera công trường',
    quyen: ['CAMERA_XEM'],
    coTien: false,
    async chay(ctx, p) {
      const to = asOf(p);
      const from = p.tuNgay ? new Date(`${p.tuNgay}T00:00:00.000Z`) : new Date(to.getTime() - 6 * DAY_MS);
      const rows = await ctx.prisma.forUser(ctx.me).cameraReconciliation.findMany({
        where: { day: { gte: from, lte: to }, ...(p.duAnId ? { projectId: p.duAnId } : {}) },
        orderBy: [{ day: 'desc' }, { kind: 'asc' }],
        take: 2000,
      });
      const mine = rows.filter((r) => inScope(ctx, p, r.projectId));
      const projectIds = [...new Set(mine.map((r) => r.projectId))];
      const projects = new Map((await ctx.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true } })).map((r) => [r.id, r.code]));
      const waiting = mine.filter((r) => r.status === 'CHO_XEM');
      const shown = [...waiting, ...mine.filter((r) => r.status !== 'CHO_XEM')].slice(0, MAX_ROWS);
      return {
        congCu: 'DOI_CHIEU_CAMERA',
        tieuDe: 'Đối chiếu camera (số camera — tham khảo)',
        cot: [
          { khoa: 'ngay', nhan: 'Ngày', kieu: 'NGAY' },
          { khoa: 'duAn', nhan: 'Dự án', kieu: 'CHU' },
          { khoa: 'loai', nhan: 'Loại', kieu: 'CHU' },
          { khoa: 'doiTuong', nhan: 'Đối tượng', kieu: 'CHU' },
          { khoa: 'soCamera', nhan: 'Số camera', kieu: 'SO' },
          { khoa: 'soHeThong', nhan: 'Số hệ thống', kieu: 'SO' },
          { khoa: 'lech', nhan: 'Lệch', kieu: 'SO' },
          { khoa: 'trangThai', nhan: 'Trạng thái', kieu: 'CHU' },
        ],
        dong: shown.map((r) => ({
          ngay: r.day.toISOString().slice(0, 10),
          duAn: projects.get(r.projectId) ?? null,
          loai: KIND_LABELS[r.kind] ?? r.kind,
          doiTuong: r.subjectLabel,
          soCamera: r.cameraValue,
          soHeThong: r.systemValue,
          lech: r.diffAbs,
          trangThai: STATUS_LABELS[r.status] ?? r.status,
        })),
        nguon: projectIds.map((id) => ({ loai: 'DU_AN', ma: projects.get(id) ?? id, nhan: `Camera — Đối chiếu (${projects.get(id) ?? ''})`, duongDan: '#/camera' })),
        ghiChu: [
          'Số camera chỉ để tham khảo; lệch là việc cần kiểm, không phải kết luận.',
          ...(mine.length > MAX_ROWS ? [`Chỉ liệt kê ${MAX_ROWS} dòng (dòng chờ xem trước); xem đủ ở màn hình Camera.`] : []),
        ],
        tongHop: { soDong: mine.length, choXem: waiting.length, soDuAn: projectIds.length },
      };
    },
  },
];
