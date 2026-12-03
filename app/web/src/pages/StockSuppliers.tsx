// M9-11 (docs/58 mục E.5): thẻ Nhà cung cấp trong Vật tư kho — danh sách nhà cung cấp kèm 5 chỉ số tự động
// (tính khi xem ở máy chủ, không lưu), điểm đánh giá gần nhất, lịch sử báo giá và đơn mua, hộp thoại "Đánh giá"
// theo tiêu chí cấu hình `muaSam.tieuChiDanhGiaNcc` (theo kỳ quý hoặc theo đơn mua đã đóng).
// Che giá: thủ kho không thấy độ lệch giá và tổng tiền đơn mua / báo giá (theo cờ `daCheGia` từ máy chủ).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { Award, CheckCircle2, FileWarning, Scale, Star, Truck } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import {
  Button,
  Card,
  CheckInput,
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
import { FLOW_LABELS, FLOW_TONE } from '../stock/model';
import {
  EVALUATION_SCOPE_LABELS,
  formatPriceDeviationBp,
  formatRatingThousandths,
  initSupplierEvaluationForm,
  QUOTATION_STATUS_LABELS,
  QUOTATION_STATUS_TONE,
  RFQ_STATUS_LABELS,
  toSupplierEvaluationPayload,
  type SupplierDetailReport,
  type SupplierEvaluationForm,
  type SupplierSummaryReport,
  type SupplierSummaryRow,
} from '../stock/procurement';

const HIDDEN_PRICE = 'không có quyền xem giá';

