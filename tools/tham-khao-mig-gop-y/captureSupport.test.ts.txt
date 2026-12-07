import assert from 'node:assert/strict';
import {
  canOfferDisplayCapture,
  contentTypeForUpload,
  isAllowedSupportFile,
  isIosOrIpadOs,
  mapCaptureError,
  type CaptureEnvironment,
} from './captureSupport';

const base = (patch: Partial<CaptureEnvironment>): CaptureEnvironment => ({
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36',
  platform: 'MacIntel',
  maxTouchPoints: 0,
  hasGetDisplayMedia: true,
  ...patch,
});

assert.equal(
  isIosOrIpadOs(
    base({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    })
  ),
  true
);
assert.equal(
  canOfferDisplayCapture(
    base({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
    })
  ),
  false
);
assert.equal(
  canOfferDisplayCapture(
    base({
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
      platform: 'iPad',
    })
  ),
  false
);
assert.equal(canOfferDisplayCapture(base({ platform: 'MacIntel', maxTouchPoints: 5 })), false);
assert.equal(canOfferDisplayCapture(base({ platform: 'MacIntel', maxTouchPoints: 0 })), true);
assert.equal(canOfferDisplayCapture(base({ hasGetDisplayMedia: false })), false);
assert.equal(
  canOfferDisplayCapture(
    base({
      userAgent: 'Mozilla/5.0 (Android 14; Mobile; rv:126.0) Gecko/126.0 Firefox/126.0',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
    })
  ),
  false
);
assert.equal(
  canOfferDisplayCapture(
    base({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
    })
  ),
  true
);

const denied = mapCaptureError({ name: 'NotAllowedError', message: 'The request is not allowed by the user agent or the platform in the current context, possibly because the user denied permission.' });
assert.equal(denied, 'Bạn đã từ chối hoặc trình duyệt không cho phép chụp/quay màn hình.');
assert.equal(denied?.includes('user agent'), false);
assert.equal(mapCaptureError({ name: 'NotSupportedError', message: 'Not supported' })?.includes('không hỗ trợ'), true);
assert.equal(mapCaptureError({ name: 'AbortError', message: 'The user aborted a request.' }), null);
const generic = mapCaptureError(new Error('Something went wrong in getDisplayMedia'));
assert.equal(generic?.includes('Something went wrong'), false);
assert.match(generic || '', /Không chụp hoặc quay được màn hình/);

assert.equal(isAllowedSupportFile({ name: 'IMG_1.HEIC', type: '' }), true);
assert.equal(isAllowedSupportFile({ name: 'clip.mov', type: 'video/quicktime' }), true);
assert.equal(isAllowedSupportFile({ name: 'photo.heif', type: 'image/heif' }), true);
assert.equal(isAllowedSupportFile({ name: 'notes.txt', type: 'text/plain' }), false);
assert.equal(contentTypeForUpload({ name: 'IMG.HEIC', type: '' }), 'image/heic');
assert.equal(contentTypeForUpload({ name: 'screen.mov', type: '' }), 'video/quicktime');
assert.equal(contentTypeForUpload({ name: 'a.jpg', type: 'image/jpg' }), 'image/jpeg');

console.log('captureSupport.test.ts: all assertions passed');
