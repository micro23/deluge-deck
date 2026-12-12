// Check controls, including the last button, rather than just the toolbar
// outline. A fixed-width menu can fit while its children run off screen.
export function selectionFits(page) {
  return page.locator('.bulk-bar').evaluate(bar => {
    const box = bar.getBoundingClientRect();
    const actions = bar.querySelector('.bulk-actions').getBoundingClientRect();
    const summary = bar.querySelector('.bulk-summary').getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1 &&
      (summary.right <= actions.left + 1 || summary.bottom <= actions.top + 1) &&
      [...bar.querySelectorAll('button,.bulk-rates > span,#bulk-size')].every(el => {
        const rect = el.getBoundingClientRect();
        if (el.tagName === 'BUTTON') {
          if (innerWidth <= 540 && (rect.width < 44 || rect.height < 44)) return false;
          if (!el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))) return false;
        }
        return rect.width > 0 && el.scrollWidth <= el.clientWidth + 1 &&
          rect.left >= box.left - 1 && rect.right <= box.right + 1 &&
          rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
      });
  });
}
