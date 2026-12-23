// M20-5 (docs/53 mục 6.2): lập, sửa mẫu báo cáo định kỳ (danh sách phần, sắp thứ tự bằng nút lên/xuống) và xem trước với dữ liệu một đối tượng.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { canDo, errorText, Status, useLoad } from '../components/common';
import {
  Breadcrumb,
  Button,
  ButtonLink,
  Card,
  CheckInput,
  DateInput,
  FormActions,
  Notice,
  PageHeader,
  SelectInput,
  StatusBadge,
  TextArea,
  TextInput,
} from '../components/ui';
import { formatDate } from '../format';
import { ROLE_LABELS } from '../layout/menu';
import { href } from '../router';
import { WEEKDAY_LABELS, type MeView, type WorkPerson } from '../work/model';
import {
  formatDateTimeVn,
  INTERNAL_ROLES,
  moveItem,
  ORG_UNIT_TYPE_LABELS,
  PROJECT_METRIC_CODES,
  PROJECT_METRIC_LABELS,
  RECIPIENT_RULE_LABELS,
  REPORT_CYCLE_LABELS,
  REPORT_SECTION_KIND_LABELS,
  REPORT_SUBJECT_LABELS,
  WORK_KPI_OPTIONS,
  type AppliesToConfig,
  type RecipientsConfig,
  type ReportTemplate,
  type TemplatePreview,
} from '../work/periodic-report-model';
import { AutoSectionCard } from '../work/PeriodicReportSections';

interface SectionDraft {
  localKey: string;
  id?: string;
  loai: string;
  tieuDe: string;
  goiY: string;
  batBuoc: boolean;
  maChiTieu: string[];
  muc: string[];
}

interface CatalogBundle {
  units: { id: string; code: string; name: string }[];
  projects: { id: string; code: string; name: string }[];
  people: WorkPerson[];
  jobTitles: { id: string; ma: string; ten: string }[];
  kpiLibrary: { ma: string; ten: string }[];
}

function toggleValue(list: readonly string[], value: string, checked: boolean): string[] {
  const next = list.filter((x) => x !== value);
  return checked ? [...next, value] : next;
}

function defaultSections(): SectionDraft[] {
  return [
    { localKey: 'sec-1', loai: 'VIEC_TRONG_KY', tieuDe: 'Công việc trong kỳ', goiY: '', batBuoc: false, maChiTieu: [], muc: [] },
    { localKey: 'sec-2', loai: 'VIET_TAY', tieuDe: 'Kết quả nổi bật và vướng mắc', goiY: 'Nêu ngắn gọn kết quả chính, khó khăn và đề xuất.', batBuoc: true, maChiTieu: [], muc: [] },
    { localKey: 'sec-3', loai: 'KE_HOACH_KY_SAU', tieuDe: 'Kế hoạch kỳ sau', goiY: 'Mỗi dòng sẽ tự sinh thành một việc khi nộp.', batBuoc: false, maChiTieu: [], muc: [] },
  ];
}

function sectionsFromTemplate(tpl: ReportTemplate): SectionDraft[] {
  return tpl.phan.map((s, idx) => ({
    localKey: s.id ?? `sec-${idx}`,
    id: s.id,
    loai: s.loai,
    tieuDe: s.tieuDe,
    goiY: s.goiY ?? '',
    batBuoc: s.batBuoc,
    maChiTieu: Array.isArray(s.cauHinh?.maChiTieu) ? [...s.cauHinh.maChiTieu] : [],
    muc: Array.isArray(s.cauHinh?.muc) ? [...s.cauHinh.muc] : [],
  }));
}

