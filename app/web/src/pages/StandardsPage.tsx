// AI-1b (docs/75; API AI-1 ở app/server/src/doc-store/standards/standards.controller.ts; PL-18 — CHUA-DOI-CHIEU):
// Kho hồ sơ → Văn bản kỹ thuật (`kho-ho-so/van-ban-ky-thuat[/<văn bản>]`).
// - Danh sách lọc hiệu lực (máy chủ), loại và chữ gõ; khai báo từ tài liệu kho hồ sơ công ty; sửa hiệu lực, thay bởi; nút Tách lại khi chưa
//   có điều khoản; mục lục điều, khoản, trang, mỗi dòng mở đúng trang tài liệu.
// - Ô hỏi đáp (có ô chọn gồm văn bản hết hiệu lực): hiện TỪNG ĐOẠN TRÍCH NGUYÊN VĂN máy chủ trả, kèm số hiệu, điều, khoản, trang và nút mở
//   đúng trang. Không có thì hiện đúng câu "Chưa có văn bản trong kho cho câu hỏi này". Giao diện không soạn thêm câu trả lời nào.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, errorText, Status, usePermission, useLoad } from '../components/common';
import { Breadcrumb, Button, Card, CheckInput, DataTable, Dialog, EmptyState, FormActions, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { orderedStoreFolders, type StoreFolder, type StoreFolderContent } from '../docstore/model';
import {
  citationText,
  EMPTY_FORM,
  filterStandards,
  formBody,
  formOf,
  formProblem,
  KIND_OPTIONS,
  NO_DOCUMENT_ANSWER,
  openPagePath,
  splitText,
  standardPath,
  STANDARDS_PATH,
  VALIDITY_OPTIONS,
  validityText,
  validityTone,
  type AskResult,
  type OutlineItem,
  type StandardDetail,
  type StandardForm,
  type StandardRow,
} from '../docstore/standards-model';
import { TRANSMITTAL_PATH } from '../docstore/transmittal-model';
import { href } from '../router';

export function StandardsPage({ id }: { id: string | null }) {
  const canEdit = usePermission('KHO_HO_SO_SUA', 'BAT_KY');
  const tabs = [
    { id: 'kho', label: 'Tài liệu', href: href('kho-ho-so') },
    { id: 'van-ban', label: 'Văn bản kỹ thuật', href: href(STANDARDS_PATH) },
    { id: 'phieu', label: 'Phiếu chuyển giao', href: href(TRANSMITTAL_PATH) },
  ];
  return (
    <section>
      <Breadcrumb items={[{ label: 'Kho hồ sơ', href: href('kho-ho-so') }, { label: 'Văn bản kỹ thuật', href: id ? href(STANDARDS_PATH) : undefined }]} />
      <PageHeader title="Văn bản kỹ thuật" />
      <Tabs label="Các phần của kho hồ sơ" active="van-ban" items={tabs} />
      {id ? <StandardDetailView id={id} canEdit={canEdit} /> : <StandardsHome canEdit={canEdit} />}
    </section>
  );
}

// ------------------------------------------------------------ Trang chính: hỏi đáp + danh sách

function StandardsHome({ canEdit }: { canEdit: boolean }) {
  const [validity, setValidity] = useState('');
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const [declaring, setDeclaring] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const list = useLoad(() => api.get<StandardRow[]>(`/van-ban-ky-thuat${validity ? `?hieuLuc=${validity}` : ''}`), [validity]);
  const columns: Column<StandardRow>[] = [
    { key: 'soHieu', header: 'Số hiệu', render: (r) => <a href={href(standardPath(r.id))}>{r.soHieu}</a> },
    { key: 'ten', header: 'Tên văn bản', wide: true, render: (r) => r.ten },
    { key: 'nam', header: 'Năm', render: (r) => (r.nam ? String(r.nam) : '—') },
    { key: 'loai', header: 'Loại', render: (r) => r.loaiNhan },
    { key: 'hieuLuc', header: 'Hiệu lực', render: (r) => <StatusBadge tone={validityTone(r.hieuLuc)}>{validityText(r)}</StatusBadge> },
    { key: 'soDoan', header: 'Điều khoản', render: (r) => (r.soDoan > 0 ? String(r.soDoan) : 'Chưa tách') },
  ];
  return (
    <>
      <AskBox />
      <Card title="Danh sách văn bản" actions={canEdit ? <Button onClick={() => setDeclaring(true)}>Khai báo văn bản</Button> : undefined}>
        <div className="ui-thanh">
          <SelectInput label="Hiệu lực" value={validity} onChange={(e) => setValidity(e.target.value)}>
            <option value="">Tất cả</option>
            {VALIDITY_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Loại" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">Tất cả</option>
            {KIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Tìm số hiệu, tên" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        {notice && (
          <Notice tone="cho" onClose={() => setNotice(null)}>
            {notice}
          </Notice>
        )}
        <Status state={list}>
          {(rows) => (
            <DataTable
              caption="Văn bản kỹ thuật"
              columns={columns}
              rows={filterStandards(rows, kind, text)}
              rowKey={(r) => r.id}
              empty={{ title: 'Chưa có văn bản kỹ thuật.', hint: canEdit ? 'Tải văn bản gốc vào kho hồ sơ công ty rồi bấm "Khai báo văn bản".' : 'Người phụ trách kho hồ sơ khai báo văn bản từ tài liệu kho công ty.' }}
            />
          )}
        </Status>
      </Card>
      {declaring && (
        <DeclareDialog
          onClose={() => setDeclaring(false)}
          onDone={(row) => {
            setDeclaring(false);
            setNotice(row.thongBao ?? null);
            list.reload();
          }}
        />
      )}
    </>
  );
}

function AskBox() {
  const [question, setQuestion] = useState('');
  const [expired, setExpired] = useState(false);
  const [result, setResult] = useState<AskResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Card title="Hỏi đáp tiêu chuẩn">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            setResult(await api.post<AskResult>('/van-ban-ky-thuat/hoi-dap', { cauHoi: question.trim(), gomHetHieuLuc: expired }));
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <TextArea label="Câu hỏi" rows={2} required maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} hint="Ví dụ: thời gian tháo ván khuôn dầm, độ sụt bê tông. Kết quả là đoạn trích nguyên văn từ văn bản trong kho." />
        <CheckInput checked={expired} onChange={(e) => setExpired(e.target.checked)}>
          Gồm cả văn bản hết hiệu lực, bị thay thế (chỉ để tham khảo)
        </CheckInput>
        <FormActions>
          <Button type="submit" disabled={busy}>
            {busy ? 'Đang tìm…' : 'Tìm đoạn trích'}
          </Button>
        </FormActions>
      </form>
      {error && <Notice tone="loi">{error}</Notice>}
      {result && result.doan.length === 0 && <EmptyState title={NO_DOCUMENT_ANSWER} hint="Chỉ tìm trong văn bản đã khai báo và đã tách điều khoản mà anh/chị được xem." />}
      {result && result.doan.length > 0 && (
        <div className="ui-trich-van-ban">
          <Notice tone={result.doan.some((d) => d.hieuLuc !== 'CON_HIEU_LUC') ? 'cho' : 'tin'} passive>
            {result.traLoi}
          </Notice>
          <ol aria-label="Đoạn trích nguyên văn">
            {result.doan.map((d, i) => (
              <li key={`${d.vanBanId}-${d.trang}-${i}`}>
                <p className="ui-trich-van-ban-nguon">
                  <strong>{citationText(d)}</strong>{' '}
                  {d.hieuLuc !== 'CON_HIEU_LUC' && <StatusBadge tone={validityTone(d.hieuLuc)}>{validityText(d)}</StatusBadge>}
                </p>
                {d.tieuDe && <p className="ui-chu-phu">{d.tieuDe}</p>}
                <blockquote>{d.trichDan}</blockquote>
                <a href={href(openPagePath(d.taiLieuId, d.trang))}>Mở trang {d.trang} của tài liệu</a>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------ Khai báo từ tài liệu kho công ty

function DeclareDialog({ onClose, onDone }: { onClose: () => void; onDone: (row: StandardRow) => void }) {
  const tree = useLoad(() => api.get<StoreFolder[]>('/kho-ho-so/thu-muc?phamVi=CONG_TY'), []);
  const [folderId, setFolderId] = useState('');
  const listing = useLoad(() => (folderId ? api.get<StoreFolderContent>(`/kho-ho-so/thu-muc/${folderId}`) : Promise.resolve(null)), [folderId]);
  const [docId, setDocId] = useState('');
  const [form, setForm] = useState<StandardForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const docs = listing.data?.taiLieu ?? [];
  const submit = async () => {
    const problem = !docId ? 'Chọn tài liệu trong kho hồ sơ công ty.' : formProblem(form);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onDone(await api.post<StandardRow>('/van-ban-ky-thuat', { taiLieuId: docId, ...formBody(form) }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Khai báo văn bản kỹ thuật"
      onClose={onClose}
      footer={
        <>
          <Button variant="chu" onClick={onClose}>
            Hủy
          </Button>
          <Button disabled={busy} onClick={() => void submit()}>
            Khai báo và tách điều khoản
          </Button>
        </>
      }
    >
      <p>Chọn tài liệu đã tải vào kho hồ sơ công ty (bản PDF có lớp chữ, hoặc bản quét đã nhận dạng chữ).</p>
      <Status state={tree}>
        {(folders) => (
          <SelectInput
            label="Thư mục kho công ty"
            value={folderId}
            onChange={(e) => {
              setFolderId(e.target.value);
              setDocId('');
            }}
          >
            <option value="">— Chọn thư mục —</option>
            {orderedStoreFolders(folders).map((f) => (
              <option key={f.id} value={f.id}>
                {'  '.repeat(f.cap)}
                {f.ten}
              </option>
            ))}
          </SelectInput>
        )}
      </Status>
      {folderId && (
        <SelectInput
          label="Tài liệu"
          value={docId}
          onChange={(e) => {
            setDocId(e.target.value);
            const doc = docs.find((d) => d.id === e.target.value);
            if (doc && !form.ten) setForm({ ...form, ten: doc.ten });
          }}
        >
          <option value="">{listing.loading ? 'Đang tải…' : docs.length ? '— Chọn tài liệu —' : 'Thư mục chưa có tài liệu'}</option>
          {docs.map((d) => (
            <option key={d.id} value={d.id}>
              {d.ten}
            </option>
          ))}
        </SelectInput>
      )}
      <StandardFields form={form} onChange={setForm} />
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function StandardFields({ form, onChange }: { form: StandardForm; onChange: (f: StandardForm) => void }) {
  const set = (patch: Partial<StandardForm>) => onChange({ ...form, ...patch });
  return (
    <div className="ui-luoi-o">
      <TextInput label="Số hiệu" required maxLength={100} value={form.soHieu} onChange={(e) => set({ soHieu: e.target.value })} hint="Ví dụ: TCVN 4453:1995" />
      <TextInput label="Tên văn bản" required maxLength={500} value={form.ten} onChange={(e) => set({ ten: e.target.value })} />
      <TextInput label="Năm ban hành" inputMode="numeric" maxLength={4} value={form.nam} onChange={(e) => set({ nam: e.target.value })} />
      <SelectInput label="Loại" value={form.loai} onChange={(e) => set({ loai: e.target.value as StandardForm['loai'] })}>
        {KIND_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Hiệu lực" value={form.hieuLuc} onChange={(e) => set({ hieuLuc: e.target.value as StandardForm['hieuLuc'] })}>
        {VALIDITY_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </SelectInput>
      {form.hieuLuc === 'BI_THAY_THE' && <TextInput label="Thay bởi (số hiệu)" required maxLength={100} value={form.thayBoi} onChange={(e) => set({ thayBoi: e.target.value })} />}
    </div>
  );
}

// ------------------------------------------------------------ Chi tiết: thông tin, sửa hiệu lực, tách lại, mục lục

function StandardDetailView({ id, canEdit }: { id: string; canEdit: boolean }) {
  const state = useLoad(() => api.get<StandardDetail>(`/van-ban-ky-thuat/${id}`), [id]);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<StandardForm>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [splitNotice, setSplitNotice] = useState<string | null>(null);
  const outlineColumns = (docId: string): Column<OutlineItem>[] => [
    { key: 'viTri', header: 'Vị trí', render: (o) => o.viTri },
    { key: 'tieuDe', header: 'Tiêu đề', wide: true, render: (o) => o.tieuDe ?? '—' },
    { key: 'mo', header: '', render: (o) => <a href={href(openPagePath(docId, o.trang))}>Mở trang {o.trang}</a> },
  ];
  return (
    <Status state={state}>
      {(s) => (
        <>
          <Card
            title={`${s.soHieu} — ${s.ten}`}
            actions={
              canEdit && !editing ? (
                <Button
                  variant="phu"
                  onClick={() => {
                    setForm(formOf(s));
                    setError(null);
                    setEditing(true);
                  }}
                >
                  Sửa
                </Button>
              ) : undefined
            }
          >
            {editing ? (
              <form onSubmit={(e) => e.preventDefault()}>
                <StandardFields form={form} onChange={setForm} />
                {error && <Notice tone="loi">{error}</Notice>}
                <FormActions>
                  <ActionButton
                    action={async () => {
                      const problem = formProblem(form);
                      if (problem) throw new Error(problem);
                      await api.patch(`/van-ban-ky-thuat/${s.id}`, formBody(form));
                    }}
                    onDone={() => {
                      setEditing(false);
                      state.reload();
                    }}
                  >
                    Lưu
                  </ActionButton>
                  <Button variant="chu" onClick={() => setEditing(false)}>
                    Hủy
                  </Button>
                </FormActions>
              </form>
            ) : (
              <dl className="ui-thong-tin">
                <dt>Loại</dt>
                <dd>{s.loaiNhan}</dd>
                <dt>Năm ban hành</dt>
                <dd>{s.nam ?? '—'}</dd>
                <dt>Hiệu lực</dt>
                <dd>
                  <StatusBadge tone={validityTone(s.hieuLuc)}>{validityText(s)}</StatusBadge>
                </dd>
                <dt>Tài liệu gốc</dt>
                <dd>
                  <a href={href(`tim-ho-so/mo/tai-lieu/${s.taiLieuId}`)}>{s.tenTaiLieu ?? 'Mở tài liệu'}</a>
                </dd>
                <dt>Điều khoản</dt>
                <dd>{splitText(s)}</dd>
              </dl>
            )}
            {canEdit && s.soDoan === 0 && (
              <FormActions>
                <ActionButton
                  variant="phu"
                  action={() => api.post<StandardRow>(`/van-ban-ky-thuat/${s.id}/tach`, {})}
                  onDone={(r) => {
                    const row = r as StandardRow;
                    setSplitNotice(row.thongBao ?? `Đã tách ${row.soDoan} đoạn.`);
                    state.reload();
                  }}
                >
                  Tách lại
                </ActionButton>
              </FormActions>
            )}
            {splitNotice && <Notice tone="tin">{splitNotice}</Notice>}
          </Card>
          <Card title="Mục lục">
            <DataTable caption="Mục lục điều, khoản, trang" columns={outlineColumns(s.taiLieuId)} rows={s.mucLuc} rowKey={(o) => `${o.dieu ?? ''}|${o.khoan ?? ''}|${o.trang}`} empty={{ title: 'Chưa có điều khoản.' }} />
          </Card>
        </>
      )}
    </Status>
  );
}
