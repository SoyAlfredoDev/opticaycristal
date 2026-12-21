// @vitest-environment node
import { beforeAll, afterAll, describe, it, expect, vi } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { seedLegacyContractSettings } from '../../../tests/fixtures/legacy-contract-settings';
const state = vi.hoisted(() => ({ pool: null as unknown, create: vi.fn(), status: vi.fn(), commit: vi.fn() }));
vi.mock('@/lib/clients/db', () => ({ clientPool: () => state.pool, clientTable: (name: string) => `"${name}"` }));
vi.mock('./sdk', async (importOriginal) => ({ ...await importOriginal<typeof import('./sdk')>(), webpaySdk: () => ({ create: state.create, status: state.status, commit: state.commit }) }));
import { protectClientValue, clientFingerprint } from '@/lib/clients/privacy';
import { checkExpiredCheckout, listUnpaidSales, createCatalogPayment, createCreditPayment, startWebpayPayment, returnWebpayPayment, getWebpayPayment, cancelUnstartedPayment, reconcileWebpayPayment } from './store';
import { products } from '@/components/optica/catalog';
import { createSale, parseSale, saveSaleProduct, recordSalePayment, todayChile } from '@/lib/clients/sales';
const db = new PGlite();
const conn = { query: async (sql: string, args?: unknown[]) => { const r = await db.query(sql, args); return { ...r, rowCount: r.affectedRows ?? r.rows.length }; }, release() { } };
state.pool = { query: conn.query, connect: async () => conn };
let productId = '';
const tokens = new Map<string, string>();
beforeAll(async () => {
    vi.stubEnv('CLIENT_DATA_KEY', randomBytes(32).toString('base64'));
    vi.stubEnv('WEBPAY_ENABLED', 'true');
    vi.stubEnv('WEBPAY_ENVIRONMENT', 'integration');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('CLIENT_APP_URL', 'http://localhost:3049');
    for (const file of ['001-customers.sql', '002-sales.sql', '003-audit.sql','030-sale-internal-controls.sql','031-automatic-sale-controls.sql', '010-payment-commitments.sql', '014-category-sale-pricing.sql', '023-webpay-plus.sql', '023-webpay-plus.sql'])
        await db.exec(await readFile('sql/clients/' + file, 'utf8'));
    await seedLegacyContractSettings(db);
    productId = await saveSaleProduct({ name: 'Prueba aislada', protectedCost: 1 }, 'test');
    state.create.mockImplementation(async (order: string, session: string, amount: number) => { const token = randomUUID().replaceAll('-', '').repeat(2); tokens.set(token, JSON.stringify({ buy_order: order, session_id: session, amount })); return { token, url: 'https://webpay3gint.transbank.cl/webpayserver/initTransaction' }; });
    state.status.mockImplementation(async (token: string) => ({ ...JSON.parse(tokens.get(token)!), status: 'INITIALIZED' }));
    state.commit.mockImplementation(async (token: string) => ({ ...JSON.parse(tokens.get(token)!), status: 'AUTHORIZED', response_code: 0 }));
}, 30000);
afterAll(async () => { await db.close(); vi.unstubAllEnvs(); });
async function fixture() { const userId = randomUUID(); await db.query(`INSERT INTO oc_client_user(id,name,email,"firstName","lastName","rutCipher","rutHash","whatsappCipher","emailVerified",category) VALUES($1,'Sintético',$2,'Cliente','Prueba',$4,$3,$5,true,'start')`, [userId, userId + '@example.invalid', userId, protectClientValue('123456785', 'rut'), protectClientValue('+56911112222', 'whatsapp')]); const saleId = await createSale(parseSale({ customerId: userId, productId, quantity: 1, total: 75000, credit: 22500, installmentCount: 1, firstDueDate: '2030-01-31', identityChecked: true, depositReceived: true, conditionsReviewed: true, pricingPolicy: 'category', requestKey: randomUUID() }), 'test'); return { userId, saleId }; }
describe.sequential('Webpay con PostgreSQL aislado y SDK simulado', () => {
    it('calcula deuda en servidor, es idempotente y bloquea intentos paralelos', async () => { const f = await fixture(), input = { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }; const p = await createCreditPayment(f.userId, input); expect(p).toMatchObject({ amount: 22500, principal: 22500, interest: 0, state: 'quoted' }); expect((await createCreditPayment(f.userId, input)).id).toBe(p.id); await expect(createCreditPayment(f.userId, { ...input, requestKey: randomUUID() })).rejects.toThrow('pendiente'); await expect(createCreditPayment(f.userId, { ...input, amount: 1 })).rejects.toThrow('válidos'); });
    it('el aviso cobra solo la cuota indicada y rechaza otro cliente o una cuota reemplazada', async () => {
        const { userId, saleId } = await fixture();
        const [sale] = await listUnpaidSales(userId);
        expect(sale.due).toBe('2030-01-31');
        const input = { saleId, mode: 'next', reminder: sale.reminder, requestKey: randomUUID() };
        await expect(createCreditPayment('other', input)).rejects.toThrow();
        await expect(createCreditPayment(userId, { ...input, reminder: '0'.repeat(64) })).rejects.toThrow();
        const payment = await createCreditPayment(userId, input);
        expect(payment.principal).toBe(22500);
        await db.query("UPDATE oc_client_installments SET due_date='2030-02-28' WHERE sale_id=$1", [saleId]);
        await expect(startWebpayPayment(payment.id, userId)).rejects.toMatchObject({ code: 'BALANCE_CHANGED' });
        await cancelUnstartedPayment(payment.id, userId);
        await expect(createCreditPayment(userId, { ...input, requestKey: randomUUID() })).rejects.toMatchObject({ code: 'BALANCE_CHANGED' });
    });
    it('consulta el timeout por orden y sesión sin confirmar ni acreditar el pago', async () => {
        const { userId, saleId } = await fixture();
        const [sale] = await listUnpaidSales(userId);
        const payment = await createCreditPayment(userId, { saleId, mode: 'next', reminder: sale.reminder, requestKey: randomUUID() });
        const checkout = await startWebpayPayment(payment.id, userId);
        const details = JSON.parse(tokens.get(checkout.token)!);
        const before = state.commit.mock.calls.length;
        await expect(checkExpiredCheckout(details.buy_order, randomUUID())).rejects.toThrow();
        state.status.mockResolvedValueOnce({ ...details, status: 'FAILED', response_code: -1 });
        expect(await checkExpiredCheckout(details.buy_order, details.session_id)).toBe(payment.id);
        expect(state.commit.mock.calls.length).toBe(before);
        expect((await getWebpayPayment(payment.id, userId)).state).toBe('cancelled');
        expect((await listUnpaidSales(userId))[0].remaining).toBe(22500);
    });
    it('acredita la cuota del aviso una sola vez al recibir autorización', async () => {
        const { userId, saleId } = await fixture();
        const [sale] = await listUnpaidSales(userId);
        const payment = await createCreditPayment(userId, { saleId, mode: 'next', reminder: sale.reminder, requestKey: randomUUID() });
        const checkout = await startWebpayPayment(payment.id, userId);
        await returnWebpayPayment(checkout.token);
        await returnWebpayPayment(checkout.token);
        expect((await getWebpayPayment(payment.id, userId)).state).toBe('paid');
        expect(await listUnpaidSales(userId)).toEqual([]);
    });
    it('no permite ver o pagar deudas ajenas', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'balance', requestKey: randomUUID() }); await expect(getWebpayPayment(p.id, 'other')).rejects.toThrow(); await expect(startWebpayPayment(p.id, 'other')).rejects.toThrow(); await expect(createCreditPayment('other', { saleId: f.saleId, mode: 'next', requestKey: randomUUID() })).rejects.toThrow(); });
    it('autoriza y registra un solo pago; retorno repetido no duplica', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }), checkout = await startWebpayPayment(p.id, f.userId); expect((await startWebpayPayment(p.id, f.userId)).token).toBe(checkout.token); const stored = (await db.query<{
        token_enc: string;
    }>('SELECT token_enc FROM oc_client_webpay WHERE id=$1', [p.id])).rows[0]; expect(stored.token_enc).not.toContain(checkout.token); await returnWebpayPayment(checkout.token); await returnWebpayPayment(checkout.token); expect(await getWebpayPayment(p.id, f.userId)).toMatchObject({ state: 'paid' }); expect((await db.query('SELECT remaining FROM oc_client_sales WHERE id=$1', [f.saleId])).rows[0]).toEqual({ remaining: 0 }); expect((await db.query('SELECT count(*)::int AS n FROM oc_client_payments WHERE sale_id=$1', [f.saleId])).rows[0]).toEqual({ n: 1 }); expect(JSON.stringify(await getWebpayPayment(p.id, f.userId))).not.toMatch(/token|session_id|buy_order/); });
    it('respuesta manipulada queda en revisión sin acreditar', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'balance', requestKey: randomUUID() }), c = await startWebpayPayment(p.id, f.userId); state.status.mockResolvedValueOnce({ amount: 1, buy_order: 'invalid', session_id: 'invalid', status: 'AUTHORIZED', response_code: 0 }); await returnWebpayPayment(c.token); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('review'); expect((await db.query('SELECT remaining FROM oc_client_sales WHERE id=$1', [f.saleId])).rows[0]).toEqual({ remaining: 22500 }); });
    it('rechazo y cancelación no registran pagos ni llaman commit', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }), c = await startWebpayPayment(p.id, f.userId), before = state.commit.mock.calls.length; state.status.mockResolvedValueOnce({ ...JSON.parse(tokens.get(c.token)!), status: 'FAILED', response_code: -1 }); await returnWebpayPayment(c.token, true); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('cancelled'); expect(state.commit.mock.calls.length).toBe(before); });
    it('saldo cambiado antes del checkout impide cobrar y permite cancelar el borrador', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }); await recordSalePayment({ saleId: f.saleId, requestKey: randomUUID(), amount: 1000, paidOn: todayChile(), reference: 'QA' }, 'test'); await expect(startWebpayPayment(p.id, f.userId)).rejects.toThrow('saldo cambió'); await cancelUnstartedPayment(p.id, f.userId); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('cancelled'); });
    it('pago manual simultáneo no produce sobrepago automático', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'balance', requestKey: randomUUID() }), c = await startWebpayPayment(p.id, f.userId); await recordSalePayment({ saleId: f.saleId, requestKey: randomUUID(), amount: 1000, paidOn: todayChile(), reference: 'QA' }, 'test'); await returnWebpayPayment(c.token); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('review'); expect((await db.query('SELECT remaining FROM oc_client_sales WHERE id=$1', [f.saleId])).rows[0]).toEqual({ remaining: 21500 }); });
    it('fallo incierto bloquea un nuevo cobro y permite recuperar por consulta', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'balance', requestKey: randomUUID() }), c = await startWebpayPayment(p.id, f.userId); state.status.mockRejectedValueOnce(Error('network')); await expect(returnWebpayPayment(c.token)).rejects.toThrow('pendiente'); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('unknown'); state.status.mockResolvedValueOnce({ ...JSON.parse(tokens.get(c.token)!), status: 'AUTHORIZED', response_code: 0 }); expect((await reconcileWebpayPayment(p.id)).state).toBe('paid'); });
    it('consulta administrativa nunca confirma una transacción inicializada', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }); await startWebpayPayment(p.id, f.userId); const before = state.commit.mock.calls.length; await reconcileWebpayPayment(p.id); expect(state.commit.mock.calls.length).toBe(before); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('unknown'); });
    it('catálogo conserva precio confirmado y no modifica saldo de crédito', async () => { const f = await fixture(); await db.query('UPDATE oc_client_user SET "rutHash"=$2 WHERE id=$1', [f.userId, clientFingerprint('123456785', 'rut')]); const input = { rut: '12.345.678-5', productId: products[0].id, quantity: 2, total: 75000, confirmed: true, requestKey: randomUUID() }; const p = await createCatalogPayment(input, 'admin'); expect((await createCatalogPayment(input, 'admin')).id).toBe(p.id); await expect(createCatalogPayment({ ...input, total: 1 }, 'admin')).rejects.toThrow('otros datos'); await expect(createCatalogPayment({ ...input, confirmed: false }, 'admin')).rejects.toThrow('Confirma'); const c = await startWebpayPayment(p.id, f.userId); await returnWebpayPayment(c.token); expect((await getWebpayPayment(p.id, f.userId)).state).toBe('paid'); expect((await db.query('SELECT remaining FROM oc_client_sales WHERE id=$1', [f.saleId])).rows[0]).toEqual({ remaining: 22500 }); });
    it('recupera un retorno interrumpido sin duplicar el libro', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }), c = await startWebpayPayment(p.id, f.userId); await db.query("UPDATE oc_client_webpay SET state='confirming',updated_at=now()-interval '3 minutes' WHERE id=$1", [p.id]); state.status.mockResolvedValueOnce({ ...JSON.parse(tokens.get(c.token)!), status: 'AUTHORIZED', response_code: 0 }); expect((await reconcileWebpayPayment(p.id)).state).toBe('paid'); });
    it('fallo de creación no crea un segundo checkout automáticamente', async () => { const f = await fixture(), p = await createCreditPayment(f.userId, { saleId: f.saleId, mode: 'next', requestKey: randomUUID() }); state.create.mockRejectedValueOnce(Error('timeout')); await expect(startWebpayPayment(p.id, f.userId)).rejects.toThrow('No pudimos'); const before = state.create.mock.calls.length; await expect(startWebpayPayment(p.id, f.userId)).rejects.toThrow('revisión'); expect(state.create.mock.calls.length).toBe(before); await expect(reconcileWebpayPayment(p.id)).rejects.toThrow('revisión con Transbank'); });
});
