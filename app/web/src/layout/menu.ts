// GD-1 (docs/60 mục 3): danh mục thanh menu — nhóm theo phân hệ, hiện theo quyền của người dùng. Đây là cấu hình một chỗ:
// thêm màn hình mới thì thêm (hoặc bỏ cờ `soon`) ở đây. Quyền chỉ để ẩn bớt mục cho gọn; máy chủ vẫn là nơi quyết định.
import type { LucideIcon } from 'lucide-react';
import { Activity, Radar, Award, Banknote, Gauge, Percent, BarChart3, Gavel, Bell, Container, Factory, Route as RouteIcon, BookOpenCheck, Building2, ListChecks, ChartGantt, ClipboardClock, ClipboardList, Truck, CalendarRange, CalendarDays, Columns3, Coins, ClipboardCheck, FileDiff, FileSpreadsheet, FileText, FolderCheck, FolderTree, LayoutDashboard, MessageCircle, MessagesSquare, NotebookPen, Camera, Package, Repeat, Settings, ShieldAlert, ShieldCheck, SlidersHorizontal, Sun, Target, TrendingUp, UsersRound, FileSignature, Archive, UserCog, CalendarCheck, CalendarOff, UserRound, Scale, ArrowRightLeft, GraduationCap, HardHat, FileSearch, BadgeCheck, Wrench, Construction, Landmark, Mail, PieChart, Receipt, Wallet, Waypoints, Box, Orbit, Handshake, QrCode, Images, Plane } from 'lucide-react';
import { ACCOUNTING_MENU_PERMISSIONS } from '../accounting/model';
import { PAYROLL_MENU_PERMISSIONS } from '../hr/payroll';
import { CAPABILITY_MENU_PERMISSIONS } from '../bidding/capability-model';
import { BID_MENU_PERMISSIONS } from '../bidding/model';
import { ADMIN_MENU_PERMISSIONS, visibleAdminTabs } from '../admin/model';
import { CATALOG_MENU_PERMISSIONS } from '../output/catalog-model';
import { canDo, type Me } from '../components/common';
import type { Route } from '../router';
import { CAMERA_MENU_PERMISSIONS } from '../camera/model';
import { CHAT_MENU_PERMISSIONS } from '../chat/model';
import { MACHINE_MENU_PERMISSIONS } from '../machines/model';
import { KPI_MENU_PERMISSIONS } from '../kpi/model';
import { HAUL_MENU_PERMISSIONS, MIXING_MENU_PERMISSIONS } from '../mixing/model';
import { STOCK_MENU_PERMISSIONS } from '../stock/model';
import { TOOL_MENU_PERMISSIONS } from '../tools/model';
import { HR_MENU_PERMISSIONS } from '../hr/model';
import { TRAINING_MENU_PERMISSIONS } from '../hr/training';
import { CORRESPONDENCE_MENU_PERMISSIONS } from '../correspondence/model';

export interface MenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  /** Đường dẫn (không gồm dấu #). Mục theo dự án nhận mã dự án đang chọn. */
  path: (projectId: string | null) => string;
  /** Các trang thuộc mục này (để tô mục đang mở). */
  pages: Route['page'][];
  /** Cần chọn dự án trước. */
  needsProject?: boolean;
  /** Chỉ hiện khi người dùng có ít nhất một trong các quyền này (ở bất kỳ dự án nào). */
  anyPermission?: string[];
  /**
   * KT-VT (issue #53): `anyPermission` phải là quyền toàn công ty (vai trò gán không theo dự án), vì máy chủ chỉ mở danh sách cho
   * quyền toàn công ty (hợp đồng lao động, bảng lương). Người có quyền đó chỉ ở một dự án không thấy mục; phần của riêng họ xem ở
   * trang "Của tôi".
   */
  companyOnly?: boolean;
  /**
   * KT-VT-4 (issue #53): điều kiện thêm sau `anyPermission`. Mục chỉ hiện khi trang đích có ít nhất một phần mở được với người này
   * (ví dụ Quản trị: phải còn ít nhất một thẻ trong `visibleAdminTabs`). Chỉ để ẩn hiện; máy chủ vẫn là nơi quyết định.
   */
  canOpen?: (me: Me) => boolean;
  /**
   * M8-5: vai trò NGOÀI được thấy mục này. Tài khoản ngoài chỉ thấy các mục có khai báo ở đây cho vai trò của mình (đóng theo
   * mặc định, giống máy chủ: mục mới thêm sau này tự ẩn với tài khoản ngoài cho đến khi có người chủ động mở).
   */
  externalRoles?: string[];
  /** M8-11: mục chỉ dành cho tài khoản ngoài (trang rút gọn của nhà cung cấp) — người trong công ty không thấy. */
  externalOnly?: boolean;
  /** Phân hệ chưa có màn hình: hiện mờ kèm nhãn "Sắp có", không bấm được. */
  soon?: boolean;
  /** Có ở thanh dưới của điện thoại. */
  mobile?: boolean;
  /** Tên ngắn ở thanh dưới của điện thoại (mặc định dùng `label`). */
  mobileLabel?: string;
  /**
   * QV-2 (11/12/2026): chỉ tự đưa lên thanh dưới khi người dùng có một trong các quyền này; menu bên vẫn theo `anyPermission`.
   * Mục người dùng tự ghim thì vẫn lên thanh dưới.
   */
  mobileAnyPermission?: string[];
  /** M14-3, M29-6: mục có số đếm bên cạnh (khung bố cục lấy số từ máy chủ theo khóa này). */
  countKey?: 'cho-toi-duyet' | 'tin-nhan';
}

export interface MenuGroup {
  title: string;
  items: MenuItem[];
}

const project = (suffix: string) => (projectId: string | null) => (projectId ? `du-an/${projectId}${suffix}` : 'du-an');

// M8-5: phần việc máy chủ mở cho tài khoản ngoài (M8-2, M8-4, M8-6): bên giám sát xem nhật ký, nghiệm thu, đề trình, tồn tại;
// thầu phụ xem hợp đồng của mình và (khi dự án bật) tồn tại được giao; tư vấn giám sát xem hợp đồng khi dự án bật.
// M8-7: thầu phụ xem tồn tại ngay ở trang dự án rút gọn nên không cần mục "Đề trình, tồn tại" (trang đó dành cho bên giám sát).
const EXTERNAL_SUPERVISION = ['TU_VAN_GIAM_SAT', 'CHU_DAU_TU'];
const EXTERNAL_ALL = [...EXTERNAL_SUPERVISION, 'THAU_PHU'];

