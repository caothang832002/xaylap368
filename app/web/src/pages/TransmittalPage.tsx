// VC-3b (docs/74, API VC-3 ở app/server/src/doc-store/transmittal.controller.ts): màn hình phiếu chuyển giao tài liệu.
// - Phía nội bộ: Kho hồ sơ → Phiếu chuyển giao: danh sách lọc theo dự án, trạng thái; lập phiếu (chọn tài liệu, tài khoản ngoài nhận,
//   mục đích, cho tải, hạn, ghi chú); chi tiết danh mục có phiên bản, mã băm, số lần mở, trạng thái chia sẻ; hủy phiếu có lý do.
// - Chi tiết tài liệu kho: thẻ "Phiếu chuyển giao" liệt kê các phiếu đã giao tài liệu đó (lọc taiLieuId) và nút lập phiếu sẵn tài liệu.
// - Tài khoản ngoài: Phiếu chuyển giao đến — chỉ phiếu gửi cho chính mình; mở tệp qua chia sẻ có hạn M28-8; nút Xác nhận đã nhận.
// Quyền, số phiếu, phiên bản, mã băm, độ mật, vòng đời "để thi công" (PL-85 CHUA-DOI-CHIEU) do máy chủ quyết; nút chỉ để gọn màn hình.
// Không chép chữ, hình, giao diện của phần mềm thương mại nào.
import { STANDARDS_PATH } from '../docstore/standards-model';
import { useState } from 'react';
import { api, downloadFile, fetchFileBlob } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { vnDatePlus, type StoreScopes } from '../docstore/model';
import type { SearchResponse } from '../docstore/search-model';
import {
  addPicked, INCOMING_PATH, incomingFilePath, itemShareState, PURPOSE_OPTIONS, shortHash, TRANSMITTAL_PATH, TRANSMITTAL_STATUS_TEXT, TRANSMITTAL_STATUS_TONE,
  transmittalBody, transmittalFormProblem, noRecipientHint, transmittalListQuery, transmittalStoreKey,
  type PickedDocument, type TransmittalDetail, type TransmittalForm, type TransmittalHeader, type TransmittalItem, type TransmittalPurpose,
} from '../docstore/transmittal-model';
import { formatDate } from '../format';
import { vnDateTime } from '../photos/album-model';
import { href } from '../router';
import { PersonPicker } from './DocStoreDetail';
import { ReasonAction } from './FieldworkPage';

const statusBadge = (row: Pick<TransmittalHeader, 'trangThai'>) => (
  <StatusBadge tone={TRANSMITTAL_STATUS_TONE[row.trangThai] ?? 'nhap'}>{TRANSMITTAL_STATUS_TEXT[row.trangThai] ?? row.trangThai}</StatusBadge>
);

const hashCell = (item: TransmittalItem) => <span title={item.sha256 ?? undefined}>{shortHash(item.sha256)}</span>;

// ---------------------------------------------------------------- lập phiếu

const storeKey = (hit: { phamVi: string; duAn: { id: string } | null }) => transmittalStoreKey({ phamVi: hit.phamVi, duAnId: hit.duAn?.id ?? null });

