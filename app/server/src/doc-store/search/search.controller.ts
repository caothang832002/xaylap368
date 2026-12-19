// M28-7 (docs/61 mục 3.8, 4.8, 5; PL-17, PL-18 — CHUA-DOI-CHIEU): tìm hồ sơ — tìm thường (từ khóa + bộ lọc chọn tay) và tìm bằng lời
// (câu hỏi → bộ lọc bằng bộ phân tích MAU_CAU chạy trong máy chủ). Mọi lượt tìm ghi DocumentSearchLog.
// Quyền: người nội bộ có KHO_HO_SO_XEM hoặc DU_AN_XEM ở đâu đó. Tài khoản ngoài không dùng được (cổng chặn theo mặc định vì đường
// dẫn không gắn @ExternalAllowed; kiểm thêm ở đây).
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { canAnywhere, type UserContext } from '../../access/user-context.js';
import { CurrentUser } from '../../auth/auth.guard.js';
import { parseInput, zUuid } from '../../common/validation.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { emptyFilters, filterLabels, foldText, mauCauParser, type ParsedFilters, type SearchCatalog, type SearchQueryParser } from './query-parser.js';
import { buildCatalog, MAX_PAGE_SIZE, NOT_FOUND_MESSAGE, searchDocuments, type SearchPage } from './search.js';

let activeParser: SearchQueryParser = mauCauParser;

/** Kiểm thử thay bộ phân tích (để soát đầu vào nó nhận). Trả hàm khôi phục. */
export function overrideSearchParser(parser: SearchQueryParser | null): () => void {
  const previous = activeParser;
  activeParser = parser ?? mauCauParser;
  return () => {
    activeParser = previous;
  };
}

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày dạng YYYY-MM-DD.');
const pageFields = {
  trang: z.coerce.number().int().min(1).max(10_000).default(1),
  soDong: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(20),
};

/** Bộ lọc chọn tay (tìm thường), hoặc bộ lọc người tìm sửa lại sau khi xem "bộ lọc đã hiểu". */
const ManualFilters = z.object({
  loai: z.string().trim().min(1).max(40).optional(),
  duAnId: zUuid.optional(),
  donViId: zUuid.optional(),
  hangMuc: z.string().trim().min(1).max(200).optional(),
  chieu: z.enum(['DEN', 'DI']).optional(),
  tuNgay: isoDay.optional(),
  denNgay: isoDay.optional(),
  noiGui: z.string().trim().min(1).max(200).optional(),
  tuKhoa: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
});
type ManualFilters = z.infer<typeof ManualFilters>;

const PlainQuery = ManualFilters.omit({ tuKhoa: true }).extend({ q: z.string().trim().max(300).default(''), ...pageFields });
const AskBody = z.object({
  cauHoi: z.string().trim().min(1, 'Nhập câu hỏi.').max(500),
  /** Có thì dùng bộ lọc này thay cho bộ lọc phân tích (người tìm sửa thẻ bộ lọc bằng tay). */
  boLoc: ManualFilters.optional(),
  ...pageFields,
});
const FeedbackBody = z.object({ dung: z.boolean() });

@Controller()
export class DocSearchController {
  constructor(private readonly prisma: PrismaService) {}

  private assertCanSearch(me: UserContext): void {
    if (me.external) throw new ForbiddenException('Tài khoản ngoài không dùng được tìm hồ sơ.');
    if (!canAnywhere(me, 'KHO_HO_SO_XEM') && !canAnywhere(me, 'DU_AN_XEM')) {
      throw new ForbiddenException('Bạn không có quyền tìm hồ sơ (cần quyền KHO_HO_SO_XEM hoặc DU_AN_XEM).');
    }
  }

  /** Bộ lọc chọn tay → bộ lọc đầy đủ, đối chiếu danh mục trong phạm vi người tìm (dự án không được xem → 400, không lộ tên). */
  private fromManual(input: ManualFilters, catalog: SearchCatalog, keywords: string[]): ParsedFilters {
    const out = emptyFilters();
    if (input.loai) {
      const type = catalog.loaiHoSo.find((item) => item.ma === input.loai);
      if (!type) throw new BadRequestException(`Không có loại hồ sơ "${input.loai}".`);
      out.loai = { ma: type.ma, ten: type.ten };
    }
    if (input.duAnId) {
      const project = catalog.duAn.find((item) => item.id === input.duAnId);
      if (!project) throw new BadRequestException('Dự án không có trong phạm vi bạn được xem.');
      out.duAn = { id: project.id, ten: project.ten };
    }
    if (input.donViId) {
      const unit = catalog.donVi.find((item) => item.id === input.donViId);
      if (!unit) throw new BadRequestException('Không có đơn vị này.');
      out.donVi = unit;
    }
    if (input.hangMuc) {
      const ids = catalog.hangMuc.filter((node) => node.ten.toLowerCase() === input.hangMuc!.toLowerCase() && (!out.duAn || node.duAnId === out.duAn.id)).map((node) => node.id);
      out.hangMuc = { ten: input.hangMuc, ids };
    }
    if (input.noiGui) out.noiGui = catalog.noiGui.find((item) => item.ten.toLowerCase() === input.noiGui!.toLowerCase()) ?? { id: '', ten: input.noiGui };
    out.chieu = input.chieu ?? null;
    out.tuNgay = input.tuNgay ?? null;
    out.denNgay = input.denNgay ?? null;
    if (out.tuNgay && out.denNgay && out.tuNgay > out.denNgay) throw new BadRequestException('Từ ngày phải trước đến ngày.');
    out.tuKhoa = keywords;
    return out;
  }

