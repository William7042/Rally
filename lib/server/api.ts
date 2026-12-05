import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type Context = { params: Promise<{ id?: string }> };
type AuthenticatedRequest = { client: SupabaseClient; userId: string; id: string };
type Handler = (request: Request, auth: AuthenticatedRequest) => Promise<unknown>;

export const uuid = z.uuid();

export function api(handler: Handler, example: () => unknown) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      if (process.env.NEXT_PUBLIC_MOCK === "1") return Response.json(example());

      const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
      if (!token) throw new ApiError(401, "Sign in to continue.");
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!url || !key) throw new ApiError(503, "Supabase is unavailable.");

      const client = createClient(url, key, { accessToken: async () => token });
      const verificationClient = createClient(url, key, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
      const { data, error } = await verificationClient.auth.getUser(token);
      if (error || !data.user) throw new ApiError(401, "Sign in to continue.");

      const params = await context?.params;
      const id = params?.id !== undefined ? uuid.parse(params.id) : "";
      return Response.json(await handler(request, { client, userId: data.user.id, id }));
    } catch (error) {
      if (error instanceof ApiError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      if (error instanceof z.ZodError) {
        const issue = error.issues[0];
        const field = issue.path.join(".");
        return Response.json({ error: field ? `${field}: ${issue.message}` : issue.message }, { status: 400 });
      }
      return Response.json({ error: "The request could not be completed." }, { status: 500 });
    }
  };
}

export async function json<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  const body: unknown = await request.json().catch(() => {
    throw new ApiError(400, "Expected a JSON request body.");
  });
  return schema.parse(body);
}

export async function rpc<T = void>(client: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) {
    const status: Record<string, number> = {
      "22023": 400,
      "22P02": 400,
      "23502": 400,
      "23505": 409,
      "23514": 400,
      "28000": 401,
      "40001": 409,
      "42501": 403,
      P0001: 409,
      P0002: 404,
    };
    const code = status[error.code] ?? 500;
    const exposesMessage = ["22023", "42501", "P0001", "P0002"].includes(error.code);
    throw new ApiError(code, exposesMessage ? error.message : "The database rejected the request.");
  }
  // PostgREST represents composite rows as a one-element result set.
  return (Array.isArray(data) ? data[0] : data) as T;
}

export async function photoForm(request: Request) {
  const maxPhotoBytes = 10 * 1024 * 1024;
  const maxBodyBytes = maxPhotoBytes + 65_536;
  const oversized = new ApiError(413, "Photos must be 10 MiB or smaller.");
  if (Number(request.headers.get("content-length")) > maxBodyBytes) throw oversized;
  if (!request.body) throw new ApiError(400, "Expected multipart form data.");

  let bodyBytes = 0;
  const body = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bodyBytes += chunk.byteLength;
      if (bodyBytes > maxBodyBytes) throw oversized;
      controller.enqueue(chunk);
    },
  }));
  const form = await new Response(body, { headers: request.headers }).formData().catch(() => {
    if (bodyBytes > maxBodyBytes) throw oversized;
    throw new ApiError(400, "Expected multipart form data.");
  });
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) throw new ApiError(400, "A photo is required.");
  if (photo.size > maxPhotoBytes) throw new ApiError(413, "Photos must be 10 MiB or smaller.");

  const bytes = new Uint8Array(await photo.slice(0, 16).arrayBuffer());
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  let format: string;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) format = "jpeg";
  else if (bytes[0] === 0x89 && ascii(1, 4) === "PNG") format = "png";
  else if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") format = "webp";
  else if (["GIF87a", "GIF89a"].includes(ascii(0, 6))) format = "gif";
  else if (ascii(4, 8) === "ftyp" && ["heic", "heix", "mif1", "msf1"].includes(ascii(8, 12))) format = "heic";
  else if (ascii(4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(8, 12))) format = "avif";
  else throw new ApiError(415, "Use a JPEG, PNG, WebP, GIF, HEIC or AVIF photo.");

  return {
    photo,
    format,
    contentType: `image/${format}`,
    note: z.string().max(2000).parse(form.get("note") ?? ""),
  };
}

export function photoUploadFailed(status: string | number | undefined): never {
  if (Number(status) === 403) throw new ApiError(403, "Only assigned volunteers can upload proof.");
  if (Number(status) === 413) throw new ApiError(413, "Photos must be 10 MiB or smaller.");
  throw new ApiError(502, "The photo could not be uploaded.");
}