export function PeriodicReportTemplatePage({ id }: { id: string | null }) {
  const me = useLoad(() => api.get<MeView>('/toi'), []);
  const templateState = useLoad(
    () => (id ? api.get<ReportTemplate>(`/bao-cao-dinh-ky/mau/${id}`) : Promise.resolve(null)),
    [id],
  );
  const catalogs = useLoad(async (): Promise<CatalogBundle> => {
    const [units, projects, people, jobTitles, kpiLib] = await Promise.all([
      api.get<{ id: string; code: string; name: string }[]>('/don-vi').catch(() => []),
      api.get<{ id: string; code: string; name: string }[]>('/du-an').catch(() => []),
      api.get<WorkPerson[]>('/cong-viec/nguoi').catch(() => []),
      api.get<{ id: string; ma: string; ten: string }[]>('/chuc-danh').catch(() => []),
      api.get<{ chiTieu: { ma: string; ten: string }[] }>('/chi-tieu/thu-vien').catch(() => ({ chiTieu: [] })),
    ]);
    return { units, projects, people, jobTitles, kpiLibrary: kpiLib.chiTieu ?? [] };
  }, []);

  const canEdit = Boolean(me.data && canDo(me.data, 'BAO_CAO_MAU_SUA', null));

  return (
    <section>
      <Breadcrumb
        items={[
          { label: 'Báo cáo định kỳ', href: href('bao-cao-dinh-ky') },
          { label: 'Mẫu báo cáo', href: href('bao-cao-dinh-ky/mau') },
          { label: id ? (templateState.data?.ma ?? 'Chi tiết mẫu') : 'Lập mẫu mới' },
        ]}
      />
      {id ? (
        <Status state={templateState}>
          {(tpl) => (
            <TemplateEditor
              existing={tpl}
              canEdit={canEdit}
              catalogs={catalogs.data ?? { units: [], projects: [], people: [], jobTitles: [], kpiLibrary: [] }}
              onSaved={() => templateState.reload()}
            />
          )}
        </Status>
      ) : (
        <TemplateEditor
          existing={null}
          canEdit={canEdit}
          catalogs={catalogs.data ?? { units: [], projects: [], people: [], jobTitles: [], kpiLibrary: [] }}
          onSaved={(saved) => {
            window.location.hash = href(`bao-cao-dinh-ky/mau/${saved.id}`);
          }}
        />
      )}
    </section>
  );
}

