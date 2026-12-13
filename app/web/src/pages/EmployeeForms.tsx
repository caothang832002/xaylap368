// M19-8 (docs/52 mục 6.1, 6.2; docs/60 GD-3): lập, sửa hồ sơ nhân viên; lập hợp đồng lao động (kể cả "lập hợp đồng tiếp" điền sẵn từ
// hợp đồng cũ) và sửa hợp đồng nháp. Biểu mẫu kiểu GD-3: khối gập mở, nhãn trên ô, tiền hiện dạng 1.234.567.890 đồng dưới ô, nút lưu
// trong thanh cố định cuối màn hình trên điện thoại. Máy chủ kiểm lại mọi ràng buộc; PL-57, PL-61 chỉ cảnh báo sau khi lưu.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, CheckInput, Collapsible, DateInput, FormActions, FormSection, Notice, PageHeader, SelectInput, TextArea, TextInput } from '../components/ui';
import { formatMoney } from '../format';
import {
  contractBody,
  contractDraftProblems,
  probationDateProblem,
  EDUCATION_LABELS,
  emptyContractDraft,
  GENDER_LABELS,
  KIND_LABELS,
  nextContractDraft,
  PRIVATE_FIELD_LABELS,
  SALARY_UNIT_LABELS,
  STATUS_LABELS,
  type ContractDetail,
  type ContractDraft,
  type ContractType,
  type EmployeeDetail,
  type EmployeeKind,
  type EmployeeListItem,
  type EmployeeStatus,
  type JobTitle,
  type NhanSuConfig,
  type PrivateView,
  type SalaryUnit,
} from '../hr/model';
import { href } from '../router';

interface OrgUnit { id: string; code: string; name: string }

interface EmployeeDraft {
  ma: string; hoTen: string; gioiTinh: string; ngaySinh: string; donViId: string; chucDanhId: string; quanLyId: string; loai: EmployeeKind;
  trinhDo: string; chuyenNganh: string; soThangKinhNghiemTruoc: string; ngayVao: string; ngayNghi: string; lyDoNghi: string; trangThai: EmployeeStatus; ghiChu: string;
}

const emptyEmployee = (): EmployeeDraft => ({
  ma: '', hoTen: '', gioiTinh: '', ngaySinh: '', donViId: '', chucDanhId: '', quanLyId: '', loai: 'VAN_PHONG', trinhDo: '', chuyenNganh: '',
  soThangKinhNghiemTruoc: '0', ngayVao: '', ngayNghi: '', lyDoNghi: '', trangThai: 'CHINH_THUC', ghiChu: '',
});

function fromDetail(e: EmployeeDetail): EmployeeDraft {
  return {
    ma: e.ma, hoTen: e.hoTen, gioiTinh: e.gioiTinh ?? '', ngaySinh: e.ngaySinh ?? '', donViId: e.donVi.id, chucDanhId: e.chucDanh?.id ?? '', quanLyId: e.quanLy?.id ?? '',
    loai: e.loai, trinhDo: e.trinhDo ?? '', chuyenNganh: e.chuyenNganh ?? '', soThangKinhNghiemTruoc: String(e.soThangKinhNghiemTruoc), ngayVao: e.ngayVao ?? '',
    ngayNghi: e.ngayNghi ?? '', lyDoNghi: e.lyDoNghi ?? '', trangThai: e.trangThai, ghiChu: e.ghiChu ?? '',
  };
}

/** Kiểm trước khi gửi hồ sơ nhân viên (máy chủ vẫn kiểm lại). */
export function employeeProblems(d: EmployeeDraft): Record<string, string> {
  const out: Record<string, string> = {};
  if (!d.ma.trim()) out.ma = 'Cần mã nhân viên.';
  if (!d.hoTen.trim()) out.hoTen = 'Cần họ tên.';
  if (!d.donViId) out.donViId = 'Cần chọn đơn vị.';
  if (!/^\d+$/.test(d.soThangKinhNghiemTruoc) || Number(d.soThangKinhNghiemTruoc) > 720) out.soThangKinhNghiemTruoc = 'Số tháng là số nguyên từ 0 đến 720.';
  if (d.ngayVao && d.ngayNghi && d.ngayNghi < d.ngayVao) out.ngayNghi = 'Ngày nghỉ không được trước ngày vào.';
  return out;
}

