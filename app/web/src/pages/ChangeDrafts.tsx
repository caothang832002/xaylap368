// M11-5b (docs/47 mục 6.5): nháp thay đổi hợp đồng lập lúc mất mạng, còn nằm trong máy — hiện ở sổ thay đổi và sau khi lưu ở form
// lập. Tự gửi khi có mạng (dùng lại cách làm của nhật ký); mỗi nháp một khóa đồng bộ nên gửi lại không lập trùng.
// Nháp trong máy CHƯA phải thay đổi của dự án: chưa có số hiệu, phòng hợp đồng chưa thấy cho đến khi máy chủ nhận.
import { useEffect, useState } from 'react';
import { ActionButton, useLoad } from '../components/common';
import { Button, Card, Notice, StatusBadge } from '../components/ui';
import { KIND_LABELS } from '../changes/model';
import { changeQueue, startChangeAutoSync, type ChangeDraft, type ChangeQueue, type ChangeSyncOutcome } from '../changes/queue';
import { cachedGet } from '../diary/cache';
import { href } from '../router';

type Sent = Extract<ChangeSyncOutcome, { ketQua: 'DA_GUI' }>;

export function PendingChangeDrafts({ projectId, queue = changeQueue, onSynced }: { projectId: string; queue?: ChangeQueue; onSynced?: () => void }) {
  const me = useLoad(() => cachedGet<{ id: string }>('/toi'), []);
  const ownerId = me.data?.id ?? null;
  const [drafts, setDrafts] = useState<ChangeDraft[]>([]);
  const [sent, setSent] = useState<Sent[]>([]);

  useEffect(() => {
    if (!ownerId) return undefined;
    const refresh = () => setDrafts(queue.list(ownerId, projectId));
    refresh();
    const unsubscribe = queue.subscribe(refresh);
    const stop = startChangeAutoSync(queue, ownerId, (outcomes) => {
      const done = outcomes.filter((o): o is Sent => o.ketQua === 'DA_GUI');
      if (done.length === 0) return;
      setSent((old) => [...old, ...done]);
      onSynced?.();
    });
    return () => {
      unsubscribe();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerId, projectId, queue]);

  if (!ownerId || (drafts.length === 0 && sent.length === 0)) return null;
  return (
    <Card title="Nháp lưu trong máy này" aria-label="Nháp lưu trong máy này">
      {sent.map((s) => (
        <Notice key={s.khoaDongBo} tone={s.anhLoi.length ? 'cho' : 'dat'}>
          Đã gửi nháp lưu trong máy: <a href={href(`thay-doi/${s.thayDoiId}`)}>{s.so}</a>
          {s.soAnh > 0 ? `, tải lên ${s.soAnh - s.anhLoi.length}/${s.soAnh} ảnh` : ''}.{s.anhLoi.length > 0 && ` Chưa tải lên được: ${s.anhLoi.join(', ')} — mở nháp, vào thẻ Tệp để đính kèm lại.`}
        </Notice>
      ))}
      {drafts.length > 0 && (
        <>
          <p className="ui-chu-phu ui-chu-nho">Các nháp dưới đây lập lúc mất mạng, mới nằm trong máy này: chưa có số hiệu, người khác chưa thấy. Phần mềm tự gửi khi có mạng.</p>
          <ul className="ui-ds-gon" aria-label="Nháp thay đổi chờ gửi">
            {drafts.map((d) => (
              <li key={d.khoaDongBo}>
                <strong>{d.tieuDe}</strong> — {KIND_LABELS[d.loai] ?? d.loai}, hợp đồng {d.soHopDong}
                {d.anh.length > 0 ? `, ${d.anh.length} ảnh` : ''}{' '}
                {d.trangThai === 'LOI' ? <StatusBadge tone="loi">Máy chủ từ chối</StatusBadge> : <StatusBadge tone="cho">Chờ có mạng</StatusBadge>}
                {d.loi && <span className="ui-chu-loi"> {d.loi}</span>}{' '}
                {d.trangThai === 'LOI' && (
                  <Button variant="phu" small onClick={() => { queue.retry(d.khoaDongBo); void queue.sync(ownerId); }}>
                    Gửi lại
                  </Button>
                )}{' '}
                <ActionButton variant="phu" small confirm={d.thayDoiId ? 'Nháp đã được máy chủ nhận, chỉ còn ảnh chưa gửi xong. Xóa phần còn lại trong máy?' : 'Xóa nháp này khỏi máy? Nội dung và ảnh chưa gửi sẽ mất.'} action={() => queue.remove(d.khoaDongBo)}>
                  Xóa nháp trong máy
                </ActionButton>
              </li>
            ))}
          </ul>
          {drafts.some((d) => d.trangThai === 'CHO_GUI') && (
            <div className="ui-thanh">
              <ActionButton
                variant="phu"
                action={async () => {
                  const outcomes = await queue.sync(ownerId);
                  const done = outcomes.filter((o): o is Sent => o.ketQua === 'DA_GUI');
                  if (done.length) {
                    setSent((old) => [...old.filter((s) => !done.some((n) => n.khoaDongBo === s.khoaDongBo)), ...done]);
                    onSynced?.();
                  }
                  if (outcomes.some((o) => o.ketQua === 'CHO_MANG')) throw new Error('Chưa kết nối được máy chủ. Nháp vẫn giữ trong máy.');
                }}
              >
                Gửi ngay
              </ActionButton>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
