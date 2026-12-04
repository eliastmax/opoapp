import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Database, HelpCircle, Loader2, LogOut, RotateCcw, Target } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { ActiveOppositionContext } from "@/components/active-opposition-context";
import { useProductTour } from "@/components/product-tour";
import { useActiveOpposition } from "@/hooks/use-active-opposition";
import { useAvailableOppositions } from "@/hooks/use-available-oppositions";
import { useOppositionAdmin } from "@/hooks/use-opposition-admin";
import { toUserFacingError } from "@/lib/user-facing-error";
import { TrialReleaseCard } from "@/components/trial-release-card";
import { isTrialReleaseBuild } from "@/lib/trial-release";

const showTrialRelease =
  import.meta.env.VITE_OPONEXUS_TRIAL_RELEASE === "enabled" &&
  isTrialReleaseBuild("enabled", import.meta.env.VITE_SUPABASE_URL);

export const Route = createFileRoute("/_authenticated/ajustes")({ component: AjustesPage });

function AjustesPage() {
  const { user } = Route.useRouteContext();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { replay } = useProductTour();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const active = useActiveOpposition();
  const available = useAvailableOppositions();
  const showOppositionSelector =
    !active.isPending &&
    (active.isError || !active.data || available.isError ||
      available.data?.some((opposition) => opposition.id !== active.data?.id));
  const { data: isAdmin } = useOppositionAdmin();
  const { data: profile } = useQuery({
    queryKey: ["profile"],
    queryFn: async () => {
      const { data: user } = await supabase.auth.getUser();
      const { data } = await supabase.from("profiles").select("*").eq("id", user.user!.id).maybeSingle();
      return { email: user.user!.email ?? "", nombre: data?.nombre ?? "" };
    },
  });

  async function logout() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", search: { mode: "login" }, replace: true });
  }

  async function resetStatistics() {
    if (resetting) return;
    setResetting(true);
    const { data, error } = await supabase.rpc("reset_learning_progress");
    if (error) {
      toast.error(toUserFacingError(error).message);
      setResetting(false);
      return;
    }
    await qc.invalidateQueries();
    const result = data?.[0];
    toast.success(result ? `Progreso reiniciado: ${result.deleted_tests} tests eliminados` : "Progreso reiniciado");
    setResetting(false);
    setConfirmReset(false);
  }

  return (
    <div className="space-y-4">
      <header className="pt-2"><h1 className="text-2xl font-bold">Ajustes</h1></header>
      <Card className="p-4"><div className="mb-1 text-xs font-medium uppercase text-muted-foreground">Cuenta</div><div className="text-base font-medium">{profile?.nombre || "—"}</div><div className="text-sm text-muted-foreground">{profile?.email}</div></Card>
      <ActiveOppositionContext variant="settings" />
      {showTrialRelease && active.data?.code === "auxiliar-administrativo-sms" && (
        <TrialReleaseCard userId={user.id} />
      )}
      {showOppositionSelector && <Link to="/preparacion">
        <Card className="flex items-center gap-3 p-4 transition-colors hover:bg-accent/50">
          <Target className="h-5 w-5 text-primary" />
          <div className="flex-1"><div className="font-medium">{active.data ? "Cambiar oposición" : "Elegir oposición"}</div><div className="text-xs text-muted-foreground">Cambia el catálogo activo sin mezclar tu progreso</div></div>
        </Card>
      </Link>}
      <button type="button" className="w-full text-left" onClick={replay}>
        <Card className="flex items-center gap-3 p-4 transition-colors hover:bg-accent/50">
          <HelpCircle className="h-5 w-5 text-primary" />
          <div className="flex-1"><div className="font-medium">Ver tutorial de OpoTest</div><div className="text-xs text-muted-foreground">Repasa cómo OpoTest usa tus respuestas para entrenarte mejor</div></div>
        </Card>
      </button>
      {isAdmin && <Link to="/preguntas"><Card className="flex items-center gap-3 p-4 transition-colors hover:bg-accent/50"><Database className="h-5 w-5 text-primary" /><div className="flex-1"><div className="font-medium">Administrar preguntas</div><div className="text-xs text-muted-foreground">Editar y desactivar</div></div></Card></Link>}
      <Card className="space-y-3 border-destructive/15 bg-destructive/5 p-4">
        <div><div className="font-medium">Datos de entrenamiento</div><p className="mt-1 text-xs leading-relaxed text-muted-foreground">Borra tus tests, estadísticas, fallos y dudas para empezar de cero. El catálogo compartido de la oposición no cambia.</p></div>
        <Button type="button" variant="outline" className="w-full border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setConfirmReset(true)}><RotateCcw className="h-4 w-4" /> Reiniciar estadísticas</Button>
      </Card>
      <Button onClick={logout} variant="outline" className="h-12 w-full"><LogOut className="mr-2 h-4 w-4" /> Cerrar sesión</Button>

      <AlertDialog open={confirmReset} onOpenChange={setConfirmReset}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>¿Reiniciar todas tus estadísticas?</AlertDialogTitle><AlertDialogDescription>Se eliminarán definitivamente tus tests, progreso, fallos y dudas. La cuenta, la inscripción y el catálogo compartido de la oposición se conservarán.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={resetting}>Cancelar</AlertDialogCancel><AlertDialogAction onClick={(event) => { event.preventDefault(); void resetStatistics(); }} disabled={resetting} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Sí, empezar de cero"}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
