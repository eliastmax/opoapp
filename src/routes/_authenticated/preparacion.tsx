import { useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { BookMarked, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useActiveOpposition } from "@/hooks/use-active-opposition";
import { useAvailableOppositions } from "@/hooks/use-available-oppositions";
import { oppositionDescription } from "@/lib/active-opposition";
import { canEnrollInOpposition } from "@/lib/opposition-enrollment";
import { supabase } from "@/integrations/supabase/client";
import { toUserFacingError } from "@/lib/user-facing-error";

export const Route = createFileRoute("/_authenticated/preparacion")({ component: PreparationPage });

function PreparationPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const activeOpposition = useActiveOpposition();
  const oppositions = useAvailableOppositions();
  const [selectingId, setSelectingId] = useState<string | null>(null);

  async function choose(oppositionId: string) {
    if (selectingId || activeOpposition.data?.id === oppositionId) return;
    const choice = oppositions.data?.find((opposition) => opposition.id === oppositionId);
    if (!choice || (!choice.enrolled && !canEnrollInOpposition(choice.code))) return;

    setSelectingId(oppositionId);
    try {
      if (!choice.enrolled) {
        const enrollment = await supabase
          .from("user_oppositions")
          .insert({ user_id: user.id, opposition_id: oppositionId });
        if (enrollment.error && enrollment.error.code !== "23505") throw enrollment.error;
      }
      const activation = await supabase.rpc("set_active_opposition", {
        p_opposition_id: oppositionId,
      });
      if (activation.error) throw activation.error;
      await queryClient.invalidateQueries();
      navigate({ to: "/inicio", replace: true });
    } catch (error) {
      toast.error(toUserFacingError(error).message);
      setSelectingId(null);
    }
  }

  const loading = activeOpposition.isLoading || oppositions.isLoading;
  const error = activeOpposition.error ?? oppositions.error;
  if (loading) return <LoadingOppositions />;
  if (error) {
    return (
      <Card className="mt-4 space-y-3 p-5" role="alert">
        <div>
          <h1 className="font-semibold">No hemos podido cargar las oposiciones</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            No se ha cambiado ningún dato. Puedes intentarlo de nuevo.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            void activeOpposition.refetch();
            void oppositions.refetch();
          }}
        >
          Reintentar
        </Button>
      </Card>
    );
  }

  const options = oppositions.data ?? [];
  const active = activeOpposition.data;
  const changing = Boolean(active);
  const onlyOption = !active && options.length === 1 ? options[0] : undefined;
  return (
    <div className="space-y-4 pt-2 pb-[calc(env(safe-area-inset-bottom,0px)+1rem)]">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Oposición</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight">
          {changing
            ? "Cambiar oposición"
            : onlyOption
              ? "Empieza tu preparación"
              : "Elige tu oposición"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {onlyOption
            ? "Confirma tu preparación para empezar a entrenar."
            : "Cada oposición conserva sus propios tests y progreso."}
        </p>
      </header>

      {options.length === 0 ? (
        <Card className="p-4 text-sm text-muted-foreground">
          No hay oposiciones disponibles en este momento.
        </Card>
      ) : onlyOption ? (
        <Card className="space-y-4 p-5" data-tour="opposition-selector">
          <div className="space-y-1">
            <h2 className="text-base font-bold">{onlyOption.name}</h2>
            {oppositionDescription(onlyOption) && (
              <p className="text-sm text-muted-foreground">{oppositionDescription(onlyOption)}</p>
            )}
          </div>
          <Button
            className="h-11 w-full"
            disabled={Boolean(selectingId)}
            onClick={() => void choose(onlyOption.id)}
          >
            {selectingId && <Loader2 className="animate-spin" aria-hidden="true" />} Empezar a
            entrenar
          </Button>
        </Card>
      ) : (
        <div className="space-y-3" data-tour="opposition-selector">
          {options.map((opposition) => {
            const current = activeOpposition.data?.id === opposition.id;
            const description = oppositionDescription(opposition);
            const selecting = selectingId === opposition.id;
            return (
              <button
                key={opposition.id}
                type="button"
                disabled={Boolean(selectingId) || current}
                onClick={() => void choose(opposition.id)}
                className="w-full rounded-2xl border bg-card p-4 text-left shadow-sm transition-colors hover:bg-accent disabled:cursor-default disabled:opacity-70"
              >
                <span className="flex items-start gap-3">
                  <BookMarked className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-semibold leading-snug">
                      {opposition.name}
                      {current ? (
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">
                          Activa
                        </span>
                      ) : opposition.enrolled ? (
                        <span className="text-xs font-medium text-muted-foreground">
                          Ya inscrito
                        </span>
                      ) : null}
                    </span>
                    {description ? (
                      <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                        {description}
                      </span>
                    ) : null}
                  </span>
                  {selecting ? (
                    <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" />
                  ) : current ? (
                    <Check className="h-5 w-5 shrink-0 text-primary" />
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {changing ? (
        <Button variant="ghost" className="w-full" onClick={() => navigate({ to: "/ajustes" })}>
          Volver a Ajustes
        </Button>
      ) : null}
    </div>
  );
}

function LoadingOppositions() {
  return (
    <div className="flex min-h-56 items-center justify-center" role="status">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
      <span className="sr-only">Cargando oposiciones</span>
    </div>
  );
}
