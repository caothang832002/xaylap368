import assert from 'node:assert/strict';
import { FILE_ONLY_REPLY_BODY, REPLY_GRANT_MISSING, newReplyUploadId, replyDraftBody, replySendError } from './replyDraft';

assert.equal(replyDraftBody('  ', 0, false), null);
assert.equal(replyDraftBody('  Đã xem.  ', 0, false), 'Đã xem.');
assert.equal(replyDraftBody('', 2, false), FILE_ONLY_REPLY_BODY);
assert.equal(replyDraftBody('Kèm ảnh', 1, false), 'Kèm ảnh');
assert.equal(replyDraftBody('', 3, true), null);
assert.equal(replyDraftBody('Nội bộ', 3, true), 'Nội bộ');

assert.equal(
  replySendError(new Error('Phiếu đã đóng. Chỉ đội hỗ trợ mới đính kèm thêm tệp.')),
  'Phiếu đã đóng. Chỉ đội hỗ trợ mới đính kèm thêm tệp.'
);
assert.equal(
  replySendError(new Error('FirebaseError: Phiếu đã đóng. Chỉ đội hỗ trợ mới đính kèm thêm tệp.')),
  'Phiếu đã đóng. Chỉ đội hỗ trợ mới đính kèm thêm tệp.'
);
assert.equal(
  replySendError(new Error('Chỉ nhận ảnh (png, jpg, webp, heic) và video (mp4, webm, mov).')),
  'Chỉ nhận ảnh (png, jpg, webp, heic) và video (mp4, webm, mov).'
);
assert.equal(
  replySendError(new Error('Chưa bật dịch vụ cấp quyền tải tệp. Phiếu vẫn được lưu, nhưng chưa đính kèm được file. Hãy báo đội ngũ triển khai MIG.')),
  REPLY_GRANT_MISSING
);
assert.equal(replySendError(new Error('Firebase Storage: permission denied')), 'Không gửi được tin nhắn hoặc tệp đính kèm. Hãy thử lại.');
assert.equal(newReplyUploadId(() => 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'), 'aaaaaaaabbbbccccddddeeeeeeeeeeee');
assert.notEqual(newReplyUploadId(() => '11111111-2222-3333-4444-555555555555'), 'pendingfileid');
assert.equal(replySendError('x'), 'Không gửi được tin nhắn hoặc tệp đính kèm. Hãy thử lại.');

console.log('replyDraft.test.ts: passed');
