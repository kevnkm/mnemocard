import { useEffect, useRef, type RefObject } from 'react';
import {
  getSkimPullThresholds,
  Rating,
  resolvePullRating,
  SKIM_CLASSIC_ADVANCE_PX,
  SKIM_WHEEL_SETTLE_MS,
  SKIM_WHEEL_UP_SCALE,
} from '@mnemocard/core';

/**
 * Wheel pixels → pull pixels when scrolling down, at the default sensitivity: a ~100px mouse
 * notch lifts the card 25px. All wheel distances scale with the user's scroll sensitivity.
 */
const DOWN_SCALE = 0.25;
/**
 * A wheel event this long after the previous one is a discrete mouse notch rather than part of
 * a trackpad stream; it moves the pull at least MIN_NOTCH_PULL_PX, since some mice report
 * only a few pixels per notch.
 */
const NOTCH_GAP_MS = 35;
const MIN_NOTCH_PULL_PX = 18;
const HORIZONTAL_THRESHOLD_PX = 60;
const LOCK_MS = 380;
/** How far a scroll up moves the card when there is no previous card to bring back. */
const TOP_RUBBER_BAND = 0.2;
/**
 * Guardrail: after scrolling down, scrolling up can't bring the previous card back until the
 * wheel has rested this long. Reversing mid-scroll (or trackpad momentum) only lowers the gauge
 * instead of jumping straight to the previous card.
 */
const REVERSE_GUARD_MS = 500;

export interface SkimWheelActions {
  /** `null` = moved on without a rating (re-viewing history); nothing should be recorded. */
  commit: (rating: Rating | null) => void;
  previous: () => void;
  stepFace: (delta: number) => void;
  /** Live pull while scrolling: negative lifts the card (gauge), positive pulls it down. */
  setPull: (offset: number, rating: Rating | 0) => void;
  isViewingHistory: boolean;
  canGoPrevious: boolean;
  /** The user's scroll sensitivity multiplier (1 = default): scales how far each scroll moves. */
  sensitivity: number;
}

