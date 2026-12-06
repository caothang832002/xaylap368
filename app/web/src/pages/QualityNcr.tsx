// M31-7 (docs/64 mục 6.1–6.3; PL-77 — CANH_BAO, chưa đối chiếu): màn hình NCR trên API M31-3.
// Danh sách bảng hoặc thẻ theo cột trạng thái; chi tiết có phân tích, kiểm tra lại, liên kết, trạng thái theo bên.
// Nút "Nâng thành NCR" ở tồn tại, cảnh báo khi lập biên bản nghiệm thu (không ngăn lưu), "Báo đã sửa NCR" ở cổng thầu phụ.
// Không thêm quyền, không thêm bảng. Máy chủ vẫn là nơi từ chối.
import { useState } from 'react';
import { api } from '../api';
import { ObjectChatActions } from '../chat/ObjectChatActions';
import { ActionButton, Status, useLoad } from '../components/common';
import {
  Button, Card, CheckInput, DataTable, Dialog, FormActions, Notice, SelectInput, StatusBadge, TextArea, TextInput, type Column,
} from '../components/ui';
import { EvidencePhotos } from '../evidence/EvidencePhotos';
import { columnsOf } from '../fieldwork/party-status';
import { PartyStatusPanel } from '../fieldwork/PartyStatus';
import { HISTORY_LABELS, ISSUE_SEVERITY_LABELS, ISSUE_SEVERITY_TONE, ISSUE_STATUS_LABELS, ISSUE_STATUS_TONE, type HistoryRow } from '../fieldwork/model';
import { formatDate } from '../format';
import {
  ACCEPTANCE_WARNING_NOTE, analysisBody, DEFAULT_CAUSE_GROUPS, DETECTION_LABELS, DISPOSITION_LABELS, filterNcrs, LEGAL_NOTE, linkItems, NCR_STATUS_ORDER,
  showReportFixed, SUBCONTRACTOR_DISPOSITIONS, upgradeBody, verifyBody, warningQuery,
  type AnalysisForm, type NcrLinks, type UpgradeForm,
} from '../quality/ncr-model';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import { AssignWorkButton } from '../work/AssignWorkButton';
import type { IssueRow } from '../external/model';

type Can = (permission: string) => boolean;

export interface NcrHeader {
  id: string;
  so: string;
  tonTaiId: string;
  soTonTai: string;
  duAnId: string;
  tieuDe: string;
  viTri: string;
  mucDo: string;
  trangThai: string;
  hanSua: string | null;
  quaHan: boolean;
  soNgayQuaHan: number;
  nguonPhatHien: string;
  donViChiuTrachNhiem: string;
  nguoiXuLyId: string;
  huongXuLy: string | null;
  soLanTraLai: number;
  soLanKiemTraLai: number;
}

export interface NcrDetail extends NcrHeader {
  moTa: string | null;
  khoiLuongAnhHuong: string | null;
  donViKhoiLuong: string | null;
  lyTrinh: string | null;
  nguoiXuLy: string | null;
  nguoiMo: string | null;
  phanTich: AnalysisForm & { nguoiGhi: string | null; ghiLuc: string | null; conThieu: string[]; moTaNguyenNhan: string | null; bienPhapKhacPhuc: string | null; bienPhapPhongNgua: string | null; ghiChuLoaiBo: string | null; huongXuLy: string | null };
  chapThuanNhuongBo: { daCo: boolean; ben: string | null; tenNguoi: string | null; thoiDiem: string | null } | null;
  kiemTraLai: { id: string; ketQua: string; ghiChu: string | null; nguoiKiemTra: string | null; luc: string }[];
  lienKet: NcrLinks;
  baoDaSuaDuoc: boolean;
  nguoiXemKhongTuDong: boolean;
  ghiChuPhapLy: string;
  lichSu: HistoryRow[];
}

interface WarningRow {
  ma: string;
  muc: string;
  loai: string;
  noiDung: string;
  nghiemTrong: boolean;
  duongDan?: string | null;
}

const NCR_HISTORY: Record<string, string> = {
  ...HISTORY_LABELS,
  NANG_NCR: 'Nâng thành NCR',
  PHAN_TICH: 'Ghi phân tích',
  THAU_PHU_PHAN_TICH: 'Thầu phụ ghi phân tích',
  CHAP_THUAN_NHUONG_BO: 'Ghi nhận chấp thuận nhượng bộ',
};

