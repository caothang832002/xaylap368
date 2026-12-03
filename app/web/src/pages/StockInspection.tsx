// M9-11 (docs/58 mục E.5; PL-06): khối Kiểm nhận hàng về trên màn hình phiếu nhập kho.
// - Khi phiếu nhập còn nháp: lập / sửa / xóa biên bản kiểm nhận (từng dòng một thẻ thân thiện điện thoại:
//   số lượng giao, đạt, không đạt, lý do không đạt, tình trạng bao bì, chất lượng, hồ sơ vật liệu M6, chụp ảnh).
// - Khi đã có biên bản: hiện chi tiết (điện thoại từng dòng một thẻ, máy tính dạng bảng), tải ảnh kiểm nhận,
//   cập nhật kết quả thí nghiệm (CHUA_KIEM → DAT/KHONG_DAT), lập chứng từ trả lại nhà cung cấp (TRA_NCC).
// - Cảnh báo PL-06 (thiếu biên bản kiểm nhận với vật tư hợp quy, hoặc chất lượng CHUA_KIEM) chỉ cảnh báo, không chặn ghi sổ.
// - Không hiển thị đơn giá trong biên bản kiểm nhận (thủ kho không thấy giá).
// Giao diện theo docs/60: chỉ dùng bộ thành phần trong components/ui.
import { useState } from 'react';
import { api, downloadFile } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import {
  Button,
  Card,
  CheckInput,
  Collapsible,
  DateInput,
  Field,
  Notice,
  SelectInput,
  StatusBadge,
  Table,
  TextInput,
} from '../components/ui';
import { formatDate, formatQuantity } from '../format';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { VOUCHER_STATUS_LABELS, VOUCHER_STATUS_TONE, type Voucher } from '../stock/model';
import {
  initInspectionForm,
  INSPECTION_QUALITY_LABELS,
  INSPECTION_QUALITY_TONE,
  INSPECTION_REJECT_REASON_LABELS,
  INSPECTION_RESULT_LABELS,
  INSPECTION_RESULT_TONE,
  toInspectionPayload,
  type InspectionFormState,
  type InspectionLineForm,
  type InspectionQualityStatus,
  type InspectionRejectReason,
  type MaterialDossierOption,
  type ReceiptInspectionDetail,
} from '../stock/procurement';

interface AttachmentRow {
  id: string;
  fileName: string;
  createdAt: string;
}

const isPositiveQty = (value: string | null | undefined) => Boolean(value && !/^0+(\.0+)?$/.test(value.trim().replace(',', '.')));

