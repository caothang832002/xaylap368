// M8-3 (docs/46 mục M8; PL-17 — CHUA-DOI-CHIEU: yêu cầu mới ở mức GPT-DE-XUAT trong docs/10, chưa đối chiếu văn bản gốc).
// BẢNG KÊ DỮ LIỆU CÁ NHÂN hệ thống đang giữ và CÁCH XỬ LÝ khi chủ thể yêu cầu xóa. Đây là cấu hình tập trung một chỗ:
// - Thêm bảng, cột có dữ liệu cá nhân thì thêm vào PERSONAL_DATA_INVENTORY.
// - Thêm cột trỏ tới người dùng (userId, authorId, ...ById) thì thêm vào USER_DOCUMENT_REFERENCES (giữ) hoặc
//   USER_REFERENCES_DELETED (xóa), hoặc NOT_USER_REFERENCES (không phải mã người dùng). Bài kiểm thử
//   tests/server/personal-data.test.ts đọc schema.prisma và báo hỏng nếu có cột chưa phân loại.
// Thời hạn lưu: phần mềm KHÔNG tự đặt con số theo trí nhớ — để "chưa xác định" cho đến khi pháp chế 368 chốt theo văn bản gốc.

export const PERSONAL_DATA_LEGAL_STATUS = 'CHUA-DOI-CHIEU';
export const RETENTION_UNDETERMINED = 'Chưa xác định — chờ pháp chế 368 chốt theo văn bản gốc (CHUA-DOI-CHIEU)';

export type SubjectKind = 'NGUOI_DUNG' | 'NHAN_SU_CHU_CHOT' | 'NHAN_VIEN' | 'NGUOI_KHAC';
/** XOA: xóa hoặc ẩn danh khi có yêu cầu. GIU_VA_DANH_DAU: giữ nguyên, ghi rõ lý do trong kết quả xử lý. THU_CONG: không tra tự động theo chủ thể được. */
export type ErasureHandling = 'XOA' | 'XOA_NEU_KHONG_GAN_CHUNG_TU' | 'GIU_VA_DANH_DAU' | 'THU_CONG';

export interface PersonalDataEntry {
  ma: string;
  chuThe: SubjectKind;
  ten: string;
  /** Bảng và cột trong cơ sở dữ liệu ("Bảng.cột"). */
  truong: readonly string[];
  mucDich: string;
  thoiHanLuu: string;
  khiXoa: ErasureHandling;
  ghiChu: string;
}

export const SUBJECT_KIND_LABELS: Record<SubjectKind, string> = {
  NGUOI_DUNG: 'Người dùng phần mềm (kể cả tài khoản ngoài)',
  NHAN_SU_CHU_CHOT: 'Nhân sự chủ chốt của dự án',
  NHAN_VIEN: 'Nhân viên của 368 (hồ sơ nhân sự M19)',
  NGUOI_KHAC: 'Người khác được ghi tên trong chứng từ',
};

export const ERASURE_HANDLING_LABELS: Record<ErasureHandling, string> = {
  XOA: 'Xóa khi có yêu cầu',
  XOA_NEU_KHONG_GAN_CHUNG_TU: 'Ẩn danh khi có yêu cầu, trừ khi người này đã lập, duyệt, ký chứng từ đang được giữ',
  GIU_VA_DANH_DAU: 'Giữ lại và đánh dấu (chứng từ, vết kiểm soát)',
  THU_CONG: 'Không tra tự động theo chủ thể được — xử lý thủ công từng trường hợp',
};

const KEEP_DOCUMENT = 'Là một phần của chứng từ, hồ sơ công trình hoặc vết kiểm soát mà 368 phải lưu; không xóa, chỉ đánh dấu. Căn cứ pháp lý cụ thể chờ pháp chế 368 xác nhận.';

