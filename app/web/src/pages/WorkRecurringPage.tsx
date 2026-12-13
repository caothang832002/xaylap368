// M20-3 (docs/53 mục 6.6): mẫu việc định kỳ — danh sách, lập, sửa, xem việc đã sinh. Không xóa mẫu; tắt bằng "Đang chạy".
import { useState } from "react";
import { api } from "../api";
import { errorText, Status, useLoad } from "../components/common";
import {
  Breadcrumb,
  Button,
  ButtonLink,
  CheckInput,
  DataTable,
  DateInput,
  FormActions,
  FormSection,
  Notice,
  PageHeader,
  Pagination,
  pageRows,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
  type Column,
} from "../components/ui";
import { formatDate } from "../format";
import { href } from "../router";
import {
  RECURRING_RULE_LABELS,
  TASK_STATUS_LABELS,
  WEEKDAY_LABELS,
  statusTone,
  type RecurringBrief,
  type RecurringDetail,
  type WorkPerson,
} from "../work/model";
import { PersonSearch } from "../work/PersonSearch";

interface ProjectOption {
  id: string;
  code: string;
  name: string;
}
interface UnitOption {
  id: string;
  name: string;
}

export const RECURRING_PAGE_SIZE = 20;

export function WorkRecurringPage() {
  const state = useLoad(
    () => api.get<RecurringBrief[]>("/cong-viec/dinh-ky"),
    [],
  );
  // GD-19: hàng chục mẫu thì chia trang, mỗi trang RECURRING_PAGE_SIZE mẫu.
  const [page, setPage] = useState(1);
  return (
    <section>
      <Breadcrumb
        items={[
          { label: "Việc của tôi", href: href("cong-viec") },
          { label: "Việc định kỳ" },
        ]}
      />
      <PageHeader title="Việc định kỳ" />
      <TemplateForm onDone={state.reload} />
      <Status state={state}>
        {(rows) => {
          const current = pageRows(rows, page, RECURRING_PAGE_SIZE);
          return (
            <>
              <ul className="ui-ds-the">
                {rows.length === 0 && (
                  <li className="ui-the ui-the-gon">
                    Chưa có mẫu việc định kỳ.
                  </li>
                )}
                {current.rows.map((row) => (
                  <li key={row.id} className="ui-the ui-the-gon">
                    <div className="ui-the-gon-dau">
                      <a href={href(`cong-viec/dinh-ky/${row.id}`)}>
                        {row.tieuDe}
                      </a>
                      <StatusBadge tone={row.dangBat ? "dat" : "nhap"}>
                        {row.dangBat ? "Đang chạy" : "Đã tắt"}
                      </StatusBadge>
                    </div>
                    <p className="ui-chu-phu">
                      {RECURRING_RULE_LABELS[row.quyLuat] ?? row.quyLuat} · đã
                      sinh {row.soViecDaSinh ?? 0} việc · bỏ qua{" "}
                      {row.soKyBoQua ?? 0} kỳ
                    </p>
                  </li>
                ))}
              </ul>
              <Pagination
                page={current.page}
                pageSize={RECURRING_PAGE_SIZE}
                total={rows.length}
                onChange={setPage}
              />
            </>
          );
        }}
      </Status>
    </section>
  );
}

export function WorkRecurringDetailPage({ id }: { id: string }) {
  const state = useLoad(
    () => api.get<RecurringDetail>(`/cong-viec/dinh-ky/${id}`),
    [id],
  );
  return (
    <section>
      <Breadcrumb
        items={[
          { label: "Việc định kỳ", href: href("cong-viec/dinh-ky") },
          { label: state.data?.tieuDe ?? "Mẫu" },
        ]}
      />
      <Status state={state}>
        {(row) => (
          <>
            <PageHeader
              title={row.tieuDe}
              status={
                <StatusBadge tone={row.dangBat ? "dat" : "nhap"}>
                  {row.dangBat ? "Đang chạy" : "Đã tắt"}
                </StatusBadge>
              }
            />
            <TemplateForm initial={row} onDone={state.reload} />
            <Generated row={row} />
          </>
        )}
      </Status>
    </section>
  );
}

