import { useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useActiveOpposition } from "@/hooks/use-active-opposition";
import { useTrainingTopics } from "@/hooks/use-training-overview";
import {
  usePreparationProfile,
  useSavePreparationProfile,
  emptyPreparationProfileDraft,
} from "@/hooks/use-preparation-profile";
import { supabase } from "@/integrations/supabase/client";
import {
  personalizationReviewEnabled,
  previewTopicReport,
  reportedValue,
  TOPIC_REPORT_OPTIONS,
} from "@/lib/personalization-review";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/personalizacion")({
  component: PersonalizationPage,
});

type Report = (typeof TOPIC_REPORT_OPTIONS)[number]["value"];

function PersonalizationPage() {
  const { user } = Route.useRouteContext();
  const opposition = useActiveOpposition();
  const supported =
    personalizationReviewEnabled &&
    Boolean(user.email_confirmed_at) &&
    !user.is_anonymous &&
    opposition.data?.code === "auxiliar-administrativo-sms";
  const oppositionId = supported ? opposition.data?.id : undefined;

  return oppositionId ? (
    <TopicReport key={`${user.id}:${oppositionId}`} userId={user.id} oppositionId={oppositionId} />
  ) : (
    <section className="space-y-4 pt-3">
      <h1 className="text-xl font-semibold">Personalización máxima</h1>
      {personalizationReviewEnabled && opposition.isPending && !opposition.isError ? (
        <p role="status">Cargando tus temas…</p>
      ) : (
        <p>La valoración no está disponible en este momento.</p>
      )}
      <Button variant="outline" asChild>
        <Link to="/inicio">Volver a Hoy</Link>
      </Button>
    </section>
  );
}

