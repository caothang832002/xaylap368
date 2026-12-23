// GD-1 (docs/60 mục 3): khung bố cục — thanh menu trái màu tối (thu gọn được), thanh trên (dự án đang làm, tìm dự án, chuông
// nhắc hạn, người dùng và vai trò; M22-5: nút trợ lý và ngăn trợ lý bên phải), thanh dưới và nút thêm nhanh trên điện thoại. Hiển thị theo bề rộng màn hình bằng CSS.
import { ALargeSmall, Bell, BookOpen, Camera, ChevronsLeft, ChevronsRight, CircleHelp, CircleUserRound, ClipboardCheck, ClipboardList, Ellipsis, LogOut, Moon, NotebookPen, Package, Pin, Plus, Sun, X } from 'lucide-react';
import { readThemeMode, saveThemeMode, type ThemeMode } from '../ux/theme-mode';
import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';
import { onUnreadChange } from '../chat/unread';
import { unreadTotal } from '../chat/model';
import { canDo, type Me } from '../components/common';
import { href, type Route } from '../router';
import { BrandLockup } from './Brand';
import { mobileBarItems, projectOfRoute, roleText, visibleMenu, type MenuItem } from './menu';
import { GlobalSearch } from '../ux/GlobalSearch';
import { Onboarding, openOnboarding } from '../ux/Onboarding';
import { GLOSSARY } from '../ux/glossary';
import { ROLE_MOBILE_IDS, roleFamilyAt, shortMenuAt, withPins } from '../ux/role-menu';
import { Dialog } from '../components/ui';
import { WORKING_PROJECT_KEY, WorkingProjectContext } from './working-project';
import { AssistantDrawer, AssistantTopbarLink, canUseAssistant } from '../assistant/AssistantShell';
import { FeedbackButton } from '../feedback/FeedbackButton';
import { HEALTH_SYMBOL, HEALTH_TEXT, HealthDot } from '../components/ui';
import { isNetworkError, rememberOwner } from '../offline/field-queue';
import { loadSavedProjects, saveProjects } from '../offline/me-cache';
import { useDiaryOffline } from '../diary/prefetch';
import { SyncStatus } from '../offline/SyncStatus';
import { useProjectHealthMap } from '../projects/health-model';
import { useNewVersion } from '../ux/new-version';
import { routeKeyOf, usePageTransition } from '../motion/usePageTransition';
import { useMenuIndicator } from '../motion/useMenuIndicator';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

const COLLAPSED_KEY = 'xaylap368.menu-thu-gon';
const PIN_KEY = 'xaylap368.ghim-thanh-duoi';
/** GY-0039: tối đa số mục ghim ở menu bên trái; thanh dưới điện thoại lấy các mục ghim sau cùng. */
const PIN_LIMIT = 12;
const PIN_BAR_LIMIT = 5;
const LARGE_KEY = 'xaylap368.chu-to';

/** GY-0039: ghim lưu theo từng tài khoản (nhiều người dùng chung một máy). Bản ghim cũ chung cả máy giao một lần cho
 * tài khoản đăng nhập đầu tiên rồi xóa, để không hiện sang tài khoản khác. */
const pinKeyOf = (ownerId: string | null) => (ownerId ? `${PIN_KEY}.${ownerId}` : PIN_KEY);

