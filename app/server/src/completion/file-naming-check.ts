// VC-2: đọc cấu hình rồi so tên tệp. Trả null khi quy ước tắt hoặc tên đã khớp, để chỗ tải lên trả nguyên thân phản hồi cũ.
import { PrismaService } from '../prisma/prisma.service.js';
import { checkFileName, FILE_NAME_SETTING_KEY, fileNameConventionFrom, namingToken, type FileNameCheck, type FileNameValues } from './file-naming.js';

const DISCIPLINE_RE = /^[A-Za-z0-9+]{1,24}$/;

export async function namingWarning(
  prisma: PrismaService,
  fileName: string,
  hint?: { projectId?: string | null; drawingRevisionId?: string | null; values?: FileNameValues },
): Promise<FileNameCheck | null> {
  const row = await prisma.appSetting.findUnique({ where: { key: FILE_NAME_SETTING_KEY } });
  const convention = fileNameConventionFrom(row?.value);
  if (!convention.thuTu.length) return null;
  const values: FileNameValues = { ...(hint?.values ?? {}) };
  if (hint?.projectId && values.duAn == null) {
    const project = await prisma.project.findUnique({ where: { id: hint.projectId }, select: { code: true } });
    if (project?.code) values.duAn = project.code;
  }
  if (hint?.drawingRevisionId && values.boMon == null) {
    const revision = await prisma.drawingRevision.findUnique({
      where: { id: hint.drawingRevisionId },
      select: { drawing: { select: { discipline: true } } },
    });
    const discipline = revision?.drawing.discipline ?? '';
    if (DISCIPLINE_RE.test(discipline) && namingToken('BO_MON', discipline, convention)) values.boMon = discipline;
  }
  const check = checkFileName(convention, fileName, values);
  if (!check.bat || check.khop) return null;
  return check;
}
