// Font loading, ResizeObserver and React can complete on different frames.
// Check the actual header geometry before taking a fit measurement.
export function settleLibrary(page) {
  return page.evaluate(async () => {
    let previous, unchanged = 0;
    for (let step = 0; step < 60; step++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const header = document.querySelector('.auto-sized-table thead');
      const row = document.querySelector('[data-virtual-index]');
      if (!row) continue;
      const geometry = [header, ...(header?.querySelectorAll('th') ?? []), row]
        .filter(Boolean).map(el => {
          const box = el.getBoundingClientRect();
          return [box.x, box.y, box.width, box.height];
        });
      await document.fonts.ready;
      const current = JSON.stringify(geometry);
      unchanged = current === previous ? unchanged + 1 : 0;
      if (unchanged >= 3) return;
      previous = current;
    }
    throw new Error('Transfer layout did not settle');
  });
}
