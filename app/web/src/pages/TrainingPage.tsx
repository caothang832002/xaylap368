// M19-11 (docs/52 mục 6.6): Năng lực và đào tạo — khung năng lực (danh mục, cấp, mô tả), yêu cầu theo chức danh, bảng khoảng thiếu theo
// đơn vị/chức danh, khóa đào tạo, kế hoạch năm (bảng kế hoạch – thực hiện theo quý), danh sách buổi đào tạo. Một buổi (điểm danh trên
// điện thoại bằng danh sách bấm một chạm như thẻ chấm công, ghi kết quả) ở TrainingSessionPage.tsx.
// Máy chủ quyết định mọi quyền (competency.controller.ts, training.controller.ts); màn hình chỉ ẩn bớt nút.
import { useMemo, useState } from 'react';
import { api } from '../api';
import { errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, DataTable, Dialog, EmptyState, FormActions, Kpi, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, Tabs, TextArea, TextInput, type Column } from '../components/ui';
import { formatDate, formatMoney } from '../format';
import { hrRights, todayVn, type JobTitle, type NhanSuConfig } from '../hr/model';
import {
  CAPABILITY_GRADES, COMPETENCY_GROUP_LABELS, competencyBody, competencyDraft, courseBody, courseDraft, doneText, emptyRequirement, gapNeedText, PLAN_STATUS_LABELS, planBody, planDraft, REQUIREMENT_KIND_LABELS,
  requirementBody, requirementText, resizeLevels, sessionBody, sessionDraft, sumMoneyText, TRAINING_TABS, trainingRights, visibleTrainingTabs, vnClock, WORK_GRADE_LABELS, WORK_GRADES,
  type Competency, type CompetencyDraft, type CompetencyGroup, type Course, type CourseDraft, type GapTable, type PlanDraft, type PlanLine, type PlanReport, type PlanStatus, type Requirement,
  type RequirementKind, type RequirementsView, type SessionDraft, type SessionSummary, type TrainingTab,
} from '../hr/training';
import { href } from '../router';
import { hrTabs } from './EmployeesPage';

interface OrgUnit { id: string; code: string; name: string }
interface ProjectRow { id: string; code: string; name: string }

export function TrainingPage({ tab }: { tab: TrainingTab }) {
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const rights = trainingRights(me.data);
  const tabs = visibleTrainingTabs(rights);
  return (
    <section>
      <PageHeader title="Năng lực và đào tạo" />
      {hrTabs('nang-luc', hrRights(me.data))}
      <Tabs label="Năng lực và đào tạo" active={tab} items={TRAINING_TABS.filter((t) => tabs.includes(t.id)).map((t) => ({ id: t.id, label: t.label, href: href(`nhan-su/nang-luc/${t.id}`) }))} />
      {me.data && !tabs.includes(tab) && <Notice tone="cho">Bạn không có quyền xem thẻ này (cần quyền xem hồ sơ nhân viên hoặc quyền đào tạo toàn công ty).</Notice>}
      {me.data && tabs.includes(tab) && (
        <>
          {tab === 'khung' && <CompetencyFramework canEdit={rights.cauHinh} />}
          {tab === 'yeu-cau' && <JobRequirements canEdit={rights.cauHinh} />}
          {tab === 'khoang-thieu' && <GapTab />}
          {tab === 'khoa' && <CoursesTab canEdit={rights.daoTao} />}
          {tab === 'ke-hoach' && <PlanTab canEdit={rights.daoTao} />}
          {tab === 'buoi' && <SessionsTab me={me.data} canCreate={rights.lapBuoi} companyTrainer={rights.daoTao} />}
        </>
      )}
    </section>
  );
}

function useRun(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      await action();
      if (done) setInfo(done);
      reload();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, info, run, setError };
}

// ---------------------------------------------------------------- Khung năng lực

