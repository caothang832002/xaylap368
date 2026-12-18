// GY-0004 (phiếu góp ý 18/12/2026), PL-01 (docs/41 mục 2, 3): thẻ "Mẫu nhật ký" — chọn các mục bắt buộc, vai trò phải xác nhận nhật ký của dự án.
// API đã có từ M2-1 (GET, PUT du-an/:id/nhat-ky/mau, quyền NHAT_KY_MAU_SUA) nhưng chưa có màn hình, nên bước "Mẫu nhật ký và thành phần ký
// nghiệm thu" của thẻ Khởi tạo dự án không có chỗ làm. Bộ mặc định CHUA-DOI-CHIEU văn bản gốc; không khẳng định là đúng mẫu nhà nước.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Badge, Status, useLoad, usePermission } from '../components/common';
import { Card, CheckInput, Notice, TextInput } from '../components/ui';
import { label } from '../format';

interface DiaryTemplate {
  truongBatBuoc: string[];
  vaiTroXacNhan: string[];
  laMacDinh: boolean;
  canCu: string | null;
  trangThaiDoiChieu: string;
  cacTruong: { ma: string; ten: string }[];
}

/** Các vai trò xác nhận nhật ký (enum DiaryConfirmRole của máy chủ). */
export const CONFIRM_ROLES = ['CHI_HUY_TRUONG', 'TU_VAN_GIAM_SAT', 'CHU_DAU_TU'] as const;

export function DiaryTemplateTab({ projectId }: { projectId: string }) {
  const template = useLoad(() => api.get<DiaryTemplate>(`/du-an/${projectId}/nhat-ky/mau`), [projectId]);
  const canEdit = usePermission('NHAT_KY_MAU_SUA', projectId);
  return <Status state={template}>{(t) => <TemplateForm key={JSON.stringify(t)} projectId={projectId} template={t} canEdit={canEdit} onSaved={template.reload} />}</Status>;
}

function TemplateForm({ projectId, template, canEdit, onSaved }: { projectId: string; template: DiaryTemplate; canEdit: boolean; onSaved: () => void }) {
  const [fields, setFields] = useState(template.truongBatBuoc);
  const [roles, setRoles] = useState(template.vaiTroXacNhan);
  const [basis, setBasis] = useState(template.canCu ?? '');
  const toggle = (list: string[], code: string, on: boolean) => (on ? [...list.filter((x) => x !== code), code] : list.filter((x) => x !== code));
  return (
    <>
      <Notice passive tone="cho">
        <Badge code="CANH_BAO" /> Mẫu nhật ký {template.laMacDinh ? 'đang dùng bộ mục mặc định của phần mềm' : 'đã được dự án chọn'}. Bộ mặc định <strong>chưa đối chiếu văn bản gốc</strong> ({template.trangThaiDoiChieu}, PL-01) —
        dự án rà theo mẫu đã thống nhất với chủ đầu tư trước khi thi công.
      </Notice>
      <Card title="Mục bắt buộc khi gửi nhật ký">
        {template.cacTruong.map((f) => (
          <CheckInput key={f.ma} checked={fields.includes(f.ma)} disabled={!canEdit} onChange={(e) => setFields(toggle(fields, f.ma, e.target.checked))}>
            {f.ten}
          </CheckInput>
        ))}
      </Card>
      <Card title="Vai trò phải xác nhận nhật ký">
        {CONFIRM_ROLES.map((r) => (
          <CheckInput key={r} checked={roles.includes(r)} disabled={!canEdit} onChange={(e) => setRoles(toggle(roles, r, e.target.checked))}>
            {label(r)}
          </CheckInput>
        ))}
        <TextInput label="Căn cứ (văn bản thống nhất của dự án, nếu có)" value={basis} disabled={!canEdit} onChange={(e) => setBasis(e.target.value)} />
      </Card>
      {canEdit ? (
        <p>
          <ActionButton
            action={async () => {
              if (roles.length === 0) throw new Error('Cần ít nhất một vai trò xác nhận nhật ký.');
              return api.put(`/du-an/${projectId}/nhat-ky/mau`, { truongBatBuoc: fields, vaiTroXacNhan: roles, canCu: basis.trim() || null });
            }}
            onDone={onSaved}
          >
            Lưu mẫu nhật ký
          </ActionButton>
        </p>
      ) : (
        <p className="ui-chu-phu">Bạn chỉ xem được mẫu này. Giám đốc dự án hoặc chỉ huy trưởng sửa mẫu.</p>
      )}
    </>
  );
}
