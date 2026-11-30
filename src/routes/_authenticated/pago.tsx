import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export const Route = createFileRoute("/_authenticated/pago")({
  validateSearch: (search: Record<string, unknown>) => ({
    order: typeof search.order === "string" && UUID.test(search.order) ? search.order : undefined,
    cancel: search.cancel === 1 || search.cancel === "1" ? 1 : undefined,
  }),
  component: PaymentConfirmation,
});

function PaymentConfirmation() {
  const { order, cancel } = Route.useSearch();
  const { user } = Route.useRouteContext();
  const status = useQuery({
    queryKey: ["checkout", user.id, order],
    enabled: Boolean(order),
    refetchInterval: (query) => (query.state.data === "pending" && !cancel ? 4000 : false),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_checkout_status", { p_order_id: order! });
      if (error) throw error;
      return data;
    },
  });

  const text = status.isError
    ? "No hemos podido consultar el pago."
    : !order
      ? "No encontramos este pago en tu cuenta."
      : status.isPending
        ? "Consultando el estado..."
        : status.data === "paid"
          ? "Pago confirmado. Puedes ver tu acceso y su fecha de fin en Ajustes."
          : status.data === "refunded"
            ? "El pago se ha reembolsado."
            : status.data === "disputed"
              ? "El pago está en revisión."
              : status.data === "failed"
                ? "El pago no se ha completado. Puedes intentarlo de nuevo desde Ajustes."
                : status.data === "expired"
                  ? "El intento de pago ha caducado. Puedes iniciar otro desde Ajustes."
                  : status.data === "pending" && cancel
                    ? "Has salido del pago. Puedes retomarlo desde Ajustes."
                    : status.data === "pending"
                      ? "Esperamos la confirmación de Stripe. Esta pantalla se actualizará automáticamente."
                      : "No encontramos este pago en tu cuenta.";

  return (
    <Card className="mx-auto mt-5 max-w-md space-y-4 p-5">
      <h1 className="text-xl font-bold">Estado del pago</h1>
      <p aria-live="polite" className="text-sm text-muted-foreground">
        {text}
      </p>
      {status.isError && (
        <Button variant="outline" onClick={() => void status.refetch()}>
          Reintentar
        </Button>
      )}
      <Button asChild className="min-h-11 w-full">
        <Link to="/ajustes" hash="plan">
          Volver a mi plan
        </Link>
      </Button>
    </Card>
  );
}