function employeeBody(d: EmployeeDraft) {
  const nul = (v: string) => (v.trim() ? v.trim() : null);
  return {
    ma: d.ma.trim(), hoTen: d.hoTen.trim(), gioiTinh: nul(d.gioiTinh), ngaySinh: nul(d.ngaySinh), donViId: d.donViId, chucDanhId: nul(d.chucDanhId), quanLyId: nul(d.quanLyId),
    loai: d.loai, trinhDo: nul(d.trinhDo), chuyenNganh: nul(d.chuyenNganh), soThangKinhNghiemTruoc: Number(d.soThangKinhNghiemTruoc), ngayVao: nul(d.ngayVao),
    ngayNghi: nul(d.ngayNghi), lyDoNghi: nul(d.lyDoNghi), trangThai: d.trangThai, ghiChu: nul(d.ghiChu),
  };
}

export function EmployeeEditPage({ id }: { id: string | null }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const state = useLoad(async () => {
    const [config, units, titles, people, detail] = await Promise.all([
      api.get<NhanSuConfig>('/cau-hinh/nhan-su'),
      api.get<OrgUnit[]>('/don-vi'),
      api.get<JobTitle[]>('/chuc-danh'),
      api.get<EmployeeListItem[]>('/nhan-vien'),
      id ? api.get<EmployeeDetail>(`/nhan-vien/${id}`) : Promise.resolve(null),
    ]);
    return { config, units, titles, people, detail };
  }, [id]);
  const canPrivate = (me.data?.vaiTro ?? []).some((r) => r.duAnId === null && r.quyen.includes('NHAN_SU_RIENG_TU_XEM'));
  return (
    <section>
      <Breadcrumb items={[{ label: 'Nhân sự', href: href('nhan-su') }, ...(id && state.data?.detail ? [{ label: state.data.detail.hoTen, href: href(`nhan-su/${id}`) }] : []), { label: id ? 'Sửa hồ sơ' : 'Lập hồ sơ' }]} />
      <PageHeader title={id ? 'Sửa hồ sơ nhân viên' : 'Lập hồ sơ nhân viên'} />
      <Status state={state}>{(data) => <EmployeeForm {...data} id={id} canPrivate={canPrivate} />}</Status>
    </section>
  );
}

