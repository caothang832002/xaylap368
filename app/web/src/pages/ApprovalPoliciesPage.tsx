// M14-3b (docs/51 mục M14.6 màn hình 2): CẤU HÌNH HẠN MỨC DUYỆT — theo loại chứng từ: bảng đang áp dụng (mặc định do phần mềm đặt hoặc
// một phiên bản đã duyệt), các phiên bản, bậc và cấp dạng bảng; lập phiên bản mới (chép từ bảng đang áp dụng), sửa nháp, trình duyệt bảng,
// duyệt / trả lại (người lập bảng không tự duyệt — máy chủ kiểm), thôi dùng; xem trước "chứng từ X đồng, dự án Y thì cần ai duyệt".
// Bảng mặc định CHƯA PHẢI QUY CHẾ CỦA 368 — trang ghi rõ. Dùng bộ thành phần chung (docs/60).
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ApprovalTabs } from '../approvals/ApprovalTabs';
import { roleNames } from '../approvals/model';
import {
  AMOUNT_BASIS,
  APPROVER_ROLES,
  branchText,
  CHECKLIST_LINK_NAMES,
  CHECKLIST_LINKS,
  draftFromTiers,
  emptyBranch,
  emptyChecklistItem,
  emptyCondition,
  emptyLevel,
  FUNDING_SOURCES,
  isParallelLevel,
  isPersonLevel,
  levelText,
  MAX_BRANCHES,
  MAX_CHECKLIST_ITEMS,
  moveItem,
  switchLevelKind,
  type BranchDraft,
  type ChecklistDraft,
  POLICY_STATUS,
  policyPayload,
  tierConditionText,
  type ConditionDraft,
  type LevelDraft,
  type PolicyDraft,
  type PolicyList,
  type PolicyType,
  type PolicyVersion,
  type PreviewResult,
  SELF_DECIDE_DOC_TYPES,
  type Tier,
} from '../approvals/settings-model';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, FormSection, Notice, PageHeader, SelectInput, StatusBadge, Table, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney, label } from '../format';
import { parseMoneyInput } from '../payments/model';
import { ROLE_LABELS } from '../layout/menu';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

type MeWithId = Me & { id?: string };

const todayText = () => new Date().toISOString().slice(0, 10);
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** Bậc và cấp của một bảng (chỉ xem). */
export function TiersTable({ tiers, caption }: { tiers: Tier[]; caption: string }) {
  return (
    <Table aria-label={caption}>
      <thead>
        <tr>
          <th>Bậc</th>
          <th>Áp dụng khi</th>
          <th>Các cấp phải duyệt (tuần tự)</th>
        </tr>
      </thead>
      <tbody>
        {[...tiers]
          .sort((a, b) => a.bac - b.bac)
          .map((t) => (
            <tr key={t.bac}>
              <td>{t.bac}</td>
              <td>{tierConditionText(t)}</td>
              <td>
                {t.kieu === 'TU_QUYET' ? <StatusBadge tone="dat">Đội tự quyết — ghi nhận ngay, báo Phòng Tổng hợp và PGĐ khu vực</StatusBadge> : null}
                {[...t.cap]
                  .sort((a, b) => a.cap - b.cap)
                  .map((l) => (
                    <div key={l.cap}>{levelText(l)}</div>
                  ))}
              </td>
            </tr>
          ))}
      </tbody>
    </Table>
  );
}

// ------------------------------------------------------------------ Soạn bảng

