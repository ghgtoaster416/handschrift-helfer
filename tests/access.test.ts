import { describe, expect, it } from 'vitest';
import { createInvite, extractCode, fingerprint, newMasterKeys, normalizeId, publicKeyBytes, verifyInvite } from '../src/access/codes';

describe('access codes', async () => {
  const master = await newMasterKeys();
  const fp = await fingerprint(await publicKeyBytes(master));
  const trust = { masters: [fp], generation: 3, revoked: [] as string[] };

  it('has a readable master fingerprint', () => {
    expect(fp).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    expect(normalizeId(fp.toLowerCase().replace(/-/g, ' '))).toBe(fp);
  });

  it('accepts a code from the master, also inside a link', async () => {
    const code = await createInvite(master, { name: 'Lena', days: 0, generation: 3 });
    const v = await verifyInvite(`https://example.org/app/#invite=${code}`, trust);
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.invite.name).toBe('Lena');
      expect(v.invite.master).toBe(fp);
    }
    expect(extractCode(`Hier dein Link:\nhttps://x/#invite=${code} viel Spaß`)).toBe(code);
  });

  it('rejects codes from another key, changed codes and garbage', async () => {
    const other = await newMasterKeys();
    const foreign = await createInvite(other, { name: 'X', days: 0, generation: 3 });
    expect(await verifyInvite(foreign, trust)).toMatchObject({ ok: false, reason: 'unknown-master' });

    const code = await createInvite(master, { name: 'Tom', days: 0, generation: 3 });
    // change the name bytes: the signature no longer fits
    const i = code.length - 150;
    const tampered = code.slice(0, i) + (code[i] === 'A' ? 'B' : 'A') + code.slice(i + 1);
    expect(await verifyInvite(tampered, trust)).toMatchObject({ ok: false });
    expect(await verifyInvite('hallo', trust)).toMatchObject({ ok: false, reason: 'format' });
  });

  it('kicks out old generations, blocked ids and expired codes', async () => {
    const code = await createInvite(master, { name: 'Ali', days: 7, generation: 3, now: Date.UTC(2026, 0, 1) });
    const v = await verifyInvite(code, trust, Date.UTC(2026, 0, 5));
    expect(v.ok).toBe(true);
    const id = v.ok ? v.invite.id : '';
    expect(await verifyInvite(code, { ...trust, generation: 4 }, Date.UTC(2026, 0, 5))).toMatchObject({ ok: false, reason: 'old' });
    expect(await verifyInvite(code, { ...trust, revoked: [id.toLowerCase()] }, Date.UTC(2026, 0, 5))).toMatchObject({ ok: false, reason: 'revoked' });
    expect(await verifyInvite(code, trust, Date.UTC(2026, 0, 20))).toMatchObject({ ok: false, reason: 'expired' });
  });

  it('keeps long names short and non-Latin names intact', async () => {
    const code = await createInvite(master, { name: 'Zoë Müller-Lüdenscheidt von und zu Hohenzollern-Sigmaringen', days: 0, generation: 3 });
    const v = await verifyInvite(code, trust);
    expect(v.ok && v.invite.name.startsWith('Zoë Müller')).toBe(true);
  });
});