function readPins(ownerId: string | null): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(pinKeyOf(ownerId)) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(-PIN_LIMIT) : [];
  } catch {
    return [];
  }
}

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
  const [pins, setPins] = useState<string[]>(() => readPins(me?.id ?? null));
  const [largeText, setLargeText] = useState(() => remembered(LARGE_KEY) === '1');
  const [themeMode, setThemeMode] = useState<ThemeMode>(readThemeMode);
  const [showAll, setShowAll] = useState(false);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  // GD-23b: chuyển trang lướt vào và khung chọn menu trượt theo mục chọn (chỉ chạy khi html.co-hieu-ung).
  const mainRef = usePageTransition<HTMLElement>(routeKeyOf(route));
  const menuRef = useMenuIndicator();
  // GY-0020b: tab mở lâu ngày vẫn chạy giao diện cũ sau khi có bản mới.
  const { version: newVersion, reloadNow } = useNewVersion(routeKeyOf(route));

  // GD-15: đèn sức khỏe dự án cho ô chọn (tài khoản ngoài không có tổng quan nên không gọi). Lỗi thì không có chấm đèn.
  const lights = useProjectHealthMap(me !== null && me.taiKhoanNgoai !== true);
  // Danh sách dự án cho ô chọn và ô tìm. Lỗi mạng thì bỏ qua: khung vẫn dùng được.
  useEffect(() => {
    let cancelled = false;
    // GD-25d (góp ý GY-0010): lưu danh sách theo tài khoản; mất mạng (tải lại trang khi chế độ máy bay) thì dùng bản lưu để ô dự án
    // chọn lại đúng dự án đang làm thay vì "Chưa có dự án".
    api
      .get<ProjectOption[]>('/du-an')
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        saveProjects(list);
        setProjects(list);
      })
      .catch((error: unknown) => {
        if (cancelled || !isNetworkError(error)) return;
        const saved = loadSavedProjects<ProjectOption>();
        if (saved) setProjects(saved);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Số mục nhắc hạn cho chuông. M8-7: tài khoản ngoài không có nhắc hạn nên không gọi; chờ biết người dùng là ai rồi mới gọi.
  const external = me?.taiKhoanNgoai === true;
  const ownerId = me?.id ?? null;
  useEffect(() => {
    if (!ownerId) return;
    rememberOwner(ownerId);
    const shared = remembered(PIN_KEY);
    if (shared !== null) {
      if (remembered(pinKeyOf(ownerId)) === null) remember(pinKeyOf(ownerId), shared);
      remember(PIN_KEY, null);
    }
    setPins(readPins(ownerId));
  }, [ownerId]);
  // GD-24b: lưu sẵn danh mục form nhật ký cho lúc mất sóng; tự gửi nháp nhật ký chờ khi có mạng trở lại.
  useDiaryOffline(me, projects.map((p) => p.id));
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
  // GD-25c (góp ý GY-0007): đăng nhập tài khoản khác trên cùng trình duyệt, địa chỉ còn dự án của người trước. Đã có danh sách dự án mà
  // dự án trên địa chỉ không nằm trong đó thì không nhận làm dự án đang làm (menu sẽ dẫn tới "Không tìm thấy dự án"); chưa có danh sách
  // (đang tải, mất mạng) thì vẫn theo địa chỉ như cũ.
  const routeProject = projectOfRoute(route);
  const listed = (id: string | null) => id !== null && projects.some((p) => p.id === id);
  const routeUnlisted = routeProject !== null && projects.length > 0 && !listed(routeProject);
  useEffect(() => {
    if (routeProject && routeProject !== projectId && !routeUnlisted) setProjectId(routeProject);
    else if (projects.length > 0 && !listed(projectId)) setProjectId(routeProject && !routeUnlisted ? routeProject : projects[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeProject, routeUnlisted, projects, projectId]);
  useEffect(() => remember(WORKING_PROJECT_KEY, projectId), [projectId]);
  useEffect(() => setDrawer(false), [route]);
  useEffect(() => {
    document.documentElement.dataset.chuTo = largeText ? '1' : '';
    remember(LARGE_KEY, largeText ? '1' : null);
  }, [largeText]);

  const catalog = visibleMenu(me, projectId);
  // Issue #53 (GPT 14/12): nhóm vai trò theo dự án đang chọn — người kiêm nhiệm đứng ở dự án làm đội trưởng thì menu ngắn, thanh dưới
  // theo đội trưởng, không theo kế toán ở dự án khác.
  const family = roleFamilyAt(me, projectId);
  const flat = catalog.flatMap((group) => group.items);
  // GY-0025b: mọi vai trò trong công ty đều có menu ngắn, không chỉ giám đốc, chỉ huy, kế toán, đội trưởng.
  const short = shortMenuAt(me, projectId, flat);
  // Mục đang có số chờ (tin chưa đọc, chứng từ chờ duyệt) mà không nằm trong menu ngắn thì hiện thêm, để không bỏ sót.
  const primary = short && [...short, ...flat.filter((item) => countOf(item) && !short.some((row) => row.id === item.id))];
  // GY-0039: mục người dùng tự ghim đứng đầu "Việc của bạn" (theo thứ tự ghim); chỉ lấy mục họ đang thấy nên không đổi quyền.
  const groups = primary && !showAll ? [{ title: 'Việc của bạn', items: withPins(primary, flat, pins) }] : catalog;
  const items = flat;
  const isActive = (item: MenuItem) => item.pages.includes(route.page);
  const link = (item: MenuItem) => href(item.path(projectId));
  const canWriteDiary = me !== null && projectId !== null && canDo(me, 'NHAT_KY_LAP', projectId);
  // M13-3 (docs/49 mục 6.1): người có vai trò đội trưởng — nút thêm nhanh mở thẻ chấm công thay cho nhật ký.
  const quickTimesheet = me !== null && projectId !== null && (me.vaiTro ?? []).some((r) => r.vaiTro === 'DOI_TRUONG') && canDo(me, 'CHAM_CONG_LAP', projectId);

  const togglePin = (id: string) => {
    setPins((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id].slice(-PIN_LIMIT);
      try {
        localStorage.setItem(pinKeyOf(ownerId), JSON.stringify(next));
      } catch {
        // Không lưu được thì ghim chỉ giữ trong phiên này.
      }
      return next;
    });
  };

  const quickActions = [
    { id: 'anh', label: 'Chụp ảnh hiện trường', href: 'anh-hien-truong', show: known && !external, icon: Camera },
    { id: 'nhat-ky', label: 'Lập nhật ký', aria: 'Thêm nhanh: lập nhật ký thi công', href: projectId ? `du-an/${projectId}/nhat-ky/lap` : 'du-an', show: canWriteDiary, icon: NotebookPen },
    { id: 'nghiem-thu', label: 'Yêu cầu nghiệm thu', href: projectId ? `du-an/${projectId}/nghiem-thu/yeu-cau` : 'du-an', show: me !== null && projectId !== null && canDo(me, 'NGHIEM_THU_LAP', projectId), icon: ClipboardCheck },
    { id: 'vat-tu', label: 'Đề xuất vật tư', href: projectId ? `du-an/${projectId}/kho/de-xuat` : 'du-an', show: me !== null && projectId !== null && canDo(me, 'VAT_TU_DE_XUAT', projectId), icon: Package },
  ].filter((action) => action.show);

  const menu = (
    <nav ref={menuRef} aria-label="Chức năng chính" className="bo-cuc-menu-danh-sach">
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
                    <>
                      <a className={`bo-cuc-menu-muc${isActive(item) ? ' active' : ''}`} href={link(item)} aria-current={isActive(item) ? 'page' : undefined} title={item.needsProject && !projectId ? `${item.label}: chọn dự án trước` : item.label}>
                        <Icon aria-hidden="true" />
                        <span className="bo-cuc-menu-chu">{item.label}</span>
                        {countOf(item) ? (
                          <span className="bo-cuc-menu-so" aria-label={item.countKey === 'tin-nhan' ? `${countOf(item)} tin chưa đọc` : `${countOf(item)} mục`}>
                            {countOf(item)! > 99 ? '99+' : countOf(item)}
                          </span>
                        ) : null}
                      </a>
                      {!external && item.id !== 'ho-so-chung' && (
                        <button type="button" className="bo-cuc-nut-bieu-tuong" aria-pressed={pins.includes(item.id)} aria-label={pins.includes(item.id) ? `Bỏ ghim ${item.label}` : `Ghim ${item.label}`} title={pins.includes(item.id) ? 'Bỏ ghim' : 'Ghim lên đầu Việc của bạn'} onClick={() => togglePin(item.id)}>
                          <Pin aria-hidden="true" />
                        </button>
                      )}
                    </>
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
        {primary && (
          <button type="button" className="bo-cuc-menu-muc bo-cuc-menu-nut" aria-pressed={showAll} onClick={() => setShowAll((value) => !value)}>
            <Ellipsis aria-hidden="true" />
            <span className="bo-cuc-menu-chu">{showAll ? 'Chỉ hiện việc của bạn' : 'Tất cả chức năng'}</span>
          </button>
        )}
        {/* UX-A: ba tiện ích gom thành một hàng biểu tượng nhỏ (có tên khi rê chuột và với trình đọc màn hình) để menu có chỗ. */}
        {!external && (
          <div className="bo-cuc-menu-tien-ich" role="group" aria-label="Tiện ích">
            <button type="button" aria-pressed={largeText} aria-label="Chữ to" title="Chữ to" onClick={() => setLargeText((value) => !value)}>
              <ALargeSmall aria-hidden="true" />
            </button>
            <button type="button" aria-label="Chữ viết tắt" title="Chữ viết tắt" onClick={() => setGlossaryOpen(true)}>
              <BookOpen aria-hidden="true" />
            </button>
            <button type="button" aria-label="Hướng dẫn" title="Hướng dẫn" onClick={() => openOnboarding()}>
              <CircleHelp aria-hidden="true" />
            </button>
          </div>
        )}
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
            {/* GD-25c: trang đang mở thuộc dự án không có trong danh sách: ô hiện "Chọn dự án" (không giả vờ đang ở dự án đầu danh sách),
                để chọn bất kỳ dự án nào cũng chuyển trang. */}
            <select
              value={routeUnlisted ? '' : (projectId ?? '')}
              onChange={(e) => {
                const id = e.target.value || null;
                setProjectId(id);
                // M26-2: đang ở Hôm nay thì đổi dự án để nút làm nhanh đổi theo, không rời trang.
                if (id && route.page !== 'hom-nay') go(`du-an/${id}`);
              }}
            >
              {projects.length === 0 && <option value="">Chưa có dự án</option>}
              {routeUnlisted && <option value="" disabled>Chọn dự án</option>}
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
            <a className="ui-chon-du-an-den" href={href(`du-an/${projectId}`)}>
              <HealthDot mau={lights.get(projectId)!.tong.mau} compact label="Sức khỏe dự án đang chọn" />
            </a>
          )}
          <GlobalSearch projects={projects} projectId={projectId} items={items} go={go} me={me} />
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
          {/* GD-16: đổi sáng / tối, nhớ trên máy này. */}
          <button
            type="button"
            className="bo-cuc-chuong bo-cuc-doi-giao-dien"
            aria-pressed={themeMode === 'toi'}
            aria-label={themeMode === 'toi' ? 'Chuyển sang nền sáng' : 'Chuyển sang nền tối'}
            title={themeMode === 'toi' ? 'Nền sáng' : 'Nền tối'}
            onClick={() => {
              const next: ThemeMode = themeMode === 'toi' ? 'sang' : 'toi';
              saveThemeMode(next);
              setThemeMode(next);
            }}
          >
            {themeMode === 'toi' ? <Sun aria-hidden="true" width={22} height={22} /> : <Moon aria-hidden="true" width={22} height={22} />}
          </button>
          <div className="bo-cuc-nguoi-dung">
            <span className="bo-cuc-nguoi-dung-chu">
              {/* M8-7: bấm tên để mở trang tài khoản (tự đổi mật khẩu). */}
              <a href={href('tai-khoan')} title="Tài khoản của tôi, đổi mật khẩu">
                <strong>{me?.hoTen}</strong>
              </a>
              <small>{roleText(me)}</small>
            </span>
            <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" onClick={onLogout} title="Đăng xuất">
              <LogOut aria-hidden="true" width={16} height={16} />
              <span className="bo-cuc-nut-chu">Đăng xuất</span>
            </button>
          </div>
        </header>

        {newVersion && (
          <div className="bo-cuc-ban-moi ui-khong-in" role="status">
            <span>Phần mềm vừa có bản mới. Đang nhập dở thì lưu trước rồi tải lại.</span>
            <button type="button" className="ui-nut ui-nut-phu ui-nut-nho" onClick={reloadNow}>Tải lại</button>
          </div>
        )}
        <main ref={mainRef} className="khung bo-cuc-noi-dung">
          <WorkingProjectContext.Provider value={projectId}>
            {/* GD-18: thẻ làm quen chỉ hiện ở trang Hôm nay, không đẩy nội dung các trang khác xuống. */}
            {route.page === 'hom-nay' && <Onboarding me={me} />}
            {children}
          </WorkingProjectContext.Provider>
        </main>
        {footer && <footer className="khung bo-cuc-chan ui-khong-in">{footer}</footer>}
      </div>

      {quickActions.length > 0 && route.page !== 'lap-nhat-ky' && route.page !== 'lap-cham-cong' && (
        <div className="ux-them-nhanh bo-cuc-chi-dien-thoai ui-khong-in">
          <div className={quickOpen ? 'ux-them-menu' : 'ux-them-menu ux-an'} role="group" aria-label="Việc làm nhanh">
            {quickTimesheet && (
              <a href={href(`du-an/${projectId}/cham-cong/lap`)}>Chấm công hôm nay</a>
            )}
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <a key={action.id} href={href(action.href)} aria-label={'aria' in action && action.aria ? action.aria : action.label}>
                  <Icon aria-hidden="true" />
                  {action.label}
                </a>
              );
            })}
          </div>
          <button type="button" className="ux-them-nut" aria-expanded={quickOpen} aria-label="Mở việc làm nhanh" onClick={() => setQuickOpen((value) => !value)}>
            <Plus aria-hidden="true" />
          </button>
        </div>
      )}
      {canUseAssistant(me) && <AssistantDrawer />}
      {/* M33-1 (docs/68 mục 6.1): nút Góp ý nổi ở mọi trang của người trong công ty. Tài khoản ngoài chưa mở (máy chủ cũng chặn). */}
      {known && !external && <FeedbackButton routeKey={route.page} />}
      <Dialog open={glossaryOpen} title="Chữ viết tắt" onClose={() => setGlossaryOpen(false)}>
        <ul className="ui-ds-gon" aria-label="Bảng chữ viết tắt">
          {GLOSSARY.map((term) => (
            <li key={term.ma}>
              <strong>{term.ten} ({term.ma})</strong>
              <p className="ui-chu-phu">{term.giaiThich}</p>
            </li>
          ))}
        </ul>
      </Dialog>
      <nav className="bo-cuc-thanh-duoi bo-cuc-chi-dien-thoai ui-khong-in" aria-label="Chức năng chính trên điện thoại">
        {mobileBarItems(items, { preferIds: family ? ROLE_MOBILE_IDS[family] : undefined, pins: pins.slice(-PIN_BAR_LIMIT), me }).map((item) => {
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
