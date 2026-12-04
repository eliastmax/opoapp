/** ELI-24 · Identidad verbal; este módulo no toma decisiones de estudio. */
export function todayRecommendationCopy(reason: "reinforce" | "evaluate", topicNumber: number) {
  return reason === "reinforce"
    ? {
        id: "today.reinforce",
        title: "Vamos a por lo que se te resiste.",
        detail: `Tus respuestas del tema ${topicNumber} señalan un conocimiento que puedes reforzar.`,
      }
    : {
        id: "today.explore",
        title: "Nos queda terreno por explorar.",
        detail: `Prueba un conocimiento del tema ${topicNumber} que aún no hemos evaluado.`,
      };
}