export const MENU: MenuGroup[] = [
  {
    title: 'Chung',
    items: [
      // M26-2 (docs/58 mục C.5 số 1): mục đầu nhóm Chung. Điện thoại: ô đầu thanh dưới thay "Dự án"
      // (Dự án mở từ nút "Thêm"). Ghi chú cho luồng A cập nhật docs/60 mục 7 nằm ở GROK-BAO-CAO.md
      // (Làn C không sửa docs/60). Tài khoản ngoài không thấy mục này.
      { id: 'hom-nay', label: 'Hôm nay', icon: Sun, path: () => 'hom-nay', pages: ['hom-nay'], mobile: true },
      // TQ-1: tổng quan lãnh đạo — ai cũng mở được, mỗi người chỉ thấy số của dự án và phần việc mình được xem (máy chủ lọc).
      // M22-3 (docs/55 mục 6.1): trung tâm điều hành — ngay trên Tổng quan, chỉ hiện với DIEU_HANH_XEM (máy chủ vẫn quyết); tài khoản ngoài
      // không thấy. Trên điện thoại mở từ nút "Thêm".
      { id: 'dieu-hanh', label: 'Điều hành', icon: Radar, path: () => 'dieu-hanh', pages: ['dieu-hanh'], anyPermission: ['DIEU_HANH_XEM'] },
      { id: 'tong-quan', label: 'Tổng quan', icon: LayoutDashboard, path: () => 'tong-quan', pages: ['tong-quan', 'cong-no-qua-han'] },
      { id: 'du-an', label: 'Dự án', icon: Building2, path: () => 'du-an', pages: ['du-an', 'chi-tiet-du-an', 'du-an-mau', 'chi-tiet-du-an-mau', 'tao-tu-mau'], externalRoles: EXTERNAL_ALL },
      // M8-11 (docs/58 mục G.3): trang rút gọn của nhà cung cấp — chỉ tài khoản ngoài vai trò NHA_CUNG_CAP thấy.
      { id: 'bao-gia-ncc', label: 'Báo giá', icon: Receipt, path: () => 'nha-cung-cap/bao-gia', pages: ['bao-gia-ncc'], mobile: true, externalRoles: ['NHA_CUNG_CAP'], externalOnly: true },
      { id: 'don-mua-ncc', label: 'Đơn mua', icon: Truck, path: () => 'nha-cung-cap/don-mua', pages: ['don-mua-ncc'], mobile: true, externalRoles: ['NHA_CUNG_CAP'], externalOnly: true },
      // M14-3 (docs/51 mục M14.6): chứng từ đang chờ đúng tôi duyệt (kể cả duyệt thay theo ủy quyền), có số đếm. Mọi tài khoản nội bộ đều
      // mở được (ai không có gì chờ thì danh sách trống); tài khoản ngoài không có. Trên điện thoại mở từ nút "Thêm".
      // M14-3b: trang Ủy quyền và Hạn mức duyệt là thẻ của cùng mục này.
      // M19-9 (docs/52 mục 6.7): công, phép, đơn nghỉ, phiếu lương, hợp đồng, chứng chỉ, đào tạo của chính mình — mọi tài khoản nội bộ
      // (ai chưa nối hồ sơ nhân viên thì trang báo chưa nối). Trên điện thoại mở từ nút "Thêm".
      { id: 'cua-toi', label: 'Của tôi', icon: UserRound, path: () => 'cua-toi', pages: ['cua-toi'] },
      { id: 'cho-toi-duyet', label: 'Chờ tôi duyệt', icon: ListChecks, path: () => 'cho-toi-duyet', pages: ['cho-toi-duyet', 'uy-quyen', 'han-muc'], countKey: 'cho-toi-duyet' },
      // M25-5 (docs/58 mục B.7): báo cáo dựng sẵn theo danh mục (nhóm Chung, không bắt buộc chọn dự án; tài khoản ngoài không thấy).
      { id: 'bao-cao', label: 'Báo cáo', icon: PieChart, path: () => 'bao-cao', pages: ['bao-cao'] },
    ],
  },
  {
    // M20-3 (docs/53 mục 6, 10): không cần chọn dự án. Không đặt lên thanh dưới điện thoại — mở từ nút "Thêm"
    // và từ biểu tượng "Việc của tôi" trên thanh trên. Quyền chỉ để ẩn mục; máy chủ vẫn từ chối.
    title: 'Công việc',
    items: [
      { id: 'viec-cua-toi', label: 'Việc của tôi', icon: ClipboardList, path: () => 'cong-viec', pages: ['viec-cua-toi', 'giao-viec', 'chi-tiet-viec'], anyPermission: ['GIAO_VIEC'] },
      { id: 'bang-viec', label: 'Bảng việc', icon: Columns3, path: () => 'cong-viec/bang', pages: ['bang-viec'], anyPermission: ['GIAO_VIEC'] },
      // M30-7 (docs/63 mục 6.3, 6.4): khối lượng việc (người × ngày) và chuyển giao việc hàng loạt. Ai xem được ai do máy chủ quyết định.
      { id: 'khoi-luong-viec', label: 'Khối lượng việc', icon: Scale, path: () => 'cong-viec/khoi-luong', pages: ['khoi-luong-viec'], anyPermission: ['GIAO_VIEC'] },
      { id: 'chuyen-giao-viec', label: 'Chuyển giao việc', icon: ArrowRightLeft, path: () => 'cong-viec/chuyen-giao', pages: ['chuyen-giao-viec'], anyPermission: ['GIAO_VIEC'] },
      // M30-10 (docs/63 mục 6.6): cuộc họp trong nhóm Công việc. Tài khoản ngoài không thấy (không khai báo externalRoles).
      // M30-12 (docs/63 mục 6.5): lịch tháng/tuần/ngày của tôi, đơn vị, dự án. Tài khoản ngoài không thấy.
      { id: 'lich', label: 'Lịch', icon: CalendarDays, path: () => 'cong-viec/lich', pages: ['lich'], anyPermission: ['GIAO_VIEC', 'CUOC_HOP_LAP', 'CUOC_HOP_XEM_TOAN_CONG_TY'] },
      { id: 'cuoc-hop', label: 'Cuộc họp', icon: CalendarRange, path: () => 'cuoc-hop', pages: ['cuoc-hop', 'lap-cuoc-hop', 'sua-cuoc-hop', 'chi-tiet-cuoc-hop'], anyPermission: ['CUOC_HOP_LAP', 'CUOC_HOP_XEM_TOAN_CONG_TY'] },
      { id: 'viec-dinh-ky', label: 'Việc định kỳ', icon: Repeat, path: () => 'cong-viec/dinh-ky', pages: ['viec-dinh-ky', 'mau-viec'], anyPermission: ['GIAO_VIEC'] },
      // M20-5 (docs/53 mục 6.2): báo cáo định kỳ trong nhóm Công việc, không cần chọn dự án; tài khoản ngoài bị chặn.
      { id: 'bao-cao-dinh-ky', label: 'Báo cáo định kỳ', icon: FileSpreadsheet, path: () => 'bao-cao-dinh-ky', pages: ['bao-cao-dinh-ky', 'chi-tiet-bao-cao-dinh-ky', 'mau-bao-cao-dinh-ky'], anyPermission: ['GIAO_VIEC'] },
      { id: 'cau-hinh-giao-viec', label: 'Cấu hình giao việc', icon: SlidersHorizontal, path: () => 'cong-viec/cau-hinh', pages: ['cau-hinh-giao-viec'], anyPermission: ['GIAO_VIEC_XEM_TOAN_CONG_TY'] },
    ],
  },
  {
    // M19-8 (docs/52 mục 6.1, 6.2, 6.8): nhóm Nhân sự — toàn công ty, không cần chọn dự án; hiện theo quyền (máy chủ vẫn quyết định:
    // người không xem hồ sơ toàn công ty chỉ nhận hồ sơ của mình). Trên điện thoại mở từ nút "Thêm". Trang "Của tôi" là việc M19-9.
    title: 'Nhân sự',
    items: [
      { id: 'nhan-su', label: 'Nhân viên', icon: UsersRound, path: () => 'nhan-su', pages: ['nhan-su', 'nhan-vien', 'lap-nhan-vien', 'sua-nhan-vien'], anyPermission: HR_MENU_PERMISSIONS },
      // KT-VT (issue #53): danh sách hợp đồng chỉ mở cho quyền toàn công ty (personnel/labor-contracts.controller.ts canViewAll).
      { id: 'hop-dong-lao-dong', label: 'Hợp đồng lao động', icon: FileSignature, path: () => 'nhan-su/hop-dong', pages: ['hop-dong-lao-dong', 'lap-hop-dong-ld'], anyPermission: HR_MENU_PERMISSIONS, companyOnly: true },
      // M19-9 (docs/52 mục 6.3, 6.4): chấm công văn phòng (người chấm toàn công ty, chỉ huy trưởng chấm ban chỉ huy dự án mình, người chốt,
      // người xem hồ sơ); đơn nghỉ (người duyệt nghỉ, người chấm, người xem). Quản lý trực tiếp không có quyền riêng vào từ trang Của tôi.
      { id: 'cham-cong-vp', label: 'Chấm công văn phòng', icon: CalendarCheck, path: () => 'nhan-su/cham-cong', pages: ['cham-cong-vp'], anyPermission: ['CHAM_CONG_VP_LAP', 'CHAM_CONG_VP_DUYET', 'NHAN_SU_HO_SO_XEM'] },
      { id: 'don-nghi', label: 'Đơn nghỉ', icon: CalendarOff, path: () => 'nhan-su/don-nghi', pages: ['don-nghi'], anyPermission: ['NGHI_PHEP_DUYET', 'CHAM_CONG_VP_LAP', 'CHAM_CONG_VP_DUYET', 'NHAN_SU_HO_SO_XEM'] },
      // M19-10 (docs/52 mục 6.5): bảng lương (kỳ lương, tạm ứng, thành phần) — người xem, lập, chốt lương toàn công ty.
      { id: 'bang-luong', label: 'Bảng lương', icon: Wallet, path: () => 'nhan-su/luong', pages: ['bang-luong', 'ky-luong', 'tam-ung-luong', 'thanh-phan-luong'], anyPermission: PAYROLL_MENU_PERMISSIONS, companyOnly: true }, // KT-VT (issue #53): khớp payrollRights().vao
      // M19-11 (docs/52 mục 6.6): năng lực và đào tạo — người cấu hình, người đào tạo (gồm chỉ huy trưởng theo dự án), người xem hồ sơ,
      // người đánh giá năng lực.
      { id: 'nang-luc-dao-tao', label: 'Năng lực và đào tạo', icon: GraduationCap, path: () => 'nhan-su/nang-luc', pages: ['nang-luc-dao-tao', 'buoi-dao-tao'], anyPermission: TRAINING_MENU_PERMISSIONS },
      { id: 'cau-hinh-nhan-su', label: 'Cấu hình nhân sự', icon: UserCog, path: () => 'nhan-su/cau-hinh', pages: ['cau-hinh-nhan-su'], anyPermission: ['NHAN_SU_CAU_HINH'] },
    ],
  },
  {
    title: 'Thi công',
    items: [
      { id: 'nhat-ky', label: 'Nhật ký', icon: NotebookPen, path: project('/nhat-ky'), pages: ['nhat-ky-du-an', 'lap-nhat-ky', 'nhat-ky', 'dinh-chinh-nhat-ky'], needsProject: true, mobile: true, externalRoles: EXTERNAL_SUPERVISION },
      { id: 'nghiem-thu', label: 'Nghiệm thu', icon: ClipboardCheck, path: project('/nghiem-thu'), pages: ['nghiem-thu-du-an', 'lap-nghiem-thu', 'nghiem-thu', 'sua-nghiem-thu'], needsProject: true, mobile: true, externalRoles: EXTERNAL_SUPERVISION },
      // docs/72: hồ sơ thông minh — không đưa lên thanh dưới điện thoại để khỏi đẩy Nghiệm thu ra khỏi năm ô.
      { id: 'ho-so-thong-minh', label: 'Hồ sơ thông minh', icon: ListChecks, path: project('/ho-so-thong-minh'), pages: ['ho-so-thong-minh'], needsProject: true },
      // M12-4 (docs/48 mục 6.1): tiến độ thi công của dự án đang chọn — cây công việc, Gantt, % thực tế so với kế hoạch. Ai xem được
      // dự án thì xem được (không có số tiền); tài khoản ngoài chưa được mở (M12-12). Trên điện thoại mở từ nút "Thêm".
      // M13-3 (docs/49 mục 6.1): chấm công của dự án đang chọn — người lập, duyệt, xem chấm công thấy; trên điện thoại mở từ nút
      // "Thêm" (đội trưởng có nút thêm nhanh mở thẻ chấm công).
      { id: 'cham-cong', label: 'Chấm công', icon: ClipboardClock, path: project('/cham-cong'), pages: ['cham-cong-du-an', 'lap-cham-cong', 'cham-cong', 'dinh-chinh-cham-cong'], needsProject: true, anyPermission: ['CHAM_CONG_LAP', 'CHAM_CONG_DUYET', 'CHAM_CONG_XEM'] },
      // M23-9 (docs/56 mục 6.1): trang An toàn của dự án (tổng quan, họp đầu ca, kiểm tra, môi trường, tài liệu) — người xem an toàn của dự án.
      // M31-5 (docs/64 mục 6.1): trang Chất lượng của dự án (hồ sơ hạng mục, kế hoạch kiểm tra) — người xem chất lượng của dự án.
      { id: 'chat-luong', label: 'Chất lượng', icon: BadgeCheck, path: project('/chat-luong'), pages: ['chat-luong'], needsProject: true, anyPermission: ['CHAT_LUONG_XEM'] },
      { id: 'an-toan', label: 'An toàn', icon: ShieldCheck, path: project('/an-toan'), pages: ['an-toan'], needsProject: true, anyPermission: ['AN_TOAN_XEM'] },
      // M23-8 (docs/56 mục 6.2): an toàn trên điện thoại (họp đầu ca, báo sự cố, phiếu kiểm tra, giấy phép, quét thẻ) — người lập họp,
      // báo sự cố, kiểm tra hoặc xem an toàn. Mục menu "An toàn" đầy đủ trên máy tính là việc M23-9. Trên điện thoại mở từ "Thêm".
      { id: 'an-toan-hien-truong', label: 'An toàn hiện trường', icon: HardHat, path: project('/an-toan-hien-truong'), pages: ['an-toan-hien-truong'], needsProject: true, anyPermission: ['HOP_AN_TOAN_LAP', 'SU_CO_BAO', 'KIEM_TRA_AN_TOAN_LAP', 'AN_TOAN_XEM'] },
      // M13-7 (docs/49 mục 6.2): máy thi công toàn công ty — không cần chọn dự án; hiện với người có một trong các quyền xem danh mục
      // máy (chấm công, nhân công, đơn giá nội bộ, máy, sửa chữa, điều phối). Trên điện thoại mở từ nút "Thêm".
      { id: 'may-thi-cong', label: 'Máy thi công', icon: Construction, path: () => 'may-thi-cong', pages: ['may-thi-cong', 'may', 'lenh-sua-chua', 'thue-may'], anyPermission: MACHINE_MENU_PERMISSIONS },
      // M13-8b (docs/49 mục 6.4): bảng điều phối máy, tổ đội — người điều phối máy (DIEU_PHOI_SUA) và người điều động tổ đội
      // (NHAN_CONG_DANH_MUC_SUA); không cần chọn dự án. Trên điện thoại mở từ "Thêm".
      { id: 'dieu-phoi', label: 'Điều phối', icon: Waypoints, path: () => 'dieu-phoi', pages: ['dieu-phoi'], anyPermission: ['DIEU_PHOI_SUA', 'NHAN_CONG_DANH_MUC_SUA'] },
      // M16-4 (docs/51 mục M16.6): trạm trộn toàn công ty (không cần chọn dự án) — người có quyền xem, ghi trạm trộn hoặc sửa cấp phối.
      { id: 'tram-tron', label: 'Trạm trộn', icon: Factory, path: () => 'tram-tron', pages: ['tram-tron'], anyPermission: MIXING_MENU_PERMISSIONS },
      // M16-4: điện thoại công trường — vé giao đang đến dự án đang chọn, xác nhận nhận và loại (người có TRAM_TRON_NHAN).
      { id: 'nhan-ve', label: 'Nhận vé giao', icon: Container, path: project('/nhan-ve'), pages: ['nhan-ve'], needsProject: true, anyPermission: ['TRAM_TRON_NHAN'] },
      // M16-4: chuyến xe, bảng kê xe thuê, địa điểm – tuyến, nhiên liệu (người ghi hoặc xác nhận chuyến xe). Trên điện thoại mở từ "Thêm".
      { id: 'chuyen-xe', label: 'Chuyến xe', icon: RouteIcon, path: () => 'chuyen-xe', pages: ['chuyen-xe'], anyPermission: HAUL_MENU_PERMISSIONS },
      { id: 'tien-do', label: 'Tiến độ', icon: ChartGantt, path: project('/tien-do'), pages: ['tien-do-du-an', 'ke-hoach-ky-du-an', 'nhap-tien-do'], needsProject: true },
      // SX-10 (docs/73): báo cáo tuần nhanh trên điện thoại — điền khối lượng theo hạng mục, tự cộng kế hoạch so với thực tế và ước tính ngày xong.
      // Ai xem được dự án thì thấy (máy chủ kiểm quyền sửa theo NHAT_KY_LAP / TIEN_DO_SUA); không đặt lên thanh dưới điện thoại (mở từ "Thêm").
      { id: 'bao-cao-tuan-nhanh', label: 'Báo cáo tuần nhanh', icon: CalendarCheck, path: project('/bao-cao-tuan-nhanh'), pages: ['bao-cao-tuan-nhanh'], needsProject: true },
      // M21-9 (docs/54 mục 6.1): sản lượng của dự án đang chọn — kế hoạch – thực hiện, kế hoạch, giá thành ngày. Ai xem được dự án thì
      // xem được (giá trị đồng che ở máy chủ theo SAN_LUONG_XEM, tiền giá thành theo CHI_PHI_XEM). Trên điện thoại mở từ nút "Thêm".
      { id: 'san-luong', label: 'Sản lượng', icon: BarChart3, path: project('/san-luong'), pages: ['san-luong-du-an'], needsProject: true },
      // M21-10b (docs/54 mục 6.3): năng suất – danh mục toàn công ty (loại công việc, gắn dòng BOQ, định mức hao phí nội bộ, thư viện bộ số
      // liệu tham khảo); không cần chọn dự án; hiện với người có NANG_SUAT_SUA hoặc NANG_SUAT_DUYET; trên điện thoại mở từ nút "Thêm".
      { id: 'nang-suat-danh-muc', label: 'Năng suất – danh mục', icon: Gauge, path: () => 'nang-suat', pages: ['nang-suat-danh-muc'], anyPermission: CATALOG_MENU_PERMISSIONS },
      // M9-5: tồn kho, nhập xuất, đề xuất, định mức, đơn mua, đối chiếu ba chiều, công nợ nhà cung cấp của dự án đang chọn. Hiện với
      // người có ít nhất một quyền về kho, đề xuất, đơn mua hoặc công nợ nhà cung cấp; có ở thanh dưới của điện thoại (docs/60 mục 3).
      { id: 'vat-tu-kho', label: 'Vật tư kho', icon: Package, path: project('/kho'), pages: ['kho-du-an', 'phieu-kho'], needsProject: true, anyPermission: STOCK_MENU_PERMISSIONS, mobile: true, mobileLabel: 'Kho', mobileAnyPermission: ['KHO_XEM'] },
      { id: 'hoa-don-dien-tu', label: 'Hóa đơn điện tử', icon: FileSpreadsheet, path: project('/hoa-don-dien-tu'), pages: ['hoa-don-dien-tu'], needsProject: true, anyPermission: ['CONG_NO_NCC_XEM', 'CONG_NO_NCC_SUA'] },
      // M31-12 (docs/64 mục 6.5): công cụ dụng cụ của dự án đang chọn (Đang ở đâu, phiếu, kiểm kê, biên bản, hiệu chuẩn, danh mục, giá trị); luồng A chọn mục menu riêng trong nhóm Vật tư kho. "Đồ tôi đang giữ" mở từ nút ở đầu trang. Trên điện thoại mở từ "Thêm".
      { id: 'cong-cu', label: 'Công cụ dụng cụ', icon: Wrench, path: project('/cong-cu'), pages: ['cong-cu', 'cong-cu-cua-toi'], needsProject: true, anyPermission: TOOL_MENU_PERMISSIONS },
      // M10-2: đề trình hồ sơ, hỏi đáp kỹ thuật, tồn tại hiện trường của dự án đang chọn. Ai xem được dự án thì xem được; trên điện
      // thoại mở từ nút "Thêm" (thanh dưới đã đủ năm mục).
      { id: 'hien-truong', label: 'Đề trình, tồn tại', icon: MessagesSquare, path: project('/hien-truong'), pages: ['hien-truong-du-an'], needsProject: true, externalRoles: EXTERNAL_SUPERVISION },
      // VC-5 (docs/74): bảng điều hành hồ sơ kỹ thuật — tồn tại, RFI, đề trình theo trạng thái, đơn vị, hạng mục/lý trình, quá hạn, xu hướng tuần.
      // Không bắt buộc chọn dự án (xem toàn bộ dự án trong phạm vi hoặc lọc một dự án trên trang); tài khoản ngoài không thấy.
      { id: 'dieu-hanh-ky-thuat', label: 'Điều hành kỹ thuật', icon: Activity, path: () => 'bang-dieu-hanh-ky-thuat', pages: ['bang-dieu-hanh-ky-thuat'], anyPermission: ['DU_AN_XEM'] },
      // M24-6 (docs/57 mục 6.1): camera của dự án đang chọn — người có CAMERA_XEM; không đặt lên thanh dưới điện thoại (mở từ "Thêm"); tài khoản ngoài không thấy.
      { id: 'camera', label: 'Camera', icon: Camera, path: project('/camera'), pages: ['camera-du-an'], needsProject: true, anyPermission: CAMERA_MENU_PERMISSIONS },
      // M27-2 (docs/58 mục F.6 số 1): kho hồ sơ theo cây thư mục của dự án đang chọn. Ai xem được dự án thì xem được.
      // Mục "Hồ sơ hoàn thành" giữ nguyên. Không đặt lên thanh dưới (đã đủ năm mục) — mở từ nút "Thêm".
      // Tài khoản ngoài chưa mở (M8-11). Ghi chú cho luồng A cập nhật docs/60 nằm ở GROK-BAO-CAO.md (Làn C không sửa docs/60).
      { id: 'kho-ho-so', label: 'Hồ sơ dự án', icon: FolderTree, path: project('/kho-ho-so'), pages: ['kho-ho-so-du-an'], needsProject: true },
      // M6-3: hồ sơ hoàn thành, hồ sơ vật liệu, bản vẽ của dự án đang chọn. Ai xem được dự án thì xem được (không có đơn giá);
      // trên điện thoại mở từ nút "Thêm".
      { id: 'ho-so', label: 'Hồ sơ hoàn thành', icon: FolderCheck, path: project('/ho-so'), pages: ['ho-so-du-an'], needsProject: true },
      { id: 'mo-hinh', label: 'Mô hình BIM', icon: Box, path: project('/mo-hinh'), pages: ['mo-hinh-du-an', 'mo-hinh'], needsProject: true },
      { id: 'anh-360', label: 'Ảnh 360', icon: Orbit, path: project('/anh-360'), pages: ['anh-360-du-an'], needsProject: true },
      // SX-11 (docs/73): ảnh flycam, ảnh toàn tuyến theo đợt, gắn lý trình và ngày, so hai đợt. Ai xem được dự án thì xem; sửa cần BAN_VE_SUA hoặc TIEN_DO_SUA.
      { id: 'anh-tuyen', label: 'Ảnh flycam, toàn tuyến', icon: Plane, path: project('/anh-tuyen'), pages: ['anh-tuyen-du-an'], needsProject: true },
      // docs/73 SX-4: tem QR trụ, nhịp, lý trình. Ai xem được dự án thì quét được; lập tem kiểm ở trang và ở máy chủ.
      { id: 'tem-vi-tri', label: 'Tem vị trí', icon: QrCode, path: project('/tem-vi-tri'), pages: ['tem-vi-tri'], needsProject: true },
      // SX-5b (docs/73 mục SX-5): album ảnh chia sẻ — ai xem được dự án thì xem album; nút lập, chia sẻ chỉ hiện khi máy chủ báo được quản lý.
      // Tài khoản ngoài không thấy mục này; chủ đầu tư, tư vấn giám sát có mục riêng "Album được chia sẻ" (chỉ album chia sẻ cho chính họ).
      { id: 'album-anh', label: 'Album ảnh', icon: Images, path: project('/album-anh'), pages: ['album-anh-du-an', 'album-anh'], needsProject: true },
      // SX-7d (docs/73 mục SX-7): sổ theo dõi, biểu mẫu nội bộ do 368 tự thiết kế (Quản trị → Biểu mẫu nội bộ). Ai xem được dự án thì xem sổ;
      // ai được lập là cấu hình của từng biểu mẫu (máy chủ trả). Trên điện thoại mở từ nút "Thêm".
      { id: 'so-noi-bo', label: 'Sổ nội bộ', icon: ClipboardList, path: project('/so-noi-bo'), pages: ['so-noi-bo-du-an'], needsProject: true, anyPermission: ['DU_AN_XEM'] },
      { id: 'album-duoc-chia-se', label: 'Album được chia sẻ', icon: Images, path: () => 'album-duoc-chia-se', pages: ['album-duoc-chia-se'], externalRoles: EXTERNAL_SUPERVISION, externalOnly: true },
      // VC-3b (docs/74): phiếu chuyển giao tài liệu gửi cho chính tài khoản ngoài (chủ đầu tư, tư vấn giám sát, thầu phụ — như máy chủ mở).
      { id: 'phieu-chuyen-giao-den', label: 'Phiếu chuyển giao đến', icon: FileText, path: () => 'phieu-chuyen-giao-den', pages: ['phieu-chuyen-giao-den'], externalRoles: EXTERNAL_ALL, externalOnly: true },
    ],
  },
  {
    // M29-6 (docs/62 mục 6 số 1): nhóm "Văn phòng" của M28, mục Tin nhắn đặt đầu nhóm.
    // M29-7: Tin nhắn lên thanh dưới. Khi quá năm mục thì bỏ Nhắc hạn trước (chuông trên thanh trên vẫn còn).
    // Ghi chú docs/60 do luồng A cập nhật (Làn C không sửa docs/60).
    title: 'Văn phòng',
    items: [
      { id: 'tin-nhan', label: 'Tin nhắn', icon: MessageCircle, path: () => 'tin-nhan', pages: ['tin-nhan'], anyPermission: [...CHAT_MENU_PERMISSIONS], countKey: 'tin-nhan', mobile: true, mobileLabel: 'Tin nhắn' },
      // M28-9 (docs/61 mục 6 số 1): kho hồ sơ công ty, đơn vị — người có quyền xem kho; máy chủ lọc ba lớp quyền. Mở từ nút "Thêm" trên điện thoại.
      { id: 'kho-ho-so-cong-ty', label: 'Kho hồ sơ', icon: Archive, path: () => 'kho-ho-so', pages: ['kho-ho-so', 'phieu-chuyen-giao', 'van-ban-ky-thuat'], anyPermission: ['KHO_HO_SO_XEM'] },
      // M28-10 (docs/61 mục 6 số 2): văn thư — sổ đến, sổ đi, nội bộ, việc của tôi; người giữ sổ, soạn hoặc chỉ đạo văn bản. Trên điện thoại mở từ "Thêm".
      { id: 'van-thu', label: 'Văn thư', icon: Mail, path: () => 'van-thu', pages: ['van-thu', 'vao-so-van-thu', 'soan-van-thu', 'muc-van-thu'], anyPermission: CORRESPONDENCE_MENU_PERMISSIONS },
      // M28-12 (docs/61 mục 6 số 4): tìm hồ sơ — máy chủ cho người có KHO_HO_SO_XEM hoặc DU_AN_XEM và lọc quyền ngay trong câu truy vấn.
      { id: 'tim-ho-so', label: 'Tìm hồ sơ', icon: FileSearch, path: () => 'tim-ho-so', pages: ['tim-ho-so', 'mo-ho-so'], anyPermission: ['KHO_HO_SO_XEM', 'DU_AN_XEM'] },
    ],
  },
  {
    title: 'Hợp đồng và tiền',
    items: [
      // KT-VT-2 (issue #53): mở thẳng thẻ "Hợp đồng và gói thầu" của dự án đang chọn, không dừng ở thẻ Tổng quan.
      { id: 'hop-dong', label: 'Hợp đồng', icon: FileText, path: project('/hop-dong'), pages: ['hop-dong', 'nhap-boq', 'ghep-nhan-giao'], needsProject: true, externalRoles: EXTERNAL_ALL },
      // M11-5 (docs/47 mục 6.1): sổ thay đổi hợp đồng (phát sinh, điều chỉnh giá, gia hạn) của dự án đang chọn. Ai xem được dự án thì
      // xem được (DU_AN_XEM — mọi vai trò nội bộ đều có); giá trị của hợp đồng giao thầu che ở máy chủ. Trên điện thoại mở từ nút "Thêm".
      { id: 'thay-doi', label: 'Thay đổi hợp đồng', icon: FileDiff, path: project('/thay-doi'), pages: ['thay-doi-du-an', 'lap-thay-doi', 'thay-doi'], needsProject: true, anyPermission: ['DU_AN_XEM'] },
      // SX-3b (docs/73 mục SX-3): biên bản bàn giao dở dang giữa tổ đội, thầu phụ. Ai xem được dự án thì xem được; trên điện thoại mở từ nút "Thêm".
      { id: 'ban-giao-do-dang', label: 'Bàn giao dở dang', icon: Handshake, path: project('/ban-giao-do-dang'), pages: ['ban-giao-do-dang-du-an'], needsProject: true, anyPermission: ['DU_AN_XEM'] },
      // M4-4: màn hình thanh toán theo dự án đang chọn. Người không có quyền thanh toán (ví dụ chỉ huy trưởng) vẫn xem được kỳ qua thẻ
      // "Thanh toán" của hợp đồng; số tiền giao thầu che ở máy chủ.
      { id: 'thanh-toan', label: 'Thanh toán', icon: Banknote, path: project('/thanh-toan'), pages: ['thanh-toan-du-an', 'ky-thanh-toan'], needsProject: true, anyPermission: ['THANH_TOAN_LAP', 'THANH_TOAN_DUYET', 'THANH_TOAN_CHOT'] },
      // SX-6b (docs/43 mục SX-6): mức sẵn sàng hồ sơ thanh toán — toàn công ty, lọc dự án trên trang. Người lập, duyệt, chốt kỳ; người xem dòng tiền;
      // người điều hành (cùng quyền đọc của máy chủ READINESS_READ_PERMISSIONS). Không có số tiền. Trên điện thoại mở từ nút "Thêm".
      { id: 'muc-san-sang-ho-so', label: 'Mức sẵn sàng hồ sơ', icon: ClipboardList, path: () => 'muc-san-sang-ho-so', pages: ['muc-san-sang-ho-so'], anyPermission: ['THANH_TOAN_LAP', 'THANH_TOAN_DUYET', 'THANH_TOAN_CHOT', 'DONG_TIEN_XEM', 'DIEU_HANH_XEM'] },
      // M5-3: hóa đơn, thu chi, công nợ, liên danh, dự báo của dự án đang chọn. Chỉ người có quyền xem dòng tiền (docs/44 mục 4:
      // chỉ huy trưởng không thấy công nợ); máy chủ vẫn là nơi từ chối.
      // M12-7 (docs/48 mục 6.4): dự toán – thực tế, sổ chi phí, dự toán nội bộ của dự án đang chọn. Chỉ hiện với người xem được chi phí
      // (CHI_PHI_XEM — chỉ huy trưởng mặc định không có); trên điện thoại mở từ nút "Thêm".
      { id: 'chi-phi', label: 'Chi phí', icon: Coins, path: project('/chi-phi'), pages: ['chi-phi-du-an'], needsProject: true, anyPermission: ['CHI_PHI_XEM'] },
      // M21-11 (docs/54 mục 6.2): hiệu quả kinh doanh — danh sách dự án (không cần chọn dự án), bấm vào một dự án. Chỉ người có
      // HIEU_QUA_XEM (giám đốc dự án, kế toán trưởng, ban giám đốc); chỉ huy trưởng, kế toán không thấy. Trên điện thoại mở từ nút "Thêm".
      { id: 'hieu-qua', label: 'Hiệu quả', icon: Percent, path: () => 'hieu-qua', pages: ['hieu-qua', 'hieu-qua-du-an'], anyPermission: ['HIEU_QUA_XEM'] },
      { id: 'dong-tien', label: 'Dòng tiền', icon: TrendingUp, path: project('/dong-tien'), pages: ['dong-tien-du-an'], needsProject: true, anyPermission: ['DONG_TIEN_XEM'] },
      { id: 'bao-lanh', label: 'Sổ bảo lãnh', icon: Landmark, path: () => 'bao-lanh', pages: ['bao-lanh'] },
      // M15-4 (docs/51 mục M15.6): kết nối kế toán toàn công ty — hộp thư đi chứng từ, lỗi ánh xạ, ánh xạ, giao tiếp, kỳ quản trị, đối chiếu
      // công nợ. Chỉ kế toán, kế toán trưởng, quản trị (và ban giám đốc để mở lại kỳ); trên điện thoại mở từ nút "Thêm".
      { id: 'ke-toan', label: 'Kết nối kế toán', icon: BookOpenCheck, path: () => 'ke-toan', pages: ['ke-toan'], anyPermission: ACCOUNTING_MENU_PERMISSIONS },
    ],
  },
  {
    // M17-4 (docs/51 mục M17.6): nhóm kinh doanh — cơ hội dự thầu toàn công ty, không cần chọn dự án. Phòng kế hoạch, phòng hợp đồng, ban
    // giám đốc (DAU_THAU_XEM / DAU_THAU_SUA); trên điện thoại mở từ nút "Thêm".
    // M17-4c: "Hồ sơ năng lực" — kho toàn công ty (NANG_LUC_XEM / NANG_LUC_SUA), không cần chọn dự án; điện thoại mở từ nút "Thêm".
    title: 'Kinh doanh',
    items: [
      { id: 'dau-thau', label: 'Đấu thầu', icon: Gavel, path: () => 'dau-thau', pages: ['dau-thau', 'co-hoi-du-thau', 'gia-du-thau'], anyPermission: BID_MENU_PERMISSIONS },
      { id: 'ho-so-nang-luc', label: 'Hồ sơ năng lực', icon: Award, path: () => 'ho-so-nang-luc', pages: ['ho-so-nang-luc'], anyPermission: CAPABILITY_MENU_PERMISSIONS },
    ],
  },
  {
    title: 'Theo dõi',
    items: [
      // M7-3: bảo hiểm, thiết bị – kiểm định, bảo hành của dự án đang chọn. Ai xem được dự án thì xem được; trên điện thoại mở từ nút "Thêm".
      { id: 'bao-hiem-bao-hanh', label: 'Bảo hiểm, bảo hành', icon: ShieldAlert, path: project('/bao-hiem-bao-hanh'), pages: ['bao-hiem-bao-hanh-du-an'], needsProject: true },
      { id: 'nhac-han', label: 'Nhắc hạn', icon: Bell, path: () => 'nhac-han', pages: ['nhac-han'], mobile: true },
      // M18-2 (docs/51 mục M18.6): bộ chỉ tiêu dự án, đơn vị theo kỳ; mẫu, thư viện. Hiện với người có quyền chỉ tiêu; máy chủ tự lọc bộ
      // theo phạm vi. Trên điện thoại mở từ nút "Thêm".
      { id: 'chi-tieu', label: 'Chỉ tiêu', icon: Target, path: () => 'chi-tieu', pages: ['chi-tieu', 'bo-chi-tieu'], anyPermission: KPI_MENU_PERMISSIONS },
      // M8-5: người dùng, tài khoản ngoài, nhật ký truy cập. Hiện với người quản lý người dùng hoặc được xem nhật ký truy cập;
      // trên điện thoại mở từ nút "Thêm".
      { id: 'ma-dinh-danh', label: 'Mã định danh', icon: BadgeCheck, path: () => 'ma-dinh-danh', pages: ['ma-dinh-danh'], anyPermission: ['DU_AN_SUA', 'DANH_MUC_SUA'] },
      { id: 'quan-tri', label: 'Quản trị', icon: Settings, path: () => 'quan-tri', pages: ['quan-tri'], anyPermission: ADMIN_MENU_PERMISSIONS, canOpen: (me) => visibleAdminTabs(me).length > 0 }, // KT-VT-4: Pháp chế, cán bộ an toàn gán theo dự án không có thẻ nào
    ],
  },
];

