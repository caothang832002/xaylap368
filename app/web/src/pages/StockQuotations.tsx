// M9-11 (docs/58 mục E.5): thẻ Báo giá trong Vật tư kho — danh sách yêu cầu báo giá, lập từ đề xuất đã duyệt,
// mời nhà cung cấp, nhập báo giá (và gửi lại bản mới trước hạn), bảng so sánh dòng × nhà cung cấp (ô giá thấp nhất tô xanh,
// dòng điểm tổng hợp tham khảo, xuất Excel), chọn theo cả yêu cầu hoặc theo dòng kèm lý do bắt buộc → tạo đơn mua nháp.
// Giao diện KHÔNG tự tính tiền hay điểm tổng hợp: mọi số lấy từ máy chủ; che giá theo cờ `daCheGia` (E.6 số 7).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { ClipboardList, Scale, Users } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, canDo, Status, useLoad, usePermission, type Me } from '../components/common';
import {
  Button,
  Card,
  CheckInput,
  Collapsible,
  DateInput,
  Dialog,
  Kpi,
  KpiRow,
  Notice,
  PagedDataTable,
  SelectInput,
  StatusBadge,
  Table,
  TextArea,
  TextInput,
  type Column,
} from '../components/ui';
import { formatDate, formatMoney, formatQuantity, formatRateBp } from '../format';
import { href } from '../router';
import { FLOW_LABELS, FLOW_TONE, type OpenRequisitionLine, type Supplier } from '../stock/model';
import {
  awardNeedsReason,
  EMPTY_RFQ_FORM,
  emptyQuotationEntryForm,
  formatScore,
  INVITE_CHANNEL_LABELS,
  QUOTATION_STATUS_LABELS,
  QUOTATION_STATUS_TONE,
  RFQ_STATUS_LABELS,
  RFQ_STATUS_TONE,
  toAwardPayload,
  toQuotationPayload,
  toQuotationRequestPayload,
  type QuotationComparison,
  type QuotationEntryForm,
  type QuotationRequestDetail,
  type QuotationRequestForm,
  type QuotationRequestHeader,
  type QuotationView,
} from '../stock/procurement';
import { goTo } from './CreateForms';

const HIDDEN_PRICE = 'không có quyền xem giá';
const dong = (value: string | null | undefined) => (value === null || value === undefined ? '—' : `${formatMoney(value)} đ`);

