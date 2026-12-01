// M14-3b (docs/51 mục M14.6 màn hình 2): CẤU HÌNH HẠN MỨC DUYỆT — theo loại chứng từ: bảng đang áp dụng (mặc định do phần mềm đặt hoặc
// một phiên bản đã duyệt), các phiên bản, bậc và cấp dạng bảng; lập phiên bản mới (chép từ bảng đang áp dụng), sửa nháp, trình duyệt bảng,
// duyệt / trả lại (người lập bảng không tự duyệt — máy chủ kiểm), thôi dùng; xem trước "chứng từ X đồng, dự án Y thì cần ai duyệt".
// Bảng mặc định CHƯA PHẢI QUY CHẾ CỦA 368 — trang ghi rõ. Dùng bộ thành phần chung (docs/60).
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ApprovalTabs } from '../approvals/ApprovalTabs';
import { roleNames } from '../approvals/model';
import {
  AMOUNT_BASIS,
  APPROVER_ROLES,
  draftFromTiers,
  emptyCondition,
  emptyLevel,
  FUNDING_SOURCES,
  isPersonLevel,
  levelText,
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

function LevelEditor({ l, where, onChange, onRemove }: { l: LevelDraft; where: string; onChange: (l: LevelDraft) => void; onRemove: (() => void) | null }) {
  const set = (change: Partial<LevelDraft>) => onChange({ ...l, ...change });
  return (
    <div className="ui-luoi-o">
      <SelectInput label={`${where}: người duyệt`} value={l.nguoiDuyet} onChange={(e) => set({ nguoiDuyet: e.target.value as LevelDraft['nguoiDuyet'] })}>
        <option value="VAI_TRO">Người giữ vai trò</option>
        <option value="TRUONG_DON_VI_NHAN_VIEN">Trưởng đơn vị của nhân viên (bộ chỉ tiêu cá nhân)</option>
      </SelectInput>
      {l.nguoiDuyet !== 'TRUONG_DON_VI_NHAN_VIEN' && (
        <>
          <FormSection title={`${where}: vai trò được duyệt`}>
            {APPROVER_ROLES.map((r) => (
              <CheckInput key={r} checked={l.vaiTro.includes(r)} onChange={() => set({ vaiTro: toggle(l.vaiTro, r) })}>
                {ROLE_LABELS[r] ?? r}
              </CheckInput>
            ))}
          </FormSection>
          <SelectInput label={`${where}: phạm vi vai trò`} value={l.phamVi} onChange={(e) => set({ phamVi: e.target.value as LevelDraft['phamVi'] })}>
            <option value="THEO_DU_AN">Người có vai trò ở dự án của chứng từ</option>
            <option value="TOAN_CONG_TY">Người có vai trò toàn công ty</option>
          </SelectInput>
        </>
      )}
      <SelectInput label={`${where}: cách duyệt`} value={l.cach} onChange={(e) => set({ cach: e.target.value as LevelDraft['cach'] })}>
        <option value="MOT_NGUOI">Một người duyệt là đủ</option>
        <option value="TAT_CA">Cần tất cả người giữ vai trò</option>
      </SelectInput>
      <TextInput label={`${where}: nhắc sau (giờ)`} inputMode="numeric" value={l.soGioNhac} onChange={(e) => set({ soGioNhac: e.target.value })} />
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
            {t.cap.map((l, k) => (
              <LevelEditor key={k} l={l} where={`${where}, cấp ${k + 1}`} onChange={(nl) => setTier(i, { cap: t.cap.map((x, m) => (m === k ? nl : x)) })} onRemove={t.cap.length > 1 ? () => setTier(i, { cap: t.cap.filter((_, m) => m !== k) }) : null} />
            ))}
            <div className="ui-thanh">
              <Button variant="phu" small icon={<Plus />} onClick={() => setTier(i, { cap: [...t.cap, emptyLevel()] })}>
                Thêm cấp — {where.toLowerCase()}
              </Button>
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
          </p>
          <ol className="ui-ds-gon">
            {result.cap.map((l) => (
              <li key={l.cap}>
                {levelText(l)}
                {isPersonLevel(l) ? <div className="ui-chu-nho">Trưởng đơn vị của nhân viên — xác định lúc trình.</div> : l.nguoiDuyetDuoc === null ? null : l.nguoiDuyetDuoc.length ? <div className="ui-chu-nho">Người duyệt được: {l.nguoiDuyetDuoc.map((p) => p.hoTen ?? 'người dùng').join(', ')}</div> : <div className="ui-chu-loi ui-chu-nho">Chưa có ai giữ vai trò {roleNames(l.vaiTro)} ở dự án này.</div>}
              </li>
            ))}
          </ol>
          <p className="ui-chu-phu ui-chu-nho">Người lập, người trình chứng từ không tự duyệt dù có vai trò; một người không duyệt hai cấp của cùng phiên.</p>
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
