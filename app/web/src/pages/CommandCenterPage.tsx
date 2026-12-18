// M22-3 (docs/55 mục 6.1, 4.1, 4.2, 4.8): màn hình ĐIỀU HÀNH — mục menu "Điều hành" (nhóm Chung, ngay trên Tổng quan; chỉ hiện với
// DIEU_HANH_XEM).
// - Đầu trang: lọc dự án, nút "Hỏi trợ lý" (M22-5: máy tính mở ngăn trợ lý bên phải kèm dự án đang lọc; điện thoại sang trang #/tro-ly).
// - Ô số liệu: việc đỏ, việc vàng, mốc nguy cơ trễ, ô chi phí nguy cơ vượt (null = không được xem dự báo chi phí).
// - Danh sách việc cần xử lý (thẻ gọn): mức, tiêu đề, dự án, lý do do mẫu sinh, số chính đã che, đề xuất hành động; nút Mở (bản ghi gốc),
//   Giao việc (chỉ MỞ form giao việc M20 điền sẵn — không tạo việc), Đã xem, Ẩn đến ngày. Quy tắc xếp hạng do máy chủ trả, ghi rõ.
// - Dự báo tiến độ (bảng hạng mục/mốc: kế hoạch kết thúc, dự báo, mốc hợp đồng, trễ, đầu vào; bấm ra Tiến độ M12 hoặc thẻ Mốc), dự báo chi phí
//   (theo CHI_PHI_XEM — máy chủ trả null), đường xu hướng 8 tuần (SVG của bộ thành phần). Nhãn "dự báo tham khảo, tính theo quy tắc".
// - Điện thoại (≤ 900px): chỉ danh sách việc và hai số dự báo; bảng dự báo và xu hướng ẩn (lớp bo-cuc-chi-may-tinh), không tràn ngang ở 390px.
// GD-11 (docs/60 mục 15.7): bốn ô số đầu trang là hàng chỉ số chính dùng chung (HeadlineRow); hai ô số việc vẫn chỉ hiện trên máy tính.
// Mọi con số do máy chủ tính và che. Nút chỉ ẩn bớt; máy chủ vẫn quyết. Dùng bộ thành phần components/ui.
import { CalendarX2, CircleAlert, TrendingUp, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { api } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import {
  AreaLineChart, Button, ButtonLink, Card, CheckInput, DataTable, DateInput, Dialog, EmptyState, FormActions, HeadlineRow, HeadlineStat, headlineAccentForTone, Notice, PageHeader, SelectInput,
  StatusBadge, type Column,
} from '../components/ui';
import { formatDate } from '../format';
import {
  delayText, dueText, forecastDateText, HIDDEN, levelText, levelTone, moneyOrNull, moneyText, overrunText, projectQuery, scheduleInputsText, schedulePath,
  tomorrowVn, trendSeries, type AttentionList, type AttentionView, type CostRow, type ForecastView, type ScheduleRow, type TrendView,
} from '../command/model';
import { sourcePath } from '../reminders/model';
import { href } from '../router';
import { AssistantButton } from '../assistant/AssistantShell';
import { ExecutiveSummary } from '../command/ExecutiveSummary';
import { readCommandFilters, rememberCommandScroll, syncCommandFilters, takeCommandScroll } from '../command/filter-url';

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}

type NamedSchedule = ScheduleRow & { duAnId: string; tenDuAn: string };
type NamedCost = CostRow & { duAnId: string; tenDuAn: string };

function HideDialog({ item, onClose, onDone }: { item: AttentionView; onClose: () => void; onDone: () => void }) {
  const min = tomorrowVn();
  const [date, setDate] = useState(min);
  const invalid = !date || date < min;
  return (
    <Dialog open title="Ẩn việc đến ngày" onClose={onClose}>
      <p>{item.tieuDe}</p>
      <DateInput label="Hiện lại vào ngày" required min={min} value={date} onChange={(e) => setDate(e.target.value)} error={date && invalid ? 'Ngày hiện lại phải sau hôm nay.' : undefined} />
      <p className="ui-chu-phu">Ẩn tạm không làm mất việc: đến ngày đã chọn, hoặc khi việc chuyển sang mức nặng hơn, việc sẽ hiện lại.</p>
      <FormActions>
        {invalid ? <Button disabled>Ẩn đến ngày</Button> : (
          <ActionButton action={() => api.put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: item.khoa, trangThai: 'TAM_AN', anDenNgay: date })} onDone={onDone}>
            Ẩn đến {formatDate(date)}
          </ActionButton>
        )}
        <Button variant="phu" onClick={onClose}>Đóng</Button>
      </FormActions>
    </Dialog>
  );
}

