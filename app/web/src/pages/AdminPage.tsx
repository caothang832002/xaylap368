// M8-5 (docs/46 mục M8, ghi chú M8-2, M8-4, M8-6): màn hình QUẢN TRỊ — ba thẻ:
// - Người dùng: danh sách tài khoản trong công ty, thêm tài khoản, gán và gỡ vai trò, khóa (phải ghi lý do) và mở khóa, đặt lại mật khẩu.
// - Tài khoản ngoài: mời (theo một dự án, một vai trò; thầu phụ phải gắn đối tác), gia hạn, khóa và mở khóa; bật tắt các phần
//   việc mở thêm cho tài khoản ngoài của từng dự án (M8-6, mặc định tắt).
// - Nhật ký truy cập: tra theo người, thời gian, loại, nhóm dữ liệu, dự án (máy chủ lọc và phân trang); chỉ xem, không sửa xóa.
// M8-9 (PL-17, PL-18): thêm hai thẻ Dữ liệu cá nhân và AI (AdminPrivacyAi.tsx); bảng người dùng hiện "Đã xử lý xóa dữ liệu" — tài
//   khoản đó khóa vĩnh viễn nên không còn nút gán vai trò, đặt lại mật khẩu, mở khóa, gia hạn.
// M21-11b: thẻ Sản lượng (AdminOutputConfig.tsx) — cấu hình sanLuong, hao hụt cho phép (SAN_LUONG_CAU_HINH).
// M32-6: thẻ Cấu hình mẫu, Mã công trình (AdminConfigTemplates.tsx) — CAU_HINH_MAU_NAP.
// M32-15c: cấp và thu quyền lập đơn mua của đội trưởng theo từng dự án (thẻ Người dùng).
// M12-7c: thẻ Chi phí, lịch (AdminCostConfig.tsx) — khoản mục, cấu hình chi phí, lịch làm việc (CHI_PHI_CAU_HINH).
// Giao diện không tự quyết quyền: mọi thao tác do máy chủ kiểm và từ chối; thẻ chỉ ẩn bớt cho gọn.
// M32-8b: thẻ Bố cục báo cáo (ReportLayoutAdmin.tsx) — bố cục Excel/màn hình của báo cáo dựng sẵn (BAO_CAO_MAU_SUA).
// GD-2 (docs/60): dùng bộ thành phần chung, không viết kiểu dáng rời.
import { useState, type ReactNode } from 'react';
import { api } from '../api';
import {
  accessLogQuery, ADMIN_TAB_LABELS, deniedAdminTabText, detailText, GRANT_LABELS, grantableOrderProjects, isTeamLead, ORDER_GRANT, shownGrants, EMPTY_LOG_FILTERS, EXTERNAL_ROLE_CODES, formatDateTime, scopeText, visibleAdminTabs,
  type AccessLogFilters, type AccessLogPage, type AccessLogRow, type AdminTab, type ExternalRoleOption, type ExternalUserRow, type ProjectOption, type ScopeSetting, type UserRow,
} from '../admin/model';
import { ActionButton, errorText, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, Collapsible, DataTable, DateInput, Dialog, FormActions, Notice, PageHeader, Pagination, SelectInput, Skeleton, StatusBadge, Tabs, TextArea, TextInput, PagedDataTable, type Column } from '../components/ui';
import { formatDate } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';
import { CostConfigTab } from './AdminCostConfig';
import { OutputConfigTab } from './AdminOutputConfig';
import { FundingDetailTab, ShiftConfigTab } from './AdminCatalogs';
import { DossierTemplateTab } from './DossierTemplateTab';
import { AiTab, PersonalDataTab } from './AdminPrivacyAi';
import { AssistantAdminTab } from '../assistant/AssistantAdmin';
import { CameraAdminTab } from '../camera/CameraAdmin';
import { LienLacAdmin } from './LienLacAdmin';
import { SafetyConfigTab } from './SafetyConfigTab';
import { QualityConfigTab } from './QualityConfigTab';
import { DocStoreAdminTab } from './DocStoreAdmin';
import { CalendarAdminTab } from './CalendarSettings';
import { SubcontractorEvaluationAdminTab } from './SubcontractorEvaluationAdmin';
import { ToolsAdminTab } from '../tools/ToolsAdmin';
import { OrgAdminTab } from '../org/OrgAdminTab';
import { ReportLayoutTab } from './ReportLayoutAdmin';
import { ConfigTemplateTab, ProjectCodeTab } from './AdminConfigTemplates';
import { WipHandoverAdminTab } from './WipHandoverPage';
import { DrawingCdeAdminTab } from './DrawingCdeAdmin';
import { FileNameConventionAdmin } from './FileNameConventionAdmin';
import { DrawingReleaseViewAdmin } from './DrawingReleaseViewAdmin';
import { InternalFormsAdminTab } from './InternalFormsAdmin';
import { FileStoreAdminTab } from './FileStoreAdmin';
import { TwoFactorAdminTab } from '../auth/TwoFactor';
import { useOrgUnits } from '../org/RegionFilter';

