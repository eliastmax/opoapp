import { bindGuestEvaluation, transferGuestEvaluation } from "@/lib/guest-account-link";
import { emailCodeReview, RecoveryByEmailCode, sixDigitEmailCode } from "@/components/recovery-by-email-code";
import { LegalLinks } from "@/components/legal-links";
import { createFileRoute, useNavigate, redirect } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { PreAuthIntro } from "@/components/pre-auth-intro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { OpoNexusWordmark } from "@/components/oponexus-wordmark";
import "./auth-identity.css";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BookOpenCheck, Loader2, MailCheck } from "lucide-react";
import { toUserFacingError } from "@/lib/user-facing-error";
import { captureTechnicalEvent } from "@/lib/technical-observability";
import { postAuthRoute } from "@/lib/post-auth-route";

export const Route = createFileRoute("/auth")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>): { mode: "intro" | AuthTab; fromEvaluation?: boolean } => ({
    mode: search.mode === "login" || search.mode === "signup" ? search.mode : "intro",
    ...(search.fromEvaluation === true ? { fromEvaluation: true } : {}),
  }),
  beforeLoad: async () => { const { data } = await supabase.auth.getSession(); if (data.session) { await transferGuestEvaluation(data.session.access_token); const target = await postAuthRoute(data.session.user.id); throw redirect({ to: target }); } },
  component: AuthPage,
});
type View = "intro" | "forms" | "verify" | "forgot" | "recoverCode";
type AuthTab = "login" | "signup";

