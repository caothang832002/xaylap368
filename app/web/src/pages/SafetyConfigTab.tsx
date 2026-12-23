// M23-9 (docs/56 mục 6.3; mục 3.1–3.6, 4.9): Quản trị → An toàn — cấu hình `anToan`, thư viện chủ đề họp, mối nguy, loại việc nguy hiểm,
// mẫu danh mục kiểm tra (soạn mục, xem trước, phát hành phiên bản), nhóm đối tượng và yêu cầu huấn luyện.
// - Phần theo quy định (nhóm đối tượng huấn luyện, danh mục công việc nghiêm ngặt, phân loại sự cố, thời hạn báo cáo) là CHUA-DOI-CHIEU:
//   màn hình ghi rõ "chưa đối chiếu — pháp chế nhập"; phân loại sự cố và nghĩa vụ báo cáo nằm ở tham số quy tắc PL-69 (màn hình quy tắc pháp lý).
// - Quy tắc pháp lý M23 luôn CANH_BAO; màn hình này không có chỗ bật CHAN.
// - Mọi kiểm tra hợp lệ do máy chủ làm (ngưỡng tăng dần, mã trùng…); lỗi máy chủ hiện nguyên văn tiếng Việt.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import { label } from '../format';
import { Button, Card, CheckInput, DataTable, Dialog, Table, FormActions, Notice, SelectInput, StatusBadge, TextArea, TextInput } from '../components/ui';
import {
  APPLIES_TO_LABELS, CHECKLIST_GROUP_LABELS, CONFIRM_METHOD_LABELS, FREQUENCY_LABELS, HAZARD_GROUP_LABELS, linesOf, NOT_RECONCILED_NOTE, RISK_LEVEL_LABELS, RISK_TONE, riskLevelOf,
  SAFETY_CONFIG_SECTION_LABELS, SAFETY_CONFIG_SECTIONS, SEVERITY_LABELS, type SafetyConfigSection,
} from '../safety/desk-model';

export function SafetyConfigTab() {
  const [section, setSection] = useState<SafetyConfigSection>('chung');
  return (
    <>
      <div className="ui-thanh" role="group" aria-label="Các phần cấu hình an toàn">
        {SAFETY_CONFIG_SECTIONS.map((s) => (
          <Button key={s} small variant={s === section ? 'chinh' : 'phu'} aria-pressed={s === section} onClick={() => setSection(s)}>
            {SAFETY_CONFIG_SECTION_LABELS[s]}
          </Button>
        ))}
      </div>
      {section === 'chung' && <GeneralConfig />}
      {section === 'chu-de' && <TopicLibrary />}
      {section === 'moi-nguy' && <HazardLibrary />}
      {section === 'loai-viec' && <WorkTypeLibrary />}
      {section === 'mau-kiem-tra' && <ChecklistTemplates />}
      {section === 'huan-luyen' && <TrainingConfig />}
    </>
  );
}

// ------------------------------------------------------------ Cấu hình chung

interface Catalog { ma: string; ten: string; donVi: string }
export interface SafetyConfigValue {
  batHopDauCa: boolean;
  canhBaoChuaHop: boolean;
  thoiLuongHopToiThieuPhut: number;
  cachXacNhanMacDinh: string;
  maTranRuiRo: { nhanKhaNang: string[]; nhanHauQua: string[]; nguong: { THAP: number; TRUNG_BINH: number; CAO: number } };
  mucCanDuyetCapCao: string;
  vaiTroDuyetCapCao: string[];
  thoiHanGiayPhepGio: number;
  giayPhepCanPhanTichDaDuyet: boolean;
  hanSuaTonTaiNgay: { NHE: number; TRUNG_BINH: number; NGHIEM_TRONG: number };
  mucSuCoBaoNgay: string;
  choPhepAnTenNguoiBao: boolean;
  heSoTanSuatGio: number;
  soNgayBaoTruocTheHetHan: number;
  ngheCanTheAnToan: string[];
  loaiTaiLieu: { ma: string; ten: string; batBuoc: boolean }[];
  loaiChatThai: Catalog[];
  thongSoQuanTrac: Catalog[];
}
interface RuleStatus { ma: string; phienBan: number | null; cachXuLy: string | null; trangThaiPhapLy: string | null; daNhapThamSo: boolean; ghiChu: string | null }
type ConfigResponse = SafetyConfigValue & { macDinh?: SafetyConfigValue; quyTacPhapLy?: RuleStatus[] };

const CONFIG_KEYS: (keyof SafetyConfigValue)[] = [
  'batHopDauCa', 'canhBaoChuaHop', 'thoiLuongHopToiThieuPhut', 'cachXacNhanMacDinh', 'maTranRuiRo', 'mucCanDuyetCapCao', 'vaiTroDuyetCapCao', 'thoiHanGiayPhepGio',
  'giayPhepCanPhanTichDaDuyet', 'hanSuaTonTaiNgay', 'mucSuCoBaoNgay', 'choPhepAnTenNguoiBao', 'heSoTanSuatGio', 'soNgayBaoTruocTheHetHan', 'ngheCanTheAnToan', 'loaiTaiLieu',
  'loaiChatThai', 'thongSoQuanTrac',
];
/** Chỉ gửi các khóa của cấu hình (bỏ `macDinh`, `quyTacPhapLy` máy chủ trả kèm). */
export function configBody(c: ConfigResponse): SafetyConfigValue {
  const out = {} as Record<string, unknown>;
  for (const k of CONFIG_KEYS) out[k] = c[k];
  return out as unknown as SafetyConfigValue;
}
/** Danh mục "MÃ | Tên | đơn vị" mỗi dòng một mục ↔ chữ. */
export const catalogText = (rows: Catalog[]) => rows.map((r) => `${r.ma} | ${r.ten} | ${r.donVi}`).join('\n');
export function parseCatalog(text: string): Catalog[] {
  return linesOf(text).map((line) => {
    const [ma = '', ten = '', donVi = ''] = line.split('|').map((s) => s.trim());
    return { ma, ten, donVi };
  });
}

