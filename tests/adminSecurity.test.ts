import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adminAuthService,
  createAdminAuthService,
  maskMobileNumber,
  validateAuthApiBaseUrl,
  validateMobileNumber,
  validatePasswordStrength,
} from '../src/services/adminAuthService.ts';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function createTestAuthBackendFetch() {
  let serverPassword = 'OldPassword@123';
  let serverMobile = '';
  const authorizedAdminIds = new Set(['USR-ADMIN']);
  const calledUrls: string[] = [];

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    calledUrls.push(url);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, string>) : {};

    if (!authorizedAdminIds.has(body.adminId)) {
      return jsonResponse(403, {
        ok: false,
        code: 'UNAUTHORIZED',
        message: 'Administrator permission required on server.',
      });
    }

    if (url.endsWith('/admin/password/update')) {
      if (body.currentPassword !== serverPassword) {
        return jsonResponse(401, {
          ok: false,
          code: 'INVALID_CREDENTIALS',
          message: 'Current admin password is incorrect.',
        });
      }
      serverPassword = body.newPassword;
      return jsonResponse(200, {
        ok: true,
        message: 'Admin password updated securely.',
        updatedAt: '2026-12-24T11:00:00.000Z',
      });
    }

    if (url.endsWith('/admin/mobile/update')) {
      if (body.currentPassword !== serverPassword) {
        return jsonResponse(401, {
          ok: false,
          code: 'INVALID_CREDENTIALS',
          message: 'Current admin password is incorrect.',
        });
      }
      serverMobile = body.newMobile;
      return jsonResponse(200, {
        ok: true,
        normalizedMobile: serverMobile,
        maskedMobile: maskMobileNumber(serverMobile),
        message: `Registered mobile updated to ${maskMobileNumber(serverMobile)}.`,
        updatedAt: '2026-12-24T11:05:00.000Z',
      });
    }

    return jsonResponse(404, { ok: false, message: 'Endpoint not found.' });
  };

  return {
    fetchImpl,
    calledUrls,
    getServerState: () => ({ serverPassword, serverMobile }),
  };
}

test('Missing backend configuration and non-HTTPS URLs are rejected cleanly', async () => {
  assert.equal(adminAuthService.isBackendConfigured, false);

  const missingPwRes = await adminAuthService.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newPassword: 'StrongPass@2026',
  });
  assert.equal(missingPwRes.ok, false);
  assert.equal(missingPwRes.code, 'BACKEND_NOT_CONNECTED');
  assert.match(missingPwRes.message, /VITE_AUTH_API_BASE_URL/i);

  const missingMobRes = await adminAuthService.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newMobile: '9876544321',
  });
  assert.equal(missingMobRes.ok, false);
  assert.equal(missingMobRes.code, 'BACKEND_NOT_CONNECTED');

  const httpCheck = validateAuthApiBaseUrl('http://auth.starenterprises.in');
  assert.equal(httpCheck.validHttps, false);
  assert.equal(httpCheck.errorCode, 'INSECURE_TRANSPORT');

  const malformedCheck = validateAuthApiBaseUrl('not-a-url');
  assert.equal(malformedCheck.validHttps, false);
  assert.equal(malformedCheck.errorCode, 'INSECURE_TRANSPORT');

  const insecureService = createAdminAuthService({
    baseUrl: 'http://insecure.starenterprises.in/api',
  });
  const insecureRes = await insecureService.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newPassword: 'StrongPass@2026',
  });
  assert.equal(insecureRes.ok, false);
  assert.equal(insecureRes.code, 'INSECURE_TRANSPORT');
});

test('Validation helpers enforce strong passwords, 10-digit mobile numbers, and ******4321 masking', () => {
  assert.equal(maskMobileNumber('9876544321'), '******4321');
  assert.equal(maskMobileNumber('+91 98765 44321'), '******4321');
  assert.equal(maskMobileNumber(''), 'Not registered');

  assert.equal(validateMobileNumber('98765').valid, false);
  assert.equal(validateMobileNumber('+91 9876544321').normalized, '9876544321');

  assert.equal(validatePasswordStrength('short').valid, false);
  assert.equal(validatePasswordStrength('alllowercase1!').valid, false);
  assert.equal(validatePasswordStrength('ValidPass@2026').valid, true);
});

