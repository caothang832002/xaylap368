// M28-12 (docs/61 mục 6 số 5; PL-72, PL-73 — CHUA-DOI-CHIEU): Quản trị → Kho hồ sơ. Cây mẫu công ty, đơn vị; loại hồ sơ; nhóm thời hạn lưu
// (cột "căn cứ" và nhãn CHUA-DOI-CHIEU khi trống); sổ văn thư và mẫu số; độ khẩn và hạn mặc định; từ điển tìm; cấu hình trích chữ;
// số tài liệu mật theo thư mục (không tên tài liệu). M28-13b: thẻ Tìm theo nghĩa (cấu hình, trạng thái chỉ mục, nút Chạy ngay). Quyền KHO_HO_SO_CAU_HINH do máy chủ kiểm khi lưu; ở đây chỉ dựng bảng sửa.
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import {
  blankRow, BOOK_COLUMNS, cellText, CHANNEL_COLUMNS, codeProblems, DICTIONARY_COLUMNS, docTypeColumns, linesToList, numberPatternProblems, orderedTemplateRows, parseCell,
  PATTERN_GROUPS, RETENTION_COLUMNS, retentionLegalLabel, retentionText, semanticConfigProblems, templateColumns, templateProblems, toggleMulti, URGENCY_COLUMNS,
  type ConfigRow, type DocStoreAdminConfig, type EditorColumn, type Option, type SemanticStatus, type TimTheoNghiaConfig, type TrichChuConfig, type VanThuConfig,
} from '../admin/docstore-admin';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, CheckInput, Collapsible, DataTable, FormSection, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';