/** Thanh dưới điện thoại giữ tối đa năm mục (docs/62 mục 6, docs/58 C.5). */
const MOBILE_BAR_LIMIT = 5;
const MOBILE_DROP_FIRST = ['nhac-han', 'nghiem-thu', 'vat-tu-kho'] as const;

export interface MobileBarOptions {
  /** Mã mục ưu tiên theo vai trò (UX A.6). Không truyền thì giữ cách bỏ cũ. */
  preferIds?: readonly string[];
  /** Mục người dùng tự ghim, đứng trước. */
  pins?: readonly string[];
  /** QV-2: người dùng hiện tại — có thì không tự thêm mục thiếu quyền `mobileAnyPermission` (mục tự ghim và mục theo vai trò vẫn giữ). */
  me?: Me | null;
}

/**
 * Mục hiện trên thanh dưới. Không truyền vai trò: chỉ bỏ bớt khi nhiều hơn năm mục — Nhắc hạn trước
 * (chuông ở thanh trên), rồi Nghiệm thu, rồi Kho. Có vai trò hoặc ghim thì chọn theo đó, không bỏ
 * Nghiệm thu của chỉ huy trưởng.
 */
export function mobileBarItems(items: MenuItem[], options?: MobileBarOptions): MenuItem[] {
  const prefer = options?.preferIds;
  const pinIds = options?.pins ?? [];
  const me = options?.me;
  const allowed = (item: MenuItem) => me === undefined || !item.mobileAnyPermission || (me !== null && item.mobileAnyPermission.some((p) => canDo(me, p, 'BAT_KY')));
  if ((prefer && prefer.length > 0) || pinIds.length > 0) {
    const byId = new Map(items.map((item) => [item.id, item]));
    const picked: MenuItem[] = [];
    const push = (item: MenuItem | undefined) => {
      if (!item || item.soon || picked.some((row) => row.id === item.id) || picked.length >= MOBILE_BAR_LIMIT) return;
      picked.push(item);
    };
    for (const id of pinIds) push(byId.get(id));
    for (const id of prefer ?? []) push(byId.get(id)); // danh sách theo vai trò đã chọn có chủ đích
    for (const item of items) if (item.mobile && allowed(item)) push(item);
    return picked;
  }
  const mobile = items.filter((item) => item.mobile && !item.soon && allowed(item));
  const drop = new Set<string>();
  for (const id of MOBILE_DROP_FIRST) {
    if (mobile.length - drop.size <= MOBILE_BAR_LIMIT) break;
    if (mobile.some((item) => item.id === id)) drop.add(id);
  }
  return mobile.filter((item) => !drop.has(item.id));
}

