// M17-4c (docs/51 mục M17.6, M17.4; BID-04): mục menu "Hồ sơ năng lực" (nhóm Kinh doanh, không cần chọn dự án) — thẻ công trình đã làm (tệp
// minh chứng, cho phép dùng, gợi ý đưa vào kho từ dự án), chứng chỉ doanh nghiệp (hạn tô màu), nhân sự (đọc), thiết bị (đọc), tài chính năm,
// lọc theo tiêu chí với nút "Xuất danh sách" và "Tải tệp minh chứng". Máy chủ quyết định quyền (NANG_LUC_XEM, NANG_LUC_SUA ở vai trò toàn
// công ty; tài chính năm chỉ vai trò toàn công ty), lọc và tính còn hạn tại ngày đóng thầu (kiểm thử M17 số 1); giao diện chỉ ẩn bớt nút.
// PL-42 (hồ sơ năng lực doanh nghiệp — đề xuất, CHUA-DOI-CHIEU): chỉ hiện hạn, không chặn. Dùng bộ thành phần chung.
import { Download, FilePlus2, Filter } from 'lucide-react';
import { useState } from 'react';
import { api, downloadFile } from '../api';
import {
  CAPABILITY_TAB_LABELS,
  CAPABILITY_TABS,
  capabilityPath,
  certificateFormOf,
  certificatePayload,
  EMPTY_CERTIFICATE_FORM,
  EMPTY_FILTER_FORM,
  EMPTY_FINANCIAL_FORM,
  EMPTY_REFERENCE_FORM,
  expiryInfo,
  FINANCIAL_FIELDS,
  filterQuery,
  financialFormOf,
  financialPayload,
  GRADE_TEXT,
  GRADES,
  missingGroups,
  referenceFormOf,
  referencePayload,
  ROLE_TEXT,
  searchReferences,
  STATUS_TEXT,
  type CapabilityConfig,
  type CapabilityFile,
  type CapabilityTab,
  type CertificateForm,
  type CompanyCertificate,
  type FilterForm,
  type FilterResult,
  type FinancialForm,
  type FinancialYear,
  type MachineRow,
  type PersonRow,
  type ReferenceForm,
  type ReferenceProject,
  type Suggestion,
} from '../bidding/capability-model';
import { vietnamToday } from '../bidding/model';
import { ActionButton, canDo, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, Field, FormSection, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney, label } from '../format';
import { href } from '../router';

const go = (path: string) => {
  window.location.hash = href(path);
};

function useMe() {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  // Chưa tải được thông tin người dùng thì cứ hiện nút; máy chủ sẽ từ chối nếu thiếu quyền. Quyền kho năng lực là quyền toàn công ty.
  return (permission: string) => !me.data || canDo(me.data, permission, null);
}

const nameOf = (list: { ma: string; ten: string }[] | undefined, ma: string | null) => (ma ? (list?.find((i) => i.ma === ma)?.ten ?? ma) : '—');
const asList = <T,>(data: unknown): T[] => (Array.isArray(data) ? (data as T[]) : []);

function ExpiryCell({ date, today }: { date: string | null; today: string }) {
  const info = expiryInfo(date, today);
  return (
    <span className="ui-giu-dong">
      {date ? formatDate(date) : '—'}
      {info.text && (
        <>
          {' '}
          <StatusBadge tone={info.tone === 'loi' ? 'loi' : info.tone === 'cho' ? 'cho' : 'nhap'}>{info.text}</StatusBadge>
        </>
      )}
    </span>
  );
}

export function CapabilityPage({ tab, id, now }: { tab: CapabilityTab; id: string | null; now?: Date }) {
  const can = useMe();
  const config = useLoad(() => api.get<CapabilityConfig>('/cau-hinh-nang-luc'), []);
  const today = vietnamToday(now);
  const canEdit = can('NANG_LUC_SUA');
  // Tài chính năm chỉ vai trò toàn công ty có NANG_LUC_XEM hoặc NANG_LUC_SUA (docs/51 mục M17.5) — người khác không thấy thẻ.
  const canFinance = can('NANG_LUC_XEM') || canEdit;
  const tabs = CAPABILITY_TABS.filter((t) => t !== 'tai-chinh' || canFinance);
  return (
    <section>
      <PageHeader title="Hồ sơ năng lực">
        <p className="ui-chu-phu">Kho hồ sơ năng lực toàn công ty dùng cho hồ sơ dự thầu: công trình đã làm kèm tệp minh chứng, chứng chỉ doanh nghiệp có hạn, nhân sự và máy thi công (đọc từ dự án, máy), báo cáo tài chính năm.</p>
      </PageHeader>
      <Tabs items={tabs.map((t) => ({ id: t, label: CAPABILITY_TAB_LABELS[t], href: href(capabilityPath(t)) }))} active={tab} label="Thẻ hồ sơ năng lực" />
      <Status state={config}>
        {(cfg) => {
          const c: CapabilityConfig = Array.isArray(cfg.loaiCongTrinh) ? cfg : { loaiCongTrinh: [], loaiChungChi: [], nhomTepBatBuoc: [] };
          if (tab === 'cong-trinh') return <ReferencesTab config={c} openId={id} canEdit={canEdit} />;
          if (tab === 'chung-chi') return <CertificatesTab config={c} openId={id} canEdit={canEdit} today={today} />;
          if (tab === 'nhan-su') return <PeopleTab today={today} />;
          if (tab === 'thiet-bi') return <MachinesTab today={today} />;
          if (tab === 'tai-chinh') return <FinanceTab canEdit={canEdit} />;
          return <FilterTab config={c} today={today} />;
        }}
      </Status>
    </section>
  );
}

// ---------------------------------------------------------------- Tệp minh chứng (dùng chung)