/** Hộp lập phiếu. `initial`: tài liệu chọn sẵn (mở từ chi tiết tài liệu). */
export function CreateTransmittalDialog({ initial = [], maxDays, onClose, onDone }: { initial?: PickedDocument[]; maxDays: number | null; onClose: () => void; onDone: (created: TransmittalDetail) => void }) {
  const [picked, setPicked] = useState<PickedDocument[]>(initial);
  const [pickError, setPickError] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState('');
  const [form, setForm] = useState<TransmittalForm>(() => ({ nguoiNhanId: '', mucDich: 'DE_DUYET', choTai: false, hetHanNgay: vnDatePlus(Math.min(7, maxDays ?? 7)), ghiChu: '' }));
  const found = useLoad(
    () => (query ? api.get<SearchResponse>(`/kho-ho-so/tim?q=${encodeURIComponent(query)}&soDong=20`) : Promise.resolve(null)),
    [query],
  );
  const set = (change: Partial<TransmittalForm>) => setForm((old) => ({ ...old, ...change }));
  const add = (doc: PickedDocument) => {
    const next = addPicked(picked, doc);
    if (typeof next === 'string') setPickError(next);
    else {
      setPickError(null);
      setPicked(next);
    }
  };
  const remove = (id: string) => {
    const next = picked.filter((item) => item.id !== id);
    setPicked(next);
    if (!next.length) set({ nguoiNhanId: '' });
  };
  const first = picked[0];
  const pickedColumns: Column<PickedDocument>[] = [
    { key: 'stt', header: 'STT', numeric: true, render: (_row, index) => index + 1 },
    { key: 'ten', header: 'Tài liệu', wide: true, render: (row) => row.ten },
    { key: 'so', header: 'Số văn bản', render: (row) => row.soVanBan || '—' },
    { key: 'kho', header: 'Dự án', render: (row) => row.tenKho ?? '—' },
    { key: 'bo', header: 'Bỏ', render: (row) => <Button variant="chu" small onClick={() => remove(row.id)}>Bỏ khỏi phiếu</Button> },
  ];
  return (
    <Dialog
      open
      title="Lập phiếu chuyển giao"
      onClose={onClose}
      footer={(
        <ActionButton
          action={async () => {
            const problem = transmittalFormProblem(picked, form);
            if (problem) throw new Error(problem);
            return api.post<TransmittalDetail>('/kho-ho-so/phieu-chuyen-giao', transmittalBody(picked, form));
          }}
          onDone={(created) => {
            onDone(created as TransmittalDetail);
            onClose();
          }}
        >
          {picked.length > 0 ? `Lập phiếu và gửi (${picked.length} tài liệu)` : 'Lập phiếu và gửi'}
        </ActionButton>
      )}
    >
      <p className="ui-chu-phu">Mỗi tài liệu gửi đúng phiên bản đang hiện hành, kèm mã băm của tệp. Bên nhận xem, tải qua chia sẻ có hạn; hủy phiếu thì thu hồi mọi chia sẻ.</p>
      <div className="ui-thanh">
        <TextInput label="Tìm tài liệu để thêm" value={typed} onChange={(event) => setTyped(event.target.value)} hint="Gõ tên, số văn bản hoặc từ khóa rồi bấm Tìm." />
        <Button variant="phu" onClick={() => setQuery(typed.trim())}>Tìm</Button>
      </div>
      {query && (
        <Status state={found}>
          {(result) => result && (
            <DataTable
              caption="Kết quả tìm tài liệu"
              columns={[
                { key: 'ten', header: 'Tài liệu', wide: true, render: (hit) => hit.ten },
                { key: 'kho', header: 'Kho', render: (hit) => (hit.duAn ? `${hit.duAn.ma} — ${hit.duAn.ten}` : hit.phamVi === 'CONG_TY' ? 'Kho công ty' : 'Kho đơn vị') },
                {
                  key: 'them',
                  header: 'Thêm',
                  render: (hit) => (hit.doMat === 'MAT' ? <StatusBadge tone="nhap">Mật, không gửi được</StatusBadge> : (
                    <Button variant="chu" small onClick={() => add({ id: hit.taiLieuId, ten: hit.ten, soVanBan: hit.soVanBan, doMat: hit.doMat, kho: storeKey(hit), tenKho: hit.duAn?.ma })}>Thêm vào phiếu</Button>
                  )),
                },
              ]}
              rows={result.ketQua}
              rowKey={(hit) => hit.taiLieuId}
              empty={{ title: result.thongBao ?? 'Không tìm thấy tài liệu phù hợp.' }}
            />
          )}
        </Status>
      )}
      {pickError && <Notice tone="loi">{pickError}</Notice>}
      <DataTable caption="Tài liệu trong phiếu" columns={pickedColumns} rows={picked} rowKey={(row) => row.id} empty={{ title: 'Chưa chọn tài liệu nào.' }} />
      {first ? (
        <PersonPicker key={first.id} url={`/kho-ho-so/nguoi-nhan-chia-se?taiLieuId=${first.id}`} value={form.nguoiNhanId} onChange={(id) => set({ nguoiNhanId: id })} label="Tài khoản ngoài nhận phiếu" emptyHint={noRecipientHint(first)} />
      ) : (
        <p className="ui-chu-phu">Chọn tài liệu trước, rồi chọn tài khoản ngoài nhận phiếu (chỉ hiện tài khoản ngoài của đúng dự án).</p>
      )}
      <SelectInput label="Mục đích" value={form.mucDich} onChange={(event) => set({ mucDich: event.target.value as TransmittalPurpose })}>
        {PURPOSE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </SelectInput>
      {form.mucDich === 'DE_THI_CONG' && (
        <Notice passive tone="tin">Để thi công: không gửi được bản đã bị thay thế; hồ sơ thiết kế phải đã Phát hành (máy chủ kiểm).</Notice>
      )}
      <DateInput label="Hạn xem tài liệu" required value={form.hetHanNgay} onChange={(event) => set({ hetHanNgay: event.target.value })} hint={maxDays ? `Tối đa ${maxDays} ngày kể từ hôm nay. Hết ngày đã chọn thì bên nhận thôi xem.` : 'Hết ngày đã chọn thì bên nhận thôi xem.'} />
      <CheckInput checked={form.choTai} onChange={(event) => set({ choTai: event.target.checked })}>Cho tải tệp (không chọn thì chỉ xem trực tuyến)</CheckInput>
      <TextArea label="Ghi chú (không bắt buộc)" value={form.ghiChu} onChange={(event) => set({ ghiChu: event.target.value })} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- phía nội bộ: danh sách, chi tiết

function TransmittalTable({ rows, caption, linkOf }: { rows: TransmittalHeader[]; caption: string; linkOf: (row: TransmittalHeader) => string }) {
  const columns: Column<TransmittalHeader>[] = [
    { key: 'so', header: 'Số phiếu', render: (row) => <a href={href(linkOf(row))}>{row.so}</a> },
    { key: 'luc', header: 'Ngày gửi', render: (row) => vnDateTime(row.luc) },
    { key: 'muc', header: 'Mục đích', render: (row) => row.mucDichNhan },
    { key: 'nhan', header: 'Người nhận', wide: true, render: (row) => row.nguoiNhan ?? '—' },
    { key: 'so-tl', header: 'Số tài liệu', numeric: true, render: (row) => row.soTaiLieu },
    { key: 'han', header: 'Hạn xem', render: (row) => formatDate(row.hetHan) },
    { key: 'tt', header: 'Trạng thái', render: statusBadge },
  ];
  return <DataTable caption={caption} columns={columns} rows={rows} rowKey={(row) => row.id} empty={{ title: 'Chưa có phiếu chuyển giao nào.' }} />;
}

function TransmittalInfo({ row, showMaker }: { row: TransmittalDetail; showMaker: boolean }) {
  return (
    <dl className="ui-thong-tin">
      <dt>Mục đích</dt>
      <dd>{row.mucDichNhan}</dd>
      <dt>Trạng thái</dt>
      <dd>{statusBadge(row)}</dd>
      <dt>Người nhận</dt>
      <dd>{row.nguoiNhan ?? '—'}</dd>
      {showMaker && (
        <>
          <dt>Người lập</dt>
          <dd>{row.nguoiLap ?? '—'}</dd>
        </>
      )}
      <dt>Ngày gửi</dt>
      <dd>{vnDateTime(row.luc)}</dd>
      <dt>Hạn xem</dt>
      <dd>{vnDateTime(row.hetHan)}</dd>
      <dt>Tải tệp</dt>
      <dd>{row.choTai ? 'Được tải' : 'Chỉ xem trực tuyến (người gửi không chọn Cho tải tệp)'}</dd>
      <dt>Ghi chú</dt>
      <dd>{row.ghiChu || '—'}</dd>
      {row.daNhanLuc && (
        <>
          <dt>Bên nhận xác nhận</dt>
          <dd>{vnDateTime(row.daNhanLuc)}{row.ghiChuNhan ? ` — ${row.ghiChuNhan}` : ''}</dd>
        </>
      )}
      {row.huyLuc && (
        <>
          <dt>Đã hủy</dt>
          <dd>{vnDateTime(row.huyLuc)}{row.nguoiHuy ? ` bởi ${row.nguoiHuy}` : ''}{row.lyDoHuy ? ` — lý do: ${row.lyDoHuy}` : ''}</dd>
        </>
      )}
    </dl>
  );
}

function InternalDetail({ id }: { id: string }) {
  const detail = useLoad(() => api.get<TransmittalDetail>(`/kho-ho-so/phieu-chuyen-giao/${id}`), [id]);
  const columns: Column<TransmittalItem>[] = [
    { key: 'stt', header: 'STT', numeric: true, render: (item) => item.stt },
    { key: 'ten', header: 'Tài liệu', wide: true, render: (item) => <a href={href(`tim-ho-so/mo/${item.taiLieuId}`)}>{item.ten}</a> },
    { key: 'so', header: 'Số văn bản', render: (item) => item.soVanBan || '—' },
    { key: 'pb', header: 'Phiên bản', numeric: true, render: (item) => item.phienBan },
    { key: 'tep', header: 'Tệp', render: (item) => item.tenTep ?? '—' },
    { key: 'bam', header: 'Mã băm SHA-256', render: hashCell },
    { key: 'mo', header: 'Số lần mở', numeric: true, render: (item) => item.soLanMo ?? 0 },
    { key: 'cuoi', header: 'Mở lần cuối', render: (item) => vnDateTime(item.moLanCuoi) },
    { key: 'cs', header: 'Chia sẻ', render: (item) => { const s = itemShareState(item); return <StatusBadge tone={s.tone}>{s.text}</StatusBadge>; } },
  ];
  return (
    <Status state={detail}>
      {(row) => (
        <Card title={`Phiếu ${row.so}`} actions={<a href={href(TRANSMITTAL_PATH)}>Về danh sách</a>}>
          <TransmittalInfo row={row} showMaker />
          <DataTable caption="Danh mục tài liệu chuyển giao" columns={columns} rows={row.danhMuc} rowKey={(item) => String(item.stt)} />
          {row.trangThai === 'DA_GUI' && (
            <ReasonAction
              label="Lý do hủy phiếu"
              button="Hủy phiếu và thu hồi chia sẻ"
              variant="nguy-hiem"
              send={(body) => api.post(`/kho-ho-so/phieu-chuyen-giao/${row.id}/huy`, body)}
              onDone={detail.reload}
            />
          )}
          {row.trangThai === 'DA_NHAN' && <p className="ui-chu-phu">Bên nhận đã xác nhận nên không hủy phiếu được. Muốn dừng cho xem thì thu hồi chia sẻ ở từng tài liệu.</p>}
        </Card>
      )}
    </Status>
  );
}

/** Kho hồ sơ → Phiếu chuyển giao (`kho-ho-so/phieu-chuyen-giao[/<phiếu>]`). */
export function TransmittalPage({ id }: { id: string | null }) {
  const scopes = useLoad(() => api.get<StoreScopes>('/kho-ho-so/pham-vi').catch(() => null), []);
  const config = useLoad(() => api.get<{ chung?: { chiaSeToiDaNgay?: number } }>('/cau-hinh/kho-ho-so').catch(() => null), []);
  const canShare = usePermission('KHO_HO_SO_CHIA_SE', 'BAT_KY');
  const canManage = usePermission('KHO_HO_SO_QUAN_LY', 'BAT_KY');
  const [duAnId, setDuAnId] = useState('');
  const [trangThai, setTrangThai] = useState('');
  const [creating, setCreating] = useState(false);
  const list = useLoad(() => (id ? Promise.resolve([] as TransmittalHeader[]) : api.get<TransmittalHeader[]>(transmittalListQuery({ duAnId, trangThai }))), [id, duAnId, trangThai]);
  const tabs = [
    { id: 'kho', label: 'Tài liệu', href: href('kho-ho-so') },
    { id: 'van-ban', label: 'Văn bản kỹ thuật', href: href(STANDARDS_PATH) },
    { id: 'phieu', label: 'Phiếu chuyển giao', href: href(TRANSMITTAL_PATH) },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Kho hồ sơ', href: href('kho-ho-so') }, { label: 'Phiếu chuyển giao', href: id ? href(TRANSMITTAL_PATH) : undefined }]} />
      <PageHeader
        title="Phiếu chuyển giao tài liệu"
        actions={!id && (canShare || canManage) && <Button onClick={() => setCreating(true)}>Lập phiếu chuyển giao</Button>}
      />
      <Tabs label="Các phần của kho hồ sơ" active="phieu" items={tabs} />
      {id ? (
        <InternalDetail id={id} />
      ) : (
        <>
          <div className="ui-thanh">
            <SelectInput label="Dự án" value={duAnId} onChange={(event) => setDuAnId(event.target.value)}>
              <option value="">Tất cả</option>
              {(scopes.data?.duAn ?? []).map((project) => <option key={project.id} value={project.id}>{project.ma} — {project.ten}</option>)}
            </SelectInput>
            <SelectInput label="Trạng thái" value={trangThai} onChange={(event) => setTrangThai(event.target.value)}>
              <option value="">Tất cả</option>
              {Object.entries(TRANSMITTAL_STATUS_TEXT).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
            </SelectInput>
          </div>
          <Status state={list}>{(rows) => <TransmittalTable rows={rows} caption="Phiếu chuyển giao" linkOf={(row) => `${TRANSMITTAL_PATH}/${row.id}`} />}</Status>
        </>
      )}
      {creating && (
        <CreateTransmittalDialog
          maxDays={config.data?.chung?.chiaSeToiDaNgay ?? null}
          onClose={() => setCreating(false)}
          onDone={(created) => {
            window.location.hash = href(`${TRANSMITTAL_PATH}/${created.id}`);
          }}
        />
      )}
    </section>
  );
}

/** Thẻ trong chi tiết tài liệu kho: các phiếu đã giao tài liệu này; nút lập phiếu có sẵn tài liệu. */
export function DocumentTransmittals({ document, canCreate, maxDays }: { document: PickedDocument; canCreate: boolean; maxDays: number | null }) {
  const [creating, setCreating] = useState(false);
  const list = useLoad(() => api.get<TransmittalHeader[]>(transmittalListQuery({ duAnId: '', trangThai: '', taiLieuId: document.id })).catch(() => [] as TransmittalHeader[]), [document.id]);
  return (
    <Card title="Phiếu chuyển giao" actions={canCreate ? <Button variant="phu" small onClick={() => setCreating(true)}>Lập phiếu chuyển giao</Button> : undefined}>
      <Status state={list}>
        {(rows) => (rows.length ? (
          <TransmittalTable rows={rows} caption="Phiếu đã giao tài liệu này" linkOf={(row) => `${TRANSMITTAL_PATH}/${row.id}`} />
        ) : (
          <EmptyState title="Tài liệu này chưa được giao qua phiếu chuyển giao nào." />
        ))}
      </Status>
      {creating && (
        <CreateTransmittalDialog
          initial={[document]}
          maxDays={maxDays}
          onClose={() => setCreating(false)}
          onDone={(created) => {
            window.location.hash = href(`${TRANSMITTAL_PATH}/${created.id}`);
          }}
        />
      )}
    </Card>
  );
}

// ---------------------------------------------------------------- tài khoản ngoài: phiếu chuyển giao đến

async function openInline(item: TransmittalItem): Promise<void> {
  const { blob } = await fetchFileBlob(incomingFilePath(item, true));
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function IncomingDetail({ id }: { id: string }) {
  const detail = useLoad(() => api.get<TransmittalDetail>(`/kho-ho-so/phieu-chuyen-giao-den/${id}`), [id]);
  const [note, setNote] = useState('');
  return (
    <Status state={detail}>
      {(row) => {
        const columns: Column<TransmittalItem>[] = [
          { key: 'stt', header: 'STT', numeric: true, render: (item) => item.stt },
          { key: 'ten', header: 'Tài liệu', wide: true, render: (item) => item.ten },
          { key: 'so', header: 'Số văn bản', render: (item) => item.soVanBan || '—' },
          { key: 'pb', header: 'Phiên bản', numeric: true, render: (item) => item.phienBan },
          { key: 'tep', header: 'Tệp', render: (item) => item.tenTep ?? '—' },
          { key: 'bam', header: 'Mã băm SHA-256', render: hashCell },
          {
            key: 'mo',
            header: 'Mở tệp',
            render: (item) => (item.conHieuLuc ? (
              <span className="ui-thanh">
                <ActionButton variant="chu" small action={() => openInline(item)}>Xem</ActionButton>
                {row.choTai && <ActionButton variant="chu" small action={() => downloadFile(incomingFilePath(item, false), item.tenTep ?? 'tai-lieu')}>Tải</ActionButton>}
              </span>
            ) : <StatusBadge tone="nhap">Hết hạn hoặc đã thu hồi</StatusBadge>),
          },
        ];
        return (
          <Card title={`Phiếu ${row.so}`} actions={<a href={href(INCOMING_PATH)}>Về danh sách</a>}>
            <TransmittalInfo row={row} showMaker />
            <DataTable caption="Danh mục tài liệu nhận" columns={columns} rows={row.danhMuc} rowKey={(item) => String(item.stt)} />
            {row.trangThai === 'DA_GUI' ? (
              <>
                <TextArea label="Ghi chú khi xác nhận (không bắt buộc)" value={note} onChange={(event) => setNote(event.target.value)} />
                <ActionButton
                  confirm="Xác nhận đã nhận đủ các tài liệu trong phiếu này?"
                  action={() => api.post(`/kho-ho-so/phieu-chuyen-giao-den/${row.id}/xac-nhan`, note.trim() ? { ghiChu: note.trim() } : {})}
                  onDone={detail.reload}
                >
                  Xác nhận đã nhận
                </ActionButton>
              </>
            ) : (
              <Notice passive tone="tin">Bạn đã xác nhận nhận phiếu này lúc {vnDateTime(row.daNhanLuc)}.</Notice>
            )}
          </Card>
        );
      }}
    </Status>
  );
}

/** Tài khoản ngoài: Phiếu chuyển giao đến (`phieu-chuyen-giao-den[/<phiếu>]`). */
export function IncomingTransmittalPage({ id }: { id: string | null }) {
  const list = useLoad(() => (id ? Promise.resolve([] as TransmittalHeader[]) : api.get<TransmittalHeader[]>('/kho-ho-so/phieu-chuyen-giao-den')), [id]);
  return (
    <section>
      <PageHeader title="Phiếu chuyển giao đến" />
      {id ? (
        <IncomingDetail id={id} />
      ) : (
        <>
          <p className="ui-chu-phu">Các phiếu chuyển giao tài liệu gửi cho bạn. Mở phiếu để xem tài liệu, rồi bấm Xác nhận đã nhận.</p>
          <Status state={list}>{(rows) => <TransmittalTable rows={rows} caption="Phiếu chuyển giao đến" linkOf={(row) => `${INCOMING_PATH}/${row.id}`} />}</Status>
        </>
      )}
    </section>
  );
}
