import { LEGAL_LINKS } from "@/lib/legal-documents";

export function LegalLinks() {
  if (import.meta.env.VITE_OPONEXUS_LEGAL_RELEASE !== "enabled") return null;
  return (
    <nav aria-label="Documentos legales" className="flex flex-wrap gap-3 text-xs">
      {LEGAL_LINKS.map(({path,label}) => (
        <a key={path} className="underline underline-offset-2" href={path}>{label}</a>
      ))}
    </nav>
  );
}
