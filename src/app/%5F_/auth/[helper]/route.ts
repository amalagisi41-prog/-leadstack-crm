import type { NextRequest } from "next/server";

const HELPERS = new Set(["handler", "handler.js", "iframe", "iframe.js", "experiments.js"]);

async function proxyFirebaseAuth(
  request: NextRequest,
  { params }: { params: Promise<{ helper: string }> },
) {
  const { helper } = await params;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (
    request.nextUrl.hostname !== "agentstackcrm.app" ||
    !HELPERS.has(helper) ||
    !projectId ||
    !/^[a-z0-9-]+$/.test(projectId)
  ) {
    return new Response(null, { status: 404 });
  }

  const url = new URL(`https://${projectId}.firebaseapp.com/__/auth/${helper}`);
  url.search = request.nextUrl.search;
  const headers = new Headers();
  const contentType = request.headers.get("content-type");
  if (contentType) headers.set("content-type", contentType);

  // Keep the app's session cookie and authorization headers on AgentStack.
  const upstream = await fetch(url, {
    method: request.method,
    headers,
    body: request.method === "POST" ? await request.arrayBuffer() : undefined,
    redirect: "manual",
    cache: "no-store",
  });

  const responseHeaders = new Headers({ "Cache-Control": "no-store" });
  for (const name of ["content-type", "location", "content-security-policy"]) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export { proxyFirebaseAuth as GET, proxyFirebaseAuth as POST };