function supplierQuery(scopeProjectId: string, fromDate: string, toDate: string): string {
  const params = new URLSearchParams();
  if (scopeProjectId) params.set('projectId', scopeProjectId);
  if (fromDate) params.set('tuNgay', fromDate);
  if (toDate) params.set('denNgay', toDate);
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export function SuppliersTab({ projectId, supplierId }: { projectId: string; supplierId: string | null }) {
  const [scope, setScope] = useState<'DU_AN' | 'CONG_TY'>('DU_AN');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [search, setSearch] = useState('');

  const scopeProjectId = scope === 'DU_AN' ? projectId : '';
  const query = supplierQuery(scopeProjectId, fromDate, toDate);
  const summary = useLoad(() => api.get<SupplierSummaryReport>(`/nha-cung-cap/danh-gia-tong-hop${query}`), [query]);

  const term = search.trim().toLowerCase();
  const matches = (r: SupplierSummaryRow) => !term || r.ma.toLowerCase().includes(term) || r.ten.toLowerCase().includes(term);

  return (
    <>
      <div className="ui-thanh ui-thanh-khung" role="search" aria-label="Lọc chỉ số nhà cung cấp">
        <SelectInput label="Phạm vi chỉ số" value={scope} onChange={(e) => setScope(e.target.value as 'DU_AN' | 'CONG_TY')}>
          <option value="DU_AN">Dự án này</option>
          <option value="CONG_TY">Toàn công ty (trong phạm vi xem)</option>
        </SelectInput>
        <DateInput label="Từ ngày" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <DateInput label="Đến ngày" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        <TextInput label="Tìm nhà cung cấp" placeholder="Mã hoặc tên nhà cung cấp" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {supplierId && (
        <SupplierDetailCard
          key={`${supplierId}-${query}`}
          projectId={projectId}
          supplierId={supplierId}
          query={query}
          onEvaluated={summary.reload}
        />
      )}

      <Status state={summary}>
        {(data) => {
          const rated = data.nhaCungCap.filter((s) => s.soLanDanhGia > 0).length;
          const totalQuotes = data.nhaCungCap.reduce((acc, s) => acc + s.chiSo.baoGia.soDaGui, 0);
          const columns: Column<SupplierSummaryRow>[] = [
            { key: 'ma', header: 'Mã', render: (r) => r.ma },
            {
              key: 'ten',
              header: 'Nhà cung cấp',
              wide: true,
              render: (r) => <a href={href(`du-an/${projectId}/kho/nha-cung-cap/${r.id}`)}>{r.ten}</a>,
            },
            {
              key: 'diem',
              header: 'Điểm đánh giá',
              numeric: true,
              render: (r) =>
                r.diemGanNhatPhanNghin !== null ? (
                  <>
                    <strong>{formatRatingThousandths(r.diemGanNhatPhanNghin)}</strong>{' '}
                    <span className="ui-chu-phu ui-chu-nho">({r.soLanDanhGia} lần)</span>
                  </>
                ) : (
                  <span className="ui-chu-phu">Chưa đánh giá</span>
                ),
            },
            {
              key: 'dung-han',
              header: 'Giao đúng hạn',
              numeric: true,
              render: (r) =>
                r.chiSo.giaoDungHan.tongSoLanGiao > 0
                  ? `${formatRateBp(r.chiSo.giaoDungHan.tyLePhanVan)} (${r.chiSo.giaoDungHan.soDungHan}/${r.chiSo.giaoDungHan.tongSoLanGiao})`
                  : '—',
            },
            {
              key: 'khong-dat',
              header: 'Không đạt kiểm nhận',
              numeric: true,
              render: (r) =>
                r.chiSo.khongDatKiemNhan.soBienBan > 0
                  ? `${formatRateBp(r.chiSo.khongDatKiemNhan.tyLePhanVan)} (${r.chiSo.khongDatKiemNhan.soBienBan} BB)`
                  : '—',
            },
            {
              key: 'lech-hd',
              header: 'Hóa đơn lệch 3 chiều',
              numeric: true,
              render: (r) =>
                r.chiSo.hoaDonLechBaChieu.tongHoaDon > 0
                  ? `${formatRateBp(r.chiSo.hoaDonLechBaChieu.tyLePhanVan)} (${r.chiSo.hoaDonLechBaChieu.soHoaDonLech}/${r.chiSo.hoaDonLechBaChieu.tongHoaDon})`
                  : '—',
            },
            {
              key: 'bao-gia',
              header: 'Báo giá trúng / gửi',
              numeric: true,
              render: (r) =>
                r.chiSo.baoGia.soDaGui > 0
                  ? `${r.chiSo.baoGia.soDaTrung}/${r.chiSo.baoGia.soDaGui} (${formatRateBp(r.chiSo.baoGia.tyLeTrungPhanVan)})`
                  : '—',
            },
            ...(!data.daCheGia
              ? ([
                  {
                    key: 'lech-gia',
                    header: 'Độ lệch giá thấp nhất',
                    numeric: true,
                    render: (r) =>
                      r.chiSo.doLechGiaThapNhat && r.chiSo.doLechGiaThapNhat.soDongSoSanh > 0
                        ? formatPriceDeviationBp(r.chiSo.doLechGiaThapNhat.doLechPhanVan)
                        : '—',
                  },
                ] satisfies Column<SupplierSummaryRow>[])
              : []),
          ];

          return (
            <>
              <KpiRow>
                <Kpi label="Nhà cung cấp" value={data.nhaCungCap.length} icon={<Truck />} />
                <Kpi label="Đã có đánh giá" value={rated} tone="dat" icon={<Star />} />
                <Kpi label="Báo giá đã gửi" value={totalQuotes} tone="tin" icon={<Scale />} />
              </KpiRow>
              {data.daCheGia && (
                <Notice passive>
                  Độ lệch giá và tổng tiền được ẩn theo quyền của bạn. Chỉ số giao hàng, kiểm nhận và số lần báo giá vẫn hiển thị đầy đủ.
                </Notice>
              )}
              <PagedDataTable
                caption="Danh sách nhà cung cấp và chỉ số tự động"
                columns={columns}
                rows={data.nhaCungCap.filter(matches)}
                rowKey={(r) => r.id}
                resetKey={`${query}|${term}`}
                empty={
                  term && data.nhaCungCap.length
                    ? { title: 'Không có nhà cung cấp nào khớp từ tìm.' }
                    : { title: 'Chưa có nhà cung cấp nào trong danh mục đối tác.', hint: 'Thêm đối tác có vai trò "Nhà cung cấp" để theo dõi báo giá, kiểm nhận và đánh giá.' }
                }
              />
            </>
          );
        }}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Chi tiết một nhà cung cấp: 5 chỉ số tự động, đánh giá, lịch sử

function SupplierDetailCard({
  projectId,
  supplierId,
  query,
  onEvaluated,
}: {
  projectId: string;
  supplierId: string;
  query: string;
  onEvaluated: () => void;
}) {
  const detail = useLoad(() => api.get<SupplierDetailReport>(`/nha-cung-cap/${supplierId}/chi-so${query}`), [supplierId, query]);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canEvaluateProject = me.data ? canDo(me.data, 'NCC_DANH_GIA', projectId) : false;
  const canEvaluateCompany = me.data ? canDo(me.data, 'NCC_DANH_GIA', null) : false;
  const canEvaluate = canEvaluateProject || canEvaluateCompany;

  const [evalOpen, setEvalOpen] = useState(false);
  const [evalForm, setEvalForm] = useState<SupplierEvaluationForm | null>(null);

  const openEvaluation = (d: SupplierDetailReport) => {
    setEvalForm(initSupplierEvaluationForm(d.tieuChiCauHinh, canEvaluateProject));
    setEvalOpen(true);
  };

  return (
    <Status state={detail}>
      {(d) => {
        const m = d.chiSo;
        const closedOrders = d.lichSuDonMua.filter((o) => o.trangThai === 'DA_DONG');
        return (
          <Card
            title={`${d.nhaCungCap.ma} — ${d.nhaCungCap.ten}`}
            actions={
              <>
                {canEvaluate && (
                  <Button small onClick={() => openEvaluation(d)}>
                    Đánh giá
                  </Button>
                )}{' '}
                <a href={href(`du-an/${projectId}/kho/nha-cung-cap`)}>Đóng</a>
              </>
            }
          >
            {d.nhaCungCap.maSoThue && (
              <p className="ui-chu-phu ui-chu-nho">Mã số thuế: {d.nhaCungCap.maSoThue}</p>
            )}

            <KpiRow>
              <Kpi
                label="Điểm đánh giá gần nhất"
                value={formatRatingThousandths(d.diemGanNhatPhanNghin)}
                tone={d.diemGanNhatPhanNghin !== null ? 'dat' : 'nhap'}
                note={`${d.soLanDanhGia} lần đánh giá`}
                icon={<Star />}
              />
              <Kpi
                label="Giao đúng hạn"
                value={formatRateBp(m.giaoDungHan.tyLePhanVan)}
                tone={m.giaoDungHan.tongSoLanGiao === 0 ? 'nhap' : 'dat'}
                note={`${m.giaoDungHan.soDungHan}/${m.giaoDungHan.tongSoLanGiao} lần giao`}
                icon={<CheckCircle2 />}
              />
              <Kpi
                label="Không đạt khi kiểm nhận"
                value={formatRateBp(m.khongDatKiemNhan.tyLePhanVan)}
                tone={m.khongDatKiemNhan.tyLePhanVan && m.khongDatKiemNhan.tyLePhanVan > 0 ? 'loi' : 'nhap'}
                note={`${formatQuantity(m.khongDatKiemNhan.soLuongKhongDat)}/${formatQuantity(m.khongDatKiemNhan.soLuongGiao)} · ${m.khongDatKiemNhan.soBienBan} biên bản`}
                icon={<FileWarning />}
              />
              <Kpi
                label="Hóa đơn lệch 3 chiều"
                value={formatRateBp(m.hoaDonLechBaChieu.tyLePhanVan)}
                tone={m.hoaDonLechBaChieu.soHoaDonLech > 0 ? 'cho' : 'nhap'}
                note={`${m.hoaDonLechBaChieu.soHoaDonLech}/${m.hoaDonLechBaChieu.tongHoaDon} hóa đơn`}
                icon={<FileWarning />}
              />
              <Kpi
                label="Báo giá trúng / gửi"
                value={m.baoGia.soDaGui > 0 ? `${m.baoGia.soDaTrung} / ${m.baoGia.soDaGui}` : '—'}
                tone="tin"
                note={m.baoGia.soDaGui > 0 ? `Tỷ lệ trúng ${formatRateBp(m.baoGia.tyLeTrungPhanVan)}` : 'chưa gửi báo giá'}
                icon={<Award />}
              />
              <Kpi
                label="Độ lệch giá thấp nhất"
                value={d.daCheGia || !m.doLechGiaThapNhat ? HIDDEN_PRICE : formatPriceDeviationBp(m.doLechGiaThapNhat.doLechPhanVan)}
                tone="nhap"
                note={d.daCheGia || !m.doLechGiaThapNhat ? 'chỉ hiện với người xem được giá' : `trên ${m.doLechGiaThapNhat.soDongSoSanh} dòng so sánh`}
                icon={<Scale />}
              />
            </KpiRow>

            <p className="ui-chu-phu ui-chu-nho">
              Năm chỉ số tự động được tính trực tiếp từ phiếu nhập đã ghi sổ, biên bản kiểm nhận, đối chiếu ba chiều và báo giá trong phạm vi xem của bạn.
            </p>

            <h3 className="ui-tieu-de-nho">Lịch sử đánh giá ({d.danhGia.length})</h3>
            {d.danhGia.length === 0 ? (
              <p className="ui-chu-phu">Chưa có bản đánh giá nào cho nhà cung cấp này.</p>
            ) : (
              <Table aria-label="Lịch sử đánh giá nhà cung cấp">
                <thead>
                  <tr>
                    <th>Ngày</th>
                    <th>Phạm vi</th>
                    <th>Kỳ / Đơn mua</th>
                    <th>Điểm từng tiêu chí</th>
                    <th className="num">Điểm TB</th>
                    <th>Người đánh giá</th>
                    <th>Nhận xét</th>
                  </tr>
                </thead>
                <tbody>
                  {d.danhGia.map((ev) => (
                    <tr key={ev.id}>
                      <td>{formatDate(ev.danhGiaLuc)}</td>
                      <td>{EVALUATION_SCOPE_LABELS[ev.phamVi] ?? ev.phamVi}</td>
                      <td>{ev.phamVi === 'THEO_DON_MUA' ? (ev.soDonMua ?? '—') : (ev.ky ?? '—')}</td>
                      <td className="ui-cot-rong">
                        {ev.diem.map((s) => `${s.ten}: ${s.diem}/5`).join(' · ')}
                      </td>
                      <td className="num">
                        <strong>{formatRatingThousandths(ev.diemTrungBinhPhanNghin)}</strong>
                      </td>
                      <td>{ev.nguoiDanhGia ?? '—'}</td>
                      <td className="ui-cot-rong">{ev.nhanXet ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}

            <h3 className="ui-tieu-de-nho">Lịch sử báo giá ({d.lichSuBaoGia.length})</h3>
            {d.lichSuBaoGia.length === 0 ? (
              <p className="ui-chu-phu">Nhà cung cấp chưa có báo giá nào trong phạm vi lọc.</p>
            ) : (
              <Table aria-label="Lịch sử báo giá của nhà cung cấp">
                <thead>
                  <tr>
                    <th>Yêu cầu báo giá</th>
                    <th>Ngày yêu cầu</th>
                    <th>Phiên bản</th>
                    <th>Trạng thái BG</th>
                    <th>Trạng thái YC</th>
                    <th className="num">Giao (ngày)</th>
                    <th className="num">Nợ (ngày)</th>
                    {!d.daCheGia && <th className="num">Tổng tiền (đồng)</th>}
                  </tr>
                </thead>
                <tbody>
                  {d.lichSuBaoGia.map((q) => (
                    <tr key={q.id}>
                      <td>
                        <a href={href(`du-an/${projectId}/kho/bao-gia/${q.yeuCauId}`)}>{q.soYeuCau}</a>
                      </td>
                      <td>{formatDate(q.ngayYeuCau)}</td>
                      <td>Bản {q.phienBan}</td>
                      <td>
                        <StatusBadge tone={QUOTATION_STATUS_TONE[q.trangThai]}>{QUOTATION_STATUS_LABELS[q.trangThai]}</StatusBadge>
                      </td>
                      <td>{RFQ_STATUS_LABELS[q.trangThaiYeuCau as keyof typeof RFQ_STATUS_LABELS] ?? q.trangThaiYeuCau}</td>
                      <td className="num">{q.thoiGianGiaoNgay}</td>
                      <td className="num">{q.soNgayNo}</td>
                      {!d.daCheGia && <td className="num">{formatMoney(q.tongTien)}</td>}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}

            <h3 className="ui-tieu-de-nho">Lịch sử đơn mua ({d.lichSuDonMua.length})</h3>
            {d.lichSuDonMua.length === 0 ? (
              <p className="ui-chu-phu">Nhà cung cấp chưa có đơn mua nào trong phạm vi lọc.</p>
            ) : (
              <Table aria-label="Lịch sử đơn mua của nhà cung cấp">
                <thead>
                  <tr>
                    <th>Số đơn mua</th>
                    <th>Ngày đơn</th>
                    <th>Giao dự kiến</th>
                    <th>Trạng thái</th>
                    {!d.daCheGia && <th className="num">Tổng tiền (đồng)</th>}
                  </tr>
                </thead>
                <tbody>
                  {d.lichSuDonMua.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <a href={href(`du-an/${o.projectId}/kho/don-mua/${o.id}`)}>{o.so}</a>
                      </td>
                      <td>{formatDate(o.ngay)}</td>
                      <td>{formatDate(o.ngayGiaoDuKien)}</td>
                      <td>
                        <StatusBadge tone={FLOW_TONE[o.trangThai] ?? 'nhap'}>{FLOW_LABELS[o.trangThai] ?? o.trangThai}</StatusBadge>
                      </td>
                      {!d.daCheGia && <td className="num">{formatMoney(o.tongTien)}</td>}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}

            <Dialog
              open={evalOpen && evalForm !== null}
              title={`Đánh giá nhà cung cấp ${d.nhaCungCap.ten}`}
              onClose={() => setEvalOpen(false)}
              footer={
                evalForm && (
                  <>
                    <Button variant="phu" onClick={() => setEvalOpen(false)}>
                      Thôi
                    </Button>
                    <ActionButton
                      action={async () =>
                        api.post(`/nha-cung-cap/${supplierId}/danh-gia`, toSupplierEvaluationPayload(d.tieuChiCauHinh, projectId, evalForm))
                      }
                      onDone={() => {
                        setEvalOpen(false);
                        detail.reload();
                        onEvaluated();
                      }}
                    >
                      Lưu đánh giá
                    </ActionButton>
                  </>
                )
              }
            >
              {evalForm && (
                <form onSubmit={(e) => e.preventDefault()}>
                  <div className="ui-luoi-o">
                    <SelectInput
                      label="Phạm vi đánh giá"
                      value={evalForm.phamVi}
                      onChange={(e) => setEvalForm({ ...evalForm, phamVi: e.target.value as 'THEO_KY' | 'THEO_DON_MUA' })}
                    >
                      <option value="THEO_KY">Theo kỳ (quý)</option>
                      <option value="THEO_DON_MUA">Theo đơn mua đã đóng</option>
                    </SelectInput>

                    {evalForm.phamVi === 'THEO_KY' ? (
                      <TextInput
                        label="Kỳ đánh giá"
                        value={evalForm.ky}
                        onChange={(e) => setEvalForm({ ...evalForm, ky: e.target.value })}
                        hint="Ví dụ: 2026-Q4"
                      />
                    ) : (
                      <SelectInput
                        label="Đơn mua đã đóng"
                        value={evalForm.donMuaId}
                        onChange={(e) => setEvalForm({ ...evalForm, donMuaId: e.target.value })}
                      >
                        <option value="">Chọn đơn mua đã đóng</option>
                        {closedOrders.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.so} — ngày {formatDate(o.ngay)}
                          </option>
                        ))}
                      </SelectInput>
                    )}
                  </div>

                  {evalForm.phamVi === 'THEO_DON_MUA' && closedOrders.length === 0 && (
                    <Notice passive tone="cho">
                      Nhà cung cấp này chưa có đơn mua nào ở trạng thái đã đóng. Hãy chọn đánh giá theo kỳ.
                    </Notice>
                  )}

                  {evalForm.phamVi === 'THEO_KY' && canEvaluateCompany && canEvaluateProject && (
                    <CheckInput checked={evalForm.ganDuAn} onChange={(e) => setEvalForm({ ...evalForm, ganDuAn: e.target.checked })}>
                      Gắn đánh giá này với dự án hiện tại (bỏ chọn để đánh giá cấp toàn công ty)
                    </CheckInput>
                  )}

                  <h3 className="ui-tieu-de-nho">Chấm điểm tiêu chí (thang 1–5)</h3>
                  <div className="ui-luoi-o">
                    {d.tieuChiCauHinh.map((c) => (
                      <SelectInput
                        key={c.ma}
                        label={c.ten}
                        required
                        value={evalForm.diem[c.ma] ?? ''}
                        onChange={(e) => setEvalForm({ ...evalForm, diem: { ...evalForm.diem, [c.ma]: e.target.value } })}
                      >
                        <option value="">Chọn điểm (1–5)</option>
                        <option value="5">5 — Rất tốt</option>
                        <option value="4">4 — Tốt</option>
                        <option value="3">3 — Đạt</option>
                        <option value="2">2 — Kém</option>
                        <option value="1">1 — Rất kém</option>
                      </SelectInput>
                    ))}
                  </div>

                  <TextArea
                    label="Nhận xét"
                    value={evalForm.nhanXet}
                    onChange={(e) => setEvalForm({ ...evalForm, nhanXet: e.target.value })}
                  />
                </form>
              )}
            </Dialog>
          </Card>
        );
      }}
    </Status>
  );
}
