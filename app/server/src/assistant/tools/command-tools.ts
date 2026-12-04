// M22-4 (docs/55 mục 3.2, 4.1, 4.2): công cụ đọc của trung tâm điều hành — việc cần xử lý (M22-1) và dự báo (M22-2).
// Dùng đúng hàm của M22-1, M22-2 với quyền của người hỏi: tiền của việc chỉ khi có DONG_TIEN_XEM ở dự án đó; dự báo chi phí chỉ khi
// có CHI_PHI_XEM (công cụ khai báo quyền, kế hoạch gọi công cụ thiếu quyền bị bỏ); ô thầu phụ bị che như màn hình gốc.
import { attentionItemsFor } from '../../command/attention-queries.js';
import { rankAttentionItems, troLyAiConfig } from '../../command/attention.js';
import { FORECAST_LABEL } from '../../command/forecast.js';
import type { ToolDefinition } from '../types.js';
import { asOf, inScope, money, num } from './common.js';

const MAX_ROWS = 15;
const levelLabel = (m: string | null) => (m === 'DO' ? 'Đỏ' : m === 'VANG' ? 'Vàng' : null);

export const COMMAND_TOOLS: ToolDefinition[] = [
  {
    ma: 'VIEC_CAN_XU_LY',
    moTa: 'Việc cần xử lý hôm nay của trung tâm điều hành, đã xếp hạng (mức, loại, số ngày quá hạn, số tiền nếu được xem).',
    phanHe: 'M22 — Điều hành',
    quyen: ['DIEU_HANH_XEM'],
    coTien: true,
    async chay(ctx, p) {
      const config = await troLyAiConfig(ctx.prisma);
      const items = rankAttentionItems(await attentionItemsFor(ctx.center, ctx.me, asOf(p), p.duAnId), config.uuTien).filter((i) => inScope(ctx, p, i.duAnId));
      const shown = items.slice(0, MAX_ROWS);
      return {
        congCu: 'VIEC_CAN_XU_LY',
        tieuDe: 'Việc cần xử lý',
        cot: [
          { khoa: 'muc', nhan: 'Mức', kieu: 'CHU' },
          { khoa: 'tieuDe', nhan: 'Việc', kieu: 'CHU', caNhan: true },
          { khoa: 'hetHan', nhan: 'Hạn', kieu: 'NGAY' },
          { khoa: 'soNgayQuaHan', nhan: 'Số ngày quá hạn', kieu: 'SO' },
          { khoa: 'soTien', nhan: 'Số tiền', kieu: 'TIEN' },
          { khoa: 'deXuat', nhan: 'Đề xuất', kieu: 'CHU' },
        ],
        dong: shown.map((i) => ({ muc: levelLabel(i.muc), tieuDe: i.tieuDe, hetHan: i.hetHan.toISOString().slice(0, 10), soNgayQuaHan: i.soNgayQuaHan, soTien: money(i.soTien), deXuat: i.deXuat })),
        nguon: [{ loai: 'DIEU_HANH', ma: 'viec-can-xu-ly', nhan: 'Trung tâm điều hành — việc cần xử lý', duongDan: '#/dieu-hanh' }],
        ghiChu: items.length > MAX_ROWS ? [`Chỉ liệt kê ${MAX_ROWS} việc đầu bảng; xem đủ ở Điều hành.`] : [],
        tongHop: { soViec: items.length, viecDo: items.filter((i) => i.muc === 'DO').length, viecVang: items.filter((i) => i.muc === 'VANG').length },
      };
    },
  },
  {
    ma: 'DU_BAO_TIEN_DO',
    moTa: 'Dự báo tiến độ theo năng suất gần đây (quy tắc ghi rõ): công việc, mốc hợp đồng có nguy cơ trễ.',
    phanHe: 'M22 — Dự báo',
    quyen: ['DIEU_HANH_XEM'],
    coTien: false,
    async chay(ctx, p) {
      const projects = (await ctx.forecasts.forViewer(ctx.me, asOf(p), p.duAnId)).filter((d) => inScope(ctx, p, d.duAnId));
      const rows = projects.flatMap((d) => d.tienDo.filter((r) => r.muc !== null).map((r) => ({ d, r })));
      rows.sort((a, b) => (a.r.muc === b.r.muc ? b.r.treNgayLamViec - a.r.treNgayLamViec : a.r.muc === 'DO' ? -1 : 1));
      return {
        congCu: 'DU_BAO_TIEN_DO',
        tieuDe: 'Dự báo tiến độ',
        cot: [
          { khoa: 'duAn', nhan: 'Dự án', kieu: 'CHU' },
          { khoa: 'doiTuong', nhan: 'Công việc / mốc', kieu: 'CHU' },
          { khoa: 'keHoach', nhan: 'Kết thúc kế hoạch', kieu: 'NGAY' },
          { khoa: 'duBao', nhan: 'Dự báo kết thúc', kieu: 'NGAY' },
          { khoa: 'tre', nhan: 'Trễ (ngày làm việc)', kieu: 'SO' },
          { khoa: 'muc', nhan: 'Mức', kieu: 'CHU' },
        ],
        dong: rows.slice(0, MAX_ROWS).map(({ d, r }) => ({ duAn: d.tenDuAn, doiTuong: `${r.loai === 'MOC_HOP_DONG' ? 'Mốc hợp đồng: ' : ''}${r.ten}`, keHoach: r.keHoachKetThuc, duBao: r.ngayDuBao, tre: num(r.treNgayLamViec), muc: levelLabel(r.muc) })),
        nguon: projects.map((d) => ({ loai: 'DU_AN', ma: d.duAnId, nhan: `Tiến độ — ${d.tenDuAn}`, duongDan: `#/du-an/${d.duAnId}/tien-do` })),
        ghiChu: [FORECAST_LABEL],
        tongHop: { soCanhBao: rows.length, soDo: rows.filter((x) => x.r.muc === 'DO').length, mocNguyCoTre: rows.filter((x) => x.r.loai === 'MOC_HOP_DONG' && x.r.muc === 'DO').length },
      };
    },
  },
  {
    ma: 'DU_BAO_CHI_PHI',
    moTa: 'Dự báo chi phí theo ô hạng mục × khoản mục (số lớn hơn của dự báo M12 và dự báo theo đơn giá thực tế), ô có nguy cơ vượt.',
    phanHe: 'M22 — Dự báo',
    quyen: ['DIEU_HANH_XEM', 'CHI_PHI_XEM'],
    coTien: true,
    async chay(ctx, p) {
      const projects = (await ctx.forecasts.forViewer(ctx.me, asOf(p), p.duAnId)).filter((d) => inScope(ctx, p, d.duAnId) && d.chiPhi);
      const cells = projects.flatMap((d) => d.chiPhi!.o.filter((o) => o.muc !== null).map((o) => ({ d, o })));
      cells.sort((a, b) => (b.o.vuotPhanVan ?? 0) - (a.o.vuotPhanVan ?? 0));
      return {
        congCu: 'DU_BAO_CHI_PHI',
        tieuDe: 'Dự báo chi phí',
        cot: [
          { khoa: 'duAn', nhan: 'Dự án', kieu: 'CHU' },
          { khoa: 'o', nhan: 'Hạng mục — khoản mục', kieu: 'CHU' },
          { khoa: 'duToan', nhan: 'Dự toán', kieu: 'TIEN' },
          { khoa: 'duBao', nhan: 'Dự báo', kieu: 'TIEN' },
          { khoa: 'vuot', nhan: 'Vượt', kieu: 'PHAN_VAN' },
          { khoa: 'muc', nhan: 'Mức', kieu: 'CHU' },
        ],
        dong: cells.slice(0, MAX_ROWS).map(({ d, o }) => ({ duAn: d.tenDuAn, o: `${o.hangMuc} — ${o.khoanMuc}`, duToan: o.duToan, duBao: o.duBaoChon, vuot: num(o.vuotPhanVan), muc: levelLabel(o.muc) })),
        nguon: projects.map((d) => ({ loai: 'DU_AN', ma: d.duAnId, nhan: `Chi phí — ${d.tenDuAn}`, duongDan: `#/du-an/${d.duAnId}/chi-phi` })),
        ghiChu: [FORECAST_LABEL],
        tongHop: { soOCanhBao: cells.length, soODo: cells.filter((x) => x.o.muc === 'DO').length },
      };
    },
  },
];
