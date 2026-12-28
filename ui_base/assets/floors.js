// full-screen views stacked on top of each other: one fills the container, the others wait above and
// below it, and an overview draws all of them small so one can be picked
//
// OWNS PLACEMENT ONLY. the host makes the views, decides which one is current and which keys move
// between them

// where every view goes, as plain numbers: {scale, items: [{x, y, scale}]}, x and y in px
function placeFloors({count, current, width, height, overview, labelWidth = 230}) {
  if (!overview) {
    return {
      scale: 1,
      items: Array.from({length: count}, (_, i) => ({x: 0, y: (i - current) * height, scale: 1})),
    };
  }
  // each view gets its own height plus an eighth as the gap to the next one
  const pitch = 1.12;
  const scale = Math.max(0.02, Math.min(0.3, (height - 40) / (Math.max(1, count) * height * pitch)));
  const x = Math.max(16, (width - width * scale - labelWidth) / 2);
  const top = (height - count * height * scale * pitch) / 2;
  return {
    scale,
    items: Array.from({length: count}, (_, i) => ({
      x, y: top + (i * pitch + (pitch - 1) / 2) * height * scale, scale,
    })),
  };
}

// container   gets .floors; every child is one view and gets .floor
// onPick      (index) => {}, a click on a view while the overview is on
function makeFloors(container, {onPick = () => {}} = {}) {
  let current = 0, overview = false;
  container.classList.add('floors');

  function place() {
    const views = [...container.children];
    current = Math.max(0, Math.min(views.length - 1, current));
    const {scale, items} = placeFloors({
      count: views.length, current, overview,
      width: container.clientWidth, height: container.clientHeight,
    });
    container.classList.toggle('floors-overview', overview);
    views.forEach((view, i) => {
      view.classList.add('floor');
      view.classList.toggle('floor-current', i === current);
      // out of sight is out of the tab order too; in the overview a view is a picture to click
      view.inert = !overview && i !== current;
      view.style.setProperty('--floor-scale', scale);
      const {x, y} = items[i];
      view.style.transform = overview
        ? `translate(${x}px, ${y}px) scale(${scale})` : `translateY(${y}px)`;
    });
  }

  function click(evt) {
    if (!overview) return;
    const index = [...container.children].findIndex(view => view.contains(evt.target));
    if (index < 0) return;
    evt.stopPropagation();
    evt.preventDefault();
    onPick(index);
  }

  // captured: what lies inside a small view must not take the click meant for the view
  container.addEventListener('click', click, true);
  const watch = new ResizeObserver(place);
  watch.observe(container);

  return {
    show(index) { current = index; place(); },
    setOverview(on) { overview = Boolean(on); place(); },
    isOverview: () => overview,
    place,
    destroy() {
      watch.disconnect();
      container.removeEventListener('click', click, true);
    },
  };
}
