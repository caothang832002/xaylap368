// BV-PDF-1 (anh Thắng chọn "phương án 1" ngày 14/12/2026): Quản trị → Bản vẽ — phiên bản bản vẽ khi phát hành có phải kèm PDF
// (hoặc ảnh) xem được trên web không. DWG chỉ tải về (docs/32). Mức nhắc hay chặn là cấu hình của 368, mặc định chỉ nhắc.
// Máy chủ kiểm quyền (chỉ quản trị đổi được), chặn khi ghi nhận duyệt nếu đặt "bắt buộc", và ghi lịch sử sửa cấu hình.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, FormActions, Notice, SelectInput } from '../components/ui';

export const RELEASE_VIEW_CONFIG_PATH = '/cau-hinh/ban-ve-phat-hanh';
export type ReleaseViewMode = 'TAT' | 'NHAC' | 'BAT_BUOC';
export const RELEASE_VIEW_MODE_LABELS: Record<ReleaseViewMode, string> = {
  TAT: 'Không nhắc',
  NHAC: 'Chỉ nhắc, vẫn phát hành được (mặc định)',
  BAT_BUOC: 'Bắt buộc có PDF mới phát hành được',
};

export function DrawingReleaseViewAdmin() {
  const state = useLoad(() => api.get<{ kemBanXemKhiPhatHanh: ReleaseViewMode }>(RELEASE_VIEW_CONFIG_PATH), []);
  return <Status state={state}>{(c) => <ReleaseViewForm mode={c.kemBanXemKhiPhatHanh} onSaved={state.reload} />}</Status>;
}

function ReleaseViewForm({ mode, onSaved }: { mode: ReleaseViewMode; onSaved: () => void }) {
  const [value, setValue] = useState<ReleaseViewMode>(mode);
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Kèm PDF khi phát hành bản vẽ">
      <Notice tone="tin" passive>
        Tệp DWG của AutoCAD, Civil 3D chỉ tải về, không xem được trên web. Phiên bản có kèm PDF (xuất từ AutoCAD, Civil 3D hoặc Revit) thì người không cài
        phần mềm vẽ vẫn xem được trên máy tính và điện thoại.
      </Notice>
      <form onSubmit={(e) => e.preventDefault()} aria-label="Cấu hình kèm PDF khi phát hành">
        <SelectInput label="Khi phiên bản chưa có PDF (hoặc ảnh)" value={value} onChange={(e) => { setValue(e.target.value as ReleaseViewMode); setSaved(false); }}>
          {(Object.keys(RELEASE_VIEW_MODE_LABELS) as ReleaseViewMode[]).map((m) => (
            <option key={m} value={m}>{RELEASE_VIEW_MODE_LABELS[m]}</option>
          ))}
        </SelectInput>
        <FormActions>
          <ActionButton action={async () => { setSaved(false); return api.put(RELEASE_VIEW_CONFIG_PATH, { kemBanXemKhiPhatHanh: value }); }} onDone={() => { setSaved(true); onSaved(); }}>
            Lưu cấu hình kèm PDF
          </ActionButton>
          {saved && <span role="status">Đã lưu cấu hình kèm PDF khi phát hành.</span>}
        </FormActions>
      </form>
    </Card>
  );
}
