// M28-10 (docs/61 mục 6 số 2, 4.5; PL-72 CHUA-DOI-CHIEU): màn hình Văn thư.
// - Thẻ Sổ đến · Sổ đi · Nội bộ · Việc của tôi. Bảng sổ: số, ngày đến/phát hành, ký hiệu, nơi gửi/nhận, trích yếu, độ khẩn, hạn xử lý
//   (đỏ khi quá), người xử lý chính, trạng thái; lọc theo sổ, năm, trạng thái, dự án, quá hạn.
// - Vào sổ đến: tải hoặc chụp nhiều trang → chờ trích chữ (M28-6) → form điền sẵn (ô vàng: lấy từ bản nháp, cần đối chiếu; ô đỏ: bắt buộc
//   trống hoặc độ tin cậy thấp) → Vào sổ. Phần mềm không tự vào sổ; kết quả người kiểm ghi vào bản nháp (TC-PL-015).
// - Chi tiết mục sổ: xem văn bản trực tuyến, thông tin, dòng thời gian chuyển xử lý – ý kiến chỉ đạo, việc M20 liên kết, văn bản trả lời; nút
//   theo vai trò (máy chủ vẫn quyết): Chuyển cho ý kiến, Giao xử lý, Lưu tham khảo, Soạn văn bản trả lời; văn bản đi: Trình, Duyệt, Trả lại,
//   Rút trình, Phát hành (cấp số, bản đã ký, nơi nhận), Hủy (giữ số).
// Mẫu số, độ khẩn, hạn xử lý là cấu hình do phần mềm đặt, chờ 368 xác nhận. Dữ liệu kiểm thử: data/gia-lap.
import { useEffect, useState, type ReactNode } from 'react';
import { api, fetchFileBlob } from '../api';
import { ActionButton, errorText, Status, useLoad } from '../components/common';
import {
  Button,
  ButtonLink,
  Card,
  CheckInput,
  DataTable,
  DateInput,
  Dialog,
  EmptyState,
  FormActions,
  FormSection,
  Notice,
  PageHeader,
  Pagination,
  SelectInput,
  StatusBadge,
  Tabs,
  TextArea,
  TextInput,
  type Column,
  type Tone,
} from '../components/ui';
import { formatDate, label } from '../format';
import { href } from '../router';
import { StoreUpload } from '../correspondence/StoreUpload';
import {
  CONFIDENTIALITY_LABELS,
  CORRESPONDENCE_TABS,
  counterpartText,
  EMPTY_INCOMING,
  entryQuery,
  fieldTone,
  fillFromDraft,
  INCOMING_STATUSES,
  incomingBody,
  isOverdue,
  OPEN_INCOMING,
  OUTGOING_STATUSES,
  referenceText,
  reviewOf,
  ROUTING_ROLE_LABELS,
  STATUS_LABELS,
  TAB_DIRECTION,
  TAB_LABELS,
  vnToday,
  type ApprovalView,
  type BookView,
  type CorrespondenceTab,
  type Direction,
  type EntryDetail,
  type EntryPage,
  type EntryView,
  type FilledFrom,
  type IncomingForm,
  type ListFilters,
  type MyItem,
  type Recipient,
  type RoutingView,
  type TextStatus,
  type VanThuConfig,
} from '../correspondence/model';
import { PersonSearch } from '../work/PersonSearch';
import { TASK_STATUS_LABELS, type WorkPerson } from '../work/model';

const STATUS_TONE: Record<string, Tone> = {
  MOI_VAO_SO: 'tin', CHO_Y_KIEN: 'cho', DANG_XU_LY: 'cho', DA_XU_LY: 'dat', LUU_THAM_KHAO: 'nhap',
  NHAP: 'nhap', CHO_DUYET: 'cho', DA_DUYET: 'tin', DA_PHAT_HANH: 'dat', HUY: 'loi',
};

function EntryStatus({ code }: { code: string }) {
  return <StatusBadge tone={STATUS_TONE[code] ?? 'nhap'}>{STATUS_LABELS[code] ?? code}</StatusBadge>;
}

function urgencyName(config: VanThuConfig | null, code: string | null | undefined): string {
  if (!code) return '—';
  return config?.doKhan.find((item) => item.ma === code)?.ten ?? code;
}

function useConfig() {
  return useLoad(() => api.get<{ giaTri: VanThuConfig }>('/cau-hinh/van-thu').then((res) => res.giaTri).catch(() => null), []);
}

function useBooks() {
  return useLoad(() => api.get<BookView[]>('/van-thu/so'), []);
}

// ---------------------------------------------------------------- danh sách

export function CorrespondencePage({ tab }: { tab: CorrespondenceTab }) {
  const books = useBooks();
  const canRegister = (books.data ?? []).some((book) => book.chieu === 'DEN' && book.giuSo && book.dangDung);
  const canDraft = (books.data ?? []).some((book) => book.chieu !== 'DEN' && book.soanDuoc && book.dangDung);
  return (
    <section>
      <PageHeader
        title="Văn thư"
        actions={
          <>
            {canRegister && <ButtonLink href={href('van-thu/vao-so')}>Vào sổ văn bản đến</ButtonLink>}
            {canDraft && <ButtonLink variant="phu" href={href('van-thu/soan')}>Soạn văn bản đi</ButtonLink>}
          </>
        }
      />
      <Tabs label="Sổ văn thư" active={tab} items={CORRESPONDENCE_TABS.map((id) => ({ id, label: TAB_LABELS[id], href: href(`van-thu/${id}`) }))} />
      {tab === 'viec-cua-toi' ? <MyItems /> : <BookList key={tab} direction={TAB_DIRECTION[tab]} books={books.data ?? []} />}
    </section>
  );
}

const EMPTY_FILTERS: ListFilters = { soId: '', nam: '', trangThai: '', duAnId: '', quaHan: false, q: '' };

