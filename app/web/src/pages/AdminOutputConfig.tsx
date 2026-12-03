// M21-11b (docs/54 mục 3.6, 3.8, 6.5): thẻ "Sản lượng" của trang Quản trị (quyền SAN_LUONG_CAU_HINH toàn công ty) — hai phần:
// - Cấu hình sản lượng (`sanLuong`): cơ sở doanh thu, thước đo % hoàn thành, giờ tính giá thành ngày, ngưỡng lệch, nhắc sản lượng tháng,
//   tỷ suất lãi gộp tối thiểu (mặc định trống), tầm nhìn huy động. Đây là cấu hình quản trị nội bộ của 368, không phải quy định nhà nước.
// - Hao hụt cho phép theo vật tư hoặc nhóm vật tư, có hiệu lực từ ngày; không sửa dòng — đổi tỷ lệ thì thêm dòng mới (dòng cũ vẫn đúng
//   cho các kỳ trước). Không đổi ngưỡng chặn xuất vượt định mức của kho (M9).
// Mọi kiểm tra do máy chủ quyết; giao diện chỉ kiểm nhanh. Giao diện theo docs/60, bộ thành phần components/ui.
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, FormActions, FormSection, Notice, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import {
  bpToPercentText, emptyAllowanceForm, OUTPUT_MEASURE_LABELS, REVENUE_BASIS_LABELS, toAllowancePayload, toOutputConfigForm, toOutputConfigPayload,
  type LossAllowanceForm, type LossAllowanceRow, type OutputConfig, type OutputConfigForm, type OutputMeasure, type RevenueBasis,
} from '../admin/output-config';
import { todayVietnam } from '../diary/model';
import { formatDate } from '../format';
import type { Material } from '../stock/model';

export function OutputConfigTab() {
  const config = useLoad(() => api.get<OutputConfig>('/cau-hinh-san-luong'), []);
  return (
    <>
      <Card title="Cấu hình sản lượng và hiệu quả">
        <Status state={config}>{(c) => <OutputConfigFormView initial={toOutputConfigForm(c)} />}</Status>
      </Card>
      <Card title="Hao hụt vật tư cho phép">
        <LossAllowances />
      </Card>
    </>
  );
}