const dateTime = (value: string | null) => (value ? `${formatDate(value)} ${new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : '—');

function useCauseGroups() {
  const state = useLoad(async () => {
    try {
      const config = await api.get<{ nhomNguyenNhan?: string[] }>('/chat-luong/cau-hinh');
      return config.nhomNguyenNhan?.length ? config.nhomNguyenNhan : [...DEFAULT_CAUSE_GROUPS];
    } catch {
      return [...DEFAULT_CAUSE_GROUPS];
    }
  }, []);
  return state.data ?? [...DEFAULT_CAUSE_GROUPS];
}

export function NcrTab({ projectId, itemId, can, meId }: { projectId: string; itemId: string | null; can: Can; meId: string | null }) {
  if (itemId) return <NcrDetailView projectId={projectId} id={itemId} can={can} meId={meId} />;
  return <NcrList projectId={projectId} />;
}

function NcrList({ projectId }: { projectId: string }) {
  const list = useLoad(() => api.get<NcrHeader[]>(`/du-an/${projectId}/chat-luong/ncr`), [projectId]);
  const narrow = useNarrow();
  const [cards, setCards] = useState(false);
  const [mucDo, setMucDo] = useState('');
  const [donVi, setDonVi] = useState('');
  const [quaHan, setQuaHan] = useState(false);
  return (
    <Status state={list}>
      {(rows) => {
        const filtered = filterNcrs(rows, { mucDo, donVi, quaHan });
        const filtering = Boolean(mucDo || donVi.trim() || quaHan);
        const showCards = cards && !narrow && filtered.length > 0;
        const statuses = columnsOf(showCards ? filtered : [], NCR_STATUS_ORDER);
        const columns: Column<NcrHeader>[] = [
          { key: 'so', header: 'Số NCR', render: (r) => <a href={href(`du-an/${projectId}/chat-luong/ncr/${r.id}`)}>{r.so}</a> },
          { key: 'ton-tai', header: 'Tồn tại', render: (r) => r.soTonTai },
          { key: 'tieu-de', header: 'Nội dung', wide: true, render: (r) => r.tieuDe },
          { key: 'muc-do', header: 'Mức độ', render: (r) => <StatusBadge tone={ISSUE_SEVERITY_TONE[r.mucDo] ?? 'nhap'}>{ISSUE_SEVERITY_LABELS[r.mucDo] ?? r.mucDo}</StatusBadge> },
          { key: 'don-vi', header: 'Đơn vị chịu trách nhiệm', render: (r) => r.donViChiuTrachNhiem },
          { key: 'han', header: 'Hạn sửa', render: (r) => formatDate(r.hanSua) },
          { key: 'trang-thai', header: 'Trạng thái', render: (r) => <StatusBadge tone={ISSUE_STATUS_TONE[r.trangThai] ?? 'nhap'}>{ISSUE_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
          { key: 'qua-han', header: 'Quá hạn', render: (r) => (r.quaHan ? <StatusBadge tone="loi">quá hạn {r.soNgayQuaHan} ngày</StatusBadge> : '—') },
        ];
        return (
          <>
            <Notice tone="tin" passive>{LEGAL_NOTE}</Notice>
            <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Lọc NCR">
              <SelectInput label="Mức độ" value={mucDo} onChange={(e) => setMucDo(e.target.value)}>
                <option value="">Mọi mức độ</option>
                {Object.entries(ISSUE_SEVERITY_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
              </SelectInput>
              <TextInput label="Đơn vị chịu trách nhiệm" value={donVi} onChange={(e) => setDonVi(e.target.value)} />
              <CheckInput checked={quaHan} onChange={(e) => setQuaHan(e.target.checked)}>Chỉ quá hạn</CheckInput>
              {!narrow && (
                <Button variant="phu" className="bo-cuc-chi-may-tinh" aria-pressed={cards} onClick={() => setCards((value) => !value)}>
                  {cards ? 'Dạng danh sách' : 'Dạng thẻ theo cột'}
                </Button>
              )}
            </div>
            {filtering && filtered.length === 0 ? (
              <Notice passive>Không có NCR khớp bộ lọc.</Notice>
            ) : showCards ? (
              <div className="ui-cot-trang-thai bo-cuc-chi-may-tinh" aria-label="NCR theo trạng thái">
                {statuses.map((status) => {
                  const items = filtered.filter((row) => row.trangThai === status);
                  return (
                    <section key={status} className="ui-cot-trang-thai-cot" aria-label={`${ISSUE_STATUS_LABELS[status] ?? status}: ${items.length} NCR`}>
                      <h3>{ISSUE_STATUS_LABELS[status] ?? status} <span className="ui-chu-phu">({items.length})</span></h3>
                      {items.map((row) => (
                        <a key={row.id} className="ui-the ui-the-chon" href={href(`du-an/${projectId}/chat-luong/ncr/${row.id}`)}>
                          <strong>{row.so}</strong>
                          <div>{row.tieuDe}</div>
                          <div className="ui-chu-phu">{row.donViChiuTrachNhiem}</div>
                        </a>
                      ))}
                    </section>
                  );
                })}
              </div>
            ) : (
              <DataTable
                caption="Danh sách NCR"
                columns={columns}
                rows={filtered}
                rowKey={(row) => row.id}
                rowTone={(row) => (row.quaHan || row.mucDo === 'NGHIEM_TRONG' ? 'loi' : row.trangThai === 'DA_SUA' ? 'cho' : undefined)}
                empty={{ title: 'Chưa có NCR nào.', hint: 'NCR mở từ phiếu kiểm tra, thí nghiệm, hoặc nâng từ tồn tại chất lượng.' }}
              />
            )}
          </>
        );
      }}
    </Status>
  );
}

function NcrDetailView({ projectId, id, can, meId }: { projectId: string; id: string; can: Can; meId: string | null }) {
  const detail = useLoad(() => api.get<NcrDetail>(`/chat-luong/ncr/${id}`), [id]);
  const tasks = useLoad(async () => {
    try {
      return await api.get<{ viecDaGiao: { id: string; so: string; tieuDe: string | null; trangThai: string }[] }>(`/chat-luong/ncr/${id}/giao-viec`);
    } catch {
      return { viecDaGiao: [] };
    }
  }, [id]);
  const reload = () => detail.reload();
  return (
    <Status state={detail}>
      {(row) => {
        const live = row.trangThai === 'MO' || row.trangThai === 'DA_SUA';
        const mayEdit = row.trangThai === 'MO' && (can('CHAT_LUONG_LAP') || (meId !== null && meId === row.nguoiXuLyId));
        const mayVerify = row.trangThai === 'DA_SUA' && can('CHAT_LUONG_KET_LUAN') && can('TON_TAI_DONG');
        const mayConcession = row.huongXuLy === 'CHAP_NHAN_NHUONG_BO' && live && (can('CHAT_LUONG_KE_HOACH') || can('CHAT_LUONG_KET_LUAN'));
        const links = linkItems(projectId, row.tonTaiId, row.soTonTai, row.lienKet);
        return (
          <>
            <Card
              title={`${row.so} — tồn tại ${row.soTonTai}`}
              actions={
                <>
                  <AssignWorkButton projectId={projectId} loai="NCR" ma={row.id} nhan={`${row.so}: ${row.tieuDe}`} />
                  <ObjectChatActions loai="NCR" ma={row.id} />
                  <StatusBadge tone={ISSUE_SEVERITY_TONE[row.mucDo] ?? 'nhap'}>{ISSUE_SEVERITY_LABELS[row.mucDo] ?? row.mucDo}</StatusBadge>
                  <StatusBadge tone={ISSUE_STATUS_TONE[row.trangThai] ?? 'nhap'}>{ISSUE_STATUS_LABELS[row.trangThai] ?? row.trangThai}</StatusBadge>
                  <a href={href(`du-an/${projectId}/chat-luong/ncr`)}>Danh sách NCR</a>
                </>
              }
            >
              <p className="ui-chu-phu">
                {row.tieuDe} · vị trí: {row.viTri} · hạn sửa {formatDate(row.hanSua)} · đơn vị {row.donViChiuTrachNhiem} · người xử lý {row.nguoiXuLy ?? '—'} · người mở {row.nguoiMo ?? '—'}
                {row.quaHan ? ` · quá hạn ${row.soNgayQuaHan} ngày` : ''}
              </p>
              <p className="ui-chu-phu">Nguồn phát hiện: {DETECTION_LABELS[row.nguonPhatHien] ?? row.nguonPhatHien}{row.lyTrinh ? ` · lý trình ${row.lyTrinh}` : ''}{row.khoiLuongAnhHuong ? ` · khối lượng ảnh hưởng ${row.khoiLuongAnhHuong} ${row.donViKhoiLuong ?? ''}` : ''}</p>
              {row.moTa && <p>{row.moTa}</p>}
              <Notice tone="tin" passive>{row.ghiChuPhapLy || LEGAL_NOTE}</Notice>
            </Card>

            <Card title="Phân tích và xử lý">
              <AnalysisSummary row={row} />
              {row.trangThai === 'MO' && !showReportFixed(row) && (
                <Notice passive tone="cho" title="Chưa báo đã sửa được">
                  Còn thiếu: {row.phanTich.conThieu.length ? row.phanTich.conThieu.join(', ') : 'đủ phân tích theo máy chủ, hãy tải lại'}.
                </Notice>
              )}
              {showReportFixed(row) && <ReportFixedDialog issueId={row.tonTaiId} onDone={reload} />}
              {mayEdit && <AnalysisEditor key={row.phanTich.ghiLuc ?? 'chua-ghi'} ncrId={row.id} initial={row.phanTich} subcontractor={false} onDone={reload} />}
              {mayConcession && <ConcessionDialog ncrId={row.id} onDone={reload} />}
            </Card>

            <Card title="Kiểm tra lại">
              {row.kiemTraLai.length === 0 ? (
                <p className="ui-chu-phu">Chưa có lần kiểm tra lại.</p>
              ) : (
                <ul className="ui-ds-gon" aria-label="Lịch sử kiểm tra lại">
                  {row.kiemTraLai.map((item) => (
                    <li key={item.id}>
                      {dateTime(item.luc)} — {item.ketQua === 'DAT' ? 'Đạt' : 'Không đạt'}
                      {item.nguoiKiemTra ? ` — ${item.nguoiKiemTra}` : ''}
                      {item.ghiChu ? `: ${item.ghiChu}` : ''}
                    </li>
                  ))}
                </ul>
              )}
              {row.trangThai === 'DA_SUA' && row.nguoiXemKhongTuDong && (
                <Notice passive tone="cho" title="Bạn không tự đóng NCR này">
                  Người mở hoặc người chịu trách nhiệm xử lý không tự ghi đạt. Bạn vẫn ghi được lần kiểm tra không đạt.
                </Notice>
              )}
              {mayVerify && <VerifyDialog ncrId={row.id} blockPass={row.nguoiXemKhongTuDong} onDone={reload} />}
            </Card>

            <Card title="Liên kết">
              <ul className="ui-ds-gon">
                {links.map((item) => (
                  <li key={item.duongDan}><a href={href(item.duongDan)}>{item.nhan}</a></li>
                ))}
              </ul>
            </Card>

            <EvidencePhotos title="Ảnh trước khi sửa" doiTuong="SiteIssue" doiTuongId={row.tonTaiId} canAdd={live && can('CHAT_LUONG_LAP')} emptyText="Chưa có ảnh tồn tại." onChange={reload} />
            <EvidencePhotos title="Ảnh sau sửa" doiTuong="SiteIssueFix" doiTuongId={row.tonTaiId} canAdd={row.trangThai === 'MO' && (can('CHAT_LUONG_LAP') || meId === row.nguoiXuLyId)} emptyText="Chưa có ảnh sau sửa." onChange={reload} />
            <EvidencePhotos title="Ảnh và tệp của NCR" doiTuong="NonConformance" doiTuongId={row.id} canAdd={can('CHAT_LUONG_LAP') || can('CHAT_LUONG_KET_LUAN') || can('CHAT_LUONG_KE_HOACH')} allowFiles emptyText="Chưa có tệp đính vào NCR." onChange={reload} />

            {(tasks.data?.viecDaGiao.length ?? 0) > 0 && (
              <Card title="Việc đã giao">
                <ul className="ui-ds-gon">
                  {tasks.data?.viecDaGiao.map((task) => (
                    <li key={task.id}><a href={href(`cong-viec/${task.id}`)}>{task.so}{task.tieuDe ? ` — ${task.tieuDe}` : ''}</a></li>
                  ))}
                </ul>
              </Card>
            )}

            <PartyStatusPanel projectId={projectId} objectType="NCR" objectId={row.id} onChange={reload} />

            <Card title="Lịch sử thao tác">
              {row.lichSu.length === 0 ? (
                <p className="ui-chu-phu">Chưa có lịch sử.</p>
              ) : (
                <ul className="ui-ds-gon" aria-label="Lịch sử thao tác NCR">
                  {row.lichSu.map((item, index) => (
                    <li key={`${item.luc}-${index}`}>
                      {dateTime(item.luc)} — {NCR_HISTORY[item.thaoTac] ?? item.thaoTac}
                      {item.nguoi ? ` — ${item.nguoi}` : ''}
                      {item.ghiChu ? `: ${item.ghiChu}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        );
      }}
    </Status>
  );
}

