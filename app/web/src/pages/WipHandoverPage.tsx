// SX-3b (docs/73 mục SX-3): màn hình biên bản bàn giao dở dang giữa tổ đội, thầu phụ.
// - Trang theo dự án (Hợp đồng và tiền → Bàn giao dở dang) và thẻ "Bàn giao dở dang" trong hợp đồng giao thầu (lọc theo hợp đồng,
//   lập mới thì bên giao điền sẵn là hợp đồng đó).
// - Form lập/sửa: bên giao, bên nhận (tổ đội hoặc hợp đồng giao thầu); dòng khối lượng chọn dòng BOQ của hợp đồng giao thầu bên giao
//   (khối lượng giao máy chủ tự lấy theo hợp đồng, không nhập tay) hoặc nhập tay; vật tư, thiết bị để lại; ảnh hiện trường.
//   "Còn lại" và cảnh báo vượt do MÁY CHỦ trả sau khi lưu — giao diện không tự tính. Không hiện đơn giá, tiền.
// - Nút Trình / Xác nhận bên giao / Xác nhận bên nhận / Trả lại / Hủy theo `thaoTac` máy chủ trả. Lỗi máy chủ hiện nguyên văn cạnh nút.
// - In biên bản theo cấu hình `banGiaoDoDang` (tiêu đề, câu cuối) — mẫu CHUA-DOI-CHIEU.
// - Quản trị → "Bàn giao dở dang": sửa cấu hình mẫu (BAN_GIAO_DO_DANG_CAU_HINH).
// Quyết định khi làm (đặc tả chỉ có một dòng): bên giao là tổ đội thì dòng khối lượng nhập tay (không có BOQ riêng của tổ đội để chọn).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Breadcrumb, Button, Card, DateInput, Dialog, EmptyState, FormActions, FormSection, Notice, PageHeader, SelectInput, StatusBadge, Table, TextArea, TextInput } from '../components/ui';
import { cachedGet } from '../diary/cache';
import { formatDate, formatQuantity } from '../format';
import {
  draftOf, draftPayload, draftProblems, emptyDraft, emptyItem, emptyLine, fromContractId, ITEM_KIND_LABELS, partyOptions, STATUS_LABELS, STATUS_TONES,
  type ContractOption, type CrewOption, type HandoverConfig, type HandoverDetail, type HandoverDraft, type HandoverSummary, type ItemDraft, type LineDraft, type PartyOption,
} from '../subcontracts/wip-handover-model';
import { TrailLink } from '../audit/TrailLink';
import { Files } from './FieldworkPage';

const todayText = () => new Date().toISOString().slice(0, 10);

/** Trang theo dự án: du-an/<mã>/ban-giao-do-dang. */
export function WipHandoverProjectPage({ projectId }: { projectId: string }) {
  return (
    <section>
      <Breadcrumb items={[{ label: 'Bàn giao dở dang' }]} />
      <PageHeader title="Bàn giao dở dang" />
      <WipHandoverPanel projectId={projectId} />
    </section>
  );
}

