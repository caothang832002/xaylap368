// M31-9 (docs/64 mục 6.4, 6.7; kiểm thử M31 số 10, 15 — phần giao diện): Quản trị → Đánh giá thầu phụ.
// QUY CHẾ NỘI BỘ CỦA 368, không phải quy định pháp luật. Hai phần:
// 1. "Điểm đối tác": các đối tác vai trò thầu phụ với huy hiệu xếp loại, điểm, số bản, ngày gần nhất; bấm vào xem xu hướng điểm qua các kỳ (SVG)
//    và các bản đánh giá. (Giao diện chưa có trang Đối tác riêng nên thẻ "Đánh giá" của đối tác đặt ở đây.)
// 2. "Cấu hình": tiêu chí, trọng số (tổng 100%), bảng quy đổi chỉ số → điểm, xếp loại, kỳ, số bản dùng tính điểm đối tác; lưu thành PHIÊN BẢN
//    MỚI có hiệu lực từ một ngày (bản đã lập giữ đúng phiên bản đã dùng). Quyền cấu hình THAU_PHU_DANH_GIA_CAU_HINH — máy chủ kiểm.
//    Nút "Sinh bản nháp kỳ vừa qua" gọi tiến trình đầu kỳ (chạy lại không sinh trùng).
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, canDo, Status, useLoad, type Me } from '../components/common';
import { Button, Card, CheckInput, DataTable, DateInput, EmptyState, Notice, SelectInput, StatusBadge, TextInput, type Column } from '../components/ui';
import { formatDate } from '../format';
import { href } from '../router';
import {
  blankCriterion, configPayload, configProblems, COUNT_LABELS, CRITERION_GROUP_LABELS, CRITERION_KIND_LABELS, EVAL_STATUS_LABELS, EVAL_STATUS_TONES, EVAL_TYPE_LABELS,
  hundredthsText, INDICATOR_COUNTS, INDICATOR_LABELS, NOTE_INTERNAL, parseCoefInput, parseWeightInput, PERIOD_LABELS, RECOMMENDATION_LABELS, scoreText, vnTodayInput, weightText,
  type EvalConfig, type EvalConfigBoard, type EvalConfigVersion, type EvalSummary, type PartnerBadgeData, type PartnerScore,
} from '../quality/eval-model';
import { GradeBadge, PartnerScoreInline, ScoreTrend } from '../quality/EvalWidgets';

const SECTIONS = ['diem', 'cau-hinh'] as const;
type Section = (typeof SECTIONS)[number];
const SECTION_LABELS: Record<Section, string> = { diem: 'Điểm đối tác', 'cau-hinh': 'Cấu hình đánh giá' };

export function SubcontractorEvaluationAdminTab() {
  const [section, setSection] = useState<Section>('diem');
  return (
    <>
      <Notice tone="tin" passive>
        {NOTE_INTERNAL}
      </Notice>
      <div className="ui-thanh" role="group" aria-label="Các phần đánh giá thầu phụ">
        {SECTIONS.map((s) => (
          <Button key={s} small variant={s === section ? 'chinh' : 'phu'} aria-pressed={s === section} onClick={() => setSection(s)}>
            {SECTION_LABELS[s]}
          </Button>
        ))}
      </div>
      {section === 'diem' && <PartnerScores />}
      {section === 'cau-hinh' && <ConfigSection />}
    </>
  );
}

// ------------------------------------------------------------ Điểm đối tác

interface PartnerRow {
  id: string;
  code: string;
  name: string;
  badge: PartnerBadgeData | null;
}

