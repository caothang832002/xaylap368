// M11-6 (docs/47 mục 6.3, 4.6, 4.7; PL-27, PL-30 — CHUA-DOI-CHIEU): thẻ "Mốc" của chi tiết hợp đồng.
// - Bảng mốc: ngày gốc, số ngày đã gia hạn, ngày hiện hành, ngày thực tế, số ngày chậm — tất cả do máy chủ tính; xem được ngày hiện
//   hành TẠI MỘT NGÀY (gia hạn đã chấp thuận có hiệu lực từ ngày quyết định). Giao diện không cộng ngày, không tính phạt chậm tiến độ.
// - Thêm, sửa mốc (quyền THAY_DOI_LAP), ghi ngày thực tế đạt mốc (THAY_DOI_GHI_KET_QUA) trong hộp thoại; lỗi máy chủ hiện cạnh nút.
// - Mục cấu hình thay đổi của TỪNG hợp đồng (THAY_DOI_CAU_HINH): số ngày phải thông báo (PL-30 — điều khoản của hợp đồng, phần mềm
//   không lấy từ quy định khi chưa đối chiếu) và cờ thanh toán phát sinh đã chấp thuận trước phụ lục (TC-PL-018; mặc định tắt).
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad, usePermission } from '../components/common';
import { Button, Card, DateInput, Dialog, EmptyState, Notice, SelectInput, StatusBadge, Table, TextInput } from '../components/ui';
import { delayText, emptyMilestone, MILESTONE_KIND_LABELS, milestoneToForm, toContractSettingPayload, toMilestonePayload, todayInput, type Milestone, type MilestoneBoard, type MilestoneForm } from '../changes/model';
import { formatDate } from '../format';
import { href } from '../router';

