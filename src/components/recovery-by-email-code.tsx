import { useRef, useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const emailCodeReview = import.meta.env.VITE_OPONEXUS_AUTH_EMAIL_CODE_REVIEW === "enabled";
export const sixDigitEmailCode = /^\d{6}$/;

function createRecoveryClient() {
  const url = import.meta.env.VITE_SUPABASE_URL;
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || key.startsWith("sb_secret_")) throw new Error("Missing browser Auth config");
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      storageKey: "oponexus-review-password-recovery",
    },
    global: {
      fetch(input, init) {
        const headers = new Headers(input instanceof Request ? input.headers : undefined);
        new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
        if (key.startsWith("sb_publishable_") && headers.get("authorization") === `Bearer ${key}`) {
          headers.delete("authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

export function RecoveryByEmailCode({ email, onDone, onBack }: {
  email: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const client = useRef<ReturnType<typeof createRecoveryClient> | null>(null);
  const pending = useRef(false);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [feedback, setFeedback] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    if (!verified && !sixDigitEmailCode.test(code)) {
      setFeedback("Introduce los seis dígitos del correo.");
      return;
    }
    if (verified && (password.length < 8 || password !== repeat)) {
      setFeedback(password.length < 8 ? "Usa al menos ocho caracteres." : "Las contraseñas no coinciden.");
      return;
    }
    pending.current = true;
    setBusy(true);
    setFeedback("");
    try {
      if (!verified) {
        client.current ??= createRecoveryClient();
        const { data, error } = await client.current.auth.verifyOtp({ email, token: code, type: "recovery" });
        if (error || !data.session) {
          setFeedback("El código no es válido o ha caducado. Revísalo o solicita otro.");
          return;
        }
        setCode("");
        setVerified(true);
        return;
      }
      const recovery = client.current;
      if (!recovery) return;
      const { error } = await recovery.auth.updateUser({ password });
      if (error) {
        setFeedback("No se ha podido cambiar la contraseña. Inténtalo de nuevo o solicita otro código.");
        return;
      }
      client.current = null;
      await recovery.auth.signOut({ scope: "local" }).catch(() => undefined);
      setPassword("");
      setRepeat("");
      onDone();
    } catch {
      setFeedback("No se ha podido completar la solicitud. Inténtalo de nuevo.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className="space-y-4">
    <h1 className="text-xl font-semibold">{verified ? "Elige una contraseña nueva" : "Introduce el código de recuperación"}</h1>
    {verified ? <>
      <Label htmlFor="email-code-password">Nueva contraseña</Label>
      <Input id="email-code-password" type="password" autoComplete="new-password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
      <Label htmlFor="email-code-repeat">Confirma la contraseña</Label>
      <Input id="email-code-repeat" type="password" autoComplete="new-password" minLength={8} required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
    </> : <>
      <p className="text-sm text-muted-foreground">Si hay una cuenta con ese correo, recibirás un código de seis cifras.</p>
      <Label htmlFor="recovery-email-code">Código de recuperación</Label>
      <Input id="recovery-email-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} />
    </>}
    {feedback && <p role="status" className="text-sm text-muted-foreground">{feedback}</p>}
    <Button className="w-full" disabled={busy}>{verified ? "Cambiar contraseña" : "Comprobar código"}</Button>
    <Button type="button" className="w-full" variant="ghost" disabled={busy} onClick={() => {
      const recovery = client.current;
      client.current = null;
      if (recovery) void recovery.auth.signOut({ scope: "local" }).catch(() => undefined);
      onBack();
    }}>Solicitar otro código</Button>
  </form>;
}
