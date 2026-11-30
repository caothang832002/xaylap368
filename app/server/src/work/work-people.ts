// M20-3 (docs/53 mục 6.1): xếp người khi giao việc. Cấp dưới trước, rồi người cùng dự án, rồi tên.
// Hàm thuần để kiểm thử không cần cơ sở dữ liệu.

export interface PersonRank {
  hoTen: string;
  capDuoi: boolean;
  cungDuAn: boolean;
}

export function rankPeople<T extends PersonRank>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.capDuoi !== b.capDuoi) return a.capDuoi ? -1 : 1;
    if (a.cungDuAn !== b.cungDuAn) return a.cungDuAn ? -1 : 1;
    return a.hoTen.localeCompare(b.hoTen, 'vi');
  });
}
