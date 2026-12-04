export const LEGAL_LINKS = [
  { path: "/legal/aviso", label: "Aviso legal", key: "aviso" },
  { path: "/legal/privacidad", label: "Privacidad", key: "privacidad" },
  { path: "/legal/condiciones", label: "Condiciones de uso", key: "condiciones" },
] as const;

export type LegalKey = (typeof LEGAL_LINKS)[number]["key"];
export type LegalBundle = {
  status: "approved";
  effectiveDate: string;
  documents: Record<LegalKey, string>;
};

const official = "https://oponexus.es";

export function isLegalBundle(input: unknown): input is LegalBundle {
  if (!input || typeof input !== "object") return false;
  const { status, effectiveDate, documents } = input as Partial<LegalBundle>;
  if (status !== "approved" || typeof effectiveDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate) || !documents || typeof documents !== "object") return false;
  if (Object.keys(documents).length !== LEGAL_LINKS.length) return false;
  return LEGAL_LINKS.every(({key}) => {
    const doc = documents[key];
    return typeof doc === "string" && doc.trim().length > 0 && doc.length <= 60_000 &&
      !/borrador interno|no publicar|pendiente de completar|\[por completar\]/i.test(doc);
  });
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,
  );
}

export function legalResponse(request: Request, release: unknown, enabled: boolean): Response | null {
  const url = new URL(request.url);
  const doc = LEGAL_LINKS.find(({path}) => path === url.pathname.replace(/\/$/, ""));
  if (!doc) return null;
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
    "referrer-policy": "no-referrer",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    "x-content-type-options": "nosniff",
  };
  if (!enabled || url.origin !== official || !isLegalBundle(release)) {
    return new Response(request.method === "HEAD" ? null : "Documento no disponible", { status: 404, headers });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "GET, HEAD" } });
  }
  const paragraphs = release.documents[doc.key].trim().split(/\n\s*\n/).map((text) => "<p>" + escapeHtml(text) + "</p>").join("");
  const docLinks = LEGAL_LINKS.map((link) => `<a href="${link.path}">${link.label}</a>`).join(" ");
  const html = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${doc.label} | OpoNexus</title><style>body{margin:2rem auto;padding:0 1rem;max-width:45rem;font:1rem/1.6 system-ui,sans-serif}p{white-space:pre-line}nav a{display:inline-block;margin-right:1rem}</style><main><a href="/">Inicio de OpoNexus</a><h1>${doc.label}</h1><p>Versión del ${release.effectiveDate}</p>${paragraphs}<nav aria-label="Documentos legales">${docLinks}</nav></main></html>`;
  return new Response(request.method === "HEAD" ? null : html, { headers });
}
