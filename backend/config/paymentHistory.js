// Read-only merchant history. Never changes booking/payment state.
export function recordedPaymentHistory(bookings) {
    const records = new Map();
    for (const b of bookings) {
        if (!b.paymongo_payment_id || records.has(b.paymongo_payment_id)) continue;
        records.set(b.paymongo_payment_id, {
            id: b.paymongo_payment_id, status: 'recorded_verified', source: 'system',
            paidAt: null, createdAt: null, amount: null, fee: null, netAmount: null, refundedAmount: null,
            agreedAmount: b.upfront_amount == null ? null : Number(b.upfront_amount),
            houseId: b.house_id, property: b.house_name, student: b.student_name,
            room: b.room_number, reference: 'REF-' + String(b.id).padStart(4, '0')
        });
    }
    return [...records.values()];
}
export async function readPaymentHistory({ http, options, bookings, maxPages = 100 }) {
    const payments = new Map();
    let after;
    let complete = false;
    for (let page = 0; page < maxPages; page++) {
        const { data } = await http.get('https://api.paymongo.com/v1/payments', {
            ...options, params: { limit: 100, ...(after ? { after } : {}) }
        });
        if (!Array.isArray(data?.data)) throw new Error('Invalid payment history response');
        const batch = data.data;
        for (const p of batch) {
            const a = p.attributes;
            if (!p.id || !a) throw new Error('Invalid payment record');
            const matches = bookings.filter(b => b.paymongo_payment_id === p.id);
            const b = matches.length === 1 ? matches[0] : null;
            const amount = value => Number.isSafeInteger(value) ? value / 100 : null;
            payments.set(p.id, {
                id: p.id, status: a.status, paidAt: a.paid_at || null, createdAt: a.created_at || null,
                amount: amount(a.amount), fee: amount(a.fee), netAmount: amount(a.net_amount),
                refundedAmount: Array.isArray(a.refunds) ? a.refunds.reduce((sum, r) => {
                    const refund = r.attributes || r;
                    return sum + (refund.status === 'succeeded' && Number.isSafeInteger(refund.amount) ? refund.amount : 0);
                }, 0) / 100 : null,
                houseId: b?.house_id || null, property: b?.house_name || null,
                student: b?.student_name || null, room: b?.room_number || null,
                reference: b ? 'REF-' + String(b.id).padStart(4, '0') : null
            });
        }
        if (!data.has_more) { complete = true; break; }
        const next = batch.at(-1)?.id;
        if (!next || next === after) throw new Error('Invalid payment pagination');
        after = next;
    }
    return { payments: [...payments.values()], complete };
}
