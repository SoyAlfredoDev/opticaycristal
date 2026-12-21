import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { WebpayPayments } from './WebpayPayments';
const params = new URLSearchParams();
vi.mock('next/navigation', () => ({ useSearchParams: () => params }));
const fetcher = vi.fn();
beforeEach(() => { params.delete('cuota'); fetcher.mockReset(); vi.stubGlobal('fetch', fetcher); });
afterEach(() => vi.unstubAllGlobals());
it('monta rápidamente, muestra deuda del servidor y confirma antes de redirigir', async () => { let resolve!: (v: unknown) => void; fetcher.mockReturnValueOnce(new Promise(r => { resolve = r; })); render(<WebpayPayments />); expect(screen.getByRole('status')).toHaveTextContent('Cargando'); resolve({ ok: true, json: async () => ({ enabled: true, payments: [], sales: [{ id: 'sale', description: 'Lentes de prueba', remaining: 22500 }] }) }); await screen.findByText('Lentes de prueba'); fetcher.mockImplementation(async (_url, options) => ({ ok: true, json: async () => options?.method === 'POST' ? { payment: { id: 'quote', kind: 'credit', description: 'Pago de próxima cuota', amount: 22500, principal: 22500, interest: 0, state: 'quoted' } } : { enabled: true, payments: [], sales: [] } })); fireEvent.click(screen.getByRole('button', { name: 'Pagar próxima cuota' })); await screen.findByRole('heading', { name: 'Confirmar pago' }); expect(screen.getByRole('button', { name: 'Ir a Webpay' })).toBeVisible(); const payload = JSON.parse(fetcher.mock.calls[1][1].body); expect(payload).toMatchObject({ action: 'credit', saleId: 'sale', mode: 'next' }); expect(payload).not.toHaveProperty('amount'); expect(fetcher.mock.calls.some(c => c[1]?.body?.includes('"start"'))).toBe(false); });
it('no ofrece pagar si el ambiente está desactivado', async () => { fetcher.mockResolvedValue({ ok: true, json: async () => ({ enabled: false, payments: [], sales: [{ id: 'sale', description: 'Lentes de prueba', remaining: 22500 }] }) }); render(<WebpayPayments />); await screen.findByText(/pendiente de activación/); expect(screen.getByRole('button', { name: 'Pagar próxima cuota' })).toBeDisabled(); });
it('muestra incertidumbre sin un botón que vuelva a cobrar', async () => { fetcher.mockResolvedValue({ ok: true, json: async () => ({ enabled: true, payments: [{ id: 'q', kind: 'credit', description: 'Prueba', amount: 22500, state: 'unknown' }], sales: [] }) }); render(<WebpayPayments />); await screen.findByText(/En verificación: no repitas/); expect(screen.queryByRole('button', { name: 'Ver y pagar' })).toBeNull(); });
it('administración consulta el resultado sin iniciar un checkout', async () => { fetcher.mockResolvedValue({ ok: true, json: async () => ({ enabled: true, payments: [{ id: 'q', kind: 'credit', description: 'Prueba', amount: 22500, state: 'unknown' }] }) }); render(<WebpayPayments admin/>); fireEvent.click(await screen.findByRole('button', { name: 'Consultar resultado con Transbank' })); await waitFor(() => expect(fetcher.mock.calls.some(c => c[1]?.body === JSON.stringify({ action: 'reconcile', id: 'q' }))).toBe(true)); });

it('abre exclusivamente la cuota del correo y espera confirmación antes de la salida a Webpay', async () => {
    const reminder = 'a'.repeat(64);
    params.set('cuota', reminder);
    const sale = { id: 'sale', description: 'Mis lentes', installment: 15000, due: '2030-01-31', reminder };
    const post = vi.fn();
    fetcher.mockImplementation(async (_, options) => {
        if (!options?.body) return Response.json({ enabled: true, payments: [], sales: [sale, { ...sale, id: 'other', description: 'Otra compra', reminder: 'b'.repeat(64) }] });
        const input = JSON.parse(options.body);
        post(input);
        if (input.action === 'credit') return Response.json({ payment: { id: 'p', kind: 'credit', description: 'Pago de cuota', amount: 15000, principal: 15000, interest: 0, state: 'quoted' } });
        return Response.json({ url: 'https://webpay3gint.transbank.cl/webpayserver/initTransaction', token: 'test-token' });
    });
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    try {
        render(<WebpayPayments />);
        await screen.findByText('Mis lentes');
        expect(screen.queryByText('Otra compra')).toBeNull();
        expect(screen.queryByText('Pagar saldo total')).toBeNull();
        expect(post).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText('Revisar y pagar mi cuota'));
        const pay = await screen.findByText('Ir a Webpay');
        expect(post).toHaveBeenCalledWith(expect.objectContaining({ action: 'credit', saleId: 'sale', mode: 'next', reminder }));
        expect(submit).not.toHaveBeenCalled();
        fireEvent.click(pay);
        await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
        const form = submit.mock.instances[0] as unknown as HTMLFormElement;
        expect(form.method).toBe('post');
        expect(form.action).toBe('https://webpay3gint.transbank.cl/webpayserver/initTransaction');
        expect(new FormData(form).get('token_ws')).toBe('test-token');
        form.remove();
    } finally {
        submit.mockRestore();
    }
});
