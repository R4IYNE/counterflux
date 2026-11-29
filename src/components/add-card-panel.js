import { searchCards } from '../db/search.js';
import { getCardThumbnail, getCardImage, getCardName } from '../db/card-accessor.js';

/**
 * Render the Add Card LHS panel HTML.
 *
 * Phase 8 Plan 2: renamed from `renderAddCardModal`. The Alpine x-data state
 * machine (searchQuery, searchResults, selectedCard, quantity, foil, category,
 * searching, _debounce, _searchId, doSearch, selectCard, getPrice,
 * addToCollection, reset, close) is PRESERVED verbatim. Only the outer chrome
 * changes: the backdrop + fixed-center modal wrapper is replaced with a
 * 360px LHS column (<aside class="tc-panel-column">).
 *
 * D-01: addToCollection() does NOT close the panel (rapid multi-card entry).
 * D-02: Width is 360px fixed.
 * D-03 / Pitfall 6: panelOpen default state is owned by the collection store
 *   (localStorage tc_panel_open; null → true).
 * D-27: Panel header contains ADD TO COLLECTION title + chevron close +
 *   action row with BROWSE PRECONS (disabled placeholder — Plan 3 wires it)
 *   and MASS ENTRY shortcut.
 * D-28: Chevron close fires togglePanel(), which persists tc_panel_open=false.
 *
 * @returns {string} HTML string
 */
