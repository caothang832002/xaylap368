// M19-8 (docs/52 mục 6.8): cấu hình nhân sự cho người có NHAN_SU_CAU_HINH — số ngày báo trước, loại hợp đồng (nhãn CHUA-DOI-CHIEU,
// pháp chế 368 sửa theo văn bản — đề xuất PL-57), ký hiệu công, nhóm tệp, lý do nghỉ việc, loại chứng chỉ, loại khóa đào tạo, ánh xạ
// chức danh → vai trò (chỉ để đề xuất), danh mục chức danh. Cấu hình lương (`luong`, thành phần lương) ở màn hình Bảng lương (M19-10).
// Bộ mặc định chỉ để chạy thử — phần riêng của 368 là cấu hình, không viết cứng (CLAUDE.md).
import { useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, Collapsible, DataTable, FormActions, FormSection, Notice, PageHeader, SelectInput, StatusBadge, TextInput } from '../components/ui';
import { GROUP_LABELS, hrRights, type JobGroup, type JobTitle, type NhanSuConfig } from '../hr/model';
import { hrTabs } from './EmployeesPage';

type CodeList = 'nhomTep' | 'lyDoNghi' | 'loaiKhoaDaoTao';

const CODE_LISTS: [CodeList, string][] = [
  ['nhomTep', 'Nhóm tệp hồ sơ'],
  ['lyDoNghi', 'Lý do nghỉ việc'],
  ['loaiKhoaDaoTao', 'Loại khóa đào tạo'],
];

export function HrConfigPage() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = hrRights(me.data);
  const config = useLoad(() => api.get<NhanSuConfig>('/cau-hinh/nhan-su'), []);
  const titles = useLoad(() => api.get<JobTitle[]>('/chuc-danh'), []);
  return (
    <section>
      <PageHeader title="Cấu hình nhân sự" />
      {hrTabs('cau-hinh', rights)}
      {me.data && !rights.cauHinh && <Notice passive>Bạn xem được cấu hình. Chỉ người có quyền cấu hình nhân sự (toàn công ty) mới sửa.</Notice>}
      <Status state={config}>{(c) => <ConfigForm initial={c} canSave={rights.cauHinh} onSaved={config.reload} />}</Status>
      <Status state={titles}>{(rows) => <JobTitles rows={rows} canEdit={rights.cauHinh || rights.suaHoSo} onSaved={titles.reload} />}</Status>
    </section>
  );
}