test('Change admin password and registered mobile require valid HTTPS backend, current password, and Admin role', async () => {
  const backend = createTestAuthBackendFetch();
  const api = createAdminAuthService({
    baseUrl: 'https://auth.starenterprises.in/api/',
    fetchImpl: backend.fetchImpl,
  });

  assert.equal(api.isBackendConfigured, true);
  assert.equal(api.configuredBaseUrl, 'https://auth.starenterprises.in/api');

  // Empty adminId blocked
  const emptyAdmin = await api.updateAdminPassword({
    adminId: '',
    currentPassword: 'OldPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(emptyAdmin.ok, false);
  assert.equal(emptyAdmin.code, 'UNAUTHORIZED');

  // Non-admin user rejected by server
  const staffAttempt = await api.updateAdminMobileNumber({
    adminId: 'USR-STAFF-1',
    currentPassword: 'OldPassword@123',
    newMobile: '9876544321',
  });
  assert.equal(staffAttempt.ok, false);
  assert.equal(staffAttempt.code, 'UNAUTHORIZED');
  assert.equal(backend.getServerState().serverMobile, '');

  // Wrong current password rejected; mobile and password stay unchanged
  const wrongPwForMobile = await api.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'WrongPassword@123',
    newMobile: '9876544321',
  });
  assert.equal(wrongPwForMobile.ok, false);
  assert.equal(wrongPwForMobile.code, 'INVALID_CREDENTIALS');
  assert.equal(backend.getServerState().serverMobile, '');

  const wrongPwForChange = await api.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'WrongPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(wrongPwForChange.ok, false);
  assert.equal(wrongPwForChange.code, 'INVALID_CREDENTIALS');
  assert.equal(backend.getServerState().serverPassword, 'OldPassword@123');

  // Valid current password updates mobile
  const okMobile = await api.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newMobile: '9876544321',
  });
  assert.equal(okMobile.ok, true);
  assert.equal(okMobile.verifiedByServer, true);
  assert.equal(okMobile.normalizedMobile, '9876544321');
  assert.equal(okMobile.maskedMobile, '******4321');
  assert.equal(backend.getServerState().serverMobile, '9876544321');

  // Valid current password updates admin password
  const okPw = await api.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(okPw.ok, true);
  assert.equal(backend.getServerState().serverPassword, 'NewStrong@2026');

  // Old password no longer works; new password works
  const oldPwRejected = await api.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newMobile: '9123456789',
  });
  assert.equal(oldPwRejected.ok, false);
  assert.equal(oldPwRejected.code, 'INVALID_CREDENTIALS');

  const newPwAccepted = await api.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'NewStrong@2026',
    newMobile: '9123456789',
  });
  assert.equal(newPwAccepted.ok, true);
  assert.equal(backend.getServerState().serverMobile, '9123456789');

  assert.equal(
    backend.calledUrls.every((u) => u.startsWith('https://auth.starenterprises.in/api/admin/')),
    true
  );
});

test('Backend unavailable, 500 error, 429 rate limit, and network errors return clear errors without faking success', async () => {
  const api500 = createAdminAuthService({
    baseUrl: 'https://auth.starenterprises.in/api',
    fetchImpl: async () => jsonResponse(500, { ok: false, message: 'Auth provider unavailable.' }),
  });
  const res500 = await api500.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(res500.ok, false);
  assert.equal(res500.message, 'Auth provider unavailable.');

  const api429 = createAdminAuthService({
    baseUrl: 'https://auth.starenterprises.in/api',
    fetchImpl: async () => jsonResponse(429, { ok: false, message: 'Too many requests.' }),
  });
  const res429 = await api429.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newMobile: '9876544321',
  });
  assert.equal(res429.ok, false);
  assert.equal(res429.code, 'RATE_LIMITED');

  const apiNetErr = createAdminAuthService({
    baseUrl: 'https://auth.starenterprises.in/api',
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  const resNet = await apiNetErr.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newMobile: '9876544321',
  });
  assert.equal(resNet.ok, false);
  assert.equal(resNet.code, 'NETWORK_ERROR');
});
