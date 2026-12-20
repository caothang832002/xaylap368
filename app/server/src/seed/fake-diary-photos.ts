/**
 * M28-13c: ảnh hiện trường giả lập gắn vào NHẬT KÝ THI CÔNG đã có trên máy chạy thử, để tìm theo nghĩa có ảnh nhật ký mà lập chỉ mục.
 *
 * Vì sao cần: bộ nạp giả lập trước đây gắn ảnh công trường (GD-21) vào tồn tại, ảnh sau sửa, bàn giao, camera, ảnh 360 — các loại này tìm
 * theo nghĩa KHÔNG lập chỉ mục (chỉ tệp kho hồ sơ và ảnh nhật ký M28-13d, vì kết quả phải lọc quyền theo đúng phân hệ gốc). Nhật ký giả lập
 * không có ảnh nào, kho hồ sơ giả lập chỉ có PDF, nên trên demo chỉ mục ảnh luôn rỗng (nhật ký tiến trình mô hình chỉ thấy lệnh trang PDF).
 *
 * Làm gì: mỗi dự án có nhật ký đã xác nhận (tối đa `soDuAn` dự án), lấy `soNhatKy` nhật ký mới nhất, gắn `soAnhMoiNhatKy` ảnh JPEG trong
 * data/gia-lap/anh-cong-truong (chọn theo mã băm của khóa nên chạy lại ra cùng ảnh). Ảnh ghi như ảnh người lập nhật ký tải lên (nguồn
 * TAI_LEN, người tải = người lập), nhật ký đã xác nhận thì khóa chứng cứ như ảnh thật (M22-6). Tên tệp bắt đầu `anh-nhat-ky-gia-lap-`.
 * Chạy lại không thêm: dự án đã có ảnh tên đó thì bỏ qua. Không có thư mục ảnh JPEG thì không làm gì (không gắn hình vẽ).
 * Chỉ dữ liệu giả lập: ảnh do AI tạo, có nhãn "ẢNH GIẢ LẬP – AI".
 */
import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../generated/prisma/client.js';
import { storeFile } from '../attachments/file-store.js';
import { fakeSitePhoto, type FakePhotoKind } from './fake-site-photos.js';

export const DIARY_PHOTO_PREFIX = 'anh-nhat-ky-gia-lap-';
/** Loại ảnh hợp với nhật ký thi công (không lấy ảnh tồn tại, sau sửa, bàn giao — các ảnh đó thuộc phân hệ khác). */
const DIARY_KINDS: readonly FakePhotoKind[] = ['toan-canh', 'bai', 'may', 'an-toan', 'cong'];

export interface DiaryPhotoResult {
  duAn: number;
  nhatKy: number;
  anh: number;
}

type Db = Pick<PrismaClient, 'attachment' | 'siteDiary'>;

export async function addFakeDiaryPhotos(
  prisma: Db,
  opts: { log?: (m: string) => void; projectIds?: string[]; soDuAn?: number; soNhatKy?: number; soAnhMoiNhatKy?: number } = {},
): Promise<DiaryPhotoResult> {
  const log = opts.log ?? (() => undefined);
  const result: DiaryPhotoResult = { duAn: 0, nhatKy: 0, anh: 0 };
  if (fakeSitePhoto('toan-canh', 'kiem-tra', '').type !== 'image/jpeg') {
    log('Không thấy thư mục ảnh công trường giả lập (JPEG); bỏ qua bước gắn ảnh nhật ký.');
    return result;
  }
  const soDuAn = opts.soDuAn ?? 6;
  const soNhatKy = opts.soNhatKy ?? 3;
  const soAnh = opts.soAnhMoiNhatKy ?? 2;
  // projectIds: chỉ dùng cho kiểm thử (cơ sở dữ liệu dùng chung, không đụng bản ghi của bài khác).
  const scope = opts.projectIds ? { projectId: { in: opts.projectIds } } : {};
  const projects = await prisma.siteDiary.groupBy({ by: ['projectId'], where: { ...scope, status: 'DA_XAC_NHAN' }, orderBy: { projectId: 'asc' } });
  for (const { projectId } of projects) {
    if (result.duAn >= soDuAn) break;
    const done = await prisma.attachment.findFirst({ where: { projectId, entityType: 'SiteDiary', fileName: { startsWith: DIARY_PHOTO_PREFIX } }, select: { id: true } });
    if (done) continue;
    const diaries = await prisma.siteDiary.findMany({
      where: { projectId, status: 'DA_XAC_NHAN' },
      orderBy: [{ date: 'desc' }, { id: 'asc' }],
      take: soNhatKy,
      select: { id: true, date: true, authorId: true },
    });
    for (const diary of diaries) {
      for (let i = 0; i < soAnh; i++) {
        const key = `nhat-ky:${diary.id}:${i}`;
        const kind = DIARY_KINDS[createHash('sha256').update(key).digest().readUInt32BE(0) % DIARY_KINDS.length]!;
        const photo = fakeSitePhoto(kind, key, '', `${DIARY_PHOTO_PREFIX}${kind}-${i + 1}`);
        const sha256 = createHash('sha256').update(photo.content).digest('hex');
        const storageKey = `${sha256.slice(0, 2)}/${randomUUID()}`;
        await storeFile(storageKey, photo.content, photo.type);
        await prisma.attachment.create({
          data: {
            projectId,
            entityType: 'SiteDiary',
            entityId: diary.id,
            fileName: photo.name,
            mimeType: photo.type,
            size: photo.content.length,
            sha256,
            storageKey,
            uploadedById: diary.authorId,
            capturedAt: new Date(diary.date.getTime() + 3 * 3_600_000), // 10:00 giờ Việt Nam của ngày nhật ký
            captureSource: 'TAI_LEN',
            evidenceLocked: true, // nhật ký đã xác nhận: ảnh không xóa được, như ảnh thật (M22-6)
          },
        });
        result.anh++;
      }
      result.nhatKy++;
    }
    if (diaries.length) result.duAn++;
  }
  return result;
}
