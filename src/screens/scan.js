// src/screens/scan.js
// Camera card scanner (first cut, 2026-11-29). Phone-sized full-viewport screen.
//
// Recognition is CollectorVision (https://github.com/HanClinto/CollectorVision,
// AGPL-3.0), loaded at RUNTIME from its GitHub Pages deployment: corner
// detector + art embedder + ~110k-printing catalogue, all on-device. Nothing
// from it is vendored into this repo. Each confirmed card arrives as a
// Scryfall id; we fetch the full card (price, set) through the rate-limited
// queue, hold it in a session tray, and commit the tray through
// $store.collection.addBatch (one transaction, one undo).
import Alpine from 'alpinejs';
import { db } from '../db/schema.js';
import { queueScryfallRequest } from '../services/scryfall-queue.js';
import { eurToGbp } from '../services/currency.js';

const CV_BASE = 'https://hanclinto.github.io/CollectorVision/';

const MONO = "font-family:'JetBrains Mono',monospace;font-size:11px;letter-spacing:0.1em;text-transform:uppercase;";
const BTN = MONO + 'padding:10px 12px;border:1px solid var(--color-border-ghost);background:var(--color-surface-hover);color:var(--color-text-primary);cursor:pointer;font-weight:700;';

function el(tag, style, text) {
  const n = document.createElement(tag);
  if (style) n.style.cssText = style;
  if (text != null) n.textContent = text;
  return n;
}

function priceOf(card, foil) {
  const p = foil ? (card.prices?.eur_foil || card.prices?.eur) : card.prices?.eur;
  if (!p) return '--';
  try { return eurToGbp(p); } catch { return '€' + p; }
}