function PartnerScores() {
  const state = useLoad(async () => {
    const partners = await api.get<{ id: string; code: string; name: string }[]>('/doi-tac?vaiTro=THAU_PHU');
    const list = Array.isArray(partners) ? partners.slice(0, 200) : [];
    const badges = list.length ? await api.get<PartnerBadgeData[]>(`/thau-phu/goi-y?doiTacIds=${list.map((p) => p.id).join(',')}`) : [];
    const byId = new Map((Array.isArray(badges) ? badges : []).map((b) => [b.doiTacId, b]));
    return list.map<PartnerRow>((p) => ({ id: p.id, code: p.code, name: p.name, badge: byId.get(p.id) ?? null }));
  }, []);
  const [openId, setOpenId] = useState<string | null>(null);
  if (openId) return <PartnerDetail id={openId} onBack={() => setOpenId(null)} />;
  const columns: Column<PartnerRow>[] = [
    { key: 'ten', header: 'Thầu phụ', wide: true, render: (r) => <><strong>{r.name}</strong><div className="ui-chu-phu ui-chu-nho">{r.code}</div></> },
    { key: 'loai', header: 'Xếp loại', render: (r) => (r.badge && !r.badge.chuaDanhGia ? <GradeBadge grade={r.badge.xepLoai} /> : <span className="ui-chu-phu">Chưa đánh giá</span>) },
    { key: 'diem', header: 'Điểm', numeric: true, render: (r) => scoreText(r.badge?.diem) },
    { key: 'ban', header: 'Số bản dùng', numeric: true, render: (r) => r.badge?.soBan ?? 0 },
    { key: 'ngay', header: 'Bản gần nhất', render: (r) => (r.badge?.ngayGanNhat ? formatDate(r.badge.ngayGanNhat) : '—') },
    { key: 'dx', header: 'Đề xuất gần nhất', render: (r) => (r.badge?.deXuatGanNhat ? RECOMMENDATION_LABELS[r.badge.deXuatGanNhat] ?? r.badge.deXuatGanNhat : '—') },
    {
      key: 'xem',
      header: 'Thao tác',
      render: (r) => (
        <Button variant="phu" small onClick={() => setOpenId(r.id)}>
          Xem đánh giá {r.name}
        </Button>
      ),
    },
  ];
  return (
    <Status state={state}>
      {(rows) => (
        <Card title="Điểm các nhà thầu phụ">
          <p className="ui-chu-phu ui-chu-nho">Điểm = trung bình điểm tổng của các bản đã duyệt gần nhất (mọi dự án); số bản dùng là cấu hình. Cảnh báo xếp loại thấp chỉ để tham khảo khi chọn thầu phụ, không chặn.</p>
          <DataTable
            caption="Điểm đánh giá của thầu phụ"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            rowTone={(r) => (r.badge?.laLoaiThap ? 'cho' : undefined)}
            empty={{ title: 'Chưa có đối tác nào mang vai trò thầu phụ.', hint: 'Đối tác được gắn vai trò thầu phụ ở phần đối tác khi lập hợp đồng giao thầu.' }}
          />
        </Card>
      )}
    </Status>
  );
}

function PartnerDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const state = useLoad(() => api.get<PartnerScore>(`/doi-tac/${id}/danh-gia-thau-phu`), [id]);
  const columns: Column<EvalSummary>[] = [
    { key: 'ky', header: 'Kỳ', render: (r) => r.ky ?? 'Kết thúc hợp đồng' },
    { key: 'loai', header: 'Loại', render: (r) => EVAL_TYPE_LABELS[r.loai] ?? r.loai },
    { key: 'hd', header: 'Hợp đồng', render: (r) => <a href={href(`hop-dong/${r.hopDongId}/danh-gia`)}>{r.soHopDong ?? 'Mở hợp đồng'}</a> },
    { key: 'tt', header: 'Trạng thái', render: (r) => <StatusBadge tone={EVAL_STATUS_TONES[r.trangThai] ?? 'nhap'}>{EVAL_STATUS_LABELS[r.trangThai] ?? r.trangThai}</StatusBadge> },
    { key: 'diem', header: 'Điểm tổng', numeric: true, render: (r) => scoreText(r.diemTong) },
    { key: 'xl', header: 'Xếp loại', render: (r) => <GradeBadge grade={r.xepLoai} /> },
    { key: 'dx', header: 'Đề xuất', render: (r) => (r.deXuat ? RECOMMENDATION_LABELS[r.deXuat] ?? r.deXuat : '—') },
  ];
  return (
    <>
      <div className="ui-thanh">
        <Button variant="phu" onClick={onBack}>
          ← Về danh sách thầu phụ
        </Button>
      </div>
      <Status state={state}>
        {(p) => (
          <>
            <Card title={`Đánh giá — ${p.tenDoiTac}`}>
              <PartnerScoreInline badge={p} />
              {p.canhBao && (
                <Notice tone="cho" passive>
                  {p.canhBao}
                </Notice>
              )}
              <ScoreTrend rows={p.ban} />
            </Card>
            <Card title="Các bản đánh giá">
              <DataTable caption="Các bản đánh giá của thầu phụ" columns={columns} rows={p.ban} rowKey={(r) => r.id} empty={{ title: 'Thầu phụ này chưa có bản đánh giá nào.' }} />
            </Card>
          </>
        )}
      </Status>
    </>
  );
}

