// Màn hình 6.5 và M7-2 (docs/46 mục M7): TRUNG TÂM NHẮC HẠN — bảo lãnh, chứng chỉ, bảo hiểm, kiểm định thiết bị, bảo hành, nhật ký
// chờ xác nhận, tồn tại nghiệm thu, đề trình, hỏi đáp, tồn tại hiện trường, hạn thanh toán, hóa đơn chưa lập.
// - Ô số liệu, lọc theo loại và dự án (máy chủ lọc), bấm từ dòng nhắc sang mục gốc.
// - Thông báo mới: các lần nhắc phần mềm đã gửi cho mình trong ứng dụng (mỗi mục, mỗi mốc một lần), đánh dấu đã xem.
// - Giao diện không tự tính: mức nhắc, số ngày còn lại, số đếm theo loại đều do máy chủ trả.
// GD-2 (docs/60): dùng bộ thành phần chung — đầu trang, ô số liệu, bảng, ô trống.
import { BellRing, CalendarClock, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Card, Kpi, PagedDataTable, KpiRow, Notice, PageHeader, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import { formatDateTime } from '../admin/model';
import { formatDate } from '../format';
import { boardQuery, cameraAckEventId, isNotificationOnlyKind, KIND_ORDER, kindLabel, kindOption, notificationKindOptions, notificationPath, remainingText, sourcePath, type Board, type Inbox, type Item, type NotificationRow } from '../reminders/model';
import { href } from '../router';
import { MorningBriefCard } from '../command/MorningBrief';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

function levelBadge(overdue: boolean) {
  return overdue ? <StatusBadge tone="loi">Hết hạn</StatusBadge> : <StatusBadge tone="cho">Cảnh báo</StatusBadge>;
}

function openLink(loai: Item['loai'], id: string, duAnId: string | null | undefined, label: string, khoa?: string) {
  const path = sourcePath(loai, id, duAnId, khoa);
  return path ? (
    <a href={href(path)} aria-label={`Mở: ${label}`}>
      Mở
    </a>
  ) : null;
}

/** GY-0048, GY-0049: "Kết quả duyệt", "Đội tự quyết" có nút "Xem đơn" mở trang chứng từ (ai duyệt, lúc nào, ý kiến); loại khác "Mở" như cũ. */
function notificationLink(n: NotificationRow) {
  const path = notificationPath(n);
  if (!path) return null;
  const text = isNotificationOnlyKind(n.loai) ? (n.chungTu?.loai === 'DON_MUA' ? 'Xem đơn' : 'Xem chứng từ') : 'Mở';
  return (
    <a href={href(path)} aria-label={`${text}: ${n.noiDung}`}>
      {text}
    </a>
  );
}

/** Thông báo chưa xem của người đang đăng nhập. Máy chủ chưa có API thông báo (bản cũ) thì không hiện khối này. */
function NewNotifications({ projectName }: { projectName: (id: string | null | undefined) => string }) {
  // GY-0048, GY-0049: lọc theo loại (máy chủ lọc) để tìm "Kết quả duyệt", "Đội tự quyết" giữa hàng trăm nhắc hạn chưa xem.
  const [kind, setKind] = useState('');
  // GY-0048 (mở lại 29/12): bấm "Đã xem" thì thông báo biến mất, người dùng không mở lại được → cho xem cả thông báo đã xem (200 gần nhất).
  const [showRead, setShowRead] = useState(false);
  const inbox = useLoad(() => api.get<Inbox>(`/thong-bao?${showRead ? '' : 'chuaDoc=1'}${kind ? `&loai=${encodeURIComponent(kind)}` : ''}`), [kind, showRead]);
  if (!inbox.data) return null;
  const rows = inbox.data.muc;
  const kindOptions = notificationKindOptions(inbox.data.theoLoai, kind);
  const columns: Column<NotificationRow>[] = [
    { key: 'muc', header: 'Mức', render: (n) => levelBadge(n.mucNhac === 'QUA_HAN') },
    { key: 'loai', header: 'Loại', render: (n) => kindLabel(n.loai) },
    { key: 'noiDung', header: 'Nội dung', wide: true, render: (n) => n.noiDung },
    { key: 'duAn', header: 'Dự án', render: (n) => projectName(n.duAnId) },
    { key: 'hetHan', header: 'Hạn', render: (n) => formatDate(n.hetHan) },
    // GY-0049: thông báo duyệt, tự quyết ghi cả giờ gửi (ngay lúc quyết định).
    { key: 'gui', header: 'Nhắc ngày', render: (n) => (isNotificationOnlyKind(n.loai) ? formatDateTime(n.guiLuc) : formatDate(n.guiLuc)) },
    {
      key: 'thaoTac',
      header: 'Thao tác',
      render: (n) => (
        <>
          {notificationLink(n)}{' '}
          {n.daDocLuc ? (
            <span className="ui-chu-phu">Đã xem {formatDateTime(n.daDocLuc)}</span>
          ) : cameraAckEventId(n) ? (
            // CAM-2 (docs/75): bấm "Đã nhận" dừng chuỗi báo vượt cấp và ghi vết người nhận.
            <ActionButton variant="chinh" small action={() => api.post(`/camera/vuot-cap/${cameraAckEventId(n)}/da-nhan`, {})} onDone={inbox.reload}>
              Đã nhận
            </ActionButton>
          ) : (
            <ActionButton variant="chu" small action={() => api.post(`/thong-bao/${n.id}/da-doc`)} onDone={inbox.reload}>
              Đã xem
            </ActionButton>
          )}
        </>
      ),
    },
  ];
  return (
    <Card
      title={`Thông báo mới (${inbox.data.chuaDoc})`}
      actions={
        rows.length > 0 ? (
          <ActionButton variant="phu" small action={() => api.post('/thong-bao/da-doc-tat-ca')} onDone={inbox.reload}>
            Đánh dấu đã xem tất cả
          </ActionButton>
        ) : undefined
      }
    >
      <p className="ui-chu-phu">Mỗi mục chỉ được nhắc một lần cho mỗi mốc; sang mốc gần hơn hoặc khi quá hạn mới nhắc lại.</p>
      <label className="ui-chu-phu">
        <input type="checkbox" checked={showRead} onChange={(e) => setShowRead(e.target.checked)} /> Hiện cả thông báo đã xem
      </label>
      {(kindOptions.length > 1 || kind) && (
        <SelectInput label="Loại thông báo" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">Tất cả thông báo chưa xem ({inbox.data.chuaDoc})</option>
          {kindOptions.map((o) => (
            <option key={o.loai} value={o.loai}>
              {kindLabel(o.loai)} ({o.soLuong})
            </option>
          ))}
        </SelectInput>
      )}
      {/* GD-19: hàng trăm thông báo thì chia trang (20 dòng), không kéo trang dài hàng chục màn hình. */}
      <PagedDataTable
        pageSize={20}
        caption={showRead ? 'Thông báo gần đây' : 'Thông báo nhắc hạn chưa xem'}
        columns={columns}
        rows={rows}
        rowKey={(n) => n.id}
        rowTone={(n) => (n.mucNhac === 'QUA_HAN' && !n.daDocLuc ? 'loi' : undefined)}
        empty={{ title: showRead ? 'Không có thông báo.' : 'Không có thông báo mới.', hint: 'Khi một hạn sang mốc nhắc mới, thông báo sẽ hiện ở đây.' }}
      />
    </Card>
  );
}

interface ChannelState {
  bat: boolean | null;
  diaChi: string | null;
  theoVaiTro: boolean;
  mayChuSanSang: boolean;
}

function ChannelOptIn() {
  const state = useLoad(() => api.get<{ email: ChannelState; zalo: ChannelState }>('/thong-bao/kenh'), []);
  if (!state.data) return null;
  return (
    <Card title="Nhận nhắc qua email và Zalo">
      <Notice passive>
        Mặc định chỉ nhắc trong ứng dụng. Email và Zalo chỉ gửi khi máy chủ đã cấu hình và bạn (hoặc vai trò của bạn) bật kênh kèm địa chỉ nhận. Không lấy số điện thoại từ hồ sơ nhân sự.
      </Notice>
      <ChannelRow name="Email" channel="EMAIL" row={state.data.email} onDone={state.reload} />
      <ChannelRow name="Zalo" channel="ZALO" row={state.data.zalo} onDone={state.reload} />
    </Card>
  );
}

function ChannelRow({ name, channel, row, onDone }: { name: string; channel: 'EMAIL' | 'ZALO'; row: ChannelState; onDone: () => void }) {
  const [address, setAddress] = useState(row.diaChi ?? '');
  const [on, setOn] = useState(row.bat === true || (row.bat === null && row.theoVaiTro));
  return (
    <div className="ui-luoi-o">
      <TextInput label={`Địa chỉ ${name}`} value={address} onChange={(event) => setAddress(event.target.value)} hint={row.mayChuSanSang ? (row.theoVaiTro ? 'Vai trò của bạn đang được bật sẵn.' : undefined) : 'Máy chủ chưa cấu hình kênh này.'} />
      <label className="ui-chu-phu">
        <input type="checkbox" checked={on} onChange={(event) => setOn(event.target.checked)} /> Bật {name}
      </label>
      <ActionButton
        variant="phu"
        small
        action={() => api.put('/thong-bao/kenh', { kenh: channel, bat: on, diaChi: address.trim() || null })}
        onDone={onDone}
      >
        {`Lưu ${name}`}
      </ActionButton>
    </div>
  );
}

export function RemindersPage() {
  const [filters, setFilters] = useState({ loai: '', duAnId: '' });
  const query = boardQuery(filters);
  const board = useLoad(() => api.get<Board>(`/nhac-han${query}`), [query]);
  // Bảng đếm theo loại của toàn bộ (không lọc) để ghi số bên cạnh tên loại ở ô lọc.
  const all = useLoad(() => api.get<Board>('/nhac-han'), []);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const projectList = Array.isArray(projects.data) ? projects.data : [];
  const projectName = (id: string | null | undefined) => {
    const p = projectList.find((x) => x.id === id);
    return p ? p.code : '';
  };
  const kinds = all.data?.cacLoai ?? KIND_ORDER;
  const columns: Column<Item>[] = [
    { key: 'muc', header: 'Mức', render: (m) => levelBadge(m.muc.kind === 'QUA_HAN') },
    { key: 'loai', header: 'Loại', render: (m) => kindLabel(m.loai) },
    { key: 'moTa', header: 'Nội dung', wide: true, render: (m) => m.moTa },
    { key: 'duAn', header: 'Dự án', render: (m) => projectName(m.duAnId) },
    { key: 'hetHan', header: 'Hết hạn', render: (m) => `hết hạn ${formatDate(m.hetHan)}` },
    { key: 'con', header: 'Còn lại', render: (m) => remainingText(m.muc) },
    { key: 'mo', header: 'Mở', render: (m) => openLink(m.loai, m.id, m.duAnId, m.moTa, m.khoa) },
  ];
  return (
    <section>
      <PageHeader title="Nhắc hạn" />
      {/* M22-3 (docs/55 mục 6.6): bản tin sáng — chỉ hiện với người được nhận. */}
      <MorningBriefCard />
      <ChannelOptIn />
      <NewNotifications projectName={projectName} />
      <Card>
        <div className="ui-luoi-o">
          <SelectInput label="Loại" value={filters.loai} onChange={(e) => setFilters({ ...filters, loai: e.target.value })}>
            <option value="">Tất cả các loại</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {kindOption(k, all.data?.tongHop?.theoLoai[k])}
              </option>
            ))}
          </SelectInput>
          <SelectInput label="Dự án" value={filters.duAnId} onChange={(e) => setFilters({ ...filters, duAnId: e.target.value })}>
            <option value="">Tất cả dự án của tôi</option>
            {projectList.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} – {p.name}
              </option>
            ))}
          </SelectInput>
        </div>
      </Card>
      <Status state={board}>
        {(b) => {
          // Số quá hạn, sắp đến hạn lấy từ bảng đếm của máy chủ; máy chủ bản cũ không trả thì đếm số dòng đang hiện.
          const overdue = b.tongHop?.quaHan ?? b.muc.filter((m) => m.muc.kind === 'QUA_HAN').length;
          const soon = b.tongHop?.sapDenHan ?? b.muc.length - overdue;
          return (
            <>
              <KpiRow>
                <Kpi label="Đã quá hạn" value={overdue} tone={overdue ? 'loi' : 'dat'} icon={<TriangleAlert />} />
                <Kpi label="Sắp đến hạn" value={soon} tone={soon ? 'cho' : 'dat'} icon={<CalendarClock />} />
                <Kpi label="Mốc nhắc" value={`${b.mocNgay.join(', ')} ngày`} note="trước hạn" tone="tin" icon={<BellRing />} />
              </KpiRow>
              <p className="ui-chu-phu">Mốc nhắc: {b.mocNgay.join(', ')} ngày trước hạn.</p>
              <PagedDataTable
                pageSize={30}
                resetKey={JSON.stringify(b.mocNgay)}
                caption="Các hạn cần nhắc"
                columns={columns}
                rows={b.muc}
                rowKey={(m) => `${m.loai}-${m.id}`}
                rowTone={(m) => (m.muc.kind === 'QUA_HAN' ? 'loi' : undefined)}
                empty={{ title: 'Không có hạn nào cần nhắc.', hint: 'Bảo lãnh, chứng chỉ, bảo hiểm, kiểm định, bảo hành, nhật ký, đề trình, hạn thanh toán sẽ hiện ở đây khi đến mốc nhắc.' }}
              />
            </>
          );
        }}
      </Status>
    </section>
  );
}
