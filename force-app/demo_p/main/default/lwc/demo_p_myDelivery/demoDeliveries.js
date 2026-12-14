/**
 * demo_p My Delivery: the static demo cards, always shown after the real ones (also offline: no server data).
 * Their dates follow the phone's date, worked out each time the tab renders (no job):
 * Requested = today, Shipped = yesterday, Delivered = 2 days ago.
 * To change a card, edit DEMO_CARDS: daysAgo, status (Requested / Shipped / Delivered), trackingNumber (digits or null), lines.
 */

/** A card shows while its latest step date is today or one of the 2 days before (as demo_p_DeliveryController.WINDOW_DAYS). */
export const WINDOW_DAYS = 3;

const DEMO_CARDS = [
    {
        key: 'demo-requested',
        status: 'Requested',
        daysAgo: 0,
        trackingNumber: null,
        lines: [{ productCode: 'DP-MC021', productName: 'Microcatheter 021', quantity: 2 }]
    },
    {
        key: 'demo-shipped',
        status: 'Shipped',
        daysAgo: 1,
        trackingNumber: '771244093381',
        lines: [{ productCode: 'DP-ASP6F', productName: 'Aspiration Catheter 6F', quantity: 2 }]
    },
    {
        key: 'demo-delivered',
        status: 'Delivered',
        daysAgo: 2,
        trackingNumber: '552109371046',
        lines: [
            { productCode: 'DP-GS8F', productName: 'Guide Sheath 8F', quantity: 3 },
            { productCode: 'DP-THROMB', productName: 'Thrombectomy System', quantity: 1 }
        ]
    }
];

/** The local calendar day n days after d (n may be negative). */
export function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** 'YYYY-MM-DD' of the local calendar day (not toISOString, which is UTC), as Apex sends a Date. */
export function isoDate(d) {
    const p = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The demo cards for the given day, in the same shape as demo_p_DeliveryController.Delivery. */
export function demoDeliveries(now = new Date()) {
    return DEMO_CARDS.map((c) => ({
        id: c.key,
        status: c.status,
        stepDate: isoDate(addDays(now, -c.daysAgo)),
        trackingNumber: c.trackingNumber,
        lines: c.lines.map((l) => ({ ...l }))
    }));
}