function GeneralConfig() {
  const state = useLoad(() => api.get<ConfigResponse>('/an-toan/cau-hinh'), []);
  return <Status state={state}>{(c) => <GeneralForm initial={c} onSaved={state.reload} />}</Status>;
}

function GeneralForm({ initial, onSaved }: { initial: ConfigResponse; onSaved: () => void }) {
  const [c, setC] = useState<SafetyConfigValue>(configBody(initial));
  const [texts, setTexts] = useState({
    nhanKhaNang: initial.maTranRuiRo.nhanKhaNang.join('\n'),
    nhanHauQua: initial.maTranRuiRo.nhanHauQua.join('\n'),
    nghe: initial.ngheCanTheAnToan.join('\n'),
    chatThai: catalogText(initial.loaiChatThai),
    quanTrac: catalogText(initial.thongSoQuanTrac),
  });
  const [msg, setMsg] = useState<{ tone: 'loi' | 'dat'; text: string } | null>(null);
  const num = (v: string) => (v.trim() === '' ? 0 : Number.parseInt(v, 10));
  const kn = linesOf(texts.nhanKhaNang);
  const hq = linesOf(texts.nhanHauQua);
  const save = async () => {
    setMsg(null);
    const body: SafetyConfigValue = {
      ...c,
      maTranRuiRo: { ...c.maTranRuiRo, nhanKhaNang: kn, nhanHauQua: hq },
      ngheCanTheAnToan: linesOf(texts.nghe),
      loaiChatThai: parseCatalog(texts.chatThai),
      thongSoQuanTrac: parseCatalog(texts.quanTrac),
    };
    try {
      await api.put('/an-toan/cau-hinh', body);
      setMsg({ tone: 'dat', text: 'Đã lưu cấu hình an toàn.' });
      onSaved();
    } catch (e) {
      setMsg({ tone: 'loi', text: errorText(e) });
    }
  };
  return (
    <>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Card title="Quy tắc pháp lý của an toàn (chỉ cảnh báo)">
        <p className="ui-chu-phu">{NOT_RECONCILED_NOTE} Phân loại sự cố theo quy định và thời hạn báo cáo nằm ở tham số quy tắc PL-69.</p>
        <DataTable
          caption="Trạng thái quy tắc pháp lý an toàn"
          rowKey={(r) => r.ma}
          rows={initial.quyTacPhapLy ?? []}
          empty={{ title: 'Chưa nạp quy tắc pháp lý an toàn.' }}
          columns={[
            { key: 'ma', header: 'Mã', render: (r) => r.ma },
            { key: 'pb', header: 'Phiên bản', numeric: true, render: (r) => r.phienBan ?? '—' },
            { key: 'xl', header: 'Cách xử lý', render: (r) => (r.cachXuLy === 'CANH_BAO' ? 'Chỉ cảnh báo' : r.cachXuLy ?? '—') },
            { key: 'pl', header: 'Trạng thái pháp lý', render: (r) => label(r.trangThaiPhapLy) },
            { key: 'ts', header: 'Tham số', wide: true, render: (r) => (r.daNhapThamSo ? 'Đã nhập' : r.ghiChu ?? 'Chưa có quy định được nhập') },
          ]}
        />
      </Card>
      <Card title="Họp đầu ca">
        <div className="ui-luoi-o">
          <CheckInput checked={c.batHopDauCa} onChange={(e) => setC({ ...c, batHopDauCa: e.target.checked })}>Bật họp an toàn đầu ca</CheckInput>
          <CheckInput checked={c.canhBaoChuaHop} onChange={(e) => setC({ ...c, canhBaoChuaHop: e.target.checked })}>Cảnh báo người có mặt chưa dự họp</CheckInput>
          <TextInput label="Thời lượng họp tối thiểu (phút, 0 = không xét)" inputMode="numeric" value={String(c.thoiLuongHopToiThieuPhut)} onChange={(e) => setC({ ...c, thoiLuongHopToiThieuPhut: num(e.target.value) })} />
          <SelectInput label="Cách xác nhận người dự mặc định" value={c.cachXacNhanMacDinh} onChange={(e) => setC({ ...c, cachXacNhanMacDinh: e.target.value })}>
            {Object.entries(CONFIRM_METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectInput>
        </div>
      </Card>
      <Card title="Ma trận rủi ro (công cụ nội bộ, không phải quy định)">
        <div className="ui-luoi-o">
          <TextArea label="Nhãn khả năng (mỗi dòng một bậc, từ thấp đến cao)" rows={5} value={texts.nhanKhaNang} onChange={(e) => setTexts({ ...texts, nhanKhaNang: e.target.value })} />
          <TextArea label="Nhãn hậu quả (mỗi dòng một bậc, từ nhẹ đến nặng)" rows={5} value={texts.nhanHauQua} onChange={(e) => setTexts({ ...texts, nhanHauQua: e.target.value })} />
          <TextInput label="Thấp đến điểm" inputMode="numeric" value={String(c.maTranRuiRo.nguong.THAP)} onChange={(e) => setC({ ...c, maTranRuiRo: { ...c.maTranRuiRo, nguong: { ...c.maTranRuiRo.nguong, THAP: num(e.target.value) } } })} />
          <TextInput label="Trung bình đến điểm" inputMode="numeric" value={String(c.maTranRuiRo.nguong.TRUNG_BINH)} onChange={(e) => setC({ ...c, maTranRuiRo: { ...c.maTranRuiRo, nguong: { ...c.maTranRuiRo.nguong, TRUNG_BINH: num(e.target.value) } } })} />
          <TextInput label="Cao đến điểm (trên là Rất cao)" inputMode="numeric" value={String(c.maTranRuiRo.nguong.CAO)} onChange={(e) => setC({ ...c, maTranRuiRo: { ...c.maTranRuiRo, nguong: { ...c.maTranRuiRo.nguong, CAO: num(e.target.value) } } })} />
          <SelectInput label="Rủi ro còn lại từ mức này cần duyệt cấp cao" value={c.mucCanDuyetCapCao} onChange={(e) => setC({ ...c, mucCanDuyetCapCao: e.target.value })}>
            {Object.entries(RISK_LEVEL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectInput>
        </div>
        <RiskMatrixPreview likelihood={kn} consequence={hq} nguong={c.maTranRuiRo.nguong} />
      </Card>
      <Card title="Giấy phép, kiểm tra, sự cố">
        <div className="ui-luoi-o">
          <TextInput label="Thời hạn tối đa một giấy phép (giờ)" inputMode="numeric" value={String(c.thoiHanGiayPhepGio)} onChange={(e) => setC({ ...c, thoiHanGiayPhepGio: num(e.target.value) })} />
          <CheckInput checked={c.giayPhepCanPhanTichDaDuyet} onChange={(e) => setC({ ...c, giayPhepCanPhanTichDaDuyet: e.target.checked })}>Giấy phép cần phân tích rủi ro đã duyệt (quy trình nội bộ)</CheckInput>
          {(['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG'] as const).map((k) => (
            <TextInput key={k} label={`Hạn sửa tồn tại mức ${SEVERITY_LABELS[k].toLowerCase()} (ngày)`} inputMode="numeric" value={String(c.hanSuaTonTaiNgay[k])} onChange={(e) => setC({ ...c, hanSuaTonTaiNgay: { ...c.hanSuaTonTaiNgay, [k]: num(e.target.value) } })} />
          ))}
          <SelectInput label="Sự cố từ mức này báo ngay lãnh đạo" value={c.mucSuCoBaoNgay} onChange={(e) => setC({ ...c, mucSuCoBaoNgay: e.target.value })} hint="Mọi tai nạn lao động luôn báo ngay.">
            {Object.entries(SEVERITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectInput>
          <CheckInput checked={c.choPhepAnTenNguoiBao} onChange={(e) => setC({ ...c, choPhepAnTenNguoiBao: e.target.checked })}>Cho phép báo suýt xảy ra không hiện tên</CheckInput>
          <TextInput label="Hệ số tỷ lệ tần suất nội bộ (giờ công)" inputMode="numeric" value={String(c.heSoTanSuatGio)} onChange={(e) => setC({ ...c, heSoTanSuatGio: num(e.target.value) })} />
          <TextInput label="Báo trước thẻ an toàn hết hạn (ngày)" inputMode="numeric" value={String(c.soNgayBaoTruocTheHetHan)} onChange={(e) => setC({ ...c, soNgayBaoTruocTheHetHan: num(e.target.value) })} />
        </div>
      </Card>
      <Card title="Danh mục (chưa đối chiếu văn bản gốc — 368 và pháp chế sửa)">
        <h3>Loại tài liệu an toàn và cờ bắt buộc</h3>
        <DataTable
          caption="Loại tài liệu an toàn"
          rowKey={(t, i) => `${t.ma}-${i}`}
          rows={c.loaiTaiLieu}
          columns={[
            { key: 'ma', header: 'Mã', render: (t) => t.ma },
            { key: 'ten', header: 'Tên', wide: true, render: (t) => t.ten },
            {
              key: 'bb', header: 'Bắt buộc', render: (t, i) => (
                <CheckInput aria-label={`Bắt buộc: ${t.ten}`} checked={t.batBuoc} onChange={(e) => setC({ ...c, loaiTaiLieu: c.loaiTaiLieu.map((x, j) => (j === i ? { ...x, batBuoc: e.target.checked } : x)) })}>
                  {' '}
                </CheckInput>
              ),
            },
          ]}
        />
        <div className="ui-luoi-o">
          <TextArea label="Loại chất thải (mỗi dòng: MÃ | Tên | đơn vị)" rows={5} value={texts.chatThai} onChange={(e) => setTexts({ ...texts, chatThai: e.target.value })} />
          <TextArea label="Thông số quan trắc (mỗi dòng: MÃ | Tên | đơn vị)" rows={5} value={texts.quanTrac} onChange={(e) => setTexts({ ...texts, quanTrac: e.target.value })} />
          <TextArea label="Nghề cần thẻ an toàn (mỗi dòng một nghề, theo danh mục nghề của chấm công)" rows={4} value={texts.nghe} onChange={(e) => setTexts({ ...texts, nghe: e.target.value })} />
        </div>
      </Card>
      <FormActions><Button onClick={save}>Lưu cấu hình</Button></FormActions>
    </>
  );
}

/** Xem trước ma trận rủi ro theo nhãn và ngưỡng đang sửa (ô màu theo mức). */
export function RiskMatrixPreview({ likelihood, consequence, nguong }: { likelihood: string[]; consequence: string[]; nguong: { THAP: number; TRUNG_BINH: number; CAO: number } }) {
  if (!likelihood.length || !consequence.length) return null;
  return (
    <Table className="ui-ma-tran-rui-ro" aria-label="Xem trước ma trận rủi ro">
      <thead>
        <tr>
          <th scope="col">Khả năng \ Hậu quả</th>
          {consequence.map((h, j) => <th key={j} scope="col">{j + 1}. {h}</th>)}
        </tr>
      </thead>
      <tbody>
        {likelihood.map((k, i) => (
          <tr key={i}>
            <th scope="row">{i + 1}. {k}</th>
            {consequence.map((_, j) => {
              const score = (i + 1) * (j + 1);
              const level = riskLevelOf(score, nguong);
              return <td key={j}><StatusBadge tone={RISK_TONE[level]}>{score} · {RISK_LEVEL_LABELS[level]}</StatusBadge></td>;
            })}
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

// ------------------------------------------------------------ Thư viện chủ đề, mối nguy, loại việc

interface Topic { id: string; ma: string; tieuDe: string; noiDung: string; dangDung: boolean }
interface Hazard { id: string; ma: string; ten: string; nhom: string; bienPhapGoiY: string[]; dangDung: boolean }
interface WorkType { id: string; ma: string; ten: string; canPhanTichRuiRo: boolean; canGiayPhep: boolean; thoiHanToiDaGio: number | null; yeuCauNghiemNgat: boolean; dangDung: boolean }

function ActiveToggle({ path, active, onDone }: { path: string; active: boolean; onDone: () => void }) {
  return (
    <ActionButton small variant="phu" action={() => api.patch(path, { dangDung: !active })} onDone={onDone}>
      {active ? 'Ngừng dùng' : 'Dùng lại'}
    </ActionButton>
  );
}

function useCreate(path: string, onDone: () => void) {
  const [error, setError] = useState<string | null>(null);
  const create = async (body: unknown) => {
    setError(null);
    try {
      await api.post(path, body);
      onDone();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };
  return { error, create };
}

function TopicLibrary() {
  const list = useLoad(() => api.get<Topic[]>('/an-toan/chu-de?tatCa=1'), []);
  const [v, setV] = useState({ ma: '', tieuDe: '', noiDung: '' });
  const { error, create } = useCreate('/an-toan/chu-de', list.reload);
  return (
    <>
      <Card title="Thêm chủ đề họp">
        {error && <Notice tone="loi">{error}</Notice>}
        <div className="ui-luoi-o">
          <TextInput label="Mã" required value={v.ma} onChange={(e) => setV({ ...v, ma: e.target.value })} />
          <TextInput label="Tiêu đề" required value={v.tieuDe} onChange={(e) => setV({ ...v, tieuDe: e.target.value })} />
          <TextArea label="Nội dung nhắc" required value={v.noiDung} onChange={(e) => setV({ ...v, noiDung: e.target.value })} />
          <Button onClick={async () => (await create(v)) && setV({ ma: '', tieuDe: '', noiDung: '' })}>Thêm</Button>
        </div>
      </Card>
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Thư viện chủ đề họp"
            rowKey={(t) => t.id}
            rows={rows}
            empty={{ title: 'Chưa có chủ đề họp.' }}
            columns={[
              { key: 'ma', header: 'Mã', render: (t) => t.ma },
              { key: 'td', header: 'Tiêu đề', render: (t) => t.tieuDe },
              { key: 'nd', header: 'Nội dung', wide: true, render: (t) => t.noiDung },
              { key: 'tt', header: 'Trạng thái', render: (t) => <StatusBadge tone={t.dangDung ? 'dat' : 'nhap'}>{t.dangDung ? 'Đang dùng' : 'Ngừng'}</StatusBadge> },
              { key: 'nut', header: '', render: (t) => <ActiveToggle path={`/an-toan/chu-de/${t.id}`} active={t.dangDung} onDone={list.reload} /> },
            ]}
          />
        )}
      </Status>
    </>
  );
}

function HazardLibrary() {
  const list = useLoad(() => api.get<Hazard[]>('/an-toan/moi-nguy?tatCa=1'), []);
  const [v, setV] = useState({ ma: '', ten: '', nhom: 'NGA_CAO', bienPhap: '' });
  const { error, create } = useCreate('/an-toan/moi-nguy', list.reload);
  return (
    <>
      <Card title="Thêm mối nguy">
        {error && <Notice tone="loi">{error}</Notice>}
        <div className="ui-luoi-o">
          <TextInput label="Mã" required value={v.ma} onChange={(e) => setV({ ...v, ma: e.target.value })} />
          <TextInput label="Tên" required value={v.ten} onChange={(e) => setV({ ...v, ten: e.target.value })} />
          <SelectInput label="Nhóm" value={v.nhom} onChange={(e) => setV({ ...v, nhom: e.target.value })}>
            {Object.entries(HAZARD_GROUP_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </SelectInput>
          <TextArea label="Biện pháp gợi ý (mỗi dòng một biện pháp)" value={v.bienPhap} onChange={(e) => setV({ ...v, bienPhap: e.target.value })} />
          <Button onClick={async () => (await create({ ma: v.ma, ten: v.ten, nhom: v.nhom, bienPhapGoiY: linesOf(v.bienPhap) })) && setV({ ma: '', ten: '', nhom: v.nhom, bienPhap: '' })}>Thêm</Button>
        </div>
      </Card>
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Thư viện mối nguy"
            rowKey={(h) => h.id}
            rows={rows}
            empty={{ title: 'Chưa có mối nguy.' }}
            columns={[
              { key: 'ma', header: 'Mã', render: (h) => h.ma },
              { key: 'ten', header: 'Tên', render: (h) => h.ten },
              { key: 'nhom', header: 'Nhóm', render: (h) => HAZARD_GROUP_LABELS[h.nhom] ?? h.nhom },
              { key: 'bp', header: 'Biện pháp gợi ý', wide: true, render: (h) => h.bienPhapGoiY.join('; ') },
              { key: 'nut', header: '', render: (h) => <ActiveToggle path={`/an-toan/moi-nguy/${h.id}`} active={h.dangDung} onDone={list.reload} /> },
            ]}
          />
        )}
      </Status>
    </>
  );
}

function WorkTypeLibrary() {
  const list = useLoad(() => api.get<WorkType[]>('/an-toan/loai-viec-nguy-hiem?tatCa=1'), []);
  const [v, setV] = useState({ ma: '', ten: '', canPhanTichRuiRo: true, canGiayPhep: true, gio: '' });
  const { error, create } = useCreate('/an-toan/loai-viec-nguy-hiem', list.reload);
  return (
    <>
      <Notice tone="tin" passive>Cờ "thuộc danh mục công việc có yêu cầu nghiêm ngặt" do pháp chế đặt theo văn bản gốc (PL-68, chưa đối chiếu); phần mềm không tự suy.</Notice>
      <Card title="Thêm loại việc nguy hiểm">
        {error && <Notice tone="loi">{error}</Notice>}
        <div className="ui-luoi-o">
          <TextInput label="Mã" required value={v.ma} onChange={(e) => setV({ ...v, ma: e.target.value })} />
          <TextInput label="Tên" required value={v.ten} onChange={(e) => setV({ ...v, ten: e.target.value })} />
          <CheckInput checked={v.canPhanTichRuiRo} onChange={(e) => setV({ ...v, canPhanTichRuiRo: e.target.checked })}>Cần phân tích rủi ro</CheckInput>
          <CheckInput checked={v.canGiayPhep} onChange={(e) => setV({ ...v, canGiayPhep: e.target.checked })}>Cần giấy phép làm việc</CheckInput>
          <TextInput label="Thời hạn tối đa giấy phép (giờ, trống = theo cấu hình chung)" inputMode="numeric" value={v.gio} onChange={(e) => setV({ ...v, gio: e.target.value })} />
          <Button
            onClick={async () =>
              (await create({ ma: v.ma, ten: v.ten, canPhanTichRuiRo: v.canPhanTichRuiRo, canGiayPhep: v.canGiayPhep, thoiHanToiDaGio: v.gio.trim() ? Number.parseInt(v.gio, 10) : null })) &&
              setV({ ma: '', ten: '', canPhanTichRuiRo: true, canGiayPhep: true, gio: '' })
            }
          >
            Thêm
          </Button>
        </div>
      </Card>
      <Status state={list}>
        {(rows) => (
          <DataTable
            caption="Loại việc nguy hiểm"
            rowKey={(w) => w.id}
            rows={rows}
            empty={{ title: 'Chưa có loại việc nguy hiểm.' }}
            columns={[
              { key: 'ma', header: 'Mã', render: (w) => w.ma },
              { key: 'ten', header: 'Tên', wide: true, render: (w) => w.ten },
              { key: 'pt', header: 'Phân tích rủi ro', render: (w) => (w.canPhanTichRuiRo ? 'Cần' : 'Không') },
              { key: 'gp', header: 'Giấy phép', render: (w) => (w.canGiayPhep ? 'Cần' : 'Không') },
              { key: 'gio', header: 'Tối đa (giờ)', numeric: true, render: (w) => w.thoiHanToiDaGio ?? 'theo chung' },
              { key: 'nn', header: 'Nghiêm ngặt (pháp chế đặt)', render: (w) => (w.yeuCauNghiemNgat ? 'Có' : '—') },
              { key: 'nut', header: '', render: (w) => <ActiveToggle path={`/an-toan/loai-viec-nguy-hiem/${w.id}`} active={w.dangDung} onDone={list.reload} /> },
            ]}
          />
        )}
      </Status>
    </>
  );
}

// ------------------------------------------------------------ Mẫu danh mục kiểm tra

interface TemplateItem { id?: string; thuTu?: number; nhomCon: string | null; noiDung: string; mucDo: string; batBuocAnh: boolean; maPhapLy?: string | null }
export interface ChecklistTemplate {
  id: string; ma: string; phienBan: number; ten: string; nhom: string; tanSuat: string; apDung: string; duAnIds: string[]; loaiMay: string | null; trangThai: string; cacMuc: TemplateItem[];
}
const emptyItem = (): TemplateItem => ({ nhomCon: null, noiDung: '', mucDo: 'TRUNG_BINH', batBuocAnh: true });

/** Thân gửi máy chủ khi lưu mẫu (bỏ mã mục, thứ tự — máy chủ đánh lại). */
export function templateBody(t: Pick<ChecklistTemplate, 'ten' | 'nhom' | 'tanSuat' | 'apDung' | 'duAnIds' | 'loaiMay' | 'cacMuc'>) {
  return {
    ten: t.ten, nhom: t.nhom, tanSuat: t.tanSuat, apDung: t.apDung, duAnIds: t.duAnIds, loaiMay: t.loaiMay,
    cacMuc: t.cacMuc.map((i) => ({ nhomCon: i.nhomCon?.trim() || null, noiDung: i.noiDung, mucDo: i.mucDo, batBuocAnh: i.batBuocAnh, maPhapLy: i.maPhapLy ?? null })),
  };
}

function ChecklistTemplates() {
  const list = useLoad(() => api.get<ChecklistTemplate[]>('/an-toan/mau-kiem-tra?tatCa=1'), []);
  const [editing, setEditing] = useState<ChecklistTemplate | 'moi' | null>(null);
  const [preview, setPreview] = useState<ChecklistTemplate | null>(null);
  return (
    <>
      <Card title="Mẫu danh mục kiểm tra" actions={<Button small onClick={() => setEditing('moi')}>Lập mẫu</Button>}>
        <p className="ui-chu-phu">Sửa mẫu đang hiệu lực bằng cách lập phiên bản mới; phiếu cũ giữ phiên bản đã dùng.</p>
        <Status state={list}>
          {(rows) => (
            <DataTable
              caption="Mẫu danh mục kiểm tra"
              rowKey={(t) => t.id}
              rows={rows}
              empty={{ title: 'Chưa có mẫu kiểm tra.' }}
              columns={[
                { key: 'ma', header: 'Mã', render: (t) => t.ma },
                { key: 'pb', header: 'Phiên bản', numeric: true, render: (t) => t.phienBan },
                { key: 'ten', header: 'Tên', wide: true, render: (t) => t.ten },
                { key: 'nhom', header: 'Nhóm', render: (t) => CHECKLIST_GROUP_LABELS[t.nhom] ?? t.nhom },
                { key: 'ts', header: 'Tần suất', render: (t) => FREQUENCY_LABELS[t.tanSuat] ?? t.tanSuat },
                { key: 'ad', header: 'Áp cho', render: (t) => APPLIES_TO_LABELS[t.apDung] ?? t.apDung },
                { key: 'muc', header: 'Số mục', numeric: true, render: (t) => t.cacMuc.length },
                { key: 'tt', header: 'Trạng thái', render: (t) => <StatusBadge status={t.trangThai} /> },
                {
                  key: 'nut', header: '', render: (t) => (
                    <span className="ui-thanh">
                      <Button small variant="phu" onClick={() => setPreview(t)}>Xem trước</Button>
                      {t.trangThai === 'NHAP' && <Button small variant="phu" onClick={() => setEditing(t)}>Sửa</Button>}
                      {t.trangThai === 'NHAP' && <ActionButton small action={() => api.post(`/an-toan/mau-kiem-tra/${t.id}/hieu-luc`)} onDone={list.reload} confirm={`Phát hành mẫu ${t.ma} phiên bản ${t.phienBan}?`}>Phát hành</ActionButton>}
                      {t.trangThai === 'HIEU_LUC' && <ActionButton small variant="phu" action={() => api.post(`/an-toan/mau-kiem-tra/${t.id}/phien-ban-moi`)} onDone={list.reload}>Phiên bản mới</ActionButton>}
                      {t.trangThai === 'HIEU_LUC' && <ActionButton small variant="nguy-hiem" action={() => api.post(`/an-toan/mau-kiem-tra/${t.id}/ngung`)} onDone={list.reload} confirm={`Ngừng mẫu ${t.ma}?`}>Ngừng</ActionButton>}
                    </span>
                  ),
                },
              ]}
            />
          )}
        </Status>
      </Card>
      {preview && <TemplatePreview template={preview} onClose={() => setPreview(null)} />}
      {editing && <TemplateEditor template={editing === 'moi' ? null : editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); list.reload(); }} />}
    </>
  );
}

/** Xem trước mẫu như phiếu sẽ hiện: mục theo nhóm con, mức độ, có bắt buộc ảnh khi không đạt. */
export function TemplatePreview({ template, onClose }: { template: Pick<ChecklistTemplate, 'ma' | 'ten' | 'phienBan' | 'cacMuc'>; onClose: () => void }) {
  const groups: { nhom: string; items: TemplateItem[] }[] = [];
  for (const item of template.cacMuc) {
    const key = item.nhomCon || 'Chung';
    const g = groups.find((x) => x.nhom === key) ?? (groups.push({ nhom: key, items: [] }), groups[groups.length - 1]);
    g.items.push(item);
  }
  return (
    <Dialog open title={`Xem trước: ${template.ma} — ${template.ten} (phiên bản ${template.phienBan})`} onClose={onClose}>
      {groups.length === 0 && <p>Mẫu chưa có mục nào.</p>}
      {groups.map((g) => (
        <section key={g.nhom}>
          <h3>{g.nhom}</h3>
          <ol>
            {g.items.map((i, n) => (
              <li key={i.id ?? n}>
                {i.noiDung} <StatusBadge tone={i.mucDo === 'NGHIEM_TRONG' ? 'loi' : i.mucDo === 'TRUNG_BINH' ? 'cho' : 'tin'}>{SEVERITY_LABELS[i.mucDo] ?? i.mucDo}</StatusBadge>
                {i.batBuocAnh && <span className="ui-chu-phu"> · không đạt phải có ảnh</span>}
                <div className="ui-chu-phu">Đạt / Không đạt / Không áp dụng</div>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </Dialog>
  );
}

function TemplateEditor({ template, onClose, onDone }: { template: ChecklistTemplate | null; onClose: () => void; onDone: () => void }) {
  const [ma, setMa] = useState(template?.ma ?? '');
  const [t, setT] = useState({
    ten: template?.ten ?? '', nhom: template?.nhom ?? 'AN_TOAN', tanSuat: template?.tanSuat ?? 'HANG_TUAN', apDung: template?.apDung ?? 'MOI_DU_AN',
    duAnIds: template?.duAnIds ?? [], loaiMay: template?.loaiMay ?? null, cacMuc: template?.cacMuc.length ? template.cacMuc : [emptyItem()],
  });
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const setItem = (i: number, patch: Partial<TemplateItem>) => setT({ ...t, cacMuc: t.cacMuc.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const save = async () => {
    setError(null);
    const body = templateBody({ ...t, cacMuc: t.cacMuc.filter((i) => i.noiDung.trim()) });
    try {
      if (template) await api.put(`/an-toan/mau-kiem-tra/${template.id}`, body);
      else await api.post('/an-toan/mau-kiem-tra', { ma, ...body });
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  };
  return (
    <Dialog
      open
      title={template ? `Sửa mẫu ${template.ma} (nháp, phiên bản ${template.phienBan})` : 'Lập mẫu danh mục kiểm tra'}
      onClose={onClose}
      footer={<FormActions><Button onClick={save}>Lưu nháp</Button><Button variant="phu" onClick={() => setPreview(true)}>Xem trước</Button><Button variant="phu" onClick={onClose}>Hủy</Button></FormActions>}
    >
      {error && <Notice tone="loi">{error}</Notice>}
      <div className="ui-luoi-o">
        {!template && <TextInput label="Mã mẫu" required value={ma} onChange={(e) => setMa(e.target.value)} />}
        <TextInput label="Tên mẫu" required value={t.ten} onChange={(e) => setT({ ...t, ten: e.target.value })} />
        <SelectInput label="Nhóm" value={t.nhom} onChange={(e) => setT({ ...t, nhom: e.target.value })}>
          {Object.entries(CHECKLIST_GROUP_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectInput>
        <SelectInput label="Tần suất gợi ý" value={t.tanSuat} onChange={(e) => setT({ ...t, tanSuat: e.target.value })}>
          {Object.entries(FREQUENCY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectInput>
        <SelectInput label="Áp cho" value={t.apDung} onChange={(e) => setT({ ...t, apDung: e.target.value })} hint="Áp cho danh sách dự án: chọn dự án sau khi lưu (máy chủ kiểm).">
          {Object.entries(APPLIES_TO_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </SelectInput>
        {t.apDung === 'LOAI_MAY' && <TextInput label="Loại máy" value={t.loaiMay ?? ''} onChange={(e) => setT({ ...t, loaiMay: e.target.value || null })} />}
      </div>
      <h3>Các mục kiểm tra</h3>
      {t.cacMuc.map((item, i) => (
        <div key={i} className="ui-luoi-o">
          <TextInput label={`Mục ${i + 1} — nội dung`} value={item.noiDung} onChange={(e) => setItem(i, { noiDung: e.target.value })} />
          <TextInput label="Nhóm con" value={item.nhomCon ?? ''} onChange={(e) => setItem(i, { nhomCon: e.target.value || null })} />
          <SelectInput label="Mức độ khi không đạt" value={item.mucDo} onChange={(e) => setItem(i, { mucDo: e.target.value })}>
            {(['NHE', 'TRUNG_BINH', 'NGHIEM_TRONG'] as const).map((k) => <option key={k} value={k}>{SEVERITY_LABELS[k]}</option>)}
          </SelectInput>
          <CheckInput checked={item.batBuocAnh} onChange={(e) => setItem(i, { batBuocAnh: e.target.checked })}>Không đạt phải có ảnh</CheckInput>
          <Button small variant="chu" onClick={() => setT({ ...t, cacMuc: t.cacMuc.filter((_, j) => j !== i) })}>Bỏ mục</Button>
        </div>
      ))}
      <Button small variant="phu" onClick={() => setT({ ...t, cacMuc: [...t.cacMuc, emptyItem()] })}>Thêm mục</Button>
      {preview && <TemplatePreview template={{ ma: template?.ma ?? ma, ten: t.ten, phienBan: template?.phienBan ?? 1, cacMuc: t.cacMuc.filter((i) => i.noiDung.trim()) }} onClose={() => setPreview(false)} />}
    </Dialog>
  );
}

// ------------------------------------------------------------ Huấn luyện

interface GroupList { danhSach: { id: string; ma: string; ten: string; ghiChu: string | null; conDung: boolean }[]; ghiChuPhapLy: string | null; trangThaiPhapLy: string }
interface RequirementList {
  danhSach: { id: string; ten: string; nhomId: string | null; nghe: string | null; loaiViecId: string | null; loaiChungChi: string; chuKyThang: number | null; conDung: boolean }[];
  ghiChuPhapLy: string | null; maQuyTac: string; trangThaiPhapLy: string;
}

function TrainingConfig() {
  const data = useLoad(async () => {
    const [nhom, yeuCau] = await Promise.all([api.get<GroupList>('/an-toan/nhom-huan-luyen'), api.get<RequirementList>('/an-toan/yeu-cau-huan-luyen')]);
    return { nhom, yeuCau };
  }, []);
  const [g, setG] = useState({ ma: '', ten: '' });
  const [r, setR] = useState({ ten: '', nhomId: '', nghe: '', loaiChungChi: '', chuKyThang: '' });
  const group = useCreate('/an-toan/nhom-huan-luyen', data.reload);
  const requirement = useCreate('/an-toan/yeu-cau-huan-luyen', data.reload);
  return (
    <>
      <Notice tone="cho" passive>{NOT_RECONCILED_NOTE}</Notice>
      <Status state={data}>
        {(d) => (
          <>
            <Card title={`Nhóm đối tượng huấn luyện (${label(d.nhom.trangThaiPhapLy).toLowerCase()})`}>
              {d.nhom.ghiChuPhapLy && <p className="ui-chu-phu">{d.nhom.ghiChuPhapLy}</p>}
              {group.error && <Notice tone="loi">{group.error}</Notice>}
              <div className="ui-thanh">
                <TextInput label="Mã nhóm" value={g.ma} onChange={(e) => setG({ ...g, ma: e.target.value })} />
                <TextInput label="Tên nhóm" value={g.ten} onChange={(e) => setG({ ...g, ten: e.target.value })} />
                <Button onClick={async () => (await group.create({ ma: g.ma, ten: g.ten })) && setG({ ma: '', ten: '' })}>Thêm nhóm</Button>
              </div>
              <DataTable
                caption="Nhóm đối tượng huấn luyện"
                rowKey={(x) => x.id}
                rows={d.nhom.danhSach}
                empty={{ title: 'Chưa có nhóm đối tượng nào được nhập.' }}
                columns={[
                  { key: 'ma', header: 'Mã', render: (x) => x.ma },
                  { key: 'ten', header: 'Tên', wide: true, render: (x) => x.ten },
                  { key: 'tt', header: 'Trạng thái', render: (x) => (x.conDung ? 'Đang dùng' : 'Ngừng') },
                ]}
              />
            </Card>
            <Card title={`Yêu cầu huấn luyện (${d.yeuCau.maQuyTac}, ${label(d.yeuCau.trangThaiPhapLy).toLowerCase()})`}>
              {d.yeuCau.ghiChuPhapLy && <p className="ui-chu-phu">{d.yeuCau.ghiChuPhapLy}</p>}
              {requirement.error && <Notice tone="loi">{requirement.error}</Notice>}
              <div className="ui-luoi-o">
                <TextInput label="Tên yêu cầu" value={r.ten} onChange={(e) => setR({ ...r, ten: e.target.value })} />
                <SelectInput label="Nhóm đối tượng" value={r.nhomId} onChange={(e) => setR({ ...r, nhomId: e.target.value })}>
                  <option value="">— Không theo nhóm —</option>
                  {d.nhom.danhSach.map((x) => <option key={x.id} value={x.id}>{x.ten}</option>)}
                </SelectInput>
                <TextInput label="Nghề áp dụng (trống = mọi nghề)" value={r.nghe} onChange={(e) => setR({ ...r, nghe: e.target.value })} />
                <TextInput label="Loại chứng chỉ hoặc thẻ" value={r.loaiChungChi} onChange={(e) => setR({ ...r, loaiChungChi: e.target.value })} />
                <TextInput label="Chu kỳ huấn luyện lại (tháng, trống = không nhắc)" inputMode="numeric" value={r.chuKyThang} onChange={(e) => setR({ ...r, chuKyThang: e.target.value })} />
                <Button
                  onClick={async () =>
                    (await requirement.create({
                      ten: r.ten, loaiChungChi: r.loaiChungChi, nhomId: r.nhomId || null, nghe: r.nghe.trim() || null, chuKyThang: r.chuKyThang.trim() ? Number.parseInt(r.chuKyThang, 10) : null,
                    })) && setR({ ten: '', nhomId: '', nghe: '', loaiChungChi: '', chuKyThang: '' })
                  }
                >
                  Thêm yêu cầu
                </Button>
              </div>
              <DataTable
                caption="Yêu cầu huấn luyện"
                rowKey={(x) => x.id}
                rows={d.yeuCau.danhSach}
                empty={{ title: 'Chưa có quy định được nhập.' }}
                columns={[
                  { key: 'ten', header: 'Yêu cầu', wide: true, render: (x) => x.ten },
                  { key: 'nhom', header: 'Nhóm', render: (x) => d.nhom.danhSach.find((n) => n.id === x.nhomId)?.ten ?? '—' },
                  { key: 'nghe', header: 'Nghề', render: (x) => x.nghe ?? 'mọi nghề' },
                  { key: 'cc', header: 'Chứng chỉ / thẻ', render: (x) => x.loaiChungChi },
                  { key: 'ck', header: 'Chu kỳ (tháng)', numeric: true, render: (x) => x.chuKyThang ?? '—' },
                  { key: 'tt', header: 'Trạng thái', render: (x) => (x.conDung ? 'Đang dùng' : 'Ngừng') },
                ]}
              />
            </Card>
          </>
        )}
      </Status>
    </>
  );
}
