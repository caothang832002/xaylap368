// M31-5 (docs/64 mục 6.7, 3.1, 5): Quản trị → Chất lượng — mẫu kế hoạch kiểm tra – thử nghiệm (danh sách, lập, sửa nháp, cho hiệu lực,
// ngừng, phiên bản mới), loại thí nghiệm, nhóm nguyên nhân NCR và cấu hình `chatLuong`. Quyền CHAT_LUONG_MAU (máy chủ kiểm).
// - Tham chiếu tiêu chuẩn là chữ do người nhập; phần mềm không nạp số hiệu tiêu chuẩn, mọi dòng hiện "Chưa đối chiếu" (CHUA-DOI-CHIEU)
//   cho tới khi người có quyền gắn văn bản gốc. Không ghi số liệu kỹ thuật cụ thể vào mẫu ví dụ.
// - Sửa mẫu đang hiệu lực = lập phiên bản mới (kế hoạch đã áp giữ phiên bản cũ) — máy chủ quyết, màn hình chỉ đưa đúng nút.
// - Kiểm tra hợp lệ cuối cùng do máy chủ làm; lỗi máy chủ hiện nguyên văn.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, FormActions, Notice, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import {
  blankLine, CHECK_KIND_LABELS, DOSSIER_GROUP_LABELS, DOSSIER_GROUPS, EXAMPLE_TEMPLATE_NOTE, FREQUENCY_LABELS, frequencyText, lineBody, lineProblems, linesToList, parseAges,
  PERFORMER_LABELS, POINT_TYPE_LABELS, STANDARD_NOTE, STANDARD_VERIFIED, type DossierGroup, type QualityConfig, type Template, type TemplateLine, type TestType,
} from '../quality/model';

const SECTIONS = ['mau', 'thi-nghiem', 'chung'] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_LABELS: Record<Section, string> = { mau: 'Mẫu kế hoạch', 'thi-nghiem': 'Loại thí nghiệm', chung: 'Nhóm nguyên nhân, cấu hình' };

export function QualityConfigTab() {
  const [section, setSection] = useState<Section>('mau');
  return (
    <>
      <div className="ui-thanh" role="group" aria-label="Các phần cấu hình chất lượng">
        {SECTIONS.map((s) => (
          <Button key={s} small variant={s === section ? 'chinh' : 'phu'} aria-pressed={s === section} onClick={() => setSection(s)}>
            {SECTION_LABELS[s]}
          </Button>
        ))}
      </div>
      {section === 'mau' && <TemplatesSection />}
      {section === 'thi-nghiem' && <TestTypesSection />}
      {section === 'chung' && <GeneralSection />}
    </>
  );
}

// ------------------------------------------------------------ Mẫu kế hoạch

