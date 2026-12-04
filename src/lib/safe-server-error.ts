export type ServerErrorStage = "ssr-response" | "ssr-throw";

export function safeServerErrorEvent(request: Request, stage: ServerErrorStage) {
  const path = new URL(request.url).pathname.replace(/\/$/, "");
  const route = path === "/auth" ? "auth" : path === "/auth/recovery" ? "recovery" : "other";
  return { event: "app_ssr_error", stage, route } as const;
}
