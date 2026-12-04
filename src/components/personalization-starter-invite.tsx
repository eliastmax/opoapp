import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { usePreparationProfile } from "@/hooks/use-preparation-profile";
import { supabase } from "@/integrations/supabase/client";

function available(key: string) {
  try {
    return typeof window !== "undefined" && !window.localStorage.getItem(key);
  } catch {
    // Do not repeatedly prompt if the browser cannot keep the choice.
    return false;
  }
}

export function PersonalizationStarterInvite({
  userId,
  oppositionId,
  trainingId,
}: {
  userId: string;
  oppositionId: string;
  trainingId: string;
}) {
  const key = `oponexus:personalization-first-result:v1:${userId}:${oppositionId}`;
  const [visible, setVisible] = useState(() => available(key));
  const [presented, setPresented] = useState(false);
  const claimedHere = useRef(false);
  const first = useQuery({
    queryKey: ["personalization-first-result", userId, oppositionId, trainingId],
    enabled: visible,
    retry: false,
    queryFn: async () => {
      const result = await supabase
        .from("tests")
        .select("id")
        .eq("user_id", userId)
        .eq("opposition_id", oppositionId)
        .eq("completado", true)
        .neq("tipo", "v4_concept_check")
        .or("aciertos.gt.0,fallos.gt.0")
        .not("fecha_finalizacion", "is", null)
        .order("fecha_finalizacion")
        .order("id")
        .limit(1)
        .maybeSingle();
      if (result.error) throw result.error;
      return result.data?.id ?? null;
    },
  });
  const eligible = visible && first.isSuccess && !first.isError && first.data === trainingId;
  const profile = usePreparationProfile(eligible ? oppositionId : undefined, userId);
  const ready =
    eligible &&
    profile.isSuccess &&
    !profile.isError &&
    profile.data?.status !== "completed" &&
    !Object.values(profile.data?.draft.topicAssessments ?? {}).some((item) => item != null);

  useEffect(() => {
    if (!ready || claimedHere.current || !available(key)) return;
    try {
      window.localStorage.setItem(key, "seen");
      claimedHere.current = true;
      setPresented(true);
    } catch {
      // If the browser cannot remember it, keep the optional entry only on Hoy.
    }
  }, [ready, key]);

  if (!ready || !presented) return null;
  const dismiss = () => setVisible(false);

  return (
    <aside
      className="space-y-2 rounded-xl border border-[#e8defc] bg-[#FAF8FF] p-4 text-sm text-[#252044]"
      aria-label="Personalización después de entrenar"
    >
      <h2 className="font-semibold">Ya sabemos algo sobre lo que sabes.</h2>
      <p>
        Pero todavía no sabemos todo lo que has estudiado. Cuéntanos cómo llevas cada tema para
        ajustar tu preparación.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm">
          <Link to="/personalizacion" onClick={dismiss}>
            Activar personalización máxima
          </Link>
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={dismiss}>
          Ahora no, prefiero seguir estudiando
        </Button>
      </div>
    </aside>
  );
}