export function ContractMilestonesTab({ contractId, projectId }: { contractId: string; projectId: string }) {
  const [at, setAt] = useState('');
  const board = useLoad(() => api.get<MilestoneBoard>(`/hop-dong/${contractId}/moc${at ? `?ngay=${at}` : ''}`), [contractId, at]);
  const canEdit = usePermission('THAY_DOI_LAP', projectId);
  const canRecord = usePermission('THAY_DOI_GHI_KET_QUA', projectId);
  const canConfigure = usePermission('THAY_DOI_CAU_HINH', projectId);
  const [editing, setEditing] = useState<Milestone | 'MOI' | null>(null);
  const [recording, setRecording] = useState<Milestone | null>(null);
  return (
    <>
      <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Xem mốc tại một ngày">
        <DateInput label="Xem ngày hiện hành tại ngày" value={at} onChange={(e) => setAt(e.target.value)} hint="Để trống = hôm nay. Gia hạn chỉ được tính từ ngày có quyết định chấp thuận." />
        {at && (
          <Button variant="phu" onClick={() => setAt('')}>
            Về hôm nay
          </Button>
        )}
        {canEdit && <Button onClick={() => setEditing('MOI')}>Thêm mốc</Button>}
      </div>
      <Status state={board}>
        {(b) => (
          <>
            {b.moc.length === 0 ? (
              <EmptyState title="Hợp đồng chưa có mốc nào." hint="Hợp đồng có thời hạn thực hiện thì mốc hoàn thành được tạo sẵn; hợp đồng chưa khai thời hạn thì thêm mốc bằng tay." />
            ) : (
              <Table aria-label="Mốc hợp đồng">
                <thead>
                  <tr>
                    <th>Mã</th>
                    <th>Mốc</th>
                    <th>Ngày gốc</th>
                    <th className="num">Số ngày đã gia hạn</th>
                    <th>Ngày hiện hành</th>
                    <th>Ngày thực tế</th>
                    <th>Tình trạng</th>
                    {(canEdit || canRecord) && <th>Thao tác</th>}
                  </tr>
                </thead>
                <tbody>
                  {b.moc.map((m) => (
                    <tr key={m.id}>
                      <td>{m.ma}</td>
                      <td className="ui-cot-rong">
                        {m.ten}
                        <div className="ui-chu-phu ui-chu-nho">{MILESTONE_KIND_LABELS[m.loai] ?? m.loai}</div>
                        {m.giaHan.map((g) => (
                          <div key={g.thayDoiId} className="ui-chu-phu ui-chu-nho">
                            <a href={href(`thay-doi/${g.thayDoiId}`)}>{g.so}</a>: {g.soNgay > 0 ? `+${g.soNgay}` : g.soNgay} ngày, quyết định {formatDate(g.ngayQuyetDinh)}
                            {!g.daTinh && ' (chưa tính tại ngày đang xem)'}
                          </div>
                        ))}
                      </td>
                      <td className="ui-khong-xuong-dong">{formatDate(m.ngayGoc)}</td>
                      <td className="num">{m.soNgayDaGiaHan}</td>
                      <td className="ui-khong-xuong-dong">
                        <strong>{formatDate(m.ngayHienHanh)}</strong>
                      </td>
                      <td className="ui-khong-xuong-dong">{m.ngayThucTe ? formatDate(m.ngayThucTe) : '—'}</td>
                      <td>
                        <StatusBadge tone={m.soNgayCham > 0 ? 'loi' : m.daDat ? 'dat' : 'nhap'}>{delayText(m)}</StatusBadge>
                      </td>
                      {(canEdit || canRecord) && (
                        <td>
                          <span className="ui-thanh">
                            {canRecord && (
                              <Button variant="phu" small onClick={() => setRecording(m)}>
                                Ghi ngày thực tế {m.ma}
                              </Button>
                            )}
                            {canEdit && (
                              <Button variant="phu" small onClick={() => setEditing(m)}>
                                Sửa mốc {m.ma}
                              </Button>
                            )}
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            <p className="ui-chu-phu ui-chu-nho">
              Đang xem tại ngày {formatDate(b.ngay)}. Ngày hiện hành = ngày gốc + các lần gia hạn đã được chấp thuận tính đến ngày đang xem. Số ngày chậm chỉ để theo dõi: phần mềm không tính tiền phạt chậm tiến độ (quy tắc PL-27 đang CHUA-DOI-CHIEU).
            </p>
            <ContractSetting contractId={contractId} board={b} canConfigure={canConfigure} reload={board.reload} />
          </>
        )}
      </Status>
      {editing && <MilestoneDialog contractId={contractId} target={editing} onClose={() => setEditing(null)} reload={board.reload} />}
      {recording && <ActualDialog milestone={recording} onClose={() => setRecording(null)} reload={board.reload} />}
    </>
  );
}

function MilestoneDialog({ contractId, target, onClose, reload }: { contractId: string; target: Milestone | 'MOI'; onClose: () => void; reload: () => void }) {
  const [form, setForm] = useState<MilestoneForm>(() => (target === 'MOI' ? emptyMilestone() : milestoneToForm(target)));
  const set = (change: Partial<MilestoneForm>) => setForm((old) => ({ ...old, ...change }));
  const title = target === 'MOI' ? 'Thêm mốc hợp đồng' : `Sửa mốc ${target.ma}`;
  return (
    <Dialog open title={title} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
        <div className="ui-luoi-o">
          <TextInput label="Mã mốc" required maxLength={30} value={form.ma} onChange={(e) => set({ ma: e.target.value })} />
          <TextInput label="Tên mốc" required maxLength={300} value={form.ten} onChange={(e) => set({ ten: e.target.value })} />
          <SelectInput label="Loại mốc" required value={form.loai} onChange={(e) => set({ loai: e.target.value })}>
            {Object.entries(MILESTONE_KIND_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Ngày gốc theo hợp đồng" required value={form.ngayGoc} onChange={(e) => set({ ngayGoc: e.target.value })} hint="Ngày ghi trong hợp đồng, chưa cộng gia hạn. Gia hạn đi qua thay đổi hợp đồng loại gia hạn." />
          <TextInput label="Thứ tự hiển thị" inputMode="numeric" value={form.thuTu} onChange={(e) => set({ thuTu: e.target.value.replace(/\D/g, '') })} />
        </div>
        <div className="ui-thanh">
          <ActionButton
            action={async () => (target === 'MOI' ? api.post(`/hop-dong/${contractId}/moc`, toMilestonePayload(form)) : api.put(`/moc/${target.id}`, toMilestonePayload(form)))}
            onDone={() => {
              onClose();
              reload();
            }}
          >
            Lưu mốc
          </ActionButton>
          <Button variant="phu" onClick={onClose}>
            Đóng, không lưu
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ActualDialog({ milestone, onClose, reload }: { milestone: Milestone; onClose: () => void; reload: () => void }) {
  const [date, setDate] = useState(milestone.ngayThucTe?.slice(0, 10) ?? '');
  const title = `Ngày thực tế đạt mốc ${milestone.ma}`;
  const done = () => {
    onClose();
    reload();
  };
  return (
    <Dialog open title={title} onClose={onClose}>
      <form onSubmit={(e) => e.preventDefault()} aria-label={title}>
        <p className="ui-chu-phu">
          {milestone.ten} — ngày hiện hành {formatDate(milestone.ngayHienHanh)}. Ngày thực tế do người có trách nhiệm ghi theo hồ sơ; phần mềm không tự suy ra.
        </p>
        <DateInput label="Ngày thực tế đạt mốc" required max={todayInput()} value={date} onChange={(e) => setDate(e.target.value)} />
        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              if (!date) throw new Error('Cần ghi ngày thực tế đạt mốc.');
              return api.post(`/moc/${milestone.id}/thuc-te`, { ngay: date });
            }}
            onDone={done}
          >
            Ghi ngày thực tế
          </ActionButton>
          {milestone.ngayThucTe && (
            <ActionButton variant="phu" action={() => api.post(`/moc/${milestone.id}/thuc-te`, { ngay: null })} onDone={done} confirm="Bỏ ngày thực tế đã ghi? Mốc trở lại trạng thái chưa đạt.">
              Bỏ ngày đã ghi
            </ActionButton>
          )}
          <Button variant="phu" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Mục cấu hình thay đổi của hợp đồng: số ngày phải thông báo (PL-30) và cờ thanh toán phát sinh trước phụ lục (TC-PL-018). */
function ContractSetting({ contractId, board, canConfigure, reload }: { contractId: string; board: MilestoneBoard; canConfigure: boolean; reload: () => void }) {
  const [form, setForm] = useState({ soNgayThongBao: board.soNgayThongBao === null ? '' : String(board.soNgayThongBao), thanhToanTruocPhuLuc: board.thanhToanTruocPhuLuc === null ? '' : board.thanhToanTruocPhuLuc ? 'BAT' : 'TAT' });
  const payText = board.thanhToanTruocPhuLuc === null ? 'Theo mặc định của công ty' : board.thanhToanTruocPhuLuc ? 'Cho thanh toán trước phụ lục' : 'Chỉ thanh toán khi phụ lục có hiệu lực';
  return (
    <Card title="Thay đổi hợp đồng: điều khoản riêng của hợp đồng này">
      {board.soNgayThongBao === null && (
        <Notice passive tone="cho" title="Chưa khai số ngày phải thông báo:">
          Phần mềm chưa tính được hạn thông báo với bên giao thầu cho các thay đổi của hợp đồng này và không nhắc (quy tắc PL-30-HAN-THONG-BAO, CHUA-DOI-CHIEU — chỉ cảnh báo). Số ngày lấy theo điều khoản của hợp đồng.
        </Notice>
      )}
      {canConfigure ? (
        <form onSubmit={(e) => e.preventDefault()} aria-label="Điều khoản thay đổi của hợp đồng">
          <div className="ui-luoi-o">
            <TextInput label="Số ngày phải thông báo kể từ ngày xảy ra sự việc" inputMode="numeric" value={form.soNgayThongBao} onChange={(e) => setForm((old) => ({ ...old, soNgayThongBao: e.target.value.replace(/\D/g, '') }))} hint="Theo điều khoản hợp đồng; để trống nếu hợp đồng không quy định. Đổi số ngày thì hạn thông báo của các thay đổi được tính lại." />
            <SelectInput label="Thanh toán phát sinh đã chấp thuận trước khi có phụ lục" value={form.thanhToanTruocPhuLuc} onChange={(e) => setForm((old) => ({ ...old, thanhToanTruocPhuLuc: e.target.value }))} hint="Phát sinh CHƯA được chấp thuận thì không bao giờ thanh toán (TC-PL-018).">
              <option value="">Theo mặc định của công ty</option>
              <option value="BAT">Cho thanh toán trước phụ lục</option>
              <option value="TAT">Chỉ thanh toán khi phụ lục có hiệu lực</option>
            </SelectInput>
          </div>
          <div className="ui-thanh">
            <ActionButton action={async () => api.put(`/hop-dong/${contractId}/cau-hinh-thay-doi`, toContractSettingPayload(form))} onDone={reload}>
              Lưu điều khoản
            </ActionButton>
          </div>
        </form>
      ) : (
        <dl className="ui-thong-tin">
          <dt>Số ngày phải thông báo</dt>
          <dd>{board.soNgayThongBao === null ? 'Chưa khai' : `${board.soNgayThongBao} ngày kể từ ngày xảy ra sự việc`}</dd>
          <dt>Thanh toán phát sinh trước phụ lục</dt>
          <dd>{payText}</dd>
        </dl>
      )}
    </Card>
  );
}

/** Từ trung tâm nhắc hạn (dòng nhắc loại "Mốc hợp đồng" chỉ có mã mốc): tra hợp đồng của mốc rồi mở thẻ Mốc của hợp đồng đó. */
export function MilestoneRedirect({ id }: { id: string }) {
  const milestone = useLoad(() => api.get<Milestone>(`/moc/${id}`), [id]);
  const contractId = milestone.data?.hopDongId;
  // GD-25c (góp ý GY-0004): THAY bước lịch sử của trang chuyển tiếp, không thêm bước. Thêm bước thì bấm Quay lại (về Điều hành,
  // Nhắc hạn) rơi vào `moc/<mã>` và bị đẩy tới thẻ Mốc lần nữa — người dùng không quay lại được.
  useEffect(() => {
    if (contractId) window.location.replace(href(`hop-dong/${contractId}/moc`));
  }, [contractId]);
  return (
    <section>
      <Status state={milestone}>{() => <p className="ui-chu-phu">Đang mở thẻ Mốc của hợp đồng…</p>}</Status>
    </section>
  );
}
