"use client";

import { useState } from "react";

const code = "bjKxCbj12Ln3ii5ueRVgxqFzHtKU6Vgq";
const query = `id=9370670&Code=${code}`;

export default function EnamadSeal() {
  const [status, setStatus] = useState<"pending" | "ready" | "failed">("pending");
  return (
    <a
      href={`https://trustseal.enamad.ir/?${query}`}
      referrerPolicy="origin"
      target="_blank"
      aria-label="استعلام نماد اعتماد الکترونیکی کیاشی"
      className="relative flex size-[5.5rem] shrink-0 items-center justify-center rounded-xl bg-white p-2 text-center font-bold leading-5 text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
    >
      {status !== "ready" && <span>استعلام اینماد</span>}
      {status !== "failed" && (
        <img
          referrerPolicy="origin"
          src={`https://trustseal.enamad.ir/logo.aspx?${query}`}
          alt=""
          loading="lazy"
          decoding="async"
          width={72}
          height={72}
          ref={(img) => {
            if (img?.complete) setStatus(img.naturalWidth ? "ready" : "failed");
          }}
          className="absolute inset-2 size-[4.5rem] object-contain"
          style={{ cursor: "pointer" }}
          {...{ code }}
          onLoad={() => setStatus("ready")}
          onError={() => setStatus("failed")}
        />
      )}
    </a>
  );
}
