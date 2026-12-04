import { useQuery } from "@tanstack/react-query";
import { getRouteApi } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { availableOppositions } from "@/lib/opposition-enrollment";

export function useAvailableOppositions() {
  const { user } = getRouteApi("/_authenticated").useRouteContext();
  return useQuery({
    queryKey: ["available-oppositions", user.id],
    queryFn: async () => {
      const [catalog, memberships] = await Promise.all([
        supabase
          .from("oppositions")
          .select("id, code, name, description, enrollment_open")
          .eq("published", true)
          .order("name"),
        supabase.from("user_oppositions").select("opposition_id").eq("user_id", user.id),
      ]);
      if (catalog.error) throw catalog.error;
      if (memberships.error) throw memberships.error;
      return availableOppositions(
        catalog.data,
        memberships.data.map((membership) => membership.opposition_id),
      );
    },
  });
}