function AnalysisSummary({ row }: { row: NcrDetail }) {
  const analysis = row.phanTich;
  return (
    <p>
      Nhóm nguyên nhân: {analysis.nhomNguyenNhan.length ? analysis.nhomNguyenNhan.join(', ') : '—'}
      {' · '}hướng xử lý: {analysis.huongXuLy ? (DISPOSITION_LABELS[analysis.huongXuLy] ?? analysis.huongXuLy) : '—'}
      {analysis.moTaNguyenNhan ? ` · nguyên nhân: ${analysis.moTaNguyenNhan}` : ''}
      {analysis.bienPhapKhacPhuc ? ` · khắc phục: ${analysis.bienPhapKhacPhuc}` : ''}
      {analysis.bienPhapPhongNgua ? ` · phòng ngừa: ${analysis.bienPhapPhongNgua}` : ''}
      {analysis.ghiChuLoaiBo ? ` · loại bỏ: ${analysis.ghiChuLoaiBo}` : ''}
      {row.chapThuanNhuongBo ? ` · chấp thuận nhượng bộ: ${row.chapThuanNhuongBo.daCo ? `${row.chapThuanNhuongBo.tenNguoi ?? 'đã có'} (${dateTime(row.chapThuanNhuongBo.thoiDiem)})` : 'chưa đủ'}` : ''}
      {row.soLanTraLai > 0 ? ` · đã trả lại ${row.soLanTraLai} lần` : ''}
    </p>
  );
}

