// M31-9 (docs/64 mục 6.4): các phần dùng chung của màn hình đánh giá thầu phụ — huy hiệu xếp loại, gợi ý khi chọn bên B (không chặn),
// biểu đồ xu hướng điểm (SVG tự viết, có bảng chữ thay thế cho trình đọc màn hình).
import { api } from '../api';
import { useLoad } from '../components/common';
import { Notice, StatusBadge } from '../components/ui';
import { formatDate } from '../format';
import { gradeTone, hundredthsText, RECOMMENDATION_LABELS, scoreText, type EvalSummary, type PartnerBadgeData, trendPoints } from './eval-model';

export function GradeBadge({ grade, table }: { grade: string | null | undefined; table?: { ten: string; tuDiem: number | string | null }[] }) {
  if (!grade) return <span className="ui-chu-phu">—</span>;
  return <StatusBadge tone={gradeTone(grade, table)}>Loại {grade}</StatusBadge>;
}

/** Chữ tóm tắt điểm đối tác: "Loại B · 3,85 điểm (4 bản)" hoặc "Chưa đánh giá". */
export function PartnerScoreInline({ badge }: { badge: PartnerBadgeData | null | undefined }) {
  if (!badge || badge.chuaDanhGia) return <span className="ui-chu-phu">Chưa đánh giá</span>;
  return (
    <span className="dg-goi-y">
      <GradeBadge grade={badge.xepLoai} />
      <span>
        {scoreText(badge.diem)} điểm ({badge.soBan} bản)
      </span>
    </span>
  );
}

/**
 * Gợi ý khi chọn bên B của hợp đồng giao thầu: huy hiệu xếp loại, điểm, và khung vàng khi xếp loại thấp hoặc lần gần nhất đề xuất
 * không hợp tác. KHÔNG chặn gì. Người không có quyền xem điểm (máy chủ từ chối) thì không hiện gì.
 */
export function PartnerRatingHint({ partnerId }: { partnerId: string }) {
  const state = useLoad(() => api.get<PartnerBadgeData[]>(`/thau-phu/goi-y?doiTacIds=${encodeURIComponent(partnerId)}`), [partnerId]);
  const badge = Array.isArray(state.data) ? state.data.find((b) => b.doiTacId === partnerId) : undefined;
  if (!badge) return null;
  return (
    <div aria-label="Đánh giá nhà thầu phụ của bên B">
      <div className="dg-goi-y">
        <strong>Đánh giá thầu phụ:</strong>
        <PartnerScoreInline badge={badge} />
        {badge.ngayGanNhat && <span className="ui-chu-phu ui-chu-nho">gần nhất {formatDate(badge.ngayGanNhat)}</span>}
        {badge.deXuatGanNhat && <span className="ui-chu-phu ui-chu-nho">đề xuất: {RECOMMENDATION_LABELS[badge.deXuatGanNhat] ?? badge.deXuatGanNhat}</span>}
      </div>
      {badge.canhBao && (
        <Notice tone="cho" passive>
          {badge.canhBao} Đây chỉ là gợi ý, vẫn lập được hợp đồng.
          {badge.batBuocLyDoKhiChonLoaiThap ? ' Cấu hình đang yêu cầu ghi lý do khi chọn thầu phụ xếp loại thấp: hãy ghi lý do vào điều khoản của hợp đồng.' : ''}
        </Notice>
      )}
    </div>
  );
}

/** Xu hướng điểm qua các kỳ (chỉ bản đã duyệt). Thang 1–5; mỗi điểm ghi số điểm và xếp loại. */
export function ScoreTrend({ rows, title = 'Xu hướng điểm đánh giá' }: { rows: EvalSummary[]; title?: string }) {
  const points = trendPoints(rows);
  if (points.length === 0) return <p className="ui-chu-phu">Chưa có bản đánh giá đã duyệt để vẽ xu hướng.</p>;
  const W = 520;
  const H = 220;
  const L = 36;
  const R = 16;
  const T = 16;
  const B = 44;
  const x = (i: number) => (points.length === 1 ? (L + W - R) / 2 : L + ((W - L - R) * i) / (points.length - 1));
  const y = (v: number) => T + ((500 - v) * (H - T - B)) / 400;
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return (
    <figure style={{ margin: 0 }}>
      <svg className="dg-xu-huong" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${points.map((p) => `${p.label} ${hundredthsText(p.value)}`).join('; ')}`}>
        {[1, 2, 3, 4, 5].map((g) => (
          <g key={g}>
            <line className="dg-luoi" x1={L} x2={W - R} y1={y(g * 100)} y2={y(g * 100)} />
            <text x={L - 6} y={y(g * 100) + 4} textAnchor="end">
              {g}
            </text>
          </g>
        ))}
        <path className="dg-duong" d={path} />
        {points.map((p, i) => (
          <g key={`${p.label}-${i}`}>
            <circle className="dg-diem" cx={x(i)} cy={y(p.value)} r={5} />
            <text className="dg-nhan-diem" x={x(i)} y={y(p.value) - 10} textAnchor="middle">
              {hundredthsText(p.value)}
              {p.grade ? ` (${p.grade})` : ''}
            </text>
            <text x={x(i)} y={H - 22} textAnchor="middle">
              {p.label}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="ui-chu-phu ui-chu-nho">
        {title} (thang 1–5): {points.map((p) => `${p.label} ${hundredthsText(p.value)}${p.grade ? ` loại ${p.grade}` : ''}`).join(' → ')}.
      </figcaption>
    </figure>
  );
}
