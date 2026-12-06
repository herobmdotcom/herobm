import {
  apiFetch,
  apiMutate,
  getRole,
  getUserId,
  getUsername,
  login,
  logout,
  validateSession,
  verify2FaLogin,
} from '../api';

describe('Portal API httpOnly Cookie Auth (BL-058)', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    localStorage.clear();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('login sends credentials: same-origin and never stores JWT in localStorage', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        access_token: 'secret.jwt.token',
        username: 'alice',
        role: 'admin',
        displayName: 'Alice',
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    localStorage.setItem('herobm_token', 'stale-legacy-token');

    await login('alice', 'pw');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
      }),
    );
    expect(localStorage.getItem('herobm_token')).toBeNull();
    expect(getUsername()).toBe('alice');
    expect(getRole()).toBe('admin');
  });

  it('verify2FaLogin sends credentials: same-origin and never stores JWT in localStorage', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        access_token: 'secret.2fa.jwt',
        username: 'bob',
        role: 'finance',
        displayName: 'Bob',
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await verify2FaLogin('temp.token', '123456');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/2fa/verify-login',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
      }),
    );
    expect(localStorage.getItem('herobm_token')).toBeNull();
    expect(getUsername()).toBe('bob');
  });

  it('validateSession calls /api/auth/me with credentials: same-origin and no Authorization header', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        userId: 'user-123',
        username: 'alice',
        displayName: 'Alice',
        role: 'admin',
        permissions: [{ resource: 'orders', action: 'read', effect: 'allow' }],
      }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await validateSession();

    expect(result.valid).toBe(true);
    expect(result.fromCache).toBe(false);
    expect(getUserId()).toBe('user-123');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/me');
    expect(init.credentials).toBe('same-origin');
    expect(init.headers).toBeUndefined();
  });

  it('validateSession returns valid: false on 401 and clears cached UI metadata', async () => {
    localStorage.setItem('herobm_username', 'alice');
    localStorage.setItem('herobm_role', 'admin');

    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await validateSession();

    expect(result.valid).toBe(false);
    expect(localStorage.getItem('herobm_username')).toBeNull();
    expect(localStorage.getItem('herobm_role')).toBeNull();
    expect(localStorage.getItem('herobm_token')).toBeNull();
  });

  it('validateSession returns valid: false on network error when no cached session exists', async () => {
    const fetchMock = jest.fn().mockRejectedValue(new Error('Network down'));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await validateSession();
    expect(result.valid).toBe(false);
  });

  it('apiFetch and apiMutate attach credentials: same-origin without Authorization header', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: { get: () => '2' },
      json: async () => ({ ok: true }),
      text: async () => '{"ok":true}',
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await apiFetch('/api/products');
    const [, getInit] = fetchMock.mock.calls[0];
    expect(getInit.credentials).toBe('same-origin');
    expect(getInit.headers['Authorization']).toBeUndefined();

    await apiMutate('/api/products', 'POST', { name: 'Widget' });
    const [, postInit] = fetchMock.mock.calls[1];
    expect(postInit.credentials).toBe('same-origin');
    expect(postInit.headers['Authorization']).toBeUndefined();
  });

  it('logout calls POST /api/auth/logout with credentials: same-origin and clears cached state', async () => {
    localStorage.setItem('herobm_username', 'alice');
    localStorage.setItem('herobm_role', 'admin');
    localStorage.setItem('herobm_user_id', 'user-123');

    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ loggedOut: true }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    await logout();

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/logout',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
      }),
    );
    expect(localStorage.getItem('herobm_username')).toBeNull();
    expect(localStorage.getItem('herobm_role')).toBeNull();
    expect(localStorage.getItem('herobm_user_id')).toBeNull();
  });
});