export function TemplatesSection() {
  const state = useLoad(async () => {
    const [templates, testTypes] = await Promise.all([api.get<Template[]>('/chat-luong/mau-ke-hoach?tatCa=1'), api.get<TestType[]>('/chat-luong/loai-thi-nghiem?tatCa=1')]);
    return { templates, testTypes };
  }, []);
  const [editing, setEditing] = useState<Template | 'moi' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = () => {
    setEditing(null);
    state.reload();
  };
  return (
    <Status state={state}>
      {(d) =>
        editing ? (
          <TemplateEditor template={editing === 'moi' ? null : editing} testTypes={d.testTypes} onCancel={() => setEditing(null)} onSaved={done} />
        ) : (
          <Card title="Mẫu kế hoạch kiểm tra – thử nghiệm" actions={<Button onClick={() => setEditing('moi')}>Lập mẫu</Button>}>
            <Notice tone="tin" passive>{STANDARD_NOTE} {EXAMPLE_TEMPLATE_NOTE}</Notice>
            {error && <Notice tone="loi">{error}</Notice>}
            <DataTable
              caption="Mẫu kế hoạch"
              rows={d.templates}
              rowKey={(t) => t.id}
              empty={{ title: 'Chưa có mẫu kế hoạch', hint: 'Bấm "Lập mẫu" để soạn mẫu đầu tiên.' }}
              columns={[
                { key: 'ma', header: 'Mã', render: (t) => t.ma },
                { key: 'ten', header: 'Tên', wide: true, render: (t) => <>{t.ten}{t.loaiCongViec && <div className="ui-chu-nho">Áp dụng: {t.loaiCongViec}</div>}</> },
                { key: 'phienBan', header: 'Phiên bản', numeric: true, render: (t) => t.phienBan },
                { key: 'trangThai', header: 'Trạng thái', render: (t) => <StatusBadge status={t.trangThai} /> },
                { key: 'dong', header: 'Số dòng', numeric: true, render: (t) => t.cacDong.length },
                {
                  key: 'thaoTac', header: 'Thao tác',
                  render: (t) => (
                    <span className="ui-thanh">
                      {t.trangThai === 'NHAP' && <Button small variant="phu" onClick={() => setEditing(t)}>Sửa</Button>}
                      {t.trangThai === 'NHAP' && <ActionButton small action={() => api.post(`/chat-luong/mau-ke-hoach/${t.id}/hieu-luc`)} onDone={state.reload}>Cho hiệu lực</ActionButton>}
                      {t.trangThai === 'HIEU_LUC' && <ActionButton small variant="phu" confirm={`Ngừng mẫu ${t.ma}? Kế hoạch đã áp vẫn giữ nguyên.`} action={() => api.post(`/chat-luong/mau-ke-hoach/${t.id}/ngung`)} onDone={state.reload}>Ngừng</ActionButton>}
                      {t.trangThai !== 'NHAP' && (
                        <Button
                          small
                          variant="phu"
                          onClick={async () => {
                            setError(null);
                            try {
                              const draft = await api.post<Template>(`/chat-luong/mau-ke-hoach/${t.id}/phien-ban-moi`);
                              setEditing(draft);
                            } catch (e) {
                              setError(errorText(e));
                            }
                          }}
                        >
                          Phiên bản mới
                        </Button>
                      )}
                    </span>
                  ),
                },
              ]}
            />
          </Card>
        )
      }
    </Status>
  );
}