/** Bảng sửa nhiều dòng: mỗi ô một ô nhập có nhãn đọc được (máy đọc màn hình), nút Xóa từng dòng, Thêm dòng. */
export function RowsEditor({ caption, columns, rows, onChange, newRow }: {
  caption: string;
  columns: EditorColumn[];
  rows: ConfigRow[];
  onChange: (rows: ConfigRow[]) => void;
  newRow?: () => ConfigRow;
}) {
  const setCell = (index: number, key: string, value: ConfigRow[string]) => onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  const tableColumns: Column<ConfigRow>[] = [
    ...columns.map((column): Column<ConfigRow> => ({
      key: column.key,
      header: column.label,
      wide: column.key === 'ten' || column.key === 'dayDu' || column.key === 'canCu',
      render: (row, index) => {
        const label = `${column.label} dòng ${index + 1}`;
        const cell = column.cell;
        if (cell.kind === 'check') {
          return <input type="checkbox" aria-label={label} checked={row[column.key] === true} onChange={(e) => setCell(index, column.key, e.target.checked)} />;
        }
        if (cell.kind === 'select') {
          return (
            <select aria-label={label} value={cellText(row[column.key])} onChange={(e) => setCell(index, column.key, parseCell(cell, e.target.value))}>
              {cell.nullable && <option value="">{cell.emptyLabel ?? '—'}</option>}
              {cell.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              {cellText(row[column.key]) && !cell.options.some((option) => option.value === cellText(row[column.key])) && (
                <option value={cellText(row[column.key])}>{cellText(row[column.key])} (không còn trong danh mục)</option>
              )}
            </select>
          );
        }
        if (cell.kind === 'multi') {
          return (
            <span className="ui-thanh" role="group" aria-label={label}>
              {cell.options.map((option) => (
                <label key={option.value}>
                  <input
                    type="checkbox"
                    checked={Array.isArray(row[column.key]) && (row[column.key] as string[]).includes(option.value)}
                    onChange={() => setCell(index, column.key, toggleMulti(row[column.key], option.value, cell.options))}
                  />
                  {' '}
                  {option.label}
                </label>
              ))}
            </span>
          );
        }
        return (
          <input
            aria-label={label}
            type={cell.kind === 'number' ? 'number' : 'text'}
            value={cellText(row[column.key])}
            onChange={(e) => setCell(index, column.key, parseCell(cell, e.target.value))}
          />
        );
      },
    })),
    { key: 'xoa', header: '', render: (_row, index) => <Button variant="chu" small onClick={() => onChange(rows.filter((_r, i) => i !== index))} aria-label={`Xóa dòng ${index + 1}`}>Xóa</Button> },
  ];
  return (
    <>
      <DataTable caption={caption} columns={tableColumns} rows={rows} rowKey={(_row) => String(rows.indexOf(_row))} empty={{ title: 'Chưa có dòng nào.' }} />
      <div className="ui-thanh">
        <Button variant="phu" small onClick={() => onChange([...rows, newRow ? newRow() : blankRow(columns)])}>Thêm dòng</Button>
      </div>
    </>
  );
}

function Problems({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <Notice tone="loi" title="Cần sửa trước khi lưu:">
      <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
    </Notice>
  );
}

/** Một phần cấu hình kho hồ sơ dạng bảng: Lưu gửi PUT /cau-hinh/kho-ho-so/<phần> với `{ <khóa>: dòng }`. */
function RowsPart({ title, part, bodyKey, rows, defaults, columns, check, intro, after, onSaved }: {
  title: string;
  part: string;
  bodyKey: string;
  rows: ConfigRow[];
  defaults: ConfigRow[];
  columns: EditorColumn[];
  check: (rows: ConfigRow[]) => string[];
  intro?: ReactNode;
  after?: (rows: ConfigRow[]) => ReactNode;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<ConfigRow[]>(rows);
  const [saved, setSaved] = useState(false);
  const problems = check(draft);
  return (
    <Collapsible title={title}>
      {intro}
      <RowsEditor caption={title} columns={columns} rows={draft} onChange={(next) => { setDraft(next); setSaved(false); }} />
      {after?.(draft)}
      <Problems items={problems} />
      <div className="ui-thanh">
        {problems.length === 0 && (
          <ActionButton action={() => api.put(`/cau-hinh/kho-ho-so/${part}`, { [bodyKey]: draft })} onDone={() => { setSaved(true); onSaved(); }}>Lưu {title.toLowerCase()}</ActionButton>
        )}
        <Button variant="phu" onClick={() => { setDraft(defaults.map((row) => ({ ...row }))); setSaved(false); }}>Lấy bộ mặc định</Button>
        {saved && <span role="status">Đã lưu.</span>}
      </div>
    </Collapsible>
  );
}

function TemplatePreview({ rows }: { rows: ConfigRow[] }) {
  const ordered = orderedTemplateRows(rows);
  return (
    <details>
      <summary>Xem cây theo mẫu ({rows.length} thư mục)</summary>
      <ul aria-label="Cây theo mẫu">
        {ordered.map((row) => (
          <li key={`${cellText(row.ma)}:${row.cap}`} style={{ marginLeft: `${row.cap * 1.25}rem` }}>
            {cellText(row.ma)} — {cellText(row.ten)}
          </li>
        ))}
      </ul>
    </details>
  );
}

function TrichChuPart({ value, defaults, onSaved }: { value: TrichChuConfig; defaults: TrichChuConfig; onSaved: () => void }) {
  const toForm = (config: TrichChuConfig) => ({
    bat: config.bat,
    soTrangOcrToiDa: String(config.soTrangOcrToiDa),
    kyTuToiThieuMoiTrang: String(config.kyTuToiThieuMoiTrang),
    soTrangLon: String(config.soTrangLon),
    tu: config.gioChayLon.tu,
    den: config.gioChayLon.den,
    mau: Object.fromEntries(PATTERN_GROUPS.map((group) => [group.key, config.mau[group.key].join('\n')])) as Record<keyof TrichChuConfig['mau'], string>,
  });
  const [form, setForm] = useState(() => toForm(value));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<ReturnType<typeof toForm>>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaved(false);
  };
  const body = (): TrichChuConfig => ({
    bat: form.bat,
    soTrangOcrToiDa: Number(form.soTrangOcrToiDa),
    kyTuToiThieuMoiTrang: Number(form.kyTuToiThieuMoiTrang),
    soTrangLon: Number(form.soTrangLon),
    gioChayLon: { tu: form.tu, den: form.den },
    mau: Object.fromEntries(PATTERN_GROUPS.map((group) => [group.key, linesToList(form.mau[group.key])])) as TrichChuConfig['mau'],
  });
  return (
    <Collapsible title="Trích chữ và nhận dạng chữ">
      <p className="ui-chu-phu">Dịch vụ nhận dạng chữ (OCR) dùng chung cấu hình phiếu kho; dịch vụ ngoài không được dùng cho kho hồ sơ. Kết quả trích chỉ là bản nháp, người dùng kiểm trước khi ghi.</p>
      <FormSection title="Chạy">
        <CheckInput checked={form.bat} onChange={(e) => set({ bat: e.target.checked })}>Bật trích chữ khi tải tệp vào kho</CheckInput>
        <TextInput label="Số trang nhận dạng tối đa mỗi tệp" type="number" value={form.soTrangOcrToiDa} onChange={(e) => set({ soTrangOcrToiDa: e.target.value })} />
        <TextInput label="Số ký tự tối thiểu để coi trang có lớp chữ" type="number" value={form.kyTuToiThieuMoiTrang} onChange={(e) => set({ kyTuToiThieuMoiTrang: e.target.value })} />
        <TextInput label="Tệp từ bao nhiêu trang thì chạy ngoài giờ" type="number" value={form.soTrangLon} onChange={(e) => set({ soTrangLon: e.target.value })} />
        <TextInput label="Giờ bắt đầu chạy tệp lớn" type="time" value={form.tu} onChange={(e) => set({ tu: e.target.value })} />
        <TextInput label="Giờ dừng chạy tệp lớn" type="time" value={form.den} onChange={(e) => set({ den: e.target.value })} />
      </FormSection>
      <FormSection title="Mẫu nhận số – ngày – trích yếu (mỗi dòng một biểu thức)">
        {PATTERN_GROUPS.map((group) => (
          <TextArea key={group.key} label={group.label} rows={3} value={form.mau[group.key]} onChange={(e) => set({ mau: { ...form.mau, [group.key]: e.target.value } })} />
        ))}
      </FormSection>
      <div className="ui-thanh">
        <ActionButton action={() => api.put('/cau-hinh/kho-ho-so/trich-chu', body())} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình trích chữ</ActionButton>
        <Button variant="phu" onClick={() => { setForm(toForm(defaults)); setSaved(false); }}>Lấy bộ mặc định</Button>
        {saved && <span role="status">Đã lưu.</span>}
      </div>
    </Collapsible>
  );
}

function VanThuPart({ value, defaults, onSaved }: { value: VanThuConfig; defaults: VanThuConfig; onSaved: () => void }) {
  const copy = (config: VanThuConfig) => JSON.parse(JSON.stringify(config)) as VanThuConfig;
  const [draft, setDraft] = useState<VanThuConfig>(() => copy(value));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<VanThuConfig>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setSaved(false);
  };
  const asRows = (rows: unknown[]) => rows as ConfigRow[];
  const problems = [
    ...codeProblems(asRows(draft.doKhan), 'ma', 'Mã độ khẩn'),
    ...(draft.doKhan.some((row) => row.ma === draft.doKhanMacDinh) ? [] : ['Độ khẩn mặc định phải có trong danh sách độ khẩn.']),
    ...codeProblems(asRows(draft.cachNhanGui), 'ma', 'Mã cách nhận gửi'),
    ...codeProblems(asRows(draft.soCongTy), 'ma', 'Mã sổ công ty'),
    ...codeProblems(asRows(draft.soDuAn), 'ma', 'Mã sổ dự án'),
    ...numberPatternProblems(asRows([...draft.soCongTy, ...draft.soDuAn])),
  ];
  return (
    <Collapsible title="Sổ văn thư, độ khẩn">
      <Notice tone="cho" passive>PL-72 CHUA-DOI-CHIEU: mẫu số, ký hiệu, độ khẩn và hạn xử lý là mặc định do phần mềm đặt, chờ 368 xác nhận. Đổi mẫu sổ không đổi sổ đã mở; sổ năm mới dùng mẫu mới.</Notice>
      <FormSection title="Sổ công ty (mẫu số dùng {so}, {nam}, {ma})">
        <RowsEditor caption="Sổ công ty" columns={BOOK_COLUMNS} rows={asRows(draft.soCongTy)} onChange={(rows) => set({ soCongTy: rows as unknown as VanThuConfig['soCongTy'] })} />
      </FormSection>
      <FormSection title="Sổ mỗi dự án (mã sổ = mã dự án – hậu tố)">
        <RowsEditor caption="Sổ dự án" columns={BOOK_COLUMNS} rows={asRows(draft.soDuAn)} onChange={(rows) => set({ soDuAn: rows as unknown as VanThuConfig['soDuAn'] })} />
      </FormSection>
      <FormSection title="Độ khẩn và hạn xử lý mặc định">
        <RowsEditor caption="Độ khẩn" columns={URGENCY_COLUMNS} rows={asRows(draft.doKhan)} onChange={(rows) => set({ doKhan: rows as unknown as VanThuConfig['doKhan'] })} />
        <SelectInput label="Độ khẩn khi không chọn" value={draft.doKhanMacDinh} onChange={(e) => set({ doKhanMacDinh: e.target.value })}>
          {draft.doKhan.map((row) => <option key={row.ma} value={row.ma}>{row.ten || row.ma}</option>)}
        </SelectInput>
      </FormSection>
      <FormSection title="Cách nhận, gửi">
        <RowsEditor caption="Cách nhận gửi" columns={CHANNEL_COLUMNS} rows={asRows(draft.cachNhanGui)} onChange={(rows) => set({ cachNhanGui: rows as unknown as VanThuConfig['cachNhanGui'] })} />
        <TextInput label="Nơi ban hành ghi vào văn bản đi" value={draft.noiBanHanh} onChange={(e) => set({ noiBanHanh: e.target.value })} />
      </FormSection>
      <Problems items={problems} />
      <div className="ui-thanh">
        {problems.length === 0 && <ActionButton action={() => api.put('/cau-hinh/van-thu', draft)} onDone={() => { setSaved(true); onSaved(); }}>Lưu sổ văn thư, độ khẩn</ActionButton>}
        <Button variant="phu" onClick={() => { setDraft(copy(defaults)); setSaved(false); }}>Lấy bộ mặc định</Button>
        {saved && <span role="status">Đã lưu.</span>}
      </div>
    </Collapsible>
  );
}