function EmployeeForm({ id, config, units, titles, people, detail, canPrivate }: { id: string | null; config: NhanSuConfig; units: OrgUnit[]; titles: JobTitle[]; people: EmployeeListItem[]; detail: EmployeeDetail | null; canPrivate: boolean }) {
  const [d, setD] = useState<EmployeeDraft>(() => (detail ? fromDetail(detail) : emptyEmployee()));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<EmployeeDetail | null>(null);
  const [priv, setPriv] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (!id || !canPrivate) return;
    api.get<PrivateView>(`/nhan-vien/${id}/rieng-tu`).then((p) => setPriv(Object.fromEntries(PRIVATE_FIELD_LABELS.map(([k]) => [k, p[k] === null || p[k] === undefined ? '' : String(p[k])])))).catch(() => setPriv(null));
  }, [id, canPrivate]);
  const set = <K extends keyof EmployeeDraft>(key: K, value: EmployeeDraft[K]) => setD({ ...d, [key]: value });
  const save = async () => {
    const problems = employeeProblems(d);
    setErrors(problems);
    setError(null);
    if (Object.keys(problems).length) return;
    setBusy(true);
    try {
      const result = id ? await api.put<EmployeeDetail>(`/nhan-vien/${id}`, employeeBody(d)) : await api.post<EmployeeDetail>('/nhan-vien', employeeBody(d));
      if (id && priv && canPrivate) {
        const body = Object.fromEntries(Object.entries(priv).map(([k, v]) => [k, k === 'soNguoiPhuThuoc' ? (v ? Number(v) : null) : v.trim() ? v.trim() : null]));
        await api.put(`/nhan-vien/${id}/rieng-tu`, body);
      }
      const warnings = (result.canhBaoTrung?.length ?? 0) + (result.canhBao?.length ?? 0);
      if (warnings) setSaved(result);
      else window.location.hash = href(`nhan-su/${result.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  if (saved) {
    return (
      <>
        {saved.canhBaoTrung?.length ? <Notice tone="cho" title="Có hồ sơ trùng họ tên và ngày sinh">{saved.canhBaoTrung.map((x) => `${x.ma} — ${x.hoTen} (${STATUS_LABELS[x.trangThai]})`).join('; ')}. Đã lưu; nếu là cùng một người quay lại làm việc thì dùng lại hồ sơ cũ.</Notice> : null}
        {saved.canhBao?.map((w, i) => <Notice key={i} tone="cho">{w}</Notice>)}
        <a href={href(`nhan-su/${saved.id}`)}>Mở hồ sơ {saved.hoTen}</a>
      </>
    );
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {error && <Notice tone="loi">{error}</Notice>}
      <FormSection title="Thông tin chung">
        <TextInput label="Mã nhân viên" required value={d.ma} error={errors.ma} onChange={(e) => set('ma', e.target.value)} />
        <TextInput label="Họ tên" required value={d.hoTen} error={errors.hoTen} onChange={(e) => set('hoTen', e.target.value)} />
        <SelectInput label="Giới tính" value={d.gioiTinh} onChange={(e) => set('gioiTinh', e.target.value)}>
          <option value="">—</option>
          {Object.entries(GENDER_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <DateInput label="Ngày sinh" value={d.ngaySinh} onChange={(e) => set('ngaySinh', e.target.value)} />
        <SelectInput label="Đơn vị" required value={d.donViId} error={errors.donViId} onChange={(e) => set('donViId', e.target.value)}>
          <option value="">Chọn đơn vị</option>
          {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </SelectInput>
        <SelectInput label="Chức danh" value={d.chucDanhId} onChange={(e) => set('chucDanhId', e.target.value)}>
          <option value="">—</option>
          {titles.filter((t) => t.dangDung || t.id === d.chucDanhId).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </SelectInput>
        <SelectInput label="Quản lý trực tiếp" value={d.quanLyId} onChange={(e) => set('quanLyId', e.target.value)}>
          <option value="">—</option>
          {people.filter((p) => p.id !== id && p.trangThai !== 'DA_NGHI').map((p) => <option key={p.id} value={p.id}>{p.ma} — {p.hoTen}</option>)}
        </SelectInput>
        <SelectInput label="Loại" value={d.loai} onChange={(e) => set('loai', e.target.value as EmployeeKind)}>
          {(Object.keys(KIND_LABELS) as EmployeeKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
        </SelectInput>
      </FormSection>
      <Collapsible title="Trình độ, kinh nghiệm">
        <SelectInput label="Trình độ" value={d.trinhDo} onChange={(e) => set('trinhDo', e.target.value)}>
          <option value="">—</option>
          {Object.entries(EDUCATION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        <TextInput label="Chuyên ngành" value={d.chuyenNganh} onChange={(e) => set('chuyenNganh', e.target.value)} />
        <TextInput label="Số tháng kinh nghiệm trước khi vào 368" inputMode="numeric" value={d.soThangKinhNghiemTruoc} error={errors.soThangKinhNghiemTruoc} onChange={(e) => set('soThangKinhNghiemTruoc', e.target.value.replace(/\D/g, ''))} />
      </Collapsible>
      <FormSection title="Làm việc tại 368">
        <DateInput label="Ngày vào" value={d.ngayVao} onChange={(e) => set('ngayVao', e.target.value)} />
        <SelectInput label="Trạng thái" value={d.trangThai} onChange={(e) => set('trangThai', e.target.value as EmployeeStatus)}>
          {(Object.keys(STATUS_LABELS) as EmployeeStatus[]).map((k) => <option key={k} value={k}>{STATUS_LABELS[k]}</option>)}
        </SelectInput>
        {d.trangThai === 'DA_NGHI' && (
          <>
            <DateInput label="Ngày nghỉ" value={d.ngayNghi} error={errors.ngayNghi} onChange={(e) => set('ngayNghi', e.target.value)} />
            <SelectInput label="Lý do nghỉ" value={d.lyDoNghi} onChange={(e) => set('lyDoNghi', e.target.value)}>
              <option value="">—</option>
              {config.lyDoNghi.map((r) => <option key={r.ma} value={r.ma}>{r.ten}</option>)}
            </SelectInput>
            <p className="ui-chu-phu ui-chu-nho">Phần mềm không tự khóa tài khoản: quản trị nhận nhắc để khóa và gỡ vai trò.</p>
          </>
        )}
        <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => set('ghiChu', e.target.value)} />
      </FormSection>
      {id && canPrivate && priv && (
        <Collapsible title="Dữ liệu riêng tư (mỗi lần sửa ghi nhật ký truy cập)">
          {PRIVATE_FIELD_LABELS.map(([key, text]) => key === 'ngayCap'
            ? <DateInput key={key} label={text} value={priv[key] ?? ''} onChange={(e) => setPriv({ ...priv, [key]: e.target.value })} />
            : <TextInput key={key} label={key === 'phuThuocTuThang' ? `${text} (YYYY-MM)` : text} value={priv[key] ?? ''} onChange={(e) => setPriv({ ...priv, [key]: e.target.value })} />)}
        </Collapsible>
      )}
      <FormActions>
        <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu hồ sơ'}</Button>
      </FormActions>
    </form>
  );
}

// ---------------------------------------------------------------- Hợp đồng lao động

/**
 * Lập hợp đồng (fromId: "lập hợp đồng tiếp" điền sẵn từ hợp đồng cũ) hoặc sửa hợp đồng nháp (editId). Sau khi lưu, chuyển về thẻ
 * Hợp đồng lao động của nhân viên — cảnh báo PL-57, PL-61 hiện ở chi tiết hợp đồng.
 */
export function LaborContractEditPage({ employeeId, fromId, editId }: { employeeId: string; fromId: string | null; editId: string | null }) {
  const state = useLoad(async () => {
    const [employee, types, titles, units, source] = await Promise.all([
      api.get<EmployeeDetail>(`/nhan-vien/${employeeId}`),
      api.get<{ doiChieu: string; loai: ContractType[] }>('/hop-dong-lao-dong/loai'),
      api.get<JobTitle[]>('/chuc-danh'),
      api.get<OrgUnit[]>('/don-vi'),
      fromId || editId ? api.get<ContractDetail>(`/hop-dong-lao-dong/${editId ?? fromId}`) : Promise.resolve(null),
    ]);
    return { employee, types, titles, units, source };
  }, [employeeId, fromId, editId]);
  return (
    <section>
      <Breadcrumb items={[{ label: 'Nhân sự', href: href('nhan-su') }, { label: state.data?.employee.hoTen ?? 'Nhân viên', href: href(`nhan-su/${employeeId}/hop-dong`) }, { label: editId ? 'Sửa hợp đồng nháp' : 'Lập hợp đồng lao động' }]} />
      <PageHeader title={editId ? 'Sửa hợp đồng lao động (nháp)' : fromId ? 'Lập hợp đồng tiếp' : 'Lập hợp đồng lao động'} />
      <Status state={state}>
        {(data) => {
          const initial = data.source && editId ? draftOf(data.source) : data.source ? nextContractDraft(data.source) : { ...emptyContractDraft(), chucDanhId: data.employee.chucDanh?.id ?? '', donViId: data.employee.donVi.id };
          return <ContractForm employee={data.employee} types={data.types} titles={data.titles} units={data.units} initial={initial} editId={editId} salaryHidden={data.source !== null && !data.source.duocXemLuong} />;
        }}
      </Status>
    </section>
  );
}

function draftOf(c: ContractDetail): ContractDraft {
  return {
    so: c.so, loai: c.loai, ngayKy: c.ngayKy ?? '', hieuLucTu: c.hieuLucTu, hieuLucDen: c.hieuLucDen ?? '', thuViec: c.thuViec, thuViecTu: c.thuViecTu ?? '', thuViecDen: c.thuViecDen ?? '',
    chucDanhId: c.chucDanhId ?? '', donViId: c.donViId ?? '', noiLamViec: c.noiLamViec ?? '', luong: c.luong ?? '', donViLuong: c.donViLuong,
    phuCap: (c.phuCap ?? []).map((p) => ({ thanhPhan: p.thanhPhan, soTien: p.soTien ?? '' })), luongDongBaoHiem: c.luongDongBaoHiem ?? '', ghiChu: c.ghiChu ?? '',
  };
}

function MoneyInput({ label, value, onChange, required }: { label: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return <TextInput label={label} required={required} inputMode="numeric" value={value} hint={value ? `${formatMoney(value)} đồng` : undefined} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} />;
}

function ContractForm({ employee, types, titles, units, initial, editId, salaryHidden }: { employee: EmployeeDetail; types: { doiChieu: string; loai: ContractType[] }; titles: JobTitle[]; units: OrgUnit[]; initial: ContractDraft; editId: string | null; salaryHidden: boolean }) {
  const [d, setD] = useState<ContractDraft>(initial);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof ContractDraft>(key: K, value: ContractDraft[K]) => setD({ ...d, [key]: value });
  const save = async () => {
    const found = contractDraftProblems(d, types.loai);
    setProblems(found);
    setError(null);
    if (found.length) return;
    setBusy(true);
    try {
      if (editId) await api.put(`/hop-dong-lao-dong/${editId}`, contractBody(d));
      else await api.post(`/nhan-vien/${employee.id}/hop-dong-lao-dong`, contractBody(d));
      window.location.hash = href(`nhan-su/${employee.id}/hop-dong`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Notice passive>Nhân viên: {employee.ma} — {employee.hoTen}. Hợp đồng lưu ở dạng nháp; cho hiệu lực ở thẻ Hợp đồng lao động. Loại hợp đồng mặc định {types.doiChieu}.</Notice>
      {salaryHidden && <Notice tone="cho">Bạn không được xem lương của hợp đồng cũ nên ô lương để trống.</Notice>}
      {problems.length > 0 && <Notice tone="loi" title="Chưa lưu được">{problems.join(' ')}</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      <FormSection title="Hợp đồng">
        <TextInput label="Số hợp đồng" required value={d.so} onChange={(e) => set('so', e.target.value)} />
        <SelectInput label="Loại hợp đồng" required value={d.loai} onChange={(e) => set('loai', e.target.value)}>
          <option value="">Chọn loại</option>
          {types.loai.map((t) => <option key={t.ma} value={t.ma}>{t.ten}{t.coThoiHan ? ' (có thời hạn)' : ''}</option>)}
        </SelectInput>
        <DateInput label="Ngày ký" value={d.ngayKy} onChange={(e) => set('ngayKy', e.target.value)} />
        <DateInput label="Hiệu lực từ" required value={d.hieuLucTu} onChange={(e) => set('hieuLucTu', e.target.value)} />
        <DateInput label="Hiệu lực đến (trống = không thời hạn)" value={d.hieuLucDen} onChange={(e) => set('hieuLucDen', e.target.value)} />
        <CheckInput checked={d.thuViec} onChange={(e) => set('thuViec', e.target.checked)}>Có thử việc</CheckInput>
        {d.thuViec && (
          <>
            <DateInput label="Thử việc từ" value={d.thuViecTu} onChange={(e) => set('thuViecTu', e.target.value)} />
            <DateInput label="Thử việc đến" value={d.thuViecDen} error={probationDateProblem(d) ?? undefined} onChange={(e) => set('thuViecDen', e.target.value)} />
          </>
        )}
      </FormSection>
      <FormSection title="Công việc">
        <SelectInput label="Chức danh" value={d.chucDanhId} onChange={(e) => set('chucDanhId', e.target.value)}>
          <option value="">—</option>
          {titles.map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </SelectInput>
        <SelectInput label="Đơn vị" value={d.donViId} onChange={(e) => set('donViId', e.target.value)}>
          <option value="">—</option>
          {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </SelectInput>
        <TextInput label="Nơi làm việc" value={d.noiLamViec} onChange={(e) => set('noiLamViec', e.target.value)} />
      </FormSection>
      <FormSection title="Lương">
        <MoneyInput label="Mức lương theo hợp đồng" required value={d.luong} onChange={(v) => set('luong', v)} />
        <SelectInput label="Đơn vị lương" value={d.donViLuong} onChange={(e) => set('donViLuong', e.target.value as SalaryUnit)}>
          {(Object.keys(SALARY_UNIT_LABELS) as SalaryUnit[]).map((u) => <option key={u} value={u}>{SALARY_UNIT_LABELS[u]}</option>)}
        </SelectInput>
        <MoneyInput label="Lương làm căn cứ đóng bảo hiểm (nhập, phần mềm không tự suy)" value={d.luongDongBaoHiem} onChange={(v) => set('luongDongBaoHiem', v)} />
      </FormSection>
      <Collapsible title={`Phụ cấp ghi trong hợp đồng (${d.phuCap.length})`}>
        {d.phuCap.map((p, i) => (
          <div key={i} className="ui-dong-lap">
            <TextInput label={`Phụ cấp ${i + 1}`} value={p.thanhPhan} onChange={(e) => set('phuCap', d.phuCap.map((x, j) => (j === i ? { ...x, thanhPhan: e.target.value } : x)))} />
            <MoneyInput label="Số tiền" value={p.soTien} onChange={(v) => set('phuCap', d.phuCap.map((x, j) => (j === i ? { ...x, soTien: v } : x)))} />
            <Button variant="chu" onClick={() => set('phuCap', d.phuCap.filter((_, j) => j !== i))}>Bỏ dòng</Button>
          </div>
        ))}
        <Button variant="phu" onClick={() => set('phuCap', [...d.phuCap, { thanhPhan: '', soTien: '' }])}>Thêm phụ cấp</Button>
      </Collapsible>
      <TextArea label="Ghi chú" value={d.ghiChu} onChange={(e) => set('ghiChu', e.target.value)} />
      <FormActions>
        <Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : editId ? 'Lưu hợp đồng nháp' : 'Lưu nháp hợp đồng'}</Button>
      </FormActions>
    </form>
  );
}
