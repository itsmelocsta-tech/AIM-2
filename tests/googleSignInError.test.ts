import { expect, it } from 'vitest';
import { googleSignInError } from '../src/services/googleSignInError';
it('identifies Firebase authorized-domain and popup/storage failures without exposing raw messages', () => {
  expect(googleSignInError({code:'auth/unauthorized-domain',message:'private data'})).toContain('auth/unauthorized-domain');
  expect(googleSignInError({code:'auth/popup-blocked'})).toContain('Safari or Chrome');
  expect(googleSignInError({code:'auth/web-storage-unsupported'})).toContain('existing email');
  expect(googleSignInError({code:'auth/unauthorized-domain',message:'private data'})).not.toContain('private data');
  expect(googleSignInError({code:'private data'})).not.toContain('private data');
});