interface SecretCount {
  thuMucId: string;
  thuMuc: string | null;
  phamVi: string | null;
  soTaiLieuMat: number;
}

function SecretCounts() {
  const counts = useLoad(() => api.get<SecretCount[]>('/kho-ho-so/quan-tri/tai-lieu-mat'), []);
  const columns: Column<SecretCount>[] = [
    { key: 'thuMuc', header: 'Thư mục', wide: true, render: (row) => row.thuMuc ?? '—' },
    { key: 'phamVi', header: 'Phạm vi', render: (row) => (row.phamVi === 'DON_VI' ? 'Đơn vị' : row.phamVi === 'CONG_TY' ? 'Công ty' : '—') },
    { key: 'so', header: 'Số tài liệu mật', numeric: true, render: (row) => row.soTaiLieuMat },
  ];
  return (
    <Collapsible title="Tài liệu mật theo thư mục">
      <p className="ui-chu-phu">Chỉ có số lượng, không có tên tài liệu: quản trị hệ thống không mở được nội dung tài liệu mật.</p>
      <Status state={counts}>{(rows) => <DataTable caption="Số tài liệu mật theo thư mục" columns={columns} rows={rows} rowKey={(row) => row.thuMucId} empty={{ title: 'Chưa có tài liệu mật ở kho công ty, đơn vị.' }} />}</Status>
    </Collapsible>
  );
}

