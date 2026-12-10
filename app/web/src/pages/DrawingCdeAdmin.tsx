// VC-1b (docs/74; PL-85 CHUA-DOI-CHIEU): Quản trị → Bản vẽ — công tắc cấu hình `vongDoiThongTin.batBuocChiaSeTruocPhatHanh`.
// Luồng duyệt riêng của 368 là cấu hình, không viết cứng. Máy chủ kiểm quyền (chỉ quản trị đổi được) và ghi lịch sử sửa cấu hình.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, CheckInput, FormActions, Notice } from '../components/ui';
import type { CdeConfig } from '../dossier/model';

export const CDE_CONFIG_PATH = '/cau-hinh/vong-doi-thong-tin';

export function DrawingCdeAdminTab() {
  const state = useLoad(() => api.get<CdeConfig>(CDE_CONFIG_PATH), []);
  return <Status state={state}>{(c) => <CdeConfigForm c={c} onSaved={state.reload} />}</Status>;
}

function CdeConfigForm({ c, onSaved }: { c: CdeConfig; onSaved: () => void }) {
  const [required, setRequired] = useState(c.batBuocChiaSeTruocPhatHanh);
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Vòng đời thông tin bản vẽ">
      <Notice tone="tin" passive>
        Phiên bản bản vẽ đi qua bốn trạng thái: Đang soạn, Chia sẻ (gửi xem xét, khóa sửa và tệp), Phát hành (đã ghi nhận duyệt), Lưu trữ (bị thay thế hoặc đã hủy).
        Căn cứ TCVN 14177-1:2024 chưa đối chiếu (CHUA-DOI-CHIEU).
      </Notice>
      <form onSubmit={(e) => e.preventDefault()} aria-label="Cấu hình vòng đời thông tin">
        <CheckInput checked={required} onChange={(e) => { setRequired(e.target.checked); setSaved(false); }}>
          Bắt buộc chia sẻ để xem xét trước khi ghi nhận duyệt (Phát hành)
        </CheckInput>
        <p className="ui-chu-phu ui-chu-nho">Mặc định tắt: ghi nhận duyệt thẳng từ Đang soạn như cách làm cũ. Bật thì phiên bản phải qua Chia sẻ rồi mới ghi nhận duyệt được.</p>
        <FormActions>
          <ActionButton action={async () => { setSaved(false); return api.put(CDE_CONFIG_PATH, { batBuocChiaSeTruocPhatHanh: required }); }} onDone={() => { setSaved(true); onSaved(); }}>
            Lưu cấu hình vòng đời
          </ActionButton>
          {saved && <span role="status">Đã lưu cấu hình vòng đời thông tin.</span>}
        </FormActions>
      </form>
    </Card>
  );
}