export const PERSONAL_DATA_INVENTORY: readonly PersonalDataEntry[] = [
  {
    ma: 'TAI_KHOAN', chuThe: 'NGUOI_DUNG', ten: 'Tài khoản đăng nhập', truong: ['User.username', 'User.fullName', 'User.passwordHash'],
    mucDich: 'Đăng nhập; ghi nhận ai lập, duyệt, ký từng chứng từ.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA_NEU_KHONG_GAN_CHUNG_TU',
    ghiChu: 'Mật khẩu chỉ lưu dạng băm và luôn bị hủy khi xóa. Họ tên, tên đăng nhập được ẩn danh nếu người này chưa lập, duyệt, ký chứng từ nào; nếu đã có thì giữ để chứng từ còn truy được người thực hiện. M8-10 (docs/58 mục G.2): gồm cả họ tên người của nhà cung cấp có tài khoản trên cổng nhà cung cấp; phần mềm không lưu điện thoại, số căn cước của họ.',
  },
  {
    ma: 'PHAN_QUYEN', chuThe: 'NGUOI_DUNG', ten: 'Vai trò, quyền được cấp, thông báo nhắc hạn, người theo dõi dự án', truong: ['RoleAssignment.userId', 'PermissionGrant.userId', 'ReminderNotification.userId', 'UserTablePreference.userId', 'ProjectFollower.userId', 'DrawingWatcher.userId'],
    mucDich: 'Phân quyền theo dự án; gửi nhắc hạn trong ứng dụng; lưu trang đầu và dự án gần đây của từng người; ghi người nhận nhắc tóm tắt dự án (không phải quyền xem).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA', ghiChu: 'Xóa hẳn khi xử lý yêu cầu xóa; việc gỡ quyền vẫn có dòng trong nhật ký truy cập.',
  },
  {
    ma: 'NHAT_KY_TRUY_CAP', chuThe: 'NGUOI_DUNG', ten: 'Nhật ký truy cập', truong: ['AccessLog.userId', 'AccessLog.username'],
    mucDich: 'Kiểm soát truy cập: đăng nhập, xem và xuất dữ liệu nhạy cảm, thay đổi quyền.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU', ghiChu: 'Bảng chỉ thêm, cơ sở dữ liệu chặn sửa xóa. ' + KEEP_DOCUMENT,
  },
  {
    ma: 'VET_VA_CHUNG_TU', chuThe: 'NGUOI_DUNG', ten: 'Người lập, duyệt, ký trên chứng từ và vết thao tác', truong: ['AuditLog.userId', 'SiteDiary.authorId', 'SiteDiaryConfirmation.userId', 'AcceptanceRecord.authorId', 'AcceptanceSignature.userId', 'AcceptanceSignature.signerName', 'ProjectSetupWaiver.userId', 'ProjectTemplate.createdById', 'ProjectFolder.createdById', 'ProjectDocument.createdById', 'ProjectDocument.cancelledById', 'ProjectDocumentVersion.uploadedById'],
    mucDich: 'Truy được ai lập, duyệt, ký hợp đồng, nhật ký, biên bản nghiệm thu, kỳ thanh toán, phiếu kho… (danh sách đầy đủ các cột: USER_DOCUMENT_REFERENCES).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU', ghiChu: KEEP_DOCUMENT,
  },
  {
    ma: 'NHAN_SU_HO_SO', chuThe: 'NHAN_SU_CHU_CHOT', ten: 'Hồ sơ nhân sự chủ chốt gắn với dự án', truong: ['KeyPersonnel.personName', 'KeyPersonnel.bidPersonName', 'KeyPersonnel.assignmentDecision', 'KeyPersonnel.certField', 'KeyPersonnel.certNumber', 'KeyPersonnel.certExpiry', 'KeyPersonnel.evidence'],
    mucDich: 'Chứng minh năng lực nhân sự chủ chốt của dự án theo hợp đồng, hồ sơ dự thầu (PL-09, PL-43).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU', ghiChu: 'Tệp đính kèm (chứng chỉ, quyết định) cũng được giữ. ' + KEEP_DOCUMENT,
  },
  {
    ma: 'NHAN_SU_LY_LICH', chuThe: 'NHAN_SU_CHU_CHOT', ten: 'Lý lịch nghề nghiệp của nhân sự chủ chốt', truong: ['KeyPersonnel.education', 'KeyPersonnel.major', 'KeyPersonnel.experienceMonths', 'KeyPersonnel.pastProjects'],
    mucDich: 'Đánh giá năng lực trước khi giao vị trí.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA', ghiChu: 'Mặc định do phiên tự động đặt: coi là phần không buộc lưu sau khi đã có kết luận đánh giá. Cần pháp chế 368 chốt.',
  },
  {
    // M31-11 (docs/64 mục 4.8, mục 10 — M8-3; PL-17): người nhận, giữ công cụ, ảnh chữ ký nhận và người nêu trong biên bản hỏng – mất.
    ma: 'CONG_CU_NGUOI_GIU', chuThe: 'NGUOI_KHAC', ten: 'Người nhận, người giữ công cụ dụng cụ, ảnh chữ ký nhận, biên bản hỏng – mất',
    truong: ['ToolIssueSlip.recipientUserId', 'ToolIssueSlip.recipientWorkerId', 'ToolIssueSlip.signatureStorageKey', 'ToolItem.holderUserId', 'ToolItem.holderWorkerId', 'ToolIncidentReport.holderUserId', 'ToolIncidentReport.holderWorkerId', 'ToolIncidentReport.description', 'ToolIncidentReport.cause'],
    mucDich: 'Bàn giao, thu hồi tài sản công cụ cho người lao động; ghi biên bản hỏng – mất (đề nghị bồi thường chỉ ghi nhận, phần mềm không trừ lương — PL-79).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Người giữ có thể là nhân viên có tài khoản hoặc công nhân không có tài khoản. Không gửi các trường này vào dịch vụ AI ngoài. ' + KEEP_DOCUMENT,
  },
  {
    ma: 'TEN_TRONG_CHUNG_TU', chuThe: 'NGUOI_KHAC', ten: 'Tên người ghi tự do trong chứng từ',
    truong: ['SiteDiaryIncident.peopleInvolved', 'SubmittalRound.responderName', 'Submittal.recipientName', 'Rfi.assigneeName', 'RfiEntry.authorName', 'SiteIssue.responsibleName', 'DrawingRevision.approverName', 'EquipmentInspection.inspectorName', 'PartyStatus.recordedName', 'ReceiptInspection.supplierRepName', 'ReceiptInspection.supervisorName', 'JhaStep.responsible', 'QualityHoldRelease.approverName'],
    mucDich: 'Ghi người liên quan sự việc, người trả lời, người duyệt của bên ngoài theo văn bản.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG', ghiChu: KEEP_DOCUMENT,
  },
  {
    ma: 'CONG_NHAN', chuThe: 'NGUOI_KHAC', ten: 'Danh sách công nhân để chấm công (M13)', truong: ['Worker.fullName', 'EmployeeCertificate.workerId' /* M23-6b: chứng chỉ vận hành máy của công nhân */, 'Worker.startDate', 'Worker.endDate', 'TimesheetWorker.attendance', 'TimesheetWorker.timeIn', 'TimesheetWorker.timeOut', 'Timesheet.latitude', 'Timesheet.longitude', 'WorkPermit.workerIds' /* M23-3b: người làm theo giấy phép */],
    mucDich: 'Chấm công theo tổ (có mặt, giờ vào ra; tọa độ lúc lập thẻ chỉ khi người lập cho phép), tính chi phí nhân công nội bộ, kiểm chứng chỉ vận hành máy (PL-54). Chỉ dữ liệu tối thiểu: không có số căn cước, số tài khoản, số điện thoại.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG', ghiChu: 'Công nhân không có tài khoản nên không tra tự động theo chủ thể được. Nội dung thông báo cho người lao động về việc xử lý dữ liệu: CHUA-DOI-CHIEU, chờ pháp chế 368. ' + KEEP_DOCUMENT,
  },
  {
    // M23-2 (docs/56 mục 3.2, 4.9 PL-17): người dự họp an toàn đầu ca. Khách chỉ họ tên và đơn vị — KHÔNG lưu số giấy tờ.
    ma: 'HOP_AN_TOAN_NGUOI_DU', chuThe: 'NGUOI_KHAC', ten: 'Người dự họp an toàn đầu ca (công nhân, nhân viên, khách) và ảnh chữ ký',
    truong: ['SafetyBriefingAttendee.workerId', 'SafetyBriefingAttendee.employeeId', 'SafetyBriefingAttendee.guestName', 'SafetyBriefingAttendee.guestOrg', 'SafetyBriefingAttendee.confirmMethod', 'SafetyBriefingAttendee.signatureAttachmentId', 'SafetyBriefingAttendee.leftEarly'],
    mucDich: 'Chứng minh người lao động, khách vào công trường đã được nhắc an toàn trước ca, đã phổ biến nội quy. Ảnh chữ ký chỉ dùng cho buổi họp.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Công nhân, khách không có tài khoản nên không tra tự động theo chủ thể được. Nội dung thông báo cho người lao động về việc xử lý dữ liệu (ký trên máy, ảnh): CHUA-DOI-CHIEU, chờ pháp chế 368. ' + KEEP_DOCUMENT,
  },
  {
    // M23-5 (docs/56 mục 3.5, 4.8, 4.9 PL-17): người liên quan sự cố (công nhân, nhân viên, người ngoài — không số giấy tờ), lời khai, chi tiết
    // thương tích tách bảng riêng (chỉ SU_CO_NHAY_CAM_XEM đọc, có nhật ký truy cập, không gửi vào AI), tọa độ nơi xảy ra.
    ma: 'SU_CO_NGUOI_LIEN_QUAN', chuThe: 'NGUOI_KHAC', ten: 'Người liên quan sự cố, tai nạn an toàn và chi tiết thương tích',
    truong: ['SafetyEventPerson.workerId', 'SafetyEventPerson.employeeId', 'SafetyEventPerson.outsiderName', 'SafetyEventPerson.outsiderOrg', 'SafetyEventPerson.statement', 'SafetyEventSensitive.injury', 'SafetyEventSensitive.treatmentPlace', 'SafetyEventSensitive.daysOff', 'SafetyEventSensitive.note', 'SafetyEvent.latitude', 'SafetyEvent.longitude'],
    mucDich: 'Ghi nhận, điều tra sự cố và tai nạn lao động, giao khắc phục, tính chỉ số an toàn nội bộ (chỉ số chỉ dùng số đếm, không lộ từng người).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Chi tiết thương tích là dữ liệu nhạy cảm: bảng riêng, chỉ người có quyền đọc, mỗi lần đọc ghi nhật ký truy cập, không bao giờ gửi vào lớp AI hay trợ lý. Nội dung thông báo cho người lao động: CHUA-DOI-CHIEU, chờ pháp chế 368. ' + KEEP_DOCUMENT,
  },
  {
    // M23-6 (docs/56 mục 3.6, 4.9 PL-17): hồ sơ an toàn người lao động (nhóm đối tượng huấn luyện — KHÔNG có trường sức khỏe), thẻ, chứng
    // chỉ an toàn của công nhân (kể cả công nhân thầu phụ) và mã QR ngẫu nhiên của thẻ (không chứa họ tên, số giấy tờ).
    ma: 'AN_TOAN_HUAN_LUYEN_THE', chuThe: 'NGUOI_KHAC', ten: 'Hồ sơ huấn luyện an toàn, thẻ an toàn và mã QR của công nhân',
    truong: ['WorkerSafetyProfile.workerId', 'WorkerSafetyProfile.employeeId', 'WorkerSafetyProfile.groupId', 'WorkerSafetyProfile.note', 'EmployeeCertificate.workerId', 'EmployeeCertificate.qrToken'],
    mucDich: 'Biết người lao động đã được huấn luyện, còn thẻ an toàn hay chưa để cảnh báo khi cấp giấy phép làm việc và kiểm nhanh ở công trường.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Quét QR cần đăng nhập và chỉ hiện với người xem được dự án nơi người lao động đang được điều động. Thu hồi thẻ = đổi mã. Nội dung thông báo cho người lao động: CHUA-DOI-CHIEU, chờ pháp chế 368. ' + KEEP_DOCUMENT,
  },
  {
    ma: 'ANH_HIEN_TRUONG', chuThe: 'NGUOI_KHAC', ten: 'Ảnh, tệp hiện trường kèm thời điểm và tọa độ chụp', truong: ['Attachment.uploadedById', 'Attachment.capturedAt', 'Attachment.latitude', 'Attachment.longitude', 'Attachment.locationAccuracyM', 'Attachment.capturedById', 'Attachment.deviceId', 'Attachment.stampText'],
    mucDich: 'Chứng minh ảnh chụp tại công trường, đúng thời điểm.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG', ghiChu: 'Ảnh có thể có hình người. ' + KEEP_DOCUMENT,
  },
  // M24-5 (docs/57 mục 4.7, 4.9; PL-17, PL-44 — CHUA-DOI-CHIEU): ảnh camera. Không nhận diện khuôn mặt, không gắn người với danh tính
  // (lược đồ sự kiện không có trường danh tính) nên không tra được theo chủ thể: xử lý thủ công.
  {
    ma: 'ANH_CAMERA', chuThe: 'NGUOI_KHAC', ten: 'Ảnh camera công trường (ảnh minh chứng cảnh báo an toàn, ảnh có người) và số đếm người',
    truong: ['Attachment.captureSource', 'CameraEvent.data', 'CameraEvent.photosExpired', 'SafetyObservation.photoAttachmentId'],
    mucDich: 'Cảnh báo an toàn (thiếu mũ, áo phản quang, vào vùng cấm, người ngoài giờ) chờ người phụ trách xác nhận; đếm người đối chiếu chấm công; ảnh tiến độ toàn cảnh.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Thời hạn xóa tự động theo cấu hình `camera.thoiHanLuu` (mặc định chờ 368 xác nhận ở docs/57 mục 10): ảnh cảnh báo chưa xác nhận hoặc báo sai, ảnh tiến độ, sự kiện thô; ảnh đã khóa chứng cứ hoặc của cảnh báo đã xác nhận giữ theo bản ghi được tạo. Chỉ người có CAMERA_ANH_XEM mở ảnh minh chứng, mỗi lần mở ghi nhật ký truy cập nhóm ANH_CAMERA; không gửi vào lớp AI hay trợ lý. Hồ sơ đánh giá tác động (PL-44) và thông báo người lao động (PL-70) ghi theo dự án.',
  },
  // M19-1 (docs/52 mục 4.11; PL-17): hồ sơ nhân viên. Thời hạn lưu chờ pháp chế. Xuất, xóa theo chủ thể "nhân viên" chưa có ở
  // chức năng chung M8-3 (chỉ người dùng, nhân sự chủ chốt) nên xử lý thủ công; dữ liệu không gửi ra AI ngoài (src/personnel/hr-ai-guard.ts).
  {
    ma: 'NHAN_VIEN_HO_SO', chuThe: 'NHAN_VIEN', ten: 'Hồ sơ nhân viên (không riêng tư)',
    truong: ['Employee.code', 'Employee.fullName', 'Employee.gender', 'Employee.birthDate', 'Employee.orgUnitId', 'Employee.jobTitleId', 'Employee.managerId', 'Employee.kind', 'Employee.education', 'Employee.major', 'Employee.priorExperienceMonths', 'Employee.joinDate', 'Employee.leaveDate', 'Employee.leaveReason', 'Employee.status', 'Employee.note', 'Employee.userId', 'EmployeeFile.fileName', 'EmployeeFile.fileGroup', 'Worker.employeeId', 'EmployeeStatusHistory.status', 'EmployeeStatusHistory.effectiveDate'],
    mucDich: 'Quản lý lao động: đơn vị, chức danh, quản lý trực tiếp, quá trình làm việc; giao việc (M20), nhân sự chủ chốt và hồ sơ năng lực (M1, M17).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Người có NHAN_SU_HO_SO_XEM (toàn công ty) và chính nhân viên xem được. Tệp hồ sơ có thể có dữ liệu sức khỏe (giấy khám sức khỏe): mỗi lần tải ghi nhật ký truy cập. Nội dung thông báo xử lý dữ liệu cho người lao động: CHUA-DOI-CHIEU, 368 cung cấp.',
  },
  {
    ma: 'NHAN_VIEN_RIENG_TU', chuThe: 'NHAN_VIEN', ten: 'Dữ liệu riêng tư của nhân viên',
    truong: ['EmployeePrivate.idNumber', 'EmployeePrivate.idIssueDate', 'EmployeePrivate.idIssuePlace', 'EmployeePrivate.taxCode', 'EmployeePrivate.socialInsuranceNo', 'EmployeePrivate.bankName', 'EmployeePrivate.bankAccountNo', 'EmployeePrivate.phone', 'EmployeePrivate.personalEmail', 'EmployeePrivate.permanentAddress', 'EmployeePrivate.currentAddress', 'EmployeePrivate.emergencyName', 'EmployeePrivate.emergencyRelation', 'EmployeePrivate.emergencyPhone', 'EmployeePrivate.dependentsCount', 'EmployeePrivate.dependentsFrom'],
    mucDich: 'Ký hợp đồng lao động, đóng bảo hiểm, khấu trừ thuế, chuyển lương, liên hệ khẩn cấp.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Bảng riêng. Chỉ người có NHAN_SU_RIENG_TU_XEM (toàn công ty) và chính nhân viên xem đủ; người có LUONG_LAP thấy 4 số cuối số tài khoản, số định danh; mọi lần xem, sửa ghi nhật ký truy cập nhóm HO_SO_NHAN_SU; vết sửa chỉ ghi tên trường. Phần bắt buộc lưu theo luật kế toán (bảng lương đã chốt) không xóa mà ẩn danh hóa phần không bắt buộc — CHUA-DOI-CHIEU.',
  },
  // M19-2 (docs/52 mục 4.11; PL-17): hợp đồng lao động và phụ lục. Thời hạn lưu chờ pháp chế.
  {
    ma: 'NHAN_VIEN_HOP_DONG_LD', chuThe: 'NHAN_VIEN', ten: 'Hợp đồng lao động và phụ lục',
    truong: ['LaborContract.employeeId', 'LaborContract.number', 'LaborContract.contractType', 'LaborContract.signDate', 'LaborContract.effectiveFrom', 'LaborContract.effectiveTo', 'LaborContract.probation', 'LaborContract.probationFrom', 'LaborContract.probationTo', 'LaborContract.jobTitleId', 'LaborContract.orgUnitId', 'LaborContract.workplaceText', 'LaborContract.workplaceProjectId', 'LaborContract.salaryAmount', 'LaborContract.salaryUnit', 'LaborContract.allowances', 'LaborContract.insuranceSalary', 'LaborContract.status', 'LaborContract.terminatedOn', 'LaborContract.terminationReason', 'LaborContract.note', 'LaborContractAmendment.changes', 'LaborContractAmendment.note', 'EmployeeFile.laborContractId', 'EmployeeFile.laborAmendmentId'],
    mucDich: 'Quản lý quan hệ lao động: loại, thời hạn, thử việc, chức danh, nơi làm việc, lương theo hợp đồng (căn cứ tính lương M19-5).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Người có NHAN_SU_HO_SO_XEM, HOP_DONG_LD_SUA (toàn công ty) và chính nhân viên xem được; lương, phụ cấp chỉ người có LUONG_XEM và chính nhân viên; xem chi tiết, bản in ghi nhật ký truy cập nhóm HO_SO_NHAN_SU; vết sửa chỉ ghi tên trường. Bản ký lưu ở tệp hồ sơ nhóm HOP_DONG_LD.',
  },
  // M19-4 (docs/52 mục 3.4, 4.11; PL-17): chấm công văn phòng, đơn nghỉ, phép năm, bảng công tháng. Thời hạn lưu chờ pháp chế.
  {
    ma: 'NHAN_VIEN_CHAM_CONG', chuThe: 'NHAN_VIEN', ten: 'Chấm công văn phòng, đơn nghỉ, phép năm, bảng công tháng',
    truong: ['AttendanceEntry.employeeId', 'AttendanceEntry.date', 'AttendanceEntry.symbol', 'AttendanceEntry.overtimeMinutes', 'AttendanceEntry.note', 'LeaveRequest.employeeId', 'LeaveRequest.symbol', 'LeaveRequest.fromDate', 'LeaveRequest.toDate', 'LeaveRequest.reason', 'LeaveRequest.employeeFileId', 'LeaveRequest.decisionNote', 'LeaveBalance.employeeId', 'LeaveBalance.entitledBp', 'LeaveBalance.basis', 'AttendanceSummary.employeeId', 'AttendanceSummary.days'],
    mucDich: 'Ghi công, nghỉ phép có duyệt, chốt bảng công tháng làm căn cứ tính lương (M19-5).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Phòng nhân sự (CHAM_CONG_VP_*, NHAN_SU_HO_SO_XEM toàn công ty), chỉ huy trưởng với dòng của dự án mình, quản lý trực tiếp với đơn nghỉ của người mình quản lý, và chính nhân viên xem được. Lý do nghỉ, giấy ốm có thể chứa thông tin sức khỏe — chỉ lưu khi nhân viên tự gửi. Bảng công đã chốt là căn cứ lương, không xóa — CHUA-DOI-CHIEU.',
  },
  // M19-5 (docs/52 mục 3.5, 4.11; PL-17, PL-16): bảng lương và tạm ứng lương. Thời hạn lưu chờ pháp chế.
  {
    ma: 'NHAN_VIEN_BANG_LUONG', chuThe: 'NHAN_VIEN', ten: 'Dòng lương, giá trị thành phần lương, tạm ứng lương',
    truong: ['PayrollLine.employeeId', 'PayrollLine.contracts', 'PayrollLine.work', 'PayrollLine.payBp', 'PayrollLine.grossIncome', 'PayrollLine.totalDeduction', 'PayrollLine.advanceDeduction', 'PayrollLine.netPay', 'PayrollLine.employerContribution', 'PayrollLineItem.amount', 'PayrollLineItem.suggestedAmount', 'PayrollLineItem.editReason', 'SalaryAdvance.employeeId', 'SalaryAdvance.date', 'SalaryAdvance.amount', 'SalaryAdvance.reason', 'SalaryAdvance.decisionNote', 'PayrollCostSplit.employeeId', 'PayrollCostSplit.amount'],
    mucDich: 'Tính lương theo công và hợp đồng, khấu trừ, tạm ứng lương; căn cứ chứng từ kế toán chi lương.', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Chỉ người có LUONG_XEM (toàn công ty) và chính nhân viên thấy số tiền; xem kỳ lương ghi nhật ký truy cập nhóm HO_SO_NHAN_SU. Bảng lương đã chốt là chứng từ kế toán (PL-16): không xóa trong thời hạn lưu, ẩn danh hóa phần không bắt buộc — CHUA-DOI-CHIEU.',
  },
  // M19-7 (docs/52 mục 3.6, 4.11; PL-17): chứng chỉ và đánh giá năng lực của nhân viên. Thời hạn lưu chờ pháp chế.
  {
    ma: 'NHAN_VIEN_NANG_LUC', chuThe: 'NHAN_VIEN', ten: 'Chứng chỉ, đánh giá năng lực, thực chứng và kết quả đào tạo của nhân viên',
    truong: ['EmployeeCertificate.employeeId', 'EmployeeCertificate.certType', 'EmployeeCertificate.field', 'EmployeeCertificate.grade', 'EmployeeCertificate.machineType', 'EmployeeCertificate.number', 'EmployeeCertificate.issuer', 'EmployeeCertificate.issueDate', 'EmployeeCertificate.expiryDate', 'EmployeeCertificate.fileId', 'EmployeeCertificate.note', 'CompetencyAssessment.employeeId', 'CompetencyAssessment.level', 'CompetencyAssessment.assessedOn', 'CompetencyAssessment.assessorId', 'CompetencyAssessment.note', 'CompetencyEvidence.note', 'TrainingAttendance.employeeId', 'TrainingAttendance.result', 'TrainingAttendance.score'],
    mucDich: 'Quản lý năng lực theo chức danh, nhắc hạn chứng chỉ, lập kế hoạch đào tạo; hồ sơ năng lực dự thầu (M17-1, chỉ chứng chỉ còn hạn).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Người có NHAN_SU_HO_SO_XEM, NANG_LUC_DANH_GIA (toàn công ty), quản lý trực tiếp và chính nhân viên xem được. Không gửi ra AI ngoài (src/personnel/hr-ai-guard.ts).',
  },
  {
    ma: 'VAN_BAN_GUI_AI', chuThe: 'NGUOI_KHAC', ten: 'Lời nói, ghi chú đưa cho AI tách và bản AI đề xuất', truong: ['AiProposal.inputText', 'AiProposal.requestedById', 'AiProposal.reviewedById'],
    mucDich: 'Lưu vết mỗi lần AI đề xuất và người duyệt (PL-18).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG', ghiChu: 'Văn bản tự do có thể chứa tên người. Chỉ gửi ra dịch vụ ngoài khi dự án bật cho phép (mặc định tắt).',
  },
  // M22-4 (docs/55 mục 4.10; PL-17, PL-45): câu hỏi của người dùng cho trợ lý là dữ liệu cá nhân. Thời hạn lưu chờ pháp chế.
  {
    ma: 'TRO_LY_HOI_DAP', chuThe: 'NGUOI_DUNG', ten: 'Câu hỏi cho trợ lý hỏi đáp, đánh giá đúng/sai và ghi chú', truong: ['AssistantConversation.userId', 'AssistantTurn.question', 'AssistantTurn.ratingNote'],
    mucDich: 'Trả lời câu hỏi bằng số liệu trong phần mềm, lưu vết AI (PL-18), sửa câu hỏi mẫu từ câu bị đánh dấu sai (M22-4).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Xóa hết phiên hỏi đáp của người đó khi có yêu cầu. Câu hỏi chỉ gửi ra nhà cung cấp ngoài khi cấu hình công ty và mọi dự án liên quan đều cho phép (mặc định tắt), sau khi lọc số điện thoại, số căn cước, thư điện tử.',
  },
  // M22-7 (docs/55 mục 4.6, 4.10; PL-17): chữ đọc từ phiếu giao hàng, phiếu cân có thể có tên người giao, biển số xe. Thời hạn lưu chờ pháp chế.
  {
    ma: 'PHIEU_GIAO_HANG_DOC_AI', chuThe: 'NGUOI_KHAC', ten: 'Chữ đọc từ ảnh phiếu giao hàng, phiếu cân, hóa đơn (tên người giao, biển số xe)', truong: ['DocumentExtraction.rawText', 'DocumentExtraction.fields', 'DocumentExtraction.blocks', 'DocumentExtraction.createdById'],
    mucDich: 'Đọc phiếu bằng ảnh để điền sẵn phiếu nhập kho, hóa đơn nhà cung cấp; người kiểm rồi mới tạo nháp (M22-7).', thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG', ghiChu: 'Dịch vụ đọc chữ chạy trong mạng nội bộ; dịch vụ ngoài chỉ khi dự án bật cho phép (mặc định tắt). Ảnh gốc là tệp đính kèm có mã băm.',
  },
  // M20-4 (docs/53 mục 4.9; PL-17): báo cáo định kỳ cá nhân là dữ liệu về người lao động. Thời hạn lưu chờ pháp chế.
  {
    ma: 'BAO_CAO_DINH_KY_CA_NHAN', chuThe: 'NGUOI_DUNG', ten: 'Báo cáo định kỳ cá nhân và nhận xét',
    truong: ['PeriodicReport.authorId', 'PeriodicReport.manualContent', 'PeriodicReport.nextPlanItems', 'PeriodicReport.returnReason', 'PeriodicReportComment.content'],
    mucDich: 'Theo dõi kết quả công việc định kỳ của cá nhân, vướng mắc, kế hoạch kỳ sau và nhận xét của người nhận (M20).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Không gửi nội dung báo cáo ra AI ngoài ở bản này. ' + KEEP_DOCUMENT,
  },
  // M30-3 (docs/63 mục 4.10; PL-17): người báo và người chấm tiến độ việc. Thời hạn lưu chờ pháp chế.
  {
    ma: 'TIEN_DO_VIEC', chuThe: 'NGUOI_DUNG', ten: 'Báo cáo tiến độ và lần chấm tiến độ việc',
    truong: ['WorkTaskProgressReport.reportedById', 'WorkTaskProgressAssessment.assessedById'],
    mucDich: 'Ghi ai báo tiến độ việc và ai chấm lại phần trăm, ngày dự kiến xong (M30).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Bảng chỉ thêm, không sửa, không xóa. ' + KEEP_DOCUMENT,
  },
  // M30-6 (docs/63 mục 4.10; PL-17): lô chuyển giao việc — ai có việc bị chuyển, ai làm lô, ai nhận. Thời hạn lưu chờ pháp chế.
  {
    ma: 'CHUYEN_GIAO_VIEC', chuThe: 'NGUOI_DUNG', ten: 'Lô chuyển giao việc hàng loạt',
    truong: ['WorkTaskTransferBatch.sourceUserId', 'WorkTaskTransferBatch.actorId', 'WorkTaskTransferBatch.reason', 'WorkTaskTransferBatch.note', 'WorkTaskTransferBatch.leaveRequestId', 'WorkTaskTransferBatch.employeeId', 'WorkTaskTransferLine.fromUserId', 'WorkTaskTransferLine.toUserId'],
    mucDich: 'Ghi việc của một người được chuyển cho ai, vì sao (nghỉ phép, nghỉ việc, điều động), ai làm lô (M30).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Lô chỉ thêm, không sửa, không xóa. Lý do "nghỉ phép" không ghi loại nghỉ. ' + KEEP_DOCUMENT,
  },
  // M30-13 (docs/63 mục 4.9, 4.10; PL-17): câu nói giao việc (đã thành chữ) và bản nháp AI. Thời hạn lưu chờ pháp chế (M8-3).
  {
    ma: 'GIAO_VIEC_GIONG_NOI', chuThe: 'NGUOI_DUNG', ten: 'Câu nói giao việc và bản nháp AI điền sẵn (AiProposal chức năng GIAO_VIEC_GIONG_NOI)',
    truong: ['AiProposal.inputText', 'AiProposal.output', 'AiProposal.reviewed', 'AiProposal.requestedById', 'WorkTask.aiProposalId'],
    mucDich: 'Lưu vết đề xuất AI điền sẵn hộp thoại Giao việc và phần người giao đã sửa (PL-18).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Không lưu âm thanh ở máy chủ. Nhận dạng giọng nói của trình duyệt có thể gửi âm thanh tới máy chủ của hãng trình duyệt — màn hình ghi rõ cạnh nút micro; cấu hình giaoViecGiongNoi.batNutMicro để tắt. Nhà cung cấp AI ngoài mặc định tắt và không nhận danh sách người dùng.',
  },
  // M20-6 (docs/53 mục 4.9; PL-17): bộ chỉ tiêu cá nhân là dữ liệu về người lao động. Thời hạn lưu chờ pháp chế.
  {
    ma: 'NHAN_VIEN_KPI_CA_NHAN', chuThe: 'NHAN_VIEN', ten: 'Bộ chỉ tiêu KPI cá nhân và kết quả',
    truong: ['KpiScorecard.employeeId', 'KpiScorecard.totalScore', 'KpiScorecardLine.manualValue', 'KpiScorecardLine.evidenceNote', 'KpiScorecardLine.adjustReason', 'KpiPersonalReview.lineScores', 'KpiPersonalReview.comment'],
    mucDich: 'Đánh giá mức độ hoàn thành công việc của nhân viên theo kỳ (M20); chỉ để tham khảo khi chưa gắn quy chế đánh giá (PL-63).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Không gửi kết quả KPI cá nhân ra AI ngoài. Kết quả không tự động dẫn tới quyết định nhân sự. ' + KEEP_DOCUMENT,
  },
  // M30-8 (docs/63 mục 4.10, 10; PL-17): người dự cuộc họp. Người ngoài chỉ họ tên và đơn vị. Thời hạn lưu chờ pháp chế.
  {
    ma: 'CUOC_HOP_NGUOI_DU', chuThe: 'NGUOI_DUNG', ten: 'Người dự cuộc họp',
    truong: ['MeetingAttendee.userId', 'MeetingAttendee.externalName', 'MeetingAttendee.externalOrg', 'MeetingAttendee.response', 'MeetingAttendee.responseReason', 'MeetingAttendee.attendance', 'MeetingAttendee.delegateName', 'MeetingSeriesAttendee.userId', 'MeetingSeriesAttendee.externalName', 'MeetingSeriesAttendee.externalOrg', 'MeetingAction.externalAssigneeName'],
    mucDich: 'Ghi người được mời họp, phản hồi tham dự và việc có mặt, để điều hành cuộc họp và nhắc đúng người.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Người ngoài chỉ lưu họ tên và đơn vị, không lưu điện thoại hay thư. ' + KEEP_DOCUMENT,
  },
  // M30-11 (docs/63 mục 3.5, 4.8, 4.10; PL-17, PL-45): đường dẫn lịch riêng. Chỉ lưu mã băm; không lưu địa chỉ IP người đọc.
  {
    ma: 'DUONG_DAN_LICH', chuThe: 'NGUOI_DUNG', ten: 'Đường dẫn lịch riêng (iCalendar)',
    truong: ['CalendarFeedToken.userId', 'CalendarFeedToken.tokenHash', 'CalendarFeedToken.lastReadAt', 'CalendarFeedToken.readCount'],
    mucDich: 'Cho người dùng tự đồng bộ lịch họp, hạn việc của mình sang lịch Google, Outlook khi công ty bật (mặc định tắt).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Mã bí mật gốc không lưu, chỉ mã băm SHA-256. Khi bật, tiêu đề họp và hạn việc đi ra máy chủ của Google, Microsoft (PL-45). Nhân viên nghỉ việc thì tự thu hồi.',
  },
  // M29-5 (docs/62 mục 3.5, 4.9; PL-17, PL-45): đăng ký nhận đẩy. Nội dung thông báo mặc định không chứa chữ của tin.
  {
    ma: 'DANG_KY_DAY', chuThe: 'NGUOI_DUNG', ten: 'Đăng ký nhận thông báo đẩy và lần đã gửi',
    truong: ['PushSubscription.userId', 'PushSubscription.endpoint', 'PushSubscription.label', 'ChatPushDelivery.userId', 'ChatPushDelivery.title', 'ChatPushDelivery.body'],
    mucDich: 'Gửi thông báo đẩy tới trình duyệt người dùng đã đăng ký, và ghi lại chữ đã gửi cho dịch vụ đẩy.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Khóa của trình duyệt không đưa vào bảng kê chữ. Mặc định thông báo không chứa nội dung tin (PL-45). Xóa theo yêu cầu thì xóa hết đăng ký và lần đã gửi.',
  },
  // M29-9 (docs/62 mục 11; PL-17): người bắt đầu cuộc gọi và người được mời. Xóa theo yêu cầu là việc M29-11.
  {
    ma: 'CUOC_GOI_THANH_VIEN', chuThe: 'NGUOI_DUNG', ten: 'Người bắt đầu cuộc gọi và người được mời',
    truong: ['CallSession.startedById', 'CallParticipant.userId'],
    mucDich: 'Ghi ai bắt đầu cuộc gọi nội bộ và ai được mời, để biết cuộc nhỡ và cuộc đã diễn ra (M29).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Xuất theo yêu cầu gồm danh sách cuộc gọi của người đó (M29-11). ' + KEEP_DOCUMENT,
  },
  // M29-11 (docs/62 mục 4.9; PL-17, PL-16): tin nhắn, tệp, vị trí trong tin, mốc đã xem. Thời hạn lưu theo lienLac.thoiHanLuu (để trống = giữ).
  {
    ma: 'LIEN_LAC_TIN_NHAN', chuThe: 'NGUOI_DUNG', ten: 'Tin nhắn đã gửi, tệp và vị trí trong tin, mốc đã xem',
    truong: ['ChatMessage.senderId', 'ChatMessage.body', 'ChatMessage.latitude', 'ChatMessage.longitude', 'ChatMessage.locationLabel', 'ChatMessage.searchText', 'ChatMember.userId', 'ChatMember.lastReadSeq', 'Attachment.fileName'],
    mucDich: 'Trao đổi nội bộ giữa người dùng (M29); tệp gửi kèm tin (Attachment loại ChatMessage); mốc đã xem để hiện "đã xem".',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA_NEU_KHONG_GAN_CHUNG_TU',
    ghiChu: 'Thời hạn lưu đặt được theo loại cuộc trò chuyện ở cấu hình Liên lạc; để trống là giữ (PL-76). Xuất theo yêu cầu chỉ gồm tin người đó GỬI, không có tin của người khác. Xóa theo yêu cầu: nội dung, vị trí, tệp của tin đã gửi được thay bằng "Tin nhắn của người dùng đã xóa"; tin đã gắn căn cứ được giữ (PL-17, PL-16) và báo trong kết quả.',
  },
  // M28-8 (docs/61 mục 4.11; PL-17, PL-44, PL-45 — CHUA-DOI-CHIEU): kho hồ sơ và văn thư.
  {
    ma: 'KHO_HO_SO_NGUOI_XEM', chuThe: 'NGUOI_DUNG', ten: 'Danh sách chỉ định người xem và chia sẻ tài liệu cho tài khoản ngoài',
    truong: ['DocumentAccessGrant.userId', 'DocumentAccessGrant.reason', 'DocumentShare.userId', 'DocumentShare.reason', 'DocumentShare.openCount', 'DocumentShare.lastOpenedAt', 'DocumentTransmittal.recipientId', 'DocumentTransmittal.receivedNote'],
    mucDich: 'Biết ai được xem tài liệu hạn chế, mật; ai bên ngoài được chia sẻ tài liệu nào, đến khi nào, đã mở bao nhiêu lần.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Là vết kiểm soát việc đưa hồ sơ ra ngoài và mở quyền xem hồ sơ mật; giữ cả sau khi thu hồi, hết hạn. ' + KEEP_DOCUMENT,
  },
  // SX-5 (docs/73; PL-17 — CHUA-DOI-CHIEU): album ảnh chia sẻ cho chủ đầu tư, tư vấn giám sát.
  {
    ma: 'ALBUM_ANH_CHIA_SE', chuThe: 'NGUOI_DUNG', ten: 'Chia sẻ album ảnh hiện trường cho tài khoản ngoài và lượt xem',
    truong: ['PhotoAlbumShare.userId', 'PhotoAlbumShare.reason', 'PhotoAlbumShare.openCount', 'PhotoAlbumShare.lastOpenedAt'],
    mucDich: 'Biết ai bên ngoài được xem album ảnh nào, đến khi nào, đã mở bao nhiêu lần (lượt xem chi tiết ở nhật ký truy cập).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Là vết kiểm soát việc đưa ảnh hiện trường (có thể có hình người) ra ngoài; giữ cả sau khi thu hồi, hết hạn. ' + KEEP_DOCUMENT,
  },
  {
    ma: 'VAN_THU_NOI_GUI_CA_NHAN', chuThe: 'NGUOI_KHAC', ten: 'Nơi gửi, người ký, nơi nhận là cá nhân trên sổ văn thư',
    truong: ['Correspondence.senderName', 'Correspondence.signerName', 'Correspondence.recipients'],
    mucDich: 'Đăng ký văn bản đến – đi (sổ văn thư); có thể là tên cá nhân gửi đơn, thư cho công ty.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Là nội dung sổ đăng ký văn bản (PL-72 CHUA-DOI-CHIEU): không tự xóa, ghi lý do giữ lại (PL-17). Không tra tự động theo chủ thể được vì là chữ tự do.',
  },
  {
    ma: 'KHO_HO_SO_CHU_TRONG_VAN_BAN', chuThe: 'NGUOI_KHAC', ten: 'Chữ trong tài liệu kho hồ sơ (trích yếu, người ký; chữ nhận dạng từ bản quét khi có M28-6)',
    truong: ['ProjectDocument.summary', 'ProjectDocument.signerName'],
    mucDich: 'Mô tả và tìm hồ sơ; chữ trong văn bản có thể chứa họ tên, số điện thoại, số căn cước của người được nêu trong văn bản.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Là nội dung hồ sơ: KHÔNG tự xóa khi có yêu cầu xóa dữ liệu cá nhân, ghi lý do giữ lại theo PL-17 (docs/61 mục 4.11). Hủy tài liệu theo thời hạn lưu qua đề nghị hủy M28-2b. Bảng chữ nhận dạng (M28-6) và nhật ký tìm hồ sơ (M28-7, xóa được theo người) thêm vào bảng kê khi các việc đó xong.',
  },
  // M28-7 (docs/61 mục 3.8, 4.11; PL-17 — CHUA-DOI-CHIEU): nhật ký tìm hồ sơ.
  {
    ma: 'KHO_HO_SO_NHAT_KY_TIM', chuThe: 'NGUOI_DUNG', ten: 'Nhật ký tìm hồ sơ (câu hỏi, bộ lọc, tài liệu đã trả, đánh giá đúng/không đúng)',
    truong: ['DocumentSearchLog.userId', 'DocumentSearchLog.query', 'DocumentSearchLog.filters', 'DocumentSearchLog.results', 'DocumentSearchLog.feedback'],
    mucDich: 'Soát việc tìm hồ sơ (ai tìm gì, được trả tài liệu nào) và cải thiện bộ phân tích câu hỏi bằng đánh giá của người tìm.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Xóa hết nhật ký tìm của người đó khi xử lý yêu cầu xóa (docs/61 mục 4.11). Câu hỏi là chữ tự do, có thể có tên người khác.',
  },
  // AI-1 (docs/75; PL-18 — CHUA-DOI-CHIEU): vết hỏi đáp tiêu chuẩn.
  {
    ma: 'VAN_BAN_KY_THUAT_HOI_DAP', chuThe: 'NGUOI_DUNG', ten: 'Vết hỏi đáp tiêu chuẩn (câu hỏi, văn bản, điều, trang đã trích)',
    truong: ['TechnicalStandardQuery.userId', 'TechnicalStandardQuery.question', 'TechnicalStandardQuery.cited'],
    mucDich: 'Soát việc hỏi đáp tiêu chuẩn: ai hỏi gì, phần mềm đã trích văn bản nào, điều, trang nào.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Xóa hết vết hỏi của người đó khi xử lý yêu cầu xóa. Câu hỏi là chữ tự do, có thể có tên người khác.',
  },
  // M33-1 (docs/68 mục 1, 5; PL-17): góp ý gửi đội hỗ trợ. Ảnh chụp màn hình có thể có dữ liệu cá nhân của người khác.
  {
    ma: 'GOP_Y', chuThe: 'NGUOI_DUNG', ten: 'Góp ý, báo lỗi gửi đội hỗ trợ (nội dung, ảnh chụp, video quay màn hình, trình duyệt, cỡ màn hình)',
    truong: ['Feedback.reporterId', 'Feedback.body', 'Feedback.userAgent', 'Feedback.url', 'Feedback.handlerId', 'FeedbackMessage.authorId', 'FeedbackMessage.body', 'Attachment.fileName'],
    mucDich: 'Nhận lỗi, câu hỏi, đề xuất của người dùng để hướng dẫn và sửa phần mềm; ghi trình duyệt, cỡ màn hình để tìm lỗi.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Chỉ người gửi và người có quyền GOP_Y_XU_LY mở được phiếu và tệp (tệp không tải qua /tep chung). Xóa theo yêu cầu: phiếu người đó gửi (cả tin, tệp) và tin người đó viết trong phiếu khác.',
  },
  // M29-11 (docs/62 mục 4.9; PL-75): bản ghi âm, ghi hình cuộc gọi — tệp ở kho hồ sơ M28, độ mật HAN_CHE.
  {
    ma: 'GHI_AM_CUOC_GOI', chuThe: 'NGUOI_DUNG', ten: 'Bản ghi âm, ghi hình cuộc gọi',
    truong: ['CallRecording.startedById', 'CallRecording.stoppedById', 'CallRecording.presentUserIds', 'CallRecording.documentId'],
    mucDich: 'Lưu lại nội dung cuộc gọi, cuộc họp khi công ty cho phép ghi và mọi người đã được báo trước khi ghi.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'THU_CONG',
    ghiChu: 'Thời hạn lưu theo nhóm thời hạn của kho hồ sơ (mặc định trống = giữ). Tệp có giọng nói, hình ảnh của mọi người có mặt, không tách theo từng người được: xóa theo yêu cầu xử lý thủ công ở kho hồ sơ (đề nghị hủy). Người có mặt được chỉ định xem. Pháp lý ghi âm, ghi hình (PL-75) CHUA-DOI-CHIEU.',
  },
  // docs/70: địa chỉ nhận nhắc email, Zalo do người dùng tự nhập. Không lấy từ hồ sơ nhân sự.
  {
    ma: 'KENH_NHAC_NGOAI', chuThe: 'NGUOI_DUNG', ten: 'Địa chỉ nhận nhắc hạn qua email hoặc Zalo',
    truong: ['NotificationOptIn.userId', 'NotificationOptIn.destination', 'NotificationDelivery.userId'],
    mucDich: 'Gửi nhắc hạn ra email hoặc Zalo khi người dùng hoặc vai trò của họ bật kênh và máy chủ đã cấu hình.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Xóa lựa chọn kênh và nhật ký gửi của người đó khi có yêu cầu xóa. Chưa bật kênh thì không gửi ra ngoài (PL-17, CHUA-DOI-CHIEU).',
  },
  // VC-4 (docs/74): xác thực hai lớp.
  {
    ma: 'XAC_THUC_HAI_LOP', chuThe: 'NGUOI_DUNG', ten: 'Cài đặt xác thực hai lớp (email nhận mã, khóa ứng dụng sinh mã, mã khôi phục)',
    truong: ['UserTwoFactor.userId', 'UserTwoFactor.email', 'UserTwoFactor.totpSecretEnc', 'UserTwoFactor.recoveryCodeHashes', 'TwoFactorChallenge.userId', 'TrustedDevice.userId', 'TrustedDevice.name', 'TrustedDevice.lastUsedAt'],
    mucDich: 'Xác minh đúng người khi đăng nhập (lớp thứ hai sau mật khẩu).',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'XOA',
    ghiChu: 'Khóa ứng dụng sinh mã lưu đã mã hóa; mã khôi phục, mã gửi email chỉ lưu bản băm. Người dùng tự tắt hoặc quản trị đặt lại thì xóa; xóa hết khi có yêu cầu xóa dữ liệu cá nhân. VC-4c: máy đã ghi nhớ lưu tên máy rút gọn (ví dụ "Chrome trên Windows"), ngày ghi nhớ, lần dùng cuối; thẻ thiết bị chỉ lưu băm.',
  },
  // docs/70: tọa độ lúc chấm vào/ra. Giữ như chứng từ chấm công.
  {
    ma: 'CHAM_CONG_VI_TRI', chuThe: 'NGUOI_DUNG', ten: 'Tọa độ chấm vào, chấm ra tại công trường',
    truong: ['SiteCheckIn.userId', 'SiteCheckIn.latitude', 'SiteCheckIn.longitude', 'SiteCheckIn.overrideById'],
    mucDich: 'Ghi nhận có mặt tại công trường và cảnh báo khi vị trí ngoài bán kính, để đối chiếu chấm công.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Giữ như chứng từ chấm công. Chỉ lưu khi người dùng bấm chấm và trình duyệt cấp vị trí. CC-QR-1: lượt chấm qua mã QR cổng ghi thêm mã cổng (không phải dữ liệu cá nhân).',
  },
  // CC-QR-1 (docs/76 mục 2; PL-86 CHUA-DOI-CHIEU): ảnh khuôn mặt khi chấm công — chỉ người đã đồng ý, không nhận diện.
  {
    ma: 'ANH_KHUON_MAT_CHAM_CONG', chuThe: 'NGUOI_DUNG', ten: 'Ảnh khuôn mặt chụp kèm lượt chấm công',
    truong: ['SiteCheckIn.photoStorageKey', 'SiteCheckIn.photoSha256', 'SiteCheckIn.photoAt'],
    mucDich: 'Bằng chứng đúng người chấm công tại công trường; người xem tự đối chiếu, máy không nhận diện, không so khớp.',
    thoiHanLuu: RETENTION_UNDETERMINED,
    khiXoa: 'XOA',
    ghiChu: 'Số ngày lưu do 368 đặt ở cấu hình chấm công (chamCong.anhKhuonMat.soNgayLuu), chưa có thì không bật được; tác vụ hằng ngày xóa tệp quá hạn. Chỉ chụp khi chính người đó đã đồng ý với đúng phiên bản thông báo đang dùng. Chỉ chính người đó và chỉ huy (CHAM_CONG_DUYET) xem; mỗi lần mở ghi nhật ký truy cập nhóm ANH_CHAM_CONG. Không xuất ra Excel, không gửi cho dịch vụ AI. Xử lý yêu cầu xóa thì xóa hết tệp ảnh, lượt chấm còn lại.',
  },
  {
    ma: 'DONG_Y_ANH_KHUON_MAT', chuThe: 'NGUOI_DUNG', ten: 'Lần đồng ý, rút đồng ý chụp ảnh khuôn mặt khi chấm công',
    truong: ['FacePhotoConsent.userId', 'FacePhotoConsent.noticeText', 'FacePhotoConsent.consentedAt', 'FacePhotoConsent.withdrawnAt'],
    mucDich: 'Căn cứ cho việc chụp ảnh: người đó đã đọc thông báo nào và đồng ý lúc nào, rút đồng ý lúc nào.',
    thoiHanLuu: RETENTION_UNDETERMINED, khiXoa: 'GIU_VA_DANH_DAU',
    ghiChu: 'Giữ làm căn cứ xử lý dữ liệu đã có sự đồng ý (CHUA-DOI-CHIEU). Không chứa ảnh.',
  },
];