function SemanticStatusView() {
  const status = useLoad(() => api.get<SemanticStatus>('/kho-ho-so/tim-theo-nghia/trang-thai'), []);
  const [note, setNote] = useState<string | null>(null);
  return (
    <Status state={status}>
      {(data) => (
        <div>
          <p>
            <StatusBadge tone={data.dangChay ? 'dat' : 'nhap'}>{data.dangChay ? 'Đang chạy' : 'Chưa chạy'}</StatusBadge>
            {' '}Mô hình: {data.moHinh} · {data.trongKhungGio ? 'đang trong khung giờ lập chỉ mục' : 'ngoài khung giờ lập chỉ mục'}
          </p>
          {data.thongBao && <Notice tone="cho" passive>{data.thongBao}</Notice>}
          <p aria-label="Số việc lập chỉ mục">
            Chờ: {data.viec.cho} · Đang chạy: {data.viec.dangChay} · Xong: {data.viec.xong} · Lỗi: {data.viec.loi} · Số đoạn đã lập: {data.soDoan}
          </p>
          {data.loiGanNhat.length > 0 && (
            <DataTable
              caption="Lỗi gần nhất"
              columns={[
                { key: 'tep', header: 'Tệp', wide: true, render: (row) => row.tenTep },
                { key: 'loi', header: 'Lỗi', render: (row) => row.loi ?? '—' },
              ]}
              rows={data.loiGanNhat}
              rowKey={(row) => row.tepId}
              empty={{ title: 'Không có lỗi.' }}
            />
          )}
          <div className="ui-thanh">
            <ActionButton
              variant="phu"
              small
              action={() => api.post<{ xepViec: number; daChay: number; thongBao: string | null }>('/kho-ho-so/tim-theo-nghia/chay')}
              onDone={(result) => {
                const r = result as { xepViec: number; daChay: number; thongBao: string | null };
                setNote(r.thongBao ?? `Đã xếp ${r.xepViec} việc mới, đã chạy ${r.daChay} việc.`);
                status.reload();
              }}
            >
              Chạy ngay
            </ActionButton>
            {note && <span role="status">{note}</span>}
          </div>
        </div>
      )}
    </Status>
  );
}