function ConditionEditor({ c, where, onChange, onRemove }: { c: ConditionDraft; where: string; onChange: (c: ConditionDraft) => void; onRemove: () => void }) {
  const set = (change: Partial<ConditionDraft>) => onChange({ ...c, ...change });
  return (
    <div className="ui-luoi-o">
      <SelectInput label={`${where}: loại điều kiện`} value={c.loai} onChange={(e) => onChange({ ...emptyCondition(), loai: e.target.value as ConditionDraft['loai'] })}>
        <option value="SO_TIEN">Số tiền trong khoảng</option>
        <option value="TY_LE_HOP_DONG">Vượt tỷ lệ giá hợp đồng</option>
        <option value="SO_NGAY">Gia hạn trên số ngày</option>
        <option value="NGUON_VON">Nguồn vốn của dự án</option>
        <option value="NHAN_VIEN_THUONG">Bộ cá nhân của nhân viên thường (KPI)</option>
      </SelectInput>
      {c.loai === 'SO_TIEN' && (
        <>
          <TextInput label={`${where}: từ (đồng)`} inputMode="numeric" value={c.tu} onChange={(e) => set({ tu: e.target.value })} hint="Bỏ trống = từ 0. Tính cả số bằng." />
          <TextInput label={`${where}: đến (đồng)`} inputMode="numeric" value={c.den} onChange={(e) => set({ den: e.target.value })} hint="Bỏ trống = không giới hạn. Tính cả số bằng." />
        </>
      )}
      {c.loai === 'TY_LE_HOP_DONG' && <TextInput label={`${where}: vượt (% giá hợp đồng)`} inputMode="decimal" value={c.phanTram} onChange={(e) => set({ phanTram: e.target.value })} hint="Lớn hơn hẳn tỷ lệ này mới đúng." />}
      {c.loai === 'SO_NGAY' && <TextInput label={`${where}: gia hạn trên (ngày)`} inputMode="numeric" value={c.soNgay} onChange={(e) => set({ soNgay: e.target.value })} />}
      {c.loai === 'NGUON_VON' && (
        <FormSection title={`${where}: nguồn vốn thuộc`}>
          {FUNDING_SOURCES.map((f) => (
            <CheckInput key={f} checked={c.thuoc.includes(f)} onChange={() => set({ thuoc: toggle(c.thuoc, f) })}>
              {label(f)}
            </CheckInput>
          ))}
        </FormSection>
      )}
      <Button variant="chu" small icon={<Trash2 />} onClick={onRemove} aria-label={`Bỏ điều kiện — ${where}`}>
        Bỏ điều kiện
      </Button>
    </div>
  );
}

