import { webhook } from "../_shared/premium.ts";

Deno.serve((request) => webhook(request, (name) => Deno.env.get(name)));