function AttentionCard({ item, projectName, onChanged, onHide }: { item: AttentionView; projectName: (id: string | null) => string; onChanged: () => void; onHide: () => void }) {
  const open = sourcePath(item.loai, item.nguonId, item.duAnId, item.khoaNhac);
  const money = moneyOrNull(item.soTien);
  const setState = (trangThai: 'DA_XEM' | 'BO_DANH_DAU') => api.put('/dieu-hanh/viec-can-xu-ly/trang-thai', { khoa: item.khoa, trangThai });
  return (
    <li className="ui-the ui-the-gon" aria-label={`${levelText(item.muc)}: ${item.tieuDe}`}>
      <span>
        <StatusBadge tone={levelTone(item.muc)}>{levelText(item.muc)}</StatusBadge> <StatusBadge tone="nhap">{item.tenLoai}</StatusBadge>{' '}
        {item.daXem && <StatusBadge tone="nhap">Đã xem</StatusBadge>}{' '}
        {item.daGiaoViec && <StatusBadge tone="tin">{`Đã giao việc${item.daGiaoViec.so ? ` ${item.daGiaoViec.so}` : ''}`}</StatusBadge>}
      </span>
      <strong>{item.tieuDe}</strong>
      <span className="ui-chu-phu ui-chu-nho">
        {projectName(item.duAnId)} · {dueText(item)}
        {money ? ` · ${money}` : ''}
        {item.soCanhBao > 1 ? ` · gộp ${item.soCanhBao} cảnh báo` : ''}
      </span>
      <span>{item.lyDo}</span>
      <span className="ui-chu-phu">Đề xuất: {item.deXuat}</span>
      <span className="ui-thanh" role="group" aria-label={`Thao tác với việc: ${item.tieuDe}`}>
        {open && <ButtonLink small variant="phu" href={href(open)}>Mở</ButtonLink>}
        {item.daGiaoViec ? (
          <ButtonLink small variant="phu" href={href(item.daGiaoViec.duongDan)}>Xem việc đã giao</ButtonLink>
        ) : (
          <ButtonLink small href={href(item.giaoViec.duongDan)}>Giao việc</ButtonLink>
        )}
        {item.daXem ? (
          <ActionButton small variant="chu" action={() => setState('BO_DANH_DAU')} onDone={onChanged}>Bỏ đánh dấu</ActionButton>
        ) : (
          <ActionButton small variant="chu" action={() => setState('DA_XEM')} onDone={onChanged}>Đã xem</ActionButton>
        )}
        <Button small variant="chu" onClick={onHide}>Ẩn đến…</Button>
      </span>
    </li>
  );
}

/** Số việc hiện sẵn ở khối "Việc cần xử lý" (độ dài danh sách trên màn hình, không phải ngưỡng nghiệp vụ). */
export const ATTENTION_FIRST = 10;

