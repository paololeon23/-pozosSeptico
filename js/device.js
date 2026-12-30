const PHONE_MAX_SIDE = 600;

function isPhone() {
  const ua = navigator.userAgent || "";
  if (/iPad|Tablet/i.test(ua)) return false;
  const side = Math.min(window.screen?.width || window.innerWidth, window.screen?.height || window.innerHeight);
  const view = Math.min(window.innerWidth, window.innerHeight);
  if (side > PHONE_MAX_SIDE || view > PHONE_MAX_SIDE) return false;
  if (navigator.userAgentData?.mobile === true) return true;
  if (/iPhone|iPod/i.test(ua)) return true;
  if (/Android/i.test(ua)) return /Mobi/i.test(ua);
  return /Mobi|Phone/i.test(ua) && (navigator.maxTouchPoints || 0) > 0;
}

export function isFieldDevice() {
  return isPhone();
}

function keepFieldVisible() {
  const el = document.activeElement;
  if (!el?.matches?.("input:not([type=file]), textarea")) return;
  const scroller = el.closest(".scroll");
  if (!scroller) return;
  const pad = 12;
  const field = el.getBoundingClientRect();
  const box = scroller.getBoundingClientRect();
  if (field.bottom > box.bottom - pad) scroller.scrollTop += field.bottom - box.bottom + pad;
  else if (field.top < box.top + pad) scroller.scrollTop -= box.top + pad - field.top;
}

export function bindAppHeight() {
  const root = document.documentElement;
  let frame = 0;
  const apply = () => {
    frame = 0;
    const vv = window.visualViewport;
    const full = Math.round(window.innerHeight || 0);
    const seen = Math.round(vv?.height || full);
    const offset = Math.round(vv?.offsetTop || 0);
    const typing = !!document.activeElement?.matches?.("input:not([type=file]), textarea");
    const covered = Math.max(0, full - seen - offset);
    const keyboard = typing && (vv?.scale || 1) <= 1.01 && (covered > 80 || full - seen > 120);
    const h = keyboard ? seen : Math.max(full, seen);
    if (h > 0) root.style.setProperty("--app-height", `${h}px`);
    root.style.setProperty("--vv-offset", keyboard ? `${offset}px` : "0px");
    root.classList.toggle("keyboard-open", keyboard);
    if (typing) keepFieldVisible();
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };
  apply();
  window.addEventListener("resize", schedule);
  window.addEventListener("orientationchange", () => setTimeout(schedule, 250));
  window.visualViewport?.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("scroll", schedule);
  document.addEventListener("focusin", () => setTimeout(schedule, 50));
  document.addEventListener("focusout", () => setTimeout(schedule, 50));
}

export function bindFieldLock() {
  const allowed = isPhone();
  const check = () => {
    if (isPhone() !== allowed) location.reload();
  };
  window.addEventListener("resize", check);
  window.addEventListener("orientationchange", () => setTimeout(check, 250));
}

let bounceBound = false;

export function preventBounce(scrollEl) {
  if (!bounceBound) {
    bounceBound = true;
    document.body.addEventListener("touchmove", (e) => {
      if (e.target === document.documentElement || e.target === document.body) {
        e.preventDefault();
      }
    }, { passive: false });
  }
  if (!scrollEl || scrollEl.dataset.bounce === "1") return;
  scrollEl.dataset.bounce = "1";
  let startY = 0;
  scrollEl.addEventListener("touchstart", (e) => {
    startY = e.touches[0].clientY;
  }, { passive: true });
  scrollEl.addEventListener("touchmove", (e) => {
    if (!e.cancelable || e.touches.length > 1) return;
    const area = e.target.closest?.("textarea");
    if (area && area.scrollHeight > area.clientHeight) return;
    const y = e.touches[0].clientY;
    const up = y > startY;
    const down = y < startY;
    const { scrollTop, scrollHeight, clientHeight } = scrollEl;
    const atTop = scrollTop <= 0;
    const atBottom = scrollTop + clientHeight >= scrollHeight - 1;
    if ((atTop && up) || (atBottom && down)) {
      e.preventDefault();
    }
  }, { passive: false });
}
