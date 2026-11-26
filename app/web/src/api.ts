export interface HealthStatus {
  trangThai: 'ok';
  coSoDuLieu: 'ok';
  thoiDiem: string;
}

/** Gọi /api/suc-khoe; ném lỗi tiếng Việt khi máy chủ hoặc cơ sở dữ liệu không phản hồi. */
export async function fetchHealth(fetchImpl: typeof fetch = fetch): Promise<HealthStatus> {
  const response = await fetchImpl('/api/suc-khoe');
  if (!response.ok) {
    throw new Error(`Máy chủ trả lỗi ${response.status}.`);
  }
  return (await response.json()) as HealthStatus;
}
