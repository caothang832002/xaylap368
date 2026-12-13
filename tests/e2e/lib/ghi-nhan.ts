// Ghi kết quả từng phép kiểm theo vai trò để báo cáo đọc được bằng máy (bao-cao-vai-tro.ts gom lại).
// Mỗi phép kiểm là một dòng { kiemTra, dat, chiTiet }. Dòng không đạt cũng gọi expect.soft nên bài vẫn chạy hết
// và báo đủ mọi chỗ sai, không dừng ở chỗ đầu tiên.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test as base, type Page, type TestInfo } from '@playwright/test';

/**
 * Lỗi của phần mềm đã biết, đã báo, chưa sửa (tests/e2e/ky-vong/loi-da-biet.json). Phép kiểm khớp danh sách mà không đạt
 * thì vẫn ghi vào báo cáo (mục "Lỗi đã biết") nhưng không làm bài đỏ, để bộ kiểm thử chỉ báo đỏ khi có lỗi MỚI.
 * Lỗi đã sửa (phép kiểm đạt lại) được liệt kê riêng để bỏ khỏi danh sách.
 */
interface LoiDaBiet {
  vaiTro: string;
  kiemTra: string;
  moTa: string;
}
const LOI_FILE = fileURLToPath(new URL('../ky-vong/loi-da-biet.json', import.meta.url));
const LOI_DA_BIET: LoiDaBiet[] = existsSync(LOI_FILE) ? (JSON.parse(readFileSync(LOI_FILE, 'utf8')) as { loi: LoiDaBiet[] }).loi : [];

export interface DongKiemTra {
  kiemTra: string;
  dat: boolean;
  chiTiet?: string;
  /** Tên tệp ảnh chụp đính kèm (nếu có). */
  anh?: string;
  /** Không đạt nhưng là lỗi đã biết (ky-vong/loi-da-biet.json): mô tả lỗi. */
  daBiet?: string;
  /** Đạt, và trước đây là lỗi đã biết: đã sửa, bỏ khỏi danh sách. */
  loiDaBietDaHet?: boolean;
}

export interface KetQuaVaiTro {
  vaiTro: string;
  taiKhoan: string;
  hangMuc: string;
  khung: string;
  dong: DongKiemTra[];
  /** Dữ liệu quan sát được (menu, số dự án, trang đã mở...) để người đánh giá đối chiếu. */
  quanSat: Record<string, unknown>;
}

export class GhiNhan {
  readonly ketQua: KetQuaVaiTro;
  private anhSo = 0;

  constructor(private readonly testInfo: TestInfo, vaiTro: string, taiKhoan: string, hangMuc: string) {
    this.ketQua = { vaiTro, taiKhoan, hangMuc, khung: testInfo.project.name, dong: [], quanSat: {} };
  }

  /** Ghi một phép kiểm. Không đạt thì đánh dấu bài lỗi (mềm) với câu mô tả tiếng Việt. */
  ghi(kiemTra: string, dat: boolean, chiTiet?: string, anh?: string): boolean {
    const known = LOI_DA_BIET.find((l) => l.vaiTro === this.ketQua.vaiTro && l.kiemTra === kiemTra);
    this.ketQua.dong.push({
      kiemTra,
      dat,
      ...(chiTiet ? { chiTiet } : {}),
      ...(anh ? { anh } : {}),
      ...(known && !dat ? { daBiet: known.moTa } : {}),
      ...(known && dat ? { loiDaBietDaHet: true } : {}),
    });
    if (!known) expect.soft(dat, `${kiemTra}${chiTiet ? ` — ${chiTiet}` : ''}`).toBe(true);
    return dat;
  }

  /** So hai giá trị, ghi kết quả kèm "mong đợi / thực tế". */
  bang(kiemTra: string, thucTe: unknown, mongDoi: unknown): boolean {
    const dat = JSON.stringify(thucTe) === JSON.stringify(mongDoi);
    return this.ghi(kiemTra, dat, dat ? undefined : `mong đợi ${JSON.stringify(mongDoi)}, thực tế ${JSON.stringify(thucTe)}`);
  }

  quanSat(key: string, value: unknown): void {
    this.ketQua.quanSat[key] = value;
  }

  /** Chụp ảnh trang hiện tại, đính kèm vào báo cáo. Trả tên đính kèm. */
  async chup(page: Page, ten: string): Promise<string> {
    const name = `${String(++this.anhSo).padStart(2, '0')}-${ten}`.replace(/[^\p{L}\p{N}._-]+/gu, '-').slice(0, 80) + '.jpg';
    const body = await page.screenshot({ type: 'jpeg', quality: 70, fullPage: false }).catch(() => null);
    if (body) await this.testInfo.attach(name, { body, contentType: 'image/jpeg' });
    return name;
  }

  async xong(): Promise<void> {
    await this.testInfo.attach('ket-qua-vai-tro.json', { body: JSON.stringify(this.ketQua, null, 2), contentType: 'application/json' });
  }
}

/** Bài kiểm có sẵn `batDau(vaiTro, taiKhoan, hangMuc)`; kết quả tự đính kèm khi bài kết thúc (kể cả khi lỗi giữa chừng). */
export const test = base.extend<{ batDau: (vaiTro: string, taiKhoan: string, hangMuc: string) => GhiNhan }>({
  batDau: async ({}, use, testInfo) => {
    const list: GhiNhan[] = [];
    await use((vaiTro, taiKhoan, hangMuc) => {
      const g = new GhiNhan(testInfo, vaiTro, taiKhoan, hangMuc);
      list.push(g);
      return g;
    });
    for (const g of list) await g.xong();
  },
});

export { expect };