function AttentionBlock({ list, projectName, reload, all, setAll }: { list: AttentionList; projectName: (id: string | null) => string; reload: () => void; all: boolean; setAll: (all: boolean) => void }) {
  const [hiding, setHiding] = useState<AttentionView | null>(null);
  // GD-18 (docs/60 mục 15.12): trang không kéo dài theo số việc — hiện ATTENTION_FIRST việc đầu bảng, bấm mới mở hết.
  // GD-25c: trạng thái "Xem thêm" do trang giữ (nằm trên địa chỉ) để Quay lại từ một việc vẫn hiện đủ danh sách.
  // GD-25c: bấm một đường dẫn trong danh sách (Mở, Giao việc, Xem việc đã giao) thì nhớ vị trí cuộn để Quay lại về đúng chỗ.
  const onListClick = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('a[href]')) rememberCommandScroll();
  };
  const t = list.tongHop;
  const shown = all ? list.viec : list.viec.slice(0, ATTENTION_FIRST);
  return (
    <Card title={`Việc cần xử lý (${t.tong}: ${t.do} đỏ, ${t.vang} vàng)`}>
      <details className="ui-chu-phu">
        <summary>Cách xếp hạng</summary>
        <p>Xếp hạng: {list.quyTacXepHang}</p>
      </details>
      {t.tong > list.viec.length && <p className="ui-chu-phu">Đang hiện {list.viec.length} việc đầu bảng (tối đa {t.hienToiDa} theo cấu hình).</p>}
      {t.dangAn > 0 && <p className="ui-chu-phu">{t.dangAn} việc đang ẩn tạm — sẽ hiện lại đúng ngày đã chọn hoặc khi mức nặng lên.</p>}
      {list.viec.length === 0 ? (
        <EmptyState title="Không có việc nào cần xử lý." hint="Hạn quá hoặc sắp đến, tiến độ và chi phí vượt, công nợ quá hạn, chứng từ chờ duyệt sẽ hiện ở đây." />
      ) : (
        <ul className="ui-ds-the" aria-label="Việc cần xử lý" onClickCapture={onListClick}>
          {shown.map((item) => (
            <AttentionCard key={item.khoa} item={item} projectName={projectName} onChanged={reload} onHide={() => setHiding(item)} />
          ))}
        </ul>
      )}
      {list.viec.length > ATTENTION_FIRST && (
        <div className="ui-hanh-dong">
          <Button variant="phu" onClick={() => setAll(!all)} aria-expanded={all}>
            {all ? `Thu gọn, chỉ hiện ${ATTENTION_FIRST} việc đầu` : `Xem thêm ${list.viec.length - ATTENTION_FIRST} việc`}
          </Button>
        </div>
      )}
      {hiding && (
        <HideDialog
          item={hiding}
          onClose={() => setHiding(null)}
          onDone={() => {
            setHiding(null);
            reload();
          }}
        />
      )}
    </Card>
  );
}

function ScheduleForecastBlock({ f }: { f: ForecastView }) {
  const [all, setAll] = useState(false);
  const rows: NamedSchedule[] = f.duAn.flatMap((d) => d.tienDo.map((r) => ({ ...r, duAnId: d.duAnId, tenDuAn: d.tenDuAn })));
  const shown = all ? rows : rows.filter((r) => r.muc !== null);
  const columns: Column<NamedSchedule>[] = [
    { key: 'duAn', header: 'Dự án', render: (r) => r.tenDuAn },
    {
      key: 'doiTuong', header: 'Hạng mục / mốc', wide: true,
      render: (r) => <a href={href(schedulePath(r.duAnId, r))}>{`${r.loai === 'MOC_HOP_DONG' ? 'Mốc hợp đồng: ' : ''}${r.ma ? `${r.ma} ` : ''}${r.ten}`}</a>,
    },
    { key: 'keHoach', header: 'Kế hoạch kết thúc', render: (r) => formatDate(r.keHoachKetThuc) },
    { key: 'duBao', header: 'Dự báo kết thúc', render: (r) => forecastDateText(r) },
    { key: 'm12', header: 'Dự kiến theo % thực tế (M12)', render: (r) => formatDate(r.duKienM12) },
    { key: 'moc', header: 'Mốc hợp đồng (ngày hiện hành)', render: (r) => (r.mocHopDong ? `${formatDate(r.mocHopDong.ngayHienHanh)}${r.mocHopDong.daDat ? ' (đã đạt)' : ''}` : '—') },
    { key: 'tre', header: 'Trễ', render: (r) => delayText(r) },
    { key: 'muc', header: 'Mức', render: (r) => <StatusBadge tone={levelTone(r.muc)}>{levelText(r.muc)}</StatusBadge> },
    { key: 'dauVao', header: 'Đầu vào', render: (r) => scheduleInputsText(r) },
  ];
  return (
    <Card title="Dự báo tiến độ" className="bo-cuc-chi-may-tinh">
      <p className="ui-chu-phu">{f.nhan}. {f.quyTac.tienDo}</p>
      <p className="ui-chu-phu">
        Năng suất lấy {f.nguong.soNgayNangSuat} ngày làm việc gần nhất; trễ quá {f.nguong.treDoNgayLamViec} ngày làm việc hoặc trễ mốc hợp đồng là đỏ. Cột "Dự kiến theo % thực tế"
        là cách tính tuyến tính của màn hình Tiến độ, để so.
      </p>
      <CheckInput checked={all} onChange={(e) => setAll(e.target.checked)}>Hiện cả hạng mục không cảnh báo</CheckInput>
      <DataTable
        caption="Dự báo tiến độ theo hạng mục và mốc hợp đồng"
        columns={columns}
        rows={shown}
        rowKey={(r) => `${r.duAnId}:${r.loai}:${r.doiTuongId}`}
        rowTone={(r) => (r.muc === 'DO' ? 'loi' : undefined)}
        empty={{ title: all ? 'Chưa có dự án nào có bản tiến độ đang dùng.' : 'Không có hạng mục hay mốc nào có nguy cơ trễ.' }}
      />
    </Card>
  );
}