const roleLabel = (code: string) => ROLE_LABELS[code] ?? code;

function useProjects(): ProjectOption[] {
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  return Array.isArray(projects.data) ? projects.data : [];
}

function ProjectOptions({ projects }: { projects: readonly ProjectOption[] }) {
  return (
    <>
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.code} – {p.name}
        </option>
      ))}
    </>
  );
}

/** Hộp thoại có một biểu mẫu nhỏ: gọi `submit`, báo lỗi của máy chủ ngay trong hộp, xong thì đóng và tải lại. */
function FormDialog({ title, submitLabel, onClose, onDone, submit, danger, children }: { title: string; submitLabel: string; onClose: () => void; onDone: () => void; submit: () => Promise<unknown>; danger?: boolean; children: ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await submit();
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
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="phu" onClick={onClose}>
            Thôi
          </Button>
          <Button variant={danger ? 'nguy-hiem' : 'chinh'} disabled={busy} onClick={run}>
            {busy ? 'Đang xử lý…' : submitLabel}
          </Button>
        </>
      }
    >
      <form onSubmit={(e) => e.preventDefault()}>{children}</form>
      {error && <Notice tone="loi">{error}</Notice>}
    </Dialog>
  );
}

function StateBadge({ user, expired }: { user: UserRow; expired?: boolean }) {
  if (user.personalDataErasedAt) return <StatusBadge tone="loi">Đã xử lý xóa dữ liệu</StatusBadge>;
  if (!user.active) return <StatusBadge tone="loi">Đã khóa</StatusBadge>;
  if (expired) return <StatusBadge tone="cho">Hết hạn mời</StatusBadge>;
  return <StatusBadge tone="dat">Đang dùng</StatusBadge>;
}

/** Hộp thoại khóa tài khoản: bắt buộc ghi lý do (máy chủ cũng kiểm). */
function LockDialog({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <FormDialog title={`Khóa tài khoản ${user.username}`} submitLabel="Khóa tài khoản" danger onClose={onClose} onDone={onDone} submit={() => api.post(`/nguoi-dung/${user.id}/khoa`, { lyDo: reason })}>
      <p className="ui-chu-phu">Người bị khóa không đăng nhập và không dùng được phần mềm nữa, kể cả phiên đang mở. Dữ liệu họ đã lập giữ nguyên.</p>
      <TextArea label="Lý do khóa" required value={reason} onChange={(e) => setReason(e.target.value)} />
    </FormDialog>
  );
}

function LockButtons({ user, isSelf, onLock, onDone }: { user: UserRow; isSelf: boolean; onLock: () => void; onDone: () => void }) {
  // M8-9 (PL-17): đã xử lý xóa dữ liệu cá nhân thì khóa vĩnh viễn, máy chủ không cho mở lại.
  if (user.personalDataErasedAt) return null;
  if (!user.active) {
    return (
      <ActionButton variant="phu" small action={() => api.post(`/nguoi-dung/${user.id}/mo-khoa`)} onDone={onDone}>
        Mở khóa
      </ActionButton>
    );
  }
  if (isSelf) return null;
  return (
    <Button variant="chu" small onClick={onLock} aria-label={`Khóa tài khoản ${user.username}`}>
      Khóa
    </Button>
  );
}

// ------------------------------------------------------------ Thẻ Người dùng

type UserDialog = { kind: 'khoa' | 'vai-tro' | 'mat-khau' | 'lap-don-mua'; user: UserRow } | null;

