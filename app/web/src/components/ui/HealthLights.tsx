// GD-15 (docs/60 mục 15.9): đèn giao thông sức khỏe dự án. Màu do máy chủ tính (GET /tong-quan, GET /tong-quan/den-suc-khoe);
// giao diện chỉ vẽ, không tự suy màu từ số. Xanh lá, vàng cam, đỏ CHỈ dùng báo trạng thái và luôn kèm biểu tượng + chữ
// (không để màu tự nói); xám là "chưa rõ" (chưa đủ số liệu).
import { CircleCheck, CircleHelp, OctagonX, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';

export type HealthColor = 'XANH' | 'VANG' | 'DO' | 'CHUA_RO';

export interface HealthLightData {
  mau: HealthColor;
  lyDo: string[];
}

export interface ProjectHealthData {
  tong: HealthLightData;
  tienDo: HealthLightData;
  /** null = người xem không được xem tiền ở dự án này. */
  tien: HealthLightData | null;
  chatLuong: HealthLightData | null;
  anToan: HealthLightData | null;
}

export type HealthCount = Record<HealthColor, number>;

export const HEALTH_COLORS: readonly HealthColor[] = ['DO', 'VANG', 'XANH', 'CHUA_RO'];

/** Chữ đi kèm màu (đọc được khi không phân biệt màu, và cho trình đọc màn hình). */
export const HEALTH_TEXT: Record<HealthColor, string> = { XANH: 'Ổn', VANG: 'Cần chú ý', DO: 'Chậm hoặc vượt', CHUA_RO: 'Chưa rõ' };
/** Ký hiệu cho chỗ chỉ có chữ thuần (ô chọn dự án dạng danh sách thả xuống không vẽ được biểu tượng). */
export const HEALTH_SYMBOL: Record<HealthColor, string> = { XANH: '🟢', VANG: '🟡', DO: '🔴', CHUA_RO: '⚪' };

export function isHealthColor(value: unknown): value is HealthColor {
  return value === 'XANH' || value === 'VANG' || value === 'DO' || value === 'CHUA_RO';
}

function HealthIcon({ mau }: { mau: HealthColor }) {
  const props = { 'aria-hidden': true as const, className: 'ui-den-bieu-tuong' };
  if (mau === 'XANH') return <CircleCheck {...props} />;
  if (mau === 'VANG') return <TriangleAlert {...props} />;
  if (mau === 'DO') return <OctagonX {...props} />;
  return <CircleHelp {...props} />;
}

/** Chấm đèn: biểu tượng + chữ. `compact` ẩn chữ khỏi mắt nhưng vẫn để trình đọc màn hình đọc, và hiện chữ khi rê chuột. */
export function HealthDot({ mau, label, compact = false, title }: { mau: HealthColor; label?: string; compact?: boolean; title?: string }) {
  const text = label ? `${label}: ${HEALTH_TEXT[mau]}` : HEALTH_TEXT[mau];
  return (
    <span className={`ui-den ui-den-${mau.toLowerCase()}${compact ? ' ui-den-gon' : ''}`} title={title ?? text} data-mau={mau}>
      <HealthIcon mau={mau} />
      <span className={compact ? 'ui-an' : 'ui-den-chu'}>{text}</span>
    </span>
  );
}

const PARTS: { key: 'tienDo' | 'tien' | 'chatLuong' | 'anToan'; label: string }[] = [
  { key: 'tienDo', label: 'Tiến độ' },
  { key: 'tien', label: 'Tiền' },
  { key: 'chatLuong', label: 'Chất lượng' },
  { key: 'anToan', label: 'An toàn' },
];

/** Trang chi tiết dự án: đèn tổng và 4 đèn nhỏ; bấm từng đèn để xem lý do (máy chủ ghi). Đèn không được xem thì ghi rõ. */
export function HealthPanel({ health }: { health: ProjectHealthData | null | undefined }): ReactNode {
  if (!health) return null;
  return (
    <section className="ui-den-khung" aria-label="Sức khỏe dự án">
      <div className="ui-den-tong">
        <HealthDot mau={health.tong.mau} label="Sức khỏe dự án" />
        <span className="ui-chu-phu ui-chu-nho">{health.tong.lyDo.join(' ')}</span>
      </div>
      <ul className="ui-den-danh-sach">
        {PARTS.map(({ key, label }) => {
          const light = health[key];
          return (
            <li key={key}>
              {light ? (
                <details className="ui-den-chi-tiet">
                  <summary>
                    <HealthDot mau={light.mau} label={label} />
                  </summary>
                  <ul className="ui-den-ly-do">
                    {light.lyDo.map((reason, i) => (
                      <li key={i}>{reason}</li>
                    ))}
                  </ul>
                </details>
              ) : (
                <span className="ui-den ui-den-khong-xem">
                  {label}: <span className="ui-chu-phu">không được xem</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Dải đèn đầu Tổng quan: số dự án đỏ, vàng, xanh (và chưa rõ nếu có); bấm ra danh sách dự án đã lọc theo màu. */
export function HealthStrip({ counts, linkOf }: { counts: HealthCount | null | undefined; linkOf: (mau: HealthColor) => string }): ReactNode {
  if (!counts) return null;
  const shown = HEALTH_COLORS.filter((c) => c !== 'CHUA_RO' || counts.CHUA_RO > 0);
  return (
    <nav className="ui-den-dai" aria-label="Sức khỏe các dự án">
      <span className="ui-den-dai-tieu-de">Sức khỏe dự án</span>
      {shown.map((mau) => (
        <a key={mau} className={`ui-den-dai-o ui-den-${mau.toLowerCase()}`} href={linkOf(mau)} aria-label={`${counts[mau]} dự án ${HEALTH_TEXT[mau].toLowerCase()} — mở danh sách`}>
          <HealthIcon mau={mau} />
          <strong>{counts[mau]}</strong>
          <span>{HEALTH_TEXT[mau]}</span>
        </a>
      ))}
    </nav>
  );
}