/**
 * Các nhóm và mục người dùng được thấy. Chưa tải được thông tin người dùng thì chỉ hiện mục không cần quyền riêng.
 * KT-VT-6 (issue #53): `projectId` là dự án đang chọn. Mục theo dự án (`needsProject`) chỉ hiện khi người dùng có quyền ở ĐÚNG dự án
 * đó — người kiêm nhiệm (kế toán ở A, đội trưởng ở B) đứng ở B thì không thấy Dòng tiền, Hóa đơn điện tử của A. Chưa chọn dự án
 * thì xét quyền ở bất kỳ dự án nào như cũ. Không đổi quyền: máy chủ vẫn quyết.
 */
export function visibleMenu(me: Me | null, projectId: string | null = null): MenuGroup[] {
  if (me?.taiKhoanNgoai) {
    const mine = new Set((me.vaiTro ?? []).map((r) => r.vaiTro));
    return MENU.map((g) => ({ ...g, items: g.items.filter((i) => i.externalRoles?.some((r) => mine.has(r))) })).filter((g) => g.items.length > 0);
  }
  const scope = (i: MenuItem): string | null | 'BAT_KY' => (i.companyOnly ? null : i.needsProject && projectId ? projectId : 'BAT_KY');
  return MENU.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.externalOnly && (!i.anyPermission || (me !== null && i.anyPermission.some((p) => canDo(me, p, scope(i))))) && (!i.canOpen || me === null || i.canOpen(me))),
  })).filter((g) => g.items.length > 0);
}