function FileList({ files, owner, ownerId, groups, canEdit, onChange }: { files: CapabilityFile[]; owner: 'ReferenceProject' | 'CompanyCertificate' | 'FinancialYear'; ownerId: string; groups?: { ma: string; ten: string }[]; canEdit: boolean; onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [group, setGroup] = useState(groups?.[0]?.ma ?? '');
  const groupName = (g: string) => groups?.find((x) => x.ma === g)?.ten ?? '';
  return (
    <>
      {files.length === 0 ? (
        <p className="ui-chu-phu">Chưa có tệp minh chứng.</p>
      ) : (
        <ul className="ui-ds-gon">
          {files.map((f) => (
            <li key={f.id}>
              {groups && <strong>{groupName(f.nhom)}: </strong>}
              <ActionButton variant="chu" small action={() => downloadFile(`/nang-luc/tep/${f.id}`, f.tenTep)}>
                {f.tenTep}
              </ActionButton>
              {canEdit && (
                <ActionButton variant="chu" small confirm={`Gỡ tệp ${f.tenTep} (tải nhầm)? Thao tác được ghi nhật ký.`} action={() => api.delete(`/nang-luc/tep/${f.id}`)} onDone={onChange}>
                  Gỡ
                </ActionButton>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <div className="ui-thanh ui-thanh-khung">
          {groups && (
            <SelectInput label="Nhóm tệp" value={group} onChange={(e) => setGroup(e.target.value)}>
              {groups.map((g) => (
                <option key={g.ma} value={g.ma}>
                  {g.ten}
                </option>
              ))}
            </SelectInput>
          )}
          <Field label="Tệp minh chứng">
            <input type="file" aria-label="Chọn tệp minh chứng" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <ActionButton
            action={() => {
              if (!file) return Promise.reject(new Error('Chưa chọn tệp.'));
              const form = new FormData();
              form.append('tep', file);
              form.append('doiTuong', owner);
              form.append('doiTuongId', ownerId);
              if (groups) form.append('nhom', group);
              return api.upload('/nang-luc/tep', form);
            }}
            onDone={() => {
              setFile(null);
              onChange();
            }}
          >
            Tải lên
          </ActionButton>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Công trình đã làm

function ReferencesTab({ config, openId, canEdit }: { config: CapabilityConfig; openId: string | null; canEdit: boolean }) {
  const list = useLoad(() => api.get<ReferenceProject[]>('/nang-luc/cong-trinh'), []);
  const suggestions = useLoad(() => api.get<Suggestion[]>('/nang-luc/goi-y'), []);
  const [text, setText] = useState('');
  const [creating, setCreating] = useState(false);
  const [confirming, setConfirming] = useState<Suggestion | null>(null);
  const groups = config.nhomTep ?? [];
  const required = config.nhomTepBatBuoc ?? [];
  const typeName = (ma: string | null) => nameOf(config.loaiCongTrinh, ma);
  const columns: Column<ReferenceProject>[] = [
    { key: 'ma', header: 'Mã', render: (r) => r.ma },
    {
      key: 'ten',
      header: 'Công trình',
      wide: true,
      render: (r) => (
        <a href={href(capabilityPath('cong-trinh', r.id))}>
          {r.ten}
          {r.chuDauTu && <span className="ui-chu-phu ui-chu-nho"> — {r.chuDauTu}</span>}
        </a>
      ),
    },
    { key: 'loai', header: 'Loại', render: (r) => typeName(r.loaiCongTrinh) },
    { key: 'vaiTro', header: 'Vai trò của 368', render: (r) => ROLE_TEXT[r.vaiTro] ?? r.vaiTro },
    { key: 'phan368', header: 'Giá trị phần 368', numeric: true, render: (r) => formatMoney(r.giaTriPhan368) },
    { key: 'nam', header: 'Năm hoàn thành', render: (r) => r.namHoanThanh ?? '—' },
    { key: 'tinhTrang', header: 'Tình trạng', render: (r) => STATUS_TEXT[r.tinhTrang] ?? r.tinhTrang },
    {
      key: 'dung',
      header: 'Dùng cho dự thầu',
      render: (r) => {
        const missing = missingGroups(r, required);
        if (!r.duocDung) return <StatusBadge tone="nhap">Chưa cho phép</StatusBadge>;
        if (missing.length) return <StatusBadge tone="cho">Thiếu tệp bắt buộc</StatusBadge>;
        return <StatusBadge tone="dat">Được dùng</StatusBadge>;
      },
    },
  ];
  const all = asList<ReferenceProject>(list.data);
  const open = openId ? all.find((r) => r.id === openId) : undefined;
  return (
    <>
      {asList<Suggestion>(suggestions.data).length > 0 && (
        <Card title="Gợi ý đưa vào kho từ dự án">
          <p className="ui-chu-phu">Hợp đồng nhận thầu đã có biên bản nghiệm thu hoàn thành đã ký mà chưa có trong kho. Giá trị, năm, tình trạng lấy từ hợp đồng và biên bản, không gõ lại.</p>
          <ul className="ui-ds-gon">
            {asList<Suggestion>(suggestions.data).map((s) => (
              <li key={s.hopDongId}>
                <strong>{s.dienSan.ten}</strong> — hợp đồng {s.soHopDong} (dự án {s.maDuAn}), nghiệm thu hoàn thành {formatDate(s.ngayNghiemThuHoanThanh)}, phần 368 {formatMoney(s.dienSan.giaTriPhan368)} đồng{' '}
                {canEdit && (
                  <Button small variant="phu" onClick={() => setConfirming(s)}>
                    Đưa vào kho
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card
        title="Công trình đã làm"
        actions={
          canEdit ? (
            <Button icon={<FilePlus2 size={18} />} onClick={() => setCreating(true)}>
              Lập công trình
            </Button>
          ) : undefined
        }
      >
        <div className="ui-thanh" role="search" aria-label="Tìm công trình">
          <TextInput label="Tìm" placeholder="Mã, tên công trình, chủ đầu tư, địa điểm" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Status state={list}>
          {() => (
            <DataTable
              columns={columns}
              rows={searchReferences(all, text)}
              rowKey={(r) => r.id}
              caption="Công trình đã làm"
              empty={{ title: 'Chưa có công trình nào trong kho.', hint: canEdit ? 'Bấm "Lập công trình" hoặc đưa vào kho từ gợi ý của dự án.' : undefined }}
            />
          )}
        </Status>
      </Card>
      {open && <ReferenceDialog reference={open} config={config} groups={groups} required={required} canEdit={canEdit} onChange={list.reload} onClose={() => go(capabilityPath('cong-trinh'))} />}
      {openId && list.data && !open && <Notice tone="loi">Không tìm thấy công trình cần mở (có thể đã bị đổi mã).</Notice>}
      {creating && <ReferenceFormDialog config={config} onClose={() => setCreating(false)} onSaved={(r) => { list.reload(); go(capabilityPath('cong-trinh', r.id)); }} />}
      {confirming && (
        <SuggestionDialog
          suggestion={confirming}
          config={config}
          onClose={() => setConfirming(null)}
          onSaved={(r) => {
            list.reload();
            suggestions.reload();
            go(capabilityPath('cong-trinh', r.id));
          }}
        />
      )}
    </>
  );
}

function ReferenceDialog({ reference: r, config, groups, required, canEdit, onChange, onClose }: { reference: ReferenceProject; config: CapabilityConfig; groups: { ma: string; ten: string }[]; required: string[]; canEdit: boolean; onChange: () => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState(r.ghiChuHanChe ?? '');
  const missing = missingGroups(r, required);
  const groupName = (g: string) => groups.find((x) => x.ma === g)?.ten ?? g;
  return (
    <Dialog open title={`Công trình ${r.ma}`} onClose={onClose} footer={canEdit ? <Button variant="phu" onClick={() => setEditing(true)}>Sửa</Button> : undefined}>
      <FormSection title={r.ten}>
        <dl className="ui-thong-tin">
          <dt>Chủ đầu tư</dt>
          <dd>{r.chuDauTu ?? '—'}</dd>
          <dt>Loại, cấp</dt>
          <dd>
            {nameOf(config.loaiCongTrinh, r.loaiCongTrinh)}
            {r.capCongTrinh ? `, ${GRADE_TEXT[r.capCongTrinh] ?? r.capCongTrinh}` : ''}
          </dd>
          <dt>Địa điểm</dt>
          <dd>{r.diaDiem ?? '—'}</dd>
          <dt>Vai trò của 368</dt>
          <dd>{ROLE_TEXT[r.vaiTro] ?? r.vaiTro}</dd>
          <dt>Giá trị hợp đồng</dt>
          <dd>{formatMoney(r.giaTriHopDong)} đồng</dd>
          <dt>Giá trị phần 368</dt>
          <dd>{formatMoney(r.giaTriPhan368)} đồng</dd>
          <dt>Khởi công – hoàn thành</dt>
          <dd>
            {r.namKhoiCong ?? '—'} – {r.namHoanThanh ?? '—'} ({STATUS_TEXT[r.tinhTrang] ?? r.tinhTrang})
          </dd>
          <dt>Nguồn số liệu</dt>
          <dd>{r.nguonSoLieu === 'HOP_DONG' ? 'Lấy từ hợp đồng và biên bản nghiệm thu trong phần mềm (tự cập nhật)' : 'Nhập tay'}</dd>
          {r.ghiChu && (
            <>
              <dt>Ghi chú</dt>
              <dd>{r.ghiChu}</dd>
            </>
          )}
        </dl>
      </FormSection>
      <FormSection title="Cho phép dùng cho hồ sơ dự thầu">
        <p>
          {r.duocDung ? <StatusBadge tone="dat">Được phép dùng</StatusBadge> : <StatusBadge tone="nhap">Chưa cho phép</StatusBadge>}
          {r.choPhepLuc && <span className="ui-chu-phu ui-chu-nho"> cập nhật {formatDate(r.choPhepLuc)}</span>}
        </p>
        {r.ghiChuHanChe && <p className="ui-chu-phu">Hạn chế: {r.ghiChuHanChe}</p>}
        {missing.length > 0 && <Notice tone="cho">Còn thiếu tệp bắt buộc: {missing.map(groupName).join(', ')}. Thiếu thì công trình không vào danh sách lọc.</Notice>}
        {canEdit && (
          <div className="ui-thanh ui-thanh-khung">
            <TextInput label="Ghi chú hạn chế" value={note} onChange={(e) => setNote(e.target.value)} />
            <ActionButton variant={r.duocDung ? 'phu' : 'chinh'} action={() => api.post(`/nang-luc/cong-trinh/${r.id}/cho-phep-dung`, { duocDung: !r.duocDung, ghiChu: note.trim() || null })} onDone={onChange}>
              {r.duocDung ? 'Thôi cho phép dùng' : 'Cho phép dùng'}
            </ActionButton>
          </div>
        )}
      </FormSection>
      <FormSection title="Tệp minh chứng">
        <FileList files={r.tep} owner="ReferenceProject" ownerId={r.id} groups={groups} canEdit={canEdit} onChange={onChange} />
      </FormSection>
      {editing && <ReferenceFormDialog config={config} reference={r} onClose={() => setEditing(false)} onSaved={onChange} />}
    </Dialog>
  );
}

function ReferenceFormDialog({ config, reference, onClose, onSaved }: { config: CapabilityConfig; reference?: ReferenceProject; onClose: () => void; onSaved: (r: ReferenceProject) => void }) {
  const [form, setForm] = useState<ReferenceForm>(() => (reference ? referenceFormOf(reference) : { ...EMPTY_REFERENCE_FORM, loaiCongTrinh: config.loaiCongTrinh[0]?.ma ?? '' }));
  const set = <K extends keyof ReferenceForm>(key: K, value: ReferenceForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const linked = reference?.nguonSoLieu === 'HOP_DONG';
  return (
    <Dialog
      open
      title={reference ? `Sửa công trình ${reference.ma}` : 'Lập công trình đã làm'}
      onClose={onClose}
      footer={
        <ActionButton
          action={() =>
            reference
              ? api.patch<ReferenceProject>(`/nang-luc/cong-trinh/${reference.id}`, referencePayload(form, 'sua', linked))
              : api.post<ReferenceProject>('/nang-luc/cong-trinh', referencePayload(form, 'tao'))
          }
          onDone={(r) => {
            onSaved(r as ReferenceProject);
            onClose();
          }}
        >
          Lưu
        </ActionButton>
      }
    >
      <FormSection title="Công trình">
        <div className="ui-luoi-o">
          {!reference && <TextInput label="Mã công trình" required value={form.ma} onChange={(e) => set('ma', e.target.value)} />}
          <TextInput label="Tên công trình" required value={form.ten} onChange={(e) => set('ten', e.target.value)} />
          <TextInput label="Chủ đầu tư" value={form.tenChuDauTu} onChange={(e) => set('tenChuDauTu', e.target.value)} />
          <SelectInput label="Loại công trình" required value={form.loaiCongTrinh} onChange={(e) => set('loaiCongTrinh', e.target.value)}>
            {config.loaiCongTrinh.map((t) => (
              <option key={t.ma} value={t.ma}>
                {t.ten}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Cấp công trình" value={form.capCongTrinh} onChange={(e) => set('capCongTrinh', e.target.value)}>
            <option value="">— Chưa ghi —</option>
            {GRADES.map((g) => (
              <option key={g} value={g}>
                {GRADE_TEXT[g]}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Địa điểm" value={form.diaDiem} onChange={(e) => set('diaDiem', e.target.value)} />
          <SelectInput label="Vai trò của 368" value={form.vaiTro} onChange={(e) => set('vaiTro', e.target.value)}>
            {Object.entries(ROLE_TEXT).map(([ma, ten]) => (
              <option key={ma} value={ma}>
                {ten}
              </option>
            ))}
          </SelectInput>
        </div>
      </FormSection>
      <FormSection title="Giá trị và thời gian">
        {linked ? (
          <p className="ui-chu-phu">Công trình gắn hợp đồng trong phần mềm: giá trị, năm, tình trạng lấy từ hợp đồng và biên bản nghiệm thu, không sửa tay ở đây.</p>
        ) : (
          <div className="ui-luoi-o">
            <TextInput label="Giá trị hợp đồng (đồng)" required inputMode="numeric" value={form.giaTriHopDong} onChange={(e) => set('giaTriHopDong', e.target.value)} />
            <TextInput label="Giá trị phần 368 (đồng)" required inputMode="numeric" value={form.giaTriPhan368} onChange={(e) => set('giaTriPhan368', e.target.value)} />
            <TextInput label="Năm khởi công" inputMode="numeric" value={form.namKhoiCong} onChange={(e) => set('namKhoiCong', e.target.value)} />
            <TextInput label="Năm hoàn thành" inputMode="numeric" value={form.namHoanThanh} onChange={(e) => set('namHoanThanh', e.target.value)} />
            <SelectInput label="Tình trạng" value={form.tinhTrang} onChange={(e) => set('tinhTrang', e.target.value)}>
              {Object.entries(STATUS_TEXT).map(([ma, ten]) => (
                <option key={ma} value={ma}>
                  {ten}
                </option>
              ))}
            </SelectInput>
          </div>
        )}
        <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => set('ghiChu', e.target.value)} />
      </FormSection>
    </Dialog>
  );
}

function SuggestionDialog({ suggestion: s, config, onClose, onSaved }: { suggestion: Suggestion; config: CapabilityConfig; onClose: () => void; onSaved: (r: ReferenceProject) => void }) {
  const [ma, setMa] = useState('');
  const [loai, setLoai] = useState(s.dienSan.loaiCongTrinh ?? '');
  return (
    <Dialog
      open
      title={`Đưa hợp đồng ${s.soHopDong} vào kho`}
      onClose={onClose}
      footer={
        <ActionButton
          action={() => {
            if (!ma.trim()) return Promise.reject(new Error('Phải ghi mã công trình.'));
            if (!loai) return Promise.reject(new Error('Phải chọn loại công trình.'));
            return api.post<ReferenceProject>(`/nang-luc/goi-y/${s.hopDongId}/dua-vao-kho`, { ma: ma.trim(), ...(s.dienSan.loaiCongTrinh === loai ? {} : { loaiCongTrinh: loai }) });
          }}
          onDone={(r) => {
            onSaved(r as ReferenceProject);
            onClose();
          }}
        >
          Xác nhận đưa vào kho
        </ActionButton>
      }
    >
      <p>
        {s.dienSan.ten}: giá trị hợp đồng {formatMoney(s.dienSan.giaTriHopDong)} đồng, phần 368 {formatMoney(s.dienSan.giaTriPhan368)} đồng, {s.dienSan.namKhoiCong ?? '—'} – {s.dienSan.namHoanThanh ?? '—'}, {ROLE_TEXT[s.dienSan.vaiTro] ?? s.dienSan.vaiTro}.
      </p>
      <p className="ui-chu-phu">Sau khi đưa vào kho vẫn phải tải tệp minh chứng và bấm "Cho phép dùng" thì công trình mới vào danh sách lọc.</p>
      <div className="ui-luoi-o">
        <TextInput label="Mã công trình" required value={ma} onChange={(e) => setMa(e.target.value)} />
        <SelectInput label="Loại công trình" required value={loai} onChange={(e) => setLoai(e.target.value)} hint={s.dienSan.loaiCongTrinh ? undefined : `Loại "${s.dienSan.loaiCongTrinhDuAn ?? ''}" của dự án không khớp danh mục; hãy chọn.`}>
          <option value="">— Chọn —</option>
          {config.loaiCongTrinh.map((t) => (
            <option key={t.ma} value={t.ma}>
              {t.ten}
            </option>
          ))}
        </SelectInput>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- Chứng chỉ doanh nghiệp

function CertificatesTab({ config, openId, canEdit, today }: { config: CapabilityConfig; openId: string | null; canEdit: boolean; today: string }) {
  const list = useLoad(() => api.get<CompanyCertificate[]>('/nang-luc/chung-chi'), []);
  const [creating, setCreating] = useState(false);
  const all = asList<CompanyCertificate>(list.data);
  const open = openId ? all.find((c) => c.id === openId) : undefined;
  const columns: Column<CompanyCertificate>[] = [
    { key: 'loai', header: 'Loại', render: (c) => nameOf(config.loaiChungChi, c.loai) },
    { key: 'so', header: 'Số', render: (c) => <a href={href(capabilityPath('chung-chi', c.id))}>{c.so}</a> },
    { key: 'linhVuc', header: 'Lĩnh vực, hạng', wide: true, render: (c) => [c.linhVuc, c.hang && `hạng ${c.hang}`].filter(Boolean).join(', ') || '—' },
    { key: 'coQuan', header: 'Cơ quan cấp', render: (c) => c.coQuanCap ?? '—' },
    { key: 'hetHan', header: 'Hết hạn', render: (c) => <ExpiryCell date={c.ngayHetHan} today={today} /> },
    { key: 'dung', header: 'Tình trạng', render: (c) => (c.dangDung ? <StatusBadge tone="dat">Đang dùng</StatusBadge> : <StatusBadge tone="nhap">Thôi dùng</StatusBadge>) },
    { key: 'tep', header: 'Tệp', numeric: true, render: (c) => c.tep.length },
  ];
  return (
    <>
      <Card
        title="Chứng chỉ năng lực doanh nghiệp"
        actions={
          canEdit ? (
            <Button icon={<FilePlus2 size={18} />} onClick={() => setCreating(true)}>
              Thêm chứng chỉ
            </Button>
          ) : undefined
        }
      >
        <p className="ui-chu-phu">Hạn tô màu: đỏ là đã hết hạn, vàng là còn 30 ngày trở xuống. Còn hay hết hạn tại ngày đóng thầu của từng gói xem ở thẻ "Lọc theo tiêu chí" hoặc ở cơ hội dự thầu.</p>
        <Status state={list}>
          {() => (
            <DataTable
              columns={columns}
              rows={all}
              rowKey={(c) => c.id}
              caption="Chứng chỉ năng lực doanh nghiệp"
              rowTone={(c) => (c.dangDung ? expiryInfo(c.ngayHetHan, today).tone : undefined)}
              empty={{ title: 'Chưa có chứng chỉ nào.', hint: canEdit ? 'Bấm "Thêm chứng chỉ".' : undefined }}
            />
          )}
        </Status>
      </Card>
      {open && <CertificateDialog certificate={open} config={config} canEdit={canEdit} today={today} onChange={list.reload} onClose={() => go(capabilityPath('chung-chi'))} />}
      {openId && list.data && !open && <Notice tone="loi">Không tìm thấy chứng chỉ cần mở.</Notice>}
      {creating && <CertificateFormDialog config={config} onClose={() => setCreating(false)} onSaved={(c) => { list.reload(); go(capabilityPath('chung-chi', c.id)); }} />}
    </>
  );
}

function CertificateDialog({ certificate: c, config, canEdit, today, onChange, onClose }: { certificate: CompanyCertificate; config: CapabilityConfig; canEdit: boolean; today: string; onChange: () => void; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <Dialog
      open
      title={`Chứng chỉ ${c.so}`}
      onClose={onClose}
      footer={
        canEdit ? (
          <>
            <Button variant="phu" onClick={() => setEditing(true)}>
              Sửa
            </Button>
            <ActionButton variant="chu" action={() => api.patch(`/nang-luc/chung-chi/${c.id}`, { dangDung: !c.dangDung })} onDone={onChange}>
              {c.dangDung ? 'Thôi dùng' : 'Dùng lại'}
            </ActionButton>
          </>
        ) : undefined
      }
    >
      <dl className="ui-thong-tin">
        <dt>Loại</dt>
        <dd>{nameOf(config.loaiChungChi, c.loai)}</dd>
        <dt>Lĩnh vực, hạng</dt>
        <dd>{[c.linhVuc, c.hang && `hạng ${c.hang}`].filter(Boolean).join(', ') || '—'}</dd>
        <dt>Cơ quan cấp</dt>
        <dd>{c.coQuanCap ?? '—'}</dd>
        <dt>Ngày cấp</dt>
        <dd>{formatDate(c.ngayCap)}</dd>
        <dt>Hết hạn</dt>
        <dd>
          <ExpiryCell date={c.ngayHetHan} today={today} />
        </dd>
        <dt>Tình trạng</dt>
        <dd>{c.dangDung ? 'Đang dùng' : 'Thôi dùng (không nhắc hạn, không đưa vào hồ sơ)'}</dd>
        {c.ghiChu && (
          <>
            <dt>Ghi chú</dt>
            <dd>{c.ghiChu}</dd>
          </>
        )}
      </dl>
      <FormSection title="Tệp chứng chỉ">
        <FileList files={c.tep} owner="CompanyCertificate" ownerId={c.id} canEdit={canEdit} onChange={onChange} />
      </FormSection>
      {editing && <CertificateFormDialog config={config} certificate={c} onClose={() => setEditing(false)} onSaved={onChange} />}
    </Dialog>
  );
}

function CertificateFormDialog({ config, certificate, onClose, onSaved }: { config: CapabilityConfig; certificate?: CompanyCertificate; onClose: () => void; onSaved: (c: CompanyCertificate) => void }) {
  const [form, setForm] = useState<CertificateForm>(() => (certificate ? certificateFormOf(certificate) : { ...EMPTY_CERTIFICATE_FORM, loai: config.loaiChungChi[0]?.ma ?? '' }));
  const set = <K extends keyof CertificateForm>(key: K, value: CertificateForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <Dialog
      open
      title={certificate ? `Sửa chứng chỉ ${certificate.so}` : 'Thêm chứng chỉ doanh nghiệp'}
      onClose={onClose}
      footer={
        <ActionButton
          action={() => (certificate ? api.patch<CompanyCertificate>(`/nang-luc/chung-chi/${certificate.id}`, certificatePayload(form)) : api.post<CompanyCertificate>('/nang-luc/chung-chi', certificatePayload(form)))}
          onDone={(c) => {
            onSaved(c as CompanyCertificate);
            onClose();
          }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <SelectInput label="Loại chứng chỉ" required value={form.loai} onChange={(e) => set('loai', e.target.value)}>
          {config.loaiChungChi.map((t) => (
            <option key={t.ma} value={t.ma}>
              {t.ten}
            </option>
          ))}
        </SelectInput>
        <TextInput label="Số chứng chỉ" required value={form.so} onChange={(e) => set('so', e.target.value)} />
        <TextInput label="Lĩnh vực" value={form.linhVuc} onChange={(e) => set('linhVuc', e.target.value)} />
        <TextInput label="Hạng" value={form.hang} onChange={(e) => set('hang', e.target.value)} />
        <TextInput label="Cơ quan cấp" value={form.coQuanCap} onChange={(e) => set('coQuanCap', e.target.value)} />
        <DateInput label="Ngày cấp" value={form.ngayCap} onChange={(e) => set('ngayCap', e.target.value)} />
        <DateInput label="Ngày hết hạn" hint="Để trống nếu không thời hạn." value={form.ngayHetHan} onChange={(e) => set('ngayHetHan', e.target.value)} />
      </div>
      <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => set('ghiChu', e.target.value)} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- Nhân sự, thiết bị (chỉ đọc)

const personColumns = (today: string): Column<PersonRow>[] => [
  { key: 'ten', header: 'Họ tên', render: (p) => p.ten },
  { key: 'vaiTro', header: 'Vai trò đã đảm nhận', wide: true, render: (p) => p.vaiTro.map((x) => label(x)).join(', ') || '—' },
  { key: 'soDuAn', header: 'Số dự án', numeric: true, render: (p) => p.soDuAn },
  { key: 'chungChi', header: 'Chứng chỉ', render: (p) => (p.coChungChi ? [p.linhVuc, p.hang && `hạng ${p.hang}`].filter(Boolean).join(', ') || 'Có' : 'Chưa ghi') },
  { key: 'hetHan', header: 'Hạn chứng chỉ', render: (p) => (p.coChungChi ? <ExpiryCell date={p.hetHan} today={today} /> : '—') },
];

const machineColumns = (today: string): Column<MachineRow>[] => [
  { key: 'ma', header: 'Mã', render: (m) => m.ma },
  { key: 'ten', header: 'Tên máy', wide: true, render: (m) => m.ten },
  { key: 'loai', header: 'Loại máy', render: (m) => m.loaiMay },
  { key: 'hang', header: 'Hãng, năm sản xuất', render: (m) => [m.hangSanXuat, m.namSanXuat].filter(Boolean).join(', ') || '—' },
  {
    key: 'kiemDinh',
    header: 'Hạn kiểm định',
    render: (m) => (!m.canKiemDinh ? 'Không cần' : m.chuaKiemDinh ? <StatusBadge tone="loi">Chưa kiểm định</StatusBadge> : <ExpiryCell date={m.hetHanKiemDinh} today={today} />),
  },
];

function PeopleTab({ today }: { today: string }) {
  const list = useLoad(() => api.get<PersonRow[]>('/nang-luc/nhan-su'), []);
  return (
    <Card title="Nhân sự chủ chốt">
      <p className="ui-chu-phu">Chỉ đọc: gộp theo họ tên từ nhân sự chủ chốt của các dự án (khi có phân hệ nhân sự sẽ đọc từ hồ sơ nhân viên). Sửa ở trang dự án.</p>
      <Status state={list}>{(data) => <DataTable columns={personColumns(today)} rows={asList<PersonRow>(data)} rowKey={(p) => p.ten} caption="Nhân sự chủ chốt" rowTone={(p) => (p.coChungChi ? expiryInfo(p.hetHan, today).tone : undefined)} empty={{ title: 'Chưa có nhân sự chủ chốt nào ở các dự án.' }} />}</Status>
    </Card>
  );
}

function MachinesTab({ today }: { today: string }) {
  const list = useLoad(() => api.get<MachineRow[]>('/nang-luc/thiet-bi'), []);
  return (
    <Card title="Máy thi công của 368">
      <p className="ui-chu-phu">Chỉ đọc: máy thuộc sở hữu của 368 còn dùng; hạn lấy từ lần kiểm định đạt xa nhất. Sửa ở mục Máy thi công.</p>
      <Status state={list}>
        {(data) => (
          <DataTable
            columns={machineColumns(today)}
            rows={asList<MachineRow>(data)}
            rowKey={(m) => m.id}
            caption="Máy thi công của 368"
            rowTone={(m) => (m.canKiemDinh ? (m.chuaKiemDinh ? 'loi' : expiryInfo(m.hetHanKiemDinh, today).tone) : undefined)}
            empty={{ title: 'Chưa có máy nào của 368.' }}
          />
        )}
      </Status>
    </Card>
  );
}

// ---------------------------------------------------------------- Tài chính năm

function FinanceTab({ canEdit }: { canEdit: boolean }) {
  const list = useLoad(() => api.get<FinancialYear[]>('/nang-luc/tai-chinh'), []);
  const [editing, setEditing] = useState<FinancialYear | 'moi' | null>(null);
  const [filesOf, setFilesOf] = useState<string | null>(null);
  const rows = asList<FinancialYear>(list.data);
  const columns: Column<FinancialYear>[] = [
    { key: 'nam', header: 'Năm', render: (f) => f.nam },
    { key: 'kiemToan', header: 'Kiểm toán', render: (f) => (f.daKiemToan ? <StatusBadge tone="dat">Đã kiểm toán</StatusBadge> : <StatusBadge tone="nhap">Chưa</StatusBadge>) },
    ...FINANCIAL_FIELDS.map(([k, name]): Column<FinancialYear> => ({ key: k, header: name, numeric: true, render: (f) => (f[k] === null ? '—' : formatMoney(f[k])) })),
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (f) => (
        <span className="ui-giu-dong">
          <Button small variant="chu" onClick={() => setFilesOf(f.id)}>
            Tệp ({f.tep.length})
          </Button>
          {canEdit && (
            <Button small variant="chu" onClick={() => setEditing(f)}>
              Sửa
            </Button>
          )}
        </span>
      ),
    },
  ];
  const fileRow = filesOf ? rows.find((f) => f.id === filesOf) : undefined;
  return (
    <>
      <Card
        title="Báo cáo tài chính năm"
        actions={
          canEdit ? (
            <Button icon={<FilePlus2 size={18} />} onClick={() => setEditing('moi')}>
              Nhập năm
            </Button>
          ) : undefined
        }
      >
        <p className="ui-chu-phu">Số gốc nhập tay theo báo cáo (đồng). Chỉ số phái sinh hồ sơ mời thầu yêu cầu người lập tự tính; phần mềm chỉ hiện số gốc.</p>
        <Status state={list}>{() => <DataTable columns={columns} rows={rows} rowKey={(f) => f.id} caption="Báo cáo tài chính năm" empty={{ title: 'Chưa có báo cáo tài chính năm nào.' }} />}</Status>
      </Card>
      {editing && <FinanceDialog financial={editing === 'moi' ? undefined : editing} onClose={() => setEditing(null)} onSaved={list.reload} />}
      {fileRow && (
        <Dialog open title={`Tệp báo cáo tài chính năm ${fileRow.nam}`} onClose={() => setFilesOf(null)}>
          <FileList files={fileRow.tep} owner="FinancialYear" ownerId={fileRow.id} canEdit={canEdit} onChange={list.reload} />
        </Dialog>
      )}
    </>
  );
}

function FinanceDialog({ financial, onClose, onSaved }: { financial?: FinancialYear; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<FinancialForm>(() => (financial ? financialFormOf(financial) : EMPTY_FINANCIAL_FORM));
  const set = <K extends keyof FinancialForm>(key: K, value: FinancialForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  return (
    <Dialog
      open
      title={financial ? `Sửa báo cáo tài chính năm ${financial.nam}` : 'Nhập báo cáo tài chính năm'}
      onClose={onClose}
      footer={
        <ActionButton
          action={() => {
            const { nam, body } = financialPayload(form);
            return api.put(`/nang-luc/tai-chinh/${nam}`, body);
          }}
          onDone={() => {
            onSaved();
            onClose();
          }}
        >
          Lưu
        </ActionButton>
      }
    >
      <div className="ui-luoi-o">
        <TextInput label="Năm" required inputMode="numeric" disabled={Boolean(financial)} value={form.nam} onChange={(e) => set('nam', e.target.value)} />
        <CheckInput checked={form.daKiemToan} onChange={(e) => set('daKiemToan', e.target.checked)}>
          Đã kiểm toán
        </CheckInput>
        {FINANCIAL_FIELDS.map(([k, name]) => (
          <TextInput key={k} label={`${name} (đồng)`} inputMode="numeric" value={form[k]} onChange={(e) => set(k, e.target.value)} />
        ))}
      </div>
      <TextArea label="Ghi chú" value={form.ghiChu} onChange={(e) => set('ghiChu', e.target.value)} />
    </Dialog>
  );
}

// ---------------------------------------------------------------- Lọc theo tiêu chí

function FilterTab({ config, today }: { config: CapabilityConfig; today: string }) {
  const [form, setForm] = useState<FilterForm>(EMPTY_FILTER_FORM);
  const [result, setResult] = useState<{ query: string; data: FilterResult } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof FilterForm>(key: K, value: FilterForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const toggle = (key: 'loaiCongTrinh' | 'capCongTrinh', code: string) => setForm((f) => ({ ...f, [key]: f[key].includes(code) ? f[key].filter((c) => c !== code) : [...f[key], code] }));
  const run = async () => {
    setError(null);
    setBusy(true);
    try {
      const query = filterQuery(form);
      setResult({ query, data: await api.get<FilterResult>(`/nang-luc/loc${query}`) });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const r = result?.data;
  return (
    <>
      <Card title="Tiêu chí của hồ sơ mời thầu">
        <Field label="Loại công trình">
          <div className="ui-thanh">
            {config.loaiCongTrinh.map((t) => (
              <CheckInput key={t.ma} checked={form.loaiCongTrinh.includes(t.ma)} onChange={() => toggle('loaiCongTrinh', t.ma)}>
                {t.ten}
              </CheckInput>
            ))}
          </div>
        </Field>
        <Field label="Cấp công trình">
          <div className="ui-thanh">
            {GRADES.map((g) => (
              <CheckInput key={g} checked={form.capCongTrinh.includes(g)} onChange={() => toggle('capCongTrinh', g)}>
                {GRADE_TEXT[g]}
              </CheckInput>
            ))}
          </div>
        </Field>
        <div className="ui-luoi-o">
          <TextInput label="Hoàn thành trong số năm gần nhất" inputMode="numeric" value={form.soNam} onChange={(e) => set('soNam', e.target.value)} />
          <TextInput label="Giá trị tối thiểu (đồng)" inputMode="numeric" value={form.giaTriToiThieu} onChange={(e) => set('giaTriToiThieu', e.target.value)} />
          <SelectInput label="Tính theo" value={form.theoGiaTri} onChange={(e) => set('theoGiaTri', e.target.value as FilterForm['theoGiaTri'])}>
            <option value="PHAN_368">Giá trị phần 368</option>
            <option value="HOP_DONG">Giá trị hợp đồng</option>
          </SelectInput>
          <DateInput label="Ngày đóng thầu" hint={`Để trống thì tính hạn tại hôm nay (${formatDate(today)}).`} value={form.ngayDongThau} onChange={(e) => set('ngayDongThau', e.target.value)} />
        </div>
        <div className="ui-thanh">
          <Button icon={<Filter size={18} />} disabled={busy} onClick={run}>
            {busy ? 'Đang lọc…' : 'Lọc'}
          </Button>
          {result && (
            <>
              <ActionButton variant="phu" action={() => downloadFile(`/nang-luc/loc/xuat-excel${result.query}`, 'ho-so-nang-luc.xlsx')}>
                <Download size={16} /> Xuất danh sách
              </ActionButton>
              <ActionButton variant="phu" action={() => downloadFile(`/nang-luc/loc/goi${result.query}`, 'tep-minh-chung-nang-luc.zip')}>
                <Download size={16} /> Tải tệp minh chứng
              </ActionButton>
            </>
          )}
        </div>
        {error && <Notice tone="loi">{error}</Notice>}
      </Card>
      {r && (
        <>
          <p className="ui-chu-phu">{r.moTaTieuChi}</p>
          <KpiRow>
            <Kpi label="Công trình đạt" value={r.congTrinh.length} />
            <Kpi label="Khớp nhưng chưa dùng được" value={r.congTrinhKhongDat.length} tone={r.congTrinhKhongDat.length ? 'cho' : undefined} />
            <Kpi label="Chứng chỉ cần thay" value={r.chungChi.canThay.length} tone={r.chungChi.canThay.length ? 'loi' : undefined} />
            <Kpi label="Nhân sự, máy cần thay" value={r.nhanSu.canThay.length + r.thietBi.canThay.length} tone={r.nhanSu.canThay.length + r.thietBi.canThay.length ? 'cho' : undefined} />
          </KpiRow>
          <Card title="Công trình đã làm đáp ứng tiêu chí">
            <DataTable
              columns={[
                { key: 'ma', header: 'Mã', render: (c: ReferenceProject) => <a href={href(capabilityPath('cong-trinh', c.id))}>{c.ma}</a> },
                { key: 'ten', header: 'Công trình', wide: true, render: (c: ReferenceProject) => c.ten },
                { key: 'phan368', header: 'Phần 368', numeric: true, render: (c: ReferenceProject) => formatMoney(c.giaTriPhan368) },
                { key: 'hopDong', header: 'Giá trị hợp đồng', numeric: true, render: (c: ReferenceProject) => formatMoney(c.giaTriHopDong) },
                { key: 'nam', header: 'Năm hoàn thành', render: (c: ReferenceProject) => c.namHoanThanh ?? '—' },
                { key: 'tep', header: 'Tệp', numeric: true, render: (c: ReferenceProject) => c.tep.length },
              ]}
              rows={r.congTrinh}
              rowKey={(c) => c.id}
              caption="Công trình đạt tiêu chí"
              empty={{ title: 'Không có công trình nào đáp ứng tiêu chí.' }}
            />
            {r.congTrinhKhongDat.length > 0 && (
              <>
                <h3>Khớp tiêu chí nhưng chưa dùng được</h3>
                <ul className="ui-ds-gon">
                  {r.congTrinhKhongDat.map((k) => (
                    <li key={k.id}>
                      <a href={href(capabilityPath('cong-trinh', k.id))}>
                        {k.ma} — {k.ten}
                      </a>
                      : {k.lyDo.join('; ')}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
          <Card title={`Chứng chỉ doanh nghiệp tại ngày ${formatDate(r.tieuChi.ngayDongThau)}`}>
            <p>Còn hạn: {r.chungChi.conHan.length ? r.chungChi.conHan.map((c) => `${nameOf(config.loaiChungChi, c.loai)} số ${c.so}`).join('; ') : 'không có'}.</p>
            {r.chungChi.canThay.length > 0 && (
              <Notice tone="loi" title="Hết hạn, cần thay">
                {r.chungChi.canThay.map((c) => (
                  <div key={c.id}>
                    <a href={href(capabilityPath('chung-chi', c.id))}>
                      {nameOf(config.loaiChungChi, c.loai)} số {c.so}
                    </a>{' '}
                    — hết hạn {formatDate(c.ngayHetHan)}
                  </div>
                ))}
              </Notice>
            )}
          </Card>
          <Card title="Nhân sự chủ chốt">
            <DataTable columns={personColumns(r.tieuChi.ngayDongThau)} rows={r.nhanSu.conHan} rowKey={(p) => p.ten} caption="Nhân sự còn hạn" empty={{ title: 'Không có nhân sự còn hạn.' }} />
            {r.nhanSu.canThay.length > 0 && <Notice tone="cho" title="Chứng chỉ hết hạn, cần thay">{r.nhanSu.canThay.map((p) => `${p.ten} (hết hạn ${formatDate(p.hetHan)})`).join('; ')}</Notice>}
          </Card>
          <Card title="Máy thi công">
            <DataTable columns={machineColumns(r.tieuChi.ngayDongThau)} rows={r.thietBi.conHan} rowKey={(m) => m.id} caption="Máy còn hạn kiểm định" empty={{ title: 'Không có máy còn hạn kiểm định.' }} />
            {r.thietBi.canThay.length > 0 && <Notice tone="cho" title="Hết hạn hoặc chưa kiểm định, cần thay">{r.thietBi.canThay.map((m) => `${m.ma} ${m.ten}`).join('; ')}</Notice>}
          </Card>
          {r.taiChinh !== null && (
            <Card title="Tài chính năm">
              {r.taiChinh.length === 0 ? (
                <EmptyState title="Chưa có báo cáo tài chính năm nào." />
              ) : (
                <ul className="ui-ds-gon">
                  {r.taiChinh.map((f) => (
                    <li key={f.id}>
                      Năm {f.nam}{f.daKiemToan ? ' (đã kiểm toán)' : ''}: doanh thu {f.doanhThu === null ? '—' : formatMoney(f.doanhThu)} đồng, lợi nhuận sau thuế {f.loiNhuanSauThue === null ? '—' : formatMoney(f.loiNhuanSauThue)} đồng
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}
