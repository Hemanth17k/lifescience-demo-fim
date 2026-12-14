/**
 * demo_p silent refresh. Never rejects, never shows an error, only reads.
 *  - offline: does nothing (cached data stays)
 *  - online: refreshApex on each wired result + notifyRecordUpdateAvailable, 8 s timeout, Promise.allSettled
 *  - one run at a time per key
 */
import { refreshApex } from '@salesforce/apex';
import { notifyRecordUpdateAvailable } from 'lightning/uiRecordApi';

const inFlight = new Set();

export function isOnline() {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
}

export async function refreshSilently({ key = 'default', wiredResults = [], recordIds = [], timeoutMs = 8000 } = {}) {
    if (!isOnline()) return { refreshed: false, at: null, offline: true };
    if (inFlight.has(key)) return { refreshed: false, at: null, skipped: true };
    inFlight.add(key);
    try {
        const tasks = wiredResults.filter(Boolean).map((w) => refreshApex(w));
        const ids = recordIds.filter(Boolean);
        if (ids.length) tasks.push(notifyRecordUpdateAvailable(ids.map((recordId) => ({ recordId }))));
        if (!tasks.length) return { refreshed: false, at: null };
        let timer;
        const timeout = new Promise((resolve) => {
            // eslint-disable-next-line @lwc/lwc/no-async-operation
            timer = setTimeout(() => resolve('timeout'), timeoutMs);
        });
        const outcome = await Promise.race([Promise.allSettled(tasks), timeout]);
        clearTimeout(timer);
        const ok = outcome !== 'timeout' && outcome.some((r) => r.status === 'fulfilled');
        return { refreshed: ok, at: ok ? new Date() : null };
    } catch (e) {
        // eslint-disable-next-line no-console
        console.debug('demo_p refresh skipped', e);
        return { refreshed: false, at: null };
    } finally {
        inFlight.delete(key);
    }
}

/** Calls cb when the device comes back online. Returns an unsubscribe function. */
export function onReconnect(cb) {
    if (typeof window === 'undefined') return () => {};
    const handler = () => cb();
    window.addEventListener('online', handler);
    return () => window.removeEventListener('online', handler);
}
