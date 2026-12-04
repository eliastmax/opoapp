import { checkout } from "../_shared/premium.ts";

Deno.serve((request) => checkout(request, (name) => Deno.env.get(name)));
