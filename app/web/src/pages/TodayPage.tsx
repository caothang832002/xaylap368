// M26-2 (docs/58 mục C.5 số 1, nội dung C.1): trang Hôm nay.
// Thẻ danh sách gọn, vùng bấm 44px, nút làm nhanh là lưới 2 cột trên điện thoại (ui.css).
// GD-11 (docs/60 mục 15.7): đầu trang là hàng bốn chỉ số chính (HeadlineRow); họp hôm nay chuyển xuống dưới "Việc của tôi",
// lựa chọn trang đầu sau đăng nhập gập lại ở cuối trang.
// KT-VT-3 (issue #53): bấm ô "Quá hạn"/"Đến hạn hôm nay" lọc đúng mức gấp (khớp cách máy chủ đếm: mucGap QUA_HAN/DEN_HAN);
// ô "Chờ tôi xử lý" đếm toàn bộ việc đang chờ (today.controller.ts) nên mở "Tất cả", không mở riêng nhóm Tôi duyệt.
import { useState } from "react";
import {
  AlarmClock,
  BellRing,
  CalendarClock,
  ClipboardList,
} from "lucide-react";
import { api } from "../api";
import { errorText, Status, useLoad } from "../components/common";
import {
  Avatar,
  Button,
  ButtonLink,
  Card,
  Collapsible,
  EmptyState,
  HeadlineRow,
  HeadlineStat,
  headlineAccentForTone,
  Notice,
  PageHeader,
  SelectInput,
  StatusBadge,
} from "../components/ui";
import { formatDate } from "../format";
import { href } from "../router";
import { useWorkingProject } from "../layout/working-project";
import { TodayMeetings } from "./MeetingBlocks";
import { RoleToday } from "../ux/RoleToday";
import {
  GROUP_LABELS,
  HOME_PAGE_LABELS,
  URGENCY_LABELS,
  urgencyTone,
  type HomePageView,
  type TaskGroupFilter,
  type UrgencyFilter,
  type TodayTask,
  type TodayView,
} from "../today/model";

const GROUPS: TaskGroupFilter[] = [
  "TAT_CA",
  "TOI_LAM",
  "TOI_DUYET",
  "TOI_GIAO",
  "TOI_THEO_DOI",
];
/** GD-19: số việc hiện trước trong "Việc của tôi" và số nhắc hạn chưa đọc hiện trên trang Hôm nay. */
export const TODAY_FIRST = 20;
export const REMINDER_FIRST = 5;

function HomePreference() {
  const home = useLoad(() => api.get<HomePageView>("/trang-dau"), []);
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (home.loading && !home.data) return null;
  if (home.error) return <Notice tone="loi">{home.error}</Notice>;
  if (!home.data?.doiDuoc) return null;
  const current = value ?? home.data.trang;
  return (
    <Collapsible title="Cài đặt trang đầu">
      <SelectInput
        label="Trang đầu sau đăng nhập"
        hint="Lần sau mở phần mềm sẽ vào trang này. Chọn Hôm nay, Tổng quan hoặc Dự án."
        error={error}
        value={current}
        onChange={async (e) => {
          const next = e.target.value;
          const previous = current;
          setValue(next);
          setError(null);
          try {
            await api.put("/trang-dau", { trang: next });
          } catch (err) {
            setValue(previous);
            setError(errorText(err));
          }
        }}
      >
        {home.data.luaChon.map((code) => (
          <option key={code} value={code}>
            {HOME_PAGE_LABELS[code] ?? code}
          </option>
        ))}
      </SelectInput>
    </Collapsible>
  );
}

function TaskCard({ item }: { item: TodayTask }) {
  const due = item.han ? `Hạn ${formatDate(item.han)}` : "Không có hạn";
  return (
    <li>
      <a className="ui-the ui-the-gon" href={href(item.duongDan)}>
        <span className="ui-the-gon-dau">
          <strong>{item.tieuDe}</strong>
          <StatusBadge tone={urgencyTone(item.mucGap)}>
            {URGENCY_LABELS[item.mucGap] ?? item.mucGap}
          </StatusBadge>
        </span>
        <span className="ui-chu-phu ui-chu-nho ui-hom-nay-phu">
          {item.tenDuAn && <Avatar name={item.tenDuAn} size="sm" decorative />}
          <span>
            {item.tenNguon} · {GROUP_LABELS[item.nhom] ?? item.nhom} ·{" "}
            {item.tenDuAn ?? "Không thuộc dự án"} · {due}
          </span>
        </span>
      </a>
    </li>
  );
}

