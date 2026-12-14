// M28-11 (docs/61 mục 4.6, 6 số 3; kiểm thử M28 số 12 phần giao diện; PL-07): màn hình Bản vẽ số trong thẻ Bản vẽ của Hồ sơ hoàn thành.
// Giao diện KHÔNG tự quyết: trạng thái sử dụng, bản đang thi công, cờ "đã bị thay thế", ai chưa xác nhận đều do máy chủ trả (M28-5).
// Chữ "ĐÃ BỊ THAY THẾ" chỉ chồng lên bản xem trên màn hình (tệp gốc không đổi); tải tệp gốc của bản bị thay thế phải bấm xác nhận thêm.
// DWG, DXF chỉ tải về (không đưa thư viện GPL vào sản phẩm, docs/32). Xem PDF bằng trình xem sẵn của trình duyệt, ảnh bằng thẻ ảnh.
import { useEffect, useState } from 'react';
import { api, downloadFile, fetchFileBlob } from '../api';
import { ActionButton, Status, useLoad } from '../components/common';
import { Button, Collapsible, DataTable, Notice, SelectInput, StatusBadge, type Column } from '../components/ui';
import {
  defaultComparePair, downloadPath, isFollowing, nodeDrawingCount, nodeKey, USE_STATUS_TONE, useStatusLabel, viewerKind, viewPath, WATCH_SCOPE_LABELS, WATCH_SOURCE_LABELS,
  type Catalog, type CatalogDrawing, type CatalogNode, type FileFlags, type FollowScope, type MyAck, type PendingAcks, type Watchers,
} from '../dossier/drawing-catalog';
import { formatDate } from '../format';
import { href } from '../router';

const dayText = (value: string | null) => (value ? formatDate(value) : '—');

// ---------------------------------------------------------------- Danh mục theo hạng mục

export function DrawingCatalogView({ projectId, catalog, canWatch, watchers, myId, onWatchChange }: { projectId: string; catalog: Catalog; canWatch: boolean; watchers: Watchers | null; myId: string | null; onWatchChange: () => void }) {
  const columns: Column<CatalogDrawing>[] = [
    { key: 'so-hieu', header: 'Số hiệu', render: (r) => <a href={href(`du-an/${projectId}/ho-so/ban-ve/${r.id}`)}>{r.soHieu}</a> },
    { key: 'ten', header: 'Bản vẽ', wide: true, render: (r) => r.ten },
    {
      key: 'trang-thai',
      header: 'Trạng thái',
      render: (r) => (
        <StatusBadge tone={USE_STATUS_TONE[r.trangThaiSuDung] ?? 'nhap'}>
          <span className={r.trangThaiSuDung === 'BI_THAY_THE' ? 'ui-gach-ngang' : undefined}>{useStatusLabel(r.trangThaiSuDung, r.nhanTrangThai)}</span>
        </StatusBadge>
      ),
    },
    { key: 'dang-thi-cong', header: 'Phiên bản đang thi công', render: (r) => (r.banDangThiCong ? r.banDangThiCong.kyHieu : r.banHoanCong ? `${r.banHoanCong.kyHieu} (hoàn công)` : '—') },
    { key: 'ngay-duyet', header: 'Ngày duyệt', render: (r) => dayText((r.banDangThiCong ?? r.banHoanCong)?.ngayDuyet ?? null) },
    { key: 'van-ban', header: 'Văn bản duyệt', render: (r) => (r.banDangThiCong ?? r.banHoanCong)?.vanBanDuyet ?? '—' },
    { key: 'thay-the', header: 'Bản bị thay thế', numeric: true, render: (r) => r.soBanBiThayThe },
    { key: 'cho-duyet', header: 'Chờ ghi nhận duyệt', render: (r) => (r.soBanChoDuyet ? <StatusBadge tone="cho">{r.soBanChoDuyet} bản</StatusBadge> : '—') },
  ];
  return (
    <>
      <div className="ui-thanh">
        <span className="ui-chu-phu">Dự án có {catalog.soBanVe} bản vẽ.</span>
        {canWatch && <FollowControl projectId={projectId} scope={{ phamVi: 'DU_AN' }} label="cả dự án" watchers={watchers} myId={myId} onDone={onWatchChange} />}
      </div>
      {catalog.hangMuc.length === 0 && <p className="ui-chu-phu">Chưa có bản vẽ nào. Lập bản vẽ theo số hiệu, thêm phiên bản thiết kế kèm tệp, rồi ghi nhận duyệt.</p>}
      {catalog.hangMuc.map((node) => (
        <NodeBlock key={nodeKey(node)} node={node} columns={columns} projectId={projectId} canWatch={canWatch} watchers={watchers} myId={myId} onWatchChange={onWatchChange} />
      ))}
    </>
  );
}

