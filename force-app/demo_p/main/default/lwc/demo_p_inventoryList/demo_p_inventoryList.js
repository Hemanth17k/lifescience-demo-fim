import { LightningElement, api } from 'lwc';

const BANDS = ['All', 'Expired', 'Expiring', 'OK'];

export default class Demo_p_inventoryList extends LightningElement {
    @api rows = [];
    @api emptyMessage = 'No stock.';
    band = 'All';

    get chips() {
        return BANDS.map((b) => ({ label: b, variant: b === this.band ? 'brand' : 'neutral' }));
    }
    get groups() {
        const byProduct = new Map();
        (this.rows || [])
            .filter((r) => this.band === 'All' || r.band === this.band)
            .forEach((r) => {
                if (!byProduct.has(r.productId)) {
                    byProduct.set(r.productId, { key: r.productId, name: r.productName, catalog: r.catalogNumber, total: 0, items: [] });
                }
                const g = byProduct.get(r.productId);
                g.total += r.quantity || 0;
                g.items.push({
                    ...r,
                    ident: r.serialNumber ? `SN ${r.serialNumber}` : `Lot ${r.lotNumber || '-'}`,
                    badgeClass: 'slds-badge ' + (r.band === 'Expired' ? 'slds-theme_error' : r.band === 'Expiring' ? 'slds-theme_warning' : 'slds-theme_success')
                });
            });
        return [...byProduct.values()];
    }
    get isEmpty() {
        return this.groups.length === 0;
    }
    handleBand(e) {
        this.band = e.target.label;
    }
}