function TemplateEditor({
  existing,
  canEdit,
  catalogs,
  onSaved,
}: {
  existing: ReportTemplate | null;
  canEdit: boolean;
  catalogs: CatalogBundle;
  onSaved: (tpl: ReportTemplate) => void;
}) {
  const [ma, setMa] = useState(existing?.ma ?? '');
  const [ten, setTen] = useState(existing?.ten ?? '');
  const [doiTuong, setDoiTuong] = useState(existing?.doiTuong ?? 'CA_NHAN');
  const [chuKy, setChuKy] = useState(existing?.chuKy ?? 'TUAN');
  const [hanNgay, setHanNgay] = useState(String(existing?.hanNgayTrongKy ?? (existing?.chuKy === 'THANG' ? 28 : 5)));
  const [hanGio, setHanGio] = useState(existing?.hanGio ?? '17:00');
  const [ngayChoXem, setNgayChoXem] = useState(String(existing?.ngayChoXem ?? 3));
  const [dangBat, setDangBat] = useState(existing?.dangBat ?? true);
  const [apCho, setApCho] = useState<AppliesToConfig>(existing?.apCho ?? {});
  const [giaiDoanText, setGiaiDoanText] = useState((existing?.apCho?.giaiDoanDuAn ?? []).join(', '));
  const [nguoiNhan, setNguoiNhan] = useState<RecipientsConfig>(existing?.nguoiNhan ?? { quyTac: ['QUAN_LY_TRUC_TIEP'] });
  const [sections, setSections] = useState<SectionDraft[]>(() => (existing ? sectionsFromTemplate(existing) : defaultSections()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  // Xem trước
  const [previewSubjectId, setPreviewSubjectId] = useState('');
  const [previewFrom, setPreviewFrom] = useState('');
  const [previewTo, setPreviewTo] = useState('');
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<TemplatePreview | null>(null);

  // Mẫu lúc mở trang đã nằm trong giá trị ban đầu ở trên; chỉ nạp lại khi máy chủ trả bản khác (sau khi lưu). Nạp lại cả lần đầu thì trên máy
  // chậm có thể xóa mất thao tác người dùng vừa làm ngay khi trang hiện ra (lộ ra ở lượt kiểm thử tự động 23/12).
  const applied = useRef(existing);
  useEffect(() => {
    if (!existing || applied.current === existing) return;
    applied.current = existing;
    setMa(existing.ma);
    setTen(existing.ten);
    setDoiTuong(existing.doiTuong);
    setChuKy(existing.chuKy);
    setHanNgay(String(existing.hanNgayTrongKy));
    setHanGio(existing.hanGio);
    setNgayChoXem(String(existing.ngayChoXem));
    setDangBat(existing.dangBat);
    setApCho(existing.apCho ?? {});
    setGiaiDoanText((existing.apCho?.giaiDoanDuAn ?? []).join(', '));
    setNguoiNhan(existing.nguoiNhan ?? {});
    setSections(sectionsFromTemplate(existing));
  }, [existing]);

  // Danh sách chỉ tiêu gộp từ M20 + thư viện M18 (bỏ trùng mã).
  const kpiOptions = [...WORK_KPI_OPTIONS];
  const seenKpi = new Set(kpiOptions.map((k) => k.ma));
  for (const item of catalogs.kpiLibrary) {
    if (!seenKpi.has(item.ma)) {
      seenKpi.add(item.ma);
      kpiOptions.push({ ma: item.ma, ten: item.ten });
    }
  }

  const updateSection = (index: number, patch: Partial<SectionDraft>) => {
    setSections((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  };

  const addSection = () => {
    setSections((prev) => [
      ...prev,
      {
        localKey: `sec-${Date.now()}-${prev.length}`,
        loai: 'VIET_TAY',
        tieuDe: '',
        goiY: '',
        batBuoc: false,
        maChiTieu: [],
        muc: [],
      },
    ]);
  };

  const save = async () => {
    setError(null);
    setSavedNotice(null);
    if (!existing && !ma.trim()) {
      setError('Phải nhập mã mẫu báo cáo.');
      return;
    }
    if (!ten.trim()) {
      setError('Phải nhập tên mẫu báo cáo.');
      return;
    }
    const dayNum = Number(hanNgay);
    if (!Number.isInteger(dayNum) || dayNum < 1 || (chuKy === 'TUAN' ? dayNum > 7 : dayNum > 31)) {
      setError(chuKy === 'TUAN' ? 'Chu kỳ tuần phải chọn thứ từ 1 đến 7.' : 'Ngày hạn trong kỳ phải từ 1 đến 31.');
      return;
    }
    const waitDays = Number(ngayChoXem);
    if (!Number.isInteger(waitDays) || waitDays < 0 || waitDays > 30) {
      setError('Số ngày chờ xem phải là số nguyên từ 0 đến 30.');
      return;
    }
    if (sections.length === 0) {
      setError('Mẫu báo cáo phải có ít nhất một phần.');
      return;
    }
    for (let i = 0; i < sections.length; i += 1) {
      if (!sections[i].tieuDe.trim()) {
        setError(`Phần #${i + 1}: phải nhập tiêu đề phần.`);
        return;
      }
    }

    const giaiDoanDuAn = giaiDoanText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanAppliesTo: AppliesToConfig = {
      ...apCho,
      giaiDoanDuAn,
    };

    const phanPayload = sections.map((sec, idx) => ({
      ...(sec.id ? { id: sec.id } : {}),
      thuTu: idx,
      loai: sec.loai,
      tieuDe: sec.tieuDe.trim(),
      goiY: sec.goiY.trim() ? sec.goiY.trim() : null,
      batBuoc: sec.batBuoc,
      cauHinh:
        sec.loai === 'CHI_TIEU'
          ? { maChiTieu: sec.maChiTieu }
          : sec.loai === 'SO_LIEU_DU_AN'
            ? { muc: sec.muc }
            : null,
    }));

    setBusy(true);
    try {
      const saved = existing
        ? await api.put<ReportTemplate>(`/bao-cao-dinh-ky/mau/${existing.id}`, {
            ten: ten.trim(),
            chuKy,
            hanNgayTrongKy: dayNum,
            hanGio: hanGio.trim() || '17:00',
            ngayChoXem: waitDays,
            apCho: cleanAppliesTo,
            nguoiNhan,
            dangBat,
            phan: phanPayload,
          })
        : await api.post<ReportTemplate>('/bao-cao-dinh-ky/mau', {
            ma: ma.trim().toUpperCase(),
            ten: ten.trim(),
            doiTuong,
            chuKy,
            hanNgayTrongKy: dayNum,
            hanGio: hanGio.trim() || '17:00',
            ngayChoXem: waitDays,
            apCho: cleanAppliesTo,
            nguoiNhan,
            dangBat,
            phan: phanPayload,
          });
      setSavedNotice(existing ? 'Đã lưu thay đổi mẫu báo cáo.' : 'Đã lập mẫu báo cáo mới.');
      onSaved(saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const runPreview = async () => {
    if (!existing) return;
    if (!previewSubjectId) {
      setPreviewError('Hãy chọn một đối tượng để xem trước.');
      return;
    }
    setPreviewBusy(true);
    setPreviewError(null);
    try {
      const body: Record<string, string> = { doiTuongId: previewSubjectId };
      if (previewFrom) body.tuNgay = previewFrom;
      if (previewTo) body.denNgay = previewTo;
      const res = await api.post<TemplatePreview>(`/bao-cao-dinh-ky/mau/${existing.id}/xem-truoc`, body);
      setPreviewData(res);
    } catch (e) {
      setPreviewError(errorText(e));
    } finally {
      setPreviewBusy(false);
    }
  };

  const subjectChoices =
    doiTuong === 'DU_AN'
      ? catalogs.projects.map((p) => ({ id: p.id, label: `${p.code} — ${p.name}` }))
      : doiTuong === 'DON_VI'
        ? catalogs.units.map((u) => ({ id: u.id, label: `${u.code} — ${u.name}` }))
        : catalogs.people.map((p) => ({ id: p.id, label: `${p.hoTen}${p.tenDonVi ? ` — ${p.tenDonVi}` : ''}` }));

  return (
    <>
      <PageHeader
        title={existing ? `Mẫu báo cáo: ${existing.ten}` : 'Lập mẫu báo cáo định kỳ'}
        status={
          existing ? (
            <StatusBadge tone={existing.dangBat ? 'dat' : 'nhap'}>
              {existing.dangBat ? 'Đang bật' : 'Đang tắt'}
            </StatusBadge>
          ) : undefined
        }
        actions={
          <ButtonLink href={href('bao-cao-dinh-ky/mau')} variant="phu">
            Về danh sách mẫu
          </ButtonLink>
        }
      >
        {existing && (
          <p className="ui-chu-phu">
            Mã mẫu: <strong>{existing.ma}</strong> · Đối tượng: {REPORT_SUBJECT_LABELS[existing.doiTuong] ?? existing.doiTuong} · Đã tạo {existing.soKyDaTao} kỳ.
          </p>
        )}
      </PageHeader>

      {savedNotice && <Notice tone="dat">{savedNotice}</Notice>}
      {error && <Notice tone="loi">{error}</Notice>}

      <Card title="Thông tin mẫu báo cáo">
        <div className="ui-luoi-o">
          <TextInput
            label="Mã mẫu"
            required
            disabled={Boolean(existing) || !canEdit}
            hint="Chữ in hoa không dấu, chữ số, gạch dưới hoặc gạch ngang (ví dụ BC_TUAN_DA)."
            value={ma}
            onChange={(e) => setMa(e.target.value)}
          />
          <TextInput
            label="Tên mẫu báo cáo"
            required
            disabled={!canEdit}
            value={ten}
            onChange={(e) => setTen(e.target.value)}
          />
          <SelectInput
            label="Đối tượng báo cáo"
            disabled={Boolean(existing) || !canEdit}
            value={doiTuong}
            onChange={(e) => setDoiTuong(e.target.value)}
          >
            {Object.entries(REPORT_SUBJECT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </SelectInput>
          <SelectInput
            label="Chu kỳ"
            disabled={!canEdit}
            value={chuKy}
            onChange={(e) => {
              const next = e.target.value;
              setChuKy(next);
              if (next === 'TUAN' && Number(hanNgay) > 7) setHanNgay('5');
            }}
          >
            {Object.entries(REPORT_CYCLE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </SelectInput>
          {chuKy === 'TUAN' ? (
            <SelectInput label="Ngày hạn trong tuần" disabled={!canEdit} value={hanNgay} onChange={(e) => setHanNgay(e.target.value)}>
              {Object.entries(WEEKDAY_LABELS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </SelectInput>
          ) : (
            <TextInput
              label="Ngày hạn trong kỳ (1–31)"
              type="number"
              min={1}
              max={31}
              disabled={!canEdit}
              value={hanNgay}
              onChange={(e) => setHanNgay(e.target.value)}
            />
          )}
          <TextInput
            label="Giờ hạn (HH:mm)"
            disabled={!canEdit}
            value={hanGio}
            onChange={(e) => setHanGio(e.target.value)}
          />
          <TextInput
            label="Số ngày chờ xem trước khi nhắc"
            type="number"
            min={0}
            max={30}
            disabled={!canEdit}
            value={ngayChoXem}
            onChange={(e) => setNgayChoXem(e.target.value)}
          />
        </div>
        <CheckInput checked={dangBat} disabled={!canEdit} onChange={(e) => setDangBat(e.target.checked)}>
          Đang bật mẫu báo cáo này (tự tạo kỳ mới khi chạy tiến trình)
        </CheckInput>
      </Card>

      <Card title="Phạm vi áp dụng">
        <p className="ui-chu-phu ui-chu-nho">Chọn các đối tượng sẽ được tự động tạo kỳ báo cáo từ mẫu này.</p>
        {doiTuong === 'CA_NHAN' && (
          <>
            {catalogs.jobTitles.length > 0 && (
              <div className="ui-dong-lap">
                <strong>Theo chức danh</strong>
                <div className="ui-thanh">
                  {catalogs.jobTitles.map((jt) => (
                    <CheckInput
                      key={jt.id}
                      disabled={!canEdit}
                      checked={(apCho.chucDanhIds ?? []).includes(jt.id)}
                      onChange={(e) => setApCho({ ...apCho, chucDanhIds: toggleValue(apCho.chucDanhIds ?? [], jt.id, e.target.checked) })}
                    >
                      {jt.ten}
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
            {catalogs.units.length > 0 && (
              <div className="ui-dong-lap">
                <strong>Theo đơn vị</strong>
                <div className="ui-thanh">
                  {catalogs.units.map((u) => (
                    <CheckInput
                      key={u.id}
                      disabled={!canEdit}
                      checked={(apCho.donViIds ?? []).includes(u.id)}
                      onChange={(e) => setApCho({ ...apCho, donViIds: toggleValue(apCho.donViIds ?? [], u.id, e.target.checked) })}
                    >
                      {u.code} — {u.name}
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
            <div className="ui-dong-lap">
              <strong>Theo vai trò trên dự án</strong>
              <div className="ui-thanh">
                {INTERNAL_ROLES.map((role) => (
                  <CheckInput
                    key={role}
                    disabled={!canEdit}
                    checked={(apCho.vaiTroDuAn ?? []).includes(role)}
                    onChange={(e) => setApCho({ ...apCho, vaiTroDuAn: toggleValue(apCho.vaiTroDuAn ?? [], role, e.target.checked) })}
                  >
                    {ROLE_LABELS[role] ?? role}
                  </CheckInput>
                ))}
              </div>
            </div>
            {catalogs.people.length > 0 && (
              <div className="ui-dong-lap">
                <strong>Chỉ định đích danh người lập</strong>
                <div className="ui-thanh">
                  {catalogs.people.map((p) => (
                    <CheckInput
                      key={p.id}
                      disabled={!canEdit}
                      checked={(apCho.nguoiDungIds ?? []).includes(p.id)}
                      onChange={(e) => setApCho({ ...apCho, nguoiDungIds: toggleValue(apCho.nguoiDungIds ?? [], p.id, e.target.checked) })}
                    >
                      {p.hoTen}
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {doiTuong === 'DON_VI' && (
          <>
            <div className="ui-dong-lap">
              <strong>Loại đơn vị</strong>
              <div className="ui-thanh">
                {Object.entries(ORG_UNIT_TYPE_LABELS).map(([k, v]) => (
                  <CheckInput
                    key={k}
                    disabled={!canEdit}
                    checked={(apCho.loaiDonVi ?? []).includes(k)}
                    onChange={(e) => setApCho({ ...apCho, loaiDonVi: toggleValue(apCho.loaiDonVi ?? [], k, e.target.checked) })}
                  >
                    {v}
                  </CheckInput>
                ))}
              </div>
            </div>
            {catalogs.units.length > 0 && (
              <div className="ui-dong-lap">
                <strong>Chọn đơn vị cụ thể (bỏ trống là mọi đơn vị khớp loại)</strong>
                <div className="ui-thanh">
                  {catalogs.units.map((u) => (
                    <CheckInput
                      key={u.id}
                      disabled={!canEdit}
                      checked={(apCho.donViIds ?? []).includes(u.id)}
                      onChange={(e) => setApCho({ ...apCho, donViIds: toggleValue(apCho.donViIds ?? [], u.id, e.target.checked) })}
                    >
                      {u.code} — {u.name}
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {doiTuong === 'DU_AN' && (
          <>
            <div className="ui-luoi-o">
              <SelectInput
                label="Vai trò lập báo cáo dự án"
                disabled={!canEdit}
                value={apCho.vaiTroLap ?? 'CHI_HUY_TRUONG'}
                onChange={(e) => setApCho({ ...apCho, vaiTroLap: e.target.value })}
              >
                {INTERNAL_ROLES.map((r) => (
                  <option key={r} value={r}>{ROLE_LABELS[r] ?? r}</option>
                ))}
              </SelectInput>
              <TextInput
                label="Mã giai đoạn dự án (cách nhau bằng dấu phẩy, tùy chọn)"
                disabled={!canEdit}
                value={giaiDoanText}
                onChange={(e) => setGiaiDoanText(e.target.value)}
              />
            </div>
            {catalogs.projects.length > 0 && (
              <div className="ui-dong-lap">
                <strong>Chọn dự án cụ thể (bỏ trống là mọi dự án khớp giai đoạn)</strong>
                <div className="ui-thanh">
                  {catalogs.projects.map((p) => (
                    <CheckInput
                      key={p.id}
                      disabled={!canEdit}
                      checked={(apCho.duAnIds ?? []).includes(p.id)}
                      onChange={(e) => setApCho({ ...apCho, duAnIds: toggleValue(apCho.duAnIds ?? [], p.id, e.target.checked) })}
                    >
                      {p.code} — {p.name}
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Card title="Người nhận báo cáo">
        <div className="ui-dong-lap">
          <strong>Quy tắc tự động xác định người nhận</strong>
          <div className="ui-thanh">
            {Object.entries(RECIPIENT_RULE_LABELS).map(([k, v]) => (
              <CheckInput
                key={k}
                disabled={!canEdit}
                checked={(nguoiNhan.quyTac ?? []).includes(k)}
                onChange={(e) => setNguoiNhan({ ...nguoiNhan, quyTac: toggleValue(nguoiNhan.quyTac ?? [], k, e.target.checked) })}
              >
                {v}
              </CheckInput>
            ))}
          </div>
        </div>
        <div className="ui-dong-lap">
          <strong>Vai trò toàn công ty</strong>
          <div className="ui-thanh">
            {INTERNAL_ROLES.map((role) => (
              <CheckInput
                key={role}
                disabled={!canEdit}
                checked={(nguoiNhan.vaiTroToanCongTy ?? []).includes(role)}
                onChange={(e) =>
                  setNguoiNhan({ ...nguoiNhan, vaiTroToanCongTy: toggleValue(nguoiNhan.vaiTroToanCongTy ?? [], role, e.target.checked) })
                }
              >
                {ROLE_LABELS[role] ?? role}
              </CheckInput>
            ))}
          </div>
        </div>
        {catalogs.people.length > 0 && (
          <div className="ui-dong-lap">
            <strong>Chỉ định đích danh người nhận</strong>
            <div className="ui-thanh">
              {catalogs.people.map((p) => (
                <CheckInput
                  key={p.id}
                  disabled={!canEdit}
                  checked={(nguoiNhan.nguoiDungIds ?? []).includes(p.id)}
                  onChange={(e) =>
                    setNguoiNhan({ ...nguoiNhan, nguoiDungIds: toggleValue(nguoiNhan.nguoiDungIds ?? [], p.id, e.target.checked) })
                  }
                >
                  {p.hoTen}
                </CheckInput>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card
        title={`Các phần của báo cáo (${sections.length})`}
        actions={
          canEdit ? (
            <Button variant="phu" small onClick={addSection}>
              Thêm phần
            </Button>
          ) : undefined
        }
      >
        <p className="ui-chu-phu ui-chu-nho">Dùng nút Lên / Xuống để sắp xếp thứ tự hiển thị các phần trong báo cáo.</p>
        {sections.map((sec, idx) => (
          <div key={sec.localKey} className="ui-dong-lap">
            <div className="ui-thanh">
              <strong>Phần {idx + 1}</strong>
              {canEdit && (
                <>
                  <Button
                    variant="phu"
                    small
                    disabled={idx === 0}
                    aria-label={`Đưa phần ${idx + 1} lên`}
                    onClick={() => setSections((prev) => moveItem(prev, idx, -1))}
                  >
                    Lên
                  </Button>
                  <Button
                    variant="phu"
                    small
                    disabled={idx === sections.length - 1}
                    aria-label={`Đưa phần ${idx + 1} xuống`}
                    onClick={() => setSections((prev) => moveItem(prev, idx, 1))}
                  >
                    Xuống
                  </Button>
                  <Button
                    variant="chu"
                    small
                    disabled={sections.length <= 1}
                    onClick={() => setSections((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    Xóa phần
                  </Button>
                </>
              )}
            </div>
            <div className="ui-luoi-o">
              <SelectInput
                label={`Loại phần ${idx + 1}`}
                disabled={!canEdit}
                value={sec.loai}
                onChange={(e) => updateSection(idx, { loai: e.target.value })}
              >
                {Object.entries(REPORT_SECTION_KIND_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </SelectInput>
              <TextInput
                label={`Tiêu đề phần ${idx + 1}`}
                required
                disabled={!canEdit}
                value={sec.tieuDe}
                onChange={(e) => updateSection(idx, { tieuDe: e.target.value })}
              />
            </div>
            {(sec.loai === 'VIET_TAY' || sec.loai === 'KE_HOACH_KY_SAU') && (
              <>
                <TextArea
                  label={`Gợi ý cho người lập (phần ${idx + 1})`}
                  rows={2}
                  disabled={!canEdit}
                  value={sec.goiY}
                  onChange={(e) => updateSection(idx, { goiY: e.target.value })}
                />
                <CheckInput
                  disabled={!canEdit}
                  checked={sec.batBuoc}
                  onChange={(e) => updateSection(idx, { batBuoc: e.target.checked })}
                >
                  Bắt buộc điền trước khi nộp
                </CheckInput>
              </>
            )}
            {sec.loai === 'CHI_TIEU' && (
              <div className="ui-dong-lap">
                <strong>Chọn chỉ tiêu tự động / nhập tay</strong>
                <div className="ui-thanh">
                  {kpiOptions.map((kpi) => (
                    <CheckInput
                      key={kpi.ma}
                      disabled={!canEdit}
                      checked={sec.maChiTieu.includes(kpi.ma)}
                      onChange={(e) => updateSection(idx, { maChiTieu: toggleValue(sec.maChiTieu, kpi.ma, e.target.checked) })}
                    >
                      {kpi.ten} ({kpi.ma})
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
            {sec.loai === 'SO_LIEU_DU_AN' && (
              <div className="ui-dong-lap">
                <strong>Chọn mục số liệu dự án (bỏ trống là lấy tất cả)</strong>
                <div className="ui-thanh">
                  {PROJECT_METRIC_CODES.map((code) => (
                    <CheckInput
                      key={code}
                      disabled={!canEdit}
                      checked={sec.muc.includes(code)}
                      onChange={(e) => updateSection(idx, { muc: toggleValue(sec.muc, code, e.target.checked) })}
                    >
                      {PROJECT_METRIC_LABELS[code] ?? code}
                    </CheckInput>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </Card>

      {canEdit && (
        <FormActions>
          <Button disabled={busy} onClick={save}>
            {busy ? 'Đang lưu…' : existing ? 'Lưu mẫu báo cáo' : 'Tạo mẫu báo cáo'}
          </Button>
          <ButtonLink href={href('bao-cao-dinh-ky/mau')} variant="phu">
            Thôi
          </ButtonLink>
        </FormActions>
      )}

      {existing && (
        <Card title="Xem trước mẫu với dữ liệu của một đối tượng">
          <p className="ui-chu-phu ui-chu-nho">
            Lưu mẫu trước khi xem trước nếu bạn vừa thay đổi danh sách phần. Số tiền được che theo quyền của chính người đang xem trước.
          </p>
          <div className="ui-luoi-o">
            <SelectInput
              label={`Chọn ${REPORT_SUBJECT_LABELS[existing.doiTuong]?.toLowerCase() ?? 'đối tượng'} để xem trước`}
              value={previewSubjectId}
              onChange={(e) => setPreviewSubjectId(e.target.value)}
            >
              <option value="">Chọn đối tượng</option>
              {subjectChoices.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </SelectInput>
            <DateInput label="Từ ngày (tùy chọn)" value={previewFrom} onChange={(e) => setPreviewFrom(e.target.value)} />
            <DateInput label="Đến ngày (tùy chọn)" value={previewTo} onChange={(e) => setPreviewTo(e.target.value)} />
          </div>
          <div className="ui-thanh">
            <Button variant="phu" disabled={previewBusy} onClick={runPreview}>
              {previewBusy ? 'Đang tính số liệu…' : 'Xem trước'}
            </Button>
          </div>
          {previewError && <Notice tone="loi">{previewError}</Notice>}
          {previewData && (
            <div className="ui-dong-lap">
              <Notice passive tone="tin" title={`Xem trước: ${previewData.tenMau} — ${previewData.tenDoiTuong}`}>
                Kỳ {formatDate(previewData.tuNgay)} – {formatDate(previewData.denNgay)} · Tính lúc {formatDateTimeVn(previewData.tinhLuc)}.
              </Notice>
              {previewData.phan.map((sec) => {
                if (sec.loai === 'VIEC_TRONG_KY' || sec.loai === 'CHI_TIEU' || sec.loai === 'SO_LIEU_DU_AN') {
                  return (
                    <AutoSectionCard
                      key={sec.id}
                      title={sec.tieuDe}
                      data={sec.duLieuTuDong}
                      calculatedAt={previewData.tinhLuc}
                      snapshot={false}
                    />
                  );
                }
                return (
                  <Card key={sec.id} title={`${sec.tieuDe}${sec.batBuoc ? ' *' : ''}`}>
                    <p className="ui-chu-phu">
                      {sec.loai === 'VIET_TAY'
                        ? 'Phần viết tay — người lập sẽ điền nội dung khi lập báo cáo.'
                        : 'Phần kế hoạch kỳ sau — người lập sẽ thêm các dòng việc kèm người thực hiện và hạn.'}
                    </p>
                    {sec.goiY && <p className="ui-chu-phu ui-chu-nho">Gợi ý: {sec.goiY}</p>}
                  </Card>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
