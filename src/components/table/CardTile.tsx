import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { prettyCost } from "@/game/card";
import type { CardPrinting } from "@/game/types";
import { cachedImage } from "@/game/vault";

export function CardTile({
  printing,
  tapped,
  selected,
  compact,
  onClick,
}: {
  printing: CardPrinting;
  tapped?: boolean;
  selected?: boolean;
  compact?: boolean;
  onClick?: () => void;
}) {
  const [src, setSrc] = useState(printing.image);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let dead = false;
    let objectUrl: string | null = null;
    setSrc(printing.image);
    setFailed(false);
    void cachedImage(printing.scryfallId).then((blob) => {
      if (dead || !blob) return;
      objectUrl = URL.createObjectURL(blob);
      setSrc(objectUrl);
      setFailed(false);
    }).catch(() => { /* Card text remains available if image storage fails. */ });
    return () => {
      dead = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [printing.scryfallId, printing.image]);

  const showText = failed || !src;
  const label = `\( {printing.name} \){tapped ? ", tapped" : ""}${selected ? ", selected" : ""}`; 

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "relative shrink-0 overflow-hidden rounded-md border bg-ink text-left shadow-md focus-visible:ring-2 focus-visible:ring-brass focus-visible:ring-offset-2 focus-visible:ring-offset-felt",
        compact ? "h-20 w-14" : "h-28 w-20",
        tapped ? "border-mute opacity-70" : "border-brass-dim",
        selected && "ring-2 ring-brass",
      )}
    >
      {showText ? (
        <span className="flex h-full flex-col justify-between p-1.5">
          <span className="font-display text-[0.65rem] leading-tight text-parchment line-clamp-3">{printing.name}</span>
          <span className="text-[0.65rem] text-brass">{prettyCost(printing.manaCost)}</span>
        </span>
      ) : (
        <img
          src={src ?? undefined}
          alt=""
          aria-hidden
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
      {tapped && (
        <span className="absolute inset-x-0 bottom-0 bg-ink/90 text-center text-[0.6rem] text-brass">Tapped</span>
      )}
    </button>
  );
} 