function TopicReport({ userId, oppositionId }: { userId: string; oppositionId: string }) {
  const topics = useTrainingTopics(oppositionId);
  const profile = usePreparationProfile(oppositionId, userId);
  const save = useSavePreparationProfile();
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const [picked, setPicked] = useState<string>();
  const [status, setStatus] = useState("");
  const [writing, setWriting] = useState(false);
  const map = topics.data ?? [];
  const answers = profile.data?.draft.topicAssessments ?? {};
  const view = previewTopicReport(map, answers, picked ?? profile.data?.currentTopicId);
  const selected = map.find(({ id }) => id === view.selected?.id);
  const index = map.findIndex(({ id }) => id === selected?.id);
  const currentValue = selected && reportedValue(answers[selected.id]);
  const pending = writing || save.isPending;

  function open(id: string) {
    if (busy.current) return;
    setPicked(id);
    setStatus("");
    requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
  }

  async function report(topicId: string, value: Report) {
    if (busy.current || currentValue === value) return;
    busy.current = true;
    setPicked(topicId);
    setStatus("Guardando…");
    setWriting(true);
    try {
      const current = await supabase
        .from("profiles")
        .select("active_opposition_id")
        .eq("id", userId)
        .maybeSingle();
      if (current.error || current.data?.active_opposition_id !== oppositionId) throw new Error();
      const latest = await profile.refetch({ throwOnError: true });
      const stored = latest.data;
      const base = stored?.draft ?? emptyPreparationProfileDraft(oppositionId);
      const next = map.find(
        (topic) => topic.id !== topicId && base.topicAssessments[topic.id] == null,
      );
      await save.mutateAsync({
        draft: { ...base, topicAssessments: { [topicId]: value } },
        currentStep: stored?.currentStep ?? "topics",
        currentTopicId:
          stored && stored.currentStep !== "topics" ? stored.currentTopicId : (next?.id ?? topicId),
        complete: false,
      });
      setStatus("Guardado.");
    } catch {
      setStatus("No se pudo confirmar el guardado. Vuelve a elegir tu valoración.");
    } finally {
      busy.current = false;
      setWriting(false);
    }
  }

  const isError = topics.isError || profile.isError;
  const isLoading = topics.isPending || profile.isPending;
  return (
    <section className="space-y-4 pb-4">
      <Button variant="ghost" className="-ml-2 h-11" asChild={!pending} disabled={pending}>
        {!pending ? (
          <Link to="/inicio">
            <ArrowLeft aria-hidden="true" /> Volver a Hoy
          </Link>
        ) : (
          <span>Guardando…</span>
        )}
      </Button>
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight">
          Personalización máxima
        </h1>
        <p className="text-sm text-muted-foreground">
          Cuéntanos cómo llevas cada tema. Puedes dejarlo a medias.
        </p>
        <p className="text-xs text-muted-foreground">
          Solo tus respuestas en los tests cuentan para medir el dominio.
        </p>
      </header>
      {isError ? (
        <div className="space-y-2" role="alert">
          <p>No hemos podido cargar tus valoraciones.</p>
          <Button
            variant="outline"
            onClick={() => {
              void topics.refetch();
              void profile.refetch();
            }}
          >
            Volver a intentar
          </Button>
        </div>
      ) : isLoading ? (
        <p role="status">Cargando tus temas…</p>
      ) : !selected ? (
        <p>No hay temas para valorar todavía.</p>
      ) : (
        <>
          <div className="rounded-2xl bg-[#EFE6FF] px-4 py-3 text-[#252044]">
            <p className="font-semibold" aria-live="polite">
              {view.marked} de {map.length} temas valorados
            </p>
            <div
              role="progressbar"
              aria-label="Temas valorados"
              aria-valuemin={0}
              aria-valuemax={map.length}
              aria-valuenow={view.marked}
              className="mt-2 h-2 overflow-hidden rounded-full bg-[#BDA4FF]/60"
            >
              <div
                className="h-full origin-left rounded-full bg-[#7949ED] transition-transform duration-200 motion-reduce:transition-none"
                style={{ transform: `scaleX(${view.marked / map.length})` }}
              />
            </div>
            {view.marked === map.length && (
              <p className="mt-2 text-sm">
                Ya tienes tu mapa de partida. Puedes actualizarlo cuando quieras.
              </p>
            )}
          </div>
          <div className="space-y-3 rounded-2xl border bg-card p-4">
            <div>
              <p className="text-xs font-semibold text-[#6134CA]">Tema {selected.numero}</p>
              <h2 tabIndex={-1} ref={heading} className="text-lg font-semibold leading-snug">
                {selected.nombre}
              </h2>
            </div>
            <div role="group" aria-label="Cómo llevas este tema" className="grid gap-2">
              {TOPIC_REPORT_OPTIONS.map((choice) => (
                <button
                  key={choice.value}
                  type="button"
                  aria-pressed={choice.value === currentValue}
                  disabled={pending}
                  onClick={() => void report(selected.id, choice.value)}
                  className={cn(
                    "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-sm transition-colors duration-200 motion-reduce:transition-none",
                    choice.value === currentValue
                      ? "border-[#7949ED] bg-[#EFE6FF] text-[#252044]"
                      : "bg-background hover:bg-accent",
                  )}
                >
                  <span>{choice.label}</span>
                  {choice.value === currentValue && <Check size={18} aria-hidden="true" />}
                </button>
              ))}
            </div>
            <p role="status" className="min-h-5 text-xs text-muted-foreground">
              {status}
            </p>
            <div className="flex flex-wrap justify-between gap-2">
              <Button
                variant="outline"
                disabled={index <= 0 || pending}
                onClick={() => open(map[index - 1]!.id)}
              >
                <ArrowLeft aria-hidden="true" /> Anterior
              </Button>
              <Button
                className="bg-[#6134CA] text-white hover:bg-[#5127AE] focus-visible:ring-[#7949ED]"
                disabled={index >= map.length - 1 || pending}
                onClick={() => open(map[index + 1]!.id)}
              >
                {currentValue == null ? "Saltar tema" : "Siguiente tema"}{" "}
                <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </div>
          <details className="group rounded-xl border bg-card px-4 py-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm font-semibold">
              Ver mapa de temas{" "}
              <ChevronDown
                size={18}
                className="transition-transform group-open:rotate-180 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </summary>
            <div className="grid grid-cols-4 gap-1.5 py-2 min-[371px]:grid-cols-5 sm:grid-cols-6">
              {map.map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  aria-pressed={topic.id === selected.id}
                  aria-label={`Tema ${topic.numero}: ${topic.nombre}, ${answers[topic.id] != null ? "valorado" : "sin valorar"}`}
                  disabled={pending}
                  onClick={() => open(topic.id)}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-1 rounded-lg border text-sm",
                    topic.id === selected.id && "border-[#7949ED] bg-[#EFE6FF] text-[#252044]",
                  )}
                >
                  {topic.numero}
                  {answers[topic.id] != null && <Check size={14} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
