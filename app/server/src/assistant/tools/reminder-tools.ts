// M22-4 (docs/55 mục 3.2, 4.3): công cụ đọc danh sách quá hạn / sắp đến hạn từ TRUNG TÂM NHẮC HẠN (M7) — cùng số với màn hình Nhắc hạn.
// Trung tâm nhắc hạn đã lọc theo phạm vi và quyền của người hỏi (bảo lãnh, bảo hiểm, nhật ký chờ xác nhận, tồn tại, hỏi đáp, máy thi
// công, mốc hợp đồng, việc được giao…). Mô tả của nhắc hạn có thể có tên người → cột `caNhan` (không gửi ra nhà cung cấp ngoài).
import { KIND_LABELS } from '../../command/attention.js';
import type { ReminderKind } from '../../reminders/reminder-center.service.js';
import type { ReminderLevel } from '../../reminders/reminders.js';
import type { ToolDefinition, ToolParams, ToolContext } from '../types.js';
import { asOf, asOfIso, inScope, memo } from './common.js';

interface BoardItem {
  loai: ReminderKind;
  id: string;
  duAnId: string | null;
  moTa: string;
  hetHan: Date;
  muc: Exclude<ReminderLevel, null>;
}

function boardOf(ctx: ToolContext, p: ToolParams): Promise<BoardItem[]> {
  return memo(ctx, `nhac-han:${asOfIso(p)}`, async () => (await ctx.center.board(ctx.me, asOf(p))).muc as BoardItem[]);
}

const MAX_ROWS = 20;

function reminderTool(def: { ma: string; moTa: string; phanHe: string; tieuDe: string; loai: readonly ReminderKind[] }): ToolDefinition {
  return {
    ma: def.ma,
    moTa: def.moTa,
    phanHe: def.phanHe,
    quyen: [],
    coTien: false,
    async chay(ctx, p) {
      const items = (await boardOf(ctx, p)).filter((i) => def.loai.includes(i.loai) && inScope(ctx, p, i.duAnId));
      items.sort((a, b) => a.muc.daysLeft - b.muc.daysLeft);
      const projectIds = [...new Set(items.map((i) => i.duAnId).filter((v): v is string => !!v))];
      const projects = new Map((await ctx.prisma.project.findMany({ where: { id: { in: projectIds } }, select: { id: true, code: true } })).map((r) => [r.id, r.code]));
      const shown = items.slice(0, MAX_ROWS);
      const quaHan = items.filter((i) => i.muc.kind === 'QUA_HAN').length;
      return {
        congCu: def.ma,
        tieuDe: def.tieuDe,
        cot: [
          { khoa: 'loai', nhan: 'Loại', kieu: 'CHU' },
          { khoa: 'duAn', nhan: 'Dự án', kieu: 'CHU' },
          { khoa: 'moTa', nhan: 'Nội dung', kieu: 'CHU', caNhan: true },
          { khoa: 'hetHan', nhan: 'Hạn', kieu: 'NGAY' },
          { khoa: 'tinhTrang', nhan: 'Tình trạng', kieu: 'CHU' },
          { khoa: 'soNgay', nhan: 'Số ngày (âm = quá hạn)', kieu: 'SO' },
        ],
        dong: shown.map((i) => ({
          loai: KIND_LABELS[i.loai],
          duAn: i.duAnId ? (projects.get(i.duAnId) ?? null) : null,
          moTa: i.moTa,
          hetHan: i.hetHan.toISOString().slice(0, 10),
          tinhTrang: i.muc.kind === 'QUA_HAN' ? 'Quá hạn' : 'Sắp đến hạn',
          soNgay: i.muc.daysLeft,
        })),
        nguon: [{ loai: 'NHAC_HAN', ma: def.loai.join(','), nhan: `Trung tâm nhắc hạn — ${def.tieuDe}`, duongDan: '#/nhac-han' }],
        ghiChu: items.length > MAX_ROWS ? [`Chỉ liệt kê ${MAX_ROWS} mục gần hạn nhất; xem đủ ở Nhắc hạn.`] : [],
        tongHop: { soMuc: items.length, quaHan, sapDenHan: items.length - quaHan },
      };
    },
  };
}

export const REMINDER_TOOLS: ToolDefinition[] = [
  reminderTool({ ma: 'BAO_LANH_BAO_HIEM', moTa: 'Bảo lãnh, bảo hiểm quá hạn hoặc sắp hết hạn (M1, M7).', phanHe: 'M1, M7 — Bảo lãnh, bảo hiểm', tieuDe: 'Bảo lãnh, bảo hiểm sắp hết hạn', loai: ['BAO_LANH', 'BAO_HIEM'] }),
  reminderTool({ ma: 'NHAT_KY_CHUA_XAC_NHAN', moTa: 'Nhật ký thi công chờ xác nhận, quá hạn xác nhận (M2).', phanHe: 'M2 — Nhật ký thi công', tieuDe: 'Nhật ký chưa xác nhận', loai: ['NHAT_KY'] }),
  reminderTool({ ma: 'MOC_HOP_DONG', moTa: 'Mốc hợp đồng quá hạn hoặc sắp đến hạn theo ngày hiện hành sau gia hạn đã chấp thuận (M11).', phanHe: 'M11 — Mốc hợp đồng', tieuDe: 'Mốc hợp đồng', loai: ['MOC_HOP_DONG'] }),
  reminderTool({ ma: 'MAY_THI_CONG', moTa: 'Máy thi công cần xử lý: hỏng, kiểm định, máy thuê (M13).', phanHe: 'M13 — Máy thi công', tieuDe: 'Máy thi công cần xử lý', loai: ['MAY_THI_CONG', 'KIEM_DINH'] }),
  reminderTool({ ma: 'TON_TAI_HOI_DAP', moTa: 'Tồn tại hiện trường, tồn tại nghiệm thu, hỏi đáp kỹ thuật quá hạn hoặc sắp đến hạn (M10).', phanHe: 'M10 — Hiện trường', tieuDe: 'Tồn tại, hỏi đáp', loai: ['TON_TAI', 'TON_TAI_NGHIEM_THU', 'HOI_DAP'] }),
  reminderTool({ ma: 'VIEC_QUA_HAN', moTa: 'Việc được giao quá hạn hoặc sắp đến hạn (M20).', phanHe: 'M20 — Giao việc', tieuDe: 'Việc quá hạn', loai: ['CONG_VIEC'] }),
];