/** True when an element between `target` and `boundary` can still scroll in the wheel direction. */
function canScrollInside(target: EventTarget | null, boundary: HTMLElement, dy: number): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node && node !== boundary) {
    const overflowY = getComputedStyle(node).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
      if (dy > 0 ? node.scrollTop + node.clientHeight < node.scrollHeight - 1 : node.scrollTop > 0) {
        return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

/** Scales a wheel delta, giving a lone mouse notch at least `minPx`. */
function wheelStep(delta: number, scale: number, isNotch: boolean, minPx: number): number {
  const scaled = Math.abs(delta) * scale;
  return Math.sign(delta) * (isNotch ? Math.max(scaled, minPx) : scaled);
}

/**
 * Mouse wheel / trackpad input for a reel of cards; it behaves like dragging the card.
 * Scrolling down lifts the card, and the further you scroll the higher the FSRS gauge climbs
 * (Again → Hard → Good → Easy). When the wheel rests, that is letting go: the gauge's rating is
 * committed, or the card eases back if it never reached Again. Scrolling back up mid-pull lowers
 * the gauge; only a fresh scroll up (after the wheel rests for REVERSE_GUARD_MS) brings the
 * previous card back. Scrolling sideways flips the card.
 *
 * `targetRef` takes the wheel events; `stageRef` is the card stage, whose height scales the gauge.
 */
export function useSkimWheel(
  targetRef: RefObject<HTMLElement | null>,
  stageRef: RefObject<HTMLElement | null>,
  enabled: boolean,
  actions: SkimWheelActions
) {
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });

  useEffect(() => {
    const el = targetRef.current;
    if (!el || !enabled) return;

    const st = {
      x: 0,
      lastX: 0,
      pull: 0,
      upPull: 0,
      lockUntil: 0,
      settleTimer: null as number | null,
      /** Last wheel event of any kind, dropped ones included. */
      lastWheelAt: 0,
      /** Set by any downward scroll; cleared once the wheel rests for REVERSE_GUARD_MS. */
      upBlocked: false,
    };

    const clearSettle = () => {
      if (st.settleTimer !== null) {
        window.clearTimeout(st.settleTimer);
        st.settleTimer = null;
      }
    };

    const resetPull = () => {
      st.pull = 0;
      st.upPull = 0;
      actionsRef.current.setPull(0, 0);
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return; // pinch-zoom
      const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * unit;
      const dy = e.deltaY * unit;
      const vertical = Math.abs(dy) >= Math.abs(dx);
      if (vertical && canScrollInside(e.target, el, dy)) return;
      e.preventDefault();

      const now = performance.now();
      const idleMs = now - st.lastWheelAt;
      st.lastWheelAt = now;
      if (vertical && dy > 0) st.upBlocked = true;
      if (now < st.lockUntil) return;
      const actions = actionsRef.current;

      if (!vertical) {
        if (now - st.lastX > 200) st.x = 0;
        st.lastX = now;
        st.x += dx;
        if (Math.abs(st.x) >= HORIZONTAL_THRESHOLD_PX / actions.sensitivity) {
          actions.stepFace(st.x > 0 ? 1 : -1);
          st.x = 0;
          st.lockUntil = now + LOCK_MS;
        }
        return;
      }

      const isNotch = idleMs >= NOTCH_GAP_MS;
      const sensitivity = actions.sensitivity;
      const thresholds = getSkimPullThresholds(stageRef.current?.clientHeight || 520);

      if (st.pull > 0 || dy > 0) {
        // Down lifts the card; up while lifted lowers it again.
        st.upPull = 0;
        st.pull = Math.min(
          thresholds.maxPull,
          Math.max(
            0,
            st.pull +
              wheelStep(dy, DOWN_SCALE * sensitivity, isNotch, MIN_NOTCH_PULL_PX * sensitivity)
          )
        );
        const live = actions.isViewingHistory ? 0 : resolvePullRating(st.pull, thresholds);
        actions.setPull(-st.pull, live);

        clearSettle();
        st.settleTimer = window.setTimeout(() => {
          st.settleTimer = null;
          // The wheel resting is letting go of the card.
          const { isViewingHistory, commit } = actionsRef.current;
          const rating = isViewingHistory ? 0 : resolvePullRating(st.pull, thresholds);
          const advance = isViewingHistory ? st.pull >= SKIM_CLASSIC_ADVANCE_PX : rating !== 0;
          // Commit before clearing the pull so the card leaves from where the scroll put it.
          if (advance) {
            st.lockUntil = performance.now() + LOCK_MS;
            commit(rating === 0 ? null : rating);
          }
          resetPull();
        }, SKIM_WHEEL_SETTLE_MS);
        return;
      }

      // Scrolling up from rest brings the previous card back, unless this is still the
      // tail of a downward scroll: then wait for the wheel to rest first.
      if (st.upBlocked) {
        if (idleMs < REVERSE_GUARD_MS) return;
        st.upBlocked = false;
      }
      clearSettle();
      st.upPull += -wheelStep(
        dy,
        SKIM_WHEEL_UP_SCALE * sensitivity,
        isNotch,
        (SKIM_CLASSIC_ADVANCE_PX / 2) * sensitivity
      );
      if (actions.canGoPrevious && st.upPull >= SKIM_CLASSIC_ADVANCE_PX) {
        actions.setPull(SKIM_CLASSIC_ADVANCE_PX, 0);
        st.lockUntil = now + LOCK_MS;
        actions.previous();
        resetPull();
        return;
      }
      const shown = Math.min(SKIM_CLASSIC_ADVANCE_PX, st.upPull);
      actions.setPull(actions.canGoPrevious ? shown : shown * TOP_RUBBER_BAND, 0);
      st.settleTimer = window.setTimeout(() => {
        st.settleTimer = null;
        resetPull();
      }, SKIM_WHEEL_SETTLE_MS);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      clearSettle();
      el.removeEventListener('wheel', onWheel);
    };
  }, [targetRef, stageRef, enabled]);
}
