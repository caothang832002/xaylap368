// M29-9 (docs/62 mục 4.7, 8): cổng nhà cung cấp cuộc gọi. Phần mềm không gắn chặt một hãng.
export interface JoinTokenInput {
  phienId: string;
  phong: string;
  danhTinh: string;
  tenHienThi: string;
  ttlSeconds: number;
  nowMs: number;
}

export type RecordingKind = 'AM_THANH' | 'HINH_VA_TIENG';

export interface RecordingOutput {
  tep: Buffer;
  tenTep: string;
  loaiTep: string;
}

export interface RoomInput {
  phong: string;
  soNguoiToiDa: number;
}

/** Quyền vào phòng: nói và nghe. Không gửi họ tên. */
export interface CallMediaGrant {
  roomJoin: true;
  canPublish: true;
  canSubscribe: true;
}

export interface CallProvider {
  createRoom(input: RoomInput): Promise<void>;
  issueJoinToken(input: JoinTokenInput): Promise<{ ma: string; hetHanLuc: Date; quyen: CallMediaGrant }>;
  endRoom(phong: string): Promise<void>;
  /** M29-11: chỉ gọi SAU khi đã báo mọi người trong cuộc (tin hệ thống, sự kiện). */
  startRecording(phong: string, loai?: RecordingKind): Promise<{ ma: string }>;
  /**
   * M29-11: dừng ghi. Trả tệp ngay khi nhà cung cấp có sẵn (bộ giả lập); `null` khi tệp tới sau
   * (LiveKit Egress ghi ra kho của máy chủ gọi — lấy tệp về là phần hạ tầng, docs/62 mục 8).
   */
  stopRecording(ma: string, loai?: RecordingKind): Promise<RecordingOutput | null>;
  verifyWebhook(raw: Buffer, authorization: string | undefined): Promise<boolean>;
  /**
   * M29-10: kiểm tra nối được máy chủ gọi hay không.
   * `thieu-dia-chi` và `thieu-khoa` phải trả về mà không mở mạng.
   */
  ping(): Promise<'on' | 'thieu-dia-chi' | 'thieu-khoa'>;
}

export const PUBLISH_AND_SUBSCRIBE: CallMediaGrant = { roomJoin: true, canPublish: true, canSubscribe: true };