function CompetencyFramework({ canEdit }: { canEdit: boolean }) {
  const list = useLoad(() => api.get<Competency[]>('/nang-luc'), []);
  const { busy, error, info, run } = useRun(list.reload);
  const [edit, setEdit] = useState<{ id: string | null; draft: CompetencyDraft } | null>(null);
  const [group, setGroup] = useState<string>('');
  const columns: Column<Competency>[] = [
    { key: 'ma', header: 'Mã', render: (c) => c.ma },
    { key: 'ten', header: 'Năng lực', wide: true, render: (c) => <>{c.ten}{!c.dangDung && <> <StatusBadge>Ngừng dùng</StatusBadge></>}</> },
    { key: 'nhom', header: 'Nhóm', render: (c) => COMPETENCY_GROUP_LABELS[c.nhom] },
    { key: 'cap', header: 'Số cấp', numeric: true, render: (c) => c.soCap },
    { key: 'mo-ta', header: 'Mô tả cấp', wide: true, render: (c) => (c.moTaCap.some(Boolean) ? c.moTaCap.map((m, i) => <div key={i}>Cấp {i + 1}: {m || '—'}</div>) : '—') },
    ...(canEdit ? [{ key: 'sua', header: '', render: (c: Competency) => <Button variant="phu" small onClick={() => setEdit({ id: c.id, draft: competencyDraft(c) })}>Sửa</Button> }] : []),
  ];
  return (
    <>
      <Notice passive>Khung năng lực và mô tả từng cấp do 368 viết; bộ có sẵn chỉ là ví dụ để chạy thử.</Notice>
      {error && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Nhóm" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">Tất cả nhóm</option>
          {Object.entries(COMPETENCY_GROUP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectInput>
        {canEdit && <Button onClick={() => setEdit({ id: null, draft: competencyDraft(null) })}>Thêm năng lực</Button>}
      </div>
      <Status state={list}>
        {(rows) => <DataTable caption="Khung năng lực" columns={columns} rows={rows.filter((c) => !group || c.nhom === group)} rowKey={(c) => c.id} empty={{ title: 'Chưa có năng lực nào trong khung.' }} />}
      </Status>
      {edit && (
        <Dialog
          open
          title={edit.id ? `Sửa năng lực ${edit.draft.ma}` : 'Thêm năng lực'}
          onClose={() => setEdit(null)}
          footer={
            <FormActions>
              <Button variant="phu" onClick={() => setEdit(null)}>Hủy</Button>
              <Button disabled={busy || !edit.draft.ten.trim() || (!edit.id && !edit.draft.ma.trim())} onClick={async () => {
                const body = competencyBody(edit.draft, !edit.id);
                if (await run(() => (edit.id ? api.put(`/nang-luc/${edit.id}`, body) : api.post('/nang-luc', body)), 'Đã lưu năng lực.')) setEdit(null);
              }}>Lưu</Button>
            </FormActions>
          }
        >
          <div className="ui-luoi-o">
            {!edit.id && <TextInput label="Mã" hint="Chữ in hoa không dấu, số, gạch dưới." value={edit.draft.ma} onChange={(e) => setEdit({ ...edit, draft: { ...edit.draft, ma: e.target.value } })} />}
            <TextInput label="Tên năng lực" value={edit.draft.ten} onChange={(e) => setEdit({ ...edit, draft: { ...edit.draft, ten: e.target.value } })} />
            <SelectInput label="Nhóm" value={edit.draft.nhom} onChange={(e) => setEdit({ ...edit, draft: { ...edit.draft, nhom: e.target.value as CompetencyGroup } })}>
              {Object.entries(COMPETENCY_GROUP_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
            <TextInput label="Số cấp" type="number" min={1} max={10} value={edit.draft.soCap} onChange={(e) => setEdit({ ...edit, draft: resizeLevels(edit.draft, Number(e.target.value)) })} />
          </div>
          {edit.draft.moTaCap.map((m, i) => (
            <TextArea key={i} label={`Mô tả cấp ${i + 1}`} value={m} onChange={(e) => setEdit({ ...edit, draft: { ...edit.draft, moTaCap: edit.draft.moTaCap.map((x, j) => (j === i ? e.target.value : x)) } })} />
          ))}
          {edit.id && (
            <SelectInput label="Trạng thái" value={edit.draft.dangDung ? '1' : '0'} onChange={(e) => setEdit({ ...edit, draft: { ...edit.draft, dangDung: e.target.value === '1' } })}>
              <option value="1">Đang dùng</option>
              <option value="0">Ngừng dùng</option>
            </SelectInput>
          )}
        </Dialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Yêu cầu theo chức danh

function JobRequirements({ canEdit }: { canEdit: boolean }) {
  const titles = useLoad(() => api.get<JobTitle[]>('/chuc-danh'), []);
  const competencies = useLoad(() => api.get<Competency[]>('/nang-luc'), []);
  const config = useLoad(() => api.get<NhanSuConfig>('/cau-hinh/nhan-su'), []);
  const [titleId, setTitleId] = useState('');
  const req = useLoad(() => (titleId ? api.get<RequirementsView>(`/chuc-danh/${titleId}/yeu-cau`) : Promise.resolve(null)), [titleId]);
  const { busy, error, info, run } = useRun(req.reload);
  const [draft, setDraft] = useState<Requirement[] | null>(null);
  const certTypes = config.data?.loaiChungChi ?? [];
  const comps = competencies.data ?? [];
  const setRow = (i: number, patch: Partial<Requirement>) => setDraft((d) => (d ? d.map((r, j) => (j === i ? { ...r, ...patch } : r)) : d));

  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Chức danh" value={titleId} onChange={(e) => { setTitleId(e.target.value); setDraft(null); }}>
          <option value="">Chọn chức danh</option>
          {(titles.data ?? []).filter((t) => t.dangDung).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </SelectInput>
      </div>
      {!titleId && <Notice passive>Chọn chức danh để xem yêu cầu năng lực, chứng chỉ, kinh nghiệm, công trình tương tự.</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}
      {titleId && (
        <Status state={req}>
          {(data) => data && (
            <Card
              title={`Yêu cầu: ${data.chucDanh.ten}`}
              actions={canEdit && !draft ? <Button variant="phu" small onClick={() => setDraft(data.yeuCau.map((r) => ({ ...r })))}>Sửa yêu cầu</Button> : undefined}
            >
              <Notice passive>{data.ghiChu}</Notice>
              {!draft && (data.yeuCau.length ? (
                <ul className="ui-ds-the">
                  {data.yeuCau.map((r) => (
                    <li key={r.id} className="ui-the">
                      <StatusBadge tone="tin">{REQUIREMENT_KIND_LABELS[r.loai]}</StatusBadge> {requirementText(r, comps, certTypes)}
                      {r.ghiChu && <div><small>{r.ghiChu}</small></div>}
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="Chức danh này chưa có yêu cầu nội bộ." />)}
              {draft && (
                <>
                  {draft.map((r, i) => (
                    <fieldset key={i} className="ui-nhom-o" aria-label={`Yêu cầu ${i + 1}`}>
                      <legend>Yêu cầu {i + 1}</legend>
                      <div className="ui-luoi-o">
                        <SelectInput label="Loại" value={r.loai} onChange={(e) => setDraft(draft.map((x, j) => (j === i ? { ...emptyRequirement(e.target.value as RequirementKind), ghiChu: x.ghiChu } : x)))}>
                          {Object.entries(REQUIREMENT_KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </SelectInput>
                        {r.loai === 'NANG_LUC' && (
                          <>
                            <SelectInput label="Năng lực" value={r.nangLucId ?? ''} onChange={(e) => setRow(i, { nangLucId: e.target.value || null })}>
                              <option value="">Chọn năng lực</option>
                              {comps.filter((c) => c.dangDung || c.id === r.nangLucId).map((c) => <option key={c.id} value={c.id}>{c.ten}</option>)}
                            </SelectInput>
                            <TextInput label="Cấp tối thiểu" type="number" min={1} max={comps.find((c) => c.id === r.nangLucId)?.soCap ?? 10} value={r.capToiThieu ?? ''} onChange={(e) => setRow(i, { capToiThieu: e.target.value ? Number(e.target.value) : null })} />
                          </>
                        )}
                        {r.loai === 'CHUNG_CHI' && (
                          <>
                            <SelectInput label="Loại chứng chỉ" value={r.loaiChungChi ?? ''} onChange={(e) => setRow(i, { loaiChungChi: e.target.value || null, hangToiThieu: null })}>
                              <option value="">Chọn loại</option>
                              {certTypes.map((t) => <option key={t.ma} value={t.ma}>{t.ten}</option>)}
                            </SelectInput>
                            {certTypes.find((t) => t.ma === r.loaiChungChi)?.hanhNghe && (
                              <SelectInput label="Hạng tối thiểu" value={r.hangToiThieu ?? ''} onChange={(e) => setRow(i, { hangToiThieu: e.target.value || null })}>
                                <option value="">Không yêu cầu hạng</option>
                                {CAPABILITY_GRADES.map((g) => <option key={g} value={g}>Hạng {g}</option>)}
                              </SelectInput>
                            )}
                          </>
                        )}
                        {r.loai === 'KINH_NGHIEM' && <TextInput label="Số tháng tối thiểu" type="number" min={0} value={r.soThangToiThieu ?? ''} onChange={(e) => setRow(i, { soThangToiThieu: e.target.value ? Number(e.target.value) : null })} />}
                        {r.loai === 'CONG_TRINH' && (
                          <>
                            <TextInput label="Loại công trình" hint="Để trống = mọi loại." value={r.loaiCongTrinh ?? ''} onChange={(e) => setRow(i, { loaiCongTrinh: e.target.value })} />
                            <SelectInput label="Cấp công trình" value={r.capCongTrinh ?? ''} onChange={(e) => setRow(i, { capCongTrinh: e.target.value || null })}>
                              <option value="">Mọi cấp</option>
                              {WORK_GRADES.map((g) => <option key={g} value={g}>{WORK_GRADE_LABELS[g]}</option>)}
                            </SelectInput>
                            <TextInput label="Số công trình tối thiểu" type="number" min={1} value={r.soCongTrinhToiThieu ?? 1} onChange={(e) => setRow(i, { soCongTrinhToiThieu: Number(e.target.value) || 1 })} />
                          </>
                        )}
                        <TextInput label="Ghi chú" value={r.ghiChu ?? ''} onChange={(e) => setRow(i, { ghiChu: e.target.value })} />
                        <Button variant="chu" small onClick={() => setDraft(draft.filter((_, j) => j !== i))}>Bỏ dòng</Button>
                      </div>
                    </fieldset>
                  ))}
                  <FormActions>
                    <Button variant="phu" onClick={() => setDraft([...draft, emptyRequirement()])}>Thêm yêu cầu</Button>
                    <Button variant="phu" onClick={() => setDraft(null)}>Hủy</Button>
                    <Button disabled={busy} onClick={async () => { if (await run(() => api.put(`/chuc-danh/${titleId}/yeu-cau`, requirementBody(draft)), 'Đã lưu yêu cầu của chức danh.')) setDraft(null); }}>Lưu yêu cầu</Button>
                  </FormActions>
                </>
              )}
            </Card>
          )}
        </Status>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Khoảng thiếu

function GapTab() {
  const units = useLoad(() => api.get<OrgUnit[]>('/don-vi').catch(() => [] as OrgUnit[]), []);
  const titles = useLoad(() => api.get<JobTitle[]>('/chuc-danh'), []);
  const [unit, setUnit] = useState('');
  const [title, setTitle] = useState('');
  const query = new URLSearchParams({ ...(unit ? { donViId: unit } : {}), ...(title ? { chucDanhId: title } : {}) }).toString();
  const competencies = useLoad(() => api.get<Competency[]>('/nang-luc'), []);
  const gaps = useLoad(() => api.get<GapTable>(`/nang-luc/khoang-thieu${query ? `?${query}` : ''}`), [query]);
  const unitName = (id: string | null) => units.data?.find((u) => u.id === id)?.name ?? '—';
  const titleName = (id: string | null) => titles.data?.find((t) => t.id === id)?.ten ?? '—';
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <SelectInput label="Đơn vị" value={unit} onChange={(e) => setUnit(e.target.value)}>
          <option value="">Tất cả đơn vị</option>
          {(units.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </SelectInput>
        <SelectInput label="Chức danh" value={title} onChange={(e) => setTitle(e.target.value)}>
          <option value="">Tất cả chức danh có yêu cầu</option>
          {(titles.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
        </SelectInput>
      </div>
      <Status state={gaps}>
        {(g) => (
          <>
            <KpiRow>
              <Kpi label="Người có chức danh có yêu cầu" value={g.soNguoi} />
              <Kpi label="Đã đủ yêu cầu" value={g.soNguoiDu} tone="dat" />
              <Kpi label="Còn thiếu" value={g.soNguoi - g.soNguoiDu} tone={g.soNguoi - g.soNguoiDu ? 'cho' : 'dat'} />
            </KpiRow>
            <Card title="Thiếu theo yêu cầu (để lập kế hoạch đào tạo)">
              <DataTable
                caption="Thiếu theo yêu cầu"
                columns={[
                  { key: 'loai', header: 'Loại', render: (r) => REQUIREMENT_KIND_LABELS[r.loai] },
                  { key: 'can', header: 'Cần có', wide: true, render: (r) => gapNeedText(r, competencies.data ?? []) },
                  { key: 'so', header: 'Số người thiếu', numeric: true, render: (r) => r.soNguoiThieu },
                ]}
                rows={g.theoYeuCau}
                rowKey={(r) => r.yeuCauId}
                empty={{ title: 'Không ai thiếu yêu cầu nào.' }}
              />
            </Card>
            <Card title="Người còn thiếu">
              {g.nguoi.length ? (
                <ul className="ui-ds-the">
                  {g.nguoi.map((p) => (
                    <li key={p.nhanVienId} className="ui-the">
                      <a href={href(`nhan-su/${p.nhanVienId}/nang-luc`)}><strong>{p.ma} — {p.hoTen}</strong></a>
                      <div><small>{unitName(p.donViId)} · {titleName(p.chucDanhId)}</small></div>
                      <ul>{p.thieu.map((t) => <li key={t.yeuCauId}>{t.moTa}</li>)}</ul>
                    </li>
                  ))}
                </ul>
              ) : <EmptyState title="Mọi người đều đủ yêu cầu của chức danh." />}
            </Card>
          </>
        )}
      </Status>
    </>
  );
}

// ---------------------------------------------------------------- Khóa đào tạo

function CoursesTab({ canEdit }: { canEdit: boolean }) {
  const list = useLoad(() => api.get<Course[]>('/dao-tao/khoa'), []);
  const competencies = useLoad(() => api.get<Competency[]>('/nang-luc'), []);
  const config = useLoad(() => api.get<NhanSuConfig>('/cau-hinh/nhan-su'), []);
  const { busy, error, info, run, setError } = useRun(list.reload);
  const [edit, setEdit] = useState<{ id: string | null; draft: CourseDraft } | null>(null);
  const kinds = config.data?.loaiKhoaDaoTao ?? [];
  const certTypes = config.data?.loaiChungChi ?? [];
  const comps = competencies.data ?? [];
  const kindName = (k: string) => kinds.find((x) => x.ma === k)?.ten ?? k;
  const certName = (k: string | null) => (k ? (certTypes.find((x) => x.ma === k)?.ten ?? k) : null);
  const set = (patch: Partial<CourseDraft>) => setEdit((e) => (e ? { ...e, draft: { ...e.draft, ...patch } } : e));
  const columns: Column<Course>[] = [
    { key: 'ma', header: 'Mã', render: (c) => c.ma },
    { key: 'ten', header: 'Khóa', wide: true, render: (c) => <>{c.ten}{!c.dangDung && <> <StatusBadge>Ngừng dùng</StatusBadge></>}</> },
    { key: 'loai', header: 'Loại', render: (c) => kindName(c.loai) },
    { key: 'nang-luc', header: 'Năng lực bồi dưỡng', wide: true, render: (c) => (c.nangLuc.length ? c.nangLuc.map((x) => `${x.ten} (cấp ${x.cap})`).join('; ') : '—') },
    { key: 'chung-chi', header: 'Chứng chỉ', render: (c) => (c.loaiChungChi ? `${certName(c.loaiChungChi)}${c.soThangHieuLuc ? `, ${c.soThangHieuLuc} tháng` : ', không hạn'}` : 'Không cấp') },
    { key: 'gio', header: 'Thời lượng', numeric: true, render: (c) => (c.thoiLuongGio !== null ? `${c.thoiLuongGio} giờ` : '—') },
    ...(canEdit ? [{ key: 'sua', header: '', render: (c: Course) => <Button variant="phu" small onClick={() => setEdit({ id: c.id, draft: courseDraft(c) })}>Sửa</Button> }] : []),
  ];
  const save = async () => {
    if (!edit) return;
    let body;
    try {
      body = courseBody(edit.draft, !edit.id);
    } catch (e) {
      setError(errorText(e));
      return;
    }
    if (await run(() => (edit.id ? api.put(`/dao-tao/khoa/${edit.id}`, body) : api.post('/dao-tao/khoa', body)), 'Đã lưu khóa đào tạo.')) setEdit(null);
  };
  return (
    <>
      {error && !edit && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}
      {canEdit && <div className="ui-thanh"><Button onClick={() => setEdit({ id: null, draft: courseDraft(null) })}>Thêm khóa đào tạo</Button></div>}
      <Status state={list}>
        {(rows) => <DataTable caption="Khóa đào tạo" columns={columns} rows={rows} rowKey={(c) => c.id} empty={{ title: 'Chưa có khóa đào tạo nào.' }} />}
      </Status>
      {edit && (
        <Dialog
          open
          title={edit.id ? `Sửa khóa ${edit.draft.ma}` : 'Thêm khóa đào tạo'}
          onClose={() => setEdit(null)}
          footer={
            <FormActions>
              <Button variant="phu" onClick={() => setEdit(null)}>Hủy</Button>
              <Button disabled={busy || !edit.draft.ten.trim() || (!edit.id && !edit.draft.ma.trim())} onClick={() => void save()}>Lưu</Button>
            </FormActions>
          }
        >
          {error && <Notice tone="loi">{error}</Notice>}
          <div className="ui-luoi-o">
            {!edit.id && <TextInput label="Mã khóa" value={edit.draft.ma} onChange={(e) => set({ ma: e.target.value })} />}
            <TextInput label="Tên khóa" value={edit.draft.ten} onChange={(e) => set({ ten: e.target.value })} />
            <SelectInput label="Loại" value={edit.draft.loai} onChange={(e) => set({ loai: e.target.value })}>
              {kinds.map((k) => <option key={k.ma} value={k.ma}>{k.ten}</option>)}
            </SelectInput>
            <TextInput label="Thời lượng (giờ)" inputMode="numeric" value={edit.draft.thoiLuongGio} onChange={(e) => set({ thoiLuongGio: e.target.value })} />
            <SelectInput label="Cấp chứng chỉ" value={edit.draft.loaiChungChi} onChange={(e) => set({ loaiChungChi: e.target.value })}>
              <option value="">Không cấp chứng chỉ</option>
              {certTypes.map((t) => <option key={t.ma} value={t.ma}>{t.ten}</option>)}
            </SelectInput>
            {edit.draft.loaiChungChi && <TextInput label="Số tháng hiệu lực" hint="Để trống = không hạn. 368 nhập." inputMode="numeric" value={edit.draft.soThangHieuLuc} onChange={(e) => set({ soThangHieuLuc: e.target.value })} />}
            {certTypes.find((t) => t.ma === edit.draft.loaiChungChi)?.vanHanhMay && <TextInput label="Loại máy" value={edit.draft.loaiMay} onChange={(e) => set({ loaiMay: e.target.value })} />}
          </div>
          <fieldset className="ui-nhom-o">
            <legend>Năng lực bồi dưỡng (cấp đạt khi hoàn thành)</legend>
            {edit.draft.nangLuc.map((x, i) => (
              <div key={i} className="ui-luoi-o">
                <SelectInput label={`Năng lực ${i + 1}`} value={x.nangLucId} onChange={(e) => set({ nangLuc: edit.draft.nangLuc.map((y, j) => (j === i ? { ...y, nangLucId: e.target.value } : y)) })}>
                  <option value="">Chọn năng lực</option>
                  {comps.filter((c) => c.dangDung || c.id === x.nangLucId).map((c) => <option key={c.id} value={c.id}>{c.ten}</option>)}
                </SelectInput>
                <TextInput label="Cấp đạt" type="number" min={1} max={comps.find((c) => c.id === x.nangLucId)?.soCap ?? 10} value={x.cap} onChange={(e) => set({ nangLuc: edit.draft.nangLuc.map((y, j) => (j === i ? { ...y, cap: Number(e.target.value) || 1 } : y)) })} />
                <Button variant="chu" small onClick={() => set({ nangLuc: edit.draft.nangLuc.filter((_, j) => j !== i) })}>Bỏ</Button>
              </div>
            ))}
            <Button variant="phu" small onClick={() => set({ nangLuc: [...edit.draft.nangLuc, { nangLucId: '', cap: 1 }] })}>Thêm năng lực</Button>
          </fieldset>
          {edit.id && (
            <SelectInput label="Trạng thái" value={edit.draft.dangDung ? '1' : '0'} onChange={(e) => set({ dangDung: e.target.value === '1' })}>
              <option value="1">Đang dùng</option>
              <option value="0">Ngừng dùng</option>
            </SelectInput>
          )}
        </Dialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Kế hoạch năm

function PlanTab({ canEdit }: { canEdit: boolean }) {
  const [year, setYear] = useState(Number(todayVn().slice(0, 4)));
  const report = useLoad(() => api.get<PlanReport>(`/dao-tao/ke-hoach/thuc-hien?nam=${year}`), [year]);
  const courses = useLoad(() => api.get<Course[]>('/dao-tao/khoa'), []);
  const titles = useLoad(() => api.get<JobTitle[]>('/chuc-danh'), []);
  const units = useLoad(() => api.get<OrgUnit[]>('/don-vi').catch(() => [] as OrgUnit[]), []);
  const { busy, error, info, run, setError } = useRun(report.reload);
  const [edit, setEdit] = useState<{ id: string | null; draft: PlanDraft } | null>(null);
  const set = (patch: Partial<PlanDraft>) => setEdit((e) => (e ? { ...e, draft: { ...e.draft, ...patch } } : e));
  const target = (l: PlanLine) => {
    const parts = [
      l.chucDanhId ? `Chức danh ${titles.data?.find((t) => t.id === l.chucDanhId)?.ten ?? ''}` : null,
      l.donViId ? `Đơn vị ${units.data?.find((u) => u.id === l.donViId)?.name ?? ''}` : null,
      l.nhanVienIds.length ? `${l.nhanVienIds.length} người chỉ định` : null,
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : '—';
  };
  const save = async () => {
    if (!edit) return;
    let body;
    try {
      body = planBody(edit.draft, year);
    } catch (e) {
      setError(errorText(e));
      return;
    }
    if (await run(() => (edit.id ? api.put(`/dao-tao/ke-hoach/${edit.id}`, body) : api.post('/dao-tao/ke-hoach', body)), 'Đã lưu dòng kế hoạch.')) setEdit(null);
  };
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <TextInput label="Năm" type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value) || year)} />
        {canEdit && <Button onClick={() => setEdit({ id: null, draft: planDraft(null) })}>Thêm dòng kế hoạch</Button>}
      </div>
      {error && !edit && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}
      <Status state={report}>
        {(r) => (
          <>
            <Card title={`Kế hoạch – thực hiện năm ${r.nam} theo quý`}>
              <DataTable
                caption="Kế hoạch – thực hiện theo quý"
                columns={[
                  { key: 'quy', header: 'Quý', render: (q) => `Quý ${q.quy}` },
                  { key: 'nguoi', header: 'Người đã học / dự kiến', render: (q) => doneText(q.soNguoiDaHoc, q.soNguoiDuKien) },
                  { key: 'kp-dk', header: 'Kinh phí dự kiến', numeric: true, render: (q) => formatMoney(q.kinhPhiDuKien) },
                  { key: 'kp-tt', header: 'Kinh phí thực tế', numeric: true, render: (q) => formatMoney(q.kinhPhiThucTe) },
                ]}
                rows={r.theoQuy}
                rowKey={(q) => String(q.quy)}
              />
              <p>
                Cả năm: {doneText(r.theoQuy.reduce((n, q) => n + q.soNguoiDaHoc, 0), r.theoQuy.reduce((n, q) => n + q.soNguoiDuKien, 0))} · kinh phí {formatMoney(sumMoneyText(r.theoQuy.map((q) => q.kinhPhiThucTe)))} / {formatMoney(sumMoneyText(r.theoQuy.map((q) => q.kinhPhiDuKien)))} đồng.
                {r.ngoaiKeHoach.soBuoi > 0 && <> Ngoài kế hoạch: {r.ngoaiKeHoach.soBuoi} buổi, {r.ngoaiKeHoach.soNguoiDaHoc} người, {formatMoney(r.ngoaiKeHoach.kinhPhiThucTe)} đồng.</>}
              </p>
            </Card>
            <Card title="Các dòng kế hoạch">
              <DataTable
                caption="Dòng kế hoạch đào tạo"
                columns={[
                  { key: 'khoa', header: 'Khóa', wide: true, render: (l) => `${l.khoa.ma} — ${l.khoa.ten}` },
                  { key: 'doi-tuong', header: 'Đối tượng', wide: true, render: (l) => target(l) },
                  { key: 'quy', header: 'Quý', render: (l) => l.quyDuKien },
                  { key: 'nguoi', header: 'Đã học / dự kiến', render: (l) => doneText(l.soNguoiDaHoc, l.soNguoiDuKien) },
                  { key: 'buoi', header: 'Số buổi', numeric: true, render: (l) => l.soBuoi },
                  { key: 'kp', header: 'Kinh phí thực tế / dự kiến', numeric: true, render: (l) => `${formatMoney(l.kinhPhiThucTe)} / ${formatMoney(l.kinhPhiDuKien)}` },
                  { key: 'tt', header: 'Trạng thái', render: (l) => <StatusBadge tone={l.trangThai === 'DA_DUYET' ? 'dat' : l.trangThai === 'HUY' ? 'nhap' : 'cho'}>{PLAN_STATUS_LABELS[l.trangThai]}</StatusBadge> },
                  ...(canEdit
                    ? [{
                        key: 'sua', header: '', render: (l: PlanLine & { soBuoi: number }) => (
                          <span className="ui-hanh-dong">
                            <Button variant="phu" small onClick={() => setEdit({ id: l.id, draft: planDraft(l) })}>Sửa</Button>
                            {l.soBuoi === 0 && <Button variant="chu" small disabled={busy} onClick={() => void run(() => api.delete(`/dao-tao/ke-hoach/${l.id}`), 'Đã xóa dòng kế hoạch.')}>Xóa</Button>}
                          </span>
                        ),
                      }]
                    : []),
                ]}
                rows={r.theoDong}
                rowKey={(l) => l.id}
                empty={{ title: `Năm ${r.nam} chưa có dòng kế hoạch đào tạo.` }}
              />
            </Card>
          </>
        )}
      </Status>
      {edit && (
        <Dialog
          open
          title={edit.id ? 'Sửa dòng kế hoạch' : `Thêm dòng kế hoạch năm ${year}`}
          onClose={() => setEdit(null)}
          footer={
            <FormActions>
              <Button variant="phu" onClick={() => setEdit(null)}>Hủy</Button>
              <Button disabled={busy || !edit.draft.khoaId} onClick={() => void save()}>Lưu</Button>
            </FormActions>
          }
        >
          {error && <Notice tone="loi">{error}</Notice>}
          <div className="ui-luoi-o">
            <SelectInput label="Khóa" value={edit.draft.khoaId} onChange={(e) => set({ khoaId: e.target.value })}>
              <option value="">Chọn khóa</option>
              {(courses.data ?? []).filter((c) => c.dangDung || c.id === edit.draft.khoaId).map((c) => <option key={c.id} value={c.id}>{c.ma} — {c.ten}</option>)}
            </SelectInput>
            <SelectInput label="Chức danh (đối tượng)" value={edit.draft.chucDanhId} onChange={(e) => set({ chucDanhId: e.target.value })}>
              <option value="">Không theo chức danh</option>
              {(titles.data ?? []).map((t) => <option key={t.id} value={t.id}>{t.ten}</option>)}
            </SelectInput>
            <SelectInput label="Đơn vị (đối tượng)" value={edit.draft.donViId} onChange={(e) => set({ donViId: e.target.value })}>
              <option value="">Không theo đơn vị</option>
              {(units.data ?? []).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </SelectInput>
            <TextInput label="Số người dự kiến" inputMode="numeric" value={edit.draft.soNguoiDuKien} onChange={(e) => set({ soNguoiDuKien: e.target.value })} />
            <SelectInput label="Quý dự kiến" value={edit.draft.quyDuKien} onChange={(e) => set({ quyDuKien: Number(e.target.value) })}>
              {[1, 2, 3, 4].map((q) => <option key={q} value={q}>Quý {q}</option>)}
            </SelectInput>
            <TextInput label="Kinh phí dự kiến (đồng)" inputMode="numeric" value={edit.draft.kinhPhiDuKien} onChange={(e) => set({ kinhPhiDuKien: e.target.value })} />
            <SelectInput label="Trạng thái" value={edit.draft.trangThai} onChange={(e) => set({ trangThai: e.target.value as PlanStatus })}>
              {Object.entries(PLAN_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectInput>
          </div>
          <TextArea label="Ghi chú" value={edit.draft.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        </Dialog>
      )}
    </>
  );
}

// ---------------------------------------------------------------- Buổi đào tạo

function SessionsTab({ me, canCreate, companyTrainer }: { me: Me; canCreate: boolean; companyTrainer: boolean }) {
  const [year, setYear] = useState(Number(todayVn().slice(0, 4)));
  const [course, setCourse] = useState('');
  const query = new URLSearchParams({ nam: String(year), ...(course ? { khoaId: course } : {}) }).toString();
  const list = useLoad(() => api.get<SessionSummary[]>(`/dao-tao/buoi?${query}`), [query]);
  const courses = useLoad(() => api.get<Course[]>('/dao-tao/khoa'), []);
  const projects = useLoad(() => api.get<ProjectRow[]>('/du-an').catch(() => [] as ProjectRow[]), []);
  const plan = useLoad(() => (companyTrainer ? api.get<{ dong: PlanLine[] }>(`/dao-tao/ke-hoach?nam=${year}`).then((r) => r.dong).catch(() => [] as PlanLine[]) : Promise.resolve([] as PlanLine[])), [year, companyTrainer]);
  const { busy, error, info, run, setError } = useRun(list.reload);
  const [draft, setDraft] = useState<SessionDraft | null>(null);
  const projectsICanUse = useMemo(() => (projects.data ?? []).filter((p) => companyTrainer || (me.vaiTro ?? []).some((r) => r.duAnId === p.id && r.quyen.includes('DAO_TAO_SUA'))), [projects.data, companyTrainer, me]);
  const projectName = (id: string | null) => (id ? (projects.data?.find((p) => p.id === id)?.code ?? 'Dự án') : 'Văn phòng');
  const set = (patch: Partial<SessionDraft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const create = async () => {
    if (!draft) return;
    let body;
    try {
      body = sessionBody(draft);
    } catch (e) {
      setError(errorText(e));
      return;
    }
    let createdId: string | null = null;
    if (await run(async () => { createdId = (await api.post<{ id: string }>('/dao-tao/buoi', body)).id; }, 'Đã lập buổi đào tạo.')) {
      setDraft(null);
      if (createdId) window.location.hash = `#/nhan-su/dao-tao/${createdId}`;
    }
  };
  return (
    <>
      <div className="ui-thanh ui-thanh-khung">
        <TextInput label="Năm" type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(Number(e.target.value) || year)} />
        <SelectInput label="Khóa" value={course} onChange={(e) => setCourse(e.target.value)}>
          <option value="">Mọi khóa</option>
          {(courses.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.ma} — {c.ten}</option>)}
        </SelectInput>
        {canCreate && <Button onClick={() => setDraft(sessionDraft(null, todayVn()))}>Lập buổi đào tạo</Button>}
      </div>
      {error && !draft && <Notice tone="loi">{error}</Notice>}
      {info && <Notice tone="dat">{info}</Notice>}
      <Status state={list}>
        {(rows) => rows.length ? (
          <ul className="ui-ds-the" aria-label="Buổi đào tạo">
            {rows.map((s) => (
              <li key={s.id} className="ui-the">
                <a href={href(`nhan-su/dao-tao/${s.id}`)}><strong>{s.khoa.ma} — {s.khoa.ten}</strong></a>
                <div><small>{formatDate(s.ngay)} {vnClock(s.tu)}–{vnClock(s.den)} · {s.diaDiem ?? 'Chưa ghi địa điểm'} · {projectName(s.duAnId)}</small></div>
                <div><small>{s.soNguoiHoc ?? 0} người học{s.giangVien ? ` · Giảng viên: ${s.giangVien}` : ''}</small></div>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="Chưa có buổi đào tạo nào trong năm." hint={canCreate ? 'Bấm "Lập buổi đào tạo" để thêm.' : undefined} />}
      </Status>
      {draft && (
        <Dialog
          open
          title="Lập buổi đào tạo"
          onClose={() => setDraft(null)}
          footer={
            <FormActions>
              <Button variant="phu" onClick={() => setDraft(null)}>Hủy</Button>
              <Button disabled={busy || !draft.khoaId || (!companyTrainer && !draft.duAnId)} onClick={() => void create()}>Lập buổi</Button>
            </FormActions>
          }
        >
          {error && <Notice tone="loi">{error}</Notice>}
          {!companyTrainer && <Notice passive>Bạn lập buổi tại dự án mình phụ trách (chọn dự án).</Notice>}
          <div className="ui-luoi-o">
            <SelectInput label="Khóa" value={draft.khoaId} onChange={(e) => set({ khoaId: e.target.value, keHoachId: '' })}>
              <option value="">Chọn khóa</option>
              {(courses.data ?? []).filter((c) => c.dangDung).map((c) => <option key={c.id} value={c.id}>{c.ma} — {c.ten}</option>)}
            </SelectInput>
            {companyTrainer && (
              <SelectInput label="Dòng kế hoạch" value={draft.keHoachId} onChange={(e) => set({ keHoachId: e.target.value })}>
                <option value="">Ngoài kế hoạch</option>
                {(plan.data ?? []).filter((l) => l.khoa.id === draft.khoaId && l.trangThai !== 'HUY').map((l) => <option key={l.id} value={l.id}>Quý {l.quyDuKien} — {l.soNguoiDuKien} người</option>)}
              </SelectInput>
            )}
            <TextInput label="Ngày" type="date" value={draft.ngay} onChange={(e) => set({ ngay: e.target.value })} />
            <TextInput label="Từ giờ" type="time" value={draft.tuGio} onChange={(e) => set({ tuGio: e.target.value })} />
            <TextInput label="Đến giờ" type="time" value={draft.denGio} onChange={(e) => set({ denGio: e.target.value })} />
            <TextInput label="Địa điểm" value={draft.diaDiem} onChange={(e) => set({ diaDiem: e.target.value })} />
            <SelectInput label="Dự án (đào tạo tại công trường)" value={draft.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
              {companyTrainer && <option value="">Không — tại văn phòng</option>}
              {!companyTrainer && <option value="">Chọn dự án</option>}
              {projectsICanUse.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.name}</option>)}
            </SelectInput>
            <TextInput label="Giảng viên" value={draft.giangVien} onChange={(e) => set({ giangVien: e.target.value })} />
            <TextInput label="Chi phí thực tế (đồng)" inputMode="numeric" value={draft.chiPhiThucTe} onChange={(e) => set({ chiPhiThucTe: e.target.value })} />
          </div>
          <TextArea label="Ghi chú" value={draft.ghiChu} onChange={(e) => set({ ghiChu: e.target.value })} />
        </Dialog>
      )}
    </>
  );
}
