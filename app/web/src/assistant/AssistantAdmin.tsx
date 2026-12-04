// M22-5 (docs/55 mục 6.5, 4.3, 5): thẻ Quản trị → "Trợ lý AI" (chỉ người có AI_QUAN_TRI toàn công ty, mặc định quản trị).
// - Cấu hình `troLyAi` (bật trợ lý, bật điều hành, cho phép nhà cung cấp ngoài — mặc định TẮT, PL-17/PL-45 — số việc tối đa, giờ bản tin
//   sáng) và THỨ TỰ ƯU TIÊN loại việc cần xử lý (PUT /cau-hinh/tro-ly-ai).
// - Câu hỏi mẫu: sửa cả bộ (PUT /tro-ly/quan-tri/cau-hoi-mau), "Quay về bộ mặc định" = gửi mảng rỗng.
// - Từ điển nghiệp vụ: thêm, xác nhận, xóa; mục chưa xác nhận thì trợ lý không dùng.
// - Vết hỏi đáp của mọi người và lọc câu bị đánh dấu sai (GET /tro-ly/quan-tri/vet).
// - Sổ đăng ký chức năng AI (đã có sáu chức năng bổ sung của M22) xem ở thẻ "AI".
// - M22-5b: cấu hình đọc phiếu `docPhieu`, ảnh hiện trường `anhHienTruong` và tỷ lệ đọc đúng theo nhà cung cấp (AiConfigCards.tsx).
// Giao diện chỉ ẩn bớt; máy chủ kiểm quyền và kiểm dữ liệu (thông báo lỗi tiếng Việt của máy chủ hiện nguyên văn).
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, Dialog, FormActions, Notice, Pagination, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import { AccuracyCard, DocPhieuConfigCard, PhotoConfigCard } from './AiConfigCards';
import { KIND_ORDER, kindLabel } from '../reminders/model';
import { moveItem, parseKeywords, providerLabel, sampleErrors, type AdminSamples, type AdminTrace, type AdminTraceTurn, type AssistantTerm, type SampleQuestion, type ToolSpec, type TroLyAiConfig } from './model';

const kindText = (code: string): string => kindLabel(code);

function ConfigCard() {
  const config = useLoad(() => api.get<TroLyAiConfig & { macDinh: TroLyAiConfig }>('/cau-hinh/tro-ly-ai'), []);
  return <Status state={config}>{(c) => <ConfigForm key={JSON.stringify(c)} initial={c} onSaved={config.reload} />}</Status>;
}

function ConfigForm({ initial, onSaved }: { initial: TroLyAiConfig & { macDinh: TroLyAiConfig }; onSaved: () => void }) {
  const { macDinh, ...start } = initial;
  const [value, setValue] = useState<TroLyAiConfig>(start);
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<TroLyAiConfig>) => {
    setSaved(false);
    setValue((v) => ({ ...v, ...patch }));
  };
  const missing = KIND_ORDER.filter((k) => !value.uuTien.includes(k));
  return (
    <Card title="Cấu hình trợ lý và điều hành">
      <div className="ui-luoi-o">
        <CheckInput checked={value.batTroLy} onChange={(e) => set({ batTroLy: e.target.checked })}>Bật trợ lý hỏi đáp</CheckInput>
        <CheckInput checked={value.batDieuHanh} onChange={(e) => set({ batDieuHanh: e.target.checked })}>Bật trung tâm điều hành</CheckInput>
        <CheckInput checked={value.choPhepNhaCungCapNgoai} onChange={(e) => set({ choPhepNhaCungCapNgoai: e.target.checked })}>
          Cho phép trợ lý dùng nhà cung cấp AI ngoài (còn cần từng dự án bật)
        </CheckInput>
        <TextInput label="Số việc tối đa ở Điều hành" type="number" min={1} max={500} value={value.soViecToiDa} onChange={(e) => set({ soViecToiDa: Number(e.target.value) })} />
        <TextInput label="Giờ tạo bản tin sáng" type="time" value={value.gioBanTinSang} onChange={(e) => set({ gioBanTinSang: e.target.value })} />
      </div>
      {value.choPhepNhaCungCapNgoai && (
        <Notice tone="cho" passive>
          Chỉ gửi ra ngoài khi mọi dự án mà câu hỏi chạm tới đều đã bật cho phép ở thẻ AI. Dữ liệu gửi đi chỉ gồm câu hỏi, mô tả công cụ và số liệu đã che; không
          gửi tên người, số điện thoại, căn cước.
        </Notice>
      )}
      <h3>Thứ tự ưu tiên loại việc cần xử lý</h3>
      <p className="ui-chu-phu">Việc đỏ luôn trước việc vàng; trong cùng mức, loại đứng trên được xếp trước. Loại không có trong danh sách xếp sau cùng.</p>
      <ol className="tro-ly-uu-tien">
        {value.uuTien.map((k, i) => (
          <li key={k}>
            <span>{kindText(k)}</span>{' '}
            <Button small variant="chu" icon={<ArrowUp />} aria-label={`Đưa ${kindText(k)} lên`} disabled={i === 0} onClick={() => set({ uuTien: moveItem(value.uuTien, i, -1) })} />
            <Button small variant="chu" icon={<ArrowDown />} aria-label={`Đưa ${kindText(k)} xuống`} disabled={i === value.uuTien.length - 1} onClick={() => set({ uuTien: moveItem(value.uuTien, i, 1) })} />
            <Button small variant="chu" icon={<Trash2 />} aria-label={`Bỏ ${kindText(k)} khỏi danh sách ưu tiên`} onClick={() => set({ uuTien: value.uuTien.filter((x) => x !== k) })} />
          </li>
        ))}
      </ol>
      {missing.length > 0 && (
        <p className="ui-chu-phu">
          Thêm lại:{' '}
          {missing.map((k) => (
            <Button key={k} small variant="phu" icon={<Plus />} onClick={() => set({ uuTien: [...value.uuTien, k] })}>{kindText(k)}</Button>
          ))}
        </p>
      )}
      <FormActions>
        <ActionButton action={() => api.put('/cau-hinh/tro-ly-ai', value)} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình</ActionButton>
        <Button variant="phu" onClick={() => set({ ...macDinh })}>Đặt lại mặc định</Button>
        {saved && <span role="status">Đã lưu.</span>}
      </FormActions>
    </Card>
  );
}