function AnalysisFields({ form, set, groups, dispositions }: { form: AnalysisForm; set: (patch: Partial<AnalysisForm>) => void; groups: readonly string[]; dispositions: readonly string[] }) {
  const toggle = (name: string) => set({ nhomNguyenNhan: form.nhomNguyenNhan.includes(name) ? form.nhomNguyenNhan.filter((item) => item !== name) : [...form.nhomNguyenNhan, name] });
  return (
    <>
      <div role="group" aria-label="Nhóm nguyên nhân">
        {groups.map((name) => (
          <CheckInput key={name} checked={form.nhomNguyenNhan.includes(name)} onChange={() => toggle(name)}>{name}</CheckInput>
        ))}
      </div>
      <TextArea label="Mô tả nguyên nhân" value={form.moTaNguyenNhan} onChange={(e) => set({ moTaNguyenNhan: e.target.value })} />
      <SelectInput label="Hướng xử lý" value={form.huongXuLy} onChange={(e) => set({ huongXuLy: e.target.value })}>
        <option value="">Chọn hướng xử lý</option>
        {dispositions.map((code) => <option key={code} value={code}>{DISPOSITION_LABELS[code] ?? code}</option>)}
      </SelectInput>
      <TextArea label="Biện pháp khắc phục" value={form.bienPhapKhacPhuc} onChange={(e) => set({ bienPhapKhacPhuc: e.target.value })} />
      <TextArea label="Biện pháp phòng ngừa" value={form.bienPhapPhongNgua} onChange={(e) => set({ bienPhapPhongNgua: e.target.value })} />
      {form.huongXuLy === 'LOAI_BO' && <TextArea label="Ghi chú cách loại bỏ" value={form.ghiChuLoaiBo} onChange={(e) => set({ ghiChuLoaiBo: e.target.value })} />}
    </>
  );
}