export function BookList({ direction, books }: { direction: Direction; books: BookView[] }) {
  const [filters, setFilters] = useState<ListFilters>(EMPTY_FILTERS);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const query = entryQuery(direction, filters, page);
  const rows = useLoad(() => api.get<EntryPage>(`/van-thu/muc?${query}`), [query]);
  const config = useConfig();
  const projects = useLoad(() => api.get<{ id: string; code?: string; ma?: string; name?: string; ten?: string }[]>('/du-an').catch(() => []), []);
  const today = vnToday();
  const ownBooks = books.filter((book) => book.chieu === direction);
  const years = [...new Set(ownBooks.map((book) => book.nam))].sort((a, b) => b - a);
  const statuses = direction === 'DEN' ? INCOMING_STATUSES : OUTGOING_STATUSES;
  const set = (patch: Partial<ListFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(1);
  };
  const columns: Column<EntryView>[] = [
    { key: 'so', header: 'Số', render: (row) => <a href={href(`van-thu/muc/${row.id}`)}>{row.so ?? '—'}</a> },
    { key: 'ngay', header: direction === 'DEN' ? 'Ngày đến' : 'Ngày phát hành', render: (row) => formatDate(direction === 'DEN' ? row.ngayDen : row.ngayPhatHanh) },
    { key: 'kyHieu', header: direction === 'DEN' ? 'Số, ký hiệu gốc' : 'Ký hiệu', render: (row) => (direction === 'DEN' ? (row.soKyHieuGoc ?? '—') : referenceText(row)) },
    { key: 'noi', header: direction === 'DEN' ? 'Nơi gửi' : 'Nơi nhận', render: (row) => counterpartText(row) },
    { key: 'trichYeu', header: 'Trích yếu', wide: true, render: (row) => <a href={href(`van-thu/muc/${row.id}`)}>{row.trichYeu}</a> },
    { key: 'doKhan', header: 'Độ khẩn', render: (row) => (row.doKhan && row.doKhan !== config.data?.doKhanMacDinh ? <StatusBadge tone="loi">{urgencyName(config.data, row.doKhan)}</StatusBadge> : urgencyName(config.data, row.doKhan)) },
    ...(direction === 'DEN'
      ? [
        { key: 'han', header: 'Hạn xử lý', render: (row: EntryView) => <span className={isOverdue(row, today) ? 'vt-qua-han' : undefined}>{formatDate(row.hanXuLy)}{isOverdue(row, today) ? ' (quá hạn)' : ''}</span> },
        { key: 'nguoi', header: 'Người xử lý chính', render: (row: EntryView) => row.nguoiXuLyChinh ?? '—' },
      ]
      : []),
    { key: 'trangThai', header: 'Trạng thái', render: (row) => <EntryStatus code={row.trangThai} /> },
  ];
  return (
    <>
      <Card>
        <div className="ui-luoi-o">
          <SelectInput label="Sổ" value={filters.soId} onChange={(e) => set({ soId: e.target.value })}>
            <option value="">Mọi sổ</option>
            {ownBooks.map((book) => (
              <option key={book.id} value={book.id}>{book.ten} ({book.nam})</option>
            ))}
          </SelectInput>
          <SelectInput label="Năm" value={filters.nam} onChange={(e) => set({ nam: e.target.value })}>
            <option value="">Mọi năm</option>
            {years.map((year) => (
              <option key={year} value={year}>{year}</option>
            ))}
          </SelectInput>
          <SelectInput label="Trạng thái" value={filters.trangThai} onChange={(e) => set({ trangThai: e.target.value })}>
            <option value="">Mọi trạng thái</option>
            {statuses.map((code) => (
              <option key={code} value={code}>{STATUS_LABELS[code]}</option>
            ))}
          </SelectInput>
          <SelectInput label="Dự án" value={filters.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
            <option value="">Mọi dự án</option>
            {(projects.data ?? []).map((project) => (
              <option key={project.id} value={project.id}>{project.code ?? project.ma} — {project.name ?? project.ten}</option>
            ))}
          </SelectInput>
          <TextInput label="Tìm trích yếu, ký hiệu, nơi gửi" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && set({ q: search })} />
        </div>
        <div className="ui-thanh">
          {direction === 'DEN' && <CheckInput checked={filters.quaHan} onChange={(e) => set({ quaHan: e.target.checked })}>Chỉ văn bản quá hạn</CheckInput>}
          <Button variant="phu" small onClick={() => set({ q: search })}>Tìm</Button>
        </div>
      </Card>
      <Status state={rows}>
        {(data) => (
          <>
            <DataTable
              columns={columns}
              rows={data.muc}
              rowKey={(row) => row.id}
              caption={`${TAB_LABELS[direction === 'DEN' ? 'den' : direction === 'DI' ? 'di' : 'noi-bo']}: ${data.tong} mục`}
              rowTone={(row) => (isOverdue(row, today) ? 'loi' : undefined)}
              empty={{ title: 'Chưa có mục sổ nào khớp bộ lọc.' }}
            />
            <Pagination page={data.trang} pageSize={data.coTrang} total={data.tong} onChange={setPage} />
          </>
        )}
      </Status>
    </>
  );
}

