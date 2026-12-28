"use client";

import ResponsivePhoto from "@/components/media/ResponsivePhoto";
import { MessageCircleMore, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import SupportAssistantPanel from "@/components/next/SupportAssistantPanel";

const FLIGHT_DURATION_MS = 5_400;
const GREETING_DURATION_MS = 15_000;
const PLANE_ASPECT_RATIO = 533 / 800;
const FLIGHT_INSET = 12;
const DRAG_THRESHOLD = 6;
const KEYBOARD_HEIGHT_THRESHOLD = 100;

type Point = { x: number; y: number };
type Viewport = { width: number; height: number; left: number; top: number; keyboardOpen: boolean };
type Drag = { pointerId: number; start: Point; origin: Point; moved: boolean };

const defaultPosition = { x: 0, y: 1 };
const arrowOffsets: Record<string, Point> = {
  ArrowUp: { x: 0, y: -24 },
  ArrowDown: { x: 0, y: 24 },
  ArrowLeft: { x: -24, y: 0 },
  ArrowRight: { x: 24, y: 0 },
};

const interpolate = (start: number, end: number, progress: number) => start + ((end - start) * progress);

const smoothstep = (progress: number) => progress * progress * (3 - (2 * progress));

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));
const dockDimensions = (width: number) => width < 640 ? { size: 92, inset: 12 } : { size: 112, inset: 20 };

function getDockBounds(viewport: Viewport) {
  const { size, inset } = dockDimensions(viewport.width);
  const padding = Math.min(inset, viewport.width / 4, viewport.height / 4);
  const buttonSize = Math.min(size, viewport.width - 2 * padding, viewport.height - 2 * padding);
  return {
    x: viewport.left + padding,
    y: viewport.top + padding,
    width: viewport.width - 2 * padding - buttonSize,
    height: viewport.height - 2 * padding - buttonSize,
    buttonSize,
  };
}

function isEditing(element: Element | null) {
  if (!(element instanceof HTMLElement) || element.inputMode === "none") return false;
  if (element instanceof HTMLInputElement) {
    return !element.readOnly && /^(text|search|tel|url|email|password|number)$/.test(element.type);
  }
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  return element.isContentEditable;
}

function AirplaneArtwork() {
  return (
    <ResponsivePhoto
      src="/images/mascot/kiashi-support-airplane-v3.webp"
      alt=""
      width={800}
      height={533}
      sizes="(max-width: 640px) 176px, 304px"
      className="support-airplane-artwork pointer-events-none w-full"
    />
  );
}

const planeWidthForViewport = (width: number, height: number) => Math.min(
  304,
  Math.max(176, width * 0.22),
  Math.max(1, width - (FLIGHT_INSET * 2)),
  Math.max(1, (height - (FLIGHT_INSET * 2)) / PLANE_ASPECT_RATIO),
);

const catmullRomPoint = (pointA: Point, pointB: Point, pointC: Point, pointD: Point, progress: number) => {
  const progressSquared = progress * progress;
  const progressCubed = progressSquared * progress;

  return {
    x: 0.5 * (
      (2 * pointB.x)
      + ((-pointA.x + pointC.x) * progress)
      + ((2 * pointA.x - (5 * pointB.x) + (4 * pointC.x) - pointD.x) * progressSquared)
      + ((-pointA.x + (3 * pointB.x) - (3 * pointC.x) + pointD.x) * progressCubed)
    ),
    y: 0.5 * (
      (2 * pointB.y)
      + ((-pointA.y + pointC.y) * progress)
      + ((2 * pointA.y - (5 * pointB.y) + (4 * pointC.y) - pointD.y) * progressSquared)
      + ((-pointA.y + (3 * pointB.y) - (3 * pointC.y) + pointD.y) * progressCubed)
    ),
  };
};

