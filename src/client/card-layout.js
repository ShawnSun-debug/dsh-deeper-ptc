// Widths for the cards of one turn, in order.
export function createCardLayout() {
  // ---- Layout -----------------------------------------------------------------------------------
  // Pair consecutive displays in order. Decisions, cards with actions and explicit full widths break
  // a row; a wide block keeps its card on the whole row. A trailing unpaired card spans it rather
  // than leaving a gap. Width is CSS: halves and thirds on a wide conversation, stacking when narrow.
  function canPair(card) {
    if ((card.kind ?? 'card') !== 'card' || card.actions?.length || card.size === 'full') return false;
    if (card.size) return true;
    const blocks = card.blocks ?? [];
    return blocks.length <= 3 && !blocks.some(block =>
      block.type === 'table' ||
      (block.type === 'line' && (block.points?.length ?? 0) > 12) ||
      (block.items?.length ?? 0) > 6 || (block.text?.length ?? 0) > 280);
  }

  const itemCount = block => Array.isArray(block.items) ? block.items.length : 0;
  // Three small cards still share a row when all three are tiny; nothing else takes a third.
  function isTiny(card) {
    const blocks = Array.isArray(card.blocks) ? card.blocks : [];
    if (blocks.length > 1 || (card.actions?.length ?? 0) > 1) return false;
    return blocks.every(block => (block.type === 'stats' && itemCount(block) <= 2) || (block.type === 'progress' && itemCount(block) <= 1)
      || (block.type === 'rows' && itemCount(block) <= 2) || block.type === 'tags');
  }

  /**
   * Widths for the cards of one turn, in order. Consecutive displays pair (two halves, or three
   * thirds when all three are tiny or authored as third); a display with no partner takes the full
   * width rather than leaving a gap.
   */
  function layoutSizes(cards) {
    const sizes = new Map();
    for (let i = 0; i < cards.length;) {
      const card = cards[i];
      if (!canPair(card) || !cards[i + 1] || !canPair(cards[i + 1])) {
        sizes.set(card, 'full');
        i++;
        continue;
      }
      const trio = cards[i + 2] && [0, 1, 2].every(n => canPair(cards[i + n])
        && (cards[i + n].size === 'third' || (cards[i + n].size === undefined && isTiny(cards[i + n]))));
      const count = trio ? 3 : 2;
      for (let n = 0; n < count; n++) sizes.set(cards[i++], trio ? 'third' : 'half');
    }
    return sizes;
  }

  return { layoutSizes };
}