function AnalysisEditor({ ncrId, initial, subcontractor, onDone }: { ncrId: string; initial: { nhomNguyenNhan: string[]; moTaNguyenNhan: string | null; huongXuLy: string | null; bienPhapKhacPhuc: string | null; bienPhapPhongNgua: string | null; ghiChuLoaiBo: string | null }; subcontractor: boolean; onDone: () => void }) {
  const groups = useCauseGroups();
  const [form, setForm] = useState<AnalysisForm>({
    nhomNguyenNhan: [...initial.nhomNguyenNhan],
    moTaNguyenNhan: initial.moTaNguyenNhan ?? '',
    huongXuLy: initial.huongXuLy ?? '',
    bienPhapKhacPhuc: initial.bienPhapKhacPhuc ?? '',
    bienPhapPhongNgua: initial.bienPhapPhongNgua ?? '',
    ghiChuLoaiBo: initial.ghiChuLoaiBo ?? '',
  });
  const dispositions = subcontractor ? SUBCONTRACTOR_DISPOSITIONS : Object.keys(DISPOSITION_LABELS);
  return (
    <form onSubmit={(e) => e.preventDefault()} aria-label="Phân tích NCR">
      <AnalysisFields form={form} set={(patch) => setForm((current) => ({ ...current, ...patch }))} groups={groups} dispositions={dispositions} />
      <FormActions>
        <ActionButton action={() => api.put(subcontractor ? `/thau-phu/ncr/${ncrId}/phan-tich` : `/chat-luong/ncr/${ncrId}/phan-tich`, analysisBody(form, subcontractor))} onDone={onDone}>
          Lưu phân tích
        </ActionButton>
      </FormActions>
    </form>
  );
}