export function MyItems() {
  const items = useLoad(() => api.get<MyItem[]>('/van-thu/viec-cua-toi'), []);
  const today = vnToday();
  return (
    <Status state={items}>
      {(list) =>
        list.length === 0 ? (
          <EmptyState title="Không có văn bản nào đang chờ bạn." hint="Văn bản được chuyển cho bạn cho ý kiến hoặc xử lý sẽ hiện ở đây." />
        ) : (
          <ul className="ui-ds-the">
            {list.map((item) => (
              <li key={item.muc.id} className="ui-the">
                <div className="ui-the-gon-dau">
                  <a href={href(`van-thu/muc/${item.muc.id}`)}><strong>{referenceText(item.muc)}</strong> — {item.muc.trichYeu}</a>
                  <EntryStatus code={item.muc.trangThai} />
                </div>
                <p className="ui-chu-phu">
                  {item.muc.noiGui ?? ''}
                  {item.han && (
                    <span className={item.han < today ? 'vt-qua-han' : undefined}> · Hạn {formatDate(item.han)}{item.han < today ? ' (quá hạn)' : ''}</span>
                  )}
                </p>
                {item.viecCuaToi.map((row) => (
                  <p key={row.chuyenXuLyId}>
                    <StatusBadge tone="cho">{ROUTING_ROLE_LABELS[row.vaiTro] ?? row.vaiTro}</StatusBadge> từ {row.nguoiChuyen ?? '—'}
                    {row.yKienChiDao ? `: “${row.yKienChiDao}”` : ''}
                    {row.viec && <> · việc <a href={href(`cong-viec/${row.viec.id}`)}>{row.viec.so}</a></>}
                  </p>
                ))}
              </li>
            ))}
          </ul>
        )
      }
    </Status>
  );
}

// ---------------------------------------------------------------- vào sổ văn bản đến

function ToneField({ tone, children }: { tone: string | null; children: ReactNode }) {
  return <div className={tone ? `vt-o-${tone}` : undefined}>{children}</div>;
}