function Generated({ row }: { row: RecurringDetail }) {
  const columns: Column<RecurringDetail["viecDaSinh"][number]>[] = [
    {
      key: "so",
      header: "Số",
      render: (task) => <a href={href(`cong-viec/${task.id}`)}>{task.so}</a>,
    },
    {
      key: "tieu",
      header: "Tiêu đề",
      wide: true,
      render: (task) => task.tieuDe,
    },
    {
      key: "tt",
      header: "Trạng thái",
      render: (task) => (
        <StatusBadge tone={statusTone(task.trangThai)}>
          {TASK_STATUS_LABELS[task.trangThai] ?? task.trangThai}
        </StatusBadge>
      ),
    },
    {
      key: "ngay",
      header: "Ngày sinh",
      render: (task) => formatDate(task.ngaySinh),
    },
    { key: "han", header: "Hạn", render: (task) => formatDate(task.han) },
  ];
  return (
    <>
      <h2>Việc đã sinh</h2>
      <DataTable
        columns={columns}
        rows={row.viecDaSinh}
        rowKey={(task) => task.id}
        caption="Việc đã sinh từ mẫu"
        empty={{
          title: "Chưa sinh việc nào.",
          hint: "Việc sinh khi tới kỳ và mẫu đang chạy.",
        }}
      />
      <h2>Kỳ bỏ qua</h2>
      {row.kyBoQua.length === 0 ? (
        <p className="ui-chu-phu">Không có kỳ bỏ qua.</p>
      ) : (
        <ul className="ui-ds-the">
          {row.kyBoQua.map((skip) => (
            <li key={skip.ngay} className="ui-the ui-the-gon">
              {formatDate(skip.ngay)} — {skip.lyDo}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function TemplateForm({
  initial,
  onDone,
}: {
  initial?: RecurringDetail;
  onDone: () => void;
}) {
  const projects = useLoad(
    () => api.get<ProjectOption[]>("/du-an").catch(() => [] as ProjectOption[]),
    [],
  );
  const units = useLoad(
    () => api.get<UnitOption[]>("/don-vi").catch(() => [] as UnitOption[]),
    [],
  );
  const [title, setTitle] = useState(initial?.tieuDe ?? "");
  const [description, setDescription] = useState(initial?.moTa ?? "");
  const [assignee, setAssignee] = useState<WorkPerson | null>(
    initial
      ? {
          id: initial.nguoiThucHienId,
          hoTen: "Người đã chọn",
          donViId: null,
          tenDonVi: null,
          capDuoi: false,
          cungDuAn: false,
        }
      : null,
  );
  const [projectId, setProjectId] = useState(initial?.duAnId ?? "");
  const [unitId, setUnitId] = useState(initial?.donViId ?? "");
  const [rule, setRule] = useState(initial?.quyLuat ?? "HANG_TUAN");
  const [weekday, setWeekday] = useState(String(initial?.thu ?? 1));
  const [monthDay, setMonthDay] = useState(String(initial?.ngay ?? 1));
  const [offset, setOffset] = useState(String(initial?.hanSauNgay ?? 0));
  const [lines, setLines] = useState<string[]>(
    initial?.danhMuc.length ? initial.danhMuc : [""],
  );
  const [from, setFrom] = useState(initial?.tuNgay ?? "");
  const [to, setTo] = useState(initial?.denNgay ?? "");
  const [enabled, setEnabled] = useState(initial?.dangBat ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    const hanSauNgay = Number(offset);
    if (!title.trim() || !assignee || !from) {
      setError("Phải có tiêu đề, người thực hiện và ngày bắt đầu.");
      return;
    }
    if (!Number.isInteger(hanSauNgay) || hanSauNgay < 0) {
      setError("Số ngày đến hạn phải là số nguyên không âm.");
      return;
    }
    const body = {
      tieuDe: title.trim(),
      ...(description.trim()
        ? { moTa: description.trim() }
        : initial
          ? { moTa: null }
          : {}),
      nguoiThucHienId: assignee.id,
      ...(projectId ? { duAnId: projectId } : initial ? { duAnId: null } : {}),
      ...(unitId ? { donViId: unitId } : initial ? { donViId: null } : {}),
      quyLuat: rule,
      ...(rule === "HANG_TUAN" ? { thu: Number(weekday) } : {}),
      ...(rule === "HANG_THANG" || rule === "HANG_QUY"
        ? { ngay: Number(monthDay) }
        : {}),
      hanSauNgay,
      danhMuc: lines.map((line) => line.trim()).filter(Boolean),
      tuNgay: from,
      ...(to ? { denNgay: to } : initial ? { denNgay: null } : {}),
      dangBat: enabled,
    };
    setBusy(true);
    try {
      if (initial) await api.put(`/cong-viec/dinh-ky/${initial.id}`, body);
      else {
        const created = await api.post<{ id: string }>(
          "/cong-viec/dinh-ky",
          body,
        );
        window.location.hash = href(`cong-viec/dinh-ky/${created.id}`);
      }
      onDone();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {error && <Notice tone="loi">{error}</Notice>}
      <FormSection title={initial ? "Sửa mẫu" : "Mẫu mới"}>
        <TextInput
          label="Tiêu đề"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
        <TextArea
          label="Mô tả"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <SelectInput
          label="Quy luật"
          value={rule}
          onChange={(e) => setRule(e.target.value)}
        >
          {Object.entries(RECURRING_RULE_LABELS).map(([code, text]) => (
            <option key={code} value={code}>
              {text}
            </option>
          ))}
        </SelectInput>
        {rule === "HANG_TUAN" && (
          <SelectInput
            label="Thứ"
            value={weekday}
            onChange={(e) => setWeekday(e.target.value)}
          >
            {Object.entries(WEEKDAY_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
        )}
        {(rule === "HANG_THANG" || rule === "HANG_QUY") && (
          <TextInput
            label="Ngày trong tháng"
            type="number"
            min={1}
            max={31}
            value={monthDay}
            onChange={(e) => setMonthDay(e.target.value)}
          />
        )}
        <TextInput
          label="Hạn sau số ngày"
          type="number"
          min={0}
          value={offset}
          onChange={(e) => setOffset(e.target.value)}
        />
        <DateInput
          label="Từ ngày"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          required
        />
        <DateInput
          label="Đến ngày"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        <SelectInput
          label="Dự án"
          value={projectId}
          onChange={(e) => setProjectId(e.target.value)}
        >
          <option value="">Không gắn dự án</option>
          {(projects.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} — {p.name}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          label="Đơn vị"
          value={unitId}
          onChange={(e) => setUnitId(e.target.value)}
        >
          <option value="">Theo người thực hiện</option>
          {(units.data ?? []).map((unit) => (
            <option key={unit.id} value={unit.id}>
              {unit.name}
            </option>
          ))}
        </SelectInput>
        <CheckInput
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        >
          Đang chạy
        </CheckInput>
        <div className="ui-dong-lap">
          <p>
            Người thực hiện: <strong>{assignee?.hoTen ?? "Chưa chọn"}</strong>
          </p>
          <PersonSearch
            duAnId={projectId || null}
            actions={[{ label: "Làm", onPick: setAssignee }]}
          />
          {lines.map((line, index) => (
            <div className="ui-thanh" key={index}>
              <TextInput
                label={`Mục kiểm ${index + 1}`}
                value={line}
                onChange={(e) =>
                  setLines(
                    lines.map((row, i) => (i === index ? e.target.value : row)),
                  )
                }
              />
              {lines.length > 1 && (
                <Button
                  type="button"
                  variant="chu"
                  onClick={() => setLines(lines.filter((_, i) => i !== index))}
                >
                  Bỏ
                </Button>
              )}
            </div>
          ))}
          <Button
            type="button"
            variant="phu"
            onClick={() => setLines([...lines, ""])}
          >
            Thêm mục kiểm
          </Button>
        </div>
      </FormSection>
      <FormActions>
        <Button type="submit" disabled={busy}>
          {busy ? "Đang lưu…" : initial ? "Lưu mẫu" : "Tạo mẫu"}
        </Button>
        <ButtonLink variant="phu" href={href("cong-viec/dinh-ky")}>
          Danh sách mẫu
        </ButtonLink>
      </FormActions>
    </form>
  );
}
