// Layout is a local preference, independent of the map, side and online room.
const $ = id => document.getElementById(id);
const key = 'lancaster-layout';
const isPhone = () => document.body.classList.contains('phone');
let choice;

export function layoutPicker(lobby) {
  if (!choice) {
    try { choice = localStorage.getItem(key); } catch {}
    if (!['phone', 'standard'].includes(choice)) {
      choice = matchMedia('(max-width: 600px), (max-height: 600px) and (max-width: 1000px)').matches ? 'phone' : 'standard';
    }
  }
  const buttons = lobby.querySelectorAll('[data-layout]');
  function apply() {
    document.body.classList.toggle('phone', choice === 'phone');
    for (const b of buttons) {
      const on = b.dataset.layout === choice;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }
  for (const b of buttons) b.onclick = () => {
    choice = b.dataset.layout;
    try { localStorage.setItem(key, choice); } catch {}
    apply();
  };
  apply();
}

let refit;
// Leave room for the full sheet, including tabs that grow after opening.
export function focusPhone(cam, panel, x, y, width, height, maxZoom = 12) {
  if (!isPhone()) return false;
  const map = $('map'), top = $('topbar').offsetHeight;
  let left = 0, bottom = 22;
  if (panel && panel.offsetWidth) {
    const style = getComputedStyle(panel);
    if (style.getPropertyValue('--dock').trim() === 'side') {
      left = panel.getBoundingClientRect().right + 6;
    } else {
      bottom = parseFloat(style.bottom) + parseFloat(style.maxHeight) + 6;
    }
  }
  const w = map.clientWidth - left, h = map.clientHeight - top - bottom;
  const zoom = Math.max(.1, Math.min(maxZoom, (w - 24) / width, (h - 24) / height));
  Object.assign(cam, { zoom, x: x - left / (2 * zoom), y: y + (bottom - top) / (2 * zoom) });
  // On rotation, follow a focused location only if the player hasn't moved the map.
  const cx = cam.x, cy = cam.y;
  refit = () => {
    if (cam.x === cx && cam.y === cy && cam.zoom === zoom && (!panel || panel.offsetWidth)) {
      focusPhone(cam, panel, x, y, width, height, maxZoom);
    }
  };
  return true;
}

export function setupPhone(M, plans, orders, showObjectives) {
  if (!isPhone()) return;
  window.addEventListener('resize', () => refit?.());
  const menu = $('phoneMenuBtn'), tray = $('phoneTray'), shade = $('phoneShade');
  const objectives = $('toggleObjectives'), details = $('objectiveDetails');
  const deploy = $('mFold'), logistics = $('logiBtn');
  menu.hidden = false;
  document.querySelector('.clockLeft').append($('mLeft'));
  // Move the live controls so updates, shortcuts and network handlers stay in sync.
  for (const id of ['clock', 'status', 'speed', 'soundBtn', 'logiBtn', 'openDrone', 'touchBar', 'log']) {
    tray.append($(id));
  }
  function showTray(open) {
    tray.hidden = !open;
    menu.setAttribute('aria-expanded', String(open));
    shade.hidden = !open && details.hidden;
  }
  function dismiss() {
    if (!details.hidden) showObjectives(false);
    showTray(false);
  }
  objectives.addEventListener('click', () => {
    showTray(false);
    if (!details.hidden) {
      M.fold();
      plans.showLogistics(false);
    }
  });
  details.addEventListener('click', e => {
    if (e.target.closest('[data-obj]')) dismiss();
  }, true);
  menu.onclick = () => {
    const open = tray.hidden;
    dismiss();
    showTray(open);
  };
  shade.onclick = dismiss;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') dismiss(); });
  for (const b of [deploy, $('ordersBtn'), logistics]) {
    b.addEventListener('click', () => {
      dismiss();
      if (b !== logistics) plans.showLogistics(false);
      if (b !== $('ordersBtn') && plans.active()) plans.close();
      if (b === logistics && $('logiPanel').hidden) {
        orders.close();
        M.fold();
      }
    }, true);
  }
  $('closeLogi').hidden = false;
  $('touchBar').addEventListener('click', dismiss);
  $('openDrone').addEventListener('click', dismiss);
  dismiss();
}