function NodeBlock({ node, columns, projectId, canWatch, watchers, myId, onWatchChange }: { node: CatalogNode; columns: Column<CatalogDrawing>[]; projectId: string; canWatch: boolean; watchers: Watchers | null; myId: string | null; onWatchChange: () => void }) {
  const title = `${node.ma ? `${node.ma} — ` : ''}${node.ten} (${nodeDrawingCount(node)} bản vẽ)`;
  return (
    <Collapsible title={title} defaultOpen>
      {canWatch && node.hangMucId && <FollowControl projectId={projectId} scope={{ phamVi: 'HANG_MUC', hangMucId: node.hangMucId }} label="hạng mục này" watchers={watchers} myId={myId} onDone={onWatchChange} />}
      {node.boMon.map((discipline) => (
        <div key={discipline.ten}>
          <h4 className="ui-tieu-de-phu">Bộ môn: {discipline.ten}</h4>
          <DataTable caption={`Bản vẽ ${node.ten} — ${discipline.ten}`} columns={columns} rows={discipline.banVe} rowKey={(r) => r.id} rowTone={(r) => (r.soBanChoDuyet ? 'cho' : undefined)} />
        </div>
      ))}
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Theo dõi

export function FollowControl({ projectId, scope, label, watchers, myId, onDone }: { projectId: string; scope: FollowScope; label: string; watchers: Watchers | null; myId: string | null; onDone: () => void }) {
  const known = watchers !== null && myId !== null;
  const following = isFollowing(watchers, myId, scope);
  const follow = <ActionButton small variant="phu" action={() => api.post(`/du-an/${projectId}/ban-ve/theo-doi`, scope)} onDone={onDone}>{`Theo dõi ${label}`}</ActionButton>;
  const unfollow = <ActionButton small variant="chu" action={() => api.post(`/du-an/${projectId}/ban-ve/bo-theo-doi`, scope)} onDone={onDone}>{`Bỏ theo dõi ${label}`}</ActionButton>;
  return <span className="ui-ban-ve-nut">{known ? (following ? unfollow : follow) : <>{follow} {unfollow}</>}</span>;
}

/** Người theo dõi của dự án: chỉ người có quyền ghi nhận duyệt hoặc lập bản vẽ xem được (máy chủ từ chối người khác). */
export function WatchersCard({ watchers }: { watchers: Watchers }) {
  return (
    <Collapsible title={`Người theo dõi bản vẽ (${watchers.nguoiTheoDoi.length + watchers.macDinhTheoVaiTro.length})`}>
      <p className="ui-chu-phu ui-chu-nho">Người theo dõi nhận thông báo khi có phiên bản mới được duyệt. Người mở hoặc tải một bản vẽ tự thành người theo dõi bản vẽ đó. Người nhận mặc định theo vai trò đổi ở cấu hình bản vẽ số (quản trị).</p>
      <ul className="ui-ds-gon">
        {watchers.macDinhTheoVaiTro.map((w) => (
          <li key={`${w.nguoiDungId}-${w.vaiTro}`}>
            {w.nguoiDung ?? '—'} — {WATCH_SOURCE_LABELS[w.nguon] ?? w.nguon} ({w.vaiTro})
          </li>
        ))}
        {watchers.nguoiTheoDoi.map((w) => (
          <li key={w.id}>
            {w.nguoiDung ?? '—'} — {WATCH_SCOPE_LABELS[w.phamVi] ?? w.phamVi} — {WATCH_SOURCE_LABELS[w.nguon] ?? w.nguon}
          </li>
        ))}
        {watchers.nguoiTheoDoi.length + watchers.macDinhTheoVaiTro.length === 0 && <li>Chưa có người theo dõi.</li>}
      </ul>
    </Collapsible>
  );
}

// ---------------------------------------------------------------- Thông báo "Có bản vẽ mới" và danh sách chưa xác nhận

/** "Có bản vẽ mới": các phiên bản đã duyệt mà chính mình chưa bấm "Đã xem". Máy chủ trả lỗi (tài khoản ngoài…) thì không hiện gì. */
export function NewDrawingNotice({ projectId, reloadKey, onDone }: { projectId: string; reloadKey: number; onDone: () => void }) {
  const state = useLoad(() => api.get<MyAck[]>(`/ban-ve/can-xac-nhan?duAnId=${projectId}`), [projectId, reloadKey]);
  const rows = state.data ?? [];
  if (rows.length === 0) return null;
  return (
    <Notice passive tone="cho" title={`Có ${rows.length} bản vẽ mới cần xem`}>
      <ul className="ui-ds-gon">
        {rows.map((r) => (
          <li key={r.phienBanId}>
            <a href={href(`du-an/${projectId}/ho-so/ban-ve/${r.banVeId}`)}>{r.soHieu}</a> — {r.ten}: phiên bản {r.kyHieu} đã được duyệt (thông báo {dayText(r.thongBaoLuc)}).{' '}
            <ActionButton small variant="phu" action={() => api.post(`/ban-ve/phien-ban/${r.phienBanId}/da-xem`)} onDone={onDone}>{`Đã xem ${r.soHieu} ${r.kyHieu}`}</ActionButton>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** Danh sách chưa xác nhận đã xem bản mới (người có quyền ghi nhận duyệt); phiên bản quá số ngày cấu hình tô đỏ theo cờ máy chủ. */
export function UnacknowledgedCard({ projectId, reloadKey }: { projectId: string; reloadKey: number }) {
  const state = useLoad(() => api.get<PendingAcks>(`/du-an/${projectId}/ban-ve/chua-xac-nhan`), [projectId, reloadKey]);
  return (
    <Status state={state}>
      {(d) => (
        <Collapsible title={`Chưa xác nhận đã xem bản mới (${d.phienBan.length})`} defaultOpen={d.phienBan.some((p) => p.quaHan)}>
          {d.phienBan.length === 0 && <p className="ui-chu-phu">Mọi người nhận thông báo đã xác nhận.</p>}
          <ul className="ui-ds-gon">
            {d.phienBan.map((p) => (
              <li key={p.phienBanId}>
                <a href={href(`du-an/${projectId}/ho-so/ban-ve/${p.banVeId}`)}>{p.soHieu}</a> — {p.ten}, phiên bản {p.kyHieu} (duyệt {dayText(p.ngayDuyet)}){' '}
                {p.quaHan && <StatusBadge tone="loi">{`Quá ${d.soNgayNhac} ngày chưa xác nhận`}</StatusBadge>}
                <div className="ui-chu-phu ui-chu-nho">Chưa xác nhận: {p.chuaXacNhan.map((u) => u.nguoiDung ?? '—').join(', ')}</div>
              </li>
            ))}
          </ul>
        </Collapsible>
      )}
    </Status>
  );
}

// ---------------------------------------------------------------- Tệp của một phiên bản: xem trực tuyến, tải, cờ bị thay thế

export function RevisionFiles({ revisionId, label, approved, canAck, onAck }: { revisionId: string; label: string; approved: boolean; canAck: boolean; onAck: () => void }) {
  const state = useLoad(() => api.get<FileFlags>(`/ban-ve/phien-ban/${revisionId}/tep`), [revisionId]);
  const [openId, setOpenId] = useState<string | null>(null);
  if (state.error) return <p className="ui-chu-phu ui-chu-nho">Chưa xem được danh sách tệp để mở trực tuyến: {state.error}</p>;
  if (!state.data) return null;
  const flags = state.data;
  const download = async (file: FileFlags['tep'][number]) => {
    if (flags.daBiThayThe && !window.confirm(`${flags.canhBaoThayThe} Vẫn tải tệp của bản đã bị thay thế?`)) return;
    await downloadFile(downloadPath(revisionId, file.id, flags.daBiThayThe), file.tenTep);
  };
  return (
    <div className="ui-ban-ve-tep">
      {flags.daBiThayThe && (
        <Notice passive tone="loi" title="Bản vẽ đã bị thay thế.">
          {flags.canhBaoThayThe}
        </Notice>
      )}
      {!approved && flags.phatHanhThieuBanXem && (
        <Notice passive tone={flags.phatHanhThieuBanXem.chan ? 'loi' : 'cho'} title={flags.phatHanhThieuBanXem.chan ? 'Chưa phát hành được: thiếu PDF.' : 'Nên kèm PDF trước khi phát hành.'}>
          {flags.phatHanhThieuBanXem.canhBao}
        </Notice>
      )}
      {flags.canhBao.map((w) => (
        <Notice key={w} passive tone="cho">
          {w}
        </Notice>
      ))}
      {flags.tep.length === 0 && <p className="ui-chu-phu ui-chu-nho">Phiên bản {label} chưa có tệp.</p>}
      <ul className="ui-ds-gon">
        {flags.tep.map((f) => (
          <li key={f.id}>
            {f.tenTep}{' '}
            {f.xemTrucTuyen ? (
              <Button small variant="phu" onClick={() => setOpenId(openId === f.id ? null : f.id)}>
                {openId === f.id ? `Đóng bản xem ${f.tenTep}` : `Xem ${f.tenTep}`}
              </Button>
            ) : (
              <span className="ui-chu-phu ui-chu-nho">(chỉ tải về)</span>
            )}{' '}
            <ActionButton small variant="chu" action={() => download(f)}>{`Tải ${f.tenTep}`}</ActionButton>
            {openId === f.id && <FileViewer revisionId={revisionId} fileId={f.id} mime={f.loaiTep} name={f.tenTep} replaced={flags.daBiThayThe} />}
          </li>
        ))}
      </ul>
      {approved && canAck && !flags.daBiThayThe && (
        <ActionButton small variant="phu" action={() => api.post(`/ban-ve/phien-ban/${revisionId}/da-xem`)} onDone={onAck}>{`Đã xem phiên bản ${label}`}</ActionButton>
      )}
    </div>
  );
}

/** Khung xem tệp: lấy nội dung kèm mã thông báo rồi hiện bằng khung nhúng (PDF) hoặc thẻ ảnh. Chữ "ĐÃ BỊ THAY THẾ" theo tiêu đề máy chủ trả. */
export function FileViewer({ revisionId, fileId, mime, name, replaced }: { revisionId: string; fileId: string; mime: string; name: string; replaced: boolean }) {
  const kind = viewerKind(mime);
  const [state, setState] = useState<{ url: string | null; replaced: boolean; error: string | null }>({ url: null, replaced, error: null });
  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    fetchFileBlob(viewPath(revisionId, fileId), 'X-Ban-Ve-Da-Bi-Thay-The')
      .then(({ blob, header }) => {
        created = URL.createObjectURL(blob);
        if (!cancelled) setState({ url: created, replaced: header === null ? replaced : header === '1', error: null });
      })
      .catch((e: unknown) => !cancelled && setState({ url: null, replaced, error: e instanceof Error ? e.message : 'Không mở được bản xem.' }));
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [revisionId, fileId, replaced]);
  if (state.error) return <Notice tone="loi">{state.error}</Notice>;
  if (!state.url || !kind) return <p className="ui-chu-phu">Đang mở bản xem…</p>;
  return (
    <div className="ui-ban-ve-xem">
      {kind === 'anh' ? <img src={state.url} alt={`Bản xem ${name}`} /> : <iframe src={`${state.url}#view=FitH`} title={`Bản xem ${name}`} />}
      {state.replaced && (
        <div className="ui-ban-ve-dau" aria-label="Đã bị thay thế">
          ĐÃ BỊ THAY THẾ
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Hai phiên bản cạnh nhau

export interface CompareRevision {
  id: string;
  thuTu: number;
  kyHieu: string;
  trangThai: string;
}

/** Đặt hai phiên bản đã duyệt cạnh nhau trong một khung cuộn chung (điện thoại xếp dọc). Không tự tìm chỗ khác nhau. */
export function RevisionCompare({ revisions }: { revisions: CompareRevision[] }) {
  const approved = revisions.filter((r) => r.trangThai === 'DA_DUYET');
  const [initialLeft, initialRight] = defaultComparePair(revisions);
  const [left, setLeft] = useState<string>(initialLeft ?? '');
  const [right, setRight] = useState<string>(initialRight ?? '');
  // Chỉ tải bản xem khi người dùng mở khung so sánh (không kéo hai tệp PDF khi chưa cần).
  const [open, setOpen] = useState(false);
  if (approved.length < 2) return null;
  const choose = (value: string, set: (v: string) => void, label: string) => (
    <SelectInput label={label} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">— Chọn phiên bản —</option>
      {approved.map((r) => (
        <option key={r.id} value={r.id}>{`Phiên bản ${r.kyHieu}`}</option>
      ))}
    </SelectInput>
  );
  return (
    <details className="ui-the ui-gap-mo" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>So sánh hai phiên bản (đặt cạnh nhau)</summary>
      <p className="ui-chu-phu ui-chu-nho">Chỉ đặt hai bản PDF hoặc ảnh cạnh nhau, không tự tìm chỗ khác nhau.</p>
      <div className="ui-luoi-o">
        {choose(left, setLeft, 'Bên trái')}
        {choose(right, setRight, 'Bên phải')}
      </div>
      {open && (
        <div className="ui-ban-ve-so-sanh">
          <ComparePane revisionId={left || null} side="trái" />
          <ComparePane revisionId={right || null} side="phải" />
        </div>
      )}
    </details>
  );
}

function ComparePane({ revisionId, side }: { revisionId: string | null; side: string }) {
  const state = useLoad(() => (revisionId ? api.get<FileFlags>(`/ban-ve/phien-ban/${revisionId}/tep`) : Promise.resolve(null)), [revisionId]);
  if (!revisionId) return <p className="ui-chu-phu">Chọn phiên bản bên {side}.</p>;
  if (state.error) return <Notice tone="loi">{state.error}</Notice>;
  const flags = state.data;
  if (!flags) return null;
  const file = flags.tep.find((f) => f.xemTrucTuyen);
  return (
    <div>
      <strong>
        Phiên bản {flags.kyHieu} — {flags.nhanTrangThai}
      </strong>
      {flags.daBiThayThe && <p className="ui-chu-phu ui-chu-nho">{flags.canhBaoThayThe}</p>}
      {file ? <FileViewer revisionId={revisionId} fileId={file.id} mime={file.loaiTep} name={file.tenTep} replaced={flags.daBiThayThe} /> : <p className="ui-chu-phu">Phiên bản này không có tệp PDF hoặc ảnh để xem trực tuyến.</p>}
    </div>
  );
}

