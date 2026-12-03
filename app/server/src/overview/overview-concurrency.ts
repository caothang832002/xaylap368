// GL-6b: chạy song song có giới hạn cho tổng quan (không vượt số kết nối của Prisma), giữ thứ tự đầu vào.
/** Chạy `fn` cho từng phần tử, tối đa `limit` việc cùng lúc; kết quả theo đúng thứ tự đầu vào. */
export async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
