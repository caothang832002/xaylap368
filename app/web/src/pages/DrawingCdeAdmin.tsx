// VC-1b (docs/74; PL-85 CHUA-DOI-CHIEU): Quản trị → Bản vẽ — công tắc cấu hình `vongDoiThongTin.batBuocChiaSeTruocPhatHanh`.
// Luồng duyệt riêng của 368 là cấu hình, không viết cứng. Máy chủ kiểm quyền (chỉ quản trị đổi được) và ghi lịch sử sửa cấu hình.
// VC-1f: thêm ô chọn các loại hồ sơ kho M28 đi theo vòng đời (`vongDoiThongTin.loaiHoSoThietKe`), chọn từ danh mục khoHoSo.loaiHoSo.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, CheckInput, FormActions, Notice } from '../components/ui';
import type { CdeConfig } from '../dossier/model';
import type { StoreDocType } from '../docstore/model';

export const CDE_CONFIG_PATH = '/cau-hinh/vong-doi-thong-tin';

export function DrawingCdeAdminTab() {
  const state = useLoad(() => api.get<CdeConfig>(CDE_CONFIG_PATH), []);
  // Danh mục loại hồ sơ của kho: không tải được (thiếu quyền xem kho) thì vẫn hiện các mã đang chọn để không mất cấu hình.
  const types = useLoad(() => api.get<{ loaiHoSo: StoreDocType[] }>('/cau-hinh/kho-ho-so').then((r) => r.loaiHoSo).catch(() => null), []);
  return <Status state={state}>{(c) => <CdeConfigForm c={c} docTypes={types.data ?? null} onSaved={state.reload} />}</Status>;
}

/** VC-1f: các lựa chọn loại hồ sơ = danh mục kho + mã đang chọn mà danh mục không còn (để quản trị thấy và bỏ được). */
export function designTypeOptions(docTypes: Pick<StoreDocType, 'ma' | 'ten'>[] | null, selected: string[]): { ma: string; ten: string }[] {
  const list = (docTypes ?? []).map((t) => ({ ma: t.ma, ten: t.ten }));
  for (const code of selected) if (!list.some((t) => t.ma === code)) list.push({ ma: code, ten: `${code} (không còn trong danh mục loại hồ sơ)` });
  return list;
}

function CdeConfigForm({ c, docTypes, onSaved }: { c: CdeConfig; docTypes: StoreDocType[] | null; onSaved: () => void }) {
  const [required, setRequired] = useState(c.batBuocChiaSeTruocPhatHanh);
  const [saved, setSaved] = useState(false);
  const [designTypes, setDesignTypes] = useState<string[]>(c.loaiHoSoThietKe ?? []);
  const toggleType = (code: string, on: boolean) => { setDesignTypes((list) => (on ? [...list.filter((x) => x !== code), code] : list.filter((x) => x !== code))); setSaved(false); };
  const options = designTypeOptions(docTypes, designTypes);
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
        <fieldset aria-label="Loại hồ sơ thiết kế trong kho hồ sơ">
          <legend>Loại hồ sơ thiết kế trong kho hồ sơ (đi theo vòng đời thông tin)</legend>
          {options.length === 0 && <p className="ui-chu-phu ui-chu-nho">Chưa đọc được danh mục loại hồ sơ của kho.</p>}
          {options.map((t) => (
            <CheckInput key={t.ma} checked={designTypes.includes(t.ma)} onChange={(e) => toggleType(t.ma, e.target.checked)}>{t.ten}</CheckInput>
          ))}
          <p className="ui-chu-phu ui-chu-nho">Tài liệu kho thuộc các loại được chọn có nhãn bốn trạng thái, nút Chia sẻ để xem xét và bị khóa sửa khi đang chia sẻ. Ban hành là Phát hành.</p>
        </fieldset>
        <FormActions>
          <ActionButton action={async () => { setSaved(false); return api.put(CDE_CONFIG_PATH, c.loaiHoSoThietKe ? { batBuocChiaSeTruocPhatHanh: required, loaiHoSoThietKe: designTypes } : { batBuocChiaSeTruocPhatHanh: required }); }} onDone={() => { setSaved(true); onSaved(); }}>
            Lưu cấu hình vòng đời
          </ActionButton>
          {saved && <span role="status">Đã lưu cấu hình vòng đời thông tin.</span>}
        </FormActions>
      </form>
    </Card>
  );
}