function CostForecastBlock({ f }: { f: ForecastView }) {
  const [all, setAll] = useState(false);
  const visible = f.duAn.filter((d) => d.chiPhi);
  const hidden = f.duAn.filter((d) => d.chiPhiKhongDuocXem);
  const rows: NamedCost[] = visible.flatMap((d) => d.chiPhi!.o.map((o) => ({ ...o, duAnId: d.duAnId, tenDuAn: d.tenDuAn })));
  const shown = all ? rows : rows.filter((r) => r.muc !== null || r.biChe);
  const masked = (r: NamedCost, v: string | null) => (r.biChe ? `${HIDDEN} (có phần thầu phụ)` : moneyText(v, '—'));
  const columns: Column<NamedCost>[] = [
    { key: 'duAn', header: 'Dự án', render: (r) => <a href={href(`du-an/${r.duAnId}/chi-phi`)}>{r.tenDuAn}</a> },
    { key: 'o', header: 'Hạng mục — khoản mục', wide: true, render: (r) => `${r.hangMuc} — ${r.khoanMuc}` },
    { key: 'duToan', header: 'Dự toán đã duyệt', numeric: true, render: (r) => moneyText(r.duToan, '—') },
    { key: 'm12', header: 'Dự báo M12 (thực tế + cam kết)', numeric: true, render: (r) => masked(r, r.duBaoM12) },
    { key: 'donGia', header: 'Dự báo theo đơn giá thực tế', numeric: true, render: (r) => masked(r, r.duBaoDonGia) },
    { key: 'chon', header: 'Dự báo dùng để so', numeric: true, render: (r) => masked(r, r.duBaoChon) },
    { key: 'vuot', header: 'Vượt dự toán', numeric: true, render: (r) => (r.biChe ? '—' : overrunText(r.vuotPhanVan)) },
    { key: 'muc', header: 'Mức', render: (r) => (r.biChe ? '—' : <StatusBadge tone={levelTone(r.muc)}>{levelText(r.muc)}</StatusBadge>) },
    {
      key: 'dauVao', header: 'Đầu vào',
      render: (r) => `${r.dauVao.dong.length} dòng khối lượng, đơn giá ${formatDate(r.dauVao.tuNgay)}–${formatDate(r.dauVao.denNgay)}${r.dauVao.soDongThieuSoLieu ? `, ${r.dauVao.soDongThieuSoLieu} dòng thiếu số liệu` : ''}`,
    },
  ];
  if (!visible.length && !hidden.length) return null;
  return (
    <Card title="Dự báo chi phí" className="bo-cuc-chi-may-tinh">
      <p className="ui-chu-phu">{f.nhan}. {f.quyTac.chiPhi}</p>
      <p className="ui-chu-phu">Đơn giá thực tế lấy {f.quyTac.soNgayDonGia} ngày gần nhất; vượt đến {overrunText(f.nguong.vuotDoPhanVan)} là vàng, trên mức đó là đỏ.</p>
      {hidden.length > 0 && (
        <Notice tone="tin" passive>
          Dự báo chi phí {HIDDEN} ở {hidden.length === f.duAn.length ? 'mọi dự án' : `dự án: ${hidden.map((d) => d.tenDuAn).join(', ')}`} (cần quyền xem chi phí).
        </Notice>
      )}
      {visible.length > 0 && (
        <>
          <CheckInput checked={all} onChange={(e) => setAll(e.target.checked)}>Hiện cả ô không cảnh báo</CheckInput>
          <DataTable
            caption="Dự báo chi phí theo hạng mục và khoản mục"
            columns={columns}
            rows={shown}
            rowKey={(r) => `${r.duAnId}:${r.hangMucId ?? 'CHUNG'}:${r.khoanMucId}`}
            rowTone={(r) => (r.muc === 'DO' ? 'loi' : undefined)}
            empty={{ title: all ? 'Chưa có dự toán đã duyệt.' : 'Không có ô chi phí nào có nguy cơ vượt.' }}
          />
        </>
      )}
    </Card>
  );
}