export function mount(container) {
  // session rows: { key, card, foil, quantity }
  const session = [];
  let stickyFoil = false;
  let scanner = null;
  let disposed = false;

  const root = el('div', 'position:fixed;inset:0;z-index:9000;background:var(--color-background);color:var(--color-text-primary);display:flex;flex-direction:column;');

  // Header
  const header = el('div', 'display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--color-border-ghost);flex-shrink:0;');
  const back = el('button', BTN, 'Close');
  back.onclick = () => { window.location.hash = '#/treasure-cruise'; };
  const title = el('span', MONO + 'flex:1;font-weight:700;', 'Scan cards');
  const foilBtn = el('button', BTN, 'Foil: off');
  foilBtn.onclick = () => {
    stickyFoil = !stickyFoil;
    foilBtn.textContent = 'Foil: ' + (stickyFoil ? 'on' : 'off');
    foilBtn.style.background = stickyFoil ? 'var(--color-primary)' : 'var(--color-surface-hover)';
  };
  header.append(back, title, foilBtn);

  // Camera area (the applet mounts its own video + overlay + status here)
  const cam = el('div', 'flex-shrink:0;max-height:45vh;overflow:hidden;background:#000;');
  const status = el('div', MONO + 'padding:6px 12px;color:var(--color-text-muted);flex-shrink:0;', 'Starting scanner. First load downloads about 45 MB.');

  // Tray
  const tray = el('div', 'flex:1;min-height:0;overflow-y:auto;');
  const footer = el('div', 'display:flex;gap:8px;padding:8px 12px;border-top:1px solid var(--color-border-ghost);flex-shrink:0;');
  const clearBtn = el('button', BTN, 'Clear');
  const commitBtn = el('button', BTN + 'flex:1;background:var(--color-primary);border-color:var(--color-primary);', 'Add 0 to collection');
  footer.append(clearBtn, commitBtn);

  root.append(header, cam, status, tray, footer);
  container.appendChild(root);

  function render() {
    tray.replaceChildren();
    let total = 0;
    for (const row of session) {
      total += row.quantity;
      const line = el('div', 'display:flex;align-items:center;gap:10px;padding:6px 12px;border-bottom:1px solid var(--color-border-ghost);');
      const img = el('img', 'height:48px;width:auto;flex-shrink:0;');
      img.src = row.card.image_uris?.small || row.card.card_faces?.[0]?.image_uris?.small || '';
      img.alt = row.card.name || '';
      const info = el('div', 'flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;');
      info.append(
        el('span', "font-family:'Space Grotesk',sans-serif;font-size:14px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", row.card.name || 'Unknown card'),
        el('span', MONO + 'color:var(--color-text-muted);',
          (row.card.set || '').toUpperCase() + ' ' + (row.card.collector_number || '') + ' · ' + priceOf(row.card, row.foil)),
      );
      const foil = el('button', BTN + 'padding:6px 8px;' + (row.foil ? 'background:var(--color-primary);' : ''), row.foil ? 'Foil' : 'Non');
      foil.onclick = () => { row.foil = !row.foil; render(); };
      const minus = el('button', BTN + 'padding:6px 10px;', '-');
      minus.onclick = () => {
        row.quantity -= 1;
        if (row.quantity < 1) session.splice(session.indexOf(row), 1);
        render();
      };
      const qty = el('span', MONO + 'min-width:20px;text-align:center;', String(row.quantity));
      const plus = el('button', BTN + 'padding:6px 10px;', '+');
      plus.onclick = () => { row.quantity += 1; render(); };
      line.append(img, info, foil, minus, qty, plus);
      tray.appendChild(line);
    }
    if (!session.length) {
      tray.appendChild(el('div', MONO + 'padding:24px 12px;color:var(--color-text-muted);', 'Hold a card in view. It is added when recognised.'));
    }
    commitBtn.textContent = 'Add ' + total + ' to collection';
    commitBtn.disabled = total === 0;
    commitBtn.style.opacity = total === 0 ? '0.5' : '1';
  }

  async function onCardDetected(detected) {
    const id = detected?.cardId;
    if (!id || disposed) return;
    try {
      let card = await db.cards.get(id);
      // The local catalogue holds one printing per card, so most scanned
      // printings need fetching. Also refetch when the cached row has no prices.
      if (!card || !card.prices) {
        card = await queueScryfallRequest('https://api.scryfall.com/cards/' + encodeURIComponent(id));
        if (card?.id) { try { await db.cards.put(card); } catch { /* cache only */ } }
      }
      if (!card?.id) throw new Error('card lookup returned nothing');
      const foil = stickyFoil;
      const existing = session.find((r) => r.card.id === card.id && r.foil === foil);
      if (existing) {
        existing.quantity += 1;
        session.splice(session.indexOf(existing), 1);
        session.unshift(existing);
      } else {
        session.unshift({ card, foil, quantity: 1 });
      }
      status.textContent = 'Added ' + card.name + ' (match ' + Number(detected.score || 0).toFixed(2) + ')';
      try { navigator.vibrate?.(40); } catch { /* not on iOS */ }
      render();
    } catch (err) {
      console.error('[scan] lookup failed', err);
      status.textContent = 'Recognised a card but the Scryfall lookup failed. Check your connection.';
    }
  }

  clearBtn.onclick = () => { session.length = 0; render(); };
  commitBtn.onclick = async () => {
    if (!session.length) return;
    commitBtn.disabled = true;
    try {
      const entries = session.map((r) => ({
        scryfallId: r.card.id, quantity: r.quantity, foil: r.foil, category: 'owned',
      }));
      const count = session.reduce((n, r) => n + r.quantity, 0);
      await Alpine.store('collection').addBatch(entries, { label: 'scan' });
      session.length = 0;
      status.textContent = 'Added ' + count + ' card' + (count === 1 ? '' : 's') + ' to your collection.';
    } catch (err) {
      console.error('[scan] commit failed', err);
      status.textContent = 'Could not save the scan. Nothing was added; try again.';
    }
    render();
  };

  render();

  (async () => {
    try {
      // A Worker cannot be constructed from another origin, so wrap the hosted
      // worker module in a same-origin blob that imports it.
      const workerBlob = new Blob(
        ['import ' + JSON.stringify(CV_BASE + 'scanner.worker.mjs') + ';'],
        { type: 'text/javascript' },
      );
      const workerUrl = URL.createObjectURL(workerBlob);
      const mod = await import(/* @vite-ignore */ CV_BASE + 'lib/collectorvision-scanner-applet.mjs');
      if (disposed) return;
      scanner = await mod.createCollectorVisionScannerApplet({
        target: cam,
        workerUrl,
        scanIntervalMs: 250,
        consecutiveMatches: 2,
        cooldownMs: 2500,
        groupBySecondaryId: false, // we want the exact printing, not the oracle card
        showFpsOverlay: false,
        overlay: true,
        onReady: () => { status.textContent = 'Ready. Hold a card in view.'; },
        onProgress: (p) => {
          const pct = Number.isFinite(p?.progress) ? ' ' + Math.round(p.progress * 100) + '%' : '';
          status.textContent = 'Loading ' + (p?.stage || 'scanner') + pct;
        },
        onCardDetected,
        onError: (e) => {
          console.error('[scan] scanner error', e);
          status.textContent = 'Scanner error: ' + (e?.message || e);
        },
      });
      if (disposed) scanner.dispose?.();
    } catch (err) {
      console.error('[scan] failed to start', err);
      status.textContent = 'Scanner failed to start: ' + (err?.message || err);
    }
  })();

  container._cleanup = () => {
    disposed = true;
    try { scanner?.dispose?.(); } catch { /* already gone */ }
    root.remove();
  };
}