function AssignRoleDialog({ user, projects, onClose, onDone }: { user: UserRow; projects: readonly ProjectOption[]; onClose: () => void; onDone: () => void }) {
  const [role, setRole] = useState('');
  const [projectId, setProjectId] = useState('');
  const roles = Object.keys(ROLE_LABELS).filter((r) => !EXTERNAL_ROLE_CODES.includes(r));
  return (
    <FormDialog title={`Gán vai trò cho ${user.username}`} submitLabel="Gán vai trò" onClose={onClose} onDone={onDone} submit={() => api.post(`/nguoi-dung/${user.id}/vai-tro`, { vaiTro: role, duAnId: projectId || null })}>
      <SelectInput label="Vai trò" required value={role} onChange={(e) => setRole(e.target.value)}>
        <option value="">— Chọn vai trò —</option>
        {roles.map((r) => (
          <option key={r} value={r}>
            {roleLabel(r)}
          </option>
        ))}
      </SelectInput>
      <SelectInput label="Phạm vi" value={projectId} onChange={(e) => setProjectId(e.target.value)} hint="Toàn công ty: áp cho mọi dự án, kể cả dự án lập sau này.">
        <option value="">Toàn công ty</option>
        <ProjectOptions projects={projects} />
      </SelectInput>
    </FormDialog>
  );
}

/** M32-15c: cấp quyền lập đơn mua cho đội trưởng ở từng dự án. Máy chủ kiểm lại người này có là đội trưởng của dự án không. */
function GrantOrderDialog({ user, projects, onClose, onDone }: { user: UserRow; projects: readonly ProjectOption[]; onClose: () => void; onDone: () => void }) {
  const open = grantableOrderProjects(user, projects);
  const [projectId, setProjectId] = useState(open.length === 1 ? open[0].id : '');
  return (
    <FormDialog title={`Cấp quyền lập đơn mua cho ${user.username}`} submitLabel="Cấp quyền" onClose={onClose} onDone={onDone} submit={() => api.post(`/nguoi-dung/${user.id}/quyen-cap-rieng`, { duAnId: projectId, quyen: ORDER_GRANT })}>
      <p>
        {user.fullName} sẽ lập, trình và xem được đơn mua của dự án, <strong>kể cả giá mua</strong>. Đơn trong hạn mức đội tự quyết được ghi nhận ngay, đơn lớn hơn vẫn phải duyệt.
      </p>
      {open.length === 0 ? (
        <Notice passive>Người này đã có quyền lập đơn mua ở mọi dự án đang làm đội trưởng.</Notice>
      ) : (
        <SelectInput label="Dự án" required value={projectId} onChange={(e) => setProjectId(e.target.value)} hint="Chỉ cấp được ở dự án người này làm đội trưởng.">
          <option value="">— Chọn dự án —</option>
          <ProjectOptions projects={open} />
        </SelectInput>
      )}
    </FormDialog>
  );
}

