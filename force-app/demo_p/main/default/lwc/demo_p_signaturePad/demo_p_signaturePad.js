/**
 * demo_p signature pad (ESS Submit tab). Two modes:
 *  - Draw: finger / mouse / pen on a canvas (pointer events; touch-action none so the page doesn't scroll while signing);
 *  - Type: the typed name drawn on the same canvas (the canvas is the preview) in the bundled signature font
 *    "Great Vibes" (SIL OFL 1.1; static resource demo_p_SignatureFont, a single woff2 file: LWC Offline does not support
 *    archive static resources; license text in demo_p_SignatureFont_OFL). Loaded with the FontFace API when the pad
 *    connects, so the first online view caches it (static resources are not primed). If it can't load (offline before
 *    it was ever cached, or the API is missing) the typed name uses the system script fonts, then cursive.
 * Clear empties both. No wires, no Apex: works the same offline.
 * getSignature() returns a trimmed, downscaled PNG data URL flattened on white, small enough for Visit.demo_p_Signature__c
 * (Long Text 131,072); see MAX_CHARS.
 */
import { LightningElement, api } from 'lwc';
import SIGNATURE_FONT_URL from '@salesforce/resourceUrl/demo_p_SignatureFont';

const W = 600, H = 220;                  // drawing buffer (matches the canvas attributes)
const INK = '#111111';
const LINE = 4;                          // buffer px; about 2.3 CSS px on a phone-width canvas
const PAD = 8;                           // white margin kept around the ink when trimming
const OUT_MAX_W = 360, OUT_MAX_H = 120;  // exported image fits in this box (downscale only)
const MAX_CHARS = 100000;                // stay well under the 131,072 field limit
const FONT_FAMILY = 'demo_p Signature';
const FALLBACK_FONT = '"Snell Roundhand", "Segoe Script", "Brush Script MT", "Apple Chancery", "Dancing Script", "Bradley Hand", cursive';

/** One load per page for all pads: 'ready' or 'fallback'. Never rejects. */
let fontLoad;
function loadSignatureFont() {
    if (!fontLoad) {
        fontLoad = (async () => {
            try {
                if (typeof FontFace === 'undefined' || !document.fonts) return 'fallback';
                const face = new FontFace(FONT_FAMILY, `url("${SIGNATURE_FONT_URL}") format("woff2")`);
                await face.load();
                document.fonts.add(face);
                await document.fonts.load(`48px "${FONT_FAMILY}"`);
                return document.fonts.check(`48px "${FONT_FAMILY}"`) ? 'ready' : 'fallback';
            } catch (e) {
                return 'fallback';
            }
        })();
    }
    return fontLoad;
}

export default class Demo_p_signaturePad extends LightningElement {
    @api disabled = false;
    @api invalid = false;
    /** Used as the typed text when switching to Type with nothing typed yet (the signer's full name). */
    @api suggestedName = '';

    mode = 'draw';
    typed = '';
    strokes = [];       // [[{x, y}]] in buffer coordinates
    current = null;
    canvas;
    ctx;
    fontState = 'loading'; // loading | ready | fallback (also on the canvas as data-font)

    connectedCallback() {
        loadSignatureFont().then((state) => {
            this.fontState = state;
            if (this.mode === 'type') this.redraw();
        });
    }
    get scriptFont() { return this.fontState === 'ready' ? `"${FONT_FAMILY}", ${FALLBACK_FONT}` : FALLBACK_FONT; }

    get isType() { return this.mode === 'type'; }
    get drawCls() { return 'pad-mode' + (this.mode === 'draw' ? ' pad-mode_on' : ''); }
    get typeCls() { return 'pad-mode' + (this.mode === 'type' ? ' pad-mode_on' : ''); }
    get drawChecked() { return this.mode === 'draw' ? 'true' : 'false'; }
    get typeChecked() { return this.mode === 'type' ? 'true' : 'false'; }
    get canvasCls() { return 'pad-canvas' + (this.mode === 'draw' ? ' pad-canvas_draw' : '') + (this.invalid ? ' pad-canvas_error' : ''); }
    get hint() { return this.mode === 'draw' ? 'Sign with your finger in the box.' : 'Your typed name is used as the signature.'; }

    renderedCallback() {
        const c = this.template.querySelector('canvas');
        if (c && c !== this.canvas) {
            this.canvas = c;
            this.ctx = c.getContext('2d');
            this.redraw();
        }
    }

    /** True when there is nothing to save in the current mode. */
    @api isEmpty() {
        return this.mode === 'type' ? !this.typed.trim() : !this.strokes.some((s) => s.length > 0);
    }

    @api clear() {
        this.strokes = [];
        this.current = null;
        this.typed = '';
        this.redraw();
        this.changed();
    }

