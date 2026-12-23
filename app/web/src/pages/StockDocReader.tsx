// M22-8 (docs/55 mục 4.6, 6.3; PL-10, PL-16, PL-17 — CHUA-DOI-CHIEU): thẻ "Đọc phiếu" trong Vật tư kho.
// Chụp nhiều trang hoặc tải ảnh/PDF → danh sách lần đọc → màn hình kiểm (ảnh có khoanh vùng, ô tô màu theo độ tin cậy, chọn vật tư, đơn mua,
// cảnh báo) → "Tạo phiếu nhập nháp" / "Tạo hóa đơn nháp" / "Bỏ qua". AI chỉ ĐỀ XUẤT: không ghi sổ, không duyệt; thủ kho xác nhận số lượng thực nhận.
// Giao diện không tự trích trường, không tự tính tiền, không tự ghép: mọi giá trị và độ tin cậy do máy chủ trả. Giá do máy chủ che với người không có KHO_XEM_GIA.
// M22-9b (docs/58 mục H; PL-17, PL-18): phiếu đề nghị vật tư bằng giấy — nút "Chụp phiếu đề nghị" trong thẻ Đề xuất (ẩn khi
// `kha-dung?loai=DE_NGHI_VAT_TU` trả khaDung=false), cùng màn hình kiểm với các cột của đề xuất (vật tư, đơn vị, số lượng, ngày cần,
// hạng mục, dòng BOQ, ghi chú; ô đỏ phải chọn lại), nút "Tạo đề xuất nháp" (chỉ nháp: không gửi, không duyệt).
import { Camera, FileUp, ScanText } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../api';
import { AuthImage } from '../camera/AuthImage';
import { ActionButton, canDo, errorText, Status, useLoad, type Loaded, type Me } from '../components/common';
import { Button, Card, CheckInput, DateInput, EmptyState, Notice, PagedDataTable, SelectInput, StatusBadge, TextArea, TextInput, type Column } from '../components/ui';
import { flattenWbs, type WbsNode } from '../diary/model';
import { href } from '../router';
import {
  boxStyle, CONFIDENCE_CLASS, CONFIDENCE_LABELS, confidencePercent, DOC_FIELD_LABELS, DOC_FIELD_ORDER, DOC_KIND_LABELS, DOC_PRICE_FIELDS, DOC_STATUS_LABELS, DOC_STATUS_TONE, DOC_STATUSES,
  docReviewPath, emptyDocEdits, formatDocTime, needsAttention, REQUISITION_KIND, requisitionScanPath, toReviewPayload, unresolvedRedCells,
  type ConfidenceColor, type DocAvailability, type DocCell, type DocDetail, type DocEdits, type DocKind, type DocLine, type DocLineKey, type DocListRow, type DocStatus,
} from '../stock/doc-reader';
import type { Material, PurchaseOrderHeader, Supplier, Warehouse } from '../stock/model';
import { goTo } from './CreateForms';
import { BoqContractSelect, BoqLineSelect, useBoqChoices } from './StockBoq';

// M22-9: phiếu đề nghị vật tư đọc ở thẻ Đề xuất (nút "Chụp phiếu đề nghị"), không chọn ở màn hình Đọc phiếu giao hàng – hóa đơn.
const KIND_CODES = (Object.keys(DOC_KIND_LABELS) as DocKind[]).filter((k) => k !== 'DE_NGHI_VAT_TU');

export function DocReaderTab({ projectId, extractionId }: { projectId: string; extractionId: string | null }) {
  if (extractionId) return <ReviewScreen projectId={projectId} id={extractionId} />;
  return <DocReaderList projectId={projectId} />;
}

// ---------------------------------------------------------------- Danh sách lần đọc và gửi ảnh

function DocReaderList({ projectId }: { projectId: string }) {
  const [status, setStatus] = useState<'' | DocStatus>('');
  const available = useLoad(() => api.get<DocAvailability>(`/du-an/${projectId}/doc-phieu/kha-dung`), [projectId]);
  const list = useLoad(() => api.get<DocListRow[]>(`/du-an/${projectId}/doc-phieu${status ? `?trangThai=${status}` : ''}`), [projectId, status]);
  const columns: Column<DocListRow>[] = [
    { key: 'ngay', header: 'Gửi lúc', render: (r) => formatDocTime(r.taoLuc) },
    { key: 'loai', header: 'Loại', render: (r) => DOC_KIND_LABELS[r.loai] },
    { key: 'so', header: 'Số phiếu', render: (r) => r.soChungTu ?? '—' },
    { key: 'ncc', header: 'Nhà cung cấp', wide: true, render: (r) => r.nhaCungCap ?? '—' },
    { key: 'tr', header: 'Số trang', numeric: true, render: (r) => r.soTrang },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (r) => r.soDong },
    { key: 'cb', header: 'Cảnh báo', numeric: true, render: (r) => r.soCanhBao },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={DOC_STATUS_TONE[r.trangThai]}>{DOC_STATUS_LABELS[r.trangThai]}</StatusBadge> },
    { key: 'mo', header: '', render: (r) => <a href={href(docReviewPath(projectId, r.loai, r.id))}>{r.trangThai === 'CHO_KIEM' ? 'Kiểm' : 'Xem'}</a> },
  ];
  return (
    <>
      <Status state={available}>
        {(a) =>
          a.khaDung ? (
            <UploadCard projectId={projectId} availability={a} onDone={() => list.reload()} texts={DELIVERY_TEXTS} />
          ) : (
            <Notice tone="cho" title="Chưa đọc phiếu được.">
              {a.lyDo.join(' ')}
            </Notice>
          )
        }
      </Status>
      <Card title="Các lần đọc phiếu">
        <div className="ui-thanh ui-thanh-khung">
          <SelectInput label="Trạng thái" value={status} onChange={(e) => setStatus(e.target.value as '' | DocStatus)}>
            <option value="">Tất cả</option>
            {DOC_STATUSES.map((s) => (
              <option key={s} value={s}>
                {DOC_STATUS_LABELS[s]}
              </option>
            ))}
          </SelectInput>
        </div>
        <Status state={list}>
          {(rows) => (
            <PagedDataTable
              caption="Các lần đọc phiếu"
              columns={columns}
              rows={rows}
              rowKey={(r) => r.id}
              resetKey={status}
              empty={{ title: 'Chưa có lần đọc phiếu nào.', hint: 'Chụp hoặc tải ảnh phiếu giao hàng, phiếu cân, hóa đơn lên để máy đọc giúp.' }}
            />
          )}
        </Status>
      </Card>
    </>
  );
}