const resampleByDistance = (points: Point[], sampleCount: number) => {
  const cumulativeDistances = [0];
  for (let index = 1; index < points.length; index += 1) {
    cumulativeDistances.push(
      cumulativeDistances[index - 1]
      + Math.hypot(points[index].x - points[index - 1].x, points[index].y - points[index - 1].y),
    );
  }

  const totalDistance = cumulativeDistances[cumulativeDistances.length - 1];
  let sourceIndex = 1;

  return Array.from({ length: sampleCount }, (_, index) => {
    const targetDistance = totalDistance * (index / (sampleCount - 1));
    while (sourceIndex < cumulativeDistances.length - 1 && cumulativeDistances[sourceIndex] < targetDistance) {
      sourceIndex += 1;
    }

    const segmentStartDistance = cumulativeDistances[sourceIndex - 1];
    const segmentDistance = cumulativeDistances[sourceIndex] - segmentStartDistance;
    const progress = segmentDistance === 0 ? 0 : (targetDistance - segmentStartDistance) / segmentDistance;

    return {
      x: interpolate(points[sourceIndex - 1].x, points[sourceIndex].x, progress),
      y: interpolate(points[sourceIndex - 1].y, points[sourceIndex].y, progress),
    };
  });
};

export const buildFlightKeyframes = (viewportWidth: number, viewportHeight: number) => {
  const planeWidth = planeWidthForViewport(viewportWidth, viewportHeight);
  const planeHeight = planeWidth * PLANE_ASPECT_RATIO;
  const { size: dockButtonSize, inset: dockInset } = dockDimensions(viewportWidth);
  const dockedWidth = dockButtonSize;
  const dockedHeight = dockedWidth * PLANE_ASPECT_RATIO;
  const landingPoint = {
    x: dockInset + ((dockButtonSize - dockedWidth) / 2),
    y: viewportHeight - dockInset - dockButtonSize + ((dockButtonSize - dockedHeight) / 2),
  };
  const landingScale = dockedWidth / planeWidth;
  // Reserve room for the entire artwork at its largest cruising scale and bank angle.
  const bankSin = Math.sin(12 * Math.PI / 180);
  const minimumX = FLIGHT_INSET + (planeHeight * 0.88 * bankSin);
  const minimumY = FLIGHT_INSET + (planeWidth * 0.88 * bankSin);
  const maximumX = Math.max(minimumX, viewportWidth - FLIGHT_INSET - (planeWidth * 0.88));
  const maximumY = Math.max(minimumY, viewportHeight - FLIGHT_INSET - ((planeHeight + (planeWidth * bankSin)) * 0.88));
  const routePoint = (x: number, y: number): Point => ({
    x: interpolate(minimumX, maximumX, x),
    y: interpolate(minimumY, maximumY, y),
  });
  const route: Point[] = [
    routePoint(0.04, 0.14),
    routePoint(0.12, 0.04),
    routePoint(0.55, 0.07),
    routePoint(0.96, 0.25),
    routePoint(0.92, 0.48),
    routePoint(0.58, 0.66),
    routePoint(0.25, 0.58),
    routePoint(0.04, 0.52),
    routePoint(0.02, 0.72),
    landingPoint,
  ];

  const densePoints = [route[0]];
  for (let routeIndex = 0; routeIndex < route.length - 1; routeIndex += 1) {
    const pointA = route[Math.max(0, routeIndex - 1)];
    const pointB = route[routeIndex];
    const pointC = route[routeIndex + 1];
    const pointD = route[Math.min(route.length - 1, routeIndex + 2)];
    for (let sampleIndex = 1; sampleIndex <= 48; sampleIndex += 1) {
      densePoints.push(catmullRomPoint(pointA, pointB, pointC, pointD, sampleIndex / 48));
    }
  }

  const flightPoints = resampleByDistance(densePoints, 240);
  return flightPoints.map((point, index) => {
    const previousPoint = flightPoints[Math.max(0, index - 20)];
    const nextPoint = flightPoints[Math.min(flightPoints.length - 1, index + 20)];
    const horizontalTravel = Math.abs(nextPoint.x - previousPoint.x);
    const bankAngle = Math.atan2(nextPoint.y - previousPoint.y, horizontalTravel) * (180 / Math.PI);
    const overallProgress = index / (flightPoints.length - 1);
    const takeoffProgress = smoothstep(Math.min(1, overallProgress / 0.15));
    const landingProgress = smoothstep(Math.max(0, Math.min(1, (overallProgress - 0.7) / 0.3)));
    const cruiseScale = interpolate(0.72, 0.88, takeoffProgress);
    const scale = interpolate(cruiseScale, landingScale, landingProgress);
    const pathRotation = Math.max(-12, Math.min(12, bankAngle * 0.17));
    const rotationSettle = smoothstep(Math.max(0, Math.min(1, (overallProgress - 0.78) / 0.22)));
    const rotation = interpolate(pathRotation, 0, rotationSettle);
    const radians = rotation * Math.PI / 180;
    const rotatedX = -planeHeight * scale * Math.sin(radians);
    const rotatedY = planeWidth * scale * Math.sin(radians);
    // Clamp the rotated rectangle, including any spline overshoot near a turn.
    const x = clamp(point.x,
      FLIGHT_INSET - Math.min(0, rotatedX),
      viewportWidth - FLIGHT_INSET - (planeWidth * scale * Math.cos(radians)) - Math.max(0, rotatedX));
    const y = clamp(point.y,
      FLIGHT_INSET - Math.min(0, rotatedY),
      viewportHeight - FLIGHT_INSET - (planeHeight * scale * Math.cos(radians)) - Math.max(0, rotatedY));

    return {
      transform: `translate3d(${x}px, ${y}px, 0) rotate(${rotation}deg) scale(${scale})`,
      opacity: overallProgress < 0.04 ? smoothstep(overallProgress / 0.04) : 1,
    };
  });
};

