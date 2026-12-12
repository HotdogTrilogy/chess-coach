// Haptic taps on phones. Android: the Vibration API. iPhone (iOS 18+): Safari has no vibration API,
// but toggling a hidden <input type="checkbox" switch> plays the system's light haptic, so we use that.
let label = null, enabled = true;
const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
export function setHaptics(on) { enabled = !!on; }
export const hapticsSupported = () => touch() && (typeof navigator.vibrate === 'function' || /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function iosTick() {
  if (!label) {
    label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
    const input = document.createElement('input');
    input.type = 'checkbox'; input.setAttribute('switch', ''); input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
  }
  try { label.click(); } catch (e) { /* ignore */ }
}
const PATTERNS = { tap: [12], success: [18, 70, 18], error: [35, 60, 35, 60, 35], light: [8] };
const TICKS = { tap: [0], success: [0, 110], error: [0, 90, 180], light: [0] };

// kind: 'tap' (your move), 'success' (solved), 'error' (wrong move), 'light'
export function haptic(kind = 'tap') {
  if (!enabled || !touch()) return;
  if (typeof navigator.vibrate === 'function') { try { navigator.vibrate(PATTERNS[kind] || PATTERNS.tap); } catch (e) { /* ignore */ } return; }
  (TICKS[kind] || [0]).forEach((ms) => (ms ? setTimeout(iosTick, ms) : iosTick()));
}
