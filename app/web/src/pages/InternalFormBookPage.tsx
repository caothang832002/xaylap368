// SX-7d (docs/73 mục SX-7): sổ theo dõi nội bộ theo dự án — mục menu "Sổ nội bộ".
// - Chọn biểu mẫu (đang dùng) → bảng bản ghi (vài cột trường đầu, vừa màn hình điện thoại), lập, sửa, hủy có lý do, xem bản ghi đã hủy,
//   xuất Excel (máy chủ dựng tệp).
// - Ô nhập theo loại trường; ô danh mục gốc chọn từ danh mục có sẵn (hạng mục của dự án, tổ đội, đối tác), không gõ tên tự do.
// - SX-7b: biểu mẫu bật "cần duyệt" thì có nút Trình duyệt / Rút trình theo `thaoTac`; duyệt, trả lại đi BranchDecisionGate + ApprovalFlow
//   loại BIEU_MAU_NOI_BO như các màn hình khác; hiện lý do trả lại.
// - Ai lập, sửa, hủy, trình được là cấu hình của từng biểu mẫu; máy chủ trả `coTheLap`, `thaoTac` — giao diện không tự tính quyền.
// - Không có trường tiền. Biểu mẫu pháp định (docs/10) không dựng bằng trình này.
import { Fragment, useState } from 'react';
import { api, downloadFile } from '../api';
import { cachedGet } from '../diary/cache';
import type { Catalog, FieldDef, InternalFormView } from '../admin/internal-forms-model';
import { ApprovalFlow } from '../approvals/ApprovalFlow';
import { BranchDecisionGate } from '../approvals/BranchDecision';
import { flattenWbs, type WbsNode } from '../diary/model';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, EmptyState, FormActions, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import {
  catalogsNeeded, draftFromEntry, emptyEntryDraft, ENTRY_STATUS_LABELS, ENTRY_STATUS_TONE, entryPayload, entryProblems, exportFileName, exportPath,
  summaryFields, valueText, type CatalogOptions, type EntryBook, type EntryDraft, type EntryView,
} from '../internal-forms/entries-model';
import { href } from '../router';
import { goTo } from './CreateForms';

const base = (projectId: string) => `du-an/${projectId}/so-noi-bo`;
const status = (e: EntryView) => <StatusBadge tone={ENTRY_STATUS_TONE[e.trangThai]}>{ENTRY_STATUS_LABELS[e.trangThai] ?? e.trangThai}</StatusBadge>;
const askReason = (question: string): string => {
  const text = window.prompt(question);
  if (!text?.trim()) throw new Error('Cần ghi lý do.');
  return text.trim();
};

export function InternalFormBookPage({ projectId, formId, entryId }: { projectId: string; formId: string | null; entryId: string | null }) {
  if (entryId) return <EntryPage key={entryId} projectId={projectId} entryId={entryId} />;
  if (formId) return <BookView key={formId} projectId={projectId} formId={formId} />;
  return <FormPicker projectId={projectId} />;
}

function FormPicker({ projectId }: { projectId: string }) {
  const forms = useLoad(() => api.get<InternalFormView[]>('/bieu-mau-noi-bo?dangDung=1'), []);
  return (
    <Card title="Sổ theo dõi, biểu mẫu nội bộ">
      <Status state={forms}>
        {(rows) =>
          rows.length === 0 ? (
            <EmptyState title="Chưa có biểu mẫu nội bộ nào đang dùng." hint="Ban giám đốc lập biểu mẫu ở Quản trị → Biểu mẫu nội bộ." />
          ) : (
            <ul className="ui-danh-sach-gon" aria-label="Chọn biểu mẫu">
              {rows.map((f) => (
                <li key={f.id}>
                  <a href={href(`${base(projectId)}/${f.id}`)}>
                    {f.ten} ({f.ma})
                  </a>
                  {f.moTa && <span className="ui-chu-phu ui-chu-nho"> — {f.moTa}</span>}
                </li>
              ))}
            </ul>
          )
        }
      </Status>
      <p className="ui-chu-phu ui-chu-nho">Đây là biểu mẫu nội bộ của 368, không phải biểu mẫu pháp định.</p>
    </Card>
  );
}