function TimTheoNghiaPart({ value, defaults, onSaved }: { value: TimTheoNghiaConfig; defaults: TimTheoNghiaConfig; onSaved: () => void }) {
  const toForm = (config: TimTheoNghiaConfig) => ({
    bat: config.bat,
    diaChi: config.diaChi,
    moHinh: config.moHinh,
    loaiTep: config.loaiTep.join(', '),
    dungLuongToiDaMb: String(config.dungLuongToiDaMb),
    tu: config.gioChay.tu,
    den: config.gioChay.den,
    soDoanToiDaMoiTep: String(config.soDoanToiDaMoiTep),
    diemToiThieu: String(config.diemToiThieu),
    diemToiThieuAnh: config.diemToiThieuAnh === undefined ? '' : String(config.diemToiThieuAnh),
    khoangCachToiDa: config.khoangCachToiDa === undefined ? '' : String(config.khoangCachToiDa),
    soKetQuaNghiaToiDa: String(config.soKetQuaNghiaToiDa),
    anhNhatKy: config.anhNhatKy ?? true,
  });
  const [form, setForm] = useState(() => toForm(value));
  const [saved, setSaved] = useState(false);
  const set = (patch: Partial<ReturnType<typeof toForm>>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaved(false);
  };
  const body = (): TimTheoNghiaConfig => ({
    bat: form.bat,
    diaChi: form.diaChi.trim(),
    moHinh: form.moHinh.trim(),
    loaiTep: [...new Set(form.loaiTep.split(',').map((ext) => ext.trim().toLowerCase().replace(/^\./, '')).filter(Boolean))],
    dungLuongToiDaMb: Number(form.dungLuongToiDaMb),
    gioChay: { tu: form.tu, den: form.den },
    soDoanToiDaMoiTep: Number(form.soDoanToiDaMoiTep),
    diemToiThieu: Number(form.diemToiThieu),
    // Ô trống = không gửi trường (máy chủ hiểu là "như cũ"); trước đây lưu biểu mẫu làm mất ngưỡng ảnh đã đặt.
    diemToiThieuAnh: form.diemToiThieuAnh.trim() === '' ? undefined : Number(form.diemToiThieuAnh),
    khoangCachToiDa: form.khoangCachToiDa.trim() === '' ? undefined : Number(form.khoangCachToiDa),
    soKetQuaNghiaToiDa: Number(form.soKetQuaNghiaToiDa),
    anhNhatKy: form.anhNhatKy,
  });
  const problems = semanticConfigProblems(body());
  return (
    <Collapsible title="Tìm theo nghĩa">
      <p className="ui-chu-phu">
        Tìm ảnh, trang bản scan, bản vẽ PDF, đoạn ghi âm, cảnh video bằng câu mô tả. Mô hình chạy trên chính máy chủ của công ty (tiến trình riêng),
        không gửi tệp ra ngoài; kết quả vẫn chỉ gồm hồ sơ người tìm được xem. Chưa cài tiến trình mô hình thì để tắt — tìm theo chữ vẫn chạy bình thường.
      </p>
      <SemanticStatusView />
      <FormSection title="Cấu hình">
        <CheckInput checked={form.bat} onChange={(e) => set({ bat: e.target.checked })}>Bật tìm theo nghĩa</CheckInput>
        <TextInput label="Địa chỉ tiến trình mô hình trên máy chủ" value={form.diaChi} placeholder="http://127.0.0.1:8765" onChange={(e) => set({ diaChi: e.target.value })} hint="Chỉ nhận localhost, 127.0.0.1 hoặc ::1." />
        <TextInput label="Tên mô hình" value={form.moHinh} onChange={(e) => set({ moHinh: e.target.value })} />
        <CheckInput checked={form.anhNhatKy} onChange={(e) => set({ anhNhatKy: e.target.checked })}>Lập chỉ mục ảnh nhật ký</CheckInput>
        <TextInput label="Loại tệp lập chỉ mục" value={form.loaiTep} onChange={(e) => set({ loaiTep: e.target.value })} hint="Đuôi tệp cách nhau bằng dấu phẩy, ví dụ: pdf, jpg, png, mp3, mp4." />
        <TextInput label="Dung lượng tối đa mỗi tệp (MB)" type="number" value={form.dungLuongToiDaMb} onChange={(e) => set({ dungLuongToiDaMb: e.target.value })} />
        <TextInput label="Giờ bắt đầu lập chỉ mục" type="time" value={form.tu} onChange={(e) => set({ tu: e.target.value })} />
        <TextInput label="Giờ dừng lập chỉ mục" type="time" value={form.den} onChange={(e) => set({ den: e.target.value })} hint="Bắt đầu và dừng trùng nhau nghĩa là chạy cả ngày." />
        <TextInput label="Số đoạn tối đa mỗi tệp" type="number" value={form.soDoanToiDaMoiTep} onChange={(e) => set({ soDoanToiDaMoiTep: e.target.value })} />
        <TextInput label="Điểm giống tối thiểu (0–10.000)" type="number" value={form.diemToiThieu} onChange={(e) => set({ diemToiThieu: e.target.value })} />
        <TextInput label="Điểm giống tối thiểu cho ảnh, cảnh video (0–10.000)" type="number" value={form.diemToiThieuAnh} onChange={(e) => set({ diemToiThieuAnh: e.target.value })} hint="Để trống thì dùng điểm tối thiểu chung." />
        <TextInput label="Khoảng cách tối đa tới điểm cao nhất (0–10.000)" type="number" value={form.khoangCachToiDa} onChange={(e) => set({ khoangCachToiDa: e.target.value })} hint="Chỉ giữ hồ sơ có điểm không thấp hơn hồ sơ khớp nhất quá mức này. Để trống thì không cắt; chọn theo phân bố điểm trong tệp tự kiểm." />
        <TextInput label="Số kết quả theo nghĩa tối đa mỗi lượt tìm" type="number" value={form.soKetQuaNghiaToiDa} onChange={(e) => set({ soKetQuaNghiaToiDa: e.target.value })} />
      </FormSection>
      <Problems items={problems} />
      <div className="ui-thanh">
        <ActionButton action={() => (problems.length ? Promise.reject(new Error(problems[0])) : api.put('/cau-hinh/kho-ho-so/tim-theo-nghia', body()))} onDone={() => { setSaved(true); onSaved(); }}>Lưu cấu hình tìm theo nghĩa</ActionButton>
        <Button variant="phu" onClick={() => { setForm(toForm(defaults)); setSaved(false); }}>Lấy bộ mặc định</Button>
        {saved && <span role="status">Đã lưu.</span>}
      </div>
    </Collapsible>
  );
}