function ConfigForm({ initial, canSave, onSaved }: { initial: NhanSuConfig; canSave: boolean; onSaved: () => void }) {
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const num = (key: 'baoTruocHetHanNgay' | 'baoTruocHetThuViecNgay' | 'baoTruocHetHanChungChiNgay', v: string) => setC({ ...c, [key]: Number(v.replace(/\D/g, '') || '0') });
  const save = async () => {
    setError(null);
    setDone(false);
    const blank = [...c.nhomTep, ...c.lyDoNghi, ...c.loaiKhoaDaoTao, ...c.loaiHopDong, ...c.kyHieuCong, ...c.loaiChungChi].some((x) => !x.ma.trim() || !x.ten.trim());
    if (blank) {
      setError('Mỗi dòng danh mục cần có mã và tên.');
      return;
    }
    setBusy(true);
    try {
      await api.put('/cau-hinh/nhan-su', c);
      setDone(true);
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const ro = !canSave;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {error && <Notice tone="loi">{error}</Notice>}
      {done && <Notice tone="dat">Đã lưu cấu hình nhân sự.</Notice>}
      <FormSection title="Nhắc hạn (số ngày báo trước)">
        <TextInput label="Hợp đồng sắp hết hạn" inputMode="numeric" disabled={ro} value={c.baoTruocHetHanNgay} onChange={(e) => num('baoTruocHetHanNgay', e.target.value)} />
        <TextInput label="Sắp hết thử việc" inputMode="numeric" disabled={ro} value={c.baoTruocHetThuViecNgay} onChange={(e) => num('baoTruocHetThuViecNgay', e.target.value)} />
        <TextInput label="Chứng chỉ sắp hết hạn" inputMode="numeric" disabled={ro} value={c.baoTruocHetHanChungChiNgay} onChange={(e) => num('baoTruocHetHanChungChiNgay', e.target.value)} />
      </FormSection>
      <Card title="Loại hợp đồng lao động">
        <p><StatusBadge tone="cho">CHUA-DOI-CHIEU</StatusBadge> Bộ mặc định chỉ để chạy thử; pháp chế 368 sửa theo văn bản (đề xuất PL-57).</p>
        {c.loaiHopDong.map((t, i) => (
          <div key={i} className="ui-dong-lap">
            <TextInput label="Mã" disabled={ro} value={t.ma} onChange={(e) => setC({ ...c, loaiHopDong: c.loaiHopDong.map((x, j) => (j === i ? { ...x, ma: e.target.value } : x)) })} />
            <TextInput label="Tên" disabled={ro} value={t.ten} onChange={(e) => setC({ ...c, loaiHopDong: c.loaiHopDong.map((x, j) => (j === i ? { ...x, ten: e.target.value } : x)) })} />
            <CheckInput disabled={ro} checked={t.coThoiHan} onChange={(e) => setC({ ...c, loaiHopDong: c.loaiHopDong.map((x, j) => (j === i ? { ...x, coThoiHan: e.target.checked } : x)) })}>Có thời hạn</CheckInput>
            <CheckInput disabled={ro} checked={t.laHopDongLaoDong} onChange={(e) => setC({ ...c, loaiHopDong: c.loaiHopDong.map((x, j) => (j === i ? { ...x, laHopDongLaoDong: e.target.checked } : x)) })}>Là hợp đồng lao động</CheckInput>
            <CheckInput disabled={ro} checked={t.tinhBaoHiemBatBuoc} onChange={(e) => setC({ ...c, loaiHopDong: c.loaiHopDong.map((x, j) => (j === i ? { ...x, tinhBaoHiemBatBuoc: e.target.checked } : x)) })}>Tính bảo hiểm bắt buộc</CheckInput>
            {!ro && <Button variant="chu" onClick={() => setC({ ...c, loaiHopDong: c.loaiHopDong.filter((_, j) => j !== i) })}>Bỏ loại này</Button>}
          </div>
        ))}
        {!ro && <Button variant="phu" onClick={() => setC({ ...c, loaiHopDong: [...c.loaiHopDong, { ma: '', ten: '', coThoiHan: true, laHopDongLaoDong: true, tinhBaoHiemBatBuoc: true }] })}>Thêm loại hợp đồng</Button>}
      </Card>
      <Collapsible title={`Ký hiệu công (${c.kyHieuCong.length})`}>
        {c.kyHieuCong.map((k, i) => (
          <div key={i} className="ui-dong-lap">
            <TextInput label="Ký hiệu" disabled={ro} value={k.ma} onChange={(e) => setC({ ...c, kyHieuCong: c.kyHieuCong.map((x, j) => (j === i ? { ...x, ma: e.target.value } : x)) })} />
            <TextInput label="Tên" disabled={ro} value={k.ten} onChange={(e) => setC({ ...c, kyHieuCong: c.kyHieuCong.map((x, j) => (j === i ? { ...x, ten: e.target.value } : x)) })} />
            <TextInput label="Công quy đổi (phần vạn, 10000 = 1 công)" inputMode="numeric" disabled={ro} value={k.congPhanVan} onChange={(e) => setC({ ...c, kyHieuCong: c.kyHieuCong.map((x, j) => (j === i ? { ...x, congPhanVan: Math.min(10000, Number(e.target.value.replace(/\D/g, '') || '0')) } : x)) })} />
            <CheckInput disabled={ro} checked={k.tinhLuong} onChange={(e) => setC({ ...c, kyHieuCong: c.kyHieuCong.map((x, j) => (j === i ? { ...x, tinhLuong: e.target.checked } : x)) })}>Tính lương</CheckInput>
            <CheckInput disabled={ro} checked={k.truPhepNam} onChange={(e) => setC({ ...c, kyHieuCong: c.kyHieuCong.map((x, j) => (j === i ? { ...x, truPhepNam: e.target.checked } : x)) })}>Trừ phép năm</CheckInput>
          </div>
        ))}
      </Collapsible>
      <Collapsible title={`Loại chứng chỉ (${c.loaiChungChi.length})`}>
        {c.loaiChungChi.map((k, i) => (
          <div key={i} className="ui-dong-lap">
            <TextInput label="Mã" disabled={ro} value={k.ma} onChange={(e) => setC({ ...c, loaiChungChi: c.loaiChungChi.map((x, j) => (j === i ? { ...x, ma: e.target.value } : x)) })} />
            <TextInput label="Tên" disabled={ro} value={k.ten} onChange={(e) => setC({ ...c, loaiChungChi: c.loaiChungChi.map((x, j) => (j === i ? { ...x, ten: e.target.value } : x)) })} />
            <CheckInput disabled={ro} checked={k.hanhNghe} onChange={(e) => setC({ ...c, loaiChungChi: c.loaiChungChi.map((x, j) => (j === i ? { ...x, hanhNghe: e.target.checked } : x)) })}>Chứng chỉ hành nghề</CheckInput>
            <CheckInput disabled={ro} checked={k.vanHanhMay} onChange={(e) => setC({ ...c, loaiChungChi: c.loaiChungChi.map((x, j) => (j === i ? { ...x, vanHanhMay: e.target.checked } : x)) })}>Vận hành máy</CheckInput>
          </div>
        ))}
        {!ro && <Button variant="phu" onClick={() => setC({ ...c, loaiChungChi: [...c.loaiChungChi, { ma: '', ten: '', hanhNghe: false, vanHanhMay: false }] })}>Thêm loại chứng chỉ</Button>}
      </Collapsible>
      {CODE_LISTS.map(([key, title]) => (
        <Collapsible key={key} title={`${title} (${c[key].length})`}>
          {c[key].map((x, i) => (
            <div key={i} className="ui-dong-lap">
              <TextInput label="Mã" disabled={ro} value={x.ma} onChange={(e) => setC({ ...c, [key]: c[key].map((y, j) => (j === i ? { ...y, ma: e.target.value } : y)) })} />
              <TextInput label="Tên" disabled={ro} value={x.ten} onChange={(e) => setC({ ...c, [key]: c[key].map((y, j) => (j === i ? { ...y, ten: e.target.value } : y)) })} />
              {!ro && <Button variant="chu" onClick={() => setC({ ...c, [key]: c[key].filter((_, j) => j !== i) })}>Bỏ</Button>}
            </div>
          ))}
          {!ro && <Button variant="phu" onClick={() => setC({ ...c, [key]: [...c[key], { ma: '', ten: '' }] })}>Thêm dòng</Button>}
        </Collapsible>
      ))}
      <Collapsible title={`Ánh xạ chức danh → vai trò theo dự án (${c.anhXaChucDanhVaiTro.length})`}>
        <p className="ui-chu-phu ui-chu-nho">Chỉ để đề xuất khi xác nhận điều động; người quản lý người dùng bấm áp, phần mềm không tự gán quyền.</p>
        {c.anhXaChucDanhVaiTro.map((x, i) => (
          <div key={i} className="ui-dong-lap">
            <TextInput label="Mã chức danh" disabled={ro} value={x.chucDanh} onChange={(e) => setC({ ...c, anhXaChucDanhVaiTro: c.anhXaChucDanhVaiTro.map((y, j) => (j === i ? { ...y, chucDanh: e.target.value } : y)) })} />
            <TextInput label="Vai trò" disabled={ro} value={x.vaiTro} onChange={(e) => setC({ ...c, anhXaChucDanhVaiTro: c.anhXaChucDanhVaiTro.map((y, j) => (j === i ? { ...y, vaiTro: e.target.value } : y)) })} />
            {!ro && <Button variant="chu" onClick={() => setC({ ...c, anhXaChucDanhVaiTro: c.anhXaChucDanhVaiTro.filter((_, j) => j !== i) })}>Bỏ</Button>}
          </div>
        ))}
        {!ro && <Button variant="phu" onClick={() => setC({ ...c, anhXaChucDanhVaiTro: [...c.anhXaChucDanhVaiTro, { chucDanh: '', vaiTro: '' }] })}>Thêm ánh xạ</Button>}
      </Collapsible>
      {canSave && <FormActions><Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : 'Lưu cấu hình'}</Button></FormActions>}
    </form>
  );
}

