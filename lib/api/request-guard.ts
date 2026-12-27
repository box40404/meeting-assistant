import "server-only";

export type RequestSourceVerdict = "ok" | "unsupported_media_type" | "foreign_origin";

/**
 * Не даёт чужим страницам вызывать API из браузера посетителя.
 * Не-браузерные клиенты (curl, серверы) таких заголовков не шлют: от них защищает только лимит частоты.
 */
export function checkRequestSource(request: Request): RequestSourceVerdict {
  const mediaType = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (mediaType !== "application/json") return "unsupported_media_type";

  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none" ? "ok" : "foreign_origin";

  const origin = request.headers.get("origin");
  if (!origin) return "ok";
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  return URL.canParse(origin) && new URL(origin).host === host ? "ok" : "foreign_origin";
}
