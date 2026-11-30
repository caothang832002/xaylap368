// M19-1 (docs/52 mục 4.1; PL-17, TC-PL-016): không gửi trường nào của hồ sơ nhân sự ra dịch vụ AI ngoài.
// Chỗ cắm AI (src/ai/ai-provider.ts resolveAiProvider) nhận cờ `coDuLieuNhanSu` từ đây. Cách phát hiện: tách các dãy số
// (bỏ dấu cách, chấm, gạch giữa các chữ số) dài từ 6 chữ số và các địa chỉ thư trong nội dung, rồi so với các trường riêng tư
// đã lưu (số định danh, mã số thuế, số sổ bảo hiểm, số tài khoản, điện thoại, thư điện tử cá nhân). Không gửi dữ liệu đi đâu để so.
// CHUA-DOI-CHIEU: PL-17 chưa đối chiếu văn bản gốc (docs/10).
import type { PrismaService } from '../prisma/prisma.service.js';

/** Các "dấu vết" có thể là dữ liệu riêng tư trong một đoạn văn: dãy số ≥ 6 chữ số (đã bỏ dấu ngăn) và địa chỉ thư (chữ thường). */
export function hrTokens(text: string): { soList: string[]; thuList: string[] } {
  const soList = [...text.matchAll(/\d(?:[\d .-]*\d)?/g)].map((m) => m[0].replace(/[ .-]/g, '')).filter((d) => d.length >= 6);
  const thuList = [...text.matchAll(/[\p{L}\d._%+-]+@[\p{L}\d.-]+\.[\p{L}]{2,}/gu)].map((m) => m[0].toLowerCase());
  return { soList: [...new Set(soList)], thuList: [...new Set(thuList)] };
}

/** Số đã lưu so theo dạng chỉ còn chữ số (người nhập có thể gõ dấu cách, dấu chấm). */
export function digitsOnly(value: string | null | undefined): string {
  return (value ?? '').replace(/\D/g, '');
}

/** Nội dung có nhắc tới trường riêng tư của một nhân viên nào đó không. */
export async function hrDataMentioned(prisma: Pick<PrismaService, 'employeePrivate'>, text: string): Promise<boolean> {
  const { soList, thuList } = hrTokens(text);
  if (soList.length === 0 && thuList.length === 0) return false;
  const rows = await prisma.employeePrivate.findMany({
    select: { idNumber: true, taxCode: true, socialInsuranceNo: true, bankAccountNo: true, phone: true, emergencyPhone: true, personalEmail: true },
  });
  const numbers = new Set(soList);
  const mails = new Set(thuList);
  return rows.some((row) =>
    [row.idNumber, row.taxCode, row.socialInsuranceNo, row.bankAccountNo, row.phone, row.emergencyPhone].some((v) => {
      const d = digitsOnly(v);
      return d.length >= 6 && [...numbers].some((n) => n.includes(d) || d.includes(n));
    }) || (row.personalEmail ? mails.has(row.personalEmail.toLowerCase()) : false),
  );
}