interface UploadTexts {
  title: string;
  intro: string;
  shoot: string;
  pick: string;
  /** Loại cố định (phiếu đề nghị vật tư); không có thì người gửi chọn loại nếu biết. */
  kind: DocKind | null;
}
const DELIVERY_TEXTS: UploadTexts = {
  title: 'Đọc phiếu',
  intro: 'Máy chỉ đọc giúp và đề xuất; người kiểm sửa rồi mới tạo phiếu nhập nháp hoặc hóa đơn nháp.',
  shoot: 'Chụp phiếu để đọc',
  pick: 'Tải ảnh/PDF phiếu',
  kind: null,
};
const REQUISITION_TEXTS: UploadTexts = {
  title: 'Chụp phiếu đề nghị vật tư',
  intro: 'Phiếu đề nghị viết tay hoặc in của công trường: máy đọc giúp, người kiểm chọn lại các ô đỏ rồi mới tạo đề xuất vật tư nháp (chưa gửi, chưa duyệt).',
  shoot: 'Chụp phiếu đề nghị',
  pick: 'Tải ảnh/PDF phiếu đề nghị',
  kind: REQUISITION_KIND,
};

/** Chụp nhiều trang (điện thoại) hoặc tải ảnh/PDF; gửi một lần cho cả các trang của một chứng từ. */
function UploadCard({ projectId, availability, onDone, texts }: { projectId: string; availability: DocAvailability; onDone: () => void; texts: UploadTexts }) {
  const [files, setFiles] = useState<File[]>([]);
  const [chosenKind, setKind] = useState<DocKind>('CHUA_RO');
  const kind = texts.kind ?? chosenKind;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shoot = useRef<HTMLInputElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const add = (list: FileList | null) => {
    if (list?.length) setFiles((current) => [...current, ...Array.from(list)]);
  };
  const tooMany = files.length > availability.soTrangToiDa;
  const tooBig = files.find((f) => f.size > availability.kichThuocToiDaMB * 1024 * 1024);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      for (const f of files) form.append('tep', f, f.name);
      if (kind !== 'CHUA_RO') form.append('loai', kind);
      const result = await api.upload<DocDetail>(`/du-an/${projectId}/doc-phieu`, form);
      setFiles([]);
      onDone();
      window.location.hash = `#/${docReviewPath(projectId, kind, result.id)}`;
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={texts.title}>
      <p className="dp-chu-tin">
        {texts.intro} Tối đa {availability.soTrangToiDa} trang, mỗi tệp tối đa {availability.kichThuocToiDaMB} MB.
      </p>
      {availability.ghiChu.map((n) => (
        <Notice key={n} tone="tin" passive>
          {n}
        </Notice>
      ))}
      <div className="ui-thanh">
        {texts.kind === null && (
          <SelectInput label="Loại chứng từ (nếu biết)" value={kind} onChange={(e) => setKind(e.target.value as DocKind)}>
            {KIND_CODES.map((k) => (
              <option key={k} value={k}>
                {DOC_KIND_LABELS[k]}
              </option>
            ))}
          </SelectInput>
        )}
        <input ref={shoot} type="file" accept="image/*" capture="environment" hidden aria-label="Chụp trang phiếu" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        <input ref={pick} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple hidden aria-label="Chọn ảnh hoặc PDF phiếu" onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
        <Button variant="phu" icon={<Camera size={16} />} onClick={() => shoot.current?.click()}>
          {texts.shoot}
        </Button>
        <Button variant="phu" icon={<FileUp size={16} />} onClick={() => pick.current?.click()}>
          {texts.pick}
        </Button>
      </div>
      {files.length > 0 && (
        <>
          <p>
            <strong>{files.length} trang</strong> sẽ gửi đọc (theo thứ tự đã chọn):
          </p>
          <ol className="dp-tai-ds">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`}>
                {f.name}{' '}
                <Button variant="chu" small onClick={() => setFiles((current) => current.filter((_, j) => j !== i))}>
                  Bỏ trang này
                </Button>
              </li>
            ))}
          </ol>
          {tooMany && <Notice tone="loi">Quá {availability.soTrangToiDa} trang cho một lần đọc.</Notice>}
          {tooBig && <Notice tone="loi">Tệp "{tooBig.name}" lớn hơn {availability.kichThuocToiDaMB} MB.</Notice>}
          <div className="ui-thanh">
            <Button icon={<ScanText size={16} />} disabled={busy || tooMany || !!tooBig} onClick={send}>
              {busy ? 'Đang đọc…' : 'Đọc phiếu'}
            </Button>
            <Button variant="chu" disabled={busy} onClick={() => setFiles([])}>
              Xóa hết
            </Button>
          </div>
        </>
      )}
      {error && <Notice tone="loi">{error}</Notice>}
    </Card>
  );
}

// ---------------------------------------------------------------- Màn hình kiểm

function ReviewScreen({ projectId, id, back = { path: `du-an/${projectId}/kho/doc-phieu`, label: '← Các lần đọc phiếu' } }: { projectId: string; id: string; back?: { path: string; label: string } }) {
  const detail = useLoad(() => api.get<DocDetail>(`/doc-phieu/${id}`), [id]);
  return (
    <>
      <p>
        <a href={href(back.path)}>{back.label}</a>
      </p>
      <Status state={detail}>{(d) => <ReviewBody key={`${d.id}-${d.trangThai}`} projectId={projectId} detail={d} state={detail} />}</Status>
    </>
  );
}

const cellClass = (color: ConfidenceColor | undefined | null) => `dp-o ${color ? CONFIDENCE_CLASS[color] : ''}`;
const cellHint = (cell: DocCell | null | undefined) => (cell ? `${CONFIDENCE_LABELS[cell.mau]} (${confidencePercent(cell.doTinCay)})` : undefined);

function ReviewBody({ projectId, detail, state }: { projectId: string; detail: DocDetail; state: Loaded<DocDetail> }) {
  const [edits, setEdits] = useState<DocEdits>(emptyDocEdits());
  const [selected, setSelected] = useState<number | null>(null);
  const [zoom, setZoom] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [skipReason, setSkipReason] = useState('');
  const editable = detail.trangThai === 'CHO_KIEM';
  const isRequisition = detail.loai === REQUISITION_KIND;
  // Phiếu đề nghị vật tư không có nhà cung cấp, đơn mua, kho: không tải các danh sách đó.
  const suppliers = useLoad(() => (isRequisition ? Promise.resolve([] as Supplier[]) : api.get<Supplier[]>('/nha-cung-cap').catch(() => [] as Supplier[])), [isRequisition]);
  const orders = useLoad(() => (isRequisition ? Promise.resolve([] as PurchaseOrderHeader[]) : api.get<PurchaseOrderHeader[]>(`/du-an/${projectId}/don-mua`).catch(() => [] as PurchaseOrderHeader[])), [projectId, isRequisition]);
  const materials = useLoad(() => api.get<Material[]>('/vat-tu').catch(() => [] as Material[]), []);
  const warehouses = useLoad(() => (isRequisition ? Promise.resolve([] as Warehouse[]) : api.get<Warehouse[]>(`/kho?projectId=${projectId}`).catch(() => [] as Warehouse[])), [projectId, isRequisition]);
  const payload = toReviewPayload(detail, edits);
  const attention = needsAttention(detail);
  const canSeePrice = Object.keys(detail.truong).some((k) => DOC_PRICE_FIELDS.includes(k)) || detail.dong.some((l) => l.donGia !== null || l.thanhTien !== null);
  const lineOf = (key: number): DocLine | null => detail.dong.find((l) => l.khoi === key) ?? null;
  const setLine = (lineId: string, key: DocLineKey, value: string | null) =>
    setEdits((e) => ({ ...e, dong: { ...e.dong, [lineId]: { ...e.dong[lineId], [key]: value } } }));
  const value = (lineId: string, key: DocLineKey, original: string | null | undefined) => (edits.dong[lineId]?.[key] !== undefined ? edits.dong[lineId][key] ?? '' : original ?? '');
  const save = async () => {
    if (payload) await api.put(`/doc-phieu/${detail.id}`, payload);
    setEdits(emptyDocEdits());
    state.reload();
  };
  const pages = Array.from({ length: detail.soTrang }, (_, i) => i + 1);
  const approvedOrders = (orders.data ?? []).filter((o) => o.trangThai === 'DA_DUYET');
  const chosenSupplier = edits.nhaCungCapId !== undefined ? edits.nhaCungCapId : detail.nhaCungCapId;
  const orderOptions = approvedOrders.filter((o) => !chosenSupplier || o.nhaCungCapId === chosenSupplier);

  return (
    <>
      <Card
        title={`${DOC_KIND_LABELS[detail.loai]} — ${DOC_STATUS_LABELS[detail.trangThai]}`}
        actions={<StatusBadge tone={DOC_STATUS_TONE[detail.trangThai]}>{DOC_STATUS_LABELS[detail.trangThai]}</StatusBadge>}
      >
        <p className="dp-chu-tin">
          Gửi lúc {formatDocTime(detail.taoLuc)} · {detail.soTrang} trang · đọc bằng "{detail.nhaCungCapDoc.ma}"{detail.nhaCungCapDoc.goiRaNgoai ? ' (dịch vụ ngoài công ty)' : ' (trong hệ thống công ty)'}
        </p>
        {detail.loi && <Notice tone="loi">{detail.loi}</Notice>}
        {detail.luuY.map((n) => (
          <Notice key={n} tone="tin" passive>
            {n}
          </Notice>
        ))}
        {editable && (
          <Notice tone={attention.do > 0 ? 'cho' : 'tin'} passive>
            Ô tô màu theo độ tin cậy của máy đọc: xanh là cao, vàng nên kiểm lại, đỏ là thấp. Hiện có {attention.do} ô đỏ, {attention.vang} ô vàng. Máy chỉ đề xuất — người kiểm chịu trách nhiệm số liệu.
          </Notice>
        )}
        {detail.phieuNhapId && (
          <p>
            Đã tạo <a href={href(`phieu-kho/${detail.phieuNhapId}`)}>phiếu nhập nháp</a> (chưa ghi sổ).
          </p>
        )}
        {detail.hoaDonId && (
          <p>
            Đã tạo hóa đơn nhà cung cấp, xem ở thẻ <a href={href(`du-an/${projectId}/kho/hoa-don/${detail.hoaDonId}`)}>Đối chiếu ba chiều</a>.
          </p>
        )}
        {detail.deXuatId && (
          <p>
            Đã tạo <a href={href(`du-an/${projectId}/kho/de-xuat/${detail.deXuatId}`)}>đề xuất vật tư nháp</a> (chưa gửi, chưa duyệt).
          </p>
        )}
      </Card>

      {detail.canhBao.length > 0 && (
        <Card title="Cảnh báo (không chặn việc lưu)" tone="cho">
          <ul className="ui-canh-bao">
            {detail.canhBao.map((w, i) => (
              <li key={`${w.ma}-${i}`}>
                <strong>{w.ma}:</strong> {w.noiDung}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="dp-kiem">
        <div className="dp-kiem-anh">
          <div className="ui-thanh">
            <Button variant="phu" small onClick={() => setZoom((z) => !z)} aria-pressed={zoom}>
              {zoom ? 'Thu nhỏ ảnh' : 'Phóng to ảnh'}
            </Button>
          </div>
          {detail.tep.length === 0 && <EmptyState title="Không có tệp ảnh." />}
          {detail.tep.map((f) => (
            <figure key={f.id} className={`dp-trang${zoom ? ' dp-trang-phong' : ''}`}>
              {f.loaiTep === 'application/pdf' ? (
                <p className="dp-chu-tin">Tệp PDF "{f.tenTep}" (trang {f.trang}); vùng khoanh chỉ hiện trên ảnh.</p>
              ) : (
                <div className="dp-anh-goi">
                  <AuthImage attachmentId={f.id} alt={`Trang ${f.trang} của phiếu`} className="" />
                  {detail.khoiChu
                    .filter((b) => b.trang === f.trang && boxStyle(b.khung) && (b.mau !== 'XANH' || selected === b.khoi))
                    .map((b) => (
                      <span key={b.khoi} className={`dp-khung ${CONFIDENCE_CLASS[b.mau]}${selected === b.khoi ? ' dp-chon' : ''}`} style={boxStyle(b.khung)!} data-khoi={b.khoi} title={`${b.chu} — ${confidencePercent(b.doTinCay)}`} />
                    ))}
                </div>
              )}
              <figcaption className="dp-chu-tin">
                Trang {f.trang}: {f.tenTep}
              </figcaption>
            </figure>
          ))}
          {selected !== null && detail.khoiChu[selected] && (
            <Notice tone="tin" passive>
              Chữ máy đọc được: "{detail.khoiChu[selected].chu}" ({confidencePercent(detail.khoiChu[selected].doTinCay)}).
            </Notice>
          )}
        </div>

        {isRequisition ? (
          <RequisitionReviewColumn projectId={projectId} detail={detail} edits={edits} setEdits={setEdits} setLine={setLine} value={value} setSelected={setSelected} materials={materials.data ?? []} save={save} payload={payload} state={state} />
        ) : (
        <div>
          <Card title="Thông tin chung">
            <div className="ui-luoi-o">
              <SelectInput label="Loại chứng từ" disabled={!editable} value={edits.loai ?? detail.loai} onChange={(e) => setEdits((x) => ({ ...x, loai: e.target.value as DocKind }))}>
                {KIND_CODES.map((k) => (
                  <option key={k} value={k}>
                    {DOC_KIND_LABELS[k]}
                  </option>
                ))}
              </SelectInput>
              <SelectInput label="Nhà cung cấp" disabled={!editable} value={chosenSupplier ?? ''} onChange={(e) => setEdits((x) => ({ ...x, nhaCungCapId: e.target.value || null, donMuaId: null }))}>
                <option value="">— chưa chọn —</option>
                {(suppliers.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.ma} — {s.ten}
                  </option>
                ))}
              </SelectInput>
              <SelectInput label="Đơn mua" disabled={!editable} value={(edits.donMuaId !== undefined ? edits.donMuaId : detail.donMuaId) ?? ''} onChange={(e) => setEdits((x) => ({ ...x, donMuaId: e.target.value || null }))}>
                <option value="">— không gắn đơn mua —</option>
                {orderOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.so} — {o.nhaCungCap}
                  </option>
                ))}
              </SelectInput>
              <SelectInput label="Kho nhập" disabled={!editable} value={(edits.khoId !== undefined ? edits.khoId : detail.khoId) ?? ''} onChange={(e) => setEdits((x) => ({ ...x, khoId: e.target.value || null }))}>
                <option value="">— chọn kho —</option>
                {(warehouses.data ?? []).filter((w) => w.dangDung).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.ma} — {w.ten}
                  </option>
                ))}
              </SelectInput>
            </div>
            <div className="ui-luoi-o">
              {DOC_FIELD_ORDER.filter((key) => detail.truong[key] !== undefined || editable).filter((key) => canSeePrice || !DOC_PRICE_FIELDS.includes(key)).map((key) => {
                const f = detail.truong[key];
                const edited = edits.truong[key];
                return (
                  <div key={key} className={cellClass(edited !== undefined ? undefined : f?.mau)}>
                    <TextInput
                      label={DOC_FIELD_LABELS[key]}
                      disabled={!editable}
                      value={edited ?? f?.giaTri ?? ''}
                      hint={f ? (f.daSua ? 'Người kiểm đã sửa' : cellHint(f)) : undefined}
                      onFocus={() => f?.khoi !== null && f?.khoi !== undefined && setSelected(f.khoi)}
                      onChange={(e) => setEdits((x) => ({ ...x, truong: { ...x.truong, [key]: e.target.value } }))}
                    />
                  </div>
                );
              })}
            </div>
            {detail.cacMaSoThue.length > 1 && <p className="dp-chu-tin">Phiếu có nhiều mã số thuế: {detail.cacMaSoThue.join(', ')}.</p>}
          </Card>

          <Card title={`Các dòng hàng (${detail.dong.length})`}>
            {detail.dong.length === 0 && <EmptyState title="Máy chưa nhận ra dòng hàng nào." hint="Kiểm lại ảnh; có thể bỏ qua và nhập phiếu tay như hiện nay." />}
            <ul className="dp-ds-dong">
              {detail.dong.map((l) => (
                <li key={l.id} className="dp-dong" aria-label={`Dòng ${l.thuTu}`} onClick={() => l.khoi !== null && setSelected(l.khoi)}>
                  <h3>
                    Dòng {l.thuTu}
                    {l.cachGhep ? <span className="dp-chu-tin"> · ghép vật tư: {l.cachGhep === 'NGUOI_CHON' ? 'người chọn' : l.cachGhep.toLowerCase()}</span> : null}
                  </h3>
                  <div className={cellClass(l.doTinCay.ten?.mau)}>
                    <TextInput label="Tên hàng trên phiếu" disabled={!editable} value={value(l.id, 'tenHang', l.tenHang)} hint={cellHint(l.doTinCay.ten)} onChange={(e) => setLine(l.id, 'tenHang', e.target.value)} />
                  </div>
                  <div className="dp-o">
                    <SelectInput label="Vật tư" disabled={!editable} value={value(l.id, 'vatTuId', l.vatTuId)} onChange={(e) => setLine(l.id, 'vatTuId', e.target.value || null)} hint={l.vatTuId ? undefined : 'Chưa ghép được — hãy chọn'}>
                      <option value="">— chưa chọn —</option>
                      {(materials.data ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.ma} — {m.ten} ({m.donVi})
                        </option>
                      ))}
                    </SelectInput>
                  </div>
                  <div className={cellClass(l.doTinCay.donVi?.mau)}>
                    <TextInput label="Đơn vị" disabled={!editable} value={value(l.id, 'donVi', l.donVi)} hint={cellHint(l.doTinCay.donVi)} onChange={(e) => setLine(l.id, 'donVi', e.target.value)} />
                  </div>
                  <div className={cellClass(l.doTinCay.soLuong?.mau)}>
                    <TextInput label="Số lượng trên phiếu" inputMode="decimal" disabled={!editable} value={value(l.id, 'soLuong', l.soLuong)} hint={cellHint(l.doTinCay.soLuong)} onChange={(e) => setLine(l.id, 'soLuong', e.target.value)} />
                  </div>
                  <div className="dp-o">
                    <TextInput label="Số lượng thực nhận (thủ kho xác nhận)" inputMode="decimal" disabled={!editable} value={value(l.id, 'soLuongThucNhan', l.soLuongThucNhan)} onChange={(e) => setLine(l.id, 'soLuongThucNhan', e.target.value)} />
                  </div>
                  <div className="dp-o">
                    <TextInput label="Hệ số quy đổi" inputMode="decimal" disabled={!editable} value={value(l.id, 'heSoQuyDoi', l.heSoQuyDoi)} onChange={(e) => setLine(l.id, 'heSoQuyDoi', e.target.value)} />
                  </div>
                  {(l.donGia !== null || l.thanhTien !== null) && (
                    <>
                      <div className={cellClass(l.doTinCay.donGia?.mau)}>
                        <TextInput label="Đơn giá (đồng)" inputMode="numeric" disabled={!editable} value={value(l.id, 'donGia', l.donGia)} hint={cellHint(l.doTinCay.donGia)} onChange={(e) => setLine(l.id, 'donGia', e.target.value)} />
                      </div>
                      <div className={cellClass(l.doTinCay.thanhTien?.mau)}>
                        <TextInput label="Thành tiền (đồng)" inputMode="numeric" disabled={!editable} value={value(l.id, 'thanhTien', l.thanhTien)} hint={cellHint(l.doTinCay.thanhTien)} onChange={(e) => setLine(l.id, 'thanhTien', e.target.value)} />
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          {editable && (
            <Card title="Người kiểm quyết định">
              <div className="dp-nut-co-dinh">
                <div className="ui-thanh">
                  <ActionButton variant="phu" action={save}>
                    Lưu chỗ đã sửa
                  </ActionButton>
                  {payload === null && <span className="dp-chu-tin">Chưa sửa gì.</span>}
                </div>
                <CheckInput checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)}>
                  Thủ kho đã xác nhận số lượng thực nhận của từng dòng
                </CheckInput>
                <div className="ui-thanh">
                  <ActionButton
                    action={async () => {
                      if (!confirmed) throw new Error('Cần thủ kho tích xác nhận số lượng thực nhận của từng dòng trước khi tạo phiếu nhập nháp.');
                      const warehouseId = edits.khoId !== undefined ? edits.khoId : detail.khoId;
                      if (payload) await save();
                      return api.post<{ phieuNhapId: string }>(`/doc-phieu/${detail.id}/tao-phieu-nhap`, { thuKhoXacNhan: true, ...(warehouseId ? { khoId: warehouseId } : {}) });
                    }}
                    onDone={() => state.reload()}
                  >
                    Tạo phiếu nhập nháp
                  </ActionButton>
                  <ActionButton variant="phu" action={async () => { if (payload) await save(); return api.post(`/doc-phieu/${detail.id}/tao-hoa-don`, {}); }} onDone={() => state.reload()}>
                    Tạo hóa đơn nháp
                  </ActionButton>
                </div>
                {!confirmed && <p className="dp-chu-tin">Tạo phiếu nhập nháp cần tích xác nhận của thủ kho. Phiếu chỉ ở dạng nháp, chưa ghi sổ.</p>}
                <TextArea label="Lý do bỏ qua (không bắt buộc)" value={skipReason} onChange={(e) => setSkipReason(e.target.value)} />
                <ActionButton variant="nguy-hiem" confirm="Bỏ qua lần đọc này? Ảnh vẫn được giữ." action={() => api.post(`/doc-phieu/${detail.id}/bo-qua`, skipReason.trim() ? { lyDo: skipReason.trim() } : {})} onDone={() => state.reload()}>
                  Bỏ qua
                </ActionButton>
              </div>
            </Card>
          )}
        </div>
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- M22-9b: phiếu đề nghị vật tư

/**
 * Người xem được phần "Chụp phiếu đề nghị": quyền lập đề xuất vật tư hoặc quyền đọc phiếu ở dự án (cùng điều kiện với máy chủ,
 * src/ai/document.controller.ts `requireReadPermission`). GY-0040: chỉ để không gọi ngầm hai lời gọi bị từ chối (403) với vai trò
 * không có quyền, ví dụ đội trưởng; máy chủ vẫn là nơi quyết định.
 */
export function canSeeRequisitionScan(me: Me, projectId: string): boolean {
  return canDo(me, 'VAT_TU_DE_XUAT', projectId) || canDo(me, 'DOC_PHIEU', projectId);
}

/** Thẻ Đề xuất: nút "Chụp phiếu đề nghị" (ẩn khi chưa đọc được) và các lần đọc phiếu đề nghị. Người không có quyền đọc thì không hiện gì. */
export function RequisitionScanPanel({ projectId }: { projectId: string }) {
  // GY-0040: chờ biết người dùng có quyền rồi mới gọi máy chủ.
  const me = useLoad(() => api.get<Me>('/toi'), []);
  if (!me.data || !canSeeRequisitionScan(me.data, projectId)) return null;
  return <RequisitionScanPanelBody projectId={projectId} />;
}

function RequisitionScanPanelBody({ projectId }: { projectId: string }) {
  const available = useLoad(() => api.get<DocAvailability>(`/du-an/${projectId}/doc-phieu/kha-dung?loai=${REQUISITION_KIND}`).catch(() => null), [projectId]);
  const list = useLoad(() => api.get<DocListRow[]>(`/du-an/${projectId}/doc-phieu?loai=${REQUISITION_KIND}`).catch(() => [] as DocListRow[]), [projectId]);
  const a = available.data;
  if (!a) return null;
  const rows = list.data ?? [];
  const columns: Column<DocListRow>[] = [
    { key: 'ngay', header: 'Gửi lúc', render: (r) => formatDocTime(r.taoLuc) },
    { key: 'so', header: 'Số phiếu', render: (r) => r.soChungTu ?? '—' },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (r) => r.soDong },
    { key: 'cb', header: 'Cảnh báo', numeric: true, render: (r) => r.soCanhBao },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={DOC_STATUS_TONE[r.trangThai]}>{DOC_STATUS_LABELS[r.trangThai]}</StatusBadge> },
    { key: 'mo', header: '', render: (r) => <a href={href(requisitionScanPath(projectId, r.id))}>{r.trangThai === 'CHO_KIEM' ? 'Kiểm' : 'Xem'}</a> },
  ];
  return (
    <>
      {a.khaDung ? (
        <UploadCard projectId={projectId} availability={a} onDone={() => list.reload()} texts={REQUISITION_TEXTS} />
      ) : (
        <p className="dp-chu-tin">Chưa chụp phiếu đề nghị để máy đọc được: {a.lyDo.join(' ')}</p>
      )}
      {rows.length > 0 && (
        <Card title="Phiếu đề nghị đã chụp">
          <PagedDataTable caption="Phiếu đề nghị vật tư đã chụp" columns={columns} rows={rows} rowKey={(r) => r.id} empty={{ title: 'Chưa có phiếu đề nghị nào.' }} />
        </Card>
      )}
    </>
  );
}

/** Màn hình kiểm một lần đọc phiếu đề nghị, mở trong thẻ Đề xuất. */
export function RequisitionScanReview({ projectId, id }: { projectId: string; id: string }) {
  return <ReviewScreen projectId={projectId} id={id} back={{ path: `du-an/${projectId}/kho/de-xuat`, label: '← Đề xuất vật tư' }} />;
}

interface RequisitionColumnProps {
  projectId: string;
  detail: DocDetail;
  edits: DocEdits;
  setEdits: (f: (e: DocEdits) => DocEdits) => void;
  setLine: (lineId: string, key: DocLineKey, value: string | null) => void;
  value: (lineId: string, key: DocLineKey, original: string | null | undefined) => string;
  setSelected: (khoi: number | null) => void;
  materials: Material[];
  save: () => Promise<void>;
  payload: Record<string, unknown> | null;
  state: Loaded<DocDetail>;
}

const REQ_FIELDS = ['soChungTu', 'ngay'] as const;
const RED_HINT = 'Ô đỏ — phải chọn lại';

function RequisitionReviewColumn({ projectId, detail, edits, setEdits, setLine, value, setSelected, materials, save, payload, state }: RequisitionColumnProps) {
  const editable = detail.trangThai === 'CHO_KIEM';
  const [note, setNote] = useState('');
  const [explain, setExplain] = useState('');
  const [skipReason, setSkipReason] = useState('');
  const date = edits.truong.ngay ?? detail.truong.ngay?.giaTri ?? '';
  const wbs = useLoad(() => api.get<WbsNode[]>(`/du-an/${projectId}/hang-muc`).catch(() => [] as WbsNode[]), [projectId]);
  const nodes = flattenWbs(wbs.data ?? []);
  const boq = useBoqChoices(projectId, /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '');
  const unresolved = unresolvedRedCells(detail, edits);
  // Ô đỏ người kiểm chưa đụng tới thì giữ màu đỏ và nhắc "phải chọn lại"; đã chọn lại thì bỏ màu.
  const cellOf = (lineId: string, keys: DocLineKey[], cell: DocCell | null | undefined) => (keys.some((k) => edits.dong[lineId]?.[k] !== undefined) ? null : cell ?? null);
  const hintOf = (cell: DocCell | null) => (cell?.mau === 'DO' ? `${RED_HINT} · ${cellHint(cell)}` : cellHint(cell));
  return (
    <div>
      <Card title="Thông tin phiếu đề nghị">
        <div className="ui-luoi-o">
          {REQ_FIELDS.map((key) => {
            const f = detail.truong[key];
            const edited = edits.truong[key];
            const label = key === 'ngay' ? 'Ngày phiếu (YYYY-MM-DD)' : 'Số phiếu đề nghị';
            return (
              <div key={key} className={cellClass(edited !== undefined ? undefined : f?.mau)}>
                <TextInput
                  label={label}
                  disabled={!editable}
                  value={edited ?? f?.giaTri ?? ''}
                  hint={f ? (f.daSua ? 'Người kiểm đã sửa' : cellHint(f)) : undefined}
                  onFocus={() => f?.khoi !== null && f?.khoi !== undefined && setSelected(f.khoi)}
                  onChange={(e) => setEdits((x) => ({ ...x, truong: { ...x.truong, [key]: e.target.value } }))}
                />
              </div>
            );
          })}
          <BoqContractSelect choices={boq} />
        </div>
        <p className="dp-chu-tin">Họ tên, chữ ký trên phiếu không được trích ra; chỉ còn trong ảnh gốc.</p>
      </Card>

      <Card title={`Vật tư đề nghị (${detail.dong.length})`}>
        {detail.dong.length === 0 && <EmptyState title="Máy chưa nhận ra dòng vật tư nào." hint="Kiểm lại ảnh; có thể bỏ qua và lập đề xuất tay như hiện nay." />}
        <ul className="dp-ds-dong">
          {detail.dong.map((l: DocLine) => {
            const ten = cellOf(l.id, ['vatTuId', 'tenHang'], l.doTinCay.ten);
            const qty = cellOf(l.id, ['soLuong'], l.doTinCay.soLuong);
            const unit = cellOf(l.id, ['donVi'], l.doTinCay.donVi);
            const needed = cellOf(l.id, ['ngayCan'], l.doTinCayThem?.ngayCan);
            const wbsCell = cellOf(l.id, ['hangMucId'], l.doTinCayThem?.hangMuc);
            const noteCell = cellOf(l.id, ['ghiChu'], l.doTinCayThem?.ghiChu);
            const materialId = value(l.id, 'vatTuId', l.vatTuId);
            const wbsId = value(l.id, 'hangMucId', l.hangMucId);
            return (
              <li key={l.id} className="dp-dong" aria-label={`Dòng ${l.thuTu}`} onClick={() => l.khoi !== null && setSelected(l.khoi)}>
                <h3>
                  Dòng {l.thuTu}
                  {l.cachGhep ? <span className="dp-chu-tin"> · ghép vật tư: {l.cachGhep === 'NGUOI_CHON' ? 'người chọn' : l.cachGhep.toLowerCase()}</span> : null}
                </h3>
                <div className={cellClass(ten?.mau)}>
                  <TextInput label="Tên vật tư trên phiếu" disabled={!editable} value={value(l.id, 'tenHang', l.tenHang)} hint={hintOf(ten)} onChange={(e) => setLine(l.id, 'tenHang', e.target.value)} />
                </div>
                <div className={cellClass(ten?.mau)}>
                  <SelectInput label="Vật tư" disabled={!editable} value={materialId} onChange={(e) => setLine(l.id, 'vatTuId', e.target.value || null)} hint={ten?.mau === 'DO' ? `${RED_HINT} vật tư` : l.vatTuId ? undefined : 'Chưa ghép được — hãy chọn'}>
                    <option value="">— chưa chọn —</option>
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.ma} — {m.ten} ({m.donVi})
                      </option>
                    ))}
                  </SelectInput>
                </div>
                <div className={cellClass(unit?.mau)}>
                  <TextInput label="Đơn vị" disabled={!editable} value={value(l.id, 'donVi', l.donVi)} hint={hintOf(unit)} onChange={(e) => setLine(l.id, 'donVi', e.target.value)} />
                </div>
                <div className={cellClass(qty?.mau)}>
                  <TextInput label="Số lượng" inputMode="decimal" disabled={!editable} value={value(l.id, 'soLuong', l.soLuong)} hint={hintOf(qty)} onChange={(e) => setLine(l.id, 'soLuong', e.target.value)} />
                </div>
                <div className="dp-o">
                  <TextInput label="Hệ số quy đổi" inputMode="decimal" disabled={!editable} value={value(l.id, 'heSoQuyDoi', l.heSoQuyDoi)} hint="Khi đơn vị trên phiếu khác đơn vị chính của vật tư." onChange={(e) => setLine(l.id, 'heSoQuyDoi', e.target.value)} />
                </div>
                <div className={cellClass(needed?.mau)}>
                  <DateInput label="Ngày cần" disabled={!editable} value={value(l.id, 'ngayCan', l.ngayCan)} hint={hintOf(needed)} onChange={(e) => setLine(l.id, 'ngayCan', e.target.value)} />
                </div>
                <div className={cellClass(wbsCell?.mau)}>
                  <SelectInput
                    label="Hạng mục"
                    disabled={!editable}
                    value={wbsId}
                    hint={[l.hangMucTrenPhieu ? `Trên phiếu: ${l.hangMucTrenPhieu}` : null, wbsCell?.mau === 'DO' ? `${RED_HINT} hạng mục` : null].filter(Boolean).join(' · ') || undefined}
                    onChange={(e) => setLine(l.id, 'hangMucId', e.target.value || null)}
                  >
                    <option value="">Không ghi hạng mục</option>
                    {wbsId && !nodes.some((n) => n.id === wbsId) && <option value={wbsId}>(hạng mục đang gắn)</option>}
                    {nodes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label}
                      </option>
                    ))}
                  </SelectInput>
                </div>
                <div className="dp-o">
                  <BoqLineSelect label="Dùng cho dòng BOQ" value={value(l.id, 'dongBoqKey', l.dongBoqKey)} onChange={(key) => setLine(l.id, 'dongBoqKey', key || null)} choices={boq} materialId={materialId} purpose="DE_XUAT" />
                </div>
                <div className={cellClass(noteCell?.mau)}>
                  <TextInput label="Ghi chú dòng" disabled={!editable} value={value(l.id, 'ghiChu', l.ghiChu)} hint={hintOf(noteCell)} onChange={(e) => setLine(l.id, 'ghiChu', e.target.value)} />
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      {editable && (
        <Card title="Người kiểm quyết định">
          <div className="dp-nut-co-dinh">
            <div className="ui-thanh">
              <ActionButton variant="phu" action={save}>
                Lưu chỗ đã sửa
              </ActionButton>
              {payload === null && <span className="dp-chu-tin">Chưa sửa gì.</span>}
            </div>
            {unresolved.length > 0 && (
              <Notice tone="cho" title={`Còn ${unresolved.length} ô đỏ phải chọn lại trước khi tạo đề xuất:`}>
                <ul>
                  {unresolved.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </Notice>
            )}
            <TextInput label="Ghi chú của đề xuất (không bắt buộc)" value={note} onChange={(e) => setNote(e.target.value)} />
            <TextInput label="Giải trình (khi vượt định mức)" value={explain} onChange={(e) => setExplain(e.target.value)} />
            <ActionButton
              action={async () => {
                if (unresolved.length) throw new Error(`Còn ô đỏ chưa chọn lại: ${unresolved.join(' ')}`);
                if (payload) await api.put(`/doc-phieu/${detail.id}`, payload);
                return api.post<{ deXuatId: string }>(`/doc-phieu/${detail.id}/tao-de-xuat`, { ...(note.trim() ? { ghiChu: note.trim() } : {}), ...(explain.trim() ? { giaiTrinh: explain.trim() } : {}) });
              }}
              onDone={(created) => goTo(`du-an/${projectId}/kho/de-xuat/${(created as { deXuatId: string }).deXuatId}`)}
            >
              Tạo đề xuất nháp
            </ActionButton>
            <p className="dp-chu-tin">Đề xuất tạo ra ở dạng nháp, người lập là bạn; muốn trình duyệt thì mở đề xuất và bấm gửi như thường lệ.</p>
            <TextArea label="Lý do bỏ qua (không bắt buộc)" value={skipReason} onChange={(e) => setSkipReason(e.target.value)} />
            <ActionButton variant="nguy-hiem" confirm="Bỏ qua lần đọc này? Ảnh vẫn được giữ." action={() => api.post(`/doc-phieu/${detail.id}/bo-qua`, skipReason.trim() ? { lyDo: skipReason.trim() } : {})} onDone={() => state.reload()}>
              Bỏ qua
            </ActionButton>
          </div>
        </Card>
      )}
    </div>
  );
}
