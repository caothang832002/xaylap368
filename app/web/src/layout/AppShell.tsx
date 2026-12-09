// GD-1 (docs/60 mục 3): khung bố cục — thanh menu trái màu tối (thu gọn được), thanh trên (dự án đang làm, tìm dự án, chuông
// nhắc hạn, người dùng và vai trò; M22-5: nút trợ lý và ngăn trợ lý bên phải), thanh dưới và nút thêm nhanh trên điện thoại. Hiển thị theo bề rộng màn hình bằng CSS.
import { Bell, ChevronsLeft, ChevronsRight, CircleUserRound, ClipboardList, Ellipsis, LogOut, Plus, Search, X } from 'lucide-react';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../api';
import { onUnreadChange } from '../chat/unread';
import { unreadTotal } from '../chat/model';
import { canDo, type Me } from '../components/common';
import { searchPath } from '../docstore/search-model';
import { href, type Route } from '../router';
import { BrandLockup } from './Brand';
import { mobileBarItems, projectOfRoute, roleText, visibleMenu, type MenuItem } from './menu';
import { WORKING_PROJECT_KEY, WorkingProjectContext } from './working-project';
import { AssistantDrawer, AssistantTopbarLink, canUseAssistant } from '../assistant/AssistantShell';
import { FeedbackButton } from '../feedback/FeedbackButton';
import { HEALTH_SYMBOL, HEALTH_TEXT, HealthDot } from '../components/ui';
import { rememberOwner } from '../offline/field-queue';
import { SyncStatus } from '../offline/SyncStatus';
import { useProjectHealthMap } from '../projects/health-model';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

const COLLAPSED_KEY = 'xaylap368.menu-thu-gon';

function remembered(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Trình duyệt chặn lưu trữ: chỉ mất phần ghi nhớ, khung vẫn dùng được.
  }
}

function go(path: string): void {
  window.location.hash = href(path);
}