/** Tên vai trò để hiện cạnh tên người dùng. */
export const ROLE_LABELS: Record<string, string> = {
  QUAN_TRI: 'Quản trị',
  PHONG_HOP_DONG: 'Phòng hợp đồng',
  KE_TOAN: 'Kế toán',
  KE_TOAN_TRUONG: 'Kế toán trưởng',
  GIAM_DOC_DU_AN: 'Giám đốc dự án',
  BAN_GIAM_DOC: 'Ban giám đốc',
  CHI_HUY_TRUONG: 'Chỉ huy trưởng',
  PHAP_CHE: 'Pháp chế',
  KY_THUAT_HIEN_TRUONG: 'Kỹ thuật hiện trường',
  THU_KHO: 'Thủ kho',
  PHONG_VAT_TU: 'Phòng vật tư',
  // M8-2: vai trò của tài khoản ngoài.
  TU_VAN_GIAM_SAT: 'Tư vấn giám sát',
  CHU_DAU_TU: 'Chủ đầu tư',
  THAU_PHU: 'Thầu phụ',
  NHA_CUNG_CAP: 'Nhà cung cấp', // M8-10 (docs/58 mục G.2)
  // M13-1 (docs/49 mục 5)
  DOI_TRUONG: 'Đội trưởng',
  PHONG_THIET_BI: 'Phòng thiết bị',
  // M16-1 (docs/51 mục M16.5)
  TRAM_TRUONG: 'Trưởng trạm trộn',
  PHONG_KE_HOACH: 'Phòng kế hoạch – đấu thầu',
  PHONG_NHAN_SU: 'Phòng nhân sự', // M19-1 (docs/52 mục 5)
  CAN_BO_AN_TOAN: 'Cán bộ an toàn', // M23-1 (docs/56 mục 5)
  VAN_THU: 'Văn thư', // M28-1 (docs/61 mục 5)
  CAN_BO_CHAT_LUONG: 'Cán bộ chất lượng', // M31-1 (docs/64 mục 5)
  // M32-3 (docs/67 mục 3.2): bốn vai trò mới.
  PHO_GIAM_DOC_KHU_VUC: 'Phó giám đốc khu vực',
  PHO_GIAM_DOC_THUONG_TRUC: 'Phó giám đốc thường trực',
  BAN_DIEU_HANH_KV: 'Ban điều hành khu vực',
  PHONG_TONG_HOP: 'Phòng tổng hợp',
};