function OutputConfigFormView({ initial }: { initial: OutputConfigForm }) {
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<OutputConfigForm>) => setForm({ ...form, ...patch });
  return (
    <>
      <p className="ui-chu-phu">Cấu hình quản trị nội bộ của 368, áp cho mọi dự án. Tỷ lệ nhập theo %, tối đa 2 chữ số lẻ.</p>
      <FormSection title="Sản lượng và hiệu quả">
        <div className="ui-luoi-o">
          <SelectInput label="Cơ sở doanh thu khi tính hiệu quả" value={form.coSoDoanhThu} onChange={(e) => set({ coSoDoanhThu: e.target.value as RevenueBasis })}>
            {(Object.entries(REVENUE_BASIS_LABELS) as [RevenueBasis, string][]).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </SelectInput>
          <SelectInput label="Thước đo tính % hoàn thành kế hoạch" value={form.thuocDoHoanThanhKeHoach} onChange={(e) => set({ thuocDoHoanThanhKeHoach: e.target.value as OutputMeasure })}>
            {(Object.entries(OUTPUT_MEASURE_LABELS) as [OutputMeasure, string][]).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </SelectInput>
          <TextInput label="Tỷ suất lãi gộp tối thiểu (%)" inputMode="decimal" value={form.tySuatLaiGopToiThieu} onChange={(e) => set({ tySuatLaiGopToiThieu: e.target.value })} hint="Để trống thì không tô màu, không cảnh báo." />
          <TextInput label="Ngày nhắc sản lượng tháng" inputMode="numeric" value={form.ngayNhacSanLuongThang} onChange={(e) => set({ ngayNhacSanLuongThang: e.target.value })} hint="Từ ngày này trong tháng mới xét nhắc (1 đến 28)." />
          <TextInput label="Nhắc khi hoàn thành kế hoạch tháng dưới (%)" inputMode="decimal" value={form.nguongSanLuongThang} onChange={(e) => set({ nguongSanLuongThang: e.target.value })} />
        </div>
      </FormSection>
      <FormSection title="Giá thành theo ngày">
        <div className="ui-luoi-o">
          <TextInput label="Giờ tính giá thành ngày" value={form.gioTinhGiaThanhNgay} onChange={(e) => set({ gioTinhGiaThanhNgay: e.target.value })} hint="Giờ Việt Nam, dạng HH:MM." />
          <TextInput label="Ngưỡng lệch vàng (%)" inputMode="decimal" value={form.nguongLechVang} onChange={(e) => set({ nguongLechVang: e.target.value })} hint="Vượt định mức hoặc dự toán từ mức này thì tô vàng." />
          <TextInput label="Ngưỡng lệch đỏ (%)" inputMode="decimal" value={form.nguongLechDo} onChange={(e) => set({ nguongLechDo: e.target.value })} hint="Từ mức này thì tô đỏ và nhắc chỉ huy trưởng." />
          <TextInput label="Số ngày lệch liên tiếp mới báo" inputMode="numeric" value={form.soNgayLechLienTiepBao} onChange={(e) => set({ soNgayLechLienTiepBao: e.target.value })} />
          <TextInput label="Khối lượng tối thiểu để đánh giá (%)" inputMode="decimal" value={form.khoiLuongToiThieu} onChange={(e) => set({ khoiLuongToiThieu: e.target.value })} hint="Của khối lượng bình quân ngày của dòng; ngày ít hơn thì không đánh giá lệch." />
        </div>
        <CheckInput checked={form.tinhLaiKhiCoSuKien} onChange={(e) => set({ tinhLaiKhiCoSuKien: e.target.checked })}>
          Tính lại ngay khi nhật ký được xác nhận, thẻ chấm công được duyệt hoặc phiếu xuất ghi sổ
        </CheckInput>
      </FormSection>
      <FormSection title="Kế hoạch huy động nguồn lực">
        <div className="ui-luoi-o">
          <TextInput label="Tầm nhìn (tháng)" inputMode="numeric" value={form.tamNhinHuyDongThang} onChange={(e) => set({ tamNhinHuyDongThang: e.target.value })} />
          <TextInput label="Số tuần đầu chia theo tuần" inputMode="numeric" value={form.soTuanChiaTuanHuyDong} onChange={(e) => set({ soTuanChiaTuanHuyDong: e.target.value })} />
          <TextInput label="Giờ chạy máy bình quân một ngày" inputMode="numeric" value={form.gioChayMayBinhQuanNgay} onChange={(e) => set({ gioChayMayBinhQuanNgay: e.target.value })} />
        </div>
      </FormSection>
      {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
      {saved && <Notice tone="dat">Đã lưu cấu hình sản lượng.</Notice>}
      <FormActions>
        <ActionButton
          action={async () => {
            setSaved(false);
            const { payload, errors: invalid } = toOutputConfigPayload(form);
            setErrors(invalid);
            if (!payload) throw new Error('Cấu hình chưa hợp lệ.');
            return api.put('/cau-hinh-san-luong', payload);
          }}
          onDone={() => setSaved(true)}
        >
          Lưu cấu hình sản lượng
        </ActionButton>
      </FormActions>
    </>
  );
}

function LossAllowances() {
  const [version, setVersion] = useState(0);
  const [adding, setAdding] = useState(false);
  const rows = useLoad(() => api.get<LossAllowanceRow[]>('/hao-hut-cho-phep'), [version]);
  const reload = () => setVersion((v) => v + 1);
  const columns: Column<LossAllowanceRow>[] = [
    { key: 'ap-dung', header: 'Áp dụng cho', wide: true, render: (r) => (r.vatTuId ? `${r.maVatTu ?? ''} ${r.vatTu ?? ''}`.trim() : `Nhóm: ${r.nhomVatTu ?? ''}`) },
    { key: 'ty-le', header: 'Hao hụt cho phép', numeric: true, render: (r) => `${bpToPercentText(r.tyLeChoPhepPhanVan)}%` },
    { key: 'gom', header: 'Định mức kho', render: (r) => (r.dinhMucDaGomHaoHut ? <StatusBadge tone="tin">Đã gồm hao hụt</StatusBadge> : <StatusBadge tone="cho">Chưa gồm — cộng thêm</StatusBadge>) },
    { key: 'hieu-luc', header: 'Hiệu lực từ', render: (r) => formatDate(r.hieuLucTu) },
    { key: 'ghi-chu', header: 'Ghi chú', render: (r) => r.ghiChu ?? '—' },
    {
      key: 'nut', header: '', render: (r) => (
        <ActionButton small variant="chu" confirm="Xóa dòng hao hụt cho phép này? Các kỳ đã xem sẽ tính lại theo dòng còn lại." action={() => api.delete(`/hao-hut-cho-phep/${r.id}`)} onDone={reload}>
          Xóa
        </ActionButton>
      ),
    },
  ];
  return (
    <>
      <p className="ui-chu-phu">Không sửa dòng: muốn đổi tỷ lệ thì thêm dòng mới có hiệu lực từ ngày mới. Vật tư chưa có dòng nào thì bảng hao hụt dùng ngưỡng vượt định mức của kho để tô màu.</p>
      <Status state={rows}>{(list) => <DataTable caption="Hao hụt vật tư cho phép" columns={columns} rows={list} rowKey={(r) => r.id} empty={{ title: 'Chưa cấu hình hao hụt cho phép nào.' }} />}</Status>
      <FormActions>
        <Button onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden="true" /> Thêm hao hụt cho phép
        </Button>
      </FormActions>
      {adding && <AllowanceDialog onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
    </>
  );
}

function AllowanceDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState<LossAllowanceForm>(emptyAllowanceForm(todayVietnam()));
  const [errors, setErrors] = useState<string[]>([]);
  const materials = useLoad(() => api.get<Material[]>('/vat-tu').catch(() => [] as Material[]), []);
  const set = (patch: Partial<LossAllowanceForm>) => setForm({ ...form, ...patch });
  const groups = [...new Set((materials.data ?? []).map((m) => m.nhom).filter((g): g is string => Boolean(g)))].sort((a, b) => a.localeCompare(b, 'vi'));
  return (
    <Dialog open title="Thêm hao hụt cho phép" onClose={onClose}>
      <div className="ui-luoi-o">
        <SelectInput label="Áp dụng theo" value={form.theo} onChange={(e) => set({ theo: e.target.value as LossAllowanceForm['theo'] })}>
          <option value="NHOM">Nhóm vật tư</option>
          <option value="VAT_TU">Một vật tư</option>
        </SelectInput>
        {form.theo === 'NHOM' ? (
          <SelectInput label="Nhóm vật tư" required value={form.nhomVatTu} onChange={(e) => set({ nhomVatTu: e.target.value })}>
            <option value="">Chọn nhóm</option>
            {groups.map((g) => <option key={g} value={g}>{g}</option>)}
          </SelectInput>
        ) : (
          <SelectInput label="Vật tư" required value={form.vatTuId} onChange={(e) => set({ vatTuId: e.target.value })}>
            <option value="">Chọn vật tư</option>
            {(materials.data ?? []).map((m) => <option key={m.id} value={m.id}>{`${m.ma} ${m.ten}`}</option>)}
          </SelectInput>
        )}
        <TextInput label="Tỷ lệ hao hụt cho phép (%)" required inputMode="decimal" value={form.tyLe} onChange={(e) => set({ tyLe: e.target.value })} />
        <DateInput label="Hiệu lực từ" required value={form.hieuLucTu} onChange={(e) => set({ hieuLucTu: e.target.value })} />
        <TextInput label="Ghi chú" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      </div>
      <CheckInput checked={form.dinhMucDaGomHaoHut} onChange={(e) => set({ dinhMucDaGomHaoHut: e.target.checked })}>
        Định mức vật tư ở kho đã gồm hao hụt (không cộng thêm khi tính lượng được phép)
      </CheckInput>
      {errors.length > 0 && <Notice tone="loi">{errors.join(' ')}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onClose}>
          Thôi
        </Button>
        <ActionButton
          action={async () => {
            const { payload, errors: invalid } = toAllowancePayload(form);
            setErrors(invalid);
            if (!payload) throw new Error('Thông tin chưa hợp lệ.');
            return api.post('/hao-hut-cho-phep', payload);
          }}
          onDone={onDone}
        >
          Lưu
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}