function TemplateEditor({ template, testTypes, onCancel, onSaved }: { template: Template | null; testTypes: TestType[]; onCancel: () => void; onSaved: () => void }) {
  const [code, setCode] = useState(template?.ma ?? '');
  const [name, setName] = useState(template?.ten ?? '');
  const [workType, setWorkType] = useState(template?.loaiCongViec ?? '');
  const [lines, setLines] = useState<TemplateLine[]>(template?.cacDong.length ? template.cacDong : [blankLine()]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problems = lineProblems(lines);
  const patch = (index: number, p: Partial<TemplateLine>) => setLines((ls) => ls.map((l, i) => (i === index ? { ...l, ...p } : l)));
  const move = (index: number, delta: number) =>
    setLines((ls) => {
      const j = index + delta;
      if (j < 0 || j >= ls.length) return ls;
      const next = [...ls];
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  const save = async () => {
    setBusy(true);
    setError(null);
    const body = { ten: name, loaiCongViec: workType.trim() || null, cacDong: lines.map(lineBody) };
    try {
      if (template) await api.put(`/chat-luong/mau-ke-hoach/${template.id}`, body);
      else await api.post('/chat-luong/mau-ke-hoach', { ma: code.trim(), ...body });
      onSaved();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={template ? `Sửa mẫu ${template.ma} — phiên bản ${template.phienBan} (nháp)` : 'Lập mẫu kế hoạch'}>
      <div className="ui-luoi-o">
        {!template && <TextInput label="Mã mẫu" required hint="Chữ không dấu, số, gạch ngang." value={code} onChange={(e) => setCode(e.target.value)} />}
        <TextInput label="Tên mẫu" required value={name} onChange={(e) => setName(e.target.value)} />
        <TextInput label="Loại công việc áp dụng" hint="ví dụ: bê tông bệ trụ, nền đắp" value={workType} onChange={(e) => setWorkType(e.target.value)} />
      </div>
      <p className="ui-chu-phu">{STANDARD_NOTE}</p>
      {lines.map((l, i) => (
        <fieldset key={i} className="ui-nhom-o" aria-label={`Dòng ${i + 1}`}>
          <legend>
            Dòng {i + 1}{' '}
            {l.trangThaiDoiChieu === STANDARD_VERIFIED ? <StatusBadge tone="dat">Đã đối chiếu</StatusBadge> : <StatusBadge tone="cho">Chưa đối chiếu</StatusBadge>}
          </legend>
          <div className="ui-luoi-o">
            <TextArea label="Nội dung kiểm tra" required value={l.noiDung} onChange={(e) => patch(i, { noiDung: e.target.value })} />
            <SelectInput label="Loại" value={l.loai} onChange={(e) => patch(i, { loai: e.target.value })}>
              {Object.entries(CHECK_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
            {(l.loai === 'THI_NGHIEM_VAT_LIEU' || l.loai === 'THI_NGHIEM_HIEN_TRUONG') && (
              <SelectInput label="Loại thí nghiệm" value={l.loaiThiNghiemId ?? ''} onChange={(e) => patch(i, { loaiThiNghiemId: e.target.value || null })}>
                <option value="">— Chọn —</option>
                {testTypes.map((t) => <option key={t.id} value={t.id}>{t.ma} — {t.ten}</option>)}
              </SelectInput>
            )}
            <TextInput label="Tham chiếu tiêu chuẩn, chỉ dẫn" value={l.thamChieuTieuChuan ?? ''} onChange={(e) => patch(i, { thamChieuTieuChuan: e.target.value })} />
            <SelectInput label="Tần suất" value={l.tanSuat} onChange={(e) => patch(i, { tanSuat: e.target.value })}>
              {Object.entries(FREQUENCY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
            {l.tanSuat === 'THEO_KHOI_LUONG' && (
              <TextInput label="Khối lượng mỗi lần" inputMode="decimal" value={l.khoiLuongMoiLan ?? ''} onChange={(e) => patch(i, { khoiLuongMoiLan: e.target.value.trim().replace(',', '.') || null })} />
            )}
            <TextInput label="Đơn vị" value={l.donVi ?? ''} onChange={(e) => patch(i, { donVi: e.target.value })} />
            {l.tanSuat === 'THEO_SO_LAN' && (
              <TextInput label="Số lần" inputMode="numeric" value={l.soLanCoDinh ? String(l.soLanCoDinh) : ''} onChange={(e) => patch(i, { soLanCoDinh: /^\d+$/.test(e.target.value) ? Number(e.target.value) : null })} />
            )}
            <SelectInput label="Loại điểm" value={l.loaiDiem} onChange={(e) => patch(i, { loaiDiem: e.target.value })}>
              {Object.entries(POINT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
            <SelectInput label="Bên thực hiện" value={l.benThucHien} onChange={(e) => patch(i, { benThucHien: e.target.value })}>
              {Object.entries(PERFORMER_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </div>
          <CheckInput checked={l.canNghiemThu} onChange={(e) => patch(i, { canNghiemThu: e.target.checked })}>Cần biên bản nghiệm thu</CheckInput>
          <p className="ui-chu-nho">{frequencyText(l)}</p>
          <span className="ui-thanh">
            <Button small variant="phu" disabled={i === 0} onClick={() => move(i, -1)}>Lên</Button>
            <Button small variant="phu" disabled={i === lines.length - 1} onClick={() => move(i, 1)}>Xuống</Button>
            <Button small variant="phu" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>Xóa dòng</Button>
          </span>
        </fieldset>
      ))}
      <Button variant="phu" onClick={() => setLines((ls) => [...ls, blankLine()])}>Thêm dòng</Button>
      {problems.length > 0 && (
        <Notice tone="cho" title="Cần xem lại:">
          <ul className="ui-danh-sach-gon">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </Notice>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onCancel}>Hủy</Button>
        <Button disabled={busy} onClick={() => void save()}>{busy ? 'Đang lưu…' : 'Lưu nháp'}</Button>
      </FormActions>
    </Card>
  );
}

// ------------------------------------------------------------ Loại thí nghiệm

export function TestTypesSection() {
  const state = useLoad(() => api.get<TestType[]>('/chat-luong/loai-thi-nghiem?tatCa=1'), []);
  const [editing, setEditing] = useState<TestType | 'moi' | null>(null);
  return (
    <Status state={state}>
      {(rows) => (
        <>
          <Card title="Loại thí nghiệm" actions={<Button onClick={() => setEditing('moi')}>Thêm loại</Button>}>
            <p className="ui-chu-phu">Các tuổi thí nghiệm (số ngày sau lấy mẫu) do người cấu hình nhập; trống là thí nghiệm ngay. Phần mềm không tự đặt tuổi hay ngưỡng.</p>
            <DataTable
              caption="Loại thí nghiệm"
              rows={rows}
              rowKey={(t) => t.id}
              empty={{ title: 'Chưa có loại thí nghiệm' }}
              columns={[
                { key: 'ma', header: 'Mã', render: (t) => t.ma },
                { key: 'ten', header: 'Tên', wide: true, render: (t) => t.ten },
                { key: 'donVi', header: 'Đơn vị kết quả', render: (t) => t.donViKetQua ?? '—' },
                { key: 'tuoi', header: 'Các tuổi (ngày)', render: (t) => (t.cacTuoi.length ? t.cacTuoi.join(', ') : 'thí nghiệm ngay') },
                { key: 'mau', header: 'Số mẫu một tổ', numeric: true, render: (t) => t.soMauMotTo ?? '—' },
                { key: 'dung', header: 'Trạng thái', render: (t) => <StatusBadge tone={t.dangDung ? 'dat' : 'nhap'}>{t.dangDung ? 'Đang dùng' : 'Ngừng dùng'}</StatusBadge> },
                { key: 'sua', header: 'Thao tác', render: (t) => <Button small variant="phu" onClick={() => setEditing(t)}>Sửa</Button> },
              ]}
            />
          </Card>
          {editing && <TestTypeForm key={editing === 'moi' ? 'moi' : editing.id} row={editing === 'moi' ? null : editing} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); state.reload(); }} />}
        </>
      )}
    </Status>
  );
}

function TestTypeForm({ row, onCancel, onSaved }: { row: TestType | null; onCancel: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ ma: row?.ma ?? '', ten: row?.ten ?? '', donViKetQua: row?.donViKetQua ?? '', cacTuoi: row?.cacTuoi.join(', ') ?? '', soMauMotTo: row?.soMauMotTo ? String(row.soMauMotTo) : '', dangDung: row?.dangDung ?? true });
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ages = parseAges(f.cacTuoi);
  const save = async () => {
    setError(null);
    if (typeof ages === 'string') return setError(ages);
    const body = { ten: f.ten, donViKetQua: f.donViKetQua.trim() || null, cacTuoi: ages, soMauMotTo: /^\d+$/.test(f.soMauMotTo) ? Number(f.soMauMotTo) : null };
    try {
      if (row) await api.put(`/chat-luong/loai-thi-nghiem/${row.id}`, { ...body, dangDung: f.dangDung });
      else await api.post('/chat-luong/loai-thi-nghiem', { ma: f.ma.trim(), ...body });
      onSaved();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Card title={row ? `Sửa loại thí nghiệm ${row.ma}` : 'Thêm loại thí nghiệm'}>
      <div className="ui-luoi-o">
        {!row && <TextInput label="Mã" required value={f.ma} onChange={(e) => set({ ma: e.target.value })} />}
        <TextInput label="Tên" required value={f.ten} onChange={(e) => set({ ten: e.target.value })} />
        <TextInput label="Đơn vị kết quả" value={f.donViKetQua} onChange={(e) => set({ donViKetQua: e.target.value })} />
        <TextInput label="Các tuổi thí nghiệm (ngày)" hint="Cách nhau dấu phẩy, ví dụ 7, 28. Trống = thí nghiệm ngay." value={f.cacTuoi} onChange={(e) => set({ cacTuoi: e.target.value })} error={typeof ages === 'string' ? ages : undefined} />
        <TextInput label="Số mẫu một tổ" inputMode="numeric" value={f.soMauMotTo} onChange={(e) => set({ soMauMotTo: e.target.value })} />
      </div>
      {row && <CheckInput checked={f.dangDung} onChange={(e) => set({ dangDung: e.target.checked })}>Đang dùng</CheckInput>}
      {error && <Notice tone="loi">{error}</Notice>}
      <FormActions>
        <Button variant="phu" onClick={onCancel}>Hủy</Button>
        <Button onClick={() => void save()}>Lưu</Button>
      </FormActions>
    </Card>
  );
}

// ------------------------------------------------------------ Nhóm nguyên nhân, cấu hình chatLuong

/** Chỉ gửi các khóa máy chủ nhận (bỏ `macDinh` máy chủ trả kèm). */
export function qualityConfigBody(c: QualityConfig): Omit<QualityConfig, 'macDinh'> {
  return { duyetLaiKhiSua: c.duyetLaiKhiSua, tuMoNcrKhiKhongDat: c.tuMoNcrKhiKhongDat, nhomNguyenNhan: c.nhomNguyenNhan, hanSuaNgayMacDinh: c.hanSuaNgayMacDinh, nhomHoSoHoanThanh: c.nhomHoSoHoanThanh };
}

export function GeneralSection() {
  const state = useLoad(() => api.get<QualityConfig>('/chat-luong/cau-hinh'), []);
  return <Status state={state}>{(c) => <GeneralForm initial={c} onSaved={state.reload} />}</Status>;
}

function GeneralForm({ initial, onSaved }: { initial: QualityConfig; onSaved: () => void }) {
  const [c, setC] = useState(() => qualityConfigBody(initial));
  const [causes, setCauses] = useState(initial.nhomNguyenNhan.join('\n'));
  const [days, setDays] = useState(String(initial.hanSuaNgayMacDinh));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<typeof c>) => {
    setSaved(false);
    setC((x) => ({ ...x, ...patch }));
  };
  const toggleGroup = (g: DossierGroup) => set({ nhomHoSoHoanThanh: c.nhomHoSoHoanThanh.includes(g) ? c.nhomHoSoHoanThanh.filter((x) => x !== g) : [...c.nhomHoSoHoanThanh, g] });
  return (
    <Card title="Nhóm nguyên nhân và cấu hình chất lượng">
      <p className="ui-chu-phu">Giá trị mặc định do phần mềm đặt theo đặc tả, chờ 368 chốt. Không có tham số pháp lý nào ở đây (PL-77 luôn chỉ cảnh báo).</p>
      <TextArea label="Nhóm nguyên nhân NCR" hint="Mỗi dòng một nhóm." rows={6} value={causes} onChange={(e) => { setCauses(e.target.value); set({ nhomNguyenNhan: linesToList(e.target.value) }); }} />
      <TextInput label="Hạn sửa mặc định của tồn tại tự mở từ phiếu không đạt (ngày)" inputMode="numeric" value={days} onChange={(e) => { setDays(e.target.value); set({ hanSuaNgayMacDinh: /^\d+$/.test(e.target.value) ? Number(e.target.value) : 0 }); }} />
      <CheckInput checked={c.duyetLaiKhiSua} onChange={(e) => set({ duyetLaiKhiSua: e.target.checked })}>Kế hoạch đang hiệu lực khi sửa phải trình duyệt lại</CheckInput>
      <CheckInput checked={c.tuMoNcrKhiKhongDat} onChange={(e) => set({ tuMoNcrKhiKhongDat: e.target.checked })}>Phiếu kiểm tra không đạt tự mở NCR</CheckInput>
      <fieldset className="ui-nhom-o">
        <legend>Nhóm hồ sơ chất lượng tính "có tài liệu" cho mục hồ sơ hoàn thành</legend>
        {DOSSIER_GROUPS.map((g) => (
          <CheckInput key={g} checked={c.nhomHoSoHoanThanh.includes(g)} onChange={() => toggleGroup(g)}>{DOSSIER_GROUP_LABELS[g]}</CheckInput>
        ))}
      </fieldset>
      {saved && <Notice tone="dat">Đã lưu cấu hình chất lượng.</Notice>}
      <FormActions>
        <ActionButton action={() => api.put('/chat-luong/cau-hinh', c)} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình</ActionButton>
      </FormActions>
    </Card>
  );
}