/** Cột trỏ tới người dùng trên chứng từ, vết thao tác: GIỮ khi xử lý yêu cầu xóa, đếm để báo trong kết quả. */
export const USER_DOCUMENT_REFERENCES: readonly string[] = [
  'AuditLog.userId',
  'User.invitedById',
  'PermissionGrant.grantedById',
  'Contract.regimeProposedById',
  'Contract.regimeConfirmedById',
  'Contract.createdById',
  'ContractVersion.createdById',
  'ContractVersion.approvedById',
  'ContractVersion.cancelledById',
  'JvPeriodAllocation.transferredById',
  'JvDistribution.createdById',
  'JvDistribution.decidedById',
  'SubcontractOverride.requestedById',
  'SubcontractOverride.decidedById',
  'Advance.createdById',
  'AdvanceDisbursement.createdById',
  'AdvanceDisbursement.decidedById',
  'AdvanceRecovery.createdById',
  'Retention.releaseConfirmedById',
  'Guarantee.createdById',
  'GuaranteeAmendment.createdById',
  'KeyPersonnel.createdById',
  'PaymentPeriod.createdById',
  'PaymentPeriod.submittedById',
  'PaymentPeriod.approvedById',
  'PaymentPeriod.sentById',
  'PaymentPeriod.acceptedById',
  'PaymentPeriod.closedById',
  'RetentionEntry.createdById',
  'InvoiceRequest.createdById',
  'LegalRule.confirmedById',
  'LegalRule.createdById',
  'LegalCheckResult.checkedById',
  'Attachment.uploadedById',
  // M22-6: người chụp ảnh có dấu, người đánh dấu ảnh không dùng — chứng cứ, giữ.
  'Attachment.capturedById',
  'Attachment.unusedById',
  'SiteDiary.authorId',
  'SiteDiaryTemplate.updatedById',
  'SiteDiaryConfirmation.userId',
  'StopWorkOrder.issuedById',
  'StopWorkOrder.resumedById',
  'AiProposal.requestedById',
  'AiProposal.reviewedById',
  // M28-6: người yêu cầu xếp lại việc trích chữ — vết xử lý, giữ.
  'TextExtractionJob.requestedById',
  'ProjectAiSetting.updatedById',
  'AiFunctionRegistration.updatedById',
  // M22-7 (docs/55 mục 3.4): người gửi phiếu để đọc và người tạo bí danh vật tư — chứng từ, giữ.
  'DocumentExtraction.createdById',
  'MaterialAlias.createdById',
  'ExternalAccessSetting.updatedById',
  'AcceptanceRequest.requestedById',
  'AcceptanceRecord.defectsFixedById',
  'AcceptanceRecord.authorId',
  'AcceptanceSignature.userId',
  'AcceptanceSetting.updatedById',
  'InvoiceObligation.exemptById',
  'Invoice.cancelledById',
  'Invoice.createdById',
  'CashEntry.cancelledById',
  'CashEntry.createdById',
  'CashAllocation.createdById',
  'Material.createdById',
  'Warehouse.createdById',
  'StockVoucher.createdById',
  'StockVoucher.postedById',
  'StockVoucher.overNormApprovedById',
  'MaterialNorm.createdById',
  'StockNormSetting.updatedById',
  'MaterialRequisition.createdById',
  'MaterialRequisition.decidedById',
  'PurchaseOrder.createdById',
  'PurchaseOrder.decidedById',
  'PurchaseOrder.closedById',
  // M8-10: nhà cung cấp xác nhận đơn, đề xuất lịch giao; phòng vật tư xử lý lịch giao.
  'PurchaseOrder.supplierConfirmedById',
  'PurchaseOrderDeliveryPlan.proposedById',
  'PurchaseOrderDeliveryPlan.decidedById',
  // M9-9 (docs/58 mục E.2): yêu cầu báo giá, báo giá, quyết định chọn là chứng từ mua sắm giữ vết.
  'QuotationRequest.createdById',
  'QuotationRequest.cancelledById',
  'Quotation.enteredById',
  'QuotationAward.chosenById',
  // M9-10 (docs/58 mục E.2): biên bản kiểm nhận và đánh giá nhà cung cấp là chứng từ mua sắm giữ vết.
  'ReceiptInspection.createdById',
  'SupplierEvaluation.evaluatedById',
  'SupplierInvoice.createdById',
  'SupplierInvoice.approvedById',
  'SupplierInvoice.cancelledById',
  'SupplierPayment.cancelledById',
  'SupplierPayment.createdById',
  'SupplierPaymentAllocation.createdById',
  // M12-6b: biên bản giao nhận hàng giao thẳng là chứng từ (căn cứ đối chiếu ba chiều).
  'DeliveryNote.createdById',
  'DeliveryNote.confirmedById',
  'DeliveryNote.cancelledById',
  'Submittal.createdById',
  'SubmittalRound.submittedById',
  'SubmittalRound.respondedById',
  'Rfi.closedById',
  'Rfi.createdById',
  'RfiEntry.createdById',
  'SiteIssue.fixedById',
  'SiteIssue.closedById',
  'SiteIssue.createdById',
  'CompletionItem.statusById',
  'CompletionItem.createdById',
  'MaterialDossier.createdById',
  'Drawing.createdById',
  // M28-5: ai đã bấm "Đã xem" phiên bản bản vẽ mới là vết kiểm soát thay đổi thiết kế, giữ.
  'DrawingRevisionAck.userId',
  'DrawingRevision.recordedById',
  'DrawingRevision.createdById',
  // VC-1 (docs/74): ai chia sẻ phiên bản để xem xét là vết của vòng đời thông tin, giữ như người lập.
  'DrawingRevision.sharedById',
  'InsurancePolicy.createdById',
  'Equipment.createdById',
  'EquipmentInspection.createdById',
  'Warranty.completedById',
  'Warranty.createdById',
  'WarrantyClaim.fixedById',
  'WarrantyClaim.createdById',
  // M11-1 (docs/47): người lập, trình, gửi, ghi quyết định, hủy và người duyệt từng cấp của thay đổi hợp đồng — chứng từ, giữ.
  'ContractChange.createdById',
  'ContractChange.submittedById',
  'ContractChange.sentById',
  'ContractChange.decidedById',
  'ContractChange.cancelledById',
  'ContractChangeApproval.userId',
  'ContractMilestone.actualRecordedById',
  'ContractMilestone.createdById',
  // M11-4: người đưa phát sinh đã chấp thuận vào kỳ thanh toán — chứng từ, giữ.
  'PaymentPeriodChange.createdById',
  // M12-1 (docs/48): người lập, đặt đang dùng bản tiến độ; người lập công việc, ghi % tay; người chụp, duyệt baseline; người ghi ngày nghỉ — vết quản trị, giữ.
  'Schedule.createdById',
  'Schedule.activatedById',
  'ScheduleTask.createdById',
  'ScheduleTaskManualProgress.recordedById',
  // M12-10: người chỉnh ngày kế hoạch (kéo thả, sửa form, nhập tệp) — vết chỉnh tiến độ, giữ.
  'ScheduleTaskChange.changedById',
  'ScheduleBaseline.capturedById',
  'ScheduleBaseline.approvedById',
  'ScheduleSetting.updatedById',
  'ScheduleImport.createdById', // M12-2: người nhập tệp tiến độ — vết quản trị, giữ.
  'ScheduleShiftProposal.proposedById', // Người đề xuất dời việc kế tiếp — vết, giữ.
  'ScheduleShiftProposal.decidedById', // Người duyệt hoặc từ chối đề xuất — vết, giữ.
  'MachineLabelEvent.createdById', // Người cấp tem hoặc ghi bàn giao máy — vết, giữ.
  'MaterialLot.createdById', // Người lập lô vật tư — vết, giữ.
  'MaterialLotEvent.createdById', // Người ghi lịch sử lô — vết, giữ.
  // M12-5 (docs/48): người lập, trình, duyệt dự toán nội bộ; người ghi bút toán sổ chi phí (sổ chỉ thêm) — chứng từ quản trị, giữ.
  'CostBudget.createdById',
  'CostBudget.submittedById',
  'CostBudget.approvedById',
  'CostEntry.createdById',
  // M13-1 (docs/49): người lập tổ đội, công nhân, dòng đơn giá công — vết quản trị, giữ.
  'Crew.createdById',
  'Worker.createdById',
  'LaborRate.createdById',
  // M13-2: người lập, duyệt, từ chối thẻ chấm công — chứng từ quản trị, giữ.
  'Timesheet.authorId',
  'Timesheet.approvedById',
  'Timesheet.rejectedById',
  // M13-4: người lập hồ sơ máy, dòng đơn giá giờ máy, người ghi số đồng hồ (sổ chỉ thêm) — vết quản trị, giữ.
  'Machine.createdById',
  'MachineRate.createdById',
  'MachineMeterReading.userId',
  // M13-5: người ghi lần đổ nhiên liệu, lập kế hoạch bảo dưỡng, báo hỏng, đổi trạng thái lệnh (lịch sử chỉ thêm) — chứng từ, vết, giữ.
  'FuelLog.createdById',
  'MaintenancePlan.createdById',
  'WorkOrder.reportedById',
  'WorkOrderEvent.userId',
  // M13-6: người lập hợp đồng thuê máy, người ghi trả máy — chứng từ, giữ.
  'MachineRental.createdById',
  'MachineRental.returnedById',
  // M13-8: người lập điều động — chứng từ, giữ.
  'ResourceAssignment.createdById',
  // M16-1: người lập trạm, cấp phối, ghi căn cứ duyệt, đặt đơn giá chuyển nội bộ, ghi và xử lý mẻ trộn — chứng từ, vết, giữ.
  'MixingPlant.createdById',
  'MixDesign.createdById',
  'MixDesign.approvedById',
  'MixTransferPrice.createdById',
  'MixBatch.createdById',
  'MixBatch.resolvedById',
  // M16-2: người lập phiếu cân, vé giao; người xác nhận nhận ở công trường — chứng từ giao nhận, giữ.
  'WeighTicket.createdById',
  'DeliveryTicket.createdById',
  'DeliveryTicket.receivedById',
  // M16-3: người lập địa điểm, tuyến; người ghi, người xác nhận chuyến xe — chứng từ giao nhận, giữ.
  'HaulLocation.createdById',
  'HaulRoute.createdById',
  'HaulTrip.createdById',
  'HaulTrip.confirmedById',
  // M14-1: người lập, duyệt bảng hạn mức; người trình, rút lại, người duyệt từng bước (chỉ thêm); người lập, thu hồi ủy quyền — vết duyệt (IAM-03), giữ.
  'ApprovalPolicy.createdById',
  'ApprovalPolicy.approvedById',
  // M32-5: người nạp bộ cấu hình mẫu — nhật ký nạp (chỉ thêm), giữ.
  'ConfigTemplateLoad.loadedById',
  'ApprovalRequest.submittedById',
  'ApprovalRequest.cancelledById',
  'ApprovalStep.userId',
  'ApprovalDelegation.createdById',
  'ApprovalDelegation.revokedById',
  // M15-1: người sửa ánh xạ kế toán, người sinh, xuất, hủy chứng từ xuất sang kế toán — vết kết nối kế toán (INT-03), giữ.
  'AccountingMapping.createdById',
  'AccountingMapping.updatedById',
  'AccountingOutbox.lastExportedById',
  'AccountingOutbox.cancelledById',
  'AccountingOutbox.createdById',
  // M15-2: nhật ký giao tiếp kế toán và xử lý chênh mã là vết của chứng từ kế toán — giữ.
  'AccountingExchange.createdById',
  'AccountingRefMismatch.resolvedById',
  // M15-3: người khóa, mở lại kỳ quản trị; người nhập tệp số dư — vết kiểm soát nội bộ, giữ.
  'ManagementPeriod.lockedById',
  'ManagementPeriod.reopenedById',
  'AccountingBalanceImport.createdById',
  // M17-1: người lập, người cho phép dùng, người tải tệp của kho hồ sơ năng lực — vết của hồ sơ công ty, giữ.
  'ReferenceProject.createdById',
  'ReferenceProject.usableById',
  'CompanyCertificate.createdById',
  'FinancialYear.createdById',
  'CapabilityFile.uploadedById',
  // M19-1: người sửa dữ liệu riêng tư, người tải tệp hồ sơ nhân viên — vết thao tác, giữ.
  'EmployeePrivate.updatedById',
  'EmployeeFile.uploadedById',
  // M19-2: người lập, người cho hiệu lực hợp đồng lao động và phụ lục — vết thao tác, giữ.
  'LaborContract.createdById',
  'LaborContract.activatedById',
  'LaborContractAmendment.createdById',
  'LaborContractAmendment.activatedById',
  // M19-3: người nhập, người xác nhận công trình đã làm của nhân viên — vết thao tác, giữ.
  'EmployeeProjectHistory.createdById',
  'EmployeeProjectHistory.confirmedById',
  // M19-3c: người ghi dòng lịch sử trạng thái nhân viên (bảng chỉ thêm) — vết thao tác, giữ.
  'EmployeeStatusHistory.createdById',
  // M19-4: người chấm công, người lập, người duyệt đơn nghỉ, người nhập phép năm, ngày lễ, người chốt, mở lại bảng công — vết thao tác, giữ.
  'Holiday.createdById',
  'AttendanceEntry.createdById',
  'LeaveRequest.createdById',
  'LeaveRequest.approverId',
  'LeaveBalance.updatedById',
  'AttendancePeriod.closedById',
  'AttendancePeriod.reopenedById',
  // M19-5: người sửa thành phần lương, người lập, trình, chốt, hủy chốt kỳ lương, người sửa mục lương, người lập, quyết định tạm ứng —
  // vết thao tác của chứng từ lương, giữ.
  'PayComponent.createdById',
  'PayComponent.updatedById',
  'PayrollPeriod.createdById',
  'PayrollPeriod.submittedById',
  'PayrollPeriod.closedById',
  'PayrollPeriod.unclosedById',
  'PayrollPeriod.paidById', // M19-6: người ghi nhận đã chi
  // M19-7: người lập năng lực trong khung, người nhập chứng chỉ nhân viên — vết thao tác, giữ.
  'Competency.createdById',
  'EmployeeCertificate.createdById',
  // M23-6: người lập nhóm đối tượng, yêu cầu huấn luyện; người sửa hồ sơ an toàn người lao động — vết thao tác, giữ.
  'SafetyTrainingGroup.createdById',
  'SafetyTrainingRequirement.createdById',
  'WorkerSafetyProfile.updatedById',
  // M19-7b: người lập khóa, dòng kế hoạch, buổi đào tạo; người xác nhận kết quả học — vết thao tác, giữ.
  'TrainingCourse.createdById',
  'TrainingPlanLine.createdById',
  'TrainingSession.createdById',
  'TrainingSessionFile.uploadedById',
  'TrainingAttendance.confirmedById',
  'PayrollLineItem.editedById',
  'SalaryAdvance.createdById',
  'SalaryAdvance.decidedById',
  // M17-2: người lập, người phụ trách, người chuyển thành dự án của cơ hội dự thầu; người lập hồ sơ nộp (không sửa); người ghi, trả lời làm rõ — hồ sơ dự thầu của công ty, giữ.
  'BidOpportunity.createdById',
  'BidOpportunity.ownerId',
  'BidOpportunity.convertedById',
  'BidSubmission.createdById',
  'BidClarification.createdById',
  'BidClarification.answeredById',
  // M17-3: người lập giá dự thầu — hồ sơ dự thầu của công ty, giữ.
  'BidEstimate.createdById',
  // M26-3: người đánh dấu bước khởi tạo là không áp dụng — vết thao tác, giữ.
  'ProjectSetupWaiver.userId',
  // M26-4: người lưu mẫu và người tạo thư mục hồ sơ khi tạo dự án từ mẫu — vết thao tác, giữ.
  'ProjectTemplate.createdById',
  'ProjectFolder.createdById',
  // M27-1: người tạo tài liệu, người hủy, người tải phiên bản tệp — vết hồ sơ dự án, giữ.
  'ProjectDocument.createdById',
  'ProjectDocument.cancelledById',
  'ProjectDocumentVersion.uploadedById',
  // M28-1 (docs/61 mục 3.3, 4.10): người ban hành, người đặt giữ hồ sơ; người được chỉ định xem, người cấp, người thu hồi chỉ định — vết kho hồ sơ, giữ.
  'ProjectDocument.issuedById',
  'ProjectDocument.legalHoldById',
  'DocumentAccessGrant.userId',
  'DocumentAccessGrant.grantedById',
  'DocumentAccessGrant.revokedById',
  // M28-8 (docs/61 mục 3.9, 4.10): tài khoản ngoài được chia sẻ, người chia sẻ, người thu hồi — vết kho hồ sơ (ai đã đưa tài liệu ra ngoài), giữ.
  'DocumentShare.userId',
  'DocumentShare.sharedById',
  'DocumentShare.revokedById',
  // VC-3 (docs/74): tài khoản ngoài nhận phiếu chuyển giao, người lập, người hủy phiếu — vết kho hồ sơ (đã giao bản nào cho ai), giữ.
  'DocumentTransmittal.recipientId',
  'DocumentTransmittal.createdById',
  'DocumentTransmittal.cancelledById',
  // AI-1 (docs/75): người khai báo, người sửa hiệu lực văn bản kỹ thuật — vết kho hồ sơ, giữ.
  'TechnicalStandard.createdById',
  'TechnicalStandard.updatedById',
  // AI-4 (docs/75): người duyệt ghi lý do chấp nhận cờ đơn giá — vết duyệt chứng từ mua hàng, giữ.
  'PriceFlagAcceptance.acceptedById',
  // M28-2b (docs/61 mục 4.4): người lập đề nghị hủy tài liệu, người hủy tệp — vết kho hồ sơ, giữ.
  'DocumentDisposalRequest.createdById',
  'DocumentDisposalRequest.destroyedById',
  // M28-3 (docs/61 mục 3.4): người lập sổ, người lập mục sổ, người cấp số, người hủy mục — vết sổ văn thư (sổ đăng ký văn bản), giữ.
  'CorrespondenceBook.createdById',
  'Correspondence.createdById',
  'Correspondence.numberedById',
  'Correspondence.cancelledById',
  // M20-1: tài khoản gắn với nhân viên (chuỗi quản lý); người phối hợp, người đánh dấu mục kiểm, người xin và người duyệt gia hạn — hồ sơ giao việc, giữ.
  'Employee.userId',
  'WorkTaskMember.userId',
  'WorkTaskCheckItem.doneById',
  'WorkTaskExtension.requestedById',
  'WorkTaskExtension.decidedById',
  // M30-1: người tạo nhãn việc, người gắn nhãn — vết thao tác trên hồ sơ giao việc, giữ.
  'WorkLabel.createdById',
  'WorkTaskLabel.addedById',
  // M30-3 (docs/63 mục 4.10): người báo tiến độ và người chấm — hồ sơ việc, chỉ thêm, giữ.
  'WorkTaskProgressReport.reportedById',
  'WorkTaskProgressAssessment.assessedById',
  // M30-6 (docs/63 mục 4.10): người có việc bị chuyển, người làm lô, người cũ, người mới — hồ sơ giao việc, chỉ thêm, giữ.
  'WorkTaskTransferBatch.sourceUserId',
  'WorkTaskTransferBatch.actorId',
  'WorkTaskTransferLine.fromUserId',
  'WorkTaskTransferLine.toUserId',
  // M21-1: người lập loại công việc, người gắn dòng BOQ, người lập/trình/duyệt định mức hao phí nội bộ — chứng từ quản trị, vết duyệt, giữ.
  'WorkType.createdById',
  'BoqLineWorkType.assignedById',
  'ProductivityNorm.createdById',
  'ProductivityNorm.submittedById',
  'ProductivityNorm.approvedById',
  // M21-2: người lập, trình, duyệt kế hoạch sản lượng và mục tiêu sản lượng công ty — chứng từ quản trị, vết duyệt, giữ.
  'OutputPlan.createdById',
  'OutputPlan.submittedById',
  'OutputPlan.approvedById',
  'CompanyOutputTarget.createdById',
  'CompanyOutputTarget.approvedById',
  // M21-4: người chốt, hủy chốt hiệu quả tháng và người sửa cấu hình thuế của hợp đồng — vết quản trị, giữ.
  'ProfitSnapshot.lockedById',
  'ProfitSnapshot.cancelledById',
  'ContractRevenueSetting.updatedById',
  // M21-6: người lập, trình, duyệt, ngừng dùng bộ số liệu tham khảo — vết duyệt, giữ (bộ không gắn tên công nhân, PL-17).
  'ProductivityReferenceSet.createdById',
  'ProductivityReferenceSet.submittedById',
  'ProductivityReferenceSet.approvedById',
  'ProductivityReferenceSet.stoppedById',
  // M21-7: người thêm hao hụt cho phép, người ghi kiểm kê hiện trường — vết quản trị, chứng từ kiểm kê, giữ.
  'MaterialLossAllowance.createdById',
  'SiteMaterialCount.createdById',
  // M21-8: người ghi, người xử lý ghi chú điều phối — vết điều hành, giữ.
  'ResourcePlanNote.createdById',
  'ResourcePlanNote.resolvedById',
  // M18-1: người lập chỉ tiêu tay, mẫu, bộ chỉ tiêu; người chốt, duyệt, nhập giá trị tay, điều chỉnh — vết quản trị, giữ.
  'KpiDefinition.createdById',
  'KpiTemplate.createdById',
  'KpiScorecard.createdById',
  'KpiScorecard.closedById',
  'KpiScorecard.approvedById',
  // M20-6b (docs/53 mục 3.3): người phòng nhân sự chỉ định đánh giá thay, người chỉ định (vết đánh giá, giữ).
  'KpiScorecard.managerDelegateById',
  'KpiScorecardLine.manualEnteredById',
  'KpiScorecardLine.adjustedById',
  // M12-13 (docs/58 mục A.3): người lập, giao, đóng kế hoạch kỳ và người phụ trách dòng — chứng từ quản trị, giữ.
  'PeriodPlan.createdById',
  'PeriodPlan.issuedById',
  'PeriodPlan.closedById',
  'PeriodPlanLine.responsibleUserId',
  // M25-1 (docs/58 mục B.3): người lưu bản chạy báo cáo dựng sẵn — vết lưu đối chiếu, giữ.
  'SavedReportRun.createdById',
  // M25-3 (docs/58 mục B.5): người xác nhận ghép dòng BOQ giao thầu ↔ nhận thầu — vết xác nhận, giữ.
  'SubcontractLineMapping.confirmedById',
  // M27-3: người cập nhật trạng thái theo bên và người sửa cấu hình bên được theo dõi — vết hồ sơ, giữ.
  'PartyStatus.updatedById',
  'ProjectPartySetting.updatedById',
  // M24-1 (docs/57 mục 3.1): người lập máy phân tích, camera, thời kỳ, vùng và người đặt lịch chụp — vết cấu hình, giữ.
  'CameraAnalyzer.createdById',
  'Camera.createdById',
  'CameraProjectPeriod.createdById',
  'CameraZone.createdById',
  'CameraSnapshotSchedule.updatedById',
  // M24-8 (docs/57 mục 4.9): người cập nhật hồ sơ pháp lý camera của dự án (PL-44, PL-70) — vết cấu hình, giữ.
  'CameraProjectLegal.updatedById',
  // M24-4 (docs/57 mục 3.3): người giải thích hoặc bỏ qua dòng đối chiếu camera — vết xử lý, giữ.
  'CameraReconciliation.explainedById',
  // CAM-2 (docs/75): người bấm "Đã nhận" cảnh báo camera — vết xử lý cảnh báo, giữ.
  'CameraEscalation.acknowledgedById',
  // M31-10 (docs/64 mục 3.7, 4.8; PL-17): người lập danh mục, người giữ công cụ, người giao/nhận/ký nhận phiếu cấp phát – thu hồi,
  // người gửi/nhận điều chuyển, người thực hiện biến động và biên bản hỏng – mất — chứng từ bàn giao tài sản, giữ.
  'ToolType.createdById',
  'ToolItem.createdById',
  'ToolItem.holderUserId',
  'ToolMovement.performedById',
  'ToolIssueSlip.createdById',
  'ToolIssueSlip.issuerUserId',
  'ToolIssueSlip.recipientUserId',
  'ToolIssueSlip.crewRepresentativeUserId',
  'ToolIssueSlip.signedById',
  'ToolTransfer.createdById',
  'ToolTransfer.senderUserId',
  'ToolTransfer.receiverUserId',
  'ToolIncidentReport.createdById',
  'ToolIncidentReport.confirmedById',
  'ToolIncidentReport.holderUserId',
  // M31-11 (docs/64 mục 3.7; PL-17): người kết thúc biên bản (tìm thấy, sửa xong, thanh lý), tổ kiểm kê, người trình – duyệt kiểm kê,
  // người ghi đếm và người ghi lần hiệu chuẩn — chứng từ tài sản, giữ.
  'ToolIncidentReport.closedById',
  'ToolStocktake.createdById',
  'ToolStocktake.submittedById',
  'ToolStocktake.approvedById',
  'ToolStocktakeLine.countedById',
  'ToolCalibration.createdById',
  // M29-1 (docs/62 mục 3.1, 3.2; PL-17): người tạo cuộc trò chuyện, thành viên, người gửi và người thu hồi.
  // M29-11: xóa theo yêu cầu thay NỘI DUNG tin đã gửi (trừ tin đã gắn căn cứ); dòng tin vẫn giữ nên họ tên không ẩn danh.
  'ChatConversation.createdById',
  'ChatMember.userId',
  'ChatMessage.senderId',
  'ChatMessage.recalledById',
  'ChatDataNoticeAck.userId',
  'ChatNotificationPref.userId',
  'ChatPushIntent.userId',
  // M29-4: người gây sự kiện kênh thời gian thực. Xóa theo yêu cầu là việc M29-11.
  'ChatRealtimeEvent.userId',
  // M29-8 (docs/62 mục 3.3, 4.6; PL-17): người gắn tin làm căn cứ. Bản ghi chỉ thêm. Xóa theo yêu cầu là việc M29-11.
  'ChatEvidenceLink.linkedById',
  // M29-9 (docs/62 mục 11; PL-17): người bắt đầu cuộc gọi và người được mời. Xóa theo yêu cầu là việc M29-11.
  'CallSession.startedById',
  'CallParticipant.userId',
  // M29-11 (docs/62 mục 3.4, 4.9; PL-75): người bật, người dừng ghi âm – ghi hình — vết của bản ghi đang lưu ở kho, giữ.
  'CallRecording.startedById',
  'CallRecording.stoppedById',
  // M20-4 (docs/53 mục 3.4, 4.9; PL-17): mẫu và kỳ báo cáo định kỳ, người nhận, nhận xét, tệp đính kèm — chứng từ quản trị, giữ.
  'ReportTemplate.createdById',
  'PeriodicReport.authorId',
  'PeriodicReport.viewedById',
  'PeriodicReport.returnedById',
  // M25-4 (docs/58 mục B.5; PL-17): người duyệt để gửi và người gửi báo cáo tuần.
  'PeriodicReport.approvedForSendById',
  'PeriodicReport.sentById',
  'PeriodicReportRecipient.userId',
  'PeriodicReportComment.authorId',
  'PeriodicReportFile.uploadedById',
  // M30-8 (docs/63 mục 3.4, 4.10; PL-17): chủ trì, thư ký, người tạo và người dự cuộc họp — chứng từ quản trị, giữ.
  'Meeting.createdById',
  'Meeting.chairId',
  'Meeting.secretaryId',
  'MeetingSeries.createdById',
  'MeetingSeries.chairId',
  'MeetingSeries.secretaryId',
  'MeetingAttendee.userId',
  'MeetingSeriesAttendee.userId',
  // M31-1 (docs/64 mục 3.1; PL-17): người lập loại thí nghiệm, mẫu, kế hoạch chất lượng và người duyệt kế hoạch — chứng từ quản lý chất lượng, giữ.
  'QualityTestType.createdById',
  'QualityPlanTemplate.createdById',
  'QualityPlan.createdById',
  'QualityPlan.approvedById',
  // M31-1b (docs/64 mục 3.1; PL-17): người trình kế hoạch, người đánh dấu đã đối chiếu tiêu chuẩn, tư vấn giám sát chấp thuận điểm dừng và người ghi nhận hộ — chứng từ chất lượng, giữ.
  'QualityPlan.submittedById',
  'QualityPlanTemplateLine.standardVerifiedById',
  'QualityHoldRelease.approverUserId',
  'QualityHoldRelease.recordedById',
  // M30-9 (docs/63 mục 3.4, 4.10; PL-17): người soạn, người phát hành, người được chỉ định phát hành biên bản và người thực hiện dòng kết luận — chứng từ quản trị, giữ.
  'MeetingMinutes.authorId',
  'MeetingMinutes.publishedById',
  'Meeting.minutesPublisherId',
  'MeetingAction.assigneeId',
  // M20-6c (docs/53 mục 3.3): người trình, người quyết định bảng thưởng KPI — chứng từ quản trị, giữ.
  'KpiBonusTable.createdById',
  'KpiBonusTable.decidedById',
  // M23-1 (docs/56 mục 3.1, 3.2, 3.3): tài khoản của người phụ trách an toàn (nhân sự chủ chốt — căn cứ PL-08), người lập, duyệt tài liệu an
  // toàn, người ghi nhận chấp thuận bên ngoài, người lập danh mục an toàn — chứng từ và vết, giữ.
  'KeyPersonnel.userId',
  'SafetyDocument.createdById',
  'SafetyDocument.approvedById',
  'SafetyDocumentAcceptance.recordedById',
  'SafetyTopic.createdById',
  'Hazard.createdById',
  'HazardousWorkType.createdById',
  // M23-2 (docs/56 mục 3.2): người lập, người chủ trì buổi họp đầu ca, người dùng dự họp — chứng từ an toàn, giữ.
  'SafetyBriefing.createdById',
  'SafetyBriefing.leaderUserId',
  'SafetyBriefingAttendee.userId',
  // M23-3 (docs/56 mục 3.3): người lập, duyệt, trả lại phân tích rủi ro; người lưu mẫu — chứng từ an toàn, giữ.
  'JobHazardAnalysis.createdById',
  'JobHazardAnalysis.approvedById',
  'JobHazardAnalysis.returnedById',
  'JhaTemplate.createdById',
  // M23-3b (docs/56 mục 3.3): người đề nghị, giám sát tại chỗ, cấp, từ chối, tạm dừng, mở lại, đóng, duyệt gia hạn giấy phép — chứng từ an toàn, giữ.
  'WorkPermit.createdById',
  'WorkPermit.supervisorUserId',
  'WorkPermit.issuedById',
  'WorkPermit.rejectedById',
  'WorkPermit.pausedById',
  'WorkPermit.reopenedById',
  'WorkPermit.closedById',
  'WorkPermitExtension.approvedById',
  // M23-4 (docs/56 mục 3.4): người lập mẫu kiểm tra, kế hoạch, người được giao, người kiểm tra, người cùng kiểm tra, người ghi chất thải,
  // quan trắc — chứng từ an toàn, giữ. (Người cùng kiểm tra là cột mảng, không đưa vào đây.)
  'ChecklistTemplate.createdById',
  'InspectionSchedule.createdById',
  'InspectionSchedule.assigneeUserId',
  'FieldInspection.createdById',
  'FieldInspection.inspectorId',
  // M31-2 (docs/64 mục 3.3): người lập, người lấy mẫu, người nhập và người kết luận kết quả thí nghiệm — hồ sơ chất lượng, giữ.
  'QualityTest.createdById',
  'QualityTest.samplerUserId',
  'QualityTestResult.enteredById',
  'QualityTestResult.concludedById',
  // M31-3 (docs/64 mục 3.4): người xử lý, người mở, người ghi phân tích, người ghi nhận chấp thuận NCR; người kiểm tra lại — hồ sơ chất lượng, giữ.
  'NonConformance.handlerUserId',
  'NonConformance.analysisById',
  'NonConformance.concessionRecordedById',
  'NonConformance.createdById',
  'NonConformanceVerification.verifiedById',
  // M31-8 (docs/64 mục 3.6): người lập, trình, duyệt bản đánh giá thầu phụ — hồ sơ quản trị nội bộ, giữ.
  // SX-3 (docs/73): biên bản bàn giao dở dang — người lập, trình, ghi nhận xác nhận của hai bên (chứng từ, giữ).
  'WipHandover.createdById',
  'WipHandover.submittedById',
  'WipHandover.fromConfirmedById',
  'WipHandover.toConfirmedById',
  'SubcontractorEvaluation.createdById',
  'SubcontractorEvaluation.submittedById',
  'SubcontractorEvaluation.approvedById',
  // M32-15b (docs/67 mục 11 điểm 3): đội trưởng lập, người quyết định đề nghị hoàn ứng của đội — chứng từ tài chính, giữ.
  'TeamReimbursement.createdById',
  'TeamReimbursement.decidedById',
  // M32-16 (docs/66 mục 7): người lập, người lưu gần nhất, người duyệt số liệu đầu kỳ của dự án — chứng từ tài chính, giữ.
  'ProjectOpeningBalance.createdById',
  'ProjectOpeningBalance.updatedById',
  'ProjectOpeningBalance.approvedById',
  'WasteRecord.createdById',
  'EnvironmentalMeasurement.createdById',
  // M23-5 (docs/56 mục 3.5, 3.8): người báo, tiếp nhận, hủy, đóng sự cố; người dùng là người liên quan; người ghi chi tiết nhạy cảm; tổ điều
  // tra (người lập, gửi, duyệt, trả lại); người ghi nghĩa vụ đã làm; người giao khắc phục; người ghi chú; người xác nhận quan sát — chứng từ an toàn, giữ.
  'SafetyEvent.reporterId',
  'SafetyEvent.receivedById',
  'SafetyEvent.cancelledById',
  'SafetyEvent.closedById',
  'SafetyEventPerson.userId',
  'SafetyEventSensitive.updatedById',
  'SafetyInvestigation.createdById',
  'SafetyInvestigation.submittedById',
  'SafetyInvestigation.approvedById',
  'SafetyInvestigation.returnedById',
  'SafetyEventObligation.doneById',
  'SafetyEventAction.createdById',
  'SafetyEventNote.authorId',
  'SafetyObservation.confirmedById',
  // M23-7: người nhập, sửa giờ công tay của chỉ số an toàn — chứng từ an toàn, giữ.
  'SafetyManhourEntry.createdById',
  'SafetyManhourEntry.updatedById',
  // M22-4: người lập, người xác nhận mục từ điển nghiệp vụ của trợ lý — chứng từ quản trị, giữ.
  'AssistantTerm.createdById',
  'AssistantTerm.confirmedById',
  // docs/70: chấm vào/ra, ghim bản vẽ, người nhập hóa đơn điện tử — chứng từ, giữ.
  'SiteCheckIn.userId',
  'SiteCheckIn.overrideById',
  // CC-QR-1 (docs/76): người lập cổng chấm công; lần đồng ý chụp ảnh khuôn mặt — giữ làm căn cứ.
  'SiteGateCode.createdById',
  'FacePhotoConsent.userId',
  'DrawingPin.createdById',
  'DrawingPin.assigneeUserId',
  // SX-8 (docs/73): người ghi chú, đánh dấu trên bản vẽ — chứng từ, giữ. Không sửa tệp PDF.
  'DrawingMarkup.createdById',
  'InboundEInvoice.createdById',
  // docs/72 (PL-17, CHUA-DOI-CHIEU): người lưu kế hoạch vốn năm, mốc cơ quan, chuyển tiếp luật,
  // sổ tay nghiệm thu, bộ hồ sơ gia hạn và gợi ý việc mưa — vết kiểm soát, giữ.
  'PublicCapitalPlan.updatedById',
  'AgencyPaymentMark.updatedById',
  'LawTransition.updatedById',
  'AcceptanceHandbookRule.updatedById',
  'ExtensionBundle.createdById',
  'RainWorkMark.updatedById',
  // docs/71: người xuất PDF để ký, người tải mô hình, người ghim, người gắn tiến độ, người tải ảnh 360 — chứng từ, giữ.
  'SignedPdf.createdById',
  'BimModel.createdById',
  // VC-1c (docs/74): người ghi nhận duyệt, người chia sẻ phiên bản mô hình — vết của vòng đời thông tin, giữ.
  'BimModel.recordedById',
  'BimModel.sharedById',
  // VC-1d: người chia sẻ tài liệu hồ sơ thiết kế để xem xét — vết của vòng đời thông tin, giữ.
  'ProjectDocument.sharedById',
  'BimPin.createdById',
  'BimPin.assigneeUserId',
  'BimElementTask.createdById',
  // VC-7 (docs/74): người chạy lượt kiểm xung đột mô hình IFC và người đánh dấu bỏ qua mục xung đột — vết kỹ thuật, giữ.
  'BimClashRun.createdById',
  'BimClashItem.ignoredById',
  // AI-3 (docs/75): người bấm Gợi ý loại lỗi — vết dùng chức năng AI (PL-17), giữ.
  'PhotoLabelSuggestion.createdById',
  'SitePhoto360.createdById',
  // docs/73 SX-2: người ghim điểm chụp cố định — chứng từ hiện trường, giữ.
  'CapturePoint360.createdById',
  // SX-1 (docs/73): người tạo ghim và người được giao khắc phục lỗi trên ảnh 360 — chứng từ, giữ.
  'SitePhoto360Pin.createdById',
  'SitePhoto360Pin.assigneeUserId',
  // SX-5 (docs/73): người lập album, thêm ảnh; tài khoản ngoài được chia sẻ, người chia sẻ, người thu hồi — vết đưa ảnh ra ngoài, giữ.
  'PhotoAlbum.createdById',
  'PhotoAlbumItem.addedById',
  'PhotoAlbumShare.userId',
  'PhotoAlbumShare.sharedById',
  'PhotoAlbumShare.revokedById',
  // docs/73 SX-4: người lập tem vị trí và người gắn mục — chứng từ hiện trường, giữ.
  'LocationTag.createdById',
  'LocationTagLink.createdById',
  // SX-10 (docs/73): người lập, gửi, xác nhận báo cáo tuần nhanh — chứng từ tiến độ hiện trường, giữ.
  'WeeklyQuickReport.authorId',
  'WeeklyQuickReport.submittedById',
  'WeeklyQuickReport.confirmedById',
  // docs/73 SX-7: người lập định nghĩa, phiên bản biểu mẫu nội bộ và người lập, sửa bản ghi — chứng từ nội bộ, giữ.
  'InternalForm.createdById',
  'InternalFormVersion.createdById',
  'InternalFormEntry.createdById',
  'InternalFormEntry.updatedById',
  // SX-11 (docs/73): người lập đợt bay flycam và tải ảnh toàn tuyến — chứng từ hiện trường, giữ.
  'DroneSurveyBatch.createdById',
  'DronePhoto.createdById',
  // SX-7b: người trình, người duyệt bản ghi biểu mẫu nội bộ — chứng từ duyệt, giữ.
  'InternalFormEntry.submittedById',
  'InternalFormEntry.approvedById',
];

