// M32-2 (docs/67 mục 6.2): hộp duyệt theo nhánh — khi cấp đang chờ của chứng từ là cấp song song và người xem thuộc (ít nhất) một nhánh đang chờ,
// nút duyệt ở trang chứng từ gốc mở hộp thoại: chọn nhánh (nếu thuộc nhiều nhánh), ghi việc kiểm từng mục (Đạt / Không đạt / Không áp dụng, ghi chú),
// ý kiến. Nút Duyệt chỉ bật khi đủ mục bắt buộc và không có "Không đạt"; Trả lại bắt buộc ý kiến. Máy chủ vẫn kiểm lại (docs/67 mục 4.1 điểm 3).
// Ai thuộc nhánh nào, nhánh nào còn chờ: máy chủ trả ở GET /cho-toi-duyet (giao diện không tự tính quyền duyệt).
// Khối số liệu đọc sẵn của mục có `lienKet` (công nợ, dư tạm ứng…) cần API máy chủ: việc M32-2c — hiện chỉ ghi tên số liệu cần đối chiếu.
// M32-2b: cổng nhận `label` (chữ trên nút) và `note` (dòng giải thích trong hộp) để form "Duyệt theo số lượng từng dòng" của đề xuất vật tư
// cũng đi qua hộp nhánh (số lượng đã ghi gửi kèm nhánh và việc kiểm).
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import { errorText, useLoad } from '../components/common';
import { Button, Dialog, Notice, SelectInput, TextArea, TextInput } from '../components/ui';
import { branchDecisionProblem, CHECK_RESULT_TEXT, inboxLevelText, type CheckResult, type ChecklistResult, type Inbox, type InboxItem } from './model';

/** Trường thêm vào thân yêu cầu duyệt / trả lại của phân hệ gốc (docs/67 mục 4.1 điểm 3, 4). */
export interface BranchDecisionExtra {
  nhanh: string;
  viecKiem: ChecklistResult[];
}

export type BranchSend = (decision: 'DUYET' | 'TRA_LAI', extra: BranchDecisionExtra, comment: string) => Promise<unknown>;

/** Tên số liệu đọc sẵn theo mã `lienKet` (danh sách cố định của máy chủ, docs/67 mục 3.1; mã lạ thì không hiện). */
const LINK_NAMES: Record<string, string> = {
  CONG_NO_NCC: 'công nợ nhà cung cấp',
  TAM_UNG_HOP_DONG: 'dư tạm ứng của hợp đồng',
  HOA_DON: 'hóa đơn gắn chứng từ',
  HO_SO_THANH_TOAN: 'bộ hồ sơ thanh toán của kỳ',
};

/** Dòng "Chờ tôi duyệt" của chứng từ này khi cấp đang chờ là song song và có nhánh chờ tôi; ngược lại null. */
export function useParallelPending(loai: string, chungTuId: string, enabled = true) {
  const state = useLoad(
    () => (enabled ? api.get<Inbox>(`/cho-toi-duyet?loai=${encodeURIComponent(loai)}`).catch(() => null) : Promise.resolve(null)),
    [loai, chungTuId, enabled],
  );
  const item = state.data?.muc?.find((m) => m.chungTuId === chungTuId && m.songSong && (m.nhanh?.length ?? 0) > 0) ?? null;
  return { item, reload: state.reload };
}

type Draft = Record<string, { ketQua: CheckResult | ''; ghiChu: string }>;

/** Đổi bản nháp trên màn hình sang danh sách gửi máy chủ: mục chưa chọn kết quả thì không gửi. */
export function draftResults(draft: Draft): ChecklistResult[] {
  return Object.entries(draft)
    .filter(([, v]) => v.ketQua !== '')
    .map(([ma, v]) => ({ ma, ketQua: v.ketQua as CheckResult, ...(v.ghiChu.trim() ? { ghiChu: v.ghiChu.trim() } : {}) }));
}