export function TodayPage({ projectId }: { projectId?: string | null }) {
  const fromShell = useWorkingProject();
  const selected = projectId !== undefined ? projectId : fromShell;
  const query = selected ? `?duAnId=${encodeURIComponent(selected)}` : "";
  const board = useLoad(() => api.get<TodayView>(`/hom-nay${query}`), [query]);
  const [group, setGroup] = useState<TaskGroupFilter>("TAT_CA");
  // Lọc thêm theo mức gấp khi bấm ô chỉ số; null là không lọc.
  const [urgency, setUrgency] = useState<UrgencyFilter | null>(null);
  const openSlice = (nextGroup: TaskGroupFilter, nextUrgency: UrgencyFilter | null) => {
    setGroup(nextGroup);
    setUrgency(nextUrgency);
    setShown(TODAY_FIRST);
  };
  // GD-19: danh sách việc dài (hàng chục thẻ) chỉ hiện TODAY_FIRST việc đầu, bấm "Xem thêm" mới mở tiếp.
  const [shown, setShown] = useState(TODAY_FIRST);

  return (
    <section>
      <PageHeader title="Hôm nay">
        Việc đến hạn, đang chờ bạn và kế hoạch tuần của dự án bạn có vai trò.
      </PageHeader>
      <Status state={board}>
        {(data) => {
          const inGroup = group === "TAT_CA" ? data.muc : data.nhom[group];
          const rows = urgency ? inGroup.filter((item) => item.mucGap === urgency) : inGroup;
          const weekFrom = formatDate(data.keHoachTuan.tu);
          const weekTo = formatDate(data.keHoachTuan.den);
          return (
            <>
              <RoleToday projectId={selected} tasks={data.muc} />
              <HeadlineRow label="Bốn chỉ số chính">
                {/* GD-8, GD-11: thẻ lớn có biểu tượng tròn; bấm mở danh sách gốc (lọc nhóm việc hoặc sổ nhắc hạn). */}
                <HeadlineStat
                  label="Quá hạn"
                  value={data.kpi.quaHan}
                  accent={headlineAccentForTone(
                    data.kpi.quaHan > 0 ? "loi" : "dat",
                  )}
                  icon={<AlarmClock />}
                  note="việc đã qua hạn"
                  onClick={() => openSlice("TAT_CA", "QUA_HAN")}
                  ariaLabel={`Quá hạn: ${data.kpi.quaHan}. Xem các việc quá hạn`}
                />
                <HeadlineStat
                  label="Đến hạn hôm nay"
                  value={data.kpi.denHanHomNay}
                  accent={headlineAccentForTone(
                    data.kpi.denHanHomNay > 0 ? "cho" : "dat",
                  )}
                  icon={<CalendarClock />}
                  note="cần xong trong hôm nay"
                  onClick={() => openSlice("TAT_CA", "DEN_HAN")}
                  ariaLabel={`Đến hạn hôm nay: ${data.kpi.denHanHomNay}. Xem các việc đến hạn hôm nay`}
                />
                <HeadlineStat
                  label="Chờ tôi xử lý"
                  value={data.kpi.choToiXuLy}
                  accent={headlineAccentForTone(
                    data.kpi.choToiXuLy > 0 ? "tin" : "dat",
                  )}
                  icon={<ClipboardList />}
                  note="việc đang chờ tôi"
                  onClick={() => openSlice("TAT_CA", null)}
                  ariaLabel={`Chờ tôi xử lý: ${data.kpi.choToiXuLy}. Xem tất cả việc đang chờ`}
                />
                <HeadlineStat
                  label="Nhắc hạn chưa đọc"
                  value={data.kpi.nhacHanChuaDoc}
                  accent={headlineAccentForTone(
                    data.kpi.nhacHanChuaDoc > 0 ? "cho" : "dat",
                  )}
                  icon={<BellRing />}
                  note="mở sổ nhắc hạn"
                  href={href("nhac-han")}
                  ariaLabel={`Nhắc hạn chưa đọc: ${data.kpi.nhacHanChuaDoc}. Mở sổ nhắc hạn`}
                />
              </HeadlineRow>
              {data.loiNguon.map((failure) => (
                <Notice key={failure.ma} tone="cho" passive>
                  {failure.ghiChu}
                </Notice>
              ))}
              <Card title="Làm nhanh">
                {data.lamNhanh.length > 0 ? (
                  <div
                    className="ui-luoi-lam-nhanh"
                    role="group"
                    aria-label="Nút làm nhanh"
                  >
                    {data.lamNhanh.map((action) => (
                      <ButtonLink
                        key={action.ma}
                        href={href(action.duongDan)}
                        variant="phu"
                      >
                        {action.ten}
                      </ButtonLink>
                    ))}
                  </div>
                ) : (
                  <p className="ui-chu-phu">
                    {data.ghiChuLamNhanh ??
                      "Không có nút làm nhanh cho vai trò của bạn ở dự án này."}
                  </p>
                )}
              </Card>
              <Card title="Việc của tôi">
                {data.muc.length === 0 ? (
                  <EmptyState
                    title="Hôm nay bạn không có việc nào đang chờ."
                    hint="Nhật ký, biên bản, đề trình, tồn tại, đơn mua và các việc khác sẽ hiện ở đây khi đến lượt bạn."
                  />
                ) : (
                  <>
                    <div
                      className="ui-thanh"
                      role="group"
                      aria-label="Lọc theo nhóm việc"
                    >
                      {GROUPS.map((code) => {
                        const count =
                          code === "TAT_CA"
                            ? data.muc.length
                            : data.nhom[code].length;
                        const label =
                          code === "TAT_CA" ? "Tất cả" : GROUP_LABELS[code];
                        return (
                          <Button
                            key={code}
                            variant={group === code && !urgency ? "chinh" : "phu"}
                            aria-pressed={group === code && !urgency}
                            onClick={() => openSlice(code, null)}
                          >
                            {label} ({count})
                          </Button>
                        );
                      })}
                    </div>
                    {urgency && (
                      <p className="ui-chu-phu" role="status">
                        Đang lọc: {URGENCY_LABELS[urgency]} ({rows.length} việc).{" "}
                        <Button variant="chu" small onClick={() => openSlice("TAT_CA", null)}>
                          Bỏ lọc
                        </Button>
                      </p>
                    )}
                    {rows.length === 0 ? (
                      <EmptyState title={urgency ? "Không có việc nào ở mức này." : "Không có việc trong nhóm này."} />
                    ) : (
                      <>
                        <ul className="ui-ds-the" aria-label="Việc hôm nay">
                          {rows.slice(0, shown).map((item) => (
                            <TaskCard
                              key={`${item.maNguon}:${item.nhom}:${item.doiTuongId}`}
                              item={item}
                            />
                          ))}
                        </ul>
                        {rows.length > shown && (
                          <Button
                            variant="phu"
                            onClick={() => setShown((n) => n + TODAY_FIRST)}
                          >
                            Xem thêm{" "}
                            {Math.min(TODAY_FIRST, rows.length - shown)} việc
                            (còn {rows.length - shown})
                          </Button>
                        )}
                      </>
                    )}
                  </>
                )}
              </Card>
              <TodayMeetings />
              {data.nhacHan.muc.length > 0 && (
                <Card
                  title="Nhắc hạn chưa đọc"
                  actions={
                    <ButtonLink href={href("nhac-han")} variant="chu">
                      Mở sổ nhắc hạn
                    </ButtonLink>
                  }
                >
                  <ul className="ui-ds-the" aria-label="Nhắc hạn chưa đọc">
                    {data.nhacHan.muc.slice(0, REMINDER_FIRST).map((item) => (
                      <li key={item.id}>
                        <a
                          className="ui-the ui-the-gon"
                          href={href("nhac-han")}
                        >
                          <strong>{item.noiDung}</strong>
                          <span className="ui-chu-phu ui-chu-nho">
                            {item.tenDuAn ?? "Không thuộc dự án"} ·{" "}
                            {formatDate(item.hetHan)}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                  {data.nhacHan.muc.length > REMINDER_FIRST && (
                    <p className="ui-chu-phu ui-chu-nho">
                      Còn {data.nhacHan.muc.length - REMINDER_FIRST} nhắc hạn
                      khác trong sổ nhắc hạn.
                    </p>
                  )}
                </Card>
              )}
              <Card title="Kế hoạch tuần này">
                <p className="ui-chu-phu">
                  Tuần {weekFrom} – {weekTo}.
                  {data.keHoachTuan.ghiChu ? ` ${data.keHoachTuan.ghiChu}` : ""}
                </p>
                {data.keHoachTuan.keHoach.length > 0 && (
                  <ul className="ui-ds-the" aria-label="Kế hoạch tuần này">
                    {data.keHoachTuan.keHoach.map((item) => (
                      <li
                        key={`${item.duAnId}:${item.hopDongId}:${item.tieuDe}`}
                      >
                        <a
                          className="ui-the ui-the-gon"
                          href={href(
                            `du-an/${item.duAnId}/tien-do/ke-hoach-ky`,
                          )}
                        >
                          <strong>{item.tieuDe}</strong>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Bản tin sáng">
                <p className="ui-chu-phu">
                  {data.banTinSang.ghiChu ??
                    (data.banTinSang.coPhanHe ? "Chưa có bản tin." : "")}
                </p>
              </Card>
              <Card title="Dự án gần đây">
                {data.duAnGanDay.length === 0 ? (
                  <p className="ui-chu-phu">Chưa có dự án nào vừa mở.</p>
                ) : (
                  <ul className="ui-ds-the" aria-label="Dự án gần đây">
                    {data.duAnGanDay.map((project) => (
                      <li key={project.id}>
                        <a
                          className="ui-the ui-the-gon ui-hom-nay-du-an"
                          href={href(`du-an/${project.id}`)}
                        >
                          <Avatar
                            name={project.ten}
                            seed={project.id}
                            size="sm"
                            decorative
                          />
                          <strong>
                            {project.ma} — {project.ten}
                          </strong>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </>
          );
        }}
      </Status>
      <HomePreference />
    </section>
  );
}