function SampleCard() {
  const data = useLoad(() => Promise.all([api.get<AdminSamples>('/tro-ly/quan-tri/cau-hoi-mau'), api.get<{ congCu: ToolSpec[] }>('/tro-ly/cong-cu')]), []);
  return <Status state={data}>{([s, t]) => <SampleEditor key={JSON.stringify(s.cauHoi)} samples={s} tools={t.congCu} onSaved={data.reload} />}</Status>;
}

interface EditRow {
  cauHoi: string;
  congCu: string;
  tuKhoa: string;
}

const toEdit = (s: SampleQuestion): EditRow => ({ cauHoi: s.cauHoi, congCu: s.congCu, tuKhoa: (s.tuKhoa ?? []).join(', ') });

function SampleEditor({ samples, tools, onSaved }: { samples: AdminSamples; tools: ToolSpec[]; onSaved: () => void }) {
  const [rows, setRows] = useState<EditRow[]>(samples.cauHoi.map(toEdit));
  const list: SampleQuestion[] = rows.map((r) => ({ cauHoi: r.cauHoi.trim(), congCu: r.congCu, tuKhoa: parseKeywords(r.tuKhoa) }));
  const errors = sampleErrors(list, tools.map((t) => t.ma));
  const update = (i: number, patch: Partial<EditRow>) => setRows((all) => all.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <Card title={`Câu hỏi mẫu (${rows.length})`}>
      <p className="ui-chu-phu">
        {samples.dangDungMacDinh ? 'Đang dùng bộ câu hỏi mẫu mặc định.' : 'Đang dùng bộ câu hỏi mẫu đã sửa.'} Mỗi câu gắn một công cụ đọc số liệu và các từ khóa (cách nhau
        bằng dấu phẩy) để trợ lý theo mẫu câu nhận ra câu hỏi. Câu gắn công cụ người hỏi không có quyền thì không hiện với người đó.
      </p>
      {rows.map((r, i) => (
        <div key={i} className="ui-luoi-o tro-ly-cau-mau">
          <TextInput label={`Câu ${i + 1}`} value={r.cauHoi} maxLength={300} onChange={(e) => update(i, { cauHoi: e.target.value })} />
          <SelectInput label="Công cụ" value={r.congCu} onChange={(e) => update(i, { congCu: e.target.value })}>
            <option value="">— Chọn công cụ —</option>
            {tools.map((t) => <option key={t.ma} value={t.ma}>{t.ma} — {t.moTa}</option>)}
          </SelectInput>
          <TextInput label="Từ khóa" value={r.tuKhoa} onChange={(e) => update(i, { tuKhoa: e.target.value })} />
          <Button small variant="chu" icon={<Trash2 />} aria-label={`Xóa câu ${i + 1}`} onClick={() => setRows((all) => all.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Button variant="phu" icon={<Plus />} onClick={() => setRows((all) => [...all, { cauHoi: '', congCu: '', tuKhoa: '' }])}>Thêm câu hỏi mẫu</Button>
      {errors.length > 0 && (
        <Notice tone="loi" title="Chưa lưu được">
          {errors.slice(0, 5).join(' ')}
        </Notice>
      )}
      <FormActions>
        {errors.length ? <Button disabled>Lưu câu hỏi mẫu</Button> : <ActionButton action={() => api.put('/tro-ly/quan-tri/cau-hoi-mau', list)} onDone={onSaved}>Lưu câu hỏi mẫu</ActionButton>}
        <ActionButton variant="phu" confirm="Bỏ bộ câu hỏi mẫu đã sửa và quay về bộ mặc định?" action={() => api.put('/tro-ly/quan-tri/cau-hoi-mau', [])} onDone={onSaved}>
          Quay về bộ mặc định
        </ActionButton>
      </FormActions>
    </Card>
  );
}

function TermDialog({ tools, onClose, onDone }: { tools: ToolSpec[]; onClose: () => void; onDone: () => void }) {
  const [term, setTerm] = useState('');
  const [synonyms, setSynonyms] = useState('');
  const [meaning, setMeaning] = useState('');
  const [tool, setTool] = useState('');
  const invalid = term.trim().length < 2 || !tool;
  return (
    <Dialog open title="Thêm mục từ điển nghiệp vụ" onClose={onClose}>
      <TextInput label="Thuật ngữ" required value={term} maxLength={120} onChange={(e) => setTerm(e.target.value)} hint='Ví dụ: "sản lượng".' />
      <TextInput label="Từ đồng nghĩa, cách nói tắt" value={synonyms} onChange={(e) => setSynonyms(e.target.value)} hint="Cách nhau bằng dấu phẩy." />
      <TextInput label="Ý nghĩa" value={meaning} maxLength={500} onChange={(e) => setMeaning(e.target.value)} />
      <SelectInput label="Trỏ tới công cụ" required value={tool} onChange={(e) => setTool(e.target.value)}>
        <option value="">— Chọn công cụ —</option>
        {tools.map((t) => <option key={t.ma} value={t.ma}>{t.ma} — {t.moTa}</option>)}
      </SelectInput>
      <p className="ui-chu-phu">Mục mới chưa được dùng cho đến khi người có quyền bấm "Xác nhận".</p>
      <FormActions>
        {invalid ? <Button disabled>Thêm</Button> : (
          <ActionButton
            action={() => api.post('/tro-ly/quan-tri/tu-dien', { thuatNgu: term.trim(), dongNghia: parseKeywords(synonyms), ...(meaning.trim() ? { yNghia: meaning.trim() } : {}), congCu: tool })}
            onDone={() => { onDone(); onClose(); }}
          >
            Thêm
          </ActionButton>
        )}
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function TermCard() {
  const data = useLoad(() => Promise.all([api.get<{ muc: AssistantTerm[]; ghiChu: string }>('/tro-ly/quan-tri/tu-dien'), api.get<{ congCu: ToolSpec[] }>('/tro-ly/cong-cu')]), []);
  const [adding, setAdding] = useState(false);
  return (
    <Card title="Từ điển nghiệp vụ" actions={<Button small variant="phu" icon={<Plus />} onClick={() => setAdding(true)}>Thêm mục</Button>}>
      <Status state={data}>
        {([d, t]) => {
          const columns: Column<AssistantTerm>[] = [
            { key: 'thuatNgu', header: 'Thuật ngữ', wide: true, render: (r) => r.thuatNgu },
            { key: 'dongNghia', header: 'Đồng nghĩa', wide: true, render: (r) => r.dongNghia.join(', ') || '—' },
            { key: 'congCu', header: 'Trỏ tới', render: (r) => r.congCu ?? (r.duAnId ? 'Dự án' : '—') },
            { key: 'trangThai', header: 'Trạng thái', render: (r) => <StatusBadge tone={r.daXacNhan ? 'dat' : 'cho'}>{r.daXacNhan ? `Đã xác nhận ${formatDate(r.xacNhanLuc)}` : 'Chưa xác nhận — chưa dùng'}</StatusBadge> },
            {
              key: 'hanhDong',
              header: '',
              render: (r) => (
                <>
                  {!r.daXacNhan && <ActionButton small action={() => api.put(`/tro-ly/quan-tri/tu-dien/${r.id}/xac-nhan`)} onDone={data.reload}>Xác nhận</ActionButton>}
                  <ActionButton small variant="chu" confirm={`Xóa mục "${r.thuatNgu}"?`} action={() => api.delete(`/tro-ly/quan-tri/tu-dien/${r.id}`)} onDone={data.reload}>Xóa</ActionButton>
                </>
              ),
            },
          ];
          return (
            <>
              <p className="ui-chu-phu">{d.ghiChu}</p>
              <DataTable caption="Từ điển nghiệp vụ" columns={columns} rows={d.muc} rowKey={(r) => r.id} empty={{ title: 'Chưa có mục từ điển nào.' }} />
              {adding && <TermDialog tools={t.congCu} onClose={() => setAdding(false)} onDone={data.reload} />}
            </>
          );
        }}
      </Status>
    </Card>
  );
}

function TraceCard() {
  const [onlyWrong, setOnlyWrong] = useState(true);
  const [page, setPage] = useState(1);
  const trace = useLoad(() => api.get<AdminTrace>(`/tro-ly/quan-tri/vet?${new URLSearchParams({ ...(onlyWrong ? { sai: '1' } : {}), trang: String(page) })}`), [onlyWrong, page]);
  const columns: Column<AdminTraceTurn>[] = [
    { key: 'luc', header: 'Lúc', render: (r) => formatDate(r.luc) },
    { key: 'nguoiHoi', header: 'Người hỏi', render: (r) => r.nguoiHoi },
    { key: 'cauHoi', header: 'Câu hỏi', wide: true, render: (r) => r.cauHoi },
    { key: 'traLoi', header: 'Câu trả lời', wide: true, render: (r) => r.traLoi },
    { key: 'nhaCungCap', header: 'Nhà cung cấp', render: (r) => providerLabel(r) },
    {
      key: 'kiem',
      header: 'Kiểm',
      render: (r) => (
        <>
          {r.daThay && <StatusBadge tone="cho">Đã thay vì số không nguồn</StatusBadge>} {!r.traLoiDuoc && <StatusBadge tone="nhap">Chưa trả lời được</StatusBadge>}{' '}
          {r.danhGia && <StatusBadge tone={r.danhGia === 'SAI' ? 'loi' : 'dat'}>{r.danhGia === 'SAI' ? 'Bị đánh dấu sai' : 'Đúng'}</StatusBadge>}
          {r.ghiChuDanhGia ? <span className="ui-chu-phu"> {r.ghiChuDanhGia}</span> : null}
        </>
      ),
    },
  ];
  return (
    <Card title="Vết hỏi đáp">
      <CheckInput checked={onlyWrong} onChange={(e) => { setOnlyWrong(e.target.checked); setPage(1); }}>Chỉ câu trả lời bị đánh dấu sai</CheckInput>
      <Status state={trace}>
        {(t) => (
          <>
            <p className="ui-chu-phu">{t.tong} lượt. Câu bị đánh dấu sai dùng để sửa câu hỏi mẫu hoặc từ điển; trợ lý không tự học.</p>
            <DataTable caption="Vết hỏi đáp" columns={columns} rows={t.luot} rowKey={(r) => r.luotId} rowTone={(r) => (r.danhGia === 'SAI' ? 'loi' : undefined)} empty={{ title: onlyWrong ? 'Chưa có câu trả lời nào bị đánh dấu sai.' : 'Chưa có lượt hỏi đáp nào.' }} />
            <Pagination page={page} pageSize={50} total={t.tong} onChange={setPage} />
          </>
        )}
      </Status>
    </Card>
  );
}

export function AssistantAdminTab() {
  return (
    <>
      <Notice tone="tin" passive>
        Trợ lý chỉ đọc số liệu qua các công cụ có sẵn, theo quyền của chính người hỏi. Sổ đăng ký chức năng AI (gồm trợ lý hỏi đáp, dự báo, đọc phiếu) xem và tắt bật ở thẻ AI.
      </Notice>
      <ConfigCard />
      <SampleCard />
      <TermCard />
      <TraceCard />
      <DocPhieuConfigCard />
      <PhotoConfigCard />
      <AccuracyCard />
    </>
  );
}