export function BranchDecisionDialog({ item, send, canReturn, onClose, onDone, note }: { item: InboxItem; send: BranchSend; canReturn: boolean; onClose: () => void; onDone: () => void; note?: ReactNode }) {
  const branches = item.nhanh ?? [];
  const [branchCode, setBranchCode] = useState(branches[0]?.ma ?? '');
  const [draft, setDraft] = useState<Draft>({});
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const branch = branches.find((b) => b.ma === branchCode) ?? branches[0];
  if (!branch) return null;
  const results = draftResults(draft);
  const approveProblem = branchDecisionProblem(branch.viecKiem, results, 'DUYET', comment);
  const returnProblem = branchDecisionProblem(branch.viecKiem, results, 'TRA_LAI', comment);
  const setItem = (ma: string, change: Partial<Draft[string]>) => setDraft({ ...draft, [ma]: { ketQua: draft[ma]?.ketQua ?? '', ghiChu: draft[ma]?.ghiChu ?? '', ...change } });
  const submit = async (decision: 'DUYET' | 'TRA_LAI') => {
    const problem = decision === 'DUYET' ? approveProblem : returnProblem;
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      await send(decision, { nhanh: branch.ma, viecKiem: results }, comment.trim());
      onDone();
      onClose();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={`Duyệt theo nhánh — ${item.tieuDe ?? item.tenLoai}`}
      onClose={onClose}
      footer={
        <>
          <Button disabled={busy || approveProblem !== null} onClick={() => submit('DUYET')}>
            {busy ? 'Đang xử lý…' : `Duyệt nhánh ${branch.ten}`}
          </Button>
          {canReturn && (
            <Button variant="nguy-hiem" disabled={busy} onClick={() => submit('TRA_LAI')}>
              Trả lại
            </Button>
          )}
          <Button variant="phu" onClick={onClose}>
            Đóng
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">Cấp {inboxLevelText(item)}. Mọi nhánh duyệt thì chứng từ mới sang cấp sau; một nhánh trả lại thì cả lần trình bị trả lại.</p>
      {note ? <Notice tone="tin" passive>{note}</Notice> : null}
      {branches.length > 1 ? (
        <SelectInput label="Duyệt với tư cách nhánh" value={branch.ma} onChange={(e) => {
            setBranchCode(e.target.value);
            setDraft({});
            setError(null);
          }} hint="Bạn thuộc nhiều nhánh của cấp này; một người chỉ duyệt một nhánh của cùng cấp.">
          {branches.map((b) => (
            <option key={b.ma} value={b.ma}>
              {b.ten}
            </option>
          ))}
        </SelectInput>
      ) : (
        <p>
          Nhánh: <strong>{branch.ten}</strong>
        </p>
      )}
      {branch.viecKiem.length === 0 && <p className="ui-chu-phu">Nhánh này không có việc kiểm.</p>}
      {branch.viecKiem.map((v) => {
        const cur = draft[v.ma] ?? { ketQua: '', ghiChu: '' };
        return (
          <fieldset key={v.ma} className="ui-viec-kiem">
            <legend>
              {v.noiDung}
              {v.batBuoc ? ' (bắt buộc)' : ' (không bắt buộc)'}
            </legend>
            {v.lienKet && LINK_NAMES[v.lienKet] ? <p className="ui-chu-phu ui-chu-nho">Đối chiếu với {LINK_NAMES[v.lienKet]} ở trang chứng từ.</p> : null}
            {(Object.keys(CHECK_RESULT_TEXT) as CheckResult[]).map((k) => (
              <label key={k} className="ui-o-chon">
                <input type="radio" name={`viec-kiem-${branch.ma}-${v.ma}`} checked={cur.ketQua === k} onChange={() => setItem(v.ma, { ketQua: k })} />
                {CHECK_RESULT_TEXT[k]}
              </label>
            ))}
            {!v.batBuoc && cur.ketQua !== '' && (
              <Button variant="chu" small onClick={() => setItem(v.ma, { ketQua: '' })}>
                Bỏ chọn
              </Button>
            )}
            <TextInput label={`Ghi chú: ${v.noiDung}`} value={cur.ghiChu} onChange={(e) => setItem(v.ma, { ghiChu: e.target.value })} hint={cur.ketQua === 'KHONG_AP_DUNG' ? 'Bắt buộc khi chọn "Không áp dụng".' : undefined} />
          </fieldset>
        );
      })}
      <TextArea label="Ý kiến" value={comment} onChange={(e) => setComment(e.target.value)} hint="Bắt buộc khi trả lại." />
      {approveProblem && !error && <p className="ui-chu-phu">Chưa duyệt được: {approveProblem}</p>}
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

/**
 * Bọc nút duyệt của trang chứng từ gốc. Cấp đang chờ là song song và có nhánh chờ tôi → thay nút đó bằng nút mở hộp duyệt theo nhánh;
 * ngược lại (cấp thường, chưa tải xong, máy chủ cũ) hiện nguyên nút cũ (`children`).
 */
export function BranchDecisionGate({ loai, chungTuId, enabled = true, send, onDone, canReturn = true, label, note, children }: { loai: string; chungTuId: string; enabled?: boolean; send: BranchSend; onDone: () => void; canReturn?: boolean; label?: string; note?: ReactNode; children: ReactNode }) {
  const { item, reload } = useParallelPending(loai, chungTuId, enabled);
  const [open, setOpen] = useState(false);
  if (!enabled || !item) return <>{children}</>;
  return (
    <>
      <Button onClick={() => setOpen(true)}>{label ?? (canReturn ? 'Duyệt / trả lại theo nhánh' : 'Duyệt theo nhánh')}</Button>
      {open && (
        <BranchDecisionDialog
          item={item}
          send={send}
          canReturn={canReturn}
          note={note}
          onClose={() => setOpen(false)}
          onDone={() => {
            reload();
            onDone();
          }}
        />
      )}
    </>
  );
}