/** Tải các danh mục gốc mà bộ trường cần. Không có quyền xem danh mục thì để trống và báo. */
function useCatalogs(projectId: string, fields: readonly FieldDef[]) {
  const needed = catalogsNeeded(fields);
  const key = needed.join(',');
  return useLoad(async () => {
    const options: CatalogOptions = { HANG_MUC: [], TO_DOI: [], DOI_TAC: [] };
    const failed: Catalog[] = [];
    await Promise.all(
      needed.map(async (c) => {
        try {
          if (c === 'HANG_MUC') options.HANG_MUC = flattenWbs(await api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`)).map((n) => ({ id: n.id, label: n.label }));
          if (c === 'TO_DOI') options.TO_DOI = (await cachedGet<{ id: string; ma: string; ten: string }[]>('/to-doi')).map((t) => ({ id: t.id, label: `${t.ma} ${t.ten}`.trim() }));
          if (c === 'DOI_TAC') options.DOI_TAC = (await api.get<{ id: string; code?: string; name: string }[]>('/doi-tac')).map((p) => ({ id: p.id, label: p.code ? `${p.code} ${p.name}` : p.name }));
        } catch {
          failed.push(c);
        }
      }),
    );
    return { options, failed };
  }, [projectId, key]);
}

function BookView({ projectId, formId }: { projectId: string; formId: string }) {
  const [withCancelled, setWithCancelled] = useState(false);
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const book = useLoad(() => api.get<EntryBook>(`/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi${withCancelled ? '?huy=1' : ''}`), [projectId, formId, withCancelled]);
  return (
    <Status state={book}>
      {(b) => {
        const shown = summaryFields(b.bieuMau.truong);
        const columns: Column<EntryView>[] = [
          { key: 'so', header: 'Số', render: (e) => <a href={href(`${base(projectId)}/ban-ghi/${e.id}`)}>{e.so}</a> },
          { key: 'ngay', header: 'Ngày lập', render: (e) => formatDate(e.ngayLap) },
          ...shown.map((f): Column<EntryView> => ({
            key: `f_${f.ma}`,
            header: f.nhan,
            numeric: f.loai === 'SO',
            wide: f.loai === 'VAN_BAN',
            render: (e) => {
              const own = e.truong.find((x) => x.ma === f.ma);
              return own ? valueText(own, e.giaTri[f.ma], e.tenDanhMuc[f.ma]) : '—';
            },
          })),
          { key: 'trangThai', header: 'Trạng thái', render: status },
        ];
        return (
          <>
            <Card
              title={`${b.bieuMau.ten} (${b.bieuMau.ma})`}
              actions={<a href={href(base(projectId))}>Chọn biểu mẫu khác</a>}
            >
              {b.bieuMau.moTa && <p className="ui-chu-phu">{b.bieuMau.moTa}</p>}
              {!b.bieuMau.dangDung && <Notice passive>Biểu mẫu đã ngừng dùng: xem và xuất được, không lập bản ghi mới.</Notice>}
              {message && <Notice tone="dat" onClose={() => setMessage(null)}>{message}</Notice>}
              <div className="ui-thanh">
                {b.coTheLap && !creating && (
                  <Button onClick={() => { setMessage(null); setCreating(true); }}>Lập bản ghi</Button>
                )}
                <ActionButton variant="phu" action={() => downloadFile(exportPath(projectId, formId, withCancelled), exportFileName(b.bieuMau.ma))}>
                  Xuất Excel
                </ActionButton>
                <CheckInput checked={withCancelled} onChange={(e) => setWithCancelled(e.target.checked)}>
                  Xem cả bản ghi đã hủy
                </CheckInput>
              </div>
              {b.bieuMau.canDuyet && <p className="ui-chu-phu ui-chu-nho">Biểu mẫu này cần duyệt: bản ghi trình duyệt theo bảng hạn mức; chờ duyệt, đã duyệt thì bị khóa.</p>}
            </Card>
            {creating && (
              <EntryForm
                title={`Lập bản ghi — ${b.bieuMau.ten}`}
                projectId={projectId}
                fields={b.bieuMau.truong}
                initial={emptyEntryDraft(b.bieuMau.truong)}
                names={{}}
                submitLabel="Lưu bản ghi"
                send={(payload) => api.post<EntryView>(`/du-an/${projectId}/bieu-mau-noi-bo/${formId}/ban-ghi`, payload)}
                onCancel={() => setCreating(false)}
                onSaved={(e) => {
                  setCreating(false);
                  setMessage(`Đã lập bản ghi ${e.so}.`);
                  book.reload();
                }}
              />
            )}
            <DataTable
              caption={`Sổ ${b.bieuMau.ten}`}
              columns={columns}
              rows={b.banGhi}
              rowKey={(e) => e.id}
              rowTone={(e) => (e.trangThai === 'CHO_DUYET' ? 'cho' : e.trangThai === 'HUY' ? 'loi' : undefined)}
              empty={{ title: 'Chưa có bản ghi nào.', hint: b.coTheLap ? 'Bấm "Lập bản ghi" để thêm dòng đầu tiên.' : 'Vai trò của bạn ở dự án này chỉ xem được sổ.' }}
            />
          </>
        );
      }}
    </Status>
  );
}

function FieldInput({ field, index, value, onChange, options, failed, currentName }: {
  field: FieldDef;
  index: number;
  value: string;
  onChange: (v: string) => void;
  options: CatalogOptions | null;
  failed: boolean;
  currentName: string | null | undefined;
}) {
  const label = `${field.nhan}${field.loai === 'SO' && field.donVi ? ` (${field.donVi})` : ''}`;
  const common = { label, required: field.batBuoc, hint: field.goiY ?? undefined, id: `truong-${index}-${field.ma}` };
  switch (field.loai) {
    case 'VAN_BAN':
      return <TextArea {...common} value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'SO':
      return <TextInput {...common} inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'NGAY':
      return <DateInput {...common} value={value} onChange={(e) => onChange(e.target.value)} />;
    case 'CO_KHONG':
      return (
        <SelectInput {...common} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          <option value="co">Có</option>
          <option value="khong">Không</option>
        </SelectInput>
      );
    case 'CHON':
      return (
        <SelectInput {...common} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {(field.luaChon ?? []).map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </SelectInput>
      );
    case 'DANH_MUC': {
      const list = field.danhMuc && options ? options[field.danhMuc] : [];
      const missing = value && !list.some((o) => o.id === value);
      return (
        <SelectInput {...common} hint={failed ? 'Chưa tải được danh mục này (có thể bạn không có quyền xem danh mục).' : common.hint} value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">—</option>
          {missing && <option value={value}>{currentName ?? '(mục đã chọn trước)'}</option>}
          {list.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </SelectInput>
      );
    }
    default:
      return null;
  }
}

function EntryForm({ title, projectId, fields, initial, names, submitLabel, send, onCancel, onSaved }: {
  title: string;
  projectId: string;
  fields: FieldDef[];
  initial: EntryDraft;
  names: Record<string, string | null>;
  submitLabel: string;
  send: (payload: ReturnType<typeof entryPayload>) => Promise<EntryView>;
  onCancel: () => void;
  onSaved: (e: EntryView) => void;
}) {
  const [draft, setDraft] = useState<EntryDraft>(initial);
  const [problems, setProblems] = useState<string[]>([]);
  const catalogs = useCatalogs(projectId, fields);
  return (
    <Card title={title}>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        {fields.map((f, i) => (
          <FieldInput
            key={f.ma}
            field={f}
            index={i}
            value={draft[f.ma] ?? ''}
            onChange={(v) => setDraft((d) => ({ ...d, [f.ma]: v }))}
            options={catalogs.data?.options ?? null}
            failed={!!f.danhMuc && !!catalogs.data?.failed.includes(f.danhMuc)}
            currentName={names[f.ma]}
          />
        ))}
      </form>
      {problems.length > 0 && (
        <Notice tone="loi" title="Chưa lưu được">
          <ul>
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Notice>
      )}
      <FormActions>
        <ActionButton
          action={async () => {
            const errs = entryProblems(fields, draft);
            setProblems(errs);
            if (errs.length > 0) return null;
            return send(entryPayload(fields, draft));
          }}
          onDone={(r) => {
            if (r) onSaved(r as EntryView);
          }}
        >
          {submitLabel}
        </ActionButton>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
      </FormActions>
    </Card>
  );
}

function EntryPage({ projectId, entryId }: { projectId: string; entryId: string }) {
  const state = useLoad(() => api.get<EntryView>(`/ban-ghi-bieu-mau/${entryId}`), [entryId]);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const done = () => {
    setMessage(null);
    state.reload();
  };
  return (
    <Status state={state}>
      {(e) =>
        editing ? (
          <EntryForm
            title={`Sửa bản ghi ${e.so}`}
            projectId={projectId}
            fields={e.truong}
            initial={draftFromEntry(e)}
            names={e.tenDanhMuc}
            submitLabel="Lưu"
            send={(payload) => api.put<EntryView>(`/ban-ghi-bieu-mau/${e.id}`, payload)}
            onCancel={() => setEditing(false)}
            onSaved={(r) => {
              setEditing(false);
              setMessage(`Đã lưu bản ghi ${r.so}.`);
              state.reload();
            }}
          />
        ) : (
          <Card title={`${e.so} — ${e.tenBieuMau}`} actions={<>{status(e)} <a href={href(`${base(projectId)}/${e.bieuMauId}`)}>Về sổ</a></>}>
            {message && <Notice tone="dat" onClose={() => setMessage(null)}>{message}</Notice>}
            {e.trangThai === 'NHAP' && e.lyDoTraLai && <Notice tone="cho" title="Bản ghi bị trả lại">Lý do: {e.lyDoTraLai}</Notice>}
            {e.trangThai === 'HUY' && <Notice passive>Bản ghi đã hủy. Lý do: {e.lyDoHuy ?? '—'}</Notice>}
            <dl className="ui-thong-tin" aria-label={`Nội dung bản ghi ${e.so}`}>
              {e.truong.map((f) => (
                <Fragment key={f.ma}>
                  <dt>{f.nhan}</dt>
                  <dd>{valueText(f, e.giaTri[f.ma], e.tenDanhMuc[f.ma])}</dd>
                </Fragment>
              ))}
            </dl>
            <p className="ui-chu-phu ui-chu-nho">
              Lập ngày {formatDate(e.ngayLap)} theo phiên bản {e.phienBan} của biểu mẫu{e.trinhLuc ? `; trình ngày ${formatDate(e.trinhLuc)}` : ''}{e.duyetLuc ? `; duyệt ngày ${formatDate(e.duyetLuc)}` : ''}.
            </p>
            <div className="ui-thanh">
              {e.thaoTac.sua && (
                <Button variant="phu" onClick={() => { setMessage(null); setEditing(true); }}>
                  Sửa
                </Button>
              )}
              {e.thaoTac.trinh && (
                <ActionButton action={() => api.post(`/ban-ghi-bieu-mau/${e.id}/trinh-duyet`)} onDone={done} confirm={`Trình duyệt bản ghi ${e.so}?`}>
                  Trình duyệt
                </ActionButton>
              )}
              {e.thaoTac.rutTrinh && (
                <ActionButton variant="phu" action={async () => api.post(`/ban-ghi-bieu-mau/${e.id}/rut-trinh`, { lyDo: askReason('Lý do rút trình:') })} onDone={done}>
                  Rút trình
                </ActionButton>
              )}
              {e.trangThai === 'CHO_DUYET' && (
                <>
                  <BranchDecisionGate
                    loai="BIEU_MAU_NOI_BO"
                    chungTuId={e.id}
                    send={(d, extra, yKien) => (d === 'DUYET' ? api.post(`/ban-ghi-bieu-mau/${e.id}/duyet`, { yKien: yKien || null, ...extra }) : api.post(`/ban-ghi-bieu-mau/${e.id}/tra-lai`, { lyDo: yKien, ...extra }))}
                    onDone={done}
                  >
                    <ActionButton action={() => api.post(`/ban-ghi-bieu-mau/${e.id}/duyet`, {})} onDone={done} confirm={`Duyệt bản ghi ${e.so}?`}>
                      Duyệt
                    </ActionButton>
                  </BranchDecisionGate>
                  <ActionButton variant="phu" action={async () => api.post(`/ban-ghi-bieu-mau/${e.id}/tra-lai`, { lyDo: askReason('Lý do trả lại bản ghi:') })} onDone={done}>
                    Trả lại
                  </ActionButton>
                </>
              )}
              {e.thaoTac.huy && (
                <ActionButton variant="phu" action={async () => api.post(`/ban-ghi-bieu-mau/${e.id}/huy`, { lyDo: askReason(`Lý do hủy bản ghi ${e.so}:`) })} onDone={() => goTo(`${base(projectId)}/${e.bieuMauId}`)}>
                  Hủy bản ghi
                </ActionButton>
              )}
            </div>
            {e.canDuyet && e.trangThai !== 'HUY' && <ApprovalFlow key={e.trangThai} loai="BIEU_MAU_NOI_BO" chungTuId={e.id} />}
          </Card>
        )
      }
    </Status>
  );
}
