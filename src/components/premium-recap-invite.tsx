import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { usePremiumRecapOffer } from "@/hooks/use-premium-recap";

export function PremiumRecapInvite({ userId }: { userId: string }) {
  const recap = usePremiumRecapOffer(userId, true);
  if (!recap.show) return null;
  return (
    <aside
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7C47E] bg-[#FBF0D8] px-4 py-2 text-[#252044]"
      aria-label="Resumen de Premium"
    >
      <div>
        <p className="text-sm font-semibold">Tu semana en OpoNexus</p>
        <p className="text-xs">Mira cómo has preparado la oposición estos días.</p>
      </div>
      <Button variant="link" asChild className="h-11 px-2 text-[#6134CA]">
        <Link to="/resumen-premium">Ver mi resumen</Link>
      </Button>
    </aside>
  );
}
