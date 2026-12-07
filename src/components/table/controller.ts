// Standard Gamepad uses positional Xbox buttons, including 8BitDo in X-input mode.
type Action = "up" | "down" | "left" | "right" | "accept" | "back";
const standard: [number, Action][] = [[0,"accept"],[1,"back"],[12,"up"],[13,"down"],[14,"left"],[15,"right"]];
const selector = 'button,summary,a[href],select,input:not([type=hidden]),textarea,[tabindex="0"]';

function navigate(action: Action) {
  const scope = document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]') ?? document;
  const controls = [...scope.querySelectorAll<HTMLElement>(selector)].filter(el =>
    el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && el.getClientRects().length > 0 &&
    getComputedStyle(el).visibility === "visible");
  const active = document.activeElement as HTMLElement;
  if (action === "back") {
    const close = scope.querySelector<HTMLElement>('[data-pad-back]');
    if (active.matches('textarea,input') && controls.includes(active)) active.blur();
    else if (close) close.click();
    else if (active.closest('details[open]')) active.closest('details')!.open = false;
    return;
  }
  if (!controls.length) return;
  if (!controls.includes(active)) { controls[0].focus(); return; }
  if (action === "accept") { active.click(); return; }
  const horizontal = action === "left" || action === "right";
  const step = action === "left" || action === "up" ? -1 : 1;
  if (horizontal && active instanceof HTMLSelectElement) {
    const options = [...active.options].filter(option => !option.disabled);
    const next = options[options.indexOf(active.selectedOptions[0]) + step];
    if (next) { active.value = next.value; active.dispatchEvent(new Event("change", { bubbles: true })); }
    return;
  }
  if (horizontal && active instanceof HTMLInputElement && active.type === "range") {
    if (step > 0) active.stepUp(); else active.stepDown();
    active.dispatchEvent(new Event("input", { bubbles: true })); return;
  }
  // Up/down traverse all controls in reading order, even in scrollable sheets.
  const target = controls[controls.indexOf(active) + step];
  target?.focus();
}

export function startController() {
  let frame = 0;
  let previous = new Set<Action>();
  let repeatAt = 0;
  let source = -1;
  function poll(now: number) {
    frame = requestAnimationFrame(poll);
    if (document.hidden) { previous.clear(); source = -1; return; }
    let pads: (Gamepad | null)[];
    try { pads = Array.from(navigator.getGamepads?.() ?? []); } catch { return; }
    const pad = pads.find(p => p?.connected && p.mapping === "standard" &&
      (p.buttons.some(b => b.pressed) || p.axes.slice(0,2).some(a => Math.abs(a) > .6)));
    if (!pad) { previous.clear(); source = -1; return; }
    if (source !== pad.index) previous.clear();
    source = pad.index;
    const held = new Set<Action>(standard.filter(([i]) => pad.buttons[i]?.pressed).map(([,a]) => a));
    const [x,y] = pad.axes;
    if (Math.max(Math.abs(x),Math.abs(y)) > .6) held.add(Math.abs(x) > Math.abs(y) ? (x < 0 ? "left" : "right") : (y < 0 ? "up" : "down"));
    for (const action of held) {
      const fresh = !previous.has(action);
      if (fresh || (now >= repeatAt && action !== "accept" && action !== "back")) {
        document.documentElement.dataset.controller = "active";
        navigate(action);
        repeatAt = now + (fresh ? 400 : 155);
        break;
      }
    }
    previous = held;
  }
  const native = location.hostname === "appassets.androidplatform.net";
  const nativeAction = (e: Event) => {
    const action = (e as CustomEvent<Action>).detail;
    if (standard.some(([,a]) => a === action)) {
      document.documentElement.dataset.controller = "active";
      navigate(action);
    }
  };
  if (native) window.addEventListener("table-pad", nativeAction);
  else frame = requestAnimationFrame(poll);
  const pointer = () => { delete document.documentElement.dataset.controller; };
  document.addEventListener("pointerdown", pointer);
  return () => { cancelAnimationFrame(frame); window.removeEventListener("table-pad", nativeAction); document.removeEventListener("pointerdown", pointer); pointer(); };
}