/** Khối Kiểm nhận nhúng trong màn hình phiếu nhập (`PHIEU_NHAP`). */
export function ReceiptInspectionSection({ v, reload }: { v: Voucher; reload: () => void }) {
  const projectId = v.projectId;
  const canInspect = usePermission('KIEM_NHAN_LAP', projectId);
  const canWriteStock = usePermission('KHO_NHAP_XUAT', projectId);
  const canEditDossier = usePermission('HO_SO_VAT_LIEU_SUA', projectId);
  const draft = v.trangThai === 'NHAP';
  const [creating, setCreating] = useState(false);

  return (
    <>
      {v.canhBaoKiemNhan && v.canhBaoKiemNhan.length > 0 && (
        <Notice passive tone="cho" title="Cảnh báo kiểm nhận, chất lượng (PL-06)">
          <ul className="ui-ds-gon">
            {v.canhBaoKiemNhan.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      {v.kiemNhan ? (
        <InspectionDetailCard
          key={v.kiemNhan.id}
          voucher={v}
          inspectionId={v.kiemNhan.id}
          canInspect={canInspect}
          canWriteStock={canWriteStock}
          canEditDossier={canEditDossier}
          onVoucherChange={reload}
        />
      ) : (
        <Card
          title="Kiểm nhận hàng về"
          actions={
            draft && canInspect && !creating ? (
              <Button onClick={() => setCreating(true)}>Lập biên bản kiểm nhận</Button>
            ) : undefined
          }
        >
          {draft ? (
            creating ? (
              <InspectionEditorForm
                voucher={v}
                existing={null}
                onCancel={() => setCreating(false)}
                onSaved={() => {
                  setCreating(false);
                  reload();
                }}
              />
            ) : (
              <p className="ui-chu-phu">
                Phiếu nhập chưa có biên bản kiểm nhận. Khi lập biên bản kiểm nhận, số lượng ghi sổ sẽ lấy đúng bằng số lượng đạt; phần không đạt không vào kho và lập được phiếu trả lại nhà cung cấp.
              </p>
            )
          ) : (
            <p className="ui-chu-phu">Phiếu nhập đã ghi sổ không có biên bản kiểm nhận.</p>
          )}
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Chi tiết biên bản kiểm nhận đã lập

function InspectionDetailCard({
  voucher,
  inspectionId,
  canInspect,
  canWriteStock,
  canEditDossier,
  onVoucherChange,
}: {
  voucher: Voucher;
  inspectionId: string;
  canInspect: boolean;
  canWriteStock: boolean;
  canEditDossier: boolean;
  onVoucherChange: () => void;
}) {
  const detail = useLoad(() => api.get<ReceiptInspectionDetail>(`/kiem-nhan/${inspectionId}`), [inspectionId]);
  const files = useLoad(() => api.get<AttachmentRow[]>(`/tep?doiTuong=ReceiptInspection&doiTuongId=${inspectionId}`), [inspectionId]);
  const narrow = useNarrow();
  const [editing, setEditing] = useState(false);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const draft = voucher.trangThai === 'NHAP';
  const canUpload = (canInspect || canWriteStock) && Boolean(voucher.projectId);

  const reloadAll = () => {
    detail.reload();
    files.reload();
    onVoucherChange();
  };

  return (
    <Status state={detail}>
      {(insp) => {
        const hasRemainingReject = insp.dong.some((l) => isPositiveQty(l.soLuongConPhaiTra));
        return (
          <Card
            title={`Biên bản kiểm nhận ${insp.so}`}
            tone={insp.ketQuaChung === 'KHONG_DAT' ? 'loi' : insp.ketQuaChung === 'DAT_MOT_PHAN' ? 'cho' : undefined}
            actions={
              <>
                <StatusBadge tone={INSPECTION_RESULT_TONE[insp.ketQuaChung]}>{INSPECTION_RESULT_LABELS[insp.ketQuaChung]}</StatusBadge>
                {draft && canInspect && !editing && (
                  <Button variant="phu" small onClick={() => setEditing(true)}>
                    Sửa kiểm nhận
                  </Button>
                )}
                {draft && canInspect && insp.phieuTraNcc.length === 0 && (
                  <ActionButton
                    variant="nguy-hiem"
                    small
                    action={() => api.delete(`/phieu-kho/${voucher.id}/kiem-nhan`)}
                    onDone={onVoucherChange}
                    confirm="Xóa biên bản kiểm nhận này và khôi phục số lượng phiếu nhập về số lượng giao?"
                  >
                    Xóa biên bản
                  </ActionButton>
                )}
              </>
            }
          >
            {editing ? (
              <InspectionEditorForm
                voucher={voucher}
                existing={insp}
                onCancel={() => setEditing(false)}
                onSaved={() => {
                  setEditing(false);
                  reloadAll();
                }}
              />
            ) : (
              <>
                <p className="ui-chu-phu ui-chu-nho">
                  Số lượng nhập kho lấy theo <strong>số lượng đạt</strong> của biên bản này; phần không đạt không vào sổ kho và đơn mua vẫn còn mở phần đó.
                </p>

                <dl className="ui-thong-tin">
                  <dt>Ngày giờ kiểm nhận</dt>
                  <dd>{formatDate(insp.ngayGio)}</dd>
                  {insp.diaDiem && (
                    <>
                      <dt>Địa điểm</dt>
                      <dd>{insp.diaDiem}</dd>
                    </>
                  )}
                  {insp.tenNhaCungCap && (
                    <>
                      <dt>Nhà cung cấp</dt>
                      <dd>{insp.tenNhaCungCap}</dd>
                    </>
                  )}
                  {insp.daiDienNhaCungCap && (
                    <>
                      <dt>Đại diện nhà cung cấp</dt>
                      <dd>{insp.daiDienNhaCungCap}</dd>
                    </>
                  )}
                  {insp.tuVanGiamSat && (
                    <>
                      <dt>Tư vấn giám sát</dt>
                      <dd>{insp.tuVanGiamSat}</dd>
                    </>
                  )}
                  {insp.nguoiLap && (
                    <>
                      <dt>Người lập</dt>
                      <dd>{insp.nguoiLap}</dd>
                    </>
                  )}
                  {insp.ghiChu && (
                    <>
                      <dt>Ghi chú</dt>
                      <dd>{insp.ghiChu}</dd>
                    </>
                  )}
                </dl>

                {insp.canhBao.length > 0 && (
                  <Notice passive tone="cho" title="Cảnh báo chờ thí nghiệm (PL-06)">
                    <ul className="ui-ds-gon">
                      {insp.canhBao.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  </Notice>
                )}

                {narrow ? (
                  <ul className="ui-ds-the" aria-label="Chi tiết kiểm nhận từng dòng">
                    {insp.dong.map((l) => (
                      <li key={l.id} className="ui-the-kiem-nhan">
                        <div className="ui-the-kiem-nhan-dau">
                          <strong>
                            {l.maVatTu} — {l.tenVatTu} ({l.donVi})
                          </strong>
                          <StatusBadge tone={INSPECTION_QUALITY_TONE[l.chatLuong]}>{INSPECTION_QUALITY_LABELS[l.chatLuong]}</StatusBadge>
                        </div>
                        <dl className="ui-thong-tin">
                          <dt>Giao / Đạt / Không đạt</dt>
                          <dd>
                            {formatQuantity(l.soLuongGiao)} / <strong>{formatQuantity(l.soLuongDat)}</strong> / {formatQuantity(l.soLuongKhongDat)} {l.donVi}
                          </dd>
                          {l.lyDoKhongDat && (
                            <>
                              <dt>Lý do không đạt</dt>
                              <dd>
                                {INSPECTION_REJECT_REASON_LABELS[l.lyDoKhongDat]}
                                {l.ghiChuKhongDat ? ` — ${l.ghiChuKhongDat}` : ''}
                              </dd>
                            </>
                          )}
                          {l.tinhTrangBaoBi && (
                            <>
                              <dt>Bao bì</dt>
                              <dd>{l.tinhTrangBaoBi}</dd>
                            </>
                          )}
                          {l.hoSoVatLieu && (
                            <>
                              <dt>Hồ sơ vật liệu (M6)</dt>
                              <dd>
                                {l.hoSoVatLieu.so}
                                {l.hoSoVatLieu.soLo ? ` (lô ${l.hoSoVatLieu.soLo})` : ''}
                              </dd>
                            </>
                          )}
                        </dl>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Table aria-label={`Các dòng biên bản kiểm nhận ${insp.so}`}>
                    <thead>
                      <tr>
                        <th>Vật tư</th>
                        <th>Đơn vị</th>
                        <th className="num">Giao</th>
                        <th className="num">Đạt</th>
                        <th className="num">Không đạt</th>
                        <th>Lý do không đạt</th>
                        <th>Bao bì</th>
                        <th>Chất lượng</th>
                        <th>Hồ sơ vật liệu</th>
                      </tr>
                    </thead>
                    <tbody>
                      {insp.dong.map((l) => (
                        <tr key={l.id} className={isPositiveQty(l.soLuongKhongDat) || l.chatLuong === 'KHONG_DAT' ? 'ui-dong-loi' : l.chatLuong === 'CHUA_KIEM' ? 'ui-dong-cho' : undefined}>
                          <td className="ui-cot-rong">
                            {l.maVatTu} — {l.tenVatTu}
                          </td>
                          <td>{l.donVi}</td>
                          <td className="num">{formatQuantity(l.soLuongGiao)}</td>
                          <td className="num">
                            <strong>{formatQuantity(l.soLuongDat)}</strong>
                          </td>
                          <td className="num">{formatQuantity(l.soLuongKhongDat)}</td>
                          <td>
                            {l.lyDoKhongDat ? INSPECTION_REJECT_REASON_LABELS[l.lyDoKhongDat] : '—'}
                            {l.ghiChuKhongDat && <div className="ui-chu-phu ui-chu-nho">{l.ghiChuKhongDat}</div>}
                          </td>
                          <td>{l.tinhTrangBaoBi ?? '—'}</td>
                          <td>
                            <StatusBadge tone={INSPECTION_QUALITY_TONE[l.chatLuong]}>{INSPECTION_QUALITY_LABELS[l.chatLuong]}</StatusBadge>
                          </td>
                          <td>{l.hoSoVatLieu ? `${l.hoSoVatLieu.so}${l.hoSoVatLieu.soLo ? ` (lô ${l.hoSoVatLieu.soLo})` : ''}` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}

                <h3 className="ui-tieu-de-nho">Ảnh kiểm nhận, phiếu giao hàng</h3>
                {canUpload && (
                  <div className="ui-thanh">
                    <Field label="Chụp ảnh kiểm nhận hoặc chọn tệp" hint="Trên điện thoại, bấm để mở máy ảnh chụp hàng về và phiếu giao.">
                      <input type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
                    </Field>
                    <ActionButton
                      variant="phu"
                      action={() => {
                        if (!photoFile) return Promise.reject(new Error('Chưa chụp ảnh hoặc chọn tệp kiểm nhận.'));
                        const fd = new FormData();
                        fd.append('tep', photoFile);
                        fd.append('doiTuong', 'ReceiptInspection');
                        fd.append('doiTuongId', insp.id);
                        return api.upload('/tep', fd);
                      }}
                      onDone={() => {
                        setPhotoFile(null);
                        files.reload();
                      }}
                    >
                      Tải ảnh kiểm nhận
                    </ActionButton>
                  </div>
                )}
                <Status state={files}>
                  {(rows) =>
                    rows.length === 0 ? (
                      <p className="ui-chu-phu ui-chu-nho">Chưa có ảnh kiểm nhận nào.</p>
                    ) : (
                      <ul className="ui-ds-gon" aria-label="Ảnh và tệp kiểm nhận">
                        {rows.map((f) => (
                          <li key={f.id}>
                            <Button variant="chu" small onClick={() => void downloadFile(`/tep/${f.id}`, f.fileName)}>
                              {f.fileName}
                            </Button>{' '}
                            <span className="ui-chu-phu ui-chu-nho">{formatDate(f.createdAt)}</span>
                          </li>
                        ))}
                      </ul>
                    )
                  }
                </Status>

                {insp.phieuTraNcc.length > 0 && (
                  <>
                    <h3 className="ui-tieu-de-nho">Phiếu trả lại nhà cung cấp (TRA_NCC)</h3>
                    <ul className="ui-ds-gon">
                      {insp.phieuTraNcc.map((rv) => (
                        <li key={rv.id}>
                          <a href={href(`phieu-kho/${rv.id}`)}>{rv.soPhieu}</a> · ngày {formatDate(rv.ngay)}{' '}
                          <StatusBadge tone={VOUCHER_STATUS_TONE[rv.trangThai] ?? 'nhap'}>{VOUCHER_STATUS_LABELS[rv.trangThai] ?? rv.trangThai}</StatusBadge>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {hasRemainingReject && (canInspect || canWriteStock) && (
                  <ReturnToSupplierForm inspection={insp} onDone={reloadAll} />
                )}

                {(canInspect || canEditDossier) && (
                  <QualityUpdateForm projectId={voucher.projectId} inspection={insp} onDone={reloadAll} />
                )}
              </>
            )}
          </Card>
        );
      }}
    </Status>
  );
}

// ---------------------------------------------------------------- Biểu mẫu lập / sửa biên bản kiểm nhận (từng dòng một thẻ)

function InspectionEditorForm({
  voucher,
  existing,
  onCancel,
  onSaved,
}: {
  voucher: Voucher;
  existing: ReceiptInspectionDetail | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<InspectionFormState>(() => initInspectionForm(voucher, existing));
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const dossiers = useLoad(
    () => (voucher.projectId ? api.get<MaterialDossierOption[]>(`/du-an/${voucher.projectId}/ho-so-vat-lieu`).catch(() => [] as MaterialDossierOption[]) : Promise.resolve([] as MaterialDossierOption[])),
    [voucher.projectId],
  );

  const set = (change: Partial<InspectionFormState>) => setForm((f) => ({ ...f, ...change }));
  const setLine = (lineId: string, change: Partial<InspectionLineForm>) =>
    setForm((f) => ({ ...f, dong: { ...f.dong, [lineId]: { ...f.dong[lineId]!, ...change } } }));

  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Biểu mẫu biên bản kiểm nhận">
      <div className="ui-luoi-o">
        <DateInput label="Ngày kiểm nhận" value={form.ngayGio} onChange={(e) => set({ ngayGio: e.target.value })} />
        <TextInput label="Địa điểm kiểm nhận" value={form.diaDiem} onChange={(e) => set({ diaDiem: e.target.value })} />
        <TextInput label="Đại diện nhà cung cấp" value={form.daiDienNhaCungCap} onChange={(e) => set({ daiDienNhaCungCap: e.target.value })} />
        <TextInput label="Tư vấn giám sát" value={form.tuVanGiamSat} onChange={(e) => set({ tuVanGiamSat: e.target.value })} />
        <TextInput label="Ghi chú kiểm nhận" value={form.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      </div>

      {/* Điện thoại & máy tính: từng dòng vật tư là một thẻ riêng, không phải cuộn ngang. */}
      <div className="ui-dong-lap" role="group" aria-label="Kiểm nhận từng dòng vật tư">
        <strong>Kết quả kiểm nhận từng dòng vật tư</strong>
        {voucher.dong.map((d) => {
          const line = form.dong[d.id]!;
          const rejectedPositive = isPositiveQty(line.soLuongKhongDat);
          const matchingDossiers = (dossiers.data ?? []).filter((ms) => ms.vatTuId === d.vatTuId);
          return (
            <div key={d.id} className="ui-the-kiem-nhan" role="group" aria-label={`Kiểm nhận ${d.tenVatTu}`}>
              <div className="ui-the-kiem-nhan-dau">
                <strong>
                  {d.maVatTu} — {d.tenVatTu} ({d.donVi})
                </strong>
                <StatusBadge tone={INSPECTION_QUALITY_TONE[line.chatLuong]}>{INSPECTION_QUALITY_LABELS[line.chatLuong]}</StatusBadge>
              </div>
              <div className="ui-luoi-o">
                <TextInput
                  label={`Số lượng giao — ${d.tenVatTu}`}
                  inputMode="decimal"
                  value={line.soLuongGiao}
                  onChange={(e) => setLine(d.id, { soLuongGiao: e.target.value })}
                  hint="Theo phiếu giao hàng của nhà cung cấp."
                />
                <TextInput
                  label={`Số lượng đạt — ${d.tenVatTu}`}
                  inputMode="decimal"
                  value={line.soLuongDat}
                  onChange={(e) => setLine(d.id, { soLuongDat: e.target.value })}
                  hint="Số này sẽ nhập vào sổ kho."
                />
                <TextInput
                  label={`Số lượng không đạt — ${d.tenVatTu}`}
                  inputMode="decimal"
                  value={line.soLuongKhongDat}
                  onChange={(e) => setLine(d.id, { soLuongKhongDat: e.target.value })}
                  hint="Đạt + không đạt phải bằng số lượng giao."
                />
                <SelectInput
                  label={`Lý do không đạt — ${d.tenVatTu}`}
                  required={rejectedPositive}
                  value={line.lyDoKhongDat}
                  onChange={(e) => setLine(d.id, { lyDoKhongDat: e.target.value as '' | InspectionRejectReason })}
                >
                  <option value="">{rejectedPositive ? 'Chọn lý do (bắt buộc)' : 'Không có'}</option>
                  {Object.entries(INSPECTION_REJECT_REASON_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
                {rejectedPositive && (
                  <TextInput
                    label={`Chi tiết không đạt — ${d.tenVatTu}`}
                    value={line.ghiChuKhongDat}
                    onChange={(e) => setLine(d.id, { ghiChuKhongDat: e.target.value })}
                  />
                )}
                <SelectInput
                  label={`Chất lượng — ${d.tenVatTu}`}
                  value={line.chatLuong}
                  onChange={(e) => setLine(d.id, { chatLuong: e.target.value as InspectionQualityStatus })}
                >
                  {Object.entries(INSPECTION_QUALITY_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
                <TextInput
                  label={`Tình trạng bao bì — ${d.tenVatTu}`}
                  value={line.tinhTrangBaoBi}
                  onChange={(e) => setLine(d.id, { tinhTrangBaoBi: e.target.value })}
                />
                {voucher.projectId && (
                  <SelectInput
                    label={`Hồ sơ vật liệu (M6) — ${d.tenVatTu}`}
                    value={line.hoSoVatLieuId}
                    onChange={(e) => setLine(d.id, { hoSoVatLieuId: e.target.value })}
                  >
                    <option value="">Chưa gắn</option>
                    {matchingDossiers.map((ms) => (
                      <option key={ms.id} value={ms.id}>
                        {ms.so}
                        {ms.soLo ? ` — lô ${ms.soLo}` : ''}
                      </option>
                    ))}
                  </SelectInput>
                )}
                <TextInput
                  label={`Ghi chú dòng — ${d.tenVatTu}`}
                  value={line.ghiChu}
                  onChange={(e) => setLine(d.id, { ghiChu: e.target.value })}
                />
              </div>
            </div>
          );
        })}
      </div>

      {voucher.projectId && (
        <div className="ui-thanh">
          <Field label="Chụp ảnh kiểm nhận ngay (tùy chọn)" hint="Trên điện thoại, bấm để chụp ảnh hàng về; ảnh được tải lên ngay khi lưu biên bản.">
            <input type="file" accept="image/*,application/pdf" capture="environment" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
          </Field>
        </div>
      )}

      <div className="ui-nut-cuoi">
        <ActionButton
          action={async () => {
            const payload = toInspectionPayload(voucher, form);
            const saved = existing
              ? await api.put<{ id: string }>(`/phieu-kho/${voucher.id}/kiem-nhan`, payload)
              : await api.post<{ id: string }>(`/phieu-kho/${voucher.id}/kiem-nhan`, payload);
            if (photoFile && saved?.id) {
              const fd = new FormData();
              fd.append('tep', photoFile);
              fd.append('doiTuong', 'ReceiptInspection');
              fd.append('doiTuongId', saved.id);
              await api.upload('/tep', fd);
            }
            return saved;
          }}
          onDone={onSaved}
        >
          {existing ? 'Lưu biên bản đã sửa' : 'Lưu biên bản kiểm nhận'}
        </ActionButton>
        <Button variant="phu" onClick={onCancel}>
          Thôi
        </Button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- Lập phiếu trả lại nhà cung cấp (TRA_NCC)

function ReturnToSupplierForm({ inspection, onDone }: { inspection: ReceiptInspectionDetail; onDone: () => void }) {
  const [date, setDate] = useState('');
  const [docRef, setDocRef] = useState('');
  const [reason, setReason] = useState('');
  const [confirmNow, setConfirmNow] = useState(true);
  const remainingLines = inspection.dong.filter((l) => isPositiveQty(l.soLuongConPhaiTra));
  return (
    <Collapsible title="Lập phiếu trả lại nhà cung cấp (TRA_NCC)">
      <p className="ui-chu-phu ui-chu-nho">
        Chứng từ giao trả phần hàng không đạt cho nhà cung cấp (không ghi sổ nhập/xuất tồn kho). Phần còn phải trả:{' '}
        {remainingLines.map((l) => `${l.tenVatTu} (${formatQuantity(l.soLuongConPhaiTra)} ${l.donVi})`).join(', ')}.
      </p>
      <form className="ui-luoi-o" onSubmit={(e) => e.preventDefault()}>
        <DateInput label="Ngày trả hàng" value={date} onChange={(e) => setDate(e.target.value)} hint="Để trống: ngày hôm nay." />
        <TextInput label="Số chứng từ giao trả" value={docRef} onChange={(e) => setDocRef(e.target.value)} />
        <TextInput label="Lý do trả lại" value={reason} onChange={(e) => setReason(e.target.value)} />
        <CheckInput checked={confirmNow} onChange={(e) => setConfirmNow(e.target.checked)}>
          Xác nhận phiếu trả ngay
        </CheckInput>
        <ActionButton
          action={() =>
            api.post(`/kiem-nhan/${inspection.id}/phieu-tra-ncc`, {
              ...(date ? { ngay: date } : {}),
              soChungTu: docRef.trim() || null,
              lyDo: reason.trim() || null,
              xacNhanNgay: confirmNow,
            })
          }
          onDone={() => {
            setDate('');
            setDocRef('');
            setReason('');
            onDone();
          }}
        >
          Lập phiếu trả nhà cung cấp
        </ActionButton>
      </form>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Cập nhật kết quả chất lượng / thí nghiệm sau kiểm nhận

function QualityUpdateForm({ projectId, inspection, onDone }: { projectId: string | null; inspection: ReceiptInspectionDetail; onDone: () => void }) {
  const [values, setValues] = useState<Record<string, { chatLuong: InspectionQualityStatus; hoSoVatLieuId: string }>>(() =>
    Object.fromEntries(inspection.dong.map((l) => [l.id, { chatLuong: l.chatLuong, hoSoVatLieuId: l.hoSoVatLieuId ?? '' }])),
  );
  const dossiers = useLoad(
    () => (projectId ? api.get<MaterialDossierOption[]>(`/du-an/${projectId}/ho-so-vat-lieu`).catch(() => [] as MaterialDossierOption[]) : Promise.resolve([] as MaterialDossierOption[])),
    [projectId],
  );
  const setLine = (id: string, change: Partial<{ chatLuong: InspectionQualityStatus; hoSoVatLieuId: string }>) =>
    setValues((prev) => ({ ...prev, [id]: { ...prev[id]!, ...change } }));

  return (
    <Collapsible title="Cập nhật kết quả chất lượng / thí nghiệm">
      <p className="ui-chu-phu ui-chu-nho">Cập nhật kết quả sau khi có chứng chỉ thí nghiệm (ví dụ chuyển từ Chờ thí nghiệm sang Đạt) — không làm thay đổi số lượng tồn kho.</p>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-dong-lap">
          {inspection.dong.map((l) => {
            const matching = (dossiers.data ?? []).filter((ms) => ms.vatTuId === l.vatTuId);
            return (
              <div key={l.id} className="ui-luoi-o">
                <SelectInput
                  label={`Kết quả chất lượng — ${l.tenVatTu}`}
                  value={values[l.id]?.chatLuong ?? l.chatLuong}
                  onChange={(e) => setLine(l.id, { chatLuong: e.target.value as InspectionQualityStatus })}
                >
                  {Object.entries(INSPECTION_QUALITY_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
                {projectId && (
                  <SelectInput
                    label={`Gắn hồ sơ vật liệu — ${l.tenVatTu}`}
                    value={values[l.id]?.hoSoVatLieuId ?? ''}
                    onChange={(e) => setLine(l.id, { hoSoVatLieuId: e.target.value })}
                  >
                    <option value="">Không gắn</option>
                    {matching.map((ms) => (
                      <option key={ms.id} value={ms.id}>
                        {ms.so}
                        {ms.soLo ? ` — lô ${ms.soLo}` : ''}
                      </option>
                    ))}
                  </SelectInput>
                )}
              </div>
            );
          })}
        </div>
        <div className="ui-thanh">
          <ActionButton
            variant="phu"
            action={() =>
              api.put(`/kiem-nhan/${inspection.id}/chat-luong`, {
                dong: inspection.dong.map((l) => ({
                  dongKiemNhanId: l.id,
                  chatLuong: values[l.id]?.chatLuong ?? l.chatLuong,
                  hoSoVatLieuId: values[l.id]?.hoSoVatLieuId || null,
                })),
              })
            }
            onDone={onDone}
          >
            Lưu kết quả chất lượng
          </ActionButton>
        </div>
      </form>
    </Collapsible>
  );
}
