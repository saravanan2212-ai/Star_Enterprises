import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { checkSupabaseAuthReachable, getSupabaseEnvConfig } from '../src/lib/supabaseClient.ts';
import { createSupabaseAdminAuthService } from '../src/services/supabaseAdminAuth.ts';

test('Supabase env config validates VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY', () => {
  const missing = getSupabaseEnvConfig({ url: '', anonKey: '' });
  assert.equal(missing.configured, false);
  assert.match(missing.error ?? '', /VITE_SUPABASE_URL/i);

  const badUrl = getSupabaseEnvConfig({ url: 'not-a-url', anonKey: 'anon-key' });
  assert.equal(badUrl.configured, false);
  assert.match(badUrl.error ?? '', /Invalid VITE_SUPABASE_URL/i);

  const valid = getSupabaseEnvConfig({
    url: 'https://demo-proj.supabase.co/',
    anonKey: 'sb_publishable_demo_key',
  });
  assert.equal(valid.configured, true);
  assert.equal(valid.url, 'https://demo-proj.supabase.co');
  assert.equal(valid.anonKey, 'sb_publishable_demo_key');
});

test('Supabase Admin Auth bridge enforces current password, Admin permission, and rejects fake updates when unconfigured', async () => {
  const unconfigured = createSupabaseAdminAuthService({
    isConfigured: false,
    async getAuthenticatedUser() {
      return null;
    },
    async verifyCurrentPassword() {
      return { ok: false };
    },
    async updatePassword() {
      return { ok: false };
    },
    async updateAdminMobileRpc() {
      return { ok: false };
    },
  });

  const noBackendRes = await unconfigured.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(noBackendRes.ok, false);
  assert.equal(noBackendRes.code, 'BACKEND_NOT_CONNECTED');

  let currentServerPassword = 'OldPassword@123';
  let currentServerMobile = '';

  const liveBridge = createSupabaseAdminAuthService({
    isConfigured: true,
    async getAuthenticatedUser() {
      return { userId: 'auth-uuid-1', email: 'admin@starenterprises.in' };
    },
    async verifyCurrentPassword(_email, password) {
      return password === currentServerPassword
        ? { ok: true }
        : { ok: false, message: 'Invalid login credentials' };
    },
    async updatePassword(newPassword) {
      currentServerPassword = newPassword;
      return { ok: true };
    },
    async updateAdminMobileRpc(normalizedMobile) {
      currentServerMobile = normalizedMobile;
      return {
        ok: true,
        normalizedMobile,
        maskedMobile: `******${normalizedMobile.slice(-4)}`,
        updatedAt: '2026-12-24T12:00:00.000Z',
      };
    },
  });

  // Wrong password fails
  const wrongPw = await liveBridge.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'WrongPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(wrongPw.ok, false);
  assert.equal(wrongPw.code, 'INVALID_CREDENTIALS');
  assert.equal(currentServerPassword, 'OldPassword@123');

  // Correct password updates Supabase Auth password
  const okPw = await liveBridge.updateAdminPassword({
    adminId: 'USR-ADMIN',
    currentPassword: 'OldPassword@123',
    newPassword: 'NewStrong@2026',
  });
  assert.equal(okPw.ok, true);
  assert.equal(currentServerPassword, 'NewStrong@2026');

  // Mobile update validates new password & runs RPC
  const okMob = await liveBridge.updateAdminMobileNumber({
    adminId: 'USR-ADMIN',
    currentPassword: 'NewStrong@2026',
    newMobile: '9876544321',
  });
  assert.equal(okMob.ok, true);
  assert.equal(okMob.verifiedByServer, true);
  assert.equal(okMob.normalizedMobile, '9876544321');
  assert.equal(okMob.maskedMobile, '******4321');
  assert.equal(currentServerMobile, '9876544321');
});

test('SQL migrations lock down SECURITY DEFINER RPCs to authenticated users and harden first-admin bootstrap', () => {
  const schemaSql = fs.readFileSync(
    path.resolve('supabase/migrations/001_initial_schema.sql'),
    'utf8'
  );
  const rpcSql = fs.readFileSync(
    path.resolve('supabase/migrations/002_rpc_transactions.sql'),
    'utf8'
  );

  // RLS helper functions restricted to authenticated role
  for (const fn of [
    'public.current_business_id()',
    'public.is_current_business_admin()',
    'public.has_business_permission(text)',
  ]) {
    assert.ok(schemaSql.includes(`REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC, anon;`));
    assert.ok(schemaSql.includes(`GRANT EXECUTE ON FUNCTION ${fn} TO authenticated;`));
  }

  // Operational RPCs restricted to authenticated role (never anon or PUBLIC)
  for (const rpcSig of [
    'public.rpc_resolve_login_email(text)',
    'public.rpc_bootstrap_business(text, text, text)',
    'public.rpc_create_invoice(jsonb)',
    'public.rpc_reverse_invoice(text, text)',
    'public.rpc_record_payment(text, numeric, date, text, text, text)',
    'public.rpc_reverse_payment(text, text)',
    'public.rpc_perform_stock_movement(text[], text, text, text, text)',
    'public.rpc_update_admin_mobile(text)',
    'public.rpc_import_local_migration(jsonb)',
  ]) {
    assert.ok(rpcSql.includes(`REVOKE ALL ON FUNCTION ${rpcSig} FROM PUBLIC, anon;`));
    assert.ok(rpcSql.includes(`GRANT EXECUTE ON FUNCTION ${rpcSig} TO authenticated;`));
  }

  // rpc_resolve_login_email requires authenticated business context
  assert.ok(rpcSql.includes('WHERE auth.uid() IS NOT NULL'));
  assert.ok(rpcSql.includes('AND business_id = public.current_business_id()'));

  // rpc_bootstrap_business prevents race and unauthorized first-admin takeover
  assert.ok(rpcSql.includes("pg_advisory_xact_lock(hashtext('star_enterprises_bootstrap'))"));
  assert.ok(rpcSql.includes('email_confirmed_at IS NULL'));
  assert.ok(rpcSql.includes('v_confirmed_count > 1'));
});

test('Supabase Auth health check catches unreachable/NXDOMAIN URLs cleanly without leaking secrets', async () => {
  const unreachable = await checkSupabaseAuthReachable({
    url: 'https://invalid-project-ref.supabase.co',
    anonKey: 'sb_publishable_secret_value_should_never_leak',
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.equal(unreachable.reachable, false);
  assert.match(unreachable.error ?? '', /Cannot reach Supabase server/i);
  assert.equal(unreachable.error?.includes('sb_publishable_secret_value_should_never_leak'), false);

  const healthy = await checkSupabaseAuthReachable({
    url: 'https://active-project-ref.supabase.co',
    anonKey: 'sb_publishable_key',
    fetchImpl: async () => new Response('{"name":"GoTrue"}', { status: 200 }),
  });
  assert.equal(healthy.reachable, true);
  assert.equal(healthy.status, 200);
});
