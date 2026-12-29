import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const genericResponse = {
  message: "If this number is registered, a sign-in code will be sent shortly.",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405, headers: corsHeaders });
  }

  let phone: string;
  try {
    const body = await request.json();
    phone = typeof body.phone === "string" ? body.phone.trim() : "";
  } catch {
    return Response.json(genericResponse, { status: 202, headers: corsHeaders });
  }

  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    return Response.json(genericResponse, { status: 202, headers: corsHeaders });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !serviceRoleKey || !anonKey) {
    console.error("Member OTP function is missing required Supabase configuration.");
    return Response.json({ error: "Sign-in is temporarily unavailable." }, { status: 500, headers: corsHeaders });
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: member, error: lookupError } = await adminClient
    .from("member_registry")
    .select("id")
    .eq("phone", phone)
    .eq("active", true)
    .maybeSingle();

  if (lookupError) {
    console.error("Could not check member registration.", lookupError.message);
    return Response.json({ error: "Could not check member access. Please try again." }, { status: 503, headers: corsHeaders });
  }
  if (!member) {
    return Response.json(genericResponse, { status: 202, headers: corsHeaders });
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: otpError } = await authClient.auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: true },
  });

  if (otpError) {
    console.error("Could not send member OTP.", otpError.message);
    return Response.json({ error: "Could not send a sign-in code. Please wait a moment and try again." }, {
      status: 503,
      headers: corsHeaders,
    });
  }

  return Response.json(genericResponse, { status: 202, headers: corsHeaders });
});
