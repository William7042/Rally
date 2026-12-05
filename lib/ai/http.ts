// Route wrapper for the AI endpoints. Unlike lib/server/api.ts, mock mode still runs
// the real agents, against the in-memory mock store, so the AI can be built and
// demoed before the database is ready.
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DEMO_USER_ID } from "../data/fixtures";
import { AiError, mockStore, type Store } from "./store";
import { SupabaseStore } from "./store-supabase";

type Context = { params: Promise<{ id?: string }> };
export interface AiRequest { store: Store; userId: string; id: string }

export const isMock = () => process.env.NEXT_PUBLIC_MOCK === "1";

export function aiRoute(handler: (request: Request, auth: AiRequest) => Promise<unknown>) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      const params = await context?.params;
      const id = params?.id !== undefined ? z.uuid().parse(params.id) : "";
      if (isMock()) {
        const userId = request.headers.get("x-rally-mock-user") ?? DEMO_USER_ID;
        return Response.json(await handler(request, { store: mockStore(), userId, id }));
      }
      const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!token) throw new AiError(401, "Sign in to continue.");
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !key) throw new AiError(503, "Supabase is unavailable.");
      const verifier = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
      const { data, error } = await verifier.auth.getUser(token);
      if (error || !data.user) throw new AiError(401, "Sign in to continue.");
      return Response.json(await handler(request, { store: SupabaseStore.fromEnv(), userId: data.user.id, id }));
    } catch (error) {
      if (error instanceof AiError) return Response.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) {
        const issue = error.issues[0];
        const field = issue.path.join(".");
        return Response.json({ error: field ? `${field}: ${issue.message}` : issue.message }, { status: 400 });
      }
      console.error("[rally ai]", error);
      return Response.json({ error: "The AI request could not be completed." }, { status: 500 });
    }
  };
}

export async function body<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const raw: unknown = await request.json().catch(() => ({}));
  return schema.parse(raw);
}

export async function requireRole(store: Store, groupId: string, userId: string, role: "organizer" | "member") {
  const actual = await store.role(groupId, userId);
  if (store.mock) return actual ?? role; // Mock mode has no sign-in; anyone may act.
  if (!actual || (role === "organizer" && actual !== "organizer")) {
    throw new AiError(403, role === "organizer" ? "Organizer access required." : "Join this group first.");
  }
  return actual;
}