/** Cột trỏ tới người dùng mà dòng dữ liệu bị XÓA khi xử lý yêu cầu xóa. */
export const USER_REFERENCES_DELETED: readonly string[] = [
  'RoleAssignment.userId', 'PermissionGrant.userId', 'ReminderNotification.userId', 'UserTablePreference.userId', 'ProjectFollower.userId',
  // M28-5 (docs/61 mục 3.6): bản vẽ nào mình theo dõi là lựa chọn cá nhân nên xóa khi có yêu cầu.
  'DrawingWatcher.userId',
  // M29-5: đăng ký đẩy và lần đã gửi xóa hết khi có yêu cầu (docs/62 mục 4.9).
  'PushSubscription.userId', 'ChatPushDelivery.userId',
  // M22-1 (docs/55 mục 3.1): trạng thái của người xem với việc cần xử lý ở trung tâm điều hành (đã xem, ẩn tạm, đã giao) — xóa hết.
  'AttentionItemState.userId',
  // M22-2 (docs/55 mục 3.1, 4.4): bản tin sáng và lựa chọn nhận bản tin của người đó — xóa hết.
  'DailyBrief.userId', 'DailyBriefSubscription.userId',
  // M22-4 (docs/55 mục 3.2): phiên hỏi đáp của trợ lý (lượt xóa theo phiên) — xóa hết.
  'AssistantConversation.userId',
  // M30-11 (docs/63 mục 4.10): đường dẫn lịch riêng — xóa hết.
  'CalendarFeedToken.userId',
  // M28-7 (docs/61 mục 4.11): nhật ký tìm hồ sơ của người đó xóa được.
  'DocumentSearchLog.userId',
  // AI-1 (docs/75): vết hỏi đáp tiêu chuẩn của người đó xóa được (như nhật ký tìm hồ sơ).
  'TechnicalStandardQuery.userId',
  // M33-1 (docs/68): phiếu góp ý người đó gửi và tin người đó viết trong phiếu góp ý — xóa hết, kèm tệp.
  'Feedback.reporterId', 'FeedbackMessage.authorId',
  // docs/70: lựa chọn kênh nhắc và nhật ký gửi của người đó — xóa hết.
  'NotificationOptIn.userId', 'NotificationDelivery.userId',
  // VC-4 (docs/74): cài đặt xác thực hai lớp (email nhận mã, khóa TOTP, mã khôi phục) và lượt hỏi mã — xóa hết.
  'UserTwoFactor.userId', 'TwoFactorChallenge.userId',
  // VC-4c (docs/74 mục VC-4c): máy đã ghi nhớ — xóa hết.
  'TrustedDevice.userId',
];

