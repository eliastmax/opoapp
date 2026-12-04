import { GuestAssessment } from "@/components/guest-assessment";
import { OpoNexusWordmark } from "@/components/oponexus-wordmark";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import "./landing.css";

export const Route = createFileRoute("/evaluacion")({
  head: () => ({
    meta: [{ title: "Evaluación · OpoNexus" }, { name: "robots", content: "noindex, nofollow" }],
  }),
  component: Evaluation,
});

function Evaluation() {
  return (
    <div className="opn-page opn-evaluation-page">
      <header className="opn-evaluation-shell opn-evaluation-header">
        <OpoNexusWordmark />
        <Link className="opn-login" to="/" hash="opn-evaluacion">
          <ArrowLeft size={16} aria-hidden="true" /> Salir
        </Link>
      </header>
      <main className="opn-evaluation-shell" aria-label="Evaluación de diez preguntas">
        <GuestAssessment dedicated />
      </main>
    </div>
  );
}