export function DocStoreAdminTab() {
  const config = useLoad(() => api.get<DocStoreAdminConfig>('/cau-hinh/kho-ho-so'), []);
  const vanThu = useLoad(() => api.get<{ giaTri: VanThuConfig; macDinh: VanThuConfig }>('/cau-hinh/van-thu'), []);
  const canManage = usePermission('KHO_HO_SO_QUAN_LY', null);
  const [seedNote, setSeedNote] = useState<string | null>(null);
  return (
    <Status state={config}>
      {(data) => {
        const typeOptions: Option[] = data.loaiHoSo.map((row) => ({ value: cellText(row.ma), label: cellText(row.ten) }));
        const groupOptions: Option[] = data.thoiHanLuu.map((row) => ({ value: cellText(row.ma), label: cellText(row.ten) }));
        const retentionColumns: Column<ConfigRow>[] = [
          { key: 'ten', header: 'Nhóm', wide: true, render: (row) => cellText(row.ten) },
          { key: 'han', header: 'Thời hạn', render: (row) => retentionText(row) },
          { key: 'canCu', header: 'Căn cứ', render: (row) => (retentionLegalLabel(row) === 'CHUA-DOI-CHIEU' ? <StatusBadge tone="cho">CHUA-DOI-CHIEU</StatusBadge> : cellText(row.canCu)) },
        ];
        return (
          <div>
            <Notice tone="tin" passive>Sửa mẫu không đổi cây thư mục đã sinh. Mọi thay đổi ghi vào lịch sử sửa cấu hình.</Notice>
            <RowsPart
              title="Cây mẫu công ty"
              part="cay-mau-cong-ty"
              bodyKey="nut"
              rows={data.cayMauCongTy}
              defaults={data.macDinh.cayMauCongTy}
              columns={templateColumns(typeOptions)}
              check={templateProblems}
              after={(rows) => <TemplatePreview rows={rows} />}
              intro={canManage ? (
                <div className="ui-thanh">
                  <ActionButton variant="phu" small action={() => api.post<{ them: number }>('/kho-ho-so/cong-ty/bo-sung-tu-mau')} onDone={(result) => setSeedNote(`Đã bổ sung ${(result as { them: number }).them} thư mục còn thiếu theo mẫu.`)}>
                    Bổ sung thư mục còn thiếu từ mẫu đã lưu
                  </ActionButton>
                  {seedNote && <span role="status">{seedNote}</span>}
                </div>
              ) : undefined}
              onSaved={config.reload}
            />
            <RowsPart
              title="Cây mẫu đơn vị"
              part="cay-mau-don-vi"
              bodyKey="nut"
              rows={data.cayMauDonVi}
              defaults={data.macDinh.cayMauDonVi}
              columns={templateColumns(typeOptions)}
              check={templateProblems}
              after={(rows) => <TemplatePreview rows={rows} />}
              intro={<p className="ui-chu-phu">Cây sinh cho mỗi đơn vị khi bật kho đơn vị.</p>}
              onSaved={config.reload}
            />
            <RowsPart
              title="Loại hồ sơ"
              part="loai-ho-so"
              bodyKey="loai"
              rows={data.loaiHoSo}
              defaults={data.macDinh.loaiHoSo}
              columns={docTypeColumns(groupOptions)}
              check={(rows) => codeProblems(rows, 'ma', 'Mã loại')}
              intro={<p className="ui-chu-phu">Từ khóa tìm giúp phần Tìm hồ sơ hiểu loại khi hỏi bằng lời (nhiều từ cách nhau bằng dấu phẩy).</p>}
              onSaved={config.reload}
            />
            <RowsPart
              title="Thời hạn lưu"
              part="thoi-han-luu"
              bodyKey="nhom"
              rows={data.thoiHanLuu}
              defaults={data.macDinh.thoiHanLuu}
              columns={RETENTION_COLUMNS}
              check={(rows) => [
                ...codeProblems(rows, 'ma', 'Mã nhóm'),
                ...rows.filter((row) => row.vinhVien === true && row.soNam !== null).map((row) => `Nhóm "${cellText(row.ma)}": vĩnh viễn thì để trống số năm.`),
              ]}
              intro={<Notice tone="cho" passive>PL-73 CHUA-DOI-CHIEU: phần mềm không tự đặt số năm. Nhóm để trống số năm thì không bao giờ đến hạn; ghi căn cứ (văn bản, điều) khi điền số năm.</Notice>}
              after={(rows) => <DataTable caption="Tóm tắt thời hạn lưu" columns={retentionColumns} rows={rows} rowKey={(row) => cellText(row.ma) || String(rows.indexOf(row))} empty={{ title: 'Chưa có nhóm.' }} />}
              onSaved={config.reload}
            />
            <Status state={vanThu}>{(vt) => <VanThuPart value={vt.giaTri} defaults={vt.macDinh} onSaved={vanThu.reload} />}</Status>
            <RowsPart
              title="Từ điển tìm"
              part="tu-dien-tim"
              bodyKey="muc"
              rows={data.tuDienTim}
              defaults={data.macDinh.tuDienTim}
              columns={DICTIONARY_COLUMNS}
              check={(rows) => [...codeProblems(rows, 'vietTat', 'Từ viết tắt', true), ...rows.filter((row) => cellText(row.dayDu).trim().length < 2).map((row) => `"${cellText(row.vietTat)}": thiếu cụm đầy đủ.`)]}
              intro={<p className="ui-chu-phu">Ví dụ: BBNT ↔ biên bản nghiệm thu. Từ viết tắt hai chữ trở xuống phải gõ đúng dấu khi tìm (HĐ, không phải hd).</p>}
              onSaved={config.reload}
            />
            <TrichChuPart value={data.trichChu} defaults={data.macDinh.trichChu} onSaved={config.reload} />
            {data.timTheoNghia && data.macDinh.timTheoNghia && (
              <TimTheoNghiaPart value={data.timTheoNghia} defaults={data.macDinh.timTheoNghia} onSaved={config.reload} />
            )}
            <SecretCounts />
          </div>
        );
      }}
    </Status>
  );
}