/** Issue #52 X11: báo rõ khi có ô chi phí bị che, để chỗ trống trên biểu đồ không bị hiểu là 0. */
export function hiddenCostNote(s: Pick<ReturnType<typeof trendSeries>, 'chiPhiBiChe' | 'chiPhiNguyCo' | 'coChiPhi'>): string | null {
  const weeks = s.chiPhiBiChe.filter((n) => n > 0).length;
  if (weeks === 0) return null;
  return s.coChiPhi
    ? `${weeks} tuần có ô chi phí bạn không được xem: tuần không thấy ô chi phí nào để trống, tuần còn lại chỉ đếm ô bạn thấy.`
    : `Bạn không được xem chi phí của các dự án có bản chụp (${weeks} tuần): không vẽ đường chi phí.`;
}

function TrendBlock({ duAnId }: { duAnId: string }) {
  const trend = useLoad(() => api.get<TrendView>(`/dieu-hanh/du-bao/xu-huong${projectQuery(duAnId)}`), [duAnId]);
  return (
    <Card title="Xu hướng dự báo 8 tuần" className="bo-cuc-chi-may-tinh">
      <Status state={trend}>
        {(t) => {
          const s = trendSeries(t);
          const series = [
            { key: 'td-do', label: 'Tiến độ đỏ', color: 'loi' as const, points: s.tienDoDo, area: false },
            { key: 'td-vang', label: 'Tiến độ vàng', color: 'cho' as const, points: s.tienDoVang, area: false },
            ...(s.coChiPhi ? [{ key: 'cp', label: 'Ô chi phí nguy cơ vượt', color: 'chinh' as const, points: s.chiPhiNguyCo, area: false, dashed: true }] : []),
          ];
          return (
            <>
              <p className="ui-chu-phu">Số đối tượng có nguy cơ theo bản chụp dự báo mỗi thứ Hai ({s.soTuanCoChup}/{t.soTuan} tuần có bản chụp).</p>
              {hiddenCostNote(s) && <p className="ui-chu-phu">{hiddenCostNote(s)}</p>}
              <AreaLineChart
                title="Số đối tượng có nguy cơ theo tuần"
                categories={s.categories}
                series={series}
                valueFormat="count"
                showTableToggle
                empty={s.soTuanCoChup === 0 ? { title: 'Chưa có bản chụp dự báo nào.', hint: 'Phần mềm tự chụp dự báo mỗi thứ Hai.' } : undefined}
              />
            </>
          );
        }}
      </Status>
    </Card>
  );
}

