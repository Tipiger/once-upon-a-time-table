// Turn values count signed half-turns so either side can keep rotating in either direction.
const flipThreshold = 45 / 180;
const deadZone = 7;

export function enableDisplayGesture(button) {
  const stage = button.closest('.inspection-stage');
  const turn = button.querySelector('.card-turn');
  const frontLabel = button.getAttribute('aria-label');
  const points = new Map();
  let grip = null, pinch = null, zoom = 1, restingTurn = 0;

  const picture = turn.querySelector('.inset-illustration > img');
  const highlights = turn.querySelectorAll('.inspection-foil > i');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let pose = 0, frame = 0, settling = null;
  const rotation = value => 'rotateY(' + value * 180 + 'deg)';
  const parallax = value => 'translateX(' + 4 * Math.sin(value * Math.PI) + 'px) scale(1.12)';
  const glint = value => 'translateX(' + (56 - 112 * Math.abs(Math.sin(value * Math.PI))) + '%)';

  function showTurn(value) {
    pose = value;
    turn.style.transform = rotation(value);
    if (picture) picture.style.transform = parallax(value);
    for (const band of highlights) band.style.transform = glint(value);
  }

  function visibleTurn() {
    if (!settling) return pose;
    const progress = settling.rotation.effect.getComputedTiming().progress;
    return progress === null ? pose : settling.from + (settling.target - settling.from) * progress;
  }
  // The relief renderer samples the same eased angle as the compositor.
  turn.readInspectionTurn = picture ? () => pose : visibleTurn;

  function catchTurn() {
    const value = visibleTurn();
    if (settling) {
      for (const animation of settling.animations) animation.cancel();
      settling = null;
      showTurn(value);
    }
    return value;
  }

  function requestPaint() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      if (!button.isConnected) return;
      if (grip?.dragging) showTurn(grip.value);
      else if (picture && settling) {
        showTurn(visibleTurn());
        requestPaint();
      }
    });
  }

  function settle(target) {
    const from = catchTurn();
    restingTurn = target;
    if (from === target || reducedMotion.matches) {
      showTurn(target);
    } else {
      const timing = {duration:420,easing:'cubic-bezier(.2,.7,.24,1)'};
      // On illustrated fronts, commit the card, cropped art and foil in the
      // same frame. A compositor flip can otherwise reveal an empty frame
      // while its separately animated children are still culled on Android.
      const keys = picture ? [{},{}] : [{transform:rotation(from)},{transform:rotation(target)}];
      const spin = turn.animate(keys,timing);
      const animations = [spin];
      settling = {rotation:spin,from,target,animations};
      if (picture) {
        requestPaint();
      } else {
        showTurn(target);
        for (const band of highlights) {
          const gloss = Array.from({length:9}, (_,i) => ({transform:glint(from + (target-from)*i/8)}));
          animations.push(band.animate(gloss,timing));
        }
      }
      spin.onfinish = () => {
        if (settling?.rotation !== spin) return;
        settling = null;
        if (picture) showTurn(target);
      };
    }
    const back = Math.abs(target % 2) === 1;
    button.dataset.back = String(back);
    button.setAttribute('aria-label', back ? frontLabel + '，牌背' : frontLabel);
  }

  function separation() {
    const [a,b] = points.values();
    return Math.max(1, Math.hypot(a.x-b.x, a.y-b.y));
  }

  function dragTo(clientX) {
    const dx = clientX - grip.startX;
    if (!grip.dragging) {
      if (Math.abs(dx) <= deadZone) return;
      // A new drag can catch a card already settling from the previous release.
      grip.origin = catchTurn();
      grip.base = Math.round(grip.origin);
      grip.dragging = true;
    }
    const travel = Math.sign(dx) * Math.max(0, Math.abs(dx) - deadZone) / grip.width;
    grip.value = Math.max(grip.base - .5, Math.min(grip.base + .5, grip.origin + travel));
    requestPaint();
  }

  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || points.has(event.pointerId)) return;
    if (!points.size && event.target !== button) return;
    if (points.size && (event.pointerType !== 'touch' || points.values().next().value.type !== 'touch')) return;
    button.closest('.inspection-entering')?.classList.remove('inspection-entering');
    points.set(event.pointerId,{x:event.clientX, y:event.clientY, type:event.pointerType});
    button.setPointerCapture(event.pointerId);
    if (points.size === 1) {
      grip = {startX:event.clientX, width:Math.max(1,button.clientWidth), dragging:false};
    } else if (points.size === 2) {
      if (grip?.dragging) settle(restingTurn);
      grip = null;
      button.classList.add('is-pinching');
      pinch = {distance:separation(), zoom};
    }
  });

  stage.addEventListener('pointermove', event => {
    const p = points.get(event.pointerId);
    if (!p) return;
    p.x = event.clientX;
    p.y = event.clientY;
    if (pinch && points.size >= 2) {
      zoom = Math.min(4, Math.max(.75, pinch.zoom * separation() / pinch.distance));
      button.style.setProperty('--card-zoom', String(zoom));
      stage.classList.toggle('is-zoomed', zoom > 1);
    } else if (grip) {
      dragTo(p.x);
    }
  });

  function release(event) {
    if (!points.delete(event.pointerId)) return;
    if (grip) {
      const released = event.type === 'pointerup';
      if (released) dragTo(event.clientX);
      if (grip.dragging) {
        const offset = grip.value - grip.base;
        const step = released && Math.abs(offset) >= flipThreshold ? Math.sign(offset) : 0;
        if (released) showTurn(grip.value);
        settle(released ? grip.base + step : restingTurn);
      }
      grip = null;
    }
    pinch = points.size >= 2 ? {distance:separation(), zoom} : null;
    if (!points.size) button.classList.remove('is-pinching');
  }
  for (const type of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(type, release);

  button.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Enter',' '].includes(event.key) || points.size) return;
    event.preventDefault();
    if (!event.repeat) settle(restingTurn + (event.key === 'ArrowLeft' ? -1 : 1));
  });
}