export function renderAddCardPanel() {
  // Expose searchCards on window so Alpine x-data templates can access it
  // (dynamic import() inside x-data strings has no module context)
  window.__cf_searchCards = searchCards;

  return `
    <aside
      x-data="{
        searchQuery: '',
        searchResults: [],
        selectedCard: null,
        quantity: 1,
        foil: false,
        category: 'owned',
        searching: false,
        _debounce: null,
        _searchId: 0,

        async doSearch(q) {
          this.searchQuery = q;
          if (!q || q.length < 2) {
            this.searchResults = [];
            this.searching = false;
            return;
          }
          this.searching = true;
          clearTimeout(this._debounce);
          const thisSearchId = ++this._searchId;
          this._debounce = setTimeout(async () => {
            try {
              const cards = await window.__cf_searchCards(q, 24);
              if (thisSearchId !== this._searchId) return;
              this.searchResults = cards.map(c => ({
                ...c,
                _thumb: null,
                _name: c.name,
              }));
            } catch(e) {
              if (thisSearchId === this._searchId) {
                this.searchResults = [];
              }
            }
            this.searching = false;
          }, 50);
        },

        selectCard(card) {
          this.selectedCard = card;
          this.searchResults = [];
          this.searchQuery = '';
          // Phase 8 Plan 2: fire printings load for the newly-selected card
          if (card && typeof $store.collection.loadPrintings === 'function') {
            $store.collection.loadPrintings(card);
          }
        },

        getPrice() {
          if (!this.selectedCard) return 'N/A';
          const p = this.foil
            ? this.selectedCard.prices?.eur_foil
            : this.selectedCard.prices?.eur;
          if (!p) return 'N/A';
          return window.__cf_eurToGbp ? window.__cf_eurToGbp(p) : p;
        },

        async addToCollection() {
          if (!this.selectedCard) return;
          await $store.collection.addCard(
            this.selectedCard.id,
            this.quantity,
            this.foil,
            this.category
          );
          // POLISH-11: wishlist path uses 'Added to wishlist' wording
          const target = this.category === 'wishlist' ? 'wishlist' : 'collection';
          $store.toast.success(this.selectedCard.name + ' added to ' + target + '.');
          this.reset();
          // D-01: panel stays open. Refocus the search input for rapid entry.
          this.\$nextTick(() => {
            const input = this.\$el.querySelector('input[type=\\'text\\']');
            if (input) input.focus();
          });
        },

        reset() {
          this.searchQuery = '';
          this.searchResults = [];
          this.selectedCard = null;
          this.quantity = 1;
          this.foil = false;
          this.category = 'owned';
        },

        close() {
          this.reset();
          \$store.collection.togglePanel();
        },

        onPrintingSelected(detail) {
          if (!this.selectedCard || this.selectedCard.id !== detail.cardId) return;
          const p = detail.printing;
          // In-place mutation — Alpine reactivity re-renders the preview.
          this.selectedCard = {
            ...this.selectedCard,
            image_uris: p.image_uris,
            set: p.set,
            collector_number: p.collector_number,
            prices: p.prices,
          };
        }
      }"
      x-show="$store.collection.panelOpen"
      x-init="window.addEventListener('cf:printing-selected', (e) => onPrintingSelected(e.detail))"
      x-cloak
      class="tc-panel-column"
      style="width: 360px; flex-shrink: 0; background: var(--color-surface); border-right: 1px solid var(--color-border-ghost); position: sticky; top: 64px; align-self: flex-start; height: calc(100vh - 64px); display: flex; flex-direction: column; overflow: visible; transition: transform 200ms ease-out;"
    >
      <!-- FOLLOWUP-1 (Phase 08.1): aside is overflow:visible so the
           absolutely-positioned search dropdown can escape its content box;
           the panel body's own scroll lives on this inner wrapper instead.
           Quick task 260515-05m: split into a sticky header (title + chevron
           close + action row) that pins to the top of the panel, and the
           scrollable body below. Keeps ADD TO COLLECTION + BROWSE PRECONS +
           MASS ENTRY reachable while the user scrolls the form's printings
           strip / qty / category / action buttons. -->
      <!-- Sticky header region — title, close, and action row -->
      <div class="tc-panel-header" style="padding: 24px 24px 16px; background: var(--color-surface); border-bottom: 1px solid var(--color-border-ghost); display: flex; flex-direction: column; gap: 16px; flex-shrink: 0;">
        <!-- Header row: title + chevron close -->
        <div style="display: flex; align-items: center; justify-content: space-between;">
          <h2 style="font-family: 'Syne', sans-serif; font-size: 20px; font-weight: 700; line-height: 1.2; letter-spacing: 0.01em; color: var(--color-text-primary); margin: 0; text-transform: uppercase;">
            ADD TO COLLECTION
          </h2>
          <button
            @click="$store.collection.togglePanel()"
            aria-label="Collapse add panel"
            title="Collapse panel"
            style="width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; background: transparent; border: none; cursor: pointer; color: var(--color-text-muted); transition: all 120ms ease-out;"
            onmouseenter="this.style.color='var(--color-secondary)'; this.style.boxShadow='0 0 8px var(--color-glow-red)'"
            onmouseleave="this.style.color='var(--color-text-muted)'; this.style.boxShadow='none'"
          >
            <span class="material-symbols-outlined" style="font-size: 20px;">chevron_left</span>
          </button>
        </div>

        <!-- Action row: BROWSE PRECONS (Plan 3 — wires to precon browser drawer) + MASS ENTRY -->
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button
            @click="$store.collection.preconBrowserOpen = true; $store.collection.loadPrecons()"
            style="flex: 1; min-width: 120px; padding: 8px 12px; font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.15em; color: var(--color-text-primary); background: var(--color-surface-hover); border: 1px solid var(--color-border-ghost); cursor: pointer; text-transform: uppercase;"
            onmouseenter="this.style.background='var(--color-background)'"
            onmouseleave="this.style.background='var(--color-surface-hover)'"
          >BROWSE PRECONS</button>
          <button
            @click="$store.collection.massEntryOpen = true"
            style="flex: 1; min-width: 120px; padding: 8px 12px; font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.15em; color: var(--color-text-primary); background: var(--color-surface-hover); border: 1px solid var(--color-border-ghost); cursor: pointer; text-transform: uppercase;"
            onmouseenter="this.style.background='var(--color-background)'"
            onmouseleave="this.style.background='var(--color-surface-hover)'"
          >MASS ENTRY</button>
          <button
            @click="window.location.hash = '#/scan'"
            style="flex: 1; min-width: 120px; padding: 8px 12px; font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.15em; color: var(--color-text-primary); background: var(--color-surface-hover); border: 1px solid var(--color-border-ghost); cursor: pointer; text-transform: uppercase;"
          >SCAN CARDS</button>
        </div>

        <!-- Search input + dropdown (260516-vp4: moved from body to header so
             the dropdown's containing block is OUTSIDE tc-panel-body's
             overflow:auto context. Otherwise the dropdown gets clipped at the
             body's bottom edge regardless of its own max-height. -->
        <div style="position: relative;">
          <input
            type="text"
            :value="searchQuery"
            @input="doSearch($event.target.value)"
            placeholder="SEARCH CARD NAME..."
            style="width: 100%; box-sizing: border-box; background: var(--color-background); border: 1px solid var(--color-border-ghost); color: var(--color-text-primary); padding: 8px 12px; font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; outline: none;"
            onfocus="this.style.borderColor='var(--color-primary)'"
            onblur="this.style.borderColor='var(--color-border-ghost)'"
            autocomplete="off"
          >

          <!-- Search results dropdown — max-height uses min(540px, viewport
               minus header offset) so on short viewports the dropdown shrinks
               instead of running off the bottom of the screen. -->
          <div x-show="searchResults.length > 0"
               style="position: absolute; top: 100%; left: 0; right: 0; margin-top: 4px; background: var(--color-surface); border: 1px solid var(--color-border-ghost); max-height: min(540px, calc(100vh - 240px)); overflow-y: auto; z-index: 10; box-shadow: 0 8px 20px rgba(11, 12, 16, 0.6);">
          <!-- Quick task 260514-uqc: inline affordance hint shown above the
               results when bulk data is still streaming. Layer 1's API fallback
               is serving these results; once \$store.bulkdata.status === 'ready'
               this banner collapses and Dexie takes over silently. -->
          <template x-if="\$store.bulkdata && \$store.bulkdata.status !== 'ready'">
            <div style="display: flex; align-items: center; gap: 6px; padding: 6px 12px; background: var(--color-surface-hover); border-bottom: 1px solid var(--color-border-ghost); color: var(--color-text-muted); font-family: 'JetBrains Mono', monospace; font-size: 10px; letter-spacing: 0.1em; text-transform: uppercase;">
              <span class="material-symbols-outlined" style="font-size: 12px;">cloud_sync</span>
              <span>Using Scryfall search &mdash; local catalog warming up</span>
            </div>
          </template>
          <template x-for="(card, idx) in searchResults" :key="card.id">
            <button
              @click="selectCard(card)"
              class="cf-dropdown-row"
              style="width: 100%; display: flex; align-items: center; gap: 16px; padding: 8px 12px; min-height: 56px; text-align: left; cursor: pointer; background: transparent; border: none; color: var(--color-text-primary);"
              onmouseenter="this.style.background='var(--color-surface-hover)'"
              onmouseleave="this.style.background='transparent'"
            >
              <img
                :src="card.image_uris?.small || ''"
                :alt="card.name"
                class="cf-card-img"
                style="height: 40px; width: auto; flex-shrink: 0;"
                loading="lazy"
                onerror="this.style.display='none'"
              >
              <span style="font-family: 'Space Grotesk', sans-serif; font-size: 14px; font-weight: 700; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"
                    x-text="card.name"></span>
              <i class="ss" :class="'ss-' + card.set"
                 style="font-size: 14px; color: var(--color-text-dim);"></i>
            </button>
          </template>
          </div>
        </div>
      </div><!-- /.tc-panel-header -->

      <!-- Scrollable body region (260516-vp4: search input moved into the
           header above; this body now starts with the empty state and selected-
           card preview). -->
      <div class="tc-panel-body" style="flex: 1; min-height: 0; overflow-y: auto; padding: 16px 24px 24px; display: flex; flex-direction: column; gap: 16px;">

      <!-- Empty state (idle — no query, no selected card). Quick task 260514-uqc:
           drop the bulkdata gate; search works regardless of bulkdata.status now. -->
      <template x-if="!searchQuery && !selectedCard">
        <div style="display: flex; flex-direction: column; gap: 4px; padding: 8px 0;">
          <span style="font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.15em; color: var(--color-text-muted); text-transform: uppercase;">
            READY TO ARCHIVE
          </span>
          <span style="font-family: 'Space Grotesk', sans-serif; font-size: 14px; font-weight: 400; line-height: 1.5; color: var(--color-text-muted);">
            Search for a card, or browse a precon to add one hundred at once.
          </span>
        </div>
      </template>

      <!-- Selected card preview -->
      <template x-if="selectedCard">
        <div style="display: flex; gap: 16px; align-items: flex-start;">
          <img
            :src="selectedCard.image_uris?.small || ''"
            :alt="selectedCard.name"
            class="cf-card-img"
            style="width: 96px; height: auto; object-fit: contain; flex-shrink: 0;"
            loading="lazy"
            onerror="this.style.display='none'"
          >
          <div style="display: flex; flex-direction: column; gap: 4px;">
            <span style="font-family: 'Space Grotesk', sans-serif; font-size: 14px; font-weight: 700; color: var(--color-text-primary);" x-text="selectedCard.name"></span>
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; color: var(--color-primary);"
                  x-text="getPrice()"></span>
            <span style="font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; color: var(--color-text-muted);"
                  x-text="(selectedCard.set || '').toUpperCase() + ' · ' + (selectedCard.collector_number || '')"></span>
          </div>
        </div>
      </template>

      <!-- Printing strip (Plan 2 Task 5 — D-13..D-18) -->
      <template x-if="selectedCard">
        <div style="display: flex; flex-direction: column; gap: 8px;">
          <label style="font-family: 'JetBrains Mono', monospace; font-size: 11px; font-weight: 700; letter-spacing: 0.15em; color: var(--color-text-muted); text-transform: uppercase;">
            PRINTINGS
          </label>
          <!-- Loading skeleton while printings fetch -->
          <template x-if="$store.collection.printingsByCardId[selectedCard.id]?.loading">
            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
              <template x-for="i in 6" :key="i">
                <div class="animate-pulse" style="width: 32px; height: 32px; background: var(--color-surface-hover); border: 1px solid var(--color-border-ghost);"></div>
              </template>
            </div>
          </template>
          <!-- Resolved strip — Quick task 260516-2tg: cap at max-height 160px
               with overflow-y: auto so cards with 40+ printings (e.g. Lightning
               Bolt, Sol Ring) don't push QTY / FOIL / CATEGORY / ADD CARD
               below the panel's scroll viewport. Padding-right reserves space
               for the scrollbar so set icons don't crowd the gutter. -->
          <template x-if="!$store.collection.printingsByCardId[selectedCard.id]?.loading">
            <div style="display: flex; gap: 8px; flex-wrap: wrap; max-height: 160px; overflow-y: auto; padding-right: 4px;">
              <template x-for="p in ($store.collection.printingsByCardId[selectedCard.id]?.printings || [])" :key="p.id">
                <button
                  @click="$store.collection.selectPrinting(selectedCard.id, p.id)"
                  :title="p.set_name + ' (' + (p.released_at ? p.released_at.slice(0,4) : '') + ') · ' + (window.__cf_eurToGbp ? window.__cf_eurToGbp(p.prices?.eur) : '--')"
                  :aria-label="p.set_name + ' printing, ' + (p.released_at ? p.released_at.slice(0,4) : '')"
                  :aria-pressed="$store.collection.activePrintingIdByCard[selectedCard.id] === p.id"
                  :style="$store.collection.activePrintingIdByCard[selectedCard.id] === p.id
                    ? 'width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; background: var(--color-primary); color: var(--color-text-primary); border: 1px solid var(--color-primary); cursor: pointer; box-shadow: 0 0 12px var(--color-glow-blue); transition: all 150ms ease-out; flex-shrink: 0;'
                    : 'width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; background: var(--color-background); color: var(--color-text-dim); border: 1px solid var(--color-border-ghost); cursor: pointer; transition: all 150ms ease-out; flex-shrink: 0;'"
                >
                  <i class="ss" :class="'ss-' + p.set" style="font-size: 16px;"></i>
                </button>
              </template>
            </div>
          </template>
        </div>
      </template>

      <!-- Quantity -->
      <div style="display: flex; align-items: center; gap: 8px;">
        <label style="font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; font-weight: 700; color: var(--color-text-muted);">
          QTY
        </label>
        <input
          type="number"
          x-model.number="quantity"
          min="1"
          max="999"
          style="width: 80px; background: var(--color-background); border: 1px solid var(--color-border-ghost); color: var(--color-text-primary); padding: 4px 8px; font-family: 'JetBrains Mono', monospace; font-size: 11px; text-align: center; outline: none;"
        >
      </div>

      <!-- Foil toggle -->
      <label style="display: flex; align-items: center; gap: 8px; cursor: pointer;">
        <input type="checkbox" x-model="foil" class="accent-primary" style="width: 16px; height: 16px;">
        <span style="font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.15em; font-weight: 700; color: var(--color-text-muted);">
          FOIL
        </span>
      </label>

      <!-- 260522-cta: OWNED/WISHLIST radio toggle replaced with two
           separate action buttons. The category property still drives the
           toast wording in addToCollection() and the existing collection
           store insert; each button just sets category before calling. -->

      <!-- Action buttons — Add to Collection (primary fill) and Add to
           Wishlist (primary outline) sit side-by-side. Both share flex: 1
           so they split the row evenly; padding tightened from 10px to 8px
           and label letter-spacing softened from 0.15em to 0.1em so longer
           labels still fit at 360px panel width without wrapping. -->
      <div style="display: flex; flex-direction: row; gap: 8px; padding-top: 8px;">
        <button
          @click="category = 'owned'; addToCollection()"
          :disabled="!selectedCard"
          :style="selectedCard ? 'background: var(--color-primary); color: var(--color-text-primary); cursor: pointer; border: 1px solid var(--color-primary);' : 'background: var(--color-surface-hover); color: var(--color-text-dim); cursor: not-allowed; opacity: 0.5; border: 1px solid var(--color-border-ghost);'"
          style="flex: 1; min-width: 0; padding: 8px 12px; font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; font-weight: 700; white-space: nowrap;">
          ADD TO COLLECTION
        </button>
        <button
          @click="category = 'wishlist'; addToCollection()"
          :disabled="!selectedCard"
          :style="selectedCard ? 'background: transparent; color: var(--color-text-primary); cursor: pointer; border: 1px solid var(--color-primary);' : 'background: var(--color-surface-hover); color: var(--color-text-dim); cursor: not-allowed; opacity: 0.5; border: 1px solid var(--color-border-ghost);'"
          style="flex: 1; min-width: 0; padding: 8px 12px; font-family: 'JetBrains Mono', monospace; font-size: 11px; text-transform: uppercase; letter-spacing: 0.1em; font-weight: 700; white-space: nowrap;">
          ADD TO WISHLIST
        </button>
      </div>
      </div><!-- /.tc-panel-body -->
    </aside>
  `;
}