export function CommandCenterPage() {
  // GD-25c: bộ lọc đọc từ địa chỉ khi mở, ghi lại lên địa chỉ khi đổi (command/filter-url.ts).
  const [initial] = useState(() => readCommandFilters(typeof window === 'undefined' ? '' : window.location.hash));
  const [duAnId, setDuAnId] = useState(initial.duAnId);
  const [all, setAll] = useState(initial.all);
  useEffect(() => syncCommandFilters({ duAnId, all }), [duAnId, all]);
  const query = projectQuery(duAnId);
  const projects = useLoad(() => api.get<ProjectOption[]>('/du-an'), []);
  const list = useLoad(() => api.get<AttentionList>(`/dieu-hanh/viec-can-xu-ly${query}`), [query]);
  const forecast = useLoad(() => api.get<ForecastView>(`/dieu-hanh/du-bao${query}`), [query]);
  const projectList = Array.isArray(projects.data) ? projects.data : [];
  const projectName = (id: string | null) => {
    if (!id) return 'Không thuộc dự án';
    const p = projectList.find((x) => x.id === id);
    return p ? `${p.code} – ${p.name}` : (forecast.data?.duAn.find((d) => d.duAnId === id)?.tenDuAn ?? '');
  };
  // GD-25c: quay lại từ một việc thì cuộn về chỗ cũ, một lần, khi danh sách đã tải xong (trước đó trang còn ngắn).
  const restored = useRef(false);
  const loaded = list.data !== undefined && list.data !== null;
  useEffect(() => {
    if (!loaded || restored.current) return;
    restored.current = true;
    const y = takeCommandScroll();
    if (y !== null) window.scrollTo(0, y);
  }, [loaded]);
  const t = list.data?.tongHop;
  const ft = forecast.data?.tongHop;
  const costTotal = ft ? (ft.chiPhiDo === null ? null : ft.chiPhiDo + (ft.chiPhiVang ?? 0)) : undefined;
  return (
    <section>
      <PageHeader
        title="Điều hành"
        actions={
          <>
            <SelectInput label="Dự án" value={duAnId} onChange={(e) => setDuAnId(e.target.value)}>
              <option value="">Tất cả dự án của tôi</option>
              {projectList.map((p) => <option key={p.id} value={p.id}>{p.code} – {p.name}</option>)}
            </SelectInput>
            <AssistantButton projectId={duAnId || null} />
          </>
        }
      />
      {/* GD-17: khối đầu trang theo bản mẫu V2; chỉ hiện khi xem toàn công ty. */}
      {!duAnId && <ExecutiveSummary />}
      <HeadlineRow label="Bốn chỉ số chính">
        <HeadlineStat label="Việc đỏ" value={t ? t.do : '…'} accent={t ? headlineAccentForTone(t.do ? 'loi' : 'dat') : 'xam'} icon={<TriangleAlert />} note="quá hạn hoặc đã vượt" className="bo-cuc-chi-may-tinh" />
        <HeadlineStat label="Việc vàng" value={t ? t.vang : '…'} accent={t ? headlineAccentForTone(t.vang ? 'cho' : 'dat') : 'xam'} icon={<CircleAlert />} note="sắp đến hạn" className="bo-cuc-chi-may-tinh" />
        <HeadlineStat label="Mốc nguy cơ trễ" value={ft ? ft.mocNguyCoTre : '…'} accent={ft ? headlineAccentForTone(ft.mocNguyCoTre ? 'loi' : 'dat') : 'xam'} icon={<CalendarX2 />} note="mốc hợp đồng dự báo trễ" />
        <HeadlineStat
          label="Ô chi phí nguy cơ vượt"
          value={costTotal === undefined ? '…' : costTotal}
          accent={costTotal === undefined || costTotal === null ? 'xam' : headlineAccentForTone(costTotal ? 'loi' : 'dat')}
          icon={<TrendingUp />}
          note={costTotal === null ? HIDDEN : ft && ft.chiPhiDo !== null ? `${ft.chiPhiDo} đỏ, ${ft.chiPhiVang ?? 0} vàng` : undefined}
        />
      </HeadlineRow>
      <Status state={list}>{(l) => <AttentionBlock list={l} projectName={projectName} reload={list.reload} all={all} setAll={setAll} />}</Status>
      <Status state={forecast}>
        {(f) => (
          <>
            <ScheduleForecastBlock f={f} />
            <CostForecastBlock f={f} />
          </>
        )}
      </Status>
      <TrendBlock duAnId={duAnId} />
    </section>
  );
}