/** M32-2b: bảng việc kiểm của một nhánh — thêm, xóa, đổi thứ tự; mỗi mục có mã, nội dung, bắt buộc, số liệu đọc sẵn (tùy chọn). */
function ChecklistEditor({ items, where, onChange }: { items: ChecklistDraft[]; where: string; onChange: (items: ChecklistDraft[]) => void }) {
  const setItem = (i: number, change: Partial<ChecklistDraft>) => onChange(items.map((v, j) => (j === i ? { ...v, ...change } : v)));
  return (
    <FormSection title={`${where}: việc kiểm`}>
      {items.length === 0 && <p className="ui-chu-phu ui-chu-nho">Chưa có việc kiểm — người duyệt nhánh chỉ cần bấm duyệt hoặc trả lại.</p>}
      {items.map((v, i) => {
        const at = `${where}, việc kiểm ${i + 1}`;
        return (
          <div key={i} className="ui-luoi-o" role="group" aria-label={at}>
            <TextInput label={`${at}: mã`} value={v.ma} onChange={(e) => setItem(i, { ma: e.target.value.toUpperCase() })} hint="Chữ in hoa, số, gạch dưới." />
            <TextInput label={`${at}: nội dung`} value={v.noiDung} onChange={(e) => setItem(i, { noiDung: e.target.value })} />
            <SelectInput label={`${at}: số liệu đọc sẵn`} value={v.lienKet} onChange={(e) => setItem(i, { lienKet: e.target.value as ChecklistDraft['lienKet'] })} hint="Người duyệt thấy kèm số liệu này (theo quyền xem tiền).">
              <option value="">— Không —</option>
              {CHECKLIST_LINKS.map((k) => (
                <option key={k} value={k}>
                  {CHECKLIST_LINK_NAMES[k]}
                </option>
              ))}
            </SelectInput>
            <CheckInput checked={v.batBuoc} onChange={() => setItem(i, { batBuoc: !v.batBuoc })}>
              Bắt buộc ({at.toLowerCase()})
            </CheckInput>
            <div className="ui-thanh">
              <Button variant="chu" small icon={<ArrowUp />} disabled={i === 0} onClick={() => onChange(moveItem(items, i, -1))} aria-label={`Đưa lên — ${at}`}>
                Lên
              </Button>
              <Button variant="chu" small icon={<ArrowDown />} disabled={i === items.length - 1} onClick={() => onChange(moveItem(items, i, 1))} aria-label={`Đưa xuống — ${at}`}>
                Xuống
              </Button>
              <Button variant="chu" small icon={<Trash2 />} onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Bỏ ${at.toLowerCase()}`}>
                Bỏ
              </Button>
            </div>
          </div>
        );
      })}
      <Button variant="phu" small icon={<Plus />} disabled={items.length >= MAX_CHECKLIST_ITEMS} onClick={() => onChange([...items, emptyChecklistItem(items.length + 1)])}>
        Thêm việc kiểm — {where.toLowerCase()}
      </Button>
    </FormSection>
  );
}

/** Ô chọn vai trò, phạm vi dùng chung cho cấp thường và nhánh. */
function RoleFields({ where, vaiTro, phamVi, onChange }: { where: string; vaiTro: string[]; phamVi: LevelDraft['phamVi']; onChange: (change: { vaiTro?: string[]; phamVi?: LevelDraft['phamVi'] }) => void }) {
  return (
    <>
      <FormSection title={`${where}: vai trò được duyệt`}>
        {APPROVER_ROLES.map((r) => (
          <CheckInput key={r} checked={vaiTro.includes(r)} onChange={() => onChange({ vaiTro: toggle(vaiTro, r) })}>
            {ROLE_LABELS[r] ?? r}
          </CheckInput>
        ))}
      </FormSection>
      <SelectInput label={`${where}: phạm vi vai trò`} value={phamVi} onChange={(e) => onChange({ phamVi: e.target.value as LevelDraft['phamVi'] })}>
        <option value="THEO_DU_AN">Người có vai trò ở dự án của chứng từ</option>
        <option value="TOAN_CONG_TY">Người có vai trò toàn công ty</option>
      </SelectInput>
    </>
  );
}

function ModeFields({ where, cach, soGioNhac, onChange }: { where: string; cach: LevelDraft['cach']; soGioNhac: string; onChange: (change: { cach?: LevelDraft['cach']; soGioNhac?: string }) => void }) {
  return (
    <>
      <SelectInput label={`${where}: cách duyệt`} value={cach} onChange={(e) => onChange({ cach: e.target.value as LevelDraft['cach'] })}>
        <option value="MOT_NGUOI">Một người duyệt là đủ</option>
        <option value="TAT_CA">Cần tất cả người giữ vai trò</option>
      </SelectInput>
      <TextInput label={`${where}: nhắc sau (giờ)`} inputMode="numeric" value={soGioNhac} onChange={(e) => onChange({ soGioNhac: e.target.value })} />
    </>
  );
}

/** M32-2b (docs/67 mục 6.3): bảng nhánh của cấp song song — thêm, xóa, đổi thứ tự; mỗi nhánh có bảng việc kiểm. */
function BranchesEditor({ branches, where, onChange }: { branches: BranchDraft[]; where: string; onChange: (b: BranchDraft[]) => void }) {
  const setBranch = (i: number, change: Partial<BranchDraft>) => onChange(branches.map((b, j) => (j === i ? { ...b, ...change } : b)));
  return (
    <div role="group" aria-label={`${where}: các nhánh song song`}>
      <p className="ui-chu-phu ui-chu-nho">Các nhánh duyệt cùng lúc, không chờ nhau; mọi nhánh duyệt thì sang cấp sau, một nhánh trả lại thì cả lần trình bị trả lại. Một người không duyệt hai nhánh của cùng cấp.</p>
      {branches.map((b, i) => {
        const at = `${where}, nhánh ${i + 1}`;
        return (
          <fieldset key={i} className="ui-nhom-o" aria-label={at}>
            <legend>{at}{b.ten.trim() ? ` — ${b.ten.trim()}` : ''}</legend>
            <div className="ui-luoi-o">
              <TextInput label={`${at}: mã nhánh`} value={b.ma} onChange={(e) => setBranch(i, { ma: e.target.value.toUpperCase() })} hint="Chữ in hoa, số, gạch dưới, tối đa 20 ký tự; không trùng trong cấp." />
              <TextInput label={`${at}: tên nhánh`} value={b.ten} onChange={(e) => setBranch(i, { ten: e.target.value })} />
              <SelectInput label={`${at}: người duyệt`} value={b.nguoiDuyet} onChange={(e) => setBranch(i, { nguoiDuyet: e.target.value as BranchDraft['nguoiDuyet'] })}>
                <option value="VAI_TRO">Người giữ vai trò</option>
                <option value="TRUONG_DON_VI_NHAN_VIEN">Trưởng đơn vị của nhân viên (bộ chỉ tiêu cá nhân)</option>
              </SelectInput>
              {b.nguoiDuyet !== 'TRUONG_DON_VI_NHAN_VIEN' && <RoleFields where={at} vaiTro={b.vaiTro} phamVi={b.phamVi} onChange={(c) => setBranch(i, c)} />}
              <ModeFields where={at} cach={b.cach} soGioNhac={b.soGioNhac} onChange={(c) => setBranch(i, c)} />
            </div>
            <ChecklistEditor items={b.viecKiem} where={at} onChange={(viecKiem) => setBranch(i, { viecKiem })} />
            <div className="ui-thanh">
              <Button variant="chu" small icon={<ArrowUp />} disabled={i === 0} onClick={() => onChange(moveItem(branches, i, -1))} aria-label={`Đưa lên — ${at}`}>
                Lên
              </Button>
              <Button variant="chu" small icon={<ArrowDown />} disabled={i === branches.length - 1} onClick={() => onChange(moveItem(branches, i, 1))} aria-label={`Đưa xuống — ${at}`}>
                Xuống
              </Button>
              <Button variant="chu" small icon={<Trash2 />} disabled={branches.length <= 2} onClick={() => onChange(branches.filter((_, j) => j !== i))} aria-label={`Bỏ ${at.toLowerCase()}`}>
                Bỏ nhánh
              </Button>
            </div>
          </fieldset>
        );
      })}
      <Button variant="phu" small icon={<Plus />} disabled={branches.length >= MAX_BRANCHES} onClick={() => onChange([...branches, emptyBranch(branches.length + 1)])}>
        Thêm nhánh — {where.toLowerCase()}
      </Button>
      <span className="ui-chu-phu ui-chu-nho"> Từ 2 đến {MAX_BRANCHES} nhánh.</span>
    </div>
  );
}

function LevelEditor({ l, where, onChange, onRemove }: { l: LevelDraft; where: string; onChange: (l: LevelDraft) => void; onRemove: (() => void) | null }) {
  const set = (change: Partial<LevelDraft>) => onChange({ ...l, ...change });
  return (
    <div className="ui-luoi-o">
      <SelectInput label={`${where}: kiểu cấp`} value={l.kieu} onChange={(e) => onChange(switchLevelKind(l, e.target.value as LevelDraft['kieu']))}>
        <option value="THUONG">Thường (một nhóm người duyệt)</option>
        <option value="SONG_SONG">Song song (nhiều nhánh duyệt cùng lúc)</option>
      </SelectInput>
      {l.kieu === 'SONG_SONG' ? (
        <BranchesEditor branches={l.nhanh} where={where} onChange={(nhanh) => set({ nhanh })} />
      ) : (
        <>
          <SelectInput label={`${where}: người duyệt`} value={l.nguoiDuyet} onChange={(e) => set({ nguoiDuyet: e.target.value as LevelDraft['nguoiDuyet'] })}>
            <option value="VAI_TRO">Người giữ vai trò</option>
            <option value="TRUONG_DON_VI_NHAN_VIEN">Trưởng đơn vị của nhân viên (bộ chỉ tiêu cá nhân)</option>
          </SelectInput>
          {l.nguoiDuyet !== 'TRUONG_DON_VI_NHAN_VIEN' && <RoleFields where={where} vaiTro={l.vaiTro} phamVi={l.phamVi} onChange={set} />}
          <ModeFields where={where} cach={l.cach} soGioNhac={l.soGioNhac} onChange={set} />
        </>
      )}
      {onRemove && (
        <Button variant="chu" small icon={<Trash2 />} onClick={onRemove} aria-label={`Bỏ ${where.toLowerCase()}`}>
          Bỏ cấp
        </Button>
      )}
    </div>
  );
}

function PolicyEditor({ type, initial, policyId, onClose, onDone }: { type: PolicyType; initial: PolicyDraft; policyId: string | null; onClose: () => void; onDone: () => void }) {
  const [draft, setDraft] = useState<PolicyDraft>(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<PolicyDraft>) => setDraft((d) => ({ ...d, ...change }));
  const setTier = (i: number, change: Partial<PolicyDraft['bac'][number]>) => setDraft((d) => ({ ...d, bac: d.bac.map((t, j) => (j === i ? { ...t, ...change } : t)) }));
  const addTier = () => setDraft((d) => ({ ...d, bac: [...d.bac.slice(0, -1), { dieuKien: [emptyCondition()], cap: [emptyLevel()] }, d.bac.at(-1)!] }));
  const removeTier = (i: number) => setDraft((d) => ({ ...d, bac: d.bac.filter((_, j) => j !== i) }));
  const save = async () => {
    setError(null);
    try {
      const payload = policyPayload(draft);
      setBusy(true);
      if (policyId) await api.put(`/han-muc/${policyId}`, payload);
      else await api.post('/han-muc', { loai: type.loai, ...payload });
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title={policyId ? `Sửa bảng hạn mức nháp — ${type.tenLoai}` : `Lập phiên bản bảng hạn mức — ${type.tenLoai}`}
      onClose={onClose}
      footer={
        <>
          {error && (
            <span className="ui-chu-loi" role="alert">
              {error}
            </span>
          )}
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? 'Đang lưu…' : 'Lưu nháp'}
          </Button>
        </>
      }
    >
      <p className="ui-chu-phu">
        Số tiền so hạn mức {AMOUNT_BASIS[type.soTien]}, theo giá trị tuyệt đối. Xét các bậc từ trên xuống, lấy bậc đầu tiên có điều kiện đúng (các điều kiện trong một bậc kết hợp "hoặc"); bậc cuối luôn là "mọi trường hợp còn lại".
        Lưu xong là bản nháp — phải trình và được ban giám đốc duyệt bảng mới có hiệu lực.
      </p>
      <div className="ui-luoi-o">
        <DateInput label="Hiệu lực từ ngày" required value={draft.hieuLucTu} onChange={(e) => set({ hieuLucTu: e.target.value })} />
        <TextInput label="Số quyết định, quy chế của 368 (nếu có)" value={draft.soQuyetDinh} onChange={(e) => set({ soQuyetDinh: e.target.value })} />
      </div>
      <TextArea label="Căn cứ" value={draft.canCu} onChange={(e) => set({ canCu: e.target.value })} />
      <TextArea label="Ghi chú" value={draft.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
      {draft.bac.map((t, i) => {
        const last = i === draft.bac.length - 1;
        const where = `Bậc ${i + 1}`;
        return (
          <fieldset key={i} className="ui-nhom-o" aria-label={where}>
            <legend>
              {where}
              {last ? ' — mọi trường hợp còn lại' : ''}
            </legend>
            {!last && (
              <>
                {t.dieuKien.map((c, k) => (
                  <ConditionEditor key={k} c={c} where={`${where}, điều kiện ${k + 1}`} onChange={(nc) => setTier(i, { dieuKien: t.dieuKien.map((x, m) => (m === k ? nc : x)) })} onRemove={() => setTier(i, { dieuKien: t.dieuKien.filter((_, m) => m !== k) })} />
                ))}
                <Button variant="phu" small icon={<Plus />} onClick={() => setTier(i, { dieuKien: [...t.dieuKien, emptyCondition()] })}>
                  Thêm điều kiện (hoặc) — {where.toLowerCase()}
                </Button>
              </>
            )}
            {/* M32-15 (docs/67 mục 11 điểm 3): kiểu bậc "đội tự quyết" — chỉ đơn mua, đề nghị chi; không phải bậc cuối. */}
            {!last && SELF_DECIDE_DOC_TYPES.includes(type.loai) && (
              <SelectInput label={`Kiểu bậc — ${where.toLowerCase()}`} value={t.kieu ?? 'THUONG'} onChange={(e) => setTier(i, { kieu: e.target.value === 'TU_QUYET' ? 'TU_QUYET' : 'THUONG', cap: e.target.value === 'TU_QUYET' ? t.cap : t.cap.length ? t.cap : [emptyLevel()] })}>
                <option value="THUONG">Thường (có cấp duyệt)</option>
                <option value="TU_QUYET">Đội tự quyết (ghi nhận ngay, kiểm sau)</option>
              </SelectInput>
            )}
            {t.kieu === 'TU_QUYET' ? (
              <p className="ui-chu-phu">
                Đội trưởng của dự án lập chứng từ trong mức này thì được ghi nhận ngay (không chờ duyệt), phần mềm gửi thông báo tới Phòng Tổng hợp và PGĐ khu vực của dự án. Người khác lập cùng số tiền đi bậc kế tiếp.
              </p>
            ) : (
              t.cap.map((l, k) => (
                <LevelEditor key={k} l={l} where={`${where}, cấp ${k + 1}`} onChange={(nl) => setTier(i, { cap: t.cap.map((x, m) => (m === k ? nl : x)) })} onRemove={t.cap.length > 1 ? () => setTier(i, { cap: t.cap.filter((_, m) => m !== k) }) : null} />
              ))
            )}
            <div className="ui-thanh">
              {t.kieu !== 'TU_QUYET' && (
                <Button variant="phu" small icon={<Plus />} onClick={() => setTier(i, { cap: [...t.cap, emptyLevel()] })}>
                  Thêm cấp — {where.toLowerCase()}
                </Button>
              )}
              {!last && (
                <Button variant="chu" small icon={<Trash2 />} onClick={() => removeTier(i)}>
                  Bỏ {where.toLowerCase()}
                </Button>
              )}
            </div>
          </fieldset>
        );
      })}
      <Button variant="phu" icon={<Plus />} onClick={addTier}>
        Thêm bậc có điều kiện
      </Button>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Xem trước

/** M32-2b (docs/67 mục 4.1 điểm 8): cấp song song trong kết quả xem trước — từng nhánh và người duyệt được; nhánh không ai giữ thì cảnh báo (không chặn). */
function ParallelPreview({ level }: { level: PreviewResult['cap'][number] }) {
  const branches = level.nhanh ?? [];
  return (
    <div role="group" aria-label={`Cấp ${level.cap} song song`}>
      <div>
        Cấp {level.cap}: <StatusBadge tone="tin">song song</StatusBadge> {branches.length} nhánh — mọi nhánh duyệt mới sang cấp sau.
      </div>
      <ul className="ui-ds-gon">
        {branches.map((b) => (
          <li key={b.ma}>
            Nhánh {branchText(b)}
            {isPersonLevel(b) && b.nguoiDuyetDuoc === null ? <div className="ui-chu-nho">Trưởng đơn vị của nhân viên — xác định lúc trình.</div> : null}
            {b.nguoiDuyetDuoc && b.nguoiDuyetDuoc.length > 0 ? <div className="ui-chu-nho">Người duyệt được: {b.nguoiDuyetDuoc.map((p) => p.hoTen ?? 'người dùng').join(', ')}</div> : null}
            {b.canhBao ? (
              <Notice tone="cho" passive>
                {b.canhBao}
              </Notice>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PreviewCard({ type, projects, versions }: { type: PolicyType; projects: ProjectOption[]; versions: PolicyVersion[] }) {
  const [form, setForm] = useState({ soTien: '', duAnId: '', soNgay: '', ngay: todayText(), bangHanMucId: '' });
  const [result, setResult] = useState<PreviewResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setError(null);
    try {
      const soTien = form.soTien.trim() ? parseMoneyInput(form.soTien, 'Số tiền') : null;
      const soNgay = form.soNgay.trim() ? Number(form.soNgay.trim()) : null;
      if (soNgay !== null && !Number.isSafeInteger(soNgay)) throw new Error('Số ngày gia hạn phải là số nguyên.');
      setBusy(true);
      setResult(await api.post<PreviewResult>('/han-muc/xem-truoc', { loai: type.loai, soTien, duAnId: form.duAnId || null, soNgay, ngay: form.ngay || undefined, ...(form.bangHanMucId ? { bangHanMucId: form.bangHanMucId } : {}) }));
    } catch (e) {
      setResult(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const drafts = versions.filter((v) => v.trangThai === 'NHAP' || v.trangThai === 'CHO_DUYET');
  return (
    <Card title="Xem trước: chứng từ này cần ai duyệt?">
      <div className="ui-luoi-o">
        <TextInput label="Số tiền chứng từ (đồng)" inputMode="numeric" value={form.soTien} onChange={(e) => setForm({ ...form, soTien: e.target.value })} />
        <SelectInput label="Dự án" value={form.duAnId} onChange={(e) => setForm({ ...form, duAnId: e.target.value })} hint="Chọn dự án để biết tên người duyệt được.">
          <option value="">— Không chọn —</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} – {p.name}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Số ngày gia hạn (nếu có)" inputMode="numeric" value={form.soNgay} onChange={(e) => setForm({ ...form, soNgay: e.target.value })} />
        <DateInput label="Ngày trình" value={form.ngay} onChange={(e) => setForm({ ...form, ngay: e.target.value })} />
        <SelectInput label="Theo bảng" value={form.bangHanMucId} onChange={(e) => setForm({ ...form, bangHanMucId: e.target.value })}>
          <option value="">Bảng áp dụng vào ngày trình</option>
          {drafts.map((v) => (
            <option key={v.id} value={v.id}>
              Phiên bản {v.phienBan} ({POLICY_STATUS[v.trangThai].text.toLowerCase()})
            </option>
          ))}
        </SelectInput>
      </div>
      <div className="ui-thanh">
        <Button variant="phu" onClick={run} disabled={busy}>
          {busy ? 'Đang tính…' : 'Xem trước'}
        </Button>
        {error && (
          <span className="ui-chu-loi" role="alert">
            {error}
          </span>
        )}
      </div>
      {result && (
        <div aria-label="Kết quả xem trước" role="region">
          <p>
            {result.bangHanMuc.macDinh ? 'Theo bảng mặc định (do phần mềm đặt, chưa phải quy chế của 368)' : `Theo bảng phiên bản ${result.bangHanMuc.phienBan}`}, ngày {formatDate(result.ngay)}: vào <strong>bậc {result.bac}</strong> — {tierConditionText(result).toLowerCase()}.
            {result.giaHopDong !== null ? ` Giá hợp đồng làm nền tỷ lệ: ${formatMoney(result.giaHopDong)} đồng.` : ''}
            {result.kieu === 'TU_QUYET' ? ' Bậc "đội tự quyết": chứng từ được ghi nhận ngay, không chờ duyệt.' : ''}
          </p>
          <ol className="ui-ds-gon">
            {result.cap.map((l) => (
              <li key={l.cap}>
                {isParallelLevel(l) ? <ParallelPreview level={l} /> : <>
                {levelText(l)}
                {isPersonLevel(l) ? <div className="ui-chu-nho">Trưởng đơn vị của nhân viên — xác định lúc trình.</div> : l.nguoiDuyetDuoc === null ? null : l.nguoiDuyetDuoc.length ? <div className="ui-chu-nho">Người duyệt được: {l.nguoiDuyetDuoc.map((p) => p.hoTen ?? 'người dùng').join(', ')}</div> : <div className="ui-chu-loi ui-chu-nho">Chưa có ai giữ vai trò {roleNames(l.vaiTro)} ở dự án này.</div>}
                </>}
              </li>
            ))}
          </ol>
          <p className="ui-chu-phu ui-chu-nho">Người lập, người trình chứng từ không tự duyệt dù có vai trò; một người không duyệt hai cấp của cùng phiên, cũng không duyệt hai nhánh của cùng cấp.</p>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ Trang

function VersionActions({ v, me, canConfig, canApprove, onEdit, onChanged }: { v: PolicyVersion; me: MeWithId | null; canConfig: boolean; canApprove: boolean; onEdit: () => void; onChanged: () => void }) {
  const mine = me?.id !== undefined && me.id === v.nguoiLapId;
  const ask = (q: string) => {
    const reason = window.prompt(q)?.trim();
    if (!reason) throw new Error('Phải ghi lý do.');
    return reason;
  };
  return (
    <span className="ui-thanh">
      {v.trangThai === 'NHAP' && canConfig && (
        <>
          <Button small variant="phu" onClick={onEdit} aria-label={`Sửa phiên bản ${v.phienBan}`}>
            Sửa
          </Button>
          <ActionButton small action={() => api.post(`/han-muc/${v.id}/trinh`, {})} onDone={onChanged} confirm={`Trình duyệt bảng hạn mức phiên bản ${v.phienBan}? Đã trình thì không sửa được nữa (trừ khi bị trả lại).`}>
            Trình duyệt bảng
          </ActionButton>
        </>
      )}
      {v.trangThai === 'CHO_DUYET' &&
        canApprove &&
        (mine ? (
          <span className="ui-chu-phu">Bạn lập bảng này nên không tự duyệt</span>
        ) : (
          <>
            <ActionButton small action={() => api.post(`/han-muc/${v.id}/duyet`, {})} onDone={onChanged} confirm={`Duyệt bảng hạn mức phiên bản ${v.phienBan}? Từ ngày ${formatDate(v.hieuLucTu)}, chứng từ trình mới sẽ duyệt theo bảng này; bảng đã duyệt không sửa được.`}>
              Duyệt bảng
            </ActionButton>
            <ActionButton small variant="phu" action={async () => api.post(`/han-muc/${v.id}/tra-lai`, { lyDo: ask('Lý do trả lại bảng hạn mức:') })} onDone={onChanged}>
              Trả lại
            </ActionButton>
          </>
        ))}
      {v.trangThai === 'HIEU_LUC' && canApprove && (
        <ActionButton small variant="nguy-hiem" action={async () => api.post(`/han-muc/${v.id}/het-hieu-luc`, { lyDo: ask('Lý do thôi dùng bảng (loại chứng từ quay về phiên bản trước hoặc bảng mặc định):') })} onDone={onChanged}>
          Thôi dùng
        </ActionButton>
      )}
    </span>
  );
}

function TypeView({ type, me, projects, onChanged }: { type: PolicyType; me: MeWithId | null; projects: ProjectOption[]; onChanged: () => void }) {
  const canConfig = me === null || canDo(me, 'HAN_MUC_CAU_HINH', null);
  const canApprove = me === null || canDo(me, 'HAN_MUC_DUYET', null);
  const [editing, setEditing] = useState<{ policyId: string | null; draft: PolicyDraft } | null>(null);
  const [shownId, setShownId] = useState<string | null>(null);
  const inUse = type.phienBan.find((v) => v.dangApDung) ?? null;
  const shown = type.phienBan.find((v) => v.id === shownId) ?? null;
  const columns: Column<PolicyVersion>[] = [
    {
      key: 'pb',
      header: 'Phiên bản',
      render: (v) => (
        <Button variant="chu" small onClick={() => setShownId(v.id === shownId ? null : v.id)} aria-label={`Xem bậc, cấp của phiên bản ${v.phienBan}`}>
          Phiên bản {v.phienBan}
        </Button>
      ),
    },
    { key: 'hl', header: 'Hiệu lực từ', render: (v) => formatDate(v.hieuLucTu) },
    { key: 'tt', header: 'Trạng thái', render: (v) => <>{<StatusBadge tone={POLICY_STATUS[v.trangThai].tone}>{POLICY_STATUS[v.trangThai].text}</StatusBadge>}{v.dangApDung ? <StatusBadge tone="tin">Đang áp dụng</StatusBadge> : null}</> },
    { key: 'cc', header: 'Căn cứ', wide: true, render: (v) => [v.soQuyetDinh, v.canCu].filter(Boolean).join(' — ') || '—' },
    { key: 'bac', header: 'Số bậc', numeric: true, render: (v) => v.bac.length },
    { key: 'tt2', header: 'Thao tác', render: (v) => <VersionActions v={v} me={me} canConfig={canConfig} canApprove={canApprove} onChanged={onChanged} onEdit={() => setEditing({ policyId: v.id, draft: draftFromTiers(v.bac, v.hieuLucTu, v) })} /> },
  ];
  return (
    <>
      <Card
        title={`Đang áp dụng — ${type.tenLoai}`}
        actions={
          canConfig ? (
            <Button icon={<Plus />} onClick={() => setEditing({ policyId: null, draft: draftFromTiers(inUse?.bac ?? type.macDinh.bac, todayText()) })}>
              Lập phiên bản mới
            </Button>
          ) : undefined
        }
      >
        {inUse ? (
          <p>
            Phiên bản {inUse.phienBan}, hiệu lực từ {formatDate(inUse.hieuLucTu)}
            {inUse.soQuyetDinh ? ` — ${inUse.soQuyetDinh}` : ''}. Số tiền so hạn mức {AMOUNT_BASIS[type.soTien]}.
          </p>
        ) : (
          <Notice tone="cho" passive title="Đang dùng bảng mặc định">
            {type.macDinh.ghiChu}
          </Notice>
        )}
        <TiersTable tiers={inUse?.bac ?? type.macDinh.bac} caption={`Bậc và cấp đang áp dụng — ${type.tenLoai}`} />
      </Card>
      <Card title="Các phiên bản">
        <DataTable caption={`Các phiên bản bảng hạn mức — ${type.tenLoai}`} columns={columns} rows={type.phienBan} rowKey={(v) => v.id} empty={{ title: 'Chưa có phiên bản nào', hint: 'Loại chứng từ này đang dùng bảng mặc định. Lập phiên bản mới khi 368 có quy chế hạn mức duyệt.' }} />
        {shown && <TiersTable tiers={shown.bac} caption={`Bậc và cấp của phiên bản ${shown.phienBan}`} />}
        <p className="ui-chu-phu ui-chu-nho">Bảng đã hiệu lực không sửa — muốn đổi thì lập phiên bản mới. Chứng từ đang duyệt dở giữ bảng đã áp lúc trình.</p>
      </Card>
      <PreviewCard key={type.loai} type={type} projects={projects} versions={type.phienBan} />
      {editing && (
        <PolicyEditor
          type={type}
          initial={editing.draft}
          policyId={editing.policyId}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

export function ApprovalPoliciesPage() {
  const me = useLoad(() => api.get<MeWithId>('/toi'), []);
  const state = useLoad(() => api.get<PolicyList>('/han-muc'), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const projectList = Array.isArray(projects.data) ? projects.data : [];
  const [loai, setLoai] = useState('');
  return (
    <section>
      <PageHeader title="Hạn mức duyệt" />
      <ApprovalTabs active="han-muc" />
      <Status state={state}>
        {(b) => {
          const type = b.loai.find((t) => t.loai === loai) ?? b.loai[0];
          return (
            <>
              <Notice tone="tin" passive>
                {b.ghiChu} Khi 368 ban hành quy chế hạn mức duyệt, lập phiên bản mới theo quy chế, ghi số quyết định và trình ban giám đốc duyệt bảng.
              </Notice>
              <Card>
                <SelectInput label="Loại chứng từ" value={type?.loai ?? ''} onChange={(e) => setLoai(e.target.value)}>
                  {b.loai.map((t) => (
                    <option key={t.loai} value={t.loai}>
                      {t.tenLoai}
                      {t.dangDungMacDinh ? ' (mặc định)' : ''}
                    </option>
                  ))}
                </SelectInput>
              </Card>
              {type && <TypeView key={type.loai} type={type} me={me.data ?? null} projects={projectList} onChanged={state.reload} />}
            </>
          );
        }}
      </Status>
    </section>
  );
}
