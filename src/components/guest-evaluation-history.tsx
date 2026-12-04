import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { readGuestHistory } from "@/lib/guest-account-link";
import { guestHistoryVisible } from "@/lib/guest-history-release";

export function useGuestEvaluationHistory(userId: string | null) {
  return useQuery({
    queryKey: ["guest-evaluation-history", userId],
    enabled: guestHistoryVisible && Boolean(userId),
    staleTime: 60_000,
    queryFn: async () => {
      const session = (await supabase.auth.getSession()).data.session;
      return session?.user.id === userId ? readGuestHistory(session.access_token) : [];
    },
  });
}

export function GuestEvaluationHistory({
  userId,
  welcome = false,
  suggestStarter = false,
}: {
  userId: string;
  welcome?: boolean;
  suggestStarter?: boolean;
}) {
  const evaluation = useGuestEvaluationHistory(userId);
  const rows = evaluation.data ?? [];
  if (!rows.length) return null;
  const latest = rows[0];
  const starterTopic = suggestStarter && latest.reinforce.length > 0 ? latest.topicId : undefined;
  return (
    <section
      className="space-y-3 rounded-2xl border border-primary/20 bg-card p-4"
      aria-label="Evaluación inicial"
    >
      <h2 className="font-bold">{welcome ? "No empezamos de cero." : "Evaluación inicial"}</h2>
      {welcome && (
        <p className="text-sm text-muted-foreground">
          Tu evaluación está guardada. Aprovecha lo que acabas de practicar.
        </p>
      )}
      {(welcome ? rows.slice(0, 1) : rows).map((row, i) => (
        <div key={i} className="space-y-2 text-sm">
          <p className="font-semibold">
            {row.topic} · {row.total} preguntas · {row.score} aciertos
          </p>
          {row.reinforce.length > 0 && (
            <p>Te conviene reforzar: {row.reinforce.slice(0, 3).join(", ")}.</p>
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        Es evidencia inicial, no una medida del dominio del tema.
      </p>
      {welcome && starterTopic && (
        <p className="text-sm">Puedes empezar por otro test de este tema y elegir qué practicar.</p>
      )}
      {welcome && suggestStarter && (
        <Link
          className="inline-flex min-h-11 items-center font-semibold text-primary underline"
          to="/crear"
          search={starterTopic ? { topic: starterTopic } : {}}
        >
          Empezar mi entrenamiento
        </Link>
      )}
    </section>
  );
}
