// GD-13 (docs/60 mục 15.8): thanh các bước vòng đời (Chuẩn bị, Thi công, Nghiệm thu, Bàn giao, Quyết toán).
// Tên bước và trạng thái từng bước do máy chủ trả (`vongDoi` của GET /du-an/:id, cấu hình `vongDoiDuAn`);
// thành phần này chỉ vẽ, không tự suy ra bước từ mã giai đoạn.
import { Check } from 'lucide-react';

export type LifecycleStepState = 'XONG' | 'DANG' | 'CHUA';

export interface LifecycleStep {
  ma: string;
  ten: string;
  trangThai: LifecycleStepState;
}

export interface LifecycleData {
  buoc: LifecycleStep[];
  giaiDoan?: { ma: string; ten: string } | null;
  ghiChu?: string | null;
}

const STATE_LABEL: Record<LifecycleStepState, string> = { XONG: 'đã xong', DANG: 'đang ở bước này', CHUA: 'chưa tới' };

export function LifecycleSteps({ data, label = 'Các bước vòng đời dự án' }: { data: LifecycleData | null | undefined; label?: string }) {
  if (!data || data.buoc.length === 0) return null;
  return (
    <nav className="ui-vong-doi" aria-label={label}>
      <ol>
        {data.buoc.map((step, index) => (
          <li
            key={step.ma}
            className={`ui-vong-doi-buoc ui-vong-doi-${step.trangThai.toLowerCase()}`}
            aria-current={step.trangThai === 'DANG' ? 'step' : undefined}
          >
            <span className="ui-vong-doi-so" aria-hidden="true">
              {step.trangThai === 'XONG' ? <Check size={14} /> : index + 1}
            </span>
            <span className="ui-vong-doi-ten">{step.ten}</span>
            <span className="ui-an"> — {STATE_LABEL[step.trangThai]}</span>
          </li>
        ))}
      </ol>
      {(data.giaiDoan || data.ghiChu) && (
        <p className="ui-vong-doi-ghi-chu">
          {data.giaiDoan && <>Giai đoạn: <strong>{data.giaiDoan.ten}</strong>. </>}
          {data.ghiChu}
        </p>
      )}
    </nav>
  );
}