export function AppShell({ me, route, onLogout, children, footer }: { me: (Me & { hoTen?: string; id?: string }) | null; route: Route; onLogout: () => void; children: ReactNode; footer?: ReactNode }) {
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [projectId, setProjectId] = useState<string | null>(() => remembered(WORKING_PROJECT_KEY));
  const [collapsed, setCollapsed] = useState(() => remembered(COLLAPSED_KEY) === '1');
  const [drawer, setDrawer] = useState(false);
  const [reminders, setReminders] = useState<number | null>(null);
  const [workCount, setWorkCount] = useState<number | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<number | null>(null);
  const [unreadChat, setUnreadChat] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [notFound, setNotFound] = useState(false);

  // GD-15: đèn sức khỏe dự án cho ô chọn (tài khoản ngoài không có tổng quan nên không gọi). Lỗi thì không có chấm đèn.
  const lights = useProjectHealthMap(me !== null && me.taiKhoanNgoai !== true);
  // Danh sách dự án cho ô chọn và ô tìm. Lỗi mạng thì bỏ qua: khung vẫn dùng được.
  useEffect(() => {
    let cancelled = false;
    api.get<ProjectOption[]>('/du-an').then((list) => !cancelled && Array.isArray(list) && setProjects(list)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Số mục nhắc hạn cho chuông. M8-7: tài khoản ngoài không có nhắc hạn nên không gọi; chờ biết người dùng là ai rồi mới gọi.
  const external = me?.taiKhoanNgoai === true;
  const ownerId = me?.id ?? null;
  useEffect(() => {
    if (ownerId) rememberOwner(ownerId);
  }, [ownerId]);
  const known = me !== null;
  useEffect(() => {
    if (!known || external) return;
    let cancelled = false;
    api.get<{ muc?: unknown[] }>('/nhac-han').then((board) => !cancelled && setReminders(Array.isArray(board?.muc) ? board.muc.length : null)).catch(() => undefined);
    // M20-3: số trên biểu tượng Việc của tôi = quá hạn + đến hạn hôm nay (trường `so`), không phải số chuông nhắc hạn.
    api.get<{ so?: number }>('/viec-cua-toi').then((board) => !cancelled && setWorkCount(typeof board?.so === 'number' ? board.so : null)).catch(() => undefined);
    // M14-3: số chứng từ đang chờ tôi duyệt cho mục menu "Chờ tôi duyệt" (máy chủ bản cũ không có thì không hiện số).
    api.get<{ tong?: number }>('/cho-toi-duyet').then((inbox) => !cancelled && setPendingApprovals(typeof inbox?.tong === 'number' ? inbox.tong : null)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [known, external]);
  // M29-6: số tin chưa đọc trên mục Tin nhắn. Chỉ hỏi khi người trong công ty có quyền nhắn. Lỗi thì bỏ số, menu vẫn hiện.
  const canChat = known && !external && me !== null && canDo(me, 'LIEN_LAC_DUNG', 'BAT_KY');
  useEffect(() => {
    if (!canChat) return;
    let cancelled = false;
    const load = () => {
      api
        .get<{ cuoc?: { soChuaDoc?: number | null }[] }>('/lien-lac/cuoc-tro-chuyen')
        .then((body) => {
          if (!cancelled) setUnreadChat(unreadTotal(Array.isArray(body?.cuoc) ? body.cuoc : []));
        })
        .catch(() => undefined);
    };
    load();
    const stop = onUnreadChange(load);
    return () => {
      cancelled = true;
      stop();
    };
  }, [canChat, route.page]);
  const countOf = (item: MenuItem) => (item.countKey === 'cho-toi-duyet' ? pendingApprovals : item.countKey === 'tin-nhan' ? unreadChat : null);

  // Dự án đang làm: theo trang đang mở nếu địa chỉ có mã dự án; không thì giữ lựa chọn trước; chưa có thì lấy dự án đầu tiên.
  const routeProject = projectOfRoute(route);
  useEffect(() => {
    if (routeProject && routeProject !== projectId) setProjectId(routeProject);
    else if (!routeProject && projects.length > 0 && !projects.some((p) => p.id === projectId)) setProjectId(projects[0].id);
  }, [routeProject, projects, projectId]);
  useEffect(() => remember(WORKING_PROJECT_KEY, projectId), [projectId]);
  useEffect(() => setDrawer(false), [route]);

  const groups = visibleMenu(me);
  const items = groups.flatMap((g) => g.items);
  const isActive = (item: MenuItem) => item.pages.includes(route.page);
  const link = (item: MenuItem) => href(item.path(projectId));
  const canWriteDiary = me !== null && projectId !== null && canDo(me, 'NHAT_KY_LAP', projectId);
  // M13-3 (docs/49 mục 6.1): người có vai trò đội trưởng — nút thêm nhanh mở thẻ chấm công thay cho nhật ký.
  const quickTimesheet = me !== null && projectId !== null && (me.vaiTro ?? []).some((r) => r.vaiTro === 'DOI_TRUONG') && canDo(me, 'CHAM_CONG_LAP', projectId);

  const canSearchDocs = me !== null && !external && (canDo(me, 'KHO_HO_SO_XEM', 'BAT_KY') || canDo(me, 'DU_AN_XEM', 'BAT_KY'));
  const search = (e: FormEvent) => {
    e.preventDefault();
    const text = query.trim().toLowerCase();
    if (!text) return;
    const found = projects.find((p) => `${p.code} — ${p.name}`.toLowerCase() === text) ?? projects.find((p) => p.code.toLowerCase().includes(text) || p.name.toLowerCase().includes(text));
    setNotFound(!found);
    if (found) {
      setQuery('');
      go(`du-an/${found.id}`);
    }
  };

  const menu = (
    <nav aria-label="Chức năng chính" className="bo-cuc-menu-danh-sach">
      {groups.map((g) => (
        <div key={g.title} className="bo-cuc-menu-nhom">
          <p className="bo-cuc-menu-tieu-de">{g.title}</p>
          <ul>
            {g.items.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.id}>
                  {item.soon ? (
                    <span className="bo-cuc-menu-muc bo-cuc-menu-sap-co" aria-disabled="true" title={`${item.label}: sắp có`}>
                      <Icon aria-hidden="true" />
                      <span className="bo-cuc-menu-chu">{item.label}</span>
                      <span className="bo-cuc-menu-nhan">Sắp có</span>
                    </span>
                  ) : (
                    <a className={`bo-cuc-menu-muc${isActive(item) ? ' active' : ''}`} href={link(item)} aria-current={isActive(item) ? 'page' : undefined} title={item.needsProject && !projectId ? `${item.label}: chọn dự án trước` : item.label}>
                      <Icon aria-hidden="true" />
                      <span className="bo-cuc-menu-chu">{item.label}</span>
                      {countOf(item) ? (
                        <span className="bo-cuc-menu-so" aria-label={item.countKey === 'tin-nhan' ? `${countOf(item)} tin chưa đọc` : `${countOf(item)} mục`}>
                          {countOf(item)! > 99 ? '99+' : countOf(item)}
                        </span>
                      ) : null}
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className={`bo-cuc${collapsed ? ' bo-cuc-thu-gon' : ''}`}>
      <aside className={`bo-cuc-menu ui-khong-in${drawer ? ' bo-cuc-menu-mo' : ''}`}>
        <div className="bo-cuc-menu-dau">
          <BrandLockup href={href('du-an')} compact={collapsed && !drawer} />
          <button type="button" className="bo-cuc-nut-bieu-tuong bo-cuc-chi-dien-thoai" aria-label="Đóng menu" onClick={() => setDrawer(false)}>
            <X aria-hidden="true" />
          </button>
        </div>
        {menu}
        {/* M8-8: trên điện thoại tên người dùng ở thanh trên bị ẩn cho gọn, nên lối sang trang tài khoản (đổi mật khẩu) nằm ở đây. */}
        <a className={`bo-cuc-menu-muc bo-cuc-menu-tai-khoan bo-cuc-chi-dien-thoai${route.page === 'tai-khoan' ? ' active' : ''}`} href={href('tai-khoan')} aria-current={route.page === 'tai-khoan' ? 'page' : undefined}>
          <CircleUserRound aria-hidden="true" />
          <span className="bo-cuc-menu-chu">Tài khoản của tôi</span>
        </a>
        <button
          type="button"
          className="bo-cuc-nut-thu-gon bo-cuc-chi-may-tinh"
          aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
          aria-pressed={collapsed}
          onClick={() => {
            remember(COLLAPSED_KEY, collapsed ? null : '1');
            setCollapsed(!collapsed);
          }}
        >
          {collapsed ? <ChevronsRight aria-hidden="true" /> : <ChevronsLeft aria-hidden="true" />}
          <span className="bo-cuc-menu-chu">Thu gọn</span>
        </button>
      </aside>
      {drawer && <div className="bo-cuc-man-che ui-khong-in" onClick={() => setDrawer(false)} />}

      <div className="bo-cuc-than">
        <header className="bo-cuc-thanh-tren ui-khong-in">
          <span className="bo-cuc-chi-dien-thoai">
            <BrandLockup href={href('du-an')} compact />
          </span>
          <label className="bo-cuc-chon-du-an">
            <span className="ui-an">Dự án đang làm</span>
            <select
              value={projectId ?? ''}
              onChange={(e) => {
                const id = e.target.value || null;
                setProjectId(id);
                // M26-2: đang ở Hôm nay thì đổi dự án để nút làm nhanh đổi theo, không rời trang.
                if (id && route.page !== 'hom-nay') go(`du-an/${id}`);
              }}
            >
              {projects.length === 0 && <option value="">Chưa có dự án</option>}
              {projects.map((p) => {
                // GD-15: ô chọn dạng danh sách thả xuống chỉ hiện được chữ — ký hiệu màu kèm chữ tình trạng.
                const mau = lights.get(p.id)?.tong.mau;
                return (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                    {mau ? ` (${HEALTH_SYMBOL[mau]} ${HEALTH_TEXT[mau].toLowerCase()})` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          {!external && <SyncStatus ownerId={ownerId} />}
          {projectId && lights.get(projectId) && (
            <span className="ui-chon-du-an-den">
              <HealthDot mau={lights.get(projectId)!.tong.mau} compact label="Sức khỏe dự án đang chọn" />
            </span>
          )}
          <form className="bo-cuc-tim bo-cuc-chi-may-tinh" role="search" onSubmit={search}>
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Tìm dự án"
              placeholder="Tìm dự án theo mã, tên…"
              list="bo-cuc-goi-y-du-an"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setNotFound(false);
              }}
            />
            <datalist id="bo-cuc-goi-y-du-an">
              {projects.map((p) => (
                <option key={p.id} value={`${p.code} — ${p.name}`} />
              ))}
            </datalist>
            {notFound && (
              <span className="bo-cuc-tim-khong-thay" role="status">
                Không tìm thấy dự án.
                {/* M28-12 (docs/61 mục 6 số 4): ô tìm nhanh dẫn tới Tìm hồ sơ (máy chủ lọc quyền). */}
                {canSearchDocs && query.trim() && (
                  <>
                    {' '}
                    <a href={href(searchPath(query))} onClick={() => setNotFound(false)}>Tìm trong hồ sơ</a>
                  </>
                )}
              </span>
            )}
          </form>
          {!external && (
            <div className="bo-cuc-bieu-tuong">
              {/* M22-5 (docs/55 mục 6.2): trợ lý — máy tính mở ngăn bên phải, điện thoại sang trang #/tro-ly. */}
              {canUseAssistant(me) && <AssistantTopbarLink className="bo-cuc-chuong" />}
              <a className="bo-cuc-chuong" href={href('cong-viec')} aria-label={workCount ? `Việc của tôi: ${workCount} việc quá hạn hoặc đến hạn hôm nay` : 'Việc của tôi'}>
                <ClipboardList aria-hidden="true" />
                {workCount ? <span className="bo-cuc-chuong-so">{workCount > 99 ? '99+' : workCount}</span> : null}
              </a>
              <a className="bo-cuc-chuong" href={href('nhac-han')} aria-label={reminders ? `Nhắc hạn: ${reminders} mục cần xem` : 'Nhắc hạn'}>
                <Bell aria-hidden="true" />
                {reminders ? <span className="bo-cuc-chuong-so">{reminders > 99 ? '99+' : reminders}</span> : null}
              </a>
            </div>
          )}
          <div className="bo-cuc-nguoi-dung">
            <span className="bo-cuc-nguoi-dung-chu">
              {/* M8-7: bấm tên để mở trang tài khoản (tự đổi mật khẩu). */}
              <a href={href('tai-khoan')} title="Tài khoản của tôi, đổi mật khẩu">
                <strong>{me?.hoTen}</strong>
              </a>
              <small>{roleText(me)}</small>
            </span>
            <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" onClick={onLogout}>
              <LogOut aria-hidden="true" width={16} height={16} />
              <span className="bo-cuc-nut-chu">Đăng xuất</span>
            </button>
          </div>
        </header>

        <main className="khung bo-cuc-noi-dung">
          <WorkingProjectContext.Provider value={projectId}>{children}</WorkingProjectContext.Provider>
        </main>
        {footer && <footer className="khung bo-cuc-chan ui-khong-in">{footer}</footer>}
      </div>

      {quickTimesheet && route.page !== 'lap-cham-cong' && (
        <a className="bo-cuc-them-nhanh bo-cuc-chi-dien-thoai ui-khong-in" href={href(`du-an/${projectId}/cham-cong/lap`)} aria-label="Thêm nhanh: lập thẻ chấm công">
          <Plus aria-hidden="true" />
        </a>
      )}
      {!quickTimesheet && canWriteDiary && route.page !== 'lap-nhat-ky' && route.page !== 'lap-cham-cong' && (
        <a className="bo-cuc-them-nhanh bo-cuc-chi-dien-thoai ui-khong-in" href={href(`du-an/${projectId}/nhat-ky/lap`)} aria-label="Thêm nhanh: lập nhật ký thi công">
          <Plus aria-hidden="true" />
        </a>
      )}
      {canUseAssistant(me) && <AssistantDrawer />}
      {/* M33-1 (docs/68 mục 6.1): nút Góp ý nổi ở mọi trang của người trong công ty. Tài khoản ngoài chưa mở (máy chủ cũng chặn). */}
      {known && !external && <FeedbackButton routeKey={route.page} />}
      <nav className="bo-cuc-thanh-duoi bo-cuc-chi-dien-thoai ui-khong-in" aria-label="Chức năng chính trên điện thoại">
        {mobileBarItems(items).map((item) => {
            const Icon = item.icon;
            return (
              <a key={item.id} href={link(item)} className={isActive(item) ? 'active' : undefined} aria-current={isActive(item) ? 'page' : undefined}>
                <Icon aria-hidden="true" />
                <span>{item.mobileLabel ?? item.label}</span>
              </a>
            );
          })}
        <button type="button" onClick={() => setDrawer(true)} aria-expanded={drawer}>
          <Ellipsis aria-hidden="true" />
          <span>Thêm</span>
        </button>
      </nav>
    </div>
  );
}