function ResetPasswordDialog({ user, onClose, onDone }: { user: UserRow; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState('');
  return (
    <FormDialog title={`Đặt lại mật khẩu cho ${user.username}`} submitLabel="Đặt lại mật khẩu" onClose={onClose} onDone={onDone} submit={() => api.post(`/nguoi-dung/${user.id}/dat-lai-mat-khau`, { matKhauMoi: password })}>
      <TextInput label="Mật khẩu mới" type="password" required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="Tối thiểu 8 ký tự. Báo cho người dùng qua kênh riêng và nhắc họ tự đổi lại." />
    </FormDialog>
  );
}

function CreateUserForm({ onDone }: { onDone: () => void }) {
  const empty = { tenDangNhap: '', hoTen: '', matKhau: '' };
  const [form, setForm] = useState(empty);
  const [created, setCreated] = useState<string | null>(null);
  return (
    <Collapsible title="Thêm người dùng trong công ty">
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextInput label="Tên đăng nhập" required autoComplete="off" value={form.tenDangNhap} onChange={(e) => setForm({ ...form, tenDangNhap: e.target.value })} />
          <TextInput label="Họ tên" required value={form.hoTen} onChange={(e) => setForm({ ...form, hoTen: e.target.value })} />
          <TextInput label="Mật khẩu ban đầu" type="password" required autoComplete="new-password" value={form.matKhau} onChange={(e) => setForm({ ...form, matKhau: e.target.value })} hint="Tối thiểu 8 ký tự." />
        </div>
        <FormActions>
          <ActionButton
            action={() => api.post('/nguoi-dung', form)}
            onDone={() => {
              setCreated(form.tenDangNhap);
              setForm(empty);
              onDone();
            }}
          >
            Thêm người dùng
          </ActionButton>
        </FormActions>
      </form>
      {created && <Notice tone="dat">Đã thêm tài khoản {created}. Tài khoản mới chưa có vai trò nào: hãy gán vai trò ở bảng bên dưới.</Notice>}
    </Collapsible>
  );
}

function UsersTab({ me }: { me: (Me & { id?: string }) | null }) {
  const users = useLoad(() => api.get<UserRow[]>('/nguoi-dung'), []);
  const projects = useProjects();
  // M32-4: tên khu vực, đội của vai trò gán theo đơn vị.
  const units = useOrgUnits();
  const unitName = (id: string | null | undefined) => (id ? units.data?.find((x) => x.id === id)?.name ?? 'khu vực khác' : null);
  const [dialog, setDialog] = useState<UserDialog>(null);
  const columns: Column<UserRow>[] = [
    { key: 'ten', header: 'Tên đăng nhập', render: (u) => u.username },
    { key: 'hoTen', header: 'Họ tên', wide: true, render: (u) => u.fullName },
    { key: 'trangThai', header: 'Trạng thái', render: (u) => <StateBadge user={u} /> },
    {
      key: 'vaiTro',
      header: 'Vai trò',
      wide: true,
      render: (u) =>
        u.roles.length === 0 ? (
          <span className="ui-chu-phu">Chưa có vai trò</span>
        ) : (
          <ul className="ui-ds-gon">
            {u.roles.map((r) => (
              <li key={r.id}>
                {roleLabel(r.role)} ({scopeText(r.projectId, projects, unitName(r.orgUnitId))}){' '}
                <ActionButton variant="chu" small confirm={`Gỡ vai trò ${roleLabel(r.role)} (${scopeText(r.projectId, projects, unitName(r.orgUnitId))}) của ${u.username}?`} action={() => api.delete(`/nguoi-dung/${u.id}/vai-tro/${r.id}`)} onDone={users.reload}>
                  Gỡ
                </ActionButton>
              </li>
            ))}
            {shownGrants(u).map((g) => {
              const label = `${GRANT_LABELS[g.permission] ?? g.permission} (${scopeText(g.projectId, projects, null)})`;
              return (
                <li key={g.id}>
                  Cấp riêng: {label}{' '}
                  <ActionButton variant="chu" small confirm={`Thu quyền ${label} của ${u.username}?`} action={() => api.delete(`/nguoi-dung/${u.id}/quyen-cap-rieng/${g.id}`)} onDone={users.reload}>
                    Thu
                  </ActionButton>
                </li>
              );
            })}
          </ul>
        ),
    },
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (u) =>
        u.personalDataErasedAt ? (
          <span className="ui-chu-phu">Khóa vĩnh viễn</span>
        ) : (
        <span className="ui-hanh-dong">
          <Button variant="chu" small onClick={() => setDialog({ kind: 'vai-tro', user: u })} aria-label={`Gán vai trò cho ${u.username}`}>
            Gán vai trò
          </Button>{' '}
          {u.active && isTeamLead(u) && (
            <Button variant="chu" small onClick={() => setDialog({ kind: 'lap-don-mua', user: u })} aria-label={`Cấp quyền lập đơn mua cho ${u.username}`}>
              Cấp quyền lập đơn mua
            </Button>
          )}{' '}
          {u.id !== me?.id && (
            <Button variant="chu" small onClick={() => setDialog({ kind: 'mat-khau', user: u })} aria-label={`Đặt lại mật khẩu cho ${u.username}`}>
              Đặt lại mật khẩu
            </Button>
          )}{' '}
          <LockButtons user={u} isSelf={u.id === me?.id} onLock={() => setDialog({ kind: 'khoa', user: u })} onDone={users.reload} />
        </span>
        ),
    },
  ];
  return (
    <>
      <CreateUserForm onDone={users.reload} />
      <Status state={users}>
        {(list) => {
          const internal = list.filter((u) => !u.external);
          return (
            <Card title={`Người dùng trong công ty (${internal.length})`}>
              <p className="ui-chu-phu">Mọi thay đổi ở đây (thêm tài khoản, gán và gỡ vai trò, cấp và thu quyền riêng, khóa, mở khóa, đặt lại mật khẩu) đều được ghi vào nhật ký truy cập.</p>
              <PagedDataTable caption="Người dùng trong công ty" columns={columns} rows={internal} rowKey={(u) => u.id} rowTone={(u) => (u.active ? undefined : 'loi')} empty={{ title: 'Chưa có người dùng nào.' }} />
            </Card>
          );
        }}
      </Status>
      {dialog?.kind === 'khoa' && <LockDialog user={dialog.user} onClose={() => setDialog(null)} onDone={users.reload} />}
      {dialog?.kind === 'vai-tro' && <AssignRoleDialog user={dialog.user} projects={projects} onClose={() => setDialog(null)} onDone={users.reload} />}
      {dialog?.kind === 'lap-don-mua' && <GrantOrderDialog user={dialog.user} projects={projects} onClose={() => setDialog(null)} onDone={users.reload} />}
      {dialog?.kind === 'mat-khau' && <ResetPasswordDialog user={dialog.user} onClose={() => setDialog(null)} onDone={users.reload} />}
    </>
  );
}