/** Cột trỏ tới người dùng trong các sổ CHỈ THÊM: giữ, báo riêng (không làm căn cứ giữ họ tên). */
export const USER_REFERENCES_APPEND_ONLY: readonly string[] = ['AccessLog.userId', 'PersonalDataRequest.handledById'];

/** Cột có tên giống mã người dùng nhưng không phải. */
export const NOT_USER_REFERENCES: Readonly<Record<string, string>> = {
  'Invoice.replacedById': 'Mã hóa đơn thay thế, không phải người dùng.',
  'ProjectDocument.replacedById': 'Mã tài liệu kho hồ sơ thay thế (M28-2), không phải người dùng.',
  'WeighTicket.usedById': 'Mã vé giao hoặc chuyến xe đã gắn phiếu cân (M16-2), không phải người dùng.',
  'PeriodPlan.supersededById': 'Mã phiên bản kế hoạch kỳ thay thế (M12-13), không phải người dùng.',
};

/** Phần lý lịch của nhân sự chủ chốt bị xóa khi có yêu cầu (nhóm NHAN_SU_LY_LICH). */
export const KEY_PERSONNEL_ERASED_FIELDS = ['education', 'major', 'experienceMonths', 'pastProjects'] as const;

export const ERASED_USER_NAME = 'Người dùng đã xóa dữ liệu theo yêu cầu';

/** "Bảng.cột" → [tên thuộc tính của Prisma client, cột]. */
export function splitReference(reference: string): { model: string; delegate: string; field: string } {
  const [model, field] = reference.split('.');
  return { model, delegate: model.charAt(0).toLowerCase() + model.slice(1), field };
}

export interface ReferenceCount {
  bang: string;
  truong: string;
  soDong: number;
}

/** Họ tên, tên đăng nhập có được ẩn danh không: chỉ khi người này không còn gắn với chứng từ, vết thao tác nào đang được giữ. */
export function mayAnonymizeUser(retained: readonly ReferenceCount[]): boolean {
  return retained.every((r) => r.soDong === 0);
}

/** Nhãn không định danh của chủ thể để ghi sổ và hiển thị (không dùng họ tên). */
export function subjectLabel(kind: Exclude<SubjectKind, 'NGUOI_KHAC' | 'NHAN_VIEN'>, id: string): string {
  return `${kind === 'NGUOI_DUNG' ? 'Người dùng' : 'Nhân sự chủ chốt'} #${id.slice(0, 8)}`;
}
