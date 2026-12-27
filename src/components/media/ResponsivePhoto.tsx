import Image from "next/image";
import photos from "@/media/photos.generated.json";

type Props = {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
  fill?: boolean;
  width?: number;
  height?: number;
  maxWidth?: number;
};

const catalog: Record<string, { id: string; widths: number[]; preview: string }> = photos;

export default function ResponsivePhoto({ src, alt, sizes, className = "", priority, fill, width, height, maxWidth = 1600 }: Props) {
  const photo = catalog[src];
  if (!photo) {
    return <Image src={src} alt={alt} sizes={sizes} className={className} fill={fill} width={width} height={height} preload={priority} />;
  }

  const widths = photo.widths.filter(w => w <= maxWidth);
  const srcSet = (format: string) => widths.map(w => `/photos/${photo.id}-${w}.${format} ${w}w`).join(", ");
  // Lazy images can use the actual layout width. Keep sizes for older browsers.
  const responsiveSizes = priority ? sizes : `auto, ${sizes}`;
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={srcSet("avif")} sizes={responsiveSizes} />
      <img
        alt={alt}
        width={width}
        height={height}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        className={`${fill ? "absolute inset-0 size-full" : ""} ${className}`}
        style={photo.preview ? {
          backgroundImage: `url(data:image/webp;base64,${photo.preview})`,
          backgroundSize: "cover",
          backgroundPosition: "center",
        } : undefined}
        sizes={responsiveSizes}
        srcSet={srcSet("webp")}
        src={src}
      />
    </picture>
  );
}
