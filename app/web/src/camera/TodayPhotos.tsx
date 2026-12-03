// M24-6 (docs/57 mục 4.3, 6.3; kiểm thử M24 số 6): khối "Ảnh camera hôm nay" trên màn hình lập nhật ký — gợi ý ảnh tiến độ theo lịch chụp của
// ngày và dự án đang lập. KHÔNG tự gắn: người lập bấm "Đưa vào nhật ký" cho từng ảnh mình chọn; máy chủ chỉ nhận khi nhật ký còn là nháp.
// Không có quyền, không có ảnh hoặc dự án chưa có camera thì khối không hiện. Điện thoại: nút "Ảnh camera" mở danh sách chọn.
import { useState } from 'react';
import { api } from '../api';
import { ActionButton, useLoad } from '../components/common';
import { Button, Card, Dialog, Notice } from '../components/ui';
import { useNarrow } from '../schedule/useNarrow';
import { AuthImage } from './AuthImage';
import { clockText, dayText, vnDate, type DiarySuggestionList } from './model';

export function CameraTodayPhotos({ projectId, day, diaryId }: { projectId: string; day: string; diaryId: string | null }) {
  const list = useLoad(() => api.get<DiarySuggestionList>(`/camera/anh-tien-do?duAnId=${projectId}&ngay=${day}&loc=GOI_Y`), [projectId, day]);
  const narrow = useNarrow();
  const [open, setOpen] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  if (list.error || !list.data || list.data.anhTienDo.length === 0) return null;
  const events = list.data.anhTienDo;
  const total = events.reduce((n, e) => n + e.anh.length, 0);
  const title = day === vnDate() ? 'Ảnh camera hôm nay' : `Ảnh camera ngày ${dayText(day)}`;

  const body = (
    <>
      <p className="ui-chu-phu">Ảnh chụp theo lịch của camera. Phần mềm không tự gắn ảnh vào nhật ký; bạn chọn ảnh nào thì ảnh đó mới được đưa vào.</p>
      {diaryId === null && <Notice tone="cho">Hãy lưu nháp nhật ký này trước, rồi mở lại nhật ký nháp để đưa ảnh camera vào.</Notice>}
      <ul className="cam-luoi">
        {events.flatMap((e) =>
          e.anh.map((photo) => (
            <li key={photo.id}>
              <AuthImage attachmentId={photo.id} alt={`${e.tenCamera ?? e.maCamera ?? 'Camera'} lúc ${clockText(e.luc)}`} />
              <span className="ui-chu-nho">
                {e.tenCamera ?? e.maCamera ?? 'Camera'} · {clockText(e.luc)}
              </span>
              {added.includes(photo.id) ? (
                <span className="ui-chu-nho">Đã đưa vào nhật ký</span>
              ) : (
                <ActionButton
                  variant="phu"
                  small
                  action={async () => {
                    if (diaryId === null) throw new Error('Hãy lưu nháp nhật ký trước khi đưa ảnh camera vào.');
                    return api.post('/camera/anh-tien-do/chon-vao-nhat-ky', { nhatKyId: diaryId, anhId: photo.id });
                  }}
                  onDone={() => setAdded((a) => [...a, photo.id])}
                >
                  Đưa vào nhật ký
                </ActionButton>
              )}
            </li>
          )),
        )}
      </ul>
    </>
  );

  if (narrow) {
    return (
      <>
        <Button variant="phu" onClick={() => setOpen(true)}>
          Ảnh camera ({total})
        </Button>
        <Dialog open={open} title={title} onClose={() => setOpen(false)}>
          {body}
        </Dialog>
      </>
    );
  }
  return <Card title={title}>{body}</Card>;
}
