import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REFRESH_COOKIE, ROTATION_GRACE_MS, hashToken } from '../../src/auth/refresh-tokens.js';
import { createHarness, hasInfra, type Harness } from './setup.js';

const password = 'mat-khau-du-dai-123';
const HEADER = { 'X-Requested-With': 'cloudjudge' };

function cookieOf(res: request.Response): { value: string; raw: string } | undefined {
  const list = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const raw = list.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  if (!raw) return undefined;
  return { raw, value: decodeURIComponent(raw.slice(REFRESH_COOKIE.length + 1).split(';')[0]!) };
}

describe.skipIf(!hasInfra)('refresh token (cookie HttpOnly, xoay vòng, thu hồi)', () => {
  let h: Harness;
  let n = 0;

  const login = async (email: string) => {
    const res = await request(h.app).post('/api/v1/auth/login').send({ email, password }).expect(200);
    return { res, cookie: cookieOf(res)!, access: res.body.accessToken as string };
  };
  const refresh = (cookie?: string, headers: Record<string, string> = HEADER) => {
    const req = request(h.app).post('/api/v1/auth/refresh').set(headers);
    return cookie === undefined ? req : req.set('Cookie', `${REFRESH_COOKIE}=${encodeURIComponent(cookie)}`);
  };
  const newUser = async (role = 'student') => {
    const email = `rf${++n}@example.edu`;
    await request(h.app).post('/api/v1/auth/register').send({ email, password, fullName: 'Refresh' }).expect(201);
    if (role !== 'student') await h.pool.query('UPDATE users SET role = $2 WHERE email = $1', [email, role]);
    return email;
  };

  beforeAll(async () => {
    h = await createHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('đăng nhập đặt cookie HttpOnly, SameSite=Strict, giới hạn đường dẫn, có thời hạn; token không nằm trong body', async () => {
    const { res, cookie } = await login(await newUser());
    expect(cookie.raw).toMatch(/HttpOnly/i);
    expect(cookie.raw).toMatch(/SameSite=Strict/i);
    expect(cookie.raw).toMatch(/Path=\/api\/v1\/auth/);
    expect(cookie.raw).toMatch(/Max-Age=\d+/);
    expect(JSON.stringify(res.body)).not.toContain(cookie.value);
  });

  it('CSDL chỉ lưu băm của refresh token, không lưu token gốc', async () => {
    const { cookie } = await login(await newUser());
    const { rows } = await h.pool.query(`SELECT token_hash FROM refresh_tokens WHERE token_hash = $1`, [hashToken(cookie.value)]);
    expect(rows).toHaveLength(1);
    expect(await h.pool.query(`SELECT 1 FROM refresh_tokens WHERE token_hash = $1`, [cookie.value])).toHaveProperty('rowCount', 0);
  });

  it('làm mới: access token mới dùng được, cookie được xoay vòng (giá trị mới, cái cũ hết hiệu lực sau ân hạn)', async () => {
    const { cookie } = await login(await newUser());
    const res = await refresh(cookie.value).expect(200);
    const next = cookieOf(res)!;
    expect(next.value).not.toBe(cookie.value);
    const me = await request(h.app).get('/api/v1/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(res.body.user.email).toMatch(/@example\.edu$/);
    await refresh(next.value).expect(200); // cookie mới tiếp tục dùng được
  });

  it('không có header X-Requested-With -> 400 (chống CSRF), cookie không bị tiêu thụ', async () => {
    const { cookie } = await login(await newUser());
    await refresh(cookie.value, {}).expect(400);
    await refresh(cookie.value).expect(200);
  });

  it('thiếu cookie / cookie rác -> 401', async () => {
    await refresh(undefined).expect(401);
    await refresh('khong-phai-token').expect(401);
  });

  it('dùng lại token đã xoay vòng ngay lập tức (hai tab đua nhau) -> 401 nhưng KHÔNG thu hồi cả phiên', async () => {
    const { cookie } = await login(await newUser());
    const winner = await refresh(cookie.value).expect(200);
    const loser = await refresh(cookie.value);
    expect(loser.status).toBe(401);
    expect(cookieOf(loser)).toBeUndefined(); // không xoá cookie của tab thắng
    await refresh(cookieOf(winner)!.value).expect(200); // tab thắng vẫn dùng tiếp được
  });

  it('dùng lại token đã xoay vòng SAU ân hạn -> nghi đánh cắp: thu hồi cả họ, token mới cũng vô hiệu', async () => {
    const { cookie } = await login(await newUser());
    const rotated = await refresh(cookie.value).expect(200);
    const fresh = cookieOf(rotated)!.value;
    await h.pool.query(`UPDATE refresh_tokens SET revoked_at = now() - ($2 || ' milliseconds')::interval WHERE token_hash = $1`, [
      hashToken(cookie.value),
      String(ROTATION_GRACE_MS + 5_000),
    ]);
    await refresh(cookie.value).expect(401); // kẻ dùng lại token cũ
    await refresh(fresh).expect(401); // người dùng hợp lệ cũng bị đăng xuất, buộc đăng nhập lại
  });

  it('đăng xuất: 204, thu hồi phiên, xoá cookie; làm mới sau đó 401', async () => {
    const { cookie } = await login(await newUser());
    const out = await request(h.app).post('/api/v1/auth/logout').set(HEADER).set('Cookie', `${REFRESH_COOKIE}=${cookie.value}`);
    expect(out.status).toBe(204);
    expect(([] as string[]).concat(out.headers['set-cookie'] ?? []).join(';')).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
    await refresh(cookie.value).expect(401);
  });

  it('đăng xuất không cần cookie hợp lệ vẫn 204; không có header chống CSRF -> 400', async () => {
    await request(h.app).post('/api/v1/auth/logout').set(HEADER).expect(204);
    await request(h.app).post('/api/v1/auth/logout').expect(400);
  });

  it('đăng xuất một thiết bị không ảnh hưởng thiết bị khác của cùng tài khoản', async () => {
    const email = await newUser();
    const a = await login(email);
    const b = await login(email);
    await request(h.app).post('/api/v1/auth/logout').set(HEADER).set('Cookie', `${REFRESH_COOKIE}=${a.cookie.value}`).expect(204);
    await refresh(a.cookie.value).expect(401);
    await refresh(b.cookie.value).expect(200);
  });

  it('token hết hạn -> 401 và cookie bị xoá', async () => {
    const { cookie } = await login(await newUser());
    await h.pool.query(`UPDATE refresh_tokens SET expires_at = now() - interval '1 minute' WHERE token_hash = $1`, [hashToken(cookie.value)]);
    const res = await refresh(cookie.value);
    expect(res.status).toBe(401);
    expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).join(';')).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
  });

  it('tài khoản bị khoá không làm mới được; vai trò mới có hiệu lực sau khi làm mới', async () => {
    const email = await newUser();
    const { cookie } = await login(email);
    await h.pool.query(`UPDATE users SET role = 'lecturer' WHERE email = $1`, [email]);
    const res = await refresh(cookie.value).expect(200);
    expect(res.body.user.role).toBe('lecturer');

    await h.pool.query(`UPDATE users SET is_active = false WHERE email = $1`, [email]);
    await refresh(cookieOf(res)!.value).expect(401);
  });

  it('admin khoá tài khoản -> mọi phiên làm mới bị thu hồi ngay', async () => {
    const adminEmail = await newUser('admin');
    const { access: adminToken } = await login(adminEmail);
    const email = await newUser();
    const { cookie } = await login(email);
    const target = (await h.pool.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [email])).rows[0]!.id;
    await request(h.app).patch(`/api/v1/admin/users/${target}`).set('Authorization', `Bearer ${adminToken}`).send({ isActive: false }).expect(200);
    expect((await h.pool.query('SELECT count(*)::int AS n FROM refresh_tokens WHERE user_id = $1 AND revoked_at IS NULL', [target])).rows[0].n).toBe(0);
    await refresh(cookie.value).expect(401);
  });

  it('đăng nhập sai mật khẩu không cấp cookie', async () => {
    const email = await newUser();
    const res = await request(h.app).post('/api/v1/auth/login').send({ email, password: 'sai-mat-khau-123' });
    expect(res.status).toBe(401);
    expect(cookieOf(res)).toBeUndefined();
  });
});
