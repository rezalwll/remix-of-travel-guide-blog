import { existsSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MediaRail, PromoBanner, RailItem } from "@/components/media/Cards";
import MediaFrame from "@/components/media/MediaFrame";
import { destinationAsset, mediaRegistry, photoLibrary, serviceAsset, tourGuideAsset } from "@/media/library";
import { seoDestinations, seoRoutes, seoTourLandings } from "@/seo/content";
import photos from "@/media/photos.generated.json";

describe("travel media registry", () => {
  it("ships every advertised AVIF and WebP size", () => {
    for (const { id, widths } of Object.values(photos)) {
      for (const width of widths) {
        for (const format of ["avif", "webp"]) {
          const file = join(process.cwd(), "public", "photos", `${id}-${width}.${format}`);
          expect(existsSync(file), file).toBe(true);
        }
      }
    }
  });

  it("loads the hero at high priority and gives lazy cards a preview and small sources", () => {
    const { container, rerender } = render(<MediaFrame asset={photoLibrary.redMountainLake} priority />);
    const hero = screen.getByRole("img");
    expect(hero).toHaveAttribute("loading", "eager");
    expect(hero).toHaveAttribute("fetchpriority", "high");
    expect(container.querySelector("source")?.srcset).toContain(".avif");
    rerender(<MediaFrame asset={photoLibrary.istanbul} maxWidth={400} />);
    const card = screen.getByRole("img");
    expect(card).toHaveAttribute("loading", "lazy");
    expect(card.style.backgroundImage).toContain("data:image/webp;base64,");
    expect(card.getAttribute("srcset")).toContain(".webp 400w");
    expect(card.getAttribute("srcset")).not.toContain("800w");
  });

  it("keeps every registered photograph local and present", () => {
    for (const asset of Object.values(photoLibrary)) {
      expect(asset.src.startsWith("/"), asset.id).toBe(true);
      expect(existsSync(join(process.cwd(), "public", asset.src.slice(1))), asset.src).toBe(true);
      expect(asset.width).toBeGreaterThan(0);
      expect(asset.height).toBeGreaterThan(0);
    }
  });

  it("gives every informative asset a Persian-friendly alt label", () => {
    for (const group of Object.values(mediaRegistry)) {
      for (const asset of Object.values(group)) {
        expect(asset.alt.trim().length, asset.id).toBeGreaterThan(4);
      }
    }
  });

  it("uses real photographs across every registered media category", () => {
    for (const [name, group] of Object.entries(mediaRegistry)) {
      for (const asset of Object.values(group)) {
        expect(asset.kind, `${name}/${asset.id}`).toBe("photo");
      }
    }
  });

  it("returns a deterministic real-photo fallback for unknown destinations", () => {
    expect(destinationAsset("missing-city")).toEqual(destinationAsset("missing-city"));
    expect(destinationAsset("missing-city").kind).toBe("photo");
  });

  it("maps core destinations and pilgrimage surfaces to relevant local photographs", () => {
    expect(destinationAsset("mashhad")).toMatchObject({ src: "/media/destinations/mashhad-shrine-courtyard.webp" });
    expect(destinationAsset("istanbul")).toMatchObject({ src: "/media/destinations/istanbul-blue-mosque.webp" });
    expect(destinationAsset("dubai")).toMatchObject({ src: "/media/destinations/dubai-marina.webp" });
    expect(destinationAsset("najaf")).toMatchObject({ src: "/media/destinations/najaf-shrine-exterior.webp" });
    expect(destinationAsset("kish")).toMatchObject({ src: "/media/destinations/kish-beach-real.webp" });
    expect(destinationAsset("karbala")).toMatchObject({ src: "/media/ziyarat/karbala-hero.webp" });
    expect(destinationAsset("najaf-karbala")).toMatchObject({ src: "/media/ziyarat/karbala-hero.webp" });
  });

  it("gives every published tour guide a distinct destination photograph", () => {
    const sources = seoTourLandings.map((tour) => {
      const asset = tourGuideAsset(tour.slug);
      expect(asset.kind).toBe("photo");
      return asset.kind === "photo" ? asset.src : "";
    });
    expect(new Set(sources).size).toBe(seoTourLandings.length);
    for (const src of sources) expect(existsSync(join(process.cwd(), "public", src.slice(1)))).toBe(true);
  });

  it("uses place-specific imagery for Antalya and Van instead of generic scenery", () => {
    expect(destinationAsset("antalya")).toMatchObject({ src: "/media/destinations/antalya-harbor.webp" });
    expect(destinationAsset("van")).toMatchObject({ src: "/media/destinations/van-akdamar.webp" });
  });

  it("avoids unrelated fallback photos for published destinations and flight routes", () => {
    for (const destination of seoDestinations) {
      expect(destinationAsset(destination.citySlug).id, destination.citySlug).not.toMatch(/^fallback-/);
    }
    for (const route of seoRoutes) {
      const destinationSlug = route.destinationPath.split("/").at(-1) ?? "";
      expect(destinationAsset(destinationSlug).id, route.slug).not.toMatch(/^fallback-/);
    }
  });

  it("uses the warm mountain-lake photograph for support surfaces", () => {
    expect(serviceAsset("support")).toMatchObject({ kind: "photo", src: "/hero-red-mountain-lake.webp" });
    expect(serviceAsset("support")).not.toMatchObject({ src: "/media/support.webp" });
  });

  it("exposes content alt text and hides decorative photographs", () => {
    const { rerender } = render(<MediaFrame asset={photoLibrary.books} />);
    expect(screen.getByRole("img", { name: photoLibrary.books.alt })).toBeInTheDocument();
    rerender(<MediaFrame asset={photoLibrary.books} decorative />);
    expect(screen.getByRole("presentation")).toHaveAttribute("alt", "");
  });

  it("keeps centered promo content inside the mobile card width", () => {
    render(
      <PromoBanner
        href="/support"
        asset={photoLibrary.books}
        title="دربارهٔ شرایط اقامت سؤال داری؟"
        description="پاسخ پرسش‌های متداول اقامت"
        align="center"
      />,
    );

    const heading = screen.getByRole("heading", { name: "دربارهٔ شرایط اقامت سؤال داری؟" });
    const mediaFrame = heading.parentElement?.parentElement;
    expect(mediaFrame).toHaveClass("aspect-auto", "w-full", "sm:aspect-[21/9]");
    expect(heading.parentElement).toHaveClass("items-center", "text-center", "min-w-0");
    expect(heading).toHaveClass("max-w-xl", "text-center");
  });

  it("provides working controls for horizontally scrollable media rails", () => {
    render(
      <MediaRail label="مقصدهای پیشنهادی">
        <RailItem>مشهد</RailItem>
        <RailItem>کربلا</RailItem>
      </MediaRail>,
    );

    const rail = screen.getByRole("list", { name: "مقصدهای پیشنهادی" });
    const scrollBy = vi.fn();
    Object.defineProperties(rail, {
      clientWidth: { configurable: true, value: 400 },
      scrollWidth: { configurable: true, value: 1200 },
      scrollLeft: { configurable: true, writable: true, value: 0 },
      scrollBy: { configurable: true, value: scrollBy },
    });
    fireEvent.scroll(rail);

    const nextButton = screen.getByRole("button", { name: "موارد بعدی" });
    expect(nextButton).toBeEnabled();
    fireEvent.click(nextButton);
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ behavior: "smooth" }));
  });
});
