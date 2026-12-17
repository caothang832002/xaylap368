// M2-3 (docs/41 mục 3, ghi offline): danh mục cần cho form nhật ký (hợp đồng, hạng mục, dòng BOQ, người dùng) được giữ
// một bản trong máy sau mỗi lần tải được, để khi mất mạng vẫn chọn được. Chỉ là bản đọc; máy chủ vẫn là nguồn chính.
// Dòng BOQ lấy từ máy chủ đã che đơn giá theo quyền, nên bản lưu trong máy cũng không có gì hơn những gì người dùng được xem.
import { api, ApiError } from '../api';
import { rememberedOwner } from '../offline/field-queue';

const PREFIX = 'xaylap368.danh-muc.';

export async function cachedGet<T>(path: string): Promise<T> {
  try {
    const data = await api.get<T>(path);
    try {
      localStorage.setItem(PREFIX + path, JSON.stringify(data));
    } catch {
      // Hết chỗ lưu hoặc trình duyệt chặn: bỏ qua, lần sau tải lại.
    }
    return data;
  } catch (error) {
    // Máy chủ trả lời (kể cả từ chối) thì không dùng bản cũ; chỉ dùng khi không kết nối được.
    if (error instanceof ApiError) throw error;
    try {
      const saved = localStorage.getItem(PREFIX + path);
      if (saved !== null) return JSON.parse(saved) as T;
    } catch {
      // Không đọc được bản lưu: báo lỗi kết nối như thường.
    }
    throw new Error('Đang mất mạng và chưa có bản lưu trong máy cho dữ liệu này.');
  }
}

/** GD-24b: ghi sẵn một bản vào kho danh mục trong máy (dữ liệu vừa tải ở nơi khác, ví dụ "tôi là ai" của khung ứng dụng). */
export function primeCache(path: string, data: unknown): void {
  try {
    localStorage.setItem(PREFIX + path, JSON.stringify(data));
  } catch {
    // Hết chỗ lưu hoặc trình duyệt chặn: bỏ qua.
  }
}

/**
 * GD-24b (kịch bản 8a): người đang đăng nhập cho form nhật ký. Mất mạng mà chưa có bản "tôi là ai" trong máy thì dùng mã người
 * đăng nhập khung ứng dụng đã ghi nhớ (offline/field-queue), để vẫn lập và lưu được nháp thay vì chặn cả trang.
 */
export async function loadMe<T extends { id: string; hoTen: string }>(): Promise<T> {
  try {
    return await cachedGet<T>('/toi');
  } catch (error) {
    if (error instanceof ApiError) throw error;
    const id = rememberedOwner();
    if (id) return { id, hoTen: '' } as T;
    throw error;
  }
}

/** Đăng xuất thì xóa các bản lưu danh mục trong máy. */
export function clearCachedLists(): void {
  try {
    for (let i = localStorage.length - 1; i >= 0; i -= 1) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX)) localStorage.removeItem(key);
    }
  } catch {
    // Bỏ qua.
  }
}