/** Danh sách + mở biên bản. `contractId`: thẻ trong hợp đồng giao thầu (lọc, lập mới thì bên giao là hợp đồng đó). */
export function WipHandoverPanel({ projectId, contractId }: { projectId: string; contractId?: string }) {
  const list = useLoad(() => api.get<HandoverSummary[]>(`/du-an/${projectId}/ban-giao-do-dang${contractId ? `?hopDongId=${contractId}` : ''}`), [projectId, contractId]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canCreate = me.data ? canDo(me.data, 'BAN_GIAO_DO_DANG_LAP', projectId) : true;
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const back = () => {
    setOpenId(null);
    setCreating(false);
    list.reload();
  };
  if (creating) {
    return <HandoverForm projectId={projectId} initial={emptyDraft(todayText(), contractId ? `HOP_DONG_GIAO_THAU:${contractId}` : '')} onCancel={back} onSaved={(id) => (setCreating(false), setOpenId(id))} />;
  }
  if (openId) return <HandoverView id={openId} projectId={projectId} onBack={back} />;
  return (
    <>
      <Notice tone="tin" passive>
        Biên bản đã hai bên xác nhận là căn cứ đối chiếu khối lượng khi quyết toán với thầu phụ, tổ đội; phần mềm không tự sửa kỳ thanh toán hay hợp đồng.
      </Notice>
      <Card title="Biên bản bàn giao dở dang" actions={canCreate ? <Button onClick={() => setCreating(true)}>Lập biên bản</Button> : undefined}>
        <Status state={list}>
          {(rows) =>
            rows.length === 0 ? (
              <EmptyState title="Chưa có biên bản bàn giao dở dang nào." hint="Lập biên bản khi đổi tổ đội hoặc thầu phụ giữa chừng: chốt khối lượng đã làm, còn lại, vật tư, thiết bị để lại." />
            ) : (
              <Table aria-label="Danh sách biên bản bàn giao dở dang">
                <thead>
                  <tr>
                    <th>Số</th>
                    <th>Ngày</th>
                    <th>Bên giao</th>
                    <th>Bên nhận</th>
                    <th>Trạng thái</th>
                    <th className="num">Dòng</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>{r.so}</td>
                      <td className="ui-khong-xuong-dong">{formatDate(r.ngayBanGiao)}</td>
                      <td>{r.benGiao?.ten ?? '—'}</td>
                      <td>{r.benNhan?.ten ?? '—'}</td>
                      <td>
                        <StatusBadge tone={STATUS_TONES[r.trangThai] ?? 'nhap'}>{STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>
                        {r.coVuot && (
                          <div>
                            <StatusBadge tone="cho">Có dòng vượt khối lượng giao</StatusBadge>
                          </div>
                        )}
                      </td>
                      <td className="num">
                        {r.soDong}
                        {r.soVatTuThietBi > 0 && <div className="ui-chu-phu ui-chu-nho">{r.soVatTuThietBi} vật tư, thiết bị</div>}
                      </td>
                      <td>
                        <Button variant="phu" small onClick={() => setOpenId(r.id)}>
                          Mở biên bản {r.so}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )
          }
        </Status>
      </Card>
    </>
  );
}

// ------------------------------------------------------------ Form lập, sửa

interface BoqLineOption {
  lineKey: string;
  code: string | null;
  description: string;
  unit: string | null;
  quantity: string;
}

function usePartyOptions(projectId: string) {
  const crews = useLoad(() => cachedGet<CrewOption[]>('/to-doi').catch(() => [] as CrewOption[]), []);
  const contracts = useLoad(() => api.get<ContractOption[]>(`/du-an/${projectId}/hop-dong`).catch(() => [] as ContractOption[]), [projectId]);
  return partyOptions(crews.data ?? [], contracts.data ?? []);
}

function HandoverForm({ projectId, id, initial, onCancel, onSaved }: { projectId: string; id?: string; initial: HandoverDraft; onCancel: () => void; onSaved: (id: string) => void }) {
  const [d, setD] = useState<HandoverDraft>(initial);
  const options = usePartyOptions(projectId);
  const contractId = fromContractId(d.benGiao);
  const boq = useLoad(
    () => (contractId ? api.get<{ dong: BoqLineOption[] }>(`/hop-dong/${contractId}/boq`).then((r) => r.dong) : Promise.resolve([] as BoqLineOption[])),
    [contractId],
  );
  const set = (change: Partial<HandoverDraft>) => setD((old) => ({ ...old, ...change }));
  const setLine = (i: number, change: Partial<LineDraft>) => setD((old) => ({ ...old, dong: old.dong.map((l, k) => (k === i ? { ...l, ...change } : l)) }));
  const setItem = (i: number, change: Partial<ItemDraft>) => setD((old) => ({ ...old, vatTuThietBi: old.vatTuThietBi.map((it, k) => (k === i ? { ...it, ...change } : it)) }));
  const save = async () => {
    const problems = draftProblems(d);
    if (problems.length) throw new Error(problems.join(' '));
    const body = draftPayload(d);
    return id ? api.put<HandoverDetail>(`/ban-giao-do-dang/${id}`, body) : api.post<HandoverDetail>(`/du-an/${projectId}/ban-giao-do-dang`, body);
  };
  const title = id ? 'Sửa biên bản bàn giao dở dang' : 'Lập biên bản bàn giao dở dang';
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
      <Card title={title}>
        <DateInput label="Ngày bàn giao" required value={d.ngayBanGiao} onChange={(e) => set({ ngayBanGiao: e.target.value })} />
        <PartySelect label="Bên giao" value={d.benGiao} options={options} onChange={(v) => set({ benGiao: v })} />
        <PartySelect label="Bên nhận" value={d.benNhan} options={options} onChange={(v) => set({ benNhan: v })} />
        <TextInput label="Vị trí, hạng mục" value={d.viTri} maxLength={500} onChange={(e) => set({ viTri: e.target.value })} />
        <TextArea label="Lý do bàn giao" rows={2} maxLength={2000} value={d.lyDo} onChange={(e) => set({ lyDo: e.target.value })} />
        <TextArea label="Ghi chú" rows={2} maxLength={2000} value={d.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      </Card>
      <Card title="Khối lượng" actions={<Button variant="phu" small onClick={() => set({ dong: [...d.dong, emptyLine()] })}>Thêm dòng khối lượng</Button>}>
        {contractId ? (
          <p className="ui-chu-phu ui-chu-nho">Chọn dòng BOQ của hợp đồng giao thầu bên giao: khối lượng giao máy chủ lấy theo phiên bản hiệu lực của hợp đồng, không nhập tay.</p>
        ) : (
          <p className="ui-chu-phu ui-chu-nho">Bên giao là tổ đội: ghi nội dung công việc, khối lượng giao (nếu có) và khối lượng đã làm.</p>
        )}
        <p className="ui-chu-phu ui-chu-nho">Khối lượng còn lại và cảnh báo vượt do máy chủ tính khi lưu.</p>
        {d.dong.map((l, i) => {
          const n = i + 1;
          const byBoq = Boolean(contractId && l.dongBoqLineKey);
          return (
            <FormSection key={i} title={`Dòng ${n}`}>
              {contractId && (
                <SelectInput
                  label={`Dòng BOQ — dòng ${n}`}
                  value={l.dongBoqLineKey}
                  onChange={(e) => {
                    const pick = (boq.data ?? []).find((b) => b.lineKey === e.target.value);
                    setLine(i, { dongBoqLineKey: e.target.value, noiDung: pick ? '' : l.noiDung, donVi: pick ? '' : l.donVi, khoiLuongGiao: '' });
                  }}
                >
                  <option value="">Nhập tay (không theo BOQ)</option>
                  {(boq.data ?? []).map((b) => (
                    <option key={b.lineKey} value={b.lineKey}>
                      {[b.code, b.description].filter(Boolean).join(' — ')} ({formatQuantity(b.quantity)} {b.unit ?? ''})
                    </option>
                  ))}
                </SelectInput>
              )}
              <TextInput label={`Nội dung công việc — dòng ${n}`} value={l.noiDung} maxLength={500} hint={byBoq ? 'Để trống = lấy theo dòng BOQ.' : undefined} onChange={(e) => setLine(i, { noiDung: e.target.value })} />
              <TextInput label={`Đơn vị — dòng ${n}`} value={l.donVi} maxLength={50} onChange={(e) => setLine(i, { donVi: e.target.value })} />
              {!byBoq && <TextInput label={`Khối lượng giao — dòng ${n}`} inputMode="decimal" value={l.khoiLuongGiao} hint="Có thể bỏ trống." onChange={(e) => setLine(i, { khoiLuongGiao: e.target.value })} />}
              <TextInput label={`Khối lượng đã làm — dòng ${n}`} required inputMode="decimal" value={l.khoiLuongDaLam} hint="Tối đa 4 chữ số lẻ." onChange={(e) => setLine(i, { khoiLuongDaLam: e.target.value })} />
              <TextInput label={`Ghi chú — dòng ${n}`} value={l.ghiChu} maxLength={1000} onChange={(e) => setLine(i, { ghiChu: e.target.value })} />
              {d.dong.length > 1 && (
                <Button variant="phu" small onClick={() => set({ dong: d.dong.filter((_, k) => k !== i) })}>
                  Bỏ dòng {n}
                </Button>
              )}
            </FormSection>
          );
        })}
      </Card>
      <Card title="Vật tư, thiết bị để lại" actions={<Button variant="phu" small onClick={() => set({ vatTuThietBi: [...d.vatTuThietBi, emptyItem()] })}>Thêm vật tư, thiết bị</Button>}>
        {d.vatTuThietBi.length === 0 && <p className="ui-chu-phu">Không có vật tư, thiết bị để lại.</p>}
        {d.vatTuThietBi.map((it, i) => {
          const n = i + 1;
          return (
            <FormSection key={i} title={`Vật tư, thiết bị ${n}`}>
              <SelectInput label={`Loại — mục ${n}`} value={it.loai} onChange={(e) => setItem(i, { loai: e.target.value as ItemDraft['loai'] })}>
                {Object.entries(ITEM_KIND_LABELS).map(([code, text]) => (
                  <option key={code} value={code}>
                    {text}
                  </option>
                ))}
              </SelectInput>
              <TextInput label={`Tên — mục ${n}`} required value={it.ten} maxLength={300} onChange={(e) => setItem(i, { ten: e.target.value })} />
              <TextInput label={`Đơn vị — mục ${n}`} value={it.donVi} maxLength={50} onChange={(e) => setItem(i, { donVi: e.target.value })} />
              <TextInput label={`Số lượng — mục ${n}`} required inputMode="decimal" value={it.soLuong} onChange={(e) => setItem(i, { soLuong: e.target.value })} />
              <TextInput label={`Tình trạng — mục ${n}`} value={it.tinhTrang} maxLength={500} onChange={(e) => setItem(i, { tinhTrang: e.target.value })} />
              <Button variant="phu" small onClick={() => set({ vatTuThietBi: d.vatTuThietBi.filter((_, k) => k !== i) })}>
                Bỏ mục {n}
              </Button>
            </FormSection>
          );
        })}
      </Card>
      <p className="ui-chu-phu ui-chu-nho">Ảnh hiện trường đính kèm sau khi lưu biên bản.</p>
      <FormActions>
        <ActionButton action={save} onDone={(r) => onSaved((r as HandoverDetail).id)}>
          Lưu biên bản
        </ActionButton>
        <Button variant="phu" onClick={onCancel}>
          Hủy bỏ thay đổi
        </Button>
      </FormActions>
    </form>
  );
}

function PartySelect({ label, value, options, onChange }: { label: string; value: string; options: PartyOption[]; onChange: (v: string) => void }) {
  // Biên bản cũ có thể trỏ tới tổ đội đã ngừng dùng: vẫn giữ lựa chọn đang có.
  const list = value && !options.some((o) => o.value === value) ? [{ value, label: 'Bên đang chọn' }, ...options] : options;
  return (
    <SelectInput label={label} required value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Chọn tổ đội hoặc hợp đồng giao thầu —</option>
      {list.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </SelectInput>
  );
}

// ------------------------------------------------------------ Xem, luồng, in

function HandoverView({ id, projectId, onBack }: { id: string; projectId: string; onBack: () => void }) {
  const state = useLoad(() => api.get<HandoverDetail>(`/ban-giao-do-dang/${id}`), [id]);
  const [editing, setEditing] = useState(false);
  useEffect(() => setEditing(false), [id]);
  if (editing && state.data) {
    return (
      <HandoverForm
        projectId={projectId}
        id={id}
        initial={draftOf(state.data)}
        onCancel={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          state.reload();
        }}
      />
    );
  }
  return (
    <>
      <div className="ui-thanh ui-khong-in">
        <Button variant="phu" onClick={onBack}>
          ← Về danh sách biên bản
        </Button>
      </div>
      <Status state={state}>{(d) => <HandoverBody d={d} reload={state.reload} onEdit={() => setEditing(true)} />}</Status>
    </>
  );
}

type DialogKind = 'GIAO' | 'NHAN' | 'tra-lai' | 'huy';

function HandoverBody({ d, reload, onEdit }: { d: HandoverDetail; reload: () => void; onEdit: () => void }) {
  const [dialog, setDialog] = useState<DialogKind | null>(null);
  const t = d.thaoTac;
  const done = () => {
    setDialog(null);
    reload();
  };
  return (
    <>
      <div className="ui-khong-in">
        <p>
          <StatusBadge tone={STATUS_TONES[d.trangThai] ?? 'nhap'}>{STATUS_LABELS[d.trangThai] ?? d.trangThai}</StatusBadge>{' '}
          <TrailLink loai="ban-giao-do-dang" id={d.id} />{' '}
          {d.khoa && <span className="ui-chu-phu">Biên bản đã khóa, không sửa được.</span>}
        </p>
        {d.lyDoTraLai && d.trangThai === 'NHAP' && (
          <Notice tone="loi" title="Biên bản bị trả lại:">
            {d.lyDoTraLai}
          </Notice>
        )}
        {d.lyDoHuy && d.trangThai === 'HUY' && (
          <Notice tone="loi" title="Lý do hủy:">
            {d.lyDoHuy}
          </Notice>
        )}
        {d.canhBao.length > 0 && (
          <Notice tone="cho" title="Cảnh báo (không chặn — có thể có phụ lục, phát sinh chưa vào hợp đồng):">
            {d.canhBao.join(' ')}
          </Notice>
        )}
        {d.trangThai === 'NHAP' && d.soAnh < d.soAnhToiThieuKhiTrinh && (
          <Notice tone="cho" passive>
            Cần ít nhất {d.soAnhToiThieuKhiTrinh} ảnh hiện trường trước khi trình (đang có {d.soAnh}).
          </Notice>
        )}
      </div>
      <PrintSheet d={d} />
      <div className="ui-khong-in">
        <Files title="Ảnh hiện trường của biên bản" entityType="WipHandover" entityId={d.id} canAdd={!d.khoa && (t.sua || t.huy)} addLabel="Chọn ảnh hiện trường" onChange={reload} />
      </div>
      <FormActions>
        {t.sua && (
          <Button variant="phu" onClick={onEdit}>
            Sửa biên bản
          </Button>
        )}
        {t.trinh && (
          <ActionButton action={() => api.post(`/ban-giao-do-dang/${d.id}/trinh`, {})} onDone={reload} confirm="Trình biên bản để hai bên xác nhận? Sau khi trình không sửa được, trừ khi bị trả lại.">
            Trình
          </ActionButton>
        )}
        {t.xacNhanBenGiao && <Button onClick={() => setDialog('GIAO')}>Xác nhận bên giao</Button>}
        {t.xacNhanBenNhan && <Button onClick={() => setDialog('NHAN')}>Xác nhận bên nhận</Button>}
        {t.traLai && (
          <Button variant="phu" onClick={() => setDialog('tra-lai')}>
            Trả lại
          </Button>
        )}
        {t.huy && (
          <Button variant="phu" onClick={() => setDialog('huy')}>
            Hủy biên bản
          </Button>
        )}
        <Button variant="phu" onClick={() => window.print()}>
          In biên bản
        </Button>
      </FormActions>
      {(dialog === 'GIAO' || dialog === 'NHAN') && <ConfirmDialog id={d.id} ben={dialog} party={dialog === 'GIAO' ? d.benGiao?.ten : d.benNhan?.ten} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'tra-lai' && <ReasonDialog title="Trả lại biên bản" label="Lý do trả lại" submit="Trả lại" action={(lyDo) => api.post(`/ban-giao-do-dang/${d.id}/tra-lai`, { lyDo })} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'huy' && <ReasonDialog title="Hủy biên bản" label="Lý do hủy" submit="Hủy biên bản" action={(lyDo) => api.post(`/ban-giao-do-dang/${d.id}/huy`, { lyDo })} onClose={() => setDialog(null)} onDone={done} />}
    </>
  );
}

/** Nội dung biên bản (cũng là bản in). Tiêu đề, câu cuối theo cấu hình; mẫu CHUA-DOI-CHIEU. Không có đơn giá, tiền. */
function PrintSheet({ d }: { d: HandoverDetail }) {
  return (
    <Card title={`${d.tieuDe} — số ${d.so}`}>
      <p>
        Ngày bàn giao: <strong>{formatDate(d.ngayBanGiao)}</strong>
        {d.viTri && <> · Vị trí, hạng mục: {d.viTri}</>}
      </p>
      <p>
        Bên giao: <strong>{d.benGiao?.ten ?? '—'}</strong>
        <br />
        Bên nhận: <strong>{d.benNhan?.ten ?? '—'}</strong>
      </p>
      {d.lyDo && <p>Lý do bàn giao: {d.lyDo}</p>}
      <Table aria-label="Khối lượng bàn giao">
        <thead>
          <tr>
            <th>TT</th>
            <th>Nội dung công việc</th>
            <th>Đơn vị</th>
            <th className="num">Khối lượng giao</th>
            <th className="num">Đã làm</th>
            <th className="num">Còn lại</th>
          </tr>
        </thead>
        <tbody>
          {d.dong.map((l, i) => (
            <tr key={l.id}>
              <td>{i + 1}</td>
              <td className="ui-cot-rong">
                {l.noiDung}
                {l.ghiChu && <div className="ui-chu-phu ui-chu-nho">{l.ghiChu}</div>}
              </td>
              <td>{l.donVi ?? ''}</td>
              <td className="num">{l.khoiLuongGiao === null ? '—' : formatQuantity(l.khoiLuongGiao)}</td>
              <td className="num">{formatQuantity(l.khoiLuongDaLam)}</td>
              <td className="num">
                {l.khoiLuongConLai === null ? '—' : formatQuantity(l.khoiLuongConLai)}
                {l.vuot && (
                  <div>
                    <StatusBadge tone="cho">Vượt khối lượng giao</StatusBadge>
                  </div>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <h3>Vật tư, thiết bị để lại</h3>
      {d.vatTuThietBi.length === 0 ? (
        <p className="ui-chu-phu">Không có.</p>
      ) : (
        <Table aria-label="Vật tư, thiết bị để lại">
          <thead>
            <tr>
              <th>TT</th>
              <th>Loại</th>
              <th>Tên</th>
              <th>Đơn vị</th>
              <th className="num">Số lượng</th>
              <th>Tình trạng</th>
            </tr>
          </thead>
          <tbody>
            {d.vatTuThietBi.map((it, i) => (
              <tr key={it.id}>
                <td>{i + 1}</td>
                <td>{ITEM_KIND_LABELS[it.loai] ?? it.loai}</td>
                <td className="ui-cot-rong">{it.ten}</td>
                <td>{it.donVi ?? ''}</td>
                <td className="num">{formatQuantity(it.soLuong)}</td>
                <td>{it.tinhTrang ?? ''}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {d.ghiChu && <p>Ghi chú: {d.ghiChu}</p>}
      <p>Số ảnh hiện trường kèm theo: {d.soAnh}.</p>
      {d.cauCuoi && <p>{d.cauCuoi}</p>}
      <ul className="ui-ds-chu-ky" aria-label="Xác nhận của hai bên">
        <li>
          <strong>Đại diện bên giao</strong>
          <div>{d.xacNhanBenGiao ? `${d.xacNhanBenGiao.nguoiDaiDien} — đã xác nhận ${formatDate(d.xacNhanBenGiao.luc)}` : 'Chưa xác nhận'}</div>
        </li>
        <li>
          <strong>Đại diện bên nhận</strong>
          <div>{d.xacNhanBenNhan ? `${d.xacNhanBenNhan.nguoiDaiDien} — đã xác nhận ${formatDate(d.xacNhanBenNhan.luc)}` : 'Chưa xác nhận'}</div>
        </li>
      </ul>
      <p className="ui-chu-phu ui-chu-nho">Mẫu biên bản theo cấu hình của công ty, chưa đối chiếu với mẫu chính thức ({d.trangThaiMau}).</p>
    </Card>
  );
}

function ConfirmDialog({ id, ben, party, onClose, onDone }: { id: string; ben: 'GIAO' | 'NHAN'; party: string | undefined; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState('');
  const title = ben === 'GIAO' ? 'Xác nhận bên giao' : 'Xác nhận bên nhận';
  return (
    <Dialog open title={title} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
        <p className="ui-chu-phu">
          Ghi nhận {ben === 'GIAO' ? 'bên giao' : 'bên nhận'} ({party ?? '—'}) đã đồng ý biên bản. Hai bên phải do hai người khác nhau ghi nhận; đủ hai bên thì biên bản khóa.
        </p>
        <TextInput label="Tên người đại diện của bên" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        <FormActions>
          <ActionButton
            action={async () => {
              if (!name.trim()) throw new Error('Phải ghi tên người đại diện của bên.');
              return api.post(`/ban-giao-do-dang/${id}/xac-nhan`, { ben, nguoiDaiDien: name.trim() });
            }}
            onDone={onDone}
          >
            Ghi nhận xác nhận
          </ActionButton>
          <Button variant="phu" onClick={onClose}>
            Đóng
          </Button>
        </FormActions>
      </form>
    </Dialog>
  );
}

function ReasonDialog({ title, label, submit, action, onClose, onDone }: { title: string; label: string; submit: string; action: (reason: string) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <Dialog open title={title} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
        <TextArea label={label} required rows={3} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
        <FormActions>
          <ActionButton
            action={async () => {
              if (!reason.trim()) throw new Error(`Phải ghi ${label.toLowerCase()}.`);
              return action(reason.trim());
            }}
            onDone={onDone}
          >
            {submit}
          </ActionButton>
          <Button variant="phu" onClick={onClose}>
            Đóng
          </Button>
        </FormActions>
      </form>
    </Dialog>
  );
}

// ------------------------------------------------------------ Quản trị → Bàn giao dở dang

export function WipHandoverAdminTab() {
  const state = useLoad(() => api.get<HandoverConfig>('/cau-hinh/ban-giao-do-dang'), []);
  return <Status state={state}>{(c) => <ConfigForm c={c} onSaved={state.reload} />}</Status>;
}

function ConfigForm({ c, onSaved }: { c: HandoverConfig; onSaved: () => void }) {
  const [tieuDe, setTieuDe] = useState(c.tieuDe);
  const [soAnh, setSoAnh] = useState(String(c.soAnhToiThieuKhiTrinh));
  const [cauCuoi, setCauCuoi] = useState(c.cauCuoi);
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Mẫu biên bản bàn giao dở dang">
      <Notice tone="cho" passive>
        Mẫu chưa đối chiếu với mẫu chính thức của 368 ({c.trangThaiMau}). Sửa tiêu đề, câu cuối khi có mẫu.
      </Notice>
      <form onSubmit={(e) => e.preventDefault()} aria-label="Cấu hình biên bản bàn giao dở dang">
        <TextInput label="Tiêu đề biên bản" required maxLength={200} value={tieuDe} hint={`Mặc định: ${c.macDinh.tieuDe}`} onChange={(e) => setTieuDe(e.target.value)} />
        <TextInput label="Số ảnh tối thiểu khi trình" required inputMode="numeric" value={soAnh} hint={`Mặc định: ${c.macDinh.soAnhToiThieuKhiTrinh}. Từ 0 đến 50.`} onChange={(e) => setSoAnh(e.target.value)} />
        <TextArea label="Câu cuối biên bản" rows={3} maxLength={2000} value={cauCuoi} onChange={(e) => setCauCuoi(e.target.value)} />
        <FormActions>
          <ActionButton
            action={async () => {
              setSaved(false);
              const n = soAnh.trim();
              if (!/^\d+$/.test(n) || Number(n) > 50) throw new Error('Số ảnh tối thiểu phải là số nguyên từ 0 đến 50.');
              return api.put('/cau-hinh/ban-giao-do-dang', { tieuDe: tieuDe.trim(), soAnhToiThieuKhiTrinh: Number(n), cauCuoi: cauCuoi.trim() });
            }}
            onDone={() => {
              setSaved(true);
              onSaved();
            }}
          >
            Lưu cấu hình
          </ActionButton>
        </FormActions>
        {saved && <p role="status">Đã lưu cấu hình.</p>}
      </form>
    </Card>
  );
}