function JobTitles({ rows, canEdit, onSaved }: { rows: JobTitle[]; canEdit: boolean; onSaved: () => void }) {
  const [draft, setDraft] = useState({ ma: '', ten: '', nhom: 'KY_THUAT' as JobGroup });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Chức danh">
      {error && <Notice tone="loi">{error}</Notice>}
      <DataTable caption="Chức danh" rowKey={(t) => t.id} rows={rows} empty={{ title: 'Chưa có chức danh' }} columns={[
        { key: 'ma', header: 'Mã', render: (t) => t.ma },
        { key: 'ten', header: 'Tên', wide: true, render: (t) => t.ten },
        { key: 'nhom', header: 'Nhóm', render: (t) => GROUP_LABELS[t.nhom] },
        { key: 'dung', header: 'Đang dùng', render: (t) => (canEdit
          ? <Button small variant="chu" disabled={busy} onClick={() => void run(() => api.put(`/chuc-danh/${t.id}`, { ma: t.ma, ten: t.ten, nhom: t.nhom, nghe: t.nghe, dangDung: !t.dangDung }))}>{t.dangDung ? 'Đang dùng — ngừng' : 'Ngừng — dùng lại'}</Button>
          : t.dangDung ? 'Có' : 'Không') },
      ]} />
      {canEdit && (
        <div className="ui-thanh">
          <TextInput label="Mã (IN HOA, không dấu)" value={draft.ma} onChange={(e) => setDraft({ ...draft, ma: e.target.value.toUpperCase() })} />
          <TextInput label="Tên chức danh" value={draft.ten} onChange={(e) => setDraft({ ...draft, ten: e.target.value })} />
          <SelectInput label="Nhóm" value={draft.nhom} onChange={(e) => setDraft({ ...draft, nhom: e.target.value as JobGroup })}>
            {(Object.keys(GROUP_LABELS) as JobGroup[]).map((g) => <option key={g} value={g}>{GROUP_LABELS[g]}</option>)}
          </SelectInput>
          <Button variant="phu" disabled={busy || !draft.ma || !draft.ten.trim()} onClick={() => void run(async () => { await api.post('/chuc-danh', { ...draft, nghe: null }); setDraft({ ma: '', ten: '', nhom: 'KY_THUAT' }); })}>Thêm chức danh</Button>
        </div>
      )}
    </Card>
  );
}