export default function SupportAirplaneMascot() {
  const flightRef = useRef<HTMLDivElement>(null);
  const supportButtonRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClickRef = useRef(false);
  const [viewport, setViewport] = useState<Viewport | null>(null);
  const [dockPosition, setDockPosition] = useState(defaultPosition);
  const [dragging, setDragging] = useState(false);
  const [hasLanded, setHasLanded] = useState(false);
  const [isGreetingOpen, setIsGreetingOpen] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [hasOpenedPanel, setHasOpenedPanel] = useState(false);
  const dockBounds = viewport && getDockBounds(viewport);
  const dockLocation = dockBounds && {
    x: dockBounds.x + dockBounds.width * dockPosition.x,
    y: dockBounds.y + dockBounds.height * dockPosition.y,
  };

  useEffect(() => {
    const flightElement = flightRef.current;
    if (!flightElement) return;
    let animation: Animation | undefined;
    let landingTimer: number | undefined;
    let landed = false;
    let updateFrame = 0;
    let unoccludedHeight = window.innerHeight;
    let layoutWidth = window.innerWidth;
    let keyboardOpen = false;
    const visualViewport = window.visualViewport;
    const touchInput = window.matchMedia("(any-pointer: coarse)").matches;
    const readViewport = () => {
      const width = visualViewport?.width ?? (document.documentElement.clientWidth || window.innerWidth);
      const height = visualViewport?.height ?? window.innerHeight;
      const left = visualViewport?.offsetLeft ?? 0;
      const top = visualViewport?.offsetTop ?? 0;
      if (window.innerWidth !== layoutWidth) {
        layoutWidth = window.innerWidth;
        unoccludedHeight = window.innerHeight;
      }

      const editing = isEditing(document.activeElement);
      const heightAtNormalScale = height * (visualViewport?.scale ?? 1);
      // Some mobile browsers resize the layout viewport too. Keep its pre-focus height in that case.
      const referenceHeight = touchInput ? Math.max(unoccludedHeight, window.innerHeight) : window.innerHeight;
      const keyboardIsOpen = (editing || keyboardOpen) && referenceHeight - heightAtNormalScale >= KEYBOARD_HEIGHT_THRESHOLD;
      keyboardOpen = keyboardIsOpen;
      if (!editing && !keyboardIsOpen) unoccludedHeight = window.innerHeight;
      if (keyboardIsOpen && dragRef.current) {
        dragRef.current = null;
        setDragging(false);
      }
      setViewport((previous) => previous?.width === width && previous.height === height
        && previous.left === left && previous.top === top && previous.keyboardOpen === keyboardIsOpen
        ? previous : { width, height, left, top, keyboardOpen: keyboardIsOpen });
      return { width, height, left, top };
    };
    const positionFlight = ({ width, height, left, top }: ReturnType<typeof readViewport>) => {
      flightElement.style.width = `${planeWidthForViewport(width, height)}px`;
      flightElement.style.left = `${left}px`;
      flightElement.style.top = `${top}px`;
      return buildFlightKeyframes(width, height);
    };
    const queueViewportUpdate = () => {
      if (updateFrame) return;
      updateFrame = window.requestAnimationFrame(() => {
        updateFrame = 0;
        const nextViewport = readViewport();
        if (!landed && !keyboardOpen && typeof KeyframeEffect !== "undefined" && animation?.effect instanceof KeyframeEffect) {
          animation.effect.setKeyframes(positionFlight(nextViewport));
        }
      });
    };
    const keyframes = positionFlight(readViewport());
    const land = () => {
      landed = true;
      readViewport();
      setHasLanded(true);
      setIsGreetingOpen(true);
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      land();
    } else if (typeof flightElement.animate !== "function") {
      flightElement.style.transform = keyframes[0].transform;
      landingTimer = window.setTimeout(land, FLIGHT_DURATION_MS);
    } else {
      animation = flightElement.animate(keyframes, {
        duration: FLIGHT_DURATION_MS,
        easing: "linear",
        fill: "forwards",
      });
      animation.onfinish = land;
    }

    window.addEventListener("resize", queueViewportUpdate);
    visualViewport?.addEventListener("resize", queueViewportUpdate);
    visualViewport?.addEventListener("scroll", queueViewportUpdate);
    document.addEventListener("focusin", queueViewportUpdate);
    document.addEventListener("focusout", queueViewportUpdate);
    return () => {
      animation?.cancel();
      window.clearTimeout(landingTimer);
      window.cancelAnimationFrame(updateFrame);
      window.removeEventListener("resize", queueViewportUpdate);
      visualViewport?.removeEventListener("resize", queueViewportUpdate);
      visualViewport?.removeEventListener("scroll", queueViewportUpdate);
      document.removeEventListener("focusin", queueViewportUpdate);
      document.removeEventListener("focusout", queueViewportUpdate);
    };
  }, []);

  useEffect(() => {
    if (!isGreetingOpen) return;
    const timer = window.setTimeout(() => setIsGreetingOpen(false), GREETING_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [isGreetingOpen]);

  const openPanel = () => {
    setIsGreetingOpen(false);
    setHasOpenedPanel(true);
    setIsPanelOpen(true);
  };

  const closePanel = useCallback(() => {
    setIsPanelOpen(false);
    window.setTimeout(() => supportButtonRef.current?.focus({ preventScroll: true }), 0);
  }, []);

  const moveDock = (x: number, y: number) => {
    if (!dockBounds) return;
    setDockPosition({
      x: dockBounds.width ? clamp((x - dockBounds.x) / dockBounds.width, 0, 1) : 0,
      y: dockBounds.height ? clamp((y - dockBounds.y) / dockBounds.height, 0, 1) : 1,
    });
  };

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || event.button !== 0 || !dockLocation) return;
    suppressClickRef.current = false;
    dragRef.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: dockLocation,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const dragDock = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.start.x;
    const dy = event.clientY - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      suppressClickRef.current = true;
      setDragging(true);
      setIsGreetingOpen(false);
    }
    moveDock(drag.origin.x + dx, drag.origin.y + dy);
  };

  const finishDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
  };

  const releaseDock = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const distance = Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y);
    finishDrag(event);
    if (drag.moved || distance >= DRAG_THRESHOLD) {
      suppressClickRef.current = true;
    } else if (event.pointerType === "touch") {
      // A quick tap after a swipe can arrive without a browser-generated click.
      suppressClickRef.current = true;
      openPanel();
    }
  };

  const moveDockWithKeys = (event: KeyboardEvent<HTMLButtonElement>) => {
    const offset = arrowOffsets[event.key];
    if (!offset || !dockLocation) return;
    event.preventDefault();
    setIsGreetingOpen(false);
    moveDock(dockLocation.x + offset.x, dockLocation.y + offset.y);
  };

  return (
    <>
      {!hasLanded && (
        <div
          ref={flightRef}
          aria-hidden="true"
          hidden={viewport?.keyboardOpen}
          className="support-airplane-flight pointer-events-none fixed left-0 top-0 z-[120]"
          data-support-mascot="flying"
        >
          <AirplaneArtwork />
        </div>
      )}

      {hasLanded && !isPanelOpen && !viewport?.keyboardOpen ? (
        <aside
          aria-label="پشتیبان کیاشی"
          className="support-airplane-dock fixed z-[121]"
          style={dockLocation && dockBounds ? {
            left: dockLocation.x,
            top: dockLocation.y,
            width: dockBounds.buttonSize,
            height: dockBounds.buttonSize,
          } : undefined}
          data-support-mascot="landed"
        >
          {isGreetingOpen ? (
            <div
              className="support-airplane-greeting absolute bottom-[calc(100%-0.75rem)] left-0 w-[min(14rem,calc(100vw-7rem))] rounded-2xl border border-primary/20 bg-white/95 p-2.5 shadow-[0_12px_36px_rgb(115_20_12/0.18)] backdrop-blur-md sm:bottom-[calc(100%-1rem)] sm:w-60"
              role="status"
              aria-live="polite"
            >
              <div className="flex items-center justify-between gap-1">
                <p className="whitespace-nowrap text-xs font-black leading-5 text-foreground">سلام! پشتیبان کیاشی‌ام 👋</p>
                <button
                  type="button"
                  className="grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary"
                  aria-label="بستن پیام پشتیبان"
                  onClick={() => setIsGreetingOpen(false)}
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <p className="mt-0.5 text-[11px] leading-[18px] text-muted-foreground">برای سفر و پیگیری سفارش کنارت هستم.</p>
              <button
                type="button"
                onClick={openPanel}
                className="mt-1.5 inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-[11px] font-extrabold text-white shadow-md shadow-primary/20 transition-colors hover:bg-[#d91d0c]"
              >
                <MessageCircleMore className="size-4" />
                شروع گفتگو
              </button>
            </div>
          ) : null}

          <button
            ref={supportButtonRef}
            type="button"
            className={`support-airplane-button grid size-full touch-none select-none place-items-center rounded-[2rem] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
            aria-label="بازکردن دستیار پشتیبانی کیاشی"
            aria-expanded={isPanelOpen}
            aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
            onPointerDown={startDrag}
            onPointerMove={dragDock}
            onPointerUp={releaseDock}
            onPointerCancel={finishDrag}
            onLostPointerCapture={finishDrag}
            onKeyDown={moveDockWithKeys}
            onClick={(event) => {
              if (!suppressClickRef.current || event.detail === 0) openPanel();
            }}
          >
            <AirplaneArtwork />
          </button>
        </aside>
      ) : null}

      {hasOpenedPanel ? <SupportAssistantPanel isOpen={isPanelOpen} onClose={closePanel} /> : null}
    </>
  );
}