    /**
     * { dataUrl, width, height, chars } of the trimmed signature, flattened on white; null when empty;
     * { error } when it can't be made small enough (very unlikely: a full scribble is about 20-40k characters).
     */
    @api getSignature() {
        if (this.isEmpty() || !this.ctx) return null;
        const box = this.inkBox();
        if (!box) return null;
        const fit = Math.min(1, OUT_MAX_W / box.w, OUT_MAX_H / box.h);
        for (const f of [1, 0.7, 0.5]) {
            const w = Math.max(1, Math.round(box.w * fit * f)), h = Math.max(1, Math.round(box.h * fit * f));
            const out = document.createElement('canvas');
            out.width = w;
            out.height = h;
            const o = out.getContext('2d');
            o.fillStyle = '#ffffff';
            o.fillRect(0, 0, w, h);
            o.imageSmoothingEnabled = true;
            o.imageSmoothingQuality = 'high';
            o.drawImage(this.canvas, box.x, box.y, box.w, box.h, 0, 0, w, h);
            const dataUrl = out.toDataURL('image/png');
            if (dataUrl.length <= MAX_CHARS) return { dataUrl, width: w, height: h, chars: dataUrl.length };
        }
        return { error: 'This signature is too large to save. Clear it and sign again.' };
    }

    // ---------- modes ----------
    handleMode(e) {
        const m = e.currentTarget.dataset.mode;
        if (m === this.mode) return;
        this.mode = m;
        if (m === 'type' && !this.typed.trim() && this.suggestedName) this.typed = String(this.suggestedName).slice(0, 60);
        this.redraw();
        this.changed();
    }
    handleTyped(e) {
        this.typed = e.detail.value || '';
        this.redraw();
        this.changed();
    }
    handleClear() { this.clear(); }

    // ---------- drawing ----------
    point(e) {
        const r = this.canvas.getBoundingClientRect();
        return { x: ((e.clientX - r.left) * W) / (r.width || W), y: ((e.clientY - r.top) * H) / (r.height || H) };
    }
    handleDown(e) {
        if (this.disabled || this.mode !== 'draw' || !this.ctx) return;
        if (e.button !== undefined && e.button > 0) return;
        e.preventDefault();
        try { this.canvas.setPointerCapture(e.pointerId); } catch (err) { /* not supported: keep drawing without capture */ }
        const p = this.point(e);
        this.current = [p];
        this.strokes.push(this.current);
        // a tap leaves a dot
        this.ctx.beginPath();
        this.ctx.fillStyle = INK;
        this.ctx.arc(p.x, p.y, LINE / 2, 0, Math.PI * 2);
        this.ctx.fill();
    }
    handleMove(e) {
        if (!this.current) return;
        e.preventDefault();
        const p = this.point(e);
        const last = this.current[this.current.length - 1];
        if (Math.abs(p.x - last.x) + Math.abs(p.y - last.y) < 1) return;
        this.current.push(p);
        this.segment(last, p);
    }
    handleUp() {
        if (!this.current) return;
        this.current = null;
        this.changed();
    }
    /** Older web views ignore touch-action: keep the page still while the finger is on the canvas. */
    handleTouchMove(e) {
        if (this.mode === 'draw' && !this.disabled) e.preventDefault();
    }

    segment(a, b) {
        const c = this.ctx;
        c.strokeStyle = INK;
        c.lineWidth = LINE;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
    }

    redraw() {
        const c = this.ctx;
        if (!c) return;
        c.clearRect(0, 0, W, H);
        if (this.mode === 'type') {
            const text = this.typed.trim();
            if (!text) return;
            const font = this.scriptFont;
            let size = 96;
            c.font = `${size}px ${font}`;
            while (size > 24 && c.measureText(text).width > W - 2 * PAD - 16) {
                size -= 4;
                c.font = `${size}px ${font}`;
            }
            c.fillStyle = INK;
            c.textBaseline = 'middle';
            c.textAlign = 'center';
            c.fillText(text, W / 2, H / 2);
            return;
        }
        for (const s of this.strokes) {
            if (!s.length) continue;
            c.beginPath();
            c.fillStyle = INK;
            c.arc(s[0].x, s[0].y, LINE / 2, 0, Math.PI * 2);
            c.fill();
            for (let i = 1; i < s.length; i++) this.segment(s[i - 1], s[i]);
        }
    }

    /** Bounding box of the ink (non-transparent pixels) plus a margin; null when blank. */
    inkBox() {
        const data = this.ctx.getImageData(0, 0, W, H).data;
        let minX = W, minY = H, maxX = -1, maxY = -1;
        for (let y = 0; y < H; y++) {
            for (let x = 0; x < W; x++) {
                if (data[(y * W + x) * 4 + 3] > 16) {
                    if (x < minX) minX = x;
                    if (x > maxX) maxX = x;
                    if (y < minY) minY = y;
                    if (y > maxY) maxY = y;
                }
            }
        }
        if (maxX < 0) return null;
        const x = Math.max(0, minX - PAD), y = Math.max(0, minY - PAD);
        return { x, y, w: Math.min(W, maxX + PAD + 1) - x, h: Math.min(H, maxY + PAD + 1) - y };
    }

    changed() {
        this.dispatchEvent(new CustomEvent('signaturechange', { detail: { empty: this.isEmpty() } }));
    }
}
