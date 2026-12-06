// M30-12 (docs/63 mục 6.5; PL-17): Công việc → Lịch. Chế độ Tháng, Tuần, Ngày; lịch Cá nhân / Đơn vị / Dự án; mục có màu theo nguồn
// kèm biểu tượng và chữ (không chỉ dựa vào màu); bấm mục mở đối tượng gốc; mục "Bận" không có đường dẫn. Bấm ô giờ trống ở Tuần/Ngày
// (máy tính) mở form lập cuộc họp điền sẵn giờ. Điện thoại: danh sách theo ngày, có nút ngày trước/sau, không vuốt ngang.
// Máy chủ (M30-11) quyết định ai xem được lịch nào; giao diện không tự mở rộng quyền.
import { useState } from 'react';
import { CalendarDays, ClipboardCheck, Flag, Plane, UserX, Users, ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../api';
import { usePermission, useLoad } from '../components/common';
import { Breadcrumb, Button, ButtonLink, CheckInput, EmptyState, Notice, PageHeader, SelectInput, Skeleton } from '../components/ui';
import { href } from '../router';
import { useNarrow } from '../schedule/useNarrow';
import {
  addDays, allDayItems, calendarQuery, calendarRange, CALENDAR_MODES, CALENDAR_SCOPES, DEFAULT_CALENDAR_FILTER, daysBetween, HOUR_SLOTS,
  isoWeekday, itemHref, itemLabel, itemsInHour, itemsOnDay, itemTimeText, mondayOf, needsScopeChoice, newMeetingHash, prettyDay, rangeTitle,
  shiftAnchor, SOURCE_INFO, todayVn, WEEKDAY_SHORT,
  type CalendarFilter, type CalendarItem, type CalendarMode, type CalendarScope, type CalendarScopes, type CalendarSource, type CalendarView,
} from '../work/calendar';

const SOURCE_ICON: Record<CalendarSource, typeof Users> = {
  CUOC_HOP: Users,
  HAN_VIEC: ClipboardCheck,
  NGHI: Plane,
  VANG: UserX,
  NGAY_LE: CalendarDays,
  MOC_HOP_DONG: Flag,
};

const MAX_IN_CELL = 3;

/** Một mục lịch: biểu tượng + giờ + tiêu đề, màu theo nguồn. Mục "Bận" hoặc không có đường dẫn không bấm được. */
export function CalendarChip({ item, showTime = true }: { item: CalendarItem; showTime?: boolean }) {
  const info = SOURCE_INFO[item.nguon];
  const Icon = SOURCE_ICON[item.nguon];
  const link = itemHref(item);
  const body = (
    <>
      <Icon size={13} aria-hidden="true" />
      {showTime && <span className="lich-gio">{itemTimeText(item)}</span>}
      <span className="lich-tieu-de">{item.ban ? 'Bận' : item.tieuDe}</span>
    </>
  );
  const className = `lich-muc${item.mo ? ' lich-mo' : ''}${item.ban ? ' lich-ban' : ''}`;
  const style = { '--lich-mau': info.mau } as React.CSSProperties;
  const title = `${item.ban ? 'Bận' : info.label}${item.mo ? ' (đã báo không tham dự)' : ''}${item.diaDiem && !item.ban ? ` · ${item.diaDiem}` : ''}`;
  return link ? (
    <a className={className} style={style} href={link} title={title} aria-label={itemLabel(item)}>
      {body}
    </a>
  ) : (
    <span className={className} style={style} title={title} aria-label={itemLabel(item)}>
      {body}
    </span>
  );
}

function Legend({ filter }: { filter: CalendarFilter }) {
  const sources: CalendarSource[] = ['CUOC_HOP', 'HAN_VIEC', 'NGHI', 'NGAY_LE'];
  if (filter.phamVi === 'DON_VI') sources.splice(2, 1, 'VANG');
  if (filter.phamVi === 'DU_AN' && filter.mocHopDong) sources.push('MOC_HOP_DONG');
  return (
    <ul className="lich-chu-giai" aria-label="Chú giải màu và biểu tượng">
      {sources.map((source) => {
        const Icon = SOURCE_ICON[source];
        return (
          <li key={source} style={{ '--lich-mau': SOURCE_INFO[source].mau } as React.CSSProperties}>
            <Icon size={13} aria-hidden="true" /> {SOURCE_INFO[source].label}
          </li>
        );
      })}
      <li className="lich-mo">Mờ: đã báo không tham dự</li>
    </ul>
  );
}

export function CalendarPage() {
  const narrow = useNarrow();
  const canCreate = usePermission('CUOC_HOP_LAP', 'BAT_KY');
  const [filter, setFilter] = useState<CalendarFilter>(DEFAULT_CALENDAR_FILTER);
  const [mode, setMode] = useState<CalendarMode>(narrow ? 'NGAY' : 'THANG');
  const [anchor, setAnchor] = useState(() => todayVn());
  const scopes = useLoad(() => api.get<CalendarScopes>('/lich/pham-vi').catch(() => ({ donVi: [], duAn: [] }) as CalendarScopes), []);
  const range = calendarRange(mode, anchor);
  const waiting = needsScopeChoice(filter);
  const key = `${calendarQuery(filter, range)}`;
  const view = useLoad(() => (waiting ? Promise.resolve(null) : api.get<CalendarView>(key)), [key, waiting]);
  const set = (patch: Partial<CalendarFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const choices = filter.phamVi === 'DON_VI' ? scopes.data?.donVi : scopes.data?.duAn;
  const items = view.data?.muc ?? [];
  const today = todayVn();
  const go = (day: string, next: CalendarMode) => {
    setAnchor(day);
    setMode(next);
  };

  return (
    <section>
      <Breadcrumb items={[{ label: 'Việc của tôi', href: href('cong-viec') }, { label: 'Lịch' }]} />
      <PageHeader title="Lịch" actions={canCreate ? <ButtonLink href={newMeetingHash(anchor, 9, filter.phamVi === 'DU_AN' ? filter.ma : '')}>Tạo cuộc họp</ButtonLink> : undefined}>
        Cuộc họp, hạn việc, ngày nghỉ và ngày lễ gộp một chỗ. Mục bạn không có quyền mở chỉ hiện là bận.
      </PageHeader>
      <div className="ui-thanh ui-thanh-khung" role="group" aria-label="Chọn lịch">
        {CALENDAR_SCOPES.map((item) => (
          <Button key={item.id} variant={filter.phamVi === item.id ? 'chinh' : 'phu'} aria-pressed={filter.phamVi === item.id} onClick={() => set({ phamVi: item.id as CalendarScope, ma: '' })}>
            Lịch {item.label.toLowerCase()}
          </Button>
        ))}
        {filter.phamVi !== 'CA_NHAN' && (
          <SelectInput label={filter.phamVi === 'DON_VI' ? 'Đơn vị' : 'Dự án'} value={filter.ma} onChange={(event) => set({ ma: event.target.value })}>
            <option value="">{filter.phamVi === 'DON_VI' ? 'Chọn đơn vị' : 'Chọn dự án'}</option>
            {(choices ?? []).map((item) => (
              <option key={item.id} value={item.id}>{item.ten}</option>
            ))}
          </SelectInput>
        )}
      </div>
      <div className="ui-thanh" role="group" aria-label="Hiển thị mục">
        <CheckInput checked={filter.hop} onChange={(event) => set({ hop: event.target.checked })}>Cuộc họp</CheckInput>
        <CheckInput checked={filter.hanViec} onChange={(event) => set({ hanViec: event.target.checked })}>Hạn việc</CheckInput>
        <CheckInput checked={filter.nghi} onChange={(event) => set({ nghi: event.target.checked })}>{filter.phamVi === 'DON_VI' ? 'Vắng' : 'Nghỉ'}</CheckInput>
        <CheckInput checked={filter.ngayLe} onChange={(event) => set({ ngayLe: event.target.checked })}>Ngày lễ</CheckInput>
        {filter.phamVi === 'CA_NHAN' && <CheckInput checked={filter.viecToiGiao} onChange={(event) => set({ viecToiGiao: event.target.checked })}>Việc tôi giao</CheckInput>}
        {filter.phamVi === 'DU_AN' && <CheckInput checked={filter.mocHopDong} onChange={(event) => set({ mocHopDong: event.target.checked })}>Mốc hợp đồng</CheckInput>}
      </div>
      <div className="ui-thanh lich-dieu-huong">
        <Button variant="phu" aria-label={mode === 'NGAY' ? 'Ngày trước' : mode === 'TUAN' ? 'Tuần trước' : 'Tháng trước'} onClick={() => setAnchor(shiftAnchor(mode, anchor, -1))}>
          <ChevronLeft size={16} aria-hidden="true" />
        </Button>
        <Button variant="phu" onClick={() => setAnchor(todayVn())}>Hôm nay</Button>
        <Button variant="phu" aria-label={mode === 'NGAY' ? 'Ngày sau' : mode === 'TUAN' ? 'Tuần sau' : 'Tháng sau'} onClick={() => setAnchor(shiftAnchor(mode, anchor, 1))}>
          <ChevronRight size={16} aria-hidden="true" />
        </Button>
        <strong className="lich-tieu-de-ky" aria-live="polite">{rangeTitle(mode, anchor)}</strong>
        <span className="lich-che-do" role="group" aria-label="Chế độ xem">
          {CALENDAR_MODES.map((item) => (
            <Button key={item.id} variant={mode === item.id ? 'chinh' : 'phu'} aria-pressed={mode === item.id} onClick={() => setMode(item.id)}>
              {item.label}
            </Button>
          ))}
        </span>
      </div>
      <Legend filter={filter} />
      {waiting && <EmptyState title={filter.phamVi === 'DON_VI' ? 'Chọn một đơn vị để xem lịch.' : 'Chọn một dự án để xem lịch.'} />}
      {!waiting && view.loading && !view.data && <Skeleton />}
      {!waiting && view.error && <Notice tone="loi">{view.error}</Notice>}
      {!waiting && view.data && (
        narrow ? (
          <Agenda items={items} range={range} mode={mode} today={today} />
        ) : mode === 'THANG' ? (
          <MonthGrid items={items} range={range} anchor={anchor} today={today} onDay={(day) => go(day, 'NGAY')} />
        ) : (
          <TimeGrid items={items} days={mode === 'TUAN' ? daysBetween(mondayOf(anchor), addDays(mondayOf(anchor), 6)) : [anchor]} today={today} canCreate={canCreate} duAnId={filter.phamVi === 'DU_AN' ? filter.ma : ''} />
        )
      )}
    </section>
  );
}

function MonthGrid({ items, range, anchor, today, onDay }: { items: CalendarItem[]; range: { tu: string; den: string }; anchor: string; today: string; onDay: (day: string) => void }) {
  const days = daysBetween(range.tu, range.den);
  const month = anchor.slice(0, 7);
  return (
    <div className="lich-khung">
      <div className="lich-thang" role="grid" aria-label="Lịch tháng">
        {[1, 2, 3, 4, 5, 6, 7].map((weekday) => (
          <div key={weekday} className="lich-dau" role="columnheader">{WEEKDAY_SHORT[weekday]}</div>
        ))}
        {days.map((day) => {
          const here = itemsOnDay(items, day);
          const shown = here.slice(0, MAX_IN_CELL);
          return (
            <div key={day} role="gridcell" className={`lich-o${day.startsWith(month) ? '' : ' lich-ngoai'}${day === today ? ' lich-hom-nay' : ''}`} data-ngay={day}>
              <Button variant="chu" small className="lich-so-ngay" onClick={() => onDay(day)} aria-label={`Xem ngày ${prettyDay(day)}`}>
                {Number(day.slice(8))}
              </Button>
              {shown.map((item) => (
                <CalendarChip key={item.khoa} item={item} showTime={false} />
              ))}
              {here.length > shown.length && (
                <Button variant="chu" small className="lich-them" onClick={() => onDay(day)}>
                  +{here.length - shown.length} mục
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TimeGrid({ items, days, today, canCreate, duAnId }: { items: CalendarItem[]; days: string[]; today: string; canCreate: boolean; duAnId: string }) {
  return (
    <div className="lich-khung">
      <div className="lich-gio-luoi" style={{ '--lich-so-cot': days.length } as React.CSSProperties} role="grid" aria-label={days.length === 1 ? 'Lịch ngày' : 'Lịch tuần'}>
        <div className="lich-dau" role="columnheader" />
        {days.map((day) => (
          <div key={day} className={`lich-dau${day === today ? ' lich-hom-nay' : ''}`} role="columnheader">
            {WEEKDAY_SHORT[isoWeekday(day)]} {prettyDay(day).slice(0, 5)}
          </div>
        ))}
        <div className="lich-nhan-gio">Cả ngày</div>
        {days.map((day) => (
          <div key={day} className="lich-o lich-ca-ngay" role="gridcell">
            {allDayItems(items, day).map((item) => (
              <CalendarChip key={item.khoa} item={item} showTime={false} />
            ))}
          </div>
        ))}
        {HOUR_SLOTS.flatMap((hour) => [
          <div key={`h${hour}`} className="lich-nhan-gio">{String(hour).padStart(2, '0')}:00</div>,
          ...days.map((day) => {
            const here = itemsInHour(items, day, hour);
            return (
              <div key={`${day}-${hour}`} className="lich-o lich-o-gio" role="gridcell" data-ngay={day} data-gio={hour}>
                {here.map((item) => (
                  <CalendarChip key={item.khoa} item={item} />
                ))}
                {canCreate && (
                  <a className="lich-o-trong" href={newMeetingHash(day, hour, duAnId)} aria-label={`Tạo cuộc họp lúc ${String(hour).padStart(2, '0')}:00 ngày ${prettyDay(day)}`} title="Tạo cuộc họp từ ô giờ này">
                    +
                  </a>
                )}
              </div>
            );
          }),
        ])}
      </div>
    </div>
  );
}

/** Điện thoại: danh sách theo ngày, không vuốt ngang. Tháng và tuần chỉ liệt kê ngày có mục; ngày thì luôn hiện ngày đó. */
function Agenda({ items, range, mode, today }: { items: CalendarItem[]; range: { tu: string; den: string }; mode: CalendarMode; today: string }) {
  const days = daysBetween(range.tu, range.den).filter((day) => mode === 'NGAY' || itemsOnDay(items, day).length > 0);
  if (days.length === 0) return <EmptyState title="Không có mục nào trong khoảng này." hint="Đổi ngày hoặc bật thêm loại mục." />;
  return (
    <div className="lich-danh-sach" aria-label="Lịch theo ngày">
      {days.map((day) => {
        const here = itemsOnDay(items, day);
        return (
          <section key={day} className={`lich-ngay${day === today ? ' lich-hom-nay' : ''}`}>
            <h3>{WEEKDAY_SHORT[isoWeekday(day)]}, {prettyDay(day)}</h3>
            {here.length === 0 ? <p className="ui-chu-phu">Không có mục nào.</p> : here.map((item) => <CalendarChip key={item.khoa} item={item} />)}
          </section>
        );
      })}
    </div>
  );
}
