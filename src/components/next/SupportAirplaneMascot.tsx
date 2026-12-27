"use client";

import ResponsivePhoto from "@/components/media/ResponsivePhoto";
import { MessageCircleMore, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import SupportAssistantPanel from "@/components/next/SupportAssistantPanel";

const FLIGHT_DURATION_MS = 5_400;
const GREETING_DURATION_MS = 15_000;
const PLANE_ASPECT_RATIO = 533 / 800;
const FLIGHT_INSET = 12;

type Point = { x: number; y: number };

const interpolate = (start: number, end: number, progress: number) => start + ((end - start) * progress);

const smoothstep = (progress: number) => progress * progress * (3 - (2 * progress));

const clamp = (value: number, minimum: number, maximum: number) => Math.max(minimum, Math.min(maximum, value));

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
  const isMobile = viewportWidth < 640;
  const planeWidth = planeWidthForViewport(viewportWidth, viewportHeight);
  const planeHeight = planeWidth * PLANE_ASPECT_RATIO;
  const dockButtonSize = isMobile ? 92 : 112;
  const dockedWidth = dockButtonSize;
  const dockInset = isMobile ? 12 : 20;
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
  const dockRef = useRef<HTMLElement>(null);
  const supportButtonRef = useRef<HTMLButtonElement>(null);
  const [hasLanded, setHasLanded] = useState(false);
  const [isGreetingOpen, setIsGreetingOpen] = useState(false);
  const [isPanelOpen, setIsPanelOpen] = useState(false);
  const [hasOpenedPanel, setHasOpenedPanel] = useState(false);

  useEffect(() => {
    const land = () => {
      setHasLanded(true);
      setIsGreetingOpen(true);
    };
    const flightElement = flightRef.current;
    if (!flightElement) return;
    let animation: Animation | undefined;
    let landingTimer: number | undefined;
    let landed = false;
    const updateFlight = () => {
      const viewport = window.visualViewport;
      const width = viewport?.width ?? (document.documentElement.clientWidth || window.innerWidth);
      const height = viewport?.height ?? window.innerHeight;
      const left = viewport?.offsetLeft ?? 0;
      const top = viewport?.offsetTop ?? 0;
      flightElement.style.width = `${planeWidthForViewport(width, height)}px`;
      flightElement.style.left = `${left}px`;
      flightElement.style.top = `${top}px`;
      const inset = width < 640 ? 12 : 20;
      // Keep the hit target aligned with the artwork when the mobile keyboard opens.
      if (dockRef.current) {
        dockRef.current.style.left = `${left + inset}px`;
        dockRef.current.style.bottom = `${window.innerHeight - top - height + inset}px`;
      }
      const keyframes = buildFlightKeyframes(width, height);
      if (landed) {
        animation?.cancel();
        flightElement.style.transform = keyframes[keyframes.length - 1].transform;
      } else if (animation && typeof KeyframeEffect !== "undefined" && animation.effect instanceof KeyframeEffect) {
        animation.effect.setKeyframes(keyframes);
      }
      return keyframes;
    };
    const keyframes = updateFlight();
    const settleWithoutAnimation = () => {
      landed = true;
      updateFlight();
      flightElement.style.opacity = "1";
      land();
    };

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      settleWithoutAnimation();
    } else if (typeof flightElement.animate !== "function") {
      flightElement.style.transform = keyframes[0].transform;
      landingTimer = window.setTimeout(settleWithoutAnimation, FLIGHT_DURATION_MS);
    } else {
      animation = flightElement.animate(keyframes, {
        duration: FLIGHT_DURATION_MS,
        easing: "linear",
        fill: "forwards",
      });
      animation.onfinish = settleWithoutAnimation;
    }

    window.addEventListener("resize", updateFlight);
    window.visualViewport?.addEventListener("resize", updateFlight);
    window.visualViewport?.addEventListener("scroll", updateFlight);
    return () => {
      animation?.cancel();
      window.clearTimeout(landingTimer);
      window.removeEventListener("resize", updateFlight);
      window.visualViewport?.removeEventListener("resize", updateFlight);
      window.visualViewport?.removeEventListener("scroll", updateFlight);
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
    window.setTimeout(() => supportButtonRef.current?.focus(), 0);
  }, []);

  return (
    <>
      <div
        ref={flightRef}
        aria-hidden="true"
        className="support-airplane-flight pointer-events-none fixed left-0 top-0 z-[120]"
        data-support-mascot={hasLanded ? "landed-visual" : "flying"}
      >
        <ResponsivePhoto
          src="/images/mascot/kiashi-support-airplane-v3.webp"
          alt=""
          width={800}
          height={533}
          sizes="(max-width: 640px) 176px, 304px"
          className="support-airplane-artwork support-airplane-artwork--flying"
        />
      </div>

      {hasLanded && !isPanelOpen ? (
        <aside
          ref={dockRef}
          aria-label="پشتیبان کیاشی"
          className="support-airplane-dock fixed bottom-3 left-3 z-[121] flex items-end gap-2 sm:bottom-5 sm:left-5"
          data-support-mascot="landed"
        >
          {isGreetingOpen ? (
            <div
              className="support-airplane-greeting relative mb-20 w-[min(14rem,calc(100vw-7rem))] rounded-2xl border border-primary/20 bg-white/95 p-2.5 shadow-[0_12px_36px_rgb(115_20_12/0.18)] backdrop-blur-md sm:mb-24 sm:w-60"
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
            className="support-airplane-button absolute bottom-0 left-0 size-[5.75rem] rounded-[2rem] focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-4 sm:size-28"
            aria-label="بازکردن دستیار پشتیبانی کیاشی"
            aria-expanded={isPanelOpen}
            onClick={openPanel}
          >
            <span className="sr-only">پشتیبان کیاشی</span>
          </button>
        </aside>
      ) : null}

      {hasOpenedPanel ? <SupportAssistantPanel isOpen={isPanelOpen} onClose={closePanel} /> : null}
    </>
  );
}