// ------------------------------------------------------------ Thẻ Tài khoản ngoài

interface PartnerOption {
  id: string;
  name: string;
}

function InviteForm({ projects, onDone }: { projects: readonly ProjectOption[]; onDone: () => void }) {
  const roles = useLoad(() => api.get<ExternalRoleOption[]>('/tai-khoan-ngoai/vai-tro'), []);
  const partners = useLoad(() => api.get<PartnerOption[]>('/doi-tac'), []);
  const empty = { tenDangNhap: '', hoTen: '', matKhau: '', vaiTro: '', duAnId: '', doiTacId: '', hetHan: '' };
  const [form, setForm] = useState(empty);
  const [invited, setInvited] = useState<string | null>(null);
  const roleList = Array.isArray(roles.data) ? roles.data : [];
  const partnerList = Array.isArray(partners.data) ? partners.data : [];
  const needsPartner = roleList.find((r) => r.ma === form.vaiTro)?.canDoiTac ?? false;
  return (
    <Collapsible title="Mời tài khoản ngoài">
      <p className="ui-chu-phu">Tài khoản ngoài chỉ vào được MỘT dự án với một vai trò, và chỉ thấy đúng phần việc được mở cho vai trò đó. Thầu phụ chỉ thấy hợp đồng giao thầu của chính đối tác được gắn; nhà cung cấp chỉ thấy yêu cầu báo giá, đơn mua của chính đối tác được gắn.</p>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="ui-luoi-o">
          <TextInput label="Tên đăng nhập" required autoComplete="off" value={form.tenDangNhap} onChange={(e) => setForm({ ...form, tenDangNhap: e.target.value })} />
          <TextInput label="Họ tên" required value={form.hoTen} onChange={(e) => setForm({ ...form, hoTen: e.target.value })} />
          <TextInput label="Mật khẩu ban đầu" type="password" required autoComplete="new-password" value={form.matKhau} onChange={(e) => setForm({ ...form, matKhau: e.target.value })} hint="Tối thiểu 8 ký tự." />
          <SelectInput label="Vai trò" required value={form.vaiTro} onChange={(e) => setForm({ ...form, vaiTro: e.target.value })}>
            <option value="">— Chọn vai trò —</option>
            {roleList.map((r) => (
              <option key={r.ma} value={r.ma}>
                {r.ten}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Dự án được mời" required value={form.duAnId} onChange={(e) => setForm({ ...form, duAnId: e.target.value })}>
            <option value="">— Chọn dự án —</option>
            <ProjectOptions projects={projects} />
          </SelectInput>
          <SelectInput label="Đối tác đại diện" required={needsPartner} value={form.doiTacId} onChange={(e) => setForm({ ...form, doiTacId: e.target.value })} hint={needsPartner ? 'Bắt buộc với thầu phụ và nhà cung cấp.' : 'Không bắt buộc.'}>
            <option value="">— Không gắn đối tác —</option>
            {partnerList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </SelectInput>
          <DateInput label="Hạn mời" value={form.hetHan} onChange={(e) => setForm({ ...form, hetHan: e.target.value })} hint="Để trống là không hạn. Qua ngày này tài khoản tự ngừng dùng được." />
        </div>
        <FormActions>
          <ActionButton
            action={() => api.post('/tai-khoan-ngoai', { tenDangNhap: form.tenDangNhap, hoTen: form.hoTen, matKhau: form.matKhau, vaiTro: form.vaiTro, duAnId: form.duAnId, doiTacId: form.doiTacId || null, hetHan: form.hetHan || null })}
            onDone={() => {
              setInvited(form.tenDangNhap);
              setForm(empty);
              onDone();
            }}
          >
            Mời tài khoản
          </ActionButton>
        </FormActions>
      </form>
      {invited && <Notice tone="dat">Đã mời tài khoản {invited}.</Notice>}
    </Collapsible>
  );
}

function ExtendDialog({ user, onClose, onDone }: { user: ExternalUserRow; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(user.expiresAt ? user.expiresAt.slice(0, 10) : '');
  return (
    <FormDialog title={`Hạn mời của ${user.username}`} submitLabel="Lưu hạn mời" onClose={onClose} onDone={onDone} submit={() => api.put(`/tai-khoan-ngoai/${user.id}`, { hetHan: date || null })}>
      <DateInput label="Hạn mời mới" value={date} onChange={(e) => setDate(e.target.value)} hint="Để trống là không hạn. Chọn ngày gần hơn để rút ngắn." />
    </FormDialog>
  );
}

/** M8-6: bật, tắt từng phần việc mở thêm cho tài khoản ngoài của một dự án. Mặc định tắt hết. */
function ScopeCard({ projects }: { projects: readonly ProjectOption[] }) {
  const [projectId, setProjectId] = useState('');
  return (
    <Card title="Phần việc mở thêm theo dự án">
      <p className="ui-chu-phu">Các phần dưới đây mặc định TẮT. Bật cho dự án nào thì tài khoản ngoài của dự án đó mới dùng được; tắt là đóng lại ngay. Mỗi lần đổi đều vào nhật ký truy cập.</p>
      <div className="ui-luoi-o">
        <SelectInput label="Dự án cần đặt" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">— Chọn dự án —</option>
          <ProjectOptions projects={projects} />
        </SelectInput>
      </div>
      {projectId && <ScopeForm key={projectId} projectId={projectId} />}
    </Card>
  );
}

function ScopeForm({ projectId }: { projectId: string }) {
  const setting = useLoad(() => api.get<ScopeSetting>(`/du-an/${projectId}/tai-khoan-ngoai/pham-vi`), [projectId]);
  const [edited, setEdited] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState(false);
  return (
    <Status state={setting}>
      {(s) => {
        const value = (ma: string) => edited[ma] ?? s.danhMuc.find((d) => d.ma === ma)?.dangBat ?? false;
        return (
          <form onSubmit={(e) => e.preventDefault()}>
            {s.danhMuc.map((d) => (
              <CheckInput key={d.ma} checked={value(d.ma)} onChange={(e) => { setSaved(false); setEdited({ ...edited, [d.ma]: e.target.checked }); }}>
                {d.ten}
              </CheckInput>
            ))}
            <FormActions>
              <ActionButton
                action={() => api.put(`/du-an/${projectId}/tai-khoan-ngoai/pham-vi`, Object.fromEntries(s.danhMuc.map((d) => [d.ma, value(d.ma)])))}
                onDone={() => {
                  setEdited({});
                  setSaved(true);
                  setting.reload();
                }}
              >
                Lưu phần việc mở thêm
              </ActionButton>
            </FormActions>
            {saved && <Notice tone="dat">Đã lưu. Có hiệu lực ngay ở lần dùng kế tiếp của tài khoản ngoài.</Notice>}
          </form>
        );
      }}
    </Status>
  );
}

function ExternalTab() {
  const users = useLoad(() => api.get<ExternalUserRow[]>('/tai-khoan-ngoai'), []);
  const projects = useProjects();
  const [dialog, setDialog] = useState<{ kind: 'khoa' | 'gia-han'; user: ExternalUserRow } | null>(null);
  const columns: Column<ExternalUserRow>[] = [
    { key: 'ten', header: 'Tên đăng nhập', render: (u) => u.username },
    { key: 'hoTen', header: 'Họ tên', wide: true, render: (u) => u.fullName },
    { key: 'vaiTro', header: 'Vai trò và dự án', wide: true, render: (u) => u.roles.map((r) => `${roleLabel(r.role)} (${scopeText(r.projectId, projects)})`).join(', ') || '—' },
    { key: 'doiTac', header: 'Đối tác', wide: true, render: (u) => u.tenDoiTac ?? '—' },
    { key: 'hetHan', header: 'Hạn mời', render: (u) => (u.expiresAt ? formatDate(u.expiresAt) : 'Không hạn') },
    { key: 'trangThai', header: 'Trạng thái', render: (u) => <StateBadge user={u} expired={u.daHetHan} /> },
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (u) =>
        u.personalDataErasedAt ? (
          <span className="ui-chu-phu">Khóa vĩnh viễn</span>
        ) : (
        <span className="ui-hanh-dong">
          <Button variant="chu" small onClick={() => setDialog({ kind: 'gia-han', user: u })} aria-label={`Gia hạn cho ${u.username}`}>
            Gia hạn
          </Button>{' '}
          <LockButtons user={u} isSelf={false} onLock={() => setDialog({ kind: 'khoa', user: u })} onDone={users.reload} />
        </span>
        ),
    },
  ];
  return (
    <>
      <InviteForm projects={projects} onDone={users.reload} />
      <Status state={users}>
        {(list) => (
          <Card title={`Tài khoản ngoài (${list.length})`}>
            <DataTable
              caption="Tài khoản ngoài"
              columns={columns}
              rows={list}
              rowKey={(u) => u.id}
              rowTone={(u) => (!u.active ? 'loi' : u.daHetHan ? 'cho' : undefined)}
              empty={{ title: 'Chưa mời tài khoản ngoài nào.', hint: 'Mời tư vấn giám sát, chủ đầu tư, thầu phụ bằng khối "Mời tài khoản ngoài" ở trên.' }}
            />
          </Card>
        )}
      </Status>
      <ScopeCard projects={projects} />
      {dialog?.kind === 'khoa' && <LockDialog user={dialog.user} onClose={() => setDialog(null)} onDone={users.reload} />}
      {dialog?.kind === 'gia-han' && <ExtendDialog user={dialog.user} onClose={() => setDialog(null)} onDone={users.reload} />}
    </>
  );
}

// ------------------------------------------------------------ Thẻ Nhật ký truy cập

function AccessLogTab() {
  const [draft, setDraft] = useState<AccessLogFilters>(EMPTY_LOG_FILTERS);
  const [filters, setFilters] = useState<AccessLogFilters>(EMPTY_LOG_FILTERS);
  const [page, setPage] = useState(1);
  const query = accessLogQuery(filters, page);
  const log = useLoad(() => api.get<AccessLogPage>(`/nhat-ky-truy-cap${query}`), [query]);
  const projects = useProjects();
  const set = (patch: Partial<AccessLogFilters>) => setDraft({ ...draft, ...patch });
  const apply = (next: AccessLogFilters) => {
    setDraft(next);
    setFilters(next);
    setPage(1);
  };
  const columns: Column<AccessLogRow>[] = [
    { key: 'luc', header: 'Thời điểm', render: (r) => <span className="ui-khong-xuong-dong">{formatDateTime(r.luc)}</span> },
    {
      key: 'nguoi',
      header: 'Người',
      wide: true,
      render: (r) => (
        <>
          {r.hoTen ? `${r.hoTen} (${r.tenDangNhap})` : r.tenDangNhap} {r.taiKhoanNgoai && <StatusBadge tone="tin">Tài khoản ngoài</StatusBadge>}
        </>
      ),
    },
    { key: 'loai', header: 'Loại', render: (r) => (r.loai === 'DANG_NHAP_THAT_BAI' ? <StatusBadge tone="loi">{r.tenLoai}</StatusBadge> : r.tenLoai) },
    { key: 'nhom', header: 'Nhóm dữ liệu', render: (r) => r.tenNhom ?? '—' },
    { key: 'duAn', header: 'Dự án', render: (r) => (r.duAnId ? scopeText(r.duAnId, projects) : '—') },
    { key: 'chiTiet', header: 'Chi tiết', wide: true, render: (r) => detailText(r.chiTiet) || r.duongDan || '—' },
  ];
  return (
    <>
      <Card title="Tra nhật ký truy cập">
        <p className="ui-chu-phu">Nhật ký ghi đăng nhập, xem và xuất dữ liệu nhạy cảm (đơn giá, công nợ, hồ sơ nhân sự), thay đổi quyền. Chỉ xem được: không ai sửa, xóa được dòng nào.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply(draft);
          }}
        >
          <div className="ui-luoi-o">
            <TextInput label="Tên đăng nhập" value={draft.tenDangNhap} onChange={(e) => set({ tenDangNhap: e.target.value })} hint="Gõ đúng tên đăng nhập của người cần tra." />
            <SelectInput label="Loại" value={draft.loai} onChange={(e) => set({ loai: e.target.value })}>
              <option value="">Tất cả các loại</option>
              {Object.entries(log.data?.loai ?? {}).map(([ma, ten]) => (
                <option key={ma} value={ma}>
                  {ten}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Nhóm dữ liệu" value={draft.nhom} onChange={(e) => set({ nhom: e.target.value })}>
              <option value="">Tất cả các nhóm</option>
              {Object.entries(log.data?.nhom ?? {}).map(([ma, ten]) => (
                <option key={ma} value={ma}>
                  {ten}
                </option>
              ))}
            </SelectInput>
            <SelectInput label="Dự án" value={draft.duAnId} onChange={(e) => set({ duAnId: e.target.value })}>
              <option value="">Tất cả dự án</option>
              <ProjectOptions projects={projects} />
            </SelectInput>
            <DateInput label="Từ ngày" value={draft.tuNgay} onChange={(e) => set({ tuNgay: e.target.value })} />
            <DateInput label="Đến ngày" value={draft.denNgay} onChange={(e) => set({ denNgay: e.target.value })} />
          </div>
          <FormActions>
            <Button type="submit">Tra nhật ký</Button>
            <Button variant="phu" onClick={() => apply(EMPTY_LOG_FILTERS)}>
              Bỏ lọc
            </Button>
          </FormActions>
        </form>
      </Card>
      <Status state={log}>
        {(p) => (
          <Card title={`Kết quả (${p.tong} dòng)`}>
            <DataTable
              caption="Nhật ký truy cập"
              columns={columns}
              rows={p.dong}
              rowKey={(r) => r.id}
              rowTone={(r) => (r.loai === 'DANG_NHAP_THAT_BAI' ? 'cho' : undefined)}
              empty={{ title: 'Không có dòng nhật ký nào khớp điều kiện.', hint: 'Thử bỏ bớt điều kiện lọc hoặc nới khoảng ngày.' }}
            />
            <Pagination page={p.trang} pageSize={p.soDong} total={p.tong} onChange={setPage} />
          </Card>
        )}
      </Status>
    </>
  );
}

// ------------------------------------------------------------ Trang

export function AdminPage({ tab }: { tab: AdminTab }) {
  const me = useLoad(() => api.get<Me & { id?: string }>('/toi'), []);
  const tabs = visibleAdminTabs(me.data);
  const active = tabs.includes(tab) ? tab : tabs[0];
  const deniedText = me.data ? deniedAdminTabText(tab, tabs, typeof window === 'undefined' ? '' : window.location.hash) : null;
  // Chờ biết quyền rồi mới mở thẻ, để người không có quyền không gọi thừa danh sách người dùng. Không tải được thông tin
  // người dùng thì vẫn mở đủ thẻ: máy chủ sẽ từ chối nếu thiếu quyền.
  if (me.loading && !me.data) {
    return (
      <section>
        <PageHeader title="Quản trị" />
        <Skeleton />
      </section>
    );
  }
  return (
    <section>
      <PageHeader title="Quản trị" />
      {tabs.length === 0 ? (
        <Notice tone="cho" passive>
          Bạn không có quyền dùng phần nào của trang Quản trị.
        </Notice>
      ) : (
        <>
          {deniedText && (
            <Notice tone="cho" passive>
              {deniedText}
            </Notice>
          )}
          <Tabs label="Các phần của Quản trị" active={active} items={tabs.map((t) => ({ id: t, label: ADMIN_TAB_LABELS[t], href: href(`quan-tri/${t}`) }))} />
          {active === 'nguoi-dung' && <UsersTab me={me.data} />}
          {active === 'tai-khoan-ngoai' && <ExternalTab />}
          {active === 'nhat-ky-truy-cap' && <AccessLogTab />}
          {active === 'du-lieu-ca-nhan' && <PersonalDataTab />}
          {active === 'ai' && <AiTab me={me.data} />}
          {active === 'chi-phi' && <CostConfigTab />}
          {active === 'san-luong' && <OutputConfigTab />}
          {active === 'ca-lam-viec' && <ShiftConfigTab />}
          {active === 'nguon-von' && <FundingDetailTab />}
          {active === 'ho-so-mau' && <DossierTemplateTab />}
          {active === 'tro-ly' && <AssistantAdminTab />}
          {active === 'camera' && <CameraAdminTab />}
          {active === 'lien-lac' && <LienLacAdmin />}
          {active === 'an-toan' && <SafetyConfigTab />}
          {active === 'chat-luong' && <QualityConfigTab />}
          {active === 'kho-ho-so' && <DocStoreAdminTab />}
          {active === 'cong-viec-lich' && <CalendarAdminTab />}
          {active === 'danh-gia-thau-phu' && <SubcontractorEvaluationAdminTab />}
          {active === 'to-chuc' && <OrgAdminTab me={me.data} />}
          {active === 'cong-cu' && <ToolsAdminTab />}
          {active === 'bo-cuc-bao-cao' && <ReportLayoutTab />}
          {active === 'cau-hinh-mau' && <ConfigTemplateTab />}
          {active === 'ma-cong-trinh' && <ProjectCodeTab />}
          {active === 'ban-giao-do-dang' && <WipHandoverAdminTab />}
          {active === 'ban-ve' && <DrawingCdeAdminTab />}
          {active === 'ban-ve' && <DrawingReleaseViewAdmin />}
          {active === 'ban-ve' && <FileNameConventionAdmin />}
          {active === 'bieu-mau-noi-bo' && <InternalFormsAdminTab />}
          {active === 'luu-tep' && <FileStoreAdminTab />}
          {active === 'hai-lop' && <TwoFactorAdminTab myId={me.data?.id ?? null} />}
        </>
      )}
    </section>
  );
}