export function CorrespondenceRegisterPage({ pollMs = 3000 }: { pollMs?: number }) {
  const books = useBooks();
  const config = useConfig();
  const own = (books.data ?? []).filter((book) => book.chieu === 'DEN' && book.giuSo && book.dangDung);
  const [bookId, setBookId] = useState('');
  const book = own.find((item) => item.id === bookId) ?? own[0] ?? null;
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [text, setText] = useState<TextStatus | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [form, setForm] = useState<IncomingForm>(EMPTY_INCOMING);
  const [from, setFrom] = useState<FilledFrom>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<EntryView | null>(null);

  // Chờ trích chữ: hỏi lại máy chủ đến khi có bản nháp, trích lỗi, không áp dụng hoặc chưa cấu hình nhận dạng chữ.
  useEffect(() => {
    if (!documentId) return undefined;
    let stop = false;
    let tries = 0;
    const poll = async () => {
      tries += 1;
      try {
        const status = await api.get<TextStatus>(`/kho-ho-so/tai-lieu/${documentId}/chu`);
        if (stop) return;
        setText(status);
        if (status.banNhap) {
          const filled = fillFromDraft(form, status.banNhap.deXuat);
          setForm(filled.form);
          setFrom((current) => ({ ...current, ...filled.from }));
        }
        const done = Boolean(status.banNhap) || ['XONG', 'LOI', 'KHONG_AP_DUNG'].includes(status.trangThaiChu) || !status.nhanDangChu.sanSang;
        if (done || tries >= 20) {
          setWaiting(false);
          return;
        }
      } catch {
        if (stop) return;
        if (tries >= 20) {
          setWaiting(false);
          return;
        }
      }
      timer = window.setTimeout(() => void poll(), pollMs);
    };
    let timer = window.setTimeout(() => void poll(), 0);
    setWaiting(true);
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
    // Chỉ chạy lại khi có tài liệu mới; form điền sẵn lấy giá trị lúc nhận bản nháp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId, pollMs]);

  const set = (key: keyof IncomingForm, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const tone = (key: keyof IncomingForm) => fieldTone(key, form, from);

  const submit = async () => {
    if (!book) return;
    setBusy(true);
    setError(null);
    try {
      if (!form.trichYeu.trim() || !form.noiGui.trim()) throw new Error('Phải ghi trích yếu và nơi gửi.');
      const entry = await api.post<EntryView>(`/van-thu/so/${book.id}/vao-so`, incomingBody(form, documentId));
      const draft = text?.banNhap;
      if (draft && documentId) {
        const truong = reviewOf(draft.deXuat, form);
        if (Object.keys(truong).length) await api.put(`/kho-ho-so/tai-lieu/${documentId}/chu/ban-nhap/${draft.id}/kiem`, { truong }).catch(() => undefined);
      }
      setCreated(entry);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <section>
        <PageHeader title="Vào sổ văn bản đến" />
        <Notice tone="dat" title="Đã vào sổ">
          Số đến <strong>{referenceText(created)}</strong>, hạn xử lý {formatDate(created.hanXuLy)}.{' '}
          <a href={href(`van-thu/muc/${created.id}`)}>Mở mục sổ</a> để chuyển lãnh đạo cho ý kiến.
        </Notice>
        <Button variant="phu" onClick={() => { setCreated(null); setDocumentId(null); setText(null); setForm(EMPTY_INCOMING); setFrom({}); }}>Vào sổ văn bản khác</Button>
      </section>
    );
  }

  return (
    <section>
      <PageHeader title="Vào sổ văn bản đến" />
      <Status state={books}>
        {() =>
          !book ? (
            <Notice tone="cho">Bạn chưa giữ sổ văn bản đến nào đang dùng (cần quyền VAN_THU_SO).</Notice>
          ) : (
            <>
              <FormSection title="1. Sổ và bản quét">
                <SelectInput label="Sổ văn bản đến" value={book.id} onChange={(e) => setBookId(e.target.value)} required>
                  {own.map((item) => (
                    <option key={item.id} value={item.id}>{item.ten} ({item.nam})</option>
                  ))}
                </SelectInput>
                {documentId ? (
                  <p className="ui-chu-phu">Đã tải bản quét vào kho hồ sơ.</p>
                ) : (
                  <StoreUpload book={book} direction="DEN" defaultName="Văn bản đến" submitLabel="Tải lên và đọc bản quét" onUploaded={(id) => setDocumentId(id)} />
                )}
                {waiting && <Notice tone="tin">Đang đọc chữ từ bản quét… Bạn có thể nhập tay ngay, không cần chờ.</Notice>}
                {text && !text.nhanDangChu.sanSang && !text.banNhap && <Notice tone="cho">Máy chủ chưa cấu hình nhận dạng chữ — nhập tay các ô bên dưới.</Notice>}
                {text?.banNhap && <Notice tone="cho">Các ô tô vàng lấy từ bản quét, ô đỏ cần đọc kỹ: đối chiếu với văn bản trước khi vào sổ.</Notice>}
              </FormSection>
              <FormSection title="2. Thông tin văn bản">
                <ToneField tone={tone('soKyHieuGoc')}><TextInput label="Số, ký hiệu gốc" value={form.soKyHieuGoc} onChange={(e) => set('soKyHieuGoc', e.target.value)} /></ToneField>
                <ToneField tone={tone('ngayVanBan')}><DateInput label="Ngày văn bản" value={form.ngayVanBan} onChange={(e) => set('ngayVanBan', e.target.value)} /></ToneField>
                <ToneField tone={tone('noiGui')}><TextInput label="Nơi gửi" required value={form.noiGui} onChange={(e) => set('noiGui', e.target.value)} /></ToneField>
                <ToneField tone={tone('nguoiKy')}><TextInput label="Người ký" value={form.nguoiKy} onChange={(e) => set('nguoiKy', e.target.value)} /></ToneField>
                <ToneField tone={tone('trichYeu')}><TextArea label="Trích yếu" required value={form.trichYeu} onChange={(e) => set('trichYeu', e.target.value)} /></ToneField>
                <TextInput label="Số trang" inputMode="numeric" value={form.soTrang} onChange={(e) => set('soTrang', e.target.value.replace(/\D/g, ''))} />
              </FormSection>
              <FormSection title="3. Vào sổ">
                <DateInput label="Ngày đến" value={form.ngayDen} onChange={(e) => set('ngayDen', e.target.value)} hint="Trống = hôm nay" />
                <SelectInput label="Độ khẩn" value={form.doKhan} onChange={(e) => set('doKhan', e.target.value)}>
                  <option value="">Mặc định</option>
                  {(config.data?.doKhan ?? []).map((item) => (
                    <option key={item.ma} value={item.ma}>{item.ten}{item.hanNgayLamViec != null ? ` (hạn ${item.hanNgayLamViec} ngày làm việc)` : ''}</option>
                  ))}
                </SelectInput>
                <DateInput label="Hạn xử lý" value={form.hanXuLy} onChange={(e) => set('hanXuLy', e.target.value)} hint="Trống = theo độ khẩn" />
                <SelectInput label="Cách nhận" value={form.cachNhan} onChange={(e) => set('cachNhan', e.target.value)}>
                  <option value="">—</option>
                  {(config.data?.cachNhanGui ?? []).map((item) => (
                    <option key={item.ma} value={item.ma}>{item.ten}</option>
                  ))}
                </SelectInput>
                {!documentId && (
                  <SelectInput label="Độ mật" value={form.doMat} onChange={(e) => set('doMat', e.target.value)} hint="Có bản quét thì lấy độ mật của tài liệu">
                    <option value="">Bình thường</option>
                    <option value="HAN_CHE">Hạn chế</option>
                    <option value="MAT">Mật</option>
                  </SelectInput>
                )}
              </FormSection>
              {error && <Notice tone="loi">{error}</Notice>}
              <FormActions>
                <Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang vào sổ…' : 'Vào sổ'}</Button>
                <ButtonLink variant="phu" href={href('van-thu/den')}>Quay lại sổ</ButtonLink>
              </FormActions>
            </>
          )
        }
      </Status>
    </section>
  );
}

// ---------------------------------------------------------------- soạn văn bản đi, nội bộ

function RecipientsEditor({ value, onChange }: { value: Recipient[]; onChange: (next: Recipient[]) => void }) {
  const [text, setText] = useState('');
  const [unit, setUnit] = useState('');
  const units = useLoad(() => api.get<{ id: string; name: string }[]>('/don-vi').catch(() => [] as { id: string; name: string }[]), []);
  return (
    <div className="ui-dong-lap">
      <ul className="ui-ds-the">
        {value.map((item, index) => (
          <li key={`${item.loai}-${item.id ?? item.ten}-${index}`} className="ui-the ui-the-gon">
            <span>{item.ten}{item.loai === 'DON_VI' ? ' (đơn vị trong công ty)' : ''}</span>
            <Button variant="chu" small onClick={() => onChange(value.filter((_, i) => i !== index))}>Bỏ</Button>
          </li>
        ))}
      </ul>
      <div className="ui-thanh">
        <TextInput label="Nơi nhận (ghi tên)" value={text} onChange={(e) => setText(e.target.value)} />
        <Button variant="phu" small disabled={!text.trim()} onClick={() => { onChange([...value, { loai: 'KHAC', id: null, ten: text.trim() }]); setText(''); }}>Thêm nơi nhận</Button>
        <SelectInput label="Đơn vị trong công ty" value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="">—</option>
          {(units.data ?? []).map((row) => (
            <option key={row.id} value={row.id}>{row.name}</option>
          ))}
        </SelectInput>
        <Button
          variant="phu"
          small
          disabled={!unit}
          onClick={() => {
            const row = (units.data ?? []).find((item) => item.id === unit);
            if (row) onChange([...value, { loai: 'DON_VI', id: row.id, ten: row.name }]);
            setUnit('');
          }}
        >
          Thêm đơn vị
        </Button>
      </div>
    </div>
  );
}

export function CorrespondenceDraftPage({ replyTo }: { replyTo: string | null }) {
  const books = useBooks();
  const config = useConfig();
  const parent = useLoad(() => (replyTo ? api.get<EntryDetail>(`/van-thu/muc/${replyTo}`) : Promise.resolve(null)), [replyTo]);
  const own = (books.data ?? []).filter((book) => book.chieu !== 'DEN' && book.soanDuoc && book.dangDung);
  const [bookId, setBookId] = useState('');
  const book = own.find((item) => item.id === bookId) ?? own[0] ?? null;
  const [summary, setSummary] = useState('');
  const [signer, setSigner] = useState('');
  const [urgency, setUrgency] = useState('');
  const [date, setDate] = useState('');
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const submit = async () => {
    if (!book) return;
    setBusy(true);
    setError(null);
    try {
      if (!summary.trim()) throw new Error('Phải ghi trích yếu.');
      const body: Record<string, unknown> = { trichYeu: summary.trim(), noiNhan: recipients };
      if (signer.trim()) body.nguoiKy = signer.trim();
      if (urgency) body.doKhan = urgency;
      if (date) body.ngayVanBan = date;
      if (documentId) body.taiLieuId = documentId;
      if (replyTo) body.traLoiChoId = replyTo;
      const created = await api.post<EntryView>(`/van-thu/so/${book.id}/du-thao`, body);
      setCreatedId(created.id);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  if (createdId) {
    return (
      <section>
        <PageHeader title="Soạn văn bản đi" />
        <Notice tone="dat" title="Đã lưu nháp">
          Văn bản chưa có số — số chỉ cấp khi phát hành. <a href={href(`van-thu/muc/${createdId}`)}>Mở văn bản</a> để trình duyệt.
        </Notice>
      </section>
    );
  }

  return (
    <section>
      <PageHeader title={replyTo ? 'Soạn văn bản trả lời' : 'Soạn văn bản đi'} />
      {parent.data && (
        <Notice tone="tin">Trả lời văn bản đến {referenceText(parent.data)}: {parent.data.trichYeu}</Notice>
      )}
      <Status state={books}>
        {() =>
          !book ? (
            <Notice tone="cho">Bạn chưa soạn được ở sổ văn bản đi, nội bộ nào (cần quyền VAN_THU_SOAN).</Notice>
          ) : (
            <>
              <FormSection title="Thông tin">
                <SelectInput label="Sổ" value={book.id} onChange={(e) => setBookId(e.target.value)} required>
                  {own.map((item) => (
                    <option key={item.id} value={item.id}>{item.ten} ({item.nam})</option>
                  ))}
                </SelectInput>
                <TextArea label="Trích yếu" required value={summary} onChange={(e) => setSummary(e.target.value)} />
                <TextInput label="Người ký" value={signer} onChange={(e) => setSigner(e.target.value)} />
                <DateInput label="Ngày văn bản" value={date} onChange={(e) => setDate(e.target.value)} />
                <SelectInput label="Độ khẩn" value={urgency} onChange={(e) => setUrgency(e.target.value)}>
                  <option value="">Mặc định</option>
                  {(config.data?.doKhan ?? []).map((item) => (
                    <option key={item.ma} value={item.ma}>{item.ten}</option>
                  ))}
                </SelectInput>
              </FormSection>
              <FormSection title="Nơi nhận">
                <RecipientsEditor value={recipients} onChange={setRecipients} />
              </FormSection>
              <FormSection title="Dự thảo">
                {documentId ? (
                  <p className="ui-chu-phu">Đã tải dự thảo vào kho hồ sơ.</p>
                ) : (
                  <StoreUpload book={book} direction={book.chieu} defaultName={summary.trim().slice(0, 200) || 'Dự thảo văn bản đi'} submitLabel="Tải dự thảo" onUploaded={(id) => setDocumentId(id)} />
                )}
                <p className="ui-chu-phu">Phải có dự thảo mới trình duyệt được.</p>
              </FormSection>
              {error && <Notice tone="loi">{error}</Notice>}
              <FormActions>
                <Button disabled={busy} onClick={() => void submit()}>{busy ? 'Đang lưu…' : 'Lưu nháp'}</Button>
              </FormActions>
            </>
          )
        }
      </Status>
    </section>
  );
}

// ---------------------------------------------------------------- chi tiết mục sổ

function DocumentViewer({ documentId, canDownload }: { documentId: string; canDownload: boolean }) {
  const doc = useLoad(() => api.get<{ ten: string; phienBan: { id: string; tep: { tenTep: string; loaiTep: string } | null }[] }>(`/kho-ho-so/tai-lieu/${documentId}`), [documentId]);
  const [url, setUrl] = useState<{ src: string; image: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url.src);
  }, [url]);
  const latest = doc.data?.phienBan.at(-1);
  return (
    <Status state={doc}>
      {(data) => (
        <div className="ui-dong-lap">
          <p>
            <a href={href(`kho-ho-so/tai-lieu/${documentId}`)}>{data.ten}</a>
            {latest?.tep && <span className="ui-chu-phu"> · {latest.tep.tenTep}</span>}
          </p>
          {canDownload && latest?.tep && !url && (
            <Button
              variant="phu"
              small
              onClick={async () => {
                try {
                  const { blob } = await fetchFileBlob(`/kho-ho-so/tai-lieu/${documentId}/phien-ban/${latest.id}/tep?xem=1`);
                  setUrl({ src: URL.createObjectURL(blob), image: latest.tep!.loaiTep.startsWith('image/') });
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              Xem văn bản
            </Button>
          )}
          {!canDownload && <p className="ui-chu-phu">Bạn chỉ xem được thông tin, không mở được tệp văn bản.</p>}
          {error && <Notice tone="loi">{error}</Notice>}
          {url && (url.image ? <img className="vt-xem-anh" src={url.src} alt="Văn bản" /> : <iframe className="vt-xem-tep" src={url.src} title="Văn bản" />)}
        </div>
      )}
    </Status>
  );
}

function RouteDialog({ entry, mode, onClose, onDone }: { entry: EntryDetail; mode: 'y-kien' | 'giao'; onClose: () => void; onDone: () => void }) {
  type Pick = { nguoiId?: string; donViId?: string; ten: string; vaiTro: string };
  const [picks, setPicks] = useState<Pick[]>([]);
  const [note, setNote] = useState('');
  const [due, setDue] = useState(entry.hanXuLy ?? '');
  const [unit, setUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const units = useLoad(() => (mode === 'giao' ? api.get<{ id: string; name: string }[]>('/don-vi').catch(() => []) : Promise.resolve([])), [mode]);
  const add = (person: WorkPerson, vaiTro: string) =>
    setPicks((list) => [...list.filter((item) => item.nguoiId !== person.id && !(vaiTro === 'XU_LY_CHINH' && item.vaiTro === 'XU_LY_CHINH')), { nguoiId: person.id, ten: person.hoTen, vaiTro }]);
  const actions = mode === 'y-kien'
    ? [{ label: 'Chuyển cho ý kiến', onPick: (p: WorkPerson) => add(p, 'CHO_Y_KIEN') }]
    : [
      { label: 'Xử lý chính', onPick: (p: WorkPerson) => add(p, 'XU_LY_CHINH') },
      { label: 'Phối hợp', onPick: (p: WorkPerson) => add(p, 'PHOI_HOP') },
      { label: 'Để biết', onPick: (p: WorkPerson) => add(p, 'DE_BIET') },
    ];
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { nguoiNhan: picks.map(({ nguoiId, donViId, vaiTro }) => ({ ...(nguoiId ? { nguoiId } : { donViId }), vaiTro })) };
      if (note.trim()) body.yKienChiDao = note.trim();
      if (mode === 'giao' && due && due !== entry.hanXuLy) body.han = due;
      await api.post(`/van-thu/muc/${entry.id}/chuyen-xu-ly`, body);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={mode === 'y-kien' ? 'Chuyển lãnh đạo cho ý kiến' : 'Ý kiến chỉ đạo, giao xử lý'}
      onClose={onClose}
      footer={
        <>
          <Button disabled={busy || picks.length === 0} onClick={() => void send()}>{busy ? 'Đang chuyển…' : 'Chuyển'}</Button>
          <Button variant="phu" onClick={onClose}>Đóng</Button>
        </>
      }
    >
      <ul className="ui-ds-the" aria-label="Người nhận đã chọn">
        {picks.map((item, index) => (
          <li key={`${item.nguoiId ?? item.donViId}-${index}`} className="ui-the ui-the-gon">
            <span><StatusBadge tone="tin">{ROUTING_ROLE_LABELS[item.vaiTro]}</StatusBadge> {item.ten}</span>
            <Button variant="chu" small onClick={() => setPicks((list) => list.filter((_, i) => i !== index))}>Bỏ</Button>
          </li>
        ))}
      </ul>
      {mode === 'giao' && (
        <div className="ui-thanh">
          <SelectInput label="Giao xử lý chính cho đơn vị" value={unit} onChange={(e) => setUnit(e.target.value)}>
            <option value="">—</option>
            {(units.data ?? []).map((row) => (
              <option key={row.id} value={row.id}>{row.name}</option>
            ))}
          </SelectInput>
          <Button
            variant="phu"
            small
            disabled={!unit}
            onClick={() => {
              const row = (units.data ?? []).find((item) => item.id === unit);
              if (row) setPicks((list) => [...list.filter((item) => item.vaiTro !== 'XU_LY_CHINH'), { donViId: row.id, ten: row.name, vaiTro: 'XU_LY_CHINH' }]);
              setUnit('');
            }}
          >
            Chọn đơn vị
          </Button>
        </div>
      )}
      <PersonSearch duAnId={entry.duAnId} exclude={picks.flatMap((item) => (item.nguoiId ? [item.nguoiId] : []))} actions={actions} />
      <TextArea label={mode === 'y-kien' ? 'Ghi chú cho lãnh đạo' : 'Ý kiến chỉ đạo'} value={note} onChange={(e) => setNote(e.target.value)} />
      {mode === 'giao' && <DateInput label="Hạn xử lý" value={due} onChange={(e) => setDue(e.target.value)} />}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function IssueDialog({ entry, book, onClose, onDone }: { entry: EntryDetail; book: BookView | null; onClose: () => void; onDone: () => void }) {
  const config = useConfig();
  const [date, setDate] = useState('');
  const [channel, setChannel] = useState(entry.cachNhanGui ?? '');
  const [recipients, setRecipients] = useState<Recipient[]>(entry.noiNhan ?? []);
  const [signedId, setSignedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { noiNhan: recipients };
      if (date) body.ngayPhatHanh = date;
      if (channel) body.cachGui = channel;
      if (signedId) body.taiLieuId = signedId;
      await api.post(`/van-thu/muc/${entry.id}/phat-hanh`, body);
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Phát hành văn bản"
      onClose={onClose}
      footer={
        <>
          <Button disabled={busy} onClick={() => void send()}>{busy ? 'Đang phát hành…' : 'Cấp số và phát hành'}</Button>
          <Button variant="phu" onClick={onClose}>Đóng</Button>
        </>
      }
    >
      <p>Số được cấp ngay khi phát hành (sổ {entry.tenSo}, số hiện tại {book?.soHienTai ?? '—'}). Văn bản phát hành xong thì tài liệu ban hành và khóa.</p>
      <DateInput label="Ngày phát hành" value={date} onChange={(e) => setDate(e.target.value)} hint="Trống = hôm nay" />
      <SelectInput label="Cách gửi" value={channel} onChange={(e) => setChannel(e.target.value)}>
        <option value="">—</option>
        {(config.data?.cachNhanGui ?? []).map((item) => (
          <option key={item.ma} value={item.ma}>{item.ten}</option>
        ))}
      </SelectInput>
      <FormSection title="Nơi nhận">
        <RecipientsEditor value={recipients} onChange={setRecipients} />
      </FormSection>
      <FormSection title="Bản đã ký (quét hoặc tệp ký số)">
        {signedId ? <p className="ui-chu-phu">Đã tải bản đã ký.</p> : book && <StoreUpload book={book} direction={entry.chieu} defaultName={`Bản đã ký — ${entry.trichYeu.slice(0, 150)}`} submitLabel="Tải bản đã ký" onUploaded={(id) => setSignedId(id)} />}
      </FormSection>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function ReasonDialog({ title, action, onClose, onDone }: { title: string; action: (reason: string) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button
            variant="nguy-hiem"
            disabled={!reason.trim()}
            onClick={async () => {
              try {
                await action(reason.trim());
                onDone();
              } catch (e) {
                setError(errorText(e));
              }
            }}
          >
            Xác nhận
          </Button>
          <Button variant="phu" onClick={onClose}>Đóng</Button>
        </>
      }
    >
      <TextArea label="Lý do" required value={reason} onChange={(e) => setReason(e.target.value)} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

type DialogKind = 'y-kien' | 'giao' | 'phat-hanh' | 'huy' | 'rut-trinh' | 'tra-lai' | null;

export function CorrespondenceEntryPage({ id }: { id: string }) {
  const entry = useLoad(() => api.get<EntryDetail>(`/van-thu/muc/${id}`), [id]);
  const routings = useLoad(() => api.get<RoutingView[]>(`/van-thu/muc/${id}/chuyen-xu-ly`).catch(() => [] as RoutingView[]), [id]);
  const approval = useLoad(() => api.get<{ phienDuyet: ApprovalView | null }>(`/van-thu/muc/${id}/duyet`).catch(() => ({ phienDuyet: null })), [id]);
  const books = useBooks();
  const config = useConfig();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const reload = () => {
    setDialog(null);
    entry.reload();
    routings.reload();
    approval.reload();
    books.reload();
  };
  const today = vnToday();
  return (
    <section>
      <Status state={entry}>
        {(data) => {
          const book = (books.data ?? []).find((item) => item.id === data.soId) ?? null;
          const clerk = Boolean(data.giuSo);
          const open = OPEN_INCOMING.includes(data.trangThai);
          const full = data.mucXem === 'DAY_DU';
          const incoming = data.chieu === 'DEN';
          return (
            <>
              <PageHeader
                title={`${incoming ? 'Văn bản đến' : data.chieu === 'DI' ? 'Văn bản đi' : 'Văn bản nội bộ'} ${referenceText(data)}`}
                status={<EntryStatus code={data.trangThai} />}
                actions={<ButtonLink variant="phu" href={href(`van-thu/${incoming ? 'den' : data.chieu === 'DI' ? 'di' : 'noi-bo'}`)}>Về sổ</ButtonLink>}
              />
              {data.hanChe && <Notice tone="cho">Văn bản mật: bạn chỉ thấy số và ngày để giữ liên tục sổ.</Notice>}
              {full && (
                <div className="ui-thanh" role="group" aria-label="Thao tác">
                  {incoming && open && clerk && <Button variant="phu" onClick={() => setDialog('y-kien')}>Chuyển cho ý kiến</Button>}
                  {incoming && open && <Button onClick={() => setDialog('giao')}>Giao xử lý</Button>}
                  {incoming && (data.trangThai === 'MOI_VAO_SO' || data.trangThai === 'CHO_Y_KIEN') && (
                    <ActionButton variant="phu" action={() => api.post(`/van-thu/muc/${data.id}/luu-tham-khao`, {})} onDone={reload} confirm="Lưu văn bản này để tham khảo (không giao xử lý)?">Lưu tham khảo</ActionButton>
                  )}
                  {incoming && data.trangThai !== 'HUY' && <ButtonLink variant="phu" href={href(`van-thu/soan/tra-loi/${data.id}`)}>Soạn văn bản trả lời</ButtonLink>}
                  {!incoming && data.trangThai === 'NHAP' && <ActionButton action={() => api.post(`/van-thu/muc/${data.id}/trinh`, {})} onDone={reload}>Trình duyệt</ActionButton>}
                  {!incoming && data.trangThai === 'CHO_DUYET' && (
                    <>
                      <ActionButton action={() => api.post(`/van-thu/muc/${data.id}/duyet`, {})} onDone={reload}>Duyệt</ActionButton>
                      <Button variant="phu" onClick={() => setDialog('tra-lai')}>Trả lại</Button>
                      <Button variant="phu" onClick={() => setDialog('rut-trinh')}>Rút trình</Button>
                    </>
                  )}
                  {!incoming && data.trangThai === 'DA_DUYET' && clerk && <Button onClick={() => setDialog('phat-hanh')}>Phát hành</Button>}
                  {data.trangThai !== 'HUY' && data.trangThai !== 'CHO_DUYET' && data.trangThai !== 'DA_PHAT_HANH' && (clerk || data.trangThai === 'NHAP') && (
                    <Button variant="nguy-hiem" onClick={() => setDialog('huy')}>Hủy mục</Button>
                  )}
                </div>
              )}
              <Card title="Thông tin">
                <dl className="ui-thong-tin">
                  <dt>Sổ</dt><dd>{data.tenSo} ({data.namSo})</dd>
                  <dt>Số</dt><dd>{referenceText(data)}</dd>
                  {incoming && <><dt>Ngày đến</dt><dd>{formatDate(data.ngayDen)}</dd></>}
                  {!incoming && <><dt>Ngày phát hành</dt><dd>{formatDate(data.ngayPhatHanh)}</dd></>}
                  <dt>Độ mật</dt><dd>{CONFIDENTIALITY_LABELS[data.doMat] ?? data.doMat}</dd>
                  {full && (
                    <>
                      {incoming && <><dt>Số, ký hiệu gốc</dt><dd>{data.soKyHieuGoc ?? '—'}</dd></>}
                      <dt>Ngày văn bản</dt><dd>{formatDate(data.ngayVanBan)}</dd>
                      <dt>{incoming ? 'Nơi gửi' : 'Nơi nhận'}</dt><dd>{counterpartText(data)}</dd>
                      <dt>Trích yếu</dt><dd>{data.trichYeu}</dd>
                      <dt>Người ký</dt><dd>{data.nguoiKy ?? '—'}</dd>
                      <dt>Độ khẩn</dt><dd>{urgencyName(config.data, data.doKhan)}</dd>
                      {incoming && (
                        <>
                          <dt>Hạn xử lý</dt>
                          <dd className={isOverdue(data, today) ? 'vt-qua-han' : undefined}>{formatDate(data.hanXuLy)}{isOverdue(data, today) ? ' (quá hạn)' : ''}</dd>
                        </>
                      )}
                      {data.ghiChuKetQua && <><dt>Kết quả</dt><dd>{data.ghiChuKetQua}</dd></>}
                      {data.lyDoHuy && <><dt>Lý do hủy</dt><dd>{data.lyDoHuy}</dd></>}
                    </>
                  )}
                </dl>
              </Card>
              {full && (
                <Card title="Văn bản">
                  {data.taiLieuId ? <DocumentViewer documentId={data.taiLieuId} canDownload={Boolean(data.duocTaiTep)} /> : <p className="ui-chu-phu">Chưa gắn tệp văn bản.</p>}
                </Card>
              )}
              {full && incoming && (
                <Card title="Chuyển xử lý và ý kiến chỉ đạo">
                  {(routings.data ?? []).length === 0 ? (
                    <p className="ui-chu-phu">Chưa chuyển xử lý.</p>
                  ) : (
                    <ol className="vt-dong-thoi-gian">
                      {(routings.data ?? []).map((row) => (
                        <li key={row.id} className="ui-the ui-the-gon">
                          <div>
                            <span className="ui-chu-phu">{new Date(row.luc).toLocaleString('vi-VN')}</span> · {row.nguoiChuyen ?? '—'} →{' '}
                            <StatusBadge tone="tin">{ROUTING_ROLE_LABELS[row.vaiTro] ?? row.vaiTro}</StatusBadge> <strong>{row.tenNhan ?? row.nguoiNhanThucTe}</strong>
                            {row.donViId && row.nguoiNhanThucTe ? ` (trưởng đơn vị ${row.nguoiNhanThucTe} nhận)` : ''}
                            {row.han ? ` · hạn ${formatDate(row.han)}` : ''}
                            {row.daXemLuc ? ' · đã xem' : ' · chưa xem'}
                          </div>
                          {row.yKienChiDao && <p>“{row.yKienChiDao}”</p>}
                          {row.viec && (
                            <p>
                              Việc <a href={href(`cong-viec/${row.viec.id}`)}>{row.viec.so}</a> <StatusBadge status={row.viec.trangThai}>{TASK_STATUS_LABELS[row.viec.trangThai ?? ''] ?? row.viec.trangThai}</StatusBadge>
                            </p>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </Card>
              )}
              {!incoming && approval.data?.phienDuyet && (
                <Card title="Trình duyệt">
                  <p>Lần trình {approval.data.phienDuyet.lan} · <StatusBadge status={approval.data.phienDuyet.trangThai}>{label(approval.data.phienDuyet.trangThai)}</StatusBadge> {approval.data.phienDuyet.capDangCho ? `· đang chờ cấp ${approval.data.phienDuyet.capDangCho}` : ''}</p>
                  <ul>
                    {approval.data.phienDuyet.buoc.map((step, index) => (
                      <li key={index}>Cấp {step.cap}: {label(step.quyetDinh)}{step.yKien ? ` — ${step.yKien}` : ''}</li>
                    ))}
                  </ul>
                </Card>
              )}
              {full && (data.traLoiCho || data.duocTraLoiBoi.length > 0) && (
                <Card title="Liên kết trả lời">
                  <ul>
                    {data.traLoiCho && <li>Trả lời cho: <a href={href(`van-thu/muc/${data.traLoiCho.id}`)}>{referenceText(data.traLoiCho)} — {data.traLoiCho.trichYeu}</a></li>}
                    {data.duocTraLoiBoi.map((row) => (
                      <li key={row.id}>Văn bản trả lời: <a href={href(`van-thu/muc/${row.id}`)}>{referenceText(row)} — {row.trichYeu}</a> <EntryStatus code={row.trangThai} /></li>
                    ))}
                  </ul>
                </Card>
              )}
              {(dialog === 'y-kien' || dialog === 'giao') && <RouteDialog entry={data} mode={dialog} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'phat-hanh' && <IssueDialog entry={data} book={book} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'huy' && <ReasonDialog title="Hủy mục sổ (giữ số)" action={(lyDo) => api.post(`/van-thu/muc/${data.id}/huy`, { lyDo })} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'rut-trinh' && <ReasonDialog title="Rút trình duyệt" action={(lyDo) => api.post(`/van-thu/muc/${data.id}/rut-trinh`, { lyDo })} onClose={() => setDialog(null)} onDone={reload} />}
              {dialog === 'tra-lai' && <ReasonDialog title="Trả lại văn bản" action={(lyDo) => api.post(`/van-thu/muc/${data.id}/tra-lai`, { lyDo })} onClose={() => setDialog(null)} onDone={reload} />}
            </>
          );
        }}
      </Status>
    </section>
  );
}
