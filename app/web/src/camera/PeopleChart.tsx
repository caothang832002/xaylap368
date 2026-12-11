// CAM-4 (docs/75): card "Số người theo giờ" trên thẻ Tổng quan camera — cột trung vị, vạch số lớn nhất mỗi giờ, chọn camera.
// CAM-3 (docs/75): nhãn "Cần kiểm tra" cho camera bị che, lệch, mờ.
// Số do máy chủ tổng hợp sẵn (bảng đếm theo giờ M24-3); giao diện chỉ vẽ. Số camera chỉ để tham khảo, không thay chấm công.
import { useState } from 'react';
import { EmptyState, SelectInput, StatusBadge } from '../components/ui';
import { dateClockText, peopleBars, type NeedsCheck, type PeopleCamera } from './model';

/** Nhãn cam "Cần kiểm tra" kèm loại và thời điểm; title giải thích vì sao số đếm có thể sai. */
export function NeedsCheckBadge({ value }: { value: NeedsCheck | null | undefined }) {
  if (!value) return null;
  return (
    <span className="cam-can-kiem-tra" title={value.ghiChu}>
      <StatusBadge tone="cho">Cần kiểm tra</StatusBadge>
      <span className="ui-chu-phu ui-chu-nho">
        {value.nhan} (từ {dateClockText(value.tuLuc)})
      </span>
    </span>
  );
}

export function PeopleChart({ cameras, note }: { cameras: PeopleCamera[]; note: string }) {
  const withData = cameras.filter((c) => c.coSoLieu);
  const [picked, setPicked] = useState<string>('');
  const current = cameras.find((c) => c.cameraId === picked) ?? withData[0] ?? cameras[0];
  if (!current) return null;
  const { bars, max, gioDongNhat } = peopleBars(current.gio);
  const W = 240;
  const H = 100;
  const slot = W / 24;
  const plot = 80;
  return (
    <div className="cam-nguoi">
      {cameras.length > 1 && (
        <SelectInput label="Camera đếm người" value={current.cameraId} onChange={(e) => setPicked(e.target.value)}>
          {cameras.map((c) => (
            <option key={c.cameraId} value={c.cameraId}>
              {c.ma} – {c.ten}
              {c.coSoLieu ? '' : ' (chưa có số)'}
            </option>
          ))}
        </SelectInput>
      )}
      {current.canKiemTra && <p className="ui-chu-phu ui-chu-nho">Camera này đang cần kiểm tra (bị che, lệch hoặc mờ) — số đếm có thể sai.</p>}
      {!current.coSoLieu || max === 0 ? (
        <EmptyState title="Chưa có số đếm người trong ngày." hint="Số đếm có khi camera đếm người đã gửi sự kiện về." />
      ) : (
        <>
          <svg className="cam-bieu-do" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Số người theo giờ của camera ${current.ma}; đông nhất ${gioDongNhat !== null ? `lúc ${String(gioDongNhat).padStart(2, '0')} giờ` : 'không rõ'}, lớn nhất ${max} người`}>
            {bars.map((b) => (
              <g key={b.gio}>
                {b.trungVi !== null && (
                  <rect className="cam-cot-nguoi" x={b.gio * slot + 1.5} width={slot - 3} y={plot - (b.caoTrungVi * plot) / 100} height={(b.caoTrungVi * plot) / 100}>
                    <title>{`${String(b.gio).padStart(2, '0')}:00 — trung vị ${b.trungVi} người, lớn nhất ${b.lonNhat ?? '—'}`}</title>
                  </rect>
                )}
                {b.lonNhat !== null && <line className="cam-vach-lon-nhat" x1={b.gio * slot + 1} x2={b.gio * slot + slot - 1} y1={plot - (b.caoLonNhat * plot) / 100} y2={plot - (b.caoLonNhat * plot) / 100} />}
                {b.gio % 3 === 0 && (
                  <text x={b.gio * slot + slot / 2} y={plot + 12} textAnchor="middle">
                    {String(b.gio).padStart(2, '0')}
                  </text>
                )}
              </g>
            ))}
          </svg>
          <div className="cam-chu-giai">
            <span>Cột: số người trung vị trong giờ</span>
            <span>Vạch: lớn nhất trong giờ</span>
            <span>Lớn nhất trong ngày: {max}</span>
          </div>
        </>
      )}
      <p className="ui-chu-phu ui-chu-nho">{note}</p>
    </div>
  );
}
