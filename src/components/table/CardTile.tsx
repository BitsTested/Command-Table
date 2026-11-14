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
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "relative shrink-0 overflow-hidden rounded-md border bg-ink text-left shadow-md",
        compact ? "h-20 w-14" : "h-28 w-20",
        tapped ? "border-mute opacity-70" : "border-brass-dim",
        selected && "ring-2 ring-brass",
      )}
    >
      {showText ? (
        <span className="flex h-full flex-col justify-between p-1">
          <span className="font-display text-xs leading-tight text-parchment">{printing.name}</span>
          <span className="text-xs text-brass">{prettyCost(printing.manaCost)}</span>
        </span>
      ) : (
        <img
          src={src ?? undefined}
          alt={printing.name}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      )}
      {tapped && (
        <span className="absolute inset-x-0 bottom-0 bg-ink/80 text-center text-xs text-brass">Tapped</span>
      )}
    </button>
  );
}
