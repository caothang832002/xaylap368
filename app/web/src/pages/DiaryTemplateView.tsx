// GY-0004b, PL-01 (docs/41 mục 2, 3): thẻ "Mẫu nhật ký" — chọn mục bắt buộc phải có trước khi gửi nhật ký của dự án.
// Danh sách mục và bộ mặc định do máy chủ trả về (CHUA-DOI-CHIEU). Máy chủ kiểm quyền NHAT_KY_MAU_SUA khi lưu.
// Vai trò xác nhận nhật ký không sửa ở đây: không gửi `vaiTroXacNhan` thì máy chủ giữ như đang có.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Badge, Field, Status, useLoad } from '../components/common';
import { Card, CheckInput, Notice } from '../components/ui';
import { href } from '../router';

interface DiaryTemplate {
  truongBatBuoc: string[];
  laMacDinh: boolean;
  canCu: string | null;
  trangThaiDoiChieu: string;
  cacTruong: { ma: string; ten: string }[];
}

export function DiaryTemplateView({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const template = useLoad(() => api.get<DiaryTemplate>(`/du-an/${projectId}/nhat-ky/mau`), [projectId]);
  const [saved, setSaved] = useState(false);
  return (
    <>
      {saved && (
        <Notice tone="dat">
          Đã lưu mẫu nhật ký. Việc tiếp theo khi khởi tạo dự án: <a href={href(`du-an/${projectId}/nghiem-thu/cau-hinh`)}>chọn thành phần ký nghiệm thu</a>.
        </Notice>
      )}
      <Status state={template}>
        {(data) => (
          <TemplateForm
            key={JSON.stringify([data.truongBatBuoc, data.canCu])}
            projectId={projectId}
            template={data}
            canEdit={canEdit}
            onSaved={() => {
              setSaved(true);
              template.reload();
            }}
          />
        )}
      </Status>
    </>
  );
}

function TemplateForm({ projectId, template, canEdit, onSaved }: { projectId: string; template: DiaryTemplate; canEdit: boolean; onSaved: () => void }) {
  const [required, setRequired] = useState(template.truongBatBuoc);
  const [basis, setBasis] = useState(template.canCu ?? '');
  const toggle = (code: string, on: boolean) => setRequired((old) => (on ? [...old, code] : old.filter((item) => item !== code)));
  return (
    <>
      <Notice passive tone="cho">
        <Badge code="CANH_BAO" /> {template.laMacDinh ? 'Dự án chưa lưu mẫu, đang dùng bộ mục mặc định của phần mềm' : 'Dự án đã lưu mẫu riêng'}. Bộ mặc định <strong>chưa đối chiếu văn bản gốc</strong> ({template.trangThaiDoiChieu}, PL-01) —
        dự án cần rà theo mẫu nhật ký đã thống nhất với chủ đầu tư.
      </Notice>
      <Card title="Mục bắt buộc của nhật ký">
        <p className="ui-chu-phu">Nhật ký thiếu một trong các mục được chọn thì chưa gửi xác nhận được.</p>
        {template.cacTruong.map((field) => (
          <CheckInput key={field.ma} checked={required.includes(field.ma)} disabled={!canEdit} onChange={(e) => toggle(field.ma, e.target.checked)}>
            {field.ten}
          </CheckInput>
        ))}
        <Field label="Căn cứ (văn bản thống nhất mẫu nhật ký, nếu có)">
          <input value={basis} disabled={!canEdit} onChange={(e) => setBasis(e.target.value)} />
        </Field>
      </Card>
      {canEdit ? (
        <p>
          <ActionButton action={() => api.put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: required, canCu: basis.trim() || null })} onDone={onSaved}>
            Lưu mẫu nhật ký
          </ActionButton>
        </p>
      ) : (
        <p className="ui-chu-phu">Bạn chỉ xem được mẫu này.</p>
      )}
    </>
  );
}
