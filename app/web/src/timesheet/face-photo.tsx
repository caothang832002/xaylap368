// CC-QR-1 (docs/76 mục 2; PL-86 — CHUA-DOI-CHIEU): đồng ý chụp ảnh khuôn mặt khi chấm công và chuẩn bị ảnh trước khi gửi.
// Máy không nhận diện khuôn mặt. Ảnh thu nhỏ còn cạnh dài 960 điểm ảnh và lưu lại thành JPEG, nên thông tin kèm ảnh (GPS, đời máy) bị bỏ.
import { api } from '../api';
import { ActionButton, useLoad } from '../components/common';
import { Card, Notice } from '../components/ui';
import { compressChatImage } from '../chat/image';
import { formatDate } from '../format';

export interface FaceStatus {
  bat: boolean;
  soNgayLuu: number | null;
  noiDungThongBao: string;
  phienBan: string;
  daDongY: boolean;
  dongYLuc: string | null;
}

/** Trạng thái đồng ý của người đang đăng nhập. Không có quyền chấm thì không hỏi máy chủ. */
export function useFaceStatus(enabled: boolean) {
  return useLoad(() => (enabled ? api.get<FaceStatus>('/cham-cong-anh-khuon-mat') : Promise.resolve(null)), [enabled]);
}

export const FACE_PHOTO_LONG_EDGE = 960;

export async function prepareFacePhoto(file: Blob): Promise<Blob> {
  return compressChatImage(file, { longEdge: FACE_PHOTO_LONG_EDGE, qualityPercent: 80 });
}

export function FaceConsentCard({ status, onChanged }: { status: FaceStatus; onChanged: () => void }) {
  return (
    <Card title="Ảnh khuôn mặt khi chấm công">
      <p>{status.noiDungThongBao}</p>
      {status.daDongY ? (
        <>
          <Notice tone="dat">Bạn đã đồng ý lúc {status.dongYLuc ? formatDate(status.dongYLuc) : '—'}. Mỗi lần chấm sẽ chụp một ảnh.</Notice>
          <ActionButton variant="phu" action={() => api.post('/cham-cong-anh-khuon-mat/rut-dong-y', {})} onDone={onChanged}>
            Rút đồng ý
          </ActionButton>
        </>
      ) : (
        <>
          <Notice passive>Bạn chưa đồng ý. Không đồng ý thì vẫn chấm công bình thường, chỉ không có ảnh.</Notice>
          <ActionButton action={() => api.post('/cham-cong-anh-khuon-mat/dong-y', { phienBan: status.phienBan })} onDone={onChanged}>
            Tôi đồng ý chụp ảnh khi chấm công
          </ActionButton>
        </>
      )}
    </Card>
  );
}