export function QuotationsTab({ projectId, requestId }: { projectId: string; requestId: string | null }) {
  const list = useLoad(() => api.get<QuotationRequestHeader[]>(`/du-an/${projectId}/yeu-cau-bao-gia`), [projectId]);
  const canCreate = usePermission('BAO_GIA_LAP', projectId);
  const [statusFilter, setStatusFilter] = useState('');
  const columns: Column<QuotationRequestHeader>[] = [
    { key: 'so', header: 'Số yêu cầu', render: (r) => <a href={href(`du-an/${projectId}/kho/bao-gia/${r.id}`)}>{r.so}</a> },
    { key: 'ngay', header: 'Ngày', render: (r) => formatDate(r.ngay) },
    {
      key: 'han',
      header: 'Hạn nhận',
      render: (r) => (
        <>
          {formatDate(r.hanNhan)}{' '}
          {r.daQuaHan && r.trangThai === 'DA_GUI' && <StatusBadge tone="loi">Quá hạn</StatusBadge>}
        </>
      ),
    },
    { key: 'noi-giao', header: 'Nơi giao', wide: true, render: (r) => r.noiGiao ?? '—' },
    { key: 'dong', header: 'Số dòng', numeric: true, render: (r) => r.soDong },
    { key: 'moi', header: 'NCC mời', numeric: true, render: (r) => r.soNccMoi },
    { key: 'bao-gia', header: 'Báo giá', numeric: true, render: (r) => r.soBaoGia },
    {
      key: 'trang-thai',
      header: 'Trạng thái',
      render: (r) => <StatusBadge tone={RFQ_STATUS_TONE[r.trangThai] ?? 'nhap'}>{RFQ_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge>,
    },
  ];

  return (
    <>
      {requestId && <QuotationRequestDetailView key={requestId} id={requestId} projectId={projectId} onChange={list.reload} />}
      {canCreate && !requestId && <QuotationRequestCreateForm projectId={projectId} />}
      <Status state={list}>
        {(rows) => (
          <>
            {rows.length > 0 && (
              <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc yêu cầu báo giá">
                <SelectInput label="Trạng thái yêu cầu" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">Tất cả</option>
                  {Object.entries(RFQ_STATUS_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
              </div>
            )}
            <PagedDataTable
              caption="Yêu cầu báo giá của công trình"
              columns={columns}
              rows={rows.filter((r) => !statusFilter || r.trangThai === statusFilter)}
              rowKey={(r) => r.id}
              resetKey={statusFilter}
              rowTone={(r) => (r.trangThai === 'DA_GUI' ? (r.daQuaHan ? 'loi' : 'cho') : undefined)}
              empty={
                rows.length
                  ? { title: 'Không có yêu cầu báo giá nào khớp bộ lọc.' }
                  : { title: 'Chưa có yêu cầu báo giá nào.', hint: 'Phòng vật tư lập yêu cầu báo giá từ các dòng đề xuất đã duyệt, mời nhiều nhà cung cấp rồi so sánh và chọn.' }
              }
            />
          </>
        )}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Lập yêu cầu báo giá từ đề xuất đã duyệt

function QuotationRequestCreateForm({ projectId }: { projectId: string }) {
  const open = useLoad(() => api.get<{ dong: OpenRequisitionLine[] }>(`/du-an/${projectId}/de-xuat-vat-tu/cho-mua`), [projectId]);
  const suppliers = useLoad(() => api.get<Supplier[]>('/nha-cung-cap'), []);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canSeePrice = me.data ? canDo(me.data, 'KHO_XEM_GIA', projectId) || canDo(me.data, 'DON_MUA_XEM', projectId) : false;
  const [form, setForm] = useState<QuotationRequestForm>(EMPTY_RFQ_FORM);
  const set = (change: Partial<QuotationRequestForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (id: string, change: Partial<{ soLuong: string; ngayCan: string; donGiaUocTinh: string }>) =>
    setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { soLuong: '', ngayCan: '', donGiaUocTinh: '' }), ...change } } }));
  const toggleSupplier = (id: string, checked: boolean) =>
    set({ nhaCungCapIds: checked ? [...new Set([...form.nhaCungCapIds, id])] : form.nhaCungCapIds.filter((x) => x !== id) });

  return (
    <Collapsible title="Lập yêu cầu báo giá">
      <Status state={open}>
        {(data) =>
          data.dong.length === 0 ? (
            <p className="ui-chu-phu">Không có dòng đề xuất đã duyệt nào còn số lượng chưa đặt mua. Yêu cầu báo giá chỉ lập từ đề xuất vật tư đã được duyệt.</p>
          ) : (
            <form onSubmit={(e) => e.preventDefault()}>
              <div className="ui-luoi-o">
                <DateInput label="Ngày yêu cầu" value={form.ngay} onChange={(e) => set({ ngay: e.target.value })} />
                <DateInput label="Hạn nhận báo giá" value={form.hanNhan} onChange={(e) => set({ hanNhan: e.target.value })} hint="Sau hạn này phần mềm từ chối nhận báo giá mới." />
                <TextInput label="Nơi giao" value={form.noiGiao} onChange={(e) => set({ noiGiao: e.target.value })} />
                <TextInput label="Điều kiện giao" value={form.dieuKienGiao} onChange={(e) => set({ dieuKienGiao: e.target.value })} />
                <TextInput label="Ghi chú yêu cầu" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
              </div>

              <div className="ui-dong-lap" role="group" aria-label="Chọn dòng đề xuất đã duyệt để hỏi giá">
                <strong>Dòng từ đề xuất đã duyệt</strong>
                {data.dong.map((l) => (
                  <div key={l.dongDeXuatId} className="ui-the-kiem-nhan">
                    <div className="ui-the-kiem-nhan-dau">
                      <strong>
                        {l.maVatTu} — {l.tenVatTu}
                      </strong>
                      <span className="ui-chu-phu ui-chu-nho">
                        Đề xuất {l.soDeXuat} · duyệt {formatQuantity(l.soLuongDuyet)} {l.donVi} · còn được mua {formatQuantity(l.conDuocMua)}
                      </span>
                    </div>
                    <div className="ui-luoi-o">
                      <TextInput
                        label={`Số lượng hỏi giá ${l.tenVatTu} (${l.soDeXuat})`}
                        inputMode="decimal"
                        value={form.dong[l.dongDeXuatId]?.soLuong ?? ''}
                        onChange={(e) => setLine(l.dongDeXuatId, { soLuong: e.target.value })}
                        hint={`Đơn vị: ${l.donVi}. Để trống nếu không hỏi giá dòng này.`}
                      />
                      <DateInput
                        label={`Ngày cần ${l.tenVatTu} (${l.soDeXuat})`}
                        value={form.dong[l.dongDeXuatId]?.ngayCan ?? (l.ngayCan ? l.ngayCan.slice(0, 10) : '')}
                        onChange={(e) => setLine(l.dongDeXuatId, { ngayCan: e.target.value })}
                      />
                      {canSeePrice && (
                        <TextInput
                          label={`Đơn giá ước tính ${l.tenVatTu} (${l.soDeXuat})`}
                          inputMode="numeric"
                          value={form.dong[l.dongDeXuatId]?.donGiaUocTinh ?? ''}
                          onChange={(e) => setLine(l.dongDeXuatId, { donGiaUocTinh: e.target.value })}
                          hint="Không bắt buộc; dùng tính ngưỡng số báo giá tối thiểu."
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="ui-dong-lap" role="group" aria-label="Mời nhà cung cấp">
                <strong>Mời nhà cung cấp</strong>
                {(suppliers.data ?? []).length === 0 ? (
                  <p className="ui-chu-phu ui-chu-nho">Chưa có nhà cung cấp trong danh mục đối tác.</p>
                ) : (
                  <div className="ui-luoi-o">
                    {(suppliers.data ?? []).map((s) => (
                      <CheckInput key={s.id} checked={form.nhaCungCapIds.includes(s.id)} onChange={(e) => toggleSupplier(s.id, e.target.checked)}>
                        {s.ma} — {s.ten}
                      </CheckInput>
                    ))}
                  </div>
                )}
              </div>

              <div className="ui-thanh">
                <ActionButton
                  action={async () => api.post<{ id: string }>(`/du-an/${projectId}/yeu-cau-bao-gia`, toQuotationRequestPayload(data.dong, form, canSeePrice))}
                  onDone={(created) => goTo(`du-an/${projectId}/kho/bao-gia/${(created as { id: string }).id}`)}
                >
                  Lưu nháp yêu cầu báo giá
                </ActionButton>
                <span className="ui-chu-phu ui-chu-nho">Yêu cầu lập ở trạng thái nháp; mời đủ nhà cung cấp rồi bấm "Gửi yêu cầu" để bắt đầu nhận báo giá.</span>
              </div>
            </form>
          )
        }
      </Status>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Chi tiết yêu cầu báo giá, nhập báo giá, so sánh và chọn

function QuotationRequestDetailView({ id, projectId, onChange }: { id: string; projectId: string; onChange: () => void }) {
  const detail = useLoad(() => api.get<QuotationRequestDetail>(`/yeu-cau-bao-gia/${id}`), [id]);
  const comparison = useLoad(() => api.get<QuotationComparison>(`/yeu-cau-bao-gia/${id}/so-sanh`), [id]);
  const canCreate = usePermission('BAO_GIA_LAP', projectId);
  const canChoose = usePermission('BAO_GIA_CHON', projectId);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [disqualifyTarget, setDisqualifyTarget] = useState<QuotationView | null>(null);
  const [disqualifyReason, setDisqualifyReason] = useState('');
  const [allRevisions, setAllRevisions] = useState<QuotationView[] | null>(null);

  const reloadAll = () => {
    detail.reload();
    comparison.reload();
    setAllRevisions(null);
    onChange();
  };

  return (
    <Status state={detail}>
      {(req) => {
        const canInviteMore = canCreate && (req.trangThai === 'NHAP' || (req.trangThai === 'DA_GUI' && !req.daQuaHan));
        const canSubmitQuote = canCreate && req.trangThai === 'DA_GUI' && !req.daQuaHan;
        const canCancel = canCreate && req.trangThai !== 'DA_CHON' && req.trangThai !== 'HUY';
        const canDisqualify = (canCreate || canChoose) && req.trangThai !== 'DA_CHON' && req.trangThai !== 'HUY';

        return (
          <>
            <Card
              title={`Yêu cầu báo giá ${req.so}`}
              actions={
                <>
                  <StatusBadge tone={RFQ_STATUS_TONE[req.trangThai] ?? 'nhap'}>{RFQ_STATUS_LABELS[req.trangThai] ?? req.trangThai}</StatusBadge>{' '}
                  {req.daQuaHan && req.trangThai === 'DA_GUI' && <StatusBadge tone="loi">Đã quá hạn nhận</StatusBadge>}{' '}
                  <a href={href(`du-an/${projectId}/kho/bao-gia`)}>Đóng</a>
                </>
              }
            >
              <KpiRow>
                <Kpi label="Số dòng vật tư" value={req.dong.length} icon={<ClipboardList />} />
                <Kpi label="Nhà cung cấp mời" value={req.nhaCungCapMoi.length} icon={<Users />} />
                <Kpi label="Báo giá mới nhất" value={req.baoGiaMoiNhat.length} tone="tin" icon={<Scale />} />
                <Kpi label="Hạn nhận báo giá" value={formatDate(req.hanNhan)} tone={req.daQuaHan && req.trangThai === 'DA_GUI' ? 'loi' : 'nhap'} />
              </KpiRow>

              {req.daCheGia && (
                <Notice passive>
                  Bạn xem được yêu cầu và tiến độ báo giá. Đơn giá, thành tiền và điểm theo giá chỉ hiện với người có quyền xem giá kho hoặc đơn mua.
                </Notice>
              )}

              <dl className="ui-thong-tin">
                <dt>Ngày lập</dt>
                <dd>{formatDate(req.ngay)}</dd>
                <dt>Hạn nhận báo giá</dt>
                <dd>{formatDate(req.hanNhan)}</dd>
                {req.noiGiao && (
                  <>
                    <dt>Nơi giao</dt>
                    <dd>{req.noiGiao}</dd>
                  </>
                )}
                {req.dieuKienGiao && (
                  <>
                    <dt>Điều kiện giao</dt>
                    <dd>{req.dieuKienGiao}</dd>
                  </>
                )}
                {req.ghiChu && (
                  <>
                    <dt>Ghi chú</dt>
                    <dd>{req.ghiChu}</dd>
                  </>
                )}
                {req.lyDoHuy && (
                  <>
                    <dt>Lý do hủy</dt>
                    <dd>{req.lyDoHuy}</dd>
                  </>
                )}
              </dl>

              <div className="ui-thanh">
                {req.trangThai === 'NHAP' && canCreate && (
                  <ActionButton action={() => api.post(`/yeu-cau-bao-gia/${req.id}/gui`, {})} onDone={reloadAll}>
                    Gửi yêu cầu báo giá
                  </ActionButton>
                )}
                {req.trangThai === 'DA_GUI' && canCreate && (
                  <ActionButton
                    variant="phu"
                    action={() => api.post(`/yeu-cau-bao-gia/${req.id}/dong-nhan`, {})}
                    onDone={reloadAll}
                    confirm="Đóng nhận báo giá? Sau khi đóng sẽ không nhập thêm báo giá mới được."
                  >
                    Đóng nhận báo giá
                  </ActionButton>
                )}
                {canCancel && (
                  <Button variant="nguy-hiem" onClick={() => { setCancelReason(''); setCancelOpen(true); }}>
                    Hủy yêu cầu
                  </Button>
                )}
              </div>

              <h3 className="ui-tieu-de-nho">Vật tư yêu cầu báo giá</h3>
              <Table aria-label={`Dòng vật tư của ${req.so}`}>
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Vật tư</th>
                    <th>Đơn vị</th>
                    <th className="num">Số lượng</th>
                    <th>Ngày cần</th>
                    <th>Theo đề xuất</th>
                    {!req.daCheGia && <th className="num">Đơn giá ước tính</th>}
                  </tr>
                </thead>
                <tbody>
                  {req.dong.map((l) => (
                    <tr key={l.id}>
                      <td>{l.maVatTu}</td>
                      <td className="ui-cot-rong">{l.tenVatTu}</td>
                      <td>{l.donVi}</td>
                      <td className="num">{formatQuantity(l.soLuong)}</td>
                      <td>{formatDate(l.ngayCan)}</td>
                      <td>{l.soDeXuat ?? '—'}</td>
                      {!req.daCheGia && <td className="num">{formatMoney(l.donGiaUocTinh)}</td>}
                    </tr>
                  ))}
                </tbody>
              </Table>

              <h3 className="ui-tieu-de-nho">Nhà cung cấp được mời</h3>
              {req.nhaCungCapMoi.length === 0 ? (
                <p className="ui-chu-phu">Chưa mời nhà cung cấp nào. Hãy mời ít nhất một nhà cung cấp trước khi gửi yêu cầu.</p>
              ) : (
                <Table aria-label="Nhà cung cấp được mời">
                  <thead>
                    <tr>
                      <th>Mã</th>
                      <th>Nhà cung cấp</th>
                      <th>Kênh gửi</th>
                      <th>Gửi lúc</th>
                      <th className="num">Số bản báo giá</th>
                    </tr>
                  </thead>
                  <tbody>
                    {req.nhaCungCapMoi.map((inv) => (
                      <tr key={inv.id}>
                        <td>{inv.maNhaCungCap}</td>
                        <td className="ui-cot-rong">{inv.tenNhaCungCap}</td>
                        <td>{INVITE_CHANNEL_LABELS[inv.kenh] ?? inv.kenh}</td>
                        <td>{formatDate(inv.guiLuc)}</td>
                        <td className="num">{inv.soPhienBanBaoGia}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}

              {canInviteMore && <InviteMoreForm requestId={req.id} invitedIds={req.nhaCungCapMoi.map((i) => i.nhaCungCapId)} onDone={reloadAll} />}
            </Card>

            {canSubmitQuote && <QuotationEntryFormCard key={`${req.id}-${req.baoGiaMoiNhat.length}`} req={req} onDone={reloadAll} />}

            <Card
              title="Báo giá đã nhận"
              actions={
                req.baoGiaMoiNhat.length > 0 && (
                  <ActionButton
                    variant="phu"
                    small
                    action={async () => {
                      const res = await api.get<{ baoGia: QuotationView[] }>(`/yeu-cau-bao-gia/${req.id}/bao-gia?tatCaPhienBan=1`);
                      setAllRevisions(res.baoGia);
                    }}
                  >
                    {allRevisions ? 'Tải lại mọi phiên bản' : 'Xem cả các bản cũ'}
                  </ActionButton>
                )
              }
            >
              {(allRevisions ?? req.baoGiaMoiNhat).length === 0 ? (
                <p className="ui-chu-phu">
                  {req.trangThai === 'NHAP' ? 'Gửi yêu cầu báo giá trước khi nhập báo giá của nhà cung cấp.' : 'Chưa có báo giá nào được nhập.'}
                </p>
              ) : (
                <Table aria-label="Báo giá đã nhận">
                  <thead>
                    <tr>
                      <th>Nhà cung cấp</th>
                      <th>Phiên bản</th>
                      <th>Ngày nhận</th>
                      <th className="num">Giao (ngày)</th>
                      <th className="num">Nợ (ngày)</th>
                      {!req.daCheGia && <th className="num">Tổng sau thuế (đồng)</th>}
                      <th>Trạng thái</th>
                      {canDisqualify && <th>Thao tác</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(allRevisions ?? req.baoGiaMoiNhat).map((q) => (
                      <tr key={q.id} className={q.trangThai === 'BI_LOAI' ? 'ui-dong-loi' : undefined}>
                        <td className="ui-cot-rong">{q.tenNhaCungCap}</td>
                        <td>
                          Bản {q.phienBan} {!q.laBanMoiNhat && <span className="ui-chu-phu ui-chu-nho">(bản cũ)</span>}
                        </td>
                        <td>{formatDate(q.ngayNhan)}</td>
                        <td className="num">{q.thoiGianGiaoNgay}</td>
                        <td className="num">{q.soNgayNo}</td>
                        {!req.daCheGia && <td className="num">{formatMoney(q.tong)}</td>}
                        <td>
                          <StatusBadge tone={QUOTATION_STATUS_TONE[q.trangThai]}>{QUOTATION_STATUS_LABELS[q.trangThai]}</StatusBadge>
                          {q.lyDoLoai && <div className="ui-chu-phu ui-chu-nho">Lý do loại: {q.lyDoLoai}</div>}
                        </td>
                        {canDisqualify && (
                          <td>
                            {q.laBanMoiNhat && q.trangThai === 'HOP_LE' && (
                              <Button
                                variant="chu"
                                small
                                onClick={() => {
                                  setDisqualifyReason('');
                                  setDisqualifyTarget(q);
                                }}
                              >
                                Loại báo giá
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>

            <Status state={comparison}>
              {(comp) => (
                <ComparisonAndAwardCard
                  req={req}
                  comp={comp}
                  canChoose={canChoose && (req.trangThai === 'DA_GUI' || req.trangThai === 'DONG_NHAN')}
                  onAwarded={reloadAll}
                />
              )}
            </Status>

            {req.quyetDinhChon && (
              <Card title="Quyết định chọn và đơn mua nháp đã tạo">
                <dl className="ui-thong-tin">
                  <dt>Cách chọn</dt>
                  <dd>{req.quyetDinhChon.cachChon === 'CA_YEU_CAU' ? 'Chọn cả yêu cầu' : 'Chọn theo từng dòng'}</dd>
                  <dt>Thời điểm chọn</dt>
                  <dd>{formatDate(req.quyetDinhChon.chonLuc)}</dd>
                  {req.quyetDinhChon.lyDo && (
                    <>
                      <dt>Lý do chọn</dt>
                      <dd className="ui-giu-dong">{req.quyetDinhChon.lyDo}</dd>
                    </>
                  )}
                </dl>
                {req.quyetDinhChon.canhBao.length > 0 && (
                  <Notice passive tone="cho" title="Cảnh báo đã ghi nhận khi chọn">
                    <ul className="ui-ds-gon">
                      {req.quyetDinhChon.canhBao.map((w, i) => (
                        <li key={`${w.ma}-${i}`}>{w.noiDung}</li>
                      ))}
                    </ul>
                  </Notice>
                )}
                <h3 className="ui-tieu-de-nho">Đơn mua nháp đã tạo</h3>
                <Table aria-label="Đơn mua nháp tạo từ quyết định chọn">
                  <thead>
                    <tr>
                      <th>Số đơn mua</th>
                      <th>Nhà cung cấp</th>
                      <th>Trạng thái</th>
                      {!req.daCheGia && <th className="num">Tổng (đồng)</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {req.quyetDinhChon.donMua.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <a href={href(`du-an/${o.projectId}/kho/don-mua/${o.id}`)}>{o.so}</a>
                        </td>
                        <td className="ui-cot-rong">{o.nhaCungCap}</td>
                        <td>
                          <StatusBadge tone={FLOW_TONE[o.trangThai] ?? 'nhap'}>{FLOW_LABELS[o.trangThai] ?? o.trangThai}</StatusBadge>
                        </td>
                        {!req.daCheGia && <td className="num">{formatMoney(o.tong)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </Table>
                <p className="ui-chu-phu ui-chu-nho">Đơn mua tạo ở trạng thái nháp; người chọn báo giá không tự duyệt được đơn mua sinh ra (tách nhiệm vụ M14).</p>
              </Card>
            )}

            <Dialog
              open={cancelOpen}
              title={`Hủy yêu cầu báo giá ${req.so}`}
              onClose={() => setCancelOpen(false)}
              footer={
                <>
                  <Button variant="phu" onClick={() => setCancelOpen(false)}>
                    Thôi
                  </Button>
                  <ActionButton
                    variant="nguy-hiem"
                    action={async () => {
                      if (!cancelReason.trim()) throw new Error('Phải ghi lý do hủy yêu cầu báo giá.');
                      return api.post(`/yeu-cau-bao-gia/${req.id}/huy`, { lyDo: cancelReason.trim() });
                    }}
                    onDone={() => {
                      setCancelOpen(false);
                      reloadAll();
                    }}
                  >
                    Xác nhận hủy
                  </ActionButton>
                </>
              }
            >
              <TextArea label="Lý do hủy" required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            </Dialog>

            <Dialog
              open={disqualifyTarget !== null}
              title={disqualifyTarget ? `Loại báo giá của ${disqualifyTarget.tenNhaCungCap}` : 'Loại báo giá'}
              onClose={() => setDisqualifyTarget(null)}
              footer={
                <>
                  <Button variant="phu" onClick={() => setDisqualifyTarget(null)}>
                    Thôi
                  </Button>
                  <ActionButton
                    variant="nguy-hiem"
                    action={async () => {
                      if (!disqualifyTarget) return;
                      if (!disqualifyReason.trim()) throw new Error('Phải ghi lý do loại báo giá.');
                      return api.post(`/bao-gia/${disqualifyTarget.id}/loai`, { lyDo: disqualifyReason.trim() });
                    }}
                    onDone={() => {
                      setDisqualifyTarget(null);
                      reloadAll();
                    }}
                  >
                    Xác nhận loại
                  </ActionButton>
                </>
              }
            >
              <TextArea label="Lý do loại báo giá" required value={disqualifyReason} onChange={(e) => setDisqualifyReason(e.target.value)} />
            </Dialog>
          </>
        );
      }}
    </Status>
  );
}

// ---------------------------------------------------------------- Mời thêm nhà cung cấp

function InviteMoreForm({ requestId, invitedIds, onDone }: { requestId: string; invitedIds: string[]; onDone: () => void }) {
  const suppliers = useLoad(() => api.get<Supplier[]>('/nha-cung-cap'), []);
  const [selected, setSelected] = useState('');
  const available = (suppliers.data ?? []).filter((s) => !invitedIds.includes(s.id));
  if (available.length === 0) return null;
  return (
    <div className="ui-thanh">
      <SelectInput label="Mời thêm nhà cung cấp" value={selected} onChange={(e) => setSelected(e.target.value)}>
        <option value="">Chọn nhà cung cấp</option>
        {available.map((s) => (
          <option key={s.id} value={s.id}>
            {s.ma} — {s.ten}
          </option>
        ))}
      </SelectInput>
      <ActionButton
        variant="phu"
        action={async () => {
          if (!selected) throw new Error('Cần chọn nhà cung cấp muốn mời.');
          return api.post(`/yeu-cau-bao-gia/${requestId}/moi`, { nhaCungCap: [{ nhaCungCapId: selected, kenh: 'NGOAI_PHAN_MEM' }] });
        }}
        onDone={() => {
          setSelected('');
          onDone();
        }}
      >
        Mời thêm
      </ActionButton>
    </div>
  );
}

// ---------------------------------------------------------------- Nhập báo giá của nhà cung cấp

function QuotationEntryFormCard({ req, onDone }: { req: QuotationRequestDetail; onDone: () => void }) {
  const [form, setForm] = useState<QuotationEntryForm>(() => emptyQuotationEntryForm(req.dong));
  const set = (change: Partial<QuotationEntryForm>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (id: string, change: Partial<{ donGia: string; soLuongCungCap: string; vatTuThayThe: string }>) =>
    setForm((f) => ({ ...f, dong: { ...f.dong, [id]: { ...(f.dong[id] ?? { donGia: '', soLuongCungCap: '', vatTuThayThe: '' }), ...change } } }));
  const selectedInvite = req.nhaCungCapMoi.find((i) => i.nhaCungCapId === form.nhaCungCapId);

  return (
    <Collapsible title="Nhập báo giá của nhà cung cấp">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <SelectInput label="Nhà cung cấp báo giá" value={form.nhaCungCapId} onChange={(e) => set({ nhaCungCapId: e.target.value })}>
            <option value="">Chọn nhà cung cấp được mời</option>
            {req.nhaCungCapMoi.map((inv) => (
              <option key={inv.nhaCungCapId} value={inv.nhaCungCapId}>
                {inv.tenNhaCungCap}
                {inv.soPhienBanBaoGia > 0 ? ` (đã có ${inv.soPhienBanBaoGia} bản — nhập mới sẽ tạo bản ${inv.soPhienBanBaoGia + 1})` : ''}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Thời gian giao (ngày)" inputMode="numeric" value={form.thoiGianGiaoNgay} onChange={(e) => set({ thoiGianGiaoNgay: e.target.value })} />
          <TextInput label="Số ngày được nợ" inputMode="numeric" value={form.soNgayNo} onChange={(e) => set({ soNgayNo: e.target.value })} hint="0 nếu thanh toán ngay." />
          <TextInput label="Thuế suất GTGT (%)" inputMode="decimal" value={form.thueSuat} onChange={(e) => set({ thueSuat: e.target.value })} hint="Để trống nếu không tính thuế." />
          <DateInput label="Hiệu lực đến" value={form.hieuLucDen} onChange={(e) => set({ hieuLucDen: e.target.value })} />
          <TextInput label="Điều khoản thanh toán" value={form.dieuKhoanThanhToan} onChange={(e) => set({ dieuKhoanThanhToan: e.target.value })} />
          <TextInput label="Ghi chú báo giá" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        </div>

        {selectedInvite && selectedInvite.soPhienBanBaoGia > 0 && (
          <Notice passive tone="tin">
            Nhà cung cấp này đã có {selectedInvite.soPhienBanBaoGia} bản báo giá. Nhập mới trước hạn sẽ lưu thành bản {selectedInvite.soPhienBanBaoGia + 1} và giữ nguyên bản cũ.
          </Notice>
        )}

        <div className="ui-dong-lap" role="group" aria-label="Đơn giá từng dòng vật tư">
          <strong>Đơn giá và số lượng cung cấp theo từng dòng</strong>
          {req.dong.map((l) => (
            <div key={l.id} className="ui-the-kiem-nhan">
              <div className="ui-the-kiem-nhan-dau">
                <strong>
                  {l.maVatTu} — {l.tenVatTu}
                </strong>
                <span className="ui-chu-phu ui-chu-nho">
                  Yêu cầu: {formatQuantity(l.soLuong)} {l.donVi}
                </span>
              </div>
              <div className="ui-luoi-o">
                <TextInput
                  label={`Đơn giá ${l.tenVatTu}`}
                  inputMode="numeric"
                  value={form.dong[l.id]?.donGia ?? ''}
                  onChange={(e) => setLine(l.id, { donGia: e.target.value })}
                  hint={`Đồng / ${l.donVi}, chưa thuế. Để trống nếu không báo giá dòng này.`}
                />
                <TextInput
                  label={`Số lượng cung cấp ${l.tenVatTu}`}
                  inputMode="decimal"
                  value={form.dong[l.id]?.soLuongCungCap ?? ''}
                  onChange={(e) => setLine(l.id, { soLuongCungCap: e.target.value })}
                />
                <TextInput
                  label={`Vật tư thay thế đề xuất ${l.tenVatTu}`}
                  value={form.dong[l.id]?.vatTuThayThe ?? ''}
                  onChange={(e) => setLine(l.id, { vatTuThayThe: e.target.value })}
                  hint="Ghi chú nếu nhà cung cấp đề xuất chủng loại thay thế."
                />
              </div>
            </div>
          ))}
        </div>

        <div className="ui-thanh">
          <ActionButton
            action={async () => api.post(`/yeu-cau-bao-gia/${req.id}/bao-gia`, toQuotationPayload(req.dong, form))}
            onDone={() => {
              setForm(emptyQuotationEntryForm(req.dong));
              onDone();
            }}
          >
            Lưu báo giá
          </ActionButton>
          <span className="ui-chu-phu ui-chu-nho">Báo giá không sửa được sau hạn nhận; trước hạn có thể nhập lại để tạo phiên bản mới.</span>
        </div>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Bảng so sánh dòng × nhà cung cấp và Chọn → Tạo đơn mua nháp

function ComparisonAndAwardCard({
  req,
  comp,
  canChoose,
  onAwarded,
}: {
  req: QuotationRequestDetail;
  comp: QuotationComparison;
  canChoose: boolean;
  onAwarded: () => void;
}) {
  const validCols = comp.baoGia.filter((b) => b.trangThai === 'HOP_LE');
  const fullCols = validCols.filter((b) => b.duTatCaDong);
  const [mode, setMode] = useState<'CA_YEU_CAU' | 'THEO_DONG'>(() => (fullCols.length > 0 ? 'CA_YEU_CAU' : 'THEO_DONG'));
  const [wholeId, setWholeId] = useState('');
  const [byLine, setByLine] = useState<Record<string, string>>({});
  const [orderDate, setOrderDate] = useState('');
  const [reason, setReason] = useState('');

  const reasonCheck = awardNeedsReason(comp, mode, wholeId, byLine);

  return (
    <Card
      title="Bảng so sánh báo giá"
      actions={
        comp.baoGia.length > 0 && (
          <ActionButton
            variant="phu"
            small
            action={() => downloadFile(`/yeu-cau-bao-gia/${req.id}/so-sanh/xuat-excel`, `so-sanh-bao-gia-${req.so}.xlsx`)}
          >
            Xuất Excel
          </ActionButton>
        )
      }
    >
      {comp.thieuBaoGiaToiThieu && comp.canhBaoThieuBaoGia && (
        <Notice passive tone="cho" title="Thiếu số báo giá tối thiểu">
          {comp.canhBaoThieuBaoGia}
        </Notice>
      )}

      {comp.baoGia.length === 0 ? (
        <p className="ui-chu-phu">Chưa có báo giá nào để so sánh.</p>
      ) : (
        <>
          <Table aria-label="Bảng so sánh báo giá theo dòng và nhà cung cấp">
            <thead>
              <tr>
                <th>Vật tư / Yêu cầu</th>
                {comp.baoGia.map((col) => (
                  <th key={col.baoGiaId}>
                    {col.tenNhaCungCap} (Bản {col.phienBan})
                    {col.trangThai === 'BI_LOAI' && (
                      <>
                        {' '}
                        <StatusBadge tone="loi">Bị loại</StatusBadge>
                      </>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {comp.dong.map((line) => (
                <tr key={line.dongYeuCauId}>
                  <td className="ui-cot-rong">
                    <strong>
                      {line.maVatTu} — {line.tenVatTu}
                    </strong>
                    <div className="ui-chu-phu ui-chu-nho">
                      SL yêu cầu: {formatQuantity(line.soLuongYeuCau)} {line.donVi}
                    </div>
                  </td>
                  {comp.baoGia.map((col) => {
                    const cell = line.baoGia.find((b) => b.baoGiaId === col.baoGiaId);
                    if (!cell) {
                      return (
                        <td key={col.baoGiaId}>
                          <span className="ui-chu-phu ui-chu-nho">{col.trangThai === 'BI_LOAI' ? 'Đã loại' : 'Không báo giá'}</span>
                        </td>
                      );
                    }
                    const isLowest = !comp.daCheGia && cell.laGiaThapNhat === true;
                    return (
                      <td key={col.baoGiaId} className={isLowest ? 'ui-o-gia-thap-nhat' : undefined}>
                        <div className="ui-so-sanh-o">
                          <div>
                            {comp.daCheGia ? (
                              <span className="ui-chu-phu ui-chu-nho">{HIDDEN_PRICE}</span>
                            ) : (
                              <>
                                <strong>{dong(cell.donGia)}</strong> / {line.donVi}
                              </>
                            )}
                          </div>
                          {!comp.daCheGia && <div className="ui-chu-nho">Thành tiền: {dong(cell.thanhTien)}</div>}
                          <div className="ui-chu-phu ui-chu-nho">
                            SL cung cấp: {formatQuantity(cell.soLuongCungCap)} {line.donVi}
                            {!cell.duSoLuongYeuCau && ' (ít hơn yêu cầu)'}
                          </div>
                          {cell.vatTuThayThe && <div className="ui-chu-nho">Thay thế: {cell.vatTuThayThe}</div>}
                          {isLowest && <StatusBadge tone="dat">Giá thấp nhất</StatusBadge>}
                          {canChoose && mode === 'THEO_DONG' && col.trangThai === 'HOP_LE' && (
                            <label className="ui-so-sanh-chon">
                              <input
                                type="radio"
                                name={`chon-dong-${line.dongYeuCauId}`}
                                checked={byLine[line.dongYeuCauId] === col.baoGiaId}
                                onChange={() => setByLine((prev) => ({ ...prev, [line.dongYeuCauId]: col.baoGiaId }))}
                              />
                              <span>Chọn dòng này</span>
                            </label>
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}

              <tr>
                <td>
                  <strong>Thời gian giao</strong>
                </td>
                {comp.baoGia.map((col) => (
                  <td key={col.baoGiaId}>{col.thoiGianGiaoNgay} ngày</td>
                ))}
              </tr>
              <tr>
                <td>
                  <strong>Thanh toán</strong>
                </td>
                {comp.baoGia.map((col) => (
                  <td key={col.baoGiaId}>
                    Nợ {col.soNgayNo} ngày
                    {col.dieuKhoanThanhToan && <div className="ui-chu-phu ui-chu-nho">{col.dieuKhoanThanhToan}</div>}
                  </td>
                ))}
              </tr>
              {!comp.daCheGia && (
                <>
                  <tr>
                    <td>
                      <strong>Tổng so sánh (quy về SL yêu cầu)</strong>
                    </td>
                    {comp.baoGia.map((col) => (
                      <td key={col.baoGiaId} className={col.laGiaThapNhat ? 'ui-o-gia-thap-nhat num' : 'num'}>
                        {col.tongSoSanh !== null ? dong(col.tongSoSanh) : <span className="ui-chu-phu ui-chu-nho">Chưa đủ mọi dòng</span>}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>
                      <strong>Tổng sau thuế</strong>
                    </td>
                    {comp.baoGia.map((col) => (
                      <td key={col.baoGiaId} className="num">
                        {dong(col.tong)}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <td>Điểm giá ({formatRateBp(comp.trongSo.giaPhanVan)})</td>
                    {comp.baoGia.map((col) => (
                      <td key={col.baoGiaId} className="num">
                        {formatScore(col.diemGia)}
                      </td>
                    ))}
                  </tr>
                </>
              )}
              <tr>
                <td>Điểm giao hàng ({formatRateBp(comp.trongSo.thoiGianGiaoPhanVan)})</td>
                {comp.baoGia.map((col) => (
                  <td key={col.baoGiaId} className="num">
                    {formatScore(col.diemThoiGianGiao)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Điểm thanh toán ({formatRateBp(comp.trongSo.thanhToanPhanVan)})</td>
                {comp.baoGia.map((col) => (
                  <td key={col.baoGiaId} className="num">
                    {formatScore(col.diemThanhToan)}
                  </td>
                ))}
              </tr>
              <tr>
                <td>Điểm đánh giá NCC ({formatRateBp(comp.trongSo.danhGiaNccPhanVan)})</td>
                {comp.baoGia.map((col) => (
                  <td key={col.baoGiaId} className="num">
                    <div>{formatScore(col.diemDanhGiaNcc)}</div>
                    {col.ghiChuDanhGiaNcc && <div className="ui-chu-phu ui-chu-nho">{col.ghiChuDanhGiaNcc}</div>}
                  </td>
                ))}
              </tr>
              <tr className="ui-dong-tong">
                <td>Điểm tổng hợp (/10.000 — tham khảo)</td>
                {comp.baoGia.map((col) => (
                  <td key={col.baoGiaId} className="num">
                    {comp.daCheGia ? HIDDEN_PRICE : formatScore(col.diemTongHop)}
                  </td>
                ))}
              </tr>
            </tbody>
          </Table>

          <p className="ui-chu-phu ui-chu-nho">{comp.congThuc}</p>

          {canChoose && validCols.length > 0 && (
            <div className="ui-nhom-o" role="region" aria-label="Chọn nhà cung cấp và tạo đơn mua nháp">
              <h3 className="ui-tieu-de-nho">Chọn báo giá và tạo đơn mua nháp</h3>
              <div className="ui-luoi-o">
                <SelectInput label="Cách chọn" value={mode} onChange={(e) => setMode(e.target.value as 'CA_YEU_CAU' | 'THEO_DONG')}>
                  <option value="CA_YEU_CAU">Chọn cả yêu cầu (một nhà cung cấp)</option>
                  <option value="THEO_DONG">Chọn theo từng dòng vật tư</option>
                </SelectInput>
                {mode === 'CA_YEU_CAU' && (
                  <SelectInput label="Báo giá được chọn (cả yêu cầu)" value={wholeId} onChange={(e) => setWholeId(e.target.value)}>
                    <option value="">Chọn nhà cung cấp</option>
                    {fullCols.map((c) => (
                      <option key={c.baoGiaId} value={c.baoGiaId}>
                        {c.tenNhaCungCap} (Bản {c.phienBan}
                        {!comp.daCheGia && c.tongSoSanh ? ` — ${dong(c.tongSoSanh)}` : ''}
                        {!comp.daCheGia && c.diemTongHop !== null ? ` — ${formatScore(c.diemTongHop)} điểm` : ''})
                      </option>
                    ))}
                  </SelectInput>
                )}
                <DateInput label="Ngày đơn mua (tùy chọn)" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} hint="Để trống: lấy ngày hôm nay." />
              </div>

              {mode === 'CA_YEU_CAU' && fullCols.length === 0 && (
                <Notice passive tone="cho">
                  Chưa có báo giá hợp lệ nào báo đủ tất cả các dòng của yêu cầu. Hãy chuyển sang "Chọn theo từng dòng vật tư".
                </Notice>
              )}

              {mode === 'THEO_DONG' && (
                <div className="ui-dong-lap" role="group" aria-label="Chọn nhà cung cấp theo từng dòng">
                  {comp.dong.map((line) => (
                    <SelectInput
                      key={line.dongYeuCauId}
                      label={`Chọn nhà cung cấp cho ${line.tenVatTu}`}
                      value={byLine[line.dongYeuCauId] ?? ''}
                      onChange={(e) => setByLine((prev) => ({ ...prev, [line.dongYeuCauId]: e.target.value }))}
                    >
                      <option value="">Chưa chọn</option>
                      {line.baoGia.map((cell) => (
                        <option key={cell.baoGiaId} value={cell.baoGiaId}>
                          {cell.tenNhaCungCap}
                          {!comp.daCheGia && cell.donGia ? ` — ${dong(cell.donGia)}/${line.donVi}` : ''}
                          {!comp.daCheGia && cell.laGiaThapNhat ? ' (giá thấp nhất)' : ''}
                        </option>
                      ))}
                    </SelectInput>
                  ))}
                </div>
              )}

              {reasonCheck.required && (
                <Notice passive tone="cho" title="Bắt buộc ghi lý do chọn">
                  <ul className="ui-ds-gon">
                    {reasonCheck.reasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </Notice>
              )}

              <TextArea
                label="Lý do chọn"
                required={reasonCheck.required}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                hint="Bắt buộc khi thiếu số báo giá tối thiểu hoặc không chọn giá thấp nhất hợp lệ."
              />

              <div className="ui-thanh">
                <ActionButton
                  action={async () =>
                    api.post(`/yeu-cau-bao-gia/${req.id}/chon`, toAwardPayload({ comparison: comp, mode, wholeQuotationId: wholeId, byLine, ngayDonMua: orderDate, lyDo: reason }))
                  }
                  onDone={onAwarded}
                >
                  Tạo đơn mua nháp
                </ActionButton>
                <span className="ui-chu-phu ui-chu-nho">Mỗi nhà cung cấp được chọn sinh một đơn mua ở trạng thái nháp; trình duyệt theo luồng đơn mua như cũ.</span>
              </div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