  private async log(
    me: UserContext,
    query: string,
    filters: ParsedFilters,
    provider: string | null,
    catalog: SearchCatalog | null,
    result: SearchPage,
  ): Promise<string> {
    const parserInput = catalog
      ? {
        loaiHoSo: catalog.loaiHoSo.map((item) => item.ten),
        duAn: catalog.duAn.map((item) => item.ten),
        hangMuc: [...new Set(catalog.hangMuc.map((item) => item.ten))].slice(0, 500),
        soDonVi: catalog.donVi.length,
        soNoiGui: catalog.noiGui.length,
      }
      : undefined;
    const row = await this.prisma.documentSearchLog.create({
      data: {
        userId: me.userId,
        query,
        filters: filters as unknown as Prisma.InputJsonValue,
        provider,
        ...(parserInput ? { parserInput: parserInput as unknown as Prisma.InputJsonValue } : {}),
        semanticProvider: result.nhaCungCapNghia ?? null,
        resultCount: result.tong,
        results: result.ketQua.slice(0, 50).map((hit) => ({ taiLieuId: hit.taiLieuId, trang: hit.trang })),
      },
    });
    return row.id;
  }

  private respond(logId: string, filters: ParsedFilters, provider: string | null, result: SearchPage) {
    return {
      nhatKyId: logId,
      nhaCungCap: provider,
      boLoc: filters,
      boLocDaHieu: filterLabels(filters),
      ...result,
      // M28-13d: có ảnh nhật ký khớp nghĩa thì không báo "không tìm thấy".
      // GY-0020: có biên bản ở mục Nghiệm thu khớp cũng vậy.
      thongBao: result.tong === 0 && !result.anhNhatKy?.length && !result.bienBanNghiemThu?.tong ? NOT_FOUND_MESSAGE : null,
    };
  }

  /** Tìm thường: ô tìm nhanh, từ khóa + bộ lọc chọn tay (docs/61 mục 4.8). */
  @Get('kho-ho-so/tim')
  async search(@CurrentUser() me: UserContext, @Query() query: unknown) {
    this.assertCanSearch(me);
    const input = parseInput(PlainQuery, query);
    const catalog = await buildCatalog(this.prisma, me);
    // Từ khóa tìm thường: từng từ (cùng có mặt, không cần liền nhau); từ viết tắt trong từ điển đổi ra cụm đầy đủ.
    // Từ viết tắt ngắn (tối đa 2 chữ) phải gõ đúng dấu ("HĐ", không phải "hd") để không lẫn với từ thường.
    const aliases = new Map(catalog.tuDien.map((entry) => [foldText(entry.vietTat), entry]));
    const words = input.q.split(/\s+/).filter(Boolean).map((word) => {
      const entry = aliases.get(foldText(word));
      if (!entry) return word;
      return foldText(word).length > 2 || word.normalize('NFC').toLowerCase() === entry.vietTat.normalize('NFC').toLowerCase() ? entry.dayDu : word;
    });
    const filters = this.fromManual(input, catalog, words);
    if (!input.q && filterLabels(filters).length === 0) throw new BadRequestException('Nhập từ khóa hoặc chọn ít nhất một bộ lọc.');
    const result = await searchDocuments(this.prisma, me, filters, input.trang, input.soDong);
    const logId = await this.log(me, input.q, filters, null, null, result);
    return this.respond(logId, filters, null, result);
  }

  /** Tìm bằng lời: câu hỏi → bộ lọc (MAU_CAU, trong máy chủ) → tìm đã lọc quyền → danh sách tệp, trang (docs/61 mục 4.8). */
  @Post('kho-ho-so/tim-bang-loi')
  async ask(@CurrentUser() me: UserContext, @Body() body: unknown) {
    this.assertCanSearch(me);
    const input = parseInput(AskBody, body);
    const catalog = await buildCatalog(this.prisma, me);
    let filters: ParsedFilters;
    let provider: string;
    if (input.boLoc) {
      filters = this.fromManual(input.boLoc, catalog, input.boLoc.tuKhoa ?? []);
      provider = 'NGUOI_TIM_SUA';
    } else {
      // Bộ phân tích chỉ nhận câu hỏi và danh mục tên trong phạm vi người hỏi; không nhận mã người dùng, không đọc được tài liệu.
      filters = await activeParser.parse({ cauHoi: input.cauHoi, danhMuc: catalog, now: new Date() });
      provider = activeParser.code;
      // Phòng bộ phân tích cắm sau này trả dự án ngoài danh mục: bỏ (việc lọc quyền vẫn ở câu truy vấn).
      if (filters.duAn && !catalog.duAn.some((item) => item.id === filters.duAn!.id)) filters = { ...filters, duAn: null };
    }
    const result = await searchDocuments(this.prisma, me, filters, input.trang, input.soDong);
    const logId = await this.log(me, input.cauHoi, filters, provider, input.boLoc ? null : catalog, result);
    return this.respond(logId, filters, provider, result);
  }

  /** Người tìm đánh dấu kết quả đúng / không đúng (chỉ nhật ký của chính mình). */
  @Post('kho-ho-so/tim/:nhatKyId/danh-gia')
  async feedback(@CurrentUser() me: UserContext, @Param('nhatKyId') logId: string, @Body() body: unknown) {
    this.assertCanSearch(me);
    const input = parseInput(FeedbackBody, body);
    if (!zUuid.safeParse(logId).success) throw new NotFoundException('Không tìm thấy lượt tìm.');
    const row = await this.prisma.documentSearchLog.findUnique({ where: { id: logId } });
    if (!row || row.userId !== me.userId) throw new NotFoundException('Không tìm thấy lượt tìm.');
    const updated = await this.prisma.documentSearchLog.update({ where: { id: logId }, data: { feedback: input.dung, feedbackAt: new Date() } });
    return { nhatKyId: updated.id, dung: updated.feedback };
  }
}