// ------------------------------------------------------------ Cấu hình

function ConfigSection() {
  const board = useLoad(() => api.get<EvalConfigBoard>('/cau-hinh/danh-gia-thau-phu'), []);
  const me = useLoad(() => api.get<Me>('/toi'), []);
  const canConfigure = me.data ? canDo(me.data, 'THAU_PHU_DANH_GIA_CAU_HINH', null) : true;
  const [editing, setEditing] = useState(false);
  const [generated, setGenerated] = useState<string | null>(null);
  return (
    <Status state={board}>
      {(b) =>
        editing ? (
          <ConfigEditor
            base={b.hienHanh}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              board.reload();
            }}
          />
        ) : (
          <>
            <Card
              title={`Cấu hình đang hiệu lực — phiên bản ${b.hienHanh.phienBan === 0 ? 'mặc định' : b.hienHanh.phienBan}`}
              actions={canConfigure ? <Button onClick={() => setEditing(true)}>Lập phiên bản mới</Button> : undefined}
            >
              <ConfigView c={b.hienHanh} />
              {b.hienHanh.phienBan === 0 && <p className="ui-chu-phu">Đang dùng bộ mặc định do phần mềm đặt để chạy thử, chưa phải quy chế của 368. Bấm "Lập phiên bản mới" để đặt tiêu chí, trọng số và xếp loại của 368.</p>}
              {!canConfigure && <p className="ui-chu-phu ui-chu-nho">Bạn xem được cấu hình; chỉ người có quyền cấu hình đánh giá thầu phụ mới lập phiên bản mới.</p>}
            </Card>
            <Card title="Các phiên bản đã lập">
              {b.phienBan.length === 0 ? (
                <EmptyState title="Chưa lập phiên bản nào." hint="Đang dùng bộ mặc định do phần mềm đặt để chạy thử." />
              ) : (
                <ul className="ui-ds-gon">
                  {[...b.phienBan].reverse().map((v) => (
                    <li key={v.phienBan}>
                      Phiên bản {v.phienBan}: hiệu lực từ {formatDate(v.hieuLucTu)} — {v.tieuChi.length} tiêu chí, {PERIOD_LABELS[v.ky] ?? v.ky}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {canConfigure && (
              <Card title="Sinh bản nháp đầu kỳ">
                <p className="ui-chu-phu">Tạo bản nháp của kỳ vừa qua cho mọi hợp đồng giao thầu còn hiệu lực và nhắc người đánh giá. Chạy lại không sinh trùng.</p>
                <ActionButton
                  variant="phu"
                  action={() => api.post<{ ky: string; soHopDong: number; daSinh: number; canLapKetThuc: string[] }>('/thau-phu/danh-gia/sinh-nhap', {})}
                  onDone={(r) => {
                    const x = r as { ky: string; soHopDong: number; daSinh: number; canLapKetThuc: string[] };
                    setGenerated(`Kỳ ${x.ky}: ${x.soHopDong} hợp đồng còn hiệu lực, đã sinh ${x.daSinh} bản nháp mới${x.canLapKetThuc.length ? `, ${x.canLapKetThuc.length} hợp đồng cần lập bản khi kết thúc` : ''}.`);
                  }}
                >
                  Sinh bản nháp kỳ vừa qua
                </ActionButton>
                {generated && (
                  <Notice tone="dat" passive>
                    {generated}
                  </Notice>
                )}
              </Card>
            )}
          </>
        )
      }
    </Status>
  );
}

function ConfigView({ c }: { c: EvalConfigVersion }) {
  return (
    <>
      <p>
        Kỳ đánh giá: <strong>{PERIOD_LABELS[c.ky] ?? c.ky}</strong> · {c.danhGiaKhiKetThuc ? 'có' : 'không'} đánh giá khi kết thúc hợp đồng · điểm đối tác = trung bình {c.soBanGanNhat} bản đã duyệt gần nhất ·{' '}
        {c.batBuocLyDoKhiChonLoaiThap ? 'bắt buộc' : 'không bắt buộc'} ghi lý do khi chọn thầu phụ xếp loại thấp.
      </p>
      <DataTable
        caption="Tiêu chí đánh giá"
        columns={[
          { key: 'ten', header: 'Tiêu chí', wide: true, render: (t) => <><strong>{t.ten}</strong><div className="ui-chu-phu ui-chu-nho">{t.ma} · {CRITERION_GROUP_LABELS[t.nhom] ?? t.nhom}</div></> },
          { key: 'ts', header: 'Trọng số', numeric: true, render: (t) => weightText(t.trongSoPhanVan) },
          { key: 'kieu', header: 'Kiểu', render: (t) => CRITERION_KIND_LABELS[t.kieu] ?? t.kieu },
          {
            key: 'qd',
            header: 'Quy đổi chỉ số → điểm (5 − …)',
            wide: true,
            render: (t) =>
              t.kieu === 'TU_DONG' && t.chiSo ? (
                <>
                  {INDICATOR_LABELS[t.chiSo] ?? t.chiSo}:{' '}
                  {Object.entries(t.quyDoi?.heSo ?? {})
                    .map(([k, v]) => `${hundredthsText(v)} × ${(COUNT_LABELS[k] ?? k)}`)
                    .join(' + ')}{' '}
                  (thấp nhất 1,00)
                </>
              ) : (
                'Người đánh giá chấm tay 1–5'
              ),
          },
        ]}
        rows={c.tieuChi}
        rowKey={(t) => t.ma}
      />
      <p>
        Xếp loại:{' '}
        {[...c.xepLoai]
          .sort((a, b) => b.tuDiem - a.tuDiem)
          .map((x) => `${x.ten} từ ${hundredthsText(x.tuDiem)}`)
          .join(' · ')}
      </p>
    </>
  );
}

interface CriterionRow {
  ma: string;
  ten: string;
  nhom: string;
  kieu: string;
  chiSo: string;
  trongSo: string;
  heSo: Record<string, string>;
}

interface GradeRow {
  ten: string;
  tuDiem: string;
}

function toRows(c: EvalConfig): { criteria: CriterionRow[]; grades: GradeRow[] } {
  return {
    criteria: c.tieuChi.map((t) => ({
      ma: t.ma,
      ten: t.ten,
      nhom: t.nhom,
      kieu: t.kieu,
      chiSo: t.chiSo ?? '',
      trongSo: weightText(t.trongSoPhanVan).replace('%', ''),
      heSo: Object.fromEntries((t.chiSo ? INDICATOR_COUNTS[t.chiSo] ?? [] : []).map((k) => [k, hundredthsText(t.quyDoi?.heSo[k] ?? 0)])),
    })),
    grades: c.xepLoai.map((x) => ({ ten: x.ten, tuDiem: hundredthsText(x.tuDiem) })),
  };
}

function ConfigEditor({ base, onCancel, onSaved }: { base: EvalConfigVersion; onCancel: () => void; onSaved: () => void }) {
  const [head, setHead] = useState(() => ({ ky: base.ky, soBan: String(base.soBanGanNhat), ketThuc: base.danhGiaKhiKetThuc, batBuoc: base.batBuocLyDoKhiChonLoaiThap, hieuLucTu: vnTodayInput() }));
  const [rows, setRows] = useState(() => toRows(base));
  const setCriterion = (i: number, change: Partial<CriterionRow>) => setRows((o) => ({ ...o, criteria: o.criteria.map((c, j) => (j === i ? { ...c, ...change } : c)) }));
  const setGrade = (i: number, change: Partial<GradeRow>) => setRows((o) => ({ ...o, grades: o.grades.map((g, j) => (j === i ? { ...g, ...change } : g)) }));
  const weightSum = rows.criteria.reduce((s, c) => s + (parseWeightInput(c.trongSo) ?? 0), 0);

  /** Dựng cấu hình từ ô nhập; ô sai dạng ném lỗi tiếng Việt (máy chủ vẫn kiểm lại). */
  const build = (): EvalConfig => {
    const soBan = Number(head.soBan);
    if (!Number.isInteger(soBan) || soBan < 1 || soBan > 20) throw new Error('Số bản dùng tính điểm đối tác phải từ 1 đến 20.');
    return {
      ky: head.ky,
      danhGiaKhiKetThuc: head.ketThuc,
      soBanGanNhat: soBan,
      batBuocLyDoKhiChonLoaiThap: head.batBuoc,
      tieuChi: rows.criteria.map((c) => {
        const w = parseWeightInput(c.trongSo);
        if (w === null) throw new Error(`Trọng số của "${c.ten || c.ma}" phải là phần trăm từ 0,01 đến 100.`);
        const heSo: Record<string, number> = {};
        if (c.kieu === 'TU_DONG' && c.chiSo) {
          for (const k of INDICATOR_COUNTS[c.chiSo] ?? []) {
            const v = parseCoefInput(c.heSo[k] ?? '0');
            if (v === null) throw new Error(`Hệ số "${COUNT_LABELS[k] ?? k}" của "${c.ten || c.ma}" phải từ 0 đến 5.`);
            heSo[k] = v;
          }
        }
        return { ma: c.ma, ten: c.ten, nhom: c.nhom, trongSoPhanVan: w, kieu: c.kieu, chiSo: c.kieu === 'TU_DONG' ? c.chiSo || null : null, quyDoi: c.kieu === 'TU_DONG' ? { heSo } : null };
      }),
      xepLoai: rows.grades.map((g) => {
        const v = parseCoefInput(g.tuDiem);
        if (v === null) throw new Error(`Điểm từ của xếp loại "${g.ten}" phải từ 0 đến 5.`);
        return { ten: g.ten, tuDiem: v };
      }),
    };
  };
  return (
    <Card title="Lập phiên bản cấu hình mới">
      <p className="ui-chu-phu ui-chu-nho">Phiên bản mới có hiệu lực từ ngày chọn bên dưới; bản đánh giá đã lập giữ đúng phiên bản đã dùng. Không sửa phiên bản cũ.</p>
      <form onSubmit={(e) => e.preventDefault()} aria-label="Cấu hình đánh giá thầu phụ">
        <div className="ui-luoi-o">
          <DateInput label="Có hiệu lực từ ngày" required value={head.hieuLucTu} onChange={(e) => setHead({ ...head, hieuLucTu: e.target.value })} />
          <SelectInput label="Kỳ đánh giá" value={head.ky} onChange={(e) => setHead({ ...head, ky: e.target.value })}>
            {Object.entries(PERIOD_LABELS).map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectInput>
          <TextInput label="Số bản gần nhất tính điểm đối tác" inputMode="numeric" value={head.soBan} onChange={(e) => setHead({ ...head, soBan: e.target.value.replace(/\D/g, '') })} />
        </div>
        <CheckInput checked={head.ketThuc} onChange={(e) => setHead({ ...head, ketThuc: e.target.checked })}>
          Có đánh giá khi kết thúc hợp đồng
        </CheckInput>
        <CheckInput checked={head.batBuoc} onChange={(e) => setHead({ ...head, batBuoc: e.target.checked })}>
          Bắt buộc ghi lý do khi chọn thầu phụ xếp loại thấp
        </CheckInput>

        <h3>Tiêu chí</h3>
        {rows.criteria.map((c, i) => (
          <fieldset key={i} className="ui-nhom-o">
            <legend>Tiêu chí {i + 1}</legend>
            <div className="ui-luoi-o">
              <TextInput label={`Mã tiêu chí ${i + 1}`} value={c.ma} maxLength={40} onChange={(e) => setCriterion(i, { ma: e.target.value })} />
              <TextInput label={`Tên tiêu chí ${i + 1}`} value={c.ten} maxLength={200} onChange={(e) => setCriterion(i, { ten: e.target.value })} />
              <SelectInput label={`Nhóm tiêu chí ${i + 1}`} value={c.nhom} onChange={(e) => setCriterion(i, { nhom: e.target.value })}>
                {Object.entries(CRITERION_GROUP_LABELS).map(([code, text]) => (
                  <option key={code} value={code}>
                    {text}
                  </option>
                ))}
              </SelectInput>
              <TextInput label={`Trọng số tiêu chí ${i + 1} (%)`} inputMode="decimal" value={c.trongSo} onChange={(e) => setCriterion(i, { trongSo: e.target.value })} />
              <SelectInput
                label={`Kiểu tiêu chí ${i + 1}`}
                value={c.kieu}
                onChange={(e) => setCriterion(i, { kieu: e.target.value, chiSo: e.target.value === 'TU_DONG' ? c.chiSo : '', heSo: e.target.value === 'TU_DONG' ? c.heSo : {} })}
              >
                {Object.entries(CRITERION_KIND_LABELS).map(([code, text]) => (
                  <option key={code} value={code}>
                    {text}
                  </option>
                ))}
              </SelectInput>
              {c.kieu === 'TU_DONG' && (
                <SelectInput
                  label={`Chỉ số tiêu chí ${i + 1}`}
                  value={c.chiSo}
                  onChange={(e) => setCriterion(i, { chiSo: e.target.value, heSo: Object.fromEntries((INDICATOR_COUNTS[e.target.value] ?? []).map((k) => [k, c.heSo[k] ?? '0'])) })}
                >
                  <option value="">Chọn chỉ số</option>
                  {Object.entries(INDICATOR_LABELS).map(([code, text]) => (
                    <option key={code} value={code}>
                      {text}
                    </option>
                  ))}
                </SelectInput>
              )}
            </div>
            {c.kieu === 'TU_DONG' && c.chiSo && (
              <div className="ui-luoi-o">
                {(INDICATOR_COUNTS[c.chiSo] ?? []).map((k) => (
                  <TextInput
                    key={k}
                    label={`Trừ điểm mỗi ${(COUNT_LABELS[k] ?? k)} (tiêu chí ${i + 1})`}
                    inputMode="decimal"
                    value={c.heSo[k] ?? '0'}
                    onChange={(e) => setCriterion(i, { heSo: { ...c.heSo, [k]: e.target.value } })}
                  />
                ))}
              </div>
            )}
            {rows.criteria.length > 1 && (
              <Button variant="phu" small onClick={() => setRows((o) => ({ ...o, criteria: o.criteria.filter((_, j) => j !== i) }))}>
                Bỏ tiêu chí {i + 1}
              </Button>
            )}
          </fieldset>
        ))}
        <div className="ui-thanh">
          <Button variant="phu" small onClick={() => setRows((o) => ({ ...o, criteria: [...o.criteria, { ma: blankCriterion(o.criteria.length + 1).ma, ten: '', nhom: 'KHAC', kieu: 'NHAP_TAY', chiSo: '', trongSo: '1', heSo: {} }] }))}>
            Thêm tiêu chí
          </Button>
          <StatusBadge tone={weightSum === 10_000 ? 'dat' : 'loi'}>Tổng trọng số: {weightText(weightSum)}</StatusBadge>
        </div>

        <h3>Xếp loại</h3>
        {rows.grades.map((g, i) => (
          <div key={i} className="ui-luoi-o">
            <TextInput label={`Tên xếp loại ${i + 1}`} value={g.ten} maxLength={20} onChange={(e) => setGrade(i, { ten: e.target.value })} />
            <TextInput label={`Điểm từ của xếp loại ${i + 1}`} inputMode="decimal" value={g.tuDiem} onChange={(e) => setGrade(i, { tuDiem: e.target.value })} hint="Từ 0 đến 5; xếp loại thấp nhất phải có điểm từ không quá 1,00." />
            {rows.grades.length > 1 && (
              <Button variant="phu" small onClick={() => setRows((o) => ({ ...o, grades: o.grades.filter((_, j) => j !== i) }))}>
                Bỏ xếp loại {i + 1}
              </Button>
            )}
          </div>
        ))}
        <Button variant="phu" small onClick={() => setRows((o) => ({ ...o, grades: [...o.grades, { ten: '', tuDiem: '0' }] }))}>
          Thêm xếp loại
        </Button>

        <div className="ui-thanh">
          <ActionButton
            action={async () => {
              if (!head.hieuLucTu) throw new Error('Phải chọn ngày có hiệu lực.');
              const config = build();
              const problems = configProblems(config);
              if (problems.length) throw new Error(problems.join(' '));
              return api.put(`/cau-hinh/danh-gia-thau-phu`, configPayload(config, head.hieuLucTu));
            }}
            onDone={onSaved}
          >
            Lưu phiên bản mới
          </ActionButton>
          <Button variant="phu" onClick={onCancel}>
            Đóng
          </Button>
        </div>
      </form>
    </Card>
  );
}