function AuthPage() {
  const navigate = useNavigate();
  const { mode, fromEvaluation } = Route.useSearch();
  const [continueWithoutSaving, setContinueWithoutSaving] = useState(false);
  const [view, setView] = useState<View>(mode === "intro" ? "intro" : "forms");
  const [authTab, setAuthTab] = useState<AuthTab>(mode === "signup" ? "signup" : "login");
  const [loading, setLoading] = useState(false); const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nombre, setNombre] = useState(""); const [message, setMessage] = useState<string | null>(null); const [cooldown, setCooldown] = useState(0);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [signupCode, setSignupCode] = useState("");
  const verifyingSignup = useRef(false);
  useEffect(() => { if (message) errorRef.current?.focus(); }, [message]);
  useEffect(() => { if (!cooldown) return; const timer = window.setInterval(() => setCooldown((v) => Math.max(0, v - 1)), 1000); return () => clearInterval(timer); }, [cooldown]);
  useEffect(() => { if (mode === "intro") return; setView("forms"); setAuthTab(mode); setMessage(null); }, [mode]);
  function openForms(tab: AuthTab) { void navigate({ to: "/auth", search: { mode: tab }, replace: true }); }
  function fail(operation: string, error: unknown) { captureTechnicalEvent("auth_error", error, { operation }); setMessage(toUserFacingError(error).message); }
  async function login(e: React.FormEvent) { e.preventDefault(); setLoading(true); setMessage(null); const { data, error } = await supabase.auth.signInWithPassword({ email, password }); setLoading(false); if (error) return fail("login", error); await transferGuestEvaluation(data.session.access_token); navigate({ to: await postAuthRoute(data.user.id) }); }
  async function signup(e: React.FormEvent) { e.preventDefault(); setMessage(null); if (password.length < 8) return setMessage("La contraseña debe tener al menos 8 caracteres."); setLoading(true); if (fromEvaluation && !continueWithoutSaving && !(await bindGuestEvaluation(email))) {
    setLoading(false); setMessage("No hemos podido asociar la evaluación a este correo. Si ya iniciaste el registro, usa el mismo correo y confirma el enlace. También puedes crear la cuenta sin guardar la evaluación."); return;
  } const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { nombre }, emailRedirectTo: `${window.location.origin}/auth?mode=login` } }); setLoading(false); if (error) return fail("signup", error); if (!data.session) { setCooldown(60); setView("verify"); return; } await transferGuestEvaluation(data.session.access_token); navigate({ to: await postAuthRoute(data.user!.id) }); }
  async function confirmSignupCode(e: React.FormEvent) {
    e.preventDefault();
    if (!emailCodeReview || verifyingSignup.current || !sixDigitEmailCode.test(signupCode)) return;
    verifyingSignup.current = true;
    setLoading(true);
    setMessage(null);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email, token: signupCode, type: "signup" });
      if (error || !data.session || !data.user) {
        setMessage("El código no es válido o ha caducado. Revísalo o solicita otro.");
        return;
      }
      setSignupCode("");
      await transferGuestEvaluation(data.session.access_token);
      navigate({ to: await postAuthRoute(data.user.id) });
    } catch {
      setMessage("No se ha podido confirmar ahora. Si ya confirmaste la cuenta, prueba a entrar.");
    } finally {
      verifyingSignup.current = false;
      setLoading(false);
    }
  }
  async function resend() { if (cooldown || loading) return; setLoading(true); setMessage(null); const { error } = await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: `${window.location.origin}/auth?mode=login` } }); setLoading(false); if (error) return fail("resend_confirmation", error); setCooldown(60); }
  async function requestRecovery(e: React.FormEvent) { e.preventDefault(); setLoading(true); setMessage(null); const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/auth/recovery` }); setLoading(false); if (error) return fail("request_password_recovery", error); if (emailCodeReview) { setView("recoverCode"); return; } setMessage("Si existe una cuenta con ese email, recibirás un enlace para cambiar la contraseña."); }
  const feedback = message && <p ref={errorRef} tabIndex={-1} role="status" id="auth-feedback" className="text-sm text-muted-foreground">{message}</p>;
  if (view === "intro") return <PreAuthIntro onCreateAccount={() => openForms("signup")} onLogin={() => openForms("login")} />;
  return <main className="opn-auth">
    <div className="opn-auth-shell">
      <header className="opn-auth-brand"><OpoNexusWordmark /></header>
      {view === "forms" && <div className="opn-auth-heading">
        <h1>{authTab === "signup" ? "No vamos a hacerte rellenar una instancia." : "Entra en tu cuenta"}</h1>
        {authTab === "signup" && fromEvaluation && !continueWithoutSaving && <p>Crea tu cuenta y continúa donde lo has dejado.</p>}
      </div>}
      <div className="opn-auth-form">
    {view === "recoverCode" && emailCodeReview ? <RecoveryByEmailCode email={email}
      onDone={() => { setPassword(""); setAuthTab("login"); setView("forms"); setMessage("Contraseña cambiada. Ya puedes entrar."); }}
      onBack={() => { setView("forgot"); setMessage(null); }} />
    : view === "verify" && emailCodeReview ? <div className="space-y-4">
      <form className="space-y-3" onSubmit={confirmSignupCode}>
        <h1 className="text-xl font-semibold">Confirma tu correo</h1>
        <p className="text-sm text-muted-foreground">Introduce el código de seis cifras que te hemos enviado.</p>
        <Field id="signup-code-email" label="Correo de confirmación"><Input id="signup-code-email" type="email" inputMode="email" autoComplete="email" required disabled={loading} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field id="signup-email-code" label="Código de confirmación"><Input id="signup-email-code" inputMode="numeric" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} value={signupCode} onChange={(e) => setSignupCode(e.target.value)} /></Field>
        {feedback}
        <Button className="w-full" disabled={loading}>Confirmar correo</Button>
      </form>
      <Button variant="link" className="w-full" disabled={loading || cooldown > 0 || !email.trim()} onClick={resend}>{cooldown ? `Reenviar en ${cooldown}s` : "Reenviar código"}</Button>
      <Button variant="ghost" className="w-full" disabled={loading} onClick={() => { setView("forms"); setSignupCode(""); setMessage(null); }}>Volver al registro</Button>
    </div>
    : view === "verify" ? <div className="space-y-4 text-center"><MailCheck className="mx-auto h-10 w-10 text-primary"/><h1 className="text-xl font-semibold">Revisa tu correo</h1><p className="text-sm">La cuenta se ha creado. Hemos enviado un enlace a <strong>{email}</strong>. Confírmalo para poder entrar.</p>{fromEvaluation && !continueWithoutSaving && <p className="text-sm text-muted-foreground">Para guardar la evaluación, vuelve a iniciar sesión desde este mismo navegador después de confirmar el correo.</p>}{feedback}<Button className="opn-auth-primary w-full" onClick={resend} disabled={loading || cooldown > 0}>{loading ? <Loader2 className="animate-spin"/> : cooldown ? `Reenviar en ${cooldown}s` : "Reenviar correo"}</Button><Button variant="ghost" className="w-full" onClick={() => { setView("forms"); setAuthTab("signup"); setEmail(""); setMessage(null); }}>Cambiar correo / volver</Button></div>
    : view === "forgot" ? <form onSubmit={requestRecovery} className="space-y-4"><h1 className="text-xl font-semibold">Recuperar contraseña</h1><p className="text-sm text-muted-foreground">{emailCodeReview ? "Te enviaremos un código para crear una nueva." : "Te enviaremos un enlace seguro para crear una nueva."}</p><Field id="recovery-email" label="Correo electrónico"><Input id="recovery-email" name="email" type="email" autoComplete="email" required value={email} aria-describedby={message ? "auth-feedback" : undefined} onChange={(e) => setEmail(e.target.value)}/></Field>{feedback}<Button type="submit" className="w-full" disabled={loading}>{emailCodeReview ? "Enviar código" : "Enviar enlace"}</Button><Button type="button" variant="ghost" className="w-full" onClick={() => { setView("forms"); setAuthTab("login"); setMessage(null); }}>Volver</Button></form>
    : <Tabs value={authTab} onValueChange={(value) => { setAuthTab(value as AuthTab); setMessage(null); }}><TabsList className="grid grid-cols-2 w-full mb-4"><TabsTrigger value="login">Entrar</TabsTrigger><TabsTrigger value="signup">Crear cuenta</TabsTrigger></TabsList><TabsContent value="login"><form onSubmit={login} className="space-y-3"><Field id="login-email" label="Correo electrónico"><Input id="login-email" name="email" type="email" autoComplete="email" required value={email} aria-describedby={message ? "auth-feedback" : undefined} onChange={(e) => setEmail(e.target.value)}/></Field><Field id="login-password" label="Contraseña"><Input id="login-password" type="password" autoComplete="current-password" required value={password} aria-describedby={message ? "auth-feedback" : undefined} onChange={(e) => setPassword(e.target.value)}/></Field>{feedback}<Button type="submit" className="w-full h-12" disabled={loading}>Entrar</Button><Button type="button" variant="link" className="w-full" onClick={() => { setView("forgot"); setMessage(null); }}>¿Olvidaste tu contraseña?</Button></form></TabsContent><TabsContent value="signup"><form onSubmit={signup} className="space-y-3">{fromEvaluation && !continueWithoutSaving && (
      <p className="opn-auth-continuity">
        <BookOpenCheck aria-hidden="true" size={17} />
        Podrás guardar tu evaluación al confirmar el correo.
      </p>
    )}<Field id="signup-name" label="Nombre"><Input id="signup-name" name="name" autoComplete="name" required value={nombre} onChange={(e) => setNombre(e.target.value)}/></Field><Field id="signup-email" label="Correo electrónico"><Input id="signup-email" name="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)}/></Field><Field id="signup-password" label="Contraseña"><Input id="signup-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)}/></Field><LegalLinks />{feedback}{fromEvaluation && message && !continueWithoutSaving && <Button variant="link" type="button" className="w-full" onClick={() => { setContinueWithoutSaving(true); setMessage("Continuarás sin guardar la evaluación."); }}>Continuar sin guardar la evaluación</Button>}<Button type="submit" className="w-full h-12" disabled={loading}>Crear cuenta</Button></form>{emailCodeReview && <Button type="button" className="w-full" variant="link" disabled={loading} onClick={() => { setMessage(null); setView("verify"); }}>Ya tengo un código</Button>}</TabsContent></Tabs>}
  </div></div></main>;
}
function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) { return <div><Label htmlFor={id}>{label}</Label>{children}</div>; }