export function roleText(me: Me | null): string {
  const roles = [...new Set((me?.vaiTro ?? []).map((r) => ROLE_LABELS[r.vaiTro] ?? r.vaiTro))];
  return roles.join(', ');
}

/** Mã dự án mà trang đang mở thuộc về (nếu địa chỉ có mã dự án). */
export function projectOfRoute(route: Route): string | null {
  switch (route.page) {
    case 'chi-tiet-du-an':
    case 'nhat-ky-du-an':
    case 'lap-nhat-ky':
    case 'so-noi-bo-du-an':
    case 'an-toan-hien-truong':
    case 'an-toan':
    case 'chat-luong':
    case 'cong-cu':
    case 'nghiem-thu-du-an':
    case 'ho-so-thong-minh':
    case 'lap-nghiem-thu':
    case 'thanh-toan-du-an':
    case 'dong-tien-du-an':
    case 'thay-doi-du-an':
    case 'lap-thay-doi':
    case 'kho-du-an':
    case 'chi-phi-du-an':
    case 'hieu-qua-du-an':
    case 'hien-truong-du-an':
    case 'camera-du-an':
    case 'ho-so-du-an':
    case 'kho-ho-so-du-an':
    case 'bao-hiem-bao-hanh-du-an':
    case 'tien-do-du-an':
    case 'ke-hoach-ky-du-an':
    case 'bao-cao-tuan-nhanh':
    case 'cham-cong-du-an':
    case 'lap-cham-cong':
    case 'hoa-don-dien-tu':
    case 'ghep-nhan-giao':
    case 'tem-vi-tri':
    case 'anh-tuyen-du-an':
    // KT-VT-2 (issue #53): các trang dưới `du-an/<mã>/…` còn thiếu, khiến Quay lại/Tiến tới không đổi dự án đang chọn.
    case 'san-luong-du-an':
    case 'so-dau-ky-du-an':
    case 'nhap-du-toan':
    case 'lo-vat-tu':
    case 'mo-hinh-du-an':
    case 'mo-hinh':
    case 'anh-360-du-an':
    case 'album-anh-du-an':
    case 'ban-giao-do-dang-du-an':
    case 'nhan-ve':
      return route.id;
    case 'bang-dieu-hanh-ky-thuat':
      return route.projectId;
    default:
      return null;
  }
}