function ReportFixedDialog({ issueId, onDone }: { issueId: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  return (
    <div className="ui-thanh">
      <TextInput label="Ghi chú đã sửa" value={note} onChange={(e) => setNote(e.target.value)} />
      <ActionButton action={() => api.post(`/ton-tai/${issueId}/da-sua`, { ghiChu: note.trim() || null })} onDone={onDone}>
        Báo đã sửa
      </ActionButton>
      <span className="ui-chu-phu ui-chu-nho">Cần có ảnh sau sửa của lần sửa này.</span>
    </div>
  );
}

function VerifyDialog({ ncrId, blockPass, onDone }: { ncrId: string; blockPass: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [ketQua, setKetQua] = useState(blockPass ? 'KHONG_DAT' : 'DAT');
  const [ghiChu, setGhiChu] = useState('');
  if (!open) {
    return <Button variant="phu" onClick={() => setOpen(true)}>Ghi kiểm tra lại</Button>;
  }
  return (
    <Dialog open title="Ghi kiểm tra lại" onClose={() => setOpen(false)}>
      <SelectInput label="Kết quả" value={ketQua} onChange={(e) => setKetQua(e.target.value)}>
        {!blockPass && <option value="DAT">Đạt — đóng NCR</option>}
        <option value="KHONG_DAT">Không đạt — trả về chưa sửa</option>
      </SelectInput>
      <TextArea label="Ghi chú" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)} />
      <FormActions>
        <ActionButton
          action={() => api.post(`/chat-luong/ncr/${ncrId}/kiem-tra-lai`, verifyBody({ ketQua, ghiChu }))}
          onDone={() => { setOpen(false); onDone(); }}
        >
          Ghi kiểm tra lại
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

function ConcessionDialog({ ncrId, onDone }: { ncrId: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [ben, setBen] = useState('TU_VAN_GIAM_SAT');
  const [tenNguoi, setTenNguoi] = useState('');
  const [thoiDiem, setThoiDiem] = useState('');
  const [tepId, setTepId] = useState('');
  const files = useLoad(() => api.get<{ id: string; fileName: string }[]>(`/tep?doiTuong=NonConformance&doiTuongId=${ncrId}`).catch(() => [] as { id: string; fileName: string }[]), [ncrId]);
  if (!open) return <Button variant="phu" onClick={() => setOpen(true)}>Ghi nhận chấp thuận nhượng bộ</Button>;
  return (
    <Dialog open title="Chấp thuận nhượng bộ" onClose={() => setOpen(false)}>
      <p className="ui-chu-phu">Tệp văn bản phải đính vào NCR này trước (khối ảnh và tệp của NCR).</p>
      <SelectInput label="Bên chấp thuận" value={ben} onChange={(e) => setBen(e.target.value)}>
        <option value="TU_VAN_GIAM_SAT">Tư vấn giám sát</option>
        <option value="CHU_DAU_TU">Chủ đầu tư</option>
      </SelectInput>
      <TextInput label="Tên người chấp thuận" value={tenNguoi} onChange={(e) => setTenNguoi(e.target.value)} />
      <TextInput label="Thời điểm chấp thuận" type="datetime-local" value={thoiDiem} onChange={(e) => setThoiDiem(e.target.value)} />
      <SelectInput label="Tệp văn bản" value={tepId} onChange={(e) => setTepId(e.target.value)}>
        <option value="">Chọn tệp đã đính</option>
        {(files.data ?? []).map((file) => <option key={file.id} value={file.id}>{file.fileName}</option>)}
      </SelectInput>
      <FormActions>
        <ActionButton
          action={async () => {
            if (!tenNguoi.trim()) throw new Error('Phải ghi tên người chấp thuận của tư vấn giám sát hoặc chủ đầu tư.');
            if (!thoiDiem) throw new Error('Cần chọn thời điểm chấp thuận.');
            if (!tepId) throw new Error('Cần chọn tệp văn bản chấp thuận đã đính vào NCR.');
            await api.post(`/chat-luong/ncr/${ncrId}/chap-thuan-nhuong-bo`, { ben, tenNguoi: tenNguoi.trim(), thoiDiem: new Date(thoiDiem).toISOString(), tepId });
          }}
          onDone={() => { setOpen(false); onDone(); }}
        >
          Ghi nhận chấp thuận
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

/** Hộp thoại nâng tồn tại chất lượng thành NCR. Giữ số TT-, máy chủ cấp số NCR-. */
export function UpgradeNcrDialog({ projectId, issueId, meId, onClose, onDone }: { projectId: string; issueId: string; meId: string; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState<UpgradeForm>({ nguonPhatHien: 'KIEM_TRA_NOI_BO', nguoiXuLyId: meId, khoiLuongAnhHuong: '', donViKhoiLuong: '', lyTrinh: '', hopDongId: '' });
  const people = useLoad(async () => {
    try {
      const rows = await api.get<{ id: string; hoTen: string }[]>(`/cong-viec/nguoi?duAnId=${projectId}`);
      return Array.isArray(rows) ? rows : [];
    } catch {
      return [];
    }
  }, [projectId]);
  const contracts = useLoad(async () => {
    try {
      const rows = await api.get<{ id: string; number: string; direction?: string }[]>(`/du-an/${projectId}/hop-dong`);
      return (Array.isArray(rows) ? rows : []).filter((row) => row.direction === 'GIAO_THAU');
    } catch {
      return [];
    }
  }, [projectId]);
  const set = (patch: Partial<UpgradeForm>) => setForm((current) => ({ ...current, ...patch }));
  const handlers = people.data ?? [];
  const known = handlers.some((person) => person.id === meId);
  return (
    <Dialog
      open
      title="Nâng thành NCR"
      onClose={onClose}
      footer={
        <ActionButton action={() => api.post(`/ton-tai/${issueId}/nang-ncr`, upgradeBody(form))} onDone={onDone}>
          Nâng thành NCR
        </ActionButton>
      }
    >
      <p className="ui-chu-phu">Tồn tại giữ số cũ. Máy chủ cấp thêm số NCR. Người xử lý là người trong công ty có vai trò ở dự án.</p>
      <SelectInput label="Nguồn phát hiện" value={form.nguonPhatHien} onChange={(e) => set({ nguonPhatHien: e.target.value })}>
        {Object.entries(DETECTION_LABELS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
      </SelectInput>
      <SelectInput label="Người chịu trách nhiệm xử lý" value={form.nguoiXuLyId} onChange={(e) => set({ nguoiXuLyId: e.target.value })}>
        {!known && <option value={meId}>Tôi</option>}
        {handlers.map((person) => <option key={person.id} value={person.id}>{person.hoTen}</option>)}
      </SelectInput>
      <TextInput label="Khối lượng bị ảnh hưởng" value={form.khoiLuongAnhHuong} onChange={(e) => set({ khoiLuongAnhHuong: e.target.value })} hint="Để trống nếu không ghi. Dấu phẩy kiểu Việt Nam." />
      <TextInput label="Đơn vị khối lượng" value={form.donViKhoiLuong} onChange={(e) => set({ donViKhoiLuong: e.target.value })} />
      <TextInput label="Lý trình" value={form.lyTrinh} onChange={(e) => set({ lyTrinh: e.target.value })} />
      {(contracts.data?.length ?? 0) > 0 && (
        <SelectInput label="Hợp đồng giao thầu" value={form.hopDongId} onChange={(e) => set({ hopDongId: e.target.value })}>
          <option value="">Không gắn</option>
          {contracts.data?.map((row) => <option key={row.id} value={row.id}>{row.number}</option>)}
        </SelectInput>
      )}
    </Dialog>
  );
}

/** Thầu phụ báo đã sửa NCR của đối tác mình: ghi phân tích (chỉ sửa chữa hoặc làm lại) rồi báo đã sửa. */
export function SubcontractorNcrFixDialog({ issue, onClose, onDone }: { issue: IssueRow & { ncr: { id: string; so: string } }; onClose: () => void; onDone: () => void }) {
  const groups = useCauseGroups();
  const [form, setForm] = useState<AnalysisForm>({ nhomNguyenNhan: [], moTaNguyenNhan: '', huongXuLy: 'SUA_CHUA', bienPhapKhacPhuc: '', bienPhapPhongNgua: '', ghiChuLoaiBo: '' });
  const [note, setNote] = useState('');
  return (
    <Dialog open title={`Báo đã sửa NCR ${issue.ncr.so}`} onClose={onClose}>
      <p><strong>{issue.tieuDe}</strong> — {issue.viTri}</p>
      <AnalysisFields form={form} set={(patch) => setForm((current) => ({ ...current, ...patch }))} groups={groups} dispositions={SUBCONTRACTOR_DISPOSITIONS} />
      <EvidencePhotos title="Ảnh sau sửa" doiTuong="SiteIssueFix" doiTuongId={issue.id} canAdd canManage={false} emptyText="Chưa có ảnh sau sửa. Hãy chụp hoặc chọn ít nhất một ảnh." />
      <TextArea label="Ghi chú (không bắt buộc)" value={note} onChange={(e) => setNote(e.target.value)} />
      <FormActions>
        <ActionButton
          action={async () => {
            await api.put(`/thau-phu/ncr/${issue.ncr.id}/phan-tich`, analysisBody(form, true));
            await api.post(`/thau-phu/ton-tai/${issue.id}/bao-da-sua`, { ghiChu: note.trim() || null });
          }}
          onDone={onDone}
        >
          Gửi báo đã sửa NCR
        </ActionButton>
      </FormActions>
    </Dialog>
  );
}

/** Khối cảnh báo PL-77 khi lập hoặc sửa biên bản nghiệm thu. Không tạo cảnh báo dạng alert, không ngăn nút lưu. */
export function QualityAcceptanceWarnings({ projectId, hangMucId, boqKeys, viTri }: { projectId: string; hangMucId: string; boqKeys: readonly string[]; viTri: string }) {
  const path = warningQuery(projectId, hangMucId, boqKeys, viTri);
  const state = useLoad(async () => {
    if (!path) return [] as WarningRow[];
    try {
      const body = await api.get<{ canhBao?: WarningRow[] }>(path);
      return Array.isArray(body.canhBao) ? body.canhBao : [];
    } catch {
      return [] as WarningRow[];
    }
  }, [path]);
  const rows = state.data ?? [];
  if (!rows.length) return null;
  return (
    <Notice tone="cho" passive title="Hạng mục còn thiếu mục kiểm tra / còn NCR chưa đóng / điểm dừng chưa chấp thuận">
      <ul>
        {rows.map((row, index) => (
          <li key={`${row.loai}-${index}`}>
            {row.duongDan ? (
              <a className={row.nghiemTrong ? 'ui-chu-loi' : undefined} href={href(row.duongDan)}>{row.noiDung}</a>
            ) : (
              <span className={row.nghiemTrong ? 'ui-chu-loi' : undefined}>{row.noiDung}</span>
            )}
          </li>
        ))}
      </ul>
      <p>{ACCEPTANCE_WARNING_NOTE}</p>
    </Notice>
  );
}